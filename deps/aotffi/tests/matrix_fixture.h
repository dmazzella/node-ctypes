#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

// clang-format off
#define AOT_MATRIX_SCALARS(X) \
  X(i8, int8_t, kInt8)       X(u8, uint8_t, kUint8) \
  X(i16, int16_t, kInt16)    X(u16, uint16_t, kUint16) \
  X(i32, int32_t, kInt32)    X(u32, uint32_t, kUint32) \
  X(i64, int64_t, kInt64)    X(u64, uint64_t, kUint64) \
  X(slong, long, kLong)      X(ulong, unsigned long, kULong) \
  X(size, size_t, kSizeT)    X(ssize, ptrdiff_t, kSSizeT) \
  X(character, char, kChar)  X(wide_char, wchar_t, kWChar) \
  X(boolean, bool, kBool)    X(ptr, void*, kPointer) \
  X(f32, float, kFloat)      X(f64, double, kDouble)   X(ld, long double, kLongDouble) \
  X(text, const char*, kString)  X(wide_text, const wchar_t*, kWString)
// clang-format on

#define AOT_DECLARE_SCALAR(id, T, kind)            \
  typedef T AotScalar_##id(int32_t, T, double, T); \
  AotScalar_##id aot_select_##id;                  \
  T aot_drive_##id(AotScalar_##id* fn, int32_t selector, T left, double marker, T right);
AOT_MATRIX_SCALARS(AOT_DECLARE_SCALAR)
#undef AOT_DECLARE_SCALAR

void aot_matrix_store(int32_t* dest, int16_t delta, double scale);
int32_t aot_matrix_drive_store(void (*fn)(int32_t*, int16_t, double));
void aot_matrix_tick(void);
uint64_t aot_matrix_ticks(void);

// Ogni prefisso ha un prototipo C reale: non si simulano firme fisse con `...`.
#define AOT_LANES_1(X) X(int8_t, 0)
#define AOT_LANES_2(X) AOT_LANES_1(X), X(double, 1)
#define AOT_LANES_3(X) AOT_LANES_2(X), X(uint16_t, 2)
#define AOT_LANES_4(X) AOT_LANES_3(X), X(float, 3)
#define AOT_LANES_5(X) AOT_LANES_4(X), X(int32_t, 4)
#define AOT_LANES_6(X) AOT_LANES_5(X), X(uint64_t, 5)
#define AOT_LANES_7(X) AOT_LANES_6(X), X(int8_t, 6)
#define AOT_LANES_8(X) AOT_LANES_7(X), X(uint16_t, 7)
#define AOT_LANES_9(X) AOT_LANES_8(X), X(int32_t, 8)
#define AOT_LANES_15(X) \
  AOT_LANES_9(X), X(uint64_t, 9), X(int8_t, 10), X(double, 11), X(float, 12), X(double, 13), X(float, 14)
#define AOT_LANES_16(X) AOT_LANES_15(X), X(double, 15)
#define AOT_LANES_17(X) AOT_LANES_16(X), X(float, 16)
#define AOT_LANES_31(X)                                                                                         \
  AOT_LANES_17(X), X(double, 17), X(int8_t, 18), X(uint16_t, 19), X(float, 20), X(uint64_t, 21), X(double, 22), \
    X(int32_t, 23), X(float, 24), X(int8_t, 25), X(uint64_t, 26), X(double, 27), X(uint16_t, 28), X(float, 29), \
    X(int32_t, 30)
#define AOT_LANES_32(X) AOT_LANES_31(X), X(double, 31)
#define AOT_LANES_33(X) AOT_LANES_32(X), X(int8_t, 32)
#define AOT_MATRIX_ARITIES(X) X(1) X(2) X(3) X(4) X(5) X(6) X(7) X(8) X(9) X(15) X(16) X(17) X(31) X(32) X(33)
#define AOT_LANE_PARAM(T, i) T v##i
#define AOT_DECLARE_FIXED(n)                                  \
  typedef int64_t AotFixed##n(AOT_LANES_##n(AOT_LANE_PARAM)); \
  AotFixed##n aot_fixed_##n;                                  \
  int64_t aot_drive_fixed_##n(AotFixed##n* fn, AOT_LANES_##n(AOT_LANE_PARAM));
AOT_MATRIX_ARITIES(AOT_DECLARE_FIXED)
#undef AOT_DECLARE_FIXED

