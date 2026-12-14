#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <span>
#include <string_view>
#include <utility>
#include <vector>

#include "aotffi/frame.h"
#include "aotffi/types.h"

namespace aotffi {

enum class ArgKind : uint8_t {
  kIgnore,          // Zero-sized or all-NO_CLASS aggregate
  kScalarGp,        // Sign/zero-extended scalar in gp[reg0]
  kScalarFp,        // float/double/binary128 in fp[reg0] (+ gp[reg0] if dual_win64_gp)
  kStackScalarExt,  // 8-byte sign/zero-extended scalar at stack_offset
  kStackBytes,      // Exact `size` bytes copied at stack_offset
  kIndirectReg,     // Pointer to aligned caller copy placed in gp[reg0]
  kIndirectStack,   // Pointer to aligned caller copy placed at stack_offset
  kSmallStructGp,   // Aggregate <= 16B in gp[reg0] (and gp[reg0 + 1] if size > 8)
  kSysvMixedReg,    // Aggregate <= 16B on SysV x64: eightbyte 0/1 in GP, SSE, or NO_CLASS
  kHfaReg,          // AArch64 HFA: hfa_count elements in fp[reg0 + i] (or gp if hfa_in_gp)
  kSplitGpStack,    // Windows ARM64 variadico: prima parola in gp[reg0], resto sullo stack
};

enum class EightbyteMode : uint8_t {
  kNone = 0,  // SysV NO_CLASS (e.g. padding eightbyte in over-aligned struct)
  kGp = 1,
  kSse = 2,
};

struct ArgPlacement {
  ArgKind kind = ArgKind::kIgnore;
  TypeKind scalar_type = TypeKind::kVoid;
  uint8_t reg0 = 0;
  uint8_t reg1 = 0;
  EightbyteMode eb0 = EightbyteMode::kNone;
  EightbyteMode eb1 = EightbyteMode::kNone;
  uint8_t hfa_count = 0;
  uint8_t hfa_elem_size = 0;
  uint8_t dual_win64_gp = 0;
  uint8_t hfa_in_gp = 0;
  uint32_t align = 1;
  size_t size = 0;
  size_t stack_offset = 0;
};

enum class ReturnKind : uint8_t {
  kVoid,
  kScalarInt,      // ret_gp[0] -> StoreNarrowIntegerValue or 8B copy
  kScalarFp32,     // ret_fp[0] (4B)
  kScalarFp64,     // ret_fp[0] (8B)
  kScalarFp128,    // ret_fp[0] (16B)
  kSysvX87,        // ret_fp[0] (16B written by fstpt)
  kSmallStructGp,  // 1..16B copied from ret_gp[0..1]
  kSysvMixed,      // <= 16B reconstructed from ret_gp / ret_fp per EightbyteMode
  kAArch64Hfa,     // hfa_count elements from ret_fp[0..3]
  kSretGp0,        // Return buffer passed in gp[0] (Win64 / SysV)
  kSretX8,         // Return buffer passed in indirect_ret / x8 (AArch64)
};

struct ReturnPlacement {
  ReturnKind kind = ReturnKind::kVoid;
  TypeKind scalar_type = TypeKind::kVoid;
  size_t size = 0;
  EightbyteMode eb0 = EightbyteMode::kNone;
  EightbyteMode eb1 = EightbyteMode::kNone;
  uint8_t reg0 = 0;
  uint8_t reg1 = 0;
  uint8_t hfa_count = 0;
  uint8_t hfa_elem_size = 0;
  uint8_t alignment_shift = 0;  // Log2 dell'allineamento, nel padding del piano.

