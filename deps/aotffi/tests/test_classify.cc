#include <array>
#include <bit>
#include <cstring>
#include <memory>
#include <string>

#include "aotffi/aotffi.h"
#include "aotffi/format.h"
#include "test_runner.h"

namespace {

using namespace aotffi;

void TestWin64Rules() {
  // 1. Float/double arguments in slots 0..3 set dual_win64_gp; 5th spills to stack offset 0.
  TypeDesc args[5] = {
    {.type = TypeKind::kInt32},   {.type = TypeKind::kDouble}, {.type = TypeKind::kFloat},
    {.type = TypeKind::kPointer}, {.type = TypeKind::kInt64},
  };
  CallSignature sig;
  AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kInt64}, args, 5, false, sig, AbiKind::kWin64));
  AOTFFI_CHECK(sig.args[0].kind == ArgKind::kScalarGp && sig.args[0].reg0 == 0);
  AOTFFI_CHECK(sig.args[1].kind == ArgKind::kScalarFp && sig.args[1].reg0 == 1 && sig.args[1].dual_win64_gp == 1);
  AOTFFI_CHECK(sig.args[2].kind == ArgKind::kScalarFp && sig.args[2].reg0 == 2 && sig.args[2].dual_win64_gp == 1);
  AOTFFI_CHECK(sig.args[3].kind == ArgKind::kScalarGp && sig.args[3].reg0 == 3);
  AOTFFI_CHECK(sig.args[4].kind == ArgKind::kStackScalarExt && sig.args[4].stack_offset == 0);
  AOTFFI_CHECK(sig.stack_size == 16);

  // 2. 8B struct in GP vs 5B struct passed indirectly; > 8B return reserves RCX (ngrn = 1).
  auto s8 = std::make_shared<StructLayout>();
  s8->AddField(TypeKind::kInt32);
  s8->AddField(TypeKind::kInt32);
  s8->Finalize();

  auto arr5 = std::make_shared<ArrayLayout>(TypeKind::kUint8, 5);
  auto s5 = std::make_shared<StructLayout>();
  s5->AddArrayField(arr5);
  s5->Finalize();

  TypeDesc agg_args[2] = {
    {.type = TypeKind::kStruct, .struct_info = s8.get()},
    {.type = TypeKind::kStruct, .struct_info = s5.get()},
  };
  CallSignature agg_sig;
  AOTFFI_CHECK(
    ClassifyCall({.type = TypeKind::kStruct, .struct_info = s5.get()}, agg_args, 2, false, agg_sig, AbiKind::kWin64));
  AOTFFI_CHECK(agg_sig.ret.kind == ReturnKind::kSretGp0);
  AOTFFI_CHECK(agg_sig.args[0].kind == ArgKind::kSmallStructGp && agg_sig.args[0].reg0 == 1);
  AOTFFI_CHECK(agg_sig.args[1].kind == ArgKind::kIndirectReg && agg_sig.args[1].reg0 == 2);
}

void TestSysvNoClassAndAlignment() {
  auto x87_int = std::make_shared<StructLayout>(true, AbiKind::kSysV);
  x87_int->AddField(TypeKind::kLongDouble);
  x87_int->AddField(TypeKind::kInt32);
  StructLayout envelope(true, AbiKind::kSysV);
  envelope.AddArrayField(std::make_shared<ArrayLayout>(TypeKind::kUint64, 2));
  envelope.AddField(TypeKind::kUnion, x87_int);
  CallSignature inner_sig, outer_sig;
  AOTFFI_CHECK(
    ClassifyCall({.type = TypeKind::kUnion, .struct_info = x87_int.get()}, {}, 0, false, inner_sig, AbiKind::kSysV));
  AOTFFI_CHECK(
    ClassifyCall({.type = TypeKind::kUnion, .struct_info = &envelope}, {}, 0, false, outer_sig, AbiKind::kSysV));
#ifdef __APPLE__
  AOTFFI_CHECK(inner_sig.ret.kind == ReturnKind::kSysvMixed && inner_sig.ret.eb0 == EightbyteMode::kGp &&
               inner_sig.ret.eb1 == EightbyteMode::kSse);
  AOTFFI_CHECK(outer_sig.ret.kind == ReturnKind::kSysvMixed && outer_sig.ret.eb1 == EightbyteMode::kGp);
#else
  AOTFFI_CHECK(inner_sig.ret.kind == ReturnKind::kSretGp0 && outer_sig.ret.kind == ReturnKind::kSretGp0);
#endif

  // 1. (SSE, NO_CLASS) after int32_t tag: must not consume or clobber gp[0]!
  auto s_d16 = std::make_shared<StructLayout>();
  s_d16->SetMinimumAlignment(16);
  s_d16->AddField(TypeKind::kDouble);
  s_d16->Finalize();
  AOTFFI_CHECK(s_d16->GetSize() == 16 && s_d16->GetAlignment() == 16);

  TypeDesc args_d16[2] = {
    {.type = TypeKind::kInt32},
    {.type = TypeKind::kStruct, .struct_info = s_d16.get()},
  };
  CallSignature sig_d16;
  AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kDouble}, args_d16, 2, false, sig_d16, AbiKind::kSysV));
  AOTFFI_CHECK(sig_d16.args[0].kind == ArgKind::kScalarGp && sig_d16.args[0].reg0 == 0);
  AOTFFI_CHECK(sig_d16.args[1].kind == ArgKind::kSysvMixedReg);
  AOTFFI_CHECK(sig_d16.args[1].eb0 == EightbyteMode::kSse && sig_d16.args[1].reg0 == 0);
  AOTFFI_CHECK(sig_d16.args[1].eb1 == EightbyteMode::kNone);

  CallFrame frame{};
  int32_t tag = 37;
  alignas(16) uint8_t sbuf[16] = {};
  const double dval = 2.5;
  const uint64_t pad_garbage = 0xDEADBEEFCAFEBABEULL;
  std::memcpy(sbuf, &dval, 8);
  std::memcpy(sbuf + 8, &pad_garbage, 8);
  void* ptrs[2] = {&tag, sbuf};
  alignas(16) uint8_t scratch[64] = {};
  PopulateCallFrame(sig_d16, frame, ptrs, scratch, scratch, 0);
  AOTFFI_CHECK(frame.gp[0] == 37);
  AOTFFI_CHECK(LoadAs<double>(frame.fp[0]) == 2.5);

  // 2. (INTEGER, NO_CLASS) argument + return: bytes 8..15 zeroed on return, gp[0] preserved on call.
  auto s_i16 = std::make_shared<StructLayout>();
  s_i16->SetMinimumAlignment(16);
  s_i16->AddField(TypeKind::kInt32);
  s_i16->Finalize();
  TypeDesc args_i16[2] = {
    {.type = TypeKind::kInt32},
    {.type = TypeKind::kStruct, .struct_info = s_i16.get()},
  };
  CallSignature sig_i16;
  AOTFFI_CHECK(
    ClassifyCall({.type = TypeKind::kStruct, .struct_info = s_i16.get()}, args_i16, 2, false, sig_i16, AbiKind::kSysV));
  AOTFFI_CHECK(sig_i16.ret.kind == ReturnKind::kSysvMixed);
  AOTFFI_CHECK(sig_i16.ret.eb0 == EightbyteMode::kGp && sig_i16.ret.eb1 == EightbyteMode::kNone);
  AOTFFI_CHECK(sig_i16.args[1].eb0 == EightbyteMode::kGp && sig_i16.args[1].reg0 == 1);
  AOTFFI_CHECK(sig_i16.args[1].eb1 == EightbyteMode::kNone);

  frame.ret_gp[0] = 777;
  frame.ret_gp[1] = 0xBAD0BAD0BAD0BAD0ULL;
  uint8_t out_ret[16];
  std::memset(out_ret, 0xFF, sizeof(out_ret));
  ExtractReturnValue(sig_i16.ret, frame, out_ret);
  AOTFFI_CHECK(LoadAs<int32_t>(out_ret) == 777);
  AOTFFI_CHECK(LoadAs<uint64_t>(out_ret + 8) == 0);

  // 3. Spill rollback: a 16B (INTEGER, INTEGER) struct when 5 GP regs are used spills WITHOUT consuming r9 (gp[5]).
  auto s_2gp = std::make_shared<StructLayout>();
  s_2gp->AddField(TypeKind::kInt64);
  s_2gp->AddField(TypeKind::kInt64);
  s_2gp->Finalize();
  TypeDesc spill_args[7] = {
    {.type = TypeKind::kInt64}, {.type = TypeKind::kInt64}, {.type = TypeKind::kInt64},
    {.type = TypeKind::kInt64}, {.type = TypeKind::kInt64}, {.type = TypeKind::kStruct, .struct_info = s_2gp.get()},
    {.type = TypeKind::kInt64},
  };
  CallSignature sig_spill;
  AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kVoid}, spill_args, 7, false, sig_spill, AbiKind::kSysV));
  AOTFFI_CHECK(sig_spill.args[5].kind == ArgKind::kStackBytes && sig_spill.args[5].stack_offset == 0);
  AOTFFI_CHECK(sig_spill.args[6].kind == ArgKind::kScalarGp && sig_spill.args[6].reg0 == 5);

  // 4. Over-aligned 32B struct on SysV stack sets stack_align = 32 and aligns offset to 32 after odd stack slot.
  auto s_ov32 = std::make_shared<StructLayout>();
  s_ov32->SetMinimumAlignment(32);
  for (int i = 0; i < 4; ++i) {
    s_ov32->AddField(TypeKind::kInt64);
  }
  s_ov32->Finalize();
  TypeDesc ov_args[8];
  for (int i = 0; i < 6; ++i) {
    ov_args[i] = {.type = TypeKind::kInt64};
  }
  ov_args[6] = {.type = TypeKind::kInt8};
  ov_args[7] = {.type = TypeKind::kStruct, .struct_info = s_ov32.get()};
  CallSignature sig_ov32;
  AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kInt64}, ov_args, 8, false, sig_ov32, AbiKind::kSysV));
  AOTFFI_CHECK(sig_ov32.stack_align == 32);
  AOTFFI_CHECK(sig_ov32.args[6].stack_offset == 0);
  AOTFFI_CHECK(sig_ov32.args[7].kind == ArgKind::kStackBytes && sig_ov32.args[7].stack_offset == 32);
}

