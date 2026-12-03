#include "function_marshal.h"

#include "addon.h"
#include "array.h"

namespace ctypes {

// Memoria di un argomento staccata (transfer(), transfer list) o rimasta fuori
// dai limiti di un ArrayBuffer ridimensionabile ridotto mentre il codice nativo
// poteva usarla. Node-API non permette di impedirlo; la chiamata lo segnala
// come errore. In entrambi i casi la vista riporta lunghezza zero: solo allora
// serve il controllo completo, come isUnusableMemory in lib/memory/detached.js.
[[nodiscard]] bool IsDetachedView(const Napi::Value& value) {
  if (!value.IsObject()) {
    return false;
  }
  size_t length = 0;
  if (value.IsTypedArray()) {
    length = value.As<Napi::TypedArray>().ByteLength();
  } else if (value.IsDataView()) {
    length = value.As<Napi::DataView>().ByteLength();
  } else if (value.IsArrayBuffer()) {
    return value.As<Napi::ArrayBuffer>().IsDetached();
  } else {
    return false;
  }
  return length == 0 && IsUnusableEmptyMemory(value);
}

// Valori che non sono number (boolean, BigInt, errori): fuori dal percorso caldo.
CTYPES_NOINLINE int64_t IntegerArgSlow(const Napi::Value& val) {
  switch (val.Type()) {
    case napi_boolean:
      return val.As<Napi::Boolean>().Value() ? 1 : 0;
    case napi_bigint: {
      bool lossless;
      return static_cast<int64_t>(val.As<Napi::BigInt>().Uint64Value(&lossless));
    }
    default:
      ThrowNotNumeric(val, NumericKind::Integer);
  }
}

// Errore di conversione dell'argomento `index` come ctypes.ArgumentError di Python:
// "argument N: TypeError: <messaggio>". TypeError se la classe non è registrata.
Napi::Error ArgumentErrorFor(Napi::Env env, size_t index, const Napi::Error& cause) {
  std::string kind = "TypeError";
  Napi::Value name = cause.Value().Get("name");
  if (name.IsString()) {
    kind = name.As<Napi::String>().Utf8Value();
  }
  const std::string message = std::format("argument {}: {}: {}", index + 1, kind, cause.Message());
  CTypesAddon* addon = env.GetInstanceData<CTypesAddon>();
  if (addon != nullptr && !addon->argument_error_ctor.IsEmpty()) {
    Napi::Object options = Napi::Object::New(env);
    options.Set("cause", cause.Value());
    return Napi::Error(env, addon->argument_error_ctor.New({Napi::String::New(env, message), options}));
  }
  return Napi::TypeError::New(env, message);
}

void ThrowEmbeddedNull(Napi::Env env) {
  Napi::Error error = Napi::Error::New(env, "embedded null character");
  error.Set("name", Napi::String::New(env, "ValueError"));
  throw error;
}

// Valori che non sono number (boolean, BigInt, errori): fuori dal percorso caldo.
CTYPES_NOINLINE double DoubleArgSlow(const Napi::Value& val) {
  return RealFromJS(val);
}

Napi::Value FFIFunction::CheckArgument(Napi::Env env, size_t index, CType type, const Napi::Value& val) {
  alignas(16) std::array<uint8_t, ARG_SLOT_SIZE> slot{};
  bool memory = false;
  try {
    if (!MarshalPrimitive(val, type, slot.data(), &memory) || memory) {
      return val;
    }
  } catch (const Napi::Error& e) {
    throw ArgumentErrorFor(env, index, e);
  }
  // Il valore è nei primi byte dello slot (StoreArgument: parola estesa in
  // little-endian, il valore stesso altrimenti).
  return VisitScalarCType(
    type,
    [&]<typename T>() -> Napi::Value {
      if constexpr (std::same_as<T, bool>) {
        return Napi::Boolean::New(env, LoadAs<uint8_t>(slot.data()) != 0);
      } else if constexpr (std::same_as<T, char>) {
        // Il byte come intero in range(256), accettato da c_char.
        return Napi::Number::New(env, LoadAs<uint8_t>(slot.data()));
      } else if constexpr (std::is_integral_v<T> && sizeof(T) == sizeof(int64_t)) {
        if constexpr (std::is_signed_v<T>) {
          return Napi::BigInt::New(env, static_cast<int64_t>(LoadAs<T>(slot.data())));
        } else {
          return Napi::BigInt::New(env, static_cast<uint64_t>(LoadAs<T>(slot.data())));
        }
      } else {
        return Napi::Number::New(env, static_cast<double>(LoadAs<T>(slot.data())));
      }
    },
    [&] { return val; });
}

namespace {

// Istanza SimpleCData passata oltre gli argtypes (variadici, o senza
// argtypes): come in Python conta il suo tipo, non quello dedotto dal valore
// (printf("%f", c_double(2.0))). Tipo e valore seguono le promozioni degli
// argomenti variadici del C, che libffi richiede: float → double, interi più
// stretti di int → int, char e wchar_t → il loro codice.
std::optional<VariadicValue> SimpleCDataArgument(const Napi::Value& val) {
  const Napi::Object object = val.As<Napi::Object>();
  const Napi::Value ctor = object.Get("constructor");
  if (!ctor.IsFunction()) {
    return std::nullopt;
  }
  const Napi::Value code = ctor.As<Napi::Object>().Get("_type");
  if (!code.IsNumber() || !ctor.As<Napi::Object>().Get("_isSimpleCData").ToBoolean()) {
    return std::nullopt;
  }
  const std::optional<CType> type = ToCType(code.As<Napi::Number>().Int32Value());
  if (!type) {
    return std::nullopt;
  }
  const Napi::Env env = val.Env();
  const Napi::Value value = object.Get("value");
  switch (*type) {
    case CType::CTYPES_FLOAT:
      return VariadicValue{CType::CTYPES_DOUBLE, value};
    case CType::CTYPES_INT8:
    case CType::CTYPES_UINT8:
    case CType::CTYPES_INT16:
    case CType::CTYPES_UINT16:
    case CType::CTYPES_BOOL:
      return VariadicValue{CType::CTYPES_INT32, value};
    case CType::CTYPES_CHAR:
      return VariadicValue{CType::CTYPES_INT32, Napi::Number::New(env, CharFromJS(value))};
    case CType::CTYPES_WCHAR:
      return VariadicValue{CType::CTYPES_INT32,
                           Napi::Number::New(env, static_cast<int32_t>(static_cast<uint32_t>(WcharFromJS(value))))};
    case CType::CTYPES_VOID:
    case CType::CTYPES_STRUCT:
    case CType::CTYPES_UNION:
    case CType::CTYPES_ARRAY:
      return std::nullopt;
    default:
      return VariadicValue{*type, value};
  }
}

}  // namespace

namespace {

// Python ConvParam: un int che non sta né in long né in unsigned long del C.
[[noreturn]] void ThrowIntTooLong(const Napi::Value& val, size_t arg_index) {
  Napi::Error cause = Napi::RangeError::New(val.Env(), "int too long to convert");
  cause.Value().Set("name", "OverflowError");
  throw ArgumentErrorFor(val.Env(), arg_index, cause);
}

[[noreturn]] void ThrowCannotConvert(const Napi::Value& val, size_t arg_index) {
  throw ArgumentErrorFor(
    val.Env(), arg_index,
    Napi::TypeError::New(val.Env(), std::format("Don't know how to convert parameter {}", arg_index + 1)));
}

}  // namespace

VariadicValue FFIFunction::InferVariadic(const Napi::Value& val, size_t arg_index) {
  // Un number (il caso comune) con una sola chiamata a V8, senza napi_typeof.
  if (double number; napi_fast::TryDouble(val, number)) {
    const CType type = VariadicNumberType(number);
    if (type == CType::CTYPES_VOID) [[unlikely]] {
      // Python: un float non ha conversione implicita, un int oltre long /
      // unsigned long è OverflowError.
      if (std::isfinite(number) && number == std::trunc(number)) {
        ThrowIntTooLong(val, arg_index);
      }
      ThrowCannotConvert(val, arg_index);
    }
    return {type, val};
  }
  if (val.IsObject() && !val.IsBuffer()) {
    if (std::optional<VariadicValue> instance = SimpleCDataArgument(val)) {
      return *instance;
    }
  }
  return {InferTypeFromJS(val, arg_index), val};
}

// Tipo C di un number senza argtypes (variadico o senza argtypes), come
// ConvParam di CPython per un int: un intero entro il range di long o di
// unsigned long del C passa come int (i 32 bit bassi). Gli altri number
// (frazionari, NaN, infiniti, interi fuori range) non hanno conversione:
// CTYPES_VOID, e InferVariadic solleva l'errore di Python. Il range è
// verificato prima di qualunque cast (NaN o fuori range è UB).
CType FFIFunction::VariadicNumberType(double d) {
  constexpr double kLongMin = static_cast<double>(std::numeric_limits<long>::min());
  constexpr double kUnsignedLongEnd = -2.0 * kLongMin;
  if (d >= kLongMin && d < kUnsignedLongEnd && d == std::trunc(d)) [[likely]] {
    return CType::CTYPES_INT32;
  }
  return CType::CTYPES_VOID;
}

// ============================================================================
// InferTypeFromJS - Condivisa da Call() e CallAsync() per dedurre i tipi variadici
// ============================================================================

CType FFIFunction::InferTypeFromJS(const Napi::Value& val, size_t arg_index) {
  // Una sola napi_typeof (IsString/IsNumber/IsBigInt/... ne fanno una ciascuna).
  switch (val.Type()) {
    case napi_string:
      // ConvParam di CPython: una str senza argtypes è sempre un wchar_t*
      // (UTF-16 su Windows, UTF-32 altrove); un char* richiede bytes (Buffer).
      return CType::CTYPES_WSTRING;
    case napi_number:
      return InferVariadic(val, arg_index).type;
    case napi_bigint: {
      // Come un int di Python: un C int se sta in long o in unsigned long.
      const Napi::BigInt big = val.As<Napi::BigInt>();
      bool lossless = false;
      const int64_t value = big.Int64Value(&lossless);
      const bool fits_long =
        lossless && value >= std::numeric_limits<long>::min() && value <= std::numeric_limits<long>::max();
      const uint64_t unsigned_value = big.Uint64Value(&lossless);
      const bool fits_unsigned_long = lossless && unsigned_value <= std::numeric_limits<unsigned long>::max();
      if (!fits_long && !fits_unsigned_long) {
        ThrowIntTooLong(val, arg_index);
      }
      return CType::CTYPES_INT32;
    }
    case napi_boolean:
      return CType::CTYPES_INT32;
    case napi_object:
      // Memoria (Buffer, TypedArray, DataView, ArrayBuffer): il suo indirizzo.
      if (val.IsTypedArray() || val.IsDataView() || val.IsArrayBuffer()) {
        return CType::CTYPES_POINTER;
      }
      ThrowCannotConvert(val, arg_index);
    case napi_null:
    case napi_undefined:
      return CType::CTYPES_POINTER;
    default:
      ThrowCannotConvert(val, arg_index);
  }
}

// ============================================================================
// ConvertReturn - Statica, condivisa da FinalizeCall(), SimpleCall() e PreparedCall::Complete()
// ============================================================================

Napi::Value FFIFunction::ConvertReturn(Napi::Env env,
                                       void* return_data,
                                       CType type,
                                       const std::shared_ptr<StructInfo>& struct_info,
                                       const std::shared_ptr<ArrayInfo>& array_info,
                                       bool struct_as_buffer,
                                       bool scalar_as_buffer) {
  if (scalar_as_buffer) {
    // I byte del valore C: un intero stretto è esteso nello slot (LoadReturnValue).
    const size_t size = CTypeSize(type);
    Napi::Buffer<uint8_t> bytes = Napi::Buffer<uint8_t>::New(env, size);
    if (ReturnStorageSize(type) > size) {
      LoadNarrowIntegerValue(type, return_data, bytes.Data());
    } else {
      std::memcpy(bytes.Data(), return_data, size);
    }
    return bytes;
  }
  // Scalari e puntatori: ReturnScalar, la stessa conversione del percorso
  // diretto (ogni tipo letto dallo slot ReturnValue con LoadReturnValue).
  const void* rv = return_data;

  switch (type) {
    case CType::CTYPES_STRING: {
      const char* const str = LoadReturnValue<const char*>(rv);
      if (str == nullptr) {
        return env.Null();
      }
      return Napi::String::New(env, str);
    }

    case CType::CTYPES_WSTRING: {
      const wchar_t* const str = LoadReturnValue<const wchar_t*>(rv);
      if (str == nullptr) {
        return env.Null();
      }
      return WideToJS(env, std::wstring_view(str));
    }

    case CType::CTYPES_STRUCT: {
      // return_data punta ai byte della struttura (anche oltre ReturnValue)
      if (struct_info && struct_as_buffer) {
        return Napi::Buffer<uint8_t>::Copy(env, static_cast<const uint8_t*>(return_data), struct_info->GetSize());
      }
      if (struct_info) {
        return struct_info->StructToJS(env, return_data);
      }
      return env.Undefined();
    }

    case CType::CTYPES_ARRAY: {
      // return_data punta ai byte dell'array (anche oltre ReturnValue)
      if (array_info) {
        return array_info->ArrayToJS(env, return_data);
      }
      return env.Undefined();
    }

    default:
      return ReturnScalar(env, type, rv);
  }
}

// ============================================================================
// MarshalStructArg - Condivisa da Call() e CallAsync()
// Un errore di conversione è lanciato come Napi::Error C++, che il chiamante
// avvolge in ArgumentError "argument N: ...".
// ============================================================================

void FFIFunction::MarshalStructArg(Napi::Env env,
                                   const Napi::Value& val,
                                   size_t arg_index,
                                   const std::shared_ptr<StructInfo>& struct_info,
                                   uint8_t* slot,
                                   void** arg_value_ptr,
                                   std::vector<std::vector<uint8_t>>& large_buffers,
                                   std::vector<size_t>* large_indices,
                                   std::vector<Napi::ObjectReference>* owners,
                                   std::vector<Napi::ObjectReference>* copied) {
  size_t struct_size = struct_info->GetSize();

  // Buffer di overflow se la struttura supera lo slot
  uint8_t* dest = slot;
  size_t dest_size = ARG_SLOT_SIZE;
  if (struct_size > ARG_SLOT_SIZE) {
    large_buffers.emplace_back(struct_size, uint8_t{0});
    dest = large_buffers.back().data();
    dest_size = struct_size;
    *arg_value_ptr = dest;
    if (large_indices) {
      large_indices->push_back(arg_index);
    }
  }

  // Memoria JS (Buffer, TypedArray, DataView): i byte dell'aggregato.
  if (const std::optional<std::span<uint8_t>> bytes =
        val.IsObject() && !val.IsArrayBuffer() ? MemoryBytes(val) : std::nullopt) {
    if (bytes->size() < struct_size) {
      throw Napi::TypeError::New(env, "Buffer too small for struct");
    }
    memcpy(dest, bytes->data(), struct_size);
  } else if (val.IsObject()) {
    Napi::Object obj = val.As<Napi::Object>();
    // Single Get() invece di Has()+Get() — se la chiave manca Get() ritorna
    // undefined, che non è memoria, quindi il check copre tutto.
    Napi::Value buf_prop = obj.Get("_buffer");
    if (const std::optional<std::span<uint8_t>> own_bytes =
          buf_prop.IsObject() && !buf_prop.IsArrayBuffer() ? MemoryBytes(buf_prop) : std::nullopt) {
      // I byte sono copiati: la memoria resta viva (i suoi puntatori possono
      // riferirsi ad altra memoria JS) ma non è controllata dopo la chiamata.
      if (copied) {
        copied->push_back(Napi::Persistent(buf_prop.As<Napi::Object>()));
      }
      if (own_bytes->size() < struct_size) {
        throw Napi::TypeError::New(env, "Internal buffer too small for struct");
      }
      memcpy(dest, own_bytes->data(), struct_size);
    } else {
      if (!struct_info->JSToStruct(env, obj, std::span(dest, dest_size), owners)) {
        if (env.IsExceptionPending()) {
          throw env.GetAndClearPendingException();
        }
        throw Napi::TypeError::New(env, "Failed to convert JS object to struct");
      }
    }
  } else {
    // Python: "expected P instance instead of int".
    throw Napi::TypeError::New(env, std::format("expected {} instance instead of {}",
                                                struct_info->IsUnion() ? "union" : "structure", PythonTypeName(val)));
  }
}

// ============================================================================
// MarshalArrayArg - Condivisa da Call() e CallAsync()
// Un errore di conversione è lanciato come Napi::Error C++, che il chiamante
// avvolge in ArgumentError "argument N: ...".
// ============================================================================

void FFIFunction::MarshalArrayArg(Napi::Env env,
                                  const Napi::Value& val,
                                  size_t arg_index,
                                  const std::shared_ptr<ArrayInfo>& array_info,
                                  uint8_t* slot,
                                  void** arg_value_ptr,
                                  std::vector<std::vector<uint8_t>>& large_buffers,
                                  std::vector<size_t>* large_indices,
                                  std::vector<Napi::ObjectReference>* owners) {
  size_t array_size = array_info->GetSize();

  // Buffer di overflow se l'array supera lo slot
  uint8_t* dest = slot;
  size_t dest_size = ARG_SLOT_SIZE;
  if (array_size > ARG_SLOT_SIZE) {
    large_buffers.emplace_back(array_size, 0);
    dest = large_buffers.back().data();
    dest_size = array_size;
    *arg_value_ptr = dest;
    if (large_indices) {
      large_indices->push_back(arg_index);
    }
  }

  if (const std::optional<std::span<uint8_t>> bytes =
        val.IsObject() && !val.IsArrayBuffer() ? MemoryBytes(val) : std::nullopt) {
    if (bytes->size() < array_size) {
      throw Napi::TypeError::New(env, "Buffer too small for array");
    }
    memcpy(dest, bytes->data(), array_size);
  } else {
    if (!array_info->JSToArray(env, val, std::span(dest, dest_size), owners)) {
      if (env.IsExceptionPending()) {
        throw env.GetAndClearPendingException();
      }
      throw Napi::TypeError::New(env, "Failed to convert JS value to array");
    }
  }
}

}  // namespace ctypes
