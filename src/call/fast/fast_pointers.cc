#include <algorithm>

#include "call/fast/entry_prologue.h"
#include "runtime/addon.h"

namespace ctypes {

template <typename Frame>
napi_value FFIFunction::MatchInferredExtras(napi_env env,
                                            ExtraCallCache& plan,
                                            std::span<napi_value> args,
                                            Frame& frame,
                                            bool& matched) noexcept {
  return GuardNapiCall(env, [&]() -> napi_value {
    const ActiveLibraryCallScope lib(library_);
    const CountScope pin(&plan.in_use);
    const CountScope depth(&call_depth_);
    const CountScope converting(&addon_->entry_conversion_depth);
    const auto* const bits = addon_->entry_extras_bits;
    const auto expected = static_cast<double>(plan.inferred_type_code);
    // Il convertitore confronta la firma prima di leggere qualsiasi _buffer.
    // Anche se un getter cambia la MRU, il piano resta fissato fino all'ultima copia.
    const napi_value converter = napi_fast::RawRefValue(env, addon_->entry_extras_converter);
    const napi_value expected_val = napi_fast::RawDouble(env, expected);
    if (converter == nullptr || expected_val == nullptr) [[unlikely]] {
      return nullptr;
    }
    napi_value raw_code = nullptr;
    const napi_status call_status =
      napi_fast::CallFunctionStatus(env, expected_val, converter, args.size(), args.data(), raw_code);
    if (call_status != napi_ok) [[unlikely]] {
      return napi_fast::RaiseNapiStatusError(env, call_status);
    }
    double actual = -1;
    if (!napi_fast::TryRawDouble(env, raw_code, actual)) [[unlikely]] {
      throw Napi::Error::New(env, "Inconsistent extra argument conversion");
    }
    if (actual == -1) {
      return raw_code;
    }
    if (actual != expected) {
      throw Napi::Error::New(env, "Inconsistent extra argument conversion");
    }
    for (size_t i = 0; i < args.size(); ++i) {
      StoreTypedExtraBits(bits + i * sizeof(uint64_t), plan.extra_types[i], plan.plan.signature.DirectAt(frame, i));
    }
    matched = true;
    return raw_code;
  });
}

CTYPES_NOINLINE napi_value FFIFunction::InferredEntryWithArgs(napi_env env,
                                                              napi_callback_info info,
                                                              FFIFunction* self,
                                                              std::span<napi_value> preloaded,
                                                              size_t preloaded_argc) noexcept {
  Library* const lib = self->library_;
  ExtraCallCache* const mru = self->last_extra_cache_;
  if (self->scalar_as_buffer_ || !IsDirectScalarReturn(self->return_type_) || self->entry_defer_ ||
      self->call_depth_ != 0 || !self->errcheck_callback_.IsEmpty() || (lib != nullptr && !lib->IsLoaded()) ||
      mru == nullptr || !mru->valid || !mru->prepared || mru->total_args == 0 || mru->total_args > 16 ||
      mru->extra_count != mru->total_args || !mru->plan.signature.CanDirectFrame()) [[unlikely]] {
    return FastEntry<16>(env, info);
  }
  const size_t expected = mru->total_args;
  if (preloaded_argc != 0 && preloaded_argc != expected) [[unlikely]] {
    return FastEntry<16>(env, info);
  }
  std::array<napi_value, 16> full_args;
  std::span<napi_value> arg_span = preloaded;
  if (preloaded_argc == 0 || expected > preloaded.size()) {
    size_t argc = 0;
    void* data = nullptr;
    if (!napi_fast::TryGetArguments(env, info, std::span(full_args).first(expected), argc, data) || argc != expected)
      [[unlikely]] {
      return FastEntry<16>(env, info);
    }
    arg_span = std::span(full_args).first(expected);
  }
  aotffi::DirectCallFrame df;
  aotffi::InitDirectFrame(mru->plan.signature, df);
  CTypesAddon* const addon = self->addon_;
  if (mru->needs_typed_extras) {
    if (!mru->inferred_type_code || self->entry_convert_skip_ || !addon || addon->entry_conversion_depth ||
        !addon->entry_extras_bits) {
      return FastEntry<16>(env, info);
    }
    bool matched = false;
    if (!self->MatchInferredExtras(env, *mru, arg_span, df, matched)) {
      return nullptr;
    }
    if (!matched) {
      return FastEntry<16>(env, info);
    }
  } else {
    for (size_t i = 0; i < expected; i++) {
      double d = 0;
      int32_t v = 0;
      if (!napi_fast::TryRawDouble(env, arg_span[i], d) || !TryExactInt(d, v)) [[unlikely]] {
        return FastEntry<16>(env, info);
      }
      StoreArgument(mru->plan.signature.DirectAt(df, i), v);
    }
  }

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
  uint64_t out = 0;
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
  return RawReturnScalar(env, self->return_type_, &out);
}

CTYPES_NOINLINE napi_value FFIFunction::InferredEntryWithSelf(napi_env env,
                                                              napi_callback_info info,
                                                              FFIFunction* self) noexcept {
  return InferredEntryWithArgs(env, info, self, {}, 0);
}

napi_value FFIFunction::InferredEntry(napi_env env, napi_callback_info info) noexcept {
  std::array<napi_value, 4> args;
  size_t argc = 0;
  void* data = nullptr;
  if (!napi_fast::TryGetArguments(env, info, args, argc, data) || argc == 0) [[unlikely]] {
    return FastEntry<16>(env, info);
  }
  return InferredEntryWithArgs(env, info, static_cast<FFIFunction*>(data),
                               std::span(args).first(std::min(argc, args.size())), argc);
}

CTYPES_NOINLINE napi_value FFIFunction::UnaryStringEntrySlow(napi_env env, napi_callback_info info) noexcept {
  return GuardNapiCall(env, [&]() -> napi_value {
    std::array<napi_value, 2> args;
    size_t argc = 0;
    void* data = nullptr;
    if (!napi_fast::GetArguments(env, info, args, argc, data)) [[unlikely]] {
      return nullptr;
    }
    auto* self = static_cast<FFIFunction*>(data);
    if (argc == 1 && !self->entry_defer_ && self->call_depth_ == 0 && self->errcheck_callback_.IsEmpty()) [[likely]] {
      const LibraryCallScope scope(self->library_, env);
      const Napi::Value val(env, args[0]);
      if (const auto copied = self->CopyStringToScratch(val, 0)) {
        if (*copied + napi_fast::kMaxUtf8CharBytes + 1 <= kInlineStringBufferSize) {
          self->long_string_hints_ &= ~1u;
        } else {
          self->long_string_hints_ |= 1u;
        }
        const char* str = self->scratch_.strings.data();
        const CountScope depth(&self->call_depth_);
        const CTypesAddon::ScopelessCallbacks callbacks(self->addon_);
        alignas(8) std::array<std::byte, 8> out{};
        const auto saved = self->SwapInErrorState();
        ForeignFault fault;
        InvokeForeign(
          fault, [](void* fn, CType type, const char* arg, void* ret) { InvokeUnaryPointer(fn, type, arg, ret); },
          self->fn_ptr_, self->return_type_, str, out.data());
        self->CaptureErrorState(saved);
        ThrowIfForeignFault(Napi::Env(env), fault);
        return ReturnScalar(env, self->return_type_, out.data());
      }
    }
    return FastEntry<2>(env, info);
  });
}

CTYPES_NOINLINE napi_value FFIFunction::UnaryStringCapturedEntry(napi_env env,
                                                                 FFIFunction* self,
                                                                 const char* str) noexcept {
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
  uint64_t out = 0;
#if defined(_WIN32) && defined(_MSC_VER)
  ForeignFault fault;
  __try {
    InvokeUnaryPointer(self->fn_ptr_, self->return_type_, str, &out);
  } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
    if (fault.code == EXCEPTION_STACK_OVERFLOW) {
      _resetstkoflw();
    }
    leave();
    return RaiseForeignFault(env, fault);
  }
#else
  InvokeUnaryPointer(self->fn_ptr_, self->return_type_, str, &out);
#endif
  leave();
  return RawReturnScalar(env, self->return_type_, &out);
}

