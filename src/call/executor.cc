#include "call/executor.h"

#ifdef _WIN32
#include <intrin.h>
#include <process.h>
#else
#include <pthread.h>
#if defined(__x86_64__) || defined(__i386__)
#include <immintrin.h>
#endif
#endif

namespace ctypes {

namespace {

constexpr const char* kDefaultThreadName = "node-ctypes";
// Attesa attiva predefinita: copre il giro di una chiamata breve (preparazione,
// esecuzione, completamento) e l'intervallo fra un await e la chiamata successiva.
constexpr double kDefaultSpinMicros = 50;
constexpr double kMaxSpinMicros = 10'000;
// Attesa in linea massima per una funzione che ne ha bisogno (più di spin).
constexpr double kDefaultSpinLimitMicros = 500;
// Attesa attiva massima del thread nativo, dopo una chiamata, per la chiamata
// successiva (l'intervallo fra un await e la chiamata seguente è di pochi µs).
// Oltre dorme sulla condition variable: su una macchina carica un'attesa attiva
// lunga toglierebbe il core al thread JavaScript che deve inviarla.
constexpr std::chrono::nanoseconds kMaxIdleSpin = std::chrono::microseconds(50);
// Margine dell'attesa in linea oltre una volta e mezza la durata tipica.
constexpr std::chrono::nanoseconds kInlineMargin = std::chrono::microseconds(10);
// Peso di una nuova durata nella media mobile (1/8) e tetto delle durate
// considerate (multiplo di spinLimit): un'eccezione rara non domina la media.
constexpr int64_t kTimingWeight = 8;
// Peso di una durata più breve della tipica (1/2): una prima chiamata lenta
// (inizializzazioni, page fault) viene dimenticata in poche chiamate, mentre una
// chiamata lenta isolata sposta poco la media.
constexpr int64_t kTimingFallWeight = 2;
constexpr int64_t kTimingClip = 4;
// Funzioni ricordate per Executor: oltre, la tabella ricomincia.
constexpr size_t kMaxTimings = 4096;
// Attese scadute di fila di una funzione: salta al più 2^10 - 1 attese prima di riprovare.
constexpr uint32_t kMaxSkipShift = 10;
// Tempo massimo di completamenti in linea per giro dell'event loop.
constexpr std::chrono::microseconds kInlineSlice{1000};
// Dato del segnaposto inviato alla TSFN per contare i giri dell'event loop.
char turn_marker;

// Hint di pausa per i cicli di attesa attiva: riduce la contesa sui core SMT e
// il consumo senza cedere il quanto allo scheduler.
inline void CpuRelax() noexcept {
#if defined(_MSC_VER) && (defined(_M_X64) || defined(_M_IX86))
  _mm_pause();
#elif defined(_MSC_VER) && defined(_M_ARM64)
  __yield();
#elif defined(__x86_64__) || defined(__i386__)
  _mm_pause();
#elif defined(__aarch64__) || defined(__arm__)
  asm volatile("yield" ::: "memory");
#endif
}

// Attende attivamente, per al più `spin` (pochi microsecondi), che `counter`
// cambi da `seen`. Non cede il processore: con altri thread pronti sullo
// stesso core, yield() lo cederebbe per un intero quanto (decine di ms).
bool SpinUntilChanged(const std::atomic<uint64_t>& counter, uint64_t seen, std::chrono::nanoseconds spin) {
  const auto deadline = std::chrono::steady_clock::now() + spin;
  while (counter.load(std::memory_order_acquire) == seen) {
    if (std::chrono::steady_clock::now() >= deadline) {
      return false;
    }
    CpuRelax();
  }
  return true;
}

// Come SpinUntilChanged, per il thread JavaScript: si interrompe anche quando un
// thread nativo aspetta il thread JavaScript (un callback thread-safe invocato
// dalla chiamata attesa, che altrimenti non potrebbe concludersi).
bool AwaitUntilChanged(const std::atomic<uint64_t>& counter, uint64_t seen, std::chrono::nanoseconds spin) {
  const auto deadline = std::chrono::steady_clock::now() + spin;
  while (counter.load(std::memory_order_acquire) == seen) {
    if (native_threads_awaiting_js.load(std::memory_order_acquire) != 0 ||
        std::chrono::steady_clock::now() >= deadline) {
      return false;
    }
    CpuRelax();
  }
  return true;
}

// Legge un'opzione temporale in microsecondi [0, kMaxSpinMicros] dall'oggetto options.
double ReadMicrosOption(Napi::Env env, const Napi::Object& options, const char* key, double fallback) {
  const Napi::Value value = options.Get(key);
  if (value.IsUndefined()) {
    return fallback;
  }
  if (!value.IsNumber()) {
    throw Napi::TypeError::New(env, std::format("Executor {} must be a number of microseconds", key));
  }
  const double micros = value.As<Napi::Number>().DoubleValue();
  if (!(micros >= 0 && micros <= kMaxSpinMicros)) {
    throw Napi::RangeError::New(env,
                                std::format("Executor {} must be between 0 and {} microseconds", key, kMaxSpinMicros));
  }
  return micros;
}

// Nome del thread nei debugger e nei profiler (best effort). Ogni piattaforma
// usa uno solo dei due nomi.
void NameCurrentThread([[maybe_unused]] const std::string& name, [[maybe_unused]] const std::u16string& wide_name) {
#ifdef _WIN32
  // SetThreadDescription: Windows 10 1607+.
  using SetThreadDescriptionFn = HRESULT(WINAPI*)(HANDLE, PCWSTR);
  static const auto set_description = reinterpret_cast<SetThreadDescriptionFn>(
    reinterpret_cast<void*>(::GetProcAddress(::GetModuleHandleW(L"kernel32.dll"), "SetThreadDescription")));
  if (set_description != nullptr) {
    set_description(::GetCurrentThread(), reinterpret_cast<const wchar_t*>(wide_name.c_str()));
  }
#elif defined(__APPLE__)
  pthread_setname_np(name.c_str());
#else
  // Linux: al massimo 15 byte più il terminatore.
  pthread_setname_np(pthread_self(), name.substr(0, 15).c_str());
#endif
}

// Il thread nativo: esegue le chiamate in ordine di arrivo, una alla volta,
// e notifica il thread JS di ognuna attraverso la TSFN (salvo quella che il
// thread JS sta aspettando in linea).
void ExecutorLoop(std::shared_ptr<ExecutorQueue> queue, std::string name, std::u16string wide_name) {
  NameCurrentThread(name, wide_name);
  std::unique_lock lock(queue->mutex);
  while (true) {
    if (queue->waiting.empty() && !queue->stopping && queue->spin.count() > 0) {
      // La chiamata successiva arriva spesso subito dopo il completamento (await
      // in sequenza): attenderla attivamente evita di svegliare il thread.
      const uint64_t seen = queue->submitted.load(std::memory_order_acquire);
      lock.unlock();
      SpinUntilChanged(queue->submitted, seen, std::min<std::chrono::nanoseconds>(queue->spin, kMaxIdleSpin));
      lock.lock();
    }
    queue->parked = true;
    queue->wake.wait(lock, [&queue] { return queue->stopping || !queue->waiting.empty(); });
    queue->parked = false;
    if (queue->abandoned || queue->waiting.empty()) {
      return;
    }
    ExecutorJob job = std::move(queue->waiting.front());
    queue->waiting.pop_front();
    queue->busy = true;
    lock.unlock();
    job.call->Run();
    lock.lock();
    queue->busy = false;
    if (queue->abandoned) {
      // Environment chiuso durante la chiamata: Abandon() attende l'uscita di
      // questo thread e distrugge la chiamata sul thread JS.
      queue->done.push_back(std::move(job));
      return;
    }
    const uint64_t job_id = job.id;
    queue->done.push_back(std::move(job));
    queue->finished.fetch_add(1, std::memory_order_release);
    if (queue->awaited == job_id) {
      // Il thread JS la sta aspettando e la completa lui.
      queue->awaited = 0;
      queue->awaited_done = true;
      continue;
    }
    // Sotto lock: dopo abandoned la TSFN non viene più usata da questo thread.
    // Una sola notifica in sospeso: la consegna preleva tutti i completati, e
    // azzera notify_pending sotto lo stesso lock (nessun risveglio perso).
    if (!queue->notify_pending) {
      queue->notify_pending = true;
      ExecutorChannel(queue->channel).NonBlockingCall();
    }
  }
}

// Ingresso del thread di NativeThread: noexcept, come std::thread un'eccezione
// non gestita termina il processo.
#ifdef _WIN32
unsigned __stdcall NativeThreadEntry(void* arg) noexcept {
#else
void* NativeThreadEntry(void* arg) noexcept {
#endif
  const std::unique_ptr<std::function<void()>> body(static_cast<std::function<void()>*>(arg));
  (*body)();
  return 0;
}

}  // namespace

NativeThread::NativeThread(std::function<void()> body) {
  auto payload = std::make_unique<std::function<void()>>(std::move(body));
#ifdef _WIN32
  // Riserva (non impegna) kStackSize byte di stack, come i thread di libuv.
  const uintptr_t handle = _beginthreadex(nullptr, static_cast<unsigned>(kStackSize), &NativeThreadEntry, payload.get(),
                                          STACK_SIZE_PARAM_IS_A_RESERVATION, nullptr);
  if (handle == 0) {
    throw std::system_error(errno, std::generic_category(), "_beginthreadex");
  }
  handle_ = reinterpret_cast<HANDLE>(handle);
#else
  pthread_attr_t attr;
  int error = pthread_attr_init(&attr);
  if (error == 0) {
    error = pthread_attr_setstacksize(&attr, kStackSize);
    if (error == 0) {
      error = pthread_create(&handle_, &attr, &NativeThreadEntry, payload.get());
    }
    pthread_attr_destroy(&attr);
  }
  if (error != 0) {
    throw std::system_error(error, std::generic_category(), "pthread_create");
  }
#endif
  payload.release();
  started_ = true;
}

NativeThread::~NativeThread() {
  if (started_) {
    std::terminate();
  }
}

NativeThread::NativeThread(NativeThread&& other) noexcept
  : handle_(std::exchange(other.handle_, {})), started_(std::exchange(other.started_, false)) {}

NativeThread& NativeThread::operator=(NativeThread&& other) noexcept {
  if (started_) {
    std::terminate();
  }
  handle_ = std::exchange(other.handle_, {});
  started_ = std::exchange(other.started_, false);
  return *this;
}

void NativeThread::join() {
  if (!started_) {
    throw std::system_error(std::make_error_code(std::errc::invalid_argument), "join");
  }
#ifdef _WIN32
  ::WaitForSingleObject(handle_, INFINITE);
  ::CloseHandle(handle_);
#else
  if (const int error = pthread_join(handle_, nullptr); error != 0) {
    throw std::system_error(error, std::generic_category(), "pthread_join");
  }
#endif
  handle_ = {};
  started_ = false;
}

void DeliverExecutorCompletions(Napi::Env env, Napi::Function, ExecutorQueue* queue, void* data) {
  if (env == nullptr) {
    return;
  }
  if (data == &turn_marker) {
    // Thread JS, a ogni consegna: nessun lock.
    queue->turns++;
    queue->turn_posted = false;
  }
  std::vector<ExecutorJob> jobs;
  std::function<void(Napi::Env, std::vector<ExecutorJob>&&)> deliver;
  {
    std::scoped_lock lock(queue->mutex);
    jobs.swap(queue->done);
    // Le chiamate concluse da qui in poi inviano una nuova notifica.
    queue->notify_pending = false;
    deliver = queue->deliver;
  }
  // Anche senza chiamate: un segnaposto può portare un errore di AwaitInline.
  // Callback C della TSFN: nessuna eccezione C++ deve uscirne.
  try {
    if (!deliver) {
      return;
    }
    deliver(env, std::move(jobs));
  } catch (...) {
  }
}

Napi::Function Executor::GetClass(Napi::Env env) {
  return DefineClass(env, "Executor",
                     {
                       InstanceMethod("close", &Executor::Close),
                       InstanceMethod("_cancel", &Executor::Cancel),
                       InstanceAccessor("pending", &Executor::GetPending, nullptr),
                       InstanceAccessor("completed", &Executor::GetCompleted, nullptr),
                       InstanceAccessor("running", &Executor::GetRunning, nullptr),
                       InstanceAccessor("closed", &Executor::GetClosed, nullptr),
                       InstanceAccessor("_lastJob", &Executor::GetLastJob, nullptr),
                       InstanceAccessor("_inlineCompleted", &Executor::GetInlineCompleted, nullptr),
                       InstanceMethod("_inlineBudget", &Executor::GetInlineBudget),
                     });
}

Executor::Executor(const Napi::CallbackInfo& info)
  : Napi::ObjectWrap<Executor>(info), env_(info.Env()), addon_(info.Env().GetInstanceData<CTypesAddon>()) {
  Napi::Env env = info.Env();
  info.This().As<Napi::Object>().TypeTag(&kTypeTag);

  name_ = kDefaultThreadName;
  double spin = kDefaultSpinMicros;
  double spin_limit = kDefaultSpinLimitMicros;
  if (info.Length() > 0 && !info[0].IsUndefined() && !info[0].IsNull()) {
    if (!info[0].IsObject()) {
      throw Napi::TypeError::New(env, "Executor options must be an object");
    }
    const Napi::Object options = info[0].As<Napi::Object>();
    const Napi::Value name = options.Get("name");
    if (!name.IsUndefined()) {
      if (!name.IsString()) {
        throw Napi::TypeError::New(env, "Executor name must be a string");
      }
      name_ = name.As<Napi::String>().Utf8Value();
    }
    spin = ReadMicrosOption(env, options, "spin", kDefaultSpinMicros);
    spin_limit = ReadMicrosOption(env, options, "spinLimit", kDefaultSpinLimitMicros);
  }
  queue_->spin = std::chrono::microseconds(static_cast<int64_t>(spin));
  spin_limit_ =
    std::max<std::chrono::nanoseconds>(queue_->spin, std::chrono::microseconds(static_cast<int64_t>(spin_limit)));
}

Executor::~Executor() {
  // Raccolto dal GC: nessuna chiamata in sospeso (l'oggetto è referenziato
  // finché ce ne sono), il thread è inattivo.
  if (started_ && !abandoned_) {
    try {
      Stop(Napi::Env(env_));
    } catch (...) {
    }
  }
}

void Executor::Start(Napi::Env env) {
  using Owner = std::shared_ptr<ExecutorQueue>;
  auto owner = std::make_unique<Owner>(queue_);
  channel_ = ExecutorChannel::New(
    env, "node-ctypes Executor",
    0,  // coda illimitata: il thread nativo non si blocca mai sulla notifica
    1, queue_.get(), [](Napi::Env, Owner* owner, ExecutorQueue*) { delete owner; }, owner.get());
  owner.release();
  channel_.Unref(env);
  {
    std::scoped_lock lock(queue_->mutex);
    queue_->channel = channel_;
    queue_->stopping = false;
    queue_->deliver = [this](Napi::Env deliver_env, std::vector<ExecutorJob>&& jobs) {
      std::optional<Napi::Error> error = Deliver(deliver_env, std::move(jobs));
      if (!error && deferred_error_) {
        error = std::move(deferred_error_);
        deferred_error_.reset();
      }
      if (error) {
        // L'errore diventa un'eccezione JS non gestita (il chiamante, nel
        // callback C della TSFN, intercetta le eccezioni C++).
        error->ThrowAsJavaScriptException();
      }
    };
  }
  try {
    const std::u16string wide_name = Napi::String::New(env, name_).Utf16Value();
    thread_ = NativeThread([queue = queue_, name = name_, wide_name] { ExecutorLoop(queue, name, wide_name); });
  } catch (const std::system_error& e) {
    {
      std::scoped_lock lock(queue_->mutex);
      queue_->deliver = nullptr;
    }
    channel_.Release();
    throw Napi::Error::New(env, std::format("Executor: cannot start the thread: {}", e.what()));
  }
  // Registrato dopo la TSFN: i cleanup hook girano in ordine inverso, quindi
  // questo ferma il thread prima che l'environment chiuda la TSFN.
  cleanup_hook_ = env.AddCleanupHook(&Executor::EnvCleanup, this);
  started_ = true;
}

void Executor::Stop(Napi::Env env) {
  {
    std::scoped_lock lock(queue_->mutex);
    queue_->stopping = true;
    queue_->deliver = nullptr;
  }
  queue_->wake.notify_all();
  if (thread_.joinable()) {
    thread_.join();
  }
  channel_.Release();
  if (!cleanup_hook_.IsEmpty()) {
    cleanup_hook_.Remove(env);
  }
  started_ = false;
}

void Executor::EnvCleanup(Executor* executor) {
  executor->Abandon();
}

// Chiusura dell'environment (uscita del processo o terminazione del worker):
// le chiamate in coda vengono scartate senza essere eseguite; quella in
// esecuzione viene sempre attesa con join(), prima che l'isolate liberi la
// memoria JS e le closure che può usare. Per non bloccarsi, i callback
// thread-safe dell'environment invocati da qui in poi (o già in attesa del
// thread JS) restituiscono subito zero.
void Executor::Abandon() {
  std::deque<ExecutorJob> waiting;
  {
    std::scoped_lock lock(queue_->mutex);
    queue_->abandoned = true;
    queue_->stopping = true;
    queue_->deliver = nullptr;
    waiting.swap(queue_->waiting);
  }
  queue_->wake.notify_all();
  if (addon_ != nullptr) {
    addon_->NotifyEnvClosing();
  }
  if (thread_.joinable()) {
    thread_.join();
  }
  channel_.Release();
  // Le chiamate concluse, compresa quella in esecuzione: distrutte qui, sul
  // thread JS, senza completarle.
  std::vector<ExecutorJob> done;
  {
    std::scoped_lock lock(queue_->mutex);
    done.swap(queue_->done);
  }
  abandoned_ = true;
  started_ = false;
}

uint64_t Executor::Submit(Napi::Env env, std::unique_ptr<FFIFunction::PreparedCall> call) {
  if (closed_ || abandoned_) {
    call->Reject(Napi::Error::New(env, "Executor is closed").Value());
    return 0;
  }
  if (!started_) {
    Start(env);
  }
  const uint64_t id = ++next_job_;
  last_job_ = id;
  pending_++;
  Hold(env);
  // Attesa in linea fuori da Deliver, se la funzione di solito termina entro il
  // suo budget e il giro corrente dell'event loop ha ancora tempo; sotto lock,
  // solo se nessuna chiamata attende davanti a questa.
  const void* function = call->Function();
  std::chrono::nanoseconds budget =
    queue_->spin.count() > 0 && !delivering_ ? InlineBudget(function) : std::chrono::nanoseconds{0};
  if (budget.count() > 0 && SkipInline(function)) {
    budget = std::chrono::nanoseconds{0};
  }
  bool await_inline = budget.count() > 0 && InlineSliceLeft();
  bool parked = false;
  uint64_t finished = 0;
  {
    std::scoped_lock lock(queue_->mutex);
    await_inline = await_inline && queue_->waiting.empty();
    queue_->waiting.push_back(ExecutorJob{id, std::move(call)});
    queue_->submitted.fetch_add(1, std::memory_order_release);
    if (await_inline) {
      queue_->awaited = id;
      queue_->awaited_done = false;
      finished = queue_->finished.load(std::memory_order_relaxed);
    }
    parked = queue_->parked;
  }
  if (parked) {
    queue_->wake.notify_one();
  }
  if (await_inline) {
    AwaitInline(env, finished, budget, function);
  }
  return id;
}

bool Executor::SkipInline(const void* function) {
  const auto found = timings_.find(function);
  if (found == timings_.end() || found->second.skip == 0) {
    return false;
  }
  found->second.skip--;
  return true;
}

void Executor::InlineOutcome(const void* function, bool completed) {
  const auto found = timings_.find(function);
  if (found == timings_.end()) {
    return;
  }
  FunctionTiming& timing = found->second;
  if (completed) {
    timing.misses = 0;
    return;
  }
  timing.misses = std::min(timing.misses + 1, kMaxSkipShift);
  timing.skip = (1u << timing.misses) - 1;
}

std::chrono::nanoseconds Executor::InlineBudget(const void* function) const {
  const auto found = timings_.find(function);
  if (found == timings_.end()) {
    return queue_->spin;
  }
  const std::chrono::nanoseconds wanted = found->second.expected * 3 / 2 + kInlineMargin;
  if (wanted > spin_limit_) {
    return std::chrono::nanoseconds{0};
  }
  return std::max<std::chrono::nanoseconds>(queue_->spin, wanted);
}

void Executor::Learn(const void* function, std::chrono::nanoseconds duration) {
  const std::chrono::nanoseconds clipped = std::min(duration, spin_limit_ * kTimingClip);
  if (const auto found = timings_.find(function); found != timings_.end()) {
    std::chrono::nanoseconds& expected = found->second.expected;
    expected += (clipped - expected) / (clipped < expected ? kTimingFallWeight : kTimingWeight);
    return;
  }
  if (timings_.size() >= kMaxTimings) {
    timings_.clear();
  }
  timings_.emplace(function, FunctionTiming{clipped});
}

bool Executor::InlineSliceLeft() {
  const auto now = std::chrono::steady_clock::now();
  if (queue_->turns != inline_turn_) {
    inline_turn_ = queue_->turns;
    inline_since_ = now;
  }
  // Consegnato al prossimo giro dell'event loop: lì inizia un nuovo intervallo.
  if (!PostTurnMarker()) {
    return false;
  }
  return now - inline_since_ < kInlineSlice;
}

bool Executor::PostTurnMarker() {
  if (!queue_->turn_posted) {
    if (channel_.NonBlockingCall(&turn_marker) != napi_ok) {
      return false;
    }
    queue_->turn_posted = true;
  }
  return true;
}

void Executor::AwaitInline(Napi::Env env, uint64_t finished, std::chrono::nanoseconds budget, const void* function) {
  AwaitUntilChanged(queue_->finished, finished, budget);
  std::vector<ExecutorJob> jobs;
  {
    std::scoped_lock lock(queue_->mutex);
    if (queue_->awaited_done) {
      queue_->awaited_done = false;
      jobs.swap(queue_->done);
    } else {
      // Scaduta: il thread nativo la notificherà con la TSFN.
      queue_->awaited = 0;
    }
  }
  if (jobs.empty()) {
    InlineOutcome(function, false);
    return;
  }
  inline_completed_++;
  // Prima di Deliver, che aggiorna la durata tipica (e può svuotare la tabella).
  InlineOutcome(function, true);
  // Siamo dentro fn.callOn(): un errore inatteso di Deliver diventa
  // un'eccezione non gestita al prossimo giro dell'event loop, non
  // un'eccezione di callOn.
  if (std::optional<Napi::Error> error = Deliver(env, std::move(jobs)); error && !deferred_error_) {
    deferred_error_ = std::move(error);
    PostTurnMarker();
  }
}

std::optional<Napi::Error> Executor::Deliver(Napi::Env env, std::vector<ExecutorJob>&& jobs) {
  if (jobs.empty()) {
    return std::nullopt;
  }
  std::optional<Napi::Error> first_error;
  {
    struct DeliveringGuard {
      bool& flag;
      bool previous;
      ~DeliveringGuard() { flag = previous; }
    } guard{delivering_, std::exchange(delivering_, true)};
    for (ExecutorJob& job : jobs) {
      std::unique_ptr<FFIFunction::PreparedCall> call = std::move(job.call);
      pending_--;
      completed_++;
      Learn(call->Function(), call->RunDuration());
      try {
        call->Complete(env);
      } catch (const Napi::Error& e) {
        if (!first_error) {
          first_error = e;
        }
      } catch (...) {
        // Complete non solleva altro; un errore nativo inatteso non deve
        // impedire di completare le altre chiamate.
      }
    }
  }
  Settled(env);
  return first_error;
}

void Executor::Hold(Napi::Env env) {
  if (!held_) {
    held_ = true;
    channel_.Ref(env);
    Ref();
  }
}

void Executor::Settled(Napi::Env env) {
  if (pending_ != 0) {
    return;
  }
  if (held_) {
    held_ = false;
    // Durante la chiusura dell'environment Node-API può rifiutare l'unref:
    // non deve interrompere la consegna delle altre chiamate né la chiusura.
    try {
      channel_.Unref(env);
      Unref();
    } catch (const Napi::Error&) {
    }
  }
  if (closing_) {
    FinishClose(env);
  }
}

void Executor::FinishClose(Napi::Env env) {
  if (started_) {
    Stop(env);
  }
  if (closing_) {
    closing_->Resolve(env.Undefined());
    closing_.reset();
  }
}

// close(): rifiuta le nuove chiamate, completa quelle accettate, poi ferma il
// thread. Restituisce sempre la stessa Promise.
Napi::Value Executor::Close(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (close_promise_.IsEmpty()) {
    closed_ = true;
    Napi::Promise::Deferred deferred = Napi::Promise::Deferred::New(env);
    close_promise_ = Napi::Persistent(deferred.Promise().As<Napi::Object>());
    closing_.emplace(deferred);
    if (pending_ == 0) {
      FinishClose(env);
    }
  }
  return close_promise_.Value();
}

// _cancel(id, reason): toglie dalla coda una chiamata non ancora iniziata e ne
// rifiuta la Promise con `reason`. false se è già iniziata o conclusa.
Napi::Value Executor::Cancel(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsNumber()) {
    throw Napi::TypeError::New(env, "_cancel requires a job id");
  }
  const auto id = static_cast<uint64_t>(info[0].As<Napi::Number>().Int64Value());
  ExecutorJob job;
  {
    std::scoped_lock lock(queue_->mutex);
    const auto found =
      std::ranges::find_if(queue_->waiting, [id](const ExecutorJob& candidate) { return candidate.id == id; });
    if (found == queue_->waiting.end()) {
      return Napi::Boolean::New(env, false);
    }
    job = std::move(*found);
    queue_->waiting.erase(found);
  }
  pending_--;
  job.call->Reject(info.Length() > 1 ? info[1] : env.Undefined());
  Settled(env);
  return Napi::Boolean::New(env, true);
}

Napi::Value Executor::GetPending(const Napi::CallbackInfo& info) {
  return Napi::Number::New(info.Env(), static_cast<double>(pending_));
}

Napi::Value Executor::GetCompleted(const Napi::CallbackInfo& info) {
  return Napi::Number::New(info.Env(), static_cast<double>(completed_));
}

Napi::Value Executor::GetRunning(const Napi::CallbackInfo& info) {
  return Napi::Boolean::New(info.Env(), started_);
}

Napi::Value Executor::GetClosed(const Napi::CallbackInfo& info) {
  return Napi::Boolean::New(info.Env(), closed_);
}

Napi::Value Executor::GetInlineBudget(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsBigInt()) {
    throw Napi::TypeError::New(env, "_inlineBudget requires a function address (BigInt)");
  }
  bool lossless = false;
  const uint64_t address = info[0].As<Napi::BigInt>().Uint64Value(&lossless);
  const std::chrono::nanoseconds budget = InlineBudget(reinterpret_cast<const void*>(static_cast<uintptr_t>(address)));
  return Napi::Number::New(env, std::chrono::duration<double, std::micro>(budget).count());
}

Napi::Value Executor::GetInlineCompleted(const Napi::CallbackInfo& info) {
  return Napi::Number::New(info.Env(), static_cast<double>(inline_completed_));
}

Napi::Value Executor::GetLastJob(const Napi::CallbackInfo& info) {
  return Napi::Number::New(info.Env(), static_cast<double>(last_job_));
}

}  // namespace ctypes
