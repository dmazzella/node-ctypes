import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import * as c from "node-ctypes";
import { FIXTURE } from "../_support.js";

function addressOfValue(value) {
  return c.c_void_p.from_buffer(value).value;
}

describe("TestVoidPointer", function () {
  let library;
  before(() => {
    library = new c.CDLL(FIXTURE);
  });
  after(() => library?.close());

  it("test_accepts_only_integer_addresses", function () {
    const mask = (1n << BigInt(8 * c.sizeof(c.c_void_p))) - 1n;
    assert.equal(new c.c_void_p(-1).value, mask);
    assert.equal(new c.c_void_p(true).value, 1n);
    assert.equal(new c.c_void_p(false).value, null);
    for (const value of [new c.c_char_p("a"), new c.c_void_p(5), Buffer.from("ab"), c.pointer(new c.c_int32(1)), "12", 1.5]) {
      assert.throws(() => new c.c_void_p(value), TypeError);
    }
    const p = new c.c_void_p();
    assert.throws(() => {
      p.value = new c.c_double(1);
    }, TypeError);
    class Record extends c.Structure {
      static _fields_ = [["p", c.c_void_p]];
    }
    const record = new Record();
    record.p = new c.c_void_p(5);
    assert.equal(record.p, 5n);
    record.p = -1;
    assert.equal(record.p, mask);
    for (const value of [new c.c_char_p("a"), Buffer.from("ab")]) {
      assert.throws(() => {
        record.p = value;
      }, TypeError);
    }
  });

  it("test_conversion_error_message", function () {
    for (const value of ["123", 1.5, new c.c_double(1), new c.c_int32(1)]) {
      assert.throws(() => new c.c_void_p(value), { name: "TypeError", message: "cannot be converted to pointer" });
    }
    const p = new c.c_void_p();
    for (const value of [new c.c_double(1), "hello"]) {
      assert.throws(
        () => {
          p.value = value;
        },
        { name: "TypeError", message: "cannot be converted to pointer" },
      );
    }
  });

  it("test_field_rejects_pointers_and_arrays", function () {
    class Record extends c.Structure {
      static _fields_ = [["vp", c.c_void_p]];
    }
    const s = new Record();
    for (const value of [c.pointer(new c.c_int32(1)), c.ARRAY(c.c_int32, 2)()]) {
      assert.throws(() => {
        s.vp = value;
      }, TypeError);
    }
  });

  it("test_argument_accepts_addresses_and_rejects_values", function () {
    class Record extends c.Structure {
      static _fields_ = [["a", c.c_int32]];
    }
    const fn = library.fixture_address;
    fn.restype = c.c_size_t;
    fn.argtypes = [c.c_void_p];
    for (const value of [new c.c_int32(5), new c.c_double(1), new Record(), 1.5]) {
      assert.throws(() => fn(value), c.ArgumentError);
    }
    const buffer = c.create_string_buffer("x");
    assert.equal(fn(buffer), c.addressof(buffer));
    assert.equal(fn(c.byref(buffer)), c.addressof(buffer));
    const target = new c.c_int32(1);
    assert.equal(fn(c.pointer(target)), c.addressof(target));
    assert.equal(fn(-1), (1n << BigInt(8 * c.sizeof(c.c_void_p))) - 1n);
    const length = library.fixture_wstring_length;
    length.restype = c.c_size_t;
    length.argtypes = [c.c_void_p];
    assert.equal(length("abcd"), 4n);
  });

  it("test_from_param", function () {
    assert.equal(c.c_void_p.from_param(null), null);
    assert.notEqual(c.c_void_p.from_param(new c.c_char_p("a")), null);
    const target = c.pointer(new c.c_int32(1));
    assert.equal(c.c_void_p.from_param(target), target);
    const array = c.ARRAY(c.c_int32, 2)();
    assert.equal(c.c_void_p.from_param(array), array);
    class Record extends c.Structure {
      static _fields_ = [["a", c.c_int32]];
    }
    for (const value of [new c.c_int32(5), new Record(), 1.5]) {
      assert.throws(() => c.c_void_p.from_param(value), TypeError);
    }
  });
});

