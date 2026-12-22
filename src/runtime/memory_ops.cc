#include "runtime/addon.h"
#include "runtime/foreign_fault.h"
#include "runtime/napi_fast.h"
#include "types/types.h"

namespace ctypes {

namespace {

// Offset o dimensione in byte: un number finito, intero, non negativo e
// rappresentabile esattamente (al più 2^53 - 1), entro size_t. std::nullopt
// per NaN, infiniti, frazionari, negativi o fuori range (nessun troncamento).
[[nodiscard]] std::optional<size_t> ByteCount(const Napi::Value& value) {
  double number = 0;
  if (!napi_fast::TryDouble(value, number) || !(number >= 0) || number != std::trunc(number) ||
      number > 9007199254740991.0 || number > static_cast<double>(SIZE_MAX)) {
    return std::nullopt;
  }
  return static_cast<size_t>(number);
}

// Offset opzionale di readValue / writeValue (argomento non number: 0).
[[nodiscard]] size_t ValueOffset(const Napi::CallbackInfo& info, size_t index) {
  if (info.Length() <= index) {
    return 0;
  }
  double number = 0;
  if (!napi_fast::TryDouble(info[index], number)) {
    return 0;
  }
  if (!(number >= 0) || number != std::trunc(number) || number > 9007199254740991.0 ||
      number > static_cast<double>(SIZE_MAX)) {
    throw Napi::RangeError::New(info.Env(), "Offset must be a non-negative integer");
  }
  return static_cast<size_t>(number);
}

// `size` byte da `offset` stanno in un Buffer di `buffer_size` byte (senza
// overflow di offset + size).
[[nodiscard]] constexpr bool FitsInBuffer(size_t offset, size_t size, size_t buffer_size) noexcept {
  return offset <= buffer_size && size <= buffer_size - offset;
}

// Puntatore di readValue / writeValue: Buffer, BigInt (senza perdita di
// precisione) o number. Gli altri valori lanciano TypeError.
[[nodiscard]] void* ValuePointer(Napi::Env env,
                                 const Napi::Value& value,
                                 std::optional<size_t>* out_buffer_size = nullptr) {
  uint8_t* data = nullptr;
  size_t length = 0;
  if (napi_fast::TryBufferBytes(value, data, length)) {
    if (length == 0) {
      ThrowIfUnusableEmptyMemory(value);
    }
    if (out_buffer_size != nullptr) {
      *out_buffer_size = length;
    }
    return data;
  }
  if (value.IsBigInt()) {
    bool lossless;
    const uint64_t addr = value.As<Napi::BigInt>().Uint64Value(&lossless);
    if (!lossless) {
      throw Napi::TypeError::New(env, "BigInt conversion to pointer lost precision");
    }
    return reinterpret_cast<void*>(addr);
  }
  if (value.IsNumber()) {
    return reinterpret_cast<void*>(static_cast<uintptr_t>(value.ToNumber().Int64Value()));
  }
  throw Napi::TypeError::New(env, "Invalid pointer type");
}

// Sorgente di string_at / wstring_at: Buffer (letto entro la sua lunghezza) o
// indirizzo. Il layer JS risolve istanze, array e puntatori; null/undefined
// danno NULL, qualsiasi altro valore lancia (ritorna false).
[[nodiscard]] bool StringSource(const Napi::Value& value, const uint8_t*& ptr, size_t& limit_bytes) {
  ptr = nullptr;
  limit_bytes = SIZE_MAX;
  uint8_t* data = nullptr;
  size_t length = 0;
  if (napi_fast::TryBufferBytes(value, data, length)) {
    limit_bytes = length;
    if (limit_bytes == 0) {
      ThrowIfUnusableEmptyMemory(value);
    }
    ptr = data;
    return true;
  }
  if (value.IsBigInt()) {
    bool lossless;
    ptr = reinterpret_cast<const uint8_t*>(value.As<Napi::BigInt>().Uint64Value(&lossless));
    return true;
  }
  if (value.IsNumber()) {
    ptr = reinterpret_cast<const uint8_t*>(static_cast<uintptr_t>(value.As<Napi::Number>().Int64Value()));
    return true;
  }
  if (value.IsNull() || value.IsUndefined()) {
    return true;
  }
  Napi::TypeError::New(value.Env(), "Expected a Buffer, an address or null").ThrowAsJavaScriptException();
  return false;
}

// Python string_at / wstring_at: con `size` si leggono esattamente `size`
// unità (NUL interni compresi), altrimenti fino al NUL. Ritorna false se ha
// lanciato un'eccezione JS.
[[nodiscard]] bool StringLength(const Napi::CallbackInfo& info,
                                size_t unit,
                                size_t limit_bytes,
                                std::optional<size_t>& size) {
  if (info.Length() > 1 && info[1].IsNumber()) {
    const std::optional<size_t> count = ByteCount(info[1]);
    if (!count || *count > (SIZE_MAX / 2) / unit) {
      Napi::RangeError::New(info.Env(), "Invalid size: must be a non-negative integer").ThrowAsJavaScriptException();
      return false;
    }
    size = *count;
    if (limit_bytes != SIZE_MAX && *size * unit > limit_bytes) {
      Napi::RangeError::New(info.Env(), "size exceeds the buffer length").ThrowAsJavaScriptException();
      return false;
    }
  }
  return true;
}

inline constexpr size_t kMaxStringLength = sizeof(void*) == 4 ? (size_t{1} << 28) - 16 : (size_t{1} << 29) - 24;

template <typename T, typename Make>
[[nodiscard]] Napi::Value CopyGuarded(Napi::Env env, const void* source, size_t count, size_t max_count, Make&& make) {
  std::array<T, 256 / sizeof(T)> small;
  std::unique_ptr<T[]> large;
  ForeignFault fault;
  if (count > small.size()) {
    InvokeForeign(fault, [source] {
      const auto* first = static_cast<const volatile uint8_t*>(source);
      for (size_t i = 0; i < sizeof(T); i++) {
        [[maybe_unused]] const uint8_t byte = first[i];
      }
    });
    ThrowIfForeignFault(env, fault);
    if (count > max_count) {
      throw Napi::RangeError::New(
        env, std::format("Invalid string length: {} units exceed the maximum JS string length", count));
    }
    large = std::make_unique_for_overwrite<T[]>(count);
  }
  T* const data = large ? large.get() : small.data();
  InvokeForeign(fault, [data, source, count] { std::memcpy(data, source, count * sizeof(T)); });
  ThrowIfForeignFault(env, fault);
  return make(data, count);
}

[[nodiscard]] uint8_t* MemoryArgument(Napi::Env env,
                                      const Napi::Value& value,
                                      size_t size,
                                      const char* name,
                                      const char* function = "memmove") {
  if (const std::optional<std::span<uint8_t>> bytes = MemoryBytes(value)) {
    if (bytes->size() < size) {
      throw Napi::RangeError::New(env, std::format("{}: {} is smaller than {} bytes", function, name, size));
    }
    return bytes->data();
  }
  uintptr_t address = 0;
  if (value.IsBigInt()) {
    bool lossless;
    address = static_cast<uintptr_t>(value.As<Napi::BigInt>().Uint64Value(&lossless));
  } else if (value.IsNumber()) {
    address = static_cast<uintptr_t>(value.As<Napi::Number>().Int64Value());
  } else {
    throw Napi::TypeError::New(env, std::format("{}: {} must be a Buffer or an address", function, name));
  }
  if (address == 0) {
    throw Napi::TypeError::New(env, std::format("{}: {} is a NULL pointer", function, name));
  }
  return reinterpret_cast<uint8_t*>(address);
}

[[nodiscard]] Napi::Value ZeroSizeDestination(Napi::Env env, const Napi::Value& value, const char* function) {
  if (value.IsNull() || (value.IsBigInt() && value.As<Napi::BigInt>().WordCount() == 0) ||
      (value.IsNumber() && value.As<Napi::Number>().DoubleValue() == 0)) {
    return Napi::BigInt::New(env, uint64_t{0});
  }
  return Napi::BigInt::New(
    env, static_cast<uint64_t>(reinterpret_cast<uintptr_t>(MemoryArgument(env, value, 0, "dst", function))));
}

struct MemoryRange {
  uint8_t* data = nullptr;
  uint8_t* address = nullptr;
  size_t length = 0;
};

MemoryRange MemoryRangeArguments(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 4) {
    throw Napi::TypeError::New(env, "readMemory/writeMemory(buf, offset, length, address)");
  }
  uint8_t* data = nullptr;
  size_t byte_length = 0;
  if (!napi_fast::TypedArrayBytes(info[0], data, byte_length)) {
    return {};
  }
  const std::optional<size_t> offset = ByteCount(info[1]);
  const std::optional<size_t> length = ByteCount(info[2]);
  if (!offset || !length) {
    throw Napi::RangeError::New(env, "readMemory/writeMemory: offset and length must be non-negative integers");
  }
  if (!FitsInBuffer(*offset, *length, byte_length)) {
    throw Napi::RangeError::New(env, "readMemory/writeMemory: range outside the buffer");
  }
  uintptr_t address = 0;
  Napi::Value value = info[3];
  if (value.Type() == napi_number) {
    address = static_cast<uintptr_t>(value.As<Napi::Number>().Int64Value());
  } else {
    bool lossless;
    address = static_cast<uintptr_t>(value.As<Napi::BigInt>().Uint64Value(&lossless));
  }
  if (address == 0) {
    throw Napi::TypeError::New(env, "readMemory/writeMemory: NULL address");
  }
  return {data + *offset, reinterpret_cast<uint8_t*>(address), *length};
}

}  // namespace

