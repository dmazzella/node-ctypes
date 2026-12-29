#include "callback/callback.h"

#include "abi/call_platform.h"
#include "callback/callback_common.h"
#include "runtime/addon.h"
#include "runtime/napi_fast.h"
#include "types/types.h"

namespace ctypes {
namespace {

constexpr std::string_view kEnvClosingError =
  "thread-safe callback called while its environment is closing; returned zero";

uintptr_t NativeContextAddress(Napi::Env env, const Napi::Value& value) {
  if (!value.IsBigInt()) {
    throw Napi::TypeError::New(env, "Native context addresses must be nonzero pointer-sized BigInts");
  }
  bool lossless = false;
  const uint64_t address = value.As<Napi::BigInt>().Uint64Value(&lossless);
  if (!lossless || address == 0 || address > UINTPTR_MAX) {
    throw Napi::RangeError::New(env, "Native context addresses must be nonzero pointer-sized BigInts");
  }
  return static_cast<uintptr_t>(address);
}

// Esegue la funzione JS sul thread host tracciando active_call per setNativeError.
void InvokeThreadSafeCallback(napi_env env,
                              napi_value raw_fn,
                              ThreadSafeCallbackData* data,
                              void** args,
                              void* ret,
                              const char* default_error,
                              PendingCallbackCall* call = nullptr) noexcept {
  struct ActiveCall {
    ThreadSafeCallbackData* data;
    PendingCallbackCall* previous;
    ~ActiveCall() noexcept { data->active_call = previous; }
  } active{data, std::exchange(data->active_call, call)};

  InvokeCallbackOnJsThread(env, raw_fn, data, args, ret, default_error, "ThreadSafeCallbackError");
}

bool DispatchThreadSafeCallback(Napi::Env env,
                                Napi::Function js_callback,
                                ThreadSafeCallbackData* data,
                                PendingCallbackCall* call) {
  if (call->claimed.exchange(true, std::memory_order_acq_rel)) {
    return false;
  }

  // Il thread chiamante è sbloccato in ogni caso, anche se la funzione JS non
  // può essere eseguita.
  struct Complete {
    ThreadSafeCallbackData* data;
    PendingCallbackCall* call;
    ~Complete() {
      {
        std::scoped_lock lock(data->pending_mutex);
        std::erase_if(data->pending, [this](const PendingCallback& pending) { return pending.get() == call; });
      }
      std::scoped_lock lock(call->mutex);
      call->done = true;
      call->cv.notify_one();
    }
  } complete{data, call};

  // Ambiente in chiusura, o callback rilasciato (anche dal GC) con chiamate
  // ancora in coda: nessun JS, risultato zero.
  if (static_cast<napi_env>(env) == nullptr || js_callback.IsEmpty() ||
      data->released.load(std::memory_order_acquire)) {
    ZeroCallbackReturn(*data, call->ret);
    return true;
  }
  InvokeThreadSafeCallback(static_cast<napi_env>(env), static_cast<napi_value>(js_callback), data, call->args,
                           call->ret, "Unknown error in thread-safe callback (external thread)", call);
  return true;
}

class NativeCallbackScope final {
 public:
  NativeCallbackScope(ThreadSafeCallbackData& data, PendingCallbackCall& call, bool foreign)
    : data_(data), call_(call) {
    data_.active_calls.fetch_add(1, std::memory_order_acq_rel);
    if (foreign && data_.native_context) {
      suspended_state_.emplace(data_.native_context->suspend());
    }
  }

  ~NativeCallbackScope() noexcept {
    // Anche uno stato sospeso nullo va ripristinato prima di impostare l'errore del chiamante.
    if (suspended_state_.has_value()) {
      data_.native_context->resume(*suspended_state_);
    }
    if (call_.native_error != nullptr && data_.native_context) {
      data_.native_context->on_error(call_.native_error);
    }
    data_.active_calls.fetch_sub(1, std::memory_order_acq_rel);
  }

