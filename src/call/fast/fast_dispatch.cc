#include <algorithm>
#include <new>

#include "abi/call_fixed.h"
#include "call/fast/entry_prologue.h"
#include "runtime/addon.h"
#include "types/array.h"

namespace ctypes {

static_assert(aotffi::kMaxDirectFrameArgs == kMaxSimpleArgs);

// _setTypedExtras(code[, argc[, set]]): i tipi degli argomenti extra della
// chiamata con `argc` argomenti che il wrapper JS fa subito dopo (vedi
// TypedExtras e TakeTypedExtras); `set`, l'indice di _registerStructExtras dei
// layout delle sue strutture extra.
napi_value FFIFunction::SetTypedExtras(napi_env env, napi_callback_info info) {
  return GuardNapiCall(env, [&]() -> napi_value {
    std::array<napi_value, 3> argv;
    size_t argc = 0;
    void* data = nullptr;
    if (!napi_fast::GetArguments(env, info, argv, argc, data)) [[unlikely]] {
      return nullptr;
    }
    auto* self = static_cast<FFIFunction*>(data);
    double code = 0;
    double call_argc = 0;
    double set = -1;
    if (argc < 1 || argc > 3 || !napi_fast::TryDouble(Napi::Value(env, argv[0]), code) || !(code >= 0) ||
        code >= 0x1p53 ||
        (argc >= 2 &&
         (!napi_fast::TryDouble(Napi::Value(env, argv[1]), call_argc) || !(call_argc >= 0) || call_argc >= 0x1p32)) ||
        (argc == 3 && (!napi_fast::TryDouble(Napi::Value(env, argv[2]), set) || !(set >= 0) ||
                       set >= static_cast<double>(self->struct_extra_sets_.size()) || set != std::trunc(set))))
      [[unlikely]] {
      throw Napi::TypeError::New(env, "_setTypedExtras: invalid code");
    }
    self->TagPendingExtras(argc >= 2 ? static_cast<size_t>(call_argc) : kAnyExtrasArgc);
    self->pending_typed_extras_ = static_cast<uint64_t>(code);
    if (argc == 3) {
      self->pending_struct_extras_.reset();
      self->pending_struct_set_ = self->struct_extra_sets_[static_cast<size_t>(set)].get();
    }
    return nullptr;
  });
}

Napi::Value FFIFunction::SetEntryDefer(const Napi::CallbackInfo& info) {
  entry_defer_ = info.Length() > 0 && info[0].ToBoolean().Value();
  return info.Env().Undefined();
}

template <typename R>
napi_value FFIFunction::NumericCodecInvokeFixed(napi_env env, napi_callback_info info) noexcept {
  void* data = nullptr;
  if (!napi_fast::TryGetData(env, info, data)) [[unlikely]] {
    return napi_fast::RaiseNapiStatusError(env, napi_generic_failure);
  }
  auto* const self = static_cast<FFIFunction*>(data);
  Library* const lib = self->library_;
  if (lib != nullptr && !lib->IsLoaded()) [[unlikely]] {
    return NumericCodecInvoke(env, info);
  }
  auto* const nc = self->numeric_call_.get();
  RawNumericInUseGuard in_use_guard;
  in_use_guard.Enter(nc->ctrl);
  RawFastCallGuard guard;
  guard.Enter(lib, self->addon_, self->call_depth_);
#if defined(_WIN32) && defined(_MSC_VER)
  ForeignFault fault;
  __try {
    self->native_plan_.plan.fixed(self->fn_ptr_, nc->arg_ptrs.data(), nc->return_ptr);
  } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
    if (fault.code == EXCEPTION_STACK_OVERFLOW) {
      _resetstkoflw();
    }
    guard.Leave();
    in_use_guard.Leave();
    return RaiseForeignFault(env, fault);
  }
#else
  self->native_plan_.plan.fixed(self->fn_ptr_, nc->arg_ptrs.data(), nc->return_ptr);
#endif
  guard.Leave();
  in_use_guard.Leave();
  if constexpr (std::same_as<R, StructReturn> || std::is_void_v<R>) {
    return napi_fast::RawUndefined(env);
  } else if constexpr (std::same_as<R, bool>) {
    return napi_fast::RawBool(env, LoadReturnValue<uint8_t>(nc->return_ptr) != 0);
  } else if constexpr (std::same_as<R, AnyScalarReturn>) {
    return RawReturnScalar(env, self->return_type_, nc->return_ptr);
  } else {
    return RawArithmeticToJS<R>(env, LoadReturnValue<R>(nc->return_ptr));
  }
}

template <typename R, bool NeedsExtract>
napi_value FFIFunction::NumericCodecInvokePrebaked(napi_env env, napi_callback_info info) noexcept {
  void* data = nullptr;
  if (!napi_fast::TryGetData(env, info, data)) [[unlikely]] {
    return napi_fast::RaiseNapiStatusError(env, napi_generic_failure);
  }
  auto* const self = static_cast<FFIFunction*>(data);
  Library* const lib = self->library_;
  if (lib != nullptr && !lib->IsLoaded()) [[unlikely]] {
    return NumericCodecInvoke(env, info);
  }
  auto* const nc = self->numeric_call_.get();
  nc->copies[0].fn(nc->copies.data());
  RawNumericInUseGuard in_use_guard;
  in_use_guard.Enter(nc->ctrl);
  RawFastCallGuard guard;
  guard.Enter(lib, self->addon_, self->call_depth_);
#if defined(_WIN32) && defined(_MSC_VER)
  ForeignFault fault;
  __try {
    aotffi_call(&nc->frame, self->fn_ptr_);
  } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
    if (fault.code == EXCEPTION_STACK_OVERFLOW) {
      _resetstkoflw();
    }
    guard.Leave();
    in_use_guard.Leave();
    return RaiseForeignFault(env, fault);
  }
#else
  aotffi_call(&nc->frame, self->fn_ptr_);
#endif
  guard.Leave();
  in_use_guard.Leave();
  if constexpr (NeedsExtract) {
    const aotffi::CallSignature& sig = self->native_plan_.plan.signature;
    aotffi::ExtractReturnValue(sig.ret, nc->frame, nc->return_ptr, sig.abi);
  }
  if constexpr (std::same_as<R, StructReturn> || std::is_void_v<R>) {
    return napi_fast::RawUndefined(env);
  } else if constexpr (std::same_as<R, bool>) {
    return napi_fast::RawBool(env, (nc->frame.ret_gp[0] & 0xFFu) != 0);
  } else if constexpr (std::same_as<R, float>) {
    return RawArithmeticToJS<float>(env, LoadAs<float>(nc->frame.ret_fp[0]));
  } else if constexpr (std::same_as<R, double>) {
    return RawArithmeticToJS<double>(env, LoadAs<double>(nc->frame.ret_fp[0]));
  } else if constexpr (std::integral<R>) {
    return RawArithmeticToJS<R>(env, static_cast<R>(nc->frame.ret_gp[0]));
  } else {
    return RawReturnScalar(env, self->return_type_, nc->return_ptr);
  }
}

#if (defined(__aarch64__) || defined(_M_ARM64) || defined(__x86_64__) || defined(_M_X64)) && !defined(__ILP32__)

namespace {

template <typename Pod>
inline constexpr bool kIsIndirectPtrArgPod =
  (abi::direct::kAbi == abi::direct::Abi::AArch64 &&
   (std::same_as<Pod, abi::direct::Bytes24> || std::same_as<Pod, abi::direct::Bytes32> ||
    std::same_as<Pod, abi::direct::Bytes40> || std::same_as<Pod, abi::direct::Bytes48> ||
    std::same_as<Pod, abi::direct::Bytes56> || std::same_as<Pod, abi::direct::Bytes64>)) ||
  (abi::direct::kAbi == abi::direct::Abi::Win64 && sizeof(Pod) > 8);

}  // namespace

template <typename Pod, typename R>
napi_value FFIFunction::NumericCodecUnaryPod(napi_env env, napi_callback_info info) noexcept {
  void* data = nullptr;
  if (!napi_fast::TryGetData(env, info, data)) [[unlikely]] {
    return napi_fast::RaiseNapiStatusError(env, napi_generic_failure);
  }
  auto* const self = static_cast<FFIFunction*>(data);
  Library* const lib = self->library_;
  if (lib != nullptr && !lib->IsLoaded()) [[unlikely]] {
    return NumericCodecInvoke(env, info);
  }
  using CallArg = std::conditional_t<kIsIndirectPtrArgPod<Pod>, uintptr_t, Pod>;
  const CallArg arg0 = [&]() noexcept -> CallArg {
    if constexpr (kIsIndirectPtrArgPod<Pod>) {
      return reinterpret_cast<uintptr_t>(self->numeric_fast_args_[0]);
    } else {
      return LoadAs<Pod>(self->numeric_fast_args_[0]);
    }
  }();
  RawFastCallGuard guard;
  guard.Enter(lib, self->addon_, self->call_depth_);
  if constexpr (std::is_void_v<R>) {
#if defined(_WIN32) && defined(_MSC_VER)
    ForeignFault fault;
    __try {
      abi::direct::CallDirectValue<void, CallArg>(self->fn_ptr_, arg0);
    } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
      if (fault.code == EXCEPTION_STACK_OVERFLOW) {
        _resetstkoflw();
      }
      guard.Leave();
      return RaiseForeignFault(env, fault);
    }
#else
    abi::direct::CallDirectValue<void, CallArg>(self->fn_ptr_, arg0);
#endif
    guard.Leave();
    return napi_fast::RawUndefined(env);
  } else if constexpr (std::same_as<R, Pod>) {
#if defined(_WIN32) && defined(_MSC_VER)
    ForeignFault fault;
    __try {
      ::new (self->numeric_return_ptr_) Pod(abi::direct::CallDirectValue<Pod, CallArg>(self->fn_ptr_, arg0));
    } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
      if (fault.code == EXCEPTION_STACK_OVERFLOW) {
        _resetstkoflw();
      }
      guard.Leave();
      return RaiseForeignFault(env, fault);
    }
#else
    ::new (self->numeric_return_ptr_) Pod(abi::direct::CallDirectValue<Pod, CallArg>(self->fn_ptr_, arg0));
#endif
    guard.Leave();
    return napi_fast::RawUndefined(env);
  } else {
    using CallR = std::conditional_t<std::same_as<R, bool>, uint8_t, R>;
    CallR out{};
#if defined(_WIN32) && defined(_MSC_VER)
    ForeignFault fault;
    __try {
      out = abi::direct::CallDirectValue<CallR, CallArg>(self->fn_ptr_, arg0);
    } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
      if (fault.code == EXCEPTION_STACK_OVERFLOW) {
        _resetstkoflw();
      }
      guard.Leave();
      return RaiseForeignFault(env, fault);
    }
#else
    out = abi::direct::CallDirectValue<CallR, CallArg>(self->fn_ptr_, arg0);
#endif
    guard.Leave();
    return RawArithmeticToJS<R>(env, out);
  }
}

template <typename A0, typename Pod>
napi_value FFIFunction::NumericCodecScalarToPod(napi_env env, napi_callback_info info) noexcept {
  void* data = nullptr;
  if (!napi_fast::TryGetData(env, info, data)) [[unlikely]] {
    return napi_fast::RaiseNapiStatusError(env, napi_generic_failure);
  }
  auto* const self = static_cast<FFIFunction*>(data);
  Library* const lib = self->library_;
  if (lib != nullptr && !lib->IsLoaded()) [[unlikely]] {
    return NumericCodecInvoke(env, info);
  }
  const A0 arg0 = LoadAs<A0>(self->numeric_fast_args_[0]);
  RawNumericInUseGuard in_use_guard;
  in_use_guard.Enter(self->numeric_call_->ctrl);
  RawFastCallGuard guard;
  guard.Enter(lib, self->addon_, self->call_depth_);
#if defined(_WIN32) && defined(_MSC_VER)
  ForeignFault fault;
  __try {
    ::new (self->numeric_return_ptr_) Pod(abi::direct::CallDirectValue<Pod, A0>(self->fn_ptr_, arg0));
  } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
    if (fault.code == EXCEPTION_STACK_OVERFLOW) {
      _resetstkoflw();
    }
    guard.Leave();
    in_use_guard.Leave();
    return RaiseForeignFault(env, fault);
  }
#else
  ::new (self->numeric_return_ptr_) Pod(abi::direct::CallDirectValue<Pod, A0>(self->fn_ptr_, arg0));
#endif
  guard.Leave();
  in_use_guard.Leave();
  return napi_fast::RawUndefined(env);
}

template <typename A0, typename A1, typename Pod>
napi_value FFIFunction::NumericCodecBinaryScalarToPod(napi_env env, napi_callback_info info) noexcept {
  void* data = nullptr;
  if (!napi_fast::TryGetData(env, info, data)) [[unlikely]] {
    return napi_fast::RaiseNapiStatusError(env, napi_generic_failure);
  }
  auto* const self = static_cast<FFIFunction*>(data);
  Library* const lib = self->library_;
  if (lib != nullptr && !lib->IsLoaded()) [[unlikely]] {
    return NumericCodecInvoke(env, info);
  }
  const A0 arg0 = LoadAs<A0>(self->numeric_fast_args_[0]);
  const A1 arg1 = LoadAs<A1>(self->numeric_fast_args_[1]);
  RawNumericInUseGuard in_use_guard;
  in_use_guard.Enter(self->numeric_call_->ctrl);
  RawFastCallGuard guard;
  guard.Enter(lib, self->addon_, self->call_depth_);
#if defined(_WIN32) && defined(_MSC_VER)
  ForeignFault fault;
  __try {
    ::new (self->numeric_return_ptr_) Pod(abi::direct::CallDirectValue<Pod, A0, A1>(self->fn_ptr_, arg0, arg1));
  } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
    if (fault.code == EXCEPTION_STACK_OVERFLOW) {
      _resetstkoflw();
    }
    guard.Leave();
    in_use_guard.Leave();
    return RaiseForeignFault(env, fault);
  }
