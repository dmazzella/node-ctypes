/* Generato automaticamente da CPython 3.14 Lib/test/test_ctypes/test_generated_structs.py */
#ifndef CTYPES_TEST_GENERATED_H
#define CTYPES_TEST_GENERATED_H

#include <stdbool.h>
#include <stdint.h>
#include <string.h>

#ifdef _MSC_VER
#define FIXTURE_ALIGNOF(T) ((int32_t)__alignof(T))
#else
#define FIXTURE_ALIGNOF(T) ((int32_t)_Alignof(T))
#endif

#define CPY_TEST_PATTERN 2926941915U

FIXTURE_API int32_t fixture_generated_test_data(const char* name,
                                                int32_t* out_sizeof,
                                                int32_t* out_alignof,
                                                uint8_t* out_snapshots,
                                                int32_t max_bytes,
                                                int32_t* out_count) {
  (void)out_sizeof;
  (void)out_alignof;
  (void)out_snapshots;
  (void)max_bytes;
  (void)out_count;
  int32_t snap_count = 0;
  int32_t byte_pos = 0;
  if (strcmp(name, "SingleInt") == 0) {
    struct Gen_SingleInt {
      int a;
    };
    struct Gen_SingleInt val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_SingleInt);
    {
      int v = (int)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
  }
  if (strcmp(name, "SingleInt_Union") == 0) {
    union Gen_SingleInt_Union {
      int a;
    };
    union Gen_SingleInt_Union val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(union Gen_SingleInt_Union);
    {
      int v = (int)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
  }
  if (strcmp(name, "SingleU32") == 0) {
    struct Gen_SingleU32 {
      uint32_t a;
    };
    struct Gen_SingleU32 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_SingleU32);
    {
      uint32_t v = (uint32_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
  }
  if (strcmp(name, "SimpleStruct") == 0) {
    struct Gen_SimpleStruct {
      int32_t x;
      int8_t y;
      uint16_t z;
    };
    struct Gen_SimpleStruct val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_SimpleStruct);
    {
      int32_t v = (int32_t)-1;
      val.x = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)1;
      val.x = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)(CPY_TEST_PATTERN);
      val.x = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)0;
      val.x = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)-1;
      val.y = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)1;
      val.y = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)(CPY_TEST_PATTERN);
      val.y = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)0;
      val.y = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)-1;
      val.z = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)1;
      val.z = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)(CPY_TEST_PATTERN);
      val.z = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)0;
      val.z = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
  }
  if (strcmp(name, "SimpleUnion") == 0) {
    union Gen_SimpleUnion {
      int32_t x;
      int8_t y;
      uint16_t z;
    };
    union Gen_SimpleUnion val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(union Gen_SimpleUnion);
    {
      int32_t v = (int32_t)-1;
      val.x = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)1;
      val.x = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)(CPY_TEST_PATTERN);
      val.x = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)0;
      val.x = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)-1;
      val.y = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)1;
      val.y = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)(CPY_TEST_PATTERN);
      val.y = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)0;
      val.y = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)-1;
      val.z = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)1;
      val.z = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)(CPY_TEST_PATTERN);
      val.z = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)0;
      val.z = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
  }
  if (strcmp(name, "ManyTypes") == 0) {
    struct Gen_ManyTypes {
      int8_t i8;
      uint8_t u8;
      int16_t i16;
      uint16_t u16;
      int32_t i32;
      uint32_t u32;
      int64_t i64;
      uint64_t u64;
    };
    struct Gen_ManyTypes val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_ManyTypes);
    {
      int8_t v = (int8_t)-1;
      val.i8 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)1;
      val.i8 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)(CPY_TEST_PATTERN);
      val.i8 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)0;
      val.i8 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.u8 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.u8 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.u8 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.u8 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)-1;
      val.i16 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)1;
      val.i16 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)(CPY_TEST_PATTERN);
      val.i16 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)0;
      val.i16 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)-1;
      val.u16 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)1;
      val.u16 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)(CPY_TEST_PATTERN);
      val.u16 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)0;
      val.u16 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)-1;
      val.i32 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)1;
      val.i32 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)(CPY_TEST_PATTERN);
      val.i32 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)0;
      val.i32 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)-1;
      val.u32 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)1;
      val.u32 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)(CPY_TEST_PATTERN);
      val.u32 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)0;
      val.u32 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)-1;
      val.i64 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)1;
      val.i64 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)(CPY_TEST_PATTERN);
      val.i64 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)0;
      val.i64 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)-1;
      val.u64 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)1;
      val.u64 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)(CPY_TEST_PATTERN);
      val.u64 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)0;
      val.u64 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
  }
  if (strcmp(name, "ManyTypesU") == 0) {
    union Gen_ManyTypesU {
      int8_t i8;
      uint8_t u8;
      int16_t i16;
      uint16_t u16;
      int32_t i32;
      uint32_t u32;
      int64_t i64;
      uint64_t u64;
    };
    union Gen_ManyTypesU val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(union Gen_ManyTypesU);
    {
      int8_t v = (int8_t)-1;
      val.i8 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)1;
      val.i8 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)(CPY_TEST_PATTERN);
      val.i8 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)0;
      val.i8 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.u8 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.u8 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.u8 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.u8 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)-1;
      val.i16 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)1;
      val.i16 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)(CPY_TEST_PATTERN);
      val.i16 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)0;
      val.i16 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)-1;
      val.u16 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)1;
      val.u16 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)(CPY_TEST_PATTERN);
      val.u16 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)0;
      val.u16 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)-1;
      val.i32 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)1;
      val.i32 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)(CPY_TEST_PATTERN);
      val.i32 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)0;
      val.i32 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)-1;
      val.u32 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)1;
      val.u32 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)(CPY_TEST_PATTERN);
      val.u32 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)0;
      val.u32 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)-1;
      val.i64 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)1;
      val.i64 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)(CPY_TEST_PATTERN);
      val.i64 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)0;
      val.i64 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)-1;
      val.u64 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)1;
      val.u64 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)(CPY_TEST_PATTERN);
      val.u64 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)0;
      val.u64 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
  }
  if (strcmp(name, "Nested") == 0) {
    struct Gen_Nested {
      struct {
        int32_t x;
        int8_t y;
        uint16_t z;
      } a;
      union {
        int32_t x;
        int8_t y;
        uint16_t z;
      } b;
      struct {
        int32_t x;
        int8_t y;
        uint16_t z;
      };
    };
    struct Gen_Nested val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Nested);
    {
      int32_t v = (int32_t)-1;
      val.a.x = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)1;
      val.a.x = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)(CPY_TEST_PATTERN);
      val.a.x = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)0;
      val.a.x = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)-1;
      val.a.y = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)1;
      val.a.y = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)(CPY_TEST_PATTERN);
      val.a.y = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)0;
      val.a.y = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)-1;
      val.a.z = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)1;
      val.a.z = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)(CPY_TEST_PATTERN);
      val.a.z = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)0;
      val.a.z = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)-1;
      val.b.x = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)1;
      val.b.x = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)(CPY_TEST_PATTERN);
      val.b.x = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)0;
      val.b.x = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)-1;
      val.b.y = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)1;
      val.b.y = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)(CPY_TEST_PATTERN);
      val.b.y = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)0;
      val.b.y = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)-1;
      val.b.z = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)1;
      val.b.z = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)(CPY_TEST_PATTERN);
      val.b.z = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)0;
      val.b.z = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)-1;
      val.x = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)1;
      val.x = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)(CPY_TEST_PATTERN);
      val.x = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)0;
      val.x = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)-1;
      val.y = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)1;
      val.y = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)(CPY_TEST_PATTERN);
      val.y = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)0;
      val.y = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)-1;
      val.z = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)1;
      val.z = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)(CPY_TEST_PATTERN);
      val.z = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)0;
      val.z = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
  }
  if (strcmp(name, "Packed1") == 0) {
#if (defined(_WIN32) || \
     ((defined(__x86_64__) || defined(__i386__) || defined(__ppc64__)) && (defined(__GNUC__) || defined(__clang__))))
