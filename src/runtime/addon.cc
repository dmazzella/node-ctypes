#include "runtime/addon.h"

#include <aotffi/aotffi.h>

#ifdef _MSC_VER
#include <delayimp.h>
#endif

#include "call/executor.h"
#include "call/function.h"
#include "callback/callback.h"
#include "runtime/library.h"
#include "runtime/napi_fast.h"
#include "types/array.h"
#include "types/struct.h"
#include "types/types.h"
#include "version.h"

namespace ctypes {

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

// Costruttore JS di una classe wrapper, tenuto dall'addon per tutta la sua vita.
template <typename WrapperType>
std::unique_ptr<Napi::FunctionReference> PersistentClass(Napi::Env env) {
  return std::make_unique<Napi::FunctionReference>(Napi::Persistent(WrapperType::GetClass(env)));
}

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
  async_resource_name = Napi::Persistent(Napi::String::New(env, "ctypes:callAsync"));
  {
    const Napi::Object global = env.Global();
    const Napi::Value at = global.Get("Uint8Array").As<Napi::Function>().Get("prototype").As<Napi::Object>().Get("at");
    if (at.IsFunction()) {
      typed_array_at = Napi::Persistent(at.As<Napi::Function>());
    }
    const Napi::Object object_ctor = global.Get("Object").As<Napi::Object>();
    object_create = Napi::Persistent(object_ctor.Get("create").As<Napi::Function>());
    object_define_properties = Napi::Persistent(object_ctor.Get("defineProperties").As<Napi::Function>());
    const Napi::Value descriptor =
      object_ctor.Get("getOwnPropertyDescriptor")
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
      InstanceValue("Version", CreateVersionObject(env), napi_enumerable),
      InstanceValue("maxCallbacks", Napi::Number::New(env, static_cast<double>(aotffi::kMaxCallbacks)),
                    napi_enumerable),

      InstanceValue("Library", LibraryConstructor->Value(), napi_enumerable),
      InstanceValue("FFIFunction", FFIFunctionConstructor->Value(), napi_enumerable),
      InstanceValue("Callback", CallbackConstructor->Value(), napi_enumerable),
      InstanceValue("ThreadSafeCallback", ThreadSafeCallbackConstructor->Value(), napi_enumerable),
      InstanceValue("StructType", StructTypeConstructor->Value(), napi_enumerable),
      InstanceValue("ArrayType", ArrayTypeConstructor->Value(), napi_enumerable),
      InstanceValue("Executor", ExecutorConstructor->Value(), napi_enumerable),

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
      InstanceMethod("getCapturedLastError", &CTypesAddon::GetCapturedLastError),
      InstanceMethod("setCapturedLastError", &CTypesAddon::SetCapturedLastError),
      InstanceMethod("getCapturedErrno", &CTypesAddon::GetCapturedErrno),
      InstanceMethod("setCapturedErrno", &CTypesAddon::SetCapturedErrno),
      InstanceMethod("setArgumentError", &CTypesAddon::SetArgumentError),
      InstanceMethod("setNumericRecordFactory", &CTypesAddon::SetNumericRecordFactory),
      InstanceMethod("setAggregateOwnershipHooks", &CTypesAddon::SetAggregateOwnershipHooks),
      InstanceMethod("setEntryExtrasConverter", &CTypesAddon::SetEntryExtrasConverter),
      InstanceMethod("setFuncPtrFallbackResolver", &CTypesAddon::SetFuncPtrFallbackResolver),
      InstanceMethod("attachScalarBox", &CTypesAddon::AttachScalarBox),
      InstanceMethod("rebindScalarBox", &CTypesAddon::RebindScalarBox),
      InstanceMethod("initNumericCall", &CTypesAddon::InitNumericCall),
      InstanceMethod("compileExtraPic", &CTypesAddon::CompileExtraPic),
      InstanceMethod("checkArgument", &CTypesAddon::CheckArgument),
      InstanceMethod("getCallbackPoolStats", &CTypesAddon::GetCallbackPoolStats),

      InstanceValue("CType", CreateCType(env), napi_enumerable),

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

CTypesAddon::~CTypesAddon() = default;

Napi::Value CTypesAddon::LoadLibrary(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (!LibraryConstructor) {
    Napi::Error::New(env, "Addon not properly initialized").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  return LibraryConstructor->New({info[0]});
}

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

Napi::Value CTypesAddon::SetCapturedErrno(const Napi::CallbackInfo& info) {
  const int prev = captured_errno;
  captured_errno = CIntArgument(info);
  return Napi::Number::New(info.Env(), prev);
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

Napi::Value CTypesAddon::SetFuncPtrFallbackResolver(const Napi::CallbackInfo& info) {
  if (info.Length() < 1 || !info[0].IsFunction()) {
    throw Napi::TypeError::New(info.Env(), "setFuncPtrFallbackResolver requires a function");
  }
  funcptr_fallback_resolver = Napi::Persistent(info[0].As<Napi::Function>());
  return info.Env().Undefined();
}

Napi::Value CTypesAddon::AttachScalarBox(const Napi::CallbackInfo& info) {
  const Napi::Env env = info.Env();
  if (info.Length() < 6 || !info[0].IsObject() || !info[1].IsObject() || !info[2].IsNumber() || !info[3].IsNumber()) {
    return Napi::Boolean::New(env, false);
  }
  const int32_t ctype_code = info[2].As<Napi::Number>().Int32Value();
  const auto byte_size = static_cast<uint8_t>(info[3].As<Napi::Number>().Uint32Value());
  const bool allow_fixed = info[4].ToBoolean().Value();
  const bool immutable = info[5].ToBoolean().Value();
  return Napi::Boolean::New(env, napi_fast::AttachScalarFastBox(env, scalar_box_arena, info[0], info[1], ctype_code,
                                                                byte_size, allow_fixed, immutable));
}

Napi::Value CTypesAddon::RebindScalarBox(const Napi::CallbackInfo& info) {
  const Napi::Env env = info.Env();
  if (info.Length() < 3 || !info[0].IsObject() || !info[1].IsObject()) {
    return Napi::Boolean::New(env, false);
  }
  const bool immutable = info[2].ToBoolean().Value();
  return Napi::Boolean::New(env, napi_fast::RebindScalarFastBox(env, *scalar_box_arena, info[0], info[1], immutable));
}

Napi::Value CTypesAddon::InitNumericCall(const Napi::CallbackInfo& info) {
  const Napi::Env env = info.Env();
  if (!FFIFunctionConstructor || info.Length() < 1 || !info[0].IsObject()) {
    return env.Undefined();
  }
  const Napi::Object target = info[0].As<Napi::Object>();
  if (!target.InstanceOf(FFIFunctionConstructor->Value())) {
    return env.Undefined();
  }
  auto* const fn = Napi::ObjectWrap<FFIFunction>::Unwrap(target);
  return fn->InitNumericCall(env);
}

Napi::Value CTypesAddon::CompileExtraPic(const Napi::CallbackInfo& info) {
  const Napi::Env env = info.Env();
  if (!FFIFunctionConstructor || info.Length() < 3 || !info[0].IsObject() || !info[1].IsArray() ||
      !info[2].IsNumber()) {
    return env.Undefined();
  }
  const Napi::Object target = info[0].As<Napi::Object>();
  if (!target.InstanceOf(FFIFunctionConstructor->Value())) {
    return env.Undefined();
  }
  auto* const fn = Napi::ObjectWrap<FFIFunction>::Unwrap(target);
  return fn->CompileExtraPic(env, info[1].As<Napi::Array>(), info[2].As<Napi::Number>().Uint32Value());
}

Napi::Value CTypesAddon::CheckArgument(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 3 || !info[0].IsNumber()) {
    throw Napi::TypeError::New(env, "checkArgument(index, type, value)");
  }
  return FFIFunction::CheckArgument(env, info[0].As<Napi::Number>().Uint32Value(), CTypeFromJS(info[1]), info[2]);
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
