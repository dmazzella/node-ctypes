#include "call/fast/fast_funcptr.h"

#include "call/fast/entry_prologue.h"
#include "runtime/addon.h"

namespace ctypes {

namespace {

CTYPES_NOINLINE napi_value FastFuncPtrSlow(napi_env env,
                                           napi_callback_info info,
                                           FastFuncPtrData* d,
                                           const napi_value* preloaded,
                                           size_t argc,
                                           bool has_all_args) noexcept {
  return GuardNapiCall(env, [&]() -> napi_value {
    if (d == nullptr || d->addon == nullptr || d->weak_state.IsEmpty() || d->addon->funcptr_fallback_resolver.IsEmpty())
      [[unlikely]] {
      return nullptr;
    }
    napi_value fn = napi_fast::RawRefValue(env, d->js_fallback);
    if (fn == nullptr) {
      const napi_value state = napi_fast::RawRefValue(env, d->weak_state);
      const napi_value resolver = napi_fast::RawRefValue(env, d->addon->funcptr_fallback_resolver);
      if (state == nullptr || resolver == nullptr) [[unlikely]] {
        return nullptr;
      }
      const std::array<napi_value, 2> r_args = {state, napi_fast::RawBool(env, d->use_full_entry)};
      const napi_status r_status =
        napi_fast::CallFunctionStatus(env, napi_fast::RawUndefined(env), resolver, r_args.size(), r_args.data(), fn);
      if (r_status != napi_ok) [[unlikely]] {
        return napi_fast::RaiseNapiStatusError(env, r_status);
      }
    }
    std::array<napi_value, kMaxSimpleArgs> inline_args;
    std::vector<napi_value> heap_args;
    const napi_value* argv = preloaded;
    if (!has_all_args) {
      napi_value* buf = inline_args.data();
      if (argc > inline_args.size()) [[unlikely]] {
        heap_args.resize(argc);
        buf = heap_args.data();
      }
      void* unused_data = nullptr;
      if (!napi_fast::TryGetArguments(env, info, std::span(buf, argc), argc, unused_data)) [[unlikely]] {
        return nullptr;
      }
      argv = buf;
    }
    napi_value res = nullptr;
    const napi_value recv = napi_fast::RawReceiverOrUndefined(env, info);
    const napi_status status = napi_fast::CallFunctionStatus(env, recv, fn, argc, argv, res);
    if (status == napi_ok) [[likely]] {
      return res;
    }
    return napi_fast::RaiseNapiStatusError(env, status);
  });
}

template <typename T>
napi_value FastFuncPtrNullary(napi_env env, napi_callback_info info) noexcept {
  size_t argc = 0;
  void* data = nullptr;
  if (!napi_fast::TryGetArityAndData(env, info, argc, data)) [[unlikely]] {
    return nullptr;
  }
  auto* const d = static_cast<FastFuncPtrData*>(data);
  if (argc != 0 || d->fn_ptr == nullptr || d->defer || d->call_depth != 0) [[unlikely]] {
    return FastFuncPtrSlow(env, info, d, nullptr, argc, argc == 0);
  }
  RawFastCallGuard guard;
  guard.Enter(nullptr, d->addon, d->call_depth);
  if constexpr (std::is_void_v<T>) {
#if defined(_WIN32) && defined(_MSC_VER)
    ForeignFault fault;
    __try {
      reinterpret_cast<void (*)() noexcept>(d->fn_ptr)();
    } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
      if (fault.code == EXCEPTION_STACK_OVERFLOW) {
        _resetstkoflw();
      }
      guard.Leave();
      return RaiseForeignFault(env, fault);
    }
#else
    reinterpret_cast<void (*)() noexcept>(d->fn_ptr)();
#endif
    guard.Leave();
    return napi_fast::RawUndefined(env);
  } else {
    using CallT = std::conditional_t<std::same_as<T, bool>, uint8_t, T>;
    CallT out{};
#if defined(_WIN32) && defined(_MSC_VER)
    ForeignFault fault;
    __try {
      out = reinterpret_cast<CallT (*)() noexcept>(d->fn_ptr)();
    } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
      if (fault.code == EXCEPTION_STACK_OVERFLOW) {
        _resetstkoflw();
      }
      guard.Leave();
      return RaiseForeignFault(env, fault);
    }
#else
    out = reinterpret_cast<CallT (*)() noexcept>(d->fn_ptr)();
#endif
    guard.Leave();
    return RawArithmeticToJS<T>(env, out);
  }
}

