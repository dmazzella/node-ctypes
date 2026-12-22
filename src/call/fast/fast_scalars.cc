#include <algorithm>

#include "abi/call_fixed.h"
#include "call/fast/entry_prologue.h"
#include "runtime/addon.h"

namespace ctypes {

template <typename T>
napi_value FFIFunction::NullaryEntry(napi_env env, napi_callback_info info) noexcept {
  size_t argc = 0;
  void* data = nullptr;
  if (!napi_fast::TryGetArityAndData(env, info, argc, data)) [[unlikely]] {
    return FastEntry<16>(env, info);
  }
  auto* const self = static_cast<FFIFunction*>(data);
  Library* const lib = self->library_;
  if (argc != 0 || self->entry_defer_ || self->call_depth_ != 0 || !self->errcheck_callback_.IsEmpty() ||
      self->capture_last_error_ || self->capture_errno_ || (lib != nullptr && !lib->IsLoaded())) [[unlikely]] {
    return argc != 0 ? InferredEntryWithSelf(env, info, self) : FastEntry<16>(env, info);
  }
  RawFastCallGuard guard;
  guard.Enter(lib, self->addon_, self->call_depth_);
  if constexpr (std::is_void_v<T>) {
#if defined(_WIN32) && defined(_MSC_VER)
    ForeignFault fault;
    __try {
      reinterpret_cast<void (*)() noexcept>(self->fn_ptr_)();
    } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
      if (fault.code == EXCEPTION_STACK_OVERFLOW) {
        _resetstkoflw();
      }
      guard.Leave();
      return RaiseForeignFault(env, fault);
    }
#else
    reinterpret_cast<void (*)() noexcept>(self->fn_ptr_)();
#endif
    guard.Leave();
    return napi_fast::RawUndefined(env);
  } else {
    using CallT = std::conditional_t<std::same_as<T, bool>, uint8_t, T>;
    CallT out{};
#if defined(_WIN32) && defined(_MSC_VER)
    ForeignFault fault;
    __try {
      out = reinterpret_cast<CallT (*)() noexcept>(self->fn_ptr_)();
    } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
      if (fault.code == EXCEPTION_STACK_OVERFLOW) {
        _resetstkoflw();
      }
      guard.Leave();
      return RaiseForeignFault(env, fault);
    }
#else
    out = reinterpret_cast<CallT (*)() noexcept>(self->fn_ptr_)();
#endif
    guard.Leave();
    return RawArithmeticToJS<T>(env, out);
  }
}

template <typename T>
CTYPES_NOINLINE napi_value FFIFunction::UnarySameCapturedEntry(napi_env env, FFIFunction* self, T arg) noexcept {
  Library* const lib = self->library_;
  CTypesAddon* const addon = self->addon_;
  uint32_t saved_budget = 0;
  if (lib != nullptr) {
    lib->BeginCall();
  }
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
    if (lib != nullptr) {
      lib->EndCall();
    }
  };
  using CallT = std::conditional_t<std::same_as<T, bool>, uint8_t, T>;
  CallT out{};
#if defined(_WIN32) && defined(_MSC_VER)
  ForeignFault fault;
  __try {
    out = reinterpret_cast<CallT (*)(CallT) noexcept>(self->fn_ptr_)(static_cast<CallT>(arg));
  } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
    if (fault.code == EXCEPTION_STACK_OVERFLOW) {
      _resetstkoflw();
    }
    leave();
    return RaiseForeignFault(env, fault);
  }
#else
  out = reinterpret_cast<CallT (*)(CallT) noexcept>(self->fn_ptr_)(static_cast<CallT>(arg));
#endif
  leave();
  return RawArithmeticToJS<T>(env, out);
}

template <typename T>
CTYPES_NOINLINE napi_value FFIFunction::UnarySameObjectOrSlow(napi_env env,
                                                              napi_callback_info info,
                                                              FFIFunction* self,
                                                              napi_value arg0,
                                                              size_t argc) noexcept {
  if (self != nullptr) [[likely]] {
    if (argc > 1) {
      return VariadicFrameEntryWithCount(env, info, self, argc, std::span(&arg0, 1));
    }
    Library* const lib = self->library_;
    if (argc == 1 && !self->entry_defer_ && self->entry_allow_fixed_box_ && self->call_depth_ == 0 &&
        self->errcheck_callback_.IsEmpty() && (lib == nullptr || lib->IsLoaded())) {
      T arg{};
      if (TryExtractBoxedArithmeticArg<T>(env, self->BoxArena(), arg0, self->arg_types_[0], arg)) {
        if (self->capture_last_error_ || self->capture_errno_) [[unlikely]] {
          return UnarySameCapturedEntry<T>(env, self, arg);
        }
        RawFastCallGuard guard;
        guard.Enter(lib, self->addon_, self->call_depth_);
        using CallT = std::conditional_t<std::same_as<T, bool>, uint8_t, T>;
        CallT out{};
#if defined(_WIN32) && defined(_MSC_VER)
        ForeignFault fault;
        __try {
          out = reinterpret_cast<CallT (*)(CallT) noexcept>(self->fn_ptr_)(static_cast<CallT>(arg));
        } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
          if (fault.code == EXCEPTION_STACK_OVERFLOW) {
            _resetstkoflw();
          }
          guard.Leave();
          return RaiseForeignFault(env, fault);
        }
#else
        out = reinterpret_cast<CallT (*)(CallT) noexcept>(self->fn_ptr_)(static_cast<CallT>(arg));
#endif
        guard.Leave();
        return RawArithmeticToJS<T>(env, out);
      }
    }
    if (argc == 1 && !self->entry_fallback_.IsEmpty()) [[likely]] {
      napi_valuetype kind = napi_undefined;
      if (self->entry_defer_ ||
          (napi_fast::TryRawType(env, arg0, kind) && (kind == napi_object || kind == napi_function))) [[likely]] {
        const napi_value fn = napi_fast::RawRefValue(env, self->entry_fallback_);
        if (fn != nullptr) [[likely]] {
          napi_value res = nullptr;
          const napi_value recv = napi_fast::RawReceiverOrUndefined(env, info);
          const napi_status status = napi_fast::CallFunctionStatus(env, recv, fn, 1, &arg0, res);
          if (status == napi_ok) [[likely]] {
            return res;
          }
          return napi_fast::RaiseNapiStatusError(env, status);
        }
      }
    }
  }
  return FastEntry<2, 1, T>(env, info);
}