template <typename R>
napi_value FFIFunction::UnaryStringEntry(napi_env env, napi_callback_info info) noexcept {
  std::array<napi_value, 1> args;
  size_t argc = 0;
  void* data = nullptr;
  if (!napi_fast::TryGetArguments(env, info, args, argc, data)) [[unlikely]] {
    return UnaryStringEntrySlow(env, info);
  }
  auto* const self = static_cast<FFIFunction*>(data);
  Library* const lib = self->library_;
  if (argc != 1 || self->entry_defer_ || self->call_depth_ != 0 || !self->errcheck_callback_.IsEmpty() ||
      (lib != nullptr && !lib->IsLoaded())) [[unlikely]] {
    return UnaryStringEntrySlow(env, info);
  }
  const char* str = nullptr;
  bool is_string = false;
  size_t copied = 0;
  if ((self->long_string_hints_ & 1u) == 0) {
    if (napi_fast::TryRawCopyUtf8IfString(env, args[0], std::span(self->inline_strings_), copied, is_string))
      [[likely]] {
      str = self->inline_strings_.data();
    } else if (!is_string) [[unlikely]] {
      return UnaryStringEntrySlow(env, info);
    }
  }
  if (str == nullptr) [[unlikely]] {
    // Scratch già dimensionato e entro la soglia di ritenzione: copia con una sola chiamata N-API.
    if (self->scratch_.strings.capacity() <= 10 * 1024 * 1024 &&
        self->scratch_.strings.size() >= napi_fast::kMaxUtf8CharBytes + 2) {
      if (napi_fast::TryRawCopyUtf8IfString(env, args[0], std::span(self->scratch_.strings), copied, is_string)) {
        if (copied + napi_fast::kMaxUtf8CharBytes + 1 <= kInlineStringBufferSize) {
          self->long_string_hints_ &= ~1u;
        }
        str = self->scratch_.strings.data();
      }
    }
    if (str == nullptr) {
      return UnaryStringEntrySlow(env, info);
    }
  }
  if (self->capture_last_error_ || self->capture_errno_) [[unlikely]] {
    return UnaryStringCapturedEntry(env, self, str);
  }
  RawFastCallGuard guard;
  guard.Enter(lib, self->addon_, self->call_depth_);
  if constexpr (std::is_void_v<R>) {
#if defined(_WIN32) && defined(_MSC_VER)
    ForeignFault fault;
    __try {
      reinterpret_cast<void (*)(const char*) noexcept>(self->fn_ptr_)(str);
    } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
      if (fault.code == EXCEPTION_STACK_OVERFLOW) {
        _resetstkoflw();
      }
      guard.Leave();
      return RaiseForeignFault(env, fault);
    }
#else
    reinterpret_cast<void (*)(const char*) noexcept>(self->fn_ptr_)(str);
#endif
    guard.Leave();
    return napi_fast::RawUndefined(env);
  } else if constexpr (std::same_as<R, AnyScalarReturn>) {
    uint64_t out = 0;
#if defined(_WIN32) && defined(_MSC_VER)
    ForeignFault fault;
    __try {
      InvokeUnaryPointer(self->fn_ptr_, self->return_type_, str, &out);
    } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
      if (fault.code == EXCEPTION_STACK_OVERFLOW) {
        _resetstkoflw();
      }
      guard.Leave();
      return RaiseForeignFault(env, fault);
    }
