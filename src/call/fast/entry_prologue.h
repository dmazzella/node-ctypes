#pragma once

#include <cmath>
#include <cstdint>
#include <format>

#include "call/function_marshal.h"

namespace ctypes {

// Selettore constexpr condiviso da tutti i trampoline tipizzati T (con o senza void).
template <bool AllowVoid = false, typename MakeCallback>
[[nodiscard]] constexpr napi_callback DispatchArithmeticCType(CType type,
                                                              napi_callback fallback,
                                                              MakeCallback&& make) noexcept {
  if constexpr (AllowVoid) {
    if (type == CType::CTYPES_VOID) {
      return make.template operator()<void>();
    }
  }
  switch (type) {
    case CType::CTYPES_BOOL:
      return make.template operator()<bool>();
    case CType::CTYPES_INT8:
      return make.template operator()<int8_t>();
    case CType::CTYPES_UINT8:
      return make.template operator()<uint8_t>();
    case CType::CTYPES_INT16:
      return make.template operator()<int16_t>();
    case CType::CTYPES_UINT16:
      return make.template operator()<uint16_t>();
    case CType::CTYPES_INT32:
      return make.template operator()<int32_t>();
    case CType::CTYPES_UINT32:
      return make.template operator()<uint32_t>();
    case CType::CTYPES_INT64:
      return make.template operator()<int64_t>();
    case CType::CTYPES_UINT64:
      return make.template operator()<uint64_t>();
    case CType::CTYPES_FLOAT:
      return make.template operator()<float>();
    case CType::CTYPES_DOUBLE:
      return make.template operator()<double>();
    default:
      return fallback;
  }
}

// Guardia POD (distruttore banale: compatibile con __try/__except su MSVC senza C2712)
// per prologo/epilogo dei trampoline sincroni diretti senza use_errno / use_last_error.
struct RawFastCallGuard {
  Library* lib = nullptr;
  CTypesAddon* addon = nullptr;
  uint32_t* depth = nullptr;
  uint32_t saved_budget = 0;

  CTYPES_ALWAYS_INLINE void Enter(Library* library, CTypesAddon* addon_ptr, uint32_t& call_depth) noexcept {
    lib = library;
    addon = addon_ptr;
    depth = &call_depth;
    if (lib != nullptr) {
      lib->BeginCall();
    }
    *depth = 1;
    if (addon != nullptr) [[likely]] {
      saved_budget = addon->EnterScopelessCallbacks();
#ifdef _WIN32
      StoreSystemLastError(addon->system_last_error);
#endif
    }
  }

