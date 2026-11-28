import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ARRAY, byref, c_char, c_wchar, create_string_buffer, create_unicode_buffer, sizeof } from "node-ctypes";

describe("StringArrayTestCase", function () {
  it("test_char_array", function () {
    // `bytes` results are JS strings (guides/python.md#differences).
    const BUF = ARRAY(c_char, 4);
    const buf = BUF(Buffer.from("a"), Buffer.from("b"), Buffer.from("c"));
    assert.equal(buf.value, "abc");
    assert.deepEqual(buf.raw, Buffer.from("abc\0"));

    buf.value = Buffer.from("ABCD");
    assert.equal(buf.value, "ABCD");
    assert.deepEqual(buf.raw, Buffer.from("ABCD"));

    buf.value = Buffer.from("x");
    assert.equal(buf.value, "x");
    assert.deepEqual(buf.raw, Buffer.from("x\0CD"));

    buf[1] = Buffer.from("Z");
    assert.equal(buf.value, "xZCD");
    assert.deepEqual(buf.raw, Buffer.from("xZCD"));

    assert.throws(() => {
      buf.value = Buffer.from("aaaaaaaa");
    }, RangeError);
    assert.throws(() => {
      buf.value = 42;
    }, TypeError);
  });

  it("test_create_string_buffer_value", function () {
    // `bytes` results are JS strings (guides/python.md#differences).
    const buf = create_string_buffer(32);
    buf.value = Buffer.from("Hello, World");
    assert.equal(buf.value, "Hello, World");
    // A Uint8Array is bytes for a c_char array `.value` (guides/structures.md
    // "Structs, unions, bit fields, arrays"); CPython rejects a memoryview.
    buf.value = new Uint8Array(Buffer.from("abc"));
    assert.equal(buf.value, "abc");
    assert.throws(() => {
      buf.raw = Buffer.alloc(100, 0x78);
    }, RangeError);
  });

  it("test_create_string_buffer_raw", function () {
    // `bytes` results are JS strings (guides/python.md#differences).
    const buf = create_string_buffer(32);
    buf.raw = new Uint8Array(Buffer.from("Hello, World"));
    assert.equal(buf.value, "Hello, World");
    assert.throws(() => {
      buf.raw = new Uint8Array(Buffer.alloc(100, 0x78));
    }, RangeError);
  });

  it("test_param_1", function () {
    const BUF = ARRAY(c_char, 4);
    const buf = BUF();
    assert.equal(buf.length, 4);
  });

  it("test_param_2", function () {
    const BUF = ARRAY(c_char, 4);
    const buf = BUF();
    assert.deepEqual(buf.raw, Buffer.alloc(4));
  });

  it("test_del_segfault", function () {
    const BUF = ARRAY(c_char, 4);
    const buf = BUF();
    assert.throws(() => {
      delete buf.raw;
    }, TypeError);
  });
});

describe("WStringArrayTestCase", function () {
  it("test_wchar_array", function () {
    const BUF = ARRAY(c_wchar, 4);
    const buf = BUF("a", "b", "c");
    assert.equal(buf.value, "abc");

    buf.value = "ABCD";
    assert.equal(buf.value, "ABCD");

    buf.value = "x";
    assert.equal(buf.value, "x");

    buf[1] = "Z";
    assert.equal(buf.value, "xZCD");
  });

  it("test_nonbmp", { skip: sizeof(c_wchar) < 4 && "sizeof(wchar_t) is smaller than 4 bytes" }, function () {
    const u = String.fromCodePoint(0x10ffff);
    const w = new c_wchar(u);
    assert.equal(w.value, u);
  });
});

describe("WStringTestCase", function () {
  it("test_wchar", function () {
    new c_wchar("x");
    assert.ok(byref(new c_wchar("x")));
    assert.equal(new c_wchar("x").value, "x");
  });

  it("test_basic_wstrings", function () {
    let cs = create_unicode_buffer("abcdef");
    assert.equal(cs.value, "abcdef");
    cs.value = "abc";
    assert.equal(cs.value, "abc");
    cs.value = "def\0z";
    assert.equal(cs.value, "def");
    assert.equal(create_unicode_buffer("abc\0def").value, "abc");
    cs = create_unicode_buffer(3);
    assert.equal(cs.value, "");
    cs.value = "abc";
    assert.equal(cs.value, "abc");
  });

  it("test_toolong", function () {
    let cs = create_unicode_buffer("abc");
    assert.throws(() => {
      cs.value = "abcdef";
    }, RangeError);

    cs = create_unicode_buffer(4);
    assert.throws(() => {
      cs.value = "abcdef";
    }, RangeError);
  });
});