void TestArm64Variants() {
  // 1. 16B-aligned single-double union has 8B tail padding -> NOT HFA on any ARM64 ABI!
  auto u_d16 = std::make_shared<StructLayout>(true);
  u_d16->SetMinimumAlignment(16);
  u_d16->AddField(TypeKind::kDouble);
  u_d16->AddField(TypeKind::kDouble);
  u_d16->Finalize();
  AOTFFI_CHECK(u_d16->GetSize() == 16 && u_d16->GetAlignment() == 16);

  for (AbiKind abi : {AbiKind::kLinuxArm64, AbiKind::kAppleArm64, AbiKind::kWinArm64}) {
    TypeDesc u_desc{.type = TypeKind::kUnion, .struct_info = u_d16.get()};
    TypeDesc args[2] = {{.type = TypeKind::kInt32}, u_desc};
    CallSignature sig;
    AOTFFI_CHECK(ClassifyCall(u_desc, args, 2, false, sig, abi));
    AOTFFI_CHECK(sig.ret.kind == ReturnKind::kSmallStructGp);
    AOTFFI_CHECK(sig.args[1].kind == ArgKind::kSmallStructGp);
    // WinArm64 aligns 16B-aligned composite to even register x2; Linux/Apple ARM64 use natural_align (8) -> x1.
    const uint8_t expected_reg = (abi == AbiKind::kWinArm64) ? 2 : 1;
    AOTFFI_CHECK(sig.args[1].reg0 == expected_reg);

    StructLayout wrapper;
    wrapper.AddField(TypeKind::kUnion, u_d16);
    wrapper.Finalize();
    for (const auto* layout : {u_d16.get(), &wrapper}) {
      const TypeDesc agg{.type = layout->IsUnion() ? TypeKind::kUnion : TypeKind::kStruct, .struct_info = layout};
      const TypeDesc registered[] = {{.type = TypeKind::kInt32}, agg};
      AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kVoid}, registered, 2, false, sig, abi));
      const bool even = abi == AbiKind::kWinArm64 || (abi == AbiKind::kLinuxArm64 && layout == &wrapper);
      AOTFFI_CHECK(sig.args[1].reg0 == (even ? 2 : 1));
      std::array<TypeDesc, 11> spilled;
      spilled.fill({.type = TypeKind::kInt64});
      spilled[8] = {.type = TypeKind::kInt32};
      spilled[9] = agg;
      AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kVoid}, spilled, spilled.size(), false, sig, abi));
      const size_t offset = abi == AbiKind::kLinuxArm64 && layout == u_d16.get() ? 8 : 16;
      AOTFFI_CHECK(sig.args[9].stack_offset == offset && sig.args[10].stack_offset == offset + 16);
    }
  }

  // 2. Apple ARM64 packs fixed narrow stack arguments and spilled float HFAs tightly, but 8B-aligns variadic tail.
  auto arr_f4 = std::make_shared<ArrayLayout>(TypeKind::kFloat, 4);
  auto s_hfa = std::make_shared<StructLayout>();
  s_hfa->SetMinimumAlignment(16);
  s_hfa->AddArrayField(arr_f4);
  s_hfa->Finalize();

  std::array<TypeDesc, 11> apple_args;
  for (int i = 0; i < 8; ++i) {
    apple_args[i] = {.type = TypeKind::kDouble};
  }
  apple_args[8] = {.type = TypeKind::kFloat};
  apple_args[9] = {.type = TypeKind::kStruct, .struct_info = s_hfa.get()};
  apple_args[10] = {.type = TypeKind::kInt8};

  CallSignature sig_apple_fixed;
  AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kVoid}, apple_args, 11, false, sig_apple_fixed, AbiKind::kAppleArm64));
  AOTFFI_CHECK(sig_apple_fixed.args[8].stack_offset == 0);
  AOTFFI_CHECK(sig_apple_fixed.args[9].stack_offset == 4);

  CallSignature sig_apple_var;
  auto promoted = apple_args;
  promoted[8] = {TypeKind::kDouble};
  promoted[10] = {TypeKind::kInt32};
  AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kVoid}, promoted, 8, true, sig_apple_var, AbiKind::kAppleArm64));
  AOTFFI_CHECK(sig_apple_var.args[8].stack_offset == 0);
  AOTFFI_CHECK(sig_apple_var.args[9].stack_offset == 8);
  AOTFFI_CHECK(sig_apple_var.args[10].stack_offset == 24);

  // Linux ARM64 (AAPCS64 Stage B.6 + C.5): spilled HFA uses natural alignment of members, not outer _align_.
  apple_args[10] = {.type = TypeKind::kDouble};
  CallSignature sig_linux_outer_hfa;
  AOTFFI_CHECK(
    ClassifyCall({.type = TypeKind::kVoid}, apple_args, 11, false, sig_linux_outer_hfa, AbiKind::kLinuxArm64));
  AOTFFI_CHECK(sig_linux_outer_hfa.args[8].stack_offset == 0);
  AOTFFI_CHECK(sig_linux_outer_hfa.args[9].stack_offset == 8);
  AOTFFI_CHECK(sig_linux_outer_hfa.args[10].stack_offset == 24);

  StructLayout s_hfa_member;
  s_hfa_member.AddField(TypeKind::kStruct, s_hfa);
  s_hfa_member.Finalize();
  apple_args[9] = {.type = TypeKind::kStruct, .struct_info = &s_hfa_member};
  CallSignature sig_linux_member_hfa;
  AOTFFI_CHECK(
    ClassifyCall({.type = TypeKind::kVoid}, apple_args, 11, false, sig_linux_member_hfa, AbiKind::kLinuxArm64));
  AOTFFI_CHECK(sig_linux_member_hfa.args[9].stack_offset == 16);
  AOTFFI_CHECK(sig_linux_member_hfa.args[10].stack_offset == 32);

  // Windows ARM64 keeps max(elem_size, 8) == 8 for float4 HFA regardless of outer/member 16B alignment.
  CallSignature sig_win_member_hfa;
  AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kVoid}, apple_args, 11, false, sig_win_member_hfa, AbiKind::kWinArm64));
  AOTFFI_CHECK(sig_win_member_hfa.args[9].stack_offset == 8);

  // 3. Windows ARM64 variadic disables SIMD and HFA treatment:
  //    - scalar double -> 1 GP register
  //    - 2x float HFA (8B) -> 1 GP register (kSmallStructGp), next int in x2
  //    - 3x double HFA (24B > 16B) -> 1 indirect pointer in GP register (kIndirectReg), next int in x2
  TypeDesc win_var_args[2] = {
    {.type = TypeKind::kInt32},
    {.type = TypeKind::kDouble},
  };
  CallSignature sig_win_var;
  AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kDouble}, win_var_args, 1, true, sig_win_var, AbiKind::kWinArm64));
  AOTFFI_CHECK(sig_win_var.args[1].kind == ArgKind::kHfaReg && sig_win_var.args[1].hfa_in_gp == 1);
  AOTFFI_CHECK(sig_win_var.args[1].reg0 == 1);

  StructLayout hfa_f2;
  hfa_f2.AddField(TypeKind::kFloat);
  hfa_f2.AddField(TypeKind::kFloat);
  hfa_f2.Finalize();
  TypeDesc win_var_f2[3] = {
    {.type = TypeKind::kInt32},
    {.type = TypeKind::kStruct, .struct_info = &hfa_f2},
    {.type = TypeKind::kInt32},
  };
  CallSignature sig_win_var_f2;
  AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kDouble}, win_var_f2, 1, true, sig_win_var_f2, AbiKind::kWinArm64));
  AOTFFI_CHECK(sig_win_var_f2.args[1].kind == ArgKind::kSmallStructGp && sig_win_var_f2.args[1].reg0 == 1);
  AOTFFI_CHECK(sig_win_var_f2.args[2].kind == ArgKind::kScalarGp && sig_win_var_f2.args[2].reg0 == 2);

  StructLayout hfa_d3;
  hfa_d3.AddField(TypeKind::kDouble);
  hfa_d3.AddField(TypeKind::kDouble);
  hfa_d3.AddField(TypeKind::kDouble);
  hfa_d3.Finalize();
  TypeDesc win_var_d3[3] = {
    {.type = TypeKind::kInt32},
    {.type = TypeKind::kStruct, .struct_info = &hfa_d3},
    {.type = TypeKind::kInt32},
  };
  CallSignature sig_win_var_d3;
  AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kDouble}, win_var_d3, 1, true, sig_win_var_d3, AbiKind::kWinArm64));
  AOTFFI_CHECK(sig_win_var_d3.args[1].kind == ArgKind::kIndirectReg && sig_win_var_d3.args[1].reg0 == 1);
  AOTFFI_CHECK(sig_win_var_d3.args[2].kind == ArgKind::kScalarGp && sig_win_var_d3.args[2].reg0 == 2);

  // Solo le vere variadiche Windows dividono un composito tra x7 e lo stack.
  StructLayout odd;
  odd.AddArrayField(std::make_shared<ArrayLayout>(TypeKind::kUint8, 9));
  const TypeDesc bytes9{.type = TypeKind::kStruct, .struct_info = &odd};
  std::array<TypeDesc, 9> boundary;
  boundary.fill({.type = TypeKind::kInt32});
  boundary[7] = bytes9;
  CallSignature at_boundary;
  for (size_t named : {7u, 8u}) {
    AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kVoid}, boundary, named, true, at_boundary, AbiKind::kWinArm64));
    AOTFFI_CHECK(at_boundary.args[7].kind == ArgKind::kSplitGpStack && at_boundary.args[7].reg0 == 7);
    AOTFFI_CHECK(at_boundary.args[7].stack_offset == 0 && at_boundary.args[8].stack_offset == 8);
  }
  AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kVoid}, boundary, 9, false, at_boundary, AbiKind::kWinArm64));
  AOTFFI_CHECK(at_boundary.args[7].kind == ArgKind::kStackBytes && at_boundary.args[8].stack_offset == 16);
  odd.SetMinimumAlignment(16);
  AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kVoid}, boundary, 7, true, at_boundary, AbiKind::kWinArm64));
  AOTFFI_CHECK(at_boundary.args[7].kind == ArgKind::kStackBytes && at_boundary.args[8].stack_offset == 16);

  // 4. > 16B non-HFA return uses sret in X8 without consuming X0.
  auto arr33 = std::make_shared<ArrayLayout>(TypeKind::kUint8, 33);
  auto s33 = std::make_shared<StructLayout>();
  s33->AddArrayField(arr33);
  s33->Finalize();
  TypeDesc x0_arg[1] = {{.type = TypeKind::kInt64}};
  CallSignature sig_x8;
  AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kStruct, .struct_info = s33.get()}, x0_arg, 1, false, sig_x8,
                            AbiKind::kLinuxArm64));
  AOTFFI_CHECK(sig_x8.ret.kind == ReturnKind::kSretX8);
  AOTFFI_CHECK(sig_x8.args[0].kind == ArgKind::kScalarGp && sig_x8.args[0].reg0 == 0);
}