#else
    InvokeUnaryPointer(self->fn_ptr_, self->return_type_, str, &out);
#endif
    guard.Leave();
    return RawReturnScalar(env, self->return_type_, &out);
  } else {
    R out{};
#if defined(_WIN32) && defined(_MSC_VER)
    ForeignFault fault;
    __try {
      out = reinterpret_cast<R (*)(const char*) noexcept>(self->fn_ptr_)(str);
    } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
      if (fault.code == EXCEPTION_STACK_OVERFLOW) {
        _resetstkoflw();
      }
      guard.Leave();
      return RaiseForeignFault(env, fault);
    }
#else
    out = reinterpret_cast<R (*)(const char*) noexcept>(self->fn_ptr_)(str);
#endif
    guard.Leave();
    return RawArithmeticToJS<R>(env, out);
  }
}

template <bool VerifiedView>
CTYPES_NOINLINE napi_value FFIFunction::UnaryPointerCallSlow(napi_env env, napi_callback_info info) noexcept {
  return GuardNapiCall(env, [&]() -> napi_value {
    std::array<napi_value, 2> args;
    size_t argc = 0;
    void* data = nullptr;
    if (!napi_fast::GetArguments(env, info, args, argc, data)) [[unlikely]] {
      return nullptr;
    }
    auto* self = static_cast<FFIFunction*>(data);
    if (self->pending_typed_extras_ != 0 || self->pending_struct_extras_ != nullptr ||
        self->pending_struct_set_ != nullptr) [[unlikely]] {
      return self->PendingPointerCall(env, info, args, argc);
    }
    return self->PointerCallFallback(env, info, args, argc, {});
  });
}

CTYPES_NOINLINE napi_value FFIFunction::UnaryPointerCapturedCall(napi_env env,
                                                                 FFIFunction* self,
                                                                 void* ptr,
                                                                 bool memory,
                                                                 const napi_value* args) noexcept {
  Library* const lib = self->library_;
  CTypesAddon* const addon = self->addon_;
  const uint64_t epoch = addon != nullptr ? addon->callback_epoch : 0;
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
    InvokeUnaryPointer(self->fn_ptr_, self->return_type_, ptr, &out);
  } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
    if (fault.code == EXCEPTION_STACK_OVERFLOW) {
      _resetstkoflw();
    }
    leave();
    return RaiseForeignFault(env, fault);
  }
#else
  InvokeUnaryPointer(self->fn_ptr_, self->return_type_, ptr, &out);
#endif
  leave();
  if (memory && (addon != nullptr ? addon->callback_epoch : 0) != epoch) [[unlikely]] {
    if (CheckDetachedRawArguments(env, args, 1, 1u)) {
      return nullptr;
    }
  }
  return RawReturnScalar(env, self->return_type_, &out);
}

