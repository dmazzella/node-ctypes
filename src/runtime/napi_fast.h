#pragma once

// Eccezioni documentate alla regola "solo node-addon-api".
//
// node-addon-api è lo standard del progetto. Qui stanno le sole chiamate N-API C
// ammesse, e solo quando:
//   1. stanno nel percorso caldo di una chiamata FFI;
//   2. node-addon-api non ha un equivalente;
//   3. un benchmark mostra un guadagno misurabile.
// Ogni helper riceve tipi Napi::*, controlla lo stato di ritorno e segnala gli
// errori con NAPI_THROW come fa node-addon-api, così il codice chiamante resta
// in stile node-addon-api. Non sostituire queste chiamate con l'equivalente
// node-addon-api senza rimisurare.

#include "runtime/shared.h"

namespace ctypes::napi_fast {

// Copia `str` in UTF-8 dentro `dst` (capacità dst.size() byte, NUL incluso) con una
// sola chiamata a V8. Napi::String::Utf8Value() ne fa due (lunghezza + copia) e
// alloca una std::string: +20-35% per chiamata con argomenti c_char_p.
//
// Ritorna i byte scritti (NUL escluso) se la stringa è entrata per intero,
// std::nullopt altrimenti: in quel caso il contenuto di `dst` va ignorato.
// V8 non spezza un carattere UTF-8 (fino a 4 byte) e N-API non segnala il
// troncamento: la copia è sicuramente completa solo se dopo l'ultimo byte
// scritto restano almeno kMaxUtf8CharBytes byte liberi (NUL escluso).
inline constexpr size_t kMaxUtf8CharBytes = 4;

// Come TryCopyUtf8Into, ma `value` può non essere una stringa: in quel caso
// `is_string` è false (V8 lo verifica nella stessa chiamata, senza napi_typeof).
[[nodiscard]] inline std::optional<size_t> TryCopyUtf8IfString(const Napi::Value& value,
                                                               std::span<char> dst,
                                                               bool& is_string) {
  is_string = true;
  const size_t cap = dst.size();
  if (cap < kMaxUtf8CharBytes + 2) {
    return std::nullopt;
  }
  size_t copied = 0;
  const napi_status status = napi_get_value_string_utf8(value.Env(), value, dst.data(), cap, &copied);
  if (status == napi_string_expected) {
    is_string = false;
    return std::nullopt;
  }
  NAPI_THROW_IF_FAILED(value.Env(), status, std::nullopt);
  if (cap - 1 - copied < kMaxUtf8CharBytes) {
    return std::nullopt;
  }
  return copied;
}

// Come TryCopyUtf8IfString, in UTF-16 (unità di codice, NUL incluso nella
// capacità): copiata per intero solo se resta almeno un'unità libera prima
// del terminatore, perché N-API tronca senza segnalarlo.
[[nodiscard]] inline std::optional<size_t> TryCopyUtf16IfString(const Napi::Value& value,
                                                                std::span<char16_t> dst,
                                                                bool& is_string) {
  is_string = true;
  const size_t cap = dst.size();
  if (cap < 2) {
    return std::nullopt;
  }
  size_t copied = 0;
  const napi_status status = napi_get_value_string_utf16(value.Env(), value, dst.data(), cap, &copied);
  if (status == napi_string_expected) {
    is_string = false;
    return std::nullopt;
  }
  NAPI_THROW_IF_FAILED(value.Env(), status, std::nullopt);
  if (copied + 1 >= cap) {
    return std::nullopt;
  }
  return copied;
}

// Lunghezza UTF-16 di una stringa (in unità di codice, senza terminatore):
// std::nullopt se il valore non è una stringa.
[[nodiscard]] inline std::optional<size_t> Utf16LengthIfString(const Napi::Value& value) {
  size_t length = 0;
  const napi_status status = napi_get_value_string_utf16(value.Env(), value, nullptr, 0, &length);
  if (status == napi_string_expected) {
    return std::nullopt;
  }
  NAPI_THROW_IF_FAILED(value.Env(), status, std::nullopt);
  return length;
}

// Copia una stringa UTF-16 in un buffer già dimensionato (>= length + 1).
[[nodiscard]] inline size_t CopyUtf16Exact(const Napi::String& str, std::span<char16_t> dst) {
  size_t copied = 0;
  const napi_status status = napi_get_value_string_utf16(str.Env(), str, dst.data(), dst.size(), &copied);
  NAPI_THROW_IF_FAILED(str.Env(), status, 0);
  return copied;
}

// Lunghezza UTF-8 di una stringa, senza terminatore, con una sola chiamata:
// std::nullopt se il valore non è una stringa.
[[nodiscard]] inline std::optional<size_t> Utf8LengthIfString(const Napi::Value& value) {
  size_t length = 0;
  const napi_status status = napi_get_value_string_utf8(value.Env(), value, nullptr, 0, &length);
  if (status == napi_string_expected) {
    return std::nullopt;
  }
  NAPI_THROW_IF_FAILED(value.Env(), status, std::nullopt);
  return length;
}

// La chiamata asincrona possiede i byte fino al completamento. La lunghezza
// esatta include eventuali NUL interni ma non il terminatore scritto da N-API.
inline void AppendUtf8(const Napi::String& str, std::vector<char>& storage) {
  size_t length = 0;
  const auto env = str.Env();
  const napi_status measured = napi_get_value_string_utf8(env, str, nullptr, 0, &length);
  NAPI_THROW_IF_FAILED_VOID(env, measured);
  if (length >= storage.max_size() - storage.size()) [[unlikely]] {
    NAPI_THROW_VOID(Napi::RangeError::New(env, "string argument storage too large"));
  }
  storage.resize(storage.size() + length + 1);
  const auto dst = std::span(storage).last(length + 1);
  const napi_status copied = napi_get_value_string_utf8(env, str, dst.data(), dst.size(), nullptr);
  NAPI_THROW_IF_FAILED_VOID(env, copied);
}

// Memoria di una vista (Buffer, ogni TypedArray, DataView) con una sola
// chiamata: Node accetta qualunque ArrayBufferView in napi_get_buffer_info.
// nullptr se il valore non è una vista (o una versione di Node la rifiuta): il
// chiamante passa alla conversione generale.
// Prima di Node 20.12 napi_get_buffer_info andava in assert con un valore che
// non è una vista, invece di restituire napi_invalid_arg: impostato
// all'avvio dell'addon (Electron può includere un Node più vecchio).
// nullptr anche per una vista vuota: staccata (transfer()) o fuori dai limiti
// di un ArrayBuffer ridimensionabile ristretto ha byteLength 0, e solo
// MemoryBytes la distingue da una vista vuota valida.
inline std::atomic<bool> buffer_info_checks_type{true};

[[nodiscard]] inline void* TryViewData(const Napi::Value& value, size_t* length = nullptr) {
  if (!buffer_info_checks_type.load(std::memory_order_relaxed) && !value.IsBuffer()) [[unlikely]] {
    return nullptr;
  }
  void* data = nullptr;
  size_t bytes = 0;
  if (napi_get_buffer_info(value.Env(), value, &data, &bytes) != napi_ok || bytes == 0) {
    return nullptr;
  }
  if (length != nullptr) {
    *length = bytes;
  }
  return data;
}

// Come TryViewData, per una vista di cui il chiamante ha appena letto una
// lunghezza diversa da zero (il wrapper JS, senza codice JS tra la lettura e la
// chiamata): senza rileggerla, che costa quanto il resto della chiamata a un
// argomento. nullptr se non è una vista o se la memoria non c'è più.
[[nodiscard]] inline void* TryVerifiedViewData(const Napi::Value& value) {
  if (!buffer_info_checks_type.load(std::memory_order_relaxed) && !value.IsBuffer()) [[unlikely]] {
    return nullptr;
  }
  void* data = nullptr;
  if (napi_get_buffer_info(value.Env(), value, &data, nullptr) != napi_ok) {
    return nullptr;
  }
  return data;
}

// Puntatore e lunghezza in byte di un Buffer / Uint8Array (equivalente a
// value.IsBuffer() + value.As<Napi::Buffer<uint8_t>>(), ma in una sola
// chiamata napi_get_typedarray_info invece di tre). In Node.js napi_is_buffer
// verifica v8::Value::IsUint8Array(), quindi coincide con napi_uint8_array.
[[nodiscard]] inline bool TryBufferBytes(const Napi::Value& value, uint8_t*& data, size_t& length) {
  if (value.IsEmpty()) [[unlikely]] {
    return false;
  }
  napi_typedarray_type type{};
  void* raw_data = nullptr;
  size_t elem_length = 0;
  const napi_status status =
    napi_get_typedarray_info(value.Env(), value, &type, &elem_length, &raw_data, nullptr, nullptr);
  if (status != napi_ok || type != napi_uint8_array) {
    return false;
  }
  data = static_cast<uint8_t*>(raw_data);
  length = elem_length;
  return true;
}

// Puntatore e lunghezza in byte di un TypedArray (equivalente a
// value.As<Napi::Uint8Array>() senza NODE_ADDON_API_ENABLE_TYPE_CHECK_ON_AS,
// che costruisce TypedArrayOf<uint8_t> senza restringere _type, ma in una
// sola chiamata napi_get_typedarray_info invece di due).
[[nodiscard]] inline bool TypedArrayBytes(const Napi::Value& value, uint8_t*& data, size_t& byte_length) {
  const Napi::Env env = value.Env();
  if (value.IsEmpty()) [[unlikely]] {
    NAPI_THROW(Napi::Error::New(env, "Invalid argument"), false);
  }
  napi_typedarray_type type{};
  void* raw_data = nullptr;
  size_t elem_length = 0;
  const napi_status status = napi_get_typedarray_info(env, value, &type, &elem_length, &raw_data, nullptr, nullptr);
  NAPI_THROW_IF_FAILED(env, status, false);
  size_t element_size = 0;
  switch (type) {
    case napi_int8_array:
    case napi_uint8_array:
    case napi_uint8_clamped_array:
      element_size = 1;
      break;
    case napi_int16_array:
    case napi_uint16_array:
#ifdef NODE_API_HAS_FLOAT16_ARRAY
    case napi_float16_array:
#endif
      element_size = 2;
      break;
    case napi_int32_array:
    case napi_uint32_array:
    case napi_float32_array:
      element_size = 4;
      break;
    case napi_float64_array:
    case napi_bigint64_array:
    case napi_biguint64_array:
      element_size = 8;
      break;
    default:
      element_size = 0;
      break;
  }
  data = static_cast<uint8_t*>(raw_data);
  byte_length = elem_length * element_size;
  return true;
}

[[nodiscard]] inline std::optional<size_t> TryCopyUtf8Into(const Napi::String& str, std::span<char> dst) {
  const size_t cap = dst.size();
  if (cap < kMaxUtf8CharBytes + 2) {
    return std::nullopt;
  }
  size_t copied = 0;
  napi_status status = napi_get_value_string_utf8(str.Env(), str, dst.data(), cap, &copied);
  if (status != napi_ok) {
    NAPI_THROW(Napi::Error::New(str.Env()), std::nullopt);
  }
  if (cap - 1 - copied < kMaxUtf8CharBytes) {
    return std::nullopt;
  }
  return copied;
}

// Valore di un argomento numerico con una sola chiamata a V8 quando è un number
// (il caso comune): Napi::Value::Type() + Napi::Number::DoubleValue() ne fanno
// due, e DoubleValue() con eccezioni C++ attive lancia per un valore non number.
// Gli interi passano dal double per distinguere i valori non interi (Python
// rifiuta i float per i tipi interi).
// false se il valore non è un number (o non è un boolean, per TryBool): il
// chiamante passa alla conversione generale (boolean, BigInt, errori).
[[nodiscard]] inline bool TryDouble(const Napi::Value& value, double& out) {
  return napi_get_value_double(value.Env(), value, &out) == napi_ok;
}

[[nodiscard]] inline bool TryBool(const Napi::Value& value, bool& out) {
  return napi_get_value_bool(value.Env(), value, &out) == napi_ok;
}

// I 64 bit bassi di un BigInt (un indirizzo) con una sola chiamata a V8: false
// se il valore non è un BigInt. Napi::Value::Type() + BigInt::Uint64Value() ne
// fanno due, dopo la prova della vista: ~9 ns in più per un handle BigInt.
[[nodiscard]] inline bool TryBigIntWord(const Napi::Value& value, uint64_t& out) {
  bool lossless;
  return napi_get_value_bigint_uint64(value.Env(), value, &out, &lossless) == napi_ok;
}

// Number da un intero a 32 bit: v8::Integer::New crea direttamente uno Smi,
// Napi::Number::New(double) passa per v8::Number::New (conversione e controllo).
[[nodiscard]] inline Napi::Value Int32(Napi::Env env, int32_t value) {
  napi_value result;
  const napi_status status = napi_create_int32(env, value, &result);
  NAPI_THROW_IF_FAILED(env, status, Napi::Value());
  return Napi::Value(env, result);
}

[[nodiscard]] inline Napi::Value Uint32(Napi::Env env, uint32_t value) {
  napi_value result;
  const napi_status status = napi_create_uint32(env, value, &result);
  NAPI_THROW_IF_FAILED(env, status, Napi::Value());
  return Napi::Value(env, result);
}

// Stringa JS dai byte Latin-1 (un'unità di codice per byte: i bytes di
// string_at). node-addon-api crea solo stringhe UTF-8/UTF-16: passare da un
// Buffer e da toString("latin1") costa ~5 volte tanto su 16 byte.
[[nodiscard]] inline Napi::Value Latin1String(Napi::Env env, const char* data, size_t length) {
  napi_value result;
  const napi_status status = napi_create_string_latin1(env, data, length, &result);
  NAPI_THROW_IF_FAILED(env, status, Napi::Value());
  return Napi::Value(env, result);
}

// Chiave di proprietà V8 internalizzata (NAPI_VERSION >= 10): evita la
// creazione e l'hashing della stringa a ogni napi_get/set_named_property.
[[nodiscard]] inline Napi::Value PropertyKeyLatin1(Napi::Env env, std::string_view key) {
  napi_value result = nullptr;
  const napi_status status = node_api_create_property_key_latin1(env, key.data(), key.size(), &result);
  NAPI_THROW_IF_FAILED(env, status, Napi::Value());
  return Napi::Value(env, result);
}

[[nodiscard]] inline Napi::Value GetProperty(Napi::Env env,
                                             napi_value object,
                                             const Napi::Reference<Napi::Value>* key_ref,
                                             const char* fallback_name) {
  napi_value key = nullptr;
  if (key_ref != nullptr && !key_ref->IsEmpty()) [[likely]] {
    const napi_status ref_status = napi_get_reference_value(env, *key_ref, &key);
    NAPI_THROW_IF_FAILED(env, ref_status, Napi::Value());
  }
  if (key == nullptr) [[unlikely]] {
    napi_value result = nullptr;
    const napi_status status = napi_get_named_property(env, object, fallback_name, &result);
    NAPI_THROW_IF_FAILED(env, status, Napi::Value());
    return Napi::Value(env, result);
  }
  napi_value result = nullptr;
  const napi_status status = napi_get_property(env, object, key, &result);
  NAPI_THROW_IF_FAILED(env, status, Napi::Value());
  return Napi::Value(env, result);
}

inline void DefineOwnDataProperty(Napi::Env env,
                                  napi_value object,
                                  const Napi::Reference<Napi::Value>* key_ref,
                                  const char* fallback_name,
                                  napi_value value,
                                  napi_property_attributes attributes = static_cast<napi_property_attributes>(
                                    napi_writable | napi_enumerable | napi_configurable)) {
  napi_value key = nullptr;
  if (key_ref != nullptr && !key_ref->IsEmpty()) [[likely]] {
    const napi_status ref_status = napi_get_reference_value(env, *key_ref, &key);
    NAPI_THROW_IF_FAILED_VOID(env, ref_status);
  }
  const napi_property_descriptor desc{
    .utf8name = key == nullptr ? fallback_name : nullptr,
    .name = key,
    .method = nullptr,
    .getter = nullptr,
    .setter = nullptr,
    .value = value,
    .attributes = attributes,
    .data = nullptr,
  };
  const napi_status status = napi_define_properties(env, object, 1, &desc);
  NAPI_THROW_IF_FAILED_VOID(env, status);
}

// Funzione JS con una napi_callback grezza. Napi::Function::New<cb> passa da
// details::TemplatedCallback, che costruisce un Napi::CallbackInfo (legge
// anche `this`) dentro il wrapper delle eccezioni: ~13 ns su una chiamata
// FFI semplice da ~40 ns. La callback deve gestire da sé le eccezioni C++.
[[nodiscard]] inline Napi::Function NewFunction(Napi::Env env, const char* name, napi_callback cb, void* data) {
  napi_value result;
  const napi_status status = napi_create_function(env, name, NAPI_AUTO_LENGTH, cb, data, &result);
  NAPI_THROW_IF_FAILED(env, status, Napi::Function());
  return Napi::Function(env, result);
}

// Argomenti (fino a argv.size()) e data della callback con una sola
// napi_get_cb_info, senza `this`. `argc` è il numero reale di argomenti, che
// può superare argv.size(): in quel caso argv contiene solo i primi.
[[nodiscard]] inline bool GetArguments(napi_env env,
                                       napi_callback_info info,
                                       std::span<napi_value> argv,
                                       size_t& argc,
                                       void*& data,
                                       napi_value* receiver = nullptr) {
  argc = argv.size();
  const napi_status status = napi_get_cb_info(env, info, &argc, argv.data(), receiver, &data);
  NAPI_THROW_IF_FAILED(env, status, false);
  return true;
}

// Chiamata diretta a funzione JS nel percorso caldo dei callback C -> JS:
// evita try/catch e costruzione di Napi::Error/std::string quando ritorna napi_ok.
[[nodiscard]] inline napi_status CallFunctionStatus(napi_env env,
                                                    napi_value recv,
                                                    napi_value fn,
                                                    size_t argc,
                                                    const napi_value* argv,
                                                    napi_value& result) noexcept {
  return napi_call_function(env, recv, fn, argc, argc == 0 ? nullptr : argv, &result);
}

[[nodiscard]] inline bool CallFunction(napi_env env,
                                       napi_value recv,
                                       napi_value fn,
                                       size_t argc,
                                       const napi_value* argv,
                                       napi_value& result) noexcept {
  return CallFunctionStatus(env, recv, fn, argc, argv, result) == napi_ok;
}

// Thread JS, dopo una chiamata fallita senza eccezione pendente o in
// OnWorkComplete: true se l'environment non può più eseguire JavaScript
// (worker.terminate(), chiusura). Con NAPI_VERSION >= 10 il preambolo N-API
// restituisce direttamente napi_cannot_run_js senza eseguire V8.
[[nodiscard]] inline bool CannotRunJs(napi_env env, napi_status prior_status = napi_ok) noexcept {
  if (prior_status == napi_cannot_run_js) {
    return true;
  }
  bool pending = false;
  if (napi_is_exception_pending(env, &pending) != napi_ok || pending) {
    return false;
  }
  napi_value global = nullptr;
  if (napi_get_global(env, &global) != napi_ok) {
    return true;
  }
  napi_value result = nullptr;
  return napi_get_named_property(env, global, "undefined", &result) == napi_cannot_run_js;
}

// undefined, o nullptr se Node-API non lo restituisce: una chiamata che lo usa
// (receiver di napi_call_function) fallisce allora con napi_invalid_arg.
[[nodiscard]] inline napi_value Undefined(napi_env env) noexcept {
  napi_value undef = nullptr;
  return napi_get_undefined(env, &undef) == napi_ok ? undef : nullptr;
}

[[nodiscard]] inline napi_value PointerBigInt(napi_env env, uint64_t addr) {
  napi_value result = nullptr;
  const napi_status status = napi_create_bigint_uint64(env, addr, &result);
  NAPI_THROW_IF_FAILED(env, status, nullptr);
  return result;
}

[[nodiscard]] inline napi_value Int64BigInt(napi_env env, int64_t value) {
  napi_value result = nullptr;
  const napi_status status = napi_create_bigint_int64(env, value, &result);
  NAPI_THROW_IF_FAILED(env, status, nullptr);
  return result;
}

[[nodiscard]] inline napi_value Double(napi_env env, double value) {
  napi_value result = nullptr;
  const napi_status status = napi_create_double(env, value, &result);
  NAPI_THROW_IF_FAILED(env, status, nullptr);
  return result;
}

// Verifica se un ArrayBuffer è stato staccato (transfer / transfer list).
[[nodiscard]] inline bool IsArrayBufferDetached(Napi::Env env, napi_value arraybuffer) {
  bool detached = false;
  const napi_status status = napi_is_detached_arraybuffer(env, arraybuffer, &detached);
  NAPI_THROW_IF_FAILED(env, status, true);
  return detached;
}

// Vista Uint8Array su un ArrayBuffer esistente senza round-trip C++ -> JS.
[[nodiscard]] inline Napi::Value CreateUint8Array(Napi::Env env,
                                                  napi_value arraybuffer,
                                                  size_t byte_offset,
                                                  size_t length) {
  napi_value result;
  const napi_status status = napi_create_typedarray(env, napi_uint8_array, length, arraybuffer, byte_offset, &result);
  NAPI_THROW_IF_FAILED(env, status, Napi::Value());
  return Napi::Value(env, result);
}

// Helper noexcept per ingressi caldi senza frame C++ EH: ogni stato di ritorno
// N-API diverso da napi_ok viene convertito in eccezione JS fuori linea.
[[nodiscard]] CTYPES_NOINLINE inline napi_value RaiseNapiStatusError(napi_env env, napi_status status) noexcept {
  if (status == napi_pending_exception) {
    return nullptr;
  }
  bool pending = false;
  if (napi_is_exception_pending(env, &pending) == napi_ok && pending) {
    return nullptr;
  }
  try {
    Napi::Error::New(env).ThrowAsJavaScriptException();
  } catch (...) {
  }
  return nullptr;
}

[[nodiscard]] inline bool TryGetData(napi_env env, napi_callback_info info, void*& data) noexcept {
  return napi_get_cb_info(env, info, nullptr, nullptr, nullptr, &data) == napi_ok;
}

[[nodiscard]] inline bool TryGetArityAndData(napi_env env,
                                             napi_callback_info info,
                                             size_t& argc,
                                             void*& data) noexcept {
  argc = 0;
  return napi_get_cb_info(env, info, &argc, nullptr, nullptr, &data) == napi_ok;
}

[[nodiscard]] inline napi_value RawReceiverOrUndefined(napi_env env, napi_callback_info info) noexcept {
  size_t argc = 0;
  napi_value receiver = nullptr;
  if (napi_get_cb_info(env, info, &argc, nullptr, &receiver, nullptr) == napi_ok && receiver != nullptr) [[likely]] {
    return receiver;
  }
  napi_value undef = nullptr;
  return napi_get_undefined(env, &undef) == napi_ok ? undef : nullptr;
}

[[nodiscard]] inline bool TryGetArguments(napi_env env,
                                          napi_callback_info info,
                                          std::span<napi_value> argv,
                                          size_t& argc,
                                          void*& data) noexcept {
  argc = argv.size();
  return napi_get_cb_info(env, info, &argc, argv.data(), nullptr, &data) == napi_ok;
}

[[nodiscard]] inline bool TryRawDouble(napi_env env, napi_value value, double& out) noexcept {
  return napi_get_value_double(env, value, &out) == napi_ok;
}

[[nodiscard]] inline bool TryRawBool(napi_env env, napi_value value, bool& out) noexcept {
  return napi_get_value_bool(env, value, &out) == napi_ok;
}

[[nodiscard]] inline bool TryRawBigIntWord(napi_env env, napi_value value, uint64_t& out) noexcept {
  bool lossless = false;
  return napi_get_value_bigint_uint64(env, value, &out, &lossless) == napi_ok;
}

[[nodiscard]] inline bool TryRawType(napi_env env, napi_value value, napi_valuetype& kind) noexcept {
  if (value == nullptr) {
    kind = napi_undefined;
    return true;
  }
  return napi_typeof(env, value, &kind) == napi_ok;
}

[[nodiscard]] inline void* TryRawViewData(napi_env env, napi_value value) noexcept {
  if (!buffer_info_checks_type.load(std::memory_order_relaxed)) [[unlikely]] {
    bool is_buf = false;
    if (napi_is_buffer(env, value, &is_buf) != napi_ok || !is_buf) {
      return nullptr;
    }
  }
  void* data = nullptr;
  size_t bytes = 0;
  if (napi_get_buffer_info(env, value, &data, &bytes) != napi_ok || bytes == 0) {
    return nullptr;
  }
  return data;
}

[[nodiscard]] inline void* TryRawVerifiedViewData(napi_env env, napi_value value) noexcept {
  if (!buffer_info_checks_type.load(std::memory_order_relaxed)) [[unlikely]] {
    bool is_buf = false;
    if (napi_is_buffer(env, value, &is_buf) != napi_ok || !is_buf) {
      return nullptr;
    }
  }
  void* data = nullptr;
  if (napi_get_buffer_info(env, value, &data, nullptr) != napi_ok) {
    return nullptr;
  }
  return data;
}

[[nodiscard]] inline bool TryRawCopyUtf8IfString(napi_env env,
                                                 napi_value value,
                                                 std::span<char> dst,
                                                 size_t& copied,
                                                 bool& is_string) noexcept {
  is_string = true;
  const size_t cap = dst.size();
  if (cap < kMaxUtf8CharBytes + 2) [[unlikely]] {
    return false;
  }
  copied = 0;
  const napi_status status = napi_get_value_string_utf8(env, value, dst.data(), cap, &copied);
  if (status == napi_string_expected) {
    is_string = false;
    return false;
  }
  if (status != napi_ok) [[unlikely]] {
    is_string = false;
    return false;
  }
  return cap - 1 - copied >= kMaxUtf8CharBytes;
}

inline void DefineProperties(Napi::Env env, napi_value obj, std::span<const napi_property_descriptor> props) {
  const napi_status status = napi_define_properties(env, obj, props.size(), props.data());
  NAPI_THROW_IF_FAILED_VOID(env, status);
}

template <typename T>
[[nodiscard]] inline napi_value RawRefValue(napi_env env, const Napi::Reference<T>& ref) noexcept {
  if (ref.IsEmpty()) [[unlikely]] {
    return nullptr;
  }
  napi_value val = nullptr;
  return napi_get_reference_value(env, ref, &val) == napi_ok ? val : nullptr;
}

[[nodiscard]] inline napi_value RawUndefined(napi_env env) noexcept {
  napi_value result = nullptr;
  const napi_status status = napi_get_undefined(env, &result);
  if (status != napi_ok) [[unlikely]] {
    return RaiseNapiStatusError(env, status);
  }
  return result;
}

[[nodiscard]] inline napi_value RawNull(napi_env env) noexcept {
  napi_value result = nullptr;
  const napi_status status = napi_get_null(env, &result);
  if (status != napi_ok) [[unlikely]] {
    return RaiseNapiStatusError(env, status);
  }
  return result;
}

[[nodiscard]] inline napi_value RawBool(napi_env env, bool value) noexcept {
  napi_value result = nullptr;
  const napi_status status = napi_get_boolean(env, value, &result);
  if (status != napi_ok) [[unlikely]] {
    return RaiseNapiStatusError(env, status);
  }
  return result;
}

[[nodiscard]] inline napi_value RawInt32(napi_env env, int32_t value) noexcept {
  napi_value result = nullptr;
  const napi_status status = napi_create_int32(env, value, &result);
  if (status != napi_ok) [[unlikely]] {
    return RaiseNapiStatusError(env, status);
  }
  return result;
}

[[nodiscard]] inline napi_value RawUint32(napi_env env, uint32_t value) noexcept {
  napi_value result = nullptr;
  const napi_status status = napi_create_uint32(env, value, &result);
  if (status != napi_ok) [[unlikely]] {
    return RaiseNapiStatusError(env, status);
  }
  return result;
}

[[nodiscard]] inline napi_value RawDouble(napi_env env, double value) noexcept {
  napi_value result = nullptr;
  const napi_status status = napi_create_double(env, value, &result);
  if (status != napi_ok) [[unlikely]] {
    return RaiseNapiStatusError(env, status);
  }
  return result;
}

[[nodiscard]] inline napi_value RawInt64BigInt(napi_env env, int64_t value) noexcept {
  napi_value result = nullptr;
  const napi_status status = napi_create_bigint_int64(env, value, &result);
  if (status != napi_ok) [[unlikely]] {
    return RaiseNapiStatusError(env, status);
  }
  return result;
}

[[nodiscard]] inline napi_value RawUint64BigInt(napi_env env, uint64_t value) noexcept {
  napi_value result = nullptr;
  const napi_status status = napi_create_bigint_uint64(env, value, &result);
  if (status != napi_ok) [[unlikely]] {
    return RaiseNapiStatusError(env, status);
  }
  return result;
}

[[nodiscard]] inline napi_value RawUtf8String(napi_env env, const char* str) noexcept {
  if (str == nullptr) {
    return RawNull(env);
  }
  napi_value result = nullptr;
  const napi_status status = napi_create_string_utf8(env, str, NAPI_AUTO_LENGTH, &result);
  if (status != napi_ok) [[unlikely]] {
    return RaiseNapiStatusError(env, status);
  }
  return result;
}

// Invoca un FunctionReference nello HandleScope già attivo del chiamante,
// evitando napi_open/escape/close_escapable_handle_scope di
// Napi::FunctionReference::Call(). La semantica di eccezione coincide con
// Napi::Function::Call (NAPI_THROW / NAPI_THROW_IF_FAILED).
[[nodiscard]] inline Napi::Value CallRefInScope(Napi::Env env,
                                                const Napi::FunctionReference& ref,
                                                napi_value recv,
                                                size_t argc,
                                                const napi_value* argv) {
  if (ref.IsEmpty()) [[unlikely]] {
    NAPI_THROW(Napi::Error::New(env, "Invalid argument"), Napi::Value());
  }
  napi_value fn = nullptr;
  const napi_status ref_status = napi_get_reference_value(env, ref, &fn);
  NAPI_THROW_IF_FAILED(env, ref_status, Napi::Value());
  if (fn == nullptr) [[unlikely]] {
    NAPI_THROW(Napi::Error::New(env, "Invalid argument"), Napi::Value());
  }
  napi_value result = nullptr;
  const napi_status status = napi_call_function(env, recv, fn, argc, argc == 0 ? nullptr : argv, &result);
  NAPI_THROW_IF_FAILED(env, status, Napi::Value());
  return Napi::Value(env, result);
}

[[nodiscard]] inline Napi::Value CallRefInScope(Napi::Env env,
                                                const Napi::FunctionReference& ref,
                                                std::initializer_list<napi_value> args) {
  return CallRefInScope(env, ref, env.Undefined(), args.size(), args.size() == 0 ? nullptr : args.begin());
}

[[nodiscard]] inline Napi::Value CallRefInScope(Napi::Env env, const Napi::FunctionReference& ref) {
  return CallRefInScope(env, ref, env.Undefined(), 0, nullptr);
}

class AsyncWorkHandle {
 public:
  AsyncWorkHandle() = default;
  AsyncWorkHandle(napi_env env,
                  napi_value resource_name,
                  napi_async_execute_callback execute,
                  napi_async_complete_callback complete,
                  void* data)
    : env_(env) {
    napi_value name = resource_name;
    if (name == nullptr) [[unlikely]] {
      const napi_status name_status = napi_create_string_latin1(env, "ctypes:callAsync", NAPI_AUTO_LENGTH, &name);
      NAPI_THROW_IF_FAILED_VOID(env, name_status);
    }
    const napi_status status = napi_create_async_work(env, nullptr, name, execute, complete, data, &work_);
    NAPI_THROW_IF_FAILED_VOID(env, status);
  }

