#pragma once

// Helper inline di marshalling, scope di chiamata e gestione errori condivisi
// tra chiamata generale, ingressi del backend e worker asincroni.

#include "call/function.h"
#include "marshal/scalar_raw.h"

#ifdef _MSC_VER
#include <intrin.h>
#endif

namespace ctypes {

// Chiamata a una funzione di una libreria: rifiutata dopo close(), e contata
// finché è in corso così che close() non scarichi il codice in esecuzione.
class LibraryCallScope {
 public:
  LibraryCallScope(Library* library, Napi::Env env) : library_(library) {
    if (library_ == nullptr) {
      return;
    }
    if (!library_->IsLoaded()) [[unlikely]] {
      throw Napi::Error::New(env, "Library is closed");
    }
    library_->BeginCall();
  }
  ~LibraryCallScope() {
    if (library_ != nullptr) {
      library_->EndCall();
    }
  }
  LibraryCallScope(const LibraryCallScope&) = delete;
  LibraryCallScope& operator=(const LibraryCallScope&) = delete;

 private:
  Library* library_;
};

// Come LibraryCallScope per ingressi noexcept che hanno già verificato
// library == nullptr || library->IsLoaded() prima di iniziare la chiamata.
class ActiveLibraryCallScope {
 public:
  explicit ActiveLibraryCallScope(Library* library) noexcept : library_(library) {
    if (library_ != nullptr) {
      library_->BeginCall();
    }
  }
  ~ActiveLibraryCallScope() noexcept {
    if (library_ != nullptr) {
      library_->EndCall();
    }
  }
  ActiveLibraryCallScope(const ActiveLibraryCallScope&) = delete;
  ActiveLibraryCallScope& operator=(const ActiveLibraryCallScope&) = delete;

 private:
  Library* library_;
};
// Incrementa un contatore (se non nullo) per la durata dello scope: profondità
// di rientranza, uso di uno slot della cache variadica.
class CountScope {
 public:
  explicit CountScope(uint32_t* counter) noexcept : counter_(counter) {
    if (counter_ != nullptr) {
      ++*counter_;
    }
  }
  ~CountScope() {
    if (counter_ != nullptr) {
      --*counter_;
    }
  }
  CountScope(const CountScope&) = delete;
  CountScope& operator=(const CountScope&) = delete;

 private:
  uint32_t* counter_;
};

// Marca NumericCall::kInUse nel word di controllo SharedArrayBuffer durante la
// chiamata C (compatibile con __try/__except su MSVC), preservando gli altri flag.
struct RawNumericInUseGuard {
  uint32_t* ctrl = nullptr;
  uint32_t prev = 0;

  CTYPES_ALWAYS_INLINE void Enter(uint32_t* ctrl_ptr) noexcept {
    ctrl = ctrl_ptr;
    prev = *ctrl_ptr & 1u;
    *ctrl_ptr |= 1u;
  }