template <typename T, bool PublicCall, bool RawCall>
napi_value FFIFunction::UnarySameEntry(napi_env env, napi_callback_info info) noexcept {
  static_assert(std::is_arithmetic_v<T>);
  static_assert(!(PublicCall && RawCall));
  const auto slow = [&]([[maybe_unused]] napi_value arg0, [[maybe_unused]] size_t argc,
                        [[maybe_unused]] FFIFunction* self) -> napi_value {
    if constexpr (PublicCall) {
      return FastCall<2, true>(env, info);
    } else if constexpr (RawCall) {
      return FastCall<2, false>(env, info);
    } else {
      return UnarySameObjectOrSlow<T>(env, info, self, arg0, argc);
    }
  };
  std::array<napi_value, 1> argv;
  size_t argc = 0;
  void* data = nullptr;
  if (!napi_fast::TryGetArguments(env, info, argv, argc, data)) [[unlikely]] {
    return slow(nullptr, 0, nullptr);
  }
  auto* const self = static_cast<FFIFunction*>(data);
  Library* const lib = self->library_;
  if constexpr (PublicCall || RawCall) {
    if (self->pending_typed_extras_ != 0 || self->pending_struct_extras_ != nullptr ||
        self->pending_struct_set_ != nullptr) [[unlikely]] {
      return slow(argv[0], argc, self);
    }
  }
  if (argc != 1 || (!PublicCall && !RawCall && self->entry_defer_) || self->call_depth_ != 0 ||
      (!PublicCall && !self->errcheck_callback_.IsEmpty()) || (lib != nullptr && !lib->IsLoaded())) [[unlikely]] {
    return slow(argv[0], argc, self);
  }
  T arg{};
  if (!TryExtractRawArithmeticArg<T>(env, argv[0], arg)) [[unlikely]] {
    return slow(argv[0], argc, self);
  }
  if (self->capture_last_error_ || self->capture_errno_) [[unlikely]] {
    return UnarySameCapturedEntry<T>(env, self, arg);
  }
  RawFastCallGuard guard;
  guard.Enter(lib, self->addon_, self->call_depth_);
  using CallT = std::conditional_t<std::same_as<T, bool>, uint8_t, T>;
  CallT out{};
#if defined(_WIN32) && defined(_MSC_VER)
  ForeignFault fault;
  __try {
    out = reinterpret_cast<CallT (*)(CallT) noexcept>(self->fn_ptr_)(static_cast<CallT>(arg));
  } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
    if (fault.code == EXCEPTION_STACK_OVERFLOW) {
      _resetstkoflw();
    }
    guard.Leave();
    return RaiseForeignFault(env, fault);
  }
#else
  out = reinterpret_cast<CallT (*)(CallT) noexcept>(self->fn_ptr_)(static_cast<CallT>(arg));
#endif
  guard.Leave();
  return RawArithmeticToJS<T>(env, out);
}

template <typename T>
CTYPES_NOINLINE napi_value
FFIFunction::BinarySameCapturedEntry(napi_env env, FFIFunction* self, T arg0, T arg1) noexcept {
  Library* const lib = self->library_;
  CTypesAddon* const addon = self->addon_;
  uint32_t saved_budget = 0;
  if (lib != nullptr) {
    lib->BeginCall();
  }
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
    if (lib != nullptr) {
      lib->EndCall();
    }
  };
  using CallT = std::conditional_t<std::same_as<T, bool>, uint8_t, T>;
  CallT out{};
#if defined(_WIN32) && defined(_MSC_VER)
  ForeignFault fault;
  __try {
    out = abi::direct::InvokeBinaryScalar<CallT, CallT, CallT>(self->fn_ptr_, static_cast<CallT>(arg0),
                                                               static_cast<CallT>(arg1));
  } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
    if (fault.code == EXCEPTION_STACK_OVERFLOW) {
      _resetstkoflw();
    }
    leave();
    return RaiseForeignFault(env, fault);
  }
#else
  out = abi::direct::InvokeBinaryScalar<CallT, CallT, CallT>(self->fn_ptr_, static_cast<CallT>(arg0),
                                                             static_cast<CallT>(arg1));
#endif
  leave();
  return RawArithmeticToJS<T>(env, out);
}

template <typename T>
CTYPES_NOINLINE napi_value FFIFunction::BinarySameObjectOrSlow(napi_env env,
                                                               napi_callback_info info,
                                                               FFIFunction* self,
                                                               const napi_value* argv,
                                                               size_t argc) noexcept {
  if (self != nullptr && argv != nullptr) [[likely]] {
    if (argc > 2) {
      return VariadicFrameEntryWithCount(env, info, self, argc, std::span(argv, 2));
    }
    Library* const lib = self->library_;
    if (argc == 2 && !self->entry_defer_ && self->entry_allow_fixed_box_ && self->call_depth_ == 0 &&
        self->errcheck_callback_.IsEmpty() && (lib == nullptr || lib->IsLoaded())) {
      T arg0{};
      T arg1{};
      if ((TryExtractRawArithmeticArg<T>(env, argv[0], arg0) ||
           TryExtractBoxedArithmeticArg<T>(env, self->BoxArena(), argv[0], self->arg_types_[0], arg0)) &&
          (TryExtractRawArithmeticArg<T>(env, argv[1], arg1) ||
           TryExtractBoxedArithmeticArg<T>(env, self->BoxArena(), argv[1], self->arg_types_[1], arg1))) {
        if (self->capture_last_error_ || self->capture_errno_) [[unlikely]] {
          return BinarySameCapturedEntry<T>(env, self, arg0, arg1);
        }
        RawFastCallGuard guard;
        guard.Enter(lib, self->addon_, self->call_depth_);
        using CallT = std::conditional_t<std::same_as<T, bool>, uint8_t, T>;
        CallT out{};
#if defined(_WIN32) && defined(_MSC_VER)
        ForeignFault fault;
        __try {
          out = abi::direct::InvokeBinaryScalar<CallT, CallT, CallT>(self->fn_ptr_, static_cast<CallT>(arg0),
                                                                     static_cast<CallT>(arg1));
        } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
          if (fault.code == EXCEPTION_STACK_OVERFLOW) {
            _resetstkoflw();
          }
          guard.Leave();
          return RaiseForeignFault(env, fault);
        }
#else
        out = abi::direct::InvokeBinaryScalar<CallT, CallT, CallT>(self->fn_ptr_, static_cast<CallT>(arg0),
                                                                   static_cast<CallT>(arg1));
#endif
        guard.Leave();
        return RawArithmeticToJS<T>(env, out);
      }
    }
    if (argc == 2 && !self->entry_fallback_.IsEmpty()) [[likely]] {
      napi_valuetype k0 = napi_undefined;
      napi_valuetype k1 = napi_undefined;
      if (self->entry_defer_ ||
          (napi_fast::TryRawType(env, argv[0], k0) && (k0 == napi_object || k0 == napi_function)) ||
          (napi_fast::TryRawType(env, argv[1], k1) && (k1 == napi_object || k1 == napi_function))) [[likely]] {
        const napi_value fn = napi_fast::RawRefValue(env, self->entry_fallback_);
        if (fn != nullptr) [[likely]] {
          napi_value res = nullptr;
          const napi_value recv = napi_fast::RawReceiverOrUndefined(env, info);
          const napi_status status = napi_fast::CallFunctionStatus(env, recv, fn, 2, argv, res);
          if (status == napi_ok) [[likely]] {
            return res;
          }
          return napi_fast::RaiseNapiStatusError(env, status);
        }
      }
    }
  }
  return FastEntry<2>(env, info);
}

