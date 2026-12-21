#include "addon.h"

#include <aotffi/aotffi.h>

#ifdef _MSC_VER
#include <delayimp.h>
#endif

#include "call/executor.h"
#include "call/function.h"
#include "callback/callback.h"
#include "library.h"
#include "runtime/foreign_fault.h"
#include "types/array.h"
#include "types/struct.h"
#include "types/types.h"
#include "version.h"

namespace ctypes {
// Helper per creare l'oggetto Version (dichiarato prima dell'uso)
Napi::Object CreateVersionObject(Napi::Env env) {
  Napi::Object version = Napi::Object::New(env);
  version.Set("major", Napi::Number::New(env, CTYPES_MAJOR_VERSION));
  version.Set("minor", Napi::Number::New(env, CTYPES_MINOR_VERSION));
  version.Set("patch", Napi::Number::New(env, CTYPES_PATCH_VERSION));
  version.Set("aotffi", Napi::String::New(env, aotffi::GetVersion()));
  version.Set("backend", Napi::String::New(env, "aot"));
  version.Set("toString", Napi::Function::New(env, [](const Napi::CallbackInfo& info) -> Napi::Value {
                return Napi::String::New(info.Env(), std::format("{}.{}.{}", CTYPES_MAJOR_VERSION, CTYPES_MINOR_VERSION,
                                                                 CTYPES_PATCH_VERSION));
              }));
  return version;
}

namespace {

// Electron (V8 memory cage) rifiuta i Buffer su memoria non allocata da V8.
// Si prova una volta all'avvio tramite node-addon-api invece di riconoscere il runtime dal nome.
// Ogni environment (thread principale, worker) usa un proprio byte, liberato
// dal finalizer del Buffer di prova; se il Buffer non viene creato resta qui.
bool ExternalBuffersAllowed(Napi::Env env) {
  auto probe = std::make_unique<uint8_t>(0);
  try {
    Napi::Buffer<uint8_t>::New(env, probe.get(), sizeof(uint8_t), [](Napi::Env, uint8_t* data) { delete data; });
  } catch (const Napi::Error&) {
    return false;
  }
  static_cast<void>(probe.release());
  return true;
}

}  // namespace

// Costruttore JS di una classe wrapper, tenuto dall'addon per tutta la sua vita.
template <typename WrapperType>
std::unique_ptr<Napi::FunctionReference> PersistentClass(Napi::Env env) {
  return std::make_unique<Napi::FunctionReference>(Napi::Persistent(WrapperType::GetClass(env)));
}

CTypesAddon::CTypesAddon(Napi::Env env, Napi::Object exports) {
#ifdef _MSC_VER
  // cmake-js collega node.exe in delay-load: ogni funzione Node-API è risolta
  // alla prima chiamata, e la risoluzione sovrascrive GetLastError() (126). Una
  // funzione usata per la prima volta dopo una chiamata C (napi_create_int32
  // per il risultato) cambierebbe così il valore che il codice legge con
  // GetLastError(). Risolve subito tutte le importazioni (il nome è confrontato
  // senza ignorare le maiuscole: il linker lo registra come "node.exe").
  if (FAILED(__HrLoadAllImportsForDll("node.exe"))) {
    static_cast<void>(__HrLoadAllImportsForDll("NODE.EXE"));
  }
#endif
  Napi::Object owners = env.Global().Get("WeakMap").As<Napi::Function>().New({});
  errcheck_owners = Napi::Persistent(owners);
  errcheck_owner_set = Napi::Persistent(owners.Get("set").As<Napi::Function>());
  errcheck_owner_delete = Napi::Persistent(owners.Get("delete").As<Napi::Function>());
  key_buffer = Napi::Persistent(napi_fast::PropertyKeyLatin1(env, "_buffer"));
  {
    const Napi::Object global = env.Global();
    const Napi::Value at = global.Get("Uint8Array").As<Napi::Function>().Get("prototype").As<Napi::Object>().Get("at");
    if (at.IsFunction()) {
      typed_array_at = Napi::Persistent(at.As<Napi::Function>());
    }
    const Napi::Value descriptor =
      global.Get("Object")
        .As<Napi::Object>()
        .Get("getOwnPropertyDescriptor")
        .As<Napi::Function>()
        .Call({global.Get("DataView").As<Napi::Function>().Get("prototype"), Napi::String::New(env, "byteLength")});
    if (descriptor.IsObject()) {
      if (const Napi::Value getter = descriptor.As<Napi::Object>().Get("get"); getter.IsFunction()) {
        data_view_byte_length = Napi::Persistent(getter.As<Napi::Function>());
      }
    }
    // Assenti (es. --enable-sharedarraybuffer-per-context): NewResultBuffer usa un Buffer normale.
    const Napi::Value shared = global.Get("SharedArrayBuffer");
    const Napi::Value buffer = global.Get("Buffer");
    if (shared.IsFunction() && buffer.IsFunction()) {
      if (const Napi::Value from = buffer.As<Napi::Object>().Get("from"); from.IsFunction()) {
        shared_array_buffer_ctor = Napi::Persistent(shared.As<Napi::Function>());
        buffer_from = Napi::Persistent(from.As<Napi::Function>());
        buffer_ctor = Napi::Persistent(buffer.As<Napi::Function>());
      }
    }
  }
  if (const napi_node_version* node = Napi::VersionManagement::GetNodeVersion(env)) {
    napi_fast::buffer_info_checks_type = node->major > 20 || (node->major == 20 && node->minor >= 12);
  }

  // Inizializza tutti i constructor come membri di istanza
  LibraryConstructor = PersistentClass<Library>(env);
  FFIFunctionConstructor = PersistentClass<FFIFunction>(env);
  CallbackConstructor = PersistentClass<Callback>(env);
  ThreadSafeCallbackConstructor = PersistentClass<ThreadSafeCallback>(env);
  StructTypeConstructor = PersistentClass<StructType>(env);
  ArrayTypeConstructor = PersistentClass<ArrayType>(env);
  ExecutorConstructor = PersistentClass<Executor>(env);

  // process.exit() nel thread principale ferma e attende i worker prima di
  // qualunque cleanup hook di questo environment: il thread di un Executor del
  // worker fermo in un threadSafeCallback di questo environment non tornerebbe
  // mai, e l'uscita si bloccherebbe. L'evento 'exit' precede quell'attesa: da lì
  // i callback thread-safe di questo environment restituiscono subito zero.
  try {
    const Napi::Value process = env.Global().Get("process");
    const Napi::Value on = process.IsObject() ? process.As<Napi::Object>().Get("on") : env.Undefined();
    if (on.IsFunction()) {
      const Napi::Function listener = Napi::Function::New(
        env,
        [](const Napi::CallbackInfo& info) {
          if (auto* addon = info.Env().GetInstanceData<CTypesAddon>()) {
            addon->NotifyEnvClosing();
          }
        },
        "notifyEnvClosing");
      on.As<Napi::Function>().Call(process, {Napi::String::New(env, "exit"), listener});
    }
  } catch (const Napi::Error&) {
    // Senza `process` (o con un process.on che fallisce) l'uscita resta senza questa protezione.
  }

  // Definisci l'addon con tutte le esportazioni
  DefineAddon(
    exports,
    {
      // Version info (semplice oggetto, non classe)
      InstanceValue("Version", CreateVersionObject(env), napi_enumerable),
      InstanceValue("maxCallbacks", Napi::Number::New(env, static_cast<double>(aotffi::kMaxCallbacks)),
                    napi_enumerable),

      // Classi wrapper
      InstanceValue("Library", LibraryConstructor->Value(), napi_enumerable),
      InstanceValue("FFIFunction", FFIFunctionConstructor->Value(), napi_enumerable),
      InstanceValue("Callback", CallbackConstructor->Value(), napi_enumerable),
      InstanceValue("ThreadSafeCallback", ThreadSafeCallbackConstructor->Value(), napi_enumerable),
      InstanceValue("StructType", StructTypeConstructor->Value(), napi_enumerable),
      InstanceValue("ArrayType", ArrayTypeConstructor->Value(), napi_enumerable),
      InstanceValue("Executor", ExecutorConstructor->Value(), napi_enumerable),

      // Funzioni helper
      InstanceMethod("load", &CTypesAddon::LoadLibrary),
      InstanceMethod("alloc", &CTypesAddon::Alloc),
      InstanceMethod("readValue", &CTypesAddon::ReadValue),
      InstanceMethod("writeValue", &CTypesAddon::WriteValue),
      InstanceMethod("sizeof", &CTypesAddon::SizeOf),
      InstanceMethod("alignof", &CTypesAddon::AlignOf),
      InstanceMethod("cstring", &CTypesAddon::CreateCString),
      InstanceMethod("readCString", &CTypesAddon::ReadCString),
      InstanceMethod("readWString", &CTypesAddon::ReadWString),
      InstanceMethod("ptrToBuffer", &CTypesAddon::PtrToBuffer),
      InstanceMethod("addressOf", &CTypesAddon::AddressOf),
      InstanceMethod("memmove", &CTypesAddon::Memmove),
      InstanceMethod("memset", &CTypesAddon::Memset),
      InstanceMethod("readMemory", &CTypesAddon::ReadMemory),
      InstanceMethod("writeMemory", &CTypesAddon::WriteMemory),
      InstanceMethod("dyldSharedCacheContains", &CTypesAddon::DyldSharedCacheContains),
      // Slot di modulo last-error / errno (parity Python ctypes)
      InstanceMethod("getCapturedLastError", &CTypesAddon::GetCapturedLastError),
      InstanceMethod("setCapturedLastError", &CTypesAddon::SetCapturedLastError),
      InstanceMethod("getCapturedErrno", &CTypesAddon::GetCapturedErrno),
      InstanceMethod("setCapturedErrno", &CTypesAddon::SetCapturedErrno),
      InstanceMethod("setArgumentError", &CTypesAddon::SetArgumentError),
      InstanceMethod("setNumericRecordFactory", &CTypesAddon::SetNumericRecordFactory),
      InstanceMethod("setAggregateOwnershipHooks", &CTypesAddon::SetAggregateOwnershipHooks),
      InstanceMethod("setEntryExtrasConverter", &CTypesAddon::SetEntryExtrasConverter),
      InstanceMethod("checkArgument", &CTypesAddon::CheckArgument),
      InstanceMethod("getCallbackPoolStats", &CTypesAddon::GetCallbackPoolStats),

      // CType enum - single source of truth per i tipi
      InstanceValue("CType", CreateCType(env), napi_enumerable),

      // Costanti
      InstanceValue("POINTER_SIZE", Napi::Number::New(env, sizeof(void*)), napi_enumerable),
      InstanceValue("WCHAR_SIZE", Napi::Number::New(env, sizeof(wchar_t)), napi_enumerable),
      InstanceValue("NULL", env.Null(), napi_enumerable),
      InstanceValue("externalBuffersAllowed", Napi::Boolean::New(env, ExternalBuffersAllowed(env)), napi_enumerable),
#ifdef _WIN32
      InstanceValue("RTLD_GLOBAL", Napi::Number::New(env, 0), napi_enumerable),
      InstanceValue("RTLD_LOCAL", Napi::Number::New(env, 0), napi_enumerable),
#else
      InstanceValue("RTLD_GLOBAL", Napi::Number::New(env, RTLD_GLOBAL), napi_enumerable),
      InstanceValue("RTLD_LOCAL", Napi::Number::New(env, RTLD_LOCAL), napi_enumerable),
#endif
    });
}

CTypesAddon::~CTypesAddon() {}

namespace {

// Offset o dimensione in byte: un number finito, intero, non negativo e
// rappresentabile esattamente (al più 2^53 - 1), entro size_t. std::nullopt
// per NaN, infiniti, frazionari, negativi o fuori range (nessun troncamento).
[[nodiscard]] std::optional<size_t> ByteCount(const Napi::Value& value) {
  const double number = value.As<Napi::Number>().DoubleValue();
  if (!(number >= 0) || number != std::trunc(number) || number > 9007199254740991.0 ||
      number > static_cast<double>(SIZE_MAX)) {
    return std::nullopt;
  }
  return static_cast<size_t>(number);
}

// Offset opzionale di readValue / writeValue (argomento non number: 0).
[[nodiscard]] size_t ValueOffset(const Napi::CallbackInfo& info, size_t index) {
  if (info.Length() <= index || !info[index].IsNumber()) {
    return 0;
  }
  const std::optional<size_t> offset = ByteCount(info[index]);
  if (!offset) {
    throw Napi::RangeError::New(info.Env(), "Offset must be a non-negative integer");
  }
  return *offset;
}

// `size` byte da `offset` stanno in un Buffer di `buffer_size` byte (senza
// overflow di offset + size).
[[nodiscard]] constexpr bool FitsInBuffer(size_t offset, size_t size, size_t buffer_size) noexcept {
  return offset <= buffer_size && size <= buffer_size - offset;
}

// Puntatore di readValue / writeValue: Buffer, BigInt (senza perdita di
// precisione) o number. Gli altri valori lanciano TypeError.
[[nodiscard]] void* ValuePointer(Napi::Env env,
                                 const Napi::Value& value,
                                 std::optional<size_t>* out_buffer_size = nullptr) {
  uint8_t* data = nullptr;
  size_t length = 0;
  if (napi_fast::TryBufferBytes(value, data, length)) {
    if (length == 0) {
      ThrowIfUnusableEmptyMemory(value);
    }
    if (out_buffer_size != nullptr) {
      *out_buffer_size = length;
    }
    return data;
  }
  if (value.IsBigInt()) {
    bool lossless;
    const uint64_t addr = value.As<Napi::BigInt>().Uint64Value(&lossless);
    if (!lossless) {
      throw Napi::TypeError::New(env, "BigInt conversion to pointer lost precision");
    }
    return reinterpret_cast<void*>(addr);
  }
  if (value.IsNumber()) {
    return reinterpret_cast<void*>(static_cast<uintptr_t>(value.ToNumber().Int64Value()));
  }
  throw Napi::TypeError::New(env, "Invalid pointer type");
}

}  // namespace

// ========== Funzioni helper ==========

Napi::Value CTypesAddon::LoadLibrary(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (!LibraryConstructor) {
    Napi::Error::New(env, "Addon not properly initialized").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  return LibraryConstructor->New({info[0]});
}

// macOS 11+: librerie e framework di sistema esistono solo nella shared cache
// di dyld, non su disco (Python ctypes.macholib.dyld usa la stessa funzione).
Napi::Value CTypesAddon::DyldSharedCacheContains(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
#ifdef __APPLE__
  if (info.Length() > 0 && info[0].IsString()) {
    if (__builtin_available(macOS 11.0, *)) {
      const std::string path = info[0].As<Napi::String>().Utf8Value();
      return Napi::Boolean::New(env, _dyld_shared_cache_contains_path(path.c_str()));
    }
  }
#endif
  return Napi::Boolean::New(env, false);
}

Napi::Value CTypesAddon::Alloc(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 1 || !info[0].IsNumber()) {
    Napi::TypeError::New(env, "Size (number) expected").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  const std::optional<size_t> size = ByteCount(info[0]);

  // Intero positivo entro limiti ragionevoli.
  if (!size || *size == 0 || *size > SIZE_MAX / 2) {
    Napi::RangeError::New(env, "Invalid buffer size: must be a positive integer within reasonable limits")
      .ThrowAsJavaScriptException();
    return env.Undefined();
  }

  return Napi::Buffer<uint8_t>::New(env, *size);
}

Napi::Value CTypesAddon::ReadValue(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 2) {
    Napi::TypeError::New(env, "Pointer and type required").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  std::optional<size_t> buffer_size;
  void* const ptr = ValuePointer(env, info[0], &buffer_size);

  // Tipo: solo numeri (valori dell'enum CType)
  if (!info[1].IsNumber()) {
    Napi::TypeError::New(env, "Type must be a CType enum value (number)").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  const CType ctype = CTypeFromJS(info[1]);

  // Offset (intero non negativo)
  const size_t offset = ValueOffset(info, 2);

  if (!ptr) {
    return env.Null();
  }

  // Lettura entro i limiti del Buffer (offset + dimensione senza overflow).
  if (buffer_size) {
    size_t type_size = CTypeSize(ctype);
    if (!FitsInBuffer(offset, type_size, *buffer_size)) {
      Napi::RangeError::New(env, "Read would exceed buffer bounds").ThrowAsJavaScriptException();
      return env.Undefined();
    }
  }

  void* read_ptr = static_cast<uint8_t*>(ptr) + offset;
  return CToJS(env, read_ptr, ctype);
}

Napi::Value CTypesAddon::WriteValue(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 3) {
    Napi::TypeError::New(env, "Pointer, type and value required").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  std::optional<size_t> buffer_size;
  void* const ptr = ValuePointer(env, info[0], &buffer_size);

  // Tipo: solo numeri (valori dell'enum CType)
  if (!info[1].IsNumber()) {
    Napi::TypeError::New(env, "Type must be a CType enum value (number)").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  const CType ctype = CTypeFromJS(info[1]);

  // Offset (intero non negativo)
  const size_t offset = ValueOffset(info, 3);

  if (!ptr) {
    Napi::Error::New(env, "Cannot write to null pointer").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  size_t type_size = CTypeSize(ctype);

  // Scrittura entro i limiti del Buffer (offset + dimensione senza overflow).
  if (buffer_size && !FitsInBuffer(offset, type_size, *buffer_size)) {
    Napi::RangeError::New(env, "Write would exceed buffer bounds").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  const std::span<uint8_t> target(static_cast<uint8_t*>(ptr) + offset, type_size);

  int written = JSToC(info[2], ctype, target);
  if (written < 0) {
    Napi::Error::New(env, "Failed to write value").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  return Napi::Number::New(env, written);
}

Napi::Value CTypesAddon::SizeOf(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 1 || !info[0].IsNumber()) {
    Napi::TypeError::New(env, "CType enum value (number) required").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  const CType ctype = CTypeFromJS(info[0]);

  return Napi::Number::New(env, static_cast<double>(CTypeSize(ctype)));
}

// Allineamento C di un tipo primitivo (alignof): differisce da min(sizeof,
// sizeof(void*)) solo per long double sulle piattaforme a 64 bit dove è a 16 byte.
Napi::Value CTypesAddon::AlignOf(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsNumber()) {
    throw Napi::TypeError::New(env, "CType enum value (number) required");
  }
  return Napi::Number::New(env, static_cast<double>(CTypeAlignment(CTypeFromJS(info[0]))));
}

Napi::Value CTypesAddon::CreateCString(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 1 || !info[0].IsString()) {
    Napi::TypeError::New(env, "String expected").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  std::string str = info[0].As<Napi::String>().Utf8Value();

  auto buffer = Napi::Buffer<char>::New(env, str.length() + 1);
  memcpy(buffer.Data(), str.c_str(), str.length() + 1);

  return buffer;
}

namespace {

// Memoria di partenza di string_at / wstring_at: Buffer (con il suo limite in
// byte), BigInt o Number. nullptr per NULL o tipi non supportati.
// Sorgente di string_at / wstring_at: Buffer (letto entro la sua lunghezza) o
// indirizzo. Il layer JS risolve istanze, array e puntatori; null/undefined
// danno NULL, qualsiasi altro valore lancia (ritorna false).
[[nodiscard]] bool StringSource(const Napi::Value& value, const uint8_t*& ptr, size_t& limit_bytes) {
  ptr = nullptr;
  limit_bytes = SIZE_MAX;
  uint8_t* data = nullptr;
  size_t length = 0;
  if (napi_fast::TryBufferBytes(value, data, length)) {
    limit_bytes = length;
    if (limit_bytes == 0) {
      ThrowIfUnusableEmptyMemory(value);
    }
    ptr = data;
    return true;
  }
  if (value.IsBigInt()) {
    bool lossless;
    ptr = reinterpret_cast<const uint8_t*>(value.As<Napi::BigInt>().Uint64Value(&lossless));
    return true;
  }
  if (value.IsNumber()) {
    ptr = reinterpret_cast<const uint8_t*>(static_cast<uintptr_t>(value.As<Napi::Number>().Int64Value()));
    return true;
  }
  if (value.IsNull() || value.IsUndefined()) {
    return true;
  }
  Napi::TypeError::New(value.Env(), "Expected a Buffer, an address or null").ThrowAsJavaScriptException();
  return false;
}

// Python string_at / wstring_at: con `size` si leggono esattamente `size`
// unità (NUL interni compresi), altrimenti fino al NUL. Ritorna false se ha
// lanciato un'eccezione JS.
[[nodiscard]] bool StringLength(const Napi::CallbackInfo& info,
                                size_t unit,
                                size_t limit_bytes,
                                std::optional<size_t>& size) {
  if (info.Length() > 1 && info[1].IsNumber()) {
    const std::optional<size_t> count = ByteCount(info[1]);
    if (!count || *count > (SIZE_MAX / 2) / unit) {
      Napi::RangeError::New(info.Env(), "Invalid size: must be a non-negative integer").ThrowAsJavaScriptException();
      return false;
    }
    size = *count;
    if (limit_bytes != SIZE_MAX && *size * unit > limit_bytes) {
      Napi::RangeError::New(info.Env(), "size exceeds the buffer length").ThrowAsJavaScriptException();
      return false;
    }
  }
  return true;
}

// Lunghezza massima di una stringa JS: v8::String::kMaxLength (in Node
// buffer.constants.MAX_STRING_LENGTH) senza compressione dei puntatori. Con la
// compressione (Electron) il limite è minore: oltre, la creazione della
// stringa fallisce con un errore JS.
inline constexpr size_t kMaxStringLength = sizeof(void*) == 4 ? (size_t{1} << 28) - 16 : (size_t{1} << 29) - 24;

// Copia protetta (foreign_fault.h) di `count` unità T da `source`, anche non
// allineato, in una destinazione allocata prima della copia (sullo stack per i
// testi brevi); `make` crea il valore JS dalla copia. Per un testo lungo si
// legge prima la sua prima unità, senza allocare: come nella copia di CPython,
// un indirizzo non valido è subito l'errore di accesso. Oltre `max_count`
// unità il risultato non può essere una stringa JS: RangeError invece di
// allocare. Un'allocazione fallita (std::bad_alloc) diventa un errore JS
// (NODE_ADDON_API_CPP_EXCEPTIONS_ALL), non la fine del processo.
template <typename T, typename Make>
[[nodiscard]] Napi::Value CopyGuarded(Napi::Env env, const void* source, size_t count, size_t max_count, Make&& make) {
  std::array<T, 256 / sizeof(T)> small;
  std::unique_ptr<T[]> large;
  ForeignFault fault;
  if (count > small.size()) {
    InvokeForeign(fault, [source] {
      const auto* first = static_cast<const volatile uint8_t*>(source);
      for (size_t i = 0; i < sizeof(T); i++) {
        [[maybe_unused]] const uint8_t byte = first[i];
      }
    });
    ThrowIfForeignFault(env, fault);
    if (count > max_count) {
      throw Napi::RangeError::New(
        env, std::format("Invalid string length: {} units exceed the maximum JS string length", count));
    }
    large = std::make_unique_for_overwrite<T[]>(count);
  }
  T* const data = large ? large.get() : small.data();
  InvokeForeign(fault, [data, source, count] { std::memcpy(data, source, count * sizeof(T)); });
  ThrowIfForeignFault(env, fault);
  return make(data, count);
}

}  // namespace

Napi::Value CTypesAddon::ReadCString(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 1) {
    Napi::TypeError::New(env, "Pointer required").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  const uint8_t* source;
  size_t limit_bytes;
  if (!StringSource(info[0], source, limit_bytes)) {
    return env.Undefined();
  }
  if (!source) {
    return env.Null();
  }
  const char* ptr = reinterpret_cast<const char*>(source);

  std::optional<size_t> size;
  if (!StringLength(info, 1, limit_bytes, size)) {
    return env.Undefined();
  }

  // Le letture sono protette come la chiamata FFI di CPython (_string_at): su
  // Windows un access violation è l'errore JS, non la fine del processo.
  ForeignFault fault;
  size_t len = 0;
  if (size) {
    len = *size;
  } else {
    // Fino al NUL (senza limite, come Python), entro la lunghezza del Buffer.
    InvokeForeign(fault, [ptr, limit_bytes, &len] {
      if (limit_bytes == SIZE_MAX) {
        len = std::strlen(ptr);
      } else {
        const void* nul = std::memchr(ptr, '\0', limit_bytes);
        len = nul ? static_cast<size_t>(static_cast<const char*>(nul) - ptr) : limit_bytes;
      }
    });
    ThrowIfForeignFault(env, fault);
  }

  // info[2] true: i byte come testo Latin-1 (un'unità di codice per byte, i
  // bytes di Python) per string_at, invece del testo UTF-8 (al più 3 byte per
  // unità UTF-16).
  if (info.Length() > 2 && info[2].IsBoolean() && info[2].As<Napi::Boolean>().Value()) {
    return CopyGuarded<char>(env, ptr, len, kMaxStringLength,
                             [env](const char* data, size_t n) { return napi_fast::Latin1String(env, data, n); });
  }
  return CopyGuarded<char>(env, ptr, len, 3 * kMaxStringLength, [env](const char* data, size_t n) -> Napi::Value {
    return Napi::String::New(env, data, n);
  });
}

Napi::Value CTypesAddon::ReadWString(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 1) {
    Napi::TypeError::New(env, "Pointer required").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  const uint8_t* ptr;
  size_t limit_bytes;
  if (!StringSource(info[0], ptr, limit_bytes)) {
    return env.Undefined();
  }
  if (!ptr) {
    return env.Null();
  }

  std::optional<size_t> size;
  if (!StringLength(info, sizeof(wchar_t), limit_bytes, size)) {
    return env.Undefined();
  }

  // Ricerca del NUL e copia protette come in ReadCString (_wstring_at di
  // CPython è una chiamata FFI).
  ForeignFault fault;
  size_t len = 0;
  if (size) {
    len = *size;
  } else {
    const size_t max_len = limit_bytes == SIZE_MAX ? SIZE_MAX : limit_bytes / sizeof(wchar_t);
    // Lettura per memcpy: l'indirizzo può non essere allineato a wchar_t.
    InvokeForeign(fault, [ptr, max_len, &len] {
      while (len < max_len && LoadAs<wchar_t>(ptr + len * sizeof(wchar_t)) != L'\0') {
        len++;
      }
    });
    ThrowIfForeignFault(env, fault);
  }

  // Copia allineata, protetta come la ricerca del NUL. Ogni wchar_t è almeno
  // un'unità UTF-16.
  return CopyGuarded<wchar_t>(env, ptr, len, kMaxStringLength, [env](const wchar_t* data, size_t n) -> Napi::Value {
    return WideToJS(env, std::wstring_view(data, n));
  });
}

// Memoria di un argomento di memmove / memset (`function`): Buffer, TypedArray,
// DataView o ArrayBuffer (con controllo dei limiti) oppure un indirizzo
// BigInt/number non nullo. Un valore di altro tipo lancia un'eccezione.
[[nodiscard]] static uint8_t* MemoryArgument(Napi::Env env,
                                             const Napi::Value& value,
                                             size_t size,
                                             const char* name,
                                             const char* function = "memmove") {
  if (const std::optional<std::span<uint8_t>> bytes = MemoryBytes(value)) {
    if (bytes->size() < size) {
      throw Napi::RangeError::New(env, std::format("{}: {} is smaller than {} bytes", function, name, size));
    }
    return bytes->data();
  }
  uintptr_t address = 0;
  if (value.IsBigInt()) {
    bool lossless;
    address = static_cast<uintptr_t>(value.As<Napi::BigInt>().Uint64Value(&lossless));
  } else if (value.IsNumber()) {
    address = static_cast<uintptr_t>(value.As<Napi::Number>().Int64Value());
  } else {
    throw Napi::TypeError::New(env, std::format("{}: {} must be a Buffer or an address", function, name));
  }
  if (address == 0) {
    throw Napi::TypeError::New(env, std::format("{}: {} is a NULL pointer", function, name));
  }
  return reinterpret_cast<uint8_t*>(address);
}

// Destinazione di memmove / memset con dimensione zero: NULL (null, 0n o 0)
// dà 0n, altra memoria il suo indirizzo, senza accedervi.
[[nodiscard]] static Napi::Value ZeroSizeDestination(Napi::Env env, const Napi::Value& value, const char* function) {
  if (value.IsNull() || (value.IsBigInt() && value.As<Napi::BigInt>().WordCount() == 0) ||
      (value.IsNumber() && value.As<Napi::Number>().DoubleValue() == 0)) {
    return Napi::BigInt::New(env, uint64_t{0});
  }
  return Napi::BigInt::New(
    env, static_cast<uint64_t>(reinterpret_cast<uintptr_t>(MemoryArgument(env, value, 0, "dst", function))));
}

Napi::Value CTypesAddon::AddressOf(const Napi::CallbackInfo& info) {
  const Napi::Env env = info.Env();
  const std::optional<std::span<uint8_t>> bytes = info.Length() < 1 ? std::nullopt : MemoryBytes(info[0]);
  if (!bytes) {
    throw Napi::TypeError::New(env, "addressOf requires a Buffer, typed view or ArrayBuffer");
  }
  return Napi::BigInt::New(env, static_cast<uint64_t>(reinterpret_cast<uintptr_t>(bytes->data())));
}

// memmove(dst, src, size): copia tra Buffer e indirizzi senza creare Buffer
// esterni, l'unico modo di leggere/scrivere memoria nativa dove sono vietati.
// La copia è protetta come la chiamata FFI di CPython (ctypes.memmove): su
// Windows un access violation è l'errore JS, non la fine del processo.
Napi::Value CTypesAddon::Memmove(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 3 || !info[2].IsNumber()) {
    Napi::TypeError::New(env, "memmove(dst, src, size) requires a numeric size").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  const std::optional<size_t> count = ByteCount(info[2]);
  if (!count) {
    throw Napi::RangeError::New(env, "memmove: size must be a non-negative safe integer");
  }
  const size_t size = *count;
  if (size == 0) {
    return ZeroSizeDestination(env, info[0], "memmove");
  }
  uint8_t* const dst = MemoryArgument(env, info[0], size, "dst");
  const uint8_t* const src = MemoryArgument(env, info[1], size, "src");
  ForeignFault fault;
  InvokeForeign(fault, [dst, src, size] { memmove(dst, src, size); });
  ThrowIfForeignFault(env, fault);
  return Napi::BigInt::New(env, static_cast<uint64_t>(reinterpret_cast<uintptr_t>(dst)));
}

// memset(dst, value, size): come memmove, riempie Buffer o indirizzi (byte
// basso di `value`), protetto come ctypes.memset di CPython.
Napi::Value CTypesAddon::Memset(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  // Con NAPI_CPP_EXCEPTIONS un valore o una dimensione non number lanciano
  // già nella conversione.
  if (info.Length() < 3) {
    throw Napi::TypeError::New(env, "memset(dst, value, size) requires a numeric value and size");
  }
  const std::optional<size_t> count = ByteCount(info[2]);
  if (!count) {
    throw Napi::RangeError::New(env, "memset: size must be a non-negative safe integer");
  }
  const size_t size = *count;
  const int value = info[1].As<Napi::Number>().Int32Value();
  // Come memmove: con dimensione zero una destinazione NULL è ammessa (0n).
  if (size == 0) {
    return ZeroSizeDestination(env, info[0], "memset");
  }
  uint8_t* const dst = MemoryArgument(env, info[0], size, "dst", "memset");
  ForeignFault fault;
  InvokeForeign(fault, [dst, value, size] { memset(dst, value, size); });
  ThrowIfForeignFault(env, fault);
  return Napi::BigInt::New(env, static_cast<uint64_t>(reinterpret_cast<uintptr_t>(dst)));
}

// readMemory / writeMemory(buf, offset, length, address): copia `length` byte
// da `address` a buf[offset] o viceversa, in una sola chiamata e senza
// subarray. È il percorso caldo delle copie di memoria nativa usate dove i
// Buffer esterni sono vietati (lib/memory/mirror.js): la lettura o la
// scrittura di un campo. Con NAPI_CPP_EXCEPTIONS un argomento del tipo
// sbagliato lancia già nella conversione, quindi niente Is*() in più.
struct MemoryRange {
  uint8_t* data = nullptr;
  uint8_t* address = nullptr;
  size_t length = 0;
};

namespace {

MemoryRange MemoryRangeArguments(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 4) {
    throw Napi::TypeError::New(env, "readMemory/writeMemory(buf, offset, length, address)");
  }
  uint8_t* data = nullptr;
  size_t byte_length = 0;
  if (!napi_fast::TypedArrayBytes(info[0], data, byte_length)) {
    return {};
  }
  const std::optional<size_t> offset = ByteCount(info[1]);
  const std::optional<size_t> length = ByteCount(info[2]);
  if (!offset || !length) {
    throw Napi::RangeError::New(env, "readMemory/writeMemory: offset and length must be non-negative integers");
  }
  if (!FitsInBuffer(*offset, *length, byte_length)) {
    throw Napi::RangeError::New(env, "readMemory/writeMemory: range outside the buffer");
  }
  uintptr_t address = 0;
  Napi::Value value = info[3];
  if (value.Type() == napi_number) {
    address = static_cast<uintptr_t>(value.As<Napi::Number>().Int64Value());
  } else {
    bool lossless;
    address = static_cast<uintptr_t>(value.As<Napi::BigInt>().Uint64Value(&lossless));
  }
  if (address == 0) {
    throw Napi::TypeError::New(env, "readMemory/writeMemory: NULL address");
  }
  return {data + *offset, reinterpret_cast<uint8_t*>(address), *length};
}

}  // namespace

Napi::Value CTypesAddon::ReadMemory(const Napi::CallbackInfo& info) {
  MemoryRange range = MemoryRangeArguments(info);
  if (range.length > 0) {
    memmove(range.data, range.address, range.length);
  }
  return info.Env().Undefined();
}

Napi::Value CTypesAddon::WriteMemory(const Napi::CallbackInfo& info) {
  MemoryRange range = MemoryRangeArguments(info);
  if (range.length > 0) {
    memmove(range.address, range.data, range.length);
  }
  return info.Env().Undefined();
}

Napi::Value CTypesAddon::PtrToBuffer(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 2) {
    Napi::TypeError::New(env, "Address and size required").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  void* ptr = nullptr;

  if (info[0].IsBigInt()) {
    bool lossless;
    uint64_t addr = info[0].As<Napi::BigInt>().Uint64Value(&lossless);
    ptr = reinterpret_cast<void*>(addr);
  } else if (info[0].IsNumber()) {
    ptr = reinterpret_cast<void*>(static_cast<uintptr_t>(info[0].ToNumber().Int64Value()));
  } else {
    Napi::TypeError::New(env, "Address must be BigInt or Number").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  if (!ptr) {
    return env.Null();
  }

  if (!info[1].IsNumber()) {
    Napi::TypeError::New(env, "Size (number) expected").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  const std::optional<size_t> size = ByteCount(info[1]);
  if (!size || *size == 0 || *size > SIZE_MAX / 2) {
    Napi::RangeError::New(env, "Invalid buffer size: must be a positive integer within reasonable limits")
      .ThrowAsJavaScriptException();
    return env.Undefined();
  }

  // ATTENZIONE: il Buffer è una vista sulla memoria esterna, che il chiamante
  // deve mantenere valida per tutta la vita del Buffer (in caso di dubbi
  // sulla proprietà conviene una copia).
  return Napi::Buffer<uint8_t>::New(env, static_cast<uint8_t*>(ptr), *size, [](Napi::Env, void*) {
    // Finalizer vuoto: la memoria appartiene al chiamante.
  });
}

// ========== last-error / errno catturati a livello di modulo ==========
// Slot privati thread-local aggiornati da FFIFunction::Call quando la library
// è aperta con use_last_error / use_errno. Parity Python ctypes: le API
// get_last_error / set_last_error / get_errno / set_errno leggono e scrivono
// SOLO questa slot, non il valore di sistema.

namespace {

// Argomento di set_last_error / set_errno: come il formato "i" di CPython, un
// int C. Fuori range è OverflowError (RangeError) con il messaggio della
// piattaforma: su Windows il long C è a 32 bit e fallisce per primo.
int32_t CIntArgument(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() != 1) {
    throw Napi::TypeError::New(env, std::format("function takes exactly 1 argument ({} given)", info.Length()));
  }
  const Napi::Value value = info[0];
  constexpr std::string_view kLongOverflow = "Python int too large to convert to C long";
  double number = 0;
  if (napi_fast::TryDouble(value, number)) {
    if (!std::isfinite(number) || number != std::trunc(number)) {
      throw Napi::TypeError::New(env, "'float' object cannot be interpreted as an integer");
    }
  } else if (value.IsBigInt()) {
    bool lossless = false;
    const int64_t wide = value.As<Napi::BigInt>().Int64Value(&lossless);
    if (!lossless) {
      throw Napi::RangeError::New(env, std::string(kLongOverflow));
    }
    number = static_cast<double>(wide);
  } else if (value.IsBoolean()) {
    number = value.As<Napi::Boolean>().Value() ? 1 : 0;
  } else {
    throw Napi::TypeError::New(env,
                               std::format("'{}' object cannot be interpreted as an integer", PythonTypeName(value)));
  }
  if (number < -2147483648.0 || number > 2147483647.0) {
#ifdef _WIN32
    throw Napi::RangeError::New(env, std::string(kLongOverflow));
#else
    if (number < -9223372036854775808.0 || number >= 9223372036854775808.0) {
      throw Napi::RangeError::New(env, std::string(kLongOverflow));
    }
    throw Napi::RangeError::New(
      env, number < 0 ? "signed integer is less than minimum" : "signed integer is greater than maximum");
#endif
  }
  return static_cast<int32_t>(number);
}

}  // namespace

Napi::Value CTypesAddon::GetCapturedLastError(const Napi::CallbackInfo& info) {
  // CPython: get_last_error() restituisce l'int C con segno (un HRESULT è negativo).
  return Napi::Number::New(info.Env(), static_cast<int32_t>(captured_last_error));
}

Napi::Value CTypesAddon::SetCapturedLastError(const Napi::CallbackInfo& info) {
  const auto prev = static_cast<int32_t>(captured_last_error);
  captured_last_error = static_cast<uint32_t>(CIntArgument(info));
  return Napi::Number::New(info.Env(), prev);
}

Napi::Value CTypesAddon::GetCapturedErrno(const Napi::CallbackInfo& info) {
  return Napi::Number::New(info.Env(), captured_errno);
}

Napi::Value CTypesAddon::SetArgumentError(const Napi::CallbackInfo& info) {
  if (info.Length() >= 1 && info[0].IsFunction()) {
    argument_error_ctor = Napi::Persistent(info[0].As<Napi::Function>());
  }
  return info.Env().Undefined();
}

Napi::Value CTypesAddon::SetNumericRecordFactory(const Napi::CallbackInfo& info) {
  if (info.Length() != 1 || !info[0].IsFunction()) {
    throw Napi::TypeError::New(info.Env(), "setNumericRecordFactory requires a function");
  }
  numeric_record_factory = Napi::Persistent(info[0].As<Napi::Function>());
  return info.Env().Undefined();
}

Napi::Value CTypesAddon::SetAggregateOwnershipHooks(const Napi::CallbackInfo& info) {
  if (info.Length() != 2 || !info[0].IsFunction() || !info[1].IsFunction()) {
    throw Napi::TypeError::New(info.Env(), "setAggregateOwnershipHooks requires a callback factory and a write hook");
  }
  aggregate_callback_factory = Napi::Persistent(info[0].As<Napi::Function>());
  record_aggregate_write = Napi::Persistent(info[1].As<Napi::Function>());
  return info.Env().Undefined();
}

// setEntryExtrasConverter(convert, scratch): vedi entry_extras_converter. Lo
// scratch è un ArrayBuffer interno di lib/index.js, mai esposto né staccato:
// il suo indirizzo resta valido finché il riferimento lo tiene vivo.
Napi::Value CTypesAddon::SetEntryExtrasConverter(const Napi::CallbackInfo& info) {
  if (entry_conversion_depth != 0) {
    throw Napi::Error::New(info.Env(), "Cannot replace an active extra argument converter");
  }
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !info[0].IsFunction() || !info[1].IsArrayBuffer() ||
      info[1].As<Napi::ArrayBuffer>().ByteLength() < kEntryExtrasScratchSize) {
    throw Napi::TypeError::New(env, "setEntryExtrasConverter(function, ArrayBuffer)");
  }
  Napi::ArrayBuffer scratch = info[1].As<Napi::ArrayBuffer>();
  entry_extras_converter = Napi::Persistent(info[0].As<Napi::Function>());
  entry_extras_scratch = Napi::Persistent(scratch);
  entry_extras_bits = static_cast<const std::byte*>(scratch.Data());
  return env.Undefined();
}

Napi::Value CTypesAddon::CheckArgument(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 3 || !info[0].IsNumber()) {
    throw Napi::TypeError::New(env, "checkArgument(index, type, value)");
  }
  return FFIFunction::CheckArgument(env, info[0].As<Napi::Number>().Uint32Value(), CTypeFromJS(info[1]), info[2]);
}

Napi::Value CTypesAddon::SetCapturedErrno(const Napi::CallbackInfo& info) {
  const int prev = captured_errno;
  captured_errno = CIntArgument(info);
  return Napi::Number::New(info.Env(), prev);
}

Napi::Value CTypesAddon::GetCallbackPoolStats(const Napi::CallbackInfo& info) {
  const Napi::Env env = info.Env();
  const aotffi::CallbackPoolStats stats = aotffi::GetCallbackPoolStats();
  Napi::Object out = Napi::Object::New(env);
  out.Set("capacity", Napi::Number::New(env, static_cast<double>(stats.capacity)));
  out.Set("active", Napi::Number::New(env, static_cast<double>(stats.active)));
  out.Set("reserved", Napi::Number::New(env, static_cast<double>(stats.reserved)));
  out.Set("retiring", Napi::Number::New(env, static_cast<double>(stats.retiring)));
  out.Set("inFlight", Napi::Number::New(env, static_cast<double>(stats.in_flight)));
  out.Set("free", Napi::Number::New(env, static_cast<double>(stats.free)));
  return out;
}

}  // namespace ctypes
