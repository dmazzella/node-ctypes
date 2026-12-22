#include "types/struct.h"

#include "runtime/addon.h"
#include "runtime/napi_fast.h"
#include "types/array.h"

namespace ctypes {
namespace {
size_t ReadAlignment(Napi::Value alignment) {
  if (alignment.IsNumber()) {
    const double n = alignment.As<Napi::Number>().DoubleValue();
    if (n >= 1 && n <= (1 << 15) && std::trunc(n) == n && std::has_single_bit(static_cast<size_t>(n))) {
      return static_cast<size_t>(n);
    }
  }
  throw Napi::RangeError::New(alignment.Env(), "alignment must be a power of two between 1 and 32768");
}

Napi::Value ReadStructBytes(Napi::Env env, StructInfo& struct_info, uint8_t* data, size_t length) {
  if (length < struct_info.GetSize()) {
    throw Napi::RangeError::New(env, "Buffer too small for struct");
  }
  struct_info.Finalize();
  return struct_info.StructToJS(env, data);
}
}  // namespace
// ============================================================================
// StructType - Napi wrapper
// ============================================================================

Napi::Function StructType::GetClass(Napi::Env env) {
  return DefineClass(env, "StructType",
                     {
                       InstanceMethod("addField", &StructType::AddField),
                       InstanceMethod("getSize", &StructType::GetSize),
                       InstanceMethod("getAlignment", &StructType::GetAlignment),
                       InstanceMethod("create", &StructType::Create),
                       InstanceMethod("read", &StructType::Read),
                       InstanceMethod("toObject", &StructType::ToObject),
                     });
}

StructType::StructType(const Napi::CallbackInfo& info) : Napi::ObjectWrap<StructType>(info) {
  info.This().As<Napi::Object>().TypeTag(&kTypeTag);
  if (const auto* addon = info.Env().GetInstanceData<CTypesAddon>()) {
    buffer_key_ = &addon->key_buffer;
  }

  // Opzionale: { union: true, alignment: N, memoryClass: true, hasAddressFields: true }
  is_union_ = false;
  bool memory_class = false;
  bool has_address_fields = false;
  size_t min_alignment = 1;
  if (info.Length() > 0 && info[0].IsObject()) {
    Napi::Object options = info[0].As<Napi::Object>();
    if (options.Has("union")) {
      is_union_ = options.Get("union").ToBoolean();
    }
    if (options.Has("memoryClass")) {
      memory_class = options.Get("memoryClass").ToBoolean();
    }
    if (options.Has("hasAddressFields")) {
      has_address_fields = options.Get("hasAddressFields").ToBoolean();
    }
    Napi::Value alignment = options.Get("alignment");
    if (alignment.IsNumber()) {
      min_alignment = ReadAlignment(alignment);
    }
  }

  struct_info_ = std::make_shared<StructInfo>(is_union_);
  struct_info_->SetMinimumAlignment(min_alignment);
  struct_info_->SetMemoryClass(memory_class);
  struct_info_->SetHasAddressFields(has_address_fields);
}

void StructType::EnsureMutable(Napi::Env env) const {
  if (struct_info_->IsFinalized()) {
    throw Napi::TypeError::New(env, StructInfo::kFinalizedError);
  }
}

Napi::Value StructType::AddField(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  EnsureMutable(env);

  if (info.Length() < 2) {
    Napi::TypeError::New(env, "Expected (name, type)").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  std::string name = info[0].As<Napi::String>().Utf8Value();

  bool is_anonymous = false;
  size_t storage_align = 0;

  // L'allineamento opzionale del campo rappresenta il packing, non cambia il tipo.
  if (info.Length() > 2 && info[2].IsObject()) {
    Napi::Object options = info[2].As<Napi::Object>();
    if (options.Has("anonymous")) {
      is_anonymous = options.Get("anonymous").ToBoolean();
    }
    const Napi::Value alignment = options.Get("alignment");
    if (!alignment.IsUndefined()) {
      storage_align = ReadAlignment(alignment);
    }
  }

  const TypeSpec spec = TypeSpecFromJS(info[1]);
  if (spec.type == CType::CTYPES_VOID) {
    throw Napi::TypeError::New(env, "Struct field type cannot be void");
  }
  EnsureMutable(env);
  if (spec.struct_info == struct_info_) {
    throw Napi::TypeError::New(env, "A structure cannot contain itself by value");
  }
  const std::shared_ptr<ArrayInfo>& array = spec.array_info;

  if (array) {
    struct_info_->AddArrayField(name, array, storage_align);
  } else {
    struct_info_->AddField(name, spec.type, spec.struct_info, is_anonymous, storage_align);
  }

  return info.This();
}

Napi::Value StructType::GetSize(const Napi::CallbackInfo& info) {
  return Napi::Number::New(info.Env(), static_cast<double>(struct_info_->GetSize()));
}

Napi::Value StructType::GetAlignment(const Napi::CallbackInfo& info) {
  return Napi::Number::New(info.Env(), static_cast<double>(struct_info_->GetAlignment()));
}

void StructType::EnsureDescriptorTemplate(Napi::Env env) {
  if (descriptors_built_) [[likely]] {
    return;
  }
  const Napi::Reference<Napi::Value>* const buffer_key = buffer_key_;
  const auto& fields = struct_info_->GetFields();
  if (fields.empty()) {
    descriptors_built_ = true;
    return;
  }
  auto* const addon = env.GetInstanceData<CTypesAddon>();
  Napi::Object tmpl = addon->object_create.Call({env.Null()}).As<Napi::Object>();

  // Per ogni campo, prepara una sola volta il descrittore { get, set, enumerable: false, configurable: false }.
  // Il Buffer è letto da `_buffer` su `info.This()` a ogni accesso.
  for (const auto& field : fields) {
    auto field_bytes = [](Napi::Env env, const Napi::Value& value, size_t offset, size_t size) -> uint8_t* {
      uint8_t* data = nullptr;
      size_t length = 0;
      if (!napi_fast::TryBufferBytes(value, data, length) || (length == 0 && IsUnusableEmptyMemory(value)) ||
          offset > length || size > length - offset) {
        throw Napi::TypeError::New(env, "Invalid struct buffer");
      }
      return data + offset;
    };
    auto field_data = [field_bytes, buffer_key](const Napi::CallbackInfo& info, size_t offset,
                                                size_t size) -> uint8_t* {
      const Napi::Env env = info.Env();
      const Napi::Value self = info.This();
      if (!self.IsObject()) {
        throw Napi::TypeError::New(env, "Invalid struct instance");
      }
      return field_bytes(env, napi_fast::GetProperty(env, self, buffer_key, "_buffer"), offset, size);
    };

    auto getter = [field_data, offset = field.offset, size = field.size, type = field.type,
                   struct_type = field.struct_type,
                   array_type = field.array_type](const Napi::CallbackInfo& info) -> Napi::Value {
      uint8_t* ptr = field_data(info, offset, size);
      if (struct_type) {
        return struct_type->StructToJS(info.Env(), ptr);
      }
      if (array_type) {
        return array_type->ArrayToJS(info.Env(), ptr);
      }
      return CToJS(info.Env(), ptr, type);
    };

    auto setter = [field_bytes, buffer_key, offset = field.offset, size = field.size, type = field.type,
                   struct_type = field.struct_type, array_type = field.array_type, name = field.name,
                   overlaps =
                     is_union_ && struct_info_->HasAddressFields()](const Napi::CallbackInfo& info) -> Napi::Value {
      Napi::Env env = info.Env();
      const Napi::Value self = info.This();
      if (!self.IsObject()) {
        throw Napi::TypeError::New(env, "Invalid struct instance");
      }
      if (info.Length() == 0) {
        return env.Undefined();
      }
      const Napi::Value value = info[0];
      if (!struct_type && !array_type && !value.IsObject()) {
        const auto buffer = napi_fast::GetProperty(env, self, buffer_key, "_buffer");
        const std::span dest(field_bytes(env, buffer, offset, size), size);
        if (JSToC(value, type, dest) < 0) {
          throw Napi::TypeError::New(env, std::format("Cannot assign field '{}'", name));
        }
        if (overlaps || IsPointerStorage(type)) {
          RecordRawWrite(buffer.As<Napi::Buffer<uint8_t>>(), dest, env.Null(), false);
        }
        return env.Undefined();
      }
      constexpr size_t kInlineStage = 64;
      std::array<uint8_t, kInlineStage> inline_stage;
      std::vector<uint8_t> heap_stage;
      Napi::Buffer<uint8_t> owned_stage;
      if ((struct_type && struct_type->HasAddressFields()) || (array_type && array_type->HasAddressFields())) {
        owned_stage = Napi::Buffer<uint8_t>::New(env, size);
      } else if (size > kInlineStage) {
        heap_stage.resize(size);
      }
      const std::span<uint8_t> target(!owned_stage.IsEmpty() ? owned_stage.Data()
                                      : size > kInlineStage  ? heap_stage.data()
                                                             : inline_stage.data(),
                                      size);
      const Napi::Value buffer = napi_fast::GetProperty(env, self, buffer_key, "_buffer");
      uint8_t* const current = field_bytes(env, buffer, offset, size);
      if (size > 0) {
        std::memcpy(target.data(), current, size);
      }
      if (struct_type) {
        uint8_t* src_data = nullptr;
        size_t src_length = 0;
        if (napi_fast::TryBufferBytes(value, src_data, src_length)) {
          if (src_length == 0) {
            ThrowIfUnusableEmptyMemory(value);
          }
          if (src_length < size) {
            throw Napi::RangeError::New(env, std::format("Buffer too small for field '{}'", name));
          }
          if (size > 0) {
            std::memcpy(target.data(), src_data, size);
          }
          if (!owned_stage.IsEmpty()) {
            RecordRawWrite(owned_stage, target, value, true);
          }
        } else if (value.IsObject()) {
          if (!struct_type->JSToStruct(env, value.As<Napi::Object>(), target, nullptr, owned_stage)) {
            return env.Undefined();
          }
        } else {
          throw Napi::TypeError::New(env, std::format("Cannot assign field '{}'", name));
        }
      } else if (array_type) {
        if (!array_type->JSToArray(env, value, target, nullptr, owned_stage)) {
          return env.Undefined();
        }
      } else if (JSToC(value, type, target) < 0) {
        throw Napi::TypeError::New(env, std::format("Cannot assign field '{}'", name));
      }
      uint8_t* after_data = nullptr;
      size_t after_length = 0;
      if (!napi_fast::TryBufferBytes(buffer, after_data, after_length) ||
          (after_length == 0 && IsUnusableEmptyMemory(buffer)) || offset > after_length ||
          size > after_length - offset) {
        throw Napi::TypeError::New(env, "Invalid struct buffer");
      }
      const std::span dest(after_data + offset, size);
      if (size > 0) {
        std::memcpy(dest.data(), target.data(), size);
      }
      if (!owned_stage.IsEmpty()) {
        RecordRawWrite(buffer.As<Napi::Buffer<uint8_t>>(), dest, owned_stage, true);
      } else if (IsPointerStorage(type)) {
        RecordRawWrite(buffer.As<Napi::Buffer<uint8_t>>(), dest, value, false);
      } else if (overlaps) {
        RecordRawWrite(buffer.As<Napi::Buffer<uint8_t>>(), dest, env.Null(), false);
      }
      return env.Undefined();
    };

    Napi::Object entry = addon->object_create.Call({env.Null()}).As<Napi::Object>();
    entry.Set("get", Napi::Function::New(env, getter, field.name));
    entry.Set("set", Napi::Function::New(env, setter, field.name));
    entry.Set("enumerable", Napi::Boolean::New(env, false));
    entry.Set("configurable", Napi::Boolean::New(env, false));
    napi_fast::DefineOwnDataProperty(env, tmpl, nullptr, field.name.c_str(), entry);
  }
  descriptor_template_ = Napi::Persistent(tmpl);
  descriptors_built_ = true;
}

Napi::Value StructType::Create(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  struct_info_->Finalize();

  // Crea buffer interno
  size_t size = struct_info_->GetSize();
  Napi::Buffer<uint8_t> buffer = Napi::Buffer<uint8_t>::New(env, size);

  if (info.Length() > 0 && info[0].IsObject()) {
    if (!struct_info_->JSToStruct(env, info[0].As<Napi::Object>(), std::span(buffer.Data(), size), nullptr,
                                  struct_info_->HasAddressFields() ? buffer : Napi::Buffer<uint8_t>{})) {
      return env.Undefined();
    }
  } else {
    std::memset(buffer.Data(), 0, size);
  }

  EnsureDescriptorTemplate(env);
  Napi::Object obj = Napi::Object::New(env);
  napi_fast::DefineOwnDataProperty(env, obj, buffer_key_, "_buffer", buffer);
  if (!descriptor_template_.IsEmpty()) [[likely]] {
    auto* const addon = env.GetInstanceData<CTypesAddon>();
    const std::array<napi_value, 2> args = {obj, napi_fast::RawRefValue(env, descriptor_template_)};
    static_cast<void>(
      napi_fast::CallRefInScope(env, addon->object_define_properties, env.Undefined(), args.size(), args.data()));
  }
  return obj;
}

Napi::Value StructType::ReadBuffer(const Napi::Buffer<uint8_t>& buffer) {
  return ReadStructBytes(buffer.Env(), *struct_info_, buffer.Data(), buffer.Length());
}

Napi::Value StructType::Read(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  uint8_t* data = nullptr;
  size_t length = 0;

  if (info.Length() < 1 || !napi_fast::TryBufferBytes(info[0], data, length)) {
    Napi::TypeError::New(env, "Expected a Buffer").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  if (length == 0) {
    ThrowIfUnusableEmptyMemory(info[0]);
  }

  return ReadStructBytes(env, *struct_info_, data, length);
}

Napi::Value StructType::ToObject(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 1) {
    Napi::TypeError::New(env, "Expected at least one argument").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  Napi::Value arg = info[0];
  uint8_t* data = nullptr;
  size_t length = 0;

  // Se è un buffer, convertilo direttamente
  if (napi_fast::TryBufferBytes(arg, data, length)) {
    if (length == 0) {
      ThrowIfUnusableEmptyMemory(arg);
    }
    return ReadStructBytes(env, *struct_info_, data, length);
  }

  // Se è un oggetto con _buffer, estrai il buffer — single GetProperty()
  if (arg.IsObject()) {
    Napi::Value bufferVal = napi_fast::GetProperty(env, arg, buffer_key_, "_buffer");
    if (napi_fast::TryBufferBytes(bufferVal, data, length)) {
      if (length == 0) {
        ThrowIfUnusableEmptyMemory(bufferVal);
      }
      return ReadStructBytes(env, *struct_info_, data, length);
    }
  }

  Napi::TypeError::New(env, "Expected a Buffer or struct instance").ThrowAsJavaScriptException();
  return env.Undefined();
}

}  // namespace ctypes