  [[nodiscard]] constexpr size_t Alignment() const noexcept { return size_t{1} << alignment_shift; }
  [[nodiscard]] constexpr bool IsIndirect() const noexcept {
    return kind == ReturnKind::kSretGp0 || kind == ReturnKind::kSretX8;
  }
};

struct DirectFramePlan {
  bool enabled = false;
  bool narrow_int_ret = false;
  bool needs_gp_zero = false;
  uint8_t win64_fp_mask = 0;
  std::array<uint16_t, kMaxDirectFrameArgs> offsets{};
};

struct CallSignature {
  AbiKind abi = kHostAbi;
  ReturnPlacement ret;
  std::vector<ArgPlacement> args;
  size_t stack_size = 0;
  size_t stack_align = 16;
  size_t indirect_copy_bytes = 0;
  size_t max_indirect_align = 16;
  uint32_t frame_flags = 0;
  uint32_t sse_count = 0;
  DirectFramePlan direct;
  bool prepared = false;

  CallSignature() = default;
  CallSignature(const CallSignature&) = default;
  CallSignature& operator=(const CallSignature&) = default;
  CallSignature(CallSignature&& other) noexcept
    : abi(other.abi),
      ret(other.ret),
      args(std::move(other.args)),
      stack_size(std::exchange(other.stack_size, 0)),
      stack_align(std::exchange(other.stack_align, 16)),
      indirect_copy_bytes(std::exchange(other.indirect_copy_bytes, 0)),
      max_indirect_align(std::exchange(other.max_indirect_align, 16)),
      frame_flags(std::exchange(other.frame_flags, 0)),
      sse_count(std::exchange(other.sse_count, 0)),
      direct(std::exchange(other.direct, {})),
      prepared(std::exchange(other.prepared, false)) {}
  CallSignature& operator=(CallSignature&& other) noexcept {
    if (this != &other) {
      abi = other.abi;
      ret = other.ret;
      args = std::move(other.args);
      stack_size = std::exchange(other.stack_size, 0);
      stack_align = std::exchange(other.stack_align, 16);
      indirect_copy_bytes = std::exchange(other.indirect_copy_bytes, 0);
      max_indirect_align = std::exchange(other.max_indirect_align, 16);
      frame_flags = std::exchange(other.frame_flags, 0);
      sse_count = std::exchange(other.sse_count, 0);
      direct = std::exchange(other.direct, {});
      prepared = std::exchange(other.prepared, false);
    }
    return *this;
  }

  [[nodiscard]] constexpr bool IsHostExecutable() const noexcept { return prepared && abi == kHostAbi; }
  [[nodiscard]] constexpr bool CanDirectFrame() const noexcept { return direct.enabled; }
  [[nodiscard]] AOTFFI_ALWAYS_INLINE uint8_t* DirectAt(DirectCallFrame& df, size_t index) const noexcept {
    return reinterpret_cast<uint8_t*>(&df) + direct.offsets[index];
  }
  void ResetKeepingCapacity(size_t max_retained_capacity = 64) noexcept {
    abi = kHostAbi;
    ret = {};
    args.clear();
    if (args.capacity() > max_retained_capacity) {
      args.shrink_to_fit();
    }
    stack_size = 0;
    stack_align = 16;
    indirect_copy_bytes = 0;
    max_indirect_align = 16;
    frame_flags = 0;
    sse_count = 0;
    direct.enabled = false;
    direct.narrow_int_ret = false;
    direct.needs_gp_zero = false;
    direct.win64_fp_mask = 0;
    prepared = false;
  }
};

struct CallbackSignature {
  AbiKind abi = kHostAbi;
  ReturnPlacement ret;
  CbReturnKind return_kind = CbReturnKind::kVoid;
  TypeKind return_type = TypeKind::kVoid;
  std::vector<ArgPlacement> args;
  size_t scratch_bytes = 0;
  size_t max_scratch_align = 16;
  bool sequential_gp_args = false;
  bool prepared = false;