void TestCrossAbiDataModelAndLayoutFreeze() {
  static_assert(!std::is_copy_assignable_v<StructLayout>);
  static_assert(!std::is_move_assignable_v<StructLayout>);
  static_assert(!std::is_move_constructible_v<StructLayout>);
  static_assert(!std::is_copy_assignable_v<ArrayLayout>);
  static_assert(!std::is_move_assignable_v<ArrayLayout>);
  static_assert(!std::is_move_constructible_v<ArrayLayout>);

  // 1. Target data model independence (LLP64 Windows vs LP64 SysV/Linux/Apple)
  CallSignature sig;
  AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kLong}, {}, 0, false, sig, AbiKind::kWin64) && sig.ret.size == 4);
  AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kWChar}, {}, 0, false, sig, AbiKind::kWin64) && sig.ret.size == 2);
  AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kLongDouble}, {}, 0, false, sig, AbiKind::kWin64) && sig.ret.size == 8);

  AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kLong}, {}, 0, false, sig, AbiKind::kSysV) && sig.ret.size == 8);
  AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kWChar}, {}, 0, false, sig, AbiKind::kSysV) && sig.ret.size == 4);
  AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kLongDouble}, {}, 0, false, sig, AbiKind::kSysV) && sig.ret.size == 16 &&
               sig.ret.kind == ReturnKind::kSysvX87);

  AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kLongDouble}, {}, 0, false, sig, AbiKind::kLinuxArm64) &&
               sig.ret.size == 16 && sig.ret.kind == ReturnKind::kScalarFp128);
  AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kLongDouble}, {}, 0, false, sig, AbiKind::kAppleArm64) &&
               sig.ret.size == 8 && sig.ret.kind == ReturnKind::kScalarFp64);

  // StructLayout built with target AbiKind uses target sizes/alignments and rejects mismatched ABI classification
  StructLayout win_long_struct(false, AbiKind::kWin64);
  win_long_struct.AddField(TypeKind::kLong);
  win_long_struct.AddField(TypeKind::kWChar);
  win_long_struct.Finalize();
  AOTFFI_CHECK(win_long_struct.GetSize() == 8 && win_long_struct.GetAlignment() == 4);
  const TypeDesc win_desc{.type = TypeKind::kStruct, .struct_info = &win_long_struct};
  AOTFFI_CHECK(ClassifyCall(win_desc, {}, 0, false, sig, AbiKind::kWin64));
  AOTFFI_CHECK(!ClassifyCall(win_desc, {}, 0, false, sig, AbiKind::kSysV));

  // 2. Post-Finalize() immutability (including nested shared_ptr child frozen on insertion)
  auto child = std::make_shared<StructLayout>();
  child->AddField(TypeKind::kInt32);
  StructLayout parent;
  parent.AddField(TypeKind::kStruct, child);
  parent.Finalize();
  AOTFFI_CHECK(child->IsFinalized() && child->GetSize() == 4 && parent.GetFields()[0].size == 4);

  bool threw_mut = false;
  try {
    child->AddField(TypeKind::kInt32);
  } catch (const std::logic_error&) {
    threw_mut = true;
  }
  AOTFFI_CHECK(threw_mut && child->GetSize() == 4);

  threw_mut = false;
  try {
    parent.SetMinimumAlignment(16);
  } catch (const std::logic_error&) {
    threw_mut = true;
  }
  AOTFFI_CHECK(threw_mut);

  // 3. Invalid non-power-of-two alignments rejected before std::align
  StructLayout bad_align;
  bool threw_align = false;
  try {
    bad_align.SetMinimumAlignment(3);
  } catch (const std::invalid_argument&) {
    threw_align = true;
  }
  AOTFFI_CHECK(threw_align);

  // 4. O(N) incremental layout verification (2048 fields)
  StructLayout big;
  for (int i = 0; i < 2048; ++i) {
    big.AddField(TypeKind::kInt32);
  }
  big.Finalize();
  AOTFFI_CHECK(big.GetSize() == 2048u * 4u && big.GetAlignment() == 4u);

  // 5. Shared diamond DAG (30 levels -> 2^30 logical paths) completes in O(D) for struct & union
  auto dag_struct = std::make_shared<StructLayout>();
  dag_struct->AddField(TypeKind::kUint8);
  dag_struct->Finalize();
  auto dag_union = std::make_shared<StructLayout>(true);
  dag_union->AddField(TypeKind::kDouble);
  dag_union->Finalize();
  for (int d = 0; d < 30; ++d) {
    auto next_s = std::make_shared<StructLayout>();
    next_s->AddField(TypeKind::kStruct, dag_struct);
    next_s->AddField(TypeKind::kStruct, dag_struct);
    next_s->Finalize();
    dag_struct = std::move(next_s);

    auto next_u = std::make_shared<StructLayout>(true);
    next_u->AddField(TypeKind::kUnion, dag_union);
    next_u->AddField(TypeKind::kUnion, dag_union);
    next_u->Finalize();
    dag_union = std::move(next_u);
  }
  AOTFFI_CHECK(dag_struct->GetSize() == (size_t{1} << 30));
  AOTFFI_CHECK(dag_union->GetSize() == sizeof(double));
  for (AbiKind abi : {AbiKind::kSysV, AbiKind::kLinuxArm64, AbiKind::kWin64, AbiKind::kWinArm64}) {
    CallSignature dag_sig;
    const TypeDesc s_arg{.type = TypeKind::kStruct, .struct_info = dag_struct.get()};
    const TypeDesc u_arg{.type = TypeKind::kUnion, .struct_info = dag_union.get()};
    AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kVoid}, std::span(&s_arg, 1), 1, false, dag_sig, abi));
    AOTFFI_CHECK(ClassifyCall(u_arg, std::span(&u_arg, 1), 1, false, dag_sig, abi));
  }

  // 6. Moved-from CallSignature and CallbackSignature reset prepared and direct execution flags
  TypeDesc scalar_arg{.type = TypeKind::kInt32};
  CallSignature live_call;
  AOTFFI_CHECK(ClassifyCall(scalar_arg, std::span(&scalar_arg, 1), 1, false, live_call));
  AOTFFI_CHECK(live_call.IsHostExecutable() && live_call.CanDirectFrame());
  CallSignature moved_call(std::move(live_call));
  AOTFFI_CHECK(moved_call.IsHostExecutable() && moved_call.CanDirectFrame());
  AOTFFI_CHECK(!live_call.IsHostExecutable() && !live_call.CanDirectFrame() && live_call.args.empty());

  CallbackSignature live_cb;
  AOTFFI_CHECK(ClassifyCallback(TypeKind::kInt32, std::span(&scalar_arg, 1), live_cb));
  AOTFFI_CHECK(live_cb.IsHostExecutable());
  CallbackSignature moved_cb(std::move(live_cb));
  AOTFFI_CHECK(moved_cb.IsHostExecutable());
  AOTFFI_CHECK(!live_cb.IsHostExecutable() && !live_cb.sequential_gp_args && live_cb.args.empty());
}

