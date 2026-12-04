#include <cerrno>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <vector>

#include "aotffi/aotffi.h"
#include "c_fixture.h"

#define AOTFFI_CHECK(expr)                                                            \
  do {                                                                                \
    if (!(expr)) {                                                                    \
      std::fprintf(stderr, "CHECK FAILED at %s:%d: %s\n", __FILE__, __LINE__, #expr); \
      std::abort();                                                                   \
    }                                                                                 \
  } while (false)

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

}  // namespace

int main() {
  TestScalarsAndDirectFrame();
  TestStackSpillsAndAlignment();
  TestSpilledAlignedPair();
  TestAggregatesAndRegressionFixtures();
  std::puts("aotffi_test_calls: ALL TESTS PASSED");
  return 0;
}
