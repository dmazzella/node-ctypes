#include <algorithm>
#include <array>
#include <bit>
#include <cerrno>
#include <cmath>
#include <cstring>
#include <limits>
#include <memory>
#include <utility>
#include <vector>

#include "aotffi/aotffi.h"
#include "c_fixture.h"
#include "test_runner.h"

namespace {

using namespace aotffi;

void TestScalarsAndDirectFrame() {
  // 1. Narrow signed/unsigned integer arguments with dirty upper bytes + narrow integer returns
  {
    TypeDesc arg{.type = TypeKind::kInt8};
    CallSignature sig;
    AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kInt8}, std::span(&arg, 1), 1, false, sig));
    uint64_t dirty_in = 0xFFFFFFFFFFFFFFFBULL;  // low byte = -5 (0xFB)
    AbiWord ret_word = 0;
    void* args[1] = {&dirty_in};
    ExecuteCall(sig, reinterpret_cast<void*>(&aot_c_neg_i8), &ret_word, args);
    AOTFFI_CHECK(static_cast<SignedAbiWord>(ret_word) == 5);

    int8_t pos_in = 42;
    args[0] = &pos_in;
    ExecuteCall(sig, reinterpret_cast<void*>(&aot_c_neg_i8), &ret_word, args);
    AOTFFI_CHECK(static_cast<SignedAbiWord>(ret_word) == -42);

    // DirectCallFrame must sign/zero-extend narrow integer returns identically to ExecuteCall
    AOTFFI_CHECK(sig.CanDirectFrame());
    DirectCallFrame df_i8;
    InitDirectFrame(sig, df_i8);
    const uint64_t pos_word = ExtendScalarToGpWord(TypeKind::kInt8, &pos_in);
    std::memcpy(sig.DirectAt(df_i8, 0), &pos_word, sizeof(pos_word));
    AbiWord direct_ret_word = 0;
    InvokeDirectFrame(sig, df_i8, reinterpret_cast<void*>(&aot_c_neg_i8), &direct_ret_word);
    AOTFFI_CHECK(direct_ret_word == ret_word);
    AOTFFI_CHECK(static_cast<SignedAbiWord>(direct_ret_word) == -42);
  }

  // 2. Full sign/zero-extension across 7 integer/bool types
  {
    TypeDesc types[7] = {
      {.type = TypeKind::kInt8},  {.type = TypeKind::kUint8},  {.type = TypeKind::kInt16}, {.type = TypeKind::kUint16},
      {.type = TypeKind::kInt32}, {.type = TypeKind::kUint32}, {.type = TypeKind::kBool},
    };
    CallSignature sig;
    AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kInt64}, types, 7, false, sig));
    uint64_t s8 = 0xAAAAAAAAFFFFFFF6ULL;   // -10
    uint64_t u8 = 0xBBBBBBBB000000FAULL;   // 250
    uint64_t s16 = 0xCCCCCCCCFFFFFCE0ULL;  // -800
    uint64_t u16 = 0xDDDDDDDD0000EA60ULL;  // 60000
    uint64_t s32 = 0xEEEEEEEEFFFFD8F0ULL;  // -10000
    uint64_t u32 = 0xFFFFFFFF000186A0ULL;  // 100000
    uint64_t flg = 1;
    void* args[7] = {&s8, &u8, &s16, &u16, &s32, &u32, &flg};
    int64_t ret = 0;
    ExecuteCall(sig, reinterpret_cast<void*>(&aot_c_extend_check), &ret, args);
    AOTFFI_CHECK(ret == -10 + 250 - 800 + 60000 - 10000 + 100000 + 1000);
  }

  // 3. DirectCallFrame fast path on mixed scalars and string pointer
  {
    TypeDesc types[5] = {
      {.type = TypeKind::kInt32},  {.type = TypeKind::kFloat},  {.type = TypeKind::kInt64},
      {.type = TypeKind::kDouble}, {.type = TypeKind::kString},
    };
    CallSignature sig;
    AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kDouble}, types, 5, false, sig));
    AOTFFI_CHECK(sig.direct.enabled);

    DirectCallFrame df;
    InitDirectFrame(sig, df);
    auto* base = reinterpret_cast<uint8_t*>(&df);
    const int64_t a = 12;
    const float b = 3.5f;
    const int64_t c = -20;
    const double d = 1.25;
    const char* s = "hello!";
    std::memcpy(base + sig.direct.offsets[0], &a, sizeof(a));
    std::memcpy(base + sig.direct.offsets[1], &b, sizeof(b));
    std::memcpy(base + sig.direct.offsets[2], &c, sizeof(c));
    std::memcpy(base + sig.direct.offsets[3], &d, sizeof(d));
    std::memcpy(base + sig.direct.offsets[4], &s, sizeof(s));
    double ret = 0.0;
    InvokeDirectFrame(sig, df, reinterpret_cast<void*>(&aot_c_mixed_scalars), &ret);
    AOTFFI_CHECK(ret == 12.0 + 7.0 - 10.0 + 5.0 + 6.0);
  }

  // 4. long double forward call & return (x87 on SysV x64, binary128 on Linux ARM64, f64 on Win/Apple ARM64)
  {
    TypeDesc types[3] = {
      {.type = TypeKind::kLongDouble},
      {.type = TypeKind::kLongDouble},
      {.type = TypeKind::kInt32},
    };
    CallSignature sig;
    AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kLongDouble}, types, 3, false, sig));
    long double a = 2.5L;
    long double b = 4.0L;
    int32_t c = -3;
    void* args[3] = {&a, &b, &c};
    long double ret = 0.0L;
    ExecuteCall(sig, reinterpret_cast<void*>(&aot_c_longdouble_mad), &ret, args);
    AOTFFI_CHECK(ret == 7.0L);
  }
}