#else
  ::new (self->numeric_return_ptr_) Pod(abi::direct::CallDirectValue<Pod, A0, A1>(self->fn_ptr_, arg0, arg1));
#endif
  guard.Leave();
  in_use_guard.Leave();
  return napi_fast::RawUndefined(env);
}

template <typename Pod, typename R>
napi_value FFIFunction::NumericCodecBinaryPod(napi_env env, napi_callback_info info) noexcept {
  void* data = nullptr;
  if (!napi_fast::TryGetData(env, info, data)) [[unlikely]] {
    return napi_fast::RaiseNapiStatusError(env, napi_generic_failure);
  }
  auto* const self = static_cast<FFIFunction*>(data);
  Library* const lib = self->library_;
  if (lib != nullptr && !lib->IsLoaded()) [[unlikely]] {
    return NumericCodecInvoke(env, info);
  }
  const Pod arg0 = LoadAs<Pod>(self->numeric_fast_args_[0]);
  const Pod arg1 = LoadAs<Pod>(self->numeric_fast_args_[1]);
  RawFastCallGuard guard;
  guard.Enter(lib, self->addon_, self->call_depth_);
  if constexpr (std::is_void_v<R>) {
#if defined(_WIN32) && defined(_MSC_VER)
    ForeignFault fault;
    __try {
      abi::direct::CallDirectValue<void, Pod, Pod>(self->fn_ptr_, arg0, arg1);
    } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
      if (fault.code == EXCEPTION_STACK_OVERFLOW) {
        _resetstkoflw();
      }
      guard.Leave();
      return RaiseForeignFault(env, fault);
    }
#else
    abi::direct::CallDirectValue<void, Pod, Pod>(self->fn_ptr_, arg0, arg1);
#endif
    guard.Leave();
    return napi_fast::RawUndefined(env);
  } else if constexpr (std::same_as<R, Pod>) {
#if defined(_WIN32) && defined(_MSC_VER)
    ForeignFault fault;
    __try {
      ::new (self->numeric_return_ptr_) Pod(abi::direct::CallDirectValue<Pod, Pod, Pod>(self->fn_ptr_, arg0, arg1));
    } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
      if (fault.code == EXCEPTION_STACK_OVERFLOW) {
        _resetstkoflw();
      }
      guard.Leave();
      return RaiseForeignFault(env, fault);
    }
#else
    ::new (self->numeric_return_ptr_) Pod(abi::direct::CallDirectValue<Pod, Pod, Pod>(self->fn_ptr_, arg0, arg1));
#endif
    guard.Leave();
    return napi_fast::RawUndefined(env);
  } else {
    using CallR = std::conditional_t<std::same_as<R, bool>, uint8_t, R>;
    CallR out{};
#if defined(_WIN32) && defined(_MSC_VER)
    ForeignFault fault;
    __try {
      out = abi::direct::CallDirectValue<CallR, Pod, Pod>(self->fn_ptr_, arg0, arg1);
    } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
      if (fault.code == EXCEPTION_STACK_OVERFLOW) {
        _resetstkoflw();
      }
      guard.Leave();
      return RaiseForeignFault(env, fault);
    }
#else
    out = abi::direct::CallDirectValue<CallR, Pod, Pod>(self->fn_ptr_, arg0, arg1);
#endif
    guard.Leave();
    return RawArithmeticToJS<R>(env, out);
  }
}

namespace {

template <typename Factory>
[[nodiscard]] constexpr napi_callback VisitHotNumericPod(abi::direct::AggregateShape shape, Factory&& make) noexcept {
  using abi::direct::Abi;
  using abi::direct::AggregateShape;
  switch (shape) {
    case AggregateShape::kBytes4:
      return make.template operator()<abi::direct::Bytes4>();
    case AggregateShape::kBytes8:
      return make.template operator()<abi::direct::Bytes8>();
    case AggregateShape::kBytes12:
      return make.template operator()<abi::direct::Bytes12>();
    case AggregateShape::kBytes16:
      return make.template operator()<abi::direct::Bytes16>();
    case AggregateShape::kBytes24:
      return make.template operator()<abi::direct::Bytes24>();
    case AggregateShape::kBytes32:
      return make.template operator()<abi::direct::Bytes32>();
    case AggregateShape::kBytes40:
      return make.template operator()<abi::direct::Bytes40>();
    case AggregateShape::kBytes48:
      return make.template operator()<abi::direct::Bytes48>();
    case AggregateShape::kBytes56:
      return make.template operator()<abi::direct::Bytes56>();
    case AggregateShape::kBytes64:
      return make.template operator()<abi::direct::Bytes64>();
    case AggregateShape::kHfaF2:
      if constexpr (abi::direct::kAbi == Abi::AArch64) {
        return make.template operator()<abi::direct::HfaF2>();
      } else {
        return nullptr;
      }
    case AggregateShape::kHfaF3:
      if constexpr (abi::direct::kAbi == Abi::AArch64) {
        return make.template operator()<abi::direct::HfaF3>();
      } else {
        return nullptr;
      }
    case AggregateShape::kHfaF4:
      if constexpr (abi::direct::kAbi == Abi::AArch64) {
        return make.template operator()<abi::direct::HfaF4>();
      } else {
        return nullptr;
      }
    case AggregateShape::kHfaD1:
      if constexpr (abi::direct::kAbi == Abi::AArch64 || abi::direct::kAbi == Abi::SysV) {
        return make.template operator()<abi::direct::HfaD1>();
      } else {
        return nullptr;
      }
    case AggregateShape::kHfaD2:
      if constexpr (abi::direct::kAbi == Abi::AArch64 || abi::direct::kAbi == Abi::SysV) {
        return make.template operator()<abi::direct::HfaD2>();
      } else {
        return nullptr;
      }
    case AggregateShape::kHfaD3:
      if constexpr (abi::direct::kAbi == Abi::AArch64) {
        return make.template operator()<abi::direct::HfaD3>();
      } else {
        return nullptr;
      }
    case AggregateShape::kHfaD4:
      if constexpr (abi::direct::kAbi == Abi::AArch64) {
        return make.template operator()<abi::direct::HfaD4>();
      } else {
        return nullptr;
      }
    case AggregateShape::kSysvGD:
      if constexpr (abi::direct::kAbi == Abi::SysV) {
        return make.template operator()<abi::direct::SysvGD>();
      } else {
        return nullptr;
      }
    case AggregateShape::kSysvDG:
      if constexpr (abi::direct::kAbi == Abi::SysV) {
        return make.template operator()<abi::direct::SysvDG>();
      } else {
        return nullptr;
      }
    case AggregateShape::kSysvSse12:
      if constexpr (abi::direct::kAbi == Abi::SysV) {
        return make.template operator()<abi::direct::SysvSse12>();
      } else {
        return nullptr;
      }
    case AggregateShape::kSysvGS12:
      if constexpr (abi::direct::kAbi == Abi::SysV) {
        return make.template operator()<abi::direct::SysvGS12>();
      } else {
        return nullptr;
      }
    case AggregateShape::kSysvSG12:
      if constexpr (abi::direct::kAbi == Abi::SysV) {
        return make.template operator()<abi::direct::SysvSG12>();
      } else {
        return nullptr;
      }
    default:
      return nullptr;
  }
}

}  // namespace

#endif

namespace {

template <typename MakeTyped, typename MakeFallback>
[[nodiscard]] constexpr napi_callback SelectCodecScalarReturn(CType return_type,
                                                              MakeTyped&& make_typed,
                                                              MakeFallback&& make_fallback) noexcept {
  switch (return_type) {
    case CType::CTYPES_BOOL:
      return make_typed.template operator()<bool>();
    case CType::CTYPES_INT8:
      return make_typed.template operator()<int8_t>();
    case CType::CTYPES_UINT8:
      return make_typed.template operator()<uint8_t>();
    case CType::CTYPES_INT16:
      return make_typed.template operator()<int16_t>();
    case CType::CTYPES_UINT16:
      return make_typed.template operator()<uint16_t>();
    case CType::CTYPES_INT32:
      return make_typed.template operator()<int32_t>();
    case CType::CTYPES_UINT32:
      return make_typed.template operator()<uint32_t>();
    case CType::CTYPES_INT64:
    case CType::CTYPES_SSIZE_T:
      return make_typed.template operator()<int64_t>();
    case CType::CTYPES_UINT64:
    case CType::CTYPES_SIZE_T:
      return make_typed.template operator()<uint64_t>();
    case CType::CTYPES_LONG:
      if constexpr (sizeof(long) == sizeof(int64_t)) {
        return make_typed.template operator()<int64_t>();
      }
      return make_fallback();
    case CType::CTYPES_ULONG:
      if constexpr (sizeof(unsigned long) == sizeof(uint64_t)) {
        return make_typed.template operator()<uint64_t>();
      }
      return make_fallback();
    case CType::CTYPES_FLOAT:
      return make_typed.template operator()<float>();
    case CType::CTYPES_DOUBLE:
      return make_typed.template operator()<double>();
    default:
      return make_fallback();
  }
}

}  // namespace

napi_callback FFIFunction::SelectNumericCodecInvoker(const NumericCall& nc) const noexcept {
  if (capture_last_error_ || capture_errno_) {
    return &FFIFunction::NumericCodecInvoke;
  }
  if (!native_plan_.plan.fixed) {
    if (!nc.prebaked) {
      return &FFIFunction::NumericCodecInvoke;
    }
    const aotffi::ReturnPlacement& ret = native_plan_.plan.signature.ret;
    if (ret.kind == aotffi::ReturnKind::kVoid || ret.IsIndirect()) {
      return &FFIFunction::NumericCodecInvokePrebaked<void, false>;
    }
    if (return_type_ == CType::CTYPES_STRUCT) {
      return &FFIFunction::NumericCodecInvokePrebaked<StructReturn, true>;
    }
    return SelectCodecScalarReturn(
      return_type_,
      []<typename R>() noexcept -> napi_callback { return &FFIFunction::NumericCodecInvokePrebaked<R, false>; },
      []() noexcept -> napi_callback { return &FFIFunction::NumericCodecInvokePrebaked<AnyScalarReturn, true>; });
  }
#if (defined(__aarch64__) || defined(_M_ARM64) || defined(__x86_64__) || defined(_M_X64)) && !defined(__ILP32__)
  if (arg_types_.size() == 1) {
    if (arg_types_[0] == CType::CTYPES_STRUCT && !arg_struct_infos_.empty() && arg_struct_infos_[0]) {
      const auto shape = abi::direct::ClassifyAggregate(&arg_struct_infos_[0]->GetLayout(), true);
      if (const napi_callback cb =
            VisitHotNumericPod(shape,
                               [&]<typename Pod>() -> napi_callback {
                                 switch (return_type_) {
                                   case CType::CTYPES_VOID:
                                     return &FFIFunction::NumericCodecUnaryPod<Pod, void>;
                                   case CType::CTYPES_BOOL:
                                     return &FFIFunction::NumericCodecUnaryPod<Pod, bool>;
                                   case CType::CTYPES_INT32:
                                     return &FFIFunction::NumericCodecUnaryPod<Pod, int32_t>;
                                   case CType::CTYPES_DOUBLE:
                                     return &FFIFunction::NumericCodecUnaryPod<Pod, double>;
                                   case CType::CTYPES_FLOAT:
                                     return &FFIFunction::NumericCodecUnaryPod<Pod, float>;
                                   case CType::CTYPES_STRUCT:
                                     return return_struct_info_ && abi::direct::ClassifyAggregate(
                                                                     &return_struct_info_->GetLayout(), false) == shape
                                              ? &FFIFunction::NumericCodecUnaryPod<Pod, Pod>
                                              : nullptr;
                                   default:
                                     return nullptr;
                                 }
                               });
          cb != nullptr) {
        return cb;
      }
    } else if (return_type_ == CType::CTYPES_STRUCT && return_struct_info_) {
      const auto ret_shape = abi::direct::ClassifyAggregate(&return_struct_info_->GetLayout(), false);
      if (const napi_callback cb = VisitHotNumericPod(ret_shape,
                                                      [&]<typename Pod>() -> napi_callback {
                                                        switch (arg_types_[0]) {
                                                          case CType::CTYPES_INT32:
                                                            return &FFIFunction::NumericCodecScalarToPod<int32_t, Pod>;
                                                          case CType::CTYPES_DOUBLE:
                                                            return &FFIFunction::NumericCodecScalarToPod<double, Pod>;
                                                          case CType::CTYPES_FLOAT:
                                                            return &FFIFunction::NumericCodecScalarToPod<float, Pod>;
                                                          default:
                                                            return nullptr;
                                                        }
                                                      });
          cb != nullptr) {
        return cb;
      }
    }
  } else if (arg_types_.size() == 2) {
    if (arg_types_[0] == CType::CTYPES_STRUCT && arg_types_[1] == CType::CTYPES_STRUCT &&
        arg_struct_infos_.size() >= 2 && arg_struct_infos_[0] && arg_struct_infos_[1]) {
      const auto s0 = abi::direct::ClassifyAggregate(&arg_struct_infos_[0]->GetLayout(), true);
      const auto s1 = abi::direct::ClassifyAggregate(&arg_struct_infos_[1]->GetLayout(), true);
      if (s0 == s1) {
        if (const napi_callback cb =
              VisitHotNumericPod(s0,
                                 [&]<typename Pod>() -> napi_callback {
                                   switch (return_type_) {
                                     case CType::CTYPES_VOID:
                                       return &FFIFunction::NumericCodecBinaryPod<Pod, void>;
                                     case CType::CTYPES_BOOL:
                                       return &FFIFunction::NumericCodecBinaryPod<Pod, bool>;
                                     case CType::CTYPES_INT32:
                                       return &FFIFunction::NumericCodecBinaryPod<Pod, int32_t>;
                                     case CType::CTYPES_FLOAT:
                                       return &FFIFunction::NumericCodecBinaryPod<Pod, float>;
                                     case CType::CTYPES_DOUBLE:
                                       return &FFIFunction::NumericCodecBinaryPod<Pod, double>;
                                     case CType::CTYPES_STRUCT:
                                       return return_struct_info_ && abi::direct::ClassifyAggregate(
                                                                       &return_struct_info_->GetLayout(), false) == s0
                                                ? &FFIFunction::NumericCodecBinaryPod<Pod, Pod>
                                                : nullptr;
                                     default:
                                       return nullptr;
                                   }
                                 });
            cb != nullptr) {
          return cb;
        }
      }
    } else if (return_type_ == CType::CTYPES_STRUCT && return_struct_info_ && arg_types_[0] == arg_types_[1]) {
      const auto ret_shape = abi::direct::ClassifyAggregate(&return_struct_info_->GetLayout(), false);
      if (const napi_callback cb =
            VisitHotNumericPod(ret_shape,
                               [&]<typename Pod>() -> napi_callback {
                                 switch (arg_types_[0]) {
                                   case CType::CTYPES_INT32:
                                     return &FFIFunction::NumericCodecBinaryScalarToPod<int32_t, int32_t, Pod>;
                                   case CType::CTYPES_DOUBLE:
                                     return &FFIFunction::NumericCodecBinaryScalarToPod<double, double, Pod>;
                                   case CType::CTYPES_FLOAT:
                                     return &FFIFunction::NumericCodecBinaryScalarToPod<float, float, Pod>;
                                   default:
                                     return nullptr;
                                 }
                               });
          cb != nullptr) {
        return cb;
      }
    }
  }
#endif
  if (return_type_ == CType::CTYPES_STRUCT) {
    return &FFIFunction::NumericCodecInvokeFixed<StructReturn>;
  }
  if (return_type_ == CType::CTYPES_VOID) {
    return &FFIFunction::NumericCodecInvokeFixed<void>;
  }
  return SelectCodecScalarReturn(
    return_type_, []<typename R>() noexcept -> napi_callback { return &FFIFunction::NumericCodecInvokeFixed<R>; },
    []() noexcept -> napi_callback { return &FFIFunction::NumericCodecInvokeFixed<AnyScalarReturn>; });
}

