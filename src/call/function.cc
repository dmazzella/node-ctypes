#include <aotffi/format.h>

#include "call/function_marshal.h"
#include "runtime/addon.h"
#include "types/array.h"

namespace ctypes {

Napi::Error ForeignFaultError(Napi::Env env, const ForeignFault& fault) {
#ifdef _WIN32
  const char* text = nullptr;
  switch (fault.code) {
    case EXCEPTION_ACCESS_VIOLATION:
      return Napi::Error::New(
        env, std::format("exception: access violation {} 0x{:0{}X}", fault.access == 0 ? "reading" : "writing",
                         fault.address, sizeof(void*) * 2));
    case EXCEPTION_BREAKPOINT:
      text = "breakpoint encountered";
      break;
    case EXCEPTION_DATATYPE_MISALIGNMENT:
      text = "datatype misalignment";
      break;
    case EXCEPTION_SINGLE_STEP:
      text = "single step";
      break;
    case EXCEPTION_ARRAY_BOUNDS_EXCEEDED:
      text = "array bounds exceeded";
      break;
    case EXCEPTION_FLT_DENORMAL_OPERAND:
      text = "floating-point operand denormal";
      break;
    case EXCEPTION_FLT_DIVIDE_BY_ZERO:
      text = "float divide by zero";
      break;
    case EXCEPTION_FLT_INEXACT_RESULT:
      text = "float inexact";
      break;
    case EXCEPTION_FLT_INVALID_OPERATION:
      text = "float invalid operation";
      break;
    case EXCEPTION_FLT_OVERFLOW:
      text = "float overflow";
      break;
    case EXCEPTION_FLT_STACK_CHECK:
      text = "stack over/underflow";
      break;
    case EXCEPTION_STACK_OVERFLOW:
      text = "stack overflow";
      break;
    case EXCEPTION_FLT_UNDERFLOW:
      text = "float underflow";
      break;
    case EXCEPTION_INT_DIVIDE_BY_ZERO:
      text = "integer divide by zero";
      break;
    case EXCEPTION_INT_OVERFLOW:
      text = "integer overflow";
      break;
    case EXCEPTION_PRIV_INSTRUCTION:
      text = "privileged instruction";
      break;
    case EXCEPTION_NONCONTINUABLE_EXCEPTION:
      text = "nocontinuable";
      break;
    default:
      break;
  }
  if (text != nullptr) {
    return Napi::Error::New(env, std::format("exception: {}", text));
  }
  // Gli altri codici come PyErr_SetFromWindowsErr: il testo di sistema, senza
  // spazi e punti finali, o "Windows Error 0x...". errno: EINVAL, quello di
  // winerror_to_errno per i codici fuori dalla sua tabella.
  std::string message;
  LPWSTR buffer = nullptr;
  const DWORD length = FormatMessageW(
    FORMAT_MESSAGE_ALLOCATE_BUFFER | FORMAT_MESSAGE_FROM_SYSTEM | FORMAT_MESSAGE_IGNORE_INSERTS, nullptr, fault.code,
    MAKELANGID(LANG_NEUTRAL, SUBLANG_DEFAULT), reinterpret_cast<LPWSTR>(&buffer), 0, nullptr);
  if (length != 0 && buffer != nullptr) {
    std::wstring_view wide(buffer, length);
    while (!wide.empty() && (wide.back() <= L' ' || wide.back() == L'.')) {
      wide.remove_suffix(1);
    }
    const int size =
      WideCharToMultiByte(CP_UTF8, 0, wide.data(), static_cast<int>(wide.size()), nullptr, 0, nullptr, nullptr);
    message.resize(static_cast<size_t>(size));
    WideCharToMultiByte(CP_UTF8, 0, wide.data(), static_cast<int>(wide.size()), message.data(), size, nullptr, nullptr);
  }
  if (buffer != nullptr) {
    LocalFree(buffer);
  }
  if (message.empty()) {
    message = std::format("Windows Error 0x{:x}", fault.code);
  }
  const auto winerror = static_cast<int32_t>(fault.code);
  Napi::Error error = Napi::Error::New(env, std::format("[WinError {}] {}", winerror, message));
  error.Set("winerror", Napi::Number::New(env, winerror));
  error.Set("errno", Napi::Number::New(env, EINVAL));
  return error;
#else
  return Napi::Error::New(env, std::format("exception: 0x{:08X}", fault.code));
#endif
}

Napi::Function FFIFunction::GetClass(Napi::Env env) {
  return DefineClass(env, "FFIFunction",
                     {
                       InstanceMethod("call", &FFIFunction::Call),
                       InstanceMethod("callAsync", &FFIFunction::CallAsync),
                       InstanceMethod("_callAsyncResult", &FFIFunction::CallAsyncResult),
                       InstanceMethod("_callWithErrcheck", &FFIFunction::CallChecked),
                       InstanceMethod("_callAsyncWithErrcheck", &FFIFunction::CallAsyncChecked),
                       InstanceMethod("_setAsyncResultHandler", &FFIFunction::SetAsyncResultHandler),
                       InstanceMethod("callOn", &FFIFunction::CallOn),
                       InstanceMethod("_callOnWithErrcheck", &FFIFunction::CallOnChecked),
                       InstanceMethod("_makeCheckedCall", &FFIFunction::MakeCheckedCall),
                       InstanceMethod("_makeEntry", &FFIFunction::MakeEntry),
                       InstanceMethod("_setEntryDefer", &FFIFunction::SetEntryDefer),
                       InstanceMethod("_initNumericCall", &FFIFunction::InitNumericCall),
                       InstanceMethod("_cloneAtAddress", &FFIFunction::CloneAtAddress),
                       InstanceMethod("_makeFastFuncPtr", &FFIFunction::MakeFastFuncPtr),
                       InstanceMethod("_updateFastFuncPtr", &FFIFunction::UpdateFastFuncPtr),
                       InstanceMethod("_installFastAsync", &FFIFunction::InstallFastAsync),
                       InstanceMethod("_inspectPlan", &FFIFunction::InspectPlan),
                       InstanceMethod("_setStructExtras", &FFIFunction::SetStructExtras),
                       InstanceMethod("_registerStructExtras", &FFIFunction::RegisterStructExtras),
                       InstanceMethod("setErrcheck", &FFIFunction::SetErrcheck),
                       InstanceMethod("getCapturedLastError", &FFIFunction::GetLastErrorCaptured),
                       InstanceMethod("getCapturedErrno", &FFIFunction::GetErrnoCaptured),
                       InstanceAccessor("name", &FFIFunction::GetName, nullptr),
                       InstanceAccessor("address", &FFIFunction::GetAddress, nullptr),
                     });
}

Napi::Value FFIFunction::GetLastErrorCaptured(const Napi::CallbackInfo& info) {
  return Napi::Number::New(info.Env(), static_cast<double>(last_error_));
}

Napi::Value FFIFunction::GetErrnoCaptured(const Napi::CallbackInfo& info) {
  return Napi::Number::New(info.Env(), last_errno_);
}

// Diagnostica interna del piano di dispatch idoneo alla firma (fixed,
// direct_frame o general); chiamate rientranti e asincrone passano comunque da
// ExecuteCall.
Napi::Value FFIFunction::InspectPlan(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  Napi::Object out = Napi::Object::New(env);
  const std::string_view path = native_plan_.prepared ? native_plan_.plan.PathName() : std::string_view{"unprepared"};
  out.Set("path", Napi::String::New(env, path.data(), path.size()));
  out.Set("simpleCall", Napi::Boolean::New(env, simple_call_));
  out.Set("directFrame", Napi::Boolean::New(env, native_plan_.plan.signature.CanDirectFrame()));
  out.Set("hasFixedInvoker", Napi::Boolean::New(env, native_plan_.plan.fixed != nullptr));
  out.Set("hasNativeEntry", Napi::Boolean::New(env, !entry_fallback_.IsEmpty()));
  out.Set("stackSize", Napi::Number::New(env, static_cast<double>(native_plan_.plan.signature.stack_size)));
  out.Set("indirectCopyBytes",
          Napi::Number::New(env, static_cast<double>(native_plan_.plan.signature.indirect_copy_bytes)));
  out.Set("signature", native_plan_.plan.signature.prepared
                         ? Napi::String::New(env, aotffi::FormatSignature(native_plan_.plan.signature))
                         : Napi::String::New(env, ""));
  return out;
}

Napi::Value FFIFunction::CloneAtAddress(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (addon_ == nullptr || !addon_->FFIFunctionConstructor || info.Length() < 1 || !info[0].IsBigInt()) {
    throw Napi::TypeError::New(env, "_cloneAtAddress requires a BigInt address");
  }
  std::string explicit_name;
  const bool has_name = info.Length() > 1 && info[1].IsString();
  if (has_name) {
    explicit_name = info[1].As<Napi::String>().Utf8Value();
  }
  addon_->cloning_ffi_source = this;
  addon_->cloning_ffi_name = has_name ? &explicit_name : nullptr;
  addon_->cloning_ffi_has_name = has_name;
  try {
    Napi::Object cloned = addon_->FFIFunctionConstructor->New({info[0]});
    addon_->cloning_ffi_source = nullptr;
    addon_->cloning_ffi_name = nullptr;
    addon_->cloning_ffi_has_name = false;
    return cloned;
  } catch (...) {
    addon_->cloning_ffi_source = nullptr;
    addon_->cloning_ffi_name = nullptr;
    addon_->cloning_ffi_has_name = false;
    throw;
  }
}

FFIFunction::FFIFunction(const Napi::CallbackInfo& info) : Napi::ObjectWrap<FFIFunction>(info) {
  Napi::Env env = info.Env();
  addon_ = env.GetInstanceData<CTypesAddon>();

  if (addon_ != nullptr && addon_->cloning_ffi_source != nullptr && info.Length() == 1 && info[0].IsBigInt()) {
    const auto& src = *static_cast<const FFIFunction*>(std::exchange(addon_->cloning_ffi_source, nullptr));
    const std::string* const cname = std::exchange(addon_->cloning_ffi_name, nullptr);
    has_explicit_name_ = std::exchange(addon_->cloning_ffi_has_name, false);
    if (has_explicit_name_ && cname != nullptr) {
      name_ = *cname;
    }
    bool lossless = false;
    fn_ptr_ = reinterpret_cast<void*>(info[0].As<Napi::BigInt>().Uint64Value(&lossless));
    native_plan_ = src.native_plan_;
    return_type_ = src.return_type_;
    arg_types_ = src.arg_types_;
    return_struct_info_ = src.return_struct_info_;
    numeric_result_ = src.numeric_result_;
    group_first_ = src.group_first_;
    group_end_ = src.group_end_;
    fast_arg_count_ = src.fast_arg_count_;
    fast_arg_types_ = src.fast_arg_types_;
    return_array_info_ = src.return_array_info_;
    arg_struct_infos_ = src.arg_struct_infos_;
    arg_array_infos_ = src.arg_array_infos_;
    capture_last_error_ = src.capture_last_error_;
    capture_errno_ = src.capture_errno_;
    struct_as_buffer_ = src.struct_as_buffer_;
    scalar_as_buffer_ = src.scalar_as_buffer_;
    raw_call_ = src.raw_call_;
    has_string_args_ = src.has_string_args_;
    needs_large_scratch_ = src.needs_large_scratch_;
    if (arg_types_.size() > MAX_INLINE_ARGS) {
      scratch_.arg_storage.resize(arg_types_.size() * ARG_SLOT_SIZE);
      scratch_.arg_values.resize(arg_types_.size());
    }
    if (struct_as_buffer_ && return_type_ == CType::CTYPES_STRUCT && return_struct_info_) {
      const Napi::Buffer<uint8_t> result = NewResultBuffer(env, return_struct_info_->GetSize());
      struct_result_data_ = result.Data();
      struct_result_ = Napi::Persistent(result);
    }
    simple_call_ = fn_ptr_ != nullptr && src.simple_call_;
    InstallFastCall(env);
    return;
  }

  if (info.Length() < 3) {
    Napi::TypeError::New(env, "FFIFunction requires fnPtr, name, returnType, argTypes").ThrowAsJavaScriptException();
    return;
  }

  // 1. Puntatore a funzione (External da Library::GetFunction, o indirizzo BigInt)
  if (info[0].IsExternal()) {
    fn_ptr_ = info[0].As<Napi::External<void>>().Data();
  } else if (info[0].IsBigInt()) {
    bool lossless;
    uint64_t addr = info[0].As<Napi::BigInt>().Uint64Value(&lossless);
    fn_ptr_ = reinterpret_cast<void*>(addr);
  } else {
    Napi::TypeError::New(env, "First argument must be a function pointer (External or BigInt address)")
      .ThrowAsJavaScriptException();
    return;
  }

  // Come CPython un prototipo può avere un indirizzo NULL (P(), P(0),
  // cast(None, P)): l'istanza esiste, è la chiamata a fallire (vedi
  // ValidateAndResolveArgc).

  // 2. Nome (stringa, o null per un puntatore a funzione grezzo: formattato pigramente in EnsureName)
  if (info[1].IsString()) {
    name_ = info[1].As<Napi::String>().Utf8Value();
    has_explicit_name_ = true;
  } else if (!info[1].IsNull() && !info[1].IsUndefined()) {
    Napi::TypeError::New(env, "Second argument must be function name (string) or null").ThrowAsJavaScriptException();
    return;
  }

  // 3. Tipo di ritorno
  try {
    const TypeSpec spec = TypeSpecFromJS(info[2]);
    return_type_ = spec.type;
    return_struct_info_ = spec.struct_info;
    return_array_info_ = spec.array_info;
  } catch (const Napi::Error& e) {
    throw Napi::TypeError::New(env, std::format("Invalid return type: {}", e.Message()));
  }

  // 4. Tipi degli argomenti
  if (info.Length() > 3 && info[3].IsArray()) {
    const Napi::Array arr = info[3].As<Napi::Array>();
    const uint32_t count = arr.Length();
    arg_types_.reserve(count);
    arg_struct_infos_.reserve(count);
    arg_array_infos_.reserve(count);
    for (uint32_t i = 0; i < count; i++) {
      try {
        TypeSpec spec = TypeSpecFromJS(arr.Get(i));
        arg_types_.push_back(spec.type);
        arg_struct_infos_.push_back(std::move(spec.struct_info));
        arg_array_infos_.push_back(std::move(spec.array_info));
      } catch (const Napi::Error& e) {
        throw Napi::TypeError::New(env, std::format("Invalid argument type at index {}: {}", i, e.Message()));
      }
    }
  }

  // 5. Options
  if (info.Length() > 4 && info[4].IsObject()) {
    Napi::Object opts = info[4].As<Napi::Object>();
    // Sui target a 64 bit supportati tutti i nomi usano l'ABI nativa.
    if (opts.Has("abi") && !opts.Get("abi").IsString()) {
      throw Napi::TypeError::New(env, "A string was expected");
    }
    if (opts.Has("use_last_error")) {
      capture_last_error_ = opts.Get("use_last_error").ToBoolean().Value();
    }
    if (opts.Has("use_errno")) {
      capture_errno_ = opts.Get("use_errno").ToBoolean().Value();
    }
    struct_as_buffer_ = opts.Get("struct_buffer").ToBoolean().Value();
    scalar_as_buffer_ = opts.Get("scalar_buffer").ToBoolean().Value();
    raw_call_ = opts.HasOwnProperty("raw_call") && opts.Get("raw_call").ToBoolean().Value();
    if (scalar_as_buffer_ && CTypeSize(return_type_) == 0) {
      throw Napi::TypeError::New(env, "scalar_buffer requires a non-void primitive return type");
    }
    // CFUNCTYPE((name, dll)): la libreria del simbolo, come Library::GetFunction.
    Napi::Value library = opts.Get("library");
    if (!library.IsUndefined() && !library.IsNull()) {
      if (UnwrapTagged<Library>(library) == nullptr) {
        throw Napi::TypeError::New(env, "library option must be a Library");
      }
      AttachLibrary(library.As<Napi::Object>());
    }
  }

  // Pre-alloca lo scratch dell'istanza (come CPython - pool struct argument)
  if (arg_types_.size() > MAX_INLINE_ARGS) {
    scratch_.arg_storage.resize(arg_types_.size() * ARG_SLOT_SIZE);
    scratch_.arg_values.resize(arg_types_.size());
  }

  if (!PrepareCall(env)) {
    return;
  }
  if (arg_types_.size() >= 2 && arg_types_.size() <= MAX_INLINE_ARGS) {
    for (size_t i = 0; i < arg_types_.size(); ++i) {
      if (arg_types_[i] == CType::CTYPES_STRUCT) {
        group_first_ = std::min(group_first_, static_cast<uint8_t>(i));
        group_end_ = static_cast<uint8_t>(i + 1);
      }
    }
    if (group_end_ <= group_first_ + 1) {
      group_first_ = MAX_INLINE_ARGS;
    }
  }
  if (return_struct_info_ && !struct_as_buffer_ && !scalar_as_buffer_) {
    numeric_result_ = MakeNumericRecord(env, *return_struct_info_, false);
  }
  // Un puntatore NULL non ha percorsi veloci (né funzione d'ingresso): ogni
  // chiamata passa da ValidateAndResolveArgc, che la rifiuta.
  if (fn_ptr_ == nullptr) {
    simple_call_ = false;
  }

  InstallFastCall(env);
}

void FFIFunction::AttachLibrary(Napi::Object library) {
  library_ = Napi::ObjectWrap<Library>::Unwrap(library);
  library_ref_ = Napi::Persistent(library);
  if (numeric_call_ != nullptr && !numeric_call_->bind_scope.IsEmpty() && library_ != nullptr) {
    const Napi::Env env = library.Env();
    numeric_call_->bind_scope.Call({library_->ResultScope(env)});
    numeric_call_->bind_scope.Reset();
  }
}

FFIFunction::~FFIFunction() {
  // Rilascia il callback errcheck (evita un leak di memoria)
  if (!errcheck_callback_.IsEmpty()) {
    errcheck_callback_.Reset();
  }
}

bool FFIFunction::PrepareCall(Napi::Env env) {
  // Anche gli invoker fissi devono catturare un layout immutabile.
  if (return_struct_info_) {
    return_struct_info_->Finalize();
  }
  if (return_array_info_) {
    return_array_info_->Finalize();
  }
  for (size_t i = 0; i < arg_types_.size(); i++) {
    if (arg_struct_infos_[i]) {
      arg_struct_infos_[i]->Finalize();
    }
    if (arg_array_infos_[i]) {
      arg_array_infos_[i]->Finalize();
    }
  }

  if (!PrepareFFI(env)) {
    return false;
  }

  if (struct_as_buffer_ && return_type_ == CType::CTYPES_STRUCT && return_struct_info_) {
    const Napi::Buffer<uint8_t> result = NewResultBuffer(env, return_struct_info_->GetSize());
    struct_result_data_ = result.Data();
    struct_result_ = Napi::Persistent(result);
  }
  const bool simple_return = return_type_ == CType::CTYPES_STRUCT
                               ? struct_result_data_ != nullptr &&
                                   return_struct_info_->GetSize() <= kMaxSimpleStructReturn &&
                                   return_struct_info_->GetAlignment() <= kInlineReturnAlignment
                               : return_type_ != CType::CTYPES_ARRAY && return_type_ != CType::CTYPES_UNION;
  simple_call_ = arg_types_.size() <= kMaxSimpleArgs && simple_return;
  needs_large_scratch_ = native_plan_.plan.NeedsExternalScratch(&return_type_);
  has_string_args_ = false;
  fast_arg_count_ = static_cast<uint8_t>(std::min(arg_types_.size(), abi::kMaxDirectArgs));
  for (size_t i = 0; i < fast_arg_count_; ++i) {
    fast_arg_types_[i] = arg_types_[i];
  }
  // c_wchar_p dichiarato: SimpleCall converte le stringhe corte (il resto passa a Call()).
  for (size_t i = 0; i < arg_types_.size(); i++) {
    if (arg_types_[i] == CType::CTYPES_STRING || arg_types_[i] == CType::CTYPES_WSTRING) {
      has_string_args_ = true;
    }
    if (simple_call_) {
      simple_call_ = IsSimpleArgumentType(arg_types_[i]) || arg_types_[i] == CType::CTYPES_WSTRING ||
                     (arg_types_[i] == CType::CTYPES_STRUCT && i < arg_struct_infos_.size() && arg_struct_infos_[i]);
    }
  }
  return true;
}

// ============================================================================
// Call - Ottimizzato con fast paths
// ============================================================================

// ============================================================================
// Per-section helpers for Call() — vedi function.h::CallContext.
// ============================================================================

// Convalida argc e determina se la call è variadic.
// Shared tra Call() (sync) e CallAsync() (async).
bool FFIFunction::ValidateAndResolveArgc(Napi::Env env,
                                         const FunctionArguments& info,
                                         size_t& out_argc,
                                         bool& out_is_variadic) const {
  if (!native_plan_.prepared) [[unlikely]] {
    Napi::Error::New(env, "FFI call interface not prepared").ThrowAsJavaScriptException();
    return false;
  }
  const size_t info_argc = info.Length();
  const size_t expected_argc = arg_types_.size();
  if (info_argc < expected_argc) [[unlikely]] {
    // Il messaggio di CPython (_ctypes_callproc) per una funzione cdecl.
    Napi::TypeError::New(env, std::format("this function takes at least {} argument{} ({} given)", expected_argc,
                                          expected_argc == 1 ? "" : "s", info_argc))
      .ThrowAsJavaScriptException();
    return false;
  }
  // Puntatore a funzione NULL: CPython lo chiama, e su Windows la SEH lo
  // riporta come OSError (su POSIX il processo termina). Qui il fallimento è
  // lo stesso OSError, senza eseguire la chiamata.
  if (fn_ptr_ == nullptr) [[unlikely]] {
    Napi::Error::New(env, std::format("exception: access violation writing 0x{:0{}X}", 0, sizeof(void*) * 2))
      .ThrowAsJavaScriptException();
    return false;
  }
  out_argc = info_argc;
  out_is_variadic = info_argc != expected_argc;
  return true;
}

// Loop di marshalling per-argomento. Dispatch su CType con fast path
// primitivo. Ritorna false se un'eccezione JS è stata lanciata e il
// caller deve restituire env.Undefined().
CTYPES_ALWAYS_INLINE bool FFIFunction::MarshalArguments(CallContext& ctx) {
  Napi::Env env = ctx.env;
  const auto& info = ctx.info;
  const size_t argc = ctx.argc;
  const size_t expected_argc = ctx.expected_argc;
  uint8_t* const arg_storage = ctx.arg_storage;
  void** const arg_values = ctx.arg_values;
  CallScratch& scratch = *ctx.scratch;

  for (size_t i = 0; i < argc; i++) {
    uint8_t* slot = arg_storage + (i * ARG_SLOT_SIZE);
    arg_values[i] = slot;
    if (i >= expected_argc && i - expected_argc < ctx.num_marshaled_extra) {
      continue;
    }
    const Napi::Value val = i < expected_argc ? info[i] : ctx.extra_values[i - expected_argc];

    CType type = i < expected_argc ? arg_types_[i] : ctx.extra_types_ptr[i - expected_argc];

    // Fast path: primitivi.
    try {
      if (MarshalPrimitive(val, type, slot)) {
        continue;
      }
    } catch (const Napi::Error& e) {
      throw ArgumentErrorFor(env, i, e);
    }

    // Python c_void_p.from_param(str) è un c_wchar_p: la stringa JS (str)
    // passa come wchar_t*; i byte (bytes) sono un Buffer.
    if (type == CType::CTYPES_POINTER && val.Type() == napi_string) {
      type = CType::CTYPES_WSTRING;
    }

    try {
      switch (type) {
        case CType::CTYPES_POINTER: {
          void* ptr = PointerArg(val, val.Type(), type);
          memcpy(slot, &ptr, sizeof(ptr));
          break;
        }

        case CType::CTYPES_STRING: {
          const char* str_ptr = nullptr;
          const napi_valuetype kind = val.Type();
          switch (kind) {
            case napi_string: {
              const Napi::String js_str = val.As<Napi::String>();
              // SBO: prova prima il buffer inline (una sola copia, vedi napi_fast.h)
              char* dest = ctx.inline_strings + ctx.inline_string_offset;
              if (auto copied = napi_fast::TryCopyUtf8Into(
                    js_str, std::span(dest, kInlineStringBufferSize - ctx.inline_string_offset))) {
                str_ptr = dest;
                ctx.inline_string_offset += *copied + 1;
                break;
              }
              // Codifica nello storage riusabile; i puntatori sono corretti dopo ogni crescita.
              const size_t offset = ctx.heap_string_offset;
              if (auto copied = napi_fast::TryCopyUtf8Into(js_str, std::span(scratch.strings).subspan(offset))) {
                ctx.heap_string_offset = offset + *copied + 1;
              } else {
                const std::string str = js_str.Utf8Value();
                const size_t needed = str.size() + 1;
                const size_t capacity =
                  std::max(needed + napi_fast::kMaxUtf8CharBytes, napi_fast::kMaxUtf8CharBytes + 2);
                if (capacity > scratch.strings.max_size() - offset) {
                  throw Napi::RangeError::New(env, "String argument buffer is too large");
                }
                // Il solo resize può arrotondare la capacità oltre il limite di conservazione.
                scratch.strings.reserve(offset + capacity);
                scratch.strings.resize(offset + capacity);
                memcpy(scratch.strings.data() + offset, str.c_str(), needed);
                ctx.heap_string_offset = offset + needed;
              }
              scratch.string_fixups.emplace_back(i, offset);
              break;
            }
            default:
              // Memoria, indirizzo o NULL (PointerArg, condiviso con callAsync).
              str_ptr = static_cast<const char*>(PointerArg(val, kind, type));
              break;
          }
          memcpy(slot, &str_ptr, sizeof(str_ptr));
          break;
        }

        case CType::CTYPES_WSTRING: {
          const wchar_t* str_ptr = nullptr;
          const napi_valuetype kind = val.Type();
          switch (kind) {
            case napi_string: {
              const std::u16string u16str = val.As<Napi::String>().Utf16Value();
              if (i >= expected_argc) {
                ThrowIfEmbeddedNull(env, u16str);
              }
              constexpr size_t wchar_size = sizeof(wchar_t);
              constexpr size_t wchar_align = alignof(wchar_t);
              size_t byte_len = (u16str.length() + 1) * wchar_size;
              size_t offset = ctx.heap_string_offset;
              offset = (offset + wchar_align - 1) & ~(wchar_align - 1);
              ctx.heap_string_offset = offset + byte_len;
              if (scratch.strings.size() < ctx.heap_string_offset) {
                scratch.strings.reserve(ctx.heap_string_offset);
                scratch.strings.resize(ctx.heap_string_offset);
              }
              Utf16ToWide(u16str,
                          std::span(reinterpret_cast<wchar_t*>(scratch.strings.data() + offset), u16str.size() + 1));
              scratch.string_fixups.emplace_back(i, offset);
              break;
            }
            default:
              str_ptr = static_cast<const wchar_t*>(PointerArg(val, kind, type));
              break;
          }
          memcpy(slot, &str_ptr, sizeof(str_ptr));
          break;
        }

        case CType::CTYPES_STRUCT: {
          const size_t extra = i - expected_argc;
          const std::shared_ptr<StructInfo>* struct_info = i < expected_argc ? &arg_struct_infos_[i]
                                                           : extra < ctx.extra_structs.size()
                                                             ? &ctx.extra_structs[extra]
                                                             : nullptr;
          if (struct_info != nullptr && *struct_info) {
            // Un errore è un Napi::Error lanciato (avvolto qui sotto in ArgumentError).
            MarshalStructArg(env, val, i, *struct_info, slot, &arg_values[i], scratch.large_args, &ctx);
          } else {
            MarshalOther(val, type, slot);
          }
          break;
        }

        case CType::CTYPES_ARRAY: {
          if (i < expected_argc && arg_array_infos_[i]) {
            MarshalArrayArg(env, val, i, arg_array_infos_[i], slot, &arg_values[i], scratch.large_args, nullptr);
          } else {
            MarshalOther(val, type, slot);
          }
          break;
        }

        default:
          MarshalOther(val, type, slot);
          break;
      }
    } catch (const Napi::Error& e) {
      throw ArgumentErrorFor(env, i, e);
    }
  }

  // Puntatori alle stringhe nel heap scratch.strings: scritti solo ora, quando il
  // buffer non verrà più riallocato in questa call.
  for (const auto& [slot_index, offset] : scratch.string_fixups) {
    const char* str_ptr = scratch.strings.data() + offset;
    memcpy(arg_storage + (slot_index * ARG_SLOT_SIZE), &str_ptr, sizeof(str_ptr));
  }
  return true;
}

// Seleziona il return buffer: ReturnValue della chiamata per tipi primitivi,
// scratch.return_buffer per struct/array > sizeof(ReturnValue).
CTYPES_ALWAYS_INLINE void FFIFunction::SelectReturnPtr(CallContext& ctx) {
  ctx.return_ptr = ctx.return_value;
  size_t ret_size = 0;
  size_t ret_alignment = 0;
  if (return_type_ == CType::CTYPES_STRUCT && return_struct_info_) {
    ret_size = return_struct_info_->GetSize();
    ret_alignment = return_struct_info_->GetAlignment();
  } else if (return_type_ == CType::CTYPES_ARRAY && return_array_info_) {
    ret_size = return_array_info_->GetSize();
    ret_alignment = return_array_info_->GetAlignment();
  }
  if (ret_size > sizeof(ReturnValue) || ret_alignment > alignof(ReturnValue)) {
    ctx.return_ptr = AlignedReturnArea(ctx.scratch->return_buffer, ret_size, ret_alignment);
  }
}

// Pubblica uno snapshot preso su un altro thread (callAsync) negli slot
// letti da get_last_error() / get_errno(). Solo dal main thread.
void FFIFunction::PublishErrorState(uint32_t last_error, int last_errno) {
  if (capture_last_error_) {
    last_error_ = last_error;
    if (addon_) {
      addon_->captured_last_error = last_error;
    }
  }
  if (capture_errno_) {
    last_errno_ = last_errno;
    if (addon_) {
      addon_->captured_errno = last_errno;
    }
  }
}

Napi::Value FFIFunction::StructResult(const void* bytes) {
  Napi::Value value = struct_result_.Value();
  // Il Buffer riusato è esposto dall'API raw (_ffi.call). Se non è su uno
  // SharedArrayBuffer chi lo riceve può staccarne la memoria (transfer()), che
  // poi riporta NULL: allora non ci si scrive, se ne usa uno nuovo. Un Buffer
  // di Node non si ridimensiona.
  if (!struct_result_shared_ && napi_fast::TryVerifiedViewData(value) != struct_result_data_) [[unlikely]] {
    value = ReplaceStructResult(value.Env());
  }
  memcpy(struct_result_data_, bytes, return_struct_info_->GetSize());
  return value;
}

Napi::Buffer<uint8_t> FFIFunction::NewResultBuffer(Napi::Env env, size_t size) {
  struct_result_shared_ = false;
  if (size > 0 && addon_ != nullptr && !addon_->buffer_from.IsEmpty()) {
    const Napi::Value shared =
      addon_->shared_array_buffer_ctor.New({Napi::Number::New(env, static_cast<double>(size))});
    const Napi::Value view = addon_->buffer_from.Call(addon_->buffer_ctor.Value(), {shared});
    if (view.IsBuffer()) {
      struct_result_shared_ = true;
      return view.As<Napi::Buffer<uint8_t>>();
    }
  }
  return Napi::Buffer<uint8_t>::New(env, size);
}

CTYPES_NOINLINE Napi::Value FFIFunction::ReplaceStructResult(Napi::Env env) {
  const Napi::Buffer<uint8_t> fresh = NewResultBuffer(env, return_struct_info_->GetSize());
  struct_result_data_ = fresh.Data();
  struct_result_ = Napi::Persistent(fresh);
  return fresh;
}

// Converte il valore restituito e applica errcheck se presente.
CTYPES_ALWAYS_INLINE Napi::Value FFIFunction::FinalizeCall(CallContext& ctx) {
  Napi::Value result = struct_result_data_ != nullptr
                         ? StructResult(ctx.return_ptr)
                         : ConvertReturn(ctx.env, ctx.return_ptr, return_type_, return_struct_info_, return_array_info_,
                                         struct_as_buffer_, scalar_as_buffer_);
  if (ctx.errcheck == nullptr) [[likely]] {
    return result;
  }
  return ApplyErrcheck(ctx.env, result, ctx.info, *ctx.errcheck);
}

ExtraCallCache* FFIFunction::AcquireExtraCall(size_t argc,
                                              std::span<const CType> extra_types,
                                              std::optional<ExtraCallCache>& fallback,
                                              std::span<const std::shared_ptr<StructInfo>> extra_structs) {
  // CTYPES_STRUCT tra i tipi extra viene solo da una struttura extra: con tipi
  // uguali e senza strutture, nemmeno lo slot ne ha. Con strutture conta
  // l'identità del layout (lo stesso StructInfo), non solo il CType.
  const auto matches = [argc, extra_types, extra_structs](const ExtraCallCache& entry) {
    return entry.valid && entry.total_args == argc && entry.extra_count == extra_types.size() &&
           std::memcmp(entry.extra_types.data(), extra_types.data(), extra_types.size() * sizeof(CType)) == 0 &&
           (extra_structs.empty() || std::ranges::equal(entry.extra_structs, extra_structs));
  };
  if (extra_types.size() <= std::tuple_size_v<decltype(ExtraCallCache::extra_types)>) [[likely]] {
    if (last_extra_cache_ != nullptr && matches(*last_extra_cache_)) [[likely]] {
      return last_extra_cache_;
    }
    if (extra_call_cache_) {
      for (ExtraCallCache& entry : *extra_call_cache_) {
        if (matches(entry)) {
          last_extra_cache_ = &entry;
          return &entry;
        }
      }
    }
  }

  // Cache miss: ricostruisce uno slot (round-robin) non usato da una chiamata
  // in corso; se sono tutti in uso (chiamate rientranti) la firma è locale.
  ExtraCallCache* target = nullptr;
  if (extra_types.size() <= std::tuple_size_v<decltype(ExtraCallCache::extra_types)>) [[likely]] {
    if (!extra_call_cache_) {
      extra_call_cache_ = std::make_unique<std::array<ExtraCallCache, MAX_CACHED_EXTRA_CALLS>>();
    }
    for (size_t attempt = 0; attempt < MAX_CACHED_EXTRA_CALLS && target == nullptr; attempt++) {
      ExtraCallCache& candidate = (*extra_call_cache_)[next_cache_slot_];
      next_cache_slot_ = (next_cache_slot_ + 1) % MAX_CACHED_EXTRA_CALLS;
      if (candidate.in_use == 0) {
        target = &candidate;
      }
    }
  }
  const bool cached = target != nullptr;
  if (!cached) [[unlikely]] {
    target = &fallback.emplace();
  }

  ExtraCallCache& entry = *target;
  entry.valid = false;
  entry.prepared = false;
  entry.plan.ResetKeepingCapacity();
  entry.total_args = argc;
  entry.extra_types_overflow.clear();
  entry.extra_structs.assign(extra_structs.begin(), extra_structs.end());
  if (extra_types.size() <= entry.extra_types.size()) [[likely]] {
    entry.extra_count = extra_types.size();
    if (entry.extra_count > 0) {
      std::memcpy(entry.extra_types.data(), extra_types.data(), entry.extra_count * sizeof(CType));
    }
  } else {
    entry.extra_count = 0;
    entry.extra_types_overflow.assign(extra_types.begin(), extra_types.end());
  }
  entry.valid = true;
  if (cached) {
    last_extra_cache_ = &entry;
  }
  return &entry;
}

namespace {

// I layout di _setStructExtras e _registerStructExtras (vedi StructExtras),
// nullptr senza alcuna struttura. `method`: il nome nei messaggi di errore.
std::unique_ptr<StructExtras> StructExtrasFromJS(Napi::Env env, const Napi::Value& value, std::string_view method) {
  if (!value.IsArray()) {
    throw Napi::TypeError::New(env, std::format("{}: expected an array of structure types", method));
  }
  const Napi::Array layouts = value.As<Napi::Array>();
  const uint32_t count = layouts.Length();
  // Limite di sicurezza contro un array sparso enorme: nessuna chiamata reale
  // ha strutture extra oltre questa posizione.
  if (count > 0xFFFF) {
    throw Napi::RangeError::New(env, std::format("{}: too many arguments", method));
  }
  auto structs = std::make_unique<StructExtras>(count);
  size_t used = 0;
  for (uint32_t i = 0; i < count; i++) {
    const Napi::Value layout = layouts.Get(i);
    if (layout.IsUndefined()) {
      continue;
    }
    TypeSpec spec = TypeSpecFromJS(layout);
    if (spec.type != CType::CTYPES_STRUCT || !spec.struct_info) {
      throw Napi::TypeError::New(env, std::format("{}: expected a structure type", method));
    }
    spec.struct_info->Finalize();
    (*structs)[i] = std::move(spec.struct_info);
    used = i + 1;
  }
  if (used == 0) {
    return nullptr;
  }
  structs->resize(used);
  return structs;
}

}  // namespace

// _setStructExtras(layouts[, argc]): i layout delle strutture extra della
// chiamata con `argc` argomenti che il wrapper JS fa subito dopo (vedi
// StructExtras e TakeTypedExtras).
Napi::Value FFIFunction::SetStructExtras(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || info.Length() > 2 || !info[0].IsArray()) {
    throw Napi::TypeError::New(env, "_setStructExtras: expected an array of structure types");
  }
  size_t call_argc = kAnyExtrasArgc;
  if (info.Length() == 2) {
    const double value = info[1].IsNumber() ? info[1].As<Napi::Number>().DoubleValue() : -1;
    if (!(value >= 0) || value >= 0x1p32) {
      throw Napi::TypeError::New(env, "_setStructExtras: invalid argument count");
    }
    call_argc = static_cast<size_t>(value);
  }
  std::unique_ptr<StructExtras> structs = StructExtrasFromJS(env, info[0], "_setStructExtras");
  TagPendingExtras(call_argc);
  pending_struct_extras_ = std::move(structs);
  pending_struct_set_ = nullptr;
  return env.Undefined();
}