void TestStackSpillsAndAlignment() {
  // 1. 16-byte stack alignment check on zero-stack and spilled-stack calls
  {
    TypeDesc t1[1] = {{.type = TypeKind::kInt32}};
    CallSignature sig0;
    AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kInt32}, t1, 1, false, sig0));
    int32_t seed = 20;
    void* a0[1] = {&seed};
    AbiWord ret0 = 0;
    ExecuteCall(sig0, reinterpret_cast<void*>(&aot_c_stack_align16_zero), &ret0, a0);
    AOTFFI_CHECK(static_cast<SignedAbiWord>(ret0) == 43);

    std::vector<TypeDesc> t9(8, TypeDesc{.type = TypeKind::kInt64});
    t9.push_back({.type = TypeKind::kInt32});
    CallSignature sig9;
    AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kInt64}, t9, t9.size(), false, sig9));
    int64_t vals[8] = {1, 2, 3, 4, 5, 6, 7, 8};
    void* a9[9] = {&vals[0], &vals[1], &vals[2], &vals[3], &vals[4], &vals[5], &vals[6], &vals[7], &seed};
    int64_t ret9 = 0;
    ExecuteCall(sig9, reinterpret_cast<void*>(&aot_c_stack_align16_spilled), &ret9, a9);
    AOTFFI_CHECK(ret9 == 36 + 43);
  }

  // 2. 33-argument dense scalar signature
  {
    std::vector<TypeDesc> types(33, TypeDesc{.type = TypeKind::kInt32});
    CallSignature sig;
    AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kInt32}, types, 33, false, sig));
    int32_t vals[33];
    void* ptrs[33];
    int32_t expected = 0;
    for (int i = 0; i < 33; ++i) {
      vals[i] = (i % 5) - 2;
      ptrs[i] = &vals[i];
      expected += (i + 1) * vals[i];
    }
    AbiWord ret = 0;
    ExecuteCall(sig, reinterpret_cast<void*>(&aot_c_sum_33_i32), &ret, ptrs);
    AOTFFI_CHECK(static_cast<SignedAbiWord>(ret) == expected);
  }
}