napi_value FFIFunction::ExtraPicInvoke(napi_env env, napi_callback_info info) noexcept {
  void* data = nullptr;
  if (!napi_fast::TryGetData(env, info, data)) [[unlikely]] {
    return napi_fast::RaiseNapiStatusError(env, napi_generic_failure);
  }
  auto* const var = static_cast<ExtraPicVariant*>(data);
  FFIFunction* const self = var->owner;
  ExtraPic* const ep = self->extra_pic_.get();
  if (self->library_ != nullptr && !self->library_->IsLoaded()) [[unlikely]] {
    return GuardNapiCall(env, [&]() -> napi_value { throw Napi::Error::New(env, "Library is closed"); });
  }
  const ActiveLibraryCallScope library_scope(self->library_);
  const CountScope depth_scope(&self->call_depth_);
  const CTypesAddon::ScopelessCallbacks scopeless(self->addon_);
  RawNumericInUseGuard in_use_guard;
  in_use_guard.Enter(ep->ctrl);
  ForeignFault fault;
  const SavedErrorState saved_errors = self->SwapInErrorState();
  InvokeForeign(fault, [&] { var->plan.Invoke(self->fn_ptr_, ep->return_ptr, ep->arg_ptrs.data()); });
  self->CaptureErrorState(saved_errors);
  in_use_guard.Leave();
  if constexpr (kGuardsForeignCalls) {
    if (fault.code != 0) [[unlikely]] {
      return RaiseForeignFault(env, fault);
    }
  }
  return RawReturnScalar(env, self->return_type_, ep->return_ptr);
}

template <typename R>
napi_value FFIFunction::ExtraPicInvokeFixed(napi_env env, napi_callback_info info) noexcept {
  void* data = nullptr;
  if (!napi_fast::TryGetData(env, info, data)) [[unlikely]] {
    return napi_fast::RaiseNapiStatusError(env, napi_generic_failure);
  }
  auto* const var = static_cast<ExtraPicVariant*>(data);
  FFIFunction* const self = var->owner;
  Library* const lib = self->library_;
  if (lib != nullptr && !lib->IsLoaded()) [[unlikely]] {
    return ExtraPicInvoke(env, info);
  }
  ExtraPic* const ep = self->extra_pic_.get();
  RawNumericInUseGuard in_use_guard;
  in_use_guard.Enter(ep->ctrl);
  RawFastCallGuard guard;
  guard.Enter(lib, self->addon_, self->call_depth_);
#if defined(_WIN32) && defined(_MSC_VER)
  ForeignFault fault;
  __try {
    var->plan.fixed(self->fn_ptr_, ep->arg_ptrs.data(), ep->return_ptr);
  } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
    if (fault.code == EXCEPTION_STACK_OVERFLOW) {
      _resetstkoflw();
    }
    guard.Leave();
    in_use_guard.Leave();
    return RaiseForeignFault(env, fault);
  }
#else
  var->plan.fixed(self->fn_ptr_, ep->arg_ptrs.data(), ep->return_ptr);
#endif
  guard.Leave();
  in_use_guard.Leave();
  if constexpr (std::is_void_v<R>) {
    return napi_fast::RawUndefined(env);
  } else if constexpr (std::same_as<R, bool>) {
    return napi_fast::RawBool(env, LoadReturnValue<uint8_t>(ep->return_ptr) != 0);
  } else if constexpr (std::same_as<R, AnyScalarReturn>) {
    return RawReturnScalar(env, self->return_type_, ep->return_ptr);
  } else {
    return RawArithmeticToJS<R>(env, LoadReturnValue<R>(ep->return_ptr));
  }
}

template <typename R, bool NeedsExtract>
napi_value FFIFunction::ExtraPicInvokePrebaked(napi_env env, napi_callback_info info) noexcept {
  void* data = nullptr;
  if (!napi_fast::TryGetData(env, info, data)) [[unlikely]] {
    return napi_fast::RaiseNapiStatusError(env, napi_generic_failure);
  }
  auto* const var = static_cast<ExtraPicVariant*>(data);
  FFIFunction* const self = var->owner;
  Library* const lib = self->library_;
  if (lib != nullptr && !lib->IsLoaded()) [[unlikely]] {
    return ExtraPicInvoke(env, info);
  }
  ExtraPic* const ep = self->extra_pic_.get();
  var->copies[0].fn(var->copies.data());
  RawNumericInUseGuard in_use_guard;
  in_use_guard.Enter(ep->ctrl);
  RawFastCallGuard guard;
  guard.Enter(lib, self->addon_, self->call_depth_);
#if defined(_WIN32) && defined(_MSC_VER)
  ForeignFault fault;
  __try {
    aotffi_call(&var->frame, self->fn_ptr_);
  } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
    if (fault.code == EXCEPTION_STACK_OVERFLOW) {
      _resetstkoflw();
    }
    guard.Leave();
    in_use_guard.Leave();
    return RaiseForeignFault(env, fault);
  }
#else
  aotffi_call(&var->frame, self->fn_ptr_);
#endif
  guard.Leave();
  in_use_guard.Leave();
  if constexpr (NeedsExtract) {
    const aotffi::CallSignature& sig = var->plan.signature;
    aotffi::ExtractReturnValue(sig.ret, var->frame, ep->return_ptr, sig.abi);
  }
  if constexpr (std::is_void_v<R>) {
    return napi_fast::RawUndefined(env);
  } else if constexpr (std::same_as<R, bool>) {
    return napi_fast::RawBool(env, (var->frame.ret_gp[0] & 0xFFu) != 0);
  } else if constexpr (std::same_as<R, float>) {
    return RawArithmeticToJS<float>(env, LoadAs<float>(var->frame.ret_fp[0]));
  } else if constexpr (std::same_as<R, double>) {
    return RawArithmeticToJS<double>(env, LoadAs<double>(var->frame.ret_fp[0]));
  } else if constexpr (std::integral<R>) {
    return RawArithmeticToJS<R>(env, static_cast<R>(var->frame.ret_gp[0]));
  } else {
    return RawReturnScalar(env, self->return_type_, ep->return_ptr);
  }
}

napi_callback FFIFunction::SelectExtraPicInvoker(const ExtraPicVariant& var) const noexcept {
  if (capture_last_error_ || capture_errno_) {
    return &FFIFunction::ExtraPicInvoke;
  }
  if (var.plan.fixed == nullptr) {
    if (!var.prebaked) {
      return &FFIFunction::ExtraPicInvoke;
    }
    const aotffi::ReturnPlacement& ret = var.plan.signature.ret;
    if (ret.kind == aotffi::ReturnKind::kVoid || ret.IsIndirect()) {
      return &FFIFunction::ExtraPicInvokePrebaked<void, false>;
    }
    return SelectCodecScalarReturn(
      return_type_,
      []<typename R>() noexcept -> napi_callback { return &FFIFunction::ExtraPicInvokePrebaked<R, false>; },
      []() noexcept -> napi_callback { return &FFIFunction::ExtraPicInvokePrebaked<AnyScalarReturn, true>; });
  }
  if (return_type_ == CType::CTYPES_VOID) {
    return &FFIFunction::ExtraPicInvokeFixed<void>;
  }
  return SelectCodecScalarReturn(
    return_type_, []<typename R>() noexcept -> napi_callback { return &FFIFunction::ExtraPicInvokeFixed<R>; },
    []() noexcept -> napi_callback { return &FFIFunction::ExtraPicInvokeFixed<AnyScalarReturn>; });
}

Napi::Value FFIFunction::CallFromInfo(const Napi::CallbackInfo& info, TypedExtras typed) {
  if (errcheck_callback_.IsEmpty()) [[likely]] {
    return InvokeCall<Napi::CallbackInfo, false>(info, nullptr, typed);
  }
  const Napi::Function errcheck = SnapshotErrcheck();
  return InvokeCall(info, errcheck.IsEmpty() ? nullptr : &errcheck, typed);
}

Napi::Value FFIFunction::CallChecked(const Napi::CallbackInfo& info) {
  std::unique_ptr<StructExtras> structs;
  const TypedExtras typed = TakeTypedExtras(structs, std::max(info.Length(), size_t{1}) - 1);
  if (info.Length() < 1 || !info[0].IsFunction()) {
    throw Napi::TypeError::New(info.Env(), "a result handler function is required");
  }
  const FunctionArguments args{info, 1};
  const Napi::Function errcheck = info[0].As<Napi::Function>();
  return InvokeCall(args, &errcheck, typed);
}

Napi::Value FFIFunction::FastCheckedCall(const Napi::CallbackInfo& info) {
  return static_cast<FFIFunction*>(info.Data())->CallChecked(info);
}

Napi::Value FFIFunction::MakeCheckedCall(const Napi::CallbackInfo& info) {
  const Napi::Env env = info.Env();
  Napi::Function call = Napi::Function::New<&FFIFunction::FastCheckedCall>(env, "_callWithErrcheck", this);
  const auto owner = Napi::PropertyDescriptor::Value("_ffiFunction", Value(), napi_default);
  call.DefineProperty(owner);
  // Senza stringhe temporanee il wrapper può applicare l'hook pubblico in JS,
  // evitando un secondo passaggio N-API e senza eseguire l'errcheck raw.
  if (simple_call_ && arg_types_.size() <= 3 && !has_string_args_) {
    napi_callback entry = SelectUnarySameCall(true);
    if (entry == nullptr) {
      entry = SelectBinarySameCall(true);
    }
    if (entry == nullptr) {
      entry = arg_types_.size() <= 2 ? &FastCall<2, true> : &FastCall<4, true>;
    }
    const auto direct = napi_fast::NewFunction(env, "call", entry, this);
    direct.DefineProperty(owner);
    call.DefineProperty(Napi::PropertyDescriptor::Value("direct", direct));
    if (library_) {
      call.DefineProperty(Napi::PropertyDescriptor::Value("scope", library_->ResultScope(env)));
    }
  }
  return call;
}

template <typename Args, bool HasErrcheck>
  requires(std::same_as<Args, Napi::CallbackInfo> || std::same_as<Args, FunctionArguments>)
Napi::Value FFIFunction::InvokeCall(const Args& args, const Napi::Function* errcheck, TypedExtras typed) {
  if (simple_call_ && typed.structs == nullptr && args.Length() >= arg_types_.size()) [[likely]] {
    if (Napi::Value result; SimpleCall<Args, HasErrcheck>(args, result, errcheck, nullptr, typed)) [[likely]] {
      return result;
    }
  }
  return CallArguments(FunctionArguments{args}, errcheck, typed);
}

// ============================================================================
// Ingressi Node-API veloci (FastCall, FastEntry, SimpleCall e specializzazioni)
// ============================================================================