void TestValidationGuards() {
  auto element = std::make_shared<StructLayout>();
  element->AddField(TypeKind::kDouble);
  bool overflow = false;
  try {
    ArrayLayout bad(TypeKind::kStruct, std::numeric_limits<size_t>::max(), element);
  } catch (const std::overflow_error&) {
    overflow = true;
  }
  AOTFFI_CHECK(overflow && !element->IsFinalized());
  element->AddField(TypeKind::kDouble);
  ArrayLayout valid(TypeKind::kStruct, 0, element);
  AOTFFI_CHECK(element->IsFinalized());
  StructLayout empty_struct;
  CallSignature sig;
  TypeDesc bad_struct{.type = TypeKind::kStruct, .struct_info = &empty_struct};
  AOTFFI_CHECK(!ClassifyCall({.type = TypeKind::kVoid}, std::span(&bad_struct, 1), 1, false, sig));

  StructLayout with_empty_field;
  with_empty_field.AddField(TypeKind::kDouble);
  with_empty_field.AddArrayField(std::make_shared<ArrayLayout>(TypeKind::kFloat, 0));
  AOTFFI_CHECK(!ClassifyCall({.type = TypeKind::kStruct, .struct_info = &with_empty_field}, {}, 0, false, sig));

  auto wide = std::make_shared<StructLayout>(false, AbiKind::kLinuxArm64);
  wide->AddField(TypeKind::kLongDouble);
  ArrayLayout nested(TypeKind::kStruct, 2, wide);
  const TypeDesc wide_pair{.type = TypeKind::kArray, .array_info = &nested};
  AOTFFI_CHECK(!ClassifyCall(wide_pair, {}, 0, false, sig, AbiKind::kAppleArm64));
  AOTFFI_CHECK(ClassifyCall(wide_pair, {}, 0, false, sig, AbiKind::kLinuxArm64));
  AOTFFI_CHECK(sig.ret.kind == ReturnKind::kAArch64Hfa && sig.ret.hfa_elem_size == 16 && sig.ret.hfa_count == 2);

  StructLayout mutable_hfa;
  mutable_hfa.AddField(TypeKind::kDouble);
  const TypeDesc changing{.type = TypeKind::kStruct, .struct_info = &mutable_hfa};
  mutable_hfa.SetMinimumAlignment(16);
  AOTFFI_CHECK(ClassifyCall(changing, {}, 0, false, sig, AbiKind::kLinuxArm64) &&
               sig.ret.kind != ReturnKind::kAArch64Hfa);
  mutable_hfa.AddField(TypeKind::kDouble);
  AOTFFI_CHECK(ClassifyCall(changing, {}, 0, false, sig, AbiKind::kLinuxArm64) &&
               sig.ret.kind == ReturnKind::kAArch64Hfa);
  mutable_hfa.SetMemoryClass(true);
  AOTFFI_CHECK(ClassifyCall(changing, {}, 0, false, sig, AbiKind::kLinuxArm64) &&
               sig.ret.kind != ReturnKind::kAArch64Hfa);

  TypeDesc void_arg{.type = TypeKind::kVoid};
  AOTFFI_CHECK(!ClassifyCall({.type = TypeKind::kVoid}, std::span(&void_arg, 1), 1, false, sig));

  // Reject sentinel TypeKind::kCount and out-of-range TypeKind values
  AOTFFI_CHECK(!ClassifyCall({.type = TypeKind::kCount}, {}, 0, false, sig));
  CallbackSignature cb_sig;
  AOTFFI_CHECK(!ClassifyCallback(TypeKind::kCount, {}, cb_sig));

  // Reject named_args > arity and named_args != arity when non-variadic
  const TypeDesc one_i32{.type = TypeKind::kInt32};
  AOTFFI_CHECK(!ClassifyCall({.type = TypeKind::kInt32}, std::span(&one_i32, 1), 2, true, sig));
  AOTFFI_CHECK(!ClassifyCall({.type = TypeKind::kInt32}, std::span(&one_i32, 1), 0, false, sig));

  // Non-host ABI signature is marked non-executable on host
  const AbiKind other_abi = (kHostAbi == AbiKind::kWin64) ? AbiKind::kSysV : AbiKind::kWin64;
  AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kInt32}, std::span(&one_i32, 1), 1, false, sig, other_abi));
  AOTFFI_CHECK(!sig.IsHostExecutable() && !sig.CanDirectFrame());
}

void TestTargetIntegerWords() {
  using K = TypeKind;
  constexpr AbiWord raw = 0x12345678800080ffULL;
  constexpr AbiWord s32 = 0xffffffff800080ffULL, u32 = 0x800080ff;
  constexpr AbiWord s8 = ~AbiWord{0};
  struct Model {
    AbiKind abi;
    AbiWord character, wide, slong, ulong;
  };
  constexpr Model models[]{
    {AbiKind::kWin64, s8, 0x80ff, s32, u32},     {AbiKind::kSysV, s8, s32, raw, raw},
    {AbiKind::kLinuxArm64, 0xff, u32, raw, raw}, {AbiKind::kAppleArm64, s8, s32, raw, raw},
    {AbiKind::kWinArm64, s8, 0x80ff, s32, u32},
  };
  alignas(8) std::array<uint8_t, 9> input{};
  std::memcpy(input.data() + 1, &raw, sizeof(raw));
  for (const auto& model : models) {
    struct Value {
      const char* name;
      K kind;
      AbiWord expected;
    };
    const Value values[]{
      {"char", K::kChar, model.character}, {"wchar", K::kWChar, model.wide}, {"long", K::kLong, model.slong},
      {"ulong", K::kULong, model.ulong},   {"size", K::kSizeT, raw},         {"ssize", K::kSSizeT, raw},
    };
    for (const auto& v : values) {
      test::BeginCase(v.name);
      test::SetSample(static_cast<unsigned>(model.abi));
      test::GuardedWord out;
      StoreNarrowIntegerValue(v.kind, input.data() + 1, &out.result, model.abi);
      AOTFFI_CHECK(out.result == v.expected);
      out.CheckBounds();
      AOTFFI_CHECK(ExtendScalarToGpWord(v.kind, input.data() + 1, model.abi) == v.expected);
    }
  }
}

void TestVariadicPromotions() {
  using K = TypeKind;
  for (const auto abi :
       {AbiKind::kWin64, AbiKind::kSysV, AbiKind::kLinuxArm64, AbiKind::kAppleArm64, AbiKind::kWinArm64}) {
    CallSignature sig;
    for (const auto type : {K::kFloat, K::kInt8, K::kUint8, K::kInt16, K::kUint16, K::kBool, K::kChar, K::kWChar}) {
      const TypeDesc args[]{{K::kInt32}, {type}};
      AOTFFI_CHECK(ClassifyCall({K::kVoid}, args, 2, true, sig, abi));
      const bool already_promoted = type == K::kWChar && !IsWindowsAbi(abi);
      AOTFFI_CHECK(ClassifyCall({K::kVoid}, args, 1, true, sig, abi) == already_promoted);
      AOTFFI_CHECK(sig.prepared == already_promoted);
      AOTFFI_CHECK(ClassifyCall({K::kVoid}, args, 2, false, sig, abi));
    }
    const TypeDesc valid[]{{K::kFloat}, {K::kInt32}, {K::kUint32}, {K::kDouble}, {K::kLongDouble}};
    AOTFFI_CHECK(ClassifyCall({K::kInt16}, valid, 1, true, sig, abi));
  }
}