template <typename T, bool PublicCall, bool RawCall>
napi_value FFIFunction::BinarySameEntry(napi_env env, napi_callback_info info) noexcept {
  static_assert(std::is_arithmetic_v<T>);
  static_assert(!(PublicCall && RawCall));
  const auto slow = [&]([[maybe_unused]] const napi_value* argv, [[maybe_unused]] size_t argc,
                        [[maybe_unused]] FFIFunction* self) -> napi_value {
    if constexpr (PublicCall) {
      return FastCall<2, true>(env, info);
    } else if constexpr (RawCall) {
      return FastCall<2, false>(env, info);
    } else {
      return BinarySameObjectOrSlow<T>(env, info, self, argv, argc);
    }
  };
  std::array<napi_value, 2> argv;
  size_t argc = 0;
  void* data = nullptr;
  if (!napi_fast::TryGetArguments(env, info, argv, argc, data)) [[unlikely]] {
    return slow(nullptr, 0, nullptr);
  }
  auto* const self = static_cast<FFIFunction*>(data);
  Library* const lib = self->library_;
  if constexpr (PublicCall || RawCall) {
    if (self->pending_typed_extras_ != 0 || self->pending_struct_extras_ != nullptr ||
        self->pending_struct_set_ != nullptr) [[unlikely]] {
      return slow(argv.data(), argc, self);
    }
  }
  if (argc != 2 || (!PublicCall && !RawCall && self->entry_defer_) || self->call_depth_ != 0 ||
      (!PublicCall && !self->errcheck_callback_.IsEmpty()) || (lib != nullptr && !lib->IsLoaded())) [[unlikely]] {
    return slow(argv.data(), argc, self);
  }
  T arg0{};
  T arg1{};
  if (!TryExtractRawArithmeticArg<T>(env, argv[0], arg0) || !TryExtractRawArithmeticArg<T>(env, argv[1], arg1))
    [[unlikely]] {
    return slow(argv.data(), argc, self);
  }
  if (self->capture_last_error_ || self->capture_errno_) [[unlikely]] {
    return BinarySameCapturedEntry<T>(env, self, arg0, arg1);
  }
  RawFastCallGuard guard;
  guard.Enter(lib, self->addon_, self->call_depth_);
  using CallT = std::conditional_t<std::same_as<T, bool>, uint8_t, T>;
  CallT out{};
#if defined(_WIN32) && defined(_MSC_VER)
  ForeignFault fault;
  __try {
    out = abi::direct::InvokeBinaryScalar<CallT, CallT, CallT>(self->fn_ptr_, static_cast<CallT>(arg0),
                                                               static_cast<CallT>(arg1));
  } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
    if (fault.code == EXCEPTION_STACK_OVERFLOW) {
      _resetstkoflw();
    }
    guard.Leave();
    return RaiseForeignFault(env, fault);
  }
#else
  out = abi::direct::InvokeBinaryScalar<CallT, CallT, CallT>(self->fn_ptr_, static_cast<CallT>(arg0),
                                                             static_cast<CallT>(arg1));
#endif
  guard.Leave();
  return RawArithmeticToJS<T>(env, out);
}

template <size_t Count>
CTYPES_NOINLINE napi_value FFIFunction::MixedEntrySlow(napi_env env, napi_callback_info info) noexcept {
  return GuardNapiCall(env, [&]() -> napi_value {
    // Count == 0: ingresso condiviso per le firme con un ultimo gruppo parziale.
    constexpr size_t capacity = Count == 0 ? 16 : Count;
    std::array<napi_value, capacity> args;
    size_t argc = 0;
    void* data = nullptr;
    napi_value receiver;
    if (!napi_fast::GetArguments(env, info, args, argc, data, &receiver)) {
      return nullptr;
    }
    auto* self = static_cast<FFIFunction*>(data);
    const size_t expected = Count == 0 ? self->arg_types_.size() : Count;
    bool needs_js = false;
    if (argc == expected && !self->entry_defer_ && self->call_depth_ == 0 && self->errcheck_callback_.IsEmpty()) {
      const LibraryCallScope scope(self->library_, env);
      aotffi::DirectCallFrame df;
      aotffi::InitDirectFrame(self->native_plan_.plan.signature, df);
      const auto convert = [&]<CType T>(size_t i) {
        Napi::Value val(env, args[i]);
        double number;
        if (!napi_fast::TryDouble(val, number)) {
          const auto kind = val.Type();
          if (kind == napi_bigint) {
            bool lossless;
            MarshalDirectFrameIntegerBits(val.As<Napi::BigInt>().Uint64Value(&lossless), T, df,
                                          self->native_plan_.plan.signature.DirectAt(df, i));
            return true;
          }
          needs_js = kind == napi_object || kind == napi_function;
          return false;
        }
        try {
          MarshalDirectFrameNumber(val, number, T, df, self->native_plan_.plan.signature.DirectAt(df, i));
        } catch (const Napi::Error& e) {
          throw ArgumentErrorFor(env, i, e);
        }
        return true;
      };
      size_t i = 0;
      const size_t full = expected - expected % 4;
      while (i < full && convert.template operator()<CType::CTYPES_INT8>(i) &&
             convert.template operator()<CType::CTYPES_UINT8>(i + 1) &&
             convert.template operator()<CType::CTYPES_INT16>(i + 2) &&
             convert.template operator()<CType::CTYPES_UINT16>(i + 3)) {
        i += 4;
      }
      bool complete = i == full;
      if constexpr (Count == 0) {
        complete = complete && convert.template operator()<CType::CTYPES_INT8>(i) &&
                   (expected - i < 2 || convert.template operator()<CType::CTYPES_UINT8>(i + 1)) &&
                   (expected - i < 3 || convert.template operator()<CType::CTYPES_INT16>(i + 2));
      }
      if (complete) {
        const CountScope depth(&self->call_depth_);
        const CTypesAddon::ScopelessCallbacks callbacks(self->addon_);
        alignas(8) std::array<std::byte, 8> out{};
        const auto saved = self->SwapInErrorState();
        ForeignFault fault;
        InvokeForeign(fault, aotffi::DirectFrameInvoker{}, &self->native_plan_.plan.signature, &df, self->fn_ptr_,
                      out.data());
        self->CaptureErrorState(saved);
        ThrowIfForeignFault(Napi::Env(env), fault);
        if (self->return_type_ == CType::CTYPES_INT64) {
          return Napi::BigInt::New(env, LoadReturnValue<int64_t>(out.data()));
        }
        return napi_fast::Int32(env, LoadReturnValue<int32_t>(out.data()));
      }
    }
    if (argc == expected && (needs_js || self->entry_defer_ || !self->errcheck_callback_.IsEmpty())) {
      Napi::Function fallback = self->entry_fallback_.Value();
      if (fallback.IsEmpty()) {
        throw Napi::Error::New(env, "function wrapper is no longer available");
      }
      return fallback.Call(receiver, argc, args.data());
    }
    return FastEntry<(capacity > 8 ? 16 : capacity)>(env, info);
  });
}