Napi::Value FFIFunction::RegisterStructExtras(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() != 1) {
    throw Napi::TypeError::New(env, "_registerStructExtras: expected an array of structure types");
  }
  std::unique_ptr<StructExtras> structs = StructExtrasFromJS(env, info[0], "_registerStructExtras");
  if (structs == nullptr) {
    throw Napi::TypeError::New(env, "_registerStructExtras: expected at least one structure type");
  }
  if (struct_extra_sets_.size() >= kMaxStructExtraSets) {
    return Napi::Number::New(env, -1);
  }
  struct_extra_sets_.push_back(std::move(structs));
  return Napi::Number::New(env, static_cast<double>(struct_extra_sets_.size() - 1));
}

Napi::Value FFIFunction::Call(const Napi::CallbackInfo& info) {
  std::unique_ptr<StructExtras> structs;
  const TypedExtras typed = TakeTypedExtras(structs, info.Length());
  const Napi::Function errcheck = SnapshotErrcheck();
  return CallArguments(FunctionArguments{info}, errcheck.IsEmpty() ? nullptr : &errcheck, typed);
}

Napi::Value FFIFunction::CallArguments(const FunctionArguments& info,
                                       const Napi::Function* errcheck,
                                       TypedExtras typed) {
  Napi::Env env = info.Env();

  size_t argc;
  bool need_reprep = false;
  if (!ValidateAndResolveArgc(env, info, argc, need_reprep)) {
    return env.Undefined();
  }
  const LibraryCallScope library_scope(library_, env);
  const size_t expected_argc = arg_types_.size();

  // Una chiamata rientrante (da un callback durante la chiamata a questa
  // stessa funzione) non può toccare i buffer della chiamata esterna: usa
  // stringhe e scratch propri, sullo stack di questo frame.
  std::optional<CallScratch> nested_scratch;
  alignas(16) std::array<char, kInlineStringBufferSize> nested_strings;
  CallScratch* scratch = &scratch_;
  char* inline_strings = inline_strings_.data();
  if (call_depth_ != 0) [[unlikely]] {
    scratch = &nested_scratch.emplace();
    inline_strings = nested_strings.data();
  }
  const CountScope depth_scope(&call_depth_);
  scratch->Reset();

  alignas(16) std::array<uint8_t, MAX_INLINE_ARGS * ARG_SLOT_SIZE> inline_arg_storage;

  // =====================================================================
  // Gestione variadic ottimizzata (ispirata a CPython ctypes)
  // =====================================================================
  const abi::CallPlan* plan = &native_plan_.plan;
  ExtraCallCache* cache_entry = nullptr;
  std::optional<ExtraCallCache> fallback_entry;
  size_t num_extra = 0;  // Numero di argomenti extra variadic
  size_t num_marshaled_extra = 0;

  // Stack-allocated array per piccoli numeri di argomenti extra (come alloca in CPython)
  std::array<CType, MAX_VARIADIC_EXTRA_ARGS> extra_types_stack;
  std::vector<CType> extra_types_heap;
  CType* extra_types = nullptr;
  // Valori degli argomenti extra (un'istanza SimpleCData passa il suo valore).
  std::array<Napi::Value, MAX_VARIADIC_EXTRA_ARGS> extra_values_stack;
  std::vector<Napi::Value> extra_values_heap;
  Napi::Value* extra_values = nullptr;

  if (need_reprep) {
    num_extra = argc - expected_argc;
    const std::span<const std::shared_ptr<StructInfo>> extra_structs = typed.Structs(num_extra);
    if (num_extra <= MAX_VARIADIC_EXTRA_ARGS) {
      extra_types = extra_types_stack.data();
      extra_values = extra_values_stack.data();
    } else {
      extra_types_heap.resize(num_extra);
      extra_values_heap.resize(num_extra);
      extra_types = extra_types_heap.data();
      extra_values = extra_values_heap.data();
    }
    for (size_t i = 0; i < num_extra; i++) {
      const Napi::Value value = info[expected_argc + i];
      // Struttura passata per valore (vedi StructExtras): i suoi byte, convertiti dal wrapper JS.
      if (i < extra_structs.size() && extra_structs[i]) [[unlikely]] {
        extra_types[i] = CType::CTYPES_STRUCT;
        extra_values[i] = value;
        continue;
      }
      // Tipo dichiarato dal wrapper JS (istanza SimpleCData): nessuna deduzione.
      if (const CType declared = typed.At(i, expected_argc); declared != CType::CTYPES_VOID) {
        extra_types[i] = declared;
        extra_values[i] = value;
        continue;
      }
      if (argc <= MAX_INLINE_ARGS && i == num_marshaled_extra) {
        // Un number senza conversione (float, int oltre long) va a
        // InferVariadic, che solleva l'errore di Python.
        if (double number; napi_fast::TryDouble(value, number) && VariadicNumberType(number) == CType::CTYPES_INT32) {
          extra_types[i] = CType::CTYPES_INT32;
          extra_values[i] = value;
          StoreVariadicNumber(number, inline_arg_storage.data() + (expected_argc + i) * ARG_SLOT_SIZE);
          num_marshaled_extra++;
          continue;
        }
      }
      const VariadicValue extra = InferVariadic(value, expected_argc + i, expected_argc);
      extra_types[i] = extra.type;
      extra_values[i] = extra.value;
    }

    cache_entry = AcquireExtraCall(argc, {extra_types, num_extra}, fallback_entry, extra_structs);
    if (!PrepareExtraFFI(env, *cache_entry)) {
      return env.Undefined();
    }
    plan = &cache_entry->plan;
  }
  const CountScope cache_scope(cache_entry != nullptr ? &cache_entry->in_use : nullptr);

  // =====================================================================
  // Stato della chiamata: slot e return value sullo stack.
  // =====================================================================
  std::array<void*, MAX_INLINE_ARGS> inline_arg_values;
  alignas(16) ReturnValue return_value{};

  CallContext ctx{env, info};
  ctx.errcheck = errcheck;
  ctx.argc = argc;
  ctx.expected_argc = expected_argc;
  ctx.plan = plan;
  ctx.cache_entry = cache_entry;
  ctx.num_extra = num_extra;
  ctx.num_marshaled_extra = num_marshaled_extra;
  ctx.extra_types_ptr = extra_types;
  ctx.extra_values = extra_values;
  if (cache_entry != nullptr) {
    ctx.extra_structs = cache_entry->extra_structs;
  }
  ctx.scratch = scratch;
  ctx.inline_strings = inline_strings;
  ctx.return_value = &return_value;

  // ---- Storage degli argomenti (inline o heap) ---------------------
  if (argc <= MAX_INLINE_ARGS) [[likely]] {
    ctx.arg_storage = inline_arg_storage.data();
    ctx.arg_values = inline_arg_values.data();
  } else {
    const size_t required_size = argc * ARG_SLOT_SIZE;
    if (scratch->arg_storage.size() < required_size) {
      scratch->arg_storage.resize(required_size);
    }
    if (scratch->arg_values.size() < argc) {
      scratch->arg_values.resize(argc);
    }
    ctx.arg_storage = scratch->arg_storage.data();
    ctx.arg_values = scratch->arg_values.data();
  }

  // ---- Conversione degli argomenti ---------------------------------
  if (!MarshalArguments(ctx)) {
    return env.Undefined();
  }

  // ---- Buffer del valore restituito --------------------------------
  SelectReturnPtr(ctx);

  // La cattura degli errori resta sul thread che esegue la chiamata; prepara lo
  // scratch > 1 KiB prima di SwapInErrorState per non toccare errno/GetLastError.
  std::span<uint8_t> call_scratch;
  if (ctx.plan->NeedsExternalScratch(ctx.return_ptr)) [[unlikely]] {
    call_scratch = ctx.plan->PrepareScratchSlow(ctx.return_ptr, ctx.scratch->call_scratch);
  }
  const uint64_t epoch = CallbackEpoch();
  const CTypesAddon::ScopelessCallbacks scopeless(addon_);
  ForeignFault fault;
  const SavedErrorState saved_errors = SwapInErrorState();
  if (!call_scratch.empty()) [[unlikely]] {
    InvokeForeign(fault, [&] { ctx.plan->InvokeWithScratch(fn_ptr_, ctx.return_ptr, ctx.arg_values, call_scratch); });
  } else {
    InvokeForeign(fault, [&] { ctx.plan->Invoke(fn_ptr_, ctx.return_ptr, ctx.arg_values); });
  }
  CaptureErrorState(saved_errors);
  if (!call_scratch.empty()) [[unlikely]] {
    ctx.scratch->TrimCallScratch();
  }
  ThrowIfForeignFault(env, fault);
  if (CallbackEpoch() != epoch) [[unlikely]] {
    ThrowIfArgumentDetached(info, [&](size_t i) {
      return IsByValueAggregate(i < expected_argc ? arg_types_[i] : extra_types[i - expected_argc]);
    });
  }

  // ---- Conversione del ritorno + errcheck --------------------------
  return FinalizeCall(ctx);
}