#pragma pack(push, 1)
#ifndef _MSC_VER
    struct __attribute__((ms_struct)) Gen_Packed1 {
#else
    struct Gen_Packed1 {
#endif
      int8_t a;
      int64_t b;
    };
#pragma pack(pop)
    struct Gen_Packed1 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Packed1);
    {
      int8_t v = (int8_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Packed2") == 0) {
#if (defined(_WIN32) || \
     ((defined(__x86_64__) || defined(__i386__) || defined(__ppc64__)) && (defined(__GNUC__) || defined(__clang__))))
#pragma pack(push, 2)
#ifndef _MSC_VER
    struct __attribute__((ms_struct)) Gen_Packed2 {
#else
    struct Gen_Packed2 {
#endif
      int8_t a;
      int64_t b;
    };
#pragma pack(pop)
    struct Gen_Packed2 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Packed2);
    {
      int8_t v = (int8_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Packed3") == 0) {
#if (defined(_WIN32) || \
     ((defined(__x86_64__) || defined(__i386__) || defined(__ppc64__)) && (defined(__GNUC__) || defined(__clang__))))
#pragma pack(push, 4)
#ifndef _MSC_VER
    struct __attribute__((ms_struct)) Gen_Packed3 {
#else
    struct Gen_Packed3 {
#endif
      int8_t a;
      int64_t b;
    };
#pragma pack(pop)
    struct Gen_Packed3 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Packed3);
    {
      int8_t v = (int8_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Packed4") == 0) {
#if (defined(_WIN32) || \
     ((defined(__x86_64__) || defined(__i386__) || defined(__ppc64__)) && (defined(__GNUC__) || defined(__clang__))))
#pragma pack(push, 8)
#ifndef _MSC_VER
    struct __attribute__((ms_struct)) Gen_Packed4 {
#else
    struct Gen_Packed4 {
#endif
      int8_t a;
      int64_t b;
    };
#pragma pack(pop)
    struct Gen_Packed4 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Packed4);
    {
      int8_t v = (int8_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "X86_32EdgeCase") == 0) {
    struct Gen_X86_32EdgeCase {
      int32_t a;
      int64_t b;
      int32_t c;
    };
    struct Gen_X86_32EdgeCase val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_X86_32EdgeCase);
    {
      int32_t v = (int32_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
  }
  if (strcmp(name, "MSBitFieldExample") == 0) {
    struct Gen_MSBitFieldExample {
      unsigned int a : 4;
      unsigned int b : 5;
      unsigned int c : 7;
    };
    struct Gen_MSBitFieldExample val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_MSBitFieldExample);
    {
      unsigned int v = (unsigned int)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
  }
  if (strcmp(name, "MSStraddlingExample") == 0) {
    struct Gen_MSStraddlingExample {
      unsigned int first : 9;
      unsigned int second : 7;
      unsigned int may_straddle : 30;
      unsigned int last : 18;
    };
    struct Gen_MSStraddlingExample val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_MSStraddlingExample);
    {
      unsigned int v = (unsigned int)-1;
      val.first = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)1;
      val.first = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)(CPY_TEST_PATTERN);
      val.first = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)0;
      val.first = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)-1;
      val.second = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)1;
      val.second = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)(CPY_TEST_PATTERN);
      val.second = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)0;
      val.second = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)-1;
      val.may_straddle = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)1;
      val.may_straddle = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)(CPY_TEST_PATTERN);
      val.may_straddle = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)0;
      val.may_straddle = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)-1;
      val.last = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)1;
      val.last = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)(CPY_TEST_PATTERN);
      val.last = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)0;
      val.last = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
  }
  if (strcmp(name, "IntBits") == 0) {
    struct Gen_IntBits {
      int A : 1;
      int B : 2;
      int C : 3;
      int D : 4;
      int E : 5;
      int F : 6;
      int G : 7;
      int H : 8;
      int I : 9;
    };
    struct Gen_IntBits val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_IntBits);
    {
      int v = (int)-1;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.C = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.C = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.C = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.C = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.D = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.D = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.D = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.D = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.E = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.E = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.E = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.E = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.F = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.F = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.F = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.F = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.G = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.G = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.G = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.G = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.H = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.H = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.H = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.H = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.I = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.I = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.I = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.I = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
  }
  if (strcmp(name, "Bits") == 0) {
#if (!defined(__xlc__))
    struct Gen_Bits {
      int A : 1;
      int B : 2;
      int C : 3;
      int D : 4;
      int E : 5;
      int F : 6;
      int G : 7;
      int H : 8;
      int I : 9;
      short M : 1;
      short N : 2;
      short O : 3;
      short P : 4;
      short Q : 5;
      short R : 6;
      short S : 7;
    };
    struct Gen_Bits val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Bits);
    {
      int v = (int)-1;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.C = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.C = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.C = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.C = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.D = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.D = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.D = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.D = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.E = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.E = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.E = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.E = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.F = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.F = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.F = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.F = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.G = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.G = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.G = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.G = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.H = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.H = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.H = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.H = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.I = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.I = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.I = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.I = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)-1;
      val.M = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)1;
      val.M = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)(CPY_TEST_PATTERN);
      val.M = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)0;
      val.M = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)-1;
      val.N = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)1;
      val.N = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)(CPY_TEST_PATTERN);
      val.N = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)0;
      val.N = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)-1;
      val.O = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)1;
      val.O = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)(CPY_TEST_PATTERN);
      val.O = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)0;
      val.O = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)-1;
      val.P = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)1;
      val.P = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)(CPY_TEST_PATTERN);
      val.P = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)0;
      val.P = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)-1;
      val.Q = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)1;
      val.Q = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)(CPY_TEST_PATTERN);
      val.Q = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)0;
      val.Q = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)-1;
      val.R = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)1;
      val.R = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)(CPY_TEST_PATTERN);
      val.R = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)0;
      val.R = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)-1;
      val.S = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)1;
      val.S = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)(CPY_TEST_PATTERN);
      val.S = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)0;
      val.S = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "IntBits_MSVC") == 0) {
#if (defined(_WIN32) || \
     ((defined(__x86_64__) || defined(__i386__) || defined(__ppc64__)) && (defined(__GNUC__) || defined(__clang__))))
