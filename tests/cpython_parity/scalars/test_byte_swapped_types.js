import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import * as c from "node-ctypes";
import { FIXTURE, bytes } from "../_support.js";

// The class c_long shares on this platform (CPython: c_int is c_long where
// long is 32-bit, c_longlong is c_long where it is 64-bit).
const LONG_ALIAS = c.sizeof(c.c_long) === c.sizeof(c.c_int) ? c.c_int : c.c_longlong;

describe("TestByteSwappedTypes", function () {
  let library;
  before(() => {
    library = new c.CDLL(FIXTURE);
  });
  after(() => library?.close());

  it("test_ctype_be_and_ctype_le_attributes", function () {
    assert.equal(c.c_long.__ctype_be__, LONG_ALIAS.__ctype_be__);
    assert.equal(c.c_int8.__ctype_be__, c.c_int8);
    assert.equal(c.c_uint8.__ctype_be__, c.c_uint8);
    assert.equal(c.c_char.__ctype_be__, c.c_char);
    assert.notEqual(c.c_bool.__ctype_be__, c.c_bool);
    assert.equal(c.c_bool.__ctype_be__.__ctype_le__, c.c_bool);
    // CPython's swapped c_bool stores and reads the byte as an integer.
    assert.equal(new c.c_bool.__ctype_be__(5).value, 5);
    assert.equal(new c.c_bool.__ctype_be__(true).value, 1);
    assert.equal(c.c_int16.__ctype_be__.__ctype_be__, c.c_int16.__ctype_be__);
    assert.equal(c.c_int16.__ctype_be__.__ctype_le__, c.c_int16);
    assert.equal(c.c_int16.__ctype_be__.prototype instanceof c.c_int16, false);
    for (const T of [c.c_void_p, c.c_char_p, c.c_wchar_p, c.c_wchar]) {
      assert.equal(T.__ctype_be__, undefined);
    }
    assert.equal(new c.c_int32.__ctype_be__(0x01020304).value, 0x01020304);
    assert.deepEqual(bytes(new c.c_int32.__ctype_be__(0x01020304)), Buffer.from([1, 2, 3, 4]));
  });

  it("test_swapped_fields_and_elements_read_as_int", function () {
    const BE = c.c_int32.__ctype_be__;
    const v = new BE(0x12345678);
    assert.strictEqual(v.value, 0x12345678);
    assert.deepStrictEqual(bytes(v), Buffer.from([0x12, 0x34, 0x56, 0x78]));
    assert.strictEqual(BE.__ctype_le__, c.c_int32);
    assert.strictEqual(c.c_int32.__ctype_le__, c.c_int32);
    assert.strictEqual(v instanceof c.c_int32, false);

    class Holder extends c.Structure {
      static _fields_ = [["v", BE]];
    }
    const h = new Holder(0x01020304);
    assert.strictEqual(typeof h.v, "number");
    assert.strictEqual(h.v, 0x01020304);

    const arr = c.ARRAY(BE, 2)(1, 2);
    assert.strictEqual(typeof arr[0], "number");
    assert.strictEqual(arr[0], 1);
    assert.strictEqual(arr[1], 2);
  });

  it("test_native_field_and_element_reject_swapped_instances", function () {
    class Fields extends c.Structure {
      static _fields_ = [["l", c.c_long]];
    }
    const s = new Fields();
    assert.throws(() => {
      s.l = new c.c_long.__ctype_be__(1);
    }, TypeError);
    const arr = c.ARRAY(c.c_long, 2)();
    assert.throws(() => {
      arr[0] = new c.c_long.__ctype_be__(1);
    }, TypeError);
  });

  it("test_pointer_to_swapped_type_is_distinct", function () {
    const BE = c.c_int32.__ctype_be__;
    const address = library.fixture_address;
    address.restype = c.c_size_t;
    address.argtypes = [c.POINTER(c.c_int32)];
    for (const argument of [new BE(1), c.byref(new BE(1)), c.pointer(new BE(1))]) {
      assert.throws(() => address(argument), c.ArgumentError);
    }
    address.argtypes = [c.POINTER(c.c_long.__ctype_be__)];
    const value = new LONG_ALIAS.__ctype_be__(1);
    assert.equal(address(c.byref(value)), c.addressof(value));
  });

  it("test_callback_with_swapped_types", function () {
    const BE = c.c_int32.__ctype_be__;
    const seen = [];
    function handler(value) {
      seen.push(value);
      return value;
    }
    const Prototype = c.CFUNCTYPE(BE, BE);
    const callback = Prototype(handler);
    const fn = library.fixture_scalar_callback;
    fn.restype = c.c_int32;
    fn.argtypes = [Prototype, c.c_int32];
    assert.equal(fn(callback, 1), 1);
    assert.deepEqual(seen, [0x01000000]);
  });

  it("test_swapped_restype", function () {
    const fn = library.fixture_scalar_i32;
    fn.argtypes = [c.c_int32];
    fn.restype = c.c_int32.__ctype_be__;
    assert.strictEqual(fn(1), 16777216);
  });

  it("test_swapped_bool_converts_as_unsigned_byte", function () {
    const B = c.c_bool.__ctype_be__;
    assert.deepEqual(
      [300, -1, true, 2n ** 100n].map((v) => new B(v).value),
      [44, 255, 1, 0],
    );
    for (const value of ["x", [], 1.5, null]) {
      assert.throws(() => new B(value), { name: "TypeError", message: /object cannot be interpreted as an integer$/ });
    }

    class Record extends c.BigEndianStructure {
      static _fields_ = [
        ["flag", c.c_bool],
        ["flags", c.ARRAY(c.c_bool, 2)],
      ];
    }
    const record = new Record();
    record.flag = 300;
    record.flags[0] = -1;
    assert.deepEqual([record.flag, record.flags[0]], [44, 255]);
    assert.equal(Record.flags.type.name, "c_bool_be_Array_2");
    assert.throws(
      () => {
        record.flag = "x";
      },
      { name: "TypeError", message: "'str' object cannot be interpreted as an integer" },
    );
    assert.throws(
      () => {
        record.flag = new c.c_bool(true);
      },
      { name: "TypeError", message: "incompatible types, c_bool instance instead of c_bool_be instance" },
    );
    // As an argument it converts with the truth value, as c_bool.
    const fn = library.fixture_scalar_u8;
    fn.argtypes = [B];
    fn.restype = c.c_uint8;
    assert.deepEqual([fn([]), fn(2n ** 100n), fn("x"), fn(5)], [0, 1, 1, 1]);
  });

  it("test_subclass_of_swapped_type_is_native", function () {
    class Native extends c.c_int32.__ctype_be__ {}
    assert.deepEqual(bytes(new Native(1)), Buffer.from([1, 0, 0, 0]));
    assert.equal(Native.__ctype_le__, Native);
    const swapped = Native.__ctype_be__;
    assert.equal(swapped.name, "Native_be");
    assert.equal(swapped.__ctype_le__, Native);
    assert.equal(swapped.prototype instanceof Native, false);
    assert.deepEqual(bytes(new swapped(1)), Buffer.from([0, 0, 0, 1]));

    class NativeBool extends c.c_bool.__ctype_be__ {}
    assert.equal(new NativeBool(5).value, true);
  });
});
