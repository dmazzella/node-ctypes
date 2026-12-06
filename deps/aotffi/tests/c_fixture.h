#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <wchar.h>

#ifdef __cplusplus
extern "C" {
#endif

#if defined(_MSC_VER)
#pragma warning(push)
#pragma warning(disable : 4324)
#endif

#if defined(_MSC_VER) && !defined(__clang__)
#define AOTFFI_TEST_ALIGN16 __declspec(align(16))
typedef __declspec(align(16)) struct {
  double d;
} AotTestAligned16Double;
typedef __declspec(align(16)) struct {
  int32_t x;
} AotTestAligned16Int;
typedef __declspec(align(16)) struct {
  int64_t a, b;
} AotTestAligned16Pair;
typedef __declspec(align(16)) union {
  double a;
  double b;
} AotTestAligned16Union;
typedef __declspec(align(16)) struct {
  float v[4];
} AotTestAligned16HfaF32x4;
#else
#ifdef __cplusplus
#define AOTFFI_TEST_ALIGN16 alignas(16)
#define AOTFFI_TEST_ALIGN32 alignas(32)
#else
#define AOTFFI_TEST_ALIGN16 _Alignas(16)
#define AOTFFI_TEST_ALIGN32 _Alignas(32)
#endif
typedef struct __attribute__((aligned(16))) {
  double d;
} AotTestAligned16Double;
typedef struct __attribute__((aligned(16))) {
  int32_t x;
} AotTestAligned16Int;
typedef struct __attribute__((aligned(16))) {
  int64_t a, b;
} AotTestAligned16Pair;
typedef union __attribute__((aligned(16))) {
  double a;
  double b;
} AotTestAligned16Union;
typedef struct __attribute__((aligned(16))) {
  float v[4];
} AotTestAligned16HfaF32x4;
#endif

#if defined(_MSC_VER)
#pragma warning(pop)
#endif

struct AotTestPoint {
  int32_t x;
  int32_t y;
};

#if defined(_MSC_VER)
typedef __declspec(align(64)) struct {
#else
typedef struct __attribute__((aligned(64))) {
#endif
  uint64_t words[256];
} AotTestAlignedResult;
AotTestAlignedResult aot_c_aligned_result(uint32_t observed[2]);

struct AotTestMixed16 {
  int32_t tag;
  double value;
};

struct AotTestHfaF32x2 {
  float v[2];
};

struct AotTestHfaF32x4 {
  float v[4];
};

struct AotTestHfaF64x3 {
  double v[3];
};

struct AotTestBytes5 {
  uint8_t b[5];
};

struct AotTestBytes15 {
  uint8_t b[15];
};

struct AotTestBytes33 {
  uint8_t b[33];
};

struct AotTestBytes4097 {
  uint8_t b[4097];
};

struct AotTestWords {
  uint64_t a, b;
};
union AotTestLdChoice {
  long double ld;
  double d;
};
union AotTestWordsFirst {
  struct AotTestWords words;
  union AotTestLdChoice choice;
};
union AotTestChoiceFirst {
  union AotTestLdChoice choice;
  struct AotTestWords words;
};
union AotTestWordsFirst aot_c_words_first(union AotTestWordsFirst v, uint64_t tag);
union AotTestChoiceFirst aot_c_choice_first(union AotTestChoiceFirst v, uint64_t tag);
uint64_t aot_c_variadic_words(int a, int b, int c, int d, int e, int f, int g, ...);

// Scalar & sign/zero-extension fixtures
int8_t aot_c_neg_i8(int8_t v);
uint8_t aot_c_u8_add(uint8_t a, uint8_t b);
int16_t aot_c_i16_sub(int16_t a, int16_t b);
int64_t aot_c_extend_check(int8_t s8, uint8_t u8, int16_t s16, uint16_t u16, int32_t s32, uint32_t u32, bool flag);
double aot_c_mixed_scalars(int32_t a, float b, int64_t c, double d, const char* s);
long double aot_c_longdouble_mad(long double a, long double b, int32_t c);

// Stack spill, 16-byte stack alignment & > 4 KiB stack probing
int32_t aot_c_stack_align16_zero(int32_t seed);
int64_t aot_c_stack_align16_spilled(int64_t a0,
                                    int64_t a1,
                                    int64_t a2,
                                    int64_t a3,
                                    int64_t a4,
                                    int64_t a5,
                                    int64_t a6,
                                    int64_t a7,
                                    int32_t seed);
int32_t aot_c_sum_33_i32(int32_t a0,
                         int32_t a1,
                         int32_t a2,
                         int32_t a3,
                         int32_t a4,
                         int32_t a5,
                         int32_t a6,
                         int32_t a7,
                         int32_t a8,
                         int32_t a9,
                         int32_t a10,
                         int32_t a11,
                         int32_t a12,
                         int32_t a13,
                         int32_t a14,
                         int32_t a15,
                         int32_t a16,
                         int32_t a17,
                         int32_t a18,
                         int32_t a19,
                         int32_t a20,
                         int32_t a21,
                         int32_t a22,
                         int32_t a23,
                         int32_t a24,
                         int32_t a25,
                         int32_t a26,
                         int32_t a27,
                         int32_t a28,
                         int32_t a29,
                         int32_t a30,
                         int32_t a31,
                         int32_t a32);

// Aggregates by value (small, mixed SysV, HFA, indirect, 4 KiB+, mutation isolation)
int32_t aot_c_point_sum(struct AotTestPoint p);
struct AotTestPoint aot_c_point_make(int32_t x, int32_t y);
double aot_c_mixed16_eval(struct AotTestMixed16 m, int32_t scale);
struct AotTestMixed16 aot_c_mixed16_make(int32_t tag, double value);
float aot_c_hfa_f32x4_dot(struct AotTestHfaF32x4 h);
struct AotTestHfaF32x4 aot_c_hfa_f32x4_make(float base);
double aot_c_hfa_f64x3_spilled(double d0,
                               double d1,
                               double d2,
                               double d3,
                               double d4,
                               double d5,
                               double d6,
                               double d7,
                               struct AotTestHfaF64x3 h);
int32_t aot_c_bytes5_sum(struct AotTestBytes5 v);
struct AotTestBytes5 aot_c_bytes5_make(uint8_t seed);
int32_t aot_c_bytes15_sum(struct AotTestBytes15 v);
struct AotTestBytes33 aot_c_bytes33_mutate_copy(struct AotTestBytes33 v, uint8_t xor_mask);
uint32_t aot_c_bytes4097_ends(struct AotTestBytes4097 v, int32_t set_err);
typedef void AotVisitCopiesFn(uint8_t* left, uint8_t* right, uint8_t* original, size_t count);
struct AotTestBytes33 aot_c_visit_pair33(struct AotTestBytes33 left,
                                         struct AotTestBytes33 right,
                                         uint8_t* original,
                                         AotVisitCopiesFn* visit);
struct AotTestBytes4097 aot_c_visit_pair4097(struct AotTestBytes4097 left,
                                             struct AotTestBytes4097 right,
                                             uint8_t* original,
                                             AotVisitCopiesFn* visit);

// Over-aligned NO_CLASS & union HFA tail-padding regression fixtures
double aot_c_aligned16_double_after_int(int32_t tag, AotTestAligned16Double v);
AotTestAligned16Double aot_c_aligned16_double_make(double d);
int64_t aot_c_aligned16_int_after_int(int32_t tag, AotTestAligned16Int v);
AotTestAligned16Int aot_c_aligned16_int_make(int32_t x);
typedef int64_t AotSpilledPairFn(int64_t,
                                 int64_t,
                                 int64_t,
                                 int64_t,
                                 int64_t,
                                 int64_t,
                                 int64_t,
                                 int64_t,
                                 int32_t,
                                 AotTestAligned16Pair,
                                 int64_t);
AotSpilledPairFn aot_c_spilled_pair;
int64_t aot_c_invoke_spilled_pair(AotSpilledPairFn* fn);
typedef int64_t AotSpilledBytesFn(int32_t,
                                  int32_t,
                                  int32_t,
                                  int32_t,
                                  int32_t,
                                  int32_t,
                                  int32_t,
                                  int32_t,
                                  struct AotTestBytes33,
                                  int32_t);
int64_t aot_c_drive_spilled_bytes(AotSpilledBytesFn* fn);
double aot_c_scaled_varargs(float scale, int32_t count, ...);
int64_t aot_c_aligned16_union_abi(AotTestAligned16Union u, int64_t gp_after, double fp_after);
int64_t aot_c_aligned16_union_abi_ref(double a, int64_t gp_after, double fp_after);
AotTestAligned16Union aot_c_aligned16_union_make(double a);
typedef double AotSpilledAligned16HfaFn(double,
                                        double,
                                        double,
                                        double,
                                        double,
                                        double,
                                        double,
                                        double,
                                        float,
                                        AotTestAligned16HfaF32x4,
                                        double);
AotSpilledAligned16HfaFn aot_c_spilled_aligned16_hfa;
double aot_c_invoke_spilled_aligned16_hfa(AotSpilledAligned16HfaFn* fn);

#ifndef _MSC_VER
struct AotTestOverAligned32 {
  AOTFFI_TEST_ALIGN32 int64_t v[4];
};
struct AotTestOverAligned32Hfa {
  AOTFFI_TEST_ALIGN32 double v[4];
};

int64_t aot_c_overaligned32_call(int64_t a0,
                                 int64_t a1,
                                 int64_t a2,
                                 int64_t a3,
                                 int64_t a4,
                                 int64_t a5,
                                 int64_t a6,
                                 int64_t a7,
                                 int8_t odd,
                                 struct AotTestOverAligned32 s,
                                 int32_t tail);
double aot_c_overaligned32_hfa_spilled(double d0,
                                       double d1,
                                       double d2,
                                       double d3,
                                       double d4,
                                       double d5,
                                       double d6,
                                       double d7,
                                       float odd,
                                       struct AotTestOverAligned32Hfa h);
double aot_c_invoke_cb_overaligned32_hfa(double (*cb)(int32_t, struct AotTestOverAligned32Hfa),
                                         int32_t tag,
                                         double seed);
struct AotTestOverAligned32Hfa aot_c_invoke_cb_ret_overaligned32_hfa(struct AotTestOverAligned32Hfa (*cb)(double),
                                                                     double seed);
#endif

// Variadic C functions
double aot_c_variadic_mix(int32_t count, ...);
long double aot_c_variadic_long_double(int count, ...);
double aot_c_variadic_aggregates(struct AotTestHfaF32x2 fixed_f2, int32_t tag, ...);

// C callers that invoke aotffi callback pointers
int32_t aot_c_invoke_cb_i32(int32_t (*cb)(int32_t, int32_t), int32_t a, int32_t b);
double aot_c_invoke_cb_mixed(double (*cb)(int32_t, double, struct AotTestPoint, struct AotTestHfaF32x4),
                             int32_t a,
                             double b);
double aot_c_invoke_cb_aligned16_double(double (*cb)(int32_t, AotTestAligned16Double), int32_t tag, double d);
int64_t aot_c_invoke_cb_aligned16_union(int64_t (*cb)(AotTestAligned16Union, int64_t, double),
                                        double a,
                                        int64_t gp_after,
                                        double fp_after);
typedef int64_t AotTwentyArgsFn(int32_t,
                                int32_t,
                                int32_t,
                                int32_t,
                                int32_t,
                                int32_t,
                                int32_t,
                                int32_t,
                                int32_t,
                                int32_t,
                                double,
                                double,
                                double,
                                double,
                                double,
                                double,
                                double,
                                double,
                                double,
                                double);
int64_t aot_c_invoke_cb_20_args(AotTwentyArgsFn* cb, int32_t base);
int64_t aot_c_invoke_cb_bytes33(int64_t (*cb)(struct AotTestBytes33, int32_t), uint8_t seed, int32_t bonus);

// C callers that invoke callbacks returning aggregates by value
struct AotTestPoint aot_c_invoke_cb_ret_point(struct AotTestPoint (*cb)(int32_t, int32_t), int32_t x, int32_t y);
struct AotTestBytes5 aot_c_invoke_cb_ret_bytes5(struct AotTestBytes5 (*cb)(uint8_t), uint8_t seed);
struct AotTestWords aot_c_invoke_cb_ret_words(struct AotTestWords (*cb)(uint64_t, uint64_t), uint64_t a, uint64_t b);
struct AotTestMixed16 aot_c_invoke_cb_ret_mixed16(struct AotTestMixed16 (*cb)(int32_t, double),
                                                  int32_t tag,
                                                  double val);
struct AotTestHfaF32x4 aot_c_invoke_cb_ret_hfa_f32x4(struct AotTestHfaF32x4 (*cb)(float), float base);
struct AotTestHfaF64x3 aot_c_invoke_cb_ret_hfa_f64x3(struct AotTestHfaF64x3 (*cb)(double, double), double a, double b);
struct AotTestBytes33 aot_c_invoke_cb_ret_bytes33(struct AotTestBytes33 (*cb)(uint8_t, int32_t, double),
                                                  uint8_t seed,
                                                  int32_t bonus,
                                                  double extra);
long double aot_c_invoke_cb_ret_long_double(long double (*cb)(long double, int32_t), long double a, int32_t b);
union AotTestWordsFirst aot_c_invoke_cb_ret_union(union AotTestWordsFirst (*cb)(uint64_t, uint64_t),
                                                  uint64_t a,
                                                  uint64_t b);

#ifdef __cplusplus
}  // extern "C"
#endif
