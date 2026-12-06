#include "c_fixture.h"

#include <errno.h>
#include <stdarg.h>
#include <string.h>
#ifdef _WIN32
#include <windows.h>
#endif

#if defined(__x86_64__) || defined(_M_X64)
#include <emmintrin.h>
#endif

int8_t aot_c_neg_i8(int8_t v) {
  return (int8_t)(-v);
}

uint8_t aot_c_u8_add(uint8_t a, uint8_t b) {
  return (uint8_t)(a + b);
}

int16_t aot_c_i16_sub(int16_t a, int16_t b) {
  return (int16_t)(a - b);
}

int64_t aot_c_extend_check(int8_t s8, uint8_t u8, int16_t s16, uint16_t u16, int32_t s32, uint32_t u32, bool flag) {
  return (int64_t)s8 + (int64_t)u8 + (int64_t)s16 + (int64_t)u16 + (int64_t)s32 + (int64_t)u32 + (flag ? 1000 : 0);
}

double aot_c_mixed_scalars(int32_t a, float b, int64_t c, double d, const char* s) {
  return (double)a + (double)b * 2.0 + (double)c * 0.5 + d * 4.0 + (double)strlen(s);
}

long double aot_c_longdouble_mad(long double a, long double b, int32_t c) {
  return a * b + (long double)c;
}

AotTestAlignedResult aot_c_aligned_result(uint32_t observed[2]) {
  AotTestAlignedResult out;
#ifdef _WIN32
  observed[1] = GetLastError();
#endif
  observed[0] = (uint32_t)errno;
  for (size_t i = 0; i < sizeof(out.words) / sizeof(out.words[0]); ++i) {
    out.words[i] = i + observed[0];
  }
  errno = ERANGE;
#ifdef _WIN32
  SetLastError(73);
#endif
  return out;
}

struct AotLocalAlign16 {
#if defined(_MSC_VER)
#pragma warning(push)
#pragma warning(disable : 4324)
#endif
  AOTFFI_TEST_ALIGN16 int32_t lanes[4];
#if defined(_MSC_VER)
#pragma warning(pop)
#endif
};

int32_t aot_c_stack_align16_zero(int32_t seed) {
  volatile struct AotLocalAlign16 box;
  if (((uintptr_t)&box & 15u) != 0) {
    return -1;
  }
#if defined(__x86_64__) || defined(_M_X64)
  __m128i vec = _mm_set_epi32(seed + 3, seed + 2, seed + 1, seed);
  _mm_store_si128((__m128i*)&box, vec);
#else
  box.lanes[0] = seed;
  box.lanes[1] = seed + 1;
  box.lanes[2] = seed + 2;
  box.lanes[3] = seed + 3;
#endif
  return box.lanes[0] + box.lanes[3];
}

int64_t aot_c_stack_align16_spilled(int64_t a0,
                                    int64_t a1,
                                    int64_t a2,
                                    int64_t a3,
                                    int64_t a4,
                                    int64_t a5,
                                    int64_t a6,
                                    int64_t a7,
                                    int32_t seed) {
  const int32_t aligned_sum = aot_c_stack_align16_zero(seed);
  if (aligned_sum < 0) {
    return -1;
  }
  return a0 + a1 + a2 + a3 + a4 + a5 + a6 + a7 + aligned_sum;
}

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
                         int32_t a32) {
  const int32_t vals[33] = {a0,  a1,  a2,  a3,  a4,  a5,  a6,  a7,  a8,  a9,  a10, a11, a12, a13, a14, a15, a16,
                            a17, a18, a19, a20, a21, a22, a23, a24, a25, a26, a27, a28, a29, a30, a31, a32};
  int32_t total = 0;
  for (int i = 0; i < 33; ++i) {
    total += (i + 1) * vals[i];
  }
  return total;
}

int32_t aot_c_point_sum(struct AotTestPoint p) {
  return p.x + p.y;
}

struct AotTestPoint aot_c_point_make(int32_t x, int32_t y) {
  struct AotTestPoint p = {x, y};
  return p;
}

union AotTestWordsFirst aot_c_words_first(union AotTestWordsFirst v, uint64_t tag) {
  v.words.a += tag;
  v.words.b ^= tag;
  return v;
}

union AotTestChoiceFirst aot_c_choice_first(union AotTestChoiceFirst v, uint64_t tag) {
  v.words.a += tag;
  v.words.b ^= tag;
  return v;
}

uint64_t aot_c_variadic_words(int a, int b, int c, int d, int e, int f, int g, ...) {
  va_list ap;
  va_start(ap, g);
  struct AotTestWords pair = va_arg(ap, struct AotTestWords);
  int tail = va_arg(ap, int);
  va_end(ap);
  return (uint64_t)(a + b + c + d + e + f + g + 3 * tail) + pair.a + 2 * pair.b;
}