void TestAggregatesAndRegressionFixtures() {
  // 1. 8B Point, 16B Mixed (SysV INTEGER + SSE), HFA f32x4 & spilled f64x3
  {
    auto st_pt = std::make_shared<StructLayout>();
    st_pt->AddField(TypeKind::kInt32);
    st_pt->AddField(TypeKind::kInt32);
    st_pt->Finalize();
    TypeDesc pt_desc{.type = TypeKind::kStruct, .struct_info = st_pt.get()};

    CallSignature sig_sum;
    AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kInt32}, std::span(&pt_desc, 1), 1, false, sig_sum));
    AotTestPoint pt{17, -5};
    void* a_pt[1] = {&pt};
    AbiWord sum_ret = 0;
    ExecuteCall(sig_sum, reinterpret_cast<void*>(&aot_c_point_sum), &sum_ret, a_pt);
    AOTFFI_CHECK(static_cast<SignedAbiWord>(sum_ret) == 12);

    TypeDesc make_args[2] = {{.type = TypeKind::kInt32}, {.type = TypeKind::kInt32}};
    CallSignature sig_make;
    AOTFFI_CHECK(ClassifyCall(pt_desc, make_args, 2, false, sig_make));
    int32_t x = 99, y = -42;
    void* a_mk[2] = {&x, &y};
    AotTestPoint made{};
    ExecuteCall(sig_make, reinterpret_cast<void*>(&aot_c_point_make), &made, a_mk);
    AOTFFI_CHECK(made.x == 99 && made.y == -42);

    auto st_mix = std::make_shared<StructLayout>();
    st_mix->AddField(TypeKind::kInt32);
    st_mix->AddField(TypeKind::kDouble);
    st_mix->Finalize();
    TypeDesc mix_desc{.type = TypeKind::kStruct, .struct_info = st_mix.get()};
    TypeDesc mix_args[2] = {mix_desc, {.type = TypeKind::kInt32}};
    CallSignature sig_mix;
    AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kDouble}, mix_args, 2, false, sig_mix));
    AotTestMixed16 mv{7, 1.5};
    int32_t scale = 4;
    void* a_mix[2] = {&mv, &scale};
    double mix_ret = 0.0;
    ExecuteCall(sig_mix, reinterpret_cast<void*>(&aot_c_mixed16_eval), &mix_ret, a_mix);
    AOTFFI_CHECK(mix_ret == 76.0);

    auto arr_f4 = std::make_shared<ArrayLayout>(TypeKind::kFloat, 4);
    auto st_hfa4 = std::make_shared<StructLayout>();
    st_hfa4->AddArrayField(arr_f4);
    st_hfa4->Finalize();
    TypeDesc hfa4_desc{.type = TypeKind::kStruct, .struct_info = st_hfa4.get()};
    CallSignature sig_hfa4;
    AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kFloat}, std::span(&hfa4_desc, 1), 1, false, sig_hfa4));
    AotTestHfaF32x4 hv{{1.0f, 2.0f, 3.0f, 4.0f}};
    void* a_hfa[1] = {&hv};
    float hfa_ret = 0.0f;
    ExecuteCall(sig_hfa4, reinterpret_cast<void*>(&aot_c_hfa_f32x4_dot), &hfa_ret, a_hfa);
    AOTFFI_CHECK(hfa_ret == 30.0f);

    auto arr_d3 = std::make_shared<ArrayLayout>(TypeKind::kDouble, 3);
    auto st_hfa3 = std::make_shared<StructLayout>();
    st_hfa3->AddArrayField(arr_d3);
    st_hfa3->Finalize();
    std::vector<TypeDesc> spill_hfa_args(8, TypeDesc{.type = TypeKind::kDouble});
    spill_hfa_args.push_back({.type = TypeKind::kStruct, .struct_info = st_hfa3.get()});
    CallSignature sig_hfa3;
    AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kDouble}, spill_hfa_args, 9, false, sig_hfa3));
    double ds[8] = {1, 2, 3, 4, 5, 6, 7, 8};
    AotTestHfaF64x3 h3{{1.5, 2.5, 3.5}};
    void* a_h3[9] = {&ds[0], &ds[1], &ds[2], &ds[3], &ds[4], &ds[5], &ds[6], &ds[7], &h3};
    double h3_ret = 0.0;
    ExecuteCall(sig_hfa3, reinterpret_cast<void*>(&aot_c_hfa_f64x3_spilled), &h3_ret, a_h3);
    AOTFFI_CHECK(h3_ret == 36.0 + 15.0 + 50.0 + 105.0);
  }

  // 2. Odd-sized structs (5B, 15B), 33B mutation isolation, 4097B large scratch + errno preservation
  {
    auto st5 = std::make_shared<StructLayout>();
    st5->AddArrayField(std::make_shared<ArrayLayout>(TypeKind::kUint8, 5));
    st5->Finalize();
    TypeDesc d5{.type = TypeKind::kStruct, .struct_info = st5.get()};
    CallSignature sig5;
    AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kInt32}, std::span(&d5, 1), 1, false, sig5));
    AotTestBytes5 b5{{2, 3, 5, 7, 11}};
    void* a5[1] = {&b5};
    AbiWord r5 = 0;
    ExecuteCall(sig5, reinterpret_cast<void*>(&aot_c_bytes5_sum), &r5, a5);
    AOTFFI_CHECK(static_cast<SignedAbiWord>(r5) == 2 + 6 + 15 + 28 + 55);

    auto st33 = std::make_shared<StructLayout>();
    st33->AddArrayField(std::make_shared<ArrayLayout>(TypeKind::kUint8, 33));
    st33->Finalize();
    TypeDesc d33{.type = TypeKind::kStruct, .struct_info = st33.get()};
    TypeDesc mut_args[2] = {d33, {.type = TypeKind::kUint8}};
    CallSignature sig33;
    AOTFFI_CHECK(ClassifyCall(d33, mut_args, 2, false, sig33));
    AotTestBytes33 in33{};
    for (int i = 0; i < 33; ++i) {
      in33.b[i] = static_cast<uint8_t>(i + 10);
    }
    uint8_t mask = 0x5Au;
    void* a33[2] = {&in33, &mask};
    AotTestBytes33 out33{};
    ExecuteCall(sig33, reinterpret_cast<void*>(&aot_c_bytes33_mutate_copy), &out33, a33);
    for (int i = 0; i < 33; ++i) {
      AOTFFI_CHECK(in33.b[i] == static_cast<uint8_t>(i + 10));  // caller copy untouched!
      AOTFFI_CHECK(out33.b[i] == static_cast<uint8_t>((i + 10) ^ 0x5Au));
    }

    auto st4097 = std::make_shared<StructLayout>();
    st4097->AddArrayField(std::make_shared<ArrayLayout>(TypeKind::kUint8, 4097));
    st4097->Finalize();
    TypeDesc d4097[2] = {{.type = TypeKind::kStruct, .struct_info = st4097.get()}, {.type = TypeKind::kInt32}};
    CallSignature sig4097;
    AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kUint32}, d4097, 2, false, sig4097));
    auto big = std::make_unique<AotTestBytes4097>();
    std::memset(big.get(), 0, sizeof(*big));
    big->b[0] = 7;
    big->b[2048] = 13;
    big->b[4096] = 19;
    int32_t err_code = 42;
    void* a4097[2] = {big.get(), &err_code};
    errno = 0;
    AbiWord r4097 = 0;
    ExecuteCall(sig4097, reinterpret_cast<void*>(&aot_c_bytes4097_ends), &r4097, a4097);
    AOTFFI_CHECK(errno == 42);
    AOTFFI_CHECK(static_cast<uint32_t>(r4097) == 7u + 256u * 13u + 65536u * 19u);
  }

  // 3. NO_CLASS 16B over-aligned structs + 16B over-aligned single-double union (964 vs 604)
  {
    auto st_d16 = std::make_shared<StructLayout>();
    st_d16->SetMinimumAlignment(16);
    st_d16->AddField(TypeKind::kDouble);
    st_d16->Finalize();
    TypeDesc d16_desc{.type = TypeKind::kStruct, .struct_info = st_d16.get()};
    TypeDesc d16_args[2] = {{.type = TypeKind::kInt32}, d16_desc};
    CallSignature sig_d16;
    AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kDouble}, d16_args, 2, false, sig_d16));
    int32_t tag = 37;
    AotTestAligned16Double vd{};
    vd.d = 2.5;
    void* a_d16[2] = {&tag, &vd};
    double ret_d16 = 0.0;
    ExecuteCall(sig_d16, reinterpret_cast<void*>(&aot_c_aligned16_double_after_int), &ret_d16, a_d16);
    AOTFFI_CHECK(ret_d16 == 3702.5);

    auto st_i16 = std::make_shared<StructLayout>();
    st_i16->SetMinimumAlignment(16);
    st_i16->AddField(TypeKind::kInt32);
    st_i16->Finalize();
    TypeDesc i16_desc{.type = TypeKind::kStruct, .struct_info = st_i16.get()};
    TypeDesc i16_args[2] = {{.type = TypeKind::kInt32}, i16_desc};
    CallSignature sig_i16;
    AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kInt64}, i16_args, 2, false, sig_i16));
    int32_t tag_i = 41;
    AotTestAligned16Int vi{};
    vi.x = 19;
    void* a_i16[2] = {&tag_i, &vi};
    int64_t ret_i16 = 0;
    ExecuteCall(sig_i16, reinterpret_cast<void*>(&aot_c_aligned16_int_after_int), &ret_i16, a_i16);
    AOTFFI_CHECK(ret_i16 == 41019);

    auto un_d16 = std::make_shared<StructLayout>(true);
    un_d16->SetMinimumAlignment(16);
    un_d16->AddField(TypeKind::kDouble);
    un_d16->AddField(TypeKind::kDouble);
    un_d16->Finalize();
    TypeDesc u_desc{.type = TypeKind::kUnion, .struct_info = un_d16.get()};
    TypeDesc u_args[3] = {u_desc, {.type = TypeKind::kInt64}, {.type = TypeKind::kDouble}};
    CallSignature sig_u;
    AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kInt64}, u_args, 3, false, sig_u));
    AotTestAligned16Union uv{};
    uv.a = 2.5;
    int64_t gp_after = 7;
    double fp_after = 0.239;
    void* a_u[3] = {&uv, &gp_after, &fp_after};
    int64_t ret_u = 0;
    ExecuteCall(sig_u, reinterpret_cast<void*>(&aot_c_aligned16_union_abi), &ret_u, a_u);
    AOTFFI_CHECK(ret_u == 964);
    AOTFFI_CHECK(ret_u == aot_c_aligned16_union_abi_ref(2.5, 7, 0.239));
  }

