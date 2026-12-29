#include "call/function_marshal.h"

#include "runtime/addon.h"
#include "types/array.h"

namespace ctypes {

// Memoria di un argomento staccata (transfer(), transfer list) o rimasta fuori
// dai limiti di un ArrayBuffer ridimensionabile ridotto mentre il codice nativo
// poteva usarla. Node-API non permette di impedirlo; la chiamata lo segnala
// come errore. In entrambi i casi la vista riporta lunghezza zero: solo allora
// serve il controllo completo, come isUnusableMemory in lib/memory/detached.js.
[[nodiscard]] bool IsDetachedView(const Napi::Value& value) {
  if (napi_fast::TryRawViewData(value.Env(), value) != nullptr) [[likely]] {
    return false;
  }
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
  try {
    Napi::Value name = cause.Value().Get("name");
    if (name.IsString()) {
      kind = name.As<Napi::String>().Utf8Value();
    }
  } catch (...) {
  }
  std::string detail;
  try {
    detail = cause.Message();
  } catch (...) {
    detail = "unknown error";
  }
  const std::string message = std::format("argument {}: {}: {}", index + 1, kind, detail);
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
// (printf("%f", c_double(2.0))). Solo una coda variadica richiede le promozioni.
std::optional<VariadicValue> SimpleCDataArgument(const Napi::Value& val, size_t named) {
  const Napi::Object object = val.As<Napi::Object>();
  const Napi::Value ctor = object.Get("constructor");
  if (!ctor.IsFunction()) {
    return std::nullopt;
  }
  const Napi::Value code = ctor.As<Napi::Object>().Get("_type");
  if (!code.IsNumber() || !ctor.As<Napi::Object>().Get("_isSimpleCData").ToBoolean()) {
    return std::nullopt;
  }
  const std::optional<CType> type = ToCType(code.As<Napi::Number>().DoubleValue());
  if (!type) {
    return std::nullopt;
  }
  const Napi::Env env = val.Env();
  const Napi::Value value = object.Get("value");
  const CType effective = ExtraArgumentType(*type, named);
  switch (*type) {
    case CType::CTYPES_CHAR:
      return VariadicValue{effective, Napi::Number::New(env, CharFromJS(value))};
    case CType::CTYPES_WCHAR:
      return VariadicValue{effective,
                           Napi::Number::New(env, static_cast<int32_t>(static_cast<uint32_t>(WcharFromJS(value))))};
    case CType::CTYPES_VOID:
    case CType::CTYPES_STRUCT:
    case CType::CTYPES_UNION:
    case CType::CTYPES_ARRAY:
      return std::nullopt;
    default:
      return VariadicValue{effective, value};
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

VariadicValue FFIFunction::InferVariadic(const Napi::Value& val, size_t arg_index, size_t named) {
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
    if (std::optional<VariadicValue> instance = SimpleCDataArgument(val, named)) {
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
      return InferVariadic(val, arg_index, 0).type;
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
// Conversioni specializzate per i piccoli record numerici dell'API nativa.
// ============================================================================

namespace {

constexpr bool IsRecordCodecScalar(CType type) noexcept {
  switch (type) {
    case CType::CTYPES_BOOL:
    case CType::CTYPES_INT8:
    case CType::CTYPES_UINT8:
    case CType::CTYPES_INT16:
    case CType::CTYPES_UINT16:
    case CType::CTYPES_INT32:
    case CType::CTYPES_UINT32:
    case CType::CTYPES_FLOAT:
    case CType::CTYPES_DOUBLE:
      return true;
    default:
      return false;
  }
}

// Valori non numerici e viste annidate: stessa conversione/diagnostica del percorso nativo.
Napi::Value UnusualNumericField(const Napi::CallbackInfo& info) {
  const Napi::Env env = info.Env();
  if (info.Length() == 1) {
    return Napi::Number::New(env, RealFromJS(info[0]));
  }
  if (info.Length() == 2 && info[1].IsNumber()) {
    const auto maybe_type = ToCType(info[1].As<Napi::Number>().DoubleValue());
    if (!maybe_type || !IsRecordCodecScalar(*maybe_type)) {
      throw Napi::TypeError::New(env, "Invalid native record field type");
    }
    const CType type = *maybe_type;
    if (type == CType::CTYPES_FLOAT || type == CType::CTYPES_DOUBLE) {
      return Napi::Number::New(env, RealFromJS(info[0]));
    }
    alignas(8) std::array<uint8_t, 8> scratch{};
    if (JSToC(info[0], type, scratch) < 0) {
      throw Napi::TypeError::New(env, "Cannot convert native record field");
    }
    if (type == CType::CTYPES_BOOL) {
      return Napi::Number::New(env, scratch[0] != 0 ? 1 : 0);
    }
    return CToJS(env, scratch.data(), type);
  }
  if (info.Length() != 3 || !info[1].IsString() || !info[2].IsNumber()) {
    throw Napi::TypeError::New(env, "Expected a field value, name and size");
  }
  const auto name = info[1].As<Napi::String>().Utf8Value();
  const auto size = info[2].As<Napi::Number>().Uint32Value();
  const auto bytes = MemoryBytes(info[0]);
  if (!bytes) {
    throw Napi::TypeError::New(env, std::format("Field {} must be an object", name));
  }
  if (bytes->size() != size) {
    throw Napi::TypeError::New(env,
                               std::format("Field {} requires exactly {} bytes, got {}", name, size, bytes->size()));
  }
  return Napi::Buffer<uint8_t>::Copy(env, bytes->data(), bytes->size());
}

Napi::Object NumericField(Napi::Env env, CType type, size_t offset) {
  const auto leaf = Napi::Object::New(env);
  leaf.DefineProperty(Napi::PropertyDescriptor::Value("type", Napi::Number::New(env, static_cast<int>(type))));
  leaf.DefineProperty(Napi::PropertyDescriptor::Value("offset", Napi::Number::New(env, static_cast<double>(offset))));
  return leaf;
}

Napi::Array DescribeRecord(Napi::Env env, const StructInfo& root, bool input, size_t base_offset) {
  if (root.HasAddressFields() || std::endian::native != std::endian::little) {
    return {};
  }
  // Limite sul numero totale di campi, anche per layout annidati condivisi.
  static constexpr size_t kMaxRecordFields = 32;
  size_t budget = kMaxRecordFields;
  const auto describe = [&](auto& self, const StructInfo& layout, size_t base) -> Napi::Array {
    const auto& fields = layout.GetFields();
    if (layout.IsUnion() || fields.empty() || fields.size() > budget) {
      return {};
    }
    budget -= fields.size();
    const auto shape = Napi::Array::New(env, 2 * fields.size());
    if (input) {
      shape.DefineProperty(
        Napi::PropertyDescriptor::Value("offset", Napi::Number::New(env, static_cast<double>(base))));
      shape.DefineProperty(
        Napi::PropertyDescriptor::Value("size", Napi::Number::New(env, static_cast<double>(layout.GetSize()))));
    }
    size_t i = 0;
    for (const auto& field : fields) {
      if (field.array_type || field.is_anonymous || field.name == "_buffer" || field.name.size() > 128 ||
          field.name.find('\0') != std::string::npos) {
        return {};
      }
      const size_t offset = base + field.offset;
      Napi::Value entry;
      if (field.struct_type) {
        entry = self(self, *field.struct_type, offset);
        if (entry.IsEmpty()) {
          return {};
        }
      } else if (IsRecordCodecScalar(field.type)) {
        entry = NumericField(env, field.type, offset);
      } else {
        return {};
      }
      // Solo proprietà proprie: nessun setter ereditato deve vedere il piano privato.
      shape.DefineProperty(Napi::PropertyDescriptor::Value(std::to_string(i++), Napi::String::New(env, field.name)));
      shape.DefineProperty(Napi::PropertyDescriptor::Value(std::to_string(i++), entry));
    }
    return shape;
  };
  return describe(describe, root, base_offset);
}

}  // namespace

std::unique_ptr<FFIFunction::NumericRecord> FFIFunction::MakeNumericRecord(Napi::Env env,
                                                                           const StructInfo& root,
                                                                           bool input) {
  if (!addon_ || addon_->numeric_record_factory.IsEmpty() || root.GetSize() > kMaxSimpleStructReturn) {
    return {};
  }
  const auto shape = DescribeRecord(env, root, input, 0);
  if (shape.IsEmpty()) {
    return {};
  }
  auto record = std::make_unique<NumericRecord>();
  record->size = root.GetSize();
  const auto storage = Napi::ArrayBuffer::New(env, record->size);
  const auto converter =
    input ? addon_->numeric_record_factory.Call({shape, storage, Napi::Function::New(env, UnusualNumericField)})
          : addon_->numeric_record_factory.Call({shape, storage});
  if (converter.IsUndefined()) {
    return {};  // L'host non consente la compilazione di codice JavaScript da stringhe.
  }
  if (!converter.IsFunction()) {
    throw Napi::TypeError::New(env, "Numeric record factory must return a function");
  }
  record->storage = Napi::Persistent(storage);
  record->convert = Napi::Persistent(converter.As<Napi::Function>());
  return record;
}

std::unique_ptr<FFIFunction::NumericGroup> FFIFunction::MakeNumericGroup(Napi::Env env) const {
  if (!addon_ || addon_->numeric_record_factory.IsEmpty()) {
    return {};
  }
  const auto factory = addon_->numeric_record_factory.Value();
  if (!factory.HasOwnProperty("signature")) {
    return {};
  }
  const auto compile = factory.Get("signature");
  if (!compile.IsFunction()) {
    throw Napi::TypeError::New(env, "Expected a numeric signature compiler");
  }
  const size_t count = group_end_ - group_first_;
  const auto shapes = Napi::Array::New(env, count);
  auto group = std::make_unique<NumericGroup>();
  auto& codec = group->codec;
  // La coda inutilizzata dello storage inline resta separata dagli slot degli
  // altri argomenti, anche quando il writer restituisce soltanto un prefisso.
  const size_t capacity = (MAX_INLINE_ARGS - arg_types_.size()) * ARG_SLOT_SIZE;
  for (size_t j = 0; j < count; ++j) {
    const size_t i = group_first_ + j;
    const CType type = arg_types_[i];
    const size_t offset = codec.size;
    size_t size;
    Napi::Value entry;
    if (type == CType::CTYPES_STRUCT && arg_struct_infos_[i]) {
      const auto& layout = *arg_struct_infos_[i];
      size = layout.GetSize();
      if (size > kMaxSimpleStructReturn || layout.GetAlignment() > ARG_SLOT_SIZE) {
        return {};
      }
      entry = DescribeRecord(env, layout, true, offset);
      if (entry.IsEmpty()) {
        return {};
      }
    } else if (type == CType::CTYPES_FLOAT || type == CType::CTYPES_DOUBLE) {
      size = CTypeSize(type);
      entry = NumericField(env, type, offset);
    } else {
      return {};
    }
    codec.size += (size + ARG_SLOT_SIZE - 1) / ARG_SLOT_SIZE * ARG_SLOT_SIZE;
    if (codec.size > capacity) {
      return {};
    }
    group->offsets[j] = offset;
    shapes.DefineProperty(Napi::PropertyDescriptor::Value(std::to_string(j), entry));
  }
  const auto storage = Napi::ArrayBuffer::New(env, codec.size + 1);
  const auto writer =
    compile.As<Napi::Function>().Call({shapes, storage, Napi::Function::New(env, UnusualNumericField)});
  if (writer.IsUndefined()) {
    return {};
  }
  if (!writer.IsFunction()) {
    throw Napi::TypeError::New(env, "Numeric signature compiler must return a function");
  }
  codec.storage = Napi::Persistent(storage);
  codec.convert = Napi::Persistent(writer.As<Napi::Function>());
  return group;
}

void FFIFunction::PreparePrebakedNumericCall(NumericCall& nc) {
  static constexpr auto copy_done = +[](const PrebakedCopyOp*) noexcept {};
  static constexpr auto store_fp4 = [](uint8_t* dst, const uint8_t* src) noexcept {
    uint32_t v = 0;
    std::memcpy(&v, src, 4);
    alignas(16) const uint64_t q[2] = {v, 0};
    std::memcpy(dst, q, 16);
  };
  static constexpr auto store_fp8 = [](uint8_t* dst, const uint8_t* src) noexcept {
    uint64_t v = 0;
    std::memcpy(&v, src, 8);
    alignas(16) const uint64_t q[2] = {v, 0};
    std::memcpy(dst, q, 16);
  };
  static constexpr auto copy_1 = +[](const PrebakedCopyOp* op) noexcept {
    std::memcpy(op->dst, op->src, 1);
    (op + 1)->fn(op + 1);
  };
  static constexpr auto copy_2 = +[](const PrebakedCopyOp* op) noexcept {
    std::memcpy(op->dst, op->src, 2);
    (op + 1)->fn(op + 1);
  };
  static constexpr auto copy_4 = +[](const PrebakedCopyOp* op) noexcept {
    std::memcpy(op->dst, op->src, 4);
    (op + 1)->fn(op + 1);
  };
  static constexpr auto copy_8 = +[](const PrebakedCopyOp* op) noexcept {
    std::memcpy(op->dst, op->src, 8);
    (op + 1)->fn(op + 1);
  };
  static constexpr auto copy_12 = +[](const PrebakedCopyOp* op) noexcept {
    const uint8_t* const s = op->src;
    uint8_t* const d = op->dst;
    std::memcpy(d, s, 12);
    (op + 1)->fn(op + 1);
  };
  static constexpr auto copy_16 = +[](const PrebakedCopyOp* op) noexcept {
    std::memcpy(op->dst, op->src, 16);
    (op + 1)->fn(op + 1);
  };
  static constexpr auto copy_24 = +[](const PrebakedCopyOp* op) noexcept {
    const uint8_t* const s = op->src;
    uint8_t* const d = op->dst;
    std::memcpy(d, s, 24);
    (op + 1)->fn(op + 1);
  };
  static constexpr auto copy_32 = +[](const PrebakedCopyOp* op) noexcept {
    const uint8_t* const s = op->src;
    uint8_t* const d = op->dst;
    std::memcpy(d, s, 32);
    (op + 1)->fn(op + 1);
  };
  static constexpr auto copy_n = +[](const PrebakedCopyOp* op) noexcept {
    std::memcpy(op->dst, op->src, op->size);
    (op + 1)->fn(op + 1);
  };
  static constexpr auto copy_fp4 = +[](const PrebakedCopyOp* op) noexcept {
    store_fp4(op->dst, op->src);
    (op + 1)->fn(op + 1);
  };
  static constexpr auto copy_fp8 = +[](const PrebakedCopyOp* op) noexcept {
    store_fp8(op->dst, op->src);
    (op + 1)->fn(op + 1);
  };
  static constexpr auto copy_hfa_f2 = +[](const PrebakedCopyOp* op) noexcept {
    const uint8_t* const s = op->src;
    uint8_t* const d = op->dst;
    uint32_t v0 = 0, v1 = 0;
    std::memcpy(&v0, s, 4);
    std::memcpy(&v1, s + 4, 4);
    alignas(16) const uint64_t q0[2] = {v0, 0};
    alignas(16) const uint64_t q1[2] = {v1, 0};
    std::memcpy(d, q0, 16);
    std::memcpy(d + 16, q1, 16);
    (op + 1)->fn(op + 1);
  };
  static constexpr auto copy_hfa_f3 = +[](const PrebakedCopyOp* op) noexcept {
    const uint8_t* const s = op->src;
    uint8_t* const d = op->dst;
    uint32_t v0 = 0, v1 = 0, v2 = 0;
    std::memcpy(&v0, s, 4);
    std::memcpy(&v1, s + 4, 4);
    std::memcpy(&v2, s + 8, 4);
    alignas(16) const uint64_t q0[2] = {v0, 0};
    alignas(16) const uint64_t q1[2] = {v1, 0};
    alignas(16) const uint64_t q2[2] = {v2, 0};
    std::memcpy(d, q0, 16);
    std::memcpy(d + 16, q1, 16);
    std::memcpy(d + 32, q2, 16);
    (op + 1)->fn(op + 1);
  };
  static constexpr auto copy_hfa_f4 = +[](const PrebakedCopyOp* op) noexcept {
    const uint8_t* const s = op->src;
    uint8_t* const d = op->dst;
    uint32_t v0 = 0, v1 = 0, v2 = 0, v3 = 0;
    std::memcpy(&v0, s, 4);
    std::memcpy(&v1, s + 4, 4);
    std::memcpy(&v2, s + 8, 4);
    std::memcpy(&v3, s + 12, 4);
    alignas(16) const uint64_t q0[2] = {v0, 0};
    alignas(16) const uint64_t q1[2] = {v1, 0};
    alignas(16) const uint64_t q2[2] = {v2, 0};
    alignas(16) const uint64_t q3[2] = {v3, 0};
    std::memcpy(d, q0, 16);
    std::memcpy(d + 16, q1, 16);
    std::memcpy(d + 32, q2, 16);
    std::memcpy(d + 48, q3, 16);
    (op + 1)->fn(op + 1);
  };
  static constexpr auto copy_hfa_d2 = +[](const PrebakedCopyOp* op) noexcept {
    const uint8_t* const s = op->src;
    uint8_t* const d = op->dst;
    uint64_t v0 = 0, v1 = 0;
    std::memcpy(&v0, s, 8);
    std::memcpy(&v1, s + 8, 8);
    alignas(16) const uint64_t q0[2] = {v0, 0};
    alignas(16) const uint64_t q1[2] = {v1, 0};
    std::memcpy(d, q0, 16);
    std::memcpy(d + 16, q1, 16);
    (op + 1)->fn(op + 1);
  };
  static constexpr auto copy_hfa_d3 = +[](const PrebakedCopyOp* op) noexcept {
    const uint8_t* const s = op->src;
    uint8_t* const d = op->dst;
    uint64_t v0 = 0, v1 = 0, v2 = 0;
    std::memcpy(&v0, s, 8);
    std::memcpy(&v1, s + 8, 8);
    std::memcpy(&v2, s + 16, 8);
    alignas(16) const uint64_t q0[2] = {v0, 0};
    alignas(16) const uint64_t q1[2] = {v1, 0};
    alignas(16) const uint64_t q2[2] = {v2, 0};
    std::memcpy(d, q0, 16);
    std::memcpy(d + 16, q1, 16);
    std::memcpy(d + 32, q2, 16);
    (op + 1)->fn(op + 1);
  };
  static constexpr auto copy_hfa_d4 = +[](const PrebakedCopyOp* op) noexcept {
    const uint8_t* const s = op->src;
    uint8_t* const d = op->dst;
    uint64_t v0 = 0, v1 = 0, v2 = 0, v3 = 0;
    std::memcpy(&v0, s, 8);
    std::memcpy(&v1, s + 8, 8);
    std::memcpy(&v2, s + 16, 8);
    std::memcpy(&v3, s + 24, 8);
    alignas(16) const uint64_t q0[2] = {v0, 0};
    alignas(16) const uint64_t q1[2] = {v1, 0};
    alignas(16) const uint64_t q2[2] = {v2, 0};
    alignas(16) const uint64_t q3[2] = {v3, 0};
    std::memcpy(d, q0, 16);
    std::memcpy(d + 16, q1, 16);
    std::memcpy(d + 32, q2, 16);
    std::memcpy(d + 48, q3, 16);
    (op + 1)->fn(op + 1);
  };

  if (native_plan_.plan.fixed != nullptr) {
    return;
  }
  const aotffi::CallSignature& sig = native_plan_.plan.signature;
  if (!sig.IsHostExecutable() || (sig.frame_flags & aotffi::kFlagRetX87) != 0 || sig.args.size() != arg_types_.size()) {
    return;
  }

  nc.frame = aotffi::CallFrame{};
  nc.frame.stack_align = sig.stack_align;
  nc.frame.flags = sig.frame_flags;
  nc.frame.sse_count = sig.sse_count;
  if (sig.ret.kind == aotffi::ReturnKind::kSretGp0) {
    nc.frame.gp[0] = reinterpret_cast<uint64_t>(nc.return_ptr);
  } else if (sig.ret.kind == aotffi::ReturnKind::kSretX8) {
    nc.frame.indirect_ret = reinterpret_cast<uint64_t>(nc.return_ptr);
  }

  const aotffi::CallScratchRequirement req = aotffi::GetCallScratchRequirement(sig, nc.return_ptr);
  uint8_t* stack_buf = nullptr;
  void* indirect_cursor = nullptr;
  size_t indirect_rem = sig.indirect_copy_bytes;
  if (req.bytes > 0) {
    nc.scratch_storage.assign(req.bytes + req.alignment, uint8_t{0});
    void* p = nc.scratch_storage.data();
    size_t space = nc.scratch_storage.size();
    auto* const aligned_base = static_cast<uint8_t*>(std::align(req.alignment, req.bytes, p, space));
    if (aligned_base == nullptr) {
      nc.scratch_storage.clear();
      return;
    }
    if (sig.stack_size > 0) {
      stack_buf = aligned_base;
      nc.frame.stack_data = stack_buf;
      nc.frame.stack_size = sig.stack_size;
    }
    indirect_cursor = aligned_base + sig.stack_size;
  }

  const auto select_copy_fn = [](size_t size) noexcept -> PrebakedCopyOp::Fn {
    switch (size) {
      case 1:
        return copy_1;
      case 2:
        return copy_2;
      case 4:
        return copy_4;
      case 8:
        return copy_8;
      case 12:
        return copy_12;
      case 16:
        return copy_16;
      case 24:
        return copy_24;
      case 32:
        return copy_32;
      default:
        return copy_n;
    }
  };

  const auto select_fp_slot_fn = [&](size_t size) noexcept -> PrebakedCopyOp::Fn {
    return size == 4 ? copy_fp4 : size == 8 ? copy_fp8 : select_copy_fn(size);
  };

  const auto add_copy = [&](const uint8_t* src, uint8_t* dst, size_t size,
                            PrebakedCopyOp::Fn explicit_fn = nullptr) noexcept -> bool {
    if (size == 0) {
      return true;
    }
    if (nc.copy_count >= NumericCall::kMaxPrebakedCopies) {
      return false;
    }
    nc.copies[nc.copy_count++] = PrebakedCopyOp{
      .fn = explicit_fn != nullptr ? explicit_fn : select_copy_fn(size),
      .src = src,
      .dst = dst,
      .size = size,
    };
    return true;
  };

  const auto fail = [&]() noexcept {
    nc.copy_count = 0;
    nc.prebaked = false;
    nc.scratch_storage.clear();
  };

  for (size_t i = 0; i < sig.args.size(); ++i) {
    const aotffi::ArgPlacement& op = sig.args[i];
    const auto* const src = static_cast<const uint8_t*>(nc.arg_ptrs[i]);
    switch (op.kind) {
      case aotffi::ArgKind::kIgnore:
        break;
      case aotffi::ArgKind::kScalarGp:
        if (!add_copy(src, reinterpret_cast<uint8_t*>(&nc.frame.gp[op.reg0]), sizeof(uint64_t))) {
          return fail();
        }
        break;
      case aotffi::ArgKind::kScalarFp:
        if (!add_copy(src, nc.frame.fp[op.reg0], op.size, select_fp_slot_fn(op.size))) {
          return fail();
        }
        if (op.dual_win64_gp != 0 &&
            !add_copy(src, reinterpret_cast<uint8_t*>(&nc.frame.gp[op.reg0]), sizeof(uint64_t))) {
          return fail();
        }
        break;
      case aotffi::ArgKind::kStackScalarExt:
        if (!add_copy(src, stack_buf + op.stack_offset, sizeof(uint64_t))) {
          return fail();
        }
        break;
      case aotffi::ArgKind::kStackBytes:
        if (!add_copy(src, stack_buf + op.stack_offset, op.size)) {
          return fail();
        }
        break;
      case aotffi::ArgKind::kIndirectReg:
      case aotffi::ArgKind::kIndirectStack: {
        const size_t copy_align = std::max<size_t>(op.align, 16);
        void* const aligned_dst = std::align(copy_align, op.size, indirect_cursor, indirect_rem);
        if (aligned_dst == nullptr) {
          return fail();
        }
        indirect_cursor = static_cast<uint8_t*>(aligned_dst) + op.size;
        indirect_rem -= op.size;
        const auto ptr_val = reinterpret_cast<uint64_t>(aligned_dst);
        if (op.kind == aotffi::ArgKind::kIndirectReg) {
          nc.frame.gp[op.reg0] = ptr_val;
        } else {
          std::memcpy(stack_buf + op.stack_offset, &ptr_val, sizeof(ptr_val));
        }
        if (!add_copy(src, static_cast<uint8_t*>(aligned_dst), op.size)) {
          return fail();
        }
        break;
      }
      case aotffi::ArgKind::kSmallStructGp:
        if (!add_copy(src, reinterpret_cast<uint8_t*>(&nc.frame.gp[op.reg0]), op.size)) {
          return fail();
        }
        break;
      case aotffi::ArgKind::kSplitGpStack:
        if (!add_copy(src, reinterpret_cast<uint8_t*>(&nc.frame.gp[op.reg0]), sizeof(aotffi::AbiWord)) ||
            !add_copy(src + sizeof(aotffi::AbiWord), stack_buf + op.stack_offset, op.size - sizeof(aotffi::AbiWord))) {
          return fail();
        }
        break;
      case aotffi::ArgKind::kSysvMixedReg: {
        const size_t len0 = std::min<size_t>(op.size, 8);
        if (op.eb0 == aotffi::EightbyteMode::kSse) {
          if (!add_copy(src, nc.frame.fp[op.reg0], len0, select_fp_slot_fn(len0))) {
            return fail();
          }
        } else if (op.eb0 == aotffi::EightbyteMode::kGp) {
          if (!add_copy(src, reinterpret_cast<uint8_t*>(&nc.frame.gp[op.reg0]), len0)) {
            return fail();
          }
        }
        if (op.size > 8 && op.eb1 != aotffi::EightbyteMode::kNone) {
          const size_t len1 = op.size - 8;
          if (op.eb1 == aotffi::EightbyteMode::kSse) {
            if (!add_copy(src + 8, nc.frame.fp[op.reg1], len1, select_fp_slot_fn(len1))) {
              return fail();
            }
          } else if (op.eb1 == aotffi::EightbyteMode::kGp) {
            if (!add_copy(src + 8, reinterpret_cast<uint8_t*>(&nc.frame.gp[op.reg1]), len1)) {
              return fail();
            }
          }
        }
        break;
      }
      case aotffi::ArgKind::kHfaReg:
        if (op.hfa_in_gp == 0 && op.hfa_elem_size == 4 && op.hfa_count >= 2 && op.hfa_count <= 4) {
          const PrebakedCopyOp::Fn hfa_fn = op.hfa_count == 2   ? copy_hfa_f2
                                            : op.hfa_count == 3 ? copy_hfa_f3
                                                                : copy_hfa_f4;
          if (!add_copy(src, nc.frame.fp[op.reg0], static_cast<size_t>(op.hfa_count) * 4, hfa_fn)) {
            return fail();
          }
        } else if (op.hfa_in_gp == 0 && op.hfa_elem_size == 8 && op.hfa_count >= 2 && op.hfa_count <= 4) {
          const PrebakedCopyOp::Fn hfa_fn = op.hfa_count == 2   ? copy_hfa_d2
                                            : op.hfa_count == 3 ? copy_hfa_d3
                                                                : copy_hfa_d4;
          if (!add_copy(src, nc.frame.fp[op.reg0], static_cast<size_t>(op.hfa_count) * 8, hfa_fn)) {
            return fail();
          }
        } else {
          for (uint8_t e = 0; e < op.hfa_count; ++e) {
            uint8_t* const dst =
              op.hfa_in_gp != 0 ? reinterpret_cast<uint8_t*>(&nc.frame.gp[op.reg0 + e]) : nc.frame.fp[op.reg0 + e];
            const PrebakedCopyOp::Fn fn = op.hfa_in_gp != 0 ? nullptr : select_fp_slot_fn(op.hfa_elem_size);
            if (!add_copy(src + static_cast<size_t>(e) * op.hfa_elem_size, dst, op.hfa_elem_size, fn)) {
              return fail();
            }
          }
        }
        break;
    }
  }
  nc.copies[nc.copy_count].fn = copy_done;
  nc.prebaked = true;
}

std::unique_ptr<FFIFunction::NumericCall> FFIFunction::PrepareNumericCallStorage(Napi::Env env,
                                                                                 bool allow_empty_return_struct,
                                                                                 Napi::ArrayBuffer& out_storage,
                                                                                 size_t& out_base) {
  if (!addon_ || fn_ptr_ == nullptr || scalar_as_buffer_ || needs_large_scratch_ ||
      arg_types_.size() > MAX_INLINE_ARGS) {
    return nullptr;
  }
  bool has_struct = return_type_ == CType::CTYPES_STRUCT;
  if (return_type_ == CType::CTYPES_STRUCT) {
    if (!return_struct_info_ || (!allow_empty_return_struct && return_struct_info_->GetSize() == 0) ||
        return_struct_info_->GetSize() > kMaxSimpleStructReturn ||
        return_struct_info_->GetAlignment() > kInlineReturnAlignment) {
      return nullptr;
    }
  } else if (!IsDirectScalarReturn(return_type_)) {
    return nullptr;
  }

  std::array<size_t, MAX_INLINE_ARGS> capacities{};
  size_t data_bytes = kMaxSimpleStructReturn;
  for (size_t i = 0; i < arg_types_.size(); ++i) {
    const CType type = arg_types_[i];
    if (type == CType::CTYPES_STRUCT) {
      has_struct = true;
      if (i >= arg_struct_infos_.size() || !arg_struct_infos_[i]) {
        return nullptr;
      }
      const auto& layout = *arg_struct_infos_[i];
      if (layout.GetSize() > kMaxSimpleStructReturn || layout.GetAlignment() > kInlineReturnAlignment) {
        return nullptr;
      }
      capacities[i] = std::max(ARG_SLOT_SIZE, (layout.GetSize() + 15) & ~size_t{15});
    } else if (IsRecordCodecScalar(type)) {
      capacities[i] = ARG_SLOT_SIZE;
    } else {
      return nullptr;
    }
    data_bytes += capacities[i];
  }
  if (!has_struct) {
    return nullptr;
  }

  out_storage = Napi::ArrayBuffer::New(env, 32 + data_bytes);
  auto* const raw = static_cast<uint8_t*>(out_storage.Data());
  if (raw == nullptr || (reinterpret_cast<uintptr_t>(raw) & 7) != 0) {
    return nullptr;
  }
  const size_t rem = reinterpret_cast<uintptr_t>(raw + 16) & 15;
  out_base = rem == 0 ? 16 : 32 - rem;

  auto nc = std::make_unique<NumericCall>();
  nc->ctrl = reinterpret_cast<uint32_t*>(raw);
  nc->return_ptr = raw + out_base;

  size_t cursor = out_base + kMaxSimpleStructReturn;
  for (size_t i = 0; i < arg_types_.size(); ++i) {
    nc->arg_ptrs[i] = raw + cursor;
    nc->arg_capacities[i] = capacities[i];
    cursor += capacities[i];
  }

  uint32_t flags = 0;
  if (!errcheck_callback_.IsEmpty()) {
    flags |= NumericCall::kHasErrcheck;
  }
  if (pending_extras_argc_ != kAnyExtrasArgc || pending_typed_extras_ != 0 || pending_struct_extras_ != nullptr ||
      pending_struct_set_ != nullptr) {
    flags |= NumericCall::kHasPendingExtras;
  }
  *nc->ctrl = flags;
  PreparePrebakedNumericCall(*nc);
  return nc;
}

void FFIFunction::CommitNumericCall(std::unique_ptr<NumericCall> nc) noexcept {
  numeric_return_ptr_ = nc->return_ptr;
  numeric_fast_args_[0] = nc->arg_ptrs[0];
  numeric_fast_args_[1] = nc->arg_ptrs[1];
  numeric_call_ = std::move(nc);
}

Napi::Function FFIFunction::MakeNumericCall(Napi::Env env, Napi::Function raw_call) {
  if (!addon_ || addon_->numeric_record_factory.IsEmpty() || raw_call_ || struct_as_buffer_) {
    return {};
  }
  const auto factory = addon_->numeric_record_factory.Value();
  if (!factory.HasOwnProperty("call")) {
    return {};
  }
  const auto compile = factory.Get("call");
  if (!compile.IsFunction()) {
    throw Napi::TypeError::New(env, "Expected a numeric call compiler");
  }

  Napi::ArrayBuffer storage;
  size_t base = 0;
  auto nc = PrepareNumericCallStorage(env, true, storage, base);
  if (!nc) {
    return {};
  }

  Napi::Value ret_shape = env.Null();
  if (return_type_ == CType::CTYPES_STRUCT) {
    const auto described = DescribeRecord(env, *return_struct_info_, false, base);
    if (described.IsEmpty()) {
      return {};
    }
    ret_shape = described;
  }

  auto* const raw = static_cast<uint8_t*>(storage.Data());
  const auto args_shapes = Napi::Array::New(env, arg_types_.size());
  for (size_t i = 0; i < arg_types_.size(); ++i) {
    const size_t cursor = static_cast<size_t>(static_cast<uint8_t*>(nc->arg_ptrs[i]) - raw);
    Napi::Value entry;
    if (arg_types_[i] == CType::CTYPES_STRUCT) {
      const auto described = DescribeRecord(env, *arg_struct_infos_[i], true, cursor);
      if (described.IsEmpty()) {
        return {};
      }
      entry = described;
    } else {
      entry = NumericField(env, arg_types_[i], cursor);
    }
    args_shapes.DefineProperty(Napi::PropertyDescriptor::Value(std::to_string(i), entry));
  }

  const auto spec = Napi::Object::New(env);
  spec.DefineProperty(Napi::PropertyDescriptor::Value("args", args_shapes));
  spec.DefineProperty(Napi::PropertyDescriptor::Value("ret", ret_shape));

  const Napi::Function invoke = napi_fast::NewFunction(env, "invoke", SelectNumericCodecInvoker(*nc), this);
  const Napi::Function slow_arg = Napi::Function::New<&FFIFunction::NumericCodecSlowArg>(env, "slowArg", this);
  const Napi::Function slow_field = Napi::Function::New(env, UnusualNumericField);
  const Napi::Function wrap_error = Napi::Function::New<&FFIFunction::NumericCodecWrapError>(env, "wrapError", this);
  const Napi::Function read_return = Napi::Function::New<&FFIFunction::NumericCodecReadReturn>(env, "readReturn", this);
  const Napi::Value initial_scope = library_ != nullptr ? Napi::Value(library_->ResultScope(env)) : env.Null();

  const Napi::Value compiled = compile.As<Napi::Function>().Call(
    {spec, storage, invoke, raw_call, slow_arg, slow_field, wrap_error, read_return, initial_scope});
  if (compiled.IsUndefined()) {
    return {};
  }
  if (!compiled.IsObject()) {
    throw Napi::TypeError::New(env, "Numeric call compiler must return an object");
  }
  const auto bundle = compiled.As<Napi::Object>();
  const Napi::Value call_val = bundle.Get("call");
  const Napi::Value bind_val = bundle.Get("bindScope");
  if (!call_val.IsFunction() || !bind_val.IsFunction()) {
    throw Napi::TypeError::New(env, "Numeric call compiler returned invalid handlers");
  }

  nc->storage = Napi::Persistent(storage);
  if (library_ == nullptr) {
    nc->bind_scope = Napi::Persistent(bind_val.As<Napi::Function>());
  }
  CommitNumericCall(std::move(nc));
  return call_val.As<Napi::Function>();
}

Napi::Value FFIFunction::InitNumericCall(const Napi::CallbackInfo& info) {
  const Napi::Env env = info.Env();
  if (numeric_call_ != nullptr) {
    return env.Undefined();
  }
  Napi::ArrayBuffer storage;
  size_t base = 0;
  auto nc = PrepareNumericCallStorage(env, false, storage, base);
  if (!nc) {
    return env.Undefined();
  }

  auto* const raw = static_cast<uint8_t*>(storage.Data());
  const auto arg_offsets = Napi::Array::New(env, arg_types_.size());
  for (size_t i = 0; i < arg_types_.size(); ++i) {
    const size_t cursor = static_cast<size_t>(static_cast<uint8_t*>(nc->arg_ptrs[i]) - raw);
    arg_offsets.DefineProperty(
      Napi::PropertyDescriptor::Value(std::to_string(i), Napi::Number::New(env, static_cast<double>(cursor))));
  }

  const Napi::Object self = Value();
  const napi_property_descriptor owner_prop = {"_ffiFunction", nullptr, nullptr,      nullptr,
                                               nullptr,        self,    napi_default, nullptr};
  const Napi::Function invoke = napi_fast::NewFunction(env, "invoke", SelectNumericCodecInvoker(*nc), this);
  napi_fast::DefineProperties(env, invoke, std::span(&owner_prop, 1));
  const Napi::Function slow_arg = Napi::Function::New<&FFIFunction::NumericCodecSlowArg>(env, "slowArg", this);
  napi_fast::DefineProperties(env, slow_arg, std::span(&owner_prop, 1));

  nc->storage = Napi::Persistent(storage);
  if (library_ == nullptr && info.Length() >= 1 && info[0].IsFunction()) {
    nc->bind_scope = Napi::Persistent(info[0].As<Napi::Function>());
  }
  CommitNumericCall(std::move(nc));

  const auto out = Napi::Object::New(env);
  out.DefineProperty(Napi::PropertyDescriptor::Value("storage", storage));
  out.DefineProperty(Napi::PropertyDescriptor::Value("invoke", invoke));
  out.DefineProperty(Napi::PropertyDescriptor::Value("slowArg", slow_arg));
  out.DefineProperty(Napi::PropertyDescriptor::Value("retOffset", Napi::Number::New(env, static_cast<double>(base))));
  out.DefineProperty(Napi::PropertyDescriptor::Value("argOffsets", arg_offsets));
  out.DefineProperty(Napi::PropertyDescriptor::Value(
    "scope", library_ != nullptr ? Napi::Value(library_->ResultScope(env)) : env.Null()));
  return out;
}

napi_value FFIFunction::NumericCodecInvoke(napi_env env, napi_callback_info info) noexcept {
  void* data = nullptr;
  if (!napi_fast::TryGetData(env, info, data)) [[unlikely]] {
    return napi_fast::RaiseNapiStatusError(env, napi_generic_failure);
  }
  auto* const self = static_cast<FFIFunction*>(data);
  auto* const nc = self->numeric_call_.get();
  if (self->library_ != nullptr && !self->library_->IsLoaded()) [[unlikely]] {
    return GuardNapiCall(env, [&]() -> napi_value { throw Napi::Error::New(env, "Library is closed"); });
  }
  const ActiveLibraryCallScope library_scope(self->library_);
  const CountScope depth_scope(&self->call_depth_);
  const CTypesAddon::ScopelessCallbacks scopeless(self->addon_);
  ForeignFault fault;
  const SavedErrorState saved_errors = self->SwapInErrorState();
  InvokeForeign(fault, [&] { self->native_plan_.plan.Invoke(self->fn_ptr_, nc->return_ptr, nc->arg_ptrs.data()); });
  self->CaptureErrorState(saved_errors);
  if constexpr (kGuardsForeignCalls) {
    if (fault.code != 0) [[unlikely]] {
      return RaiseForeignFault(env, fault);
    }
  }
  if (self->return_type_ == CType::CTYPES_STRUCT) {
    return napi_fast::RawUndefined(env);
  }
  return RawReturnScalar(env, self->return_type_, nc->return_ptr);
}

Napi::Value FFIFunction::NumericCodecSlowArg(const Napi::CallbackInfo& info) {
  const Napi::Env env = info.Env();
  auto* const self = static_cast<FFIFunction*>(info.Data());
  auto* const nc = self != nullptr ? self->numeric_call_.get() : nullptr;
  if (nc == nullptr || (info.Length() != 2 && info.Length() != 3) || !info[0].IsNumber()) {
    throw Napi::TypeError::New(env, "Invalid numeric slow argument call");
  }
  const size_t index = info[0].As<Napi::Number>().Uint32Value();
  if (index >= self->arg_types_.size() || napi_fast::IsArrayBufferDetached(env, nc->storage.Value())) {
    throw Napi::TypeError::New(env, "Numeric call storage is unavailable");
  }
  const Napi::Value val = info[1];
  const CType type = self->arg_types_[index];
  auto* const slot = static_cast<uint8_t*>(nc->arg_ptrs[index]);
  if (type == CType::CTYPES_STRUCT) {
    auto& struct_info = *self->arg_struct_infos_[index];
    const size_t struct_size = struct_info.GetSize();
    const std::span<uint8_t> dest(slot, nc->arg_capacities[index]);
    const auto view_bytes = [](const Napi::Value& v) -> std::optional<std::span<uint8_t>> {
      return v.IsTypedArray() || v.IsDataView() ? MemoryBytes(v) : std::nullopt;
    };
    if (const auto bytes = view_bytes(val)) {
      if (bytes->size() < struct_size) {
        throw Napi::TypeError::New(env, "Buffer too small for struct");
      }
      if (struct_size > 0) {
        std::memcpy(dest.data(), bytes->data(), struct_size);
      }
    } else if (val.IsObject()) {
      const Napi::Object obj = val.As<Napi::Object>();
      const Napi::Value buf_prop =
        info.Length() == 3
          ? info[2]
          : napi_fast::GetProperty(env, obj, self->addon_ != nullptr ? &self->addon_->key_buffer : nullptr, "_buffer");
      if (const auto own_bytes = buf_prop.IsUndefined() ? std::nullopt : view_bytes(buf_prop)) {
        if (own_bytes->size() < struct_size) {
          throw Napi::TypeError::New(env, "Internal buffer too small for struct");
        }
        if (struct_size > 0) {
          std::memcpy(dest.data(), own_bytes->data(), struct_size);
        }
      } else if (!struct_info.JSToStruct(env, obj, dest)) {
        if (env.IsExceptionPending()) {
          throw env.GetAndClearPendingException();
        }
        throw Napi::TypeError::New(env, "Failed to convert JS object to struct");
      }
    } else {
      throw Napi::TypeError::New(env, std::format("expected {} instance instead of {}",
                                                  struct_info.IsUnion() ? "union" : "structure", PythonTypeName(val)));
    }
  } else if (!MarshalPrimitive(val, type, slot)) {
    MarshalOther(val, type, slot);
  }
  return env.Undefined();
}

Napi::Value FFIFunction::NumericCodecWrapError(const Napi::CallbackInfo& info) {
  const Napi::Env env = info.Env();
  const size_t index = info.Length() >= 1 && info[0].IsNumber() ? info[0].As<Napi::Number>().Uint32Value() : 0;
  const Napi::Value cause = info.Length() >= 2 ? info[1] : env.Undefined();
  if (cause.IsObject()) {
    return ArgumentErrorFor(env, index, Napi::Error(env, cause)).Value();
  }
  std::string text;
  if (cause.IsNull()) {
    text = "null";
  } else if (cause.IsUndefined()) {
    text = "undefined";
  } else if (cause.IsSymbol()) {
    text = "Symbol";
    try {
      const Napi::Value sym_ctor = env.Global().Get("Symbol");
      if (sym_ctor.IsFunction()) {
        const Napi::Value proto = sym_ctor.As<Napi::Object>().Get("prototype");
        if (proto.IsObject()) {
          const Napi::Value to_str = proto.As<Napi::Object>().Get("toString");
          if (to_str.IsFunction()) {
            text = to_str.As<Napi::Function>().Call(cause, {}).ToString().Utf8Value();
          }
        }
      }
    } catch (...) {
    }
  } else {
    try {
      text = cause.ToString().Utf8Value();
    } catch (...) {
      text = "unknown error";
    }
  }
  const std::string message = std::format("argument {}: TypeError: {}", index + 1, text);
  CTypesAddon* const addon = env.GetInstanceData<CTypesAddon>();
  if (addon != nullptr && !addon->argument_error_ctor.IsEmpty()) {
    Napi::Object options = Napi::Object::New(env);
    options.Set("cause", cause);
    return addon->argument_error_ctor.New({Napi::String::New(env, message), options});
  }
  return Napi::TypeError::New(env, message).Value();
}

Napi::Value FFIFunction::NumericCodecReadReturn(const Napi::CallbackInfo& info) {
  const Napi::Env env = info.Env();
  auto* const self = static_cast<FFIFunction*>(info.Data());
  auto* const nc = self != nullptr ? self->numeric_call_.get() : nullptr;
  if (nc == nullptr || !self->return_struct_info_ || napi_fast::IsArrayBufferDetached(env, nc->storage.Value())) {
    throw Napi::TypeError::New(env, "Numeric call return storage is unavailable");
  }
  return self->return_struct_info_->StructToJS(env, nc->return_ptr);
}

bool FFIFunction::MarshalNumericGroup(CallContext& ctx, size_t& index) {
  if (!numeric_group_) {
    numeric_group_ = MakeNumericGroup(ctx.env);
    if (!numeric_group_) {
      group_first_ = MAX_INLINE_ARGS;
      return false;
    }
  }
  const auto& group = *numeric_group_;
  const auto& codec = group.codec;
  const size_t count = group_end_ - index;
  std::array<napi_value, MAX_INLINE_ARGS> args;
  for (size_t j = 0; j < count; ++j) {
    args[j] = ctx.info[index + j];
  }
  auto storage = codec.storage.Value();
  Napi::Value result;
  try {
    result = napi_fast::CallRefInScope(ctx.env, codec.convert, ctx.env.Undefined(), count, args.data());
  } catch (const Napi::Error&) {
    // Il writer annota l'indice solo in caso di errore: ArgumentErrorFor conserverà la causa originale.
    if (storage.ByteLength() == codec.size + 1) {
      const auto failed = static_cast<const uint8_t*>(storage.Data())[codec.size];
      if (failed < count) {
        index += failed;
      }
    }
    throw;
  }
  const size_t consumed = result.As<Napi::Number>().Uint32Value();
  if (storage.ByteLength() != codec.size + 1 || consumed == 0 || consumed > count) {
    throw Napi::TypeError::New(ctx.env, "Invalid numeric signature writer result");
  }
  auto* dst = ctx.arg_storage + ctx.argc * ARG_SLOT_SIZE;
  std::memcpy(dst, storage.Data(), codec.size);
  for (size_t j = 0; j < consumed; ++j) {
    ctx.arg_values[index + j] = dst + group.offsets[j];
  }
  index += consumed - 1;
  return true;
}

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
      if (numeric_result_ && numeric_result_->depth == 0) {
        auto& codec = *numeric_result_;
        const CountScope using_codec(&codec.depth);
        auto storage = codec.storage.Value();
        if (storage.ByteLength() == codec.size) {
          std::memcpy(storage.Data(), return_data, codec.size);
          const auto result = napi_fast::CallRefInScope(env, codec.convert);
          if (!result.IsUndefined()) {
            return result;
          }
        }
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
                                   size_t& arg_index,
                                   const std::shared_ptr<StructInfo>& struct_info,
                                   uint8_t* slot,
                                   void** arg_value_ptr,
                                   std::vector<std::vector<uint8_t>>& large_buffers,
                                   CallContext* sync,
                                   std::vector<size_t>* large_indices,
                                   std::vector<Napi::ObjectReference>* owners,
                                   std::vector<Napi::ObjectReference>* copied) {
  size_t struct_size = struct_info->GetSize();

  const auto destination = [&]() {
    if (struct_size <= ARG_SLOT_SIZE) {
      return slot;
    }
    large_buffers.emplace_back(struct_size, uint8_t{0});
    auto* dest = large_buffers.back().data();
    *arg_value_ptr = dest;
    if (large_indices) {
      large_indices->push_back(arg_index);
    }
    return dest;
  };

  // Memoria JS (Buffer, TypedArray, DataView): i byte dell'aggregato.
  const auto view_bytes = [](const Napi::Value& v) -> std::optional<std::span<uint8_t>> {
    return v.IsTypedArray() || v.IsDataView() ? MemoryBytes(v) : std::nullopt;
  };
  if (const auto bytes = view_bytes(val)) {
    if (bytes->size() < struct_size) {
      throw Napi::TypeError::New(env, "Buffer too small for struct");
    }
    memcpy(destination(), bytes->data(), struct_size);
  } else if (val.IsObject()) {
    Napi::Object obj = val.As<Napi::Object>();
    const Napi::Value buf_prop =
      napi_fast::GetProperty(env, obj, addon_ != nullptr ? &addon_->key_buffer : nullptr, "_buffer");
    if (const auto own_bytes = buf_prop.IsUndefined() ? std::nullopt : view_bytes(buf_prop)) {
      // I byte sono copiati: la memoria resta viva (i suoi puntatori possono
      // riferirsi ad altra memoria JS) ma non è controllata dopo la chiamata.
      if (copied) {
        copied->push_back(Napi::Persistent(buf_prop.As<Napi::Object>()));
      }
      if (own_bytes->size() < struct_size) {
        throw Napi::TypeError::New(env, "Internal buffer too small for struct");
      }
      memcpy(destination(), own_bytes->data(), struct_size);
    } else {
      if (sync && group_first_ != MAX_INLINE_ARGS && arg_index == group_first_ && sync->argc == sync->expected_argc &&
          call_depth_ == 1 && MarshalNumericGroup(*sync, arg_index)) {
        return;
      }
      // La vista esplicita non entra nel codec. Un getter rientrante usa lo scratch
      // della chiamata annidata; gli argomenti asincroni mantengono gli owner originali.
      if (!owners && arg_types_.size() <= MAX_INLINE_ARGS && arg_index < arg_types_.size() && call_depth_ == 1) {
        if (numeric_inputs_.empty()) {
          numeric_inputs_.resize(arg_types_.size());
        }
        auto& cached = numeric_inputs_[arg_index];
        if (!cached.has_value()) {
          cached.emplace(MakeNumericRecord(env, *struct_info, true));
        }
        if (const auto& codec = *cached) {
          static_cast<void>(napi_fast::CallRefInScope(env, codec->convert, {obj}));
          auto storage = codec->storage.Value();
          if (storage.ByteLength() != struct_size) {
            throw Napi::TypeError::New(env, "Numeric record storage is detached");
          }
          std::memcpy(destination(), storage.Data(), struct_size);
          return;
        }
      }
      if (!struct_info->JSToStruct(env, obj, std::span(destination(), std::max(struct_size, ARG_SLOT_SIZE)), owners)) {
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
