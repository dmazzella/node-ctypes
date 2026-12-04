#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <string>

#include "aotffi/aotffi.h"

#define AOTFFI_CHECK(expr)                                                            \
  do {                                                                                \
    if (!(expr)) {                                                                    \
      std::fprintf(stderr, "CHECK FAILED at %s:%d: %s\n", __FILE__, __LINE__, #expr); \
      std::abort();                                                                   \
    }                                                                                 \
  } while (false)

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

  TypeDesc apple_args[11];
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
  AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kVoid}, apple_args, 8, true, sig_apple_var, AbiKind::kAppleArm64));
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

}  // namespace

int main() {
  TestWin64Rules();
  TestSysvNoClassAndAlignment();
  TestArm64Variants();
  TestCrossAbiDataModelAndLayoutFreeze();
  TestValidationGuards();
  std::puts("aotffi_test_classify: ALL TESTS PASSED");
  return 0;
}