template <bool VerifiedView, typename R>
napi_value FFIFunction::UnaryPointerCall(napi_env env, napi_callback_info info) noexcept {
  std::array<napi_value, 1> args;
  size_t argc = 0;
  void* data = nullptr;
  if (!napi_fast::TryGetArguments(env, info, args, argc, data)) [[unlikely]] {
    return UnaryPointerCallSlow<VerifiedView>(env, info);
  }
  auto* const self = static_cast<FFIFunction*>(data);
  if (self->pending_typed_extras_ != 0 || self->pending_struct_extras_ != nullptr ||
      self->pending_struct_set_ != nullptr) [[unlikely]] {
    return UnaryPointerCallSlow<VerifiedView>(env, info);
  }
  Library* const lib = self->library_;
  if (argc != 1 || !self->simple_call_ || self->call_depth_ != 0 || !self->errcheck_callback_.IsEmpty() ||
      (lib != nullptr && !lib->IsLoaded())) [[unlikely]] {
    return UnaryPointerCallSlow<VerifiedView>(env, info);
  }
  void* ptr = nullptr;
  bool memory = false;
  bool accepted = false;
  if constexpr (VerifiedView) {
    ptr = napi_fast::TryRawVerifiedViewData(env, args[0]);
    memory = ptr != nullptr;
    accepted = memory;
  } else {
    accepted = ResolveRawHintedPointer(env, args[0], self->pointer_hints_[0], ptr, memory);
  }
  if (!accepted) [[unlikely]] {
    return UnaryPointerCallSlow<VerifiedView>(env, info);
  }
  if (self->capture_last_error_ || self->capture_errno_) [[unlikely]] {
    return UnaryPointerCapturedCall(env, self, ptr, memory, args.data());
  }

  CTypesAddon* const addon = self->addon_;
  const uint64_t epoch = addon != nullptr ? addon->callback_epoch : 0;
  RawFastCallGuard guard;
  guard.Enter(lib, addon, self->call_depth_);
  if constexpr (std::is_void_v<R>) {
#if defined(_WIN32) && defined(_MSC_VER)
    ForeignFault fault;
    __try {
      reinterpret_cast<void (*)(void*) noexcept>(self->fn_ptr_)(ptr);
    } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
      if (fault.code == EXCEPTION_STACK_OVERFLOW) {
        _resetstkoflw();
      }
      guard.Leave();
      return RaiseForeignFault(env, fault);
    }
#else
    reinterpret_cast<void (*)(void*) noexcept>(self->fn_ptr_)(ptr);
#endif
    guard.Leave();
    if (memory && (addon != nullptr ? addon->callback_epoch : 0) != epoch) [[unlikely]] {
      if (CheckDetachedRawArguments(env, args.data(), 1, 1u)) {
        return nullptr;
      }
    }
    return napi_fast::RawUndefined(env);
  } else if constexpr (std::same_as<R, AnyScalarReturn>) {
    uint64_t out = 0;
#if defined(_WIN32) && defined(_MSC_VER)
    ForeignFault fault;
    __try {
      InvokeUnaryPointer(self->fn_ptr_, self->return_type_, ptr, &out);
    } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
      if (fault.code == EXCEPTION_STACK_OVERFLOW) {
        _resetstkoflw();
      }
      guard.Leave();
      return RaiseForeignFault(env, fault);
    }
#else
    InvokeUnaryPointer(self->fn_ptr_, self->return_type_, ptr, &out);
#endif
    guard.Leave();
    if (memory && (addon != nullptr ? addon->callback_epoch : 0) != epoch) [[unlikely]] {
      if (CheckDetachedRawArguments(env, args.data(), 1, 1u)) {
        return nullptr;
      }
    }
    return RawReturnScalar(env, self->return_type_, &out);
  } else {
    R out{};
#if defined(_WIN32) && defined(_MSC_VER)
    ForeignFault fault;
    __try {
      out = reinterpret_cast<R (*)(void*) noexcept>(self->fn_ptr_)(ptr);
    } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
      if (fault.code == EXCEPTION_STACK_OVERFLOW) {
        _resetstkoflw();
      }
      guard.Leave();
      return RaiseForeignFault(env, fault);
    }
#else
    out = reinterpret_cast<R (*)(void*) noexcept>(self->fn_ptr_)(ptr);
#endif
    guard.Leave();
    if (memory && (addon != nullptr ? addon->callback_epoch : 0) != epoch) [[unlikely]] {
      if (CheckDetachedRawArguments(env, args.data(), 1, 1u)) {
        return nullptr;
      }
    }
    return RawArithmeticToJS<R>(env, out);
  }
}

template <bool ReturnsStruct>
napi_value FFIFunction::UnaryStructCall(napi_env env, napi_callback_info info) {
  return GuardNapiCall(env, [&]() -> napi_value {
    std::array<napi_value, 2> args;
    size_t argc = 0;
    void* data = nullptr;
    if (!napi_fast::GetArguments(env, info, args, argc, data)) [[unlikely]] {
      return nullptr;
    }
    auto* self = static_cast<FFIFunction*>(data);
    if (self->pending_typed_extras_ != 0 || self->pending_struct_extras_ != nullptr ||
        self->pending_struct_set_ != nullptr) [[unlikely]] {
      return self->PendingPointerCall(env, info, args, argc);
    }
    if (argc == 1 && self->simple_call_ && self->call_depth_ == 0 && self->errcheck_callback_.IsEmpty()) [[likely]] {
      size_t length = 0;
      void* arg_data = napi_fast::TryViewData(Napi::Value(env, args[0]), &length);
      if (arg_data != nullptr && length >= self->unary_struct_size_) [[likely]] {
        const LibraryCallScope scope(self->library_, env);
        const CountScope depth(&self->call_depth_);
        const CTypesAddon::ScopelessCallbacks callbacks(self->addon_);
        constexpr size_t kOutSize = ReturnsStruct ? kMaxSimpleStructReturn : 8;
        constexpr size_t kOutAlign = ReturnsStruct ? kInlineReturnAlignment : 8;
        alignas(kOutAlign) std::array<std::byte, kOutSize> out{};
        const auto saved = self->SwapInErrorState();
        ForeignFault fault;
        InvokeForeign(fault, self->native_plan_.plan.fixed, self->fn_ptr_, &arg_data, out.data());
        self->CaptureErrorState(saved);
        ThrowIfForeignFault(Napi::Env(env), fault);
        if constexpr (ReturnsStruct) {
          return self->StructResult(out.data());
        } else {
          return RawReturnScalar(env, self->return_type_, out.data());
        }
      }
    }
    return self->PointerCallFallback(env, info, args, argc, {});
  });
}

