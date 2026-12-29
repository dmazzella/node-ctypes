#pragma once

#include <aotffi/callback.h>

#include "runtime/addon.h"
#include "runtime/shared.h"
#include "types/array.h"
#include "types/types.h"

namespace ctypes {

// Stato condiviso da Callback e ThreadSafeCallback: metadati della firma,
// riferimenti JS, pool di snapshot, stato di rilascio e diagnostica.
struct CallbackBaseData {
 private:
  aotffi::SlotHandle slot_;
  aotffi::CallbackSignature signature_;

 public:
  [[nodiscard]] bool PrepareSignature(Napi::Env env);
  [[nodiscard]] bool AllocateClosure() { return aotffi::AllocateCallbackSlot(slot_, code_ptr); }
  [[nodiscard]] bool AllocateClosureInto(aotffi::SlotHandle& external_slot) {
    return aotffi::AllocateCallbackSlot(external_slot, code_ptr);
  }
  void ReleaseClosure() noexcept { slot_.reset(); }
  [[nodiscard]] bool ActivateClosure(aotffi::NoexceptCallbackHandler handler,
                                     void* context,
                                     std::shared_ptr<void> strong_owner = {});
  [[nodiscard]] bool ActivateClosureSlot(aotffi::SlotHandle& external_slot,
                                         aotffi::NoexceptCallbackHandler handler,
                                         void* context,
                                         std::shared_ptr<void> strong_owner);

  void ResetSlabRefs() {
    use_slab_offsets = false;
    last_notified_slab_data = nullptr;
    if (!slab_notifier_ref.IsEmpty()) {
      slab_notifier_ref.Reset();
    }
    if (!last_notified_slab_ref.IsEmpty()) {
      last_notified_slab_ref.Reset();
    }
  }

  Napi::FunctionReference js_function_ref;
  Napi::FunctionReference object_result_converter_ref;
  Napi::FunctionReference buffer_allocator_ref;
  Napi::FunctionReference error_handler_ref;  // Error handler opzionale
  Napi::FunctionReference slab_notifier_ref;  // Notifica rotazione ArrayBuffer slab 8 KiB
  Napi::Reference<Napi::ArrayBuffer> last_notified_slab_ref;
  const uint8_t* last_notified_slab_data = nullptr;
  size_t slab_frame_bytes = 0;
  bool use_native_snapshot_pool = false;
  bool all_structs_slab_eligible = true;
  bool has_slab_struct = false;
  bool can_use_slab_offsets = false;
  bool use_slab_offsets = false;
  bool simple_args = false;  // <= 8 argomenti scalari raw, nessuno struct_info o scalar_buffer
  void* code_ptr = nullptr;
  napi_env raw_env = nullptr;
  CType return_type;
  std::shared_ptr<StructInfo> return_struct;  // non-null solo per ritorni struct/union by-value
  std::vector<TypeSpec> arg_types;            // primitivi o struct per valore
  std::atomic<bool> released{false};
  std::string last_error;  // Ultimo errore catturato
  std::mutex error_mutex;  // Protezione per last_error
  // Thread host che ha creato il callback, l'unico su cui può eseguire JS.
  FastThreadId thread_id{};
  // Environment del callback: conta le esecuzioni JS (CTypesAddon::callback_epoch).
  CTypesAddon* addon = nullptr;
  // Identificatore monotono per-environment per la cache di handle di ScopelessCallbacks (0 = rilasciato).
  uint64_t scopeless_id = 0;
};

inline void ZeroCallbackReturn(const CallbackBaseData& data, void* ret) noexcept {
  if (ret == nullptr) {
    return;
  }
  if (data.return_struct) [[unlikely]] {
    std::memset(ret, 0, data.return_struct->GetSize());
    return;
  }
  ZeroReturnValue(data.return_type, ret);
}

// Helper condivisi tra callback.cc e callback_threadsafe.cc.
Napi::Function PrepareCallbackFunction(const Napi::CallbackInfo& info, CallbackBaseData& data);
Napi::FunctionReference CallbackBufferAllocator(const Napi::CallbackInfo& info, CallbackBaseData& data);
Napi::Value CallbackSetSlabNotifier(const Napi::CallbackInfo& info, CallbackBaseData* data, const char* released_msg);
void RecordCallbackError(CallbackBaseData* data, std::string message);
void InvokeCallbackOnJsThread(napi_env env,
                              napi_value raw_fn,
                              CallbackBaseData* data,
                              void** args,
                              void* ret,
                              const char* default_error,
                              const char* warning_type) noexcept;

// ========================================================================
// Callback - Solo main thread, veloce, zero overhead
// ========================================================================

struct CallbackData : CallbackBaseData {
  // CFUNCTYPE(..., use_errno / use_last_error): il trampolino scambia errno /
  // GetLastError() con gli slot privati attorno alla funzione JS, come CPython.
  bool use_errno = false;
  bool use_last_error = false;
  // Invocata (per errore) da un altro thread: quel thread può trovarsi ancora
  // nel trampolino, che release() quindi non libera (lo libera il GC).
  std::atomic<bool> foreign_calls{false};
};

void DispatchCallback(CallbackData* data, void* ret, void** args) noexcept;
void OrdinaryClosureHandler(void* ret, void** args, void* user_data) noexcept;

class Callback : public Napi::ObjectWrap<Callback> {
 public:
  static Napi::Function GetClass(Napi::Env env);