#ifndef _MSC_VER
  // 4. 32-byte over-aligned struct & spilled HFA on POSIX targets
  {
    auto st_ov32 = std::make_shared<StructLayout>();
    st_ov32->SetMinimumAlignment(32);
    for (int i = 0; i < 4; ++i) {
      st_ov32->AddField(TypeKind::kInt64);
    }
    st_ov32->Finalize();
    std::vector<TypeDesc> ov_args(8, TypeDesc{.type = TypeKind::kInt64});
    ov_args.push_back({.type = TypeKind::kInt8});
    ov_args.push_back({.type = TypeKind::kStruct, .struct_info = st_ov32.get()});
    ov_args.push_back({.type = TypeKind::kInt32});
    CallSignature sig_ov;
    AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kInt64}, ov_args, ov_args.size(), false, sig_ov));
    int64_t regs[8] = {1, 2, 3, 4, 5, 6, 7, 8};
    int8_t odd = -5;
    AotTestOverAligned32 sv{{10, 20, 30, 40}};
    int32_t tail = 99;
    void* a_ov[11] = {&regs[0], &regs[1], &regs[2], &regs[3], &regs[4], &regs[5], &regs[6], &regs[7], &odd, &sv, &tail};
    int64_t ret_ov = 0;
    ExecuteCall(sig_ov, reinterpret_cast<void*>(&aot_c_overaligned32_call), &ret_ov, a_ov);
    AOTFFI_CHECK(ret_ov == 36 - 5 + 20 + 60 + 150 + 280 + 99);

    auto st_ov_hfa_inner = std::make_shared<StructLayout>();
    st_ov_hfa_inner->SetMinimumAlignment(32);
    st_ov_hfa_inner->AddArrayField(std::make_shared<ArrayLayout>(TypeKind::kDouble, 4));
    st_ov_hfa_inner->Finalize();
    auto st_ov_hfa = std::make_shared<StructLayout>();
    st_ov_hfa->AddField(TypeKind::kStruct, st_ov_hfa_inner);
    st_ov_hfa->Finalize();
    std::vector<TypeDesc> hfa_args(8, TypeDesc{.type = TypeKind::kDouble});
    hfa_args.push_back({.type = TypeKind::kFloat});
    hfa_args.push_back({.type = TypeKind::kStruct, .struct_info = st_ov_hfa.get()});
    CallSignature sig_ov_hfa;
    AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kDouble}, hfa_args, hfa_args.size(), false, sig_ov_hfa));
    double fregs[8] = {1, 2, 3, 4, 5, 6, 7, 8};
    float fodd = 0.5f;
    AotTestOverAligned32Hfa hv{{10, 20, 30, 40}};
    void* a_hfa[10] = {&fregs[0], &fregs[1], &fregs[2], &fregs[3], &fregs[4],
                       &fregs[5], &fregs[6], &fregs[7], &fodd,     &hv};
    double ret_hfa = 0.0;
    ExecuteCall(sig_ov_hfa, reinterpret_cast<void*>(&aot_c_overaligned32_hfa_spilled), &ret_hfa, a_hfa);
    AOTFFI_CHECK(ret_hfa == 546.5);
  }
#endif

  // 5. Variadic call
  {
    TypeDesc var_args[5] = {
      {.type = TypeKind::kInt32}, {.type = TypeKind::kInt32},  {.type = TypeKind::kDouble},
      {.type = TypeKind::kInt32}, {.type = TypeKind::kDouble},
    };
    CallSignature sig_var;
    AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kDouble}, var_args, 1, true, sig_var));
    int32_t cnt = 2, i0 = 10, i1 = -3;
    double d0 = 1.5, d1 = 2.25;
    void* a_var[5] = {&cnt, &i0, &d0, &i1, &d1};
    double ret_var = 0.0;
    ExecuteCall(sig_var, reinterpret_cast<void*>(&aot_c_variadic_mix), &ret_var, a_var);
    AOTFFI_CHECK(ret_var == 10.75);

    // Variadic call with HFA aggregates (both fixed before `...` and inside `...`)
    StructLayout st_f2;
    st_f2.AddArrayField(std::make_shared<ArrayLayout>(TypeKind::kFloat, 2));
    st_f2.Finalize();
    StructLayout st_d3;
    st_d3.AddArrayField(std::make_shared<ArrayLayout>(TypeKind::kDouble, 3));
    st_d3.Finalize();
    const TypeDesc var_agg_args[5] = {
      {.type = TypeKind::kStruct, .struct_info = &st_f2},
      {.type = TypeKind::kInt32},
      {.type = TypeKind::kStruct, .struct_info = &st_f2},
      {.type = TypeKind::kStruct, .struct_info = &st_d3},
      {.type = TypeKind::kInt32},
    };
    CallSignature sig_var_agg;
    AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kDouble}, var_agg_args, 2, true, sig_var_agg));
    AotTestHfaF32x2 f2_fixed{{1.5f, 2.0f}};
    int32_t fixed_tag = 7;
    AotTestHfaF32x2 f2_var{{3.0f, -1.0f}};
    AotTestHfaF64x3 d3_var{{2.0, 4.0, -3.0}};
    int32_t tail_v = 100;
    void* a_var_agg[5] = {&f2_fixed, &fixed_tag, &f2_var, &d3_var, &tail_v};
    double ret_var_agg = 0.0;
    ExecuteCall(sig_var_agg, reinterpret_cast<void*>(&aot_c_variadic_aggregates), &ret_var_agg, a_var_agg);
    AOTFFI_CHECK(ret_var_agg ==
                 1.5 * 2.0 + 2.0 * 3.0 + 7.0 + 3.0 * 5.0 - 1.0 * 7.0 + 2.0 * 11.0 + 4.0 * 13.0 - 3.0 * 17.0 + 100.0);
  }
}

