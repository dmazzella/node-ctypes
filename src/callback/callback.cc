#include "callback/callback.h"

#include "abi/call_platform.h"
#include "callback/callback_common.h"
#include "marshal/scalar_raw.h"
#include "runtime/addon.h"
#include "runtime/napi_fast.h"
#include "types/types.h"

namespace ctypes {
// ========================================================================
// Performance: Small Buffer Optimization per callback args
// Evita heap allocation per callback comuni (≤8 argomenti)
// ========================================================================
static constexpr size_t kMaxInlineCallbackArgs = 8;

namespace {

[[nodiscard]] constexpr bool IsRawSimpleCallbackArgType(CType type) noexcept {
  switch (type) {
    case CType::CTYPES_BOOL:
    case CType::CTYPES_INT8:
    case CType::CTYPES_UINT8:
    case CType::CTYPES_INT16:
    case CType::CTYPES_UINT16:
    case CType::CTYPES_INT32:
    case CType::CTYPES_UINT32:
    case CType::CTYPES_INT64:
    case CType::CTYPES_UINT64:
    case CType::CTYPES_SIZE_T:
    case CType::CTYPES_SSIZE_T:
    case CType::CTYPES_LONG:
    case CType::CTYPES_ULONG:
    case CType::CTYPES_FLOAT:
    case CType::CTYPES_DOUBLE:
    case CType::CTYPES_POINTER:
    case CType::CTYPES_STRING:
      return true;
    default:
      return false;
  }
}

[[nodiscard]] CTYPES_ALWAYS_INLINE bool TryRawSimpleCallbackArgToJS(napi_env env,
                                                                    const void* arg,
                                                                    CType type,
                                                                    napi_value& out) noexcept {
  switch (type) {
    case CType::CTYPES_INT32:
      out = napi_fast::RawInt32(env, LoadAs<int32_t>(arg));
      return out != nullptr;
    case CType::CTYPES_UINT32:
      out = napi_fast::RawUint32(env, LoadAs<uint32_t>(arg));
      return out != nullptr;
    case CType::CTYPES_DOUBLE:
      out = napi_fast::RawDouble(env, LoadAs<double>(arg));
      return out != nullptr;
    case CType::CTYPES_FLOAT:
      out = napi_fast::RawDouble(env, static_cast<double>(LoadAs<float>(arg)));
      return out != nullptr;
    case CType::CTYPES_POINTER: {
      void* const ptr = LoadAs<void*>(arg);
      out = ptr == nullptr ? napi_fast::RawNull(env)
                           : napi_fast::RawUint64BigInt(env, static_cast<uint64_t>(reinterpret_cast<uintptr_t>(ptr)));
      return out != nullptr;
    }
    case CType::CTYPES_INT64:
      out = napi_fast::RawInt64BigInt(env, LoadAs<int64_t>(arg));
      return out != nullptr;
    case CType::CTYPES_UINT64:
      out = napi_fast::RawUint64BigInt(env, LoadAs<uint64_t>(arg));
      return out != nullptr;
    case CType::CTYPES_SIZE_T:
      out = napi_fast::RawUint64BigInt(env, static_cast<uint64_t>(LoadAs<size_t>(arg)));
      return out != nullptr;
    case CType::CTYPES_SSIZE_T:
      out = napi_fast::RawInt64BigInt(env, static_cast<int64_t>(LoadAs<ssize_t>(arg)));
      return out != nullptr;
    case CType::CTYPES_LONG:
      out = napi_fast::RawInt64BigInt(env, static_cast<int64_t>(LoadAs<long>(arg)));
      return out != nullptr;
    case CType::CTYPES_ULONG:
      out = napi_fast::RawUint64BigInt(env, static_cast<uint64_t>(LoadAs<unsigned long>(arg)));
      return out != nullptr;
    case CType::CTYPES_BOOL:
      out = napi_fast::RawBool(env, LoadAs<uint8_t>(arg) != 0);
      return out != nullptr;
    case CType::CTYPES_INT8:
      out = napi_fast::RawInt32(env, LoadAs<int8_t>(arg));
      return out != nullptr;
    case CType::CTYPES_UINT8:
      out = napi_fast::RawUint32(env, LoadAs<uint8_t>(arg));
      return out != nullptr;
    case CType::CTYPES_INT16:
      out = napi_fast::RawInt32(env, LoadAs<int16_t>(arg));
      return out != nullptr;
    case CType::CTYPES_UINT16:
      out = napi_fast::RawUint32(env, LoadAs<uint16_t>(arg));
      return out != nullptr;
    case CType::CTYPES_STRING:
      out = napi_fast::RawUtf8String(env, LoadAs<const char*>(arg));
      return out != nullptr;
    default:
      return false;
  }
}

template <typename IntT>
[[nodiscard]] CTYPES_ALWAYS_INLINE bool TryStoreRawNarrowOr32Result(napi_env env,
                                                                    napi_value raw_result,
                                                                    void* dst) noexcept {
  if (double d = 0; napi_fast::TryRawDouble(env, raw_result, d)) [[likely]] {
    if constexpr (std::same_as<IntT, int32_t> || std::same_as<IntT, uint32_t>) {
      if (IntT exact = 0; TryExactInt(d, exact)) [[likely]] {
        StoreReturnValue(dst, exact);
        return true;
      }
    }
    if (int64_t v64 = 0; TryExactInt(d, v64)) [[likely]] {
      StoreReturnValue(dst, static_cast<IntT>(static_cast<uint64_t>(v64)));
      return true;
    }
    return false;
  }
  if (uint64_t bits = 0; napi_fast::TryRawBigIntWord(env, raw_result, bits)) {
    StoreReturnValue(dst, static_cast<IntT>(bits));
    return true;
  }
  if (bool b = false; napi_fast::TryRawBool(env, raw_result, b)) {
    StoreReturnValue(dst, static_cast<IntT>(b ? 1 : 0));
    return true;
  }
  return false;
}

template <typename WordIntT>
[[nodiscard]] CTYPES_ALWAYS_INLINE bool TryStoreRawWideIntResult(napi_env env,
                                                                 napi_value raw_result,
                                                                 void* dst) noexcept {
  if (uint64_t bits = 0; napi_fast::TryRawBigIntWord(env, raw_result, bits)) [[likely]] {
    StoreReturnValue(dst, static_cast<WordIntT>(bits));
    return true;
  }
  if (double d = 0; napi_fast::TryRawDouble(env, raw_result, d)) {
    if (int64_t v64 = 0; TryExactInt(d, v64)) [[likely]] {
      StoreReturnValue(dst, static_cast<WordIntT>(static_cast<uint64_t>(v64)));
      return true;
    }
    return false;
  }
  if (bool b = false; napi_fast::TryRawBool(env, raw_result, b)) {
    StoreReturnValue(dst, static_cast<WordIntT>(b ? 1 : 0));
    return true;
  }
  return false;
}

// Conversione raw jump-table del ritorno di un callback (senza Napi::Value né EH).
[[nodiscard]] bool TryStoreRawCallbackResult(napi_env env, napi_value raw_result, CType type, void* dst) noexcept {
  switch (type) {
    case CType::CTYPES_VOID:
      return true;
    case CType::CTYPES_INT32:
      return TryStoreRawNarrowOr32Result<int32_t>(env, raw_result, dst);
    case CType::CTYPES_UINT32:
      return TryStoreRawNarrowOr32Result<uint32_t>(env, raw_result, dst);
    case CType::CTYPES_INT8:
      return TryStoreRawNarrowOr32Result<int8_t>(env, raw_result, dst);
    case CType::CTYPES_UINT8:
      return TryStoreRawNarrowOr32Result<uint8_t>(env, raw_result, dst);
    case CType::CTYPES_INT16:
      return TryStoreRawNarrowOr32Result<int16_t>(env, raw_result, dst);
    case CType::CTYPES_UINT16:
      return TryStoreRawNarrowOr32Result<uint16_t>(env, raw_result, dst);
    case CType::CTYPES_INT64:
      return TryStoreRawWideIntResult<int64_t>(env, raw_result, dst);
    case CType::CTYPES_UINT64:
      return TryStoreRawWideIntResult<uint64_t>(env, raw_result, dst);
    case CType::CTYPES_SIZE_T:
      return TryStoreRawWideIntResult<size_t>(env, raw_result, dst);
    case CType::CTYPES_SSIZE_T:
      return TryStoreRawWideIntResult<ssize_t>(env, raw_result, dst);
    case CType::CTYPES_LONG:
      return TryStoreRawWideIntResult<long>(env, raw_result, dst);
    case CType::CTYPES_ULONG:
      return TryStoreRawWideIntResult<unsigned long>(env, raw_result, dst);
    case CType::CTYPES_DOUBLE: {
      if (double d = 0; napi_fast::TryRawDouble(env, raw_result, d)) [[likely]] {
        StoreReturnValue(dst, d);
        return true;
      }
      if (bool b = false; napi_fast::TryRawBool(env, raw_result, b)) {
        StoreReturnValue(dst, b ? 1.0 : 0.0);
        return true;
      }
      return false;
    }
    case CType::CTYPES_FLOAT: {
      if (double d = 0; napi_fast::TryRawDouble(env, raw_result, d)) [[likely]] {
        StoreReturnValue(dst, static_cast<float>(d));
        return true;
      }
      if (bool b = false; napi_fast::TryRawBool(env, raw_result, b)) {
        StoreReturnValue(dst, b ? 1.0f : 0.0f);
        return true;
      }
      return false;
    }
    case CType::CTYPES_BOOL: {
      if (bool b = false; napi_fast::TryRawBool(env, raw_result, b)) [[likely]] {
        StoreReturnValue(dst, static_cast<uint8_t>(b ? 1 : 0));
        return true;
      }
      if (double d = 0; napi_fast::TryRawDouble(env, raw_result, d)) {
        StoreReturnValue(dst, static_cast<uint8_t>((d != 0 || std::isnan(d)) ? 1 : 0));
        return true;
      }
      if (uint64_t u = 0; napi_fast::TryRawBigIntWord(env, raw_result, u) && u != 0) {
        StoreReturnValue(dst, uint8_t{1});
        return true;
      }
      return false;
    }
    case CType::CTYPES_POINTER: {
      if (uint64_t bits = 0; napi_fast::TryRawBigIntWord(env, raw_result, bits)) [[likely]] {
        StoreReturnValue(dst, reinterpret_cast<void*>(static_cast<uintptr_t>(bits)));
        return true;
      }
      if (double d = 0; napi_fast::TryRawDouble(env, raw_result, d)) {
        if (int64_t v64 = 0; TryExactInt(d, v64)) [[likely]] {
          StoreReturnValue(dst, reinterpret_cast<void*>(static_cast<uintptr_t>(static_cast<uint64_t>(v64))));
          return true;
        }
        return false;
      }
      napi_valuetype kind = napi_undefined;
      if (napi_fast::TryRawType(env, raw_result, kind)) {
        if (kind == napi_null || kind == napi_undefined) {
          StoreReturnValue(dst, static_cast<void*>(nullptr));
          return true;
        }
        if (kind == napi_boolean) {
          bool b = false;
          if (napi_fast::TryRawBool(env, raw_result, b)) {
            StoreReturnValue(dst, reinterpret_cast<void*>(static_cast<uintptr_t>(b ? 1 : 0)));
            return true;
          }
        }
      }
      return false;
    }
    default:
      return false;
  }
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

// Alloca o ruota lo slab da 8 KiB e notifica una volta per slab il callback JS.
CTYPES_NOINLINE void RotateOrNotifyCallbackSlab(napi_env raw_env, CallbackBaseData* data) {
  Napi::Env env(raw_env);
  CTypesAddon* const addon = data->addon;
  const size_t required = std::max<size_t>(data->slab_frame_bytes, 1);
  Napi::ArrayBuffer pool;
  bool need_fresh = addon->callback_snapshot_pool.IsEmpty() ||
                    addon->callback_snapshot_offset + required > CTypesAddon::kCallbackSnapshotPoolSize;
  if (!need_fresh) {
    const napi_value pool_val = napi_fast::RawRefValue(raw_env, addon->callback_snapshot_pool);
    if (pool_val == nullptr || napi_fast::IsArrayBufferDetached(env, pool_val)) {
      need_fresh = true;
    } else {
      pool = Napi::ArrayBuffer(env, pool_val);
    }
  }
  if (need_fresh) {
    pool = Napi::ArrayBuffer::New(env, CTypesAddon::kCallbackSnapshotPoolSize);
    addon->callback_snapshot_pool = Napi::Persistent(pool);
    addon->callback_snapshot_data = static_cast<uint8_t*>(pool.Data());
    addon->callback_snapshot_offset = 0;
  }
  static_cast<void>(napi_fast::CallRefInScope(env, data->slab_notifier_ref, {static_cast<napi_value>(pool)}));
  if (napi_fast::IsArrayBufferDetached(env, pool)) [[unlikely]] {
    throw Napi::TypeError::New(env, "Callback slab notifier detached the snapshot ArrayBuffer");
  }
  data->last_notified_slab_ref = Napi::Persistent(pool);
  data->last_notified_slab_data = addon->callback_snapshot_data;
}

CTYPES_ALWAYS_INLINE void EnsureCallbackSlabReady(napi_env raw_env, CallbackBaseData* data) {
  CTypesAddon* const addon = data->addon;
  const size_t required = std::max<size_t>(data->slab_frame_bytes, 1);
  if (data->last_notified_slab_data != nullptr && data->last_notified_slab_data == addon->callback_snapshot_data &&
      addon->callback_snapshot_offset + required <= CTypesAddon::kCallbackSnapshotPoolSize) [[likely]] {
    const napi_value notified_val = napi_fast::RawRefValue(raw_env, data->last_notified_slab_ref);
    if (notified_val != nullptr && !napi_fast::IsArrayBufferDetached(Napi::Env(raw_env), notified_val)) [[likely]] {
      return;
    }
  }
  RotateOrNotifyCallbackSlab(raw_env, data);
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
        const napi_value pool_val = napi_fast::RawRefValue(env, addon->callback_snapshot_pool);
        if (pool_val == nullptr || napi_fast::IsArrayBufferDetached(env, pool_val)) {
          need_fresh = true;
        } else {
          pool = Napi::ArrayBuffer(env, pool_val);
        }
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
                                               const char* warning_type) noexcept {
  try {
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
  } catch (...) {
  }
  ZeroCallbackReturn(*data, ret);
}

CTYPES_NOINLINE void StoreCallbackResultSlow(napi_env raw_env,
                                             napi_value undef,
                                             napi_value raw_result,
                                             CallbackBaseData* data,
                                             void* ret,
                                             const char* default_error,
                                             const char* warning_type) noexcept {
  Napi::Env env(raw_env);
  try {
    napi_value target_result = raw_result;
    if (!data->object_result_converter_ref.IsEmpty()) {
      napi_valuetype kind = napi_undefined;
      if (napi_fast::TryRawType(raw_env, raw_result, kind) &&
          (kind == napi_object || kind == napi_function || kind == napi_external)) {
        const napi_value converter = napi_fast::RawRefValue(raw_env, data->object_result_converter_ref);
        if (converter != nullptr) [[likely]] {
          napi_value converted_result = nullptr;
          const napi_status conv_status =
            napi_fast::CallFunctionStatus(raw_env, undef, converter, 1, &raw_result, converted_result);
          if (conv_status != napi_ok) {
            HandleCallbackCallFailure(env, conv_status, data, ret, default_error, warning_type);
            return;
          }
          if (TryStoreRawCallbackResult(raw_env, converted_result, data->return_type, ret)) [[likely]] {
            return;
          }
          target_result = converted_result;
        }
      }
    }
    if (!StoreJSCallbackResult(Napi::Value(env, target_result), *data, ret)) [[unlikely]] {
      ZeroCallbackReturn(*data, ret);
    }
  } catch (const std::exception& e) {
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

CTYPES_NOINLINE void InvokeCallbackComplexArgs(napi_env raw_env,
                                               napi_value fn,
                                               napi_value undef,
                                               CallbackBaseData* data,
                                               void** args,
                                               void* ret,
                                               const char* default_error,
                                               const char* warning_type) noexcept {
  const size_t nargs = data->arg_types.size();
  std::array<napi_value, kMaxInlineCallbackArgs> inline_args;
  std::unique_ptr<napi_value[]> heap_args;
  napi_value* js_args = inline_args.data();

  try {
    if (nargs > kMaxInlineCallbackArgs) [[unlikely]] {
      heap_args = std::make_unique<napi_value[]>(nargs);
      js_args = heap_args.get();
    }

    if (data->use_slab_offsets) [[likely]] {
      EnsureCallbackSlabReady(raw_env, data);
      CTypesAddon* const addon = data->addon;
      for (size_t i = 0; i < nargs; ++i) {
        const TypeSpec& spec = data->arg_types[i];
        if (spec.struct_info) {
          const size_t size = spec.struct_info->GetSize();
          const size_t offset = addon->callback_snapshot_offset;
          if (size > 0) [[likely]] {
            std::memcpy(addon->callback_snapshot_data + offset, args[i], size);
          }
          addon->callback_snapshot_offset = (offset + size + 7) & ~size_t{7};
          js_args[i] = napi_fast::RawUint32(raw_env, static_cast<uint32_t>(offset));
          if (js_args[i] == nullptr) [[unlikely]] {
            HandleCallbackCallFailure(Napi::Env(raw_env), napi_pending_exception, data, ret, default_error,
                                      warning_type);
            return;
          }
        } else if (!TryRawSimpleCallbackArgToJS(raw_env, args[i], spec.type, js_args[i])) {
          Napi::Env env(raw_env);
          if (env.IsExceptionPending()) [[unlikely]] {
            HandleCallbackCallFailure(env, napi_pending_exception, data, ret, default_error, warning_type);
            return;
          }
          js_args[i] = CToJS(env, args[i], spec.type);
        }
      }
    } else {
      Napi::Env env(raw_env);
      for (size_t i = 0; i < nargs; ++i) {
        const TypeSpec& spec = data->arg_types[i];
        if (!spec.struct_info && !spec.scalar_buffer) {
          if (!TryRawSimpleCallbackArgToJS(raw_env, args[i], spec.type, js_args[i])) {
            if (env.IsExceptionPending()) [[unlikely]] {
              HandleCallbackCallFailure(env, napi_pending_exception, data, ret, default_error, warning_type);
              return;
            }
            js_args[i] = CToJS(env, args[i], spec.type);
          }
        } else {
          js_args[i] = CallbackArgToJS(env, args[i], spec, data->buffer_allocator_ref, data->use_native_snapshot_pool,
                                       data->addon);
        }
      }
    }

    napi_value raw_result = nullptr;
    const napi_status call_status = napi_fast::CallFunctionStatus(raw_env, undef, fn, nargs, js_args, raw_result);
    if (call_status != napi_ok) [[unlikely]] {
      HandleCallbackCallFailure(Napi::Env(raw_env), call_status, data, ret, default_error, warning_type);
      return;
    }

    if (data->return_type != CType::CTYPES_VOID) {
      if (!TryStoreRawCallbackResult(raw_env, raw_result, data->return_type, ret)) [[unlikely]] {
        StoreCallbackResultSlow(raw_env, undef, raw_result, data, ret, default_error, warning_type);
      }
    }
  } catch (const std::exception& e) {
    try {
      NotifyCallbackError(Napi::Env(raw_env), data, e.what(), warning_type);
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

template <bool UseScopelessCache>
void InvokeCallbackScopeless(napi_env env,
                             napi_value raw_fn,
                             CallbackBaseData* data,
                             void** args,
                             void* ret,
                             const char* default_error,
                             const char* warning_type) noexcept {
  CTypesAddon* const addon = data->addon;
  napi_value fn = raw_fn;
  if (fn == nullptr) {
    if constexpr (UseScopelessCache) {
      if (addon != nullptr && data->scopeless_id != 0 && addon->scopeless_last_cb_id == data->scopeless_id &&
          addon->scopeless_last_fn != nullptr) [[likely]] {
        fn = addon->scopeless_last_fn;
      } else {
        fn = napi_fast::RawRefValue(env, data->js_function_ref);
        if (addon != nullptr && fn != nullptr && data->scopeless_id != 0) [[likely]] {
          addon->scopeless_last_cb_id = data->scopeless_id;
          addon->scopeless_last_fn = fn;
        }
      }
    } else {
      fn = napi_fast::RawRefValue(env, data->js_function_ref);
    }
  }
  if (fn == nullptr) [[unlikely]] {
    ZeroCallbackReturn(*data, ret);
    return;
  }
  napi_value undef = nullptr;
  if constexpr (UseScopelessCache) {
    if (addon != nullptr && addon->scopeless_undef != nullptr) [[likely]] {
      undef = addon->scopeless_undef;
    } else {
      undef = napi_fast::Undefined(env);
      if (addon != nullptr) [[likely]] {
        addon->scopeless_undef = undef;
      }
    }
  } else {
    undef = napi_fast::Undefined(env);
  }
  [[maybe_unused]] uint32_t suspended_scopeless = 0;
  [[maybe_unused]] uint64_t scopeless_epoch_before = 0;
  const auto suspend_scopeless = [&]() CTYPES_INLINE_LAMBDA {
    if constexpr (UseScopelessCache) {
      if (addon != nullptr) [[likely]] {
        scopeless_epoch_before = addon->scopeless_cache_epoch;
        suspended_scopeless = addon->SuspendScopelessCallbacks();
      }
    }
  };
  const auto resume_scopeless = [&]() CTYPES_INLINE_LAMBDA {
    if constexpr (UseScopelessCache) {
      if (addon != nullptr) [[likely]] {
        addon->ResumeScopelessCallbacks(suspended_scopeless, scopeless_epoch_before);
      }
    }
  };
  if (!data->simple_args) [[unlikely]] {
    suspend_scopeless();
    InvokeCallbackComplexArgs(env, fn, undef, data, args, ret, default_error, warning_type);
    resume_scopeless();
    return;
  }

  const size_t nargs = data->arg_types.size();
  std::array<napi_value, kMaxInlineCallbackArgs> inline_args;
  for (size_t i = 0; i < nargs; ++i) {
    if (!TryRawSimpleCallbackArgToJS(env, args[i], data->arg_types[i].type, inline_args[i])) [[unlikely]] {
      suspend_scopeless();
      HandleCallbackCallFailure(Napi::Env(env), napi_pending_exception, data, ret, default_error, warning_type);
      resume_scopeless();
      return;
    }
  }

  suspend_scopeless();
  napi_value raw_result = nullptr;
  const napi_status call_status = napi_fast::CallFunctionStatus(env, undef, fn, nargs, inline_args.data(), raw_result);
  if (call_status != napi_ok) [[unlikely]] {
    HandleCallbackCallFailure(Napi::Env(env), call_status, data, ret, default_error, warning_type);
    resume_scopeless();
    return;
  }

  if (data->return_type != CType::CTYPES_VOID) {
    if (!TryStoreRawCallbackResult(env, raw_result, data->return_type, ret)) [[unlikely]] {
      StoreCallbackResultSlow(env, undef, raw_result, data, ret, default_error, warning_type);
    }
  }
  resume_scopeless();
}

CTYPES_NOINLINE void InvokeCallbackWithHandleScope(napi_env env,
                                                   napi_value raw_fn,
                                                   CallbackBaseData* data,
                                                   void** args,
                                                   void* ret,
                                                   const char* default_error,
                                                   const char* warning_type) noexcept {
  try {
    Napi::HandleScope scope(env);
    InvokeCallbackScopeless<false>(env, raw_fn, data, args, ret, default_error, warning_type);
  } catch (...) {
    ZeroCallbackReturn(*data, ret);
  }
}

}  // namespace

// Tipi di un callback (info[1] ritorno, info[2] argomenti): CType primitivi
// (convertiti con CToJS / JSToC) e struct/union per valore (argomenti e, per
// callback()/threadSafeCallback(), anche ritorno). Gli array non sono ammessi.
Napi::Function PrepareCallbackFunction(const Napi::CallbackInfo& info, CallbackBaseData& data) {
  CType& return_type = data.return_type;
  std::vector<TypeSpec>& arg_types = data.arg_types;
  Napi::Env env = info.Env();
  data.raw_env = env;
  if (data.addon != nullptr) {
    data.scopeless_id = ++data.addon->next_scopeless_cb_id;
  }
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
  size_t slab_bytes = 0;
  bool all_structs_eligible = true;
  bool has_struct = false;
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
    if (spec.scalar_buffer) {
      all_structs_eligible = false;
    } else if (spec.struct_info) {
      spec.struct_info->Finalize();
      has_struct = true;
      const size_t sz = spec.struct_info->GetSize();
      if (spec.struct_info->GetAlignment() <= 8 && sz <= CTypesAddon::kCallbackSnapshotPoolSize / 4) {
        slab_bytes += (sz + 7) & ~size_t{7};
      } else {
        all_structs_eligible = false;
      }
    }
    arg_types.push_back(std::move(spec));
  }
  data.slab_frame_bytes = slab_bytes;
  data.all_structs_slab_eligible = all_structs_eligible;
  data.has_slab_struct = has_struct;
  data.simple_args =
    arg_types.size() <= kMaxInlineCallbackArgs && std::ranges::all_of(arg_types, [](const TypeSpec& s) {
      return !s.struct_info && !s.scalar_buffer && IsRawSimpleCallbackArgType(s.type);
    });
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

Napi::FunctionReference CallbackBufferAllocator(const Napi::CallbackInfo& info, CallbackBaseData& data) {
  data.use_native_snapshot_pool = false;
  data.can_use_slab_offsets = false;
  if (info.Length() <= 6 || info[6].IsUndefined()) {
    return {};
  }
  if (info[6].IsBoolean() && info[6].As<Napi::Boolean>().Value()) {
    data.use_native_snapshot_pool = true;
    data.can_use_slab_offsets = data.addon != nullptr && data.has_slab_struct && data.all_structs_slab_eligible &&
                                std::max<size_t>(data.slab_frame_bytes, 1) <= CTypesAddon::kCallbackSnapshotPoolSize;
    return {};
  }
  if (!info[6].IsFunction()) {
    throw Napi::TypeError::New(info.Env(), "Callback buffer allocator must be a function");
  }
  return Napi::Persistent(info[6].As<Napi::Function>());
}

Napi::Value CallbackSetSlabNotifier(const Napi::CallbackInfo& info, CallbackBaseData* data, const char* released_msg) {
  Napi::Env env = info.Env();
  if (data == nullptr || data->released.load(std::memory_order_acquire)) {
    Napi::Error::New(env, released_msg).ThrowAsJavaScriptException();
    return env.Undefined();
  }
  if (info.Length() < 1 || info[0].IsNull() || info[0].IsUndefined()) {
    data->ResetSlabRefs();
    return Napi::Boolean::New(env, false);
  }
  if (!info[0].IsFunction()) {
    Napi::TypeError::New(env, "Slab notifier must be a function").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  data->ResetSlabRefs();
  if (!data->can_use_slab_offsets) {
    return Napi::Boolean::New(env, false);
  }
  data->slab_notifier_ref = Napi::Persistent(info[0].As<Napi::Function>());
  data->use_slab_offsets = true;
  return Napi::Boolean::New(env, true);
}

void RecordCallbackError(CallbackBaseData* data, std::string message) {
  std::scoped_lock lock(data->error_mutex);
  data->last_error = std::move(message);
}

// Nucleo condiviso di esecuzione sul thread JS per Callback e ThreadSafeCallback:
// converte gli argomenti C -> JS, invoca la funzione JS, gestisce gli errori e
// converte il ritorno JS -> C nello slot ABI.
void InvokeCallbackOnJsThread(napi_env env,
                              napi_value raw_fn,
                              CallbackBaseData* data,
                              void** args,
                              void* ret,
                              const char* default_error,
                              const char* warning_type) noexcept {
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
    ~Running() noexcept {
      if (addon != nullptr) {
        --addon->running_callbacks;
      }
    }
    Running(const Running&) = delete;
    Running& operator=(const Running&) = delete;
  } running{data->addon};

  // Dentro una chiamata nativa sincrona lo scope della chiamata esterna basta
  // (ScopelessCallbacks); altrimenti, o finito il budget, uno scope proprio fuori linea.
  if (!CTypesAddon::ScopelessCallbacks::Take(data->addon)) [[unlikely]] {
    InvokeCallbackWithHandleScope(env, raw_fn, data, args, ret, default_error, warning_type);
    return;
  }
  InvokeCallbackScopeless<true>(env, raw_fn, data, args, ret, default_error, warning_type);
}

// ========================================================================
// Callback - Solo main thread, semplice e veloce
// ========================================================================

namespace {

CTYPES_NOINLINE void RejectForeignThreadCallback(CallbackData* data, void* ret) noexcept {
  data->foreign_calls.store(true, std::memory_order_release);
  try {
    RecordCallbackError(data,
                        "callback called from a thread other than the one that created it; use threadSafeCallback()");
  } catch (...) {
  }
  ZeroCallbackReturn(*data, ret);
}

CTYPES_NOINLINE void DispatchCallbackWithSystemErrors(CallbackData* data, void* ret, void** args) noexcept {
  // CPython _CallPythonObject: scambia errno / GetLastError() con gli slot
  // privati prima del corpo e di nuovo dopo.
  CTypesAddon* const addon = data->addon;
  const auto swap_slots = [data, addon]() noexcept {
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
  InvokeCallbackOnJsThread(data->raw_env, nullptr, data, args, ret, "Unknown error in callback", "CallbackError");
  swap_slots();
}

}  // namespace

void DispatchCallback(CallbackData* data, void* ret, void** args) noexcept {
  if (data->released.load(std::memory_order_acquire)) [[unlikely]] {
    ZeroCallbackReturn(*data, ret);
    return;
  }

  // Una Callback esegue JS solo sul thread che l'ha creata: chiamata da un
  // altro thread (es. una funzione C eseguita con callAsync che richiama il
  // puntatore) non può toccare V8. Per quei casi serve threadSafeCallback().
  if (!SameThreadId(CurrentThreadId(), data->thread_id)) [[unlikely]] {
    RejectForeignThreadCallback(data, ret);
    return;
  }

  if ((data->use_errno || data->use_last_error) && data->addon != nullptr) [[unlikely]] {
    DispatchCallbackWithSystemErrors(data, ret, args);
    return;
  }

  InvokeCallbackOnJsThread(data->raw_env, nullptr, data, args, ret, "Unknown error in callback", "CallbackError");
}

void OrdinaryClosureHandler(void* ret, void** args, void* user_data) noexcept {
  DispatchCallback(static_cast<CallbackData*>(user_data), ret, args);
}

Napi::Function Callback::GetClass(Napi::Env env) {
  return DefineClass(env, "Callback",
                     {
                       InstanceMethod("getPointer", &Callback::GetPointer),
                       InstanceAccessor("pointer", &Callback::GetPointer, nullptr),
                       InstanceMethod("release", &Callback::Release),
                       InstanceMethod("setErrorHandler", &Callback::SetErrorHandler),
                       InstanceMethod("_setObjectResultConverter", &Callback::SetObjectResultConverter),
                       InstanceMethod("_setSlabNotifier", &Callback::SetSlabNotifier),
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
  data_->thread_id = CurrentThreadId();
  data_->addon = env.GetInstanceData<CTypesAddon>();
  data_->js_function_ref = Napi::Persistent(PrepareCallbackFunction(info, *data_));
  data_->buffer_allocator_ref = CallbackBufferAllocator(info, *data_);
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

  bool committed = false;
  struct Rollback {
    Callback* self;
    bool& committed;
    ~Rollback() noexcept {
      if (!committed) {
        try {
          self->ReleaseResources(false);
        } catch (...) {
        }
        if (self->data_) {
          self->data_->ReleaseClosure();
        }
      }
    }
  } rollback{this, committed};

  if (!data_->ActivateClosure(OrdinaryClosureHandler, data_.get(), data_)) {
    Napi::Error::New(env, "Failed to prepare FFI closure").ThrowAsJavaScriptException();
    return;
  }

  InstallCallbackPointerProperty(info, data_->code_ptr);
  committed = true;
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
    if (from_js &&
        (data_->addon == nullptr ||
         (data_->addon->running_callbacks == 0 && data_->addon->entry_conversion_depth == 0 &&
          !data_->addon->HasActiveSyncCall())) &&
        !data_->foreign_calls.load(std::memory_order_acquire)) {
      data_->ReleaseClosure();
    }
    ResetCallbackRefs(*data_);
    data_->ResetSlabRefs();
  }
}

Napi::Value Callback::GetPointer(const Napi::CallbackInfo& info) {
  return CallbackGetPointer(info, data_.get(), "Callback has been released");
}

Napi::Value Callback::Release(const Napi::CallbackInfo& info) {
  const bool defer_closure = info.Length() > 0 && info[0].ToBoolean().Value();
  ReleaseResources(!defer_closure);
  // `pointer` (proprietà dell'istanza, lettura rapida) lascia il posto
  // all'accessor del prototipo, che lancia per un callback rilasciato.
  info.This().As<Napi::Object>().Delete("pointer");
  return info.Env().Undefined();
}

Napi::Value Callback::SetErrorHandler(const Napi::CallbackInfo& info) {
  return CallbackSetErrorHandler(info, data_.get(), "Callback has been released");
}

Napi::Value Callback::SetObjectResultConverter(const Napi::CallbackInfo& info) {
  return CallbackSetObjectResultConverter(info, data_.get(), "Callback has been released");
}

Napi::Value Callback::SetSlabNotifier(const Napi::CallbackInfo& info) {
  return CallbackSetSlabNotifier(info, data_.get(), "Callback has been released");
}

Napi::Value Callback::GetLastError(const Napi::CallbackInfo& info) {
  return CallbackGetLastError(info, data_.get());
}

}  // namespace ctypes