  ~AsyncWorkHandle() { Reset(); }

  AsyncWorkHandle(const AsyncWorkHandle&) = delete;
  AsyncWorkHandle& operator=(const AsyncWorkHandle&) = delete;

  void Queue() {
    const napi_status status = napi_queue_async_work(env_, work_);
    NAPI_THROW_IF_FAILED_VOID(env_, status);
  }

  void Reset() noexcept {
    if (work_ != nullptr) {
      napi_delete_async_work(env_, work_);
      work_ = nullptr;
    }
  }

 private:
  napi_env env_ = nullptr;
  napi_async_work work_ = nullptr;
};

[[nodiscard]] CTYPES_ALWAYS_INLINE bool IsObjectOrFunction(napi_env env, napi_value val) noexcept {
  napi_valuetype valuetype = napi_undefined;
  return val != nullptr && napi_typeof(env, val, &valuetype) == napi_ok &&
         (valuetype == napi_object || valuetype == napi_function);
}

struct ScalarFastBox {
  const uint8_t* fixed_data = nullptr;
  uint64_t inline_word = 0;
  napi_ref view_ref = nullptr;
  ScalarFastBox* next_free = nullptr;
  int32_t ctype_code = 0;
  uint8_t byte_size = 0;
  bool allow_fixed_arg = false;
  bool is_pointer_box = false;
  bool invalidated = false;
  bool live = false;

