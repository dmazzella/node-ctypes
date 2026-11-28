import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ARRAY, Structure, c_char, c_char_p, c_wchar, c_wchar_p } from "node-ctypes";

describe("BytesTest", function () {
  it("test_c_char", function () {
    // `bytes` results are JS strings, and `c_char` data also accept a JS
    // string (guides/python.md#differences and #migrating-from-1x), so the
    // Python str rejections have no JS counterpart.
    const x = new c_char(Buffer.from("x"));
    x.value = Buffer.from("y");
    assert.equal(x.value, "y");
    assert.equal(c_char.from_param(Buffer.from("x")).value, "x");
    assert.equal(Buffer.from(c_char.from_param(Buffer.from([0xbd])).value, "latin1")[0], 0xbd);
    const arr = ARRAY(c_char, 3)(Buffer.from("a"), Buffer.from("b"), Buffer.from("c"));
    assert.deepEqual(arr.raw, Buffer.from("abc"));
  });

  it("test_c_wchar", function () {
    const x = new c_wchar("x");
    assert.throws(() => new c_wchar(Buffer.from("x")), TypeError);
    x.value = "y";
    assert.equal(x.value, "y");
    assert.throws(() => {
      x.value = Buffer.from("y");
    }, TypeError);
    assert.equal(c_wchar.from_param("x").value, "x");
    assert.throws(() => c_wchar.from_param(Buffer.from("x")), TypeError);
    const arr = ARRAY(c_wchar, 3)("a", "b", "c");
    assert.equal(arr.value, "abc");
    assert.throws(() => ARRAY(c_wchar, 3)(Buffer.from("a"), Buffer.from("b"), Buffer.from("c")), TypeError);
  });

  it("test_c_char_p", function () {
    // `bytes` results are JS strings; a JS string is UTF-8 encoded (guides/python.md#differences).
    const p = new c_char_p(Buffer.from("foo bar"));
    assert.equal(p.value, "foo bar");
  });

  it("test_c_wchar_p", function () {
    const p = new c_wchar_p("foo bar");
    assert.equal(p.value, "foo bar");
    assert.throws(() => new c_wchar_p(Buffer.from("foo bar")), TypeError);
  });

  it("test_struct", function () {
    class X extends Structure {
      static _fields_ = [["a", ARRAY(c_char, 3)]];
    }

    // `c_char * n` fields read and write as strings (guides/python.md#differences).
    const x = new X(Buffer.from("abc"));
    assert.equal(x.a, "abc");
    assert.equal(typeof x.a, "string");
  });

  it("test_struct_W", function () {
    class X extends Structure {
      static _fields_ = [["a", ARRAY(c_wchar, 3)]];
    }

    const x = new X("abc");
    assert.throws(() => new X(Buffer.from("abc")), TypeError);
    assert.equal(x.a, "abc");
    assert.equal(typeof x.a, "string");
  });
});