  CallbackSignature() = default;
  CallbackSignature(const CallbackSignature&) = default;
  CallbackSignature& operator=(const CallbackSignature&) = default;
  CallbackSignature(CallbackSignature&& other) noexcept
    : abi(other.abi),
      ret(other.ret),
      return_kind(other.return_kind),
      return_type(other.return_type),
      args(std::move(other.args)),
      scratch_bytes(std::exchange(other.scratch_bytes, 0)),
      max_scratch_align(std::exchange(other.max_scratch_align, 16)),
      sequential_gp_args(std::exchange(other.sequential_gp_args, false)),
      prepared(std::exchange(other.prepared, false)) {}
  CallbackSignature& operator=(CallbackSignature&& other) noexcept {
    if (this != &other) {
      abi = other.abi;
      ret = other.ret;
      return_kind = other.return_kind;
      return_type = other.return_type;
      args = std::move(other.args);
      scratch_bytes = std::exchange(other.scratch_bytes, 0);
      max_scratch_align = std::exchange(other.max_scratch_align, 16);
      sequential_gp_args = std::exchange(other.sequential_gp_args, false);
      prepared = std::exchange(other.prepared, false);
    }
    return *this;
  }

  [[nodiscard]] constexpr bool IsHostExecutable() const noexcept { return prepared && abi == kHostAbi; }
  void ResetKeepingCapacity(size_t max_retained_capacity = 64) noexcept {
    abi = kHostAbi;
    ret = {};
    return_kind = CbReturnKind::kVoid;
    return_type = TypeKind::kVoid;
    args.clear();
    if (args.capacity() > max_retained_capacity) {
      args.shrink_to_fit();
    }
    scratch_bytes = 0;
    max_scratch_align = 16;
    sequential_gp_args = false;
    prepared = false;
  }
};

enum class ClassifyStatus : uint8_t {
  kOk = 0,
  kInvalidAbi,
  kTooManyArguments,
  kInvalidReturnType,
  kInvalidArgumentType,
  kInvalidVariadicCount,
  kUnpromotedVariadicArg,
  kLayoutOverflow,
};

[[nodiscard]] constexpr std::string_view ClassifyStatusMessage(ClassifyStatus status) noexcept {
  switch (status) {
    case ClassifyStatus::kOk:
      return "ok";
    case ClassifyStatus::kInvalidAbi:
      return "invalid AbiKind";
    case ClassifyStatus::kTooManyArguments:
      return "argument count exceeds maximum";
    case ClassifyStatus::kInvalidReturnType:
      return "invalid return type descriptor";
    case ClassifyStatus::kInvalidArgumentType:
      return "invalid argument type descriptor";
    case ClassifyStatus::kInvalidVariadicCount:
      return "invalid named_args count";
    case ClassifyStatus::kUnpromotedVariadicArg:
      return "unpromoted scalar in variadic tail";
    case ClassifyStatus::kLayoutOverflow:
      return "argument or stack layout overflow";
  }
  return "unknown classify status";
}

#if defined(__GNUC__) && !defined(_WIN32)
// Il classificatore appartiene alla copia statica del consumatore.
#pragma GCC visibility push(hidden)
#endif

[[nodiscard]] ClassifyStatus ClassifyCallStatus(TypeDesc result,
                                                std::span<const TypeDesc> args,
                                                size_t named_args,
                                                bool is_variadic,
                                                CallSignature& out,
                                                AbiKind abi = kHostAbi);

[[nodiscard]] ClassifyStatus ClassifyCallbackStatus(TypeDesc result,
                                                    std::span<const TypeDesc> args,
                                                    CallbackSignature& out,
                                                    AbiKind abi = kHostAbi);

[[nodiscard]] ClassifyStatus ClassifyCallbackStatus(TypeKind result,
                                                    std::span<const TypeDesc> args,
                                                    CallbackSignature& out,
                                                    AbiKind abi = kHostAbi);

[[nodiscard]] bool ClassifyCall(TypeDesc result,
                                std::span<const TypeDesc> args,
                                size_t named_args,
                                bool is_variadic,
                                CallSignature& out,
                                AbiKind abi = kHostAbi);

[[nodiscard]] bool ClassifyCallback(TypeDesc result,
                                    std::span<const TypeDesc> args,
                                    CallbackSignature& out,
                                    AbiKind abi = kHostAbi);

[[nodiscard]] bool ClassifyCallback(TypeKind result,
                                    std::span<const TypeDesc> args,
                                    CallbackSignature& out,
                                    AbiKind abi = kHostAbi);

// Lightweight ABI summary of a single aggregate (struct, union, or array) derived
// from the same classification rules as ClassifyCall / ClassifyCallback.
enum class AggregateAbiClass : uint8_t {
  kInvalid,     // Empty, non-aggregate, or invalid descriptor for the target ABI
  kMemory,      // Passed/returned in memory or by indirect pointer
  kSmallGp,     // <= 16B integer/GP register aggregate
  kSysvMixed,   // SysV x86-64 <= 16B aggregate with SSE or NO_CLASS eightbytes
  kAArch64Hfa,  // AArch64 HFA: hfa_count (1..4) elements of hfa_elem_size (4, 8, 16)
};

struct AggregateSummary {
  AggregateAbiClass abi_class = AggregateAbiClass::kInvalid;
  size_t size = 0;
  size_t align = 1;
  EightbyteMode eb0 = EightbyteMode::kNone;
  EightbyteMode eb1 = EightbyteMode::kNone;
  uint8_t hfa_count = 0;
  uint8_t hfa_elem_size = 0;
  bool is_union = false;
  bool memory_class = false;
};

[[nodiscard]] AggregateSummary SummarizeAggregate(TypeDesc desc, AbiKind abi = kHostAbi);

namespace detail {

template <typename Fn>
struct TypedSignatureTraits {
  static constexpr bool kValid = false;
};

template <typename R, typename... Args>
struct TypedSignatureTraits<R(Args...)> {
  static constexpr bool kValid = true;