void TestLayoutRejectionAndReuse() {
  using K = TypeKind;
  constexpr auto invalid_abi = static_cast<AbiKind>(255);
  AOTFFI_CHECK(test::Throws<std::invalid_argument>([&] { StructLayout bad(false, invalid_abi); }));
  AOTFFI_CHECK(test::Throws<std::invalid_argument>([&] { ArrayLayout bad(K::kInt8, 2, nullptr, invalid_abi); }));
  auto child = std::make_shared<StructLayout>();
  child->AddField(K::kUint32);
  StructLayout parent;
  AOTFFI_CHECK(test::Throws<std::invalid_argument>([&] { ArrayLayout bad(K::kInt32, 1, child); }));
  AOTFFI_CHECK(test::Throws<std::invalid_argument>([] { ArrayLayout bad(K::kStruct, 1); }));
  AOTFFI_CHECK(test::Throws<std::invalid_argument>([&] { child->AddField(K::kStruct, child); }));
  AOTFFI_CHECK(test::Throws<std::invalid_argument>([&] { parent.AddField(K::kFloat, child); }));
  AOTFFI_CHECK(test::Throws<std::invalid_argument>([&] { parent.AddField(K::kUnion); }));
  AOTFFI_CHECK(test::Throws<std::invalid_argument>([&] { parent.AddArrayField(nullptr); }));
  for (size_t align : {3u, 8u}) {
    AOTFFI_CHECK(test::Throws<std::invalid_argument>([&] { parent.AddField(K::kStruct, child, align); }));
  }
  AOTFFI_CHECK(parent.GetFields().empty() && !child->IsFinalized() && child->GetSize() == 4);
  parent.AddField(K::kStruct, child, 2);
  AOTFFI_CHECK(parent.GetSize() == 4 && parent.GetAlignment() == 2 && child->IsFinalized());

  // Solo metadati: non viene allocato il contenuto dell'array.
  constexpr auto largest = std::numeric_limits<size_t>::max() / 2;
  StructLayout full;
  full.AddArrayField(std::make_shared<ArrayLayout>(K::kUint8, largest));
  AOTFFI_CHECK(test::Throws<std::overflow_error>([&] { full.AddField(K::kUint8); }));
  AOTFFI_CHECK(test::Throws<std::overflow_error>([&] { full.SetMinimumAlignment(2); }));
  AOTFFI_CHECK(full.GetSize() == largest && full.GetAlignment() == 1 && full.GetFields().size() == 1);
}

void TestSignatureLimits() {
  using K = TypeKind;
  CallSignature call;
  CallbackSignature cb;
  const auto accepts = [&](std::span<const TypeDesc> args, bool expected, AbiKind abi) {
    AOTFFI_CHECK(ClassifyCall({K::kVoid}, args, args.size(), false, call, abi) == expected);
    AOTFFI_CHECK(ClassifyCallback(K::kVoid, args, cb, abi) == expected);
    AOTFFI_CHECK(call.prepared == expected && cb.prepared == expected);
  };
  accepts({}, false, static_cast<AbiKind>(255));
  std::vector<TypeDesc> many(65536, TypeDesc{K::kInt8});
  accepts(std::span(many).first(65535), true, kHostAbi);
  accepts(many, false, kHostAbi);

  ArrayLayout block(K::kUint8, size_t{1} << 30);
  const TypeDesc pair[]{{K::kArray, nullptr, &block}, {K::kArray, nullptr, &block}};
  accepts(std::span(pair).first(1), true, AbiKind::kSysV);
  accepts(pair, false, AbiKind::kSysV);

  // Il padding tra blocchi può esaurire lo stack ABI prima del limite sui byte degli argomenti.
  StructLayout aligned;
  aligned.AddField(K::kUint8);
  aligned.SetMinimumAlignment(size_t{1} << 20);
  std::vector<TypeDesc> stack(6, TypeDesc{K::kInt32});
  for (unsigned i = 0; i < 1025; ++i) {
    stack.push_back({K::kStruct, &aligned});
    stack.push_back({K::kUint8});
  }
  accepts(std::span(stack).first(stack.size() - 2), true, AbiKind::kSysV);
  AOTFFI_CHECK(call.stack_size == (size_t{2047} << 20) + 16);
  accepts(stack, false, AbiKind::kSysV);
  accepts({}, true, kHostAbi);
}

void TestSysvRegisterImages() {
  using K = TypeKind;
  constexpr auto abi = AbiKind::kSysV;
  for (const auto first : {K::kUint64, K::kDouble}) {
    for (const auto last : {K::kUint64, K::kDouble}) {
      StructLayout pair(false, abi);
      pair.AddField(first);
      pair.AddField(last);
      TypeDesc arg{K::kStruct, &pair};
      CallSignature sig;
      AOTFFI_CHECK(ClassifyCall(arg, {&arg, 1}, 1, false, sig, abi));
      AOTFFI_CHECK(sig.args[0].kind == ArgKind::kSysvMixedReg && sig.ret.kind == ReturnKind::kSysvMixed);
      std::array<AbiWord, 2> input{0x4012000000000000ULL, 0xc034800000000000ULL};
      void* argv[]{input.data()};
      CallFrame frame{};
      PopulateCallFrame(sig, frame, argv, nullptr, nullptr, 0);
      unsigned gp = 0, fp = 0;
      for (size_t i = 0; i < input.size(); ++i) {
        if ((i ? last : first) == K::kDouble) {
          AOTFFI_CHECK(LoadAs<AbiWord>(frame.fp[fp]) == input[i]);
          std::memcpy(frame.ret_fp[fp++], &input[1 - i], sizeof(AbiWord));
        } else {
          AOTFFI_CHECK(frame.gp[gp] == input[i]);
          frame.ret_gp[gp++] = input[1 - i];
        }
      }
      std::array<AbiWord, 3> output{0, 0, 17};
      ExtractReturnValue(sig.ret, frame, output.data(), abi);
      AOTFFI_CHECK(output[0] == input[1] && output[1] == input[0] && output[2] == 17);
    }
  }

  std::array<TypeDesc, 10> floats;
  floats.fill({K::kDouble});
  floats[9] = {K::kLongDouble};
  CallSignature sig;
  AOTFFI_CHECK(ClassifyCall({K::kLongDouble}, floats, 1, true, sig, abi));
  AOTFFI_CHECK(sig.sse_count == 8 && sig.ret.kind == ReturnKind::kSysvX87);
  AOTFFI_CHECK(sig.args[8].kind == ArgKind::kStackBytes && sig.args[8].stack_offset == 0);
  AOTFFI_CHECK(sig.args[9].kind == ArgKind::kStackBytes && sig.args[9].stack_offset == 16 && sig.stack_size == 32);
}

void TestSysvNestedStorage() {
  using K = TypeKind;
  constexpr auto abi = AbiKind::kSysV;
  const auto check = [](const TypeDesc& arg, ArgKind arg_kind, ReturnKind ret_kind) {
    CallSignature sig;
    AOTFFI_CHECK(ClassifyCall(arg, {&arg, 1}, 1, false, sig, AbiKind::kSysV));
    AOTFFI_CHECK(sig.args[0].kind == arg_kind && sig.ret.kind == ret_kind);
  };
  ArrayLayout words(K::kUint16, 3);
  check({K::kArray, nullptr, &words}, ArgKind::kSmallStructGp, ReturnKind::kSmallStructGp);
  for (bool memory : {false, true}) {
    auto elem = std::make_shared<StructLayout>(false, abi);
    elem->AddField(K::kDouble);
    elem->SetMemoryClass(memory);
    ArrayLayout lanes(K::kStruct, 2, elem);
    check({K::kArray, nullptr, &lanes}, memory ? ArgKind::kStackBytes : ArgKind::kSysvMixedReg,
          memory ? ReturnKind::kSretGp0 : ReturnKind::kSysvMixed);
  }
  StructLayout x87(true, abi);
  x87.AddField(K::kLongDouble);
  check({K::kUnion, &x87}, ArgKind::kStackBytes, ReturnKind::kSysvX87);
  x87.AddField(K::kDouble);
  check({K::kUnion, &x87}, ArgKind::kStackBytes, ReturnKind::kSretGp0);

  // Il wrapper packed ha allineamento 1, ma a offset 1 il membro naturale è disallineato.
  for (K member : {K::kUint32, K::kStruct, K::kArray}) {
    auto packed = std::make_shared<StructLayout>(false, abi);
    if (member == K::kStruct) {
      auto child = std::make_shared<StructLayout>(false, abi);
      child->AddField(K::kUint32);
      packed->AddField(member, child, 1);
    } else if (member == K::kArray) {
      packed->AddArrayField(std::make_shared<ArrayLayout>(K::kUint32, 1), 1);
    } else {
      packed->AddField(member, nullptr, 1);
    }
    StructLayout parent(false, abi);
    parent.AddField(K::kUint8);
    parent.AddField(K::kStruct, packed);
    check({K::kStruct, &parent}, ArgKind::kStackBytes, ReturnKind::kSretGp0);
  }
}

