#pragma once

#include "call_abi.h"
#include "shared.h"

namespace ctypes {
// Enum per i tipi supportati - valori espliciti per esportazione a JS
enum class CType : int32_t {
  CTYPES_VOID = 0,
  CTYPES_INT8 = 1,
  CTYPES_UINT8 = 2,
  CTYPES_INT16 = 3,
  CTYPES_UINT16 = 4,
  CTYPES_INT32 = 5,
  CTYPES_UINT32 = 6,
  CTYPES_INT64 = 7,
  CTYPES_UINT64 = 8,
  CTYPES_FLOAT = 9,
  CTYPES_DOUBLE = 10,
  CTYPES_POINTER = 11,
  CTYPES_STRING = 12,   // char* null-terminated
  CTYPES_WSTRING = 13,  // wchar_t* null-terminated
  CTYPES_WCHAR = 14,    // singolo wchar_t
  CTYPES_BOOL = 15,
  CTYPES_SIZE_T = 16,
  CTYPES_SSIZE_T = 17,
  CTYPES_LONG = 18,    // platform-dependent: 32-bit su Windows, 32/64-bit su Unix
  CTYPES_ULONG = 19,   // platform-dependent: 32-bit su Windows, 32/64-bit su Unix
  CTYPES_STRUCT = 20,  // struttura composta (come CPython Structure)
  CTYPES_UNION = 21,   // union composta (come CPython Union)
  CTYPES_ARRAY = 22,   // array a dimensione fissa (come CPython c_int * 5)
  CTYPES_CHAR = 23,    // `char` come carattere (Python c_char → bytes di 1 byte)
  // `long double` del C (Python c_longdouble): 8 byte dove coincide con double
  // (Windows, macOS ARM64), 80 bit x87 in 12/16 byte (x86), IEEE binary128 in
  // 16 byte (Linux AArch64). In JS è un number: la conversione arrotonda a
  // double, come il float di Python. Escluso da ogni percorso diretto o a
  // registri (IsNumericCType è falso): le sue firme passano sempre da libffi.
  CTYPES_LONGDOUBLE = 24,

