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

template <typename T>
  requires(std::same_as<T, int8_t> || std::same_as<T, uint8_t> || std::same_as<T, int16_t> || std::same_as<T, uint16_t>)
[[nodiscard]] CTYPES_ALWAYS_INLINE bool TryStoreNarrowDouble(double number,
                                                             const aotffi::DirectCallFrame& df,
                                                             uint8_t* slot) noexcept {
  if (!(std::abs(number) < 0x1p63)) [[unlikely]] {
    return false;
  }
  const auto whole = static_cast<int64_t>(number);
  if (static_cast<double>(whole) != number) [[unlikely]] {
    return false;
  }
  StoreDirectFrameSlot(df, slot, static_cast<T>(whole));
  return true;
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
  bool threw = false;
  static_cast<void>(GuardNapiCall(env, [&]() -> napi_value {
    for (size_t i = 0; memory_args != 0 && i < argc; i++, memory_args >>= 1) {
      if ((memory_args & 1u) != 0 && IsDetachedView(Napi::Value(env, argv[i]))) {
        threw = true;
        throw Napi::Error::New(env, std::format("argument {}: {}", i + 1, kDetachedArgumentMessage));
      }
    }
    return nullptr;
  }));
  return threw;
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
