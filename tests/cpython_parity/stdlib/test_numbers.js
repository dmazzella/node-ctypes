import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ARRAY,
  addressof,
  alignment,
  byref,
  c_bool,
  c_byte,
  c_char,
  c_double,
  c_float,
  c_int,
  c_int8,
  c_int16,
  c_int32,
  c_int64,
  c_long,
  c_longdouble,
  c_longlong,
  c_short,
  c_size_t,
  c_ssize_t,
  c_ubyte,
  c_uint,
  c_uint8,
  c_uint16,
  c_uint32,
  c_uint64,
  c_ulong,
  c_ulonglong,
  c_ushort,
  create_string_buffer,
  sizeof,
} from "node-ctypes";

const signedTypes = [c_byte, c_short, c_int, c_long, c_longlong];
const unsignedTypes = [c_ubyte, c_ushort, c_uint, c_ulong, c_ulonglong];
const floatTypes = [c_float, c_double];
const boolValues = [true, false, 0, 1, -1, 5000, "test", [], [1]];

function toBig(v) {
  return typeof v === "bigint" ? v : BigInt(v);
}

describe("NumberTestCase", function () {
  it("test_default_init", function () {
    for (const T of [...signedTypes, ...unsignedTypes, ...floatTypes, c_longdouble]) {
      assert.equal(Number(new T().value), 0);
    }
  });

  it("test_unsigned_values", function () {
    for (const T of unsignedTypes) {
      const bits = BigInt(sizeof(T)) * 8n;
      const hi = (1n << bits) - 1n;
      assert.equal(toBig(new T(0).value), 0n);
      assert.equal(toBig(new T(hi).value), hi);
      assert.equal(toBig(new T(-1).value), hi);
    }
  });

  it("test_signed_values", function () {
    for (const T of signedTypes) {
      const bits = BigInt(sizeof(T)) * 8n;
      const lo = -(1n << (bits - 1n));
      const hi = (1n << (bits - 1n)) - 1n;
      assert.equal(toBig(new T(lo).value), lo);
      assert.equal(toBig(new T(hi).value), hi);
      assert.equal(toBig(new T(hi + 1n).value), lo);
    }
  });

  it("test_bool_values", function () {
    // operator.truth(): an empty list is false in Python.
    const truth = (v) => (Array.isArray(v) ? v.length > 0 : Boolean(v));
    for (const v of boolValues) {
      assert.strictEqual(new c_bool(v).value, truth(v));
    }
  });

  it("test_typeerror", function () {
    for (const T of [...signedTypes, ...unsignedTypes, ...floatTypes, c_longdouble]) {
      assert.throws(() => new T(""), TypeError);
      assert.throws(() => new T(null), TypeError);
    }
  });

  it("test_from_param", function () {
    for (const T of [...signedTypes, ...unsignedTypes, ...floatTypes]) {
      const v = new T(42);
      assert.equal(T.from_param(v), v);
      assert.throws(() => T.from_param("42"), TypeError);
    }
  });

  it("test_byref", function () {
    for (const T of [...signedTypes, ...unsignedTypes, ...floatTypes, c_bool]) {
      const parm = byref(new T(0));
      assert.ok(parm !== null && typeof parm === "object");
    }
  });

  it("test_floats", function () {
    for (const T of [...floatTypes, c_longdouble]) {
      assert.equal(new T(2.0).value, 2.0);
      assert.equal(new T(2).value, 2.0);
      assert.equal(new T(2.5).value, 2.5);
      assert.ok(Number.isNaN(new T(NaN).value));
      assert.throws(() => new T("1.5"), TypeError);
    }
  });

  it("test_integers", function () {
    for (const T of [...signedTypes, ...unsignedTypes]) {
      assert.throws(() => new T(3.14), TypeError);
    }
  });

  it("test_sizes", function () {
    for (const T of [...signedTypes, ...unsignedTypes, ...floatTypes, c_bool, c_int8, c_uint8, c_int16, c_uint16, c_int32, c_uint32, c_int64, c_uint64, c_size_t, c_ssize_t]) {
      assert.equal(sizeof(new T()), sizeof(T));
      assert.ok(sizeof(T) >= 1);
    }
  });

  it("test_alignments", function () {
    for (const T of [...signedTypes, ...unsignedTypes, ...floatTypes, c_int8, c_uint8, c_int16, c_uint16, c_int32, c_uint32, c_int64, c_uint64, c_size_t, c_ssize_t]) {
      assert.equal(alignment(new T()), alignment(T));
      assert.ok(alignment(T) >= 1);
      assert.ok(alignment(T) <= sizeof(T));
    }
  });

  it("test_int_from_address", function () {
    for (const T of [...signedTypes, ...unsignedTypes]) {
      const arr = ARRAY(T, 1)(100);
      const v = T.from_address(addressof(arr));
      assert.equal(v.value, arr[0]);
      assert.equal(v.constructor, T);
      arr[0] = 42;
      assert.equal(v.value, arr[0]);
    }
  });

  it("test_float_from_address", function () {
    for (const T of [...floatTypes, c_longdouble]) {
      const arr = ARRAY(T, 1)(3.14);
      const v = T.from_address(addressof(arr));
      assert.equal(v.value, arr[0]);
      assert.equal(v.constructor, T);
      arr[0] = 2.3456e17;
      assert.equal(v.value, arr[0]);
      assert.equal(v.constructor, T);
    }
  });

  it("test_char_from_address", function () {
    const buf = create_string_buffer(Buffer.from("x"));
    const v = c_char.from_address(addressof(buf));
    // `bytes` results are JS strings (guides/python.md#differences).
    assert.equal(v.value, "x");
    assert.equal(v.constructor, c_char);
    buf[0] = "?".charCodeAt(0);
    assert.equal(v.value, "?");
  });

  it("test_init", function () {
    assert.throws(() => new c_int(new c_long(42)), TypeError);
  });

  it("test_float_overflow", function () {
    const bigInt = 2n ** 1024n;
    for (const T of [...floatTypes, c_longdouble]) {
      assert.throws(() => new T(bigInt), RangeError);
      if (T.__ctype_be__) {
        assert.throws(() => new T.__ctype_be__(bigInt), RangeError);
      }
      if (T.__ctype_le__) {
        assert.throws(() => new T.__ctype_le__(bigInt), RangeError);
      }
    }
  });
});