double aot_c_mixed16_eval(struct AotTestMixed16 m, int32_t scale) {
  return (double)m.tag * 10.0 + m.value * (double)scale;
}

struct AotTestMixed16 aot_c_mixed16_make(int32_t tag, double value) {
  struct AotTestMixed16 m = {tag, value};
  return m;
}

float aot_c_hfa_f32x4_dot(struct AotTestHfaF32x4 h) {
  return h.v[0] * 1.0f + h.v[1] * 2.0f + h.v[2] * 3.0f + h.v[3] * 4.0f;
}

struct AotTestHfaF32x4 aot_c_hfa_f32x4_make(float base) {
  struct AotTestHfaF32x4 h = {{base, base + 1.0f, base + 2.0f, base + 3.0f}};
  return h;
}

double aot_c_hfa_f64x3_spilled(double d0,
                               double d1,
                               double d2,
                               double d3,
                               double d4,
                               double d5,
                               double d6,
                               double d7,
                               struct AotTestHfaF64x3 h) {
  return d0 + d1 + d2 + d3 + d4 + d5 + d6 + d7 + h.v[0] * 10.0 + h.v[1] * 20.0 + h.v[2] * 30.0;
}

int32_t aot_c_bytes5_sum(struct AotTestBytes5 v) {
  int32_t s = 0;
  for (int i = 0; i < 5; ++i) {
    s += (i + 1) * v.b[i];
  }
  return s;
}

struct AotTestBytes5 aot_c_bytes5_make(uint8_t seed) {
  struct AotTestBytes5 v;
  for (int i = 0; i < 5; ++i) {
    v.b[i] = (uint8_t)(seed + i);
  }
  return v;
}

int32_t aot_c_bytes15_sum(struct AotTestBytes15 v) {
  int32_t s = 0;
  for (int i = 0; i < 15; ++i) {
    s += (i + 1) * v.b[i];
  }
  return s;
}

struct AotTestBytes33 aot_c_bytes33_mutate_copy(struct AotTestBytes33 v, uint8_t xor_mask) {
  for (int i = 0; i < 33; ++i) {
    v.b[i] ^= xor_mask;
  }
  return v;
}

uint32_t aot_c_bytes4097_ends(struct AotTestBytes4097 v, int32_t set_err) {
  errno = set_err;
  return (uint32_t)v.b[0] + 256u * (uint32_t)v.b[2048] + 65536u * (uint32_t)v.b[4096];
}

struct AotTestBytes33 aot_c_visit_pair33(struct AotTestBytes33 left,
                                         struct AotTestBytes33 right,
                                         uint8_t* original,
                                         AotVisitCopiesFn* visit) {
  visit(left.b, right.b, original, sizeof(left.b));
  return right;
}

struct AotTestBytes4097 aot_c_visit_pair4097(struct AotTestBytes4097 left,
                                             struct AotTestBytes4097 right,
                                             uint8_t* original,
                                             AotVisitCopiesFn* visit) {
  visit(left.b, right.b, original, sizeof(left.b));
  return right;
}

double aot_c_aligned16_double_after_int(int32_t tag, AotTestAligned16Double v) {
  return (double)tag * 100.0 + v.d;
}

AotTestAligned16Double aot_c_aligned16_double_make(double d) {
  AotTestAligned16Double v;
  memset(&v, 0, sizeof(v));
  v.d = d;
  return v;
}

int64_t aot_c_aligned16_int_after_int(int32_t tag, AotTestAligned16Int v) {
  return (int64_t)tag * 1000 + v.x;
}

AotTestAligned16Int aot_c_aligned16_int_make(int32_t x) {
  AotTestAligned16Int v;
  memset(&v, 0, sizeof(v));
  v.x = x;
  return v;
}

int64_t aot_c_spilled_pair(int64_t a,
                           int64_t b,
                           int64_t c,
                           int64_t d,
                           int64_t e,
                           int64_t f,
                           int64_t g,
                           int64_t h,
                           int32_t odd,
                           AotTestAligned16Pair pair,
                           int64_t tail) {
  return a + b + c + d + e + f + g + h + odd + pair.a + 10 * pair.b + 100 * tail;
}

int64_t aot_c_invoke_spilled_pair(AotSpilledPairFn* fn) {
  AotTestAligned16Pair pair = {31, 32};
  return fn(1, 2, 3, 4, 5, 6, 7, 8, 9, pair, 41);
}

int64_t aot_c_drive_spilled_bytes(AotSpilledBytesFn* fn) {
  struct AotTestBytes33 value;
  for (size_t i = 0; i < sizeof(value.b); ++i) {
    value.b[i] = (uint8_t)(5 + 3 * i);
  }
  return fn(1, 2, 3, 4, 5, 6, 7, 8, value, -19);
}

