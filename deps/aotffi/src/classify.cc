#include "aotffi/classify.h"

#include <algorithm>
#include <bit>
#include <limits>
#include <optional>
#include <ranges>
#include <unordered_map>

namespace aotffi {

namespace {

constexpr size_t AlignUp(size_t value, size_t alignment) noexcept {
  const size_t a = std::max<size_t>(alignment, 1);
  return (value + a - 1) & ~(a - 1);
}

constexpr bool AddChecked(size_t a, size_t b, size_t& out) noexcept {
  if (b > std::numeric_limits<size_t>::max() - a) {
    return false;
  }
  out = a + b;
  return true;
}

constexpr bool IsAggregateDesc(const TypeDesc& desc) noexcept {
  return desc.struct_info != nullptr || desc.array_info != nullptr || desc.type == TypeKind::kStruct ||
         desc.type == TypeKind::kUnion || desc.type == TypeKind::kArray;
}

size_t DescSize(const TypeDesc& desc, AbiKind abi) noexcept {
  if (desc.struct_info != nullptr) {
    return desc.struct_info->GetSize();
  }
  if (desc.array_info != nullptr) {
    return desc.array_info->GetSize();
  }
  return TypeSize(desc.type, abi);
}

size_t DescAlignment(const TypeDesc& desc, AbiKind abi) noexcept {
  if (desc.struct_info != nullptr) {
    return desc.struct_info->GetAlignment();
  }
  if (desc.array_info != nullptr) {
    return desc.array_info->GetAlignment();
  }
  return TypeAlignment(desc.type, abi);
}

constexpr size_t kMaxFfiArgCount = 0xFFFFu;
constexpr size_t kMaxFfiByteTotal = 0x7FFF'FFFFu;

bool ValidateDescForFfi(const TypeDesc& desc, bool allow_void, AbiKind abi) noexcept {
  if (desc.struct_info != nullptr && desc.array_info != nullptr) {
    return false;
  }
  if (!IsAggregateDesc(desc)) {
    if (allow_void && desc.type == TypeKind::kVoid) {
      return true;
    }
    return IsValidScalarType(desc.type) && TypeSize(desc.type, abi) > 0;
  }
  if (desc.struct_info != nullptr) {
    return (desc.type == TypeKind::kStruct || desc.type == TypeKind::kUnion) &&
           (desc.struct_info->GetTraits().abi_mask & AggregateTraits::AbiBit(abi)) != 0;
  }
  if (desc.array_info != nullptr) {
    return desc.type == TypeKind::kArray && (desc.array_info->GetTraits().abi_mask & AggregateTraits::AbiBit(abi)) != 0;
  }
  return false;
}

// ============================================================================
// System V AMD64 Eightbyte Classification (Linux x64, macOS x64)
// ============================================================================

enum class SysvClass : uint8_t {
  kNoClass,
  kInteger,
  kSse,
  kX87,
  kX87Up,
  kMemory,
};

constexpr SysvClass MergeSysvClasses(SysvClass a, SysvClass b) noexcept {
  if (a == b) {
    return a;
  }
  if (a == SysvClass::kNoClass) {
    return b;
  }
  if (b == SysvClass::kNoClass) {
    return a;
  }
  if (a == SysvClass::kMemory || b == SysvClass::kMemory) {
    return SysvClass::kMemory;
  }
  if (a == SysvClass::kInteger || b == SysvClass::kInteger) {
    return SysvClass::kInteger;
  }
  if (a == SysvClass::kX87 || a == SysvClass::kX87Up || b == SysvClass::kX87 || b == SysvClass::kX87Up) {
    return SysvClass::kMemory;
  }
  return SysvClass::kSse;
}

bool HasNestedMemoryClass(const ArrayLayout& array) noexcept {
  if (const auto& elem = array.GetElementStruct()) {
    return elem->HasEffectiveMemoryClass();
  }
  return false;
}

bool HasNestedMemoryClass(const StructLayout& info) noexcept {
  return info.HasEffectiveMemoryClass();
}

void ClassifySysvLeaf(TypeKind type, size_t offset, size_t size, std::span<SysvClass, 2> classes) noexcept {
  if (size == 0) {
    return;
  }
  if (offset % TypeAlignment(type, AbiKind::kSysV) != 0) {
    classes[0] = SysvClass::kMemory;
    return;
  }
  if (type == TypeKind::kLongDouble && TypeSize(TypeKind::kLongDouble, AbiKind::kSysV) == 16) {
    if (offset == 0) {
      classes[0] = MergeSysvClasses(classes[0], SysvClass::kX87);
      classes[1] = MergeSysvClasses(classes[1], SysvClass::kX87Up);
    } else {
      classes[0] = SysvClass::kMemory;
    }
    return;
  }
  const SysvClass leaf = (type == TypeKind::kFloat || type == TypeKind::kDouble ||
                          (type == TypeKind::kLongDouble && TypeSize(TypeKind::kLongDouble, AbiKind::kSysV) == 8))
                           ? SysvClass::kSse
                           : SysvClass::kInteger;
  for (size_t slot = offset / 8; slot < 2 && slot * 8 < offset + size; ++slot) {
    classes[slot] = MergeSysvClasses(classes[slot], leaf);
  }
}

struct SysvWalk {
  using Classes = std::array<SysvClass, 2>;
  struct Cached {
    uint16_t known = 0;
    std::array<Classes, 16> at{};
  };
  unsigned budget = 8;
  std::optional<std::unordered_map<const StructLayout*, Cached>> cache;

