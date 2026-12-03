#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <span>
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
};

struct DirectFramePlan {
  bool enabled = false;
  bool narrow_int_ret = false;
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

  [[nodiscard]] constexpr bool IsHostExecutable() const noexcept { return prepared && abi == kHostAbi; }
  [[nodiscard]] constexpr bool CanDirectFrame() const noexcept { return direct.enabled; }
  [[nodiscard]] AOTFFI_ALWAYS_INLINE uint8_t* DirectAt(DirectCallFrame& df, size_t index) const noexcept {
    return reinterpret_cast<uint8_t*>(&df) + direct.offsets[index];
  }
};

struct CallbackSignature {
  AbiKind abi = kHostAbi;
  CbReturnKind return_kind = CbReturnKind::kVoid;
  TypeKind return_type = TypeKind::kVoid;
  std::vector<ArgPlacement> args;
  size_t scratch_bytes = 0;
  size_t max_scratch_align = 16;
  bool sequential_gp_args = false;
  bool prepared = false;

  [[nodiscard]] constexpr bool IsHostExecutable() const noexcept { return prepared && abi == kHostAbi; }
};

[[nodiscard]] bool ClassifyCall(TypeDesc result,
                                std::span<const TypeDesc> args,
                                size_t named_args,
                                bool is_variadic,
                                CallSignature& out,
                                AbiKind abi = kHostAbi);

[[nodiscard]] bool ClassifyCallback(TypeKind result,
                                    std::span<const TypeDesc> args,
                                    CallbackSignature& out,
                                    AbiKind abi = kHostAbi);

}  // namespace aotffi