CTYPES_NOINLINE napi_value FFIFunction::DirectPointerCallSlow(napi_env env, napi_callback_info info) noexcept {
  return GuardNapiCall(env, [&]() -> napi_value {
    std::array<napi_value, 4> args;
    size_t argc = 0;
    void* data = nullptr;
    if (!napi_fast::GetArguments(env, info, args, argc, data)) [[unlikely]] {
      return nullptr;
    }
    auto* self = static_cast<FFIFunction*>(data);
    std::unique_ptr<StructExtras> structs;
    const TypedExtras typed = self->TakeTypedExtras(structs, argc);
    return self->PointerCallFallback(env, info, args, argc, typed);
  });
}

// Percorso diretto per firme da 2-4 argomenti con puntatori e interi (es. memset,
// memcpy, memcmp, qsort): scrive direttamente nel frame evitando lo stack di SimpleCall.
napi_value FFIFunction::DirectPointerCall(napi_env env, napi_callback_info info) noexcept {
  std::array<napi_value, 4> args;
  size_t argc = 0;
  void* data = nullptr;
  if (!napi_fast::TryGetArguments(env, info, args, argc, data)) [[unlikely]] {
    return DirectPointerCallSlow(env, info);
  }
  auto* const self = static_cast<FFIFunction*>(data);
  if (self->pending_typed_extras_ != 0 || self->pending_struct_extras_ != nullptr ||
      self->pending_struct_set_ != nullptr) [[unlikely]] {
    return DirectPointerCallSlow(env, info);
  }
  const size_t expected = self->arg_types_.size();
  Library* const lib = self->library_;
  if (argc != expected || !self->simple_call_ || self->call_depth_ != 0 || !self->errcheck_callback_.IsEmpty() ||
      (lib != nullptr && !lib->IsLoaded())) [[unlikely]] {
    return DirectPointerCallSlow(env, info);
  }
  aotffi::DirectCallFrame df;
  aotffi::InitDirectFrame(self->native_plan_.plan.signature, df);
  uint32_t memory_args = 0;
  for (size_t i = 0; i < expected; i++) {
    uint8_t* const slot = self->native_plan_.plan.signature.DirectAt(df, i);
    const napi_value val = args[i];
    switch (self->arg_types_[i]) {
      case CType::CTYPES_POINTER: {
        void* ptr = nullptr;
        bool memory = false;
        if (!ResolveRawHintedPointer(env, val, self->pointer_hints_[i], ptr, memory)) [[unlikely]] {
          return DirectPointerCallSlow(env, info);
        }
        StoreArgument(slot, ptr);
        if (memory) {
          memory_args |= 1u << i;
        }
        break;
      }
      case CType::CTYPES_INT8:
        if (!TryStoreNarrowNumber<int8_t>(env, val, df, slot)) [[unlikely]] {
          return DirectPointerCallSlow(env, info);
        }
        break;
      case CType::CTYPES_UINT8:
        if (!TryStoreNarrowNumber<uint8_t>(env, val, df, slot)) [[unlikely]] {
          return DirectPointerCallSlow(env, info);
        }
        break;
      case CType::CTYPES_INT16:
        if (!TryStoreNarrowNumber<int16_t>(env, val, df, slot)) [[unlikely]] {
          return DirectPointerCallSlow(env, info);
        }
        break;
      case CType::CTYPES_UINT16:
        if (!TryStoreNarrowNumber<uint16_t>(env, val, df, slot)) [[unlikely]] {
          return DirectPointerCallSlow(env, info);
        }
        break;
      case CType::CTYPES_BOOL: {
        bool b = false;
        if (napi_fast::TryRawBool(env, val, b)) [[likely]] {
          StoreDirectFrameSlot(df, slot, static_cast<uint8_t>(b ? 1 : 0));
        } else if (double d = 0; napi_fast::TryRawDouble(env, val, d)) {
          StoreDirectFrameSlot(df, slot, static_cast<uint8_t>(NumberTruth(d) ? 1 : 0));
        } else {
          return DirectPointerCallSlow(env, info);
        }
        break;
      }
      case CType::CTYPES_FLOAT: {
        double d = 0;
        if (!napi_fast::TryRawDouble(env, val, d)) [[unlikely]] {
          return DirectPointerCallSlow(env, info);
        }
        StoreDirectFrameSlot(df, slot, static_cast<float>(d));
        break;
      }
      case CType::CTYPES_DOUBLE: {
        double d = 0;
        if (!napi_fast::TryRawDouble(env, val, d)) [[unlikely]] {
          return DirectPointerCallSlow(env, info);
        }
        StoreArgument(slot, d);
        break;
      }
      case CType::CTYPES_INT32: {
        double d = 0;
        int32_t v = 0;
        if (!napi_fast::TryRawDouble(env, val, d) || !TryExactInt(d, v)) [[unlikely]] {
          return DirectPointerCallSlow(env, info);
        }
        StoreArgument(slot, v);
        break;
      }
      case CType::CTYPES_UINT32: {
        double d = 0;
        uint32_t v = 0;
        if (!napi_fast::TryRawDouble(env, val, d) || !TryExactInt(d, v)) [[unlikely]] {
          return DirectPointerCallSlow(env, info);
        }
        StoreArgument(slot, v);
        break;
      }
      case CType::CTYPES_INT64:
      case CType::CTYPES_SSIZE_T: {
        double d = 0;
        int64_t v = 0;
        if (napi_fast::TryRawDouble(env, val, d)) [[likely]] {
          if (!TryExactInt(d, v)) [[unlikely]] {
            return DirectPointerCallSlow(env, info);
          }
          StoreArgument(slot, v);
        } else if (uint64_t bits; napi_fast::TryRawBigIntWord(env, val, bits)) {
          StoreArgument(slot, static_cast<int64_t>(bits));
        } else {
          return DirectPointerCallSlow(env, info);
        }
        break;
      }
      case CType::CTYPES_UINT64:
      case CType::CTYPES_SIZE_T: {
        double d = 0;
        uint64_t v = 0;
        if (napi_fast::TryRawDouble(env, val, d)) [[likely]] {
          if (!TryExactInt(d, v)) [[unlikely]] {
            return DirectPointerCallSlow(env, info);
          }
          StoreArgument(slot, v);
        } else if (uint64_t bits; napi_fast::TryRawBigIntWord(env, val, bits)) {
          StoreArgument(slot, bits);
        } else {
          return DirectPointerCallSlow(env, info);
        }
        break;
      }
      case CType::CTYPES_LONG: {
        if constexpr (sizeof(long) == sizeof(int64_t)) {
          double d = 0;
          int64_t v = 0;
          if (napi_fast::TryRawDouble(env, val, d)) [[likely]] {
            if (!TryExactInt(d, v)) [[unlikely]] {
              return DirectPointerCallSlow(env, info);
            }
            StoreArgument(slot, static_cast<long>(v));
          } else if (uint64_t bits; napi_fast::TryRawBigIntWord(env, val, bits)) {
            StoreArgument(slot, static_cast<long>(bits));
          } else {
            return DirectPointerCallSlow(env, info);
          }
        } else {
          double d = 0;
          int32_t v = 0;
          if (!napi_fast::TryRawDouble(env, val, d) || !TryExactInt(d, v)) [[unlikely]] {
            return DirectPointerCallSlow(env, info);
          }
          StoreArgument(slot, static_cast<long>(v));
        }
        break;
      }
      case CType::CTYPES_ULONG: {
        if constexpr (sizeof(unsigned long) == sizeof(uint64_t)) {
          double d = 0;
          uint64_t v = 0;
          if (napi_fast::TryRawDouble(env, val, d)) [[likely]] {
            if (!TryExactInt(d, v)) [[unlikely]] {
              return DirectPointerCallSlow(env, info);
            }
            StoreArgument(slot, static_cast<unsigned long>(v));
          } else if (uint64_t bits; napi_fast::TryRawBigIntWord(env, val, bits)) {
            StoreArgument(slot, static_cast<unsigned long>(bits));
          } else {
            return DirectPointerCallSlow(env, info);
          }
        } else {
          double d = 0;
          uint32_t v = 0;
          if (!napi_fast::TryRawDouble(env, val, d) || !TryExactInt(d, v)) [[unlikely]] {
            return DirectPointerCallSlow(env, info);
          }
          StoreArgument(slot, static_cast<unsigned long>(v));
        }
        break;
      }
      default:
        return DirectPointerCallSlow(env, info);
    }
  }
  CTypesAddon* const addon = self->addon_;
  const uint64_t epoch = addon != nullptr ? addon->callback_epoch : 0;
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
  if ((addon != nullptr ? addon->callback_epoch : 0) != epoch && memory_args != 0) [[unlikely]] {
    if (CheckDetachedRawArguments(env, args.data(), argc, memory_args)) {
      return nullptr;
    }
  }
  return RawReturnScalar(env, self->return_type_, &out);
}

