#include <algorithm>

#include "addon.h"
#include "call/function_fast_helpers.h"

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
  CTypesAddon* const addon = self->addon_;
  uint32_t saved_budget = 0;
  if (lib != nullptr) {
    lib->BeginCall();
  }
  self->call_depth_ = 1;
  if (addon != nullptr) [[likely]] {
    saved_budget = addon->EnterScopelessCallbacks();
#ifdef _WIN32
    StoreSystemLastError(addon->system_last_error);
#endif
  }
  const auto leave = [&]() CTYPES_INLINE_LAMBDA {
    if (addon != nullptr) [[likely]] {
#ifdef _WIN32
      addon->system_last_error = LoadSystemLastError();
#endif
      addon->LeaveScopelessCallbacks(saved_budget);
    }
    self->call_depth_ = 0;
    if (lib != nullptr) {
      lib->EndCall();
    }
  };
  if constexpr (std::is_void_v<T>) {
#if defined(_WIN32) && defined(_MSC_VER)
    ForeignFault fault;
    __try {
      reinterpret_cast<void (*)() noexcept>(self->fn_ptr_)();
    } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
      if (fault.code == EXCEPTION_STACK_OVERFLOW) {
        _resetstkoflw();
      }
      leave();
      return RaiseForeignFault(env, fault);
    }
#else
    reinterpret_cast<void (*)() noexcept>(self->fn_ptr_)();
#endif
    leave();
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
      leave();
      return RaiseForeignFault(env, fault);
    }
#else
    out = reinterpret_cast<CallT (*)() noexcept>(self->fn_ptr_)();
#endif
    leave();
    if constexpr (std::same_as<T, bool>) {
      return napi_fast::RawBool(env, out != 0);
    } else if constexpr (std::floating_point<T>) {
      return napi_fast::RawDouble(env, static_cast<double>(out));
    } else if constexpr (sizeof(T) == sizeof(uint64_t) && std::is_unsigned_v<T>) {
      return napi_fast::RawUint64BigInt(env, out);
    } else if constexpr (sizeof(T) == sizeof(uint64_t)) {
      return napi_fast::RawInt64BigInt(env, out);
    } else if constexpr (std::is_unsigned_v<T>) {
      return napi_fast::RawUint32(env, out);
    } else {
      return napi_fast::RawInt32(env, out);
    }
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
  if constexpr (std::same_as<T, bool>) {
    return napi_fast::RawBool(env, out != 0);
  } else if constexpr (std::floating_point<T>) {
    return napi_fast::RawDouble(env, static_cast<double>(out));
  } else if constexpr (sizeof(T) == sizeof(uint64_t) && std::is_unsigned_v<T>) {
    return napi_fast::RawUint64BigInt(env, out);
  } else if constexpr (sizeof(T) == sizeof(uint64_t)) {
    return napi_fast::RawInt64BigInt(env, out);
  } else if constexpr (std::is_unsigned_v<T>) {
    return napi_fast::RawUint32(env, out);
  } else {
    return napi_fast::RawInt32(env, out);
  }
}

