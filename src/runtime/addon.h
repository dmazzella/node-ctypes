#pragma once

#include "runtime/napi_fast.h"
#include "runtime/shared.h"

namespace ctypes {

class CTypesAddon : public Napi::Addon<CTypesAddon> {
 public:
  // Slot caldi del prologo/epilogo sincrono (RawFastCallGuard) sulla prima cache line:
  // GetLastError / errno catturati (parità Python ctypes), callback_epoch e budget
  // ScopelessCallbacks. Essendo instance data di un Napi::Addon sono per-environment
  // (effetto thread-local naturale senza `thread_local` o variabili globali).
  uint32_t captured_last_error = 0;  // DWORD-like (unsigned) per parity Win32
  int captured_errno = 0;            // errno è int in POSIX
  // GetLastError() di sistema lasciato dall'ultima chiamata esterna su questo
  // environment, ripristinato prima della successiva: tra le due il codice di
  // Node (es. il GC di V8) può cambiarlo, l'interprete di CPython no.
  uint32_t system_last_error = 0;
  // Callback JS in esecuzione su questo environment (thread JS): un callback
  // rilasciato mentre è diverso da zero può essere ancora richiamato dal codice
  // C in corso (es. qsort), quindi la sua closure resta fino al GC.
  uint32_t running_callbacks = 0;
  // Callback JS eseguiti su questo environment: una chiamata sincrona che lo vede
  // cambiare controlla che nessun buffer argomento sia stato staccato nel frattempo.
  uint64_t callback_epoch = 0;

 private:
  // Callback JS che possono ancora usare lo scope degli handle della chiamata
  // nativa sincrona in corso (ScopelessCallbacks).
  uint32_t scopeless_callbacks_ = 0;

 public:
  // Cache di handle V8 locali valida solo dentro lo HandleScope attivo di ScopelessCallbacks,
  // co-locata sulle prime due cache line accanto ai contatori di callback.
  uint64_t scopeless_cache_epoch = 0;
  uint64_t next_scopeless_cb_id = 0;
  uint64_t scopeless_last_cb_id = 0;
  napi_value scopeless_undef = nullptr;
  napi_value scopeless_last_fn = nullptr;

  // Constructors per le classi wrapper
  std::unique_ptr<Napi::FunctionReference> LibraryConstructor;
  std::unique_ptr<Napi::FunctionReference> FFIFunctionConstructor;
  std::unique_ptr<Napi::FunctionReference> CallbackConstructor;
  std::unique_ptr<Napi::FunctionReference> ThreadSafeCallbackConstructor;
  std::unique_ptr<Napi::FunctionReference> StructTypeConstructor;
  std::unique_ptr<Napi::FunctionReference> ArrayTypeConstructor;
  std::unique_ptr<Napi::FunctionReference> ExecutorConstructor;

  // Classe JS ArgumentError (Python ctypes.ArgumentError), registrata da lib/index.js.
  Napi::FunctionReference argument_error_ctor;
  // Gli ephemeron JS (WeakMap) permettono a un hook di riferirsi al proprio handle senza radicare un ciclo.
  Napi::ObjectReference errcheck_owners;
  Napi::FunctionReference errcheck_owner_set;
  Napi::FunctionReference errcheck_owner_delete;

  // %TypedArray%.prototype.at e il getter DataView.prototype.byteLength, presi
  // all'avvio: lanciano TypeError per una vista staccata o fuori dai limiti
  // (IsUnusableEmptyMemory, solo per la memoria di lunghezza zero).
  Napi::FunctionReference typed_array_at;
  Napi::FunctionReference data_view_byte_length;
  // SharedArrayBuffer, Buffer e Buffer.from, presi all'avvio: il Buffer in cui
  // una chiamata sincrona restituisce una struct è una vista su uno
  // SharedArrayBuffer, che non si può staccare (FFIFunction::NewResultBuffer).
  Napi::FunctionReference shared_array_buffer_ctor;
  Napi::FunctionReference buffer_ctor;
  Napi::FunctionReference buffer_from;
  Napi::FunctionReference object_create;
  Napi::FunctionReference object_define_properties;
  // Chiave internalizzata "_buffer" per accessi frequenti in MarshalStructArg e StructType.
  Napi::Reference<Napi::Value> key_buffer;
  // Nome risorsa persistente per napi_create_async_work in CallWorker.
  Napi::Reference<Napi::String> async_resource_name;
  // Arena per-environment degli ScalarFastBox (zero TLS, refcounted sui box vivi).
  std::shared_ptr<napi_fast::ScalarBoxArena> scalar_box_arena = std::make_shared<napi_fast::ScalarBoxArena>();

  // Pool di snapshot per argomenti aggregati nei callback (non riusati, allineati a 8 byte).
  static constexpr size_t kCallbackSnapshotPoolSize = 8192;
  Napi::Reference<Napi::ArrayBuffer> callback_snapshot_pool;
  uint8_t* callback_snapshot_data = nullptr;
  size_t callback_snapshot_offset = 0;

