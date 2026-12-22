#pragma once

#include "call/signature.h"
#include "runtime/addon.h"
#include "runtime/shared.h"
#include "types/layout.h"
#include "types/types.h"

namespace ctypes {

// Costanti per ottimizzazione
inline constexpr size_t MAX_INLINE_ARGS = 16;
inline constexpr size_t kMaxSimpleArgs = 32;
inline constexpr size_t ARG_SLOT_SIZE = 16;  // Abbastanza per qualsiasi tipo base
inline constexpr size_t RETURN_BUFFER_SIZE = 64;
inline constexpr size_t MAX_VARIADIC_EXTRA_ARGS = MAX_INLINE_ARGS;
inline constexpr size_t MAX_CACHED_EXTRA_CALLS = 16;
inline constexpr size_t SMALL_STRING_BUFFER = 1024;

// Valore restituito dal piano AOT: byte grezzi, letti con LoadAs<T>.
struct ReturnValue {
  alignas(
    std::max<size_t>(8, alignof(long double))) std::array<std::byte, std::max<size_t>(8, sizeof(long double))> bytes{};
};
static_assert(sizeof(ReturnValue) >= sizeof(AbiWord) && sizeof(ReturnValue) >= sizeof(long double));

inline constexpr size_t kInlineReturnAlignment = 16;

[[nodiscard]] inline void* AlignedReturnArea(std::vector<uint8_t>& buffer, size_t size, size_t alignment) {
  const size_t slack = alignment > __STDCPP_DEFAULT_NEW_ALIGNMENT__ ? alignment - 1 : 0;
  buffer.resize(size + slack);
  void* area = buffer.data();
  size_t space = buffer.size();
  return std::align(std::max<size_t>(alignment, 1), size, area, space);
}

// Firme concrete dedotte o variadiche, preparate al primo utilizzo.
struct ExtraCallCache {
  abi::CallPlan plan;
  bool prepared = false;
  ExtraCallCache() = default;
  ExtraCallCache(const ExtraCallCache&) = delete;
  ExtraCallCache& operator=(const ExtraCallCache&) = delete;
  size_t total_args = 0;
  size_t extra_count = 0;
  std::array<CType, kMaxSimpleArgs> extra_types{};
  std::vector<CType> extra_types_overflow;
  std::vector<std::shared_ptr<StructInfo>> extra_structs;
  bool valid = false;
  bool needs_typed_extras = false;
  uint64_t inferred_type_code = 0;
  uint32_t in_use = 0;

  [[nodiscard]] std::span<const CType> ExtraTypes() const noexcept {
    return extra_types_overflow.empty() ? std::span<const CType>(extra_types.data(), extra_count)
                                        : std::span<const CType>(extra_types_overflow);
  }
};

// Buffer heap di una chiamata sincrona.
struct CallScratch {
  std::vector<char> strings;
  std::vector<std::pair<size_t, size_t>> string_fixups;
  std::vector<uint8_t> arg_storage;
  std::vector<void*> arg_values;
  std::vector<std::vector<uint8_t>> large_args;
  std::vector<uint8_t> return_buffer;
  std::vector<uint8_t> call_scratch;

  static constexpr size_t kMaxRetainedCallScratch = 256 * 1024;

  void TrimCallScratch() noexcept {
    if (call_scratch.capacity() > kMaxRetainedCallScratch) {
      std::vector<uint8_t>{}.swap(call_scratch);
    }
  }

  void Reset() {
    if (strings.capacity() > 10 * 1024 * 1024) {
      strings.clear();
      strings.shrink_to_fit();
    }
    TrimCallScratch();
    string_fixups.clear();
    large_args.clear();
  }
};

struct VariadicValue {
  CType type;
  Napi::Value value;
};

[[nodiscard]] constexpr CType ExtraArgumentType(CType type, size_t named) noexcept {
  if (named != 0) {
    switch (type) {
      case CType::CTYPES_FLOAT:
        return CType::CTYPES_DOUBLE;
      case CType::CTYPES_INT8:
      case CType::CTYPES_UINT8:
      case CType::CTYPES_INT16:
      case CType::CTYPES_UINT16:
      case CType::CTYPES_BOOL:
      case CType::CTYPES_CHAR:
      case CType::CTYPES_WCHAR:
        return CType::CTYPES_INT32;
      default:
        break;
    }
  }
  return type;
}

using StructExtras = std::vector<std::shared_ptr<StructInfo>>;

struct TypedExtras {
  static constexpr size_t kBits = 5;
  static constexpr size_t kMaxPositions = 10;
  uint64_t code = 0;
  const std::byte* bits = nullptr;
  const StructExtras* structs = nullptr;