  // Sentinel per validazione
  CTYPES_COUNT = 25
};

// Uno slot di argomento (ARG_SLOT_SIZE) e lo slot di ritorno (ReturnValue)
// contengono un long double su ogni piattaforma.
static_assert(sizeof(long double) <= 16 && alignof(long double) <= 16);

// Verifica se un valore int32 è un CType valido
[[nodiscard]] constexpr bool IsValidCType(int32_t value) noexcept {
  return value >= 0 && value < static_cast<int32_t>(CType::CTYPES_COUNT);
}

// CType dal valore numerico dell'enum (esportato a JS come CType).
[[nodiscard]] constexpr std::optional<CType> ToCType(int32_t value) noexcept {
  if (!IsValidCType(value)) {
    return std::nullopt;
  }
  return static_cast<CType>(value);
}

// CType da un valore JS: un numero dell'enum CType, altrimenti TypeError.
[[nodiscard]] CType CTypeFromJS(const Napi::Value& value);

// Dimensione di un tipo primitivo (0 per void e per struct/union/array, la cui
// dimensione è quella di StructInfo / ArrayInfo).
[[nodiscard]] constexpr size_t CTypeSize(CType type) noexcept {
  switch (type) {
    case CType::CTYPES_INT8:
    case CType::CTYPES_UINT8:
    case CType::CTYPES_CHAR:
    case CType::CTYPES_BOOL:
      return 1;
    case CType::CTYPES_INT16:
    case CType::CTYPES_UINT16:
      return 2;
    case CType::CTYPES_INT32:
    case CType::CTYPES_UINT32:
    case CType::CTYPES_FLOAT:
      return 4;
    case CType::CTYPES_INT64:
    case CType::CTYPES_UINT64:
    case CType::CTYPES_DOUBLE:
      return 8;
    case CType::CTYPES_POINTER:
      return sizeof(void*);
    case CType::CTYPES_STRING:
      return sizeof(char*);
    case CType::CTYPES_WSTRING:
      return sizeof(wchar_t*);
    case CType::CTYPES_WCHAR:
      return sizeof(wchar_t);
    case CType::CTYPES_SIZE_T:
      return sizeof(size_t);
    case CType::CTYPES_SSIZE_T:
      return sizeof(ssize_t);
    case CType::CTYPES_LONG:
      return sizeof(long);
    case CType::CTYPES_ULONG:
      return sizeof(unsigned long);
    case CType::CTYPES_LONGDOUBLE:
      return sizeof(long double);
    default:
      return 0;
  }
}

[[nodiscard]] constexpr size_t CTypeAlignment(CType type) noexcept {
  switch (type) {
    case CType::CTYPES_INT8:
    case CType::CTYPES_UINT8:
    case CType::CTYPES_CHAR:
    case CType::CTYPES_BOOL:
      return 1;
    case CType::CTYPES_INT16:
    case CType::CTYPES_UINT16:
      return 2;
    case CType::CTYPES_WCHAR:
      return alignof(wchar_t);
    case CType::CTYPES_INT32:
    case CType::CTYPES_UINT32:
    case CType::CTYPES_FLOAT:
      return 4;
    case CType::CTYPES_LONG:
    case CType::CTYPES_ULONG:
      return sizeof(long);
    case CType::CTYPES_INT64:
    case CType::CTYPES_UINT64:
    case CType::CTYPES_DOUBLE:
    case CType::CTYPES_POINTER:
    case CType::CTYPES_STRING:
    case CType::CTYPES_WSTRING:
    case CType::CTYPES_SIZE_T:
    case CType::CTYPES_SSIZE_T:
      return sizeof(void*);
    case CType::CTYPES_LONGDOUBLE:
      return alignof(long double);
    default:
      return 1;
  }
}

// Scrive un long double: nel formato x87 (64 bit di mantissa) i byte oltre i
// 10 del valore sono riempimento, azzerati così che il contenuto della memoria
// sia determinato (memcpy di un long double locale li lascerebbe indefiniti).
inline void StoreLongDouble(void* destination, long double value) noexcept {
  std::memcpy(destination, &value, sizeof(value));
  if constexpr (std::numeric_limits<long double>::digits == 64 && sizeof(long double) > 10) {
    std::memset(static_cast<std::byte*>(destination) + 10, 0, sizeof(long double) - 10);
  }
}

// Tutti gli invoker estendono i ritorni interi stretti a uno slot ABI completo.
template <typename T>
  requires std::is_trivially_copyable_v<T>
inline void StoreReturnValue(void* destination, T value) noexcept {
  if constexpr (std::is_integral_v<T> && sizeof(T) < sizeof(AbiWord)) {
    const AbiWord widened =
      std::is_signed_v<T> ? static_cast<AbiWord>(static_cast<SignedAbiWord>(value)) : static_cast<AbiWord>(value);
    std::memcpy(destination, &widened, sizeof(widened));
  } else {
    std::memcpy(destination, &value, sizeof(value));
  }
}

// Inverso di StoreReturnValue, per ogni lettore di uno slot di ritorno: un
// intero più stretto della parola ABI si legge dalla parola intera e si
// tronca, perché libffi (ffi_arg) e gli invoker lo scrivono esteso. In
// big-endian il valore sta negli ultimi byte della parola; in little-endian la
// conversione coincide con la lettura dei primi byte (stesso codice generato).
template <typename T>
  requires std::is_trivially_copyable_v<T>
[[nodiscard]] inline T LoadReturnValue(const void* slot) noexcept {
  if constexpr (std::is_integral_v<T> && sizeof(T) < sizeof(AbiWord)) {
    return static_cast<T>(LoadAs<AbiWord>(slot));
  } else {
    return LoadAs<T>(slot);
  }
}

[[nodiscard]] constexpr bool IsIntegralReturn(CType type) noexcept {
  switch (type) {
    case CType::CTYPES_INT8:
    case CType::CTYPES_UINT8:
    case CType::CTYPES_INT16:
    case CType::CTYPES_UINT16:
    case CType::CTYPES_INT32:
    case CType::CTYPES_UINT32:
    case CType::CTYPES_INT64:
    case CType::CTYPES_UINT64:
    case CType::CTYPES_CHAR:
    case CType::CTYPES_WCHAR:
    case CType::CTYPES_BOOL:
    case CType::CTYPES_SIZE_T:
    case CType::CTYPES_SSIZE_T:
    case CType::CTYPES_LONG:
    case CType::CTYPES_ULONG:
      return true;
    default:
      return false;
  }
}

[[nodiscard]] constexpr size_t ReturnStorageSize(CType type) noexcept {
  const size_t size = CTypeSize(type);
  return IsIntegralReturn(type) ? std::max(size, sizeof(AbiWord)) : size;
}

inline void ZeroReturnValue(CType type, void* destination) noexcept {
  if (const size_t size = ReturnStorageSize(type); size != 0) {
    std::memset(destination, 0, size);
  }
}

// Intero più stretto di una parola ABI (ReturnStorageSize > CTypeSize), esteso
// alla parola intera; gli altri tipi si scrivono direttamente.
inline void StoreNarrowIntegerValue(CType type, const void* source, void* destination) noexcept {
  switch (type) {
    case CType::CTYPES_INT8:
      StoreReturnValue(destination, LoadAs<int8_t>(source));
      break;
    case CType::CTYPES_UINT8:
      StoreReturnValue(destination, LoadAs<uint8_t>(source));
      break;
    case CType::CTYPES_INT16:
      StoreReturnValue(destination, LoadAs<int16_t>(source));
      break;
    case CType::CTYPES_UINT16:
      StoreReturnValue(destination, LoadAs<uint16_t>(source));
      break;
    case CType::CTYPES_INT32:
      StoreReturnValue(destination, LoadAs<int32_t>(source));
      break;
    case CType::CTYPES_UINT32:
      StoreReturnValue(destination, LoadAs<uint32_t>(source));
      break;
    case CType::CTYPES_CHAR:
      StoreReturnValue(destination, LoadAs<char>(source));
      break;
    case CType::CTYPES_WCHAR:
      StoreReturnValue(destination, LoadAs<wchar_t>(source));
      break;
    case CType::CTYPES_BOOL:
      StoreReturnValue(destination, LoadAs<uint8_t>(source));
      break;
    case CType::CTYPES_LONG:
      StoreReturnValue(destination, LoadAs<long>(source));
      break;
    case CType::CTYPES_ULONG:
      StoreReturnValue(destination, LoadAs<unsigned long>(source));
      break;
    case CType::CTYPES_SIZE_T:
      StoreReturnValue(destination, LoadAs<size_t>(source));
      break;
    case CType::CTYPES_SSIZE_T:
      StoreReturnValue(destination, LoadAs<ssize_t>(source));
      break;
    default:
      break;
  }
}

// Inverso di StoreNarrowIntegerValue: i CTypeSize(type) byte del valore di uno
// slot di ritorno intero stretto, letto con LoadReturnValue (ritorni come Buffer).
inline void LoadNarrowIntegerValue(CType type, const void* slot, void* destination) noexcept {
  const auto store = [destination]<typename T>(T value) { std::memcpy(destination, &value, sizeof(T)); };
  switch (type) {
    case CType::CTYPES_INT8:
      store(LoadReturnValue<int8_t>(slot));
      break;
    case CType::CTYPES_UINT8:
    case CType::CTYPES_BOOL:
      store(LoadReturnValue<uint8_t>(slot));
      break;
    case CType::CTYPES_INT16:
      store(LoadReturnValue<int16_t>(slot));
      break;
    case CType::CTYPES_UINT16:
      store(LoadReturnValue<uint16_t>(slot));
      break;
    case CType::CTYPES_INT32:
      store(LoadReturnValue<int32_t>(slot));
      break;
    case CType::CTYPES_UINT32:
      store(LoadReturnValue<uint32_t>(slot));
      break;
    case CType::CTYPES_CHAR:
      store(LoadReturnValue<char>(slot));
      break;
    case CType::CTYPES_WCHAR:
      store(LoadReturnValue<wchar_t>(slot));
      break;
    case CType::CTYPES_LONG:
      store(LoadReturnValue<long>(slot));
      break;
    case CType::CTYPES_ULONG:
      store(LoadReturnValue<unsigned long>(slot));
      break;
    case CType::CTYPES_SIZE_T:
      store(LoadReturnValue<size_t>(slot));
      break;
    case CType::CTYPES_SSIZE_T:
      store(LoadReturnValue<ssize_t>(slot));
      break;
    default:
      break;
  }
}

// Numeri dei percorsi veloci (direct, frame, ingressi): CTYPES_LONGDOUBLE è
// escluso apposta, perché quei percorsi usano parole o slot da 8 byte.
[[nodiscard]] constexpr bool IsNumericCType(CType type) noexcept {
  switch (type) {
    case CType::CTYPES_INT8:
    case CType::CTYPES_UINT8:
    case CType::CTYPES_INT16:
    case CType::CTYPES_UINT16:
    case CType::CTYPES_INT32:
    case CType::CTYPES_UINT32:
    case CType::CTYPES_INT64:
    case CType::CTYPES_UINT64:
    case CType::CTYPES_SIZE_T:
    case CType::CTYPES_SSIZE_T:
    case CType::CTYPES_LONG:
    case CType::CTYPES_ULONG:
    case CType::CTYPES_FLOAT:
    case CType::CTYPES_DOUBLE:
      return true;
    default:
      return false;
  }
}

[[nodiscard]] constexpr bool IsDirectScalarReturn(CType type) noexcept {
  return type == CType::CTYPES_VOID || type == CType::CTYPES_BOOL || type == CType::CTYPES_POINTER ||
         IsNumericCType(type);
}

// Dispatch centralizzato CType scalare -> tipo C++ corrispondente (senza long
// double: gli invoker diretti che lo usano non hanno un caso per lui).
template <typename Fn, typename Fallback>
[[nodiscard]] constexpr decltype(auto) VisitScalarCType(CType type, Fn&& fn, Fallback&& fallback) {
  switch (type) {
    case CType::CTYPES_INT8:
      return fn.template operator()<int8_t>();
    case CType::CTYPES_UINT8:
      return fn.template operator()<uint8_t>();
    case CType::CTYPES_INT16:
      return fn.template operator()<int16_t>();
    case CType::CTYPES_UINT16:
      return fn.template operator()<uint16_t>();
    case CType::CTYPES_INT32:
      return fn.template operator()<int32_t>();
    case CType::CTYPES_UINT32:
      return fn.template operator()<uint32_t>();
    case CType::CTYPES_INT64:
      return fn.template operator()<int64_t>();
    case CType::CTYPES_UINT64:
      return fn.template operator()<uint64_t>();
    case CType::CTYPES_FLOAT:
      return fn.template operator()<float>();
    case CType::CTYPES_DOUBLE:
      return fn.template operator()<double>();
    case CType::CTYPES_CHAR:
      return fn.template operator()<char>();
    case CType::CTYPES_WCHAR:
      return fn.template operator()<wchar_t>();
    case CType::CTYPES_BOOL:
      return fn.template operator()<bool>();
    case CType::CTYPES_SIZE_T:
      return fn.template operator()<size_t>();
    case CType::CTYPES_SSIZE_T:
      return fn.template operator()<ssize_t>();
    case CType::CTYPES_LONG:
      return fn.template operator()<long>();
    case CType::CTYPES_ULONG:
      return fn.template operator()<unsigned long>();
    default:
      return fallback();
  }
}

[[nodiscard]] constexpr bool IsSimpleArgumentType(CType type) noexcept {
  return IsNumericCType(type) || type == CType::CTYPES_POINTER || type == CType::CTYPES_STRING ||
         type == CType::CTYPES_WCHAR || type == CType::CTYPES_BOOL || type == CType::CTYPES_CHAR;
}

// Converte un valore JS in bytes C
// Ritorna il numero di bytes scritti, o -1 per errore
// NOTA: Solo per tipi primitivi. STRUCT/UNION/ARRAY usano StructInfo/ArrayInfo
[[nodiscard]] int JSToC(Napi::Value value, CType type, std::span<uint8_t> out);

// Converte bytes C in valore JS
// NOTA: Solo per tipi primitivi. STRUCT/UNION/ARRAY usano StructInfo/ArrayInfo
[[nodiscard]] Napi::Value CToJS(Napi::Env env, const void* buffer, CType type);

// Byte di memoria JS: un Buffer, ogni TypedArray, un DataView o un
// ArrayBuffer. std::nullopt per gli altri valori. Il DataView è provato prima
// di Buffer: per Node-API ogni ArrayBufferView è un "buffer", ma
// napi_get_buffer_info rifiuta un DataView.
[[nodiscard]] std::optional<std::span<uint8_t>> MemoryBytes(const Napi::Value& value);

// Memoria di lunghezza zero (vista o ArrayBuffer) che non è memoria: staccata
// (transfer(), transfer list) o fuori dai limiti di un ArrayBuffer
// ridimensionabile ristretto. Entrambe riportano byteLength 0 come una vista
// vuota valida; da chiamare solo per byteLength 0.
[[nodiscard]] bool IsUnusableEmptyMemory(const Napi::Value& value);
// TypeError se IsUnusableEmptyMemory(value).
void ThrowIfUnusableEmptyMemory(const Napi::Value& value);
inline constexpr const char* kUnusableMemoryMessage =
  "memory of a detached or out-of-bounds ArrayBuffer cannot be used";

// Nome del tipo di un valore JS nei messaggi d'errore ("string", "null",
// "Buffer", nome del costruttore per gli altri oggetti).
[[nodiscard]] std::string JSTypeName(const Napi::Value& value);
// Nome Python del tipo di un valore nei messaggi che CPython scrive con
// type(value).__name__ (NoneType, bool, int, float, str, bytes, list, dict;
// per gli altri oggetti il nome del costruttore, come JSTypeName).
[[nodiscard]] std::string PythonTypeName(const Napi::Value& value);

// Converte un `double` in un intero esatto di tipo T senza UB se `d` è intero
// e rientra nell'intervallo rappresentabile di T; false per NaN, infiniti,
// non interi o valori fuori range (gestiti dal percorso generale).
template <std::integral T>
  requires(std::same_as<T, int32_t> || std::same_as<T, uint32_t> || std::same_as<T, int64_t> ||
           std::same_as<T, uint64_t>)
[[nodiscard]] CTYPES_ALWAYS_INLINE bool TryExactInt(double d, T& out) noexcept {
  bool in_range = false;
  if constexpr (std::same_as<T, int32_t>) {
    in_range = d >= -2147483648.0 && d <= 2147483647.0;
  } else if constexpr (std::same_as<T, uint32_t>) {
    in_range = d >= 0.0 && d <= 4294967295.0;
  } else if constexpr (std::same_as<T, int64_t>) {
    in_range = d >= -9223372036854775808.0 && d < 9223372036854775808.0;
  } else {
    in_range = d >= 0.0 && d < 18446744073709551616.0;
  }
  if (in_range) [[likely]] {
    const auto v = static_cast<T>(d);
    if (static_cast<double>(v) == d) [[likely]] {
      out = v;
      return true;
    }
  }
  return false;
}

// Number usato come intero C: i suoi 64 bit bassi (Python maschera gli int ai
// bit del tipo). Un number non intero o non finito è un float, che Python
// rifiuta per i tipi interi: TypeError.
[[nodiscard]] uint64_t IntegerBitsFromDouble(const Napi::Value& value, double d);
// Bit di un intero dal valore `d` del number `value` (già letto), come
// JSToC: un intero esatto, altrimenti IntegerBitsFromDouble (errore per i
// valori non interi, modulo 2^64 per quelli fuori range).
[[nodiscard]] uint64_t IntegerBitsFromNumber(const Napi::Value& value, double d);

// Number, boolean o BigInt nel range int64/uint64; nessuna coercizione di oggetti.
[[nodiscard]] double RealFromJS(const Napi::Value& value);

// Python c_char: stringa di 1 carattere (codice 0..255), Buffer/Uint8Array di
// 1 byte, intero 0..255 o boolean. Altrimenti TypeError con i messaggi di Python.
[[nodiscard]] uint8_t CharFromJS(const Napi::Value& value);

// Python c_wchar: stringa di un solo carattere (anche fuori dal BMP dove
// wchar_t è a 32 bit). node-ctypes accetta anche il code point come intero.
[[nodiscard]] wchar_t WcharFromJS(const Napi::Value& value);

// Stringa UTF-16 → wchar_t con terminatore in `out`. Dove wchar_t è UTF-32 le
// coppie surrogate diventano un code point; i surrogati isolati sono
// conservati (come Python). Scrive al più out.size() - 1 wchar_t: con
// out.size() > in.size() la stringa entra sempre per intero.
// Ritorna il numero di wchar_t scritti, terminatore escluso.
size_t Utf16ToWide(std::u16string_view in, std::span<wchar_t> out);

// wchar_t → stringa JS. Code point oltre U+10FFFF diventano U+FFFD.
[[nodiscard]] Napi::String WideToJS(Napi::Env env, std::wstring_view str);

// Crea oggetto CType esportato a JS (enum con tutti i valori)
Napi::Object CreateCType(Napi::Env env);

}  // namespace ctypes