// Ingresso veloce di fn.call per i casi semplici: lettura argomenti su stack
// e SimpleCall diretta. Il resto (più argomenti, errcheck, rientranza) passa
// a CallFromInfo, che rilegge gli argomenti. Fuori da
// node-addon-api, quindi le eccezioni C++ si convertono qui come in
// details::WrapCallback (NODE_ADDON_API_CPP_EXCEPTIONS_ALL).
template <size_t Capacity, bool PublicCheck>
napi_value FFIFunction::FastCall(napi_env env, napi_callback_info info) {
  return GuardNapiCall(env, [&]() -> napi_value {
    // napi_get_cb_info scrive undefined in tutti gli slot oltre argc: la prima
    // lettura ne ha quanti gli argomenti dichiarati, oltre si rilegge tutto.
    std::array<napi_value, Capacity> argv;
    size_t argc = 0;
    void* data = nullptr;
    if (!napi_fast::GetArguments(env, info, argv, argc, data)) [[unlikely]] {
      return nullptr;
    }
    FFIFunction* self = static_cast<FFIFunction*>(data);
    std::unique_ptr<StructExtras> structs;
    const TypedExtras typed = self->TakeTypedExtras(structs, argc);
    if (self->simple_call_ && argc >= self->arg_types_.size() && (PublicCheck || self->errcheck_callback_.IsEmpty()) &&
        argc <= kMaxSimpleArgs && typed.structs == nullptr) [[likely]] {
      std::array<napi_value, kMaxSimpleArgs> all;
      napi_value* values = argv.data();
      if (argc > argv.size()) [[unlikely]] {
        if (!napi_fast::GetArguments(env, info, std::span(all).first(argc), argc, data)) [[unlikely]] {
          return nullptr;
        }
        values = all.data();
      }
      if (Napi::Value result; self->SimpleCall<RawArguments, false>(RawArguments{Napi::Env(env), values, argc}, result,
                                                                    nullptr, nullptr, typed)) [[likely]] {
        return result;
      }
    }
    if constexpr (PublicCheck) {
      return self->InvokeCall<Napi::CallbackInfo, false>(Napi::CallbackInfo(env, info), nullptr, typed);
    } else {
      if (typed.structs != nullptr) [[unlikely]] {
        return self->StructExtrasCall(env, info, argv, argc, typed);
      }
      return self->CallFromInfo(Napi::CallbackInfo(env, info), typed);
    }
  });
}

// Puntatore letto secondo il suggerimento della sua posizione (pointer_hints_):
// false se il valore è di un altro tipo. Fuori linea: il percorso delle viste
// per c_void_p, che non usa suggerimenti, resta compatto.
CTYPES_NOINLINE bool FFIFunction::HintedPointer(const Napi::Value& val,
                                                CType type,
                                                PointerHint hint,
                                                void*& ptr,
                                                bool& memory) {
  switch (hint) {
    case PointerHint::kView:
      ptr = napi_fast::TryViewData(val);
      memory = ptr != nullptr;
      return memory;
    case PointerHint::kBigInt:
      if (uint64_t bits; napi_fast::TryBigIntWord(val, bits)) {
        ptr = reinterpret_cast<void*>(static_cast<uintptr_t>(bits));
        return true;
      }
      return false;
    case PointerHint::kNumber:
      if (double number; napi_fast::TryDouble(val, number)) {
        ptr = reinterpret_cast<void*>(AddressFromNumber(val, number, type));
        return true;
      }
      return false;
    case PointerHint::kNullish: {
      const napi_valuetype kind = val.Type();
      ptr = nullptr;
      return kind == napi_null || kind == napi_undefined;
    }
    default:
      return false;
  }
}

template <size_t Capacity, int ShortArity, typename T>
napi_value FFIFunction::FastEntry(napi_env env, napi_callback_info info) noexcept {
  return GuardNapiCall(env, [&]() -> napi_value {
    std::array<napi_value, Capacity> argv;
    size_t argc = 0;
    void* data = nullptr;
    if (!napi_fast::GetArguments(env, info, argv, argc, data)) [[unlikely]] {
      return nullptr;
    }
    FFIFunction* self = static_cast<FFIFunction*>(data);
    if (!self->entry_defer_ && argc >= self->arg_types_.size() && self->errcheck_callback_.IsEmpty()) [[likely]] {
      if constexpr (ShortArity >= 0) {
        static_assert(std::is_arithmetic_v<T>);
        bool needs_js = false;
        if (argc == ShortArity && self->call_depth_ == 0) {
          const LibraryCallScope library_scope(self->library_, env);
          T arg = 0;
          bool ready = true;
          if constexpr (ShortArity == 1) {
            const Napi::Value val(env, argv[0]);
            if constexpr (std::same_as<T, bool>) {
              ready = napi_fast::TryBool(val, arg);
              if (!ready) {
                if (IsObjectLike(val)) {
                  needs_js = true;
                } else {
                  // Verità di Python per un number (NaN è vero).
                  double number;
                  arg = napi_fast::TryDouble(val, number) ? NumberTruth(number) : val.ToBoolean().Value();
                  ready = true;
                }
              }
            } else {
              double number;
              ready = napi_fast::TryDouble(val, number);
              if constexpr (std::floating_point<T>) {
                if (ready) {
                  arg = static_cast<T>(number);
                } else if (IsObjectLike(val)) {
                  needs_js = true;
                } else {
                  try {
                    // Per i reali un BigInt va arrotondato, non troncato a 64 bit.
                    arg = static_cast<T>(DoubleArgSlow(val));
                  } catch (const Napi::Error& e) {
                    throw ArgumentErrorFor(env, 0, e);
                  }
                  ready = true;
                }
              } else if (ready) {
                try {
                  if constexpr (sizeof(T) == sizeof(uint64_t)) {
                    arg = static_cast<T>(Int64FromNumber(val, number));
                  } else if constexpr (std::is_unsigned_v<T>) {
                    arg = static_cast<T>(Uint32FromNumber(val, number));
                  } else {
                    arg = static_cast<T>(Int32FromNumber(val, number));
                  }
                } catch (const Napi::Error& e) {
                  throw ArgumentErrorFor(env, 0, e);
                }
              } else {
                const auto kind = val.Type();
                if (kind == napi_bigint) {
                  bool lossless;
                  arg = static_cast<T>(val.As<Napi::BigInt>().Uint64Value(&lossless));
                  ready = true;
                } else if (kind == napi_boolean) {
                  arg = static_cast<T>(val.As<Napi::Boolean>().Value());
                  ready = true;
                } else {
                  needs_js = kind == napi_object || kind == napi_function;
                }
              }
            }
          }
          if (ready) {
            const CountScope depth(&self->call_depth_);
            const CTypesAddon::ScopelessCallbacks callbacks(self->addon_);
            const auto saved = self->SwapInErrorState();
            // c_bool passa come uint8_t (stessa ABI): la funzione C può
            // restituire un byte diverso da 0/1, che come bool C++ non è valido.
            using CallT = std::conditional_t<std::same_as<T, bool>, uint8_t, T>;
            CallT out{};
            ForeignFault fault;
            if constexpr (ShortArity == 0) {
              out = InvokeForeign(fault, [](void* fn) { return reinterpret_cast<CallT (*)()>(fn)(); }, self->fn_ptr_);
            } else {
              out = InvokeForeign(
                fault, [](void* fn, CallT value) { return reinterpret_cast<CallT (*)(CallT)>(fn)(value); },
                self->fn_ptr_, static_cast<CallT>(arg));
            }
            self->CaptureErrorState(saved);
            ThrowIfForeignFault(env, fault);
            if constexpr (std::same_as<T, bool>) {
              return Napi::Boolean::New(env, out != 0);
            } else if constexpr (std::floating_point<T>) {
              return Napi::Number::New(env, static_cast<double>(out));
            } else if constexpr (sizeof(T) == sizeof(uint64_t)) {
              return Napi::BigInt::New(env, out);
            } else if constexpr (std::is_unsigned_v<T>) {
              return napi_fast::Uint32(env, out);
            } else {
              return napi_fast::Int32(env, out);
            }
          }
        }
        if (needs_js) {
          // Il getter JS può chiudere la libreria: chiamarlo fuori da library_scope.
          return self->CallEntryFallback(env, info);
        }
      }
      bool needs_js = argc > kMaxSimpleArgs;
      if (!needs_js) [[likely]] {
        std::array<napi_value, kMaxSimpleArgs> all;
        napi_value* values = argv.data();
        if (argc > argv.size()) [[unlikely]] {
          if (!napi_fast::GetArguments(env, info, std::span(all).first(argc), argc, data)) [[unlikely]] {
            return nullptr;
          }
          values = all.data();
        }
        if (Napi::Value result; self->SimpleCall<RawArguments, false, true>(RawArguments{Napi::Env(env), values, argc},
                                                                            result, nullptr, &needs_js)) [[likely]] {
          return result;
        }
      }
      // Nessun argomento da convertire in JS (chiamata rientrante) e nessun
      // argomento che richieda il wrapper JS (oggetti, o valori non stringa/
      // nullish per c_char_p / c_wchar_p): il percorso nativo generale.
      if (!needs_js) {
        const Napi::CallbackInfo call(env, info);
        if (!self->NeedsEntryFallback(call)) {
          return self->CallFromInfo(call);
        }
      }
    }
    return self->CallEntryFallback(env, info);
  });
}

bool FFIFunction::NeedsEntryFallback(const Napi::CallbackInfo& info) const {
  const size_t argc = info.Length();
  const size_t declared = arg_types_.size();
  for (size_t i = 0; i < argc; i++) {
    const Napi::Value val = info[i];
    const napi_valuetype kind = val.Type();
    if (kind == napi_object || kind == napi_function) {
      return true;
    }
    if (i < declared) {
      if (arg_types_[i] == CType::CTYPES_STRING || arg_types_[i] == CType::CTYPES_WSTRING) {
        if (kind != napi_string && kind != napi_null && kind != napi_undefined) {
          return true;
        }
      } else if (arg_types_[i] == CType::CTYPES_POINTER) {
        if (kind != napi_null && kind != napi_undefined && kind != napi_bigint) {
          return true;
        }
      }
    }
  }
  return false;
}

// Il wrapper JS con this e argomenti della chiamata.
napi_value FFIFunction::CallEntryFallback(napi_env env, napi_callback_info info) {
  const Napi::CallbackInfo call(env, info);
  // Gli argomenti sullo stack (fino a kMaxSimpleArgs), senza allocazioni.
  const size_t argc = call.Length();
  std::array<napi_value, kMaxSimpleArgs> inline_args;
  std::vector<napi_value> heap_args;
  napi_value* args = inline_args.data();
  if (argc > inline_args.size()) [[unlikely]] {
    heap_args.resize(argc);
    args = heap_args.data();
  }
  for (size_t i = 0; i < argc; i++) {
    args[i] = call[i];
  }
  Napi::Function fallback = entry_fallback_.Value();
  if (fallback.IsEmpty()) [[unlikely]] {
    throw Napi::Error::New(env, "function wrapper is no longer available");
  }
  return fallback.Call(call.This(), argc, args);
}

Napi::Value FFIFunction::MakeEntry(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (!simple_call_ || info.Length() < 1 || !info[0].IsFunction()) {
    return env.Undefined();
  }
  const Napi::Function fallback = info[0].As<Napi::Function>();
  const std::string name =
    info.Length() > 1 && info[1].IsString() ? info[1].As<Napi::String>().Utf8Value() : EnsureName();
  entry_allow_fixed_box_ = info.Length() < 3 || info[2].IsUndefined() || info[2].ToBoolean().Value();
  const size_t declared = arg_types_.size();
  // Senza argtypes (declared == 0) la funzione è dedotta/variadica: legge fino a
  // 16 argomenti nella prima napi_get_cb_info invece di chiamarla due volte.
  const napi_callback default_callback = declared == 0               ? &FFIFunction::FastEntry<16>
                                         : declared <= 2             ? &FFIFunction::FastEntry<2>
                                         : declared <= 4             ? &FFIFunction::FastEntry<4>
                                         : declared <= kFastCallArgs ? &FFIFunction::FastEntry<kFastCallArgs>
                                         : declared <= 16            ? &FFIFunction::FastEntry<16>
                                                                     : &FFIFunction::FastEntry<kMaxSimpleArgs>;
  // Precedenza esatta: 1) NullaryEntry<T> -> 2) InferredEntry / UnaryStringEntry -> 3) altri scalar / mixed.
  napi_callback callback = SelectNullaryFastEntry(default_callback);
  if (callback == default_callback) {
    callback = SelectPointerFastEntry(default_callback);
  }
  if (callback == default_callback) {
    callback = SelectScalarFastEntry(default_callback);
  }
  Napi::Function entry = napi_fast::NewFunction(env, name.c_str(), callback, this);
  // La funzione d'ingresso tiene vivi l'istanza nativa e il wrapper JS.
  const std::array<napi_property_descriptor, 2> entry_props = {{
    {"_ffiFunction", nullptr, nullptr, nullptr, nullptr, Value(), napi_default, nullptr},
    {"_fallback", nullptr, nullptr, nullptr, nullptr, fallback, napi_default, nullptr},
  }};
  napi_fast::DefineProperties(env, entry, entry_props);
  entry_fallback_ = Napi::Weak(fallback);
  return entry;
}