  CTYPES_ALWAYS_INLINE void Leave() noexcept {
    if (addon != nullptr) [[likely]] {
#ifdef _WIN32
      addon->system_last_error = LoadSystemLastError();
#endif
      addon->LeaveScopelessCallbacks(saved_budget);
    }
    *depth = 0;
    if (lib != nullptr) {
      lib->EndCall();
    }
  }
};
static_assert(std::is_trivially_destructible_v<RawFastCallGuard>);

// CoreDirectEntry per gli altri ritorni scalari (uint32, int64, bool,
// puntatore, ...): il valore è convertito da ReturnScalar secondo return_type_.
struct AnyScalarReturn {};

// CoreDirectEntry per ritorni struct restituiti nel Buffer riusato (struct_result_).
struct StructReturn {};

[[nodiscard]] constexpr bool IsDirectPointerReturn(CType type) noexcept {
  return IsDirectScalarReturn(type) || type == CType::CTYPES_STRING;
}

template <typename T>
CTYPES_ALWAYS_INLINE void StoreDirectFrameSlot(const aotffi::DirectCallFrame& df, uint8_t* slot, T value) noexcept {
  if constexpr (aotffi::kHostAbi == aotffi::AbiKind::kAppleArm64 && sizeof(T) < sizeof(uint64_t)) {
    if (slot >= df.stack) {
      std::memcpy(slot, &value, sizeof(T));
      return;
    }
  }
  StoreArgument(slot, value);
}

CTYPES_ALWAYS_INLINE void StoreTypedExtraBitsToDirectFrame(const std::byte* bits,
                                                           CType type,
                                                           const aotffi::DirectCallFrame& df,
                                                           uint8_t* slot) noexcept {
  if constexpr (aotffi::kHostAbi == aotffi::AbiKind::kAppleArm64) {
    if (slot >= df.stack && CTypeSize(type) < sizeof(uint64_t)) {
      alignas(8) uint64_t tmp = 0;
      StoreTypedExtraBits(bits, type, reinterpret_cast<uint8_t*>(&tmp));
      std::memcpy(slot, &tmp, CTypeSize(type));
      return;
    }
  }
  StoreTypedExtraBits(bits, type, slot);
}

[[nodiscard]] CTYPES_ALWAYS_INLINE bool TryStoreBoxedFixedToDirectFrame(napi_env env,
                                                                        const napi_fast::ScalarBoxArena* arena,
                                                                        napi_value val,
                                                                        CType expected_type,
                                                                        const aotffi::DirectCallFrame& df,
                                                                        uint8_t* slot) noexcept {
  return TryStoreBoxedFixedWith(env, arena, val, expected_type,
                                [&df, slot](auto value) noexcept { StoreDirectFrameSlot(df, slot, value); });
}

[[nodiscard]] CTYPES_ALWAYS_INLINE bool TryStoreBoxedExtraToDirectFrame(napi_env env,
                                                                        const napi_fast::ScalarBoxArena* arena,
                                                                        napi_value val,
                                                                        size_t named,
                                                                        CType expected_extra_type,
                                                                        const aotffi::DirectCallFrame& df,
                                                                        uint8_t* slot) noexcept {
  int32_t raw_ctype = 0;
  const uint8_t* bytes = nullptr;
  bool allow_fixed = false;
  if (!napi_fast::TryUnwrapScalarFastBox(env, arena, val, raw_ctype, bytes, &allow_fixed) || !allow_fixed) {
    return false;
  }
  const auto box_type = static_cast<CType>(raw_ctype);
  if (ExtraArgumentType(box_type, named) != expected_extra_type) {
    return false;
  }
  switch (box_type) {
    case CType::CTYPES_BOOL:
      if (named != 0) {
        StoreDirectFrameSlot(df, slot, static_cast<int32_t>(LoadAs<uint8_t>(bytes) != 0 ? 1 : 0));
      } else {
        StoreDirectFrameSlot(df, slot, static_cast<uint8_t>(LoadAs<uint8_t>(bytes) != 0 ? 1 : 0));
      }
      return true;
    case CType::CTYPES_INT8:
      if (named != 0) {
        StoreDirectFrameSlot(df, slot, static_cast<int32_t>(LoadAs<int8_t>(bytes)));
      } else {
        StoreDirectFrameSlot(df, slot, LoadAs<int8_t>(bytes));
      }
      return true;
    case CType::CTYPES_UINT8:
      if (named != 0) {
        StoreDirectFrameSlot(df, slot, static_cast<int32_t>(LoadAs<uint8_t>(bytes)));
      } else {
        StoreDirectFrameSlot(df, slot, LoadAs<uint8_t>(bytes));
      }
      return true;
    case CType::CTYPES_CHAR:
      if (named != 0) {
        StoreDirectFrameSlot(df, slot, static_cast<int32_t>(LoadAs<uint8_t>(bytes)));
      } else {
        StoreDirectFrameSlot(df, slot, static_cast<char>(LoadAs<uint8_t>(bytes)));
      }
      return true;
    case CType::CTYPES_INT16:
      if (named != 0) {
        StoreDirectFrameSlot(df, slot, static_cast<int32_t>(LoadAs<int16_t>(bytes)));
      } else {
        StoreDirectFrameSlot(df, slot, LoadAs<int16_t>(bytes));
      }
      return true;
    case CType::CTYPES_UINT16:
      if (named != 0) {
        StoreDirectFrameSlot(df, slot, static_cast<int32_t>(LoadAs<uint16_t>(bytes)));
      } else {
        StoreDirectFrameSlot(df, slot, LoadAs<uint16_t>(bytes));
      }
      return true;
    case CType::CTYPES_WCHAR:
      if (named != 0) {
        if constexpr (sizeof(wchar_t) == 2) {
          StoreDirectFrameSlot(df, slot, static_cast<int32_t>(LoadAs<uint16_t>(bytes)));
        } else {
          StoreDirectFrameSlot(df, slot, LoadAs<int32_t>(bytes));
        }
      } else {
        StoreDirectFrameSlot(df, slot, LoadAs<wchar_t>(bytes));
      }
      return true;
    case CType::CTYPES_FLOAT:
      if (named != 0) {
        StoreDirectFrameSlot(df, slot, static_cast<double>(LoadAs<float>(bytes)));
      } else {
        StoreDirectFrameSlot(df, slot, LoadAs<float>(bytes));
      }
      return true;
    case CType::CTYPES_DOUBLE:
      StoreDirectFrameSlot(df, slot, LoadAs<double>(bytes));
      return true;
    case CType::CTYPES_INT32:
      StoreDirectFrameSlot(df, slot, LoadAs<int32_t>(bytes));
      return true;
    case CType::CTYPES_UINT32:
      StoreDirectFrameSlot(df, slot, LoadAs<uint32_t>(bytes));
      return true;
    case CType::CTYPES_INT64:
    case CType::CTYPES_SSIZE_T:
      StoreDirectFrameSlot(df, slot, LoadAs<int64_t>(bytes));
      return true;
    case CType::CTYPES_UINT64:
    case CType::CTYPES_SIZE_T:
      StoreDirectFrameSlot(df, slot, LoadAs<uint64_t>(bytes));
      return true;
    case CType::CTYPES_LONG:
      StoreDirectFrameSlot(df, slot, LoadAs<long>(bytes));
      return true;
    case CType::CTYPES_ULONG:
      StoreDirectFrameSlot(df, slot, LoadAs<unsigned long>(bytes));
      return true;
    default:
      return false;
  }
}

[[nodiscard]] CTYPES_ALWAYS_INLINE bool TryExtractVoidPtrEntryArg(napi_env env,
                                                                  const napi_fast::ScalarBoxArena* arena,
                                                                  napi_value val,
                                                                  uintptr_t& out_addr) noexcept {
  napi_valuetype kind = napi_undefined;
  if (!napi_fast::TryRawType(env, val, kind)) [[unlikely]] {
    return false;
  }
  if (kind == napi_null || kind == napi_undefined) {
    out_addr = 0;
    return true;
  }
  if (kind == napi_bigint) {
    uint64_t word = 0;
    if (!napi_fast::TryRawBigIntWord(env, val, word)) [[unlikely]] {
      return false;
    }
    out_addr = static_cast<uintptr_t>(word);
    return true;
  }
  if (kind == napi_number) {
    double d = 0;
    int64_t v64 = 0;
    if (!napi_fast::TryRawDouble(env, val, d) || !TryExactInt(d, v64)) [[unlikely]] {
      return false;
    }
    out_addr = static_cast<uintptr_t>(static_cast<uint64_t>(v64));
    return true;
  }
  if (kind == napi_object) {
    if (napi_fast::TryRawViewData(env, val) != nullptr) {
      return false;
    }
    bool invalidated = false;
    return napi_fast::TryUnwrapPointerFastBoxKnownObject(env, arena, val, out_addr, invalidated);
  }
  if (kind == napi_function) {
    bool invalidated = false;
    return napi_fast::TryUnwrapPointerFastBoxKnownObject(env, arena, val, out_addr, invalidated);
  }
  return false;
}

template <typename StoreFn>
[[nodiscard]] CTYPES_ALWAYS_INLINE bool TryStoreRawScalarWith(napi_env env,
                                                              napi_value val,
                                                              CType type,
                                                              StoreFn&& store) noexcept {
  switch (type) {
    case CType::CTYPES_INT32: {
      double d = 0;
      int32_t v = 0;
      if (!napi_fast::TryRawDouble(env, val, d) || !TryExactInt(d, v)) [[unlikely]] {
        return false;
      }
      store(v);
      return true;
    }
    case CType::CTYPES_UINT32: {
      double d = 0;
      uint32_t v = 0;
      if (!napi_fast::TryRawDouble(env, val, d) || !TryExactInt(d, v)) [[unlikely]] {
        return false;
      }
      store(v);
      return true;
    }
    case CType::CTYPES_DOUBLE: {
      double d = 0;
      if (!napi_fast::TryRawDouble(env, val, d)) [[unlikely]] {
        return false;
      }
      store(d);
      return true;
    }
    case CType::CTYPES_FLOAT: {
      double d = 0;
      if (!napi_fast::TryRawDouble(env, val, d)) [[unlikely]] {
        return false;
      }
      store(static_cast<float>(d));
      return true;
    }
    case CType::CTYPES_INT64:
    case CType::CTYPES_SSIZE_T: {
      uint64_t bits = 0;
      if (napi_fast::TryRawBigIntWord(env, val, bits)) [[likely]] {
        store(static_cast<int64_t>(bits));
        return true;
      }
      double d = 0;
      int64_t v = 0;
      if (!napi_fast::TryRawDouble(env, val, d) || !TryExactInt(d, v)) [[unlikely]] {
        return false;
      }
      store(v);
      return true;
    }
    case CType::CTYPES_UINT64:
    case CType::CTYPES_SIZE_T: {
      uint64_t bits = 0;
      if (napi_fast::TryRawBigIntWord(env, val, bits)) [[likely]] {
        store(bits);
        return true;
      }
      double d = 0;
      uint64_t v = 0;
      if (!napi_fast::TryRawDouble(env, val, d) || !TryExactInt(d, v)) [[unlikely]] {
        return false;
      }
      store(v);
      return true;
    }
    case CType::CTYPES_LONG: {
      if constexpr (sizeof(long) == sizeof(int64_t)) {
        uint64_t bits = 0;
        if (napi_fast::TryRawBigIntWord(env, val, bits)) [[likely]] {
          store(static_cast<long>(bits));
          return true;
        }
        double d = 0;
        int64_t v = 0;
        if (!napi_fast::TryRawDouble(env, val, d) || !TryExactInt(d, v)) [[unlikely]] {
          return false;
        }
        store(static_cast<long>(v));
        return true;
      } else {
        double d = 0;
        int32_t v = 0;
        if (!napi_fast::TryRawDouble(env, val, d) || !TryExactInt(d, v)) [[unlikely]] {
          return false;
        }
        store(static_cast<long>(v));
        return true;
      }
    }
    case CType::CTYPES_ULONG: {
      if constexpr (sizeof(unsigned long) == sizeof(uint64_t)) {
        uint64_t bits = 0;
        if (napi_fast::TryRawBigIntWord(env, val, bits)) [[likely]] {
          store(static_cast<unsigned long>(bits));
          return true;
        }
        double d = 0;
        uint64_t v = 0;
        if (!napi_fast::TryRawDouble(env, val, d) || !TryExactInt(d, v)) [[unlikely]] {
          return false;
        }
        store(static_cast<unsigned long>(v));
        return true;
      } else {
        double d = 0;
        uint32_t v = 0;
        if (!napi_fast::TryRawDouble(env, val, d) || !TryExactInt(d, v)) [[unlikely]] {
          return false;
        }
        store(static_cast<unsigned long>(v));
        return true;
      }
    }
    case CType::CTYPES_INT8: {
      double d = 0;
      if (!napi_fast::TryRawDouble(env, val, d) || !(std::abs(d) < 0x1p63)) [[unlikely]] {
        return false;
      }
      const auto whole = static_cast<int64_t>(d);
      if (static_cast<double>(whole) != d) [[unlikely]] {
        return false;
      }
      store(static_cast<int8_t>(whole));
      return true;
    }
    case CType::CTYPES_UINT8: {
      double d = 0;
      if (!napi_fast::TryRawDouble(env, val, d) || !(std::abs(d) < 0x1p63)) [[unlikely]] {
        return false;
      }
      const auto whole = static_cast<int64_t>(d);
      if (static_cast<double>(whole) != d) [[unlikely]] {
        return false;
      }
      store(static_cast<uint8_t>(whole));
      return true;
    }
    case CType::CTYPES_INT16: {
      double d = 0;
      if (!napi_fast::TryRawDouble(env, val, d) || !(std::abs(d) < 0x1p63)) [[unlikely]] {
        return false;
      }
      const auto whole = static_cast<int64_t>(d);
      if (static_cast<double>(whole) != d) [[unlikely]] {
        return false;
      }
      store(static_cast<int16_t>(whole));
      return true;
    }
    case CType::CTYPES_UINT16: {
      double d = 0;
      if (!napi_fast::TryRawDouble(env, val, d) || !(std::abs(d) < 0x1p63)) [[unlikely]] {
        return false;
      }
      const auto whole = static_cast<int64_t>(d);
      if (static_cast<double>(whole) != d) [[unlikely]] {
        return false;
      }
      store(static_cast<uint16_t>(whole));
      return true;
    }
    case CType::CTYPES_BOOL: {
      bool b = false;
      if (napi_fast::TryRawBool(env, val, b)) [[likely]] {
        store(static_cast<uint8_t>(b ? 1 : 0));
        return true;
      }
      double d = 0;
      if (napi_fast::TryRawDouble(env, val, d)) {
        store(static_cast<uint8_t>(NumberTruth(d) ? 1 : 0));
        return true;
      }
      return false;
    }
    default:
      return false;
  }
}

[[nodiscard]] CTYPES_ALWAYS_INLINE bool TryStoreRawScalarToSlot(napi_env env,
                                                                napi_value val,
                                                                CType type,
                                                                uint8_t* slot) noexcept {
  return TryStoreRawScalarWith(env, val, type, [slot](auto value) noexcept { StoreArgument(slot, value); });
}

[[nodiscard]] CTYPES_ALWAYS_INLINE bool TryStoreRawScalarToDirectFrame(napi_env env,
                                                                       napi_value val,
                                                                       CType type,
                                                                       const aotffi::DirectCallFrame& df,
                                                                       uint8_t* slot) noexcept {
  return TryStoreRawScalarWith(env, val, type,
                               [&df, slot](auto value) noexcept { StoreDirectFrameSlot(df, slot, value); });
}

template <typename T, bool OnPackedStack = false>
  requires(std::same_as<T, int8_t> || std::same_as<T, uint8_t> || std::same_as<T, int16_t> || std::same_as<T, uint16_t>)
[[nodiscard]] CTYPES_ALWAYS_INLINE bool TryStoreNarrowNumber(napi_env env, napi_value val, uint8_t* slot) noexcept {
  double number = 0;
  if (!napi_fast::TryRawDouble(env, val, number) || !(std::abs(number) < 0x1p63)) [[unlikely]] {
    return false;
  }
  const auto whole = static_cast<int64_t>(number);
  if (static_cast<double>(whole) != number) [[unlikely]] {
    return false;
  }
  const auto narrowed = static_cast<T>(whole);
  if constexpr (OnPackedStack && aotffi::kHostAbi == aotffi::AbiKind::kAppleArm64) {
    std::memcpy(slot, &narrowed, sizeof(T));
  } else {
    StoreArgument(slot, narrowed);
  }
  return true;
}

template <typename T>
  requires(std::same_as<T, int8_t> || std::same_as<T, uint8_t> || std::same_as<T, int16_t> || std::same_as<T, uint16_t>)
[[nodiscard]] CTYPES_ALWAYS_INLINE bool TryStoreNarrowNumber(napi_env env,
                                                             napi_value val,
                                                             const aotffi::DirectCallFrame& df,
                                                             uint8_t* slot) noexcept {
  if constexpr (aotffi::kHostAbi == aotffi::AbiKind::kAppleArm64) {
    if (slot >= df.stack) {
      return TryStoreNarrowNumber<T, true>(env, val, slot);
    }
  }
  return TryStoreNarrowNumber<T, false>(env, val, slot);
}

inline void MarshalDirectFrameNumber(const Napi::Value& val,
                                     double number,
                                     CType type,
                                     const aotffi::DirectCallFrame& df,
                                     uint8_t* slot) {
  if constexpr (aotffi::kHostAbi == aotffi::AbiKind::kAppleArm64) {
    if (slot >= df.stack) {
      alignas(8) uint64_t tmp = 0;
      MarshalNumber(val, number, type, reinterpret_cast<uint8_t*>(&tmp));
      std::memcpy(slot, &tmp, CTypeSize(type));
      return;
    }
  }
  MarshalNumber(val, number, type, slot);
}

inline void MarshalDirectFrameIntegerBits(uint64_t bits,
                                          CType type,
                                          const aotffi::DirectCallFrame& df,
                                          uint8_t* slot) noexcept {
  if constexpr (aotffi::kHostAbi == aotffi::AbiKind::kAppleArm64) {
    if (slot >= df.stack) {
      alignas(8) uint64_t tmp = 0;
      MarshalIntegerBits(bits, type, reinterpret_cast<uint8_t*>(&tmp));
      std::memcpy(slot, &tmp, CTypeSize(type));
      return;
    }
  }
  MarshalIntegerBits(bits, type, slot);
}

template <size_t Count>
[[nodiscard]] CTYPES_ALWAYS_INLINE uint8_t* MixedDirectSlot(const aotffi::CallSignature& sig,
                                                            aotffi::DirectCallFrame& df,
                                                            size_t index) noexcept {
  if constexpr (Count != 0 && aotffi::kHostAbi != aotffi::AbiKind::kAppleArm64) {
    constexpr size_t kGpRegs = aotffi::kHostAbi == aotffi::AbiKind::kWin64  ? 4
                               : aotffi::kHostAbi == aotffi::AbiKind::kSysV ? 6
                                                                            : 8;
    if (index < kGpRegs) {
      return reinterpret_cast<uint8_t*>(&df.frame.gp[index]);
    }
    return df.stack + (index - kGpRegs) * sizeof(uint64_t);
  } else {
    return sig.DirectAt(df, index);
  }
}

[[nodiscard]] CTYPES_NOINLINE inline bool CheckDetachedRawArguments(napi_env env,
                                                                    const napi_value* argv,
                                                                    size_t argc,
                                                                    uint32_t memory_args) noexcept {
  bool ok = false;
  static_cast<void>(GuardNapiCall(env, [&]() -> napi_value {
    for (size_t i = 0; memory_args != 0 && i < argc; i++, memory_args >>= 1) {
      if ((memory_args & 1u) != 0 && IsDetachedView(Napi::Value(env, argv[i]))) {
        throw Napi::Error::New(env, std::format("argument {}: {}", i + 1, kDetachedArgumentMessage));
      }
    }
    ok = true;
    return nullptr;
  }));
  return !ok;
}

// Risolve un puntatore (Buffer/TypedArray, BigInt, null/undefined) aggiornando
// l'hint della posizione: evita la chiamata a TryViewData sui ripetuti handle BigInt.
CTYPES_ALWAYS_INLINE bool FFIFunction::ResolveHintedPointer(const Napi::Value& val,
                                                            PointerHint& hint,
                                                            void*& ptr,
                                                            bool& memory) {
  if (hint == PointerHint::kBigInt) {
    if (uint64_t addr; napi_fast::TryBigIntWord(val, addr)) [[likely]] {
      ptr = reinterpret_cast<void*>(static_cast<uintptr_t>(addr));
      return true;
    }
  } else if (hint == PointerHint::kNullish) {
    if (const napi_valuetype kind = val.Type(); kind == napi_null || kind == napi_undefined) [[likely]] {
      return true;
    }
  }
  ptr = napi_fast::TryViewData(val);
  if (ptr != nullptr) {
    memory = true;
    hint = PointerHint::kNone;
    return true;
  }
  if (hint != PointerHint::kBigInt) {
    if (uint64_t addr; napi_fast::TryBigIntWord(val, addr)) {
      ptr = reinterpret_cast<void*>(static_cast<uintptr_t>(addr));
      hint = PointerHint::kBigInt;
      return true;
    }
  }
  if (hint != PointerHint::kNullish) {
    if (const napi_valuetype kind = val.Type(); kind == napi_null || kind == napi_undefined) {
      hint = PointerHint::kNullish;
      return true;
    }
  }
  return false;
}

CTYPES_ALWAYS_INLINE bool FFIFunction::ResolveRawHintedPointer(napi_env env,
                                                               napi_value val,
                                                               PointerHint& hint,
                                                               void*& ptr,
                                                               bool& memory) noexcept {
  if (hint == PointerHint::kBigInt) {
    if (uint64_t addr; napi_fast::TryRawBigIntWord(env, val, addr)) [[likely]] {
      ptr = reinterpret_cast<void*>(static_cast<uintptr_t>(addr));
      return true;
    }
  } else if (hint == PointerHint::kNullish) {
    if (napi_valuetype kind; napi_fast::TryRawType(env, val, kind) && (kind == napi_null || kind == napi_undefined))
      [[likely]] {
      return true;
    }
  }
  ptr = napi_fast::TryRawViewData(env, val);
  if (ptr != nullptr) {
    memory = true;
    hint = PointerHint::kNone;
    return true;
  }
  if (hint != PointerHint::kBigInt) {
    if (uint64_t addr; napi_fast::TryRawBigIntWord(env, val, addr)) {
      ptr = reinterpret_cast<void*>(static_cast<uintptr_t>(addr));
      hint = PointerHint::kBigInt;
      return true;
    }
  }
  if (hint != PointerHint::kNullish) {
    if (napi_valuetype kind; napi_fast::TryRawType(env, val, kind) && (kind == napi_null || kind == napi_undefined)) {
      hint = PointerHint::kNullish;
      return true;
    }
  }
  return false;
}

}  // namespace ctypes