CTYPES_NOINLINE napi_value FFIFunction::ExtraPointerCallSlow(napi_env env, napi_callback_info info) noexcept {
  return GuardNapiCall(env, [&]() -> napi_value {
    std::array<napi_value, 8> args;
    size_t argc = 0;
    void* data = nullptr;
    if (!napi_fast::GetArguments(env, info, args, argc, data)) [[unlikely]] {
      return nullptr;
    }
    auto* self = static_cast<FFIFunction*>(data);
    if (self->pending_typed_extras_ != 0 || self->pending_struct_extras_ != nullptr ||
        self->pending_struct_set_ != nullptr) [[unlikely]] {
      return self->PendingPointerCall(env, info, args, argc);
    }
    if (argc > self->arg_types_.size() && argc <= args.size() && self->simple_call_ && self->call_depth_ == 0 &&
        self->errcheck_callback_.IsEmpty()) [[likely]] {
      const Napi::Env nenv(env);
      const LibraryCallScope scope(self->library_, nenv);
      Napi::Value result;
      if (self->TryExtraFrameCall<RawArguments, false>(nenv, RawArguments{nenv, args.data(), argc}, argc,
                                                       self->arg_types_.size(), result, nullptr, {})) [[likely]] {
        return result;
      }
    }
    return self->PointerCallFallback(env, info, args, argc, {}, false);
  });
}

