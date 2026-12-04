#include <algorithm>

#include "addon.h"
#include "array.h"
#include "function_marshal.h"

namespace ctypes {

namespace {

// CoreDirectEntry per gli altri ritorni scalari (uint32, int64, bool,
// puntatore, ...): il valore è convertito da ReturnScalar secondo return_type_.
struct AnyScalarReturn {};

// CoreDirectEntry per ritorni struct restituiti nel Buffer riusato (struct_result_).
struct StructReturn {};

[[nodiscard]] constexpr bool IsDirectPointerReturn(CType type) noexcept {
  return IsDirectScalarReturn(type) || type == CType::CTYPES_STRING;
}

template <typename T>
  requires(std::same_as<T, int8_t> || std::same_as<T, uint8_t> || std::same_as<T, int16_t> || std::same_as<T, uint16_t>)
[[nodiscard]] CTYPES_ALWAYS_INLINE bool TryStoreNarrowNumber(napi_env env, napi_value val, uint8_t* slot) noexcept {
  double number = 0;
  if (!napi_fast::TryRawDouble(env, val, number) || !(std::abs(number) < 0x1p63)) [[unlikely]] {
    return false;
  }
  const auto whole = static_cast<int64_t>(number);
  if (static_cast<double>(whole) != number) [[unlikely]] {
    return false;
  }
  StoreArgument(slot, static_cast<T>(whole));
  return true;
}

template <size_t Count>
[[nodiscard]] CTYPES_ALWAYS_INLINE uint8_t* MixedDirectSlot(const abi::aot::CallSignature& sig,
                                                            abi::aot::DirectAotFrame& df,
                                                            size_t index) noexcept {
  if constexpr (Count != 0 && aotffi::kHostAbi != aotffi::AbiKind::kAppleArm64) {
    constexpr size_t kGpRegs = aotffi::kHostAbi == aotffi::AbiKind::kWin64  ? 4
                               : aotffi::kHostAbi == aotffi::AbiKind::kSysV ? 6
                                                                            : 8;
    if (index < kGpRegs) {
      return reinterpret_cast<uint8_t*>(&df.frame.gp[index]);
    }
    return df.stack + (index - kGpRegs) * sizeof(uint64_t);
  }
  return sig.DirectAt(df, index);
}

[[nodiscard]] CTYPES_NOINLINE bool CheckDetachedRawArguments(napi_env env,
                                                             const napi_value* argv,
                                                             size_t argc,
                                                             uint32_t memory_args) noexcept {
  bool threw = false;
  static_cast<void>(GuardNapiCall(env, [&]() -> napi_value {
    for (size_t i = 0; memory_args != 0 && i < argc; i++, memory_args >>= 1) {
      if ((memory_args & 1u) != 0 && IsDetachedView(Napi::Value(env, argv[i]))) {
        threw = true;
        throw Napi::Error::New(env, std::format("argument {}: {}", i + 1, kDetachedArgumentMessage));
      }
    }
    return nullptr;
  }));
  return threw;
}

}  // namespace

// Risolve un puntatore (Buffer/TypedArray, BigInt, null/undefined) aggiornando
// l'hint della posizione: evita la chiamata a TryViewData sui ripetuti handle BigInt.
CTYPES_ALWAYS_INLINE bool FFIFunction::ResolveHintedPointer(const Napi::Value& val,
                                                            PointerHint& hint,
                                                            void*& ptr,
                                                            bool& memory) {
  if (hint == PointerHint::kBigInt) {
    if (uint64_t addr; napi_fast::TryBigIntWord(val, addr)) [[likely]] {
      ptr = reinterpret_cast<void*>(static_cast<uintptr_t>(addr));
      return true;
    }
  } else if (hint == PointerHint::kNullish) {
    if (const napi_valuetype kind = val.Type(); kind == napi_null || kind == napi_undefined) [[likely]] {
      return true;
    }
  }
  ptr = napi_fast::TryViewData(val);
  if (ptr != nullptr) {
    memory = true;
    hint = PointerHint::kNone;
    return true;
  }
  if (hint != PointerHint::kBigInt) {
    if (uint64_t addr; napi_fast::TryBigIntWord(val, addr)) {
      ptr = reinterpret_cast<void*>(static_cast<uintptr_t>(addr));
      hint = PointerHint::kBigInt;
      return true;
    }
  }
  if (hint != PointerHint::kNullish) {
    if (const napi_valuetype kind = val.Type(); kind == napi_null || kind == napi_undefined) {
      hint = PointerHint::kNullish;
      return true;
    }
  }
  return false;
}

CTYPES_ALWAYS_INLINE bool FFIFunction::ResolveRawHintedPointer(napi_env env,
                                                               napi_value val,
                                                               PointerHint& hint,
                                                               void*& ptr,
                                                               bool& memory) noexcept {
  if (hint == PointerHint::kBigInt) {
    if (uint64_t addr; napi_fast::TryRawBigIntWord(env, val, addr)) [[likely]] {
      ptr = reinterpret_cast<void*>(static_cast<uintptr_t>(addr));
      return true;
    }
  } else if (hint == PointerHint::kNullish) {
    if (napi_valuetype kind; napi_fast::TryRawType(env, val, kind) && (kind == napi_null || kind == napi_undefined))
      [[likely]] {
      return true;
    }
  }
  ptr = napi_fast::TryRawViewData(env, val);
  if (ptr != nullptr) {
    memory = true;
    hint = PointerHint::kNone;
    return true;
  }
  if (hint != PointerHint::kBigInt) {
    if (uint64_t addr; napi_fast::TryRawBigIntWord(env, val, addr)) {
      ptr = reinterpret_cast<void*>(static_cast<uintptr_t>(addr));
      hint = PointerHint::kBigInt;
      return true;
    }
  }
  if (hint != PointerHint::kNullish) {
    if (napi_valuetype kind; napi_fast::TryRawType(env, val, kind) && (kind == napi_null || kind == napi_undefined)) {
      hint = PointerHint::kNullish;
      return true;
    }
  }
  return false;
}

template <typename Args, bool HasErrcheck>
  requires(std::same_as<Args, Napi::CallbackInfo> || std::same_as<Args, FunctionArguments>)
CTYPES_ALWAYS_INLINE Napi::Value FFIFunction::InvokeCall(const Args& args,
                                                         const Napi::Function* errcheck,
                                                         TypedExtras typed) {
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
template <size_t Capacity>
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
    if (self->simple_call_ && argc >= self->arg_types_.size() && self->errcheck_callback_.IsEmpty() &&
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
    if (typed.structs != nullptr) [[unlikely]] {
      return self->StructExtrasCall(env, info, argv, argc, typed);
    }
    return self->CallFromInfo(Napi::CallbackInfo(env, info), typed);
  });
}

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
      // oggetto tra gli argomenti non ancora esaminati: il percorso nativo
      // generale, come dal wrapper.
      if (!needs_js) {
        const Napi::CallbackInfo call(env, info);
        if (!HasObjectArgument(call)) {
          return self->CallFromInfo(call);
        }
      }
    }
    return self->CallEntryFallback(env, info);
  });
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
  // c_wchar_p: solo il wrapper JS converte i suoi argomenti (vedi SimpleCall).
  if (std::ranges::find(arg_types_, CType::CTYPES_WSTRING) != arg_types_.end()) {
    return env.Undefined();
  }
  const Napi::Function fallback = info[0].As<Napi::Function>();
  const std::string name =
    info.Length() > 1 && info[1].IsString() ? info[1].As<Napi::String>().Utf8Value() : EnsureName();
  const size_t declared = arg_types_.size();
  // Senza argtypes (declared == 0) la funzione è dedotta/variadica: legge fino a
  // 16 argomenti nella prima napi_get_cb_info invece di chiamarla due volte.
  const napi_callback default_callback = declared == 0               ? &FFIFunction::FastEntry<16>
                                         : declared <= 2             ? &FFIFunction::FastEntry<2>
                                         : declared <= 4             ? &FFIFunction::FastEntry<4>
                                         : declared <= kFastCallArgs ? &FFIFunction::FastEntry<kFastCallArgs>
                                         : declared <= 16            ? &FFIFunction::FastEntry<16>
                                                                     : &FFIFunction::FastEntry<kMaxSimpleArgs>;
  napi_callback callback = default_callback;
  constexpr std::array mixed = {CType::CTYPES_INT8, CType::CTYPES_UINT8, CType::CTYPES_INT16, CType::CTYPES_UINT16};
  // Solo prototipi esatti T() e T(T), già ammessi dall'invoker per questa ABI.
  if (abi_plan_.fixed && !scalar_as_buffer_ && (declared == 0 || (declared == 1 && arg_types_[0] == return_type_))) {
    const auto entry = [declared]<typename T>() -> napi_callback {
      return declared == 0 ? &NullaryEntry<T> : &UnarySameEntry<T>;
    };
    switch (return_type_) {
      case CType::CTYPES_VOID:
        if (declared == 0) {
          callback = &NullaryEntry<void>;
        }
        break;
      case CType::CTYPES_BOOL:
        callback = entry.operator()<bool>();
        break;
      case CType::CTYPES_INT8:
        callback = entry.operator()<int8_t>();
        break;
      case CType::CTYPES_UINT8:
        callback = entry.operator()<uint8_t>();
        break;
      case CType::CTYPES_INT16:
        callback = entry.operator()<int16_t>();
        break;
      case CType::CTYPES_UINT16:
        callback = entry.operator()<uint16_t>();
        break;
      case CType::CTYPES_INT32:
        callback = entry.operator()<int32_t>();
        break;
      case CType::CTYPES_UINT32:
        callback = entry.operator()<uint32_t>();
        break;
      case CType::CTYPES_INT64:
        callback = entry.operator()<int64_t>();
        break;
      case CType::CTYPES_UINT64:
        callback = entry.operator()<uint64_t>();
        break;
      case CType::CTYPES_FLOAT:
        callback = entry.operator()<float>();
        break;
      case CType::CTYPES_DOUBLE:
        callback = entry.operator()<double>();
        break;
      default:
        break;
    }
  }
  if (callback == default_callback && declared == 0 && !scalar_as_buffer_ && IsDirectScalarReturn(return_type_)) {
    callback = &FFIFunction::InferredEntry;
  }
  if (callback == default_callback && !scalar_as_buffer_) {
    if (declared == 1 && arg_types_[0] == CType::CTYPES_STRING && UsesDefaultABI() &&
        IsDirectPointerReturn(return_type_)) {
      callback = &FFIFunction::UnaryStringEntry;
    } else if (abi_plan_.fixed && declared <= abi::kMaxDirectArgs && std::ranges::all_of(arg_types_, [](CType t) {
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
    } else if (!abi_plan_.fixed && sig_.CanDirectFrame() && declared <= kMaxSimpleArgs &&
               IsDirectScalarReturn(return_type_) && declared >= 1 &&
               std::ranges::all_of(arg_types_, [](CType t) { return t == CType::CTYPES_INT32; })) {
      callback = declared <= 2               ? &FFIFunction::AllInt32Entry<2>
                 : declared <= 4             ? &FFIFunction::AllInt32Entry<4>
                 : declared <= kFastCallArgs ? &FFIFunction::AllInt32Entry<kFastCallArgs>
                 : declared <= 16            ? &FFIFunction::AllInt32Entry<16>
                                             : &FFIFunction::AllInt32Entry<kMaxSimpleArgs>;
    } else if (!abi_plan_.fixed && sig_.CanDirectFrame() && declared <= kMaxSimpleArgs &&
               IsDirectScalarReturn(return_type_) && std::ranges::all_of(arg_types_, IsNumericCType)) {
      callback = declared <= 2               ? &FFIFunction::ScalarFrameEntry<2>
                 : declared <= 4             ? &FFIFunction::ScalarFrameEntry<4>
                 : declared <= kFastCallArgs ? &FFIFunction::ScalarFrameEntry<kFastCallArgs>
                 : declared <= 16            ? &FFIFunction::ScalarFrameEntry<16>
                                             : &FFIFunction::ScalarFrameEntry<kMaxSimpleArgs>;
    }
  }
  if (!scalar_as_buffer_ && !abi_plan_.fixed && sig_.CanDirectFrame() &&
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

Napi::Value FFIFunction::SetEntryDefer(const Napi::CallbackInfo& info) {
  entry_defer_ = info.Length() > 0 && info[0].ToBoolean().Value();
  return info.Env().Undefined();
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
  Napi::Function call = Napi::Function::New<&FFIFunction::FastCheckedCall>(info.Env(), "_callWithErrcheck", this);
  call.DefineProperty(Napi::PropertyDescriptor::Value("_ffiFunction", Value(), napi_default));
  return call;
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
  napi_callback callback = declared <= 2               ? &FFIFunction::FastCall<2>
                           : declared <= 4             ? &FFIFunction::FastCall<4>
                           : declared <= kFastCallArgs ? &FFIFunction::FastCall<kFastCallArgs>
                           : declared <= 16            ? &FFIFunction::FastCall<16>
                                                       : &FFIFunction::FastCall<kMaxSimpleArgs>;
  if (declared == 1 && arg_types_[0] == CType::CTYPES_POINTER && UsesDefaultABI() && !scalar_as_buffer_ &&
      IsDirectPointerReturn(return_type_)) {
    callback = &FFIFunction::UnaryPointerCall<false>;
  } else if (declared == 1 && arg_types_[0] == CType::CTYPES_STRUCT && abi_plan_.fixed != nullptr &&
             !scalar_as_buffer_ && !arg_struct_infos_.empty() && arg_struct_infos_[0] != nullptr) {
    if (return_type_ == CType::CTYPES_STRUCT && struct_result_data_ != nullptr && return_struct_info_ != nullptr &&
        return_struct_info_->GetSize() <= kMaxSimpleStructReturn) {
      callback = &FFIFunction::UnaryStructCall<true>;
    } else if (IsDirectScalarReturn(return_type_)) {
      callback = &FFIFunction::UnaryStructCall<false>;
    }
  } else if (declared >= 2 && declared <= 4 && !abi_plan_.fixed && sig_.CanDirectFrame() && !scalar_as_buffer_ &&
             IsDirectPointerReturn(return_type_) &&
             std::ranges::any_of(arg_types_, [](CType t) { return t == CType::CTYPES_POINTER; }) &&
             std::ranges::all_of(arg_types_, [](CType t) {
               return t == CType::CTYPES_POINTER || t == CType::CTYPES_INT32 || t == CType::CTYPES_UINT32 ||
                      t == CType::CTYPES_INT64 || t == CType::CTYPES_UINT64 || t == CType::CTYPES_SIZE_T ||
                      t == CType::CTYPES_SSIZE_T;
             })) {
    callback = &FFIFunction::DirectPointerCall;
  }
  Napi::Function fast_call = napi_fast::NewFunction(env, "call", callback, this);
  const napi_property_descriptor owner_prop = {"_ffiFunction", nullptr, nullptr,      nullptr,
                                               nullptr,        self,    napi_default, nullptr};
  napi_fast::DefineProperties(env, fast_call, std::span(&owner_prop, 1));
  const Napi::Function set_typed = napi_fast::NewFunction(env, "_setTypedExtras", &FFIFunction::SetTypedExtras, this);
  const auto writable_cfg = static_cast<napi_property_attributes>(napi_writable | napi_configurable);
  // Il wrapper JS chiama _callView solo con una vista di cui ha appena letto
  // byteLength diverso da zero (vedi UnaryPointerCall).
  if (callback == &FFIFunction::UnaryPointerCall<false>) {
    Napi::Function call_view = napi_fast::NewFunction(env, "_callView", &FFIFunction::UnaryPointerCall<true>, this);
    napi_fast::DefineProperties(env, call_view, std::span(&owner_prop, 1));
    const std::array<napi_property_descriptor, 3> self_props = {{
      {"call", nullptr, nullptr, nullptr, nullptr, fast_call, writable_cfg, nullptr},
      {"_setTypedExtras", nullptr, nullptr, nullptr, nullptr, set_typed, napi_default, nullptr},
      {"_callView", nullptr, nullptr, nullptr, nullptr, call_view, napi_default, nullptr},
    }};
    napi_fast::DefineProperties(env, self, self_props);
  } else if (callback == &FFIFunction::DirectPointerCall) {
    Napi::Function call_extra = napi_fast::NewFunction(env, "_callExtra", &FFIFunction::ExtraPointerCall, this);
    napi_fast::DefineProperties(env, call_extra, std::span(&owner_prop, 1));
    const std::array<napi_property_descriptor, 3> self_props = {{
      {"call", nullptr, nullptr, nullptr, nullptr, fast_call, writable_cfg, nullptr},
      {"_setTypedExtras", nullptr, nullptr, nullptr, nullptr, set_typed, napi_default, nullptr},
      {"_callExtra", nullptr, nullptr, nullptr, nullptr, call_extra, napi_default, nullptr},
    }};
    napi_fast::DefineProperties(env, self, self_props);
  } else {
    const std::array<napi_property_descriptor, 2> self_props = {{
      {"call", nullptr, nullptr, nullptr, nullptr, fast_call, writable_cfg, nullptr},
      {"_setTypedExtras", nullptr, nullptr, nullptr, nullptr, set_typed, napi_default, nullptr},
    }};
    napi_fast::DefineProperties(env, self, self_props);
  }
}

// c_wchar_p di SimpleCall: la stringa come wchar_t terminato nel buffer
// inline da `string_offset` (allineato), convertita come Call() (Utf16ToWide,
// senza controllare i NUL interni, che il wrapper JS lascia passare per un
// argomento dichiarato); null e undefined sono NULL. false, senza effetti,
// per il resto: memoria, indirizzi e stringhe che non ci stanno vanno a Call().
CTYPES_NOINLINE bool FFIFunction::InlineWideArgument(const Napi::Value& val, uint8_t* slot, size_t& string_offset) {
  const size_t offset = (string_offset + alignof(wchar_t) - 1) & ~(alignof(wchar_t) - 1);
  const size_t capacity = offset < kInlineStringBufferSize ? (kInlineStringBufferSize - offset) / sizeof(wchar_t) : 0;
  // Le unità UTF-16 sono almeno quanti i wchar_t che ne derivano.
  std::array<char16_t, kInlineStringBufferSize / sizeof(wchar_t)> units;
  bool is_string = false;
  if (const std::optional<size_t> copied =
        napi_fast::TryCopyUtf16IfString(val, std::span(units).first(capacity), is_string)) {
    wchar_t* const dest = reinterpret_cast<wchar_t*>(inline_strings_.data() + offset);
    const size_t written = Utf16ToWide(std::u16string_view(units.data(), *copied), std::span(dest, capacity));
    string_offset = offset + (written + 1) * sizeof(wchar_t);
    StoreArgument(slot, static_cast<void*>(dest));
    return true;
  }
  if (is_string) {
    return false;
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
                                                    TypedExtras typed) {
  if (scalar_as_buffer_ || !IsDirectScalarReturn(return_type_)) {
    return false;
  }
  const size_t num_extra = argc - expected_argc;
  ExtraCallCache* const mru = last_extra_cache_;
  if (mru == nullptr || !mru->valid || !mru->cif_prepared || mru->total_args != argc || mru->extra_count != num_extra ||
      !mru->sig.CanDirectFrame()) {
    return false;
  }
  abi::aot::DirectAotFrame df;
  abi::aot::InitDirectFrame(mru->sig, df);
  const CountScope cache_scope(&mru->in_use);
  const CountScope depth_scope(&call_depth_);
  uint32_t memory_args = 0;
  for (size_t i = 0; i < expected_argc; i++) {
    uint8_t* const slot = mru->sig.DirectAt(df, i);
    const Napi::Value val = info[i];
    const CType type = arg_types_[i];
    if (IsNumericCType(type)) {
      if (double number; napi_fast::TryDouble(val, number)) [[likely]] {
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
        continue;
      }
    } else if (type == CType::CTYPES_POINTER) {
      if constexpr (!Entry) {
        void* ptr = nullptr;
        bool memory = false;
        if (ResolveHintedPointer(val, pointer_hints_[i], ptr, memory)) [[likely]] {
          StoreArgument(slot, ptr);
          memory_args |= memory ? 1u << i : 0u;
          continue;
        }
      } else {
        if (const napi_valuetype kind = val.Type(); kind == napi_null || kind == napi_undefined) {
          StoreArgument(slot, static_cast<void*>(nullptr));
          continue;
        }
        if (uint64_t addr; napi_fast::TryBigIntWord(val, addr)) {
          StoreArgument(slot, reinterpret_cast<void*>(static_cast<uintptr_t>(addr)));
          continue;
        }
      }
    }
    return false;
  }
  if (typed.code == 0 && !mru->needs_typed_extras) {
    for (size_t i = expected_argc; i < argc; i++) {
      double number = 0;
      int32_t value = 0;
      if (!napi_fast::TryDouble(info[i], number) || !TryExactInt(number, value)) {
        return false;
      }
      StoreArgument(mru->sig.DirectAt(df, i), value);
    }
  } else {
    for (size_t i = expected_argc; i < argc; i++) {
      uint8_t* const slot = mru->sig.DirectAt(df, i);
      const Napi::Value val = info[i];
      // Tipo dichiarato dal wrapper JS: uguale a quello della firma in cache.
      if (const CType declared = typed.At(i - expected_argc, expected_argc); declared != CType::CTYPES_VOID) {
        if (declared != mru->extra_types[i - expected_argc]) {
          return false;
        }
        if (typed.bits != nullptr) {
          StoreTypedExtraBits(typed.bits + sizeof(uint64_t) * (i - expected_argc), declared, slot);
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
  const CTypesAddon::ScopelessCallbacks scopeless(addon_);
  alignas(8) std::array<std::byte, 8> out{};
  const SavedErrorState saved_errors = SwapInErrorState();
  ForeignFault fault;
  InvokeForeign(fault, abi::aot::DirectFrameInvoker{}, &mru->sig, &df, fn_ptr_, out.data());
  CaptureErrorState(saved_errors);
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
  // La firma in cache di TryExtraFrameCall non ha strutture extra.
  if constexpr (!WithStructExtras && CheckExtraFrame) {
    if (num_extra != 0) {
      if (TryExtraFrameCall<Args, HasErrcheck, Entry>(env, info, argc, expected_argc, result, errcheck, typed)) {
        return true;
      }
    }
  }
  // Marca la chiamata in corso prima del marshalling: InferVariadic può
  // eseguire getter JS che richiamano questa stessa funzione in modo rientrante,
  // e senza il flag sovrascriverebbero inline_strings_ / scratch_.strings.
  const CountScope depth_scope(&call_depth_);
  std::array<uint64_t, TypedExtras::kMaxPositions> entry_snapshot;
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
  const bool use_frame = abi_plan_.fixed == nullptr && sig_.CanDirectFrame() && num_extra == 0;
  abi::aot::DirectAotFrame df;
  if (use_frame) {
    abi::aot::InitDirectFrame(sig_, df);
  }
  // Argomenti che sono memoria JS (bit i): dopo un callback JS durante la
  // chiamata solo questi possono essere stati staccati.
  static_assert(kMaxSimpleArgs <= 32);
  uint32_t memory_args = 0;

  for (size_t i = 0; i < argc; i++) {
    uint8_t* slot = use_frame ? sig_.DirectAt(df, i) : reinterpret_cast<uint8_t*>(slots.data()) + i * ARG_SLOT_SIZE;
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
            return defer();
          }
        } else if (type != CType::CTYPES_STRING && IsObjectLike(val)) {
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
          // Istanze SimpleCData native tra gli extra: i loro valori C dal
          // convertitore JS, una volta per chiamata; gli altri oggetti al wrapper JS.
          if (typed.bits != nullptr) {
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
          if (expected_argc == 0 &&
              TryExtraFrameCall<Args, HasErrcheck>(env, info, argc, expected_argc, result, errcheck, typed)) {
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
      // prodotto dal JS); il resto passa a Call(). Oltre uno slot libffi legge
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
      // c_wchar_p: una stringa corta nel buffer inline, null e undefined; il
      // resto passa a Call(). La funzione d'ingresso lascia la conversione al JS.
      if (type == CType::CTYPES_WSTRING) [[unlikely]] {
        if constexpr (Entry) {
          return defer();
        } else {
          if (!InlineWideArgument(val, slot, string_offset)) {
            return false;
          }
          continue;
        }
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
    if (!cache_entry->cif_prepared && !PrepareExtraFFI(env, *cache_entry)) {
      result = env.Undefined();
      return true;
    }
  }
  const CountScope cache_scope(cache_entry != nullptr ? &cache_entry->in_use : nullptr);

  // Valore restituito: primitivo, o i byte di una struct fino a kMaxSimpleStructReturn.
  alignas(kInlineReturnAlignment) std::array<std::byte, kMaxSimpleStructReturn> return_storage{};
  void* const return_value = return_storage.data();
  const uint64_t epoch = CallbackEpoch();
  const CTypesAddon::ScopelessCallbacks scopeless(addon_);
  const SavedErrorState saved_errors = SwapInErrorState();
  ForeignFault fault;
  InvokeForeign(fault, [&]() CTYPES_INLINE_LAMBDA {
    if (cache_entry == nullptr && abi_plan_.fixed) [[likely]] {
      abi_plan_.fixed(fn_ptr_, values.data(), return_value);
    } else if (use_frame) {
      abi::aot::InvokeDirectFrame(sig_, df, fn_ptr_, return_value);
    } else if (cache_entry != nullptr && cache_entry->sig.CanDirectFrame()) {
      // Firma con argomenti dedotti: gli slot (parole intere da 8 byte, vedi
      // StoreArgument) al loro posto nel frame AOT.
      abi::aot::InitDirectFrame(cache_entry->sig, df);
      for (size_t i = 0; i < argc; i++) {
        memcpy(cache_entry->sig.DirectAt(df, i), values[i], sizeof(uint64_t));
      }
      abi::aot::InvokeDirectFrame(cache_entry->sig, df, fn_ptr_, return_value);
    } else if (cache_entry != nullptr) {
      InvokeAot(*cache_entry, fn_ptr_, return_value, values.data());
    } else {
      InvokeAot(*this, fn_ptr_, return_value, values.data());
    }
  });
  CaptureErrorState(saved_errors);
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
      abi::aot::DirectAotFrame df;
      abi::aot::InitDirectFrame(self->sig_, df);
      const auto convert = [&]<CType T>(size_t i) {
        Napi::Value val(env, args[i]);
        double number;
        if (!napi_fast::TryDouble(val, number)) {
          const auto kind = val.Type();
          if (kind == napi_bigint) {
            bool lossless;
            MarshalIntegerBits(val.As<Napi::BigInt>().Uint64Value(&lossless), T, self->sig_.DirectAt(df, i));
            return true;
          }
          needs_js = kind == napi_object || kind == napi_function;
          return false;
        }
        try {
          MarshalNumber(val, number, T, self->sig_.DirectAt(df, i));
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
        InvokeForeign(fault, abi::aot::DirectFrameInvoker{}, &self->sig_, &df, self->fn_ptr_, out.data());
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
  abi::aot::DirectAotFrame df;
  abi::aot::InitDirectFrame(self->sig_, df);
  const size_t full = expected - expected % 4;
  for (size_t i = 0; i < full; i += 4) {
    if (!TryStoreNarrowNumber<int8_t>(env, args[i], MixedDirectSlot<Count>(self->sig_, df, i)) ||
        !TryStoreNarrowNumber<uint8_t>(env, args[i + 1], MixedDirectSlot<Count>(self->sig_, df, i + 1)) ||
        !TryStoreNarrowNumber<int16_t>(env, args[i + 2], MixedDirectSlot<Count>(self->sig_, df, i + 2)) ||
        !TryStoreNarrowNumber<uint16_t>(env, args[i + 3], MixedDirectSlot<Count>(self->sig_, df, i + 3))) [[unlikely]] {
      return MixedEntrySlow<Count>(env, info);
    }
  }
  if constexpr (Count == 0) {
    if (!TryStoreNarrowNumber<int8_t>(env, args[full], self->sig_.DirectAt(df, full)) ||
        (expected - full >= 2 &&
         !TryStoreNarrowNumber<uint8_t>(env, args[full + 1], self->sig_.DirectAt(df, full + 1))) ||
        (expected - full >= 3 &&
         !TryStoreNarrowNumber<int16_t>(env, args[full + 2], self->sig_.DirectAt(df, full + 2)))) [[unlikely]] {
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
    abi::aot::InvokeDirectFrame(self->sig_, df, self->fn_ptr_, &out);
  } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
    if (fault.code == EXCEPTION_STACK_OVERFLOW) {
      _resetstkoflw();
    }
    leave();
    return RaiseForeignFault(env, fault);
  }
#else
  abi::aot::InvokeDirectFrame(self->sig_, df, self->fn_ptr_, &out);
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
        InvokeForeign(fault, self->abi_plan_.fixed, self->fn_ptr_, ptrs.data(), out.data());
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
      if (Napi::Value result; self->SimpleCall<RawArguments, false, true>(
            RawArguments{Napi::Env(env), values, argc}, result, nullptr, &extra_needs_js)) [[likely]] {
        return result;
      }
      if (!extra_needs_js) {
        const Napi::CallbackInfo call(env, info);
        if (!HasObjectArgument(call)) {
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
    self->abi_plan_.fixed(self->fn_ptr_, ptrs.data(), ret_ptr);
  } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
    if (fault.code == EXCEPTION_STACK_OVERFLOW) {
      _resetstkoflw();
    }
    leave();
    return RaiseForeignFault(env, fault);
  }
#else
  self->abi_plan_.fixed(self->fn_ptr_, ptrs.data(), ret_ptr);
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
      abi::aot::DirectAotFrame df;
      abi::aot::InitDirectFrame(self->sig_, df);
      bool complete = true;
      for (size_t i = 0; i < expected; i++) {
        const Napi::Value val(env, args[i]);
        double number;
        if (napi_fast::TryDouble(val, number)) [[likely]] {
          if (int32_t v; TryExactInt(number, v)) [[likely]] {
            StoreArgument(self->sig_.DirectAt(df, i), v);
            continue;
          }
          try {
            StoreArgument(self->sig_.DirectAt(df, i), Int32FromNumber(val, number));
          } catch (const Napi::Error& e) {
            throw ArgumentErrorFor(env, i, e);
          }
        } else {
          const auto kind = val.Type();
          if (kind == napi_bigint) {
            bool lossless;
            StoreArgument(self->sig_.DirectAt(df, i),
                          static_cast<int32_t>(val.As<Napi::BigInt>().Uint64Value(&lossless)));
          } else if (kind == napi_boolean) {
            StoreArgument(self->sig_.DirectAt(df, i), static_cast<int32_t>(val.As<Napi::Boolean>().Value() ? 1 : 0));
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
        InvokeForeign(fault, abi::aot::DirectFrameInvoker{}, &self->sig_, &df, self->fn_ptr_, out.data());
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
  abi::aot::DirectAotFrame df;
  abi::aot::InitDirectFrame(self->sig_, df);
  for (size_t i = 0; i < expected; i++) {
    double d = 0;
    int32_t v = 0;
    if (!napi_fast::TryRawDouble(env, args[i], d) || !TryExactInt(d, v)) [[unlikely]] {
      return AllInt32EntrySlow<Capacity>(env, info);
    }
    StoreArgument(self->sig_.DirectAt(df, i), v);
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
    abi::aot::InvokeDirectFrame(self->sig_, df, self->fn_ptr_, &out);
  } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
    if (fault.code == EXCEPTION_STACK_OVERFLOW) {
      _resetstkoflw();
    }
    leave();
    return RaiseForeignFault(env, fault);
  }
#else
  abi::aot::InvokeDirectFrame(self->sig_, df, self->fn_ptr_, &out);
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
      abi::aot::DirectAotFrame df;
      abi::aot::InitDirectFrame(self->sig_, df);
      const CType* const types = self->arg_types_.data();
      bool complete = true;
      for (size_t i = 0; i < expected; i++) {
        uint8_t* const slot = self->sig_.DirectAt(df, i);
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
        InvokeForeign(fault, abi::aot::DirectFrameInvoker{}, &self->sig_, &df, self->fn_ptr_, out.data());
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
  abi::aot::DirectAotFrame df;
  abi::aot::InitDirectFrame(self->sig_, df);
  const CType* const types = self->arg_types_.data();
  for (size_t i = 0; i < expected; i++) {
    uint8_t* const slot = self->sig_.DirectAt(df, i);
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
    abi::aot::InvokeDirectFrame(self->sig_, df, self->fn_ptr_, &out);
  } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
    if (fault.code == EXCEPTION_STACK_OVERFLOW) {
      _resetstkoflw();
    }
    leave();
    return RaiseForeignFault(env, fault);
  }
#else
  abi::aot::InvokeDirectFrame(self->sig_, df, self->fn_ptr_, &out);
#endif
  leave();
  return RawReturnScalar(env, self->return_type_, &out);
}

napi_value FFIFunction::MatchInferredExtras(napi_env env,
                                            ExtraCallCache& plan,
                                            std::span<napi_value> args,
                                            abi::aot::DirectAotFrame& frame,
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
    const auto code =
      addon_->entry_extras_converter.Value().Call(Napi::Number::New(env, expected), args.size(), args.data());
    const double actual = code.As<Napi::Number>().DoubleValue();
    if (actual == -1) {
      return code;
    }
    if (actual != expected) {
      throw Napi::Error::New(env, "Inconsistent extra argument conversion");
    }
    for (size_t i = 0; i < args.size(); ++i) {
      StoreTypedExtraBits(bits + i * sizeof(uint64_t), plan.extra_types[i], plan.sig.DirectAt(frame, i));
    }
    matched = true;
    return code;
  });
}

CTYPES_NOINLINE napi_value FFIFunction::InferredEntryWithSelf(napi_env env,
                                                              napi_callback_info info,
                                                              FFIFunction* self) noexcept {
  Library* const lib = self->library_;
  ExtraCallCache* const mru = self->last_extra_cache_;
  if (self->scalar_as_buffer_ || !IsDirectScalarReturn(self->return_type_) || self->entry_defer_ ||
      self->call_depth_ != 0 || !self->errcheck_callback_.IsEmpty() || (lib != nullptr && !lib->IsLoaded()) ||
      mru == nullptr || !mru->valid || !mru->cif_prepared || mru->total_args == 0 || mru->total_args > 16 ||
      mru->extra_count != mru->total_args || !mru->sig.CanDirectFrame()) [[unlikely]] {
    return FastEntry<16>(env, info);
  }
  const size_t expected = mru->total_args;
  std::array<napi_value, 16> args;
  size_t argc = 0;
  void* data = nullptr;
  if (!napi_fast::TryGetArguments(env, info, std::span(args).first(expected), argc, data) || argc != expected)
    [[unlikely]] {
    return FastEntry<16>(env, info);
  }
  abi::aot::DirectAotFrame df;
  abi::aot::InitDirectFrame(mru->sig, df);
  CTypesAddon* const addon = self->addon_;
  if (mru->needs_typed_extras) {
    if (!mru->inferred_type_code || self->entry_convert_skip_ || !addon || addon->entry_conversion_depth ||
        !addon->entry_extras_bits) {
      return FastEntry<16>(env, info);
    }
    bool matched = false;
    if (!self->MatchInferredExtras(env, *mru, std::span(args).first(expected), df, matched)) {
      return nullptr;
    }
    if (!matched) {
      return FastEntry<16>(env, info);
    }
  } else {
    for (size_t i = 0; i < expected; i++) {
      double d = 0;
      int32_t v = 0;
      if (!napi_fast::TryRawDouble(env, args[i], d) || !TryExactInt(d, v)) [[unlikely]] {
        return FastEntry<16>(env, info);
      }
      StoreArgument(mru->sig.DirectAt(df, i), v);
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
    abi::aot::InvokeDirectFrame(mru->sig, df, self->fn_ptr_, &out);
  } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
    if (fault.code == EXCEPTION_STACK_OVERFLOW) {
      _resetstkoflw();
    }
    leave();
    return RaiseForeignFault(env, fault);
  }
#else
  abi::aot::InvokeDirectFrame(mru->sig, df, self->fn_ptr_, &out);
#endif
  leave();
  return RawReturnScalar(env, self->return_type_, &out);
}

napi_value FFIFunction::InferredEntry(napi_env env, napi_callback_info info) noexcept {
  size_t argc = 0;
  void* data = nullptr;
  if (!napi_fast::TryGetArityAndData(env, info, argc, data) || argc == 0) [[unlikely]] {
    return FastEntry<16>(env, info);
  }
  return InferredEntryWithSelf(env, info, static_cast<FFIFunction*>(data));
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

template <bool VerifiedView>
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
    if (CheckDetachedRawArguments(env, args.data(), 1, 1u)) {
      return nullptr;
    }
  }
  return RawReturnScalar(env, self->return_type_, &out);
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
      const size_t struct_size = self->arg_struct_infos_[0]->GetSize();
      size_t length = 0;
      void* arg_data = napi_fast::TryViewData(Napi::Value(env, args[0]), &length);
      if (arg_data != nullptr && length >= struct_size) [[likely]] {
        const LibraryCallScope scope(self->library_, env);
        const CountScope depth(&self->call_depth_);
        const CTypesAddon::ScopelessCallbacks callbacks(self->addon_);
        constexpr size_t kOutSize = ReturnsStruct ? kMaxSimpleStructReturn : 8;
        constexpr size_t kOutAlign = ReturnsStruct ? kInlineReturnAlignment : 8;
        alignas(kOutAlign) std::array<std::byte, kOutSize> out{};
        const auto saved = self->SwapInErrorState();
        ForeignFault fault;
        InvokeForeign(fault, self->abi_plan_.fixed, self->fn_ptr_, &arg_data, out.data());
        self->CaptureErrorState(saved);
        ThrowIfForeignFault(Napi::Env(env), fault);
        if constexpr (ReturnsStruct) {
          return self->StructResult(out.data());
        } else {
          return ReturnScalar(env, self->return_type_, out.data());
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
  abi::aot::DirectAotFrame df;
  abi::aot::InitDirectFrame(self->sig_, df);
  uint32_t memory_args = 0;
  for (size_t i = 0; i < expected; i++) {
    uint8_t* const slot = self->sig_.DirectAt(df, i);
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
    abi::aot::InvokeDirectFrame(self->sig_, df, self->fn_ptr_, &out);
  } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
    if (fault.code == EXCEPTION_STACK_OVERFLOW) {
      _resetstkoflw();
    }
    leave();
    return RaiseForeignFault(env, fault);
  }
#else
  abi::aot::InvokeDirectFrame(self->sig_, df, self->fn_ptr_, &out);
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
      (lib != nullptr && !lib->IsLoaded()) || mru == nullptr || !mru->valid || !mru->cif_prepared ||
      mru->total_args != argc || mru->extra_count != argc - expected || mru->needs_typed_extras ||
      !mru->sig.CanDirectFrame()) [[unlikely]] {
    return ExtraPointerCallSlow(env, info);
  }
  abi::aot::DirectAotFrame df;
  abi::aot::InitDirectFrame(mru->sig, df);
  uint32_t memory_args = 0;
  for (size_t i = 0; i < expected; i++) {
    uint8_t* const slot = mru->sig.DirectAt(df, i);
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
    StoreArgument(mru->sig.DirectAt(df, i), v);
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
    abi::aot::InvokeDirectFrame(mru->sig, df, self->fn_ptr_, &out);
  } __except (FilterForeignFault(GetExceptionInformation(), fault)) {
    if (fault.code == EXCEPTION_STACK_OVERFLOW) {
      _resetstkoflw();
    }
    leave();
    return RaiseForeignFault(env, fault);
  }
#else
  abi::aot::InvokeDirectFrame(mru->sig, df, self->fn_ptr_, &out);
#endif
  leave();
  if ((addon != nullptr ? addon->callback_epoch : 0) != epoch && memory_args != 0) [[unlikely]] {
    if (CheckDetachedRawArguments(env, args.data(), argc, memory_args)) {
      return nullptr;
    }
  }
  return RawReturnScalar(env, self->return_type_, &out);
}

}  // namespace ctypes