double aot_c_scaled_varargs(float scale, int32_t count, ...) {
  va_list ap;
  va_start(ap, count);
  double result = 0;
  for (int32_t i = 0; i < count; ++i) {
    result += (i + 1) * va_arg(ap, double);
  }
  va_end(ap);
  return scale * result;
}

int64_t aot_c_aligned16_union_abi(AotTestAligned16Union u, int64_t gp_after, double fp_after) {
  return (int64_t)(u.a * 10.0) + gp_after * 100 + (int64_t)(fp_after * 1000.0);
}

int64_t aot_c_aligned16_union_abi_ref(double a, int64_t gp_after, double fp_after) {
  AotTestAligned16Union u;
  memset(&u, 0, sizeof(u));
  u.a = a;
  int64_t (*volatile fn)(AotTestAligned16Union, int64_t, double) = aot_c_aligned16_union_abi;
  return fn(u, gp_after, fp_after);
}

AotTestAligned16Union aot_c_aligned16_union_make(double a) {
  AotTestAligned16Union u;
  memset(&u, 0, sizeof(u));
  u.a = a;
  return u;
}

double aot_c_spilled_aligned16_hfa(double d0,
                                   double d1,
                                   double d2,
                                   double d3,
                                   double d4,
                                   double d5,
                                   double d6,
                                   double d7,
                                   float odd,
                                   AotTestAligned16HfaF32x4 h,
                                   double tail) {
  return d0 + d1 + d2 + d3 + d4 + d5 + d6 + d7 + (double)odd + (double)h.v[0] * 2.0 + (double)h.v[1] * 3.0 +
         (double)h.v[2] * 5.0 + (double)h.v[3] * 7.0 + tail * 10.0;
}

double aot_c_invoke_spilled_aligned16_hfa(AotSpilledAligned16HfaFn* fn) {
  AotTestAligned16HfaF32x4 h = {{1.5f, 2.5f, 3.5f, 4.5f}};
  return fn(1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 0.5f, h, 9.0);
}

#ifndef _MSC_VER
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
                                 int32_t tail) {
  if (((uintptr_t)&s & 31u) != 0) {
    return -1;
  }
  return a0 + a1 + a2 + a3 + a4 + a5 + a6 + a7 + odd + s.v[0] * 2 + s.v[1] * 3 + s.v[2] * 5 + s.v[3] * 7 + tail;
}

double aot_c_overaligned32_hfa_spilled(double d0,
                                       double d1,
                                       double d2,
                                       double d3,
                                       double d4,
                                       double d5,
                                       double d6,
                                       double d7,
                                       float odd,
                                       struct AotTestOverAligned32Hfa h) {
  if (((uintptr_t)&h & 31u) != 0) {
    return -1.0;
  }
  return d0 + d1 + d2 + d3 + d4 + d5 + d6 + d7 + odd + h.v[0] * 2.0 + h.v[1] * 3.0 + h.v[2] * 5.0 + h.v[3] * 7.0;
}

double aot_c_invoke_cb_overaligned32_hfa(double (*cb)(int32_t, struct AotTestOverAligned32Hfa),
                                         int32_t tag,
                                         double seed) {
  struct AotTestOverAligned32Hfa h;
  memset(&h, 0, sizeof(h));
  h.v[0] = seed;
  h.v[1] = seed + 1.0;
  h.v[2] = seed + 2.0;
  h.v[3] = seed + 3.0;
  return cb(tag, h);
}

struct AotTestOverAligned32Hfa aot_c_invoke_cb_ret_overaligned32_hfa(struct AotTestOverAligned32Hfa (*cb)(double),
                                                                     double seed) {
  return cb(seed);
}
#endif

double aot_c_variadic_mix(int32_t count, ...) {
  va_list ap;
  va_start(ap, count);
  double sum = 0.0;
  for (int32_t i = 0; i < count; ++i) {
    int32_t iv = va_arg(ap, int32_t);
    double dv = va_arg(ap, double);
    sum += (double)iv + dv;
  }
  va_end(ap);
  return sum;
}

long double aot_c_variadic_long_double(int count, ...) {
  va_list ap;
  va_start(ap, count);
  long double bias = 0;
  for (int i = 0; i < count; ++i) {
    bias += (i + 1) * va_arg(ap, int);
  }
  for (int i = 0; i < count; ++i) {
    bias += (i + 1) * va_arg(ap, double);
  }
  const long double left = va_arg(ap, long double);
  const int tag = va_arg(ap, int);
  const long double right = va_arg(ap, long double);
  const double tail = va_arg(ap, double);
  va_end(ap);
  return (left - right) + (bias + tag + tail);
}