// Nasconde il `call` del prototipo (InstanceMethod) con una funzione propria
// dell'istanza, con `this` come dato N-API. InstanceMethod risolve l'istanza
// con napi_unwrap(info.This()), una ricerca di proprietà V8 completa che era
// circa 1/3 del costo di una chiamata semplice. La funzione tiene un riferimento
// forte all'oggetto wrapper, quindi l'istanza nativa sopravvive a ogni
// riferimento a `call` staccato dall'oggetto.
void FFIFunction::InstallFastCall(Napi::Env env) {
  static_assert(kMaxSimpleStructReturn >= abi::kMaxDirectAggregateSize);
  Napi::Object self = Value();
  const size_t declared = arg_types_.size();
  const napi_callback default_callback = declared <= 2               ? &FFIFunction::FastCall<2>
                                         : declared <= 4             ? &FFIFunction::FastCall<4>
                                         : declared <= kFastCallArgs ? &FFIFunction::FastCall<kFastCallArgs>
                                         : declared <= 16            ? &FFIFunction::FastCall<16>
                                                                     : &FFIFunction::FastCall<kMaxSimpleArgs>;
  napi_callback aux_callback = nullptr;
  const char* aux_name = nullptr;
  napi_callback callback = SelectDirectCallEntry(default_callback, aux_callback, aux_name);
  if (callback == default_callback) {
    if (const napi_callback unary = SelectUnarySameCall(false); unary != nullptr) {
      callback = unary;
    } else if (const napi_callback binary = SelectBinarySameCall(false); binary != nullptr) {
      callback = binary;
    }
  }
  Napi::Function fast_call = napi_fast::NewFunction(env, "call", callback, this);
  const napi_property_descriptor owner_prop = {"_ffiFunction", nullptr, nullptr,      nullptr,
                                               nullptr,        self,    napi_default, nullptr};
  napi_fast::DefineProperties(env, fast_call, std::span(&owner_prop, 1));
  Napi::Function exposed_call = MakeNumericCall(env, fast_call);
  if (exposed_call.IsEmpty()) {
    exposed_call = fast_call;
  } else {
    napi_fast::DefineProperties(env, exposed_call, std::span(&owner_prop, 1));
  }
  const Napi::Function set_typed = napi_fast::NewFunction(env, "_setTypedExtras", &FFIFunction::SetTypedExtras, this);
  const auto writable_cfg = static_cast<napi_property_attributes>(napi_writable | napi_configurable);
  if (aux_callback != nullptr) {
    Napi::Function aux_fn = napi_fast::NewFunction(env, aux_name, aux_callback, this);
    napi_fast::DefineProperties(env, aux_fn, std::span(&owner_prop, 1));
    const std::array<napi_property_descriptor, 3> self_props = {{
      {"call", nullptr, nullptr, nullptr, nullptr, exposed_call, writable_cfg, nullptr},
      {"_setTypedExtras", nullptr, nullptr, nullptr, nullptr, set_typed, napi_default, nullptr},
      {aux_name, nullptr, nullptr, nullptr, nullptr, aux_fn, napi_default, nullptr},
    }};
    napi_fast::DefineProperties(env, self, self_props);
  } else {
    const std::array<napi_property_descriptor, 2> self_props = {{
      {"call", nullptr, nullptr, nullptr, nullptr, exposed_call, writable_cfg, nullptr},
      {"_setTypedExtras", nullptr, nullptr, nullptr, nullptr, set_typed, napi_default, nullptr},
    }};
    napi_fast::DefineProperties(env, self, self_props);
  }
}

CTYPES_NOINLINE bool FFIFunction::CopyWideToScratch(const Napi::Value& val,
                                                    size_t arg_index,
                                                    uint8_t* slot,
                                                    size_t& heap_offset,
                                                    uint32_t& long_strings) {
  if (heap_offset == 0) {
    scratch_.Reset();
  }
  const std::optional<size_t> utf16_len = napi_fast::Utf16LengthIfString(val);
  if (!utf16_len) {
    return false;
  }
  const size_t aligned = (heap_offset + alignof(wchar_t) - 1) & ~(alignof(wchar_t) - 1);
  constexpr size_t kPerUnitBytes =
    sizeof(wchar_t) == sizeof(char16_t) ? sizeof(wchar_t) : sizeof(wchar_t) + sizeof(char16_t);
  if (*utf16_len >= (std::numeric_limits<size_t>::max() - aligned) / kPerUnitBytes) [[unlikely]] {
    return false;
  }
  const size_t wide_bytes = (*utf16_len + 1) * sizeof(wchar_t);
  std::vector<char>& buffer = scratch_.strings;
  if constexpr (sizeof(wchar_t) == sizeof(char16_t)) {
    const size_t needed = aligned + wide_bytes;
    if (buffer.size() < needed) {
      buffer.reserve(needed);
      buffer.resize(needed);
    }
    auto* const dest = reinterpret_cast<char16_t*>(buffer.data() + aligned);
    const size_t copied = napi_fast::CopyUtf16Exact(val.As<Napi::String>(), std::span(dest, *utf16_len + 1));
    static_assert(sizeof(aligned) == sizeof(void*));
    if ((copied + 1) * sizeof(wchar_t) <= kInlineStringBufferSize) {
      long_string_hints_ &= ~(1u << arg_index);
    } else {
      long_string_hints_ |= 1u << arg_index;
    }
    memcpy(slot, &aligned, sizeof(aligned));
    long_strings |= 1u << arg_index;
    heap_offset = aligned + (copied + 1) * sizeof(wchar_t);
    return true;
  } else {
    const size_t units_offset = aligned + wide_bytes;
    const size_t needed = units_offset + (*utf16_len + 1) * sizeof(char16_t);
    if (buffer.size() < needed) {
      buffer.reserve(needed);
      buffer.resize(needed);
    }
    auto* const units = reinterpret_cast<char16_t*>(buffer.data() + units_offset);
    const size_t copied = napi_fast::CopyUtf16Exact(val.As<Napi::String>(), std::span(units, *utf16_len + 1));
    auto* const dest = reinterpret_cast<wchar_t*>(buffer.data() + aligned);
    const size_t written = Utf16ToWide(std::u16string_view(units, copied), std::span(dest, *utf16_len + 1));
    static_assert(sizeof(aligned) == sizeof(void*));
    if ((copied + 1) * sizeof(wchar_t) <= kInlineStringBufferSize) {
      long_string_hints_ &= ~(1u << arg_index);
    } else {
      long_string_hints_ |= 1u << arg_index;
    }
    memcpy(slot, &aligned, sizeof(aligned));
    long_strings |= 1u << arg_index;
    heap_offset = aligned + (written + 1) * sizeof(wchar_t);
    return true;
  }
}

// c_wchar_p di SimpleCall: stringa corta in inline_strings_ o stringa lunga in
// scratch_.strings (senza rientro nel wrapper JS); null e undefined sono NULL.
// false, senza effetti, per oggetti/Buffer/numeri che vanno al wrapper JS / Call().
CTYPES_NOINLINE bool FFIFunction::InlineWideArgument(const Napi::Value& val,
                                                     size_t arg_index,
                                                     uint8_t* slot,
                                                     size_t& string_offset,
                                                     size_t& heap_offset,
                                                     uint32_t& long_strings) {
  if ((long_string_hints_ & (1u << arg_index)) != 0) {
    if (CopyWideToScratch(val, arg_index, slot, heap_offset, long_strings)) {
      return true;
    }
    const napi_valuetype kind = val.Type();
    if (kind != napi_null && kind != napi_undefined) {
      return false;
    }
    StoreArgument(slot, static_cast<void*>(nullptr));
    return true;
  }
  const size_t offset = (string_offset + alignof(wchar_t) - 1) & ~(alignof(wchar_t) - 1);
  const size_t capacity = offset < kInlineStringBufferSize ? (kInlineStringBufferSize - offset) / sizeof(wchar_t) : 0;
  wchar_t* const dest = reinterpret_cast<wchar_t*>(inline_strings_.data() + offset);
  bool is_string = false;
  if constexpr (sizeof(wchar_t) == sizeof(char16_t)) {
    if (const std::optional<size_t> copied =
          napi_fast::TryCopyUtf16IfString(val, std::span(reinterpret_cast<char16_t*>(dest), capacity), is_string)) {
      string_offset = offset + (*copied + 1) * sizeof(wchar_t);
      StoreArgument(slot, static_cast<void*>(dest));
      return true;
    }
  } else {
    // Le unità UTF-16 sono almeno quanti i wchar_t che ne derivano.
    std::array<char16_t, kInlineStringBufferSize / sizeof(wchar_t)> units;
    if (const std::optional<size_t> copied =
          napi_fast::TryCopyUtf16IfString(val, std::span(units).first(capacity), is_string)) {
      const size_t written = Utf16ToWide(std::u16string_view(units.data(), *copied), std::span(dest, capacity));
      string_offset = offset + (written + 1) * sizeof(wchar_t);
      StoreArgument(slot, static_cast<void*>(dest));
      return true;
    }
  }
  if (is_string) {
    return CopyWideToScratch(val, arg_index, slot, heap_offset, long_strings);
  }
  const napi_valuetype kind = val.Type();
  if (kind != napi_null && kind != napi_undefined) {
    return false;
  }
  StoreArgument(slot, static_cast<void*>(nullptr));
  return true;
}

std::optional<size_t> FFIFunction::CopyStringToScratch(const Napi::Value& val, size_t heap_offset) {
  if (heap_offset == 0) {
    scratch_.Reset();
  }
  std::vector<char>& buffer = scratch_.strings;
  if (buffer.size() >= heap_offset + napi_fast::kMaxUtf8CharBytes + 2) {
    bool is_string = false;
    if (const auto copied = napi_fast::TryCopyUtf8IfString(val, std::span(buffer).subspan(heap_offset), is_string)) {
      return copied;
    }
    if (!is_string) {
      return std::nullopt;
    }
  }
  const std::optional<size_t> length = napi_fast::Utf8LengthIfString(val);
  if (!length) {
    return std::nullopt;
  }
  const size_t needed = heap_offset + *length + napi_fast::kMaxUtf8CharBytes + 2;
  if (buffer.size() < needed) {
    // resize da solo può arrotondare la capacità oltre il limite di Reset.
    buffer.reserve(needed);
    buffer.resize(needed);
  }
  return napi_fast::TryCopyUtf8Into(val.As<Napi::String>(), std::span(buffer).subspan(heap_offset));
}

// Il convertitore JS riceve solo gli argomenti extra e scrive nella memoria
// condivisa i valori C; un getter di _buffer può rientrare anche da un altro binding.
template <ArgumentList Args>
std::optional<TypedExtras> FFIFunction::ConvertEntryExtras(const Args& info,
                                                           size_t argc,
                                                           size_t expected_argc,
                                                           std::span<uint64_t, TypedExtras::kMaxPositions> snapshot) {
  const size_t count = argc - expected_argc;
  if (count > snapshot.size() || addon_ == nullptr || addon_->entry_conversion_depth != 0 ||
      addon_->entry_extras_bits == nullptr || addon_->entry_extras_converter.IsEmpty()) {
    return std::nullopt;
  }
  const Napi::Env env = info.Env();
  const napi_value* extra_argv = nullptr;
  std::array<napi_value, kMaxSimpleArgs> extras;
  if constexpr (std::same_as<Args, RawArguments>) {
    extra_argv = info.argv + expected_argc;
  } else {
    for (size_t i = 0; i < count; i++) {
      extras[i] = info[expected_argc + i];
    }
    extra_argv = extras.data();
  }
  napi_value raw_code = nullptr;
  const CountScope converting(&addon_->entry_conversion_depth);
  if (!napi_fast::CallFunction(env, napi_fast::Undefined(env), addon_->entry_extras_converter.Value(), count,
                               extra_argv, raw_code)) {
    if (env.IsExceptionPending()) {
      throw env.GetAndClearPendingException();
    }
    return std::nullopt;
  }
  double number = 0;
  if (!napi_fast::TryDouble(Napi::Value(env, raw_code), number) || !(number >= 0) || number >= 0x1p53) {
    return std::nullopt;
  }
  std::memcpy(snapshot.data(), addon_->entry_extras_bits, count * sizeof(uint64_t));
  return TypedExtras{static_cast<uint64_t>(number), std::as_bytes(snapshot).data()};
}