#ifndef _MSC_VER
    struct __attribute__((ms_struct)) Gen_IntBits_MSVC {
#else
    struct Gen_IntBits_MSVC {
#endif
      int A : 1;
      int B : 2;
      int C : 3;
      int D : 4;
      int E : 5;
      int F : 6;
      int G : 7;
      int H : 8;
      int I : 9;
    };
    struct Gen_IntBits_MSVC val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_IntBits_MSVC);
    {
      int v = (int)-1;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.C = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.C = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.C = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.C = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.D = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.D = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.D = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.D = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.E = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.E = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.E = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.E = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.F = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.F = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.F = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.F = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.G = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.G = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.G = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.G = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.H = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.H = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.H = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.H = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.I = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.I = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.I = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.I = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Bits_MSVC") == 0) {
#if (!defined(__xlc__)) && (defined(_WIN32) || ((defined(__x86_64__) || defined(__i386__) || defined(__ppc64__)) && \
                                                (defined(__GNUC__) || defined(__clang__))))
#ifndef _MSC_VER
    struct __attribute__((ms_struct)) Gen_Bits_MSVC {
#else
    struct Gen_Bits_MSVC {
#endif
      int A : 1;
      int B : 2;
      int C : 3;
      int D : 4;
      int E : 5;
      int F : 6;
      int G : 7;
      int H : 8;
      int I : 9;
      short M : 1;
      short N : 2;
      short O : 3;
      short P : 4;
      short Q : 5;
      short R : 6;
      short S : 7;
    };
    struct Gen_Bits_MSVC val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Bits_MSVC);
    {
      int v = (int)-1;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.C = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.C = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.C = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.C = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.D = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.D = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.D = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.D = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.E = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.E = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.E = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.E = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.F = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.F = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.F = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.F = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.G = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.G = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.G = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.G = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.H = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.H = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.H = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.H = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.I = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.I = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.I = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.I = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)-1;
      val.M = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)1;
      val.M = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)(CPY_TEST_PATTERN);
      val.M = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)0;
      val.M = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)-1;
      val.N = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)1;
      val.N = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)(CPY_TEST_PATTERN);
      val.N = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)0;
      val.N = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)-1;
      val.O = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)1;
      val.O = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)(CPY_TEST_PATTERN);
      val.O = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)0;
      val.O = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)-1;
      val.P = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)1;
      val.P = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)(CPY_TEST_PATTERN);
      val.P = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)0;
      val.P = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)-1;
      val.Q = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)1;
      val.Q = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)(CPY_TEST_PATTERN);
      val.Q = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)0;
      val.Q = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)-1;
      val.R = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)1;
      val.R = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)(CPY_TEST_PATTERN);
      val.R = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)0;
      val.R = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)-1;
      val.S = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)1;
      val.S = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)(CPY_TEST_PATTERN);
      val.S = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)0;
      val.S = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "I64Bits") == 0) {
#if (!defined(__xlc__))
    struct Gen_I64Bits {
      int64_t a : 1;
      int64_t b : 62;
      int64_t c : 1;
    };
    struct Gen_I64Bits val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_I64Bits);
    {
      int64_t v = (int64_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "U64Bits") == 0) {
#if (!defined(__xlc__))
    struct Gen_U64Bits {
      uint64_t a : 1;
      uint64_t b : 62;
      uint64_t c : 1;
    };
    struct Gen_U64Bits val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_U64Bits);
    {
      uint64_t v = (uint64_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Struct331_8") == 0) {
#if (!defined(__xlc__))
    struct Gen_Struct331_8 {
      int8_t a : 3;
      int8_t b : 3;
      int8_t c : 1;
    };
    struct Gen_Struct331_8 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Struct331_8);
    {
      int8_t v = (int8_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Struct1x1_8") == 0) {
#if (!defined(__xlc__))
    struct Gen_Struct1x1_8 {
      int8_t a : 1;
      int8_t b : 6;
      int8_t c : 1;
    };
    struct Gen_Struct1x1_8 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Struct1x1_8);
    {
      int8_t v = (int8_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Struct1nx1_8") == 0) {
#if (!defined(__xlc__))
    struct Gen_Struct1nx1_8 {
      int8_t a : 1;
      int8_t full;
      int8_t b : 6;
      int8_t c : 1;
    };
    struct Gen_Struct1nx1_8 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Struct1nx1_8);
    {
      int8_t v = (int8_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)-1;
      val.full = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)1;
      val.full = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)(CPY_TEST_PATTERN);
      val.full = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)0;
      val.full = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Struct3xx_8") == 0) {
#if (!defined(__xlc__))
    struct Gen_Struct3xx_8 {
      int8_t a : 3;
      int8_t b : 6;
      int8_t c : 6;
    };
    struct Gen_Struct3xx_8 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Struct3xx_8);
    {
      int8_t v = (int8_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int8_t v = (int8_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Struct331_u8") == 0) {
#if (!defined(__xlc__))
    struct Gen_Struct331_u8 {
      uint8_t a : 3;
      uint8_t b : 3;
      uint8_t c : 1;
    };
    struct Gen_Struct331_u8 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Struct331_u8);
    {
      uint8_t v = (uint8_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Struct1x1_u8") == 0) {
#if (!defined(__xlc__))
    struct Gen_Struct1x1_u8 {
      uint8_t a : 1;
      uint8_t b : 6;
      uint8_t c : 1;
    };
    struct Gen_Struct1x1_u8 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Struct1x1_u8);
    {
      uint8_t v = (uint8_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Struct1nx1_u8") == 0) {
#if (!defined(__xlc__))
    struct Gen_Struct1nx1_u8 {
      uint8_t a : 1;
      uint8_t full;
      uint8_t b : 6;
      uint8_t c : 1;
    };
    struct Gen_Struct1nx1_u8 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Struct1nx1_u8);
    {
      uint8_t v = (uint8_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.full = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.full = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.full = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.full = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Struct3xx_u8") == 0) {
#if (!defined(__xlc__))
    struct Gen_Struct3xx_u8 {
      uint8_t a : 3;
      uint8_t b : 6;
      uint8_t c : 6;
    };
    struct Gen_Struct3xx_u8 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Struct3xx_u8);
    {
      uint8_t v = (uint8_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Struct331_16") == 0) {
#if (!defined(__xlc__))
    struct Gen_Struct331_16 {
      int16_t a : 3;
      int16_t b : 3;
      int16_t c : 1;
    };
    struct Gen_Struct331_16 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Struct331_16);
    {
      int16_t v = (int16_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Struct1x1_16") == 0) {
#if (!defined(__xlc__))
    struct Gen_Struct1x1_16 {
      int16_t a : 1;
      int16_t b : 14;
      int16_t c : 1;
    };
    struct Gen_Struct1x1_16 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Struct1x1_16);
    {
      int16_t v = (int16_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Struct1nx1_16") == 0) {
#if (!defined(__xlc__))
    struct Gen_Struct1nx1_16 {
      int16_t a : 1;
      int16_t full;
      int16_t b : 14;
      int16_t c : 1;
    };
    struct Gen_Struct1nx1_16 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Struct1nx1_16);
    {
      int16_t v = (int16_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)-1;
      val.full = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)1;
      val.full = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)(CPY_TEST_PATTERN);
      val.full = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)0;
      val.full = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Struct3xx_16") == 0) {
#if (!defined(__xlc__))
    struct Gen_Struct3xx_16 {
      int16_t a : 3;
      int16_t b : 14;
      int16_t c : 14;
    };
    struct Gen_Struct3xx_16 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Struct3xx_16);
    {
      int16_t v = (int16_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int16_t v = (int16_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Struct331_u16") == 0) {
#if (!defined(__xlc__))
    struct Gen_Struct331_u16 {
      uint16_t a : 3;
      uint16_t b : 3;
      uint16_t c : 1;
    };
    struct Gen_Struct331_u16 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Struct331_u16);
    {
      uint16_t v = (uint16_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Struct1x1_u16") == 0) {
#if (!defined(__xlc__))
    struct Gen_Struct1x1_u16 {
      uint16_t a : 1;
      uint16_t b : 14;
      uint16_t c : 1;
    };
    struct Gen_Struct1x1_u16 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Struct1x1_u16);
    {
      uint16_t v = (uint16_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Struct1nx1_u16") == 0) {
#if (!defined(__xlc__))
    struct Gen_Struct1nx1_u16 {
      uint16_t a : 1;
      uint16_t full;
      uint16_t b : 14;
      uint16_t c : 1;
    };
    struct Gen_Struct1nx1_u16 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Struct1nx1_u16);
    {
      uint16_t v = (uint16_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)-1;
      val.full = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)1;
      val.full = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)(CPY_TEST_PATTERN);
      val.full = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)0;
      val.full = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Struct3xx_u16") == 0) {
#if (!defined(__xlc__))
    struct Gen_Struct3xx_u16 {
      uint16_t a : 3;
      uint16_t b : 14;
      uint16_t c : 14;
    };
    struct Gen_Struct3xx_u16 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Struct3xx_u16);
    {
      uint16_t v = (uint16_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Struct331_32") == 0) {
#if (!defined(__xlc__))
    struct Gen_Struct331_32 {
      int32_t a : 3;
      int32_t b : 3;
      int32_t c : 1;
    };
    struct Gen_Struct331_32 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Struct331_32);
    {
      int32_t v = (int32_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Struct1x1_32") == 0) {
#if (!defined(__xlc__))
    struct Gen_Struct1x1_32 {
      int32_t a : 1;
      int32_t b : 30;
      int32_t c : 1;
    };
    struct Gen_Struct1x1_32 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Struct1x1_32);
    {
      int32_t v = (int32_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Struct1nx1_32") == 0) {
#if (!defined(__xlc__))
    struct Gen_Struct1nx1_32 {
      int32_t a : 1;
      int32_t full;
      int32_t b : 30;
      int32_t c : 1;
    };
    struct Gen_Struct1nx1_32 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Struct1nx1_32);
    {
      int32_t v = (int32_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)-1;
      val.full = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)1;
      val.full = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)(CPY_TEST_PATTERN);
      val.full = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)0;
      val.full = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Struct3xx_32") == 0) {
#if (!defined(__xlc__))
    struct Gen_Struct3xx_32 {
      int32_t a : 3;
      int32_t b : 30;
      int32_t c : 30;
    };
    struct Gen_Struct3xx_32 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Struct3xx_32);
    {
      int32_t v = (int32_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Struct331_u32") == 0) {
#if (!defined(__xlc__))
    struct Gen_Struct331_u32 {
      uint32_t a : 3;
      uint32_t b : 3;
      uint32_t c : 1;
    };
    struct Gen_Struct331_u32 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Struct331_u32);
    {
      uint32_t v = (uint32_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Struct1x1_u32") == 0) {
#if (!defined(__xlc__))
    struct Gen_Struct1x1_u32 {
      uint32_t a : 1;
      uint32_t b : 30;
      uint32_t c : 1;
    };
    struct Gen_Struct1x1_u32 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Struct1x1_u32);
    {
      uint32_t v = (uint32_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Struct1nx1_u32") == 0) {
#if (!defined(__xlc__))
    struct Gen_Struct1nx1_u32 {
      uint32_t a : 1;
      uint32_t full;
      uint32_t b : 30;
      uint32_t c : 1;
    };
    struct Gen_Struct1nx1_u32 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Struct1nx1_u32);
    {
      uint32_t v = (uint32_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)-1;
      val.full = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)1;
      val.full = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)(CPY_TEST_PATTERN);
      val.full = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)0;
      val.full = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Struct3xx_u32") == 0) {
#if (!defined(__xlc__))
    struct Gen_Struct3xx_u32 {
      uint32_t a : 3;
      uint32_t b : 30;
      uint32_t c : 30;
    };
    struct Gen_Struct3xx_u32 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Struct3xx_u32);
    {
      uint32_t v = (uint32_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Struct331_64") == 0) {
#if (!defined(__xlc__))
    struct Gen_Struct331_64 {
      int64_t a : 3;
      int64_t b : 3;
      int64_t c : 1;
    };
    struct Gen_Struct331_64 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Struct331_64);
    {
      int64_t v = (int64_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Struct1x1_64") == 0) {
#if (!defined(__xlc__))
    struct Gen_Struct1x1_64 {
      int64_t a : 1;
      int64_t b : 62;
      int64_t c : 1;
    };
    struct Gen_Struct1x1_64 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Struct1x1_64);
    {
      int64_t v = (int64_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Struct1nx1_64") == 0) {
#if (!defined(__xlc__))
    struct Gen_Struct1nx1_64 {
      int64_t a : 1;
      int64_t full;
      int64_t b : 62;
      int64_t c : 1;
    };
    struct Gen_Struct1nx1_64 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Struct1nx1_64);
    {
      int64_t v = (int64_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)-1;
      val.full = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)1;
      val.full = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)(CPY_TEST_PATTERN);
      val.full = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)0;
      val.full = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Struct3xx_64") == 0) {
#if (!defined(__xlc__))
    struct Gen_Struct3xx_64 {
      int64_t a : 3;
      int64_t b : 62;
      int64_t c : 62;
    };
    struct Gen_Struct3xx_64 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Struct3xx_64);
    {
      int64_t v = (int64_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int64_t v = (int64_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Struct331_u64") == 0) {
#if (!defined(__xlc__))
    struct Gen_Struct331_u64 {
      uint64_t a : 3;
      uint64_t b : 3;
      uint64_t c : 1;
    };
    struct Gen_Struct331_u64 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Struct331_u64);
    {
      uint64_t v = (uint64_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Struct1x1_u64") == 0) {
#if (!defined(__xlc__))
    struct Gen_Struct1x1_u64 {
      uint64_t a : 1;
      uint64_t b : 62;
      uint64_t c : 1;
    };
    struct Gen_Struct1x1_u64 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Struct1x1_u64);
    {
      uint64_t v = (uint64_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Struct1nx1_u64") == 0) {
#if (!defined(__xlc__))
    struct Gen_Struct1nx1_u64 {
      uint64_t a : 1;
      uint64_t full;
      uint64_t b : 62;
      uint64_t c : 1;
    };
    struct Gen_Struct1nx1_u64 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Struct1nx1_u64);
    {
      uint64_t v = (uint64_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)-1;
      val.full = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)1;
      val.full = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)(CPY_TEST_PATTERN);
      val.full = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)0;
      val.full = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Struct3xx_u64") == 0) {
#if (!defined(__xlc__))
    struct Gen_Struct3xx_u64 {
      uint64_t a : 3;
      uint64_t b : 62;
      uint64_t c : 62;
    };
    struct Gen_Struct3xx_u64 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Struct3xx_u64);
    {
      uint64_t v = (uint64_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Mixed1") == 0) {
#if (!defined(__xlc__))
    struct Gen_Mixed1 {
      signed char a : 4;
      int b : 4;
    };
    struct Gen_Mixed1 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Mixed1);
    {
      signed char v = (signed char)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      signed char v = (signed char)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      signed char v = (signed char)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      signed char v = (signed char)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Mixed2") == 0) {
#if (!defined(__xlc__))
    struct Gen_Mixed2 {
      signed char a : 4;
      int32_t b : 32;
    };
    struct Gen_Mixed2 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Mixed2);
    {
      signed char v = (signed char)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      signed char v = (signed char)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      signed char v = (signed char)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      signed char v = (signed char)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int32_t v = (int32_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Mixed3") == 0) {
#if (!defined(__xlc__))
    struct Gen_Mixed3 {
      signed char a : 4;
      unsigned char b : 4;
    };
    struct Gen_Mixed3 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Mixed3);
    {
      signed char v = (signed char)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      signed char v = (signed char)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      signed char v = (signed char)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      signed char v = (signed char)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned char v = (unsigned char)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned char v = (unsigned char)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned char v = (unsigned char)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned char v = (unsigned char)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Mixed4") == 0) {
#if (!defined(__xlc__))
    struct Gen_Mixed4 {
      short a : 4;
      short b : 4;
      int c : 24;
      short d : 4;
      short e : 4;
      int f : 24;
    };
    struct Gen_Mixed4 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Mixed4);
    {
      short v = (short)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)-1;
      val.d = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)1;
      val.d = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)(CPY_TEST_PATTERN);
      val.d = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)0;
      val.d = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)-1;
      val.e = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)1;
      val.e = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)(CPY_TEST_PATTERN);
      val.e = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      short v = (short)0;
      val.e = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)-1;
      val.f = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)1;
      val.f = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)(CPY_TEST_PATTERN);
      val.f = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      int v = (int)0;
      val.f = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Mixed5") == 0) {
