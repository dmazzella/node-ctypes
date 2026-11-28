import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ARRAY,
  ArgumentError,
  POINTER,
  Structure,
  Union,
  addressof,
  byref,
  c_byte,
  c_char_p,
  c_int,
  c_ubyte,
  c_void_p,
  c_wchar,
  cast,
  create_string_buffer,
  create_unicode_buffer,
  memmove,
  memoryview_at,
  memset,
  sizeof,
  string_at,
  wstring_at,
} from "node-ctypes";

describe("MemFunctionsTest", function () {
  it("test_overflow", function () {
    const maxsizeMinusOne = 2n ** 63n - 2n;
    assert.throws(() => wstring_at("foo", maxsizeMinusOne), RangeError);
    assert.throws(() => string_at(Buffer.from("foo"), maxsizeMinusOne), RangeError);
    // The size is a C int (modulo 2**32): only -1 reads up to the terminator.
    for (const size of [-2, 2 ** 31, -(2 ** 31)]) {
      assert.throws(() => string_at(Buffer.from("foo"), size), RangeError);
      assert.throws(() => wstring_at("foo", size), RangeError);
    }
    assert.equal(string_at(Buffer.from("foo"), Number.MAX_SAFE_INTEGER), "foo");
    assert.equal(wstring_at("foo", Number.MAX_SAFE_INTEGER), "foo");
    assert.equal(string_at(Buffer.from("foo"), 2 ** 32 + 2), "fo");
  });

  it("test_memmove", function () {
    // `bytes` results are JS strings (guides/python.md#differences).
    const a = create_string_buffer(64);
    const p = Buffer.from("Hello, World");
    const result = memmove(a, p, p.length);
    assert.equal(a.value, "Hello, World");
    assert.equal(string_at(result), "Hello, World");
    assert.equal(string_at(result, 5), "Hello");
    assert.equal(string_at(result, 16), "Hello, World\0\0\0\0");
    assert.equal(string_at(result, 0), "");
  });

  it("test_memset", function () {
    // `bytes` results are JS strings (guides/python.md#differences).
    const a = create_string_buffer(64);
    const result = memset(a, "x".charCodeAt(0), 16);
    assert.equal(a.value, "xxxxxxxxxxxxxxxx");
    assert.equal(string_at(result), "xxxxxxxxxxxxxxxx");
    assert.equal(string_at(a, 20), "xxxxxxxxxxxxxxxx\0\0\0\0");
  });

  it("test_cast", function () {
    // `bytes` results are JS strings (guides/python.md#differences).
    const a = ARRAY(c_ubyte, 32)(..."abcdef".split("").map((c) => c.charCodeAt(0)));
    assert.equal(cast(a, c_char_p).value, "abcdef");
    const bytePtr = cast(a, POINTER(c_byte));
    assert.deepEqual(
      Array.from({ length: 7 }, (_, i) => bytePtr[i]),
      [97, 98, 99, 100, 101, 102, 0],
    );
  });

  it("test_string_at", function () {
    // `bytes` results are JS strings (guides/python.md#differences).
    const s = string_at(Buffer.from("foo bar"));
    assert.equal(s, "foo bar");
    assert.equal(string_at(Buffer.from("foo bar"), 7), "foo bar");
    assert.equal(string_at(Buffer.from("foo bar"), 3), "foo");
  });

  it("test_wstring_at", function () {
    const p = create_unicode_buffer("Hello, World");
    const a = create_unicode_buffer(64);
    memmove(a, p, p.length * sizeof(c_wchar));
    assert.equal(a.value, "Hello, World");
    assert.equal(wstring_at(a), "Hello, World");
    assert.equal(wstring_at(a, 5), "Hello");
    assert.equal(wstring_at(a, 16), "Hello, World\0\0\0\0");
    assert.equal(wstring_at(a, 0), "");
  });

  it("test_memoryview_at", function () {
    const b = ARRAY(c_byte, 10)();
    const init = Buffer.from("initialval");
    for (const foreignPtr of [b, cast(b, c_void_p), byref(b), addressof(b)]) {
      for (let i = 0; i < b.length; i++) b[i] = init[i];
      const v = memoryview_at(foreignPtr, b.length);
      assert.deepEqual(Buffer.from(v), init);
      b[0] = "X".charCodeAt(0);
      assert.equal(v[0], "X".charCodeAt(0));
      v[1] = "Y".charCodeAt(0);
      assert.equal(b[1], "Y".charCodeAt(0));

      assert.throws(() => memoryview_at(foreignPtr, -1), RangeError);
      assert.throws(() => memoryview_at(foreignPtr, 2n ** 63n), RangeError);
      assert.equal(memoryview_at(foreignPtr, 0).length, 0);
    }
  });

  it("test_memoryview_at_readonly", function () {
    const b = ARRAY(c_byte, 10)();
    const init = Buffer.from("initialval");
    for (const foreignPtr of [b, cast(b, c_void_p), byref(b), addressof(b)]) {
      for (let i = 0; i < b.length; i++) b[i] = init[i];
      const ro = memoryview_at(foreignPtr, b.length, true);
      assert.equal(ro.readonly, true);
      assert.deepEqual(Buffer.from(ro), init);
      b[0] = "0".charCodeAt(0);
      assert.equal(ro[0], "0".charCodeAt(0));
      assert.throws(() => {
        ro[0] = 0;
      }, TypeError);
      assert.throws(() => {
        c_byte.from_buffer(ro);
      }, TypeError);
      assert.equal(c_byte.from_buffer_copy(ro).value, b[0]);
      const rw = memoryview_at(foreignPtr, b.length, false);
      assert.equal(c_byte.from_buffer(rw).value, b[0]);
    }
  });
  it("test_memoryview_at_argument_types", function () {
    class S extends Structure {
      static _fields_ = [["a", c_int]];
    }

    class U extends Union {
      static _fields_ = [["a", c_int]];
    }

    const param = { _as_parameter_: new S() };
    for (const bad of [new S(), new U(), new c_int(1), param, 1.5]) {
      assert.throws(() => memoryview_at(bad, 4), ArgumentError);
    }
    const b = ARRAY(c_byte, 4)(1, 2, 3, 4);
    for (const good of [b, byref(b), cast(b, c_void_p), POINTER(c_byte)(c_byte.from_buffer(b)), addressof(b)]) {
      assert.deepEqual(Buffer.from(memoryview_at(good, 4)), Buffer.from([1, 2, 3, 4]));
    }
  });
});