template <size_t Count>
napi_value FFIFunction::MixedEntry(napi_env env, napi_callback_info info) noexcept {
  constexpr size_t capacity = Count == 0 ? 16 : Count;
  std::array<napi_value, capacity> args;
  size_t argc = 0;
  void* data = nullptr;
  if (!napi_fast::TryGetArguments(env, info, args, argc, data)) [[unlikely]] {
    return MixedEntrySlow<Count>(env, info);
  }
  auto* const self = static_cast<FFIFunction*>(data);
  const size_t expected = Count == 0 ? self->arg_types_.size() : Count;
  Library* const lib = self->library_;
  if (argc != expected || self->entry_defer_ || self->call_depth_ != 0 || !self->errcheck_callback_.IsEmpty() ||
      (lib != nullptr && !lib->IsLoaded())) [[unlikely]] {
    return MixedEntrySlow<Count>(env, info);
  }
  aotffi::DirectCallFrame df;
  aotffi::InitDirectFrame(self->native_plan_.plan.signature, df);
  const size_t full = expected - expected % 4;
  if constexpr (Count != 0 && aotffi::kHostAbi == aotffi::AbiKind::kAppleArm64) {
    (void)full;
    const auto store_reg_group = [&](size_t base) CTYPES_INLINE_LAMBDA {
      return TryStoreNarrowNumber<int8_t, false>(env, args[base], reinterpret_cast<uint8_t*>(&df.frame.gp[base])) &&
             TryStoreNarrowNumber<uint8_t, false>(env, args[base + 1],
                                                  reinterpret_cast<uint8_t*>(&df.frame.gp[base + 1])) &&
             TryStoreNarrowNumber<int16_t, false>(env, args[base + 2],
                                                  reinterpret_cast<uint8_t*>(&df.frame.gp[base + 2])) &&
             TryStoreNarrowNumber<uint16_t, false>(env, args[base + 3],
                                                   reinterpret_cast<uint8_t*>(&df.frame.gp[base + 3]));
    };
    const auto store_stack_group = [&](size_t base, size_t stack_off) CTYPES_INLINE_LAMBDA {
      return TryStoreNarrowNumber<int8_t, true>(env, args[base], df.stack + stack_off) &&
             TryStoreNarrowNumber<uint8_t, true>(env, args[base + 1], df.stack + stack_off + 1) &&
             TryStoreNarrowNumber<int16_t, true>(env, args[base + 2], df.stack + stack_off + 2) &&
             TryStoreNarrowNumber<uint16_t, true>(env, args[base + 3], df.stack + stack_off + 4);
    };
    if (!store_reg_group(0)) [[unlikely]] {
      return MixedEntrySlow<Count>(env, info);
    }
    if constexpr (Count >= 8) {
      if (!store_reg_group(4)) [[unlikely]] {
        return MixedEntrySlow<Count>(env, info);
      }
    }
    if constexpr (Count >= 12) {
      if (!store_stack_group(8, 0)) [[unlikely]] {
        return MixedEntrySlow<Count>(env, info);
      }
    }
    if constexpr (Count >= 16) {
      if (!store_stack_group(12, 6)) [[unlikely]] {
        return MixedEntrySlow<Count>(env, info);
      }
    }
  } else {
    for (size_t i = 0; i < full; i += 4) {
      if (!TryStoreNarrowNumber<int8_t>(env, args[i], df,
                                        MixedDirectSlot<Count>(self->native_plan_.plan.signature, df, i)) ||
          !TryStoreNarrowNumber<uint8_t>(env, args[i + 1], df,
                                         MixedDirectSlot<Count>(self->native_plan_.plan.signature, df, i + 1)) ||
          !TryStoreNarrowNumber<int16_t>(env, args[i + 2], df,
                                         MixedDirectSlot<Count>(self->native_plan_.plan.signature, df, i + 2)) ||
          !TryStoreNarrowNumber<uint16_t>(
            env, args[i + 3], df, MixedDirectSlot<Count>(self->native_plan_.plan.signature, df, i + 3))) [[unlikely]] {
        return MixedEntrySlow<Count>(env, info);
      }
    }
  }
  if constexpr (Count == 0) {
    if (!TryStoreNarrowNumber<int8_t>(env, args[full], df, self->native_plan_.plan.signature.DirectAt(df, full)) ||
        (expected - full >= 2 &&
         !TryStoreNarrowNumber<uint8_t>(env, args[full + 1], df,
                                        self->native_plan_.plan.signature.DirectAt(df, full + 1))) ||
        (expected - full >= 3 && !TryStoreNarrowNumber<int16_t>(
                                   env, args[full + 2], df, self->native_plan_.plan.signature.DirectAt(df, full + 2))))
      [[unlikely]] {
      return MixedEntrySlow<Count>(env, info);
    }
  }
  CTypesAddon* const addon = self->addon_;
  uint32_t saved_budget = 0;
  if (lib != nullptr) {
    lib->BeginCall();
  }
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
    if (lib != nullptr) {
      lib->EndCall();
    }
  };
  int64_t out = 0;
#if defined(_WIN32) && defined(_MSC_VER)
  ForeignFault fault;
  __try {
    aotffi::InvokeDirectFrame(self->native_plan_.plan.signature, df, self->fn_ptr_, &out);
  } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
    if (fault.code == EXCEPTION_STACK_OVERFLOW) {
      _resetstkoflw();
    }
    leave();
    return RaiseForeignFault(env, fault);
  }
#else
  aotffi::InvokeDirectFrame(self->native_plan_.plan.signature, df, self->fn_ptr_, &out);
#endif
  leave();
  if (self->return_type_ == CType::CTYPES_INT64) {
    return napi_fast::RawInt64BigInt(env, out);
  }
  return napi_fast::RawInt32(env, LoadReturnValue<int32_t>(&out));
}

template <typename R>
CTYPES_NOINLINE napi_value FFIFunction::CoreDirectEntrySlow(napi_env env, napi_callback_info info) noexcept {
  return GuardNapiCall(env, [&]() -> napi_value {
    std::array<napi_value, abi::kMaxDirectArgs> args;
    size_t argc = 0;
    void* data = nullptr;
    if (!napi_fast::GetArguments(env, info, args, argc, data)) [[unlikely]] {
      return nullptr;
    }
    auto* self = static_cast<FFIFunction*>(data);
    const size_t expected = self->arg_types_.size();
    bool needs_js = false;
    if (argc == expected && !self->entry_defer_ && self->call_depth_ == 0 && self->errcheck_callback_.IsEmpty())
      [[likely]] {
      const LibraryCallScope scope(self->library_, env);
      alignas(16) std::array<uint64_t, abi::kMaxDirectArgs> slots;
      std::array<void*, abi::kMaxDirectArgs> ptrs;
      bool complete = true;
      for (size_t i = 0; i < expected; i++) {
        uint8_t* slot = reinterpret_cast<uint8_t*>(&slots[i]);
        ptrs[i] = slot;
        const Napi::Value val(env, args[i]);
        const CType type = self->arg_types_[i];
        double number;
        if (napi_fast::TryDouble(val, number)) [[likely]] {
          if (type == CType::CTYPES_DOUBLE) {
            StoreArgument(slot, number);
          } else if (type == CType::CTYPES_FLOAT) {
            StoreArgument(slot, static_cast<float>(number));
          } else {
            try {
              StoreArgument(slot, Int32FromNumber(val, number));
            } catch (const Napi::Error& e) {
              throw ArgumentErrorFor(env, i, e);
            }
          }
        } else {
          if (self->entry_allow_fixed_box_ && TryStoreBoxedFixedScalar(env, self->BoxArena(), args[i], type, slot)) {
            continue;
          }
          const auto kind = val.Type();
          if (kind == napi_object || kind == napi_function) {
            needs_js = true;
            complete = false;
            break;
          }
          if (type == CType::CTYPES_DOUBLE || type == CType::CTYPES_FLOAT) {
            try {
              const double d = DoubleArgSlow(val);
              if (type == CType::CTYPES_FLOAT) {
                StoreArgument(slot, static_cast<float>(d));
              } else {
                StoreArgument(slot, d);
              }
            } catch (const Napi::Error& e) {
              throw ArgumentErrorFor(env, i, e);
            }
          } else if (kind == napi_bigint) {
            bool lossless;
            StoreArgument(slot, static_cast<int32_t>(val.As<Napi::BigInt>().Uint64Value(&lossless)));
          } else if (kind == napi_boolean) {
            StoreArgument(slot, static_cast<int32_t>(val.As<Napi::Boolean>().Value() ? 1 : 0));
          } else {
            complete = false;
            break;
          }
        }
      }
      if (complete) [[likely]] {
        const CountScope depth(&self->call_depth_);
        const CTypesAddon::ScopelessCallbacks callbacks(self->addon_);
        constexpr size_t kOutSize = std::same_as<R, StructReturn> ? kMaxSimpleStructReturn : 8;
        constexpr size_t kOutAlign = std::same_as<R, StructReturn> ? kInlineReturnAlignment : 8;
        alignas(kOutAlign) std::array<std::byte, kOutSize> out{};
        const auto saved = self->SwapInErrorState();
        ForeignFault fault;
        InvokeForeign(fault, self->native_plan_.plan.fixed, self->fn_ptr_, ptrs.data(), out.data());
        self->CaptureErrorState(saved);
        ThrowIfForeignFault(Napi::Env(env), fault);
        if constexpr (std::is_void_v<R>) {
          return Napi::Env(env).Undefined();
        } else if constexpr (std::floating_point<R>) {
          return Napi::Number::New(env, static_cast<double>(LoadReturnValue<R>(out.data())));
        } else if constexpr (std::same_as<R, int32_t>) {
          return napi_fast::Int32(env, LoadReturnValue<int32_t>(out.data()));
        } else if constexpr (std::same_as<R, StructReturn>) {
          return self->StructResult(out.data());
        } else {
          return ReturnScalar(env, self->return_type_, out.data());
        }
      }
    }
    if (needs_js) {
      return self->CallEntryFallback(env, info);
    }
    if (argc > expected && self->simple_call_ && !self->entry_defer_ && self->errcheck_callback_.IsEmpty() &&
        argc <= kMaxSimpleArgs) {
      std::array<napi_value, kMaxSimpleArgs> all;
      napi_value* values = args.data();
      if (argc > args.size()) [[unlikely]] {
        if (!napi_fast::GetArguments(env, info, std::span(all).first(argc), argc, data)) [[unlikely]] {
          return nullptr;
        }
        values = all.data();
      }
      bool extra_needs_js = false;
      if (Napi::Value result;
          self->SimpleEntryCall(RawArguments{Napi::Env(env), values, argc}, result, &extra_needs_js)) [[likely]] {
        return result;
      }
      if (!extra_needs_js) {
        const Napi::CallbackInfo call(env, info);
        if (!self->NeedsEntryFallback(call)) {
          return self->CallFromInfo(call);
        }
      }
      return self->CallEntryFallback(env, info);
    }
    return FastEntry<abi::kMaxDirectArgs>(env, info);
  });
}