  Callback(const Napi::CallbackInfo& info);
  ~Callback();

  Napi::Value GetPointer(const Napi::CallbackInfo& info);
  Napi::Value Release(const Napi::CallbackInfo& info);
  Napi::Value SetErrorHandler(const Napi::CallbackInfo& info);
  Napi::Value SetObjectResultConverter(const Napi::CallbackInfo& info);
  Napi::Value SetSlabNotifier(const Napi::CallbackInfo& info);
  Napi::Value GetLastError(const Napi::CallbackInfo& info);

 private:
  // Libera closure (subito se nessun callback JS è in esecuzione, from_js) e riferimenti.
  void ReleaseResources(bool from_js);
  std::shared_ptr<CallbackData> data_;
};

// ========================================================================
// ThreadSafeCallback - Supporta chiamate da qualsiasi thread
// ========================================================================

// Condiviso tra chiamante, lista delle chiamate pendenti e TSFN. args/ret sono validi
// solo fino al completamento; le consegne TSFN successive non devono piu accedervi.
struct PendingCallbackCall {
  PendingCallbackCall(void** call_args, void* call_ret) : args(call_args), ret(call_ret) {}
  PendingCallbackCall(const PendingCallbackCall&) = delete;
  PendingCallbackCall& operator=(const PendingCallbackCall&) = delete;

  void** args;
  void* ret;
  std::mutex mutex;
  std::condition_variable cv;
  bool done = false;
  std::atomic<bool> claimed{false};
  void* native_error = nullptr;
};
using PendingCallback = std::shared_ptr<PendingCallbackCall>;

struct NativeCallbackContext {
  using State = void*;
  using Error = void*;
  using Suspend = State (*)();
  using Resume = void (*)(State);
  using ErrorHandler = void (*)(Error);
  using Notify = void (*)();