  // Funzione d'ingresso (FFIFunction::FastEntry): il convertitore JS degli
  // argomenti extra che sono istanze SimpleCData native e la memoria condivisa
  // in cui scrive i loro valori C (8 byte per posizione extra), registrati da
  // lib/index.js (setEntryExtrasConverter).
  static constexpr size_t kEntryExtrasScratchSize = 80;
  Napi::FunctionReference entry_extras_converter;
  Napi::Reference<Napi::ArrayBuffer> entry_extras_scratch;
  const std::byte* entry_extras_bits = nullptr;
  uint32_t entry_conversion_depth = 0;
  // Sorgente temporanea durante _cloneAtAddress (solo thread JS sincrono):
  // evita l'allocazione di un Napi::External per ogni istanziazione di CFUNCTYPE(addr).
  const void* cloning_ffi_source = nullptr;
  const std::string* cloning_ffi_name = nullptr;
  bool cloning_ffi_has_name = false;
  napi_value creating_ffi_library = nullptr;

  CTypesAddon(Napi::Env env, Napi::Object exports);
  ~CTypesAddon();

  // Per la durata di una chiamata nativa sincrona dal thread JS (SimpleCall,
  // Call): i callback JS eseguiti dentro la chiamata creano i loro handle nello
  // scope V8 della chiamata esterna invece di aprirne uno (napi_open_handle_scope
  // alloca a ogni apertura), fino a kBudget callback, così che un ciclo C lungo
  // non accumuli handle. Una chiamata annidata (da un callback) ha il suo budget.
  // Solo questa classe tocca il contatore (scopeless_callbacks_).
  class ScopelessCallbacks {
   public:
    // kExhausted (1) distingue una chiamata sincrona attiva a budget esaurito da
    // nessuna chiamata sincrona attiva (0), così Callback::ReleaseResources rileva
    // sempre un frame FFI sincrono attivo anche oltre kBudget callback.
    static constexpr uint32_t kExhausted = 1;
    // 2048 callback x ~3 handle V8 ~= 48 KB temporanei liberati al ritorno della chiamata C:
    // copre cicli C come qsort(200) senza aprire HandleScope per invocazione, limitando loop infiniti.
    static constexpr uint32_t kBudget = 2048;
    static constexpr uint32_t kInitial = kExhausted + kBudget;
    explicit ScopelessCallbacks(CTypesAddon* addon) noexcept
      : addon_(addon), saved_(addon != nullptr ? addon->EnterScopelessCallbacks() : 0) {}
    ~ScopelessCallbacks() {
      if (addon_ != nullptr) {
        if (addon_->scopeless_callbacks_ != kInitial || saved_ != 0) [[unlikely]] {
          addon_->ClearScopelessCache();
        }
        addon_->scopeless_callbacks_ = saved_;
      }
    }
    ScopelessCallbacks(const ScopelessCallbacks&) = delete;
    ScopelessCallbacks& operator=(const ScopelessCallbacks&) = delete;

    // Dal thread JS, nel callback: true se può usare lo scope della chiamata
    // esterna (e ne consuma il budget), false se deve aprirne uno.
    [[nodiscard]] static bool Take(CTypesAddon* addon) noexcept {
      if (addon == nullptr || addon->scopeless_callbacks_ <= kExhausted) {
        return false;
      }
      if (addon->scopeless_callbacks_ == kInitial) [[unlikely]] {
        addon->ClearScopelessCache();
      }
      addon->scopeless_callbacks_--;
      return true;
    }

   private:
    CTypesAddon* addon_;
    uint32_t saved_;
  };

  [[nodiscard]] bool HasActiveSyncCall() const noexcept { return scopeless_callbacks_ != 0; }
  [[nodiscard]] uint32_t EnterScopelessCallbacks() noexcept {
    return std::exchange(scopeless_callbacks_, ScopelessCallbacks::kInitial);
  }
  void LeaveScopelessCallbacks(uint32_t saved) noexcept { scopeless_callbacks_ = saved; }
  void ClearScopelessCache() noexcept {
    ++scopeless_cache_epoch;
    scopeless_undef = nullptr;
    scopeless_last_cb_id = 0;
    scopeless_last_fn = nullptr;
  }
  [[nodiscard]] uint32_t SuspendScopelessCallbacks() noexcept { return std::exchange(scopeless_callbacks_, 0); }
  void ResumeScopelessCallbacks(uint32_t suspended, uint64_t epoch_before) noexcept {
    if (scopeless_cache_epoch != epoch_before) [[unlikely]] {
      ClearScopelessCache();
    }
    scopeless_callbacks_ = suspended;
  }

 private:
  // Oggetti da avvisare quando l'environment si chiude (thread JS) e se la
  // chiusura è iniziata.
  std::vector<std::weak_ptr<EnvClosingListener>> closing_listeners_;
  // Dimensione oltre la quale AddClosingListener toglie le voci scadute:
  // raddoppia a ogni pulizia, così N registrazioni costano O(N) in totale.
  size_t closing_listeners_prune_at_ = 64;
  bool env_closing_ = false;

