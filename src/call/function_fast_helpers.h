#pragma once

#include <cmath>
#include <cstdint>
#include <format>

#include "call/function_marshal.h"

namespace ctypes {

// CoreDirectEntry per gli altri ritorni scalari (uint32, int64, bool,
// puntatore, ...): il valore è convertito da ReturnScalar secondo return_type_.
struct AnyScalarReturn {};

// CoreDirectEntry per ritorni struct restituiti nel Buffer riusato (struct_result_).
struct StructReturn {};

[[nodiscard]] constexpr bool IsDirectPointerReturn(CType type) noexcept {
  return IsDirectScalarReturn(type) || type == CType::CTYPES_STRING;
}

template <typename T>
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
  StoreArgument(slot, static_cast<T>(whole));
  return true;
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
  }
  return sig.DirectAt(df, index);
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