  CTYPES_ALWAYS_INLINE void Leave() noexcept { *ctrl = (*ctrl & ~1u) | prev; }
};
static_assert(std::is_trivially_destructible_v<RawNumericInUseGuard>);

// Nome Python del tipo argomento nei messaggi: "... cannot be interpreted as ctypes.c_void_p".
constexpr std::string_view PointerTypeName(CType type) {
  switch (type) {
    case CType::CTYPES_STRING:
      return "c_char_p";
    case CType::CTYPES_WSTRING:
      return "c_wchar_p";
    default:
      return "c_void_p";
  }
}

[[noreturn]] inline void ThrowWrongType(const Napi::Value& val, CType type) {
  throw Napi::TypeError::New(val.Env(), std::format("'{}' object cannot be interpreted as ctypes.{}",
                                                    PythonTypeName(val), PointerTypeName(type)));
}

// Memoria di un oggetto passato a un parametro puntatore: Buffer e ogni
// TypedArray/DataView/ArrayBuffer (in place); altri oggetti sono un TypeError.
inline void* ObjectData(const Napi::Value& val, CType type) {
  if (void* data = napi_fast::TryViewData(val)) [[likely]] {
    return data;
  }
  // DataView (rifiutato da napi_get_buffer_info), ArrayBuffer, viste vuote.
  if (const std::optional<std::span<uint8_t>> bytes = MemoryBytes(val)) {
    return bytes->data();
  }
  ThrowWrongType(val, type);
}

// Memoria di un argomento staccata (transfer(), transfer list) mentre il codice
// nativo poteva usarla.
[[nodiscard]] bool IsDetachedView(const Napi::Value& value);

// Struttura, unione o array per valore: i byte sono copiati prima della
// chiamata, quindi la memoria JS da cui vengono non è usata in place.
[[nodiscard]] constexpr bool IsByValueAggregate(CType type) noexcept {
  return type == CType::CTYPES_STRUCT || type == CType::CTYPES_UNION || type == CType::CTYPES_ARRAY;
}

inline constexpr const char* kDetachedArgumentMessage =
  "memory was detached (transfer() or a transfer list) or shrunk out of bounds while the native call could use it; "
  "native code may have accessed memory no longer owned by this buffer";

inline uintptr_t AddressFromBigInt(const Napi::Value& val) {
  bool lossless;
  return static_cast<uintptr_t>(val.As<Napi::BigInt>().Uint64Value(&lossless));
}

inline uintptr_t AddressFromNumber(const Napi::Value& val, double d, CType type) {
  if (int64_t address; TryExactInt(d, address)) [[likely]] {
    return static_cast<uintptr_t>(address);
  }
  if (!std::isfinite(d) || d != std::trunc(d)) [[unlikely]] {
    ThrowWrongType(val, type);
  }
  return static_cast<uintptr_t>(IntegerBitsFromDouble(val, d));
}

inline void MarshalOther(const Napi::Value& val, CType type, uint8_t* slot) {
  if (JSToC(val, type, std::span(slot, ARG_SLOT_SIZE)) < 0) {
    throw Napi::TypeError::New(val.Env(), "unsupported argument type");
  }
}

// Puntatore da un valore che non è una stringa: memoria di Buffer / TypedArray
// / DataView / ArrayBuffer, indirizzo BigInt o number, NULL per null e
// undefined; true e false solo per c_void_p (Python: un int).
inline void* PointerArg(const Napi::Value& val, napi_valuetype kind, CType type) {
  switch (kind) {
    case napi_object:
      return ObjectData(val, type);
    case napi_bigint:
      return reinterpret_cast<void*>(AddressFromBigInt(val));
    case napi_number:
      return reinterpret_cast<void*>(AddressFromNumber(val, val.As<Napi::Number>().DoubleValue(), type));
    case napi_boolean:
      if (type == CType::CTYPES_POINTER) {
        return reinterpret_cast<void*>(static_cast<uintptr_t>(val.As<Napi::Boolean>().Value()));
      }
      break;
    case napi_null:
    case napi_undefined:
      return nullptr;
    default:
      break;
  }
  ThrowWrongType(val, type);
}

// Un oggetto o una funzione: argomento che solo il JavaScript sa convertire
// (istanze CData, from_param, _as_parameter_, ...).
[[nodiscard]] inline bool IsObjectLike(const Napi::Value& val) {
  const napi_valuetype kind = val.Type();
  return kind == napi_object || kind == napi_function;
}

enum class NumericKind { Integer, Real };

[[noreturn]] inline void ThrowNotNumeric(const Napi::Value& val, NumericKind kind) {
  throw Napi::TypeError::New(val.Env(),
                             kind == NumericKind::Integer
                               ? std::format("'{}' object cannot be interpreted as an integer", PythonTypeName(val))
                               : std::format("must be real number, not {}", PythonTypeName(val)));
}

// Valori non-number e costruzione ArgumentError: fuori dal percorso caldo (function_marshal.cc).
int64_t IntegerArgSlow(const Napi::Value& val);
double DoubleArgSlow(const Napi::Value& val);
Napi::Error ArgumentErrorFor(Napi::Env env, size_t index, const Napi::Error& cause);

// ConvParam di CPython: una str senza argtypes (wchar_t* terminato) con un
// carattere NUL è un ValueError, non una stringa troncata.
[[noreturn]] void ThrowEmbeddedNull(Napi::Env env);
CTYPES_ALWAYS_INLINE void ThrowIfEmbeddedNull(Napi::Env env, std::u16string_view str) {
  if (str.find(u'\0') != std::u16string_view::npos) [[unlikely]] {
    ThrowEmbeddedNull(env);
  }
}
CTYPES_ALWAYS_INLINE int32_t Int32Arg(const Napi::Value& val) {
  if (double d; napi_fast::TryDouble(val, d)) [[likely]] {
    return Int32FromNumber(val, d);
  }
  return static_cast<int32_t>(IntegerArgSlow(val));
}

CTYPES_ALWAYS_INLINE uint32_t Uint32Arg(const Napi::Value& val) {
  if (double d; napi_fast::TryDouble(val, d)) [[likely]] {
    return Uint32FromNumber(val, d);
  }
  return static_cast<uint32_t>(IntegerArgSlow(val));
}

CTYPES_ALWAYS_INLINE bool TryInt64Number(const Napi::Value& val, int64_t& out) {
  double d;
  if (!napi_fast::TryDouble(val, d)) {
    return false;
  }
  out = Int64FromNumber(val, d);
  return true;
}

CTYPES_ALWAYS_INLINE int64_t Int64Arg(const Napi::Value& val) {
  if (int64_t v; TryInt64Number(val, v)) [[likely]] {
    return v;
  }
  return IntegerArgSlow(val);
}

CTYPES_ALWAYS_INLINE double DoubleArg(const Napi::Value& val) {
  if (double v; napi_fast::TryDouble(val, v)) [[likely]] {
    return v;
  }
  return DoubleArgSlow(val);
}

// Number senza argtypes già accettato da VariadicNumberType (CTYPES_INT32):
// un intero entro long / unsigned long, passato come C int (i 32 bit bassi,
// come ConvParam di CPython).
CTYPES_ALWAYS_INLINE void StoreVariadicNumber(double number, uint8_t* slot) {
  if (int32_t value; TryExactInt(number, value)) [[likely]] {
    StoreArgument(slot, value);
    return;
  }
  const uint64_t bits =
    number < 0 ? static_cast<uint64_t>(static_cast<int64_t>(number)) : static_cast<uint64_t>(number);
  StoreArgument(slot, static_cast<int32_t>(static_cast<uint32_t>(bits)));
}

// Argomento extra con il tipo dichiarato dal wrapper JS (TypedExtras): il
// valore C già convertito, come primitivo JS. false se il valore non ha la
// forma attesa: la chiamata passa allora al percorso generale, che lo converte
// (MarshalPrimitive) o lo rifiuta.
[[nodiscard]] CTYPES_ALWAYS_INLINE bool StoreTypedExtra(const Napi::Value& val, CType type, uint8_t* slot) {
  switch (type) {
    case CType::CTYPES_FLOAT:
      if (double number; napi_fast::TryDouble(val, number)) {
        StoreArgument(slot, static_cast<float>(number));
        return true;
      }
      return false;
    case CType::CTYPES_DOUBLE:
      if (double number; napi_fast::TryDouble(val, number)) [[likely]] {
        StoreArgument(slot, number);
        return true;
      }
      return false;
    case CType::CTYPES_INT32:
      if (double number; napi_fast::TryDouble(val, number)) [[likely]] {
        if (int32_t value; TryExactInt(number, value)) [[likely]] {
          StoreArgument(slot, value);
          return true;
        }
      }
      return false;
    case CType::CTYPES_UINT32:
      if (double number; napi_fast::TryDouble(val, number)) [[likely]] {
        if (uint32_t value; TryExactInt(number, value)) [[likely]] {
          StoreArgument(slot, value);
          return true;
        }
      }
      return false;
    case CType::CTYPES_INT64:
    case CType::CTYPES_UINT64:
    case CType::CTYPES_LONG:
    case CType::CTYPES_ULONG:
    case CType::CTYPES_SIZE_T:
    case CType::CTYPES_SSIZE_T:
      if (uint64_t bits; napi_fast::TryBigIntWord(val, bits)) [[likely]] {
        if (type == CType::CTYPES_INT64) {
          StoreArgument(slot, static_cast<int64_t>(bits));
        } else if (type == CType::CTYPES_UINT64) {
          StoreArgument(slot, bits);
        } else if (type == CType::CTYPES_LONG) {
          StoreArgument(slot, static_cast<long>(bits));
        } else if (type == CType::CTYPES_ULONG) {
          StoreArgument(slot, static_cast<unsigned long>(bits));
        } else if (type == CType::CTYPES_SIZE_T) {
          StoreArgument(slot, static_cast<size_t>(bits));
        } else {
          StoreArgument(slot, static_cast<std::ptrdiff_t>(bits));
        }
        return true;
      }
      return false;
    default:
      return false;
  }
}

// Argomento extra dalla memoria condivisa del convertitore JS (TypedExtras::bits):
// 8 byte per posizione: un double per i tipi floating point, i bit per gli interi.
CTYPES_ALWAYS_INLINE void StoreTypedExtraBits(const std::byte* bits, CType type, uint8_t* slot) {
  switch (type) {
    case CType::CTYPES_INT8:
      StoreArgument(slot, static_cast<int8_t>(LoadAs<uint32_t>(bits)));
      break;
    case CType::CTYPES_UINT8:
      StoreArgument(slot, static_cast<uint8_t>(LoadAs<uint32_t>(bits)));
      break;
    case CType::CTYPES_CHAR:
      StoreArgument(slot, static_cast<char>(LoadAs<uint32_t>(bits)));
      break;
    case CType::CTYPES_BOOL:
      StoreArgument(slot, static_cast<uint8_t>(LoadAs<uint32_t>(bits) != 0));
      break;
    case CType::CTYPES_INT16:
      StoreArgument(slot, static_cast<int16_t>(LoadAs<uint32_t>(bits)));
      break;
    case CType::CTYPES_UINT16:
      StoreArgument(slot, static_cast<uint16_t>(LoadAs<uint32_t>(bits)));
      break;
    case CType::CTYPES_WCHAR:
      StoreArgument(slot, static_cast<wchar_t>(LoadAs<uint32_t>(bits)));
      break;
    case CType::CTYPES_FLOAT:
      StoreArgument(slot, static_cast<float>(LoadAs<double>(bits)));
      break;
    case CType::CTYPES_DOUBLE:
      StoreArgument(slot, LoadAs<double>(bits));
      break;
    case CType::CTYPES_INT32:
      StoreArgument(slot, LoadAs<int32_t>(bits));
      break;
    case CType::CTYPES_UINT32:
      StoreArgument(slot, LoadAs<uint32_t>(bits));
      break;
    case CType::CTYPES_INT64:
      StoreArgument(slot, LoadAs<int64_t>(bits));
      break;
    case CType::CTYPES_UINT64:
      StoreArgument(slot, LoadAs<uint64_t>(bits));
      break;
    case CType::CTYPES_LONG:
      StoreArgument(slot, static_cast<long>(LoadAs<int64_t>(bits)));
      break;
    case CType::CTYPES_ULONG:
      StoreArgument(slot, static_cast<unsigned long>(LoadAs<uint64_t>(bits)));
      break;
    case CType::CTYPES_SIZE_T:
      StoreArgument(slot, static_cast<size_t>(LoadAs<uint64_t>(bits)));
      break;
    case CType::CTYPES_SSIZE_T:
      StoreArgument(slot, static_cast<std::ptrdiff_t>(LoadAs<int64_t>(bits)));
      break;
    default:
      break;
  }
}

// Chiamata diretta R(const void*) per funzioni a 1 argomento puntatore/stringa
// su ABI 64-bit predefinita (primo registro intero dell'ABI, senza frame).
CTYPES_ALWAYS_INLINE void InvokeUnaryPointer(void* fn, CType return_type, const void* ptr, void* ret) {
  switch (return_type) {
    case CType::CTYPES_VOID:
      reinterpret_cast<void (*)(const void*)>(fn)(ptr);
      break;
    case CType::CTYPES_BOOL:
      // Come uint8_t: un byte diverso da 0/1 non è un bool C++ valido.
      StoreReturnValue(ret, reinterpret_cast<uint8_t (*)(const void*)>(fn)(ptr));
      break;
    case CType::CTYPES_INT8:
      StoreReturnValue(ret, reinterpret_cast<int8_t (*)(const void*)>(fn)(ptr));
      break;
    case CType::CTYPES_UINT8:
      StoreReturnValue(ret, reinterpret_cast<uint8_t (*)(const void*)>(fn)(ptr));
      break;
    case CType::CTYPES_INT16:
      StoreReturnValue(ret, reinterpret_cast<int16_t (*)(const void*)>(fn)(ptr));
      break;
    case CType::CTYPES_UINT16:
      StoreReturnValue(ret, reinterpret_cast<uint16_t (*)(const void*)>(fn)(ptr));
      break;
    case CType::CTYPES_INT32:
      StoreReturnValue(ret, reinterpret_cast<int32_t (*)(const void*)>(fn)(ptr));
      break;
    case CType::CTYPES_UINT32:
      StoreReturnValue(ret, reinterpret_cast<uint32_t (*)(const void*)>(fn)(ptr));
      break;
    case CType::CTYPES_INT64:
    case CType::CTYPES_SSIZE_T:
      StoreReturnValue(ret, reinterpret_cast<int64_t (*)(const void*)>(fn)(ptr));
      break;
    case CType::CTYPES_UINT64:
    case CType::CTYPES_SIZE_T:
    case CType::CTYPES_POINTER:
    case CType::CTYPES_STRING:
      StoreReturnValue(ret, reinterpret_cast<uint64_t (*)(const void*)>(fn)(ptr));
      break;
    case CType::CTYPES_LONG:
      StoreReturnValue(ret, reinterpret_cast<long (*)(const void*)>(fn)(ptr));
      break;
    case CType::CTYPES_ULONG:
      StoreReturnValue(ret, reinterpret_cast<unsigned long (*)(const void*)>(fn)(ptr));
      break;
    case CType::CTYPES_FLOAT:
      StoreReturnValue(ret, reinterpret_cast<float (*)(const void*)>(fn)(ptr));
      break;
    case CType::CTYPES_DOUBLE:
      StoreReturnValue(ret, reinterpret_cast<double (*)(const void*)>(fn)(ptr));
      break;
    default:
      break;
  }
}

#ifdef _WIN32
// GetLastError() / SetLastError() senza chiamate, per lo stato di sistema
// salvato a ogni chiamata (vedi CTypesAddon::system_last_error): il campo
// LastErrorValue del TEB che le due funzioni leggono e scrivono (offset 0x68
// nel TEB a 64 bit, x64 e ARM64). Altrove le funzioni stesse.
CTYPES_ALWAYS_INLINE uint32_t LoadSystemLastError() noexcept {
#if defined(_MSC_VER) && defined(_M_X64) && !defined(_M_ARM64EC)
  return __readgsdword(0x68);
#elif defined(_MSC_VER) && defined(_M_ARM64)
  return __readx18dword(0x68);
#else
  return static_cast<uint32_t>(::GetLastError());
#endif
}

CTYPES_ALWAYS_INLINE void StoreSystemLastError(uint32_t value) noexcept {
#if defined(_MSC_VER) && defined(_M_X64) && !defined(_M_ARM64EC)
  __writegsdword(0x68, value);
#elif defined(_MSC_VER) && defined(_M_ARM64)
  __writex18dword(0x68, value);
#else
  ::SetLastError(static_cast<DWORD>(value));
#endif
}
#endif

// Scambio errno / GetLastError() condiviso tra percorso sincrono e PreparedCall::Run().
CTYPES_ALWAYS_INLINE SavedErrorState SwapErrorStateIn([[maybe_unused]] bool use_last_error,
                                                      bool use_errno,
                                                      [[maybe_unused]] uint32_t last_error,
                                                      int errno_value) noexcept {
  SavedErrorState saved;
#ifdef _WIN32
  if (use_last_error) {
    saved.last_error = LoadSystemLastError();
    StoreSystemLastError(last_error);
  }
#endif
  if (use_errno) {
    saved.errno_value = errno;
    errno = errno_value;
  }
  return saved;
}

CTYPES_ALWAYS_INLINE void SwapErrorStateOut(bool use_last_error,
                                            bool use_errno,
                                            const SavedErrorState& saved,
                                            uint32_t& last_error,
                                            int& errno_value) noexcept {
  if (use_last_error) {
#ifdef _WIN32
    last_error = LoadSystemLastError();
    StoreSystemLastError(saved.last_error);
#else
    // Fuori da Windows get_last_error() è l'errno della chiamata.
    last_error = static_cast<uint32_t>(errno);
#endif
  }
  if (use_errno) {
    errno_value = errno;
    errno = saved.errno_value;
  }
}

CTYPES_ALWAYS_INLINE SavedErrorState FFIFunction::SwapInErrorState() noexcept {
#ifdef _WIN32
  // Il GetLastError() di sistema della chiamata precedente (vedi
  // CTypesAddon::system_last_error).
  if (addon_ != nullptr) [[likely]] {
    StoreSystemLastError(addon_->system_last_error);
  }
#endif
  if (!(capture_last_error_ || capture_errno_)) [[likely]] {
    return {};
  }
  return SwapErrorStateIn(capture_last_error_, capture_errno_, addon_ ? addon_->captured_last_error : 0,
                          addon_ ? addon_->captured_errno : 0);
}

CTYPES_ALWAYS_INLINE void FFIFunction::CaptureErrorState(const SavedErrorState& saved) noexcept {
#ifdef _WIN32
  // Con use_last_error il valore di sistema resta quello di prima.
  if (!capture_last_error_ && addon_ != nullptr) [[likely]] {
    addon_->system_last_error = LoadSystemLastError();
  }
#endif
  if (capture_last_error_ || capture_errno_) [[unlikely]] {
    SwapErrorStateOut(capture_last_error_, capture_errno_, saved, last_error_, last_errno_);
    if (addon_) {
      if (capture_last_error_) {
        addon_->captured_last_error = last_error_;
      }
      if (capture_errno_) {
        addon_->captured_errno = last_errno_;
      }
    }
  }
}

template <ArgumentList Args>
inline void FFIFunction::ThrowIfArgumentDetached(const Args& info, uint32_t memory) {
  for (size_t i = 0; memory != 0; i++, memory >>= 1) {
    if ((memory & 1) != 0 && IsDetachedView(info[i])) {
      throw Napi::Error::New(info.Env(), std::format("argument {}: {}", i + 1, kDetachedArgumentMessage));
    }
  }
}

template <ArgumentList Args, std::predicate<size_t> ByValue>
inline void FFIFunction::ThrowIfArgumentDetached(const Args& info, ByValue by_value) {
  for (size_t i = 0; i < info.Length(); i++) {
    if (!by_value(i) && IsDetachedView(info[i])) {
      throw Napi::Error::New(info.Env(), std::format("argument {}: {}", i + 1, kDetachedArgumentMessage));
    }
  }
}

// MarshalPrimitive condiviso da Call(), SimpleCall() e PrepareAsyncCall().
CTYPES_ALWAYS_INLINE bool FFIFunction::MarshalPrimitive(const Napi::Value& val,
                                                        CType type,
                                                        uint8_t* slot,
                                                        bool* memory) {
  switch (type) {
    case CType::CTYPES_INT32: {
      StoreArgument(slot, Int32Arg(val));
      return true;
    }
    case CType::CTYPES_UINT32: {
      StoreArgument(slot, Uint32Arg(val));
      return true;
    }
    case CType::CTYPES_INT64:
    case CType::CTYPES_UINT64:
    case CType::CTYPES_SIZE_T:
    case CType::CTYPES_SSIZE_T: {
      // number con una sola chiamata; poi una sola Value::Type() per gli altri.
      int64_t v = 0;
      if (TryInt64Number(val, v)) [[likely]] {
        memcpy(slot, &v, sizeof(v));
        return true;
      }
      switch (val.Type()) {
        case napi_bigint: {
          bool lossless;
          v = val.As<Napi::BigInt>().Int64Value(&lossless);
          break;
        }
        case napi_boolean:
          v = val.As<Napi::Boolean>().Value() ? 1 : 0;
          break;
        case napi_object:
          // Estensione node-ctypes: la memoria JS (viste, ArrayBuffer) passa il suo indirizzo.
          if (const std::optional<std::span<uint8_t>> bytes = MemoryBytes(val)) {
            v = static_cast<int64_t>(reinterpret_cast<intptr_t>(bytes->data()));
            if (memory != nullptr) {
              *memory = true;
            }
            break;
          }
          ThrowNotNumeric(val, NumericKind::Integer);
        default:
          ThrowNotNumeric(val, NumericKind::Integer);
      }
      memcpy(slot, &v, sizeof(v));
      return true;
    }
    case CType::CTYPES_DOUBLE: {
      double v = DoubleArg(val);
      memcpy(slot, &v, sizeof(v));
      return true;
    }
    case CType::CTYPES_FLOAT: {
      StoreArgument(slot, static_cast<float>(DoubleArg(val)));
      return true;
    }
    // Slot di ARG_SLOT_SIZE byte: mai una parola del frame (IsSimpleArgumentType è falso).
    case CType::CTYPES_LONGDOUBLE: {
      const long double v = DoubleArg(val);
      memcpy(slot, &v, sizeof(v));
      return true;
    }
    case CType::CTYPES_BOOL: {
      bool b;
      if (!napi_fast::TryBool(val, b)) {
        double number;
        b = napi_fast::TryDouble(val, number) ? NumberTruth(number) : val.ToBoolean().Value();
      }
      StoreArgument(slot, static_cast<uint8_t>(b ? 1 : 0));
      return true;
    }
    case CType::CTYPES_CHAR: {
      StoreArgument(slot, static_cast<char>(CharFromJS(val)));
      return true;
    }
    case CType::CTYPES_WCHAR: {
      StoreArgument(slot, WcharFromJS(val));
      return true;
    }
    case CType::CTYPES_INT8: {
      StoreArgument(slot, static_cast<int8_t>(Int32Arg(val)));
      return true;
    }
    case CType::CTYPES_UINT8: {
      StoreArgument(slot, static_cast<uint8_t>(Uint32Arg(val)));
      return true;
    }
    case CType::CTYPES_INT16: {
      StoreArgument(slot, static_cast<int16_t>(Int32Arg(val)));
      return true;
    }
    case CType::CTYPES_UINT16: {
      StoreArgument(slot, static_cast<uint16_t>(Uint32Arg(val)));
      return true;
    }
    case CType::CTYPES_LONG: {
      StoreArgument(slot, static_cast<long>(Int64Arg(val)));
      return true;
    }
    case CType::CTYPES_ULONG: {
      StoreArgument(slot, static_cast<unsigned long>(Int64Arg(val)));
      return true;
    }
    default:
      return false;
  }
}

}  // namespace ctypes