  // ArrayBuffer dei Buffer restituiti da callback c_char_p / c_wchar_p /
  // c_void_p, tenuti vivi con l'addon (CPython: per la vita del processo),
  // una volta ciascuno.
  std::vector<Napi::ObjectReference> callback_results_;
  std::unordered_set<const void*> callback_result_data_;

 public:
  Napi::FunctionReference numeric_record_factory;
  Napi::FunctionReference aggregate_callback_factory;
  Napi::FunctionReference record_aggregate_write;
  Napi::FunctionReference funcptr_fallback_resolver;

  // Thread JS: registra un oggetto da avvisare alla chiusura dell'environment
  // (subito, se è già iniziata).
  void AddClosingListener(const std::shared_ptr<EnvClosingListener>& listener) {
    if (env_closing_) {
      listener->OnEnvClosing();
      return;
    }
    if (closing_listeners_.size() >= closing_listeners_prune_at_) {
      std::erase_if(closing_listeners_, [](const auto& entry) { return entry.expired(); });
      closing_listeners_prune_at_ = std::max<size_t>(64, closing_listeners_.size() * 2);
    }
    closing_listeners_.push_back(listener);
  }

  // Thread JS: il codice C può usare i byte di `buffer` dopo il ritorno del
  // callback che l'ha restituito; restano vivi finché l'addon esiste.
  void RetainCallbackResult(Napi::ArrayBuffer buffer) {
    const void* const data = buffer.Data();
    if (data == nullptr || callback_result_data_.contains(data)) {
      return;
    }
    callback_results_.push_back(Napi::Persistent(buffer.As<Napi::Object>()));
    callback_result_data_.insert(data);
  }

  // Thread JS, all'inizio della chiusura dell'environment (evento 'exit' del
  // processo, Executor::Abandon prima di attendere il proprio thread) o quando
  // un callback trova che JS
  // non può più essere eseguito (worker.terminate() con una callAsync nel
  // pool): i thread nativi che aspettano o aspetterebbero questo thread JS
  // vengono sbloccati con un risultato zero.
  void NotifyEnvClosing() noexcept {
    if (env_closing_) {
      return;
    }
    env_closing_ = true;
    for (const auto& entry : std::exchange(closing_listeners_, {})) {
      if (const auto listener = entry.lock()) {
        listener->OnEnvClosing();
      }
    }
  }

 private:
  // Helper functions esportate (metodi membro per InstanceMethod)
  Napi::Value LoadLibrary(const Napi::CallbackInfo& info);
  Napi::Value Alloc(const Napi::CallbackInfo& info);
  Napi::Value ReadValue(const Napi::CallbackInfo& info);
  Napi::Value WriteValue(const Napi::CallbackInfo& info);
  Napi::Value SizeOf(const Napi::CallbackInfo& info);
  Napi::Value AlignOf(const Napi::CallbackInfo& info);
  Napi::Value CreateCString(const Napi::CallbackInfo& info);
  Napi::Value ReadCString(const Napi::CallbackInfo& info);
  Napi::Value ReadWString(const Napi::CallbackInfo& info);
  Napi::Value PtrToBuffer(const Napi::CallbackInfo& info);
  Napi::Value AddressOf(const Napi::CallbackInfo& info);
  Napi::Value Memmove(const Napi::CallbackInfo& info);
  Napi::Value Memset(const Napi::CallbackInfo& info);
  Napi::Value ReadMemory(const Napi::CallbackInfo& info);
  Napi::Value WriteMemory(const Napi::CallbackInfo& info);
  Napi::Value DyldSharedCacheContains(const Napi::CallbackInfo& info);

  // Accesso a last-error / errno catturati a livello di modulo (parity Python ctypes)
  Napi::Value GetCapturedLastError(const Napi::CallbackInfo& info);
  Napi::Value SetCapturedLastError(const Napi::CallbackInfo& info);
  Napi::Value GetCapturedErrno(const Napi::CallbackInfo& info);
  Napi::Value SetCapturedErrno(const Napi::CallbackInfo& info);
  Napi::Value SetArgumentError(const Napi::CallbackInfo& info);
  Napi::Value SetNumericRecordFactory(const Napi::CallbackInfo& info);
  Napi::Value SetAggregateOwnershipHooks(const Napi::CallbackInfo& info);
  Napi::Value SetEntryExtrasConverter(const Napi::CallbackInfo& info);
  Napi::Value SetFuncPtrFallbackResolver(const Napi::CallbackInfo& info);
  Napi::Value AttachScalarBox(const Napi::CallbackInfo& info);
  Napi::Value RebindScalarBox(const Napi::CallbackInfo& info);
  Napi::Value InitNumericCall(const Napi::CallbackInfo& info);
  Napi::Value CompileExtraPic(const Napi::CallbackInfo& info);
  // checkArgument(index, type, value): FFIFunction::CheckArgument.
  Napi::Value CheckArgument(const Napi::CallbackInfo& info);
  Napi::Value GetCallbackPoolStats(const Napi::CallbackInfo& info);
};

}  // namespace ctypes
