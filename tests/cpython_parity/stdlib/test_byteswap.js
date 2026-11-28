import assert from "node:assert/strict";
import os from "node:os";
import { describe, it } from "node:test";
import {
  ARRAY,
  BigEndianStructure,
  BigEndianUnion,
  LittleEndianStructure,
  LittleEndianUnion,
  POINTER,
  Structure,
  Union,
  bitfield,
  c_byte,
  c_char,
  c_double,
  c_float,
  c_int,
  c_long,
  c_longlong,
  c_short,
  c_ubyte,
  c_uint,
  c_uint32,
  c_ulong,
  c_ulonglong,
  c_ushort,
  c_void_p,
  c_wchar,
  sizeof,
} from "node-ctypes";
import { bytes } from "../_support.js";

const isLE = os.endianness() === "LE";

function hexbytes(s) {
  return bytes(s).toString("hex").toUpperCase();
}

describe("Test", function () {
  it("test_endian_short", function () {
    if (isLE) {
      assert.equal(c_short.__ctype_le__, c_short);
      assert.equal(c_short.__ctype_be__.__ctype_le__, c_short);
    } else {
      assert.equal(c_short.__ctype_be__, c_short);
      assert.equal(c_short.__ctype_le__.__ctype_be__, c_short);
    }

    let s = new c_short.__ctype_be__(0x1234);
    assert.equal(hexbytes(s), "1234");
    assert.equal(s.value, 0x1234);

    s = new c_short.__ctype_le__(0x1234);
    assert.equal(hexbytes(s), "3412");
    assert.equal(s.value, 0x1234);

    let u = new c_ushort.__ctype_be__(0xabcd);
    assert.equal(hexbytes(u), "ABCD");
    assert.equal(u.value, 0xabcd);

    u = new c_ushort.__ctype_le__(0xabcd);
    assert.equal(hexbytes(u), "CDAB");
    assert.equal(u.value, 0xabcd);
  });

  it("test_endian_int", function () {
    if (isLE) {
      assert.equal(c_int.__ctype_le__, c_int);
      assert.equal(c_int.__ctype_be__.__ctype_le__, c_int);
    } else {
      assert.equal(c_int.__ctype_be__, c_int);
      assert.equal(c_int.__ctype_le__.__ctype_be__, c_int);
    }

    let s = new c_int.__ctype_be__(0x12345678);
    assert.equal(hexbytes(s), "12345678");
    assert.equal(s.value, 0x12345678);

    s = new c_int.__ctype_le__(0x12345678);
    assert.equal(hexbytes(s), "78563412");
    assert.equal(s.value, 0x12345678);

    let u = new c_uint.__ctype_be__(0x12345678);
    assert.equal(hexbytes(u), "12345678");
    assert.equal(u.value, 0x12345678);

    u = new c_uint.__ctype_le__(0x12345678);
    assert.equal(hexbytes(u), "78563412");
    assert.equal(u.value, 0x12345678);
  });

  it("test_endian_longlong", function () {
    if (isLE) {
      assert.equal(c_longlong.__ctype_le__, c_longlong);
      assert.equal(c_longlong.__ctype_be__.__ctype_le__, c_longlong);
    } else {
      assert.equal(c_longlong.__ctype_be__, c_longlong);
      assert.equal(c_longlong.__ctype_le__.__ctype_be__, c_longlong);
    }

    let s = new c_longlong.__ctype_be__(0x1234567890abcdefn);
    assert.equal(hexbytes(s), "1234567890ABCDEF");
    assert.equal(s.value, 0x1234567890abcdefn);

    s = new c_longlong.__ctype_le__(0x1234567890abcdefn);
    assert.equal(hexbytes(s), "EFCDAB9078563412");
    assert.equal(s.value, 0x1234567890abcdefn);

    let u = new c_ulonglong.__ctype_be__(0x1234567890abcdefn);
    assert.equal(hexbytes(u), "1234567890ABCDEF");
    assert.equal(u.value, 0x1234567890abcdefn);

    u = new c_ulonglong.__ctype_le__(0x1234567890abcdefn);
    assert.equal(hexbytes(u), "EFCDAB9078563412");
    assert.equal(u.value, 0x1234567890abcdefn);
  });

  it("test_endian_float", function () {
    if (isLE) {
      assert.equal(c_float.__ctype_le__, c_float);
      assert.equal(c_float.__ctype_be__.__ctype_le__, c_float);
    } else {
      assert.equal(c_float.__ctype_be__, c_float);
      assert.equal(c_float.__ctype_le__.__ctype_be__, c_float);
    }

    const expectedNative = Buffer.alloc(4);
    if (isLE) expectedNative.writeFloatLE(Math.PI, 0);
    else expectedNative.writeFloatBE(Math.PI, 0);
    const expectedLE = Buffer.alloc(4);
    expectedLE.writeFloatLE(Math.PI, 0);
    const expectedBE = Buffer.alloc(4);
    expectedBE.writeFloatBE(Math.PI, 0);

    let s = new c_float(Math.PI);
    assert.equal(hexbytes(s), expectedNative.toString("hex").toUpperCase());
    assert.ok(Math.abs(s.value - Math.PI) < 1e-6);

    s = new c_float.__ctype_le__(Math.PI);
    assert.ok(Math.abs(s.value - Math.PI) < 1e-6);
    assert.equal(hexbytes(s), expectedLE.toString("hex").toUpperCase());

    s = new c_float.__ctype_be__(Math.PI);
    assert.ok(Math.abs(s.value - Math.PI) < 1e-6);
    assert.equal(hexbytes(s), expectedBE.toString("hex").toUpperCase());
  });

  it("test_endian_double", function () {
    if (isLE) {
      assert.equal(c_double.__ctype_le__, c_double);
      assert.equal(c_double.__ctype_be__.__ctype_le__, c_double);
    } else {
      assert.equal(c_double.__ctype_be__, c_double);
      assert.equal(c_double.__ctype_le__.__ctype_be__, c_double);
    }

    const expectedNative = Buffer.alloc(8);
    if (isLE) expectedNative.writeDoubleLE(Math.PI, 0);
    else expectedNative.writeDoubleBE(Math.PI, 0);
    const expectedLE = Buffer.alloc(8);
    expectedLE.writeDoubleLE(Math.PI, 0);
    const expectedBE = Buffer.alloc(8);
    expectedBE.writeDoubleBE(Math.PI, 0);

    let s = new c_double(Math.PI);
    assert.equal(s.value, Math.PI);
    assert.equal(hexbytes(s), expectedNative.toString("hex").toUpperCase());

    s = new c_double.__ctype_le__(Math.PI);
    assert.equal(s.value, Math.PI);
    assert.equal(hexbytes(s), expectedLE.toString("hex").toUpperCase());

    s = new c_double.__ctype_be__(Math.PI);
    assert.equal(s.value, Math.PI);
    assert.equal(hexbytes(s), expectedBE.toString("hex").toUpperCase());
  });

  it("test_endian_other", function () {
    assert.equal(c_byte.__ctype_le__, c_byte);
    assert.equal(c_byte.__ctype_be__, c_byte);
    assert.equal(c_ubyte.__ctype_le__, c_ubyte);
    assert.equal(c_ubyte.__ctype_be__, c_ubyte);
    assert.equal(c_char.__ctype_le__, c_char);
    assert.equal(c_char.__ctype_be__, c_char);
  });

  it("test_struct_fields_unsupported_byte_order", function () {
    const fields = [
      ["a", c_ubyte],
      ["b", c_byte],
      ["c", c_short],
      ["d", c_ushort],
      ["e", c_int],
      ["f", c_uint],
      ["g", c_long],
      ["h", c_ulong],
      ["i", c_longlong],
      ["k", c_ulonglong],
      ["l", c_float],
      ["m", c_double],
      ["n", c_char],
      ["b1", c_byte, 3],
      ["b2", c_byte, 3],
      ["b3", c_byte, 2],
      ["arr", ARRAY(ARRAY(ARRAY(c_int, 3), 3), 3)],
    ];
    const SwappedBase = isLE ? BigEndianStructure : LittleEndianStructure;
    for (const typ of [c_wchar, c_void_p, POINTER(c_int)]) {
      class T extends SwappedBase {
        static _fields_ = [...fields, ["x", typ]];
      }
      assert.throws(() => new T(), TypeError);
    }
  });

  it("test_struct_struct", function () {
    for (const [nested, data] of [
      [BigEndianStructure, Buffer.from([0, 0, 0, 1, 0, 0, 0, 2])],
      [LittleEndianStructure, Buffer.from([1, 0, 0, 0, 2, 0, 0, 0])],
    ]) {
      for (const parent of [BigEndianStructure, LittleEndianStructure, Structure]) {
        class NestedStructure extends nested {
          static _fields_ = [
            ["x", c_uint32],
            ["y", c_uint32],
          ];
        }
        class TestStructure extends parent {
          static _fields_ = [["point", NestedStructure]];
        }
        assert.equal(data.length, sizeof(TestStructure));
        const s = TestStructure.from_buffer_copy(data);
        assert.equal(s.point.x, 1);
        assert.equal(s.point.y, 2);
      }
    }
  });

  it("test_struct_field_alignment", function () {
    const Base = isLE ? BigEndianStructure : LittleEndianStructure;
    class S extends Base {
      static _fields_ = [
        ["b", c_byte],
        ["h", c_short],
        ["i", c_int],
        ["d", c_double],
      ];
    }
    const s1 = new S(0x12, 0x1234, 0x12345678, 3.14);
    const s2 = Buffer.alloc(16);
    if (isLE) {
      s2.writeInt8(0x12, 0);
      s2.writeInt16BE(0x1234, 2);
      s2.writeInt32BE(0x12345678, 4);
      s2.writeDoubleBE(3.14, 8);
    } else {
      s2.writeInt8(0x12, 0);
      s2.writeInt16LE(0x1234, 2);
      s2.writeInt32LE(0x12345678, 4);
      s2.writeDoubleLE(3.14, 8);
    }
    assert.equal(hexbytes(s1), s2.toString("hex").toUpperCase());
  });

  it("test_unaligned_nonnative_struct_fields", function () {
    const Base = isLE ? BigEndianStructure : LittleEndianStructure;
    class S extends Base {
      static _pack_ = 1;
      static _layout_ = "ms";
      static _fields_ = [
        ["b", c_byte],
        ["h", c_short],
        ["_1", c_byte],
        ["i", c_int],
        ["_2", c_byte],
        ["d", c_double],
      ];
    }
    const s1 = new S();
    s1.b = 0x12;
    s1.h = 0x1234;
    s1.i = 0x12345678;
    s1.d = 3.14;
    const s2 = Buffer.alloc(17);
    if (isLE) {
      s2.writeInt8(0x12, 0);
      s2.writeInt16BE(0x1234, 1);
      s2.writeInt32BE(0x12345678, 4);
      s2.writeDoubleBE(3.14, 9);
    } else {
      s2.writeInt8(0x12, 0);
      s2.writeInt16LE(0x1234, 1);
      s2.writeInt32LE(0x12345678, 4);
      s2.writeDoubleLE(3.14, 9);
    }
    assert.equal(hexbytes(s1), s2.toString("hex").toUpperCase());
  });

  it("test_unaligned_native_struct_fields", function () {
    class S extends Structure {
      static _pack_ = 1;
      static _layout_ = "ms";
      static _fields_ = [
        ["b", c_byte],
        ["h", c_short],
        ["_1", c_byte],
        ["i", c_int],
        ["_2", c_byte],
        ["d", c_double],
      ];
    }
    const s1 = new S();
    s1.b = 0x12;
    s1.h = 0x1234;
    s1.i = 0x12345678;
    s1.d = 3.14;
    const s2 = Buffer.alloc(17);
    if (isLE) {
      s2.writeInt8(0x12, 0);
      s2.writeInt16LE(0x1234, 1);
      s2.writeInt32LE(0x12345678, 4);
      s2.writeDoubleLE(3.14, 9);
    } else {
      s2.writeInt8(0x12, 0);
      s2.writeInt16BE(0x1234, 1);
      s2.writeInt32BE(0x12345678, 4);
      s2.writeDoubleBE(3.14, 9);
    }
    assert.equal(hexbytes(s1), s2.toString("hex").toUpperCase());
  });

  it("test_union_fields_unsupported_byte_order", function () {
    const fields = [
      ["a", c_ubyte],
      ["b", c_byte],
      ["c", c_short],
      ["d", c_ushort],
      ["e", c_int],
      ["f", c_uint],
      ["g", c_long],
      ["h", c_ulong],
      ["i", c_longlong],
      ["k", c_ulonglong],
      ["l", c_float],
      ["m", c_double],
      ["n", c_char],
      ["b1", c_byte, 3],
      ["b2", c_byte, 3],
      ["b3", c_byte, 2],
      ["arr", ARRAY(ARRAY(ARRAY(c_int, 3), 3), 3)],
    ];
    const SwappedBase = isLE ? BigEndianUnion : LittleEndianUnion;
    for (const typ of [c_wchar, c_void_p, POINTER(c_int)]) {
      class T extends SwappedBase {
        static _fields_ = [...fields, ["x", typ]];
      }
      assert.throws(() => new T(), TypeError);
    }
  });

  it("test_union_struct", function () {
    for (const [nested, data] of [
      [BigEndianStructure, Buffer.from([0, 0, 0, 1, 0, 0, 0, 2])],
      [LittleEndianStructure, Buffer.from([1, 0, 0, 0, 2, 0, 0, 0])],
    ]) {
      for (const parent of [BigEndianUnion, LittleEndianUnion, Union]) {
        class NestedStructure extends nested {
          static _fields_ = [
            ["x", c_uint32],
            ["y", c_uint32],
          ];
        }
        class TestUnion extends parent {
          static _fields_ = [["point", NestedStructure]];
        }
        assert.equal(data.length, sizeof(TestUnion));
        const s = TestUnion.from_buffer_copy(data);
        assert.equal(s.point.x, 1);
        assert.equal(s.point.y, 2);
      }
    }
  });

  it("test_build_struct_union_opposite_system_byteorder", function () {
    const _Structure = isLE ? BigEndianStructure : LittleEndianStructure;
    const _Union = isLE ? BigEndianUnion : LittleEndianUnion;

    class S1 extends _Structure {
      static _fields_ = [
        ["a", c_byte],
        ["b", c_byte],
      ];
    }
    class U1 extends _Union {
      static _fields_ = [
        ["s1", S1],
        ["ab", c_short],
      ];
    }
    class S2 extends _Structure {
      static _fields_ = [
        ["u1", U1],
        ["c", c_byte],
      ];
    }
    assert.equal(sizeof(S2), 4);
  });
});