#if (!defined(__xlc__))
    struct Gen_Mixed5 {
      unsigned int A : 1;
      unsigned short B : 16;
    };
    struct Gen_Mixed5 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Mixed5);
    {
      unsigned int v = (unsigned int)-1;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)1;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)(CPY_TEST_PATTERN);
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)0;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned short v = (unsigned short)-1;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned short v = (unsigned short)1;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned short v = (unsigned short)(CPY_TEST_PATTERN);
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned short v = (unsigned short)0;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Mixed6") == 0) {
#if (!defined(__xlc__))
    struct Gen_Mixed6 {
      unsigned long long A : 1;
      unsigned int B : 32;
    };
    struct Gen_Mixed6 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Mixed6);
    {
      unsigned long long v = (unsigned long long)-1;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned long long v = (unsigned long long)1;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned long long v = (unsigned long long)(CPY_TEST_PATTERN);
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned long long v = (unsigned long long)0;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)-1;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)1;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)(CPY_TEST_PATTERN);
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned int v = (unsigned int)0;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Mixed7") == 0) {
#if (!defined(__xlc__))
    struct Gen_Mixed7 {
      uint32_t A;
      uint32_t B : 20;
      uint64_t C : 24;
    };
    struct Gen_Mixed7 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Mixed7);
    {
      uint32_t v = (uint32_t)-1;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)1;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)(CPY_TEST_PATTERN);
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)0;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)-1;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)1;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)(CPY_TEST_PATTERN);
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)0;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)-1;
      val.C = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)1;
      val.C = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)(CPY_TEST_PATTERN);
      val.C = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)0;
      val.C = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Mixed8_a") == 0) {
