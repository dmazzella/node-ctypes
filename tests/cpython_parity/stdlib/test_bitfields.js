import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BigEndianStructure,
  CDLL,
  LittleEndianStructure,
  POINTER,
  Structure,
  Union,
  alignment,
  byref,
  c_byte,
  c_char,
  c_char_p,
  c_int,
  c_long,
  c_longlong,
  c_short,
  c_ubyte,
  c_uint,
  c_uint8,
  c_uint16,
  c_uint32,
  c_uint64,
  c_ulong,
  c_ulonglong,
  c_ushort,
  c_void_p,
  c_wchar,
  sizeof,
} from "node-ctypes";
import { FIXTURE } from "../_support.js";

const TEST_FIELDS = [
  ["A", c_int, 1],
  ["B", c_int, 2],
  ["C", c_int, 3],
  ["D", c_int, 4],
  ["E", c_int, 5],
  ["F", c_int, 6],
  ["G", c_int, 7],
  ["H", c_int, 8],
  ["I", c_int, 9],
  ["M", c_short, 1],
  ["N", c_short, 2],
  ["O", c_short, 3],
  ["P", c_short, 4],
  ["Q", c_short, 5],
  ["R", c_short, 6],
  ["S", c_short, 7],
];

const signedIntTypes = [c_byte, c_short, c_int, c_long, c_longlong];
const unsignedIntTypes = [c_ubyte, c_ushort, c_uint, c_ulong, c_ulonglong];
const intTypes = [...unsignedIntTypes, ...signedIntTypes];

class BITS extends Structure {
  static _fields_ = TEST_FIELDS;
}

class BITS_msvc extends Structure {
  static _layout_ = "ms";
  static _fields_ = TEST_FIELDS;
}

class BITS_gcc extends Structure {
  static _layout_ = "gcc-sysv";
  static _fields_ = TEST_FIELDS;
}

function bitCount(buf) {
  let count = 0;
  for (const byte of buf) {
    let v = byte;
    while (v) {
      count += v & 1;
      v >>= 1;
    }
  }
  return count;
}

describe("C_Test", function () {
  it("test_ints", function () {
    const func = new CDLL(FIXTURE).unpack_bitfields;
    func.argtypes = [POINTER(BITS), c_char];
    for (let i = 0; i < 64; i++) {
      for (const name of "ABCDEFGHI") {
        const b = new BITS();
        b[name] = i;
        assert.equal(b[name], func(byref(b), Buffer.from(name)));
      }
    }
  });

  it("test_shorts", function (t) {
    const func = new CDLL(FIXTURE).unpack_bitfields;
    func.argtypes = [POINTER(BITS), c_char];
    const probe = new BITS();
    if (func(byref(probe), Buffer.from("M")) === 999) {
      t.skip("Compiler does not support signed short bitfields");
      return;
    }
    for (let i = 0; i < 64; i++) {
      for (const name of "MNOPQRS") {
        const b = new BITS();
        b[name] = i;
        assert.equal(b[name], func(byref(b), Buffer.from(name)));
      }
    }
  });

  it("test_shorts_msvc_mode", function (t) {
    const dll = new CDLL(FIXTURE);
    try {
      dll.symbol("unpack_bitfields_msvc");
    } catch {
      t.skip("need MSVC or __attribute__((ms_struct))");
      return;
    }
    const funcMsvc = dll.unpack_bitfields_msvc;
    funcMsvc.argtypes = [POINTER(BITS_msvc), c_char];
    const probe = new BITS_msvc();
    if (funcMsvc(byref(probe), Buffer.from("M")) === 999) {
      t.skip("Compiler does not support signed short bitfields");
      return;
    }
    for (let i = 0; i < 64; i++) {
      for (const name of "MNOPQRS") {
        const b = new BITS_msvc();
        b[name] = i;
        assert.equal(b[name], funcMsvc(byref(b), Buffer.from(name)));
      }
    }
  });
});

