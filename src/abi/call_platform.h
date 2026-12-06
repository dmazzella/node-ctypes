#pragma once

#include <cstddef>
#include <cstdint>
#include <cstring>
#include <type_traits>

#ifdef _MSC_VER
#include <BaseTsd.h>
using ssize_t = SSIZE_T;
#else
#include <sys/types.h>
#endif

namespace ctypes {

// x32 e AArch64 ILP32 usano slot ABI a 64 bit anche con puntatori a 32 bit.
#if defined(__ILP32__) && (defined(__x86_64__) || defined(__aarch64__))
using AbiWord = uint64_t;
#else
using AbiWord = uintptr_t;
#endif
using SignedAbiWord = std::make_signed_t<AbiWord>;

// Valore di tipo T letto da memoria grezza (risultati nativi, slot degli
// argomenti, memoria C). memcpy evita requisiti di allineamento e aliasing.
template <typename T>
  requires std::is_trivially_copyable_v<T>
[[nodiscard]] inline T LoadAs(const void* p) noexcept {
  T value;
  std::memcpy(&value, p, sizeof(T));
  return value;
}

// Come CPython 3.14, gli extra dopo un prefisso dichiarato usano l'ABI variadica
// su POSIX e quella ordinaria su Windows. Su Windows ARM64 la distinzione cambia
// i registri in cui passano i valori floating-point.
#ifdef _WIN32
inline constexpr bool kVariadicExtras = false;
#else
inline constexpr bool kVariadicExtras = true;
#endif

}  // namespace ctypes