void TestAggregateBoundaries() {
  auto words = std::make_shared<StructLayout>(false, AbiKind::kSysV);
  words->AddField(TypeKind::kUint64);
  words->AddField(TypeKind::kUint64);
  {
    AotTestWords p{11, 22};
    int zero = 0, tail = 33;
    std::array<TypeDesc, 9> types;
    types.fill({.type = TypeKind::kInt32});
    types[7] = {.type = TypeKind::kStruct, .struct_info = words.get()};
    void* args[] = {&zero, &zero, &zero, &zero, &zero, &zero, &zero, &p, &tail};
    CallSignature sig;
    AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kUint64}, types, 7, true, sig));
    uint64_t out = 0;
    ExecuteCall(sig, reinterpret_cast<void*>(&aot_c_variadic_words), &out, args);
    AOTFFI_CHECK(out == 154);
  }
  auto choice = std::make_shared<StructLayout>(true, AbiKind::kSysV);
  choice->AddField(TypeKind::kLongDouble);
  choice->AddField(TypeKind::kDouble);
  const auto check = [&]<class U>(bool words_first, [[maybe_unused]] U (*fn)(U, uint64_t)) {
    StructLayout layout(true, AbiKind::kSysV);
    if (words_first) {
      layout.AddField(TypeKind::kStruct, words);
    }
    layout.AddField(TypeKind::kUnion, choice);
    if (!words_first) {
      layout.AddField(TypeKind::kStruct, words);
    }
    const TypeDesc agg{.type = TypeKind::kUnion, .struct_info = &layout};
    const TypeDesc types[]{agg, {.type = TypeKind::kUint64}};
    CallSignature sig;
    CallbackSignature cb;
    AOTFFI_CHECK(ClassifyCall(agg, types, 2, false, sig, AbiKind::kSysV));
    AOTFFI_CHECK(sig.ret.kind == ReturnKind::kSretGp0 && sig.args[0].kind == ArgKind::kStackBytes);
    AOTFFI_CHECK(ClassifyCallback(TypeKind::kUint64, types, cb, AbiKind::kSysV));
    AOTFFI_CHECK(cb.args[0].kind == ArgKind::kStackBytes && cb.args[1].reg0 == 0);
    if constexpr (kHostAbi == AbiKind::kSysV) {
      U in{}, out{};
      in.words = {11, 22};
      uint64_t tag = 33;
      void* args[]{&in, &tag};
      const auto expected = fn(in, tag);
      ExecuteCall(sig, reinterpret_cast<void*>(fn), &out, args);
      AOTFFI_CHECK(out.words.a == expected.words.a && out.words.b == expected.words.b);
      SlotHandle handle;
      void* code = nullptr;
      AOTFFI_CHECK(AllocateCallbackSlot(handle, code));
      AOTFFI_CHECK(ActivateCallbackSlot(handle, {.sig = std::move(cb), .handler = [](void* ret, void** argv, void*) {
                                                   const auto v = LoadAs<U>(argv[0]);
                                                   StoreReturnWord(
                                                     ret, v.words.a + 2 * v.words.b + 3 * LoadAs<uint64_t>(argv[1]));
                                                 }}));
      AOTFFI_CHECK(reinterpret_cast<uint64_t (*)(U, uint64_t)>(code)(in, tag) == 154);
    }
  };
  check(true, &aot_c_words_first);
  check(false, &aot_c_choice_first);
}