napi_value FFIFunction::ExtraPointerCall(napi_env env, napi_callback_info info) noexcept {
  std::array<napi_value, 8> args;
  size_t argc = 0;
  void* data = nullptr;
  if (!napi_fast::TryGetArguments(env, info, args, argc, data)) [[unlikely]] {
    return ExtraPointerCallSlow(env, info);
  }
  auto* const self = static_cast<FFIFunction*>(data);
  if (self->pending_typed_extras_ != 0 || self->pending_struct_extras_ != nullptr ||
      self->pending_struct_set_ != nullptr) [[unlikely]] {
    return ExtraPointerCallSlow(env, info);
  }
  const size_t expected = self->arg_types_.size();
  Library* const lib = self->library_;
  ExtraCallCache* const mru = self->last_extra_cache_;
  if (argc <= expected || argc > args.size() || !self->simple_call_ || self->scalar_as_buffer_ ||
      !IsDirectScalarReturn(self->return_type_) || self->call_depth_ != 0 || !self->errcheck_callback_.IsEmpty() ||
      (lib != nullptr && !lib->IsLoaded()) || mru == nullptr || !mru->valid || !mru->prepared ||
      mru->total_args != argc || mru->extra_count != argc - expected || mru->needs_typed_extras ||
      !mru->plan.signature.CanDirectFrame()) [[unlikely]] {
    return ExtraPointerCallSlow(env, info);
  }
  aotffi::DirectCallFrame df;
  aotffi::InitDirectFrame(mru->plan.signature, df);
  uint32_t memory_args = 0;
  for (size_t i = 0; i < expected; i++) {
    uint8_t* const slot = mru->plan.signature.DirectAt(df, i);
    const CType type = self->arg_types_[i];
    if (type == CType::CTYPES_POINTER) {
      void* ptr = nullptr;
      bool memory = false;
      if (!ResolveRawHintedPointer(env, args[i], self->pointer_hints_[i], ptr, memory)) [[unlikely]] {
        return ExtraPointerCallSlow(env, info);
      }
      StoreArgument(slot, ptr);
      if (memory) {
        memory_args |= 1u << i;
      }
    } else if (type == CType::CTYPES_INT32) {
      double d = 0;
      int32_t v = 0;
      if (!napi_fast::TryRawDouble(env, args[i], d) || !TryExactInt(d, v)) [[unlikely]] {
        return ExtraPointerCallSlow(env, info);
      }
      StoreArgument(slot, v);
    } else {
      return ExtraPointerCallSlow(env, info);
    }
  }
  for (size_t i = expected; i < argc; i++) {
    double d = 0;
    int32_t v = 0;
    if (!napi_fast::TryRawDouble(env, args[i], d) || !TryExactInt(d, v)) [[unlikely]] {
      return ExtraPointerCallSlow(env, info);
    }
    StoreArgument(mru->plan.signature.DirectAt(df, i), v);
  }

  CTypesAddon* const addon = self->addon_;
  const uint64_t epoch = addon != nullptr ? addon->callback_epoch : 0;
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
  uint64_t out = 0;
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
  if ((addon != nullptr ? addon->callback_epoch : 0) != epoch && memory_args != 0) [[unlikely]] {
    if (CheckDetachedRawArguments(env, args.data(), argc, memory_args)) {
      return nullptr;
    }
  }
  return RawReturnScalar(env, self->return_type_, &out);
}

