#include "types/layout.h"

#include "runtime/addon.h"

namespace ctypes {

namespace {

// Il CType stabile di JS e la geometria condivisa devono descrivere gli stessi tipi.
static_assert(static_cast<int32_t>(CType::CTYPES_VOID) == static_cast<int32_t>(aotffi::TypeKind::kVoid));
static_assert(static_cast<int32_t>(CType::CTYPES_INT8) == static_cast<int32_t>(aotffi::TypeKind::kInt8));
static_assert(static_cast<int32_t>(CType::CTYPES_UINT8) == static_cast<int32_t>(aotffi::TypeKind::kUint8));
static_assert(static_cast<int32_t>(CType::CTYPES_INT16) == static_cast<int32_t>(aotffi::TypeKind::kInt16));
static_assert(static_cast<int32_t>(CType::CTYPES_UINT16) == static_cast<int32_t>(aotffi::TypeKind::kUint16));
static_assert(static_cast<int32_t>(CType::CTYPES_INT32) == static_cast<int32_t>(aotffi::TypeKind::kInt32));
static_assert(static_cast<int32_t>(CType::CTYPES_UINT32) == static_cast<int32_t>(aotffi::TypeKind::kUint32));
static_assert(static_cast<int32_t>(CType::CTYPES_INT64) == static_cast<int32_t>(aotffi::TypeKind::kInt64));
static_assert(static_cast<int32_t>(CType::CTYPES_UINT64) == static_cast<int32_t>(aotffi::TypeKind::kUint64));
static_assert(static_cast<int32_t>(CType::CTYPES_FLOAT) == static_cast<int32_t>(aotffi::TypeKind::kFloat));
static_assert(static_cast<int32_t>(CType::CTYPES_DOUBLE) == static_cast<int32_t>(aotffi::TypeKind::kDouble));
static_assert(static_cast<int32_t>(CType::CTYPES_POINTER) == static_cast<int32_t>(aotffi::TypeKind::kPointer));
static_assert(static_cast<int32_t>(CType::CTYPES_STRING) == static_cast<int32_t>(aotffi::TypeKind::kString));
static_assert(static_cast<int32_t>(CType::CTYPES_WSTRING) == static_cast<int32_t>(aotffi::TypeKind::kWString));
static_assert(static_cast<int32_t>(CType::CTYPES_WCHAR) == static_cast<int32_t>(aotffi::TypeKind::kWChar));
static_assert(static_cast<int32_t>(CType::CTYPES_BOOL) == static_cast<int32_t>(aotffi::TypeKind::kBool));
static_assert(static_cast<int32_t>(CType::CTYPES_SIZE_T) == static_cast<int32_t>(aotffi::TypeKind::kSizeT));
static_assert(static_cast<int32_t>(CType::CTYPES_SSIZE_T) == static_cast<int32_t>(aotffi::TypeKind::kSSizeT));
static_assert(static_cast<int32_t>(CType::CTYPES_LONG) == static_cast<int32_t>(aotffi::TypeKind::kLong));
static_assert(static_cast<int32_t>(CType::CTYPES_ULONG) == static_cast<int32_t>(aotffi::TypeKind::kULong));
static_assert(static_cast<int32_t>(CType::CTYPES_STRUCT) == static_cast<int32_t>(aotffi::TypeKind::kStruct));
static_assert(static_cast<int32_t>(CType::CTYPES_UNION) == static_cast<int32_t>(aotffi::TypeKind::kUnion));
static_assert(static_cast<int32_t>(CType::CTYPES_ARRAY) == static_cast<int32_t>(aotffi::TypeKind::kArray));
static_assert(static_cast<int32_t>(CType::CTYPES_CHAR) == static_cast<int32_t>(aotffi::TypeKind::kChar));
static_assert(static_cast<int32_t>(CType::CTYPES_LONGDOUBLE) == static_cast<int32_t>(aotffi::TypeKind::kLongDouble));
static_assert(static_cast<int32_t>(CType::CTYPES_COUNT) == static_cast<int32_t>(aotffi::TypeKind::kCount));

// Byte di un aggregato annidato da memoria JS (Buffer, TypedArray, DataView):
// la lunghezza deve essere esattamente quella dell'aggregato, senza copie
// parziali né troncamenti silenziosi. false (con eccezione JS) altrimenti.
[[nodiscard]] bool CopyAggregateBytes(Napi::Env env,
                                      std::span<const uint8_t> source,
                                      std::span<uint8_t> target,
                                      std::string_view what) {
  if (source.size() != target.size()) {
    Napi::TypeError::New(env, std::format("{} requires exactly {} bytes, got {}", what, target.size(), source.size()))
      .ThrowAsJavaScriptException();
    return false;
  }
  std::ranges::copy(source, target.begin());
  return true;
}

[[nodiscard]] bool IsAddressCType(CType type) noexcept {
  switch (type) {
    case CType::CTYPES_POINTER:
    case CType::CTYPES_STRING:
    case CType::CTYPES_WSTRING:
    case CType::CTYPES_INT64:
    case CType::CTYPES_UINT64:
    case CType::CTYPES_SIZE_T:
    case CType::CTYPES_SSIZE_T:
    case CType::CTYPES_LONG:
    case CType::CTYPES_ULONG:
      return true;
    default:
      return false;
  }
}

}  // namespace

void RecordRawWrite(Napi::Buffer<uint8_t> storage, std::span<uint8_t> field, Napi::Value source, bool by_value) {
  if (storage.IsEmpty() || field.empty()) {
    return;
  }
  const auto env = storage.Env();
  const auto* addon = env.GetInstanceData<CTypesAddon>();
  if (addon == nullptr || addon->record_aggregate_write.IsEmpty()) {
    if (source.IsObject()) {
      throw Napi::TypeError::New(env, "Storing managed aggregate memory requires the node-ctypes JS runtime");
    }
    return;
  }
  const auto offset = static_cast<size_t>(field.data() - storage.Data());
  addon->record_aggregate_write.Call({storage, Napi::Number::New(env, static_cast<double>(offset)),
                                      Napi::Number::New(env, static_cast<double>(field.size())), source,
                                      Napi::Boolean::New(env, by_value)});
}

// ============================================================================
// StructInfo - Logica principale (come CPython StgInfo)
// ============================================================================

StructInfo::StructInfo(bool is_union) : layout_(std::make_shared<aotffi::StructLayout>(is_union)) {}

StructInfo::~StructInfo() = default;

void StructInfo::EnsureMutable() const {
  if (finalized_) {
    throw std::logic_error(kFinalizedError);
  }
}

void StructInfo::Finalize() noexcept {
  if (finalized_) {
    return;
  }
  layout_->Finalize();
  finalized_ = true;
  bool has_address = forced_address_fields_;
  for (const auto& field : fields_) {
    if (field.struct_type) {
      field.struct_type->Finalize();
      has_address = has_address || field.struct_type->HasAddressFields();
    } else if (field.array_type) {
      field.array_type->Finalize();
      has_address = has_address || field.array_type->HasAddressFields();
    } else if (IsAddressCType(field.type)) {
      has_address = true;
    }
  }
  has_address_fields_ = has_address;
}

StructInfo::FieldInfo::FieldInfo(aotffi::StructLayout& layout,
                                 const std::string& field_name,
                                 CType field_type,
                                 std::shared_ptr<StructInfo> nested,
                                 std::shared_ptr<ArrayInfo> array,
                                 bool anonymous,
                                 size_t storage_align)
  : name(field_name),
    type(field_type),
    struct_type(std::move(nested)),
    array_type(std::move(array)),
    is_anonymous(anonymous) {
  // emplace_back ha già allocato lo spazio e il nome: dopo l'inserimento ABI nulla può lanciare.
  static_assert(std::is_nothrow_move_constructible_v<FieldInfo>);
  if (array_type) {
    layout.AddArrayField(array_type->GetLayoutPtr(), storage_align);
    array_type->Finalize();
  } else {
    layout.AddField(LayoutKind(type), struct_type ? struct_type->GetLayoutPtr() : nullptr, storage_align);
    if (struct_type) {
      struct_type->Finalize();
    }
  }
  const auto& added = layout.GetFields().back();
  offset = added.offset;
  size = added.size;
}

void StructInfo::AddField(const std::string& name,
                          CType type,
                          std::shared_ptr<StructInfo> nested,
                          bool is_anonymous,
                          size_t storage_align) {
  EnsureMutable();
  fields_.emplace_back(*layout_, name, type, std::move(nested), nullptr, is_anonymous, storage_align);
}

void StructInfo::AddArrayField(const std::string& name, std::shared_ptr<ArrayInfo> array_type, size_t storage_align) {
  EnsureMutable();
  fields_.emplace_back(*layout_, name, CType::CTYPES_ARRAY, nullptr, std::move(array_type), false, storage_align);
}

bool StructInfo::JSToStruct(Napi::Env env,
                            Napi::Object obj,
                            std::span<uint8_t> buffer,
                            std::vector<Napi::ObjectReference>* owners,
                            Napi::Buffer<uint8_t> storage) {
  const size_t total_size = GetSize();
  if (buffer.size() < total_size) {
    Napi::TypeError::New(env, "Buffer too small for struct").ThrowAsJavaScriptException();
    return false;
  }

  // Inizializza buffer a zero
  std::ranges::fill(buffer.first(total_size), uint8_t{0});

  // Copia ogni campo
  for (const auto& field : fields_) {
    const std::span<uint8_t> field_bytes = buffer.subspan(field.offset, field.size);

    if (field.array_type) {
      // Array field — single Get() + undefined test evita il doppio
      // V8-crossing di Has()+Get().
      Napi::Value value = obj.Get(field.name);
      if (value.IsUndefined()) {
        continue;  // campo opzionale
      }
      if (owners && value.IsObject()) {
        owners->push_back(Napi::Persistent(value.As<Napi::Object>()));
      }
      if (!field.array_type->JSToArray(env, value, field_bytes, owners, storage)) {
        return false;
      }
    } else if (field.struct_type) {
      // Struttura annidata
      if (field.is_anonymous) {
        // Anonymous field: leggi i suoi campi direttamente dall'oggetto
        if (!field.struct_type->JSToStruct(env, obj, field_bytes, owners, storage)) {
          return false;
        }
      } else {
        Napi::Value value = obj.Get(field.name);
        if (value.IsUndefined()) {
          continue;  // campo opzionale
        }
        // Memoria prima degli oggetti: un Buffer è anche un oggetto, e i suoi
        // campi per nome sarebbero tutti undefined (campo lasciato a zero).
        if (const std::optional<std::span<uint8_t>> bytes = MemoryBytes(value)) {
          if (!CopyAggregateBytes(env, *bytes, field_bytes, std::format("Field {}", field.name))) {
            return false;
          }
          if (!storage.IsEmpty() && field.struct_type->HasAddressFields()) {
            RecordRawWrite(storage, field_bytes, value, true);
          }
          continue;
        }
        if (!value.IsObject()) {
          Napi::TypeError::New(env, std::format("Field {} must be an object", field.name)).ThrowAsJavaScriptException();
          return false;
        }
        if (owners) {
          owners->push_back(Napi::Persistent(value.As<Napi::Object>()));
        }
        if (!field.struct_type->JSToStruct(env, value.As<Napi::Object>(), field_bytes, owners, storage)) {
          return false;
        }
      }
    } else {
      // Tipo primitivo
      Napi::Value value = obj.Get(field.name);
      if (value.IsUndefined()) {
        continue;  // campo opzionale
      }
      if (owners && value.IsObject()) {
        owners->push_back(Napi::Persistent(value.As<Napi::Object>()));
      }
      if (JSToC(value, field.type, field_bytes) < 0) {
        if (!env.IsExceptionPending()) {
          Napi::TypeError::New(env, std::format("Cannot convert value for field '{}'", field.name))
            .ThrowAsJavaScriptException();
        }
        return false;
      }
      if (!storage.IsEmpty() && IsPointerStorage(field.type)) {
        RecordRawWrite(storage, field_bytes, value, false);
      } else if (!storage.IsEmpty() && IsUnion()) {
        RecordRawWrite(storage, field_bytes, env.Null(), false);
      }
    }
  }

  return true;
}

Napi::Object StructInfo::StructToJS(Napi::Env env, const void* buffer) {
  Napi::Object obj = Napi::Object::New(env);
  WriteFieldsTo(env, buffer, obj);
  return obj;
}

void StructInfo::WriteFieldsTo(Napi::Env env, const void* buffer, Napi::Object obj) {
  for (const auto& field : fields_) {
    const void* field_ptr = static_cast<const char*>(buffer) + field.offset;

    if (field.array_type) {
      obj.Set(field.name, field.array_type->ArrayToJS(env, field_ptr));
    } else if (field.struct_type) {
      if (field.is_anonymous) {
        // Scrivi i sotto-campi direttamente nell'obj esterno: evita di
        // creare un oggetto intermedio, enumerarne le chiavi e ricopiarle
        // una a una (GetPropertyNames + N Get/Set coppie V8↔C++).
        field.struct_type->WriteFieldsTo(env, field_ptr, obj);
      } else {
        obj.Set(field.name, field.struct_type->StructToJS(env, field_ptr));
      }
    } else {
      obj.Set(field.name, CToJS(env, field_ptr, field.type));
    }
  }
}

// ============================================================================
// ArrayInfo - Logica principale
// ============================================================================

ArrayInfo::ArrayInfo(CType element_type, size_t count, std::shared_ptr<StructInfo> element_struct)
  : element_type_(element_type), count_(count), element_struct_(element_struct) {
  if (element_struct) {
    element_size_ = element_struct->GetSize();
    alignment_ = element_struct->GetAlignment();
  } else {
    element_size_ = CTypeSize(element_type);

    alignment_ = CTypeAlignment(element_type);
  }

  if (element_size_ != 0 && count_ > SIZE_MAX / 2 / element_size_) {
    throw std::overflow_error("Array layout size overflow");
  }
  size_ = element_size_ * count_;
  layout_ = std::make_shared<aotffi::ArrayLayout>(LayoutKind(element_type), count,
                                                  element_struct ? element_struct->GetLayoutPtr() : nullptr);
  Finalize();
}

ArrayInfo::~ArrayInfo() = default;

bool ArrayInfo::HasAddressFields() const noexcept {
  return element_struct_ ? element_struct_->HasAddressFields() : IsAddressCType(element_type_);
}

void ArrayInfo::Finalize() noexcept {
  if (element_struct_) {
    element_struct_->Finalize();
  }
}

bool ArrayInfo::JSToArray(Napi::Env env,
                          Napi::Value val,
                          std::span<uint8_t> buffer,
                          std::vector<Napi::ObjectReference>* owners,
                          Napi::Buffer<uint8_t> storage) {
  if (buffer.size() < size_) {
    Napi::TypeError::New(env, "Buffer too small for array").ThrowAsJavaScriptException();
    return false;
  }
  const std::span<uint8_t> bytes = buffer.first(size_);
  std::ranges::fill(bytes, uint8_t{0});

  if (val.IsArray()) {
    Napi::Array arr = val.As<Napi::Array>();
    if (arr.Length() > count_) {
      Napi::RangeError::New(env, std::format("too many initializers ({} > {})", arr.Length(), count_))
        .ThrowAsJavaScriptException();
      return false;
    }
    const size_t copy_len = arr.Length();

    for (size_t i = 0; i < copy_len; i++) {
      Napi::Value elem = arr.Get(static_cast<uint32_t>(i));
      if (owners && elem.IsObject()) {
        owners->push_back(Napi::Persistent(elem.As<Napi::Object>()));
      }
      const std::span<uint8_t> elem_bytes = bytes.subspan(i * element_size_, element_size_);

      if (element_struct_) {
        // Element è struct: controlla la memoria (Buffer, TypedArray,
        // DataView) prima di Object, perché una vista è anche un Object.
        if (const std::optional<std::span<uint8_t>> view = MemoryBytes(elem)) {
          if (!CopyAggregateBytes(env, *view, elem_bytes, std::format("Array element {}", i))) {
            return false;
          }
          if (!storage.IsEmpty() && element_struct_->HasAddressFields()) {
            RecordRawWrite(storage, elem_bytes, elem, true);
          }
        } else if (elem.IsObject()) {
          if (!element_struct_->JSToStruct(env, elem.As<Napi::Object>(), elem_bytes, owners, storage)) {
            return false;
          }
        } else {
          Napi::TypeError::New(env, std::format("Array element {} must be a struct object or Buffer", i))
            .ThrowAsJavaScriptException();
          return false;
        }
      } else {
        // Element è tipo primitivo
        if (JSToC(elem, element_type_, elem_bytes) < 0) {
          if (!env.IsExceptionPending()) {
            Napi::TypeError::New(env, std::format("Cannot convert array element {}", i)).ThrowAsJavaScriptException();
          }
          return false;
        }
        if (!storage.IsEmpty() && IsPointerStorage(element_type_)) {
          RecordRawWrite(storage, elem_bytes, elem, false);
        }
      }
    }
  } else if (const std::optional<std::span<uint8_t>> view =
               val.IsObject() && !val.IsArrayBuffer() ? MemoryBytes(val) : std::nullopt) {
    // Byte già pronti (Buffer, TypedArray, DataView), della lunghezza esatta.
    if (!CopyAggregateBytes(env, *view, bytes, "Array")) {
      return false;
    }
    if (!storage.IsEmpty() && HasAddressFields()) {
      RecordRawWrite(storage, bytes, val, true);
    }
  } else if (val.IsString() && (element_type_ == CType::CTYPES_INT8 || element_type_ == CType::CTYPES_UINT8 ||
                                element_type_ == CType::CTYPES_CHAR)) {
    // Stringa → char array (senza troncamento silenzioso né perdita dell'ultimo byte su lunghezza esatta)
    const std::string str = val.As<Napi::String>().Utf8Value();
    if (count_ > 0) {
      if (str.length() > count_) {
        Napi::RangeError::New(env, std::format("byte string too long ({}, maximum length {})", str.length(), count_))
          .ThrowAsJavaScriptException();
        return false;
      }
      if (!str.empty()) {
        std::ranges::copy_n(reinterpret_cast<const uint8_t*>(str.data()), str.length(), bytes.begin());
      }
    }
  } else {
    Napi::TypeError::New(env, "Expected array, buffer, or string").ThrowAsJavaScriptException();
    return false;
  }

  return true;
}

Napi::Array ArrayInfo::ArrayToJS(Napi::Env env, const void* buffer) {
  Napi::Array arr = Napi::Array::New(env, count_);

  for (size_t i = 0; i < count_; i++) {
    const void* elem_ptr = static_cast<const char*>(buffer) + (i * element_size_);

    if (element_struct_) {
      // Element è struct
      arr.Set(static_cast<uint32_t>(i), element_struct_->StructToJS(env, elem_ptr));
    } else {
      // Element è tipo primitivo
      arr.Set(static_cast<uint32_t>(i), CToJS(env, elem_ptr, element_type_));
    }
  }

  return arr;
}

}  // namespace ctypes
