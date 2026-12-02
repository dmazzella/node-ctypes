#include "libffi_call.h"

#include "function.h"

namespace ctypes {

namespace {

// Argomenti nominati di una chiamata con argomenti extra dopo i `declared`
// argtypes: 0 se la CIF è ordinaria (senza argtypes, o kVariadicExtras falso).
constexpr size_t VariadicNamedArgs(size_t declared) noexcept {
  return kVariadicExtras ? declared : 0;
}

// CIF di una chiamata con argomenti extra: variadica dopo `named` argomenti
// nominati, ordinaria con named == 0.
ffi_status PrepareExtraCif(ffi_cif* cif,
                           ffi_abi abi,
                           size_t named,
                           size_t total,
                           ffi_type* result,
                           ffi_type** arguments) noexcept {
  return named == 0 ? ffi_prep_cif(cif, abi, static_cast<unsigned int>(total), result, arguments)
                    : ffi_prep_cif_var(cif, abi, static_cast<unsigned int>(named), static_cast<unsigned int>(total),
                                       result, arguments);
}

}  // namespace

ffi_abi CallConvToFFI(CallConv conv) {
  switch (conv) {
#if defined(_WIN32) && defined(__i386__)
    case CallConv::CTYPES_STDCALL:
      return FFI_STDCALL;
    case CallConv::CTYPES_FASTCALL:
      return FFI_FASTCALL;
    case CallConv::CTYPES_THISCALL:
      return FFI_THISCALL;
#endif
    case CallConv::CTYPES_CDECL:
    case CallConv::CTYPES_DEFAULT:
    default:
      return FFI_DEFAULT_ABI;
  }
}

void LibffiCallState::PreparePlan() {
  call_plan_.reset(ffi_call_plan_alloc(&cif_));
}

void LibffiCallState::SetCallConv(CallConv conv) noexcept {
  abi_ = CallConvToFFI(conv);
}

void FFIFunction::PrepareFFITypes() {
  if (ffi_return_type_ != nullptr) {
    return;
  }
  ffi_type* result;
  if (return_type_ == CType::CTYPES_STRUCT && return_struct_info_) {
    result = GetLibffiType(*return_struct_info_);
  } else if (return_type_ == CType::CTYPES_ARRAY && return_array_info_) {
    result = GetLibffiType(*return_array_info_);
  } else {
    result = CTypeToFFI(return_type_);
  }

  std::vector<ffi_type*> arguments;
  arguments.reserve(arg_types_.size());
  for (size_t i = 0; i < arg_types_.size(); i++) {
    if (arg_types_[i] == CType::CTYPES_STRUCT && arg_struct_infos_[i]) {
      arguments.push_back(GetLibffiType(*arg_struct_infos_[i]));
    } else if (arg_types_[i] == CType::CTYPES_ARRAY && arg_array_infos_[i]) {
      arguments.push_back(GetLibffiType(*arg_array_infos_[i]));
    } else {
      arguments.push_back(CTypeToFFI(arg_types_[i]));
    }
  }
  ffi_arg_types_ = std::move(arguments);
  ffi_return_type_ = result;
}

bool FFIFunction::PrepareFFI(Napi::Env env) {
  if (cif_prepared_) {
    return true;
  }
  PrepareFFITypes();
  const ffi_status status = ffi_prep_cif(&cif_, abi_, static_cast<unsigned int>(ffi_arg_types_.size()),
                                         ffi_return_type_, ffi_arg_types_.empty() ? nullptr : ffi_arg_types_.data());
  if (status != FFI_OK) {
    Napi::Error::New(env, "Failed to prepare FFI call interface").ThrowAsJavaScriptException();
    return false;
  }
  cif_prepared_ = true;
  return true;
}

bool FFIFunction::PrepareExtraFFI(Napi::Env env, ExtraCallCache& entry) {
  if (entry.cif_prepared) {
    return true;
  }
  PrepareFFITypes();
  const size_t fixed_args = arg_types_.size();
  entry.ffi_types.resize(entry.total_args);
  std::copy(ffi_arg_types_.begin(), ffi_arg_types_.end(), entry.ffi_types.begin());
  const std::span<const CType> extras = entry.ExtraTypes();
  for (size_t i = 0; i < extras.size(); i++) {
    entry.ffi_types[fixed_args + i] = ExtraFFIType(extras, entry.extra_structs, i);
  }

  const size_t named_args = VariadicNamedArgs(fixed_args);
  if (PrepareExtraCif(&entry.cif, abi_, named_args, entry.total_args, ffi_return_type_, entry.ffi_types.data()) !=
      FFI_OK) {
    Napi::Error::New(env, "Failed to prepare variadic FFI call").ThrowAsJavaScriptException();
    return false;
  }
  entry.plan = ffi_call_plan_alloc(&entry.cif);
  // Una firma fissa (senza argtypes, o con kVariadicExtras falso) va sempre al
  // frame; una variadica solo dove il frame la passa come una funzione
  // variadica (abi::frame::kVariadicCalls). Le strutture extra passano solo da libffi.
  if (UsesDefaultABI() && entry.extra_structs.empty() && (named_args == 0 || abi::frame::kVariadicCalls)) {
    std::vector<CType> types(arg_types_);
    types.insert(types.end(), extras.begin(), extras.end());
    entry.frame.Prepare(return_type_, types, named_args);
  }
  entry.needs_typed_extras = std::ranges::any_of(extras, [](CType t) { return t != CType::CTYPES_INT32; });
  entry.cif_prepared = true;
  return true;
}

bool FFIFunction::PrepareAsyncFFI(Napi::Env env,
                                  size_t argc,
                                  std::span<const CType> extra_types,
                                  std::span<const std::shared_ptr<StructInfo>> extra_structs,
                                  LibffiAsyncCallState& state) {
  PrepareFFITypes();
  const size_t expected_argc = arg_types_.size();
  if (argc <= MAX_INLINE_ARGS && idle_async_signature_) {
    state.signature_ = std::move(idle_async_signature_);
    const auto& previous = state.signature_->types;
    // Prefisso, tipo di ritorno e ABI appartengono a questa FFIFunction. Il
    // ffi_type di una struttura appartiene al suo layout (vivo finché la firma
    // lo trattiene): lo stesso puntatore è lo stesso layout.
    if (previous.size() == argc) {
      bool same = true;
      for (size_t i = 0; same && i < extra_types.size(); i++) {
        same = ExtraFFIType(extra_types, extra_structs, i) == previous[expected_argc + i];
      }
      if (same) {
        return true;
      }
    }
  } else {
    state.signature_ = std::make_unique<LibffiAsyncSignature>();
  }
  auto* owned_cif = &state.signature_->cif;
  auto& owned_ffi_types = state.signature_->types;
  owned_ffi_types.resize(argc);
  for (size_t i = 0; i < expected_argc; i++) {
    owned_ffi_types[i] = ffi_arg_types_[i];
  }
  for (size_t i = 0; i < extra_types.size(); i++) {
    owned_ffi_types[expected_argc + i] = ExtraFFIType(extra_types, extra_structs, i);
  }
  state.signature_->structs.assign(extra_structs.begin(), extra_structs.end());
  if (PrepareExtraCif(owned_cif, abi_, VariadicNamedArgs(expected_argc), argc, ffi_return_type_,
                      owned_ffi_types.data()) != FFI_OK) {
    Napi::Error::New(env, "Failed to prepare variadic FFI call for async").ThrowAsJavaScriptException();
    return false;
  }
  return true;
}

}  // namespace ctypes