double aot_c_variadic_aggregates(struct AotTestHfaF32x2 fixed_f2, int32_t tag, ...) {
  va_list ap;
  va_start(ap, tag);
  struct AotTestHfaF32x2 var_f2 = va_arg(ap, struct AotTestHfaF32x2);
  struct AotTestHfaF64x3 var_d3 = va_arg(ap, struct AotTestHfaF64x3);
  int32_t tail = va_arg(ap, int32_t);
  va_end(ap);
  return (double)fixed_f2.v[0] * 2.0 + (double)fixed_f2.v[1] * 3.0 + (double)tag + (double)var_f2.v[0] * 5.0 +
         (double)var_f2.v[1] * 7.0 + var_d3.v[0] * 11.0 + var_d3.v[1] * 13.0 + var_d3.v[2] * 17.0 + (double)tail;
}

int32_t aot_c_invoke_cb_i32(int32_t (*cb)(int32_t, int32_t), int32_t a, int32_t b) {
  return cb(a, b);
}

double aot_c_invoke_cb_mixed(double (*cb)(int32_t, double, struct AotTestPoint, struct AotTestHfaF32x4),
                             int32_t a,
                             double b) {
  struct AotTestPoint pt = {a + 10, a + 20};
  struct AotTestHfaF32x4 hfa = {{1.5f, 2.5f, 3.5f, 4.5f}};
  return cb(a, b, pt, hfa);
}

double aot_c_invoke_cb_aligned16_double(double (*cb)(int32_t, AotTestAligned16Double), int32_t tag, double d) {
  AotTestAligned16Double v;
  memset(&v, 0, sizeof(v));
  v.d = d;
  return cb(tag, v);
}

int64_t aot_c_invoke_cb_aligned16_union(int64_t (*cb)(AotTestAligned16Union, int64_t, double),
                                        double a,
                                        int64_t gp_after,
                                        double fp_after) {
  AotTestAligned16Union u;
  memset(&u, 0, sizeof(u));
  u.a = a;
  return cb(u, gp_after, fp_after);
}

int64_t aot_c_invoke_cb_20_args(AotTwentyArgsFn* cb, int32_t base) {
  return cb(base + 1, base + 2, base + 3, base + 4, base + 5, base + 6, base + 7, base + 8, base + 9, base + 10, 0.5,
            1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5, 9.5);
}

int64_t aot_c_invoke_cb_bytes33(int64_t (*cb)(struct AotTestBytes33, int32_t), uint8_t seed, int32_t bonus) {
  struct AotTestBytes33 v;
  for (int i = 0; i < 33; ++i) {
    v.b[i] = (uint8_t)(seed + i);
  }
  const int64_t out = cb(v, bonus);
  for (int i = 0; i < 33; ++i) {
    if (v.b[i] != (uint8_t)(seed + i)) {
      return -999999;
    }
  }
  return out;
}

struct AotTestPoint aot_c_invoke_cb_ret_point(struct AotTestPoint (*cb)(int32_t, int32_t), int32_t x, int32_t y) {
  return cb(x, y);
}

struct AotTestBytes5 aot_c_invoke_cb_ret_bytes5(struct AotTestBytes5 (*cb)(uint8_t), uint8_t seed) {
  return cb(seed);
}

struct AotTestWords aot_c_invoke_cb_ret_words(struct AotTestWords (*cb)(uint64_t, uint64_t), uint64_t a, uint64_t b) {
  return cb(a, b);
}

struct AotTestMixed16 aot_c_invoke_cb_ret_mixed16(struct AotTestMixed16 (*cb)(int32_t, double),
                                                  int32_t tag,
                                                  double val) {
  return cb(tag, val);
}

struct AotTestHfaF32x4 aot_c_invoke_cb_ret_hfa_f32x4(struct AotTestHfaF32x4 (*cb)(float), float base) {
  return cb(base);
}

struct AotTestHfaF64x3 aot_c_invoke_cb_ret_hfa_f64x3(struct AotTestHfaF64x3 (*cb)(double, double), double a, double b) {
  return cb(a, b);
}

struct AotTestBytes33 aot_c_invoke_cb_ret_bytes33(struct AotTestBytes33 (*cb)(uint8_t, int32_t, double),
                                                  uint8_t seed,
                                                  int32_t bonus,
                                                  double extra) {
  return cb(seed, bonus, extra);
}

long double aot_c_invoke_cb_ret_long_double(long double (*cb)(long double, int32_t), long double a, int32_t b) {
  return cb(a, b);
}

union AotTestWordsFirst aot_c_invoke_cb_ret_union(union AotTestWordsFirst (*cb)(uint64_t, uint64_t),
                                                  uint64_t a,
                                                  uint64_t b) {
  return cb(a, b);
}