Napi::Value FFIFunction::SetErrcheck(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  const Napi::Value callback = info.Length() == 0 ? env.Null() : info[0];
  if (!callback.IsFunction() && !callback.IsNull()) {
    Napi::TypeError::New(env, "errcheck must be a function or null").ThrowAsJavaScriptException();
    return env.Undefined();
  }

  if (callback.IsNull() && errcheck_callback_.IsEmpty()) {
    return env.Undefined();
  }
  if (addon_ == nullptr) {
    throw Napi::Error::New(env, "Addon not properly initialized");
  }
  Napi::FunctionReference next =
    callback.IsNull() ? Napi::FunctionReference() : Napi::Weak(callback.As<Napi::Function>());
  if (callback.IsNull()) {
    addon_->errcheck_owner_delete.Call(addon_->errcheck_owners.Value(), {Value()});
  } else {
    addon_->errcheck_owner_set.Call(addon_->errcheck_owners.Value(), {Value(), callback});
  }
  errcheck_callback_ = std::move(next);
  if (numeric_call_ != nullptr) {
    if (errcheck_callback_.IsEmpty()) {
      *numeric_call_->ctrl &= ~NumericCall::kHasErrcheck;
    } else {
      *numeric_call_->ctrl |= NumericCall::kHasErrcheck;
    }
  }

  return env.Undefined();
}