  static void Finalize(napi_env env, void* finalize_data, void* finalize_hint) noexcept;
};

class ScalarBoxArena {
 public:
  static constexpr size_t kChunkCapacity = 4096;
  struct Chunk {
    std::array<ScalarFastBox, kChunkCapacity> slots{};
    std::unique_ptr<Chunk> next;
  };

  ScalarFastBox* Allocate(const std::shared_ptr<ScalarBoxArena>& self_keepalive) {
    if (live_boxes_++ == 0) {
      self_keepalive_ = self_keepalive;
    }
    if (free_head_ != nullptr) {
      ScalarFastBox* const box = free_head_;
      free_head_ = box->next_free;
      *box = ScalarFastBox{};
      box->live = true;
      return box;
    }
    if (primary_ == nullptr) {
      primary_ = std::make_unique<Chunk>();
      primary_base_ = reinterpret_cast<uintptr_t>(primary_->slots.data());
      active_ = primary_.get();
      active_used_ = 0;
    } else if (active_used_ >= kChunkCapacity) {
      auto next = std::make_unique<Chunk>();
      Chunk* const raw_next = next.get();
      active_->next = std::move(next);
      active_ = raw_next;
      active_used_ = 0;
    }
    ScalarFastBox* const box = &active_->slots[active_used_++];
    *box = ScalarFastBox{};
    box->live = true;
    return box;
  }

