#pragma once

#include "runtime/foreign_fault.h"
#include "runtime/napi_fast.h"
#include "types/types.h"

namespace ctypes {

// Confine Node-API condiviso dagli ingressi nativi grezzi: converte ogni
// eccezione C++ in eccezione JS, come details::WrapCallback di node-addon-api.
template <typename Fn>
CTYPES_ALWAYS_INLINE napi_value GuardNapiCall(napi_env env, Fn&& fn) noexcept {
  try {
    return fn();
  } catch (const Napi::Error& e) {
    e.ThrowAsJavaScriptException();
  } catch (const std::exception& e) {
    Napi::Error::New(env, e.what()).ThrowAsJavaScriptException();
  } catch (...) {
    Napi::Error::New(env, "A native exception was thrown").ThrowAsJavaScriptException();
  }
  return nullptr;
}

[[nodiscard]] CTYPES_NOINLINE inline napi_value RaiseForeignFault(napi_env env, const ForeignFault& fault) noexcept {
  return GuardNapiCall(env, [&]() -> napi_value { ThrowForeignFault(Napi::Env(env), fault); });
}

// Valore di un argomento nel suo slot (almeno 8 byte), sempre come parola
// intera: gli interi stretti estesi, un float nei 32 bit bassi con zero sopra.
template <typename T>
CTYPES_ALWAYS_INLINE void StoreArgument(uint8_t* slot, T value) noexcept {
  if constexpr (std::is_integral_v<T> && sizeof(T) < sizeof(uint64_t) && std::endian::native == std::endian::little) {
    const uint64_t word =
      std::is_signed_v<T> ? static_cast<uint64_t>(static_cast<int64_t>(value)) : static_cast<uint64_t>(value);
    std::memcpy(slot, &word, sizeof(word));
  } else if constexpr (std::same_as<T, float> && std::endian::native == std::endian::little) {
    const uint64_t word = std::bit_cast<uint32_t>(value);
    std::memcpy(slot, &word, sizeof(word));
  } else {
    std::memcpy(slot, &value, sizeof(value));
  }
}

// Verità di un number come in Python: NaN è vero (bool(float("nan"))).
[[nodiscard]] CTYPES_ALWAYS_INLINE bool NumberTruth(double number) noexcept {
  return number != 0 || std::isnan(number);
}

[[nodiscard]] CTYPES_ALWAYS_INLINE int32_t Int32FromNumber(const Napi::Value& val, double d) {
  if (int32_t v; TryExactInt(d, v)) [[likely]] {
    return v;
  }
  return static_cast<int32_t>(static_cast<uint32_t>(IntegerBitsFromDouble(val, d)));
}

[[nodiscard]] CTYPES_ALWAYS_INLINE uint32_t Uint32FromNumber(const Napi::Value& val, double d) {
  if (uint32_t v; TryExactInt(d, v)) [[likely]] {
    return v;
  }
  return static_cast<uint32_t>(IntegerBitsFromDouble(val, d));
}

[[nodiscard]] CTYPES_ALWAYS_INLINE int64_t Int64FromNumber(const Napi::Value& val, double d) {
  if (int64_t v; TryExactInt(d, v)) [[likely]] {
    return v;
  }
  return static_cast<int64_t>(IntegerBitsFromDouble(val, d));
}

template <typename T>
  requires(std::same_as<T, int8_t> || std::same_as<T, uint8_t> || std::same_as<T, int16_t> || std::same_as<T, uint16_t>)
[[nodiscard]] CTYPES_ALWAYS_INLINE T NarrowFromNumber(const Napi::Value& value, double number) {
  if (std::abs(number) < 0x1p63) [[likely]] {
    const auto whole = static_cast<int64_t>(number);
    if (static_cast<double>(whole) == number) [[likely]] {
      return static_cast<T>(whole);
    }
  }
  return static_cast<T>(IntegerBitsFromDouble(value, number));
}

// Argomento intero dai bit di un BigInt (troncati al tipo).
CTYPES_ALWAYS_INLINE void MarshalIntegerBits(uint64_t bits, CType type, uint8_t* slot) noexcept {
  switch (type) {
    case CType::CTYPES_INT8:
      StoreArgument(slot, static_cast<int8_t>(bits));
      break;
    case CType::CTYPES_UINT8:
      StoreArgument(slot, static_cast<uint8_t>(bits));
      break;
    case CType::CTYPES_INT16:
      StoreArgument(slot, static_cast<int16_t>(bits));
      break;
    case CType::CTYPES_UINT16:
      StoreArgument(slot, static_cast<uint16_t>(bits));
      break;
    case CType::CTYPES_INT32:
      StoreArgument(slot, static_cast<int32_t>(static_cast<uint32_t>(bits)));
      break;
    case CType::CTYPES_UINT32:
      StoreArgument(slot, static_cast<uint32_t>(bits));
      break;
    case CType::CTYPES_LONG:
      StoreArgument(slot, static_cast<long>(bits));
      break;
    case CType::CTYPES_ULONG:
      StoreArgument(slot, static_cast<unsigned long>(bits));
      break;
    default:
      std::memcpy(slot, &bits, sizeof(bits));
      break;
  }
}

CTYPES_ALWAYS_INLINE void MarshalNumber(const Napi::Value& val, double d, CType type, uint8_t* slot) {
  switch (type) {
    case CType::CTYPES_INT8:
      StoreArgument(slot, NarrowFromNumber<int8_t>(val, d));
      break;
    case CType::CTYPES_UINT8:
      StoreArgument(slot, NarrowFromNumber<uint8_t>(val, d));
      break;
    case CType::CTYPES_INT16:
      StoreArgument(slot, NarrowFromNumber<int16_t>(val, d));
      break;
    case CType::CTYPES_UINT16:
      StoreArgument(slot, NarrowFromNumber<uint16_t>(val, d));
      break;
    case CType::CTYPES_INT32:
      StoreArgument(slot, Int32FromNumber(val, d));
      break;
    case CType::CTYPES_UINT32:
      StoreArgument(slot, Uint32FromNumber(val, d));
      break;
    case CType::CTYPES_LONG:
      StoreArgument(slot, static_cast<long>(Int64FromNumber(val, d)));
      break;
    case CType::CTYPES_ULONG:
      StoreArgument(slot, static_cast<unsigned long>(Int64FromNumber(val, d)));
      break;
    case CType::CTYPES_FLOAT:
      StoreArgument(slot, static_cast<float>(d));
      break;
    case CType::CTYPES_DOUBLE:
      StoreArgument(slot, d);
      break;
    default: {
      const int64_t v = Int64FromNumber(val, d);
      std::memcpy(slot, &v, sizeof(v));
      break;
    }
  }
}

// Compatibilità tra il CType di uno ScalarFastBox e un parametro fisso canonico.
[[nodiscard]] constexpr bool MatchesFixedBoxCType(CType box_type, CType expected_type) noexcept {
  if (box_type == expected_type) [[likely]] {
    return true;
  }
  if constexpr (sizeof(long) == sizeof(int64_t)) {
    if ((box_type == CType::CTYPES_LONG && expected_type == CType::CTYPES_INT64) ||
        (box_type == CType::CTYPES_INT64 && expected_type == CType::CTYPES_LONG) ||
        (box_type == CType::CTYPES_ULONG && expected_type == CType::CTYPES_UINT64) ||
        (box_type == CType::CTYPES_UINT64 && expected_type == CType::CTYPES_ULONG)) {
      return true;
    }
  } else if constexpr (sizeof(long) == sizeof(int32_t)) {
    if ((box_type == CType::CTYPES_LONG && expected_type == CType::CTYPES_INT32) ||
        (box_type == CType::CTYPES_INT32 && expected_type == CType::CTYPES_LONG) ||
        (box_type == CType::CTYPES_ULONG && expected_type == CType::CTYPES_UINT32) ||
        (box_type == CType::CTYPES_UINT32 && expected_type == CType::CTYPES_ULONG)) {
      return true;
    }
  }
  if constexpr (sizeof(size_t) == sizeof(uint64_t)) {
    if ((box_type == CType::CTYPES_SIZE_T && expected_type == CType::CTYPES_UINT64) ||
        (box_type == CType::CTYPES_UINT64 && expected_type == CType::CTYPES_SIZE_T) ||
        (box_type == CType::CTYPES_SSIZE_T && expected_type == CType::CTYPES_INT64) ||
        (box_type == CType::CTYPES_INT64 && expected_type == CType::CTYPES_SSIZE_T)) {
      return true;
    }
  }
  return false;
}

template <typename T>
[[nodiscard]] CTYPES_ALWAYS_INLINE bool TryExtractBoxedArithmeticArg(napi_env env,
                                                                     const napi_fast::ScalarBoxArena* arena,
                                                                     napi_value val,
                                                                     CType expected_type,
                                                                     T& arg) noexcept {
  static_assert(std::is_arithmetic_v<T>);
  int32_t raw_ctype = 0;
  const uint8_t* bytes = nullptr;
  bool allow_fixed = false;
  if (!napi_fast::TryUnwrapScalarFastBox(env, arena, val, raw_ctype, bytes, &allow_fixed) || !allow_fixed ||
      !MatchesFixedBoxCType(static_cast<CType>(raw_ctype), expected_type)) {
    return false;
  }
  if constexpr (std::same_as<T, bool>) {
    arg = LoadAs<uint8_t>(bytes) != 0;
  } else {
    arg = LoadAs<T>(bytes);
  }
  return true;
}

template <typename StoreFn>
[[nodiscard]] CTYPES_ALWAYS_INLINE bool TryStoreBoxedFixedWith(napi_env env,
                                                               const napi_fast::ScalarBoxArena* arena,
                                                               napi_value val,
                                                               CType expected_type,
                                                               StoreFn&& store) noexcept {
  int32_t raw_ctype = 0;
  const uint8_t* bytes = nullptr;
  bool allow_fixed = false;
  if (!napi_fast::TryUnwrapScalarFastBox(env, arena, val, raw_ctype, bytes, &allow_fixed) || !allow_fixed ||
      !MatchesFixedBoxCType(static_cast<CType>(raw_ctype), expected_type)) {
    return false;
  }
  switch (expected_type) {
    case CType::CTYPES_BOOL:
      store(static_cast<uint8_t>(LoadAs<uint8_t>(bytes) != 0 ? 1 : 0));
      return true;
    case CType::CTYPES_INT8:
      store(LoadAs<int8_t>(bytes));
      return true;
    case CType::CTYPES_UINT8:
      store(LoadAs<uint8_t>(bytes));
      return true;
    case CType::CTYPES_CHAR:
      store(static_cast<char>(LoadAs<uint8_t>(bytes)));
      return true;
    case CType::CTYPES_INT16:
      store(LoadAs<int16_t>(bytes));
      return true;
    case CType::CTYPES_UINT16:
      store(LoadAs<uint16_t>(bytes));
      return true;
    case CType::CTYPES_INT32:
      store(LoadAs<int32_t>(bytes));
      return true;
    case CType::CTYPES_UINT32:
      store(LoadAs<uint32_t>(bytes));
      return true;
    case CType::CTYPES_INT64:
    case CType::CTYPES_SSIZE_T:
      store(LoadAs<int64_t>(bytes));
      return true;
    case CType::CTYPES_UINT64:
    case CType::CTYPES_SIZE_T:
      store(LoadAs<uint64_t>(bytes));
      return true;
    case CType::CTYPES_LONG:
      store(LoadAs<long>(bytes));
      return true;
    case CType::CTYPES_ULONG:
      store(LoadAs<unsigned long>(bytes));
      return true;
    case CType::CTYPES_FLOAT:
      store(LoadAs<float>(bytes));
      return true;
    case CType::CTYPES_DOUBLE:
      store(LoadAs<double>(bytes));
      return true;
    default:
      return false;
  }
}

[[nodiscard]] CTYPES_ALWAYS_INLINE bool TryStoreBoxedFixedScalar(napi_env env,
                                                                 const napi_fast::ScalarBoxArena* arena,
                                                                 napi_value val,
                                                                 CType expected_type,
                                                                 uint8_t* slot) noexcept {
  return TryStoreBoxedFixedWith(env, arena, val, expected_type,
                                [slot](auto value) noexcept { StoreArgument(slot, value); });
}

// Estrazione raw `napi_value -> T` condivisa tra UnarySameEntry e FastFuncPtrUnarySame.
template <typename T>
[[nodiscard]] CTYPES_ALWAYS_INLINE bool TryExtractRawArithmeticArg(napi_env env, napi_value val, T& arg) noexcept {
  static_assert(std::is_arithmetic_v<T>);
  if constexpr (std::same_as<T, bool>) {
    return napi_fast::TryRawBool(env, val, arg);
  } else if constexpr (std::floating_point<T>) {
    double num = 0;
    if (!napi_fast::TryRawDouble(env, val, num)) [[unlikely]] {
      return false;
    }
    arg = static_cast<T>(num);
    return true;
  } else if constexpr (sizeof(T) == sizeof(uint64_t)) {
    uint64_t bits = 0;
    if (napi_fast::TryRawBigIntWord(env, val, bits)) [[likely]] {
      arg = static_cast<T>(bits);
      return true;
    }
    double num = 0;
    int64_t v = 0;
    if (!napi_fast::TryRawDouble(env, val, num) || !TryExactInt(num, v)) [[unlikely]] {
      return false;
    }
    arg = static_cast<T>(v);
    return true;
  } else {
    using IntT = std::conditional_t<std::is_unsigned_v<T>, uint32_t, int32_t>;
    double num = 0;
    IntT v = 0;
    if (!napi_fast::TryRawDouble(env, val, num) || !TryExactInt(num, v)) [[unlikely]] {
      return false;
    }
    arg = static_cast<T>(v);
    return true;
  }
}

// Conversione raw `CallT -> napi_value` condivisa da tutti i trampoline tipizzati T.
template <typename T, typename CallT>
[[nodiscard]] CTYPES_ALWAYS_INLINE napi_value RawArithmeticToJS(napi_env env, CallT out) noexcept {
  if constexpr (std::same_as<T, bool>) {
    return napi_fast::RawBool(env, out != 0);
  } else if constexpr (std::floating_point<T>) {
    return napi_fast::RawDouble(env, static_cast<double>(out));
  } else if constexpr (sizeof(T) == sizeof(uint64_t) && std::is_unsigned_v<T>) {
    return napi_fast::RawUint64BigInt(env, out);
  } else if constexpr (sizeof(T) == sizeof(uint64_t)) {
    return napi_fast::RawInt64BigInt(env, out);
  } else if constexpr (std::is_unsigned_v<T>) {
    return napi_fast::RawUint32(env, out);
  } else {
    return napi_fast::RawInt32(env, out);
  }
}

// Conversione diretta dei ritorni scalari/puntatore (stesse regole di CToJS).
[[nodiscard]] CTYPES_ALWAYS_INLINE Napi::Value ReturnScalar(Napi::Env env, CType type, const void* ret) {
  switch (type) {
    case CType::CTYPES_VOID:
      return env.Undefined();
    case CType::CTYPES_BOOL:
      return Napi::Boolean::New(env, LoadReturnValue<uint8_t>(ret) != 0);
    case CType::CTYPES_INT8:
      return napi_fast::Int32(env, LoadReturnValue<int8_t>(ret));
    case CType::CTYPES_UINT8:
      return napi_fast::Uint32(env, LoadReturnValue<uint8_t>(ret));
    case CType::CTYPES_INT16:
      return napi_fast::Int32(env, LoadReturnValue<int16_t>(ret));
    case CType::CTYPES_UINT16:
      return napi_fast::Uint32(env, LoadReturnValue<uint16_t>(ret));
    case CType::CTYPES_INT32:
      return napi_fast::Int32(env, LoadReturnValue<int32_t>(ret));
    case CType::CTYPES_UINT32:
      return napi_fast::Uint32(env, LoadReturnValue<uint32_t>(ret));
    case CType::CTYPES_INT64:
      return Napi::BigInt::New(env, LoadReturnValue<int64_t>(ret));
    case CType::CTYPES_UINT64:
      return Napi::BigInt::New(env, LoadReturnValue<uint64_t>(ret));
    case CType::CTYPES_SIZE_T:
      return Napi::BigInt::New(env, static_cast<uint64_t>(LoadReturnValue<size_t>(ret)));
    case CType::CTYPES_SSIZE_T:
      return Napi::BigInt::New(env, static_cast<int64_t>(LoadReturnValue<ssize_t>(ret)));
    case CType::CTYPES_LONG:
      return Napi::BigInt::New(env, static_cast<int64_t>(LoadReturnValue<long>(ret)));
    case CType::CTYPES_ULONG:
      return Napi::BigInt::New(env, static_cast<uint64_t>(LoadReturnValue<unsigned long>(ret)));
    case CType::CTYPES_FLOAT:
      return Napi::Number::New(env, LoadReturnValue<float>(ret));
    case CType::CTYPES_DOUBLE:
      return Napi::Number::New(env, LoadReturnValue<double>(ret));
    case CType::CTYPES_POINTER: {
      void* const ptr = LoadReturnValue<void*>(ret);
      return ptr == nullptr ? env.Null()
                            : Napi::BigInt::New(env, static_cast<uint64_t>(reinterpret_cast<uintptr_t>(ptr)));
    }
    case CType::CTYPES_STRING: {
      const char* const str = LoadReturnValue<const char*>(ret);
      return str == nullptr ? env.Null() : Napi::String::New(env, str);
    }
    case CType::CTYPES_CHAR: {
      const char value = LoadReturnValue<char>(ret);
      return CToJS(env, &value, type);
    }
    case CType::CTYPES_WCHAR: {
      const wchar_t value = LoadReturnValue<wchar_t>(ret);
      return CToJS(env, &value, type);
    }
    default:
      return CToJS(env, ret, type);
  }
}

[[nodiscard]] CTYPES_NOINLINE inline napi_value RawReturnScalarSlow(napi_env env,
                                                                    CType type,
                                                                    const void* ret) noexcept {
  return GuardNapiCall(env, [&]() -> napi_value { return ReturnScalar(Napi::Env(env), type, ret); });
}

[[nodiscard]] CTYPES_ALWAYS_INLINE napi_value RawReturnScalar(napi_env env, CType type, const void* ret) noexcept {
  switch (type) {
    case CType::CTYPES_VOID:
      return napi_fast::RawUndefined(env);
    case CType::CTYPES_BOOL:
      return napi_fast::RawBool(env, LoadReturnValue<uint8_t>(ret) != 0);
    case CType::CTYPES_INT8:
      return napi_fast::RawInt32(env, LoadReturnValue<int8_t>(ret));
    case CType::CTYPES_UINT8:
      return napi_fast::RawUint32(env, LoadReturnValue<uint8_t>(ret));
    case CType::CTYPES_INT16:
      return napi_fast::RawInt32(env, LoadReturnValue<int16_t>(ret));
    case CType::CTYPES_UINT16:
      return napi_fast::RawUint32(env, LoadReturnValue<uint16_t>(ret));
    case CType::CTYPES_INT32:
      return napi_fast::RawInt32(env, LoadReturnValue<int32_t>(ret));
    case CType::CTYPES_UINT32:
      return napi_fast::RawUint32(env, LoadReturnValue<uint32_t>(ret));
    case CType::CTYPES_INT64:
      return napi_fast::RawInt64BigInt(env, LoadReturnValue<int64_t>(ret));
    case CType::CTYPES_UINT64:
      return napi_fast::RawUint64BigInt(env, LoadReturnValue<uint64_t>(ret));
    case CType::CTYPES_SIZE_T:
      return napi_fast::RawUint64BigInt(env, static_cast<uint64_t>(LoadReturnValue<size_t>(ret)));
    case CType::CTYPES_SSIZE_T:
      return napi_fast::RawInt64BigInt(env, static_cast<int64_t>(LoadReturnValue<ssize_t>(ret)));
    case CType::CTYPES_LONG:
      return napi_fast::RawInt64BigInt(env, static_cast<int64_t>(LoadReturnValue<long>(ret)));
    case CType::CTYPES_ULONG:
      return napi_fast::RawUint64BigInt(env, static_cast<uint64_t>(LoadReturnValue<unsigned long>(ret)));
    case CType::CTYPES_FLOAT:
      return napi_fast::RawDouble(env, static_cast<double>(LoadReturnValue<float>(ret)));
    case CType::CTYPES_DOUBLE:
      return napi_fast::RawDouble(env, LoadReturnValue<double>(ret));
    case CType::CTYPES_POINTER: {
      void* const ptr = LoadReturnValue<void*>(ret);
      return ptr == nullptr ? napi_fast::RawNull(env)
                            : napi_fast::RawUint64BigInt(env, static_cast<uint64_t>(reinterpret_cast<uintptr_t>(ptr)));
    }
    case CType::CTYPES_STRING:
      return napi_fast::RawUtf8String(env, LoadReturnValue<const char*>(ret));
    default:
      return RawReturnScalarSlow(env, type, ret);
  }
}

// Conversione inline degli argomenti scalari/puntatori dai byte ABI in memoria
// (usata nei callback per evitare chiamate cross-TU a CToJS).
[[nodiscard]] CTYPES_ALWAYS_INLINE napi_value SimpleScalarToJS(Napi::Env env, const void* arg, CType type) {
  switch (type) {
    case CType::CTYPES_POINTER: {
      void* const ptr = LoadAs<void*>(arg);
      if (ptr == nullptr) [[unlikely]] {
        return env.Null();
      }
      return napi_fast::PointerBigInt(env, reinterpret_cast<uintptr_t>(ptr));
    }
    case CType::CTYPES_INT8:
      return napi_fast::Int32(env, LoadAs<int8_t>(arg));
    case CType::CTYPES_UINT8:
      return napi_fast::Uint32(env, LoadAs<uint8_t>(arg));
    case CType::CTYPES_INT16:
      return napi_fast::Int32(env, LoadAs<int16_t>(arg));
    case CType::CTYPES_UINT16:
      return napi_fast::Uint32(env, LoadAs<uint16_t>(arg));
    case CType::CTYPES_BOOL:
      return Napi::Boolean::New(env, LoadAs<uint8_t>(arg) != 0);
    case CType::CTYPES_INT32:
      return napi_fast::Int32(env, LoadAs<int32_t>(arg));
    case CType::CTYPES_UINT32:
      return napi_fast::Uint32(env, LoadAs<uint32_t>(arg));
    case CType::CTYPES_INT64:
      return napi_fast::Int64BigInt(env, LoadAs<int64_t>(arg));
    case CType::CTYPES_UINT64:
      return napi_fast::PointerBigInt(env, LoadAs<uint64_t>(arg));
    case CType::CTYPES_SIZE_T:
      return napi_fast::PointerBigInt(env, static_cast<uint64_t>(LoadAs<size_t>(arg)));
    case CType::CTYPES_SSIZE_T:
      return napi_fast::Int64BigInt(env, static_cast<int64_t>(LoadAs<ssize_t>(arg)));
    case CType::CTYPES_LONG:
      return napi_fast::Int64BigInt(env, static_cast<int64_t>(LoadAs<long>(arg)));
    case CType::CTYPES_ULONG:
      return napi_fast::PointerBigInt(env, static_cast<uint64_t>(LoadAs<unsigned long>(arg)));
    case CType::CTYPES_DOUBLE:
      return napi_fast::Double(env, LoadAs<double>(arg));
    case CType::CTYPES_FLOAT:
      return napi_fast::Double(env, static_cast<double>(LoadAs<float>(arg)));
    default:
      return CToJS(env, arg, type);
  }
}

}  // namespace ctypes
