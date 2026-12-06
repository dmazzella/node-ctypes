#pragma once

#include <format>
#include <string>
#include <string_view>

#include "aotffi/classify.h"

namespace aotffi {

[[nodiscard]] constexpr std::string_view AbiKindName(AbiKind abi) noexcept {
  switch (abi) {
    case AbiKind::kWin64:
      return "kWin64";
    case AbiKind::kSysV:
      return "kSysV";
    case AbiKind::kLinuxArm64:
      return "kLinuxArm64";
    case AbiKind::kAppleArm64:
      return "kAppleArm64";
    case AbiKind::kWinArm64:
      return "kWinArm64";
  }
  return "unknown";
}

[[nodiscard]] constexpr std::string_view TypeKindName(TypeKind kind) noexcept {
  switch (kind) {
    case TypeKind::kVoid:
      return "void";
    case TypeKind::kInt8:
      return "i8";
    case TypeKind::kUint8:
      return "u8";
    case TypeKind::kInt16:
      return "i16";
    case TypeKind::kUint16:
      return "u16";
    case TypeKind::kInt32:
      return "i32";
    case TypeKind::kUint32:
      return "u32";
    case TypeKind::kInt64:
      return "i64";
    case TypeKind::kUint64:
      return "u64";
    case TypeKind::kFloat:
      return "f32";
    case TypeKind::kDouble:
      return "f64";
    case TypeKind::kPointer:
      return "ptr";
    case TypeKind::kString:
      return "cstr";
    case TypeKind::kWString:
      return "wcstr";
    case TypeKind::kWChar:
      return "wchar";
    case TypeKind::kBool:
      return "bool";
    case TypeKind::kSizeT:
      return "size_t";
    case TypeKind::kSSizeT:
      return "ssize_t";
    case TypeKind::kLong:
      return "long";
    case TypeKind::kULong:
      return "ulong";
    case TypeKind::kStruct:
      return "struct";
    case TypeKind::kUnion:
      return "union";
    case TypeKind::kArray:
      return "array";
    case TypeKind::kChar:
      return "char";
    case TypeKind::kLongDouble:
      return "long_double";
    case TypeKind::kCount:
      return "invalid";
  }
  return "unknown";
}

[[nodiscard]] inline std::string FormatArgPlacement(const ArgPlacement& op) {
  switch (op.kind) {
    case ArgKind::kIgnore:
      return "ignore";
    case ArgKind::kScalarGp:
      return std::format("gp[{}]({})", op.reg0, TypeKindName(op.scalar_type));
    case ArgKind::kScalarFp:
      return op.dual_win64_gp ? std::format("fp[{}]+gp[{}]({}B)", op.reg0, op.reg0, op.size)
                              : std::format("fp[{}]({}B)", op.reg0, op.size);
    case ArgKind::kStackScalarExt:
      return std::format("stack+{}({})", op.stack_offset, TypeKindName(op.scalar_type));
    case ArgKind::kStackBytes:
      return std::format("stack+{}({}B,a={})", op.stack_offset, op.size, op.align);
    case ArgKind::kIndirectReg:
      return std::format("*gp[{}]({}B,a={})", op.reg0, op.size, op.align);
    case ArgKind::kIndirectStack:
      return std::format("*stack+{}({}B,a={})", op.stack_offset, op.size, op.align);
    case ArgKind::kSmallStructGp:
      return op.size > 8 ? std::format("gp[{}..{}]({}B)", op.reg0, op.reg0 + 1, op.size)
                         : std::format("gp[{}]({}B)", op.reg0, op.size);
    case ArgKind::kSysvMixedReg:
      return std::format("sysv_mixed({}B,r0={},r1={})", op.size, op.reg0, op.reg1);
    case ArgKind::kHfaReg:
      return std::format("{}[{}..{}]({}x{}B)", op.hfa_in_gp ? "gp" : "fp", op.reg0, op.reg0 + op.hfa_count - 1,
                         op.hfa_count, op.hfa_elem_size);
    case ArgKind::kSplitGpStack:
      return std::format("gp[{}]+stack+{}({}B)", op.reg0, op.stack_offset, op.size);
  }
  return "unknown";
}

[[nodiscard]] inline std::string FormatReturnPlacement(const ReturnPlacement& ret) {
  switch (ret.kind) {
    case ReturnKind::kVoid:
      return "void";
    case ReturnKind::kScalarInt:
      return std::format("gp[0]({})", TypeKindName(ret.scalar_type));
    case ReturnKind::kScalarFp32:
      return "fp[0](f32)";
    case ReturnKind::kScalarFp64:
      return "fp[0](f64)";
    case ReturnKind::kScalarFp128:
      return "fp[0](f128)";
    case ReturnKind::kSysvX87:
      return "st0(x87)";
    case ReturnKind::kSmallStructGp:
      return ret.size > 8 ? std::format("gp[0..1]({}B)", ret.size) : std::format("gp[0]({}B)", ret.size);
    case ReturnKind::kSysvMixed:
      return std::format("sysv_mixed({}B)", ret.size);
    case ReturnKind::kAArch64Hfa:
      return std::format("fp[0..{}]({}x{}B)", ret.hfa_count - 1, ret.hfa_count, ret.hfa_elem_size);
    case ReturnKind::kSretGp0:
      return std::format("sret:gp[0]({}B,a={})", ret.size, ret.Alignment());
    case ReturnKind::kSretX8:
      return std::format("sret:x8({}B,a={})", ret.size, ret.Alignment());
  }
  return "unknown";
}

[[nodiscard]] inline std::string FormatSignature(const CallSignature& sig) {
  if (!sig.prepared) {
    return "[unprepared CallSignature]";
  }
  std::string out = std::format("[{}] ret={} (", AbiKindName(sig.abi), FormatReturnPlacement(sig.ret));
  for (size_t i = 0; i < sig.args.size(); ++i) {
    if (i > 0) {
      out += ", ";
    }
    out += FormatArgPlacement(sig.args[i]);
  }
  out += std::format(") stack={}B direct={}", sig.stack_size, sig.CanDirectFrame() ? "yes" : "no");
  return out;
}

[[nodiscard]] inline std::string FormatSignature(const CallbackSignature& sig) {
  if (!sig.prepared) {
    return "[unprepared CallbackSignature]";
  }
  std::string out = std::format("[{}] cb_ret={} (", AbiKindName(sig.abi), FormatReturnPlacement(sig.ret));
  for (size_t i = 0; i < sig.args.size(); ++i) {
    if (i > 0) {
      out += ", ";
    }
    out += FormatArgPlacement(sig.args[i]);
  }
  out += std::format(") scratch={}B", sig.scratch_bytes);
  return out;
}

}  // namespace aotffi