  NativeCallbackScope(const NativeCallbackScope&) = delete;
  NativeCallbackScope& operator=(const NativeCallbackScope&) = delete;
  NativeCallbackScope(NativeCallbackScope&&) = delete;
  NativeCallbackScope& operator=(NativeCallbackScope&&) = delete;

 private:
  ThreadSafeCallbackData& data_;
  PendingCallbackCall& call_;
  std::optional<NativeCallbackContext::State> suspended_state_;
};
static_assert(!std::copyable<NativeCallbackScope> && !std::movable<NativeCallbackScope>);

}  // namespace

void ThreadSafeCallbackState::OnEnvClosing() noexcept {
  std::vector<PendingCallback> waiting;
  {
    std::scoped_lock lock(pending_mutex);
    env_closing = true;
    waiting.swap(pending);
  }
  if (!waiting.empty()) {
    try {
      RecordCallbackError(this, std::string(kEnvClosingError));
    } catch (...) {
      // Solo diagnostica: le chiamate vanno sbloccate comunque.
    }
  }
  for (const auto& call : waiting) {
    DispatchThreadSafeCallback(nullptr, Napi::Function(), this, call.get());
  }
}

void CallThreadSafeCallback(Napi::Env env,
                            Napi::Function js_callback,
                            ThreadSafeCallbackData* data,
                            PendingCallback* payload) {
  std::unique_ptr<PendingCallback> owner(payload);
  if (owner) {
    DispatchThreadSafeCallback(env, js_callback, data, owner->get());
  }
}

CTYPES_NOINLINE void DispatchThreadSafeSlow(ThreadSafeCallbackState* data,
                                            void* ret,
                                            void** args,
                                            bool host_thread) noexcept {
  // Thread esterno (o host con nativeContext): ogni invocazione ha il proprio
  // stato, così chiamate concorrenti o rientranti ricevono ciascuna il proprio risultato.
  try {
    const auto lifetime = data->shared_from_this();
    auto call = std::make_shared<PendingCallbackCall>(args, ret);
    NativeCallbackScope context(*data, *call, !host_thread);

    if (host_thread) {
      InvokeThreadSafeCallback(data->raw_env, nullptr, data, args, ret, "Unknown error in thread-safe callback",
                               call.get());
      return;
    }
    auto payload = std::make_unique<PendingCallback>(call);
    bool closing = false;
    {
      // Sotto lo stesso lock di OnEnvClosing: una chiamata accodata prima della
      // chiusura viene completata da lì, una successiva non attende.
      std::scoped_lock lock(data->pending_mutex);
      closing = data->env_closing;
      if (!closing) {
        data->pending.push_back(call);
      }
    }
    if (closing) {
      RecordCallbackError(data, std::string(kEnvClosingError));
      ZeroCallbackReturn(*data, ret);
      return;
    }
    // Fino alla risposta: un'attesa in linea del thread JS si interrompe.
    const AwaitingJsThread awaiting;
    bool acquired = false;
    {
      // Sotto lo stesso mutex di ReleaseResources: la TSFN non può chiudersi tra
      // il controllo e l'acquisizione di questo thread.
      std::scoped_lock lock(data->tsfn_mutex);
      acquired = data->tsfn_open && data->tsfn.Acquire() == napi_ok;
    }
    if (!acquired) {
      // Rilasciato nel frattempo: nessun JS, risultato zero.
      DispatchThreadSafeCallback(nullptr, Napi::Function(), data, call.get());
    } else {
      const napi_status status = QueueAcquiredCallback(data->tsfn, payload);
      if (status != napi_ok) {
        DispatchThreadSafeCallback(nullptr, Napi::Function(), data, call.get());
        RecordCallbackError(data, status == napi_closing ? std::string(kEnvClosingError)
                                                         : std::format("Failed to queue callback (napi_status: {})",
                                                                       static_cast<int>(status)));
      } else if (data->native_context && data->native_context->notify != nullptr) {
        data->native_context->notify();
      }
    }

    std::unique_lock lock(call->mutex);
    call->cv.wait(lock, [&call] { return call->done; });
  } catch (...) {
    ZeroCallbackReturn(*data, ret);
    try {
      RecordCallbackError(data, "out of memory");
    } catch (...) {
    }
  }
}

// Handler per ThreadSafeCallback
void DispatchThreadSafeNative(ThreadSafeCallbackState* data, void* ret, void** args) noexcept {
  if (data->released.load(std::memory_order_acquire)) [[unlikely]] {
    ZeroCallbackReturn(*data, ret);
    return;
  }

  const bool host_thread = SameThreadId(CurrentThreadId(), data->thread_id);
  if (host_thread && !data->native_context) [[likely]] {
    // Percorso veloce: chiamata diretta sul thread host senza nativeContext.
    InvokeCallbackOnJsThread(data->raw_env, nullptr, data, args, ret, "Unknown error in thread-safe callback",
                             "ThreadSafeCallbackError");
    return;
  }
  DispatchThreadSafeSlow(data, ret, args, host_thread);
}

void ThreadSafeClosureHandler(void* ret, void** args, void* user_data) noexcept {
  DispatchThreadSafeNative(static_cast<ThreadSafeCallbackState*>(user_data), ret, args);
}

Napi::Function ThreadSafeCallback::GetClass(Napi::Env env) {
  return DefineClass(env, "ThreadSafeCallback",
                     {
                       InstanceMethod("getPointer", &ThreadSafeCallback::GetPointer),
                       InstanceAccessor("pointer", &ThreadSafeCallback::GetPointer, nullptr),
                       InstanceMethod("release", &ThreadSafeCallback::Release),
                       InstanceMethod("setErrorHandler", &ThreadSafeCallback::SetErrorHandler),
                       InstanceMethod("_setObjectResultConverter", &ThreadSafeCallback::SetObjectResultConverter),
                       InstanceMethod("_setSlabNotifier", &ThreadSafeCallback::SetSlabNotifier),
                       InstanceMethod("getLastError", &ThreadSafeCallback::GetLastError),
                       InstanceMethod("ref", &ThreadSafeCallback::Ref),
                       InstanceMethod("unref", &ThreadSafeCallback::Unref),
                       InstanceMethod("setNativeError", &ThreadSafeCallback::SetNativeError),
                       InstanceMethod("drain", &ThreadSafeCallback::Drain),
                     });
}

ThreadSafeCallback::ThreadSafeCallback(const Napi::CallbackInfo& info) : Napi::ObjectWrap<ThreadSafeCallback>(info) {
  Napi::Env env = info.Env();

  if (info.Length() < 3) {
    Napi::TypeError::New(env, "ThreadSafeCallback requires function, returnType, argTypes")
      .ThrowAsJavaScriptException();
    return;
  }

  if (!info[0].IsFunction()) {
    Napi::TypeError::New(env, "First argument must be a function").ThrowAsJavaScriptException();
    return;
  }

  data_ = std::make_shared<ThreadSafeCallbackState>();
  data_->thread_id = CurrentThreadId();
  data_->addon = env.GetInstanceData<CTypesAddon>();
  const Napi::Function js_func = PrepareCallbackFunction(info, *data_);
  data_->js_function_ref = Napi::Persistent(js_func);
  data_->buffer_allocator_ref = CallbackBufferAllocator(info, *data_);

  if (info.Length() > 5 && !info[5].IsUndefined()) {
    if (!info[5].IsObject() || info[5].IsNull()) {
      throw Napi::TypeError::New(env, "nativeContext must contain suspend, resume and onError addresses");
    }
    const auto context = info[5].As<Napi::Object>();
    NativeCallbackContext native_context{
      .suspend = reinterpret_cast<NativeCallbackContext::Suspend>(NativeContextAddress(env, context.Get("suspend"))),
      .resume = reinterpret_cast<NativeCallbackContext::Resume>(NativeContextAddress(env, context.Get("resume"))),
      .on_error =
        reinterpret_cast<NativeCallbackContext::ErrorHandler>(NativeContextAddress(env, context.Get("onError"))),
    };
    const auto notify = context.Get("notify");
    if (!notify.IsUndefined()) {
      native_context.notify = reinterpret_cast<NativeCallbackContext::Notify>(NativeContextAddress(env, notify));
    }
    data_->native_context = native_context;
  }

  if (!data_->PrepareSignature(env)) {
    return;
  }

  closure_slot_ = std::make_shared<aotffi::SlotHandle>();
  if (!data_->AllocateClosureInto(*closure_slot_)) {
    closure_slot_.reset();
    Napi::Error::New(env, "Failed to allocate FFI closure").ThrowAsJavaScriptException();
    return;
  }

  bool committed = false;
  struct Rollback {
    ThreadSafeCallback* self;
    bool& committed;
    ~Rollback() noexcept {
      if (!committed) {
        if (self->closure_slot_) {
          self->closure_slot_->reset();
        }
        try {
          self->ReleaseResources();
        } catch (...) {
        }
      }
    }
  } rollback{this, committed};

  // Crea ThreadSafeFunction: il finalizzatore tiene vivi sia lo stato sia lo slot
  // closure finché la coda non è svuotata, anche se il wrapper è già stato raccolto dal GC.
  struct TsfnOwner {
    std::shared_ptr<ThreadSafeCallbackState> state;
    std::shared_ptr<aotffi::SlotHandle> closure_slot;
  };
  auto owner = std::make_unique<TsfnOwner>(TsfnOwner{data_, closure_slot_});
  data_->tsfn = ThreadSafeCallbackFunction::New(
    env, js_func, "ThreadSafeCallback",
    0,  // Unlimited queue
    1,  // Initial thread count
    static_cast<ThreadSafeCallbackData*>(data_.get()),
    [](Napi::Env, TsfnOwner* owner, ThreadSafeCallbackData*) {
      {
        std::scoped_lock lock(owner->state->tsfn_mutex);
        owner->state->tsfn_open = false;
      }
      delete owner;
    },
    owner.get());
  owner.release();
  data_->tsfn_open = true;

  if (!data_->ActivateClosureSlot(*closure_slot_, ThreadSafeClosureHandler, data_.get(), data_)) {
    Napi::Error::New(env, "Failed to prepare FFI closure").ThrowAsJavaScriptException();
    return;
  }

  if (data_->addon != nullptr) {
    data_->addon->AddClosingListener(data_);
  }

  InstallCallbackPointerProperty(info, data_->code_ptr);

  // Registrato per ultimo prima del commit (solo se un setter rientrante non ha già
  // chiamato release()): Napi::Env::CleanupHook non è RAII e i cleanup hook girano in
  // ordine inverso, quindi su worker.terminate() sblocca subito i thread nativi in
  // attesa prima che l'environment chiuda la TSFN.
  if (!data_->released.load(std::memory_order_acquire)) {
    cleanup_hook_ = env.AddCleanupHook(&ThreadSafeCallback::EnvCleanup, this);
    cleanup_hook_active_ = !cleanup_hook_.IsEmpty();
  }
  committed = true;
}

ThreadSafeCallback::~ThreadSafeCallback() {
  ReleaseResources();
}

void ThreadSafeCallback::EnvCleanup(ThreadSafeCallback* callback) {
  callback->cleanup_hook_active_ = false;
  if (callback->data_) {
    if (callback->data_->addon != nullptr) {
      callback->data_->addon->NotifyEnvClosing();
    } else {
      callback->data_->OnEnvClosing();
    }
  }
}

void ThreadSafeCallback::ReleaseResources() {
  if (std::exchange(cleanup_hook_active_, false)) {
    cleanup_hook_.Remove(Env());
  }
  if (data_ && !data_->released.exchange(true)) {
    // Le invocazioni successive trovano il callback rilasciato e restituiscono
    // zero; la closure resta valida finché lo stato non viene distrutto.
    {
      std::scoped_lock lock(data_->tsfn_mutex);
      if (std::exchange(data_->tsfn_open, false)) {
        data_->tsfn.Release();
      }
    }
    ResetCallbackRefs(*data_);
    data_->ResetSlabRefs();
  }
}

Napi::Value ThreadSafeCallback::SetErrorHandler(const Napi::CallbackInfo& info) {
  return CallbackSetErrorHandler(info, data_.get(), "ThreadSafeCallback has been released");
}

Napi::Value ThreadSafeCallback::SetObjectResultConverter(const Napi::CallbackInfo& info) {
  return CallbackSetObjectResultConverter(info, data_.get(), "ThreadSafeCallback has been released");
}

Napi::Value ThreadSafeCallback::SetSlabNotifier(const Napi::CallbackInfo& info) {
  return CallbackSetSlabNotifier(info, data_.get(), "ThreadSafeCallback has been released");
}

Napi::Value ThreadSafeCallback::GetLastError(const Napi::CallbackInfo& info) {
  return CallbackGetLastError(info, data_.get());
}

Napi::Value ThreadSafeCallback::GetPointer(const Napi::CallbackInfo& info) {
  return CallbackGetPointer(info, data_.get(), "ThreadSafeCallback has been released");
}

// ref() / unref(): come i timer di Node, una callback referenziata (default)
// tiene vivo l'event loop; unref() lascia terminare il processo quando non
// resta altro da fare, mentre le chiamate dai thread continuano ad arrivare
// finché il loop è vivo. Solo dal main thread.
Napi::Value ThreadSafeCallback::Ref(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (!data_ || data_->released.load()) {
    Napi::Error::New(env, "ThreadSafeCallback has been released").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  data_->tsfn.Ref(env);
  return info.This();
}

Napi::Value ThreadSafeCallback::Unref(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (!data_ || data_->released.load()) {
    Napi::Error::New(env, "ThreadSafeCallback has been released").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  data_->tsfn.Unref(env);
  return info.This();
}

Napi::Value ThreadSafeCallback::Release(const Napi::CallbackInfo& info) {
  if (data_ && data_->native_context && data_->active_calls.load(std::memory_order_acquire) != 0) {
    throw Napi::Error::New(info.Env(), "Cannot release a native-context callback while calls are active");
  }
  ReleaseResources();
  // `pointer` (proprietà dell'istanza, lettura rapida) lascia il posto
  // all'accessor del prototipo, che lancia per un callback rilasciato.
  info.This().As<Napi::Object>().Delete("pointer");
  return info.Env().Undefined();
}

Napi::Value ThreadSafeCallback::SetNativeError(const Napi::CallbackInfo& info) {
  const auto env = info.Env();
  if (!data_ || data_->released.load()) {
    throw Napi::Error::New(env, "ThreadSafeCallback has been released");
  }
  if (!data_->native_context || data_->active_call == nullptr) {
    throw Napi::Error::New(env, "setNativeError requires an active native-context callback");
  }
  if (data_->active_call->native_error != nullptr) {
    throw Napi::Error::New(env, "A native error is already set for this callback invocation");
  }
  data_->active_call->native_error =
    reinterpret_cast<void*>(NativeContextAddress(env, info.Length() > 0 ? info[0] : env.Undefined()));
  return env.Undefined();
}

Napi::Value ThreadSafeCallback::Drain(const Napi::CallbackInfo& info) {
  if (!data_ || data_->released.load()) {
    throw Napi::Error::New(info.Env(), "ThreadSafeCallback has been released");
  }
  std::vector<PendingCallback> pending;
  {
    std::scoped_lock lock(data_->pending_mutex);
    pending = data_->pending;
  }
  size_t count = 0;
  const CTypesAddon::ScopelessCallbacks scopeless(data_->addon);
  const auto fn = data_->js_function_ref.Value();
  for (const auto& call : pending) {
    if (DispatchThreadSafeCallback(info.Env(), fn, data_.get(), call.get())) {
      ++count;
    }
  }
  return Napi::Number::New(info.Env(), static_cast<double>(count));
}

}  // namespace ctypes