template <typename T>
napi_value FastFuncPtrUnarySame(napi_env env, napi_callback_info info) noexcept {
  static_assert(std::is_arithmetic_v<T>);
  std::array<napi_value, 1> argv;
  size_t argc = 0;
  void* data = nullptr;
  if (!napi_fast::TryGetArguments(env, info, argv, argc, data)) [[unlikely]] {
    return nullptr;
  }
  auto* const d = static_cast<FastFuncPtrData*>(data);
  if (argc != 1 || d->fn_ptr == nullptr || d->defer || d->call_depth != 0) [[unlikely]] {
    return FastFuncPtrSlow(env, info, d, argv.data(), argc, argc <= 1);
  }
  T arg{};
  if (!TryExtractRawArithmeticArg<T>(env, argv[0], arg) &&
      (!d->allow_fixed_box ||
       !TryExtractBoxedArithmeticArg<T>(env, d->addon != nullptr ? d->addon->scalar_box_arena.get() : nullptr, argv[0],
                                        d->arg0_type, arg))) [[unlikely]] {
    return FastFuncPtrSlow(env, info, d, argv.data(), 1, true);
  }
  RawFastCallGuard guard;
  guard.Enter(nullptr, d->addon, d->call_depth);
  using CallT = std::conditional_t<std::same_as<T, bool>, uint8_t, T>;
  CallT out{};
#if defined(_WIN32) && defined(_MSC_VER)
  ForeignFault fault;
  __try {
    out = reinterpret_cast<CallT (*)(CallT) noexcept>(d->fn_ptr)(static_cast<CallT>(arg));
  } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
    if (fault.code == EXCEPTION_STACK_OVERFLOW) {
      _resetstkoflw();
    }
    guard.Leave();
    return RaiseForeignFault(env, fault);
  }
#else
  out = reinterpret_cast<CallT (*)(CallT) noexcept>(d->fn_ptr)(static_cast<CallT>(arg));
#endif
  guard.Leave();
  return RawArithmeticToJS<T>(env, out);
}

}  // namespace

napi_callback SelectFastFuncPtrTrampoline(CType return_type,
                                          std::span<const CType> arg_types,
                                          bool is_fixed,
                                          bool scalar_as_buffer,
                                          bool capture_errors) noexcept {
  if (!is_fixed || scalar_as_buffer || capture_errors) {
    return nullptr;
  }
  if (arg_types.empty()) {
    return DispatchArithmeticCType<true>(return_type, nullptr,
                                         []<typename T>() -> napi_callback { return &FastFuncPtrNullary<T>; });
  }
  if (arg_types.size() == 1 && arg_types[0] == return_type) {
    return DispatchArithmeticCType(return_type, nullptr,
                                   []<typename T>() -> napi_callback { return &FastFuncPtrUnarySame<T>; });
  }
  return nullptr;
}

Napi::Value FFIFunction::MakeFastFuncPtr(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  const napi_callback cb =
    SelectFastFuncPtrTrampoline(return_type_, arg_types_, static_cast<bool>(native_plan_.plan.fixed), scalar_as_buffer_,
                                capture_last_error_ || capture_errno_);
  if (cb == nullptr || info.Length() < 5 || !info[0].IsBigInt() || !info[1].IsObject()) {
    return env.Undefined();
  }
  bool lossless = false;
  const uint64_t addr = info[0].As<Napi::BigInt>().Uint64Value(&lossless);
  Napi::Object state = info[1].As<Napi::Object>();
  const bool allow_fixed_box = info.Length() < 6 || info[5].IsUndefined() || info[5].ToBoolean().Value();
  auto owned = std::make_unique<FastFuncPtrData>(FastFuncPtrData{
    .fn_ptr = reinterpret_cast<void*>(addr),
    .addon = addon_,
    .weak_state = Napi::Weak(state),
    .arg0_type = arg_types_.empty() ? CType::CTYPES_VOID : arg_types_[0],
    .allow_fixed_box = allow_fixed_box,
  });
  FastFuncPtrData* const raw = owned.get();
  auto ext = Napi::External<FastFuncPtrData>::New(env, raw, [](Napi::Env, FastFuncPtrData* p) { delete p; });
  owned.release();
  napi_fast::DefineOwnDataProperty(env, state, nullptr, "_fastPtr", ext, napi_default);
  Napi::Function entry = napi_fast::NewFunction(env, "callMethod", cb, raw);
  const std::array<napi_property_descriptor, 5> props = {{
    {"address", nullptr, nullptr, nullptr, nullptr, info[0], napi_default, nullptr},
    {"_as_parameter_", nullptr, nullptr, nullptr, nullptr, info[0], napi_default, nullptr},
    {"callOn", nullptr, nullptr, nullptr, nullptr, info[4], napi_default, nullptr},
    {"callAsync", nullptr, nullptr, nullptr, nullptr, info[3], napi_default, nullptr},
    {nullptr, info[2], nullptr, nullptr, nullptr, state, napi_default, nullptr},
  }};
  napi_fast::DefineProperties(env, entry, props);
  return entry;
}

Napi::Value FFIFunction::UpdateFastFuncPtr(const Napi::CallbackInfo& info) {
  if (info.Length() < 4 || !info[0].IsExternal()) {
    return info.Env().Undefined();
  }
  auto* const d = info[0].As<Napi::External<FastFuncPtrData>>().Data();
  if (d == nullptr) {
    return info.Env().Undefined();
  }
  if (info[1].IsFunction()) {
    d->js_fallback = Napi::Weak(info[1].As<Napi::Function>());
  }
  d->defer = info[2].ToBoolean().Value();
  d->use_full_entry = info[3].ToBoolean().Value();
  return info.Env().Undefined();
}

}  // namespace ctypes
