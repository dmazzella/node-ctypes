#pragma once

// Eccezioni strutturate (SEH) di una chiamata a funzione esterna su Windows,
// riportate come CPython (_ctypes/callproc.c: __try/__except attorno a
// ffi_call, poi SetException): un access violation nella funzione chiamata
// diventa l'errore JS "exception: access violation reading 0x...", non la
// fine del processo. Altrove (POSIX, o senza SEH) la chiamata non è protetta,
// come in CPython.
//
// Su x64 e ARM64 __try è a tabelle: nessuna istruzione in più sul percorso
// senza eccezioni, solo la chiamata non inline a GuardForeignCall.

#include <functional>
#include <type_traits>

#include "runtime/shared.h"

#ifdef _WIN32
#include <malloc.h>
#endif
namespace ctypes {

#if defined(_WIN32) && defined(_MSC_VER)
inline constexpr bool kGuardsForeignCalls = true;
#else
inline constexpr bool kGuardsForeignCalls = false;
#endif

// code 0: nessuna eccezione.
struct ForeignFault {
  uint32_t code = 0;
  // ExceptionInformation[0..1] di un access violation: 0 lettura (altrimenti
  // scrittura o esecuzione) e indirizzo.
  uintptr_t access = 0;
  uintptr_t address = 0;
};

#if defined(_WIN32) && defined(_MSC_VER)
// Codice SEH delle eccezioni C++ di MSVC ('msc'): non sono della funzione
// esterna e proseguono verso i loro catch come prima.
inline constexpr DWORD kMsvcCppException = 0xE06D7363;

// Come HandleException di CPython: i breakpoint restano al debugger.
inline int FilterForeignFault(const EXCEPTION_POINTERS* pointers, ForeignFault& fault) noexcept {
  const EXCEPTION_RECORD& record = *pointers->ExceptionRecord;
  if (record.ExceptionCode == EXCEPTION_BREAKPOINT || record.ExceptionCode == kMsvcCppException) {
    return EXCEPTION_CONTINUE_SEARCH;
  }
  fault.code = record.ExceptionCode;
  if (record.NumberParameters >= 2) {
    fault.access = record.ExceptionInformation[0];
    fault.address = record.ExceptionInformation[1];
  }
  return EXCEPTION_EXECUTE_HANDLER;
}

// Una funzione a sé, senza oggetti C++ da distruggere (requisito di __try):
// `call` contiene solo la chiamata nativa. `call` e `args` arrivano per valore
// e il risultato torna per valore: nei registri, senza passare dalla memoria
// del chiamante, che resta libero di tenere i suoi valori nei registri.
template <typename F, typename... Args>
CTYPES_NOINLINE std::invoke_result_t<F&, Args...> GuardForeignCall(ForeignFault& fault, F call, Args... args) noexcept(
  std::is_nothrow_invocable_v<F&, Args...>) {
  __try {
    return call(args...);
  } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
    // La pagina di guardia dello stack, consumata dall'overflow, va
    // ripristinata dopo lo srotolamento: nel corpo di __except, non nel filtro.
    if (fault.code == EXCEPTION_STACK_OVERFLOW) {
      _resetstkoflw();
    }
  }
  if constexpr (!std::is_void_v<std::invoke_result_t<F&, Args...>>) {
    return {};
  }
}
#endif

// Esegue la chiamata nativa call(args...) e ne restituisce il risultato; con
// SEH l'eccezione che la interrompe è in `fault` (vedi ThrowIfForeignFault) e
// il risultato è un valore vuoto. `call` senza catture con gli operandi in
// `args`, o un puntatore a funzione, evita la copia delle catture.
template <typename F, typename... Args>
CTYPES_ALWAYS_INLINE decltype(auto) InvokeForeign(
  [[maybe_unused]] ForeignFault& fault,
  F&& call,
  Args... args) noexcept(std::is_nothrow_invocable_v<std::decay_t<F>&, Args...>) {
#if defined(_WIN32) && defined(_MSC_VER)
  // Catture oltre due parole: per riferimento (std::ref), come prima, invece
  // di copiarle nello stack per il passaggio per valore.
  if constexpr (sizeof(std::decay_t<F>) <= 2 * sizeof(void*) && std::is_trivially_copyable_v<std::decay_t<F>>) {
    return GuardForeignCall(fault, call, args...);
  } else {
    return GuardForeignCall(fault, std::ref(call), args...);
  }
#else
  return call(args...);
#endif
}

// L'errore JS (OSError di CPython, SetException) di un'eccezione SEH.
[[nodiscard]] Napi::Error ForeignFaultError(Napi::Env env, const ForeignFault& fault);

[[noreturn]] CTYPES_NOINLINE inline void ThrowForeignFault(Napi::Env env, const ForeignFault& fault) {
  throw ForeignFaultError(env, fault);
}

CTYPES_ALWAYS_INLINE void ThrowIfForeignFault([[maybe_unused]] Napi::Env env,
                                              [[maybe_unused]] const ForeignFault& fault) {
  if constexpr (kGuardsForeignCalls) {
    if (fault.code != 0) [[unlikely]] {
      ThrowForeignFault(env, fault);
    }
  }
}

}  // namespace ctypes
