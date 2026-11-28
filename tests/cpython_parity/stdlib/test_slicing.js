import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ARRAY, CDLL, POINTER, c_byte, c_char, c_char_p, c_int, c_short, c_void_p, c_wchar, sizeof } from "node-ctypes";
import { FIXTURE } from "../_support.js";

describe("SlicesTestCase", function () {
  it("test_getslice_cint", function () {
    const init = Array.from({ length: 100 }, (_, i) => 1100 + i);
    const a = ARRAY(c_int, 100)(...init);
    assert.deepEqual(a.slice(0, 2), init.slice(0, 2));
    assert.deepEqual(a.slice(init.length - 10, init.length - 5), init.slice(init.length - 10, init.length - 5));
  });

  it("test_setslice_cint", function () {
    const b = Array.from({ length: 100 }, (_, i) => 1100 + i);
    const a = ARRAY(c_int, 100)(...b);

    for (let i = 32; i < 47; i++) a[i] = i;
    assert.deepEqual(
      a.slice(32, 47),
      Array.from({ length: 15 }, (_, k) => 32 + k),
    );
    for (let i = 32; i < 47; i++) a[i] = i + 100;
    assert.deepEqual(
      a.slice(32, 47),
      Array.from({ length: 15 }, (_, k) => 132 + k),
    );
    a.fill(0, 32, 47);
    assert.deepEqual(a.slice(32, 47), new Array(15).fill(0));
    for (let i = 32; i < 47; i++) a[i] = b[i];
    assert.deepEqual(a.slice(), b);

    assert.throws(() => {
      a[0] = "a";
    }, TypeError);
    assert.throws(() => {
      a[0] = 3.14;
    }, TypeError);
    // Writes outside the array throw RangeError (guides/python.md#differences);
    // JS has no slice assignment for Python's size-mismatch ValueError.
    assert.throws(() => {
      a[100] = 1;
    }, RangeError);
  });

  it("test_char_ptr", function () {
    const s = Buffer.from("abcdefghijklmnopqrstuvwxyz");
    const dll = new CDLL(FIXTURE);
    dll.my_strdup.restype = POINTER(c_char);
    dll.my_strdup.argtypes = [c_char_p];
    dll.my_free.restype = null;
    dll.my_free.argtypes = [c_void_p];
    let res = dll.my_strdup(s);
    // `bytes` results are JS strings (guides/python.md#differences).
    const chars = Array.from({ length: s.length }, (_, i) => res[i]).join("");
    assert.equal(chars, "abcdefghijklmnopqrstuvwxyz");
    assert.equal(chars.slice(0, 3), "abc");
    dll.my_free(res);

    dll.my_strdup.restype = POINTER(c_byte);
    res = dll.my_strdup(s);
    assert.deepEqual(
      Array.from({ length: s.length }, (_, i) => res[i]),
      Array.from({ length: 26 }, (_, i) => "a".charCodeAt(0) + i),
    );
    dll.my_free(res);
  });

  it("test_char_ptr_with_free", function () {
    const dll = new CDLL(FIXTURE);
    const s = Buffer.from("abcdefghijklmnopqrstuvwxyz");

    class allocated_c_char_p extends c_char_p {}

    dll.my_free.restype = null;
    dll.my_free.argtypes = [c_void_p];
    dll.my_strdup.restype = allocated_c_char_p;
    dll.my_strdup.argtypes = [c_char_p];
    dll.my_strdup.errcheck = function (result) {
      const retval = result.value;
      dll.my_free(result);
      return retval;
    };
    try {
      const res = dll.my_strdup(s);
      // `bytes` results are JS strings (guides/python.md#differences).
      assert.equal(res, "abcdefghijklmnopqrstuvwxyz");
    } finally {
      dll.my_strdup.errcheck = null;
    }
  });

  it("test_char_array", function () {
    const s = Buffer.from("abcdefghijklmnopqrstuvwxyz\0");
    const p = ARRAY(c_char, 27)(...s);
    // `bytes` results are JS strings; `.raw` is a Buffer (guides/python.md#differences).
    assert.equal(p.slice(), "abcdefghijklmnopqrstuvwxyz\0");
    assert.deepEqual(p.raw, s);
  });

  it("test_wchar_ptr", function () {
    const s = "abcdefghijklmnopqrstuvwxyz";
    const dll = new CDLL(FIXTURE);
    dll.my_wcsdup.restype = POINTER(c_wchar);
    dll.my_wcsdup.argtypes = [POINTER(c_wchar)];
    dll.my_free.restype = null;
    dll.my_free.argtypes = [c_void_p];
    let res = dll.my_wcsdup(s);
    assert.equal(Array.from({ length: s.length + 1 }, (_, i) => res[i]).join(""), `${s}\0`);
    dll.my_free(res);

    dll.my_wcsdup.restype = POINTER(sizeof(c_wchar) === sizeof(c_short) ? c_short : c_int);
    res = dll.my_wcsdup(s);
    assert.deepEqual(
      Array.from({ length: s.length }, (_, i) => res[i]),
      Array.from({ length: 26 }, (_, i) => "a".charCodeAt(0) + i),
    );
    dll.my_free(res);
  });
});
