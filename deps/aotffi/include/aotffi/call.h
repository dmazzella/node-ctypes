#pragma once

#include <algorithm>
#include <array>
#include <cstring>
#include <memory>
#include <span>
#include <stdexcept>
#include <type_traits>
#include <vector>

#include "aotffi/classify.h"
#include "aotffi/detail/system_errors.h"

#if defined(__GNUC__) && !defined(_WIN32)
// Anche le copie inline emesse dal consumatore devono usare il proprio trampolino.
#pragma GCC visibility push(hidden)
#endif

namespace aotffi {

[[nodiscard]] AOTFFI_ALWAYS_INLINE uint64_t ExtendScalarToGpWord(TypeKind type,
                                                                 const void* src,
                                                                 AbiKind abi = kHostAbi) noexcept {
  switch (type) {
    case TypeKind::kInt8:
      return static_cast<uint64_t>(static_cast<int64_t>(LoadAs<int8_t>(src)));
    case TypeKind::kUint8:
    case TypeKind::kBool:
      return static_cast<uint64_t>(LoadAs<uint8_t>(src));
    case TypeKind::kChar:
      if (IsCharSigned(abi)) {
        return static_cast<uint64_t>(static_cast<int64_t>(LoadAs<int8_t>(src)));
      }
      return static_cast<uint64_t>(LoadAs<uint8_t>(src));
    case TypeKind::kInt16:
      return static_cast<uint64_t>(static_cast<int64_t>(LoadAs<int16_t>(src)));
    case TypeKind::kUint16:
      return static_cast<uint64_t>(LoadAs<uint16_t>(src));
    case TypeKind::kWChar:
      if (IsWindowsAbi(abi)) {
        return static_cast<uint64_t>(LoadAs<uint16_t>(src));
      }
      if (IsWCharSigned(abi)) {
        return static_cast<uint64_t>(static_cast<int64_t>(LoadAs<int32_t>(src)));
      }
      return static_cast<uint64_t>(LoadAs<uint32_t>(src));
    case TypeKind::kInt32:
      return static_cast<uint64_t>(static_cast<int64_t>(LoadAs<int32_t>(src)));
    case TypeKind::kUint32:
      return static_cast<uint64_t>(LoadAs<uint32_t>(src));
    case TypeKind::kLong:
      if (IsWindowsAbi(abi)) {
        return static_cast<uint64_t>(static_cast<int64_t>(LoadAs<int32_t>(src)));
      }
      return LoadAs<uint64_t>(src);
    case TypeKind::kULong:
      if (IsWindowsAbi(abi)) {
        return static_cast<uint64_t>(LoadAs<uint32_t>(src));
      }
      return LoadAs<uint64_t>(src);
    default:
      return LoadAs<uint64_t>(src);
  }
}

namespace detail {

AOTFFI_NOINLINE inline void ExtractCompositeReturnValue(const ReturnPlacement& ret_op,
                                                        const CallFrame& frame,
                                                        void* ret) noexcept {
  switch (ret_op.kind) {
    case ReturnKind::kSmallStructGp:
      std::memcpy(ret, frame.ret_gp, ret_op.size);
      return;
    case ReturnKind::kSysvMixed: {
      std::memset(ret, 0, ret_op.size);
      const size_t len0 = std::min<size_t>(ret_op.size, 8);
      if (ret_op.eb0 != EightbyteMode::kNone) {
        const void* src0 = (ret_op.eb0 == EightbyteMode::kSse) ? static_cast<const void*>(frame.ret_fp[ret_op.reg0])
                                                               : static_cast<const void*>(&frame.ret_gp[ret_op.reg0]);
        std::memcpy(ret, src0, len0);
      }
      if (ret_op.size > 8 && ret_op.eb1 != EightbyteMode::kNone) {
        const size_t len1 = ret_op.size - 8;
        const void* src1 = (ret_op.eb1 == EightbyteMode::kSse) ? static_cast<const void*>(frame.ret_fp[ret_op.reg1])
                                                               : static_cast<const void*>(&frame.ret_gp[ret_op.reg1]);
        std::memcpy(static_cast<uint8_t*>(ret) + 8, src1, len1);
      }
      return;
    }
    case ReturnKind::kAArch64Hfa: {
      uint8_t* dst = static_cast<uint8_t*>(ret);
      for (uint8_t e = 0; e < ret_op.hfa_count; ++e) {
        std::memcpy(dst + static_cast<size_t>(e) * ret_op.hfa_elem_size, frame.ret_fp[e], ret_op.hfa_elem_size);
      }
      return;
    }
    default:
      return;
  }
}

}  // namespace detail

inline void ExtractReturnValue(const ReturnPlacement& ret_op,
                               const CallFrame& frame,
                               void* ret,
                               AbiKind abi = kHostAbi) noexcept {
  if (ret == nullptr) [[unlikely]] {
    return;
  }
  switch (ret_op.kind) {
    case ReturnKind::kVoid:
    case ReturnKind::kSretGp0:
    case ReturnKind::kSretX8:
      return;
    case ReturnKind::kScalarInt:
      if (ret_op.size < sizeof(AbiWord)) {
        StoreNarrowIntegerValue(ret_op.scalar_type, &frame.ret_gp[0], ret, abi);
      } else {
        std::memcpy(ret, &frame.ret_gp[0], ret_op.size);
      }
      return;
    case ReturnKind::kScalarFp32:
      std::memcpy(ret, frame.ret_fp[0], 4);
      return;
    case ReturnKind::kScalarFp64:
      std::memcpy(ret, frame.ret_fp[0], 8);
      return;
    case ReturnKind::kScalarFp128:
    case ReturnKind::kSysvX87:
      std::memcpy(ret, frame.ret_fp[0], ret_op.size);
      return;
    case ReturnKind::kSmallStructGp:
      std::memcpy(ret, frame.ret_gp, ret_op.size);
      return;
    case ReturnKind::kSysvMixed:
    case ReturnKind::kAArch64Hfa:
      detail::ExtractCompositeReturnValue(ret_op, frame, ret);
      return;
  }
}

inline void PopulateCallFrame(const CallSignature& sig,
                              CallFrame& frame,
                              void** args,
                              uint8_t* stack_buf,
                              void* indirect_cursor,
                              size_t indirect_rem) noexcept {
  if (sig.stack_size > 0) {
    std::memset(stack_buf, 0, sig.stack_size);
    frame.stack_data = stack_buf;
    frame.stack_size = sig.stack_size;
  }

  const size_t n = sig.args.size();
  for (size_t i = 0; i < n; ++i) {
    const ArgPlacement& op = sig.args[i];
    const void* const src = args != nullptr ? args[i] : nullptr;
    switch (op.kind) {
      case ArgKind::kIgnore:
        break;
      case ArgKind::kScalarGp:
        frame.gp[op.reg0] = ExtendScalarToGpWord(op.scalar_type, src, sig.abi);
        break;
      case ArgKind::kScalarFp:
        std::memcpy(frame.fp[op.reg0], src, op.size);
        if (op.dual_win64_gp) {
          frame.gp[op.reg0] = 0;
          std::memcpy(&frame.gp[op.reg0], src, op.size);
        }
        break;
      case ArgKind::kStackScalarExt: {
        const uint64_t ext = ExtendScalarToGpWord(op.scalar_type, src, sig.abi);
        std::memcpy(stack_buf + op.stack_offset, &ext, sizeof(ext));
        break;
      }
      case ArgKind::kStackBytes:
        if (op.size > 0) {
          std::memcpy(stack_buf + op.stack_offset, src, op.size);
        }
        break;
      case ArgKind::kIndirectReg:
      case ArgKind::kIndirectStack: {
        const size_t copy_align = std::max<size_t>(op.align, 16);
        void* aligned_dst = std::align(copy_align, op.size, indirect_cursor, indirect_rem);
        if (op.size > 0 && src != nullptr) {
          std::memcpy(aligned_dst, src, op.size);
        }
        indirect_cursor = static_cast<uint8_t*>(aligned_dst) + op.size;
        indirect_rem -= op.size;
        const auto ptr_val = reinterpret_cast<uint64_t>(aligned_dst);
        if (op.kind == ArgKind::kIndirectReg) {
          frame.gp[op.reg0] = ptr_val;
        } else {
          std::memcpy(stack_buf + op.stack_offset, &ptr_val, sizeof(ptr_val));
        }
        break;
      }
      case ArgKind::kSmallStructGp: {
        const size_t len0 = std::min<size_t>(op.size, 8);
        frame.gp[op.reg0] = 0;
        std::memcpy(&frame.gp[op.reg0], src, len0);
        if (op.size > 8) {
          frame.gp[op.reg0 + 1] = 0;
          std::memcpy(&frame.gp[op.reg0 + 1], static_cast<const uint8_t*>(src) + 8, op.size - 8);
        }
        break;
      }
      case ArgKind::kSplitGpStack:
        std::memcpy(&frame.gp[op.reg0], src, sizeof(AbiWord));
        std::memcpy(stack_buf + op.stack_offset, static_cast<const uint8_t*>(src) + sizeof(AbiWord),
                    op.size - sizeof(AbiWord));
        break;
      case ArgKind::kSysvMixedReg: {
        const size_t len0 = std::min<size_t>(op.size, 8);
        if (op.eb0 == EightbyteMode::kSse) {
          std::memset(frame.fp[op.reg0], 0, 16);
          std::memcpy(frame.fp[op.reg0], src, len0);
        } else if (op.eb0 == EightbyteMode::kGp) {
          frame.gp[op.reg0] = 0;
          std::memcpy(&frame.gp[op.reg0], src, len0);
        }
        if (op.size > 8 && op.eb1 != EightbyteMode::kNone) {
          const size_t len1 = op.size - 8;
          if (op.eb1 == EightbyteMode::kSse) {
            std::memset(frame.fp[op.reg1], 0, 16);
            std::memcpy(frame.fp[op.reg1], static_cast<const uint8_t*>(src) + 8, len1);
          } else {
            frame.gp[op.reg1] = 0;
            std::memcpy(&frame.gp[op.reg1], static_cast<const uint8_t*>(src) + 8, len1);
          }
        }
        break;
      }
      case ArgKind::kHfaReg: {
        const auto* bytes = static_cast<const uint8_t*>(src);
        for (uint8_t e = 0; e < op.hfa_count; ++e) {
          if (op.hfa_in_gp) {
            frame.gp[op.reg0 + e] = 0;
            std::memcpy(&frame.gp[op.reg0 + e], bytes + static_cast<size_t>(e) * op.hfa_elem_size, op.hfa_elem_size);
          } else {
            std::memcpy(frame.fp[op.reg0 + e], bytes + static_cast<size_t>(e) * op.hfa_elem_size, op.hfa_elem_size);
          }
        }
        break;
      }
    }
  }
}

inline constexpr size_t kSmallInlineCallScratchBytes = 128;
inline constexpr size_t kInlineCallScratchBytes = 1024;

namespace detail {

[[nodiscard]] inline size_t CallScratchSize(const CallSignature& sig, const void* ret) noexcept {
  const size_t args_size = sig.stack_size + sig.indirect_copy_bytes;
  return !ret && sig.ret.IsIndirect() ? args_size + sig.ret.size + sig.ret.Alignment() - 1 : args_size;
}

inline void CallWithScratch(const CallSignature& sig,
                            CallFrame& frame,
                            void* fn,
                            void* ret,
                            void** args,
                            std::span<uint8_t> scratch) {
  if (sig.ret.IsIndirect()) {
    void* dest = ret;
    if (!dest) [[unlikely]] {
      // La callee deve poter scrivere il risultato anche quando il chiamante lo scarta.
      auto tail = scratch.subspan(sig.stack_size + sig.indirect_copy_bytes);
      dest = tail.data();
      size_t space = tail.size();
      if (!std::align(sig.ret.Alignment(), sig.ret.size, dest, space)) {
        throw std::logic_error("Insufficient scratch for indirect return");
      }
    }
    if (sig.ret.kind == ReturnKind::kSretGp0) {
      frame.gp[0] = reinterpret_cast<uint64_t>(dest);
    } else {
      frame.indirect_ret = reinterpret_cast<uint64_t>(dest);
    }
  }
  PopulateCallFrame(sig, frame, args, scratch.data(), scratch.data() + sig.stack_size, sig.indirect_copy_bytes);
  aotffi_call(&frame, fn);
  ExtractReturnValue(sig.ret, frame, ret, sig.abi);
}

inline void CallWithoutScratch(const CallSignature& sig, CallFrame& frame, void* fn, void* ret, void** args) noexcept {
  if (sig.ret.IsIndirect()) {
    if (sig.ret.kind == ReturnKind::kSretGp0) {
      frame.gp[0] = reinterpret_cast<uint64_t>(ret);
    } else {
      frame.indirect_ret = reinterpret_cast<uint64_t>(ret);
    }
  }
  PopulateCallFrame(sig, frame, args, nullptr, nullptr, 0);
  aotffi_call(&frame, fn);
  ExtractReturnValue(sig.ret, frame, ret, sig.abi);
}

AOTFFI_NOINLINE inline void ExecuteCallInlineScratch(const CallSignature& sig,
                                                     CallFrame& frame,
                                                     void* fn,
                                                     void* ret,
                                                     void** args) {
  alignas(16) std::array<uint8_t, kInlineCallScratchBytes> inline_scratch;
  CallWithScratch(sig, frame, fn, ret, args, inline_scratch);
}

}  // namespace detail

AOTFFI_NOINLINE inline void ExecuteCallLargeScratch(const CallSignature& sig,
                                                    CallFrame& frame,
                                                    void* fn,
                                                    void* ret,
                                                    void** args) {
  const size_t align_req = std::max<size_t>(sig.max_indirect_align, 16);
  const size_t total_scratch = detail::CallScratchSize(sig, ret);
  detail::PreserveSystemErrors errors;
  std::vector<uint8_t> heap_scratch(total_scratch + align_req, 0);
  void* p = heap_scratch.data();
  size_t space = heap_scratch.size();
  auto* const scratch_base = static_cast<uint8_t*>(std::align(align_req, total_scratch, p, space));

  errors.Restore();
  detail::CallWithScratch(sig, frame, fn, ret, args, {scratch_base, total_scratch});
  errors.Capture();
}

struct CallScratchRequirement {
  size_t bytes = 0;
  size_t alignment = 16;
};

[[nodiscard]] inline CallScratchRequirement GetCallScratchRequirement(const CallSignature& sig,
                                                                      const void* ret = nullptr) noexcept {
  const size_t total = detail::CallScratchSize(sig, ret);
  if (total == 0) {
    return {.bytes = 0, .alignment = 16};
  }
  return {.bytes = total, .alignment = std::max<size_t>(sig.max_indirect_align, 16)};
}

inline void ExecuteCall(const CallSignature& sig, void* fn, void* ret, void** args) {
  if (!sig.IsHostExecutable()) [[unlikely]] {
    throw std::logic_error("CallSignature is not prepared for the host ABI");
  }
  if (fn == nullptr) [[unlikely]] {
    throw std::invalid_argument("Target function pointer is null");
  }
  CallFrame frame;
  std::memset(frame.gp, 0, sizeof(frame.gp));
  if ((sig.frame_flags & kFlagUseFp) != 0) {
    std::memset(frame.fp, 0, sizeof(frame.fp));
  }
  frame.stack_data = nullptr;
  frame.stack_size = 0;
  frame.stack_align = sig.stack_align;
  frame.indirect_ret = 0;
  frame.flags = sig.frame_flags;
  frame.sse_count = sig.sse_count;
  if ((sig.frame_flags & kFlagRetX87) != 0) [[unlikely]] {
    std::memset(frame.ret_fp[0], 0, 16);
  }

  const size_t total_scratch = detail::CallScratchSize(sig, ret);
  if (total_scratch == 0) [[likely]] {
    detail::CallWithoutScratch(sig, frame, fn, ret, args);
    return;
  }
  if (total_scratch <= kSmallInlineCallScratchBytes) [[likely]] {
    alignas(16) std::array<uint8_t, kSmallInlineCallScratchBytes> small_scratch;
    detail::CallWithScratch(sig, frame, fn, ret, args, small_scratch);
    return;
  }
  if (total_scratch > kInlineCallScratchBytes) [[unlikely]] {
    ExecuteCallLargeScratch(sig, frame, fn, ret, args);
    return;
  }
  detail::ExecuteCallInlineScratch(sig, frame, fn, ret, args);
}

// Caller-supplied scratch overload for large/over-aligned calls (> kInlineCallScratchBytes).
// Precondition: `scratch` must satisfy `GetCallScratchRequirement(sig, ret)` and must not
// overlap `ret` or any argument storage referenced by `args`.
AOTFFI_NOINLINE inline void ExecuteCall(const CallSignature& sig,
                                        void* fn,
                                        void* ret,
                                        void** args,
                                        std::span<uint8_t> scratch) {
  if (!sig.IsHostExecutable()) [[unlikely]] {
    throw std::logic_error("CallSignature is not prepared for the host ABI");
  }
  if (fn == nullptr) [[unlikely]] {
    throw std::invalid_argument("Target function pointer is null");
  }
  const CallScratchRequirement req = GetCallScratchRequirement(sig, ret);
  uint8_t* aligned_base = nullptr;
  if (req.bytes > 0) {
    void* p = scratch.data();
    size_t space = scratch.size();
    if (p == nullptr || !std::align(req.alignment, req.bytes, p, space)) [[unlikely]] {
      throw std::invalid_argument("Caller scratch buffer is too small or insufficiently aligned");
    }
    aligned_base = static_cast<uint8_t*>(p);
  }
  CallFrame frame;
  std::memset(frame.gp, 0, sizeof(frame.gp));
  if ((sig.frame_flags & kFlagUseFp) != 0) {
    std::memset(frame.fp, 0, sizeof(frame.fp));
  }
  frame.stack_data = nullptr;
  frame.stack_size = 0;
  frame.stack_align = sig.stack_align;
  frame.indirect_ret = 0;
  frame.flags = sig.frame_flags;
  frame.sse_count = sig.sse_count;
  if ((sig.frame_flags & kFlagRetX87) != 0) [[unlikely]] {
    std::memset(frame.ret_fp[0], 0, 16);
  }
  detail::CallWithScratch(sig, frame, fn, ret, args, {aligned_base, req.bytes});
}

AOTFFI_ALWAYS_INLINE void InitDirectFrame(const CallSignature& sig, DirectCallFrame& df) noexcept {
  if (sig.direct.needs_gp_zero) [[unlikely]] {
    if constexpr (kHostAbi == AbiKind::kWin64) {
      std::memset(df.frame.gp, 0, 4 * sizeof(uint64_t));
    } else if constexpr (kHostAbi == AbiKind::kSysV) {
      std::memset(df.frame.gp, 0, 6 * sizeof(uint64_t));
    } else {
      std::memset(df.frame.gp, 0, 8 * sizeof(uint64_t));
    }
  }
  if constexpr (kHostAbi == AbiKind::kWin64) {
    if (sig.direct.win64_fp_mask != 0) {
      std::memset(df.frame.fp, 0, 4 * 16);
    }
  }
  df.frame.stack_size = sig.stack_size;
  df.frame.stack_align = 16;
  df.frame.indirect_ret = 0;
  df.frame.flags = sig.frame_flags;
  df.frame.sse_count = sig.sse_count;
  if (sig.stack_size != 0) {
    df.frame.stack_data = df.stack;
    if (sig.stack_size == 16) {
      std::memset(df.stack, 0, 16);
    } else if (sig.stack_size == 32) {
      std::memset(df.stack, 0, 32);
    } else {
      std::memset(df.stack, 0, sig.stack_size);
    }
  } else {
    df.frame.stack_data = nullptr;
  }
}

AOTFFI_ALWAYS_INLINE void InvokeDirectFrame(const CallSignature& sig,
                                            DirectCallFrame& df,
                                            void* fn,
                                            void* ret) noexcept {
  if constexpr (kHostAbi == AbiKind::kWin64) {
    const uint8_t mask = sig.direct.win64_fp_mask;
    if (mask != 0) {
      if (mask & 1u) {
        std::memcpy(&df.frame.gp[0], df.frame.fp[0], sizeof(uint64_t));
      }
      if (mask & 2u) {
        std::memcpy(&df.frame.gp[1], df.frame.fp[1], sizeof(uint64_t));
      }
      if (mask & 4u) {
        std::memcpy(&df.frame.gp[2], df.frame.fp[2], sizeof(uint64_t));
      }
      if (mask & 8u) {
        std::memcpy(&df.frame.gp[3], df.frame.fp[3], sizeof(uint64_t));
      }
    }
  }
  aotffi_call(&df.frame, fn);
  if (ret == nullptr || sig.ret.kind == ReturnKind::kVoid) {
    return;
  }
  if ((sig.frame_flags & kFlagRetFp) != 0) {
    std::memcpy(ret, df.frame.ret_fp[0], sizeof(uint64_t));
  } else if (sig.direct.narrow_int_ret) {
    StoreNarrowIntegerValue(sig.ret.scalar_type, &df.frame.ret_gp[0], ret, kHostAbi);
  } else {
    std::memcpy(ret, &df.frame.ret_gp[0], sizeof(uint64_t));
  }
}

struct DirectFrameInvoker {
  AOTFFI_ALWAYS_INLINE void operator()(const CallSignature* sig,
                                       DirectCallFrame* df,
                                       void* fn,
                                       void* ret) const noexcept {
    InvokeDirectFrame(*sig, *df, fn, ret);
  }
};

}  // namespace aotffi

#if defined(__GNUC__) && !defined(_WIN32)
#pragma GCC visibility pop
#endif