// Percorso MRU speculativo per chiamate dedotte/variadiche monomorfiche:
// fuori linea così da non appesantire SimpleCall quando num_extra == 0;
// scrive gli argomenti direttamente nel frame senza slots[], AcquireExtraCall
// o la seconda copia slots -> frame_words.
template <ArgumentList Args, bool HasErrcheck, bool Entry>
CTYPES_NOINLINE bool FFIFunction::TryExtraFrameCall(Napi::Env env,
                                                    const Args& info,
                                                    size_t argc,
                                                    size_t expected_argc,
                                                    Napi::Value& result,
                                                    const Napi::Function* errcheck,
                                                    TypedExtras typed,
                                                    std::span<uint64_t, TypedExtras::kMaxPositions>* entry_snapshot,
                                                    TypedExtras* out_typed,
                                                    bool* out_convert_failed) {
  if (scalar_as_buffer_ || !IsDirectScalarReturn(return_type_)) {
    return false;
  }
  const size_t num_extra = argc - expected_argc;
  ExtraCallCache* const mru = last_extra_cache_;
  if (mru == nullptr || !mru->valid || !mru->prepared || mru->total_args != argc || mru->extra_count != num_extra ||
      !mru->plan.signature.CanDirectFrame()) {
    return false;
  }
  aotffi::DirectCallFrame df;
  aotffi::InitDirectFrame(mru->plan.signature, df);
  const CountScope cache_scope(&mru->in_use);
  const CountScope depth_scope(&call_depth_);
  uint32_t memory_args = 0;
  for (size_t i = 0; i < expected_argc; i++) {
    uint8_t* const slot = mru->plan.signature.DirectAt(df, i);
    const Napi::Value val = info[i];
    const CType type = arg_types_[i];
    if (IsNumericCType(type)) {
      if (double number; napi_fast::TryDouble(val, number)) [[likely]] {
        if (type == CType::CTYPES_INT32) {
          if (int32_t v; TryExactInt(number, v)) [[likely]] {
            StoreDirectFrameSlot(df, slot, v);
            continue;
          }
        }
        try {
          MarshalDirectFrameNumber(val, number, type, df, slot);
        } catch (const Napi::Error& e) {
          throw ArgumentErrorFor(env, i, e);
        }
        continue;
      }
      if constexpr (Entry) {
        if (entry_allow_fixed_box_ && TryStoreBoxedFixedToDirectFrame(env, BoxArena(), val, type, df, slot)) {
          continue;
        }
      }
    } else if (type == CType::CTYPES_BOOL) {
      if (bool b = false; napi_fast::TryBool(val, b)) [[likely]] {
        StoreDirectFrameSlot(df, slot, static_cast<uint8_t>(b ? 1 : 0));
        continue;
      }
      if constexpr (Entry) {
        if (entry_allow_fixed_box_ && TryStoreBoxedFixedToDirectFrame(env, BoxArena(), val, type, df, slot)) {
          continue;
        }
      }
    } else if constexpr (!Entry) {
      if (type == CType::CTYPES_POINTER) {
        void* ptr = nullptr;
        bool memory = false;
        if (ResolveHintedPointer(val, pointer_hints_[i], ptr, memory)) [[likely]] {
          StoreArgument(slot, ptr);
          memory_args |= memory ? 1u << i : 0u;
          continue;
        }
      }
    }
    return false;
  }
  if constexpr (Entry) {
    if (typed.code == 0 && mru->needs_typed_extras && entry_snapshot != nullptr) {
      if (entry_convert_skip_ != 0) {
        return false;
      }
      const std::optional<TypedExtras> converted = ConvertEntryExtras(info, argc, expected_argc, *entry_snapshot);
      if (!converted) {
        if (out_convert_failed != nullptr) {
          *out_convert_failed = true;
        }
        return false;
      }
      entry_convert_window_ = 0;
      typed = *converted;
      if (out_typed != nullptr) {
        *out_typed = typed;
      }
    }
  }
  if (typed.code == 0 && !mru->needs_typed_extras) {
    for (size_t i = expected_argc; i < argc; i++) {
      double number = 0;
      int32_t value = 0;
      if (!napi_fast::TryDouble(info[i], number) || !TryExactInt(number, value)) {
        return false;
      }
      StoreDirectFrameSlot(df, mru->plan.signature.DirectAt(df, i), value);
    }
  } else {
    for (size_t i = expected_argc; i < argc; i++) {
      uint8_t* const slot = mru->plan.signature.DirectAt(df, i);
      const Napi::Value val = info[i];
      if (const CType declared = typed.At(i - expected_argc, expected_argc); declared != CType::CTYPES_VOID) {
        if (declared != mru->extra_types[i - expected_argc]) {
          return false;
        }
        if (typed.bits != nullptr) {
          StoreTypedExtraBitsToDirectFrame(typed.bits + sizeof(uint64_t) * (i - expected_argc), declared, df, slot);
          continue;
        }
        if (StoreTypedExtra(val, declared, slot)) [[likely]] {
          continue;
        }
        return false;
      }
      if (double number; napi_fast::TryDouble(val, number)) [[likely]] {
        const CType type = VariadicNumberType(number);
        if (type == mru->extra_types[i - expected_argc]) [[likely]] {
          StoreVariadicNumber(number, slot);
          continue;
        }
      }
      return false;
    }
  }
  const uint64_t epoch = CallbackEpoch();
  alignas(8) std::array<std::byte, 8> out{};
  ForeignFault fault;
  {
    const CTypesAddon::ScopelessCallbacks scopeless(addon_);
    const SavedErrorState saved_errors = SwapInErrorState();
    InvokeForeign(fault, aotffi::DirectFrameInvoker{}, &mru->plan.signature, &df, fn_ptr_, out.data());
    CaptureErrorState(saved_errors);
  }
  ThrowIfForeignFault(env, fault);
  if (CallbackEpoch() != epoch && memory_args != 0) [[unlikely]] {
    ThrowIfArgumentDetached(info, memory_args);
  }
  result = ReturnScalar(env, return_type_, out.data());
  if constexpr (HasErrcheck) {
    if (errcheck != nullptr) [[unlikely]] {
      result = ApplyErrcheck(env, result, FunctionArguments{info}, *errcheck);
    }
  }
  return true;
}