describe("TestStringPointers", function () {
  let library;
  before(() => {
    library = new c.CDLL(FIXTURE);
  });
  after(() => library?.close());

  it("test_integer_addresses", function () {
    const mask = (1n << BigInt(8 * c.sizeof(c.c_void_p))) - 1n;
    for (const T of [c.c_char_p, c.c_wchar_p]) {
      assert.equal(addressOfValue(new T(-1)), mask);
      assert.equal(addressOfValue(new T(1n << 64n)), null);
      assert.equal(addressOfValue(new T(true)), 1n);
      for (const value of [{}, 1.5]) {
        assert.throws(() => new T(value), TypeError);
      }
    }
    class Record extends c.Structure {
      static _fields_ = [
        ["s", c.c_char_p],
        ["w", c.c_wchar_p],
      ];
    }
    const record = new Record();
    record.s = -1;
    record.w = true;
    assert.equal(c.c_void_p.from_buffer(record, 0).value, mask);
    assert.equal(c.c_void_p.from_buffer(record, c.sizeof(c.c_void_p)).value, 1n);
  });

  it("test_rejects_foreign_buffers", function () {
    assert.equal(new c.c_char_p(Buffer.from("ab\0cd", "latin1")).value, "ab");
    assert.throws(() => new c.c_wchar_p(Buffer.from("ab")), TypeError);
    assert.throws(() => new c.c_char_p(c.create_string_buffer("ab")), TypeError);
    assert.throws(() => new c.c_wchar_p(c.create_unicode_buffer("ab")), TypeError);
    class Record extends c.Structure {
      static _fields_ = [
        ["s", c.c_char_p],
        ["w", c.c_wchar_p],
      ];
    }
    const record = new Record();
    record.s = Buffer.from("xy");
    assert.equal(record.s, "xy");
    assert.throws(() => {
      record.w = Buffer.from("ab");
    }, TypeError);
    assert.throws(() => {
      record.s = c.create_string_buffer("ab");
    }, TypeError);
  });

  it("test_arguments_check_buffer_width", function () {
    const narrow = library.fixture_string_length;
    narrow.restype = c.c_size_t;
    narrow.argtypes = [c.c_char_p];
    const wide = library.fixture_wstring_length;
    wide.restype = c.c_size_t;
    wide.argtypes = [c.c_wchar_p];
    const strbuf = c.create_string_buffer("abcdef");
    const unibuf = c.create_unicode_buffer("abc");
    assert.equal(narrow(strbuf), 6n);
    assert.equal(wide(unibuf), 3n);
    for (const [fn, value] of [
      [narrow, unibuf],
      [narrow, c.byref(strbuf)],
      [wide, strbuf],
      [wide, c.byref(unibuf)],
      [wide, Buffer.from("ab")],
    ]) {
      assert.throws(() => fn(value), c.ArgumentError);
    }
    const pointerWide = library.fixture_wstring_length;
    pointerWide.argtypes = [c.POINTER(c.c_wchar)];
    assert.throws(() => pointerWide(strbuf), c.ArgumentError);
    assert.equal(pointerWide(unibuf), 3n);
    const pointerNarrow = library.fixture_string_length;
    pointerNarrow.argtypes = [c.POINTER(c.c_char)];
    assert.equal(pointerNarrow(strbuf), 6n);
    for (const value of [unibuf, c.byref(strbuf)]) {
      assert.throws(() => pointerNarrow(value), c.ArgumentError);
    }
    const address = library.fixture_address;
    address.restype = c.c_size_t;
    address.argtypes = [c.POINTER(c.c_ubyte)];
    assert.throws(() => address(strbuf), c.ArgumentError);
  });
});
