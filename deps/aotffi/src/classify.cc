#include "aotffi/classify.h"

#include <algorithm>
#include <bit>
#include <limits>
#include <ranges>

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

bool ValidateStructForFfi(const StructLayout& info, AbiKind abi);

bool ValidateArrayForFfi(const ArrayLayout& array, AbiKind abi) noexcept {
  const size_t align = array.GetAlignment();
  if (array.GetCount() == 0 || array.GetSize() == 0 || array.GetSize() > kMaxFfiByteTotal ||
      !std::has_single_bit(align) || align > kMaxTypeAlignment) {
    return false;
  }
  if (const auto& elem = array.GetElementStruct()) {
    return (array.GetElementType() == TypeKind::kStruct || array.GetElementType() == TypeKind::kUnion) &&
           ValidateStructForFfi(*elem, abi);
  }
  const TypeKind elem_type = array.GetElementType();
  if (!IsValidScalarType(elem_type)) {
    return false;
  }
  return TypeSize(elem_type, array.GetAbi()) == TypeSize(elem_type, abi) &&
         TypeAlignment(elem_type, array.GetAbi()) == TypeAlignment(elem_type, abi);
}

bool ValidateStructForFfi(const StructLayout& info, AbiKind abi) {
  const size_t align = info.GetAlignment();
  if (info.GetSize() == 0 || info.GetSize() > kMaxFfiByteTotal || info.GetFields().empty() ||
      !std::has_single_bit(align) || align > kMaxTypeAlignment) {
    return false;
  }
  const AbiKind layout_abi = info.GetAbi();
  for (const auto& field : info.GetFields()) {
    if (field.size == 0) {
      return false;
    }
    if (field.array_type) {
      if (field.struct_type || field.type != TypeKind::kArray || !ValidateArrayForFfi(*field.array_type, abi)) {
        return false;
      }
      continue;
    }
    if (field.struct_type) {
      if ((field.type != TypeKind::kStruct && field.type != TypeKind::kUnion) ||
          !ValidateStructForFfi(*field.struct_type, abi)) {
        return false;
      }
      continue;
    }
    if (!IsValidScalarType(field.type)) {
      return false;
    }
    if (TypeSize(field.type, layout_abi) != TypeSize(field.type, abi) ||
        TypeAlignment(field.type, layout_abi) != TypeAlignment(field.type, abi)) {
      return false;
    }
  }
  return true;
}