template <typename T>
napi_value FFIFunction::UnarySameEntry(napi_env env, napi_callback_info info) noexcept {
  static_assert(std::is_arithmetic_v<T>);
  std::array<napi_value, 1> argv;
  size_t argc = 0;
  void* data = nullptr;
  if (!napi_fast::TryGetArguments(env, info, argv, argc, data)) [[unlikely]] {
    return FastEntry<2, 1, T>(env, info);
  }
  auto* const self = static_cast<FFIFunction*>(data);
  Library* const lib = self->library_;
  if (argc != 1 || self->entry_defer_ || self->call_depth_ != 0 || !self->errcheck_callback_.IsEmpty() ||
      (lib != nullptr && !lib->IsLoaded())) [[unlikely]] {
    return FastEntry<2, 1, T>(env, info);
  }
  T arg{};
  if constexpr (std::same_as<T, bool>) {
    if (!napi_fast::TryRawBool(env, argv[0], arg)) [[unlikely]] {
      return FastEntry<2, 1, T>(env, info);
    }
  } else if constexpr (std::floating_point<T>) {
    double d = 0;
    if (!napi_fast::TryRawDouble(env, argv[0], d)) [[unlikely]] {
      return FastEntry<2, 1, T>(env, info);
    }
    arg = static_cast<T>(d);
  } else if constexpr (sizeof(T) == sizeof(uint64_t)) {
    uint64_t bits = 0;
    if (napi_fast::TryRawBigIntWord(env, argv[0], bits)) [[likely]] {
      arg = static_cast<T>(bits);
    } else {
      double d = 0;
      int64_t v = 0;
      if (!napi_fast::TryRawDouble(env, argv[0], d) || !TryExactInt(d, v)) [[unlikely]] {
        return FastEntry<2, 1, T>(env, info);
      }
      arg = static_cast<T>(v);
    }
  } else {
    using IntT = std::conditional_t<std::is_unsigned_v<T>, uint32_t, int32_t>;
    double d = 0;
    IntT v = 0;
    if (!napi_fast::TryRawDouble(env, argv[0], d) || !TryExactInt(d, v)) [[unlikely]] {
      return FastEntry<2, 1, T>(env, info);
    }
    arg = static_cast<T>(v);
  }
  if (self->capture_last_error_ || self->capture_errno_) [[unlikely]] {
    return UnarySameCapturedEntry<T>(env, self, arg);
  }
  CTypesAddon* const addon = self->addon_;
  uint32_t saved_budget = 0;
  if (lib != nullptr) {
    lib->BeginCall();
  }
  self->call_depth_ = 1;
  if (addon != nullptr) [[likely]] {
    saved_budget = addon->EnterScopelessCallbacks();
#ifdef _WIN32
    StoreSystemLastError(addon->system_last_error);
#endif
  }
  const auto leave = [&]() CTYPES_INLINE_LAMBDA {
    if (addon != nullptr) [[likely]] {
#ifdef _WIN32
      addon->system_last_error = LoadSystemLastError();
#endif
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
  if constexpr (std::same_as<T, bool>) {
    return napi_fast::RawBool(env, out != 0);
  } else if constexpr (std::floating_point<T>) {
    return napi_fast::RawDouble(env, static_cast<double>(out));
  } else if constexpr (sizeof(T) == sizeof(uint64_t) && std::is_unsigned_v<T>) {
    return napi_fast::RawUint64BigInt(env, out);
  } else if constexpr (sizeof(T) == sizeof(uint64_t)) {
    return napi_fast::RawInt64BigInt(env, out);
  } else if constexpr (std::is_unsigned_v<T>) {
    return napi_fast::RawUint32(env, out);
  } else {
    return napi_fast::RawInt32(env, out);
  }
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
            MarshalIntegerBits(val.As<Napi::BigInt>().Uint64Value(&lossless), T,
                               self->native_plan_.plan.signature.DirectAt(df, i));
            return true;
          }
          needs_js = kind == napi_object || kind == napi_function;
          return false;
        }
        try {
          MarshalNumber(val, number, T, self->native_plan_.plan.signature.DirectAt(df, i));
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
  for (size_t i = 0; i < full; i += 4) {
    if (!TryStoreNarrowNumber<int8_t>(env, args[i], MixedDirectSlot<Count>(self->native_plan_.plan.signature, df, i)) ||
        !TryStoreNarrowNumber<uint8_t>(env, args[i + 1],
                                       MixedDirectSlot<Count>(self->native_plan_.plan.signature, df, i + 1)) ||
        !TryStoreNarrowNumber<int16_t>(env, args[i + 2],
                                       MixedDirectSlot<Count>(self->native_plan_.plan.signature, df, i + 2)) ||
        !TryStoreNarrowNumber<uint16_t>(
          env, args[i + 3], MixedDirectSlot<Count>(self->native_plan_.plan.signature, df, i + 3))) [[unlikely]] {
      return MixedEntrySlow<Count>(env, info);
    }
  }
  if constexpr (Count == 0) {
    if (!TryStoreNarrowNumber<int8_t>(env, args[full], self->native_plan_.plan.signature.DirectAt(df, full)) ||
        (expected - full >= 2 && !TryStoreNarrowNumber<uint8_t>(
                                   env, args[full + 1], self->native_plan_.plan.signature.DirectAt(df, full + 1))) ||
        (expected - full >= 3 &&
         !TryStoreNarrowNumber<int16_t>(env, args[full + 2], self->native_plan_.plan.signature.DirectAt(df, full + 2))))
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

template <typename R>
napi_value FFIFunction::CoreDirectEntry(napi_env env, napi_callback_info info) noexcept {
  std::array<napi_value, abi::kMaxDirectArgs> args;
  size_t argc = 0;
  void* data = nullptr;
  if (!napi_fast::TryGetArguments(env, info, args, argc, data)) [[unlikely]] {
    return CoreDirectEntrySlow<R>(env, info);
  }
  auto* const self = static_cast<FFIFunction*>(data);
  const size_t expected = self->arg_types_.size();
  Library* const lib = self->library_;
  if (argc != expected || self->entry_defer_ || self->call_depth_ != 0 || !self->errcheck_callback_.IsEmpty() ||
      (lib != nullptr && !lib->IsLoaded())) [[unlikely]] {
    return CoreDirectEntrySlow<R>(env, info);
  }
  if constexpr (std::same_as<R, StructReturn>) {
    if (!self->struct_result_shared_ || self->struct_result_data_ == nullptr) [[unlikely]] {
      return CoreDirectEntrySlow<R>(env, info);
    }
  }
  alignas(16) std::array<uint64_t, abi::kMaxDirectArgs> slots;
  std::array<void*, abi::kMaxDirectArgs> ptrs;
  for (size_t i = 0; i < expected; i++) {
    uint8_t* const slot = reinterpret_cast<uint8_t*>(&slots[i]);
    ptrs[i] = slot;
    double number = 0;
    if (!napi_fast::TryRawDouble(env, args[i], number)) [[unlikely]] {
      return CoreDirectEntrySlow<R>(env, info);
    }
    const CType type = self->arg_types_[i];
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
  uint64_t out = 0;
  void* const ret_ptr =
    std::same_as<R, StructReturn> ? static_cast<void*>(self->struct_result_data_) : static_cast<void*>(&out);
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
  if constexpr (std::same_as<R, StructReturn>) {
    return napi_fast::RawRefValue(env, self->struct_result_);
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
      aotffi::DirectCallFrame df;
      aotffi::InitDirectFrame(self->native_plan_.plan.signature, df);
      bool complete = true;
      for (size_t i = 0; i < expected; i++) {
        const Napi::Value val(env, args[i]);
        double number;
        if (napi_fast::TryDouble(val, number)) [[likely]] {
          if (int32_t v; TryExactInt(number, v)) [[likely]] {
            StoreArgument(self->native_plan_.plan.signature.DirectAt(df, i), v);
            continue;
          }
          try {
            StoreArgument(self->native_plan_.plan.signature.DirectAt(df, i), Int32FromNumber(val, number));
          } catch (const Napi::Error& e) {
            throw ArgumentErrorFor(env, i, e);
          }
        } else {
          const auto kind = val.Type();
          if (kind == napi_bigint) {
            bool lossless;
            StoreArgument(self->native_plan_.plan.signature.DirectAt(df, i),
                          static_cast<int32_t>(val.As<Napi::BigInt>().Uint64Value(&lossless)));
          } else if (kind == napi_boolean) {
            StoreArgument(self->native_plan_.plan.signature.DirectAt(df, i),
                          static_cast<int32_t>(val.As<Napi::Boolean>().Value() ? 1 : 0));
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
    StoreArgument(self->native_plan_.plan.signature.DirectAt(df, i), v);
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
  uint64_t out = 0;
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
            StoreArgument(slot, number);
            continue;
          }
          if (type == CType::CTYPES_FLOAT) {
            StoreArgument(slot, static_cast<float>(number));
            continue;
          }
          if (type == CType::CTYPES_INT32) {
            if (int32_t v; TryExactInt(number, v)) [[likely]] {
              StoreArgument(slot, v);
              continue;
            }
          }
          try {
            MarshalNumber(val, number, type, slot);
          } catch (const Napi::Error& e) {
            throw ArgumentErrorFor(env, i, e);
          }
        } else {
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
            MarshalIntegerBits(val.As<Napi::BigInt>().Uint64Value(&lossless), type, slot);
          } else if (kind == napi_boolean) {
            MarshalIntegerBits(val.As<Napi::Boolean>().Value() ? 1u : 0u, type, slot);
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
    return ScalarFrameEntrySlow<Capacity>(env, info);
  }
  aotffi::DirectCallFrame df;
  aotffi::InitDirectFrame(self->native_plan_.plan.signature, df);
  const CType* const types = self->arg_types_.data();
  for (size_t i = 0; i < expected; i++) {
    uint8_t* const slot = self->native_plan_.plan.signature.DirectAt(df, i);
    const napi_value val = args[i];
    switch (types[i]) {
      case CType::CTYPES_DOUBLE: {
        double d = 0;
        if (!napi_fast::TryRawDouble(env, val, d)) [[unlikely]] {
          return ScalarFrameEntrySlow<Capacity>(env, info);
        }
        StoreArgument(slot, d);
        break;
      }
      case CType::CTYPES_FLOAT: {
        double d = 0;
        if (!napi_fast::TryRawDouble(env, val, d)) [[unlikely]] {
          return ScalarFrameEntrySlow<Capacity>(env, info);
        }
        StoreArgument(slot, static_cast<float>(d));
        break;
      }
      case CType::CTYPES_INT32: {
        double d = 0;
        int32_t v = 0;
        if (!napi_fast::TryRawDouble(env, val, d) || !TryExactInt(d, v)) [[unlikely]] {
          return ScalarFrameEntrySlow<Capacity>(env, info);
        }
        StoreArgument(slot, v);
        break;
      }
      case CType::CTYPES_UINT32: {
        double d = 0;
        uint32_t v = 0;
        if (!napi_fast::TryRawDouble(env, val, d) || !TryExactInt(d, v)) [[unlikely]] {
          return ScalarFrameEntrySlow<Capacity>(env, info);
        }
        StoreArgument(slot, v);
        break;
      }
      case CType::CTYPES_INT8:
        if (!TryStoreNarrowNumber<int8_t>(env, val, slot)) [[unlikely]] {
          return ScalarFrameEntrySlow<Capacity>(env, info);
        }
        break;
      case CType::CTYPES_UINT8:
        if (!TryStoreNarrowNumber<uint8_t>(env, val, slot)) [[unlikely]] {
          return ScalarFrameEntrySlow<Capacity>(env, info);
        }
        break;
      case CType::CTYPES_INT16:
        if (!TryStoreNarrowNumber<int16_t>(env, val, slot)) [[unlikely]] {
          return ScalarFrameEntrySlow<Capacity>(env, info);
        }
        break;
      case CType::CTYPES_UINT16:
        if (!TryStoreNarrowNumber<uint16_t>(env, val, slot)) [[unlikely]] {
          return ScalarFrameEntrySlow<Capacity>(env, info);
        }
        break;
      case CType::CTYPES_INT64:
      case CType::CTYPES_SSIZE_T: {
        if (uint64_t bits; napi_fast::TryRawBigIntWord(env, val, bits)) [[likely]] {
          StoreArgument(slot, static_cast<int64_t>(bits));
        } else {
          double d = 0;
          int64_t v = 0;
          if (!napi_fast::TryRawDouble(env, val, d) || !TryExactInt(d, v)) [[unlikely]] {
            return ScalarFrameEntrySlow<Capacity>(env, info);
          }
          StoreArgument(slot, v);
        }
        break;
      }
      case CType::CTYPES_UINT64:
      case CType::CTYPES_SIZE_T: {
        if (uint64_t bits; napi_fast::TryRawBigIntWord(env, val, bits)) [[likely]] {
          StoreArgument(slot, bits);
        } else {
          double d = 0;
          uint64_t v = 0;
          if (!napi_fast::TryRawDouble(env, val, d) || !TryExactInt(d, v)) [[unlikely]] {
            return ScalarFrameEntrySlow<Capacity>(env, info);
          }
          StoreArgument(slot, v);
        }
        break;
      }
      case CType::CTYPES_LONG: {
        if constexpr (sizeof(long) == sizeof(int64_t)) {
          if (uint64_t bits; napi_fast::TryRawBigIntWord(env, val, bits)) [[likely]] {
            StoreArgument(slot, static_cast<long>(bits));
          } else {
            double d = 0;
            int64_t v = 0;
            if (!napi_fast::TryRawDouble(env, val, d) || !TryExactInt(d, v)) [[unlikely]] {
              return ScalarFrameEntrySlow<Capacity>(env, info);
            }
            StoreArgument(slot, static_cast<long>(v));
          }
        } else {
          double d = 0;
          int32_t v = 0;
          if (!napi_fast::TryRawDouble(env, val, d) || !TryExactInt(d, v)) [[unlikely]] {
            return ScalarFrameEntrySlow<Capacity>(env, info);
          }
          StoreArgument(slot, static_cast<long>(v));
        }
        break;
      }
      case CType::CTYPES_ULONG: {
        if constexpr (sizeof(unsigned long) == sizeof(uint64_t)) {
          if (uint64_t bits; napi_fast::TryRawBigIntWord(env, val, bits)) [[likely]] {
            StoreArgument(slot, static_cast<unsigned long>(bits));
          } else {
            double d = 0;
            uint64_t v = 0;
            if (!napi_fast::TryRawDouble(env, val, d) || !TryExactInt(d, v)) [[unlikely]] {
              return ScalarFrameEntrySlow<Capacity>(env, info);
            }
            StoreArgument(slot, static_cast<unsigned long>(v));
          }
        } else {
          double d = 0;
          uint32_t v = 0;
          if (!napi_fast::TryRawDouble(env, val, d) || !TryExactInt(d, v)) [[unlikely]] {
            return ScalarFrameEntrySlow<Capacity>(env, info);
          }
          StoreArgument(slot, static_cast<unsigned long>(v));
        }
        break;
      }
      default:
        return ScalarFrameEntrySlow<Capacity>(env, info);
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
  uint64_t out = 0;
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
  return RawReturnScalar(env, self->return_type_, &out);
}

napi_callback FFIFunction::SelectNullaryFastEntry(napi_callback default_callback) const noexcept {
  if (arg_types_.size() != 0 || !native_plan_.plan.fixed || scalar_as_buffer_) {
    return default_callback;
  }
  switch (return_type_) {
    case CType::CTYPES_VOID:
      return &NullaryEntry<void>;
    case CType::CTYPES_BOOL:
      return &NullaryEntry<bool>;
    case CType::CTYPES_INT8:
      return &NullaryEntry<int8_t>;
    case CType::CTYPES_UINT8:
      return &NullaryEntry<uint8_t>;
    case CType::CTYPES_INT16:
      return &NullaryEntry<int16_t>;
    case CType::CTYPES_UINT16:
      return &NullaryEntry<uint16_t>;
    case CType::CTYPES_INT32:
      return &NullaryEntry<int32_t>;
    case CType::CTYPES_UINT32:
      return &NullaryEntry<uint32_t>;
    case CType::CTYPES_INT64:
      return &NullaryEntry<int64_t>;
    case CType::CTYPES_UINT64:
      return &NullaryEntry<uint64_t>;
    case CType::CTYPES_FLOAT:
      return &NullaryEntry<float>;
    case CType::CTYPES_DOUBLE:
      return &NullaryEntry<double>;
    default:
      return default_callback;
  }
}

napi_callback FFIFunction::SelectScalarFastEntry(napi_callback default_callback) const noexcept {
  const size_t declared = arg_types_.size();
  napi_callback callback = default_callback;
  constexpr std::array mixed = {CType::CTYPES_INT8, CType::CTYPES_UINT8, CType::CTYPES_INT16, CType::CTYPES_UINT16};
  // Solo prototipi esatti T(T), già ammessi dall'invoker per questa ABI.
  if (native_plan_.plan.fixed && !scalar_as_buffer_ && declared == 1 && arg_types_[0] == return_type_) {
    switch (return_type_) {
      case CType::CTYPES_BOOL:
        callback = &UnarySameEntry<bool>;
        break;
      case CType::CTYPES_INT8:
        callback = &UnarySameEntry<int8_t>;
        break;
      case CType::CTYPES_UINT8:
        callback = &UnarySameEntry<uint8_t>;
        break;
      case CType::CTYPES_INT16:
        callback = &UnarySameEntry<int16_t>;
        break;
      case CType::CTYPES_UINT16:
        callback = &UnarySameEntry<uint16_t>;
        break;
      case CType::CTYPES_INT32:
        callback = &UnarySameEntry<int32_t>;
        break;
      case CType::CTYPES_UINT32:
        callback = &UnarySameEntry<uint32_t>;
        break;
      case CType::CTYPES_INT64:
        callback = &UnarySameEntry<int64_t>;
        break;
      case CType::CTYPES_UINT64:
        callback = &UnarySameEntry<uint64_t>;
        break;
      case CType::CTYPES_FLOAT:
        callback = &UnarySameEntry<float>;
        break;
      case CType::CTYPES_DOUBLE:
        callback = &UnarySameEntry<double>;
        break;
      default:
        break;
    }
  }
  if (callback == default_callback && !scalar_as_buffer_) {
    if (native_plan_.plan.fixed && declared <= abi::kMaxDirectArgs && std::ranges::all_of(arg_types_, [](CType t) {
          return t == CType::CTYPES_INT32 || t == CType::CTYPES_DOUBLE || t == CType::CTYPES_FLOAT;
        })) {
      switch (return_type_) {
        case CType::CTYPES_VOID:
          callback = &FFIFunction::CoreDirectEntry<void>;
          break;
        case CType::CTYPES_INT32:
          callback = &FFIFunction::CoreDirectEntry<int32_t>;
          break;
        case CType::CTYPES_FLOAT:
          callback = &FFIFunction::CoreDirectEntry<float>;
          break;
        case CType::CTYPES_DOUBLE:
          callback = &FFIFunction::CoreDirectEntry<double>;
          break;
        case CType::CTYPES_STRUCT:
          if (struct_result_data_ != nullptr && return_struct_info_ != nullptr &&
              return_struct_info_->GetSize() <= kMaxSimpleStructReturn) {
            callback = &FFIFunction::CoreDirectEntry<StructReturn>;
          }
          break;
        default:
          if (IsDirectScalarReturn(return_type_)) {
            callback = &FFIFunction::CoreDirectEntry<AnyScalarReturn>;
          }
          break;
      }
    } else if (!native_plan_.plan.fixed && native_plan_.plan.signature.CanDirectFrame() && declared <= kMaxSimpleArgs &&
               IsDirectScalarReturn(return_type_) && declared >= 1 &&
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