void TestWindowsRegisterImages() {
  using K = TypeKind;
  ArrayLayout four_bytes(K::kUint8, 4), odd(K::kUint8, 9);
  const TypeDesc fixed[]{{K::kInt32},
                         {K::kFloat},
                         {K::kDouble},
                         {K::kInt32},
                         {K::kFloat},
                         {K::kArray, nullptr, &four_bytes},
                         {K::kArray, nullptr, &odd}};
  CallSignature sig;
  AOTFFI_CHECK(ClassifyCall({K::kVoid}, fixed, 7, false, sig, AbiKind::kWin64));
  AOTFFI_CHECK(sig.stack_size == 32 && sig.indirect_copy_bytes == 16);
  int32_t i = -7;
  float f = -3.25f;
  double d = 17.5;
  uint32_t blob = 0xabcdef98;
  std::array<uint8_t, 9> bytes{1, 2, 3, 4, 5, 6, 7, 8, 9};
  void* args[]{&i, &f, &d, &i, &f, &blob, bytes.data()};
  alignas(16) std::array<uint8_t, 32> stack{};
  alignas(16) std::array<uint8_t, 16> indirect{};
  CallFrame frame{};
  PopulateCallFrame(sig, frame, args, stack.data(), indirect.data(), indirect.size());
  AOTFFI_CHECK(LoadAs<float>(frame.fp[1]) == f && frame.gp[1] == std::bit_cast<uint32_t>(f));
  AOTFFI_CHECK(LoadAs<double>(frame.fp[2]) == d && frame.gp[2] == std::bit_cast<uint64_t>(d));
  AOTFFI_CHECK(LoadAs<float>(stack.data()) == f && LoadAs<uint32_t>(stack.data() + 8) == blob);
  AOTFFI_CHECK(LoadAs<void*>(stack.data() + 16) == indirect.data());
  AOTFFI_CHECK(std::ranges::equal(bytes, std::span(indirect).first(9)));

  std::array<TypeDesc, 9> var;
  var.fill({K::kInt32});
  var[0] = {K::kFloat};
  var[7] = {K::kArray, nullptr, &odd};
  var[8] = {K::kDouble};
  AOTFFI_CHECK(ClassifyCall({K::kVoid}, var, 2, true, sig, AbiKind::kWinArm64));
  AOTFFI_CHECK(sig.stack_size == 16 && sig.args[7].kind == ArgKind::kSplitGpStack);
  void* v[]{&f, &i, &i, &i, &i, &i, &i, bytes.data(), &d};
  frame.gp[0] = ~AbiWord{0};
  PopulateCallFrame(sig, frame, v, stack.data(), nullptr, 0);
  AOTFFI_CHECK(frame.gp[0] == std::bit_cast<uint32_t>(f) && frame.gp[7] == LoadAs<AbiWord>(bytes.data()));
  AOTFFI_CHECK(LoadAs<AbiWord>(stack.data()) == bytes[8] && LoadAs<double>(stack.data() + 8) == d);
}

void TestClassifyStatus() {
  CallSignature sig;
  const TypeDesc ok_args[] = {{TypeKind::kInt32}, {TypeKind::kDouble}};
  AOTFFI_CHECK(ClassifyCallStatus({TypeKind::kInt32}, ok_args, 2, false, sig) == ClassifyStatus::kOk);
  AOTFFI_CHECK(ClassifyStatusMessage(ClassifyStatus::kOk) == "ok");

  const auto bad_abi = static_cast<AbiKind>(99);
  AOTFFI_CHECK(ClassifyCallStatus({TypeKind::kVoid}, {}, 0, false, sig, bad_abi) == ClassifyStatus::kInvalidAbi);
  AOTFFI_CHECK(ClassifyCallStatus({TypeKind::kCount}, {}, 0, false, sig) == ClassifyStatus::kInvalidReturnType);
  AOTFFI_CHECK(ClassifyCallStatus({TypeKind::kVoid}, ok_args, 1, false, sig) == ClassifyStatus::kInvalidVariadicCount);
  AOTFFI_CHECK(ClassifyCallStatus({TypeKind::kVoid}, ok_args, 3, true, sig) == ClassifyStatus::kInvalidVariadicCount);

  const TypeDesc unpromoted[] = {{TypeKind::kInt32}, {TypeKind::kFloat}};
  AOTFFI_CHECK(ClassifyCallStatus({TypeKind::kVoid}, unpromoted, 1, true, sig) ==
               ClassifyStatus::kUnpromotedVariadicArg);

  const TypeDesc bad_arg[] = {{TypeKind::kVoid}};
  AOTFFI_CHECK(ClassifyCallStatus({TypeKind::kVoid}, bad_arg, 1, false, sig) == ClassifyStatus::kInvalidArgumentType);

  CallbackSignature cb_sig;
  AOTFFI_CHECK(ClassifyCallbackStatus(TypeKind::kInt32, ok_args, cb_sig) == ClassifyStatus::kOk);
  AOTFFI_CHECK(ClassifyCallbackStatus(TypeKind::kVoid, {}, cb_sig, bad_abi) == ClassifyStatus::kInvalidAbi);
  AOTFFI_CHECK(ClassifyCallbackStatus(TypeKind::kStruct, {}, cb_sig) == ClassifyStatus::kInvalidReturnType);
  AOTFFI_CHECK(ClassifyCallbackStatus(TypeKind::kVoid, bad_arg, cb_sig) == ClassifyStatus::kInvalidArgumentType);
  AOTFFI_CHECK(!ClassifyStatusMessage(ClassifyStatus::kLayoutOverflow).empty());
}

void TestTypeDescAndFormat() {
  static_assert(TypeDesc::From<void>().type == TypeKind::kVoid);
  static_assert(TypeDesc::From<bool>().type == TypeKind::kBool);
  static_assert(TypeDesc::From<int8_t>().type == TypeKind::kInt8);
  static_assert(TypeDesc::From<uint8_t>().type == TypeKind::kUint8);
  static_assert(TypeDesc::From<int16_t>().type == TypeKind::kInt16);
  static_assert(TypeDesc::From<uint16_t>().type == TypeKind::kUint16);
  static_assert(TypeDesc::From<int32_t>().type == TypeKind::kInt32);
  static_assert(TypeDesc::From<uint32_t>().type == TypeKind::kUint32);
  static_assert(TypeDesc::From<int64_t>().type == TypeKind::kInt64);
  static_assert(TypeDesc::From<uint64_t>().type == TypeKind::kUint64);
  static_assert(TypeDesc::From<float>().type == TypeKind::kFloat);
  static_assert(TypeDesc::From<double>().type == TypeKind::kDouble);
  static_assert(TypeDesc::From<void*>().type == TypeKind::kPointer);
  static_assert(TypeDesc::From<int*>().type == TypeKind::kPointer);
  static_assert(TypeDesc::From<const char*>().type == TypeKind::kString);

  StructLayout s;
  s.AddField(TypeKind::kInt32);
  s.Finalize();
  AOTFFI_CHECK(TypeDesc::Struct(s).type == TypeKind::kStruct && TypeDesc::Struct(s).struct_info == &s);

  StructLayout u(true);
  u.AddField(TypeKind::kDouble);
  u.Finalize();
  AOTFFI_CHECK(TypeDesc::Union(u).type == TypeKind::kUnion && TypeDesc::Union(u).struct_info == &u);

  ArrayLayout a(TypeKind::kUint8, 4);
  AOTFFI_CHECK(TypeDesc::Array(a).type == TypeKind::kArray && TypeDesc::Array(a).array_info == &a);

  CallSignature empty_call;
  AOTFFI_CHECK(FormatSignature(empty_call) == "[unprepared CallSignature]");
  CallbackSignature empty_cb;
  AOTFFI_CHECK(FormatSignature(empty_cb) == "[unprepared CallbackSignature]");

  const TypeDesc args[] = {TypeDesc::From<int32_t>(), TypeDesc::From<double>()};
  CallSignature call_sig;
  AOTFFI_CHECK(ClassifyCall(TypeDesc::From<int64_t>(), args, 2, false, call_sig, AbiKind::kSysV));
  const auto call_str = FormatSignature(call_sig);
  AOTFFI_CHECK(call_str.find("kSysV") != std::string::npos);
  AOTFFI_CHECK(call_str.find("gp[0]") != std::string::npos);
  AOTFFI_CHECK(call_str.find("fp[0]") != std::string::npos);

  CallbackSignature cb_sig;
  AOTFFI_CHECK(ClassifyCallback(TypeDesc::From<double>(), args, cb_sig, AbiKind::kAppleArm64));
  const auto cb_str = FormatSignature(cb_sig);
  AOTFFI_CHECK(cb_str.find("kAppleArm64") != std::string::npos);
  AOTFFI_CHECK(cb_str.find("fp[0](f64)") != std::string::npos);

  // Null shared_ptr factories must produce invalid descriptors (NOT kVoid)
  const std::shared_ptr<StructLayout> null_struct;
  const std::shared_ptr<ArrayLayout> null_array;
  AOTFFI_CHECK(TypeDesc::Struct(null_struct).type == TypeKind::kStruct &&
               TypeDesc::Struct(null_struct).struct_info == nullptr);
  AOTFFI_CHECK(TypeDesc::Array(null_array).type == TypeKind::kArray &&
               TypeDesc::Array(null_array).array_info == nullptr);
  CallSignature null_sig;
  AOTFFI_CHECK(ClassifyCallStatus(TypeDesc::Struct(null_struct), {}, 0, false, null_sig) ==
               ClassifyStatus::kInvalidReturnType);
  AOTFFI_CHECK(ClassifyCallStatus(TypeDesc::Array(null_array), {}, 0, false, null_sig) ==
               ClassifyStatus::kInvalidReturnType);

  // Compile-time typed ClassifyCall<R(Args...)> and ClassifyCallback<R(Args...)> (host ABI)
  CallSignature typed_call;
  AOTFFI_CHECK(ClassifyCallStatus<double(int32_t, double, const char*)>(typed_call) == ClassifyStatus::kOk);
  AOTFFI_CHECK(typed_call.args.size() == 3 && typed_call.ret.kind == ReturnKind::kScalarFp64);
  AOTFFI_CHECK(ClassifyCall<void()>(typed_call) && typed_call.args.empty());

  CallbackSignature typed_cb;
  AOTFFI_CHECK(ClassifyCallbackStatus<int32_t(int32_t, double)>(typed_cb) == ClassifyStatus::kOk);
  AOTFFI_CHECK(typed_cb.args.size() == 2 && typed_cb.return_kind == CbReturnKind::kGp64);
  AOTFFI_CHECK(ClassifyCallback<void()>(typed_cb) && typed_cb.args.empty());
}