bool ValidateDescForFfi(const TypeDesc& desc, bool allow_void, AbiKind abi) {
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
           ValidateStructForFfi(*desc.struct_info, abi);
  }
  if (desc.array_info != nullptr) {
    return desc.type == TypeKind::kArray && ValidateArrayForFfi(*desc.array_info, abi);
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

bool HasNestedMemoryClass(const StructLayout& info);

bool HasNestedMemoryClass(const ArrayLayout& array) {
  if (const auto& elem = array.GetElementStruct()) {
    return HasNestedMemoryClass(*elem);
  }
  return false;
}

bool HasNestedMemoryClass(const StructLayout& info) {
  if (info.HasMemoryClass()) {
    return true;
  }
  for (const auto& field : info.GetFields()) {
    if (field.struct_type && HasNestedMemoryClass(*field.struct_type)) {
      return true;
    }
    if (field.array_type && HasNestedMemoryClass(*field.array_type)) {
      return true;
    }
  }
  return false;
}

void ClassifySysvLeaf(TypeKind type, size_t offset, size_t size, std::span<SysvClass, 2> classes) noexcept {
  if (size == 0) {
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

void ClassifySysvStructWalk(const StructLayout& info, size_t base, std::span<SysvClass, 2> classes);

void ClassifySysvArrayWalk(const ArrayLayout& array, size_t base, std::span<SysvClass, 2> classes) {
  const size_t count = array.GetCount();
  if (count == 0 || array.GetSize() == 0) {
    return;
  }
  const size_t elem_size = array.GetSize() / count;
  const auto& elem_struct = array.GetElementStruct();
  for (size_t i = 0; i < count; ++i) {
    const size_t offset = base + i * elem_size;
    if (elem_struct) {
      ClassifySysvStructWalk(*elem_struct, offset, classes);
    } else {
      ClassifySysvLeaf(array.GetElementType(), offset, elem_size, classes);
    }
  }
}

void ClassifySysvStructWalk(const StructLayout& info, size_t base, std::span<SysvClass, 2> classes) {
  for (const auto& field : info.GetFields()) {
    const size_t offset = base + field.offset;
    if (field.array_type) {
      ClassifySysvArrayWalk(*field.array_type, offset, classes);
    } else if (field.struct_type) {
      ClassifySysvStructWalk(*field.struct_type, offset, classes);
    } else {
      ClassifySysvLeaf(field.type, offset, field.size, classes);
    }
  }
}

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

  if (desc.struct_info != nullptr) {
    ClassifySysvStructWalk(*desc.struct_info, 0, res.classes);
  } else if (desc.array_info != nullptr) {
    ClassifySysvArrayWalk(*desc.array_info, 0, res.classes);
  } else {
    res.in_memory = true;
    return res;
  }

  const size_t words = (size + 7) / 8;
  res.num_eightbytes = static_cast<uint8_t>(words);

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

bool CheckHfaLeaf(TypeKind type, AbiKind abi, uint8_t& elem_size) noexcept {
  uint8_t candidate = 0;
  if (type == TypeKind::kFloat) {
    candidate = 4;
  } else if (type == TypeKind::kDouble) {
    candidate = 8;
  } else if (type == TypeKind::kLongDouble) {
    candidate = (abi == AbiKind::kLinuxArm64 && TypeSize(TypeKind::kLongDouble, abi) == 16) ? 16 : 8;
  } else {
    return false;
  }
  if (elem_size == 0) {
    elem_size = candidate;
    return true;
  }
  return elem_size == candidate;
}

bool CheckHfaStruct(const StructLayout& info, AbiKind abi, uint8_t& elem_size, size_t& leaf_count);

bool CheckHfaArray(const ArrayLayout& array, AbiKind abi, uint8_t& elem_size, size_t& leaf_count) {
  const size_t count = array.GetCount();
  if (count == 0 || count > 4) {
    return false;
  }
  if (const auto& elem = array.GetElementStruct()) {
    size_t sub_count = 0;
    if (!CheckHfaStruct(*elem, abi, elem_size, sub_count)) {
      return false;
    }
    leaf_count += sub_count * count;
  } else {
    if (!CheckHfaLeaf(array.GetElementType(), abi, elem_size)) {
      return false;
    }
    leaf_count += count;
  }
  return leaf_count <= 4 && array.GetSize() == (leaf_count == 0 ? 0 : count * (array.GetSize() / count));
}

bool CheckHfaStruct(const StructLayout& info, AbiKind abi, uint8_t& elem_size, size_t& leaf_count) {
  if (info.HasMemoryClass() || info.GetSize() == 0 || info.GetSize() > 64 || info.GetFields().empty()) {
    return false;
  }
  if (info.IsUnion()) {
    size_t max_branch_count = 0;
    for (const auto& field : info.GetFields()) {
      size_t branch_count = 0;
      if (field.array_type) {
        if (!CheckHfaArray(*field.array_type, abi, elem_size, branch_count)) {
          return false;
        }
      } else if (field.struct_type) {
        if (!CheckHfaStruct(*field.struct_type, abi, elem_size, branch_count)) {
          return false;
        }
      } else {
        if (!CheckHfaLeaf(field.type, abi, elem_size)) {
          return false;
        }
        branch_count = 1;
      }
      if (branch_count == 0 || field.size != branch_count * elem_size) {
        return false;
      }
      max_branch_count = std::max(max_branch_count, branch_count);
    }
    // AAPCS64: a union is an HFA only when its size equals its largest HFA member without tail padding.
    if (elem_size == 0 || max_branch_count < 1 || max_branch_count > 4 ||
        info.GetSize() != max_branch_count * elem_size) {
      return false;
    }
    leaf_count += max_branch_count;
    return leaf_count <= 4;
  }

  const size_t start_leaves = leaf_count;
  for (const auto& field : info.GetFields()) {
    if (field.array_type) {
      if (!CheckHfaArray(*field.array_type, abi, elem_size, leaf_count)) {
        return false;
      }
    } else if (field.struct_type) {
      if (!CheckHfaStruct(*field.struct_type, abi, elem_size, leaf_count)) {
        return false;
      }
    } else {
      if (!CheckHfaLeaf(field.type, abi, elem_size)) {
        return false;
      }
      leaf_count += 1;
    }
    if (leaf_count > 4) {
      return false;
    }
  }
  const size_t struct_leaves = leaf_count - start_leaves;
  return struct_leaves >= 1 && struct_leaves <= 4 && elem_size != 0 && info.GetSize() == struct_leaves * elem_size;
}

HfaInfo ClassifyAArch64Hfa(const TypeDesc& desc, AbiKind abi) {
  uint8_t elem_size = 0;
  size_t count = 0;
  bool ok = false;
  if (desc.struct_info != nullptr) {
    ok = CheckHfaStruct(*desc.struct_info, abi, elem_size, count);
  } else if (desc.array_info != nullptr) {
    ok = CheckHfaArray(*desc.array_info, abi, elem_size, count);
    if (ok && (count < 1 || count > 4 || desc.array_info->GetSize() != count * elem_size)) {
      ok = false;
    }
  }
  if (!ok || count < 1 || count > 4 || elem_size == 0) {
    return {};
  }
  return HfaInfo{.valid = true, .count = static_cast<uint8_t>(count), .elem_size = elem_size};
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

bool ClassifyReturn(const TypeDesc& result, AbiKind abi, ReturnPlacement& out, size_t& ngrn, uint32_t& flags) noexcept {
  out = {};
  if (result.type == TypeKind::kVoid && !IsAggregateDesc(result)) {
    out.kind = ReturnKind::kVoid;
    return true;
  }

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
  const HfaInfo hfa = ClassifyAArch64Hfa(result, abi);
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
    const HfaInfo hfa = win_arm64_var ? HfaInfo{} : ClassifyAArch64Hfa(desc, abi);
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
          // AAPCS64 Stage C.5: NSAA for HFA/HVA is rounded up to 8, or 16 if align >= 16 (never > 16).
          slot_align = std::clamp<size_t>(align, 8, 16);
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

bool ClassifyCall(TypeDesc result,
                  std::span<const TypeDesc> args,
                  size_t named_args,
                  bool is_variadic,
                  CallSignature& out,
                  AbiKind abi) {
  out = {};
  if (!IsValidAbiKind(abi) || args.size() > kMaxFfiArgCount || !ValidateDescForFfi(result, true, abi)) {
    return false;
  }
  if (is_variadic ? (named_args > args.size()) : (named_args != args.size())) {
    return false;
  }
  out.abi = abi;
  size_t total_arg_bytes = 0;
  for (const TypeDesc& arg : args) {
    if (!ValidateDescForFfi(arg, false, abi)) {
      return false;
    }
    if (!AddChecked(total_arg_bytes, AlignUp(DescSize(arg, abi), 16), total_arg_bytes) ||
        total_arg_bytes > kMaxFfiByteTotal) {
      return false;
    }
  }
  size_t initial_ngrn = 0;
  if (!ClassifyReturn(result, abi, out.ret, initial_ngrn, out.frame_flags)) {
    return false;
  }
  if (!ClassifyArguments(args, named_args, is_variadic, abi, initial_ngrn, out.args, out.stack_size, out.stack_align,
                         out.indirect_copy_bytes, out.max_indirect_align, out.frame_flags, out.sse_count)) {
    return false;
  }

  if (abi == kHostAbi && std::endian::native == std::endian::little && args.size() <= kMaxDirectFrameArgs &&
      result.struct_info == nullptr && result.array_info == nullptr && result.type != TypeKind::kLongDouble &&
      (out.ret.kind == ReturnKind::kVoid || out.ret.kind == ReturnKind::kScalarInt ||
       out.ret.kind == ReturnKind::kScalarFp32 || out.ret.kind == ReturnKind::kScalarFp64) &&
      out.stack_size <= kDirectFrameStackBytes - 16 && out.stack_align <= 16 && out.indirect_copy_bytes == 0) {
    bool ok = true;
    uint8_t fp_mask = 0;
    for (size_t i = 0; i < args.size(); ++i) {
      if (args[i].struct_info != nullptr || args[i].array_info != nullptr || !IsSimpleArgumentType(args[i].type)) {
        ok = false;
        break;
      }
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
      out.direct.narrow_int_ret =
        (out.ret.kind == ReturnKind::kScalarInt && ReturnStorageSize(out.ret.scalar_type, abi) > out.ret.size);
      out.direct.enabled = true;
    }
  }

  out.prepared = true;
  return true;
}

bool ClassifyCallback(TypeKind result, std::span<const TypeDesc> args, CallbackSignature& out, AbiKind abi) {
  out = {};
  if (!IsValidAbiKind(abi) || args.size() > kMaxFfiArgCount || !ValidateDescForFfi({.type = result}, true, abi)) {
    return false;
  }
  out.abi = abi;
  size_t total_arg_bytes = 0;
  for (const TypeDesc& arg : args) {
    if (!ValidateDescForFfi(arg, false, abi)) {
      return false;
    }
    if (!AddChecked(total_arg_bytes, AlignUp(DescSize(arg, abi), 16), total_arg_bytes) ||
        total_arg_bytes > kMaxFfiByteTotal) {
      return false;
    }
  }
  out.return_type = result;
  if (result == TypeKind::kVoid) {
    out.return_kind = CbReturnKind::kVoid;
  } else if (result == TypeKind::kFloat) {
    out.return_kind = CbReturnKind::kFp32;
  } else if (result == TypeKind::kLongDouble && TypeSize(TypeKind::kLongDouble, abi) == 16) {
    out.return_kind = (abi == AbiKind::kSysV) ? CbReturnKind::kX87 : CbReturnKind::kFp128;
  } else if (IsFloatingScalar(result)) {
    out.return_kind = CbReturnKind::kFp64;
  } else {
    out.return_kind = CbReturnKind::kGp64;
  }

  size_t unused_stack = 0;
  size_t unused_stack_align = 16;
  size_t unused_indirect = 0;
  size_t unused_indirect_align = 16;
  uint32_t unused_flags = 0;
  uint32_t unused_sse = 0;
  if (!ClassifyArguments(args, args.size(), false, abi, 0, out.args, unused_stack, unused_stack_align, unused_indirect,
                         unused_indirect_align, unused_flags, unused_sse)) {
    return false;
  }

  size_t scratch = 0;
  size_t max_scratch_align = 16;
  bool sequential_gp = out.args.size() <= 8;
  for (size_t i = 0; i < out.args.size(); ++i) {
    const ArgPlacement& op = out.args[i];
    const size_t req_align = std::bit_ceil(std::max<size_t>(op.align, 1));
    const bool needs_scratch =
      op.kind == ArgKind::kSysvMixedReg || op.kind == ArgKind::kHfaReg ||
      (op.kind == ArgKind::kSmallStructGp && (req_align > 16 || (req_align == 16 && (op.reg0 & 1u) != 0))) ||
      (op.kind == ArgKind::kStackBytes && req_align > 8);
    if (needs_scratch) {
      const size_t slot_align = std::max<size_t>(req_align, 16);
      max_scratch_align = std::max(max_scratch_align, slot_align);
      scratch = AlignUp(scratch, slot_align);
      if (!AddChecked(scratch, AlignUp(op.size, 16), scratch)) {
        return false;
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
  return true;
}

}  // namespace aotffi
