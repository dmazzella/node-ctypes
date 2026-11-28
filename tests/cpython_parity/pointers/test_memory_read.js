import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import * as ctypes from "node-ctypes";
import { LIBC, bytes } from "../_support.js";
const { CDLL, Structure, Union, POINTER, pointer, ARRAY, sizeof, alignment, CFUNCTYPE, ArgumentError, create_string_buffer, create_unicode_buffer, c_buffer, c_int, c_char, c_wchar, c_char_p, c_void_p, c_size_t } = ctypes;
const platform = process.platform;

describe("TestPythonParity", function () {
  let libc;
  before(() => {
    libc = new CDLL(LIBC);
  });
  after(() => {
    if (libc) libc.close();
  });
  it("test_memmove_memset", function () {
    const words = ARRAY(ctypes.c_uint16, 4)(1, 2, 3, 4);
    const data = ARRAY(ctypes.c_uint8, 8)();
    ctypes.memmove(data, words, 8);
    assert.deepStrictEqual([...ARRAY(ctypes.c_uint16, 4).from_buffer(data)], [1, 2, 3, 4]);
    const raw = ARRAY(ctypes.c_uint8, 4)();
    ctypes.memset(raw, 0x7f, 2);
    assert.deepStrictEqual([...raw], [0x7f, 0x7f, 0, 0]);
    const ints = ARRAY(c_int, 4)(1, 2, 3, 4);
    ctypes.memmove(ctypes.addressof(ints) + BigInt(sizeof(c_int)), ints, 3 * sizeof(c_int));
    assert.deepStrictEqual([...ints], [1, 1, 2, 3]);
  });

  it("test_string_at_sources", function () {
    const buf = create_string_buffer("hello");
    const addr = ctypes.addressof(buf);
    assert.strictEqual(ctypes.string_at(buf), "hello");
    assert.strictEqual(ctypes.string_at(new c_char_p("world")), "world");
    assert.strictEqual(ctypes.string_at(new c_void_p(addr)), "hello");
    assert.strictEqual(ctypes.string_at(ctypes.cast(addr, POINTER(c_char))), "hello");
    assert.strictEqual(ctypes.string_at(ARRAY(c_char, 8).from_buffer(Buffer.from("arr\0xxxx"))), "arr");
    assert.strictEqual(ctypes.string_at({ _as_parameter_: addr }, 3), "hel");
    assert.strictEqual(ctypes.wstring_at(create_unicode_buffer("wide")), "wide");
    assert.strictEqual(ctypes.wstring_at(new ctypes.c_wchar_p("wz")), "wz");
    assert.throws(() => ctypes.string_at({}), ctypes.ArgumentError);
  });

  it("test_long_strings", function () {
    const big = create_string_buffer(2 * 1024 * 1024);
    ctypes.memset(big, 0x41, big.length - 1);
    assert.strictEqual(ctypes.string_at(ctypes.addressof(big)).length, big.length - 1);
    assert.strictEqual(new c_char_p(ctypes.addressof(big)).value.length, big.length - 1);
  });

  it("test_string_at_exact_size", function () {
    const b = create_string_buffer("A\0BC", 6);
    assert.strictEqual(ctypes.string_at(b, 4), "A\0BC");
    assert.strictEqual(ctypes.string_at(ctypes.addressof(b)), "A");
    const w = create_unicode_buffer("ab\0cd", 6);
    assert.strictEqual(ctypes.wstring_at(w, 5), "ab\0cd");
    assert.strictEqual(ctypes.wstring_at(ctypes.addressof(w)), "ab");
    class S extends Structure {
      static _fields_ = [["s", ctypes.c_wchar_p]];
    }
    const long = "x".repeat(5000) + "é😀";
    const st = new S();
    st.s = long;
    assert.strictEqual(st.s, long);
  });

  it("test_string_at_size_argument", function () {
    const sb = create_string_buffer("ab");
    assert.strictEqual(ctypes.string_at(sb, -1), "ab");
    assert.strictEqual(ctypes.string_at(sb, 1), "a");
    const ub = create_unicode_buffer("ab");
    assert.strictEqual(ctypes.wstring_at(ub, -1), "ab");
    assert.strictEqual(ctypes.wstring_at(ub, 1), "a");
    assert.throws(() => ctypes.string_at(sb, 1.5), ArgumentError);
    assert.throws(() => ctypes.wstring_at(ub, 1.5), ArgumentError);
  });

  it("test_string_at_argument_conversions", function () {
    const sb = create_string_buffer("abc");
    const ub = create_unicode_buffer("xyz");
    assert.strictEqual(ctypes.string_at(sb, true), "a");
    assert.strictEqual(ctypes.string_at(sb, false), "");
    assert.strictEqual(ctypes.wstring_at(ub, true), "x");
    assert.strictEqual(ctypes.string_at(sb, 2n ** 70n), "");
    assert.strictEqual(ctypes.string_at(sb, 2n ** 64n - 1n), "abc");
    assert.strictEqual(ctypes.string_at(null, 0), "");
    assert.strictEqual(ctypes.wstring_at(null, 0), "");
    assert.strictEqual(ctypes.string_at("a"), "a");
    assert.strictEqual(ctypes.wstring_at("ab"), "ab");
    assert.strictEqual(ctypes.wstring_at("ab", 1), "a");
    for (const [value, name] of [
      [0.5, "float"],
      [[], "list"],
    ]) {
      assert.throws(
        () => ctypes.string_at(value, 1),
        (error) => error instanceof ArgumentError && error.message === `argument 1: TypeError: '${name}' object cannot be interpreted as ctypes.c_void_p`,
      );
    }
    assert.throws(
      () => ctypes.string_at(sb, "1"),
      (error) => error instanceof ArgumentError && error.message === "argument 2: TypeError: 'str' object cannot be interpreted as an integer",
    );
  });
  it("test_string_at_size_is_c_int", function () {
    const sb = create_string_buffer("abc");
    const ub = create_unicode_buffer("xyz");
    assert.strictEqual(ctypes.string_at(sb, 2 ** 32 + 2), "ab");
    assert.strictEqual(ctypes.string_at(sb, 2n ** 32n + 2n), "ab");
    assert.strictEqual(ctypes.string_at(sb, 2 ** 34), "");
    assert.strictEqual(ctypes.string_at(sb, 2 ** 32 - 1), "abc");
    assert.strictEqual(ctypes.string_at(sb, -(2 ** 32) + 3), "abc");
    assert.strictEqual(ctypes.wstring_at(ub, 2 ** 32 + 1), "x");
    assert.strictEqual(ctypes.wstring_at(ub, 2n ** 64n + 2n), "xy");
    assert.strictEqual(ctypes.wstring_at(ub, 2 ** 40), "");
  });
  it("test_void_p_accepts_bytes", function () {
    const memcpy = libc.memcpy;
    memcpy.restype = c_void_p;
    memcpy.argtypes = [c_void_p, c_void_p, c_size_t];
    const dst = create_string_buffer(3);
    memcpy(dst, Buffer.from("abc"), 3);
    assert.strictEqual(dst.raw.toString("latin1"), "abc");
  });
});