describe("BitFieldTest", function () {
  it("test_bitfield_by_reference", function () {
    class Test6 extends Structure {
      static _fields_ = [
        ["A", c_int, 1],
        ["B", c_int, 2],
        ["C", c_int, 3],
        ["D", c_int, 2],
      ];
    }

    class Test7 extends Structure {
      static _fields_ = [
        ["A", c_uint, 1],
        ["B", c_uint, 2],
        ["C", c_uint, 3],
        ["D", c_uint, 2],
      ];
    }

    const dll = new CDLL(FIXTURE);
    const t6 = new Test6();
    t6.A = 1;
    t6.B = 3;
    t6.C = 7;
    t6.D = 3;
    const f1 = dll._testfunc_bitfield_by_reference1;
    f1.restype = c_long;
    f1.argtypes = [POINTER(Test6)];
    assert.equal(f1(byref(t6)), -4n);
    assert.deepEqual([t6.A, t6.B, t6.C, t6.D], [0, 0, 0, 0]);

    const t7 = new Test7();
    t7.A = 1;
    t7.B = 3;
    t7.C = 7;
    t7.D = 3;
    const f2 = dll._testfunc_bitfield_by_reference2;
    f2.restype = c_long;
    f2.argtypes = [POINTER(Test7)];
    assert.equal(f2(byref(t7)), 14n);
    assert.deepEqual([t7.A, t7.B, t7.C, t7.D], [0, 0, 0, 0]);
  });

  it("test_generic_checks", function () {
    assert.ok(sizeof(BITS) > 0);
    assert.ok(sizeof(BITS_msvc) > 0);
    assert.ok(sizeof(BITS_gcc) > 0);
  });

  it("test_longlong", function () {
    class X extends Structure {
      static _fields_ = [
        ["a", c_longlong, 1],
        ["b", c_longlong, 62],
        ["c", c_longlong, 1],
      ];
    }
    assert.equal(sizeof(X), sizeof(c_longlong));
    const x = new X();
    x.a = -1;
    x.b = 7n;
    x.c = -1;
    assert.deepEqual([x.a, x.b, x.c], [-1, 7n, -1]);
  });

  it("test_ulonglong", function () {
    class X extends Structure {
      static _fields_ = [
        ["a", c_ulonglong, 1],
        ["b", c_ulonglong, 62],
        ["c", c_ulonglong, 1],
      ];
    }
    assert.equal(sizeof(X), sizeof(c_longlong));
    const x = new X();
    assert.deepEqual([x.a, x.b, x.c], [0, 0n, 0]);
    x.a = 7;
    x.b = 7n;
    x.c = 7;
    assert.deepEqual([x.a, x.b, x.c], [1, 7n, 1]);
  });

  it("test_signed", function () {
    for (const cTyp of signedIntTypes) {
      if (sizeof(cTyp) !== alignment(cTyp)) continue;
      class X extends Structure {
        static _fields_ = [
          ["dummy", cTyp],
          ["a", cTyp, 3],
          ["b", cTyp, 3],
          ["c", cTyp, 1],
        ];
      }
      assert.equal(sizeof(X), sizeof(cTyp) * 2);
      const x = new X();
      assert.deepEqual([Number(x.a), Number(x.b), Number(x.c)], [0, 0, 0]);
      x.a = -1;
      assert.deepEqual([Number(x.a), Number(x.b), Number(x.c)], [-1, 0, 0]);
      x.a = 0;
      x.b = -1;
      assert.deepEqual([Number(x.a), Number(x.b), Number(x.c)], [0, -1, 0]);
    }
  });

  it("test_unsigned", function () {
    for (const cTyp of unsignedIntTypes) {
      if (sizeof(cTyp) !== alignment(cTyp)) continue;
      class X extends Structure {
        static _fields_ = [
          ["a", cTyp, 3],
          ["b", cTyp, 3],
          ["c", cTyp, 1],
        ];
      }
      assert.equal(sizeof(X), sizeof(cTyp));
      const x = new X();
      assert.deepEqual([Number(x.a), Number(x.b), Number(x.c)], [0, 0, 0]);
      x.a = -1;
      assert.deepEqual([Number(x.a), Number(x.b), Number(x.c)], [7, 0, 0]);
      x.a = 0;
      x.b = -1;
      assert.deepEqual([Number(x.a), Number(x.b), Number(x.c)], [0, 7, 0]);
    }
  });

  it("test_nonint_types", function () {
    for (const badTyp of [c_char_p, c_void_p, POINTER(c_int), c_char]) {
      class X extends Structure {
        static _fields_ = [["a", badTyp, 1]];
      }
      assert.throws(() => new X(), TypeError);
    }

    class Empty extends Structure {
      static _fields_ = [];
    }
    class XEmpty extends Structure {
      static _fields_ = [["a", Empty, 1]];
    }
    assert.throws(() => new XEmpty(), RangeError);

    class Dummy extends Structure {
      static _fields_ = [["x", c_int]];
    }
    class XDummy extends Structure {
      static _fields_ = [["a", Dummy, 1]];
    }
    assert.throws(() => new XDummy(), TypeError);
  });

  it("test_c_wchar", function () {
    class X extends Structure {
      static _fields_ = [["a", c_wchar, 1]];
    }
    assert.throws(() => new X(), TypeError);
  });

  it("test_single_bitfield_size", function () {
    for (const cTyp of intTypes) {
      if (sizeof(cTyp) !== alignment(cTyp)) continue;
      class Bad1 extends Structure {
        static _fields_ = [["a", cTyp, -1]];
      }
      class Bad2 extends Structure {
        static _fields_ = [["a", cTyp, 0]];
      }
      assert.throws(() => new Bad1(), RangeError);
      assert.throws(() => new Bad2(), RangeError);

      class X1 extends Structure {
        static _fields_ = [["a", cTyp, 1]];
      }
      assert.equal(sizeof(X1), sizeof(cTyp));

      class X2 extends Structure {
        static _fields_ = [["a", cTyp, sizeof(cTyp) * 8]];
      }
      assert.equal(sizeof(X2), sizeof(cTyp));

      class Bad3 extends Structure {
        static _fields_ = [["a", cTyp, sizeof(cTyp) * 8 + 1]];
      }
      assert.throws(() => new Bad3(), RangeError);
    }
  });

  it("test_multi_bitfields_size", function () {
    class X extends Structure {
      static _fields_ = [
        ["a", c_short, 1],
        ["b", c_short, 14],
        ["c", c_short, 1],
      ];
    }
    assert.equal(sizeof(X), sizeof(c_short));

    class Y extends Structure {
      static _fields_ = [
        ["a", c_short, 1],
        ["a1", c_short],
        ["b", c_short, 14],
        ["c", c_short, 1],
      ];
    }
    assert.equal(sizeof(Y), sizeof(c_short) * 3);
    assert.equal(Y.a.offset, 0);
    assert.equal(Y.a1.offset, sizeof(c_short));
    assert.equal(Y.b.offset, sizeof(c_short) * 2);
    assert.equal(Y.c.offset, sizeof(c_short) * 2);

    class Z extends Structure {
      static _fields_ = [
        ["a", c_short, 3],
        ["b", c_short, 14],
        ["c", c_short, 14],
      ];
    }
    assert.equal(sizeof(Z), sizeof(c_short) * 3);
    assert.equal(Z.a.offset, 0);
    assert.equal(Z.b.offset, sizeof(c_short));
    assert.equal(Z.c.offset, sizeof(c_short) * 2);
  });

  it("test_mixed_1", function () {
    class X extends Structure {
      static _fields_ = [
        ["a", c_byte, 4],
        ["b", c_int, 4],
      ];
    }
    assert.equal(sizeof(X), process.platform === "win32" ? sizeof(c_int) * 2 : sizeof(c_int));
  });

  it("test_mixed_2", function () {
    class X extends Structure {
      static _fields_ = [
        ["a", c_byte, 4],
        ["b", c_int, 32],
      ];
    }
    assert.equal(sizeof(X), alignment(c_int) + sizeof(c_int));
  });

  it("test_mixed_3", function () {
    class X extends Structure {
      static _fields_ = [
        ["a", c_byte, 4],
        ["b", c_ubyte, 4],
      ];
    }
    assert.equal(sizeof(X), sizeof(c_byte));
  });

  it("test_mixed_4", function () {
    class X extends Structure {
      static _fields_ = [
        ["a", c_short, 4],
        ["b", c_short, 4],
        ["c", c_int, 24],
        ["d", c_short, 4],
        ["e", c_short, 4],
        ["f", c_int, 24],
      ];
    }
    assert.equal(sizeof(X), process.platform === "win32" ? sizeof(c_int) * 4 : sizeof(c_int) * 2);
  });

  it("test_mixed_5", function () {
    class X extends Structure {
      static _fields_ = [
        ["A", c_uint, 1],
        ["B", c_ushort, 16],
      ];
    }
    const a = new X();
    a.A = 0;
    a.B = 1;
    assert.equal(a.B, 1);
  });

  it("test_mixed_6", function () {
    class X extends Structure {
      static _fields_ = [
        ["A", c_ulonglong, 1],
        ["B", c_uint, 32],
      ];
    }
    const a = new X();
    a.A = 0n;
    a.B = 1;
    assert.equal(a.B, 1);
  });

  it("test_mixed_7", { skip: sizeof(c_uint64) !== alignment(c_uint64) && "assumes size=alignment" }, function () {
    class X extends Structure {
      static _fields_ = [
        ["A", c_uint32],
        ["B", c_uint32, 20],
        ["C", c_uint64, 24],
      ];
    }
    assert.equal(sizeof(X), 16);
  });

  it("test_mixed_8", function () {
    class Foo extends Structure {
      static _fields_ = [
        ["A", c_uint32],
        ["B", c_uint32, 32],
        ["C", c_ulonglong, 1],
      ];
    }
    class Bar extends Structure {
      static _fields_ = [
        ["A", c_uint32],
        ["B", c_uint32],
        ["C", c_ulonglong, 1],
      ];
    }
    assert.equal(sizeof(Foo), sizeof(Bar));
  });

  it("test_mixed_9", function () {
    class X extends Structure {
      static _fields_ = [
        ["A", c_uint8],
        ["B", c_uint32, 1],
      ];
    }
    assert.equal(sizeof(X), process.platform === "win32" ? 8 : 4);
  });

  it("test_mixed_10", { skip: sizeof(c_uint64) !== alignment(c_uint64) && "assumes size=alignment" }, function () {
    class X extends Structure {
      static _fields_ = [
        ["A", c_uint32, 1],
        ["B", c_uint64, 1],
      ];
    }
    assert.equal(alignment(X), 8);
    assert.equal(sizeof(X), process.platform === "win32" ? 16 : 8);
  });

  it("test_gh_95496", function () {
    for (let fieldWidth = 1; fieldWidth <= 32; fieldWidth++) {
      class TestStruct extends Structure {
        static _fields_ = [
          ["Field1", c_uint32, fieldWidth],
          ["Field2", c_uint8, 8],
        ];
      }
      const cmd = new TestStruct();
      cmd.Field2 = 1;
      assert.equal(cmd.Field2, 1);
    }
  });

  it("test_gh_84039", function () {
    class Bad extends Structure {
      static _pack_ = 1;
      static _layout_ = "ms";
      static _fields_ = [
        ["a0", c_uint8, 1],
        ["a1", c_uint8, 1],
        ["a2", c_uint8, 1],
        ["a3", c_uint8, 1],
        ["a4", c_uint8, 1],
        ["a5", c_uint8, 1],
        ["a6", c_uint8, 1],
        ["a7", c_uint8, 1],
        ["b0", c_uint16, 4],
        ["b1", c_uint16, 12],
      ];
    }
    class GoodA extends Structure {
      static _pack_ = 1;
      static _layout_ = "ms";
      static _fields_ = [
        ["a0", c_uint8, 1],
        ["a1", c_uint8, 1],
        ["a2", c_uint8, 1],
        ["a3", c_uint8, 1],
        ["a4", c_uint8, 1],
        ["a5", c_uint8, 1],
        ["a6", c_uint8, 1],
        ["a7", c_uint8, 1],
      ];
    }
    class Good extends Structure {
      static _pack_ = 1;
      static _layout_ = "ms";
      static _fields_ = [
        ["a", GoodA],
        ["b0", c_uint16, 4],
        ["b1", c_uint16, 12],
      ];
    }
    assert.equal(sizeof(Bad), 3);
    assert.equal(sizeof(Good), 3);
  });

  it("test_gh_73939", function () {
    class MyStructure extends Structure {
      static _pack_ = 1;
      static _layout_ = "ms";
      static _fields_ = [
        ["P", c_uint16],
        ["L", c_uint16, 9],
        ["Pro", c_uint16, 1],
        ["G", c_uint16, 1],
        ["IB", c_uint16, 1],
        ["IR", c_uint16, 1],
        ["R", c_uint16, 3],
        ["T", c_uint32, 10],
        ["C", c_uint32, 20],
        ["R2", c_uint32, 2],
      ];
    }
    assert.equal(sizeof(MyStructure), 8);
  });

  it("test_gh_86098", function () {
    class X extends Structure {
      static _fields_ = [
        ["a", c_uint8, 8],
        ["b", c_uint8, 8],
        ["c", c_uint32, 16],
      ];
    }
    assert.equal(sizeof(X), process.platform === "win32" ? 8 : 4);
  });

  it("test_anon_bitfields", function () {
    class X extends Structure {
      static _fields_ = [
        ["a", c_byte, 4],
        ["b", c_ubyte, 4],
      ];
    }
    class Y extends Structure {
      static _anonymous_ = ["_"];
      static _fields_ = [["_", X]];
    }
    assert.equal(sizeof(X), 1);
    assert.equal(sizeof(Y), 1);
  });

  it("test_uint32", function () {
    class X extends Structure {
      static _fields_ = [["a", c_uint32, 32]];
    }
    const x = new X();
    x.a = 10;
    assert.equal(x.a, 10);
    x.a = 0xfdcba987;
    assert.equal(x.a, 0xfdcba987);
  });

  it("test_uint64", function () {
    class X extends Structure {
      static _fields_ = [["a", c_uint64, 64]];
    }
    const x = new X();
    x.a = 10n;
    assert.equal(x.a, 10n);
    x.a = 0xfedcba9876543211n;
    assert.equal(x.a, 0xfedcba9876543211n);
  });

  it("test_uint32_swap_little_endian", function () {
    class Little extends LittleEndianStructure {
      static _fields_ = [
        ["a", c_uint32, 24],
        ["b", c_uint32, 4],
        ["c", c_uint32, 4],
      ];
    }
    const b = Buffer.alloc(4);
    const x = Little.from_buffer(b);
    x.a = 0xabcdef;
    x.b = 1;
    x.c = 2;
    assert.deepEqual(b, Buffer.from([0xef, 0xcd, 0xab, 0x21]));
  });

  it("test_uint32_swap_big_endian", function () {
    class Big extends BigEndianStructure {
      static _fields_ = [
        ["a", c_uint32, 24],
        ["b", c_uint32, 4],
        ["c", c_uint32, 4],
      ];
    }
    const b = Buffer.alloc(4);
    const x = Big.from_buffer(b);
    x.a = 0xabcdef;
    x.b = 1;
    x.c = 2;
    assert.deepEqual(b, Buffer.from([0xab, 0xcd, 0xef, 0x12]));
  });

  it("test_union_bitfield", function () {
    class BitfieldUnion extends Union {
      static _fields_ = [
        ["a", c_uint32, 1],
        ["b", c_uint32, 2],
        ["c", c_uint32, 3],
      ];
    }
    assert.equal(sizeof(BitfieldUnion), 4);
    const b = Buffer.alloc(4);
    const x = BitfieldUnion.from_buffer(b);
    x.a = 1;
    assert.equal(bitCount(b), 1);
    x.b = 3;
    assert.equal(bitCount(b), 2);
    x.c = 7;
    assert.equal(bitCount(b), 3);
  });
});