void TestCallbackAggregateClassification() {
  for (AbiKind abi :
       {AbiKind::kWin64, AbiKind::kSysV, AbiKind::kLinuxArm64, AbiKind::kAppleArm64, AbiKind::kWinArm64}) {
    // 8B struct
    StructLayout s8(false, abi);
    s8.AddField(TypeKind::kInt32);
    s8.AddField(TypeKind::kInt32);
    s8.Finalize();

    // 5B non-pow2 struct
    StructLayout s5(false, abi);
    s5.AddArrayField(std::make_shared<ArrayLayout>(TypeKind::kUint8, 5, nullptr, abi));
    s5.Finalize();

    // 16B GP pair
    StructLayout s16_gp(false, abi);
    s16_gp.AddField(TypeKind::kUint64);
    s16_gp.AddField(TypeKind::kUint64);
    s16_gp.Finalize();

    // 16B mixed GP+SSE
    StructLayout s16_mixed(false, abi);
    s16_mixed.AddField(TypeKind::kInt32);
    s16_mixed.AddField(TypeKind::kDouble);
    s16_mixed.Finalize();

    // 16B HFA float[4]
    StructLayout s_hfa4(false, abi);
    s_hfa4.AddArrayField(std::make_shared<ArrayLayout>(TypeKind::kFloat, 4, nullptr, abi));
    s_hfa4.Finalize();

    // 33B sret
    StructLayout s33(false, abi);
    s33.AddArrayField(std::make_shared<ArrayLayout>(TypeKind::kUint8, 33, nullptr, abi));
    s33.Finalize();

    const TypeDesc arg0[] = {TypeDesc::From<int32_t>()};
    CallbackSignature sig;

    // 8B -> kSmallStructGp -> CbReturnKind::kGp64 on all ABIs
    AOTFFI_CHECK(ClassifyCallbackStatus(TypeDesc::Struct(s8), arg0, sig, abi) == ClassifyStatus::kOk);
    AOTFFI_CHECK(sig.ret.kind == ReturnKind::kSmallStructGp && sig.return_kind == CbReturnKind::kGp64);
    AOTFFI_CHECK(sig.args[0].reg0 == 0);

    // 5B -> Win64 sret in gp[0] (shifts arg0 to gp[1]); SysV/ARM64 small struct in gp[0]
    AOTFFI_CHECK(ClassifyCallbackStatus(TypeDesc::Struct(s5), arg0, sig, abi) == ClassifyStatus::kOk);
    if (abi == AbiKind::kWin64) {
      AOTFFI_CHECK(sig.ret.kind == ReturnKind::kSretGp0 && sig.return_kind == CbReturnKind::kGp64);
      AOTFFI_CHECK(sig.args[0].reg0 == 1 && !sig.sequential_gp_args);
    } else {
      AOTFFI_CHECK(sig.ret.kind == ReturnKind::kSmallStructGp && sig.return_kind == CbReturnKind::kGp64);
      AOTFFI_CHECK(sig.args[0].reg0 == 0);
    }

    // 16B GP pair -> kSysvMixed on SysV, kGpPair on ARM64, kSretGp0 on Win64
    AOTFFI_CHECK(ClassifyCallbackStatus(TypeDesc::Struct(s16_gp), arg0, sig, abi) == ClassifyStatus::kOk);
    if (abi == AbiKind::kWin64) {
      AOTFFI_CHECK(sig.ret.kind == ReturnKind::kSretGp0 && sig.return_kind == CbReturnKind::kGp64);
    } else if (abi == AbiKind::kSysV) {
      AOTFFI_CHECK(sig.ret.kind == ReturnKind::kSysvMixed && sig.return_kind == CbReturnKind::kSysvMixed);
    } else {
      AOTFFI_CHECK(sig.ret.kind == ReturnKind::kSmallStructGp && sig.return_kind == CbReturnKind::kGpPair);
    }

    // 16B mixed GP+SSE -> kSysvMixed on SysV, kGpPair on ARM64, kSretGp0 on Win64
    AOTFFI_CHECK(ClassifyCallbackStatus(TypeDesc::Struct(s16_mixed), arg0, sig, abi) == ClassifyStatus::kOk);
    if (abi == AbiKind::kSysV) {
      AOTFFI_CHECK(sig.ret.kind == ReturnKind::kSysvMixed && sig.return_kind == CbReturnKind::kSysvMixed);
    } else if (abi == AbiKind::kWin64) {
      AOTFFI_CHECK(sig.ret.kind == ReturnKind::kSretGp0 && sig.return_kind == CbReturnKind::kGp64);
    } else {
      AOTFFI_CHECK(sig.ret.kind == ReturnKind::kSmallStructGp && sig.return_kind == CbReturnKind::kGpPair);
    }

    const bool is_arm64 = (abi == AbiKind::kLinuxArm64 || abi == AbiKind::kAppleArm64 || abi == AbiKind::kWinArm64);

    // HFA float[4] -> kAArch64Hfa on ARM64, kSysvMixed on SysV, kSretGp0 on Win64
    AOTFFI_CHECK(ClassifyCallbackStatus(TypeDesc::Struct(s_hfa4), arg0, sig, abi) == ClassifyStatus::kOk);
    if (is_arm64) {
      AOTFFI_CHECK(sig.ret.kind == ReturnKind::kAArch64Hfa && sig.return_kind == CbReturnKind::kAArch64Hfa);
    } else if (abi == AbiKind::kSysV) {
      AOTFFI_CHECK(sig.ret.kind == ReturnKind::kSysvMixed && sig.return_kind == CbReturnKind::kSysvMixed);
    } else {
      AOTFFI_CHECK(sig.ret.kind == ReturnKind::kSretGp0 && sig.return_kind == CbReturnKind::kGp64);
    }

    // 33B sret -> kSretX8 (CbReturnKind::kVoid, arg0 in gp[0]) on ARM64; kSretGp0 (kGp64, arg0 in gp[1]) on x64
    AOTFFI_CHECK(ClassifyCallbackStatus(TypeDesc::Struct(s33), arg0, sig, abi) == ClassifyStatus::kOk);
    if (is_arm64) {
      AOTFFI_CHECK(sig.ret.kind == ReturnKind::kSretX8 && sig.return_kind == CbReturnKind::kVoid);
      AOTFFI_CHECK(sig.args[0].reg0 == 0);
    } else {
      AOTFFI_CHECK(sig.ret.kind == ReturnKind::kSretGp0 && sig.return_kind == CbReturnKind::kGp64);
      AOTFFI_CHECK(sig.args[0].reg0 == 1 && !sig.sequential_gp_args);
    }
  }
}