// Firme semplici (simple_call_): slot e risultato sullo stack, senza
// CallContext o scratch. Le stringhe corte vanno nel buffer
// inline dell'istanza, come in Call(); una stringa che non ci sta e le chiamate
// rientranti passano a Call() prima di qualunque effetto.
template <ArgumentList Args, bool HasErrcheck, bool Entry, bool WithStructExtras, bool CheckExtraFrame>
bool FFIFunction::SimpleCall(const Args& info,
                             Napi::Value& result,
                             const Napi::Function* errcheck,
                             bool* needs_js,
                             TypedExtras typed) {
  // Funzione d'ingresso: un argomento che solo il wrapper JS sa convertire.
  const auto defer = [needs_js] {
    if (needs_js != nullptr) {
      *needs_js = true;
    }
    return false;
  };
  // Chiamata rientrante: il buffer inline delle stringhe è della chiamata esterna.
  if (call_depth_ != 0) [[unlikely]] {
    return false;
  }
  const size_t argc = info.Length();
  const size_t expected_argc = arg_types_.size();
  if (argc > kMaxSimpleArgs) [[unlikely]] {
    return false;
  }
  Napi::Env env = info.Env();
  const LibraryCallScope library_scope(library_, env);
  const size_t num_extra = argc - expected_argc;
  std::array<uint64_t, TypedExtras::kMaxPositions> entry_snapshot;
  bool entry_convert_failed = false;
  // La firma in cache di TryExtraFrameCall non ha strutture extra.
  if constexpr (!WithStructExtras && CheckExtraFrame) {
    if (num_extra != 0) {
      std::span<uint64_t, TypedExtras::kMaxPositions> snap_span(entry_snapshot);
      if (TryExtraFrameCall<Args, HasErrcheck, Entry>(env, info, argc, expected_argc, result, errcheck, typed,
                                                      Entry ? &snap_span : nullptr, Entry ? &typed : nullptr,
                                                      Entry ? &entry_convert_failed : nullptr)) {
        return true;
      }
    }
  }
  // Marca la chiamata in corso prima del marshalling: InferVariadic può
  // eseguire getter JS che richiamano questa stessa funzione in modo rientrante,
  // e senza il flag sovrascriverebbero inline_strings_ / scratch_.strings.
  const CountScope depth_scope(&call_depth_);
  alignas(16) std::array<uint64_t, kMaxSimpleArgs*(ARG_SLOT_SIZE / sizeof(uint64_t))> slots;
  std::array<void*, kMaxSimpleArgs> values;
  // Argomenti variadici (oltre argtypes): tipo dedotto dal valore, come Call().
  std::array<CType, kMaxSimpleArgs> extra_types;
  // Argomento extra `index` passato come struttura (solo con WithStructExtras).
  const auto struct_extra = [&]([[maybe_unused]] size_t index) {
    if constexpr (WithStructExtras) {
      return typed.StructAt(index) != nullptr;
    } else {
      return false;
    }
  };
  size_t string_offset = 0;
  // Stringhe che non stanno nel buffer inline: nello scratch riutilizzabile
  // delle chiamate (scratch_.strings, come CallArguments), libero perché
  // SimpleCall lavora solo fuori da una chiamata in corso. Il marshalling può
  // eseguire JavaScript (getter di InferVariadic per gli argomenti extra), ma
  // call_depth_ è già impostato: una chiamata rientrante usa il proprio
  // scratch (Call() con NestedCallState). Lo scratch può spostarsi crescendo: lo
  // slot riceve intanto l'offset nello scratch (bit i di long_strings) e il
  // puntatore dopo il ciclo. Nessun array: il frame di SimpleCall resta piccolo.
  // Come in CallArguments, Reset applica il limite di ritenzione prima dell'uso
  // dello scratch e mai dopo la chiamata C: il risultato (per esempio di strchr)
  // può puntare dentro una stringa argomento, letta dalla conversione e
  // dall'errcheck. La memoria resta valida fino al prossimo uso dello scratch.
  uint32_t long_strings = 0;
  size_t heap_offset = 0;
  // Scrittura diretta nel frame AOT: ogni argomento è convertito direttamente
  // nella sua posizione (registro o slot di stack), senza slot intermedi.
  const bool use_frame =
    native_plan_.plan.fixed == nullptr && native_plan_.plan.signature.CanDirectFrame() && num_extra == 0;
  aotffi::DirectCallFrame df;
  if (use_frame) {
    aotffi::InitDirectFrame(native_plan_.plan.signature, df);
  }
  // Argomenti che sono memoria JS (bit i): dopo un callback JS durante la
  // chiamata solo questi possono essere stati staccati.
  static_assert(kMaxSimpleArgs <= 32);
  uint32_t memory_args = 0;

  for (size_t i = 0; i < argc; i++) {
    uint8_t* slot = use_frame ? native_plan_.plan.signature.DirectAt(df, i)
                              : reinterpret_cast<uint8_t*>(slots.data()) + i * ARG_SLOT_SIZE;
    values[i] = slot;
    Napi::Value val = info[i];
    CType type;
    if (i < expected_argc) [[likely]] {
      type = arg_types_[i];
      // Funzione d'ingresso: solo i valori che il JavaScript passerebbe così
      // come sono; un oggetto o una funzione va al wrapper JS (false).
      if constexpr (Entry) {
        if (IsNumericCType(type)) {
          if (double number; napi_fast::TryDouble(val, number)) [[likely]] {
            try {
              MarshalNumber(val, number, type, slot);
            } catch (const Napi::Error& e) {
              throw ArgumentErrorFor(env, i, e);
            }
            continue;
          }
          const napi_valuetype kind = val.Type();
          if (kind == napi_object || kind == napi_function) {
            if (entry_allow_fixed_box_ &&
                (use_frame ? TryStoreBoxedFixedToDirectFrame(env, BoxArena(), val, type, df, slot)
                           : TryStoreBoxedFixedScalar(env, BoxArena(), val, type, slot))) {
              continue;
            }
            return defer();
          }
          // BigInt per un intero: i bit troncati al tipo, come MarshalPrimitive.
          if (kind == napi_bigint && type != CType::CTYPES_FLOAT && type != CType::CTYPES_DOUBLE) {
            bool lossless;
            MarshalIntegerBits(val.As<Napi::BigInt>().Uint64Value(&lossless), type, slot);
            continue;
          }
        } else if (type == CType::CTYPES_BOOL) {
          if (bool value; napi_fast::TryBool(val, value)) [[likely]] {
            StoreArgument(slot, static_cast<uint8_t>(value ? 1 : 0));
            continue;
          }
          if (IsObjectLike(val)) {
            if (entry_allow_fixed_box_ &&
                (use_frame ? TryStoreBoxedFixedToDirectFrame(env, BoxArena(), val, type, df, slot)
                           : TryStoreBoxedFixedScalar(env, BoxArena(), val, type, slot))) {
              continue;
            }
            return defer();
          }
        } else if (type != CType::CTYPES_STRING && IsObjectLike(val)) {
          if (entry_allow_fixed_box_ && type == CType::CTYPES_CHAR &&
              (use_frame ? TryStoreBoxedFixedToDirectFrame(env, BoxArena(), val, type, df, slot)
                         : TryStoreBoxedFixedScalar(env, BoxArena(), val, type, slot))) {
            continue;
          }
          return defer();
        }
      }
    } else if (struct_extra(i - expected_argc)) {
      // Struttura passata per valore (vedi StructExtras): i suoi byte,
      // convertiti dal wrapper JS, come una struttura dichiarata più sotto.
      type = CType::CTYPES_STRUCT;
      extra_types[i - expected_argc] = type;
    } else if (const CType declared = typed.At(i - expected_argc, expected_argc); declared != CType::CTYPES_VOID) {
      // Tipo dichiarato dal wrapper JS o dal convertitore (istanza SimpleCData):
      // nessuna deduzione.
      extra_types[i - expected_argc] = declared;
      if (typed.bits != nullptr) {
        StoreTypedExtraBits(typed.bits + sizeof(uint64_t) * (i - expected_argc), declared, slot);
        continue;
      }
      if (StoreTypedExtra(val, declared, slot)) [[likely]] {
        continue;
      }
      type = declared;
    } else {
      // Number variadico: tipo e valore da una sola lettura. Un number senza
      // conversione (float, int oltre long) va a InferVariadic, che solleva
      // l'errore di Python.
      if (double number; napi_fast::TryDouble(val, number) && VariadicNumberType(number) == CType::CTYPES_INT32)
        [[likely]] {
        type = CType::CTYPES_INT32;
        extra_types[i - expected_argc] = type;
        StoreVariadicNumber(number, slot);
        continue;
      }
      if constexpr (Entry) {
        if (IsObjectLike(val)) {
          if (typed.bits != nullptr) {
            return defer();
          }
          if (entry_convert_failed) {
            entry_convert_window_ = static_cast<uint16_t>(std::clamp(entry_convert_window_ * 2, 1, 1024));
            entry_convert_skip_ = entry_convert_window_;
            return defer();
          }
          if (entry_convert_skip_ != 0) {
            entry_convert_skip_--;
            return defer();
          }
          const std::optional<TypedExtras> converted = ConvertEntryExtras(info, argc, expected_argc, entry_snapshot);
          if (!converted || converted->At(i - expected_argc, expected_argc) == CType::CTYPES_VOID) {
            entry_convert_window_ = static_cast<uint16_t>(std::clamp(entry_convert_window_ * 2, 1, 1024));
            entry_convert_skip_ = entry_convert_window_;
            return defer();
          }
          entry_convert_window_ = 0;
          typed = *converted;
          // La firma in cache (MRU), ora che i tipi degli extra sono noti.
          if (TryExtraFrameCall<Args, HasErrcheck, Entry>(env, info, argc, expected_argc, result, errcheck, typed)) {
            return true;
          }
          const CType converted_type = typed.At(i - expected_argc, expected_argc);
          extra_types[i - expected_argc] = converted_type;
          StoreTypedExtraBits(typed.bits + sizeof(uint64_t) * (i - expected_argc), converted_type, slot);
          continue;
        }
      }
      const VariadicValue extra = InferVariadic(val, i, expected_argc);
      type = extra.type;
      val = extra.value;
      extra_types[i - expected_argc] = type;
      if (!IsSimpleArgumentType(type)) {
        return false;
      }
    }
    try {
      if (bool memory = false; MarshalPrimitive(val, type, slot, &memory)) [[likely]] {
        memory_args |= memory ? 1u << i : 0u;
        continue;
      }
      // Struct per valore: solo i byte di una vista di memoria (il Buffer
      // prodotto dal JS); il resto passa a Call(). Oltre uno slot il piano AOT legge
      // i byte dalla vista e li copia prima della chiamata, su ogni ABI.
      if (type == CType::CTYPES_STRUCT) {
        const size_t struct_size =
          (WithStructExtras && i >= expected_argc ? typed.StructAt(i - expected_argc) : arg_struct_infos_[i].get())
            ->GetSize();
        size_t length = 0;
        void* data = napi_fast::TryViewData(val, &length);
        if (data == nullptr || length < struct_size) {
          return false;
        }
        if (struct_size <= ARG_SLOT_SIZE) {
          memcpy(slot, data, struct_size);
        } else {
          values[i] = data;
        }
        // Struttura per valore: i byte sono copiati prima della chiamata,
        // quindi staccare la vista durante un callback non la invalida.
        continue;
      }
      // c_wchar_p: stringa corta in inline_strings_ o lunga in scratch_.strings;
      // null e undefined sono NULL; oggetti/Buffer/numeri tornano al wrapper JS / Call().
      if (type == CType::CTYPES_WSTRING) [[unlikely]] {
        if (!InlineWideArgument(val, i, slot, string_offset, heap_offset, long_strings)) {
          return Entry ? defer() : false;
        }
        continue;
      }
      // Puntatori e stringhe con il minimo di chiamate a V8 (napi_typeof è
      // una sequenza di test, e per gli oggetti tra i più lenti): per
      // c_char_p prima la copia della stringa, poi la memoria di una vista
      // (Buffer, TypedArray), poi il tipo.
      void* ptr = nullptr;
      char* dest = inline_strings_.data() + string_offset;
      const size_t capacity = kInlineStringBufferSize - string_offset;
      bool is_string = false;
      std::optional<size_t> copied;
      // Il tipo di valore visto l'ultima volta in questa posizione, letto per
      // primo (pointer_hints_). La funzione d'ingresso accetta per c_char_p
      // solo stringhe, null e undefined: lì vale solo il suggerimento null.
      PointerHint& hint = pointer_hints_[i];
      if (hint != PointerHint::kNone && (!Entry || hint == PointerHint::kNullish)) {
        if (bool memory = false; HintedPointer(val, type, hint, ptr, memory)) {
          memory_args |= memory ? 1u << i : 0u;
          memcpy(slot, &ptr, sizeof(ptr));
          continue;
        }
        hint = PointerHint::kNone;
      }
      if (type == CType::CTYPES_STRING) {
        if ((long_string_hints_ & (1u << i)) != 0) {
          if (const std::optional<size_t> heap = CopyStringToScratch(val, heap_offset)) {
            static_assert(sizeof(heap_offset) == sizeof(void*));
            memcpy(slot, &heap_offset, sizeof(heap_offset));
            long_strings |= 1u << i;
            heap_offset += *heap + 1;
            continue;
          }
          is_string = false;
        } else {
          copied = napi_fast::TryCopyUtf8IfString(val, std::span(dest, capacity), is_string);
        }
      }
      if constexpr (Entry) {
        // c_char_p: dal JavaScript passano solo stringhe, null e undefined.
        if (type == CType::CTYPES_STRING && !is_string) {
          const napi_valuetype kind = val.Type();
          if (kind != napi_null && kind != napi_undefined) {
            return defer();
          }
          hint = PointerHint::kNullish;
          memcpy(slot, &ptr, sizeof(ptr));
          continue;
        }
      }
      if (!is_string) {
        ptr = napi_fast::TryViewData(val);
        if (ptr != nullptr) {
          memory_args |= 1u << i;
          // c_void_p prova già per prima la vista: il suggerimento serve solo
          // a c_char_p, che prova prima la copia della stringa.
          hint = type == CType::CTYPES_STRING ? PointerHint::kView : PointerHint::kNone;
        } else {
          const napi_valuetype kind = val.Type();
          if (kind == napi_string) {
            // Python: c_void_p.from_param(str) è un c_wchar_p. La stringa
            // wide è convertita da Call(), prima di qualunque effetto.
            if (type != CType::CTYPES_STRING) {
              return false;
            }
            is_string = true;
            copied = napi_fast::TryCopyUtf8Into(val.As<Napi::String>(), std::span(dest, capacity));
          } else {
            ptr = PointerArg(val, kind, type);
            memory_args |= kind == napi_object ? 1u << i : 0u;
            hint = kind == napi_bigint                           ? PointerHint::kBigInt
                   : kind == napi_number                         ? PointerHint::kNumber
                   : kind == napi_null || kind == napi_undefined ? PointerHint::kNullish
                                                                 : PointerHint::kNone;
          }
        }
      }
      if (is_string) {
        if (!copied) {
          const std::optional<size_t> heap = CopyStringToScratch(val, heap_offset);
          if (!heap) {
            // Con il buffer inline pieno il tipo non era ancora verificato: per
            // la funzione d'ingresso valgono le stesse regole di c_char_p sopra
            // (un numero non è un indirizzo per il wrapper JS).
            if constexpr (Entry) {
              if (type == CType::CTYPES_STRING) {
                const napi_valuetype kind = val.Type();
                if (kind != napi_null && kind != napi_undefined) {
                  return defer();
                }
                memcpy(slot, &ptr, sizeof(ptr));
                continue;
              }
            }
            return false;
          }
          static_assert(sizeof(heap_offset) == sizeof(void*));
          if (*heap + napi_fast::kMaxUtf8CharBytes + 1 <= kInlineStringBufferSize) {
            long_string_hints_ &= ~(1u << i);
          } else {
            long_string_hints_ |= 1u << i;
          }
          memcpy(slot, &heap_offset, sizeof(heap_offset));
          long_strings |= 1u << i;
          heap_offset += *heap + 1;
          continue;
        }
        string_offset += *copied + 1;
        ptr = dest;
      }
      memcpy(slot, &ptr, sizeof(ptr));
    } catch (const Napi::Error& e) {
      throw ArgumentErrorFor(env, i, e);
    }
  }
  for (uint32_t pending = long_strings; pending != 0; pending &= pending - 1) {
    void* const slot = values[std::countr_zero(pending)];
    size_t offset;
    memcpy(&offset, slot, sizeof(offset));
    const char* str = scratch_.strings.data() + offset;
    memcpy(slot, &str, sizeof(str));
  }

  // Firma concreta dalla cache, con lo slot segnato in uso così
  // che una chiamata rientrante (da un callback) non lo ricostruisca.
  ExtraCallCache* cache_entry = nullptr;
  std::optional<ExtraCallCache> fallback_entry;
  if (num_extra != 0) {
    cache_entry = WithStructExtras
                    ? AcquireExtraCall(argc, {extra_types.data(), num_extra}, fallback_entry, typed.Structs(num_extra))
                    : AcquireExtraCall(argc, {extra_types.data(), num_extra}, fallback_entry);
    if (!cache_entry->prepared && !PrepareExtraFFI(env, *cache_entry)) {
      result = env.Undefined();
      return true;
    }
  }
  const CountScope cache_scope(cache_entry != nullptr ? &cache_entry->in_use : nullptr);

  // Valore restituito: primitivo, o i byte di una struct fino a kMaxSimpleStructReturn.
  alignas(kInlineReturnAlignment) std::array<std::byte, kMaxSimpleStructReturn> return_storage{};
  void* const return_value = return_storage.data();
  std::span<uint8_t> call_scratch;
  if (needs_large_scratch_ || (cache_entry != nullptr && cache_entry->plan.NeedsExternalScratch(return_value)))
    [[unlikely]] {
    const abi::CallPlan& plan = cache_entry != nullptr ? cache_entry->plan : native_plan_.plan;
    call_scratch = plan.PrepareScratchSlow(return_value, scratch_.call_scratch);
  }
  const uint64_t epoch = CallbackEpoch();
  ForeignFault fault;
  {
    const CTypesAddon::ScopelessCallbacks scopeless(addon_);
    const SavedErrorState saved_errors = SwapInErrorState();
    InvokeForeign(fault, [&]() CTYPES_INLINE_LAMBDA {
      if (cache_entry == nullptr && native_plan_.plan.fixed) [[likely]] {
        native_plan_.plan.fixed(fn_ptr_, values.data(), return_value);
      } else if (use_frame) {
        aotffi::InvokeDirectFrame(native_plan_.plan.signature, df, fn_ptr_, return_value);
      } else if (cache_entry != nullptr && cache_entry->plan.signature.CanDirectFrame()) {
        // Firma con argomenti dedotti: gli slot (parole intere da 8 byte, vedi
        // StoreArgument) al loro posto nel frame AOT.
        aotffi::InitDirectFrame(cache_entry->plan.signature, df);
        for (size_t i = 0; i < argc; i++) {
          memcpy(cache_entry->plan.signature.DirectAt(df, i), values[i], sizeof(uint64_t));
        }
        aotffi::InvokeDirectFrame(cache_entry->plan.signature, df, fn_ptr_, return_value);
      } else if (!call_scratch.empty()) [[unlikely]] {
        const abi::CallPlan& plan = cache_entry != nullptr ? cache_entry->plan : native_plan_.plan;
        plan.InvokeWithScratch(fn_ptr_, return_value, values.data(), call_scratch);
      } else if (cache_entry != nullptr) {
        cache_entry->plan.Invoke(fn_ptr_, return_value, values.data());
      } else {
        native_plan_.plan.Invoke(fn_ptr_, return_value, values.data());
      }
    });
    CaptureErrorState(saved_errors);
  }
  if (!call_scratch.empty()) [[unlikely]] {
    scratch_.TrimCallScratch();
  }
  ThrowIfForeignFault(env, fault);
  if (CallbackEpoch() != epoch && memory_args != 0) [[unlikely]] {
    ThrowIfArgumentDetached(info, memory_args);
  }

  if (scalar_as_buffer_) {
    result = ConvertReturn(env, return_value, return_type_, return_struct_info_, return_array_info_, false, true);
  } else {
    switch (return_type_) {
      case CType::CTYPES_VOID:
        result = env.Undefined();
        break;
      case CType::CTYPES_INT32:
        result = napi_fast::Int32(env, LoadReturnValue<int32_t>(return_value));
        break;
      case CType::CTYPES_UINT32:
        result = napi_fast::Uint32(env, LoadReturnValue<uint32_t>(return_value));
        break;
      case CType::CTYPES_INT64:
        result = Napi::Value(env, napi_fast::Int64BigInt(env, LoadReturnValue<int64_t>(return_value)));
        break;
      case CType::CTYPES_UINT64:
        result = Napi::Value(env, napi_fast::PointerBigInt(env, LoadReturnValue<uint64_t>(return_value)));
        break;
      case CType::CTYPES_DOUBLE:
        result = Napi::Number::New(env, LoadReturnValue<double>(return_value));
        break;
      case CType::CTYPES_STRUCT:
        result = StructResult(return_value);
        break;
      default:
        result =
          ConvertReturn(env, return_value, return_type_, return_struct_info_, return_array_info_, struct_as_buffer_);
        break;
    }
  }
  if constexpr (HasErrcheck) {
    if (errcheck != nullptr) [[unlikely]] {
      result = ApplyErrcheck(env, result, FunctionArguments{info}, *errcheck);
    }
  }
  return true;
}

CTYPES_NOINLINE napi_value FFIFunction::PointerCallFallback(napi_env env,
                                                            napi_callback_info info,
                                                            std::span<napi_value> args,
                                                            size_t argc,
                                                            TypedExtras typed,
                                                            bool try_extra_frame) {
  if (typed.structs != nullptr) [[unlikely]] {
    return StructExtrasCall(env, info, args, argc, typed);
  }
  if (simple_call_ && argc >= arg_types_.size() && argc <= kMaxSimpleArgs && errcheck_callback_.IsEmpty()) [[likely]] {
    std::array<napi_value, kMaxSimpleArgs> all;
    napi_value* values = args.data();
    if (argc > args.size()) [[unlikely]] {
      void* data = nullptr;
      if (!napi_fast::GetArguments(env, info, std::span(all).first(argc), argc, data)) [[unlikely]] {
        return nullptr;
      }
      values = all.data();
    }
    const Napi::Env nenv(env);
    const RawArguments raw{nenv, values, argc};
    Napi::Value result;
    if (try_extra_frame && argc > arg_types_.size() && call_depth_ == 0) {
      const LibraryCallScope scope(library_, nenv);
      if (TryExtraFrameCall<RawArguments, false>(nenv, raw, argc, arg_types_.size(), result, nullptr, typed))
        [[likely]] {
        return result;
      }
    }
    if (SimpleCall<RawArguments, false, false, false, false>(raw, result, nullptr, nullptr, typed)) [[likely]] {
      return result;
    }
  }
  return CallFromInfo(Napi::CallbackInfo(env, info), typed);
}