// clang-format off
#define AOT_MATRIX_BLOBS(X) \
  X(b1, uint8_t, 1, kUint8)    X(b2, uint8_t, 2, kUint8)    X(b3, uint8_t, 3, kUint8) \
  X(b4, uint8_t, 4, kUint8)    X(b5, uint8_t, 5, kUint8)    X(b7, uint8_t, 7, kUint8) \
  X(b8, uint8_t, 8, kUint8)    X(b9, uint8_t, 9, kUint8)    X(b12, uint8_t, 12, kUint8) \
  X(b15, uint8_t, 15, kUint8)  X(b16, uint8_t, 16, kUint8)  X(b17, uint8_t, 17, kUint8) \
  X(b24, uint8_t, 24, kUint8)  X(b31, uint8_t, 31, kUint8)  X(b32, uint8_t, 32, kUint8) \
  X(b33, uint8_t, 33, kUint8) \
  X(b1023, uint8_t, 1023, kUint8) X(b1024, uint8_t, 1024, kUint8) X(b1025, uint8_t, 1025, kUint8)
#define AOT_MATRIX_FLOAT_ARRAYS(X) \
  X(f1, float, 1, kFloat)    X(f2, float, 2, kFloat)    X(f3, float, 3, kFloat) \
  X(f4, float, 4, kFloat)    X(f5, float, 5, kFloat) \
  X(d1, double, 1, kDouble)  X(d2, double, 2, kDouble)  X(d3, double, 3, kDouble) \
  X(d4, double, 4, kDouble)  X(d5, double, 5, kDouble)
// clang-format on
#define AOT_MATRIX_PACKED(X) X(pf2, float, 2, kFloat) X(pd3, double, 3, kDouble)
#define AOT_DECLARE_ARRAY(id, T, n, kind) \
  typedef struct {                        \
    T lane[n];                            \
  } AotArray_##id;
AOT_MATRIX_BLOBS(AOT_DECLARE_ARRAY)
AOT_MATRIX_FLOAT_ARRAYS(AOT_DECLARE_ARRAY)
#pragma pack(push, 1)
AOT_MATRIX_PACKED(AOT_DECLARE_ARRAY)
#pragma pack(pop)
#undef AOT_DECLARE_ARRAY
AotArray_b17 aot_matrix_stamp(void);

#define AOT_FP_PREFIX double p0, double p1, double p2, double p3, double p4, double p5, double p6
#define AOT_DECLARE_AGG(id, T, n, kind)                                                       \
  AotArray_##id aot_transform_##id(AOT_FP_PREFIX, AotArray_##id v, int32_t tag, double tail); \
  typedef int64_t AotInspect_##id(AOT_FP_PREFIX, AotArray_##id, int32_t, double);             \
  int64_t aot_drive_array_##id(AotInspect_##id* fn, const double prefix[7], AotArray_##id v, int32_t tag, double tail);
AOT_MATRIX_BLOBS(AOT_DECLARE_AGG)
AOT_MATRIX_FLOAT_ARRAYS(AOT_DECLARE_AGG)
AOT_MATRIX_PACKED(AOT_DECLARE_AGG)
#undef AOT_DECLARE_AGG

typedef struct {
  double f;
  uint64_t i;
} AotFloatInt;
typedef struct {
  uint64_t i;
  double f;
} AotIntFloat;
AotFloatInt aot_after_six_gp(uint64_t, uint64_t, uint64_t, uint64_t, uint64_t, uint64_t, AotIntFloat, double);
AotIntFloat aot_after_eight_fp(AOT_FP_PREFIX, double p7, AotFloatInt v, uint64_t tail);

typedef union {
  float x, y;
} AotLeaf;
typedef union {
  AotLeaf a, b;
} AotBranch;
typedef union {
  AotBranch a, b;
} AotTree;
typedef struct {
  uint32_t tag;
  AotTree lanes[3];
} AotTagFirst;
typedef struct {
  AotTree lanes[3];
  uint32_t tag;
} AotTagLast;
AotTagLast aot_flip_tag(AotTagFirst v, uint32_t tag, double delta);
AotTagFirst aot_flip_lanes(AotTagLast v, uint32_t tag, double delta);

uint64_t aot_matrix_var(const char* fmt, ...);
uint64_t aot_matrix_var_prefix(int32_t tag, double scale, const char* fmt, ...);

#define AOT_VAR_BLOBS(X) X(b8) X(b9) X(b15) X(b16) X(b17)
#define AOT_DECLARE_VAR(id) uint64_t aot_var_##id(unsigned lead, ...);
AOT_VAR_BLOBS(AOT_DECLARE_VAR)
#undef AOT_DECLARE_VAR

#ifdef __cplusplus
}
#endif