void TestSummarizeAggregate() {
  using K = TypeKind;
  // Invalid / non-aggregate / null / empty
  AOTFFI_CHECK(SummarizeAggregate(TypeDesc{K::kInt32}).abi_class == AggregateAbiClass::kInvalid);
  const std::shared_ptr<StructLayout> null_layout;
  AOTFFI_CHECK(SummarizeAggregate(TypeDesc::Struct(null_layout)).abi_class == AggregateAbiClass::kInvalid);
  StructLayout empty;
  AOTFFI_CHECK(SummarizeAggregate(TypeDesc::Struct(empty)).abi_class == AggregateAbiClass::kInvalid);

  // Nested HFA float[3] (12B, align 4)
  auto inner_f2 = std::make_shared<StructLayout>();
  inner_f2->AddField(K::kFloat);
  inner_f2->AddField(K::kFloat);
  StructLayout hfa3;
  hfa3.AddField(K::kStruct, inner_f2);
  hfa3.AddField(K::kFloat);
  hfa3.Finalize();

  // SysV mixed 16B: { int32_t; double; } -> eb0=GP, eb1=SSE
  StructLayout mixed16;
  mixed16.AddField(K::kInt32);
  mixed16.AddField(K::kDouble);
  mixed16.Finalize();

  // Packed unaligned struct { uint8_t; uint32_t at offset 1 } -> SysV MEMORY, AArch64 SmallGp, Win64 Memory (5B)
  StructLayout packed5;
  packed5.AddField(K::kUint8, nullptr, 1);
  packed5.AddField(K::kUint32, nullptr, 1);
  packed5.Finalize();
  AOTFFI_CHECK(packed5.GetSize() == 5 && packed5.GetAlignment() == 1);

  // Nested union { float; int32_t } + float -> 8B GP on SysV/AArch64/Win64
  auto inner_u = std::make_shared<StructLayout>(true);
  inner_u->AddField(K::kFloat);
  inner_u->AddField(K::kInt32);
  StructLayout nested_union;
  nested_union.AddField(K::kUnion, inner_u);
  nested_union.AddField(K::kFloat);
  nested_union.Finalize();

  // Over-aligned 32B HFA double[4]
  StructLayout ov32;
  ov32.SetMinimumAlignment(32);
  ov32.AddArrayField(std::make_shared<ArrayLayout>(K::kDouble, 4));
  ov32.Finalize();

  // Linux ARM64 fp128 HFA (long double[2] = 32B, hfa_elem_size=16)
  StructLayout ld2(false, AbiKind::kLinuxArm64);
  ld2.AddField(K::kLongDouble);
  ld2.AddField(K::kLongDouble);
  ld2.Finalize();
  const auto s_ld2 = SummarizeAggregate(TypeDesc::Struct(ld2), AbiKind::kLinuxArm64);
  AOTFFI_CHECK(s_ld2.abi_class == AggregateAbiClass::kAArch64Hfa && s_ld2.hfa_count == 2 && s_ld2.hfa_elem_size == 16);

  for (AbiKind abi :
       {AbiKind::kWin64, AbiKind::kSysV, AbiKind::kLinuxArm64, AbiKind::kAppleArm64, AbiKind::kWinArm64}) {
    const bool is_arm64 = (abi == AbiKind::kLinuxArm64 || abi == AbiKind::kAppleArm64 || abi == AbiKind::kWinArm64);

    const auto s_hfa3 = SummarizeAggregate(TypeDesc::Struct(hfa3), abi);
    AOTFFI_CHECK(s_hfa3.size == 12 && s_hfa3.align == 4 && !s_hfa3.is_union);
    if (is_arm64) {
      AOTFFI_CHECK(s_hfa3.abi_class == AggregateAbiClass::kAArch64Hfa && s_hfa3.hfa_count == 3 &&
                   s_hfa3.hfa_elem_size == 4);
    } else if (abi == AbiKind::kSysV) {
      AOTFFI_CHECK(s_hfa3.abi_class == AggregateAbiClass::kSysvMixed && s_hfa3.eb0 == EightbyteMode::kSse &&
                   s_hfa3.eb1 == EightbyteMode::kSse);
    } else {
      AOTFFI_CHECK(s_hfa3.abi_class == AggregateAbiClass::kMemory);
    }

    const auto s_mixed = SummarizeAggregate(TypeDesc::Struct(mixed16), abi);
    AOTFFI_CHECK(s_mixed.size == 16 && s_mixed.align == 8);
    if (abi == AbiKind::kSysV) {
      AOTFFI_CHECK(s_mixed.abi_class == AggregateAbiClass::kSysvMixed && s_mixed.eb0 == EightbyteMode::kGp &&
                   s_mixed.eb1 == EightbyteMode::kSse);
    } else if (is_arm64) {
      AOTFFI_CHECK(s_mixed.abi_class == AggregateAbiClass::kSmallGp);
    } else {
      AOTFFI_CHECK(s_mixed.abi_class == AggregateAbiClass::kMemory);
    }

    const auto s_packed = SummarizeAggregate(TypeDesc::Struct(packed5), abi);
    AOTFFI_CHECK(s_packed.size == 5 && s_packed.align == 1);
    if (is_arm64) {
      AOTFFI_CHECK(s_packed.abi_class == AggregateAbiClass::kSmallGp);
    } else {
      AOTFFI_CHECK(s_packed.abi_class == AggregateAbiClass::kMemory);
    }

    const auto s_nu = SummarizeAggregate(TypeDesc::Struct(nested_union), abi);
    AOTFFI_CHECK(s_nu.size == 8 && s_nu.align == 4 && s_nu.abi_class == AggregateAbiClass::kSmallGp);

    const auto s_ov32 = SummarizeAggregate(TypeDesc::Struct(ov32), abi);
    AOTFFI_CHECK(s_ov32.size == 32 && s_ov32.align == 32);
    if (is_arm64) {
      AOTFFI_CHECK(s_ov32.abi_class == AggregateAbiClass::kAArch64Hfa && s_ov32.hfa_count == 4 &&
                   s_ov32.hfa_elem_size == 8);
    } else {
      AOTFFI_CHECK(s_ov32.abi_class == AggregateAbiClass::kMemory);
    }
  }
}

void TestSignatureCapacityReuse() {
  using K = TypeKind;
  const TypeDesc args4[] = {{K::kInt32}, {K::kWString}, {K::kDouble}, {K::kPointer}};

  CallSignature call;
  AOTFFI_CHECK(ClassifyCallStatus({K::kInt64}, args4, 4, false, call) == ClassifyStatus::kOk);
  const auto* const call_buf = call.args.data();
  const size_t call_cap = call.args.capacity();
  AOTFFI_CHECK(call_buf != nullptr && call_cap >= 4);

  // Reclassifying with <= capacity reuses the buffer without reallocation
  for (int i = 0; i < 16; ++i) {
    AOTFFI_CHECK(ClassifyCallStatus({K::kInt32}, args4, 4, false, call) == ClassifyStatus::kOk);
    AOTFFI_CHECK(call.args.data() == call_buf && call.args.capacity() == call_cap);
  }

  // Failed classification invalidates executable state while preserving normal capacity
  AOTFFI_CHECK(ClassifyCallStatus({K::kInt32}, args4, 99, true, call) == ClassifyStatus::kInvalidVariadicCount);
  AOTFFI_CHECK(!call.prepared && !call.IsHostExecutable() && !call.CanDirectFrame() && call.args.empty());
  AOTFFI_CHECK(call.args.capacity() == call_cap);

  // Pathologically large signature shrinks back when reclassified with fewer args
  std::vector<TypeDesc> huge(256, TypeDesc{K::kInt32});
  AOTFFI_CHECK(ClassifyCallStatus({K::kVoid}, huge, huge.size(), false, call) == ClassifyStatus::kOk);
  AOTFFI_CHECK(call.args.capacity() >= 256);
  AOTFFI_CHECK(ClassifyCallStatus({K::kInt32}, args4, 4, false, call) == ClassifyStatus::kOk);
  AOTFFI_CHECK(call.args.capacity() <= 64);

  // Same for CallbackSignature
  CallbackSignature cb;
  AOTFFI_CHECK(ClassifyCallbackStatus(K::kInt64, args4, cb) == ClassifyStatus::kOk);
  const auto* const cb_buf = cb.args.data();
  const size_t cb_cap = cb.args.capacity();
  AOTFFI_CHECK(cb_buf != nullptr && cb_cap >= 4);
  for (int i = 0; i < 16; ++i) {
    AOTFFI_CHECK(ClassifyCallbackStatus(K::kInt32, args4, cb) == ClassifyStatus::kOk);
    AOTFFI_CHECK(cb.args.data() == cb_buf && cb.args.capacity() == cb_cap);
  }
  AOTFFI_CHECK(ClassifyCallbackStatus(K::kInt32, args4, cb, static_cast<AbiKind>(255)) == ClassifyStatus::kInvalidAbi);
  AOTFFI_CHECK(!cb.prepared && !cb.IsHostExecutable() && cb.args.empty());
  AOTFFI_CHECK(cb.args.capacity() == cb_cap);
}

constexpr test::Group groups[] = {
  {"win64", TestWin64Rules},
  {"sysv-alignment", TestSysvNoClassAndAlignment},
  {"arm64", TestArm64Variants},
  {"data-model-and-layout", TestCrossAbiDataModelAndLayoutFreeze},
  {"validation", TestValidationGuards},
  {"variadic-promotions", TestVariadicPromotions},
  {"integer-words", TestTargetIntegerWords},
  {"layout-rejection", TestLayoutRejectionAndReuse},
  {"signature-limits", TestSignatureLimits},
  {"sysv-register-images", TestSysvRegisterImages},
  {"sysv-nested-storage", TestSysvNestedStorage},
  {"windows-register-images", TestWindowsRegisterImages},
  {"status", TestClassifyStatus},
  {"type-desc-and-format", TestTypeDescAndFormat},
  {"callback-aggregate-returns", TestCallbackAggregateClassification},
  {"summarize-aggregate", TestSummarizeAggregate},
  {"signature-capacity-reuse", TestSignatureCapacityReuse},
};

}  // namespace

const aotffi::test::Suite aotffi::test::suite{"classify", groups};