void TestSpilledAlignedPair() {
  StructLayout pair;
  pair.SetMinimumAlignment(16);
  pair.AddField(TypeKind::kInt64);
  pair.AddField(TypeKind::kInt64);
  pair.Finalize();
  std::array<TypeDesc, 11> types;
  types.fill({.type = TypeKind::kInt64});
  types[8] = {.type = TypeKind::kInt32};
  types[9] = {.type = TypeKind::kStruct, .struct_info = &pair};
  CallSignature call;
  AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kInt64}, types, types.size(), false, call));
  int64_t regs[] = {1, 2, 3, 4, 5, 6, 7, 8};
  int32_t odd = 9;
  AotTestAligned16Pair p{31, 32};
  int64_t tail = 41;
  void* args[] = {regs, regs + 1, regs + 2, regs + 3, regs + 4, regs + 5, regs + 6, regs + 7, &odd, &p, &tail};
  int64_t result = 0;
  ExecuteCall(call, reinterpret_cast<void*>(&aot_c_spilled_pair), &result, args);
  const auto expected = aot_c_invoke_spilled_pair(&aot_c_spilled_pair);
  AOTFFI_CHECK(result == expected);

  CallbackSignature cb;
  AOTFFI_CHECK(ClassifyCallback(TypeKind::kInt64, types, cb));
  SlotHandle handle;
  void* code = nullptr;
  AOTFFI_CHECK(AllocateCallbackSlot(handle, code));
  AOTFFI_CHECK(ActivateCallbackSlot(
    handle, {.sig = std::move(cb), .handler = [](void* ret, void** argv, void*) {
               AOTFFI_CHECK(reinterpret_cast<uintptr_t>(argv[9]) % alignof(AotTestAligned16Pair) == 0);
               auto& value = *static_cast<const AotTestAligned16Pair*>(argv[9]);
               int64_t sum = LoadAs<int32_t>(argv[8]) + value.a + 10 * value.b + 100 * LoadAs<int64_t>(argv[10]);
               for (size_t i = 0; i < 8; ++i) {
                 sum += LoadAs<int64_t>(argv[i]);
               }
               StoreReturnWord(ret, sum);
             }}));
  AOTFFI_CHECK(aot_c_invoke_spilled_pair(reinterpret_cast<AotSpilledPairFn*>(code)) == expected);
  handle.reset();

  StructLayout outer_hfa;
  outer_hfa.SetMinimumAlignment(16);
  outer_hfa.AddArrayField(std::make_shared<ArrayLayout>(TypeKind::kFloat, 4));
  outer_hfa.Finalize();
  std::array<TypeDesc, 11> hfa_types;
  hfa_types.fill({.type = TypeKind::kDouble});
  hfa_types[8] = {.type = TypeKind::kFloat};
  hfa_types[9] = {.type = TypeKind::kStruct, .struct_info = &outer_hfa};
  hfa_types[10] = {.type = TypeKind::kDouble};
  CallSignature hfa_call;
  AOTFFI_CHECK(ClassifyCall({.type = TypeKind::kDouble}, hfa_types, hfa_types.size(), false, hfa_call));
  double dregs[] = {1, 2, 3, 4, 5, 6, 7, 8};
  float fodd = 0.5f;
  AotTestAligned16HfaF32x4 hval{{1.5f, 2.5f, 3.5f, 4.5f}};
  double dtail = 9.0;
  void* hfa_args[] = {dregs,     dregs + 1, dregs + 2, dregs + 3, dregs + 4, dregs + 5,
                      dregs + 6, dregs + 7, &fodd,     &hval,     &dtail};
  double hfa_result = 0.0;
  ExecuteCall(hfa_call, reinterpret_cast<void*>(&aot_c_spilled_aligned16_hfa), &hfa_result, hfa_args);
  const double hfa_expected = aot_c_invoke_spilled_aligned16_hfa(&aot_c_spilled_aligned16_hfa);
  AOTFFI_CHECK(hfa_result == hfa_expected);

  CallbackSignature hfa_cb;
  AOTFFI_CHECK(ClassifyCallback(TypeKind::kDouble, hfa_types, hfa_cb));
  SlotHandle hfa_handle;
  void* hfa_code = nullptr;
  AOTFFI_CHECK(AllocateCallbackSlot(hfa_handle, hfa_code));
  AOTFFI_CHECK(ActivateCallbackSlot(
    hfa_handle, {.sig = std::move(hfa_cb), .handler = [](void* ret, void** argv, void*) {
                   AOTFFI_CHECK(reinterpret_cast<uintptr_t>(argv[9]) % alignof(AotTestAligned16HfaF32x4) == 0);
                   const auto& hv = *static_cast<const AotTestAligned16HfaF32x4*>(argv[9]);
                   double sum = static_cast<double>(LoadAs<float>(argv[8])) + static_cast<double>(hv.v[0]) * 2.0 +
                                static_cast<double>(hv.v[1]) * 3.0 + static_cast<double>(hv.v[2]) * 5.0 +
                                static_cast<double>(hv.v[3]) * 7.0 + LoadAs<double>(argv[10]) * 10.0;
                   for (size_t i = 0; i < 8; ++i) {
                     sum += LoadAs<double>(argv[i]);
                   }
                   std::memcpy(ret, &sum, sizeof(sum));
                 }}));
  AOTFFI_CHECK(aot_c_invoke_spilled_aligned16_hfa(reinterpret_cast<AotSpilledAligned16HfaFn*>(hfa_code)) ==
               hfa_expected);
}

void TestVariadicFloatPrefix() {
  using K = TypeKind;
  const TypeDesc types[]{{K::kFloat}, {K::kInt32}, {K::kDouble}, {K::kDouble}};
  CallSignature sig;
  AOTFFI_CHECK(ClassifyCall({K::kDouble}, types, 2, true, sig) && sig.CanDirectFrame());
  float scale = -1.5f;
  int32_t count = 2;
  double x = 7.25, y = -2.0;
  const double expected = aot_c_scaled_varargs(scale, count, x, y);
  auto* fn = reinterpret_cast<void*>(&aot_c_scaled_varargs);
  void* args[]{&scale, &count, &x, &y};
  test::GuardedWord ret;
  AOTFFI_CHECK(test::Throws<std::invalid_argument>([&] { ExecuteCall(sig, nullptr, &ret.result, args); }));
  ExecuteCall(sig, fn, &ret.result, args);
  AOTFFI_CHECK(LoadAs<double>(&ret.result) == expected);
  ret.CheckBounds();

  DirectCallFrame df{};
  std::ranges::fill(df.frame.gp, ~AbiWord{0});
  InitDirectFrame(sig, df);
  const AbiWord count_word = static_cast<AbiWord>(count);
  std::memcpy(sig.DirectAt(df, 0), &scale, sizeof(scale));
  std::memcpy(sig.DirectAt(df, 1), &count_word, sizeof(count_word));
  std::memcpy(sig.DirectAt(df, 2), &x, sizeof(x));
  std::memcpy(sig.DirectAt(df, 3), &y, sizeof(y));
  if constexpr (kHostAbi == AbiKind::kWinArm64) {
    AOTFFI_CHECK(df.frame.gp[0] == std::bit_cast<uint32_t>(scale));
  }
  ret.result = 0;
  InvokeDirectFrame(sig, df, fn, &ret.result);
  AOTFFI_CHECK(LoadAs<double>(&ret.result) == expected);
  ret.CheckBounds();
}