  [[nodiscard]] std::span<const std::shared_ptr<StructInfo>> Structs(size_t count) const noexcept {
    if (structs == nullptr) {
      return {};
    }
    return std::span(*structs).first(std::min(count, structs->size()));
  }

  [[nodiscard]] const StructInfo* StructAt(size_t extra_index) const noexcept {
    return structs != nullptr && extra_index < structs->size() ? (*structs)[extra_index].get() : nullptr;
  }

  [[nodiscard]] constexpr CType At(size_t extra_index, size_t named) const noexcept {
    if (code == 0 || extra_index >= kMaxPositions) {
      return CType::CTYPES_VOID;
    }
    const auto type = static_cast<CType>((code >> (kBits * extra_index)) & ((1u << kBits) - 1));
    switch (type) {
      case CType::CTYPES_FLOAT:
      case CType::CTYPES_INT8:
      case CType::CTYPES_UINT8:
      case CType::CTYPES_INT16:
      case CType::CTYPES_UINT16:
      case CType::CTYPES_BOOL:
      case CType::CTYPES_CHAR:
      case CType::CTYPES_WCHAR:
        return ExtraArgumentType(type, named);
      case CType::CTYPES_INT32:
      case CType::CTYPES_UINT32:
      case CType::CTYPES_INT64:
      case CType::CTYPES_UINT64:
      case CType::CTYPES_LONG:
      case CType::CTYPES_ULONG:
      case CType::CTYPES_SIZE_T:
      case CType::CTYPES_SSIZE_T:
      case CType::CTYPES_DOUBLE:
        return type;
      default:
        return CType::CTYPES_VOID;
    }
  }
};

struct SavedErrorState {
  int errno_value = 0;
  uint32_t last_error = 0;
};

struct FunctionArguments {
  const Napi::CallbackInfo& callback;
  const size_t first;
  const size_t argc;
  const Napi::Env env;
  const bool result_handler;

  explicit FunctionArguments(const Napi::CallbackInfo& info, size_t first_arg = 0)
    : FunctionArguments(info, first_arg, first_arg != 0) {}
  FunctionArguments(const Napi::CallbackInfo& info, size_t first_arg, bool has_result_handler)
    : callback(info),
      first(first_arg),
      argc(info.Length() - first_arg),
      env(info.Env()),
      result_handler(has_result_handler) {}

  Napi::Env Env() const { return env; }
  size_t Length() const { return argc; }
  Napi::Value operator[](size_t index) const { return callback[index + first]; }
  bool HasResultHandler() const noexcept { return result_handler; }
};

struct RawArguments {
  const Napi::Env env;
  const napi_value* argv;
  const size_t argc;

  Napi::Env Env() const { return env; }
  size_t Length() const { return argc; }
  Napi::Value operator[](size_t index) const { return Napi::Value(env, argv[index]); }
};

template <typename T>
concept ArgumentList =
  std::same_as<T, Napi::CallbackInfo> || std::same_as<T, FunctionArguments> || std::same_as<T, RawArguments>;

// Stato dedicato alle istanze rapide di CFUNCTYPE(addr) (indipendente da FFIFunction).
struct FastFuncPtrData {
  void* fn_ptr = nullptr;
  CTypesAddon* addon = nullptr;
  Napi::ObjectReference weak_state{};
  Napi::FunctionReference js_fallback{};
  uint32_t call_depth = 0;
  CType arg0_type = CType::CTYPES_VOID;
  bool defer = false;
  bool use_full_entry = false;
  bool allow_fixed_box = false;
};

}  // namespace ctypes