Napi::Value FFIFunction::ApplyErrcheck(Napi::Env env,
                                       Napi::Value result,
                                       const FunctionArguments& info,
                                       const Napi::Function& errcheck) {
  if (info.HasResultHandler()) {
    return errcheck.Call(env.Undefined(), {result});
  }

  // errcheck(result, this, args). Un'eccezione lanciata da errcheck diventa
  // Napi::Error (NAPI_CPP_EXCEPTIONS) e si propaga al caller JS.
  Napi::Array args_array = Napi::Array::New(env, info.Length());
  for (size_t i = 0; i < info.Length(); i++) {
    args_array.Set(static_cast<uint32_t>(i), info[i]);
  }
  return errcheck.Call(env.Undefined(), {result, Value(), args_array});
}

const std::string& FFIFunction::EnsureName() {
  if (!has_explicit_name_ && name_.empty()) {
    name_ = std::format("{}", fn_ptr_);
  }
  return name_;
}

Napi::Value FFIFunction::GetName(const Napi::CallbackInfo& info) {
  return Napi::String::New(info.Env(), EnsureName());
}

Napi::Value FFIFunction::GetAddress(const Napi::CallbackInfo& info) {
  return Napi::BigInt::New(info.Env(), reinterpret_cast<uint64_t>(fn_ptr_));
}

}  // namespace ctypes