#if (!defined(__xlc__))
    struct Gen_Mixed8_a {
      uint32_t A;
      uint32_t B : 32;
      unsigned long long C : 1;
    };
    struct Gen_Mixed8_a val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Mixed8_a);
    {
      uint32_t v = (uint32_t)-1;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)1;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)(CPY_TEST_PATTERN);
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)0;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)-1;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)1;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)(CPY_TEST_PATTERN);
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)0;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned long long v = (unsigned long long)-1;
      val.C = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned long long v = (unsigned long long)1;
      val.C = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned long long v = (unsigned long long)(CPY_TEST_PATTERN);
      val.C = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned long long v = (unsigned long long)0;
      val.C = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Mixed8_b") == 0) {
#if (!defined(__xlc__))
    struct Gen_Mixed8_b {
      uint32_t A;
      uint32_t B;
      unsigned long long C : 1;
    };
    struct Gen_Mixed8_b val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Mixed8_b);
    {
      uint32_t v = (uint32_t)-1;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)1;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)(CPY_TEST_PATTERN);
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)0;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)-1;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)1;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)(CPY_TEST_PATTERN);
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)0;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned long long v = (unsigned long long)-1;
      val.C = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned long long v = (unsigned long long)1;
      val.C = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned long long v = (unsigned long long)(CPY_TEST_PATTERN);
      val.C = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned long long v = (unsigned long long)0;
      val.C = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Mixed9") == 0) {