template <typename R, size_t Arity>
napi_value FFIFunction::CoreDirectEntry(napi_env env, napi_callback_info info) noexcept {
  static_assert(Arity >= 1 && Arity <= abi::kMaxDirectArgs);
  std::array<napi_value, Arity> args;
  size_t argc = 0;
  void* data = nullptr;
  if (!napi_fast::TryGetArguments(env, info, args, argc, data)) [[unlikely]] {
    return CoreDirectEntrySlow<R>(env, info);
  }
  auto* const self = static_cast<FFIFunction*>(data);
  Library* const lib = self->library_;
  if (argc != Arity || self->entry_defer_ || self->call_depth_ != 0 || !self->errcheck_callback_.IsEmpty() ||
      (lib != nullptr && !lib->IsLoaded())) [[unlikely]] {
    return argc > Arity ? VariadicFrameEntryWithCount(env, info, self, argc, args) : CoreDirectEntrySlow<R>(env, info);
  }
  if constexpr (std::same_as<R, StructReturn>) {
    if (!self->struct_result_shared_ || self->struct_result_data_ == nullptr) [[unlikely]] {
      return CoreDirectEntrySlow<R>(env, info);
    }
  }
  alignas(16) std::array<uint64_t, Arity> slots;
  std::array<void*, Arity> ptrs;
  for (size_t i = 0; i < Arity; i++) {
    uint8_t* const slot = reinterpret_cast<uint8_t*>(&slots[i]);
    ptrs[i] = slot;
    double number = 0;
    if (!napi_fast::TryRawDouble(env, args[i], number)) [[unlikely]] {
      return CoreDirectEntrySlow<R>(env, info);
    }
    const CType type = self->fast_arg_types_[i];
    if (type == CType::CTYPES_DOUBLE) {
      StoreArgument(slot, number);
    } else if (type == CType::CTYPES_FLOAT) {
      StoreArgument(slot, static_cast<float>(number));
    } else {
      int32_t v = 0;
      if (!TryExactInt(number, v)) [[unlikely]] {
        return CoreDirectEntrySlow<R>(env, info);
      }
      StoreArgument(slot, v);
    }
  }
  uint64_t out = 0;
  void* const ret_ptr =
    std::same_as<R, StructReturn> ? static_cast<void*>(self->struct_result_data_) : static_cast<void*>(&out);
  if (self->capture_last_error_ || self->capture_errno_) [[unlikely]] {
    CTypesAddon* const addon = self->addon_;
    uint32_t saved_budget = 0;
    if (lib != nullptr) {
      lib->BeginCall();
    }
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
      if (lib != nullptr) {
        lib->EndCall();
      }
    };
#if defined(_WIN32) && defined(_MSC_VER)
    ForeignFault fault;
    __try {
      self->native_plan_.plan.fixed(self->fn_ptr_, ptrs.data(), ret_ptr);
    } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
      if (fault.code == EXCEPTION_STACK_OVERFLOW) {
        _resetstkoflw();
      }
      leave();
      return RaiseForeignFault(env, fault);
    }
#else
    self->native_plan_.plan.fixed(self->fn_ptr_, ptrs.data(), ret_ptr);
#endif
    leave();
  } else {
    RawFastCallGuard guard;
    guard.Enter(lib, self->addon_, self->call_depth_);
#if defined(_WIN32) && defined(_MSC_VER)
    ForeignFault fault;
    __try {
      self->native_plan_.plan.fixed(self->fn_ptr_, ptrs.data(), ret_ptr);
    } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
      if (fault.code == EXCEPTION_STACK_OVERFLOW) {
        _resetstkoflw();
      }
      guard.Leave();
      return RaiseForeignFault(env, fault);
    }
#else
    self->native_plan_.plan.fixed(self->fn_ptr_, ptrs.data(), ret_ptr);
#endif
    guard.Leave();
  }
  if constexpr (std::same_as<R, StructReturn>) {
    const napi_value res = napi_fast::RawRefValue(env, self->struct_result_);
    return res != nullptr ? res : napi_fast::RaiseNapiStatusError(env, napi_generic_failure);
  } else if constexpr (std::is_void_v<R>) {
    return napi_fast::RawUndefined(env);
  } else if constexpr (std::floating_point<R>) {
    return napi_fast::RawDouble(env, static_cast<double>(LoadReturnValue<R>(&out)));
  } else if constexpr (std::same_as<R, int32_t>) {
    return napi_fast::RawInt32(env, LoadReturnValue<int32_t>(&out));
  } else {
    return RawReturnScalar(env, self->return_type_, &out);
  }
}