Napi::Value CTypesAddon::DyldSharedCacheContains(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
#ifdef __APPLE__
  if (info.Length() > 0 && info[0].IsString()) {
    if (__builtin_available(macOS 11.0, *)) {
      const std::string path = info[0].As<Napi::String>().Utf8Value();
      return Napi::Boolean::New(env, _dyld_shared_cache_contains_path(path.c_str()));
    }
  }
#endif
  return Napi::Boolean::New(env, false);
}

Napi::Value CTypesAddon::Alloc(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 1 || !info[0].IsNumber()) {
    Napi::TypeError::New(env, "Size (number) expected").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  const std::optional<size_t> size = ByteCount(info[0]);
  if (!size || *size == 0 || *size > SIZE_MAX / 2) {
    Napi::RangeError::New(env, "Invalid buffer size: must be a positive integer within reasonable limits")
      .ThrowAsJavaScriptException();
    return env.Undefined();
  }

  return Napi::Buffer<uint8_t>::New(env, *size);
}

Napi::Value CTypesAddon::ReadValue(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 2) {
    Napi::TypeError::New(env, "Pointer and type required").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  std::optional<size_t> buffer_size;
  void* const ptr = ValuePointer(env, info[0], &buffer_size);

  if (!info[1].IsNumber()) {
    Napi::TypeError::New(env, "Type must be a CType enum value (number)").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  const CType ctype = CTypeFromJS(info[1]);
  const size_t offset = ValueOffset(info, 2);

  if (!ptr) {
    return env.Null();
  }

  if (buffer_size) {
    const size_t type_size = CTypeSize(ctype);
    if (!FitsInBuffer(offset, type_size, *buffer_size)) {
      Napi::RangeError::New(env, "Read would exceed buffer bounds").ThrowAsJavaScriptException();
      return env.Undefined();
    }
  }

  void* read_ptr = static_cast<uint8_t*>(ptr) + offset;
  return CToJS(env, read_ptr, ctype);
}

Napi::Value CTypesAddon::WriteValue(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 3) {
    Napi::TypeError::New(env, "Pointer, type and value required").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  std::optional<size_t> buffer_size;
  void* const ptr = ValuePointer(env, info[0], &buffer_size);

  if (!info[1].IsNumber()) {
    Napi::TypeError::New(env, "Type must be a CType enum value (number)").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  const CType ctype = CTypeFromJS(info[1]);
  const size_t offset = ValueOffset(info, 3);

  if (!ptr) {
    Napi::Error::New(env, "Cannot write to null pointer").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  const size_t type_size = CTypeSize(ctype);
  if (buffer_size && !FitsInBuffer(offset, type_size, *buffer_size)) {
    Napi::RangeError::New(env, "Write would exceed buffer bounds").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  const std::span<uint8_t> target(static_cast<uint8_t*>(ptr) + offset, type_size);
  const int written = JSToC(info[2], ctype, target);
  if (written < 0) {
    Napi::Error::New(env, "Failed to write value").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  return Napi::Number::New(env, written);
}

Napi::Value CTypesAddon::SizeOf(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 1 || !info[0].IsNumber()) {
    Napi::TypeError::New(env, "CType enum value (number) required").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  const CType ctype = CTypeFromJS(info[0]);
  return Napi::Number::New(env, static_cast<double>(CTypeSize(ctype)));
}

Napi::Value CTypesAddon::AlignOf(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsNumber()) {
    throw Napi::TypeError::New(env, "CType enum value (number) required");
  }
  return Napi::Number::New(env, static_cast<double>(CTypeAlignment(CTypeFromJS(info[0]))));
}

Napi::Value CTypesAddon::CreateCString(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 1 || !info[0].IsString()) {
    Napi::TypeError::New(env, "String expected").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  std::string str = info[0].As<Napi::String>().Utf8Value();
  auto buffer = Napi::Buffer<char>::New(env, str.length() + 1);
  memcpy(buffer.Data(), str.c_str(), str.length() + 1);
  return buffer;
}

Napi::Value CTypesAddon::ReadCString(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 1) {
    Napi::TypeError::New(env, "Pointer required").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  const uint8_t* source;
  size_t limit_bytes;
  if (!StringSource(info[0], source, limit_bytes)) {
    return env.Undefined();
  }
  if (!source) {
    return env.Null();
  }
  const char* ptr = reinterpret_cast<const char*>(source);

  std::optional<size_t> size;
  if (!StringLength(info, 1, limit_bytes, size)) {
    return env.Undefined();
  }

  ForeignFault fault;
  size_t len = 0;
  if (size) {
    len = *size;
  } else {
    InvokeForeign(fault, [ptr, limit_bytes, &len] {
      if (limit_bytes == SIZE_MAX) {
        len = std::strlen(ptr);
      } else {
        const void* nul = std::memchr(ptr, '\0', limit_bytes);
        len = nul ? static_cast<size_t>(static_cast<const char*>(nul) - ptr) : limit_bytes;
      }
    });
    ThrowIfForeignFault(env, fault);
  }

  if (info.Length() > 2 && info[2].IsBoolean() && info[2].As<Napi::Boolean>().Value()) {
    return CopyGuarded<char>(env, ptr, len, kMaxStringLength,
                             [env](const char* data, size_t n) { return napi_fast::Latin1String(env, data, n); });
  }
  return CopyGuarded<char>(env, ptr, len, 3 * kMaxStringLength, [env](const char* data, size_t n) -> Napi::Value {
    return Napi::String::New(env, data, n);
  });
}

Napi::Value CTypesAddon::ReadWString(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 1) {
    Napi::TypeError::New(env, "Pointer required").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  const uint8_t* ptr;
  size_t limit_bytes;
  if (!StringSource(info[0], ptr, limit_bytes)) {
    return env.Undefined();
  }
  if (!ptr) {
    return env.Null();
  }

  std::optional<size_t> size;
  if (!StringLength(info, sizeof(wchar_t), limit_bytes, size)) {
    return env.Undefined();
  }

  ForeignFault fault;
  size_t len = 0;
  if (size) {
    len = *size;
  } else {
    const size_t max_len = limit_bytes == SIZE_MAX ? SIZE_MAX : limit_bytes / sizeof(wchar_t);
    InvokeForeign(fault, [ptr, max_len, &len] {
      while (len < max_len && LoadAs<wchar_t>(ptr + len * sizeof(wchar_t)) != L'\0') {
        len++;
      }
    });
    ThrowIfForeignFault(env, fault);
  }

  return CopyGuarded<wchar_t>(env, ptr, len, kMaxStringLength, [env](const wchar_t* data, size_t n) -> Napi::Value {
    return WideToJS(env, std::wstring_view(data, n));
  });
}

Napi::Value CTypesAddon::AddressOf(const Napi::CallbackInfo& info) {
  const Napi::Env env = info.Env();
  if (info.Length() >= 1) [[likely]] {
    if (void* const data = napi_fast::TryViewData(info[0]); data != nullptr) [[likely]] {
      return Napi::Value(env, napi_fast::PointerBigInt(env, static_cast<uint64_t>(reinterpret_cast<uintptr_t>(data))));
    }
  }
  const std::optional<std::span<uint8_t>> bytes = info.Length() < 1 ? std::nullopt : MemoryBytes(info[0]);
  if (!bytes) {
    throw Napi::TypeError::New(env, "addressOf requires a Buffer, typed view or ArrayBuffer");
  }
  return Napi::Value(env,
                     napi_fast::PointerBigInt(env, static_cast<uint64_t>(reinterpret_cast<uintptr_t>(bytes->data()))));
}

Napi::Value CTypesAddon::Memmove(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 3 || !info[2].IsNumber()) {
    Napi::TypeError::New(env, "memmove(dst, src, size) requires a numeric size").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  const std::optional<size_t> count = ByteCount(info[2]);
  if (!count) {
    throw Napi::RangeError::New(env, "memmove: size must be a non-negative safe integer");
  }
  const size_t size = *count;
  if (size == 0) {
    return ZeroSizeDestination(env, info[0], "memmove");
  }
  uint8_t* const dst = MemoryArgument(env, info[0], size, "dst");
  const uint8_t* const src = MemoryArgument(env, info[1], size, "src");
  ForeignFault fault;
  InvokeForeign(fault, [dst, src, size] { memmove(dst, src, size); });
  ThrowIfForeignFault(env, fault);
  return Napi::BigInt::New(env, static_cast<uint64_t>(reinterpret_cast<uintptr_t>(dst)));
}

Napi::Value CTypesAddon::Memset(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 3) {
    throw Napi::TypeError::New(env, "memset(dst, value, size) requires a numeric value and size");
  }
  const std::optional<size_t> count = ByteCount(info[2]);
  if (!count) {
    throw Napi::RangeError::New(env, "memset: size must be a non-negative safe integer");
  }
  const size_t size = *count;
  const int value = info[1].As<Napi::Number>().Int32Value();
  if (size == 0) {
    return ZeroSizeDestination(env, info[0], "memset");
  }
  uint8_t* const dst = MemoryArgument(env, info[0], size, "dst", "memset");
  ForeignFault fault;
  InvokeForeign(fault, [dst, value, size] { memset(dst, value, size); });
  ThrowIfForeignFault(env, fault);
  return Napi::BigInt::New(env, static_cast<uint64_t>(reinterpret_cast<uintptr_t>(dst)));
}

Napi::Value CTypesAddon::ReadMemory(const Napi::CallbackInfo& info) {
  MemoryRange range = MemoryRangeArguments(info);
  if (range.length > 0) {
    memmove(range.data, range.address, range.length);
  }
  return info.Env().Undefined();
}

Napi::Value CTypesAddon::WriteMemory(const Napi::CallbackInfo& info) {
  MemoryRange range = MemoryRangeArguments(info);
  if (range.length > 0) {
    memmove(range.address, range.data, range.length);
  }
  return info.Env().Undefined();
}

Napi::Value CTypesAddon::PtrToBuffer(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 2) {
    Napi::TypeError::New(env, "Address and size required").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  void* ptr = nullptr;
  if (info[0].IsBigInt()) {
    bool lossless;
    const uint64_t addr = info[0].As<Napi::BigInt>().Uint64Value(&lossless);
    ptr = reinterpret_cast<void*>(addr);
  } else if (info[0].IsNumber()) {
    ptr = reinterpret_cast<void*>(static_cast<uintptr_t>(info[0].ToNumber().Int64Value()));
  } else {
    Napi::TypeError::New(env, "Address must be BigInt or Number").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  if (!ptr) {
    return env.Null();
  }

  if (!info[1].IsNumber()) {
    Napi::TypeError::New(env, "Size (number) expected").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  const std::optional<size_t> size = ByteCount(info[1]);
  if (!size || *size == 0 || *size > SIZE_MAX / 2) {
    Napi::RangeError::New(env, "Invalid buffer size: must be a positive integer within reasonable limits")
      .ThrowAsJavaScriptException();
    return env.Undefined();
  }

  return Napi::Buffer<uint8_t>::New(env, static_cast<uint8_t*>(ptr), *size, [](Napi::Env, void*) {});
}

}  // namespace ctypes