#if (!defined(__xlc__))
    struct Gen_Mixed9 {
      uint8_t A;
      uint32_t B : 1;
    };
    struct Gen_Mixed9 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Mixed9);
    {
      uint8_t v = (uint8_t)-1;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)-1;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)1;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)(CPY_TEST_PATTERN);
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)0;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Mixed10") == 0) {
#if (!defined(__xlc__))
    struct Gen_Mixed10 {
      uint32_t A : 1;
      uint64_t B : 1;
    };
    struct Gen_Mixed10 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Mixed10);
    {
      uint32_t v = (uint32_t)-1;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)1;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)(CPY_TEST_PATTERN);
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)0;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)-1;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)1;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)(CPY_TEST_PATTERN);
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)0;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Example_gh_95496") == 0) {
#if (!defined(__xlc__))
    struct Gen_Example_gh_95496 {
      uint32_t A : 1;
      uint64_t B : 1;
    };
    struct Gen_Example_gh_95496 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Example_gh_95496);
    {
      uint32_t v = (uint32_t)-1;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)1;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)(CPY_TEST_PATTERN);
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)0;
      val.A = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)-1;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)1;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)(CPY_TEST_PATTERN);
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint64_t v = (uint64_t)0;
      val.B = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Example_gh_84039_bad") == 0) {
