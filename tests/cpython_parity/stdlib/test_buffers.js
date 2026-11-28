import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { c_char, c_wchar, create_string_buffer, create_unicode_buffer, sizeof, wstring_at } from "node-ctypes";
import { bytes } from "../_support.js";

// create_string_buffer() and create_unicode_buffer() return Buffers: indexing
// reads bytes, and Python's len() of a unicode buffer is
// sizeof(b) / sizeof(c_wchar) (guides/python.md#differences).
describe("StringBufferTestCase", function () {
  it("test_buffer", function () {
    let b = create_string_buffer(32);
    assert.equal(b.length, 32);
    assert.equal(sizeof(b), 32 * sizeof(c_char));
    assert.equal(b[0], 0);

    b = create_string_buffer(Buffer.from("abc"));
    assert.equal(b.length, 4);
    assert.equal(sizeof(b), 4 * sizeof(c_char));
    assert.equal(b[0], 0x61);
    assert.deepEqual(Buffer.from(b.slice()), Buffer.from("abc\0"));
    // A JS string is encoded as UTF-8 bytes (guides/functions.md), where Python rejects a str.
    assert.deepEqual(Buffer.from(create_string_buffer("abc")), Buffer.from("abc\0"));
  });

  it("test_buffer_interface", function () {
    assert.equal(bytes(create_string_buffer(0)).length, 0);
    assert.equal(bytes(create_string_buffer(1)).length, 1);
  });

  it("test_unicode_buffer", function () {
    let b = create_unicode_buffer(32);
    assert.equal(sizeof(b) / sizeof(c_wchar), 32);
    assert.equal(sizeof(b), 32 * sizeof(c_wchar));
    assert.equal(typeof b.value, "string");

    b = create_unicode_buffer("abc");
    assert.equal(sizeof(b) / sizeof(c_wchar), 4);
    assert.equal(sizeof(b), 4 * sizeof(c_wchar));
    assert.equal(b.value[0], "a");
    assert.equal(wstring_at(b, 4), "abc\0");
    assert.throws(() => create_unicode_buffer(Buffer.from("abc")), TypeError);
  });

  it("test_unicode_conversion", function () {
    const b = create_unicode_buffer("abc");
    assert.equal(sizeof(b) / sizeof(c_wchar), 4);
    assert.equal(b.value, "abc");
    assert.throws(() => create_unicode_buffer(Buffer.from("abc")), TypeError);
  });

  it("test_create_unicode_buffer_non_bmp", function () {
    const expected = sizeof(c_wchar) === 2 ? 5 : 3;
    for (const s of ["\u{10000}\u{100000}", "\u{10000}\u{10ffff}"]) {
      const b = create_unicode_buffer(s);
      assert.equal(sizeof(b) / sizeof(c_wchar), expected);
      assert.equal(wstring_at(b, expected).at(-1), "\0");
    }
  });
});