template <class T>
void CheckAliasedValueCopies(const char* name, T (*fn)(T, T, uint8_t*, AotVisitCopiesFn*)) {
  using K = TypeKind;
  test::BeginCase(name);
  T source{};
  for (size_t i = 0; i < sizeof(source.b); ++i) {
    source.b[i] = static_cast<uint8_t>(3 + 37 * i);
  }
  AotVisitCopiesFn* visit = [](uint8_t* left, uint8_t* right, uint8_t* original, size_t n) {
    AOTFFI_CHECK(n == sizeof(T::b));
    AOTFFI_CHECK(left != right && left != original && right != original);
    for (size_t i = 0; i < n; ++i) {
      AOTFFI_CHECK(left[i] == original[i] && right[i] == original[i]);
      left[i] ^= 0x55;
      right[i] ^= 0xa3;
      original[i] = left[i];
    }
  };
  T reference = source;
  const T expected = fn(reference, reference, reference.b, visit);
  AOTFFI_CHECK(reference.b[0] == (3 ^ 0x55) && expected.b[0] == (3 ^ 0xa3));

  StructLayout layout;
  layout.AddArrayField(std::make_shared<ArrayLayout>(K::kUint8, sizeof(source.b)));
  const TypeDesc agg{K::kStruct, &layout};
  const TypeDesc types[]{agg, agg, {K::kPointer}, {K::kPointer}};
  CallSignature sig;
  AOTFFI_CHECK(ClassifyCall(agg, types, 4, false, sig));
  uint8_t* original = source.b;
  void* args[]{&source, &source, &original, &visit};
  T out{};
  ExecuteCall(sig, reinterpret_cast<void*>(fn), &out, args);
  AOTFFI_CHECK(std::ranges::equal(source.b, reference.b) && std::ranges::equal(out.b, expected.b));
  (void)fn(reference, reference, reference.b, visit);
  ExecuteCall(sig, reinterpret_cast<void*>(fn), nullptr, args);
  AOTFFI_CHECK(std::ranges::equal(source.b, reference.b));
}

void TestAliasedValueCopies() {
  CheckAliasedValueCopies("33-bytes", &aot_c_visit_pair33);
  CheckAliasedValueCopies("4097-bytes", &aot_c_visit_pair4097);
}

void TestDiscardedAlignedResult() {
  using K = TypeKind;
  StructLayout layout;
  layout.AddArrayField(std::make_shared<ArrayLayout>(K::kUint64, 256));
  layout.SetMinimumAlignment(alignof(AotTestAlignedResult));
  CallSignature sig;
  const TypeDesc arg{K::kPointer};
  AOTFFI_CHECK(ClassifyCall({K::kStruct, &layout}, {&arg, 1}, 1, false, sig));
  AOTFFI_CHECK(sig.ret.IsIndirect() && sig.ret.Alignment() == alignof(AotTestAlignedResult));
  std::array<uint32_t, 2> observed{};
  auto* p = observed.data();
  void* args[]{&p};
  errno = EDOM;
#ifdef _WIN32
  SetLastError(29);
#endif
  ExecuteCall(sig, reinterpret_cast<void*>(&aot_c_aligned_result), nullptr, args);
#ifdef _WIN32
  const auto last = GetLastError();
  AOTFFI_CHECK(last == 73 && observed[1] == 29);
#endif
  AOTFFI_CHECK(errno == ERANGE && observed[0] == EDOM);
}

template <size_t... I>
void CheckVariadicLongDouble(const char* name, std::index_sequence<I...>) {
  using K = TypeKind;
  test::BeginCase(name);
  constexpr auto n = sizeof...(I);
  int count = static_cast<int>(n);
  [[maybe_unused]] std::array<int, n> ints{static_cast<int>(I + 1)...};
  [[maybe_unused]] std::array<double, n> doubles{-static_cast<double>(I + 1)...};
  // La differenza è esatta e conserva un bit oltre la precisione di double sulle ABI con long double esteso.
  long double right = 1.0L + std::numeric_limits<long double>::epsilon(), left = 2 * right;
  int tag = -37;
  double tail = 37;
  const auto expected = aot_c_variadic_long_double(count, ints[I]..., doubles[I]..., left, tag, right, tail);
  AOTFFI_CHECK(expected == right);

  std::vector<TypeDesc> types(1 + n, TypeDesc{K::kInt32});
  types.insert(types.end(), n, TypeDesc{K::kDouble});
  types.insert(types.end(), {{K::kLongDouble}, {K::kInt32}, {K::kLongDouble}, {K::kDouble}});
  void* args[]{&count, &ints[I]..., &doubles[I]..., &left, &tag, &right, &tail};
  CallSignature sig;
  AOTFFI_CHECK(ClassifyCall({K::kLongDouble}, types, 1, true, sig));
  long double out = 0;
  ExecuteCall(sig, reinterpret_cast<void*>(&aot_c_variadic_long_double), &out, args);
  AOTFFI_CHECK(out == expected);
}

void TestVariadicLongDouble() {
  CheckVariadicLongDouble("no-prefix-pairs", std::make_index_sequence<0>{});
  CheckVariadicLongDouble("six-prefix-pairs", std::make_index_sequence<6>{});
  CheckVariadicLongDouble("nine-prefix-pairs", std::make_index_sequence<9>{});
}