#if (!defined(__xlc__)) && (defined(_WIN32) || ((defined(__x86_64__) || defined(__i386__) || defined(__ppc64__)) && \
                                                (defined(__GNUC__) || defined(__clang__))))
#pragma pack(push, 1)
#ifndef _MSC_VER
    struct __attribute__((ms_struct)) Gen_Example_gh_84039_bad {
#else
    struct Gen_Example_gh_84039_bad {
#endif
      uint8_t a0 : 1;
      uint8_t a1 : 1;
      uint8_t a2 : 1;
      uint8_t a3 : 1;
      uint8_t a4 : 1;
      uint8_t a5 : 1;
      uint8_t a6 : 1;
      uint8_t a7 : 1;
      uint16_t b0 : 4;
      uint16_t b1 : 12;
    };
#pragma pack(pop)
    struct Gen_Example_gh_84039_bad val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Example_gh_84039_bad);
    {
      uint8_t v = (uint8_t)-1;
      val.a0 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.a0 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.a0 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.a0 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.a1 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.a1 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.a1 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.a1 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.a2 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.a2 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.a2 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.a2 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.a3 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.a3 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.a3 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.a3 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.a4 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.a4 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.a4 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.a4 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.a5 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.a5 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.a5 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.a5 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.a6 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.a6 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.a6 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.a6 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.a7 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.a7 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.a7 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.a7 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)-1;
      val.b0 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)1;
      val.b0 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)(CPY_TEST_PATTERN);
      val.b0 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)0;
      val.b0 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)-1;
      val.b1 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)1;
      val.b1 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)(CPY_TEST_PATTERN);
      val.b1 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)0;
      val.b1 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Example_gh_84039_good_a") == 0) {
#if (!defined(__xlc__)) && (defined(_WIN32) || ((defined(__x86_64__) || defined(__i386__) || defined(__ppc64__)) && \
                                                (defined(__GNUC__) || defined(__clang__))))
#pragma pack(push, 1)
#ifndef _MSC_VER
    struct __attribute__((ms_struct)) Gen_Example_gh_84039_good_a {
#else
    struct Gen_Example_gh_84039_good_a {
#endif
      uint8_t a0 : 1;
      uint8_t a1 : 1;
      uint8_t a2 : 1;
      uint8_t a3 : 1;
      uint8_t a4 : 1;
      uint8_t a5 : 1;
      uint8_t a6 : 1;
      uint8_t a7 : 1;
    };
#pragma pack(pop)
    struct Gen_Example_gh_84039_good_a val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Example_gh_84039_good_a);
    {
      uint8_t v = (uint8_t)-1;
      val.a0 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.a0 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.a0 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.a0 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.a1 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.a1 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.a1 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.a1 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.a2 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.a2 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.a2 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.a2 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.a3 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.a3 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.a3 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.a3 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.a4 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.a4 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.a4 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.a4 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.a5 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.a5 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.a5 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.a5 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.a6 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.a6 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.a6 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.a6 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.a7 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.a7 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.a7 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.a7 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Example_gh_84039_good") == 0) {
#if (!defined(__xlc__)) && (defined(_WIN32) || ((defined(__x86_64__) || defined(__i386__) || defined(__ppc64__)) && \
                                                (defined(__GNUC__) || defined(__clang__))))
#pragma pack(push, 1)
#ifndef _MSC_VER
    struct __attribute__((ms_struct)) Gen_Example_gh_84039_good {
#else
    struct Gen_Example_gh_84039_good {
#endif
#pragma pack(push, 1)
#ifndef _MSC_VER
      struct __attribute__((ms_struct)) {
#else
      struct {
#endif
        uint8_t a0 : 1;
        uint8_t a1 : 1;
        uint8_t a2 : 1;
        uint8_t a3 : 1;
        uint8_t a4 : 1;
        uint8_t a5 : 1;
        uint8_t a6 : 1;
        uint8_t a7 : 1;
      } a;
#pragma pack(pop)
      uint16_t b0 : 4;
      uint16_t b1 : 12;
    };
#pragma pack(pop)
    struct Gen_Example_gh_84039_good val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Example_gh_84039_good);
    {
      uint8_t v = (uint8_t)-1;
      val.a.a0 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.a.a0 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.a.a0 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.a.a0 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.a.a1 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.a.a1 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.a.a1 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.a.a1 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.a.a2 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.a.a2 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.a.a2 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.a.a2 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.a.a3 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.a.a3 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.a.a3 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.a.a3 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.a.a4 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.a.a4 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.a.a4 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.a.a4 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.a.a5 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.a.a5 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.a.a5 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.a.a5 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.a.a6 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.a.a6 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.a.a6 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.a.a6 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.a.a7 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.a.a7 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.a.a7 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.a.a7 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)-1;
      val.b0 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)1;
      val.b0 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)(CPY_TEST_PATTERN);
      val.b0 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)0;
      val.b0 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)-1;
      val.b1 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)1;
      val.b1 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)(CPY_TEST_PATTERN);
      val.b1 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)0;
      val.b1 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Example_gh_73939") == 0) {
