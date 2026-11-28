#pragma once

#include <cstdint>
#include <string_view>
#include <type_traits>

namespace ctypes {

enum class CallConv { CTYPES_DEFAULT, CTYPES_CDECL, CTYPES_STDCALL, CTYPES_FASTCALL, CTYPES_THISCALL };

[[nodiscard]] CallConv StringToCallConv(std::string_view name);

// x32 e AArch64 ILP32 usano slot ABI a 64 bit anche con puntatori a 32 bit.
#if defined(__ILP32__) && (defined(__x86_64__) || defined(__aarch64__))
using AbiWord = uint64_t;
#else
using AbiWord = uintptr_t;
#endif
using SignedAbiWord = std::make_signed_t<AbiWord>;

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
