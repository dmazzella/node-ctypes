#include "matrix_fixture.h"

#include <stdarg.h>

#define AOT_DEFINE_SCALAR(id, T, kind)                                                     \
  T aot_select_##id(int32_t selector, T left, double marker, T right) {                    \
    return ((selector == 37) == (marker == -7.5)) ? left : right;                          \
  }                                                                                        \
  T aot_drive_##id(AotScalar_##id* fn, int32_t selector, T left, double marker, T right) { \
    return fn(selector, left, marker, right);                                              \
  }
AOT_MATRIX_SCALARS(AOT_DEFINE_SCALAR)

void aot_matrix_store(int32_t* dest, int16_t delta, double scale) {
  *dest += (int32_t)(delta * scale);
}
int32_t aot_matrix_drive_store(void (*fn)(int32_t*, int16_t, double)) {
  int32_t result = 21;
  fn(&result, -3, 2);
  return result;
}

static uint64_t ticks = UINT64_C(0xe153a976ccdd0000);
void aot_matrix_tick(void) {
  ++ticks;
}
uint64_t aot_matrix_ticks(void) {
  return ticks;
}
AotArray_b17 aot_matrix_stamp(void) {
  AotArray_b17 result;
  for (size_t i = 0; i < sizeof(result.lane); ++i) {
    result.lane[i] = (uint8_t)(ticks + 13 * i);
  }
  return result;
}

#define AOT_TERM(T, i) ((int64_t)(4.0 * (double)v##i) * ((i) + 1))
#define AOT_VALUE(T, i) v##i
#define AOT_DEFINE_FIXED(n)                                                     \
  int64_t aot_fixed_##n(AOT_LANES_##n(AOT_LANE_PARAM)) {                        \
    const int64_t terms[] = {AOT_LANES_##n(AOT_TERM)};                          \
    int64_t sum = 0;                                                            \
    for (size_t i = 0; i < n; ++i)                                              \
      sum += terms[i];                                                          \
    return sum;                                                                 \
  }                                                                             \
  int64_t aot_drive_fixed_##n(AotFixed##n* fn, AOT_LANES_##n(AOT_LANE_PARAM)) { \
    return fn(AOT_LANES_##n(AOT_VALUE));                                        \
  }
AOT_MATRIX_ARITIES(AOT_DEFINE_FIXED)

#define AOT_DEFINE_AGG(id, T, n, kind)                                                                              \
  AotArray_##id aot_transform_##id(AOT_FP_PREFIX, AotArray_##id v, int32_t tag, double tail) {                      \
    const double bias = p0 + 2 * p1 + 3 * p2 + 4 * p3 + 5 * p4 + 6 * p5 + 7 * p6 + tag + tail;                      \
    for (size_t i = 0; i < n; ++i)                                                                                  \
      v.lane[i] = (T)((double)v.lane[i] + bias + (double)(i % 3));                                                  \
    return v;                                                                                                       \
  }                                                                                                                 \
  int64_t aot_drive_array_##id(AotInspect_##id* fn, const double p[7], AotArray_##id v, int32_t tag, double tail) { \
    return fn(p[0], p[1], p[2], p[3], p[4], p[5], p[6], v, tag, tail);                                              \
  }
AOT_MATRIX_BLOBS(AOT_DEFINE_AGG)
AOT_MATRIX_FLOAT_ARRAYS(AOT_DEFINE_AGG)
AOT_MATRIX_PACKED(AOT_DEFINE_AGG)

AotFloatInt
aot_after_six_gp(uint64_t a, uint64_t b, uint64_t c, uint64_t d, uint64_t e, uint64_t f, AotIntFloat v, double tail) {
  AotFloatInt out = {v.f + tail, v.i + a + 2 * b + 3 * c + 4 * d + 5 * e + 6 * f};
  return out;
}
AotIntFloat aot_after_eight_fp(AOT_FP_PREFIX, double p7, AotFloatInt v, uint64_t tail) {
  AotIntFloat out = {v.i ^ tail, v.f + p0 + 2 * p1 + 3 * p2 + 4 * p3 + 5 * p4 + 6 * p5 + 7 * p6 + 8 * p7};
  return out;
}

AotTagLast aot_flip_tag(AotTagFirst v, uint32_t tag, double delta) {
  AotTagLast result;
  result.tag = v.tag ^ tag;
  for (size_t i = 0; i < 3; i++) {
    result.lanes[i].a.a.x = v.lanes[2 - i].a.a.x + (float)delta;
  }
  return result;
}
AotTagFirst aot_flip_lanes(AotTagLast v, uint32_t tag, double delta) {
  AotTagFirst result;
  result.tag = v.tag + tag;
  for (size_t i = 0; i < 3; i++) {
    result.lanes[i].a.a.x = v.lanes[i].a.a.x - (float)delta;
  }
  return result;
}

#define AOT_DEFINE_VAR(id)                       \
  uint64_t aot_var_##id(unsigned lead, ...) {    \
    va_list ap;                                  \
    va_start(ap, lead);                          \
    uint64_t sum = lead;                         \
    for (unsigned i = 0; i < lead; ++i)          \
      sum = 131 * sum + va_arg(ap, uint64_t);    \
    AotArray_##id v = va_arg(ap, AotArray_##id); \
    const uint64_t tail = va_arg(ap, uint64_t);  \
    va_end(ap);                                  \
    for (size_t i = 0; i < sizeof(v.lane); ++i)  \
      sum = 131 * sum + v.lane[i];               \
    return sum ^ tail;                           \
  }
AOT_VAR_BLOBS(AOT_DEFINE_VAR)

static uint64_t var_digest(const char* fmt, va_list* ap, uint64_t value) {
  for (; *fmt; ++fmt) {
    uint64_t next;
    switch (*fmt) {
      case 'i':
        next = (uint64_t)va_arg(*ap, int);
        break;
      case 'u':
        next = va_arg(*ap, uint64_t);
        break;
      case 'd':
        next = (uint64_t)(int64_t)(4.0 * va_arg(*ap, double));
        break;
      default:
        return 0;
    }
    value = value * 131 + next;
  }
  return value;
}
uint64_t aot_matrix_var(const char* fmt, ...) {
  va_list ap;
  va_start(ap, fmt);
  uint64_t result = var_digest(fmt, &ap, 17);
  va_end(ap);
  return result;
}
uint64_t aot_matrix_var_prefix(int32_t tag, double scale, const char* fmt, ...) {
  va_list ap;
  va_start(ap, fmt);
  uint64_t result = var_digest(fmt, &ap, (uint64_t)(int64_t)(tag * scale));
  va_end(ap);
  return result;
}