#if (!defined(__xlc__)) && (defined(_WIN32) || ((defined(__x86_64__) || defined(__i386__) || defined(__ppc64__)) && \
                                                (defined(__GNUC__) || defined(__clang__))))
#pragma pack(push, 1)
#ifndef _MSC_VER
    struct __attribute__((ms_struct)) Gen_Example_gh_73939 {
#else
    struct Gen_Example_gh_73939 {
#endif
      uint16_t P;
      uint16_t L : 9;
      uint16_t Pro : 1;
      uint16_t G : 1;
      uint16_t IB : 1;
      uint16_t IR : 1;
      uint16_t R : 3;
      uint32_t T : 10;
      uint32_t C : 20;
      uint32_t R2 : 2;
    };
#pragma pack(pop)
    struct Gen_Example_gh_73939 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Example_gh_73939);
    {
      uint16_t v = (uint16_t)-1;
      val.P = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)1;
      val.P = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)(CPY_TEST_PATTERN);
      val.P = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)0;
      val.P = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)-1;
      val.L = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)1;
      val.L = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)(CPY_TEST_PATTERN);
      val.L = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)0;
      val.L = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)-1;
      val.Pro = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)1;
      val.Pro = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)(CPY_TEST_PATTERN);
      val.Pro = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)0;
      val.Pro = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)-1;
      val.G = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)1;
      val.G = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)(CPY_TEST_PATTERN);
      val.G = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)0;
      val.G = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)-1;
      val.IB = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)1;
      val.IB = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)(CPY_TEST_PATTERN);
      val.IB = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)0;
      val.IB = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)-1;
      val.IR = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)1;
      val.IR = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)(CPY_TEST_PATTERN);
      val.IR = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)0;
      val.IR = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)-1;
      val.R = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)1;
      val.R = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)(CPY_TEST_PATTERN);
      val.R = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint16_t v = (uint16_t)0;
      val.R = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)-1;
      val.T = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)1;
      val.T = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)(CPY_TEST_PATTERN);
      val.T = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)0;
      val.T = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)-1;
      val.C = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)1;
      val.C = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)(CPY_TEST_PATTERN);
      val.C = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)0;
      val.C = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)-1;
      val.R2 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)1;
      val.R2 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)(CPY_TEST_PATTERN);
      val.R2 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)0;
      val.R2 = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Example_gh_86098") == 0) {
#if (!defined(__xlc__))
    struct Gen_Example_gh_86098 {
      uint8_t a : 8;
      uint8_t b : 8;
      uint32_t c : 16;
    };
    struct Gen_Example_gh_86098 val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Example_gh_86098);
    {
      uint8_t v = (uint8_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "Example_gh_86098_pack") == 0) {
#if (!defined(__xlc__)) && (defined(_WIN32) || ((defined(__x86_64__) || defined(__i386__) || defined(__ppc64__)) && \
                                                (defined(__GNUC__) || defined(__clang__))))
#pragma pack(push, 1)
#ifndef _MSC_VER
    struct __attribute__((ms_struct)) Gen_Example_gh_86098_pack {
#else
    struct Gen_Example_gh_86098_pack {
#endif
      uint8_t a : 8;
      uint8_t b : 8;
      uint32_t c : 16;
    };
#pragma pack(pop)
    struct Gen_Example_gh_86098_pack val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_Example_gh_86098_pack);
    {
      uint8_t v = (uint8_t)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint8_t v = (uint8_t)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)-1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)1;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)(CPY_TEST_PATTERN);
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      uint32_t v = (uint32_t)0;
      val.c = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  if (strcmp(name, "AnonBitfields") == 0) {
#if (!defined(__xlc__))
    struct Gen_AnonBitfields {
      struct {
        signed char a : 4;
        unsigned char b : 4;
      };
      signed char y;
    };
    struct Gen_AnonBitfields val;
    memset(&val, 0, sizeof(val));
    *out_sizeof = (int32_t)sizeof(val);
    *out_alignof = FIXTURE_ALIGNOF(struct Gen_AnonBitfields);
    {
      signed char v = (signed char)-1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      signed char v = (signed char)1;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      signed char v = (signed char)(CPY_TEST_PATTERN);
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      signed char v = (signed char)0;
      val.a = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned char v = (unsigned char)-1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned char v = (unsigned char)1;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned char v = (unsigned char)(CPY_TEST_PATTERN);
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      unsigned char v = (unsigned char)0;
      val.b = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      signed char v = (signed char)-1;
      val.y = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      signed char v = (signed char)1;
      val.y = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      signed char v = (signed char)(CPY_TEST_PATTERN);
      val.y = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    {
      signed char v = (signed char)0;
      val.y = v;
      if (byte_pos + (int32_t)sizeof(val) > max_bytes) {
        return -2;
      }
      memcpy(out_snapshots + byte_pos, &val, sizeof(val));
      byte_pos += (int32_t)sizeof(val);
      snap_count++;
    }
    *out_count = snap_count;
    return 1;
#else
    return 0;
#endif
  }
  return -1;
}

#undef FIXTURE_ALIGNOF
#undef CPY_TEST_PATTERN
#endif