  [[nodiscard]] static ClassifyStatus ClassifyCallImpl(CallSignature& out, AbiKind abi) {
    if constexpr (sizeof...(Args) == 0) {
      return ClassifyCallStatus(TypeDesc::From<R>(), {}, 0, false, out, abi);
    } else {
      constexpr std::array<TypeDesc, sizeof...(Args)> descs = {TypeDesc::From<Args>()...};
      return ClassifyCallStatus(TypeDesc::From<R>(), descs, sizeof...(Args), false, out, abi);
    }
  }

  [[nodiscard]] static ClassifyStatus ClassifyCallbackImpl(CallbackSignature& out, AbiKind abi) {
    if constexpr (sizeof...(Args) == 0) {
      return ClassifyCallbackStatus(TypeDesc::From<R>(), {}, out, abi);
    } else {
      constexpr std::array<TypeDesc, sizeof...(Args)> descs = {TypeDesc::From<Args>()...};
      return ClassifyCallbackStatus(TypeDesc::From<R>(), descs, out, abi);
    }
  }
};

}  // namespace detail

// Compile-time typed overloads for the host C++ data model (`kHostAbi`).
// For cross-ABI offline classification, pass explicit `TypeDesc` descriptors
// (e.g. `TypeKind::kLong`, `kWChar`) so LP64/LLP64 aliases stay unambiguous.
template <typename Fn>
  requires detail::TypedSignatureTraits<Fn>::kValid
[[nodiscard]] inline ClassifyStatus ClassifyCallStatus(CallSignature& out) {
  return detail::TypedSignatureTraits<Fn>::ClassifyCallImpl(out, kHostAbi);
}

template <typename Fn>
  requires detail::TypedSignatureTraits<Fn>::kValid
[[nodiscard]] inline bool ClassifyCall(CallSignature& out) {
  return ClassifyCallStatus<Fn>(out) == ClassifyStatus::kOk;
}

template <typename Fn>
  requires detail::TypedSignatureTraits<Fn>::kValid
[[nodiscard]] inline ClassifyStatus ClassifyCallbackStatus(CallbackSignature& out) {
  return detail::TypedSignatureTraits<Fn>::ClassifyCallbackImpl(out, kHostAbi);
}

template <typename Fn>
  requires detail::TypedSignatureTraits<Fn>::kValid
[[nodiscard]] inline bool ClassifyCallback(CallbackSignature& out) {
  return ClassifyCallbackStatus<Fn>(out) == ClassifyStatus::kOk;
}

#if defined(__GNUC__) && !defined(_WIN32)
#pragma GCC visibility pop
#endif

}  // namespace aotffi
