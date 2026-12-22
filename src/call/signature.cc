#include "call/signature.h"

#include "call/function.h"

namespace ctypes {

bool FFIFunction::PrepareFFI(Napi::Env env) {
  if (native_plan_.prepared) {
    return true;
  }
  const auto ret = DescribeValue(return_type_, return_struct_info_.get(), return_array_info_.get());
  std::array<aotffi::TypeDesc, MAX_INLINE_ARGS> local;
  std::vector<aotffi::TypeDesc> overflow;
  if (arg_types_.size() > local.size()) {
    overflow.resize(arg_types_.size());
  }
  const auto args = overflow.empty() ? std::span(local).first(arg_types_.size()) : std::span(overflow);
  for (size_t i = 0; i < arg_types_.size(); ++i) {
    args[i] = DescribeValue(arg_types_[i], arg_struct_infos_[i].get(), arg_array_infos_[i].get());
  }
  if (!native_plan_.plan.Prepare(ret, args, args.size())) {
    Napi::Error::New(env, "Failed to prepare FFI call interface").ThrowAsJavaScriptException();
    return false;
  }
  native_plan_.prepared = true;
  return true;
}

bool FFIFunction::PrepareExtraFFI(Napi::Env env, ExtraCallCache& entry) {
  if (entry.prepared) {
    return true;
  }
  const size_t fixed_args = arg_types_.size();
  const std::span<const CType> extras = entry.ExtraTypes();
  const size_t total = fixed_args + extras.size();
  std::array<aotffi::TypeDesc, MAX_INLINE_ARGS> local;
  std::vector<aotffi::TypeDesc> overflow;
  if (total > local.size()) {
    overflow.resize(total);
  }
  const auto descs = overflow.empty() ? std::span(local).first(total) : std::span(overflow);
  for (size_t i = 0; i < fixed_args; ++i) {
    descs[i] = DescribeValue(arg_types_[i], arg_struct_infos_[i].get(), arg_array_infos_[i].get());
  }
  for (size_t i = 0; i < extras.size(); ++i) {
    const StructInfo* extra_struct =
      (i < entry.extra_structs.size() && entry.extra_structs[i]) ? entry.extra_structs[i].get() : nullptr;
    descs[fixed_args + i] = DescribeValue(extras[i], extra_struct, nullptr);
  }

  if (!entry.plan.Prepare(DescribeValue(return_type_, return_struct_info_.get(), return_array_info_.get()), descs,
                          fixed_args)) {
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
  entry.prepared = true;
  return true;
}

bool FFIFunction::PrepareAsyncFFI(Napi::Env env,
                                  size_t argc,
                                  std::span<const CType> extra_types,
                                  std::span<const std::shared_ptr<StructInfo>> extra_structs,
                                  NativeAsyncCallState& state) {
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
    state.signature_ = std::make_unique<NativeAsyncSignature>();
  }

  state.signature_->types.resize(argc);
  std::copy(arg_types_.begin(), arg_types_.end(), state.signature_->types.begin());
  std::copy(extra_types.begin(), extra_types.end(),
            state.signature_->types.begin() + static_cast<ptrdiff_t>(expected_argc));
  state.signature_->structs.assign(extra_structs.begin(), extra_structs.end());

  const size_t total = expected_argc + extra_types.size();
  std::array<aotffi::TypeDesc, MAX_INLINE_ARGS> local;
  std::vector<aotffi::TypeDesc> overflow;
  if (total > local.size()) {
    overflow.resize(total);
  }
  const auto descs = overflow.empty() ? std::span(local).first(total) : std::span(overflow);
  for (size_t i = 0; i < expected_argc; ++i) {
    descs[i] = DescribeValue(arg_types_[i], arg_struct_infos_[i].get(), arg_array_infos_[i].get());
  }
  for (size_t i = 0; i < extra_types.size(); ++i) {
    const StructInfo* extra_struct = (i < extra_structs.size() && extra_structs[i]) ? extra_structs[i].get() : nullptr;
    descs[expected_argc + i] = DescribeValue(extra_types[i], extra_struct, nullptr);
  }

  if (!state.signature_->plan.Prepare(DescribeValue(return_type_, return_struct_info_.get(), return_array_info_.get()),
                                      descs, expected_argc)) {
    Napi::Error::New(env, "Failed to prepare variadic FFI call for async").ThrowAsJavaScriptException();
    return false;
  }
  return true;
}

}  // namespace ctypes
