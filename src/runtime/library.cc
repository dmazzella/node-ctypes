#include "runtime/library.h"

#include <cmath>
#include <cstdio>
#include <limits>

#include "call/function.h"
#include "runtime/addon.h"

namespace ctypes {

std::string GetErrorMessage(const uint32_t errorCode) {
  std::string result;

#ifdef _WIN32
  WCHAR localeName[LOCALE_NAME_MAX_LENGTH] = {0};
  LANGID langId = MAKELANGID(LANG_NEUTRAL, SUBLANG_DEFAULT);
  if (GetLocaleInfoEx(LOCALE_NAME_USER_DEFAULT, LOCALE_SNAME, localeName, LOCALE_NAME_MAX_LENGTH)) {
    LCID lcid = LocaleNameToLCID(localeName, 0);
    if (lcid != 0) {
      langId = LANGIDFROMLCID(lcid);
    }
  }

  LPWSTR msgBufW = nullptr;
  DWORD dwFlags = FORMAT_MESSAGE_ALLOCATE_BUFFER | FORMAT_MESSAGE_FROM_SYSTEM | FORMAT_MESSAGE_MAX_WIDTH_MASK;
  if (FormatMessageW(dwFlags, nullptr, static_cast<DWORD>(errorCode), langId, reinterpret_cast<LPWSTR>(&msgBufW), 0,
                     nullptr) &&
      msgBufW) {
    int utf8Length = WideCharToMultiByte(CP_UTF8, 0, msgBufW, -1, nullptr, 0, nullptr, nullptr);
    if (utf8Length > 0) {
      std::vector<char> utf8Buffer(utf8Length);
      if (WideCharToMultiByte(CP_UTF8, 0, msgBufW, -1, utf8Buffer.data(), utf8Length, nullptr, nullptr) > 0) {
        result = std::string(utf8Buffer.data());
        while (!result.empty() && (result.back() == ' ' || result.back() == '\r' || result.back() == '\n')) {
          result.pop_back();
        }
      }
    }
    LocalFree(msgBufW);
  }
#else
  result = std::format("Error 0x{:08x}", static_cast<uint32_t>(errorCode));
#endif

  return result;
}

#ifdef _WIN32
namespace {

std::wstring Utf8ToWide(std::string_view utf8) {
  if (utf8.empty()) {
    return {};
  }
  const int length = MultiByteToWideChar(CP_UTF8, 0, utf8.data(), static_cast<int>(utf8.size()), nullptr, 0);
  std::wstring wide(static_cast<size_t>(length), L'\0');
  MultiByteToWideChar(CP_UTF8, 0, utf8.data(), static_cast<int>(utf8.size()), wide.data(), length);
  return wide;
}

std::string WindowsError(std::string_view function, DWORD err) {
  return std::format("{} failed: 0x{:08x} {}", function, static_cast<uint32_t>(err),
                     GetErrorMessage(static_cast<uint32_t>(err)));
}

}  // namespace
#endif

namespace {

// Errore di un simbolo non trovato. Su POSIX la proprietà `dlerror` porta il
// testo grezzo di dlerror(), che CPython usa come messaggio (AttributeError /
// ValueError); su Windows non viene impostata.
Napi::Error SymbolNotFoundError(Napi::Env env, const std::string& name, const std::string& error) {
  Napi::Error result = Napi::Error::New(
    env, std::format("Symbol '{}' not found{}", name, error.empty() ? "" : std::format(": {}", error)));
#ifndef _WIN32
  if (!error.empty()) {
    const Napi::Value text = Napi::String::New(env, error);
    result.Set("dlerror", text);
  }
#endif
  return result;
}

}  // namespace

// Implementazioni specifiche della piattaforma
void* LoadSharedLibrary(const std::string& path, std::string& error, [[maybe_unused]] int mode) {
#ifdef _WIN32
  // Python ctypes (CDLL.__init__ + _ctypes.LoadLibrary): `mode` è winmode;
  // -1 (winmode=None) sceglie LOAD_LIBRARY_SEARCH_DEFAULT_DIRS, più la
  // directory della libreria quando il nome è un percorso (reso assoluto, come
  // richiede LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR). Il percorso di ricerca delle DLL
  // del processo non viene mai modificato.
  std::wstring name = Utf8ToWide(path);
  DWORD flags = static_cast<DWORD>(mode);
  if (mode == -1) {
    flags = LOAD_LIBRARY_SEARCH_DEFAULT_DIRS;
    if (name.find_first_of(L"/\\") != std::wstring::npos) {
      std::error_code ec;
      std::filesystem::path absolute = std::filesystem::absolute(std::filesystem::path(name), ec);
      if (!ec) {
        name = absolute.make_preferred().wstring();
      }
      flags |= LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR;
    }
  }
  HMODULE handle = LoadLibraryExW(name.c_str(), nullptr, flags);
  if (!handle) {
    error = WindowsError("LoadLibraryExW", GetLastError());
    return nullptr;
  }
  return static_cast<void*>(handle);
#else
  // Python ctypes (py_dl_open): i simboli sono sempre risolti al caricamento.
  void* handle = dlopen(path.empty() ? nullptr : path.c_str(), RTLD_NOW | mode);
  if (!handle) {
    const char* message = dlerror();
    error = message ? message : "dlopen failed";
    return nullptr;
  }
  return handle;
#endif
}

void* GetSymbolAddress(void* handle, const std::string& name, std::string& error) {
#ifdef _WIN32
  void* addr = reinterpret_cast<void*>(GetProcAddress(static_cast<HMODULE>(handle), name.c_str()));
  if (!addr) {
    error = WindowsError("GetProcAddress", GetLastError());
    return nullptr;
  }
  return addr;
#else
  dlerror();  // Azzera gli errori precedenti
  void* addr = dlsym(handle, name.c_str());
  const char* err = dlerror();
  if (err) {
    error = err;
    return nullptr;
  }
  return addr;
#endif
}

bool CloseSharedLibrary(void* handle) {
  if (!handle) {
    return true;
  }
#ifdef _WIN32
  return FreeLibrary(static_cast<HMODULE>(handle)) != 0;
#else
  return dlclose(handle) == 0;
#endif
}

namespace {

// Chiave di un'esportazione: un nome o, solo su Windows, un ordinale (number).
bool IsExportKey(const Napi::Value& key) {
#ifdef _WIN32
  if (key.IsNumber()) {
    return true;
  }
#endif
  return key.IsString();
}

// Indirizzo dell'esportazione `key` (vedi IsExportKey); `name` il suo nome.
// Un ordinale come in CPython: GetProcAddress(MAKEINTRESOURCE(n & 0xFFFF)).
// nullptr con l'eccezione JS impostata se non c'è.
void* LookupExport(Napi::Env env, void* handle, const Napi::Value& key, std::string& name) {
#ifdef _WIN32
  if (key.IsNumber()) {
    const auto ordinal = static_cast<WORD>(key.As<Napi::Number>().Uint32Value() & 0xFFFF);
    name = std::format("#{}", ordinal);
    void* addr = reinterpret_cast<void*>(GetProcAddress(static_cast<HMODULE>(handle), MAKEINTRESOURCEA(ordinal)));
    if (!addr) {
      Napi::Error error = Napi::Error::New(env, std::format("function ordinal {} not found", ordinal));
      error.Set("ordinal", Napi::Number::New(env, ordinal));
      error.ThrowAsJavaScriptException();
    }
    return addr;
  }
#endif
  name = key.As<Napi::String>().Utf8Value();
  std::string error;
  void* addr = GetSymbolAddress(handle, name, error);
  if (!addr) {
    SymbolNotFoundError(env, name, error).ThrowAsJavaScriptException();
  }
  return addr;
}

}  // namespace

LibraryHandle::~LibraryHandle() {
  if (handle_ && owned_ && close_requested_ && !CloseSharedLibrary(handle_)) {
#ifdef _WIN32
    std::fprintf(stderr, "node-ctypes: deferred FreeLibrary failed (%lu)\n",
                 static_cast<unsigned long>(::GetLastError()));
#else
    const char* error = dlerror();
    std::fprintf(stderr, "node-ctypes: deferred dlclose failed: %s\n", error ? error : "unknown error");
#endif
  }
}

bool LibraryHandle::Close(std::string& error) {
  if (handle_ && owned_ && !CloseSharedLibrary(handle_)) {
#ifdef _WIN32
    error = WindowsError("FreeLibrary", ::GetLastError());
#else
    const char* message = dlerror();
    error = message ? message : "dlclose failed";
#endif
    return false;
  }
  handle_ = nullptr;
  return true;
}

// Implementazione della classe Library
Napi::Function Library::GetClass(Napi::Env env) {
  return DefineClass(env, "Library",
                     {
                       InstanceMethod("func", &Library::GetFunction),
                       InstanceMethod("callback", &Library::GetCallback),
                       InstanceMethod("symbol", &Library::GetSymbol),
                       InstanceMethod("_symbolView", &Library::GetSymbolView),
                       InstanceMethod("close", &Library::Close),
                       InstanceAccessor("path", &Library::GetPath, nullptr),
                       InstanceAccessor("loaded", &Library::GetIsLoaded, nullptr),
                       InstanceAccessor("handle", &Library::GetHandleValue, nullptr),
                     });
}

Library::Library(const Napi::CallbackInfo& info)
  : Napi::ObjectWrap<Library>(info),
    handle_(nullptr),
    is_loaded_(false),
    handle_owner_(std::make_shared<LibraryHandle>()) {
  Napi::Env env = info.Env();
  info.This().As<Napi::Object>().TypeTag(&kTypeTag);

  if (info.Length() < 1) {
    Napi::TypeError::New(env, "Library path expected").ThrowAsJavaScriptException();
    return;
  }

  // Gestisce sia stringhe che null (per caricare l'eseguibile corrente)
  if (info[0].IsNull() || info[0].IsUndefined()) {
    path_ = "";
  } else if (info[0].IsString()) {
    path_ = info[0].As<Napi::String>().Utf8Value();
    if (path_.find('\0') != std::string::npos) {
      // CPython: ValueError (RangeError in node-ctypes), dal nome passato a
      // LoadLibrary su Windows e dalla conversione del percorso (os.fsencode) su POSIX.
#ifdef _WIN32
      Napi::RangeError::New(env, "embedded null character").ThrowAsJavaScriptException();
#else
      Napi::RangeError::New(env, "embedded null byte").ThrowAsJavaScriptException();
#endif
      return;
    }
  } else {
    Napi::TypeError::New(env, "Library path must be a string or null").ThrowAsJavaScriptException();
    return;
  }

  // Python ctypes: CDLL(name, mode, winmode=None). `mode` è il flag di dlopen
  // (RTLD_LOCAL per default), `winmode` i flag di LoadLibraryExW (-1 = None).
#ifdef _WIN32
  int mode = -1;
  constexpr size_t kModeArg = 2;
#else
  int mode = RTLD_LOCAL;
  constexpr size_t kModeArg = 1;
#endif
  if (info.Length() > kModeArg && info[kModeArg].IsNumber()) {
    mode = info[kModeArg].As<Napi::Number>().Int32Value();
  }

  // Opzione `handle` (Python ctypes: CDLL(name, handle=h)): avvolge un handle
  // nativo già aperto senza acquisirne la proprietà (close() non scarica il modulo).
  // Come in Python ogni valore esplicito è accettato, anche 0: su glibc
  // RTLD_DEFAULT è ((void*)0), la ricerca globale dei simboli. Come
  // PyLong_AsVoidPtr i valori negativi sono accettati e ridotti alla larghezza
  // di un puntatore (RTLD_NEXT è ((void*)-1)); fuori intervallo è ValueError.
  if (info.Length() > 3 && !info[3].IsNull() && !info[3].IsUndefined()) {
    constexpr int64_t kMinHandle = std::numeric_limits<intptr_t>::min();
    constexpr uint64_t kMaxHandle = std::numeric_limits<uintptr_t>::max();
    const char* const kRangeMessage = "could not convert the _handle attribute to a pointer";
    uint64_t raw_handle = 0;
    if (info[3].IsBigInt()) {
      const Napi::BigInt value = info[3].As<Napi::BigInt>();
      bool lossless = false;
      if (const int64_t signed_handle = value.Int64Value(&lossless); lossless && signed_handle < 0) {
        if (signed_handle < kMinHandle) {
          Napi::RangeError::New(env, kRangeMessage).ThrowAsJavaScriptException();
          return;
        }
        raw_handle = static_cast<uint64_t>(signed_handle);
      } else {
        raw_handle = value.Uint64Value(&lossless);
        if (!lossless || raw_handle > kMaxHandle) {
          Napi::RangeError::New(env, kRangeMessage).ThrowAsJavaScriptException();
          return;
        }
      }
    } else if (info[3].IsNumber()) {
      const double d = info[3].As<Napi::Number>().DoubleValue();
      if (!std::isfinite(d) || d != std::trunc(d) || d <= -9007199254740992.0 || d >= 9007199254740992.0) {
        Napi::RangeError::New(env, "Library handle must be a valid safe integer").ThrowAsJavaScriptException();
        return;
      }
      const auto signed_handle = static_cast<int64_t>(d);
      if (signed_handle < kMinHandle || (signed_handle >= 0 && static_cast<uint64_t>(signed_handle) > kMaxHandle)) {
        Napi::RangeError::New(env, kRangeMessage).ThrowAsJavaScriptException();
        return;
      }
      raw_handle = static_cast<uint64_t>(signed_handle);
    } else {
      Napi::TypeError::New(env, "Library handle must be a BigInt or integer").ThrowAsJavaScriptException();
      return;
    }
    handle_ = reinterpret_cast<void*>(static_cast<uintptr_t>(raw_handle));
    handle_owner_->Set(handle_, false);
    is_loaded_ = true;
    return;
  }

  std::string error;

  // Se path è vuoto, carica l'eseguibile corrente (RTLD_DEFAULT su Unix)
#ifdef _WIN32
  handle_ = path_.empty() ? static_cast<void*>(GetModuleHandleW(nullptr)) : LoadSharedLibrary(path_, error, mode);
  handle_owner_->Set(handle_, !path_.empty());
#else
  handle_ = LoadSharedLibrary(path_, error, mode);
  handle_owner_->Set(handle_, true);
#endif

  if (!handle_) {
    Napi::Error::New(env, std::format("Failed to load library{}{}", path_.empty() ? "" : std::format(" '{}'", path_),
                                      error.empty() ? "" : std::format(": {}", error)))
      .ThrowAsJavaScriptException();
    return;
  }

  is_loaded_ = true;
}

Library::~Library() = default;

Napi::Value Library::GetFunction(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (!is_loaded_) {
    Napi::Error::New(env, "Library is not loaded").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  // func(name, returnType, [argTypes], [options])
  if (info.Length() < 2) {
    Napi::TypeError::New(env, "Function name and return type required").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  if (!IsExportKey(info[0])) {
    Napi::TypeError::New(env, "Function name must be a string").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  // Trova il simbolo
  std::string name;
  void* fn_ptr = LookupExport(env, handle_, info[0], name);

  if (!fn_ptr) {
    return env.Undefined();
  }

  // Crea l'oggetto FFIFunction
  // Passiamo: fn_ptr (come External), returnType, argTypes
  std::vector<napi_value> args;
  args.push_back(Napi::External<void>::New(env, fn_ptr));
  args.push_back(Napi::String::New(env, name));

  // Tipo di ritorno
  args.push_back(info[1]);

  // Tipi degli argomenti (se presenti)
  if (info.Length() > 2) {
    args.push_back(info[2]);
  } else {
    args.push_back(Napi::Array::New(env, 0));
  }

  // Opzioni (se presenti)
  if (info.Length() > 3) {
    args.push_back(info[3]);
  }

  // Ottieni il costruttore FFIFunction dall'addon
  CTypesAddon* addon = env.GetInstanceData<CTypesAddon>();
  if (!addon || !addon->FFIFunctionConstructor) {
    Napi::Error::New(env, "FFIFunction constructor not available").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  addon->creating_ffi_library = Value();
  try {
    Napi::Object function = addon->FFIFunctionConstructor->New(args);
    addon->creating_ffi_library = nullptr;
    return function;
  } catch (...) {
    addon->creating_ffi_library = nullptr;
    throw;
  }
}

Napi::Value Library::GetSymbol(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (!is_loaded_) {
    Napi::Error::New(env, "Library is not loaded").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  if (info.Length() < 1 || !IsExportKey(info[0])) {
    Napi::TypeError::New(env, "Symbol name required").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  std::string name;
  void* sym_ptr = LookupExport(env, handle_, info[0], name);

  if (!sym_ptr) {
    return env.Undefined();
  }

  // Ritorna il puntatore come BigInt
  return Napi::BigInt::New(env, reinterpret_cast<uint64_t>(sym_ptr));
}

// Gli errcheck brevi terminano in JS dopo il ritorno nativo. Lo stato è condiviso
// dai binding della stessa libreria, senza trattenere funzioni o hook.
Napi::Object Library::ResultScope(Napi::Env env) {
  if (!result_scope_.IsEmpty()) {
    if (auto scope = result_scope_.Value(); !scope.IsEmpty()) {
      return scope;
    }
  }
  auto scope = Napi::Object::New(env);
  scope.DefineProperty(Napi::PropertyDescriptor::Value("active", Napi::Boolean::New(env, false), napi_writable));
  scope.DefineProperty(Napi::PropertyDescriptor::Value("closed", Napi::Boolean::New(env, !is_loaded_), napi_writable));
  result_scope_ = Napi::Weak(scope);
  return scope;
}

Napi::Value Library::Close(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  // Una chiamata in corso (un callback che chiude la libreria della funzione
  // che lo sta eseguendo, o un callAsync non ancora terminato) userebbe codice
  // scaricato.
  const auto scope = result_scope_.IsEmpty() ? Napi::Object{} : result_scope_.Value();
  if (active_calls_ != 0 || (!scope.IsEmpty() && scope.Get("active").ToBoolean().Value())) {
    Napi::Error::New(env, "Cannot close the library while calls to its functions are in progress")
      .ThrowAsJavaScriptException();
    return env.Undefined();
  }

  if (is_loaded_) {
    if (handle_owner_.use_count() == 1) {
      std::string error;
      if (!handle_owner_->Close(error)) {
        throw Napi::Error::New(env, error);
      }
    } else if (handle_owner_) {
      handle_owner_->RequestClose();
    }
    handle_owner_.reset();
    handle_ = nullptr;
    is_loaded_ = false;
    if (!scope.IsEmpty()) {
      scope.Set("closed", Napi::Boolean::New(env, true));
    }
  }

  return env.Undefined();
}

Napi::Value Library::GetSymbolView(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  Napi::Value address = GetSymbol(info);
  if (env.IsExceptionPending()) {
    return env.Undefined();
  }
  auto owner = std::make_unique<std::shared_ptr<LibraryHandle>>(handle_owner_);
  auto token = Napi::External<std::shared_ptr<LibraryHandle>>::New(
    env, owner.get(), [](Napi::Env, std::shared_ptr<LibraryHandle>* lease) { delete lease; });
  owner.release();
  Napi::Object view = Napi::Object::New(env);
  view.Set("address", address);
  view.Set("owner", token);
  return view;
}

Napi::Value Library::GetCallback(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  // callback(returnType, [argTypes], jsFunction)
  if (info.Length() < 3) {
    Napi::TypeError::New(env, "Callback requires returnType, argTypes, jsFunction").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  if (!info[2].IsFunction()) {
    Napi::TypeError::New(env, "Third argument must be a function").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  // Crea l'oggetto Callback - ordine: jsFunction, returnType, argTypes
  std::vector<napi_value> args;
  args.push_back(info[2]);  // jsFunction
  args.push_back(info[0]);  // returnType
  args.push_back(info[1]);  // argTypes
  if (info.Length() > 3) {
    args.push_back(Napi::String::New(env, "default"));
    args.push_back(info[3]);
  }

  // Ottieni il costruttore Callback dall'addon
  CTypesAddon* addon = env.GetInstanceData<CTypesAddon>();
  if (!addon || !addon->CallbackConstructor) {
    Napi::Error::New(env, "Callback constructor not available").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  return addon->CallbackConstructor->New(args);
}

Napi::Value Library::GetPath(const Napi::CallbackInfo& info) {
  return Napi::String::New(info.Env(), path_);
}

Napi::Value Library::GetIsLoaded(const Napi::CallbackInfo& info) {
  return Napi::Boolean::New(info.Env(), is_loaded_);
}

Napi::Value Library::GetHandleValue(const Napi::CallbackInfo& info) {
  return Napi::BigInt::New(info.Env(), static_cast<uint64_t>(reinterpret_cast<uintptr_t>(handle_)));
}

}  // namespace ctypes