  void Free(ScalarFastBox* box) noexcept {
    if (box == nullptr) {
      return;
    }
    box->fixed_data = nullptr;
    box->inline_word = 0;
    box->view_ref = nullptr;
    box->is_pointer_box = false;
    box->invalidated = false;
    box->live = false;
    box->next_free = free_head_;
    free_head_ = box;
    if (--live_boxes_ == 0) {
      std::shared_ptr<ScalarBoxArena> keepalive = std::move(self_keepalive_);
      (void)keepalive;
    }
  }

  [[nodiscard]] CTYPES_ALWAYS_INLINE bool OwnsLive(const void* raw) const noexcept {
    const auto addr = reinterpret_cast<uintptr_t>(raw);
    if (primary_base_ != 0 && addr >= primary_base_ && addr - primary_base_ < sizeof(Chunk::slots)) [[likely]] {
      if ((addr - primary_base_) % sizeof(ScalarFastBox) != 0) [[unlikely]] {
        return false;
      }
      return static_cast<const ScalarFastBox*>(raw)->live;
    }
    return OwnsLiveSlow(addr, raw);
  }

 private:
  [[nodiscard]] CTYPES_NOINLINE bool OwnsLiveSlow(uintptr_t addr, const void* raw) const noexcept {
    for (const Chunk* c = primary_ != nullptr ? primary_->next.get() : nullptr; c != nullptr; c = c->next.get()) {
      const auto base = reinterpret_cast<uintptr_t>(c->slots.data());
      if (addr >= base && addr - base < sizeof(Chunk::slots)) {
        if ((addr - base) % sizeof(ScalarFastBox) != 0) {
          return false;
        }
        return static_cast<const ScalarFastBox*>(raw)->live;
      }
    }
    return false;
  }