void TestExternalScratchExecuteCall() {
  using K = TypeKind;

  // 1. Zero-scratch signature accepts empty span
  {
    const TypeDesc types[] = {{K::kInt32}, {K::kInt32}};
    CallSignature sig;
    AOTFFI_CHECK(ClassifyCall({K::kInt32}, types, 2, false, sig));
    const auto req = GetCallScratchRequirement(sig, nullptr);
    AOTFFI_CHECK(req.bytes == 0);
    int32_t x = 11, y = 31;
    AotTestPoint pt{x, y};
    StructLayout pt_layout;
    pt_layout.AddField(K::kInt32);
    pt_layout.AddField(K::kInt32);
    pt_layout.Finalize();
    const TypeDesc pt_arg[] = {TypeDesc::Struct(pt_layout)};
    AOTFFI_CHECK(ClassifyCall({K::kInt32}, pt_arg, 1, false, sig));
    AOTFFI_CHECK(GetCallScratchRequirement(sig, nullptr).bytes == 0);
    void* args[] = {&pt};
    int64_t ret = 0;
    ExecuteCall(sig, reinterpret_cast<void*>(&aot_c_point_sum), &ret, args, std::span<uint8_t>{});
    AOTFFI_CHECK(static_cast<int32_t>(ret) == 42);
  }

  // 2. Two aliased 4097B by-value copies + discarded indirect return via caller scratch
  {
    StructLayout layout;
    layout.AddArrayField(std::make_shared<ArrayLayout>(K::kUint8, sizeof(AotTestBytes4097::b)));
    layout.Finalize();
    const TypeDesc agg = TypeDesc::Struct(layout);
    const TypeDesc types[] = {agg, agg, {K::kPointer}, {K::kPointer}};
    CallSignature sig;
    AOTFFI_CHECK(ClassifyCall(agg, types, 4, false, sig));

    AotTestBytes4097 source{};
    for (size_t i = 0; i < sizeof(source.b); ++i) {
      source.b[i] = static_cast<uint8_t>(7 + 19 * i);
    }
    AotVisitCopiesFn* visit = [](uint8_t* left, uint8_t* right, uint8_t* original, size_t n) {
      AOTFFI_CHECK(n == sizeof(AotTestBytes4097::b));
      AOTFFI_CHECK(left != right && left != original && right != original);
      for (size_t i = 0; i < n; ++i) {
        left[i] ^= 0x55;
        right[i] ^= 0xa3;
        original[i] = left[i];
      }
    };
    AotTestBytes4097 ref = source;
    const AotTestBytes4097 expected = aot_c_visit_pair4097(ref, ref, ref.b, visit);

    uint8_t* original = source.b;
    void* args[] = {&source, &source, &original, &visit};
    AotTestBytes4097 out{};

    const auto req_out = GetCallScratchRequirement(sig, &out);
    AOTFFI_CHECK(req_out.bytes > kInlineCallScratchBytes);
    // Undersized / empty scratch must throw std::invalid_argument
    AOTFFI_CHECK(test::Throws<std::invalid_argument>(
      [&] { ExecuteCall(sig, reinterpret_cast<void*>(&aot_c_visit_pair4097), &out, args, std::span<uint8_t>{}); }));
    std::vector<uint8_t> too_small(req_out.bytes - 1);
    AOTFFI_CHECK(test::Throws<std::invalid_argument>(
      [&] { ExecuteCall(sig, reinterpret_cast<void*>(&aot_c_visit_pair4097), &out, args, too_small); }));

    std::vector<uint8_t> scratch(req_out.bytes + req_out.alignment);
    ExecuteCall(sig, reinterpret_cast<void*>(&aot_c_visit_pair4097), &out, args, scratch);
    AOTFFI_CHECK(std::ranges::equal(source.b, ref.b) && std::ranges::equal(out.b, expected.b));

    // Discarded return (ret == nullptr) requires larger scratch including indirect return tail
    const auto req_discard = GetCallScratchRequirement(sig, nullptr);
    AOTFFI_CHECK(req_discard.bytes > req_out.bytes);
    scratch.resize(req_discard.bytes + req_discard.alignment);
    (void)aot_c_visit_pair4097(ref, ref, ref.b, visit);
    ExecuteCall(sig, reinterpret_cast<void*>(&aot_c_visit_pair4097), nullptr, args, scratch);
    AOTFFI_CHECK(std::ranges::equal(source.b, ref.b));
  }

  // 3. Discarded 64-byte aligned indirect return + errno/GLE preservation
  {
    StructLayout layout;
    layout.AddArrayField(std::make_shared<ArrayLayout>(K::kUint64, 256));
    layout.SetMinimumAlignment(alignof(AotTestAlignedResult));
    layout.Finalize();
    CallSignature sig;
    const TypeDesc arg{K::kPointer};
    AOTFFI_CHECK(ClassifyCall(TypeDesc::Struct(layout), {&arg, 1}, 1, false, sig));
    const auto req = GetCallScratchRequirement(sig, nullptr);
    AOTFFI_CHECK(req.bytes > kInlineCallScratchBytes);
    std::vector<uint8_t> scratch(req.bytes + req.alignment);
    std::array<uint32_t, 2> observed{};
    auto* p = observed.data();
    void* args[] = {&p};
    errno = EDOM;
#ifdef _WIN32
    SetLastError(29);
#endif
    ExecuteCall(sig, reinterpret_cast<void*>(&aot_c_aligned_result), nullptr, args, scratch);
#ifdef _WIN32
    AOTFFI_CHECK(GetLastError() == 73 && observed[1] == 29);
#endif
    AOTFFI_CHECK(errno == ERANGE && observed[0] == EDOM);
  }
}

constexpr test::Group groups[] = {
  {"aggregate-boundaries", TestAggregateBoundaries},
  {"scalars-and-direct-frame", TestScalarsAndDirectFrame},
  {"stack-spills", TestStackSpillsAndAlignment},
  {"spilled-aligned-pair", TestSpilledAlignedPair},
  {"aggregate-regressions", TestAggregatesAndRegressionFixtures},
  {"variadic-float-prefix", TestVariadicFloatPrefix},
  {"aliased-value-copies", TestAliasedValueCopies},
  {"discarded-aligned-result", TestDiscardedAlignedResult},
  {"variadic-long-double", TestVariadicLongDouble},
  {"external-scratch", TestExternalScratchExecuteCall},
};

}  // namespace

const aotffi::test::Suite aotffi::test::suite{"calls", groups};