  Suspend suspend;
  Resume resume;
  ErrorHandler on_error;
  Notify notify = nullptr;
};

struct ThreadSafeCallbackData : CallbackBaseData {
  std::optional<NativeCallbackContext> native_context;
  PendingCallbackCall* active_call = nullptr;  // Accessibile solo dal thread host Node.
  std::atomic<size_t> active_calls{0};
  std::mutex pending_mutex;
  std::vector<PendingCallback> pending;
};

// Eseguita sul main thread per ogni chiamata in coda (env nullo quando la
// coda viene svuotata alla chiusura dell'environment).
void CallThreadSafeCallback(Napi::Env env,
                            Napi::Function js_callback,
                            ThreadSafeCallbackData* data,
                            PendingCallback* call);

using ThreadSafeCallbackFunction =
  Napi::TypedThreadSafeFunction<ThreadSafeCallbackData, PendingCallback, CallThreadSafeCallback>;

// Il chiamante ha già acquisito il canale. Con napi_closing Node consuma
// l'acquisizione e l'handle non è più utilizzabile da questo thread.
template <typename Channel, typename Owner>
[[nodiscard]] constexpr napi_status QueueAcquiredCallback(Channel& channel, Owner& payload) {
  const napi_status status = channel.BlockingCall(payload.get());
  if (status == napi_ok) {
    static_cast<void>(payload.release());
  }
  if (status != napi_closing) {
    static_cast<void>(channel.Release());
  }
  return status;
}

// final: distrutta per tipo esatto (std::destroy_at), senza distruttore virtuale.
struct ThreadSafeCallbackState final : ThreadSafeCallbackData,
                                       EnvClosingListener,
                                       std::enable_shared_from_this<ThreadSafeCallbackState> {
  ThreadSafeCallbackFunction tsfn;
  // Protegge tsfn_open: un thread esterno acquisisce la TSFN solo mentre il
  // wrapper ne tiene il riferimento iniziale, così release() non può
  // chiuderla tra il controllo e la BlockingCall di quel thread.
  std::mutex tsfn_mutex;
  // TSFN creata e non ancora rilasciata dal wrapper né finalizzata.
  bool tsfn_open = false;
  // Environment in chiusura (sotto pending_mutex): le invocazioni da altri
  // thread restituiscono zero invece di attendere il thread JS.
  bool env_closing = false;

  // Thread JS: completa con zero le invocazioni in attesa e rifiuta le successive.
  void OnEnvClosing() noexcept override;
};

void DispatchThreadSafeNative(ThreadSafeCallbackState* data, void* ret, void** args) noexcept;
void ThreadSafeClosureHandler(void* ret, void** args, void* user_data) noexcept;

class ThreadSafeCallback : public Napi::ObjectWrap<ThreadSafeCallback> {
 public:
  static Napi::Function GetClass(Napi::Env env);

  ThreadSafeCallback(const Napi::CallbackInfo& info);
  ~ThreadSafeCallback();

  Napi::Value GetPointer(const Napi::CallbackInfo& info);
  Napi::Value Release(const Napi::CallbackInfo& info);
  Napi::Value SetErrorHandler(const Napi::CallbackInfo& info);
  Napi::Value SetObjectResultConverter(const Napi::CallbackInfo& info);
  Napi::Value SetSlabNotifier(const Napi::CallbackInfo& info);
  Napi::Value GetLastError(const Napi::CallbackInfo& info);
  Napi::Value Ref(const Napi::CallbackInfo& info);
  Napi::Value Unref(const Napi::CallbackInfo& info);
  Napi::Value SetNativeError(const Napi::CallbackInfo& info);
  Napi::Value Drain(const Napi::CallbackInfo& info);

 private:
  static void EnvCleanup(ThreadSafeCallback* callback);
  // Rilascia riferimenti e TSFN: release() o GC del wrapper. La closure resta
  // allo stato condiviso: un thread esterno può trovarsi nel trampolino in
  // qualunque momento, quindi la liberano il GC del wrapper e il finalizzatore
  // della TSFN, distruggendo lo stato.
  void ReleaseResources();

  // Condiviso con il finalizzatore della TSFN: le chiamate già in coda usano i
  // dati anche dopo il GC del wrapper, mentre lo slot closure si ritira solo
  // quando sia il wrapper JS sia la TSFN hanno terminato (senza ciclo shared_ptr).
  std::shared_ptr<ThreadSafeCallbackState> data_;
  std::shared_ptr<aotffi::SlotHandle> closure_slot_;
  Napi::Env::CleanupHook<void (*)(ThreadSafeCallback*), ThreadSafeCallback> cleanup_hook_;
  bool cleanup_hook_active_ = false;
};

}  // namespace ctypes