template <size_t Capacity>
CTYPES_NOINLINE napi_value FFIFunction::AllInt32EntrySlow(napi_env env, napi_callback_info info) noexcept {
  return GuardNapiCall(env, [&]() -> napi_value {
    std::array<napi_value, Capacity> args;
    size_t argc = 0;
    void* data = nullptr;
    if (!napi_fast::GetArguments(env, info, args, argc, data)) [[unlikely]] {
      return nullptr;
    }
    auto* self = static_cast<FFIFunction*>(data);
    const size_t expected = self->arg_types_.size();
    bool needs_js = false;
    if (argc == expected && !self->entry_defer_ && self->call_depth_ == 0 && self->errcheck_callback_.IsEmpty())
      [[likely]] {
      const LibraryCallScope scope(self->library_, env);
      const bool use_fixed = self->native_plan_.plan.fixed != nullptr;
      alignas(16) std::array<uint64_t, Capacity> slots;
      std::array<void*, Capacity> ptrs;
      aotffi::DirectCallFrame df;
      if (!use_fixed) {
        aotffi::InitDirectFrame(self->native_plan_.plan.signature, df);
      }
      bool complete = true;
      for (size_t i = 0; i < expected; i++) {
        uint8_t* const slot =
          use_fixed ? reinterpret_cast<uint8_t*>(&slots[i]) : self->native_plan_.plan.signature.DirectAt(df, i);
        ptrs[i] = slot;
        const Napi::Value val(env, args[i]);
        double number;
        if (napi_fast::TryDouble(val, number)) [[likely]] {
          if (int32_t v; TryExactInt(number, v)) [[likely]] {
            if (use_fixed) {
              StoreArgument(slot, v);
            } else {
              StoreDirectFrameSlot(df, slot, v);
            }
            continue;
          }
          try {
            const int32_t v = Int32FromNumber(val, number);
            if (use_fixed) {
              StoreArgument(slot, v);
            } else {
              StoreDirectFrameSlot(df, slot, v);
            }
          } catch (const Napi::Error& e) {
            throw ArgumentErrorFor(env, i, e);
          }
        } else {
          if (self->entry_allow_fixed_box_ &&
              (use_fixed
                 ? TryStoreBoxedFixedScalar(env, self->BoxArena(), args[i], CType::CTYPES_INT32, slot)
                 : TryStoreBoxedFixedToDirectFrame(env, self->BoxArena(), args[i], CType::CTYPES_INT32, df, slot))) {
            continue;
          }
          const auto kind = val.Type();
          if (kind == napi_bigint) {
            bool lossless;
            const auto v = static_cast<int32_t>(val.As<Napi::BigInt>().Uint64Value(&lossless));
            if (use_fixed) {
              StoreArgument(slot, v);
            } else {
              StoreDirectFrameSlot(df, slot, v);
            }
          } else if (kind == napi_boolean) {
            const int32_t v = val.As<Napi::Boolean>().Value() ? 1 : 0;
            if (use_fixed) {
              StoreArgument(slot, v);
            } else {
              StoreDirectFrameSlot(df, slot, v);
            }
          } else {
            needs_js = kind == napi_object || kind == napi_function;
            complete = false;
            break;
          }
        }
      }
      if (complete) [[likely]] {
        const CountScope depth(&self->call_depth_);
        const CTypesAddon::ScopelessCallbacks callbacks(self->addon_);
        alignas(8) std::array<std::byte, 8> out{};
        const auto saved = self->SwapInErrorState();
        ForeignFault fault;
        if (use_fixed) {
          InvokeForeign(fault, self->native_plan_.plan.fixed, self->fn_ptr_, ptrs.data(), out.data());
        } else {
          InvokeForeign(fault, aotffi::DirectFrameInvoker{}, &self->native_plan_.plan.signature, &df, self->fn_ptr_,
                        out.data());
        }
        self->CaptureErrorState(saved);
        ThrowIfForeignFault(Napi::Env(env), fault);
        return ReturnScalar(env, self->return_type_, out.data());
      }
    }
    if (needs_js) {
      return self->CallEntryFallback(env, info);
    }
    return FastEntry<Capacity>(env, info);
  });
}

template <size_t Capacity>
napi_value FFIFunction::AllInt32Entry(napi_env env, napi_callback_info info) noexcept {
  std::array<napi_value, Capacity> args;
  size_t argc = 0;
  void* data = nullptr;
  if (!napi_fast::TryGetArguments(env, info, args, argc, data)) [[unlikely]] {
    return AllInt32EntrySlow<Capacity>(env, info);
  }
  auto* const self = static_cast<FFIFunction*>(data);
  const size_t expected = self->arg_types_.size();
  Library* const lib = self->library_;
  if (argc != expected || self->entry_defer_ || self->call_depth_ != 0 || !self->errcheck_callback_.IsEmpty() ||
      (lib != nullptr && !lib->IsLoaded())) [[unlikely]] {
    return argc > expected
             ? VariadicFrameEntryWithCount(env, info, self, argc, std::span(args).first(std::min(argc, Capacity)))
             : AllInt32EntrySlow<Capacity>(env, info);
  }
  uint64_t out = 0;
  if (abi::direct::CanInvokeHomogeneousInt32(self->return_type_, expected)) [[likely]] {
    std::array<int32_t, abi::direct::kMaxHomogeneousInt32Args> i32_args;
    for (size_t i = 0; i < expected; i++) {
      double d = 0;
      if (!napi_fast::TryRawDouble(env, args[i], d) || !TryExactInt(d, i32_args[i])) [[unlikely]] {
        return AllInt32EntrySlow<Capacity>(env, info);
      }
    }
    if (!(self->capture_last_error_ || self->capture_errno_)) [[likely]] {
      RawFastCallGuard guard;
      guard.Enter(lib, self->addon_, self->call_depth_);
#if defined(_WIN32) && defined(_MSC_VER)
      ForeignFault fault;
      __try {
        abi::direct::InvokeHomogeneousInt32(self->fn_ptr_, self->return_type_, i32_args.data(), expected, &out);
      } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
        if (fault.code == EXCEPTION_STACK_OVERFLOW) {
          _resetstkoflw();
        }
        guard.Leave();
        return RaiseForeignFault(env, fault);
      }
#else
      abi::direct::InvokeHomogeneousInt32(self->fn_ptr_, self->return_type_, i32_args.data(), expected, &out);
#endif
      guard.Leave();
    } else {
      CTypesAddon* const addon = self->addon_;
      uint32_t saved_budget = 0;
      if (lib != nullptr) {
        lib->BeginCall();
      }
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
        if (lib != nullptr) {
          lib->EndCall();
        }
      };
#if defined(_WIN32) && defined(_MSC_VER)
      ForeignFault fault;
      __try {
        abi::direct::InvokeHomogeneousInt32(self->fn_ptr_, self->return_type_, i32_args.data(), expected, &out);
      } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
        if (fault.code == EXCEPTION_STACK_OVERFLOW) {
          _resetstkoflw();
        }
        leave();
        return RaiseForeignFault(env, fault);
      }
#else
      abi::direct::InvokeHomogeneousInt32(self->fn_ptr_, self->return_type_, i32_args.data(), expected, &out);
#endif
      leave();
    }
    return RawReturnScalar(env, self->return_type_, &out);
  }
  if (self->native_plan_.plan.fixed != nullptr) [[unlikely]] {
    return AllInt32EntrySlow<Capacity>(env, info);
  }
  aotffi::DirectCallFrame df;
  aotffi::InitDirectFrame(self->native_plan_.plan.signature, df);
  for (size_t i = 0; i < expected; i++) {
    double d = 0;
    int32_t v = 0;
    if (!napi_fast::TryRawDouble(env, args[i], d) || !TryExactInt(d, v)) [[unlikely]] {
      return AllInt32EntrySlow<Capacity>(env, info);
    }
    StoreDirectFrameSlot(df, self->native_plan_.plan.signature.DirectAt(df, i), v);
  }
  if (!(self->capture_last_error_ || self->capture_errno_)) [[likely]] {
    RawFastCallGuard guard;
    guard.Enter(lib, self->addon_, self->call_depth_);
#if defined(_WIN32) && defined(_MSC_VER)
    ForeignFault fault;
    __try {
      aotffi::InvokeDirectFrame(self->native_plan_.plan.signature, df, self->fn_ptr_, &out);
    } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
      if (fault.code == EXCEPTION_STACK_OVERFLOW) {
        _resetstkoflw();
      }
      guard.Leave();
      return RaiseForeignFault(env, fault);
    }