CTYPES_NOINLINE napi_value FFIFunction::StructExtrasCall(napi_env env,
                                                         napi_callback_info info,
                                                         std::span<napi_value> args,
                                                         size_t argc,
                                                         TypedExtras typed) {
  if (simple_call_ && argc >= arg_types_.size() && argc <= kMaxSimpleArgs && errcheck_callback_.IsEmpty()) {
    std::array<napi_value, kMaxSimpleArgs> all;
    napi_value* values = args.data();
    if (argc > args.size()) {
      void* data = nullptr;
      if (!napi_fast::GetArguments(env, info, std::span(all).first(argc), argc, data)) [[unlikely]] {
        return nullptr;
      }
      values = all.data();
    }
    if (Napi::Value result; SimpleCall<RawArguments, false, false, true>(RawArguments{Napi::Env(env), values, argc},
                                                                         result, nullptr, nullptr, typed)) {
      return result;
    }
  }
  return CallFromInfo(Napi::CallbackInfo(env, info), typed);
}

// UnaryPointerCall con argomenti extra in attesa (_setTypedExtras,
// _setStructExtras): li prende per questa chiamata, che passa dal percorso
// generico. Fuori linea, così il percorso diretto non tiene il loro stato.
CTYPES_NOINLINE napi_value FFIFunction::PendingPointerCall(napi_env env,
                                                           napi_callback_info info,
                                                           std::span<napi_value> args,
                                                           size_t argc) {
  std::unique_ptr<StructExtras> structs;
  const TypedExtras typed = TakeTypedExtras(structs, argc);
  return PointerCallFallback(env, info, args, argc, typed);
}

CTYPES_NOINLINE bool FFIFunction::SimpleEntryCall(const RawArguments& info, Napi::Value& result, bool* needs_js) {
  return SimpleCall<RawArguments, false, true>(info, result, nullptr, needs_js);
}

napi_value FFIFunction::MatchVariadicExtras(napi_env env,
                                            ExtraCallCache& plan,
                                            size_t fixed_argc,
                                            std::span<const napi_value> extra_args,
                                            aotffi::DirectCallFrame& frame,
                                            bool& matched) noexcept {
  return GuardNapiCall(env, [&]() -> napi_value {
    const ActiveLibraryCallScope lib(library_);
    const CountScope pin(&plan.in_use);
    const CountScope depth(&call_depth_);
    const CountScope converting(&addon_->entry_conversion_depth);
    const auto* const bits = addon_->entry_extras_bits;
    const napi_value converter = napi_fast::RawRefValue(env, addon_->entry_extras_converter);
    const napi_value undef = napi_fast::RawUndefined(env);
    if (converter == nullptr || undef == nullptr) [[unlikely]] {
      return nullptr;
    }
    napi_value raw_code = nullptr;
    const napi_status call_status =
      napi_fast::CallFunctionStatus(env, undef, converter, extra_args.size(), extra_args.data(), raw_code);
    if (call_status != napi_ok) [[unlikely]] {
      return napi_fast::RaiseNapiStatusError(env, call_status);
    }
    double actual = -1;
    if (!napi_fast::TryRawDouble(env, raw_code, actual)) [[unlikely]] {
      throw Napi::Error::New(env, "Inconsistent extra argument conversion");
    }
    if (!(actual >= 0) || actual >= 0x1p53) {
      entry_convert_window_ = static_cast<uint16_t>(std::clamp(entry_convert_window_ * 2, 1, 1024));
      entry_convert_skip_ = entry_convert_window_;
      return raw_code;
    }
    entry_convert_window_ = 0;
    const TypedExtras typed{static_cast<uint64_t>(actual), bits};
    for (size_t i = 0; i < extra_args.size(); ++i) {
      const CType declared = typed.At(i, fixed_argc);
      if (declared == CType::CTYPES_VOID || declared != plan.extra_types[i]) {
        return raw_code;
      }
      StoreTypedExtraBitsToDirectFrame(bits + i * sizeof(uint64_t), declared, frame,
                                       plan.plan.signature.DirectAt(frame, fixed_argc + i));
    }
    matched = true;
    return raw_code;
  });
}

CTYPES_NOINLINE napi_value FFIFunction::VariadicFrameEntryWithCount(napi_env env,
                                                                    napi_callback_info info,
                                                                    FFIFunction* self,
                                                                    size_t argc,
                                                                    std::span<const napi_value> preloaded) noexcept {
  const auto fallback = [&]() -> napi_value {
    return argc <= 16 ? FastEntry<16>(env, info) : FastEntry<kMaxSimpleArgs>(env, info);
  };
  const size_t expected = self->arg_types_.size();
  Library* const lib = self->library_;
  ExtraCallCache* const mru = self->last_extra_cache_;
  if (argc <= expected || argc > kMaxSimpleArgs || !self->simple_call_ || self->scalar_as_buffer_ ||
      !IsDirectScalarReturn(self->return_type_) || self->entry_defer_ || self->call_depth_ != 0 ||
      !self->errcheck_callback_.IsEmpty() || (lib != nullptr && !lib->IsLoaded()) || mru == nullptr || !mru->valid ||
      !mru->prepared || mru->total_args != argc || mru->extra_count != argc - expected ||
      !mru->plan.signature.CanDirectFrame()) [[unlikely]] {
    return fallback();
  }
  std::array<napi_value, kMaxSimpleArgs> full_args;
  const napi_value* argv = preloaded.data();
  if (argc > preloaded.size()) {
    size_t actual_argc = 0;
    void* unused_data = nullptr;
    if (!napi_fast::TryGetArguments(env, info, std::span(full_args).first(argc), actual_argc, unused_data) ||
        actual_argc != argc) [[unlikely]] {
      return fallback();
    }
    argv = full_args.data();
  }
  aotffi::DirectCallFrame df;
  aotffi::InitDirectFrame(mru->plan.signature, df);
  const napi_fast::ScalarBoxArena* const arena = self->BoxArena();
  size_t string_offset = 0;
  bool used_fixed_fast_box = false;
  for (size_t i = 0; i < expected; ++i) {
    uint8_t* const slot = mru->plan.signature.DirectAt(df, i);
    const napi_value val = argv[i];
    const CType type = self->arg_types_[i];
    if (type == CType::CTYPES_STRING) {
      if ((self->long_string_hints_ & (1u << i)) == 0 && string_offset < kInlineStringBufferSize) {
        char* const dest = self->inline_strings_.data() + string_offset;
        const size_t cap = kInlineStringBufferSize - string_offset;
        size_t copied = 0;
        bool is_string = false;
        if (napi_fast::TryRawCopyUtf8IfString(env, val, std::span(dest, cap), copied, is_string)) [[likely]] {
          string_offset += copied + 1;
          StoreDirectFrameSlot(df, slot, static_cast<void*>(dest));
          continue;
        }
        if (!is_string) {
          napi_valuetype kind = napi_undefined;
          if (napi_fast::TryRawType(env, val, kind) && (kind == napi_null || kind == napi_undefined)) {
            StoreDirectFrameSlot(df, slot, static_cast<void*>(nullptr));
            continue;
          }
        }
      }
      return fallback();
    }
    if (TryStoreRawScalarToDirectFrame(env, val, type, df, slot)) [[likely]] {
      continue;
    }
    if (self->entry_allow_fixed_box_ && TryStoreBoxedFixedToDirectFrame(env, arena, val, type, df, slot)) {
      used_fixed_fast_box = true;
      continue;
    }
    return fallback();
  }
  const size_t num_extra = argc - expected;
  // Oltre 2 box SimpleCData, una singola chiamata batch a convertEntryExtras
  // (~160 ns) batte N chiamate napi_unwrap (~38 ns ciascuna).
  std::array<size_t, 2> non_i32_indices{};
  size_t non_i32_count = 0;
  for (size_t i = expected; i < argc; ++i) {
    if (!mru->needs_typed_extras || mru->extra_types[i - expected] == CType::CTYPES_INT32) {
      double d = 0;
      int32_t v = 0;
      if (napi_fast::TryRawDouble(env, argv[i], d) && TryExactInt(d, v)) [[likely]] {
        StoreDirectFrameSlot(df, mru->plan.signature.DirectAt(df, i), v);
        continue;
      }
    }
    if (non_i32_count == non_i32_indices.size()) {
      ++non_i32_count;
      break;
    }
    non_i32_indices[non_i32_count++] = i;
  }
  bool unwrapped_all = non_i32_count <= non_i32_indices.size();
  if (unwrapped_all) {
    for (size_t k = 0; k < non_i32_count; ++k) {
      const size_t idx = non_i32_indices[k];
      const CType extra_type = mru->needs_typed_extras ? mru->extra_types[idx - expected] : CType::CTYPES_INT32;
      if (!TryStoreBoxedExtraToDirectFrame(env, arena, argv[idx], expected, extra_type, df,
                                           mru->plan.signature.DirectAt(df, idx))) {
        unwrapped_all = false;
        break;
      }
    }
  }
  if (!unwrapped_all) {
    CTypesAddon* const addon = self->addon_;
    if (used_fixed_fast_box || num_extra > TypedExtras::kMaxPositions || self->entry_convert_skip_ != 0 ||
        addon == nullptr || addon->entry_conversion_depth != 0 || addon->entry_extras_bits == nullptr) {
      return fallback();
    }
    bool matched = false;
    if (!self->MatchVariadicExtras(env, *mru, expected, std::span(argv + expected, num_extra), df, matched)) {
      return nullptr;
    }
    if (!matched || !self->errcheck_callback_.IsEmpty() || self->entry_defer_ || (lib != nullptr && !lib->IsLoaded())) {
      return fallback();
    }
  }
  uint64_t out = 0;
  if (self->capture_last_error_ || self->capture_errno_) [[unlikely]] {
    CTypesAddon* const addon = self->addon_;
    uint32_t saved_budget = 0;
    if (lib != nullptr) {
      lib->BeginCall();
    }
    mru->in_use++;
    self->call_depth_ = 1;
    if (addon != nullptr) [[likely]] {
      saved_budget = addon->EnterScopelessCallbacks();
    }
    const SavedErrorState saved_errors = self->SwapInErrorState();
    const auto leave = [&]() CTYPES_INLINE_LAMBDA {
      self->CaptureErrorState(saved_errors);
      if (addon != nullptr) [[likely]] {
        addon->LeaveScopelessCallbacks(saved_budget);
      }
      self->call_depth_ = 0;
      mru->in_use--;
      if (lib != nullptr) {
        lib->EndCall();
      }
    };
#if defined(_WIN32) && defined(_MSC_VER)
    ForeignFault fault;
    __try {
      aotffi::InvokeDirectFrame(mru->plan.signature, df, self->fn_ptr_, &out);
    } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
      if (fault.code == EXCEPTION_STACK_OVERFLOW) {
        _resetstkoflw();
      }
      leave();
      return RaiseForeignFault(env, fault);
    }
#else
    aotffi::InvokeDirectFrame(mru->plan.signature, df, self->fn_ptr_, &out);
#endif
    leave();
  } else {
    RawFastCallGuard guard;
    mru->in_use++;
    guard.Enter(lib, self->addon_, self->call_depth_);
#if defined(_WIN32) && defined(_MSC_VER)
    ForeignFault fault;
    __try {
      aotffi::InvokeDirectFrame(mru->plan.signature, df, self->fn_ptr_, &out);
    } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
      if (fault.code == EXCEPTION_STACK_OVERFLOW) {
        _resetstkoflw();
      }
      guard.Leave();
      mru->in_use--;
      return RaiseForeignFault(env, fault);
    }
#else
    aotffi::InvokeDirectFrame(mru->plan.signature, df, self->fn_ptr_, &out);
#endif
    guard.Leave();
    mru->in_use--;
  }
  return RawReturnScalar(env, self->return_type_, &out);
}

// Istanziazioni esplicite di FastEntry usate dai fallback in function_fast_scalars.cc e function_fast_pointers.cc.
template napi_value FFIFunction::FastEntry<abi::kMaxDirectArgs, -1, void>(napi_env, napi_callback_info) noexcept;
template napi_value FFIFunction::FastEntry<2, 1, bool>(napi_env, napi_callback_info) noexcept;
template napi_value FFIFunction::FastEntry<2, 1, int8_t>(napi_env, napi_callback_info) noexcept;
template napi_value FFIFunction::FastEntry<2, 1, uint8_t>(napi_env, napi_callback_info) noexcept;
template napi_value FFIFunction::FastEntry<2, 1, int16_t>(napi_env, napi_callback_info) noexcept;
template napi_value FFIFunction::FastEntry<2, 1, uint16_t>(napi_env, napi_callback_info) noexcept;
template napi_value FFIFunction::FastEntry<2, 1, int32_t>(napi_env, napi_callback_info) noexcept;
template napi_value FFIFunction::FastEntry<2, 1, uint32_t>(napi_env, napi_callback_info) noexcept;
template napi_value FFIFunction::FastEntry<2, 1, int64_t>(napi_env, napi_callback_info) noexcept;
template napi_value FFIFunction::FastEntry<2, 1, uint64_t>(napi_env, napi_callback_info) noexcept;
template napi_value FFIFunction::FastEntry<2, 1, float>(napi_env, napi_callback_info) noexcept;
template napi_value FFIFunction::FastEntry<2, 1, double>(napi_env, napi_callback_info) noexcept;

template Napi::Value FFIFunction::InvokeCall<Napi::CallbackInfo, true>(const Napi::CallbackInfo&,
                                                                       const Napi::Function*,
                                                                       TypedExtras);
template Napi::Value FFIFunction::InvokeCall<Napi::CallbackInfo, false>(const Napi::CallbackInfo&,
                                                                        const Napi::Function*,
                                                                        TypedExtras);
template Napi::Value FFIFunction::InvokeCall<FunctionArguments, true>(const FunctionArguments&,
                                                                      const Napi::Function*,
                                                                      TypedExtras);

}  // namespace ctypes