napi_callback FFIFunction::SelectPointerFastEntry(napi_callback default_callback) const noexcept {
  const size_t declared = arg_types_.size();
  if (declared == 0 && !scalar_as_buffer_ && IsDirectScalarReturn(return_type_)) {
    return &FFIFunction::InferredEntry;
  }
  if (!scalar_as_buffer_ && declared == 1 && arg_types_[0] == CType::CTYPES_STRING &&
      IsDirectPointerReturn(return_type_)) {
    switch (return_type_) {
      case CType::CTYPES_VOID:
        return &FFIFunction::UnaryStringEntry<void>;
      case CType::CTYPES_INT32:
        return &FFIFunction::UnaryStringEntry<int32_t>;
      case CType::CTYPES_UINT32:
        return &FFIFunction::UnaryStringEntry<uint32_t>;
      case CType::CTYPES_INT64:
      case CType::CTYPES_SSIZE_T:
        static_assert(sizeof(ssize_t) == sizeof(int64_t));
        return &FFIFunction::UnaryStringEntry<int64_t>;
      case CType::CTYPES_UINT64:
      case CType::CTYPES_SIZE_T:
        static_assert(sizeof(size_t) == sizeof(uint64_t));
        return &FFIFunction::UnaryStringEntry<uint64_t>;
      case CType::CTYPES_DOUBLE:
        return &FFIFunction::UnaryStringEntry<double>;
      default:
        return &FFIFunction::UnaryStringEntry<AnyScalarReturn>;
    }
  }
  return default_callback;
}

napi_callback FFIFunction::SelectDirectCallEntry(napi_callback default_callback,
                                                 napi_callback& aux_callback,
                                                 const char*& aux_name) noexcept {
  aux_callback = nullptr;
  aux_name = nullptr;
  const size_t declared = arg_types_.size();
  if (declared == 1 && arg_types_[0] == CType::CTYPES_POINTER && !scalar_as_buffer_ &&
      IsDirectPointerReturn(return_type_)) {
    aux_name = "_callView";
    switch (return_type_) {
      case CType::CTYPES_VOID:
        aux_callback = &FFIFunction::UnaryPointerCall<true, void>;
        return &FFIFunction::UnaryPointerCall<false, void>;
      case CType::CTYPES_INT32:
        aux_callback = &FFIFunction::UnaryPointerCall<true, int32_t>;
        return &FFIFunction::UnaryPointerCall<false, int32_t>;
      case CType::CTYPES_UINT32:
        aux_callback = &FFIFunction::UnaryPointerCall<true, uint32_t>;
        return &FFIFunction::UnaryPointerCall<false, uint32_t>;
      case CType::CTYPES_INT64:
      case CType::CTYPES_SSIZE_T:
        aux_callback = &FFIFunction::UnaryPointerCall<true, int64_t>;
        return &FFIFunction::UnaryPointerCall<false, int64_t>;
      case CType::CTYPES_UINT64:
      case CType::CTYPES_SIZE_T:
        aux_callback = &FFIFunction::UnaryPointerCall<true, uint64_t>;
        return &FFIFunction::UnaryPointerCall<false, uint64_t>;
      default:
        aux_callback = &FFIFunction::UnaryPointerCall<true, AnyScalarReturn>;
        return &FFIFunction::UnaryPointerCall<false, AnyScalarReturn>;
    }
  }
  if (declared == 1 && arg_types_[0] == CType::CTYPES_STRUCT && native_plan_.plan.fixed != nullptr &&
      !scalar_as_buffer_ && !arg_struct_infos_.empty() && arg_struct_infos_[0] != nullptr &&
      arg_struct_infos_[0]->GetSize() <= abi::kMaxDirectAggregateSize) {
    static_assert(abi::kMaxDirectAggregateSize <= UINT8_MAX);
    unary_struct_size_ = static_cast<uint8_t>(arg_struct_infos_[0]->GetSize());
    if (return_type_ == CType::CTYPES_STRUCT && struct_result_data_ != nullptr && return_struct_info_ != nullptr &&
        return_struct_info_->GetSize() <= kMaxSimpleStructReturn) {
      return &FFIFunction::UnaryStructCall<true>;
    }
    if (IsDirectScalarReturn(return_type_)) {
      return &FFIFunction::UnaryStructCall<false>;
    }
  }
  if (declared >= 2 && declared <= 4 && !native_plan_.plan.fixed && native_plan_.plan.signature.CanDirectFrame() &&
      !scalar_as_buffer_ && IsDirectPointerReturn(return_type_) &&
      std::ranges::any_of(arg_types_, [](CType t) { return t == CType::CTYPES_POINTER; }) &&
      std::ranges::all_of(arg_types_, [](CType t) {
        return t == CType::CTYPES_POINTER || t == CType::CTYPES_INT8 || t == CType::CTYPES_UINT8 ||
               t == CType::CTYPES_INT16 || t == CType::CTYPES_UINT16 || t == CType::CTYPES_BOOL ||
               t == CType::CTYPES_FLOAT || t == CType::CTYPES_DOUBLE || t == CType::CTYPES_INT32 ||
               t == CType::CTYPES_UINT32 || t == CType::CTYPES_INT64 || t == CType::CTYPES_UINT64 ||
               t == CType::CTYPES_LONG || t == CType::CTYPES_ULONG || t == CType::CTYPES_SIZE_T ||
               t == CType::CTYPES_SSIZE_T;
      })) {
    aux_callback = &FFIFunction::ExtraPointerCall;
    aux_name = "_callExtra";
    return &FFIFunction::DirectPointerCall;
  }
  return default_callback;
}

}  // namespace ctypes