  static void Merge(Classes& out, const Classes& child) noexcept {
    for (size_t i = 0; i < out.size(); ++i) {
      out[i] = MergeSysvClasses(out[i], child[i]);
    }
  }

  static Classes Finish(Classes out) noexcept {
    if (out[0] == SysvClass::kMemory || out[1] == SysvClass::kMemory) {
      return {SysvClass::kMemory, SysvClass::kMemory};
    }
#ifndef __APPLE__
    // Il psABI ELF scarta X87UP orfana prima della fusione nel padre. Darwin la ammette.
    if (out[1] == SysvClass::kX87Up && out[0] != SysvClass::kX87) {
      return {SysvClass::kMemory, SysvClass::kMemory};
    }
#endif
    return out;
  }

  Classes Visit(const StructLayout& info, size_t base) {
    // Il contributo del figlio non dipende dai fratelli. Solo per i DAG più
    // grandi memorizziamo le classi per (layout, offset assoluto < 16).
    if (budget != 0) {
      --budget;
      return StructFields(info, base);
    }
    if (!cache) {
      cache.emplace();
    }
    auto& node = (*cache)[&info];
    const auto bit = static_cast<uint16_t>(1u << base);
    if (!(node.known & bit)) {
      node.at[base] = StructFields(info, base);
      node.known |= bit;
    }
    return node.at[base];
  }

  Classes StructFields(const StructLayout& info, size_t base) {
    if (base % info.GetAlignment() != 0) {
      return {SysvClass::kMemory, SysvClass::kMemory};
    }
    Classes classes{};
    for (const auto& field : info.GetFields()) {
      const size_t pos = base + field.offset;
      if (field.array_type) {
        Merge(classes, Visit(*field.array_type, pos));
      } else if (field.struct_type) {
        Merge(classes, Visit(*field.struct_type, pos));
      } else {
        ClassifySysvLeaf(field.type, pos, field.size, classes);
      }
    }
    return Finish(classes);
  }