  std::unique_ptr<Chunk> primary_;
  uintptr_t primary_base_ = 0;
  Chunk* active_ = nullptr;
  size_t active_used_ = 0;
  ScalarFastBox* free_head_ = nullptr;
  size_t live_boxes_ = 0;
  std::shared_ptr<ScalarBoxArena> self_keepalive_;
};

inline void ScalarFastBox::Finalize(napi_env env, void* finalize_data, void* finalize_hint) noexcept {
  auto* const box = static_cast<ScalarFastBox*>(finalize_data);
  if (box != nullptr) {
    if (box->view_ref != nullptr) {
      napi_delete_reference(env, box->view_ref);
      box->view_ref = nullptr;
    }
    if (auto* const arena = static_cast<ScalarBoxArena*>(finalize_hint); arena != nullptr) {
      arena->Free(box);
    }
  }
}

inline bool RebindScalarFastBox(napi_env env,
                                const ScalarBoxArena& arena,
                                napi_value instance,
                                napi_value buffer_view,
                                bool immutable_backing) noexcept {
  if (!IsObjectOrFunction(env, instance) || !IsObjectOrFunction(env, buffer_view)) {
    return false;
  }
  void* raw = nullptr;
  if (napi_unwrap(env, instance, &raw) != napi_ok || raw == nullptr || !arena.OwnsLive(raw)) {
    return false;
  }
  auto* const box = static_cast<ScalarFastBox*>(raw);
  if (box->is_pointer_box) {
    return false;
  }
  if (box->view_ref != nullptr) {
    napi_delete_reference(env, box->view_ref);
    box->view_ref = nullptr;
  }
  box->fixed_data = nullptr;
  box->invalidated = false;
  void* data = nullptr;
  size_t len = 0;
  if (napi_get_buffer_info(env, buffer_view, &data, &len) != napi_ok || len < box->byte_size || data == nullptr) {
    return false;
  }
  if (immutable_backing) {
    box->fixed_data = static_cast<const uint8_t*>(data);
    return true;
  }
  return napi_create_reference(env, buffer_view, 0, &box->view_ref) == napi_ok;
}

inline bool AttachScalarFastBox(napi_env env,
                                const std::shared_ptr<ScalarBoxArena>& arena,
                                napi_value instance,
                                napi_value buffer_view,
                                int32_t ctype_code,
                                uint8_t byte_size,
                                bool allow_fixed_arg,
                                bool immutable_backing) noexcept {
  if (arena == nullptr || byte_size == 0 || byte_size > 8 || !IsObjectOrFunction(env, instance) ||
      !IsObjectOrFunction(env, buffer_view)) {
    return false;
  }
  void* existing = nullptr;
  if (napi_unwrap(env, instance, &existing) == napi_ok && existing != nullptr) {
    return arena->OwnsLive(existing) && RebindScalarFastBox(env, *arena, instance, buffer_view, immutable_backing);
  }
  void* data = nullptr;
  size_t len = 0;
  if (napi_get_buffer_info(env, buffer_view, &data, &len) != napi_ok || len < byte_size || data == nullptr) {
    return false;
  }
  ScalarFastBox* const box = arena->Allocate(arena);
  box->ctype_code = ctype_code;
  box->byte_size = byte_size;
  box->allow_fixed_arg = allow_fixed_arg;
  if (immutable_backing) {
    box->fixed_data = static_cast<const uint8_t*>(data);
  } else if (napi_create_reference(env, buffer_view, 0, &box->view_ref) != napi_ok) {
    arena->Free(box);
    return false;
  }
  if (napi_wrap(env, instance, box, &ScalarFastBox::Finalize, arena.get(), nullptr) != napi_ok) {
    if (box->view_ref != nullptr) {
      napi_delete_reference(env, box->view_ref);
      box->view_ref = nullptr;
    }
    arena->Free(box);
    return false;
  }
  return true;
}

inline bool AttachPointerFastBox(napi_env env,
                                 const std::shared_ptr<ScalarBoxArena>& arena,
                                 napi_value instance,
                                 uint64_t addr,
                                 int32_t pointer_ctype_code) noexcept {
  if (arena == nullptr || !IsObjectOrFunction(env, instance)) {
    return false;
  }
  void* existing = nullptr;
  if (napi_unwrap(env, instance, &existing) == napi_ok && existing != nullptr) {
    if (!arena->OwnsLive(existing)) {
      return false;
    }
    auto* const box = static_cast<ScalarFastBox*>(existing);
    if (box->view_ref != nullptr) {
      napi_delete_reference(env, box->view_ref);
      box->view_ref = nullptr;
    }
    box->ctype_code = pointer_ctype_code;
    box->byte_size = static_cast<uint8_t>(sizeof(uintptr_t));
    box->allow_fixed_arg = true;
    box->is_pointer_box = true;
    box->invalidated = false;
    box->inline_word = addr;
    box->fixed_data = reinterpret_cast<const uint8_t*>(&box->inline_word);
    return true;
  }
  ScalarFastBox* const box = arena->Allocate(arena);
  box->ctype_code = pointer_ctype_code;
  box->byte_size = static_cast<uint8_t>(sizeof(uintptr_t));
  box->allow_fixed_arg = true;
  box->is_pointer_box = true;
  box->invalidated = false;
  box->inline_word = addr;
  box->fixed_data = reinterpret_cast<const uint8_t*>(&box->inline_word);
  if (napi_wrap(env, instance, box, &ScalarFastBox::Finalize, arena.get(), nullptr) != napi_ok) {
    arena->Free(box);
    return false;
  }
  return true;
}

inline bool InvalidatePointerFastBox(napi_env env, const ScalarBoxArena& arena, napi_value instance) noexcept {
  if (!IsObjectOrFunction(env, instance)) {
    return false;
  }
  void* raw = nullptr;
  if (napi_unwrap(env, instance, &raw) != napi_ok || raw == nullptr || !arena.OwnsLive(raw)) {
    return false;
  }
  auto* const box = static_cast<ScalarFastBox*>(raw);
  if (!box->is_pointer_box) {
    return false;
  }
  box->invalidated = true;
  return true;
}

[[nodiscard]] CTYPES_ALWAYS_INLINE bool TryUnwrapPointerFastBoxKnownObject(napi_env env,
                                                                           const ScalarBoxArena* arena,
                                                                           napi_value val,
                                                                           uintptr_t& out_addr,
                                                                           bool& out_invalidated) noexcept {
  out_invalidated = false;
  if (arena == nullptr) [[unlikely]] {
    return false;
  }
  void* raw = nullptr;
  if (napi_unwrap(env, val, &raw) != napi_ok || raw == nullptr || !arena->OwnsLive(raw)) {
    return false;
  }
  const auto* const box = static_cast<const ScalarFastBox*>(raw);
  if (!box->is_pointer_box) {
    return false;
  }
  if (box->invalidated) [[unlikely]] {
    out_invalidated = true;
    return false;
  }
  out_addr = static_cast<uintptr_t>(box->inline_word);
  return true;
}

[[nodiscard]] CTYPES_ALWAYS_INLINE bool TryUnwrapPointerFastBox(napi_env env,
                                                                const ScalarBoxArena* arena,
                                                                napi_value val,
                                                                uintptr_t& out_addr,
                                                                bool& out_invalidated) noexcept {
  out_invalidated = false;
  if (arena == nullptr || !IsObjectOrFunction(env, val)) {
    return false;
  }
  return TryUnwrapPointerFastBoxKnownObject(env, arena, val, out_addr, out_invalidated);
}

[[nodiscard]] CTYPES_ALWAYS_INLINE bool TryUnwrapPointerFastBox(napi_env env,
                                                                const ScalarBoxArena& arena,
                                                                napi_value val,
                                                                uintptr_t& out_addr,
                                                                bool& out_invalidated) noexcept {
  return TryUnwrapPointerFastBox(env, &arena, val, out_addr, out_invalidated);
}

[[nodiscard]] CTYPES_ALWAYS_INLINE bool TryUnwrapScalarFastBox(napi_env env,
                                                               const ScalarBoxArena* arena,
                                                               napi_value val,
                                                               int32_t& out_ctype,
                                                               const uint8_t*& out_bytes,
                                                               bool* out_allow_fixed = nullptr) noexcept {
  if (arena == nullptr || !IsObjectOrFunction(env, val)) {
    return false;
  }
  void* raw = nullptr;
  if (napi_unwrap(env, val, &raw) != napi_ok || raw == nullptr || !arena->OwnsLive(raw)) {
    return false;
  }
  const auto* const box = static_cast<const ScalarFastBox*>(raw);
  if (box->invalidated) [[unlikely]] {
    return false;
  }
  if (box->fixed_data != nullptr) {
    out_ctype = box->ctype_code;
    out_bytes = box->fixed_data;
    if (out_allow_fixed != nullptr) {
      *out_allow_fixed = box->allow_fixed_arg;
    }
    return true;
  }
  if (box->view_ref == nullptr) [[unlikely]] {
    return false;
  }
  napi_value view = nullptr;
  if (napi_get_reference_value(env, box->view_ref, &view) != napi_ok || view == nullptr) [[unlikely]] {
    return false;
  }
  void* data = nullptr;
  size_t len = 0;
  if (napi_get_buffer_info(env, view, &data, &len) != napi_ok || len < box->byte_size || data == nullptr) [[unlikely]] {
    return false;
  }
  out_ctype = box->ctype_code;
  out_bytes = static_cast<const uint8_t*>(data);
  if (out_allow_fixed != nullptr) {
    *out_allow_fixed = box->allow_fixed_arg;
  }
  return true;
}

[[nodiscard]] CTYPES_ALWAYS_INLINE bool TryUnwrapScalarFastBox(napi_env env,
                                                               const ScalarBoxArena& arena,
                                                               napi_value val,
                                                               int32_t& out_ctype,
                                                               const uint8_t*& out_bytes,
                                                               bool* out_allow_fixed = nullptr) noexcept {
  return TryUnwrapScalarFastBox(env, &arena, val, out_ctype, out_bytes, out_allow_fixed);
}

}  // namespace ctypes::napi_fast
