#pragma once

#include "runtime/shared.h"
#include "types/c_types.h"

namespace ctypes {

// CType da un valore JS: un numero dell'enum CType, altrimenti TypeError.
[[nodiscard]] CType CTypeFromJS(const Napi::Value& value);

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