#else
    aotffi::InvokeDirectFrame(self->native_plan_.plan.signature, df, self->fn_ptr_, &out);
#endif
    guard.Leave();
  } else {
    CTypesAddon* const addon = self->addon_;
    uint32_t saved_budget = 0;
    if (lib != nullptr) {
      lib->BeginCall();
    }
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
      if (lib != nullptr) {
        lib->EndCall();
      }
    };
#if defined(_WIN32) && defined(_MSC_VER)
    ForeignFault fault;
    __try {
      aotffi::InvokeDirectFrame(self->native_plan_.plan.signature, df, self->fn_ptr_, &out);
    } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
      if (fault.code == EXCEPTION_STACK_OVERFLOW) {
        _resetstkoflw();
      }
      leave();
      return RaiseForeignFault(env, fault);
    }
#else
    aotffi::InvokeDirectFrame(self->native_plan_.plan.signature, df, self->fn_ptr_, &out);
#endif
    leave();
  }
  return RawReturnScalar(env, self->return_type_, &out);
}

// Firme numeriche miste su frame a registri (2..32 argomenti): evita lo stack
// di SimpleCall (slots[], values[], extra_types[], stringhe, puntatori).
template <size_t Capacity>
CTYPES_NOINLINE napi_value FFIFunction::ScalarFrameEntrySlow(napi_env env, napi_callback_info info) noexcept {
  return GuardNapiCall(env, [&]() -> napi_value {
    std::array<napi_value, Capacity> args;
    size_t argc = 0;
    void* data = nullptr;
    if (!napi_fast::GetArguments(env, info, args, argc, data)) [[unlikely]] {
      return nullptr;
    }
    auto* self = static_cast<FFIFunction*>(data);
    const size_t expected = self->arg_types_.size();
    bool needs_js = false;
    if (argc == expected && !self->entry_defer_ && self->call_depth_ == 0 && self->errcheck_callback_.IsEmpty())
      [[likely]] {
      const LibraryCallScope scope(self->library_, env);
      aotffi::DirectCallFrame df;
      aotffi::InitDirectFrame(self->native_plan_.plan.signature, df);
      const CType* const types = self->arg_types_.data();
      bool complete = true;
      for (size_t i = 0; i < expected; i++) {
        uint8_t* const slot = self->native_plan_.plan.signature.DirectAt(df, i);
        const Napi::Value val(env, args[i]);
        const CType type = types[i];
        double number;
        if (napi_fast::TryDouble(val, number)) [[likely]] {
          if (type == CType::CTYPES_DOUBLE) {
            StoreDirectFrameSlot(df, slot, number);
            continue;
          }
          if (type == CType::CTYPES_FLOAT) {
            StoreDirectFrameSlot(df, slot, static_cast<float>(number));
            continue;
          }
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
        } else {
          if (self->entry_allow_fixed_box_ &&
              TryStoreBoxedFixedToDirectFrame(env, self->BoxArena(), args[i], type, df, slot)) {
            continue;
          }
          const auto kind = val.Type();
          if (kind == napi_object || kind == napi_function) {
            needs_js = true;
            complete = false;
            break;
          }
          if (type == CType::CTYPES_DOUBLE || type == CType::CTYPES_FLOAT) {
            try {
              const double d = DoubleArgSlow(val);
              if (type == CType::CTYPES_FLOAT) {
                StoreDirectFrameSlot(df, slot, static_cast<float>(d));
              } else {
                StoreDirectFrameSlot(df, slot, d);
              }
            } catch (const Napi::Error& e) {
              throw ArgumentErrorFor(env, i, e);
            }
          } else if (kind == napi_bigint) {
            bool lossless;
            MarshalDirectFrameIntegerBits(val.As<Napi::BigInt>().Uint64Value(&lossless), type, df, slot);
          } else if (kind == napi_boolean) {
            MarshalDirectFrameIntegerBits(val.As<Napi::Boolean>().Value() ? 1u : 0u, type, df, slot);
          } else {
            complete = false;
            break;
          }
        }
      }
      if (complete) [[likely]] {
        const CountScope depth(&self->call_depth_);
        const CTypesAddon::ScopelessCallbacks callbacks(self->addon_);
        alignas(8) std::array<std::byte, 8> out{};
        const auto saved = self->SwapInErrorState();
        ForeignFault fault;
        InvokeForeign(fault, aotffi::DirectFrameInvoker{}, &self->native_plan_.plan.signature, &df, self->fn_ptr_,
                      out.data());
        self->CaptureErrorState(saved);
        ThrowIfForeignFault(Napi::Env(env), fault);
        return ReturnScalar(env, self->return_type_, out.data());
      }
    }
    if (needs_js) {
      return self->CallEntryFallback(env, info);
    }
    return FastEntry<Capacity>(env, info);
  });
}

template <size_t Capacity>
napi_value FFIFunction::ScalarFrameEntry(napi_env env, napi_callback_info info) noexcept {
  std::array<napi_value, Capacity> args;
  size_t argc = 0;
  void* data = nullptr;
  if (!napi_fast::TryGetArguments(env, info, args, argc, data)) [[unlikely]] {
    return ScalarFrameEntrySlow<Capacity>(env, info);
  }
  auto* const self = static_cast<FFIFunction*>(data);
  const size_t expected = self->arg_types_.size();
  Library* const lib = self->library_;
  if (argc != expected || self->entry_defer_ || self->call_depth_ != 0 || !self->errcheck_callback_.IsEmpty() ||
      (lib != nullptr && !lib->IsLoaded())) [[unlikely]] {
    return argc > expected
             ? VariadicFrameEntryWithCount(env, info, self, argc, std::span(args).first(std::min(argc, Capacity)))
             : ScalarFrameEntrySlow<Capacity>(env, info);
  }
  aotffi::DirectCallFrame df;
  aotffi::InitDirectFrame(self->native_plan_.plan.signature, df);
  const CType* const types = self->arg_types_.data();
  for (size_t i = 0; i < expected; i++) {
    uint8_t* const slot = self->native_plan_.plan.signature.DirectAt(df, i);
    if (!TryStoreRawScalarToDirectFrame(env, args[i], types[i], df, slot)) [[unlikely]] {
      return ScalarFrameEntrySlow<Capacity>(env, info);
    }
  }
  uint64_t out = 0;
  if (!(self->capture_last_error_ || self->capture_errno_)) [[likely]] {
    RawFastCallGuard guard;
    guard.Enter(lib, self->addon_, self->call_depth_);
#if defined(_WIN32) && defined(_MSC_VER)
    ForeignFault fault;
    __try {
      aotffi::InvokeDirectFrame(self->native_plan_.plan.signature, df, self->fn_ptr_, &out);
    } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
      if (fault.code == EXCEPTION_STACK_OVERFLOW) {
        _resetstkoflw();
      }
      guard.Leave();
      return RaiseForeignFault(env, fault);
    }
#else
    aotffi::InvokeDirectFrame(self->native_plan_.plan.signature, df, self->fn_ptr_, &out);
#endif
    guard.Leave();
  } else {
    CTypesAddon* const addon = self->addon_;
    uint32_t saved_budget = 0;
    if (lib != nullptr) {
      lib->BeginCall();
    }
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
      if (lib != nullptr) {
        lib->EndCall();
      }
    };
