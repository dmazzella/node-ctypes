#pragma once

#include <cstddef>
#include <cstdint>
#include <cstring>
#include <string_view>
#include <type_traits>

#ifdef _MSC_VER
#include <BaseTsd.h>
using ssize_t = SSIZE_T;
#else
#include <sys/types.h>
#endif

namespace ctypes {

enum class CallConv { CTYPES_DEFAULT, CTYPES_CDECL, CTYPES_STDCALL, CTYPES_FASTCALL, CTYPES_THISCALL };

[[nodiscard]] constexpr CallConv StringToCallConv(std::string_view name) noexcept {
  if (name == "cdecl" || name == "default") {
    return CallConv::CTYPES_CDECL;
  }
  if (name == "stdcall") {
    return CallConv::CTYPES_STDCALL;
  }
  if (name == "fastcall") {
    return CallConv::CTYPES_FASTCALL;
  }
  if (name == "thiscall") {
    return CallConv::CTYPES_THISCALL;
  }
  return CallConv::CTYPES_DEFAULT;
}

// x32 e AArch64 ILP32 usano slot ABI a 64 bit anche con puntatori a 32 bit.
#if defined(__ILP32__) && (defined(__x86_64__) || defined(__aarch64__))
using AbiWord = uint64_t;
#else
using AbiWord = uintptr_t;
#endif
using SignedAbiWord = std::make_signed_t<AbiWord>;

// Valore di tipo T letto da memoria grezza (risultati di libffi, slot degli
// argomenti, memoria C). memcpy evita requisiti di allineamento e aliasing.
template <typename T>
  requires std::is_trivially_copyable_v<T>
[[nodiscard]] inline T LoadAs(const void* p) noexcept {
  T value;
  std::memcpy(&value, p, sizeof(T));
  return value;
}

// Argomenti oltre argtypes non vuoti: come CPython 3.14 (_ctypes/callproc.c,
// _call_function_pointer), una CIF variadica (ffi_prep_cif_var) solo dove è
// definita HAVE_FFI_PREP_CIF_VAR, cioè nelle build POSIX (configure.ac). La
// build Windows (PCbuild) non la definisce e prepara sempre una CIF ordinaria
// con tutti gli argomenti. Su Windows x64 non cambia nulla (libffi carica ogni
// argomento in entrambi i registri); su Windows ARM64 gli argomenti extra
// seguono la convenzione delle funzioni non variadiche, come in CPython.
#ifdef _WIN32
inline constexpr bool kVariadicExtras = false;
#else
inline constexpr bool kVariadicExtras = true;
#endif

}  // namespace ctypes
