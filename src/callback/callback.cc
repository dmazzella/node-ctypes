#include "callback/callback.h"

#include "abi/call_platform.h"
#include "addon.h"
#include "runtime/napi_fast.h"
#include "types/types.h"

namespace ctypes {
// ========================================================================
// Performance: Small Buffer Optimization per callback args
// Evita heap allocation per callback comuni (≤8 argomenti)
// ========================================================================
static constexpr size_t kMaxInlineCallbackArgs = 8;

namespace {

// Risultato numerico (interi, float, double, size_t, long) di un callback con
// una sola lettura del valore JS (number o BigInt), come JSToC; false se non è
// number/BigInt o il tipo non è numerico (allora JSToC).
bool StoreNumberResult(const Napi::Value& result, CType type, void* destination) {
  if (!IsNumericCType(type)) {
    return false;
  }
  uint64_t bits = 0;
  const bool prefer_bigint = type == CType::CTYPES_INT64 || type == CType::CTYPES_UINT64 ||
                             type == CType::CTYPES_SIZE_T || type == CType::CTYPES_SSIZE_T ||
                             type == CType::CTYPES_LONG || type == CType::CTYPES_ULONG;
  if (prefer_bigint && napi_fast::TryBigIntWord(result, bits)) [[likely]] {
    // Ritorno intero a 64 bit / long / size_t: BigInt in JS con una sola chiamata N-API.
  } else if (double d; napi_fast::TryDouble(result, d)) [[likely]] {
    if (type == CType::CTYPES_DOUBLE) {
      StoreReturnValue(destination, d);
      return true;
    }
    if (type == CType::CTYPES_FLOAT) {
      StoreReturnValue(destination, static_cast<float>(d));
      return true;
    }
    if (type == CType::CTYPES_INT32) {
      if (int32_t v; TryExactInt(d, v)) [[likely]] {
        StoreReturnValue(destination, v);
        return true;
      }
    } else if (type == CType::CTYPES_UINT32) {
      if (uint32_t v; TryExactInt(d, v)) [[likely]] {
        StoreReturnValue(destination, v);
        return true;
      }
    }
    if (int64_t v; TryExactInt(d, v)) [[likely]] {
      bits = static_cast<uint64_t>(v);
    } else {
      bits = IntegerBitsFromDouble(result, d);
    }
  } else if (prefer_bigint || type == CType::CTYPES_FLOAT || type == CType::CTYPES_DOUBLE ||
             !napi_fast::TryBigIntWord(result, bits)) {
    return false;
  }
  switch (type) {
    case CType::CTYPES_INT8:
      StoreReturnValue(destination, static_cast<int8_t>(bits));
      break;
    case CType::CTYPES_UINT8:
      StoreReturnValue(destination, static_cast<uint8_t>(bits));
      break;
    case CType::CTYPES_INT16:
      StoreReturnValue(destination, static_cast<int16_t>(bits));
      break;
    case CType::CTYPES_UINT16:
      StoreReturnValue(destination, static_cast<uint16_t>(bits));
      break;
    case CType::CTYPES_INT32:
      StoreReturnValue(destination, static_cast<int32_t>(static_cast<uint32_t>(bits)));
      break;
    case CType::CTYPES_UINT32:
      StoreReturnValue(destination, static_cast<uint32_t>(bits));
      break;
    case CType::CTYPES_INT64:
      StoreReturnValue(destination, static_cast<int64_t>(bits));
      break;
    case CType::CTYPES_SIZE_T:
      StoreReturnValue(destination, static_cast<size_t>(bits));
      break;
    case CType::CTYPES_SSIZE_T:
      StoreReturnValue(destination, static_cast<ssize_t>(bits));
      break;
    case CType::CTYPES_LONG:
      StoreReturnValue(destination, static_cast<long>(bits));
      break;
    case CType::CTYPES_ULONG:
      StoreReturnValue(destination, static_cast<unsigned long>(bits));
      break;
    default:
      StoreReturnValue(destination, bits);
      break;
  }
  return true;
}

// Risultato oggetto di un callback c_char_p / c_wchar_p / c_void_p: il codice C
// riceve l'indirizzo dei suoi byte e può usarlo dopo il ritorno del callback.
// Come CPython (che tiene i bytes restituiti per tutta la vita del processo),
// l'ArrayBuffer di un Buffer resta vivo con l'addon; le altre viste (TypedArray,
// DataView, ArrayBuffer) non sono bytes e vengono rifiutate.
CTYPES_NOINLINE void RetainPointerResult(const Napi::Value& result, CType type, CTypesAddon* addon) {
  // Per CTYPES_POINTER (c_void_p) un Buffer non è mai valido: anche tramite
  // Library.callback() va rifiutato come in callback-conversions.js. Per
  // CTYPES_STRING / CTYPES_WSTRING il layer JS converte una stringa in Buffer.
  // IsBuffer() è vero per ogni vista (TypedArray, DataView): i bytes sono solo
  // un Uint8Array (Buffer compreso).
  const bool is_view = result.IsTypedArray();
  if (is_view && type != CType::CTYPES_POINTER && result.As<Napi::TypedArray>().TypedArrayType() == napi_uint8_array) {
    if (addon != nullptr) {
      addon->RetainCallbackResult(result.As<Napi::Uint8Array>().ArrayBuffer());
    }
    return;
  }
  if (!is_view && !result.IsDataView() && !result.IsArrayBuffer()) {
    return;
  }
  if (type == CType::CTYPES_POINTER) {
    throw Napi::TypeError::New(result.Env(), "cannot be converted to pointer");
  }
  throw Napi::TypeError::New(
    result.Env(),
    std::format("{} expected instead of {} instance",
                type == CType::CTYPES_STRING ? "bytes or integer address" : "unicode string or integer address",
                JSTypeName(result)));
}

bool StoreJSCallbackResult(const Napi::Value& result, const CallbackBaseData& data, void* destination) {
  if (data.return_struct) [[unlikely]] {
    const size_t size = data.return_struct->GetSize();
    const std::optional<std::span<uint8_t>> bytes = MemoryBytes(result);
    if (!bytes || bytes->size() < size) {
      throw Napi::TypeError::New(result.Env(),
                                 std::format("Callback struct return value must provide at least {} bytes", size));
    }
    if (size > 0) {
      std::memcpy(destination, bytes->data(), size);
    }
    return true;
  }
  const CType type = data.return_type;
  if (StoreNumberResult(result, type, destination)) [[likely]] {
    return true;
  }
  if ((type == CType::CTYPES_STRING || type == CType::CTYPES_WSTRING || type == CType::CTYPES_POINTER) &&
      result.IsObject()) {
    RetainPointerResult(result, type, data.addon);
  }
  const size_t size = CTypeSize(type);
  if (ReturnStorageSize(type) == size) {
    return JSToC(result, type, std::span(static_cast<uint8_t*>(destination), size)) > 0;
  }
  std::array<uint8_t, sizeof(AbiWord)> bytes{};
  if (JSToC(result, type, std::span(bytes).first(size)) <= 0) {
    return false;
  }
  StoreNarrowIntegerValue(type, bytes.data(), destination);
  return true;
}

// Conversione inline degli argomenti scalari/puntatori comuni (evita CToJS cross-TU).
[[nodiscard]] CTYPES_ALWAYS_INLINE napi_value SimpleCallbackArgToJS(Napi::Env env, void* arg, CType type) {
  switch (type) {
    case CType::CTYPES_POINTER: {
      void* const ptr = LoadAs<void*>(arg);
      if (ptr == nullptr) [[unlikely]] {
        return env.Null();
      }
      return napi_fast::PointerBigInt(env, reinterpret_cast<uintptr_t>(ptr));
    }
    case CType::CTYPES_INT8:
      return napi_fast::Int32(env, LoadAs<int8_t>(arg));
    case CType::CTYPES_UINT8:
      return napi_fast::Uint32(env, LoadAs<uint8_t>(arg));
    case CType::CTYPES_INT16:
      return napi_fast::Int32(env, LoadAs<int16_t>(arg));
    case CType::CTYPES_UINT16:
      return napi_fast::Uint32(env, LoadAs<uint16_t>(arg));
    case CType::CTYPES_BOOL:
      return Napi::Boolean::New(env, LoadAs<uint8_t>(arg) != 0);
    case CType::CTYPES_INT32:
      return napi_fast::Int32(env, LoadAs<int32_t>(arg));
    case CType::CTYPES_UINT32:
      return napi_fast::Uint32(env, LoadAs<uint32_t>(arg));
    case CType::CTYPES_INT64:
      return napi_fast::Int64BigInt(env, LoadAs<int64_t>(arg));
    case CType::CTYPES_UINT64:
      return napi_fast::PointerBigInt(env, LoadAs<uint64_t>(arg));
    case CType::CTYPES_SIZE_T:
      return napi_fast::PointerBigInt(env, static_cast<uint64_t>(LoadAs<size_t>(arg)));
    case CType::CTYPES_SSIZE_T:
      return napi_fast::Int64BigInt(env, static_cast<int64_t>(LoadAs<ssize_t>(arg)));
    case CType::CTYPES_LONG:
      return napi_fast::Int64BigInt(env, static_cast<int64_t>(LoadAs<long>(arg)));
    case CType::CTYPES_ULONG:
      return napi_fast::PointerBigInt(env, static_cast<uint64_t>(LoadAs<unsigned long>(arg)));
    case CType::CTYPES_DOUBLE:
      return napi_fast::Double(env, LoadAs<double>(arg));
    case CType::CTYPES_FLOAT:
      return napi_fast::Double(env, static_cast<double>(LoadAs<float>(arg)));
    default:
      return CToJS(env, arg, type);
  }
}

// Argomento di un callback: i primitivi con CToJS, le struct per valore come
// copia in un Buffer o Uint8Array dal pool nativo (la memoria ABI vale solo
// durante la chiamata), che il layer JS avvolge in un'istanza della classe.
[[nodiscard]] Napi::Value CallbackArgToJS(Napi::Env env,
                                          void* arg,
                                          const TypeSpec& type,
                                          const Napi::FunctionReference& allocator,
                                          bool use_native_pool,
                                          CTypesAddon* addon) {
  if (type.struct_info || type.scalar_buffer) {
    const size_t size = type.struct_info ? type.struct_info->GetSize() : CTypeSize(type.type);
    // Pool nativo C++ per struct funzionali non sovra-allineate: evita il round-trip C++ -> JS.
    if (use_native_pool && addon != nullptr && type.struct_info && type.struct_info->GetAlignment() <= 8 &&
        size <= CTypesAddon::kCallbackSnapshotPoolSize / 4) {
      Napi::ArrayBuffer pool;
      bool need_fresh = addon->callback_snapshot_pool.IsEmpty() ||
                        addon->callback_snapshot_offset + size > CTypesAddon::kCallbackSnapshotPoolSize;
      if (!need_fresh) {
        pool = addon->callback_snapshot_pool.Value();
        need_fresh = pool.IsEmpty() || napi_fast::IsArrayBufferDetached(env, pool);
      }
      if (need_fresh) {
        pool = Napi::ArrayBuffer::New(env, CTypesAddon::kCallbackSnapshotPoolSize);
        addon->callback_snapshot_pool = Napi::Persistent(pool);
        addon->callback_snapshot_data = static_cast<uint8_t*>(pool.Data());
        addon->callback_snapshot_offset = 0;
      }
      const size_t offset = addon->callback_snapshot_offset;
      if (size > 0) {
        std::memcpy(addon->callback_snapshot_data + offset, arg, size);
      }
      addon->callback_snapshot_offset = (offset + size + 7) & ~size_t{7};
      return napi_fast::CreateUint8Array(env, pool, offset, size);
    }
    // Il pool JS allinea a 8 byte; i layout sovra-allineati mantengono l'allocatore nativo.
    if (!allocator.IsEmpty() && (!type.struct_info || type.struct_info->GetAlignment() <= 8)) {
      const napi_value size_arg = size <= UINT32_MAX
                                    ? static_cast<napi_value>(napi_fast::Uint32(env, static_cast<uint32_t>(size)))
                                    : static_cast<napi_value>(Napi::Number::New(env, static_cast<double>(size)));
      const Napi::Value value = napi_fast::CallRefInScope(env, allocator, {size_arg});
      if (!value.IsBuffer()) {
        throw Napi::TypeError::New(env, "Callback buffer allocator must return a Buffer");
      }
      const auto buffer = value.As<Napi::Buffer<uint8_t>>();
      if (buffer.Length() != size) {
        throw Napi::RangeError::New(env, "Callback buffer allocator returned a buffer of the wrong size");
      }
      if (size > 0) {
        std::memcpy(buffer.Data(), arg, size);
      }
      return buffer;
    }
    return Napi::Buffer<uint8_t>::Copy(env, static_cast<const uint8_t*>(arg), size);
  }
  return CToJS(env, arg, type.type);
}

// Fallback senza error handler: process.emitWarning(message, type).
void EmitCallbackWarning(Napi::Env env, const std::string& message, const char* type) {
  try {
    Napi::Value process = env.Global().Get("process");
    if (!process.IsObject()) {
      return;
    }
    Napi::Value emit_warning = process.As<Napi::Object>().Get("emitWarning");
    if (emit_warning.IsFunction()) {
      emit_warning.As<Napi::Function>().Call(process, {Napi::String::New(env, message), Napi::String::New(env, type)});
    }
  } catch (const std::exception&) {
    // Il warning è best-effort: non deve propagare dentro il frame C del callback.
  }
}

// Consegna il messaggio d'errore all'error handler installato (se presente) o
// come warning di processo.
void NotifyCallbackError(Napi::Env env,
                         CallbackBaseData* data,
                         const std::string& error_msg,
                         const char* warning_type) {
  RecordCallbackError(data, error_msg);
  if (!data->error_handler_ref.IsEmpty()) {
    try {
      data->error_handler_ref.Value().Call({Napi::String::New(env, error_msg)});
    } catch (...) {
      // Un errore dell'error handler non deve propagare nel frame C.
    }
  } else {
    EmitCallbackWarning(env, error_msg, warning_type);
  }
}

// Recupera l'eccezione JS pendente dopo una napi_call_function fallita.
CTYPES_NOINLINE void HandleCallbackCallFailure(Napi::Env env,
                                               napi_status call_status,
                                               CallbackBaseData* data,
                                               void* ret,
                                               const char* default_error,
                                               const char* warning_type) {
  std::string error_msg;
  if (env.IsExceptionPending()) {
    const Napi::Error err = env.GetAndClearPendingException();
    error_msg = err.Message();
  }
  const bool closing =
    call_status == napi_cannot_run_js || (error_msg.empty() && napi_fast::CannotRunJs(env, call_status));
  if (closing && data->addon != nullptr) {
    // worker.terminate() o chiusura: nessun JS potrà più essere eseguito. Le
    // invocazioni successive dei threadSafeCallback dell'environment tornano
    // subito zero invece di attendere ciascuna questo thread (una chiamata
    // callAsync nel pool che li invoca ritarderebbe la chiusura).
    data->addon->NotifyEnvClosing();
  }
  if (error_msg.empty()) {
    error_msg = default_error;
  }
  if (closing) {
    RecordCallbackError(data, error_msg);
  } else {
    NotifyCallbackError(env, data, error_msg, warning_type);
  }
  ZeroCallbackReturn(*data, ret);
}

}  // namespace

// Tipi di un callback (info[1] ritorno, info[2] argomenti): CType primitivi
// (convertiti con CToJS / JSToC) e struct/union per valore (argomenti e, per
// callback()/threadSafeCallback(), anche ritorno). Gli array non sono ammessi.
Napi::Function PrepareCallbackFunction(const Napi::CallbackInfo& info, CallbackBaseData& data) {
  CType& return_type = data.return_type;
  std::vector<TypeSpec>& arg_types = data.arg_types;
  Napi::Env env = info.Env();
  if (info[1].IsObject()) {
    TypeSpec ret_spec;
    try {
      ret_spec = TypeSpecFromJS(info[1]);
    } catch (const Napi::Error& e) {
      throw Napi::TypeError::New(env, std::format("Invalid return type: {}", e.Message()));
    }
    if (ret_spec.struct_info) {
      ret_spec.struct_info->Finalize();
      return_type = ret_spec.type;
      data.return_struct = std::move(ret_spec.struct_info);
    } else if (ret_spec.type == CType::CTYPES_VOID) {
      return_type = CType::CTYPES_VOID;
    } else {
      throw Napi::TypeError::New(env, "invalid result type for callback function");
    }
  } else {
    try {
      return_type = CTypeFromJS(info[1]);
    } catch (const Napi::Error& e) {
      throw Napi::TypeError::New(env, std::format("Invalid return type: {}", e.Message()));
    }
  }
  if (!info[2].IsArray()) {
    throw Napi::TypeError::New(env, "Third argument must be array of types");
  }
  const Napi::Array arr = info[2].As<Napi::Array>();
  const uint32_t count = arr.Length();
  if (info.Length() > 4 && (!info[4].IsArray() || info[4].As<Napi::Array>().Length() != count)) {
    throw Napi::TypeError::New(env, "scalar callback buffer flags must match the argument types");
  }
  arg_types.reserve(count);
  for (uint32_t i = 0; i < count; i++) {
    TypeSpec spec;
    try {
      spec = TypeSpecFromJS(arr.Get(i));
    } catch (const Napi::Error& e) {
      throw Napi::TypeError::New(env, std::format("Invalid argument type at index {}: {}", i, e.Message()));
    }
    if (spec.array_info) {
      throw Napi::TypeError::New(
        env,
        std::format("Invalid argument type at index {}: arrays are not supported in callbacks, use POINTER(T)", i));
    }
    if (info.Length() > 4 && info[4].IsArray()) {
      const Napi::Array buffers = info[4].As<Napi::Array>();
      const Napi::Value flag = buffers.Get(i);
      if (!flag.IsBoolean()) {
        throw Napi::TypeError::New(env, "scalar callback buffer flags must be boolean");
      }
      spec.scalar_buffer = flag.As<Napi::Boolean>().Value();
      if (spec.scalar_buffer && CTypeSize(spec.type) == 0) {
        throw Napi::TypeError::New(env, "scalar callback buffers require primitive argument types");
      }
    }
    arg_types.push_back(std::move(spec));
  }
  data.simple_args =
    arg_types.size() <= kMaxInlineCallbackArgs &&
    std::ranges::all_of(arg_types, [](const TypeSpec& s) { return !s.struct_info && !s.scalar_buffer; });
  const auto fn = info[0].As<Napi::Function>();
  if (data.return_struct) {
    const bool has_addresses = data.return_struct->HasAddressFields();
    if (data.addon != nullptr && !data.addon->aggregate_callback_factory.IsEmpty()) {
      const auto wrapped = data.addon->aggregate_callback_factory.Call(
        {fn, Napi::Number::New(env, static_cast<double>(data.return_struct->GetSize())),
         Napi::Boolean::New(env, has_addresses)});
      if (!wrapped.IsFunction()) {
        throw Napi::TypeError::New(env, "Aggregate callback factory must return a function");
      }
      return wrapped.As<Napi::Function>();
    }
    if (has_addresses) {
      throw Napi::TypeError::New(
        env, "Aggregate callback results that may contain pointers require the node-ctypes JS runtime");
    }
  }
  return fn;
}

Napi::FunctionReference CallbackBufferAllocator(const Napi::CallbackInfo& info, bool& use_native_pool) {
  use_native_pool = false;
  if (info.Length() <= 6 || info[6].IsUndefined()) {
    return {};
  }
  if (info[6].IsBoolean() && info[6].As<Napi::Boolean>().Value()) {
    use_native_pool = true;
    return {};
  }
  if (!info[6].IsFunction()) {
    throw Napi::TypeError::New(info.Env(), "Callback buffer allocator must be a function");
  }
  return Napi::Persistent(info[6].As<Napi::Function>());
}

void RecordCallbackError(CallbackBaseData* data, std::string message) {
  std::scoped_lock lock(data->error_mutex);
  data->last_error = std::move(message);
}

// Nucleo condiviso di esecuzione sul thread JS per Callback e ThreadSafeCallback:
// converte gli argomenti C -> JS, invoca la funzione JS, gestisce gli errori e
// converte il ritorno JS -> C nello slot ABI.
void InvokeCallbackOnJsThread(Napi::Env env,
                              const Napi::Function& fn,
                              CallbackBaseData* data,
                              void** args,
                              void* ret,
                              const char* default_error,
                              const char* warning_type) {
  // Callback JS in esecuzione (CTypesAddon::callback_epoch e
  // running_callbacks): conta anche il ritorno con un'eccezione.
  struct Running {
    CTypesAddon* addon;
    explicit Running(CTypesAddon* a) noexcept : addon(a) {
      if (addon != nullptr) {
        addon->callback_epoch++;
        ++addon->running_callbacks;
      }
    }
    ~Running() {
      if (addon != nullptr) {
        --addon->running_callbacks;
      }
    }
    Running(const Running&) = delete;
    Running& operator=(const Running&) = delete;
  } running{data->addon};
  // Dentro una chiamata nativa sincrona lo scope della chiamata esterna basta
  // (ScopelessCallbacks); altrimenti, o finito il budget, uno scope proprio.
  std::optional<Napi::HandleScope> scope;
  if (!CTypesAddon::ScopelessCallbacks::Take(data->addon)) {
    scope.emplace(env);
  }
  const size_t nargs = data->arg_types.size();

  // SBO: usa stack buffer per callback comuni, heap solo se necessario
  std::array<napi_value, kMaxInlineCallbackArgs> inline_args;
  std::vector<napi_value> heap_args;
  napi_value* js_args = inline_args.data();

  try {
    if (nargs > kMaxInlineCallbackArgs) [[unlikely]] {
      heap_args.resize(nargs);
      js_args = heap_args.data();
    }
    if (data->simple_args) [[likely]] {
      for (size_t i = 0; i < nargs; i++) {
        js_args[i] = SimpleCallbackArgToJS(env, args[i], data->arg_types[i].type);
      }
    } else {
      for (size_t i = 0; i < nargs; i++) {
        js_args[i] = CallbackArgToJS(env, args[i], data->arg_types[i], data->buffer_allocator_ref,
                                     data->use_native_snapshot_pool, data->addon);
      }
    }

    napi_value raw_result = nullptr;
    const napi_status call_status =
      napi_fast::CallFunctionStatus(env, napi_fast::Undefined(env), fn, nargs, js_args, raw_result);
    if (call_status != napi_ok) [[unlikely]] {
      HandleCallbackCallFailure(env, call_status, data, ret, default_error, warning_type);
      return;
    }

    // Converti risultato JS -> C direttamente nel buffer di ret, senza
    // heap-allocare un vettore temporaneo e memcpy in ogni invocazione.
    if (data->return_type != CType::CTYPES_VOID) {
      if (!StoreJSCallbackResult(Napi::Value(env, raw_result), *data, ret)) [[unlikely]] {
        ZeroCallbackReturn(*data, ret);
      }
    }
  } catch (const std::exception& e) {
    // Conversione di argomenti o risultato fallita (anche std::bad_alloc):
    // nessuna eccezione attraversa il frame C.
    try {
      NotifyCallbackError(env, data, e.what(), warning_type);
    } catch (...) {
    }
    ZeroCallbackReturn(*data, ret);
  } catch (...) {
    try {
      RecordCallbackError(data, "out of memory");
    } catch (...) {
    }
    ZeroCallbackReturn(*data, ret);
  }
}

// ========================================================================
// Callback - Solo main thread, semplice e veloce
// ========================================================================

void DispatchCallback(CallbackData* data, void* ret, void** args) {
  if (data->released.load(std::memory_order_acquire)) {
    ZeroCallbackReturn(*data, ret);
    return;
  }

  // Una Callback esegue JS solo sul thread che l'ha creata: chiamata da un
  // altro thread (es. una funzione C eseguita con callAsync che richiama il
  // puntatore) non può toccare V8. Per quei casi serve threadSafeCallback().
  if (CurrentThreadId() != data->thread_id) [[unlikely]] {
    data->foreign_calls.store(true, std::memory_order_release);
    try {
      RecordCallbackError(data,
                          "callback called from a thread other than the one that created it; use threadSafeCallback()");
    } catch (...) {
    }
    ZeroCallbackReturn(*data, ret);
    return;
  }

  if (!(data->use_errno || data->use_last_error) || data->addon == nullptr) [[likely]] {
    InvokeCallbackOnJsThread(data->js_function_ref.Env(), data->js_function_ref.Value(), data, args, ret,
                             "Unknown error in callback", "CallbackError");
    return;
  }
  // CPython _CallPythonObject: scambia errno / GetLastError() con gli slot
  // privati prima del corpo e di nuovo dopo.
  CTypesAddon* const addon = data->addon;
  const auto swap_slots = [data, addon] {
    if (data->use_errno) {
      addon->captured_errno = std::exchange(errno, addon->captured_errno);
    }
#ifdef _WIN32
    if (data->use_last_error) {
      const auto system = static_cast<uint32_t>(::GetLastError());
      ::SetLastError(static_cast<DWORD>(addon->captured_last_error));
      addon->captured_last_error = system;
    }
#endif
  };
  swap_slots();
  InvokeCallbackOnJsThread(data->js_function_ref.Env(), data->js_function_ref.Value(), data, args, ret,
                           "Unknown error in callback", "CallbackError");
  swap_slots();
}

Napi::Function Callback::GetClass(Napi::Env env) {
  return DefineClass(env, "Callback",
                     {
                       InstanceMethod("getPointer", &Callback::GetPointer),
                       InstanceAccessor("pointer", &Callback::GetPointer, nullptr),
                       InstanceMethod("release", &Callback::Release),
                       InstanceMethod("setErrorHandler", &Callback::SetErrorHandler),
                       InstanceMethod("getLastError", &Callback::GetLastError),
                     });
}

Callback::Callback(const Napi::CallbackInfo& info) : Napi::ObjectWrap<Callback>(info) {
  Napi::Env env = info.Env();

  if (info.Length() < 3) {
    Napi::TypeError::New(env, "Callback requires function, returnType, argTypes").ThrowAsJavaScriptException();
    return;
  }

  if (!info[0].IsFunction()) {
    Napi::TypeError::New(env, "First argument must be a function").ThrowAsJavaScriptException();
    return;
  }

  data_ = std::make_shared<CallbackData>();
  data_->thread_id = std::this_thread::get_id();
  data_->addon = env.GetInstanceData<CTypesAddon>();
  data_->js_function_ref = Napi::Persistent(PrepareCallbackFunction(info, *data_));
  data_->buffer_allocator_ref = CallbackBufferAllocator(info, data_->use_native_snapshot_pool);
  // info[7]: { use_errno, use_last_error } di un prototipo CFUNCTYPE / WINFUNCTYPE.
  if (info.Length() > 7 && info[7].IsObject()) {
    const Napi::Object flags = info[7].As<Napi::Object>();
    data_->use_errno = flags.Get("use_errno").ToBoolean().Value();
    data_->use_last_error = flags.Get("use_last_error").ToBoolean().Value();
  }

  if (!data_->PrepareSignature(env)) {
    return;
  }
  if (!data_->AllocateClosure()) {
    Napi::Error::New(env, "Failed to allocate FFI closure").ThrowAsJavaScriptException();
    return;
  }

  if (!data_->ActivateClosure(OrdinaryClosureHandler, data_.get(), data_)) {
    data_->ReleaseClosure();
    Napi::Error::New(env, "Failed to prepare FFI closure").ThrowAsJavaScriptException();
    return;
  }

  // Il cleanup del FunctionReference verrà fatto in Release() o nel distruttore
  // N-API gestisce automaticamente il GC in modo thread-safe

  // Imposta la proprietà pointer come BigInt (ottimizzazione per accesso frequente)
  Napi::Object obj = info.This().As<Napi::Object>();
  obj.Set("pointer", Napi::BigInt::New(env, reinterpret_cast<uint64_t>(data_->code_ptr)));
}

Callback::~Callback() {
  ReleaseResources(false);
  if (data_) {
    data_->ReleaseClosure();
  }
}

void Callback::ReleaseResources(bool from_js) {
  if (data_ && !data_->released.exchange(true)) {
    // release() da una funzione JS in esecuzione (anche di un altro callback):
    // il codice C in corso può richiamare questo trampolino, che resta valido
    // (restituisce zero senza eseguire JS) fino al GC del callback. Lo stesso
    // se un altro thread l'ha invocato: può trovarsi ancora nel trampolino.
    if (from_js && (data_->addon == nullptr || data_->addon->running_callbacks == 0) &&
        !data_->foreign_calls.load(std::memory_order_acquire)) {
      data_->ReleaseClosure();
    }
    if (!data_->js_function_ref.IsEmpty()) {
      data_->js_function_ref.Reset();
    }
    if (!data_->error_handler_ref.IsEmpty()) {
      data_->error_handler_ref.Reset();
    }
    data_->buffer_allocator_ref.Reset();
  }
}

Napi::Value Callback::GetPointer(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (!data_ || data_->released.load()) {
    Napi::Error::New(env, "Callback has been released").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  return Napi::BigInt::New(env, reinterpret_cast<uint64_t>(data_->code_ptr));
}

Napi::Value Callback::Release(const Napi::CallbackInfo& info) {
  ReleaseResources(true);
  // `pointer` (proprietà dell'istanza, lettura rapida) lascia il posto
  // all'accessor del prototipo, che lancia per un callback rilasciato.
  info.This().As<Napi::Object>().Delete("pointer");
  return info.Env().Undefined();
}

Napi::Value Callback::SetErrorHandler(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (!data_ || data_->released.load()) {
    Napi::Error::New(env, "Callback has been released").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  // null / undefined ripristina il warning di processo predefinito.
  if (info.Length() < 1 || info[0].IsNull() || info[0].IsUndefined()) {
    data_->error_handler_ref.Reset();
    return env.Undefined();
  }
  if (!info[0].IsFunction()) {
    Napi::TypeError::New(env, "Error handler must be a function").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  data_->error_handler_ref = Napi::Persistent(info[0].As<Napi::Function>());
  return env.Undefined();
}

Napi::Value Callback::GetLastError(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (!data_) {
    return env.Null();
  }

  std::scoped_lock lock(data_->error_mutex);
  if (data_->last_error.empty()) {
    return env.Null();
  }

  return Napi::String::New(env, data_->last_error);
}

}  // namespace ctypes