#if defined(_WIN32) && defined(_MSC_VER)
    ForeignFault fault;
    __try {
      aotffi::InvokeDirectFrame(self->native_plan_.plan.signature, df, self->fn_ptr_, &out);
    } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
      if (fault.code == EXCEPTION_STACK_OVERFLOW) {
        _resetstkoflw();
      }
      leave();
      return RaiseForeignFault(env, fault);
    }
#else
    aotffi::InvokeDirectFrame(self->native_plan_.plan.signature, df, self->fn_ptr_, &out);
#endif
    leave();
  }
  return RawReturnScalar(env, self->return_type_, &out);
}

napi_callback FFIFunction::SelectUnarySameCall(bool public_call) const noexcept {
  if (!simple_call_ || fn_ptr_ == nullptr || !native_plan_.plan.fixed || scalar_as_buffer_ || arg_types_.size() != 1 ||
      arg_types_[0] != return_type_) {
    return nullptr;
  }
  return DispatchArithmeticCType(return_type_, nullptr, [public_call]<typename T>() -> napi_callback {
    return public_call ? &UnarySameEntry<T, true, false> : &UnarySameEntry<T, false, true>;
  });
}

napi_callback FFIFunction::SelectBinarySameCall(bool public_call) const noexcept {
  if (!simple_call_ || fn_ptr_ == nullptr || !native_plan_.plan.fixed || scalar_as_buffer_ || arg_types_.size() != 2 ||
      arg_types_[0] != return_type_ || arg_types_[1] != return_type_) {
    return nullptr;
  }
  return DispatchArithmeticCType(return_type_, nullptr, [public_call]<typename T>() -> napi_callback {
    return public_call ? &BinarySameEntry<T, true, false> : &BinarySameEntry<T, false, true>;
  });
}

napi_callback FFIFunction::SelectNullaryFastEntry(napi_callback default_callback) const noexcept {
  if (arg_types_.size() != 0 || !native_plan_.plan.fixed || scalar_as_buffer_) {
    return default_callback;
  }
  return DispatchArithmeticCType<true>(return_type_, default_callback,
                                       []<typename T>() -> napi_callback { return &NullaryEntry<T>; });
}

napi_callback FFIFunction::SelectScalarFastEntry(napi_callback default_callback) const noexcept {
  const size_t declared = arg_types_.size();
  napi_callback callback = default_callback;
  constexpr std::array mixed = {CType::CTYPES_INT8, CType::CTYPES_UINT8, CType::CTYPES_INT16, CType::CTYPES_UINT16};
  // Solo prototipi esatti T(T) o T(T, T), già ammessi dall'invoker per questa ABI.
  if (native_plan_.plan.fixed && !scalar_as_buffer_ && declared == 1 && arg_types_[0] == return_type_) {
    callback = DispatchArithmeticCType(return_type_, default_callback,
                                       []<typename T>() -> napi_callback { return &UnarySameEntry<T>; });
  }
  if (callback == default_callback && native_plan_.plan.fixed && !scalar_as_buffer_ && declared == 2 &&
      arg_types_[0] == return_type_ && arg_types_[1] == return_type_) {
    callback = DispatchArithmeticCType(return_type_, default_callback,
                                       []<typename T>() -> napi_callback { return &BinarySameEntry<T>; });
  }
  if (callback == default_callback && !scalar_as_buffer_) {
    if (native_plan_.plan.fixed && declared >= 1 && declared <= abi::kMaxDirectArgs &&
        std::ranges::all_of(arg_types_, [](CType t) {
          return t == CType::CTYPES_INT32 || t == CType::CTYPES_DOUBLE || t == CType::CTYPES_FLOAT;
        })) {
      const auto select_arity = [declared]<typename R>() -> napi_callback {
        switch (declared) {
          case 1:
            return &FFIFunction::CoreDirectEntry<R, 1>;
          case 2:
            return &FFIFunction::CoreDirectEntry<R, 2>;
          case 3:
            return &FFIFunction::CoreDirectEntry<R, 3>;
          default:
            return &FFIFunction::CoreDirectEntry<R, 4>;
        }
      };
      switch (return_type_) {
        case CType::CTYPES_VOID:
          callback = select_arity.template operator()<void>();
          break;
        case CType::CTYPES_INT32:
          callback = select_arity.template operator()<int32_t>();
          break;
        case CType::CTYPES_FLOAT:
          callback = select_arity.template operator()<float>();
          break;
        case CType::CTYPES_DOUBLE:
          callback = select_arity.template operator()<double>();
          break;
        case CType::CTYPES_STRUCT:
          if (struct_result_data_ != nullptr && return_struct_info_ != nullptr &&
              return_struct_info_->GetSize() <= kMaxSimpleStructReturn) {
            callback = select_arity.template operator()<StructReturn>();
          }
          break;
        default:
          if (IsDirectScalarReturn(return_type_)) {
            callback = select_arity.template operator()<AnyScalarReturn>();
          }
          break;
      }
    } else if ((native_plan_.plan.fixed != nullptr || native_plan_.plan.signature.CanDirectFrame()) &&
               declared <= kMaxSimpleArgs && IsDirectScalarReturn(return_type_) && declared >= 1 &&
               std::ranges::all_of(arg_types_, [](CType t) { return t == CType::CTYPES_INT32; })) {
      callback = declared <= 2               ? &FFIFunction::AllInt32Entry<2>
                 : declared <= 4             ? &FFIFunction::AllInt32Entry<4>
                 : declared <= kFastCallArgs ? &FFIFunction::AllInt32Entry<kFastCallArgs>
                 : declared <= 16            ? &FFIFunction::AllInt32Entry<16>
                                             : &FFIFunction::AllInt32Entry<kMaxSimpleArgs>;
    } else if (!native_plan_.plan.fixed && native_plan_.plan.signature.CanDirectFrame() && declared <= kMaxSimpleArgs &&
               IsDirectScalarReturn(return_type_) && std::ranges::all_of(arg_types_, IsNumericCType)) {
      callback = declared <= 2               ? &FFIFunction::ScalarFrameEntry<2>
                 : declared <= 4             ? &FFIFunction::ScalarFrameEntry<4>
                 : declared <= kFastCallArgs ? &FFIFunction::ScalarFrameEntry<kFastCallArgs>
                 : declared <= 16            ? &FFIFunction::ScalarFrameEntry<16>
                                             : &FFIFunction::ScalarFrameEntry<kMaxSimpleArgs>;
    }
  }
  if (!scalar_as_buffer_ && !native_plan_.plan.fixed && native_plan_.plan.signature.CanDirectFrame() &&
      (return_type_ == CType::CTYPES_INT32 || return_type_ == CType::CTYPES_INT64) && declared >= 4 && declared <= 16 &&
      (declared % 4 == 0 || declared > 8)) {
    const auto groups = std::span(arg_types_);
    bool matches = true;
    for (size_t i = 0; i < declared && matches; i += 4) {
      const auto length = std::min(size_t{4}, declared - i);
      matches = std::ranges::equal(groups.subspan(i, length), std::span(mixed).first(length));
    }
    if (matches) {
      constexpr std::array<napi_callback, 4> entries = {&MixedEntry<4>, &MixedEntry<8>, &MixedEntry<12>,
                                                        &MixedEntry<16>};
      callback = declared % 4 == 0 ? entries[declared / 4 - 1] : &MixedEntry<0>;
    }
  }
  return callback;
}

}  // namespace ctypes
