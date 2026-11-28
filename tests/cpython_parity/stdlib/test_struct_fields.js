import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ARRAY, AttributeError, CField, Structure, Union, c_byte, c_char, c_int, sizeof } from "node-ctypes";
import { bytes } from "../_support.js";

function runFieldsTests(baseCls) {
  return {
    test_1_A() {
      class X extends baseCls {}
      assert.equal(sizeof(X), 0);
      X._fields_ = [];
      assert.throws(() => {
        X._fields_ = [];
      }, AttributeError);
      assert.deepEqual(X._fields_, []);
    },
    test_1_B() {
      class X extends baseCls {
        static _fields_ = [];
      }
      assert.equal(sizeof(X), 0);
      assert.throws(() => {
        X._fields_ = [];
      }, AttributeError);
      assert.deepEqual(X._fields_, []);
    },
    test_2() {
      class X extends baseCls {}
      new X();
      assert.throws(() => {
        X._fields_ = [];
      }, AttributeError);
    },
    test_3() {
      class X extends baseCls {}
      class Y extends baseCls {
        static _fields_ = [["x", X]];
      }
      assert.equal(sizeof(Y), 0);
      assert.throws(() => {
        X._fields_ = [];
      }, AttributeError);
    },
    test_4() {
      class X extends baseCls {}
      class Y extends X {}
      sizeof(Y);
      assert.throws(() => {
        X._fields_ = [];
      }, AttributeError);
      Y._fields_ = [];
      assert.throws(() => {
        X._fields_ = [];
      }, AttributeError);
    },
    test_5() {
      class X extends baseCls {
        static _fields_ = [["char", ARRAY(c_char, 5)]];
      }
      const x = new X(Buffer.from("#####"));
      x.char = Buffer.from("a\0b\0");
      assert.deepEqual(bytes(x), Buffer.from("a\x00###"));
    },
    test_6() {
      assert.throws(() => new CField(), TypeError);
    },
    test_invalid_byte_size_raises_gh132470() {
      assert.throws(() => new CField({ name: "a", type: c_byte, byte_size: 2, byte_offset: 2, index: 1, _internal_use: true }), RangeError);
    },
    test_bitfield_overflow_error_message() {
      assert.throws(() => new CField({ name: "x", type: c_byte, byte_size: 1, byte_offset: 0, index: 0, _internal_use: true, bit_size: 7, bit_offset: 2 }), /bit field 'x' overflows its type \(2 \+ 7 > 8\)/);
    },
  };
}

describe("StructFieldsTestCase", function () {
  it("test_1_A", function () {
    runFieldsTests(Structure).test_1_A();
  });
  it("test_1_B", function () {
    runFieldsTests(Structure).test_1_B();
  });
  it("test_2", function () {
    runFieldsTests(Structure).test_2();
  });
  it("test_3", function () {
    runFieldsTests(Structure).test_3();
  });
  it("test_4", function () {
    runFieldsTests(Structure).test_4();
  });
  it("test_5", function () {
    runFieldsTests(Structure).test_5();
  });
  it("test_6", function () {
    runFieldsTests(Structure).test_6();
  });
  it("test_invalid_byte_size_raises_gh132470", function () {
    runFieldsTests(Structure).test_invalid_byte_size_raises_gh132470();
  });
  it("test_bitfield_overflow_error_message", function () {
    runFieldsTests(Structure).test_bitfield_overflow_error_message();
  });
  it("test_layout_offsets", function () {
    class X extends Structure {
      static _fields_ = [
        ["a", c_byte],
        ["b", c_int],
      ];
    }
    assert.equal(X.a.offset, 0);
    assert.equal(X.a.size, 1);
    assert.ok(X.b.offset >= 4);
    assert.equal(X.b.size, 4);
  });
});

describe("UnionFieldsTestCase", function () {
  it("test_1_A", function () {
    runFieldsTests(Union).test_1_A();
  });
  it("test_1_B", function () {
    runFieldsTests(Union).test_1_B();
  });
  it("test_2", function () {
    runFieldsTests(Union).test_2();
  });
  it("test_3", function () {
    runFieldsTests(Union).test_3();
  });
  it("test_4", function () {
    runFieldsTests(Union).test_4();
  });
  it("test_5", function () {
    runFieldsTests(Union).test_5();
  });
  it("test_6", function () {
    runFieldsTests(Union).test_6();
  });
  it("test_invalid_byte_size_raises_gh132470", function () {
    runFieldsTests(Union).test_invalid_byte_size_raises_gh132470();
  });
  it("test_bitfield_overflow_error_message", function () {
    runFieldsTests(Union).test_bitfield_overflow_error_message();
  });
  it("test_union_fields", function () {
    class U extends Union {
      static _fields_ = [
        ["a", c_int],
        ["c", c_char],
      ];
    }
    assert.equal(U.a.offset, 0);
    assert.equal(U.c.offset, 0);
    assert.equal(sizeof(U), sizeof(c_int));
  });
});
