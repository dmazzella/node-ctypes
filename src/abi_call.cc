#include "abi_call.h"

#include "function.h"

namespace ctypes {

namespace {

constexpr size_t VariadicNamedArgs(size_t declared) noexcept {
  return kVariadicExtras ? declared : 0;
}

aotffi::TypeDesc MakeDesc(CType type, const StructInfo* s, const ArrayInfo* a) noexcept {
  return {
    .type = static_cast<aotffi::TypeKind>(type),
    .struct_info = s != nullptr ? &s->GetAotLayout() : nullptr,
    .array_info = a != nullptr ? &a->GetAotLayout() : nullptr,
  };
}

}  // namespace

bool FFIFunction::PrepareFFI(Napi::Env env) {
  if (cif_prepared_) {
    return true;
  }
  const aotffi::TypeDesc ret_desc = MakeDesc(return_type_, return_struct_info_.get(), return_array_info_.get());
  std::vector<aotffi::TypeDesc> arg_descs;
  arg_descs.reserve(arg_types_.size());
  for (size_t i = 0; i < arg_types_.size(); ++i) {
    arg_descs.push_back(MakeDesc(arg_types_[i], arg_struct_infos_[i].get(), arg_array_infos_[i].get()));
  }
  if (!aotffi::ClassifyCall(ret_desc, arg_descs, arg_descs.size(), false, sig_)) {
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
  const size_t fixed_args = arg_types_.size();
  const std::span<const CType> extras = entry.ExtraTypes();
  std::vector<aotffi::TypeDesc> descs;
  descs.reserve(entry.total_args);
  for (size_t i = 0; i < fixed_args; ++i) {
    descs.push_back(MakeDesc(arg_types_[i], arg_struct_infos_[i].get(), arg_array_infos_[i].get()));
  }
  for (size_t i = 0; i < extras.size(); ++i) {
    const StructInfo* extra_struct =
      (i < entry.extra_structs.size() && entry.extra_structs[i]) ? entry.extra_structs[i].get() : nullptr;
    descs.push_back(MakeDesc(extras[i], extra_struct, nullptr));
  }

  const size_t named_args = VariadicNamedArgs(fixed_args);
  const bool is_variadic = named_args != 0;
  if (!aotffi::ClassifyCall(MakeDesc(return_type_, return_struct_info_.get(), return_array_info_.get()), descs,
                            is_variadic ? named_args : descs.size(), is_variadic, entry.sig)) {
    Napi::Error::New(env, "Failed to prepare variadic FFI call").ThrowAsJavaScriptException();
    return false;
  }

  entry.needs_typed_extras = std::ranges::any_of(extras, [](CType t) { return t != CType::CTYPES_INT32; });
  entry.inferred_type_code = 0;
  if (fixed_args == 0 && entry.needs_typed_extras && extras.size() <= TypedExtras::kMaxPositions) {
    for (size_t i = 0; i < extras.size(); ++i) {
      entry.inferred_type_code |= static_cast<uint64_t>(extras[i]) << (TypedExtras::kBits * i);
    }
  }
  entry.cif_prepared = true;
  return true;
}

bool FFIFunction::PrepareAsyncFFI(Napi::Env env,
                                  size_t argc,
                                  std::span<const CType> extra_types,
                                  std::span<const std::shared_ptr<StructInfo>> extra_structs,
                                  AotAsyncCallState& state) {
  const size_t expected_argc = arg_types_.size();
  if (argc <= MAX_INLINE_ARGS && idle_async_signature_) {
    state.signature_ = std::move(idle_async_signature_);
    const auto& prev_types = state.signature_->types;
    const auto& prev_structs = state.signature_->structs;
    if (prev_types.size() == argc &&
        std::equal(extra_types.begin(), extra_types.end(),
                   prev_types.begin() + static_cast<ptrdiff_t>(expected_argc)) &&
        std::ranges::equal(prev_structs, extra_structs)) {
      return true;
    }
  } else {
    state.signature_ = std::make_unique<AotAsyncSignature>();
  }

  state.signature_->types.resize(argc);
  std::copy(arg_types_.begin(), arg_types_.end(), state.signature_->types.begin());
  std::copy(extra_types.begin(), extra_types.end(),
            state.signature_->types.begin() + static_cast<ptrdiff_t>(expected_argc));
  state.signature_->structs.assign(extra_structs.begin(), extra_structs.end());

  std::vector<aotffi::TypeDesc> descs;
  descs.reserve(argc);
  for (size_t i = 0; i < expected_argc; ++i) {
    descs.push_back(MakeDesc(arg_types_[i], arg_struct_infos_[i].get(), arg_array_infos_[i].get()));
  }
  for (size_t i = 0; i < extra_types.size(); ++i) {
    const StructInfo* extra_struct = (i < extra_structs.size() && extra_structs[i]) ? extra_structs[i].get() : nullptr;
    descs.push_back(MakeDesc(extra_types[i], extra_struct, nullptr));
  }

  const size_t named_args = VariadicNamedArgs(expected_argc);
  const bool is_variadic = named_args != 0;
  if (!aotffi::ClassifyCall(MakeDesc(return_type_, return_struct_info_.get(), return_array_info_.get()), descs,
                            is_variadic ? named_args : descs.size(), is_variadic, state.signature_->sig)) {
    Napi::Error::New(env, "Failed to prepare variadic FFI call for async").ThrowAsJavaScriptException();
    return false;
  }
  return true;
}

}  // namespace ctypes