  Classes Visit(const ArrayLayout& array, size_t base) {
    if (base % array.GetAlignment() != 0) {
      return {SysvClass::kMemory, SysvClass::kMemory};
    }
    Classes classes{};
    const size_t size = array.GetSize() / array.GetCount();
    for (size_t i = 0; i < array.GetCount(); ++i) {
      const size_t pos = base + i * size;
      if (const auto& child = array.GetElementStruct()) {
        Merge(classes, Visit(*child, pos));
      } else {
        ClassifySysvLeaf(array.GetElementType(), pos, size, classes);
      }
    }
    return Finish(classes);
  }
};

struct SysvAggregateResult {
  bool in_memory = false;
  bool empty = false;
  bool x87_pair = false;  // Union of x87 long double only: arg in memory, return in ST(0)
  uint8_t num_eightbytes = 0;
  std::array<SysvClass, 2> classes{SysvClass::kNoClass, SysvClass::kNoClass};
};

SysvAggregateResult ClassifySysvAggregate(const TypeDesc& desc) {
  SysvAggregateResult res{};
  const size_t size = DescSize(desc, AbiKind::kSysV);
  if (size == 0) {
    res.empty = true;
    return res;
  }
  if (size > 16) {
    res.in_memory = true;
    return res;
  }
  if ((desc.struct_info != nullptr && HasNestedMemoryClass(*desc.struct_info)) ||
      (desc.array_info != nullptr && HasNestedMemoryClass(*desc.array_info))) {
    res.in_memory = true;
    return res;
  }

  SysvWalk walk;
  if (desc.struct_info != nullptr) {
    res.classes = walk.Visit(*desc.struct_info, 0);
  } else if (desc.array_info != nullptr) {
    res.classes = walk.Visit(*desc.array_info, 0);
  } else {
    res.in_memory = true;
    return res;
  }

  const size_t words = (size + 7) / 8;
  res.num_eightbytes = static_cast<uint8_t>(words);
#ifdef __APPLE__
  if (res.classes[1] == SysvClass::kX87Up && res.classes[0] != SysvClass::kX87) {
    res.classes[1] = SysvClass::kSse;
  }
#endif

  // Post-merger cleanup per System V AMD64 psABI 3.2.3.
  for (size_t i = 0; i < words; ++i) {
    if (res.classes[i] == SysvClass::kMemory) {
      res.in_memory = true;
      return res;
    }
  }
  const bool any_x87 = std::ranges::any_of(std::span(res.classes).first(words),
                                           [](SysvClass c) { return c == SysvClass::kX87 || c == SysvClass::kX87Up; });
  if (any_x87) {
    if (words == 2 && res.classes[0] == SysvClass::kX87 && res.classes[1] == SysvClass::kX87Up) {
      res.x87_pair = true;
      return res;
    }
    res.in_memory = true;
    return res;
  }
  return res;
}

// ============================================================================
// AArch64 HFA & Natural Alignment Analysis (Linux, macOS, Windows ARM64)
// ============================================================================

struct HfaInfo {
  bool valid = false;
  uint8_t count = 0;      // 1..4
  uint8_t elem_size = 0;  // 4 (float), 8 (double), 16 (fp128 on Linux ARM64)
};

HfaInfo ClassifyAArch64Hfa(const TypeDesc& desc) noexcept {
  const auto traits = desc.struct_info ? desc.struct_info->GetTraits() : desc.array_info->GetTraits();
  return {.valid = traits.fp_count != 0, .count = traits.fp_count, .elem_size = traits.fp_size};
}

constexpr bool IsFloatingScalar(TypeKind type) noexcept {
  return type == TypeKind::kFloat || type == TypeKind::kDouble || type == TypeKind::kLongDouble;
}

bool ReserveIndirectCopy(size_t size, size_t alignment, size_t& total_indirect) noexcept {
  const size_t effective_align = std::max<size_t>(alignment, 16);
  const size_t slack = effective_align > 16 ? effective_align - 1 : 0;
  size_t needed = 0;
  if (!AddChecked(size, slack, needed)) {
    return false;
  }
  needed = AlignUp(needed, 16);
  return AddChecked(total_indirect, needed, total_indirect);
}

// ============================================================================
// Return Classification
// ============================================================================

bool ClassifyReturn(const TypeDesc& result, AbiKind abi, ReturnPlacement& out, size_t& ngrn, uint32_t& flags) {
  out = {};
  if (result.type == TypeKind::kVoid && !IsAggregateDesc(result)) {
    out.kind = ReturnKind::kVoid;
    return true;
  }

  out.alignment_shift = static_cast<uint8_t>(std::countr_zero(DescAlignment(result, abi)));
  if (!IsAggregateDesc(result)) {
    out.scalar_type = result.type;
    out.size = TypeSize(result.type, abi);
    if (IsFloatingScalar(result.type)) {
      if (result.type == TypeKind::kFloat) {
        out.kind = ReturnKind::kScalarFp32;
        flags |= kFlagRetFp;
        return true;
      }
      if (result.type == TypeKind::kLongDouble && TypeSize(TypeKind::kLongDouble, abi) == 16) {
        if (abi == AbiKind::kSysV) {
          out.kind = ReturnKind::kSysvX87;
          flags |= kFlagRetX87;
          return true;
        }
        out.kind = ReturnKind::kScalarFp128;
        flags |= kFlagRetFp;
        return true;
      }
      out.kind = ReturnKind::kScalarFp64;
      flags |= kFlagRetFp;
      return true;
    }
    out.kind = ReturnKind::kScalarInt;
    return true;
  }

  const size_t size = DescSize(result, abi);
  out.size = size;

  if (abi == AbiKind::kWin64) {
    if (size == 1 || size == 2 || size == 4 || size == 8) {
      out.kind = ReturnKind::kSmallStructGp;
      return true;
    }
    out.kind = ReturnKind::kSretGp0;
    ngrn = 1;  // sret occupies RCX (slot 0)
    return true;
  }

  if (abi == AbiKind::kSysV) {
    const SysvAggregateResult sysv = ClassifySysvAggregate(result);
    if (sysv.empty) {
      out.kind = ReturnKind::kVoid;
      return true;
    }
    if (sysv.x87_pair) {
      out.kind = ReturnKind::kSysvX87;
      flags |= kFlagRetX87;
      return true;
    }
    if (sysv.in_memory) {
      out.kind = ReturnKind::kSretGp0;
      ngrn = 1;  // sret occupies RDI
      return true;
    }
    if (sysv.classes[0] == SysvClass::kNoClass && (sysv.num_eightbytes < 2 || sysv.classes[1] == SysvClass::kNoClass)) {
      out.kind = ReturnKind::kVoid;
      return true;
    }
    if (sysv.num_eightbytes == 1 && sysv.classes[0] == SysvClass::kInteger) {
      out.kind = ReturnKind::kSmallStructGp;
      return true;
    }
    out.kind = ReturnKind::kSysvMixed;
    uint8_t next_gp = 0;
    uint8_t next_fp = 0;
    if (sysv.classes[0] == SysvClass::kSse) {
      out.eb0 = EightbyteMode::kSse;
      out.reg0 = next_fp++;
      flags |= kFlagRetFp;
    } else if (sysv.classes[0] == SysvClass::kInteger) {
      out.eb0 = EightbyteMode::kGp;
      out.reg0 = next_gp++;
    }
    if (sysv.num_eightbytes == 2) {
      if (sysv.classes[1] == SysvClass::kSse) {
        out.eb1 = EightbyteMode::kSse;
        out.reg1 = next_fp++;
        flags |= kFlagRetFp;
      } else if (sysv.classes[1] == SysvClass::kInteger) {
        out.eb1 = EightbyteMode::kGp;
        out.reg1 = next_gp++;
      }
    }
    return true;
  }

  // AArch64 (Linux, Apple, Windows ARM64).
  if (size == 0) {
    out.kind = ReturnKind::kVoid;
    return true;
  }
  const HfaInfo hfa = ClassifyAArch64Hfa(result);
  if (hfa.valid) {
    out.kind = ReturnKind::kAArch64Hfa;
    out.hfa_count = hfa.count;
    out.hfa_elem_size = hfa.elem_size;
    flags |= kFlagRetFp;
    return true;
  }
  if (size <= 16) {
    out.kind = ReturnKind::kSmallStructGp;
    return true;
  }
  // > 16B non-HFA: buffer passed in x8 (does not consume x0).
  out.kind = ReturnKind::kSretX8;
  return true;
}

// ============================================================================
// Argument Sequence Classification (shared by Forward Call and Callback)
// ============================================================================

bool ClassifyArguments(std::span<const TypeDesc> args,
                       size_t named_args,
                       bool is_variadic,
                       AbiKind abi,
                       size_t initial_ngrn,
                       std::vector<ArgPlacement>& out_args,
                       size_t& out_stack_bytes,
                       size_t& out_stack_align,
                       size_t& out_indirect_bytes,
                       size_t& out_max_indirect_align,
                       uint32_t& io_flags,
                       uint32_t& out_sse_count) {
  out_args.clear();
  out_args.reserve(args.size());
  out_stack_align = 16;
  out_indirect_bytes = 0;
  out_max_indirect_align = 16;
  out_sse_count = 0;

  size_t ngrn = initial_ngrn;  // Win64: positional slot index (0..4); SysV: 0..6; AArch64: 0..8
  size_t nsrn = 0;             // SysV: 0..8; AArch64: 0..8
  size_t nsaa = 0;             // Next stack argument offset

  const auto alloc_stack = [&](size_t align, size_t slot_size, size_t& offset_out) -> bool {
    const size_t pow2_align = std::bit_ceil(std::max<size_t>(align, 1));
    out_stack_align = std::max(out_stack_align, pow2_align);
    const size_t aligned = AlignUp(nsaa, pow2_align);
    if (aligned < nsaa) {
      return false;
    }
    size_t next = 0;
    if (!AddChecked(aligned, slot_size, next)) {
      return false;
    }
    offset_out = aligned;
    nsaa = next;
    return true;
  };

  for (size_t i = 0; i < args.size(); ++i) {
    const TypeDesc& desc = args[i];
    const bool in_variadic_tail = is_variadic && i >= named_args;

    // Apple ARM64: all anonymous variadic arguments go exclusively on the stack in 8B slots.
    if (abi == AbiKind::kAppleArm64 && in_variadic_tail) {
      ngrn = 8;
      nsrn = 8;
    }

    ArgPlacement op{};
    const bool is_agg = IsAggregateDesc(desc);
    const size_t size = DescSize(desc, abi);
    const size_t align = DescAlignment(desc, abi);
    op.size = size;
    op.align = static_cast<uint32_t>(std::max<size_t>(align, 1));

    // ---- 1. Win64 ----
    if (abi == AbiKind::kWin64) {
      if (!is_agg) {
        op.scalar_type = desc.type;
        if (IsFloatingScalar(desc.type)) {
          if (ngrn < 4) {
            op.kind = ArgKind::kScalarFp;
            op.reg0 = static_cast<uint8_t>(ngrn++);
            op.dual_win64_gp = 1;  // Mirror into GPi for variadic callees declared with fixed argtypes
            io_flags |= kFlagUseFp;
          } else {
            op.kind = ArgKind::kStackBytes;
            if (!alloc_stack(8, 8, op.stack_offset)) {
              return false;
            }
          }
        } else {
          if (ngrn < 4) {
            op.kind = ArgKind::kScalarGp;
            op.reg0 = static_cast<uint8_t>(ngrn++);
          } else {
            op.kind = ArgKind::kStackScalarExt;
            if (!alloc_stack(8, 8, op.stack_offset)) {
              return false;
            }
          }
        }
      } else {
        if (size == 1 || size == 2 || size == 4 || size == 8) {
          if (ngrn < 4) {
            op.kind = ArgKind::kSmallStructGp;
            op.reg0 = static_cast<uint8_t>(ngrn++);
          } else {
            op.kind = ArgKind::kStackBytes;
            if (!alloc_stack(8, 8, op.stack_offset)) {
              return false;
            }
          }
        } else {
          out_max_indirect_align = std::max(out_max_indirect_align, std::bit_ceil(std::max<size_t>(align, 1)));
          if (!ReserveIndirectCopy(size, align, out_indirect_bytes)) {
            return false;
          }
          if (ngrn < 4) {
            op.kind = ArgKind::kIndirectReg;
            op.reg0 = static_cast<uint8_t>(ngrn++);
          } else {
            op.kind = ArgKind::kIndirectStack;
            if (!alloc_stack(8, 8, op.stack_offset)) {
              return false;
            }
          }
        }
      }
      out_args.push_back(op);
      continue;
    }

    // ---- 2. System V AMD64 (Linux x64, macOS x64) ----
    if (abi == AbiKind::kSysV) {
      if (!is_agg) {
        op.scalar_type = desc.type;
        if (desc.type == TypeKind::kLongDouble && TypeSize(TypeKind::kLongDouble, abi) == 16) {
          op.kind = ArgKind::kStackBytes;
          if (!alloc_stack(16, 16, op.stack_offset)) {
            return false;
          }
        } else if (IsFloatingScalar(desc.type)) {
          if (nsrn < 8) {
            op.kind = ArgKind::kScalarFp;
            op.reg0 = static_cast<uint8_t>(nsrn++);
            io_flags |= kFlagUseFp;
          } else {
            op.kind = ArgKind::kStackBytes;
            if (!alloc_stack(8, 8, op.stack_offset)) {
              return false;
            }
          }
        } else {
          if (ngrn < 6) {
            op.kind = ArgKind::kScalarGp;
            op.reg0 = static_cast<uint8_t>(ngrn++);
          } else {
            op.kind = ArgKind::kStackScalarExt;
            if (!alloc_stack(8, 8, op.stack_offset)) {
              return false;
            }
          }
        }
      } else {
        const SysvAggregateResult sysv = ClassifySysvAggregate(desc);
        if (sysv.empty) {
          op.kind = ArgKind::kIgnore;
          out_args.push_back(op);
          continue;
        }
        // A union of x87 long double only (x87_pair) is passed in memory (16B aligned).
        if (sysv.in_memory || sysv.x87_pair) {
          op.kind = ArgKind::kStackBytes;
          if (!alloc_stack(std::max<size_t>(align, 8), AlignUp(size, 8), op.stack_offset)) {
            return false;
          }
          out_args.push_back(op);
          continue;
        }
        size_t needed_gp = 0;
        size_t needed_sse = 0;
        for (size_t w = 0; w < sysv.num_eightbytes; ++w) {
          if (sysv.classes[w] == SysvClass::kInteger) {
            ++needed_gp;
          } else if (sysv.classes[w] == SysvClass::kSse) {
            ++needed_sse;
          }
        }
        if (needed_gp == 0 && needed_sse == 0) {
          op.kind = ArgKind::kIgnore;
          out_args.push_back(op);
          continue;
        }
        if (ngrn + needed_gp <= 6 && nsrn + needed_sse <= 8) {
          if (size <= 8 && sysv.classes[0] == SysvClass::kInteger) {
            op.kind = ArgKind::kSmallStructGp;
            op.reg0 = static_cast<uint8_t>(ngrn++);
          } else {
            op.kind = ArgKind::kSysvMixedReg;
            if (sysv.classes[0] == SysvClass::kSse) {
              op.eb0 = EightbyteMode::kSse;
              op.reg0 = static_cast<uint8_t>(nsrn++);
              io_flags |= kFlagUseFp;
            } else if (sysv.classes[0] == SysvClass::kInteger) {
              op.eb0 = EightbyteMode::kGp;
              op.reg0 = static_cast<uint8_t>(ngrn++);
            }
            if (sysv.num_eightbytes == 2) {
              if (sysv.classes[1] == SysvClass::kSse) {
                op.eb1 = EightbyteMode::kSse;
                op.reg1 = static_cast<uint8_t>(nsrn++);
                io_flags |= kFlagUseFp;
              } else if (sysv.classes[1] == SysvClass::kInteger) {
                op.eb1 = EightbyteMode::kGp;
                op.reg1 = static_cast<uint8_t>(ngrn++);
              }
            }
          }
        } else {
          // Spill without consuming remaining registers: later scalar arguments can still use them.
          op.kind = ArgKind::kStackBytes;
          if (!alloc_stack(std::max<size_t>(align, 8), AlignUp(size, 8), op.stack_offset)) {
            return false;
          }
        }
      }
      out_args.push_back(op);
      continue;
    }

    // ---- 3. AArch64 (Linux ARM64, Apple ARM64, Windows ARM64) ----
    const bool win_arm64_var = (abi == AbiKind::kWinArm64 && is_variadic);
    if (!is_agg) {
      op.scalar_type = desc.type;
      if (IsFloatingScalar(desc.type)) {
        if (win_arm64_var) {
          // Windows ARM64 variadic: disables SIMD, passes float/double in GP registers or stack.
          if (ngrn < 8) {
            op.kind = ArgKind::kHfaReg;
            op.hfa_in_gp = 1;
            op.hfa_count = 1;
            op.hfa_elem_size = static_cast<uint8_t>(size);
            op.reg0 = static_cast<uint8_t>(ngrn++);
          } else {
            op.kind = ArgKind::kStackBytes;
            if (!alloc_stack(8, 8, op.stack_offset)) {
              return false;
            }
          }
        } else if (nsrn < 8) {
          op.kind = ArgKind::kScalarFp;
          op.reg0 = static_cast<uint8_t>(nsrn++);
          io_flags |= kFlagUseFp;
        } else {
          nsrn = 8;
          op.kind = ArgKind::kStackBytes;
          const size_t slot_align =
            (abi == AbiKind::kAppleArm64 && !in_variadic_tail) ? align : std::max<size_t>(align, 8);
          const size_t slot_size =
            (abi == AbiKind::kAppleArm64 && !in_variadic_tail) ? size : std::max<size_t>(size, 8);
          if (!alloc_stack(slot_align, slot_size, op.stack_offset)) {
            return false;
          }
        }
      } else {
        if (ngrn < 8) {
          op.kind = ArgKind::kScalarGp;
          op.reg0 = static_cast<uint8_t>(ngrn++);
        } else {
          ngrn = 8;
          if (abi == AbiKind::kAppleArm64 && !in_variadic_tail) {
            op.kind = ArgKind::kStackBytes;
            if (!alloc_stack(align, size, op.stack_offset)) {
              return false;
            }
          } else {
            op.kind = ArgKind::kStackScalarExt;
            if (!alloc_stack(8, 8, op.stack_offset)) {
              return false;
            }
          }
        }
      }
      out_args.push_back(op);
      continue;
    }

    // Aggregate on AArch64.
    if (size == 0) {
      op.kind = ArgKind::kIgnore;
      out_args.push_back(op);
      continue;
    }

    // Windows ARM64 variadic calls disable HFA treatment completely: aggregates
    // <= 16B pack into 1-2 GP registers by byte size, and aggregates > 16B pass by reference.
    const HfaInfo hfa = win_arm64_var ? HfaInfo{} : ClassifyAArch64Hfa(desc);
    if (hfa.valid) {
      if (nsrn + hfa.count <= 8) {
        op.kind = ArgKind::kHfaReg;
        op.hfa_count = hfa.count;
        op.hfa_elem_size = hfa.elem_size;
        op.reg0 = static_cast<uint8_t>(nsrn);
        nsrn += hfa.count;
        io_flags |= kFlagUseFp;
      } else {
        nsrn = 8;
        op.kind = ArgKind::kStackBytes;
        size_t slot_align = 8;
        if (abi == AbiKind::kAppleArm64) {
          slot_align = in_variadic_tail ? std::max<size_t>(hfa.elem_size, 8) : static_cast<size_t>(hfa.elem_size);
        } else if (abi == AbiKind::kWinArm64) {
          slot_align = std::max<size_t>(hfa.elem_size, 8);
        } else {
          // AAPCS64 B.6 + C.5: la copia usa l'allineamento naturale dei membri, mai oltre 16.
          const size_t copy_align = desc.struct_info ? desc.struct_info->GetNaturalAlignment() : align;
          slot_align = std::clamp<size_t>(copy_align, 8, 16);
        }
        const size_t slot_size = (abi == AbiKind::kAppleArm64 && !in_variadic_tail) ? size : AlignUp(size, 8);
        if (!alloc_stack(slot_align, slot_size, op.stack_offset)) {
          return false;
        }
      }
      out_args.push_back(op);
      continue;
    }

    if (size > 16) {
      out_max_indirect_align = std::max(out_max_indirect_align, std::bit_ceil(std::max<size_t>(align, 1)));
      if (!ReserveIndirectCopy(size, align, out_indirect_bytes)) {
        return false;
      }
      if (ngrn < 8) {
        op.kind = ArgKind::kIndirectReg;
        op.reg0 = static_cast<uint8_t>(ngrn++);
      } else {
        ngrn = 8;
        op.kind = ArgKind::kIndirectStack;
        if (!alloc_stack(8, 8, op.stack_offset)) {
          return false;
        }
      }
      out_args.push_back(op);
      continue;
    }

    // Non-HFA composite <= 16B: 1 or 2 GP registers.
    // AAPCS64 B.6: la copia ignora l'allineamento imposto al composito, non quello dei suoi membri.
    const size_t copy_align =
      abi == AbiKind::kLinuxArm64 && desc.struct_info ? desc.struct_info->GetNaturalAlignment() : align;
    const bool pair_align = abi != AbiKind::kAppleArm64 && copy_align >= 16;
    const size_t candidate_ngrn = pair_align ? AlignUp(ngrn, 2) : ngrn;
    const size_t words = (size + 7) / 8;
    if (candidate_ngrn + words <= 8) {
      op.kind = ArgKind::kSmallStructGp;
      op.reg0 = static_cast<uint8_t>(candidate_ngrn);
      ngrn = candidate_ngrn + words;
    } else if (win_arm64_var && candidate_ngrn == 7 && words == 2) {
      // MSVC tratta x0..x7 come i primi otto slot della sequenza variadica.
      op.kind = ArgKind::kSplitGpStack;
      op.reg0 = 7;
      ngrn = 8;
      if (!alloc_stack(8, 8, op.stack_offset)) {
        return false;
      }
    } else {
      ngrn = 8;
      op.kind = ArgKind::kStackBytes;
      if (!alloc_stack(std::clamp<size_t>(copy_align, 8, 16), AlignUp(size, 8), op.stack_offset)) {
        return false;
      }
    }
    out_args.push_back(op);
  }

  out_stack_bytes = AlignUp(nsaa, 16);
  if (abi == AbiKind::kSysV) {
    out_sse_count = static_cast<uint32_t>(nsrn);
  }
  return out_stack_bytes <= 0x7FFF'FFFFu;
}

}  // namespace

ClassifyStatus ClassifyCallStatus(TypeDesc result,
                                  std::span<const TypeDesc> args,
                                  size_t named_args,
                                  bool is_variadic,
                                  CallSignature& out,
                                  AbiKind abi) {
  out.ResetKeepingCapacity();
  if (!IsValidAbiKind(abi)) {
    return ClassifyStatus::kInvalidAbi;
  }
  if (args.size() > kMaxFfiArgCount) {
    return ClassifyStatus::kTooManyArguments;
  }
  if (!ValidateDescForFfi(result, true, abi)) {
    return ClassifyStatus::kInvalidReturnType;
  }
  if (is_variadic ? (named_args > args.size()) : (named_args != args.size())) {
    return ClassifyStatus::kInvalidVariadicCount;
  }
  if (is_variadic) {
    for (const auto& arg : args.subspan(named_args)) {
      // Il chiamante fornisce i byte già promossi; i campi degli aggregati non subiscono promozioni.
      if (arg.type == TypeKind::kFloat ||
          (IsIntegralType(arg.type) && TypeSize(arg.type, abi) < TypeSize(TypeKind::kInt32, abi))) {
        return ClassifyStatus::kUnpromotedVariadicArg;
      }
    }
  }
  out.abi = abi;
  size_t total_arg_bytes = 0;
  bool all_simple_args = args.size() <= kMaxDirectFrameArgs;
  for (const TypeDesc& arg : args) {
    if (arg.struct_info == nullptr && arg.array_info == nullptr && IsSimpleArgumentType(arg.type)) [[likely]] {
      if (all_simple_args) [[likely]] {
        total_arg_bytes += 16;
      } else if (!AddChecked(total_arg_bytes, 16, total_arg_bytes) || total_arg_bytes > kMaxFfiByteTotal) {
        return ClassifyStatus::kLayoutOverflow;
      }
      continue;
    }
    all_simple_args = false;
    if (!ValidateDescForFfi(arg, false, abi)) {
      return ClassifyStatus::kInvalidArgumentType;
    }
    if (!AddChecked(total_arg_bytes, AlignUp(DescSize(arg, abi), 16), total_arg_bytes) ||
        total_arg_bytes > kMaxFfiByteTotal) {
      return ClassifyStatus::kLayoutOverflow;
    }
  }
  size_t initial_ngrn = 0;
  if (!ClassifyReturn(result, abi, out.ret, initial_ngrn, out.frame_flags)) {
    return ClassifyStatus::kInvalidReturnType;
  }
  if (!ClassifyArguments(args, named_args, is_variadic, abi, initial_ngrn, out.args, out.stack_size, out.stack_align,
                         out.indirect_copy_bytes, out.max_indirect_align, out.frame_flags, out.sse_count)) {
    out.ResetKeepingCapacity();
    return ClassifyStatus::kLayoutOverflow;
  }

  if (all_simple_args && abi == kHostAbi && std::endian::native == std::endian::little &&
      result.struct_info == nullptr && result.array_info == nullptr && result.type != TypeKind::kLongDouble &&
      (out.ret.kind == ReturnKind::kVoid || out.ret.kind == ReturnKind::kScalarInt ||
       out.ret.kind == ReturnKind::kScalarFp32 || out.ret.kind == ReturnKind::kScalarFp64) &&
      out.stack_size <= kDirectFrameStackBytes - 16 && out.stack_align <= 16 && out.indirect_copy_bytes == 0) {
    bool ok = true;
    bool gp_zero = false;
    uint8_t fp_mask = 0;
    for (size_t i = 0; i < args.size(); ++i) {
      const ArgPlacement& op = out.args[i];
      size_t offset = 0;
      switch (op.kind) {
        case ArgKind::kScalarGp:
          offset = offsetof(CallFrame, gp) + static_cast<size_t>(op.reg0) * sizeof(uint64_t);
          break;
        case ArgKind::kScalarFp:
          offset = offsetof(CallFrame, fp) + static_cast<size_t>(op.reg0) * 16;
          if (op.dual_win64_gp && op.reg0 < 4) {
            fp_mask |= static_cast<uint8_t>(1u << op.reg0);
          }
          break;
        case ArgKind::kStackScalarExt:
        case ArgKind::kStackBytes:
          if (op.stack_offset + sizeof(uint64_t) > kDirectFrameStackBytes) {
            ok = false;
            break;
          }
          offset = offsetof(DirectCallFrame, stack) + op.stack_offset;
          break;
        case ArgKind::kHfaReg:
          if (op.hfa_in_gp && op.hfa_count == 1) {
            offset = offsetof(CallFrame, gp) + static_cast<size_t>(op.reg0) * sizeof(uint64_t);
            if (op.hfa_elem_size < sizeof(uint64_t)) {
              gp_zero = true;
            }
          } else {
            ok = false;
          }
          break;
        default:
          ok = false;
          break;
      }
      if (!ok) {
        break;
      }
      out.direct.offsets[i] = static_cast<uint16_t>(offset);
    }
    if (ok) {
      out.direct.win64_fp_mask = fp_mask;
      out.direct.needs_gp_zero = gp_zero;
      out.direct.narrow_int_ret =
        (out.ret.kind == ReturnKind::kScalarInt && ReturnStorageSize(out.ret.scalar_type, abi) > out.ret.size);
      out.direct.enabled = true;
    }
  }

  out.prepared = true;
  return ClassifyStatus::kOk;
}

bool ClassifyCall(TypeDesc result,
                  std::span<const TypeDesc> args,
                  size_t named_args,
                  bool is_variadic,
                  CallSignature& out,
                  AbiKind abi) {
  return ClassifyCallStatus(result, args, named_args, is_variadic, out, abi) == ClassifyStatus::kOk;
}

ClassifyStatus ClassifyCallbackStatus(TypeDesc result,
                                      std::span<const TypeDesc> args,
                                      CallbackSignature& out,
                                      AbiKind abi) {
  out.ResetKeepingCapacity();
  if (!IsValidAbiKind(abi)) {
    return ClassifyStatus::kInvalidAbi;
  }
  if (args.size() > kMaxFfiArgCount) {
    return ClassifyStatus::kTooManyArguments;
  }
  if (!ValidateDescForFfi(result, true, abi)) {
    return ClassifyStatus::kInvalidReturnType;
  }
  out.abi = abi;
  size_t total_arg_bytes = 0;
  for (const TypeDesc& arg : args) {
    if (!ValidateDescForFfi(arg, false, abi)) {
      return ClassifyStatus::kInvalidArgumentType;
    }
    if (!AddChecked(total_arg_bytes, AlignUp(DescSize(arg, abi), 16), total_arg_bytes) ||
        total_arg_bytes > kMaxFfiByteTotal) {
      return ClassifyStatus::kLayoutOverflow;
    }
  }

  size_t initial_ngrn = 0;
  uint32_t unused_flags = 0;
  if (!ClassifyReturn(result, abi, out.ret, initial_ngrn, unused_flags)) {
    return ClassifyStatus::kInvalidReturnType;
  }
  out.return_type = result.type;
  switch (out.ret.kind) {
    case ReturnKind::kVoid:
    case ReturnKind::kSretX8:
      out.return_kind = CbReturnKind::kVoid;
      break;
    case ReturnKind::kScalarInt:
    case ReturnKind::kSretGp0:
      out.return_kind = CbReturnKind::kGp64;
      break;
    case ReturnKind::kScalarFp32:
      out.return_kind = CbReturnKind::kFp32;
      break;
    case ReturnKind::kScalarFp64:
      out.return_kind = CbReturnKind::kFp64;
      break;
    case ReturnKind::kScalarFp128:
      out.return_kind = CbReturnKind::kFp128;
      break;
    case ReturnKind::kSysvX87:
      out.return_kind = CbReturnKind::kX87;
      break;
    case ReturnKind::kSmallStructGp:
      out.return_kind = (out.ret.size > 8) ? CbReturnKind::kGpPair : CbReturnKind::kGp64;
      break;
    case ReturnKind::kSysvMixed:
      out.return_kind = CbReturnKind::kSysvMixed;
      break;
    case ReturnKind::kAArch64Hfa:
      out.return_kind = CbReturnKind::kAArch64Hfa;
      break;
  }

  size_t unused_stack = 0;
  size_t unused_stack_align = 16;
  size_t unused_indirect = 0;
  size_t unused_indirect_align = 16;
  uint32_t unused_sse = 0;
  if (!ClassifyArguments(args, args.size(), false, abi, initial_ngrn, out.args, unused_stack, unused_stack_align,
                         unused_indirect, unused_indirect_align, unused_flags, unused_sse)) {
    out.ResetKeepingCapacity();
    return ClassifyStatus::kLayoutOverflow;
  }

  size_t scratch = 0;
  size_t max_scratch_align = 16;
  bool sequential_gp = (initial_ngrn == 0 && out.args.size() <= 8);
  for (size_t i = 0; i < out.args.size(); ++i) {
    const ArgPlacement& op = out.args[i];
    const size_t req_align = std::bit_ceil(std::max<size_t>(op.align, 1));
    const bool needs_scratch =
      op.kind == ArgKind::kSysvMixedReg || op.kind == ArgKind::kHfaReg || op.kind == ArgKind::kSplitGpStack ||
      (op.kind == ArgKind::kSmallStructGp && (req_align > 16 || (req_align == 16 && (op.reg0 & 1u) != 0))) ||
      (op.kind == ArgKind::kStackBytes && req_align > 8);
    if (needs_scratch) {
      const size_t slot_align = std::max<size_t>(req_align, 16);
      max_scratch_align = std::max(max_scratch_align, slot_align);
      scratch = AlignUp(scratch, slot_align);
      if (!AddChecked(scratch, AlignUp(op.size, 16), scratch)) {
        out.ResetKeepingCapacity();
        return ClassifyStatus::kLayoutOverflow;
      }
    }
    if (sequential_gp && !((op.kind == ArgKind::kScalarGp || op.kind == ArgKind::kSmallStructGp) && op.reg0 == i &&
                           op.size <= 8 && req_align <= 8)) {
      sequential_gp = false;
    }
  }
  out.scratch_bytes = scratch;
  out.max_scratch_align = max_scratch_align;
  out.sequential_gp_args = sequential_gp;
  out.prepared = true;
  return ClassifyStatus::kOk;
}

ClassifyStatus ClassifyCallbackStatus(TypeKind result,
                                      std::span<const TypeDesc> args,
                                      CallbackSignature& out,
                                      AbiKind abi) {
  return ClassifyCallbackStatus(TypeDesc{.type = result}, args, out, abi);
}

bool ClassifyCallback(TypeDesc result, std::span<const TypeDesc> args, CallbackSignature& out, AbiKind abi) {
  return ClassifyCallbackStatus(result, args, out, abi) == ClassifyStatus::kOk;
}

bool ClassifyCallback(TypeKind result, std::span<const TypeDesc> args, CallbackSignature& out, AbiKind abi) {
  return ClassifyCallbackStatus(TypeDesc{.type = result}, args, out, abi) == ClassifyStatus::kOk;
}

AggregateSummary SummarizeAggregate(TypeDesc desc, AbiKind abi) {
  AggregateSummary out{};
  if (!IsValidAbiKind(abi) || !IsAggregateDesc(desc) || !ValidateDescForFfi(desc, false, abi)) {
    return out;
  }
  out.size = DescSize(desc, abi);
  out.align = DescAlignment(desc, abi);
  out.is_union = (desc.struct_info != nullptr && desc.struct_info->IsUnion());
  out.memory_class = (desc.struct_info != nullptr && HasNestedMemoryClass(*desc.struct_info)) ||
                     (desc.array_info != nullptr && HasNestedMemoryClass(*desc.array_info));
  if (out.size == 0) {
    return out;
  }
  if (abi == AbiKind::kWin64) {
    out.abi_class = (out.size == 1 || out.size == 2 || out.size == 4 || out.size == 8) ? AggregateAbiClass::kSmallGp
                                                                                       : AggregateAbiClass::kMemory;
    return out;
  }
  if (abi == AbiKind::kSysV) {
    const SysvAggregateResult sysv = ClassifySysvAggregate(desc);
    if (sysv.empty) {
      return out;
    }
    if (sysv.in_memory || sysv.x87_pair) {
      out.abi_class = AggregateAbiClass::kMemory;
      return out;
    }
    const auto to_mode = [](SysvClass c) noexcept -> EightbyteMode {
      if (c == SysvClass::kSse) {
        return EightbyteMode::kSse;
      }
      if (c == SysvClass::kInteger) {
        return EightbyteMode::kGp;
      }
      return EightbyteMode::kNone;
    };
    out.eb0 = to_mode(sysv.classes[0]);
    out.eb1 = sysv.num_eightbytes > 1 ? to_mode(sysv.classes[1]) : EightbyteMode::kNone;
    const bool all_gp = (out.eb0 == EightbyteMode::kGp) && (sysv.num_eightbytes == 1 || out.eb1 == EightbyteMode::kGp);
    out.abi_class = all_gp ? AggregateAbiClass::kSmallGp : AggregateAbiClass::kSysvMixed;
    return out;
  }
  const HfaInfo hfa = ClassifyAArch64Hfa(desc);
  if (hfa.valid) {
    out.abi_class = AggregateAbiClass::kAArch64Hfa;
    out.hfa_count = hfa.count;
    out.hfa_elem_size = hfa.elem_size;
    return out;
  }
  out.abi_class = out.size <= 16 ? AggregateAbiClass::kSmallGp : AggregateAbiClass::kMemory;
  return out;
}

}  // namespace aotffi
