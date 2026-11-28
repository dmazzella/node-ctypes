import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ArgumentError, CDLL, Structure, c_char_p, c_wchar, c_wchar_p, create_string_buffer, create_unicode_buffer, sizeof, wstring_at } from "node-ctypes";
import { FIXTURE } from "../_support.js";

describe("UnicodeTestCase", function () {
  it("test_wcslen", function () {
    const dll = new CDLL(FIXTURE);
    const wcslen = dll.my_wcslen;
    wcslen.argtypes = [c_wchar_p];

    assert.equal(wcslen("abc"), 3);
    assert.equal(wcslen("ab\u2070"), 3);
    assert.throws(() => wcslen(Buffer.from([0x61, 0x62, 0xe4])), ArgumentError);
  });

  it("test_buffers", function () {
    // create_unicode_buffer() returns a Buffer: len() is sizeof(buf) / sizeof(c_wchar)
    // (guides/python.md#differences).
    let buf = create_unicode_buffer("abc");
    assert.equal(sizeof(buf) / sizeof(c_wchar), 4);
    buf = create_unicode_buffer("ab\u00e4\u00f6\u00fc");
    assert.equal(wstring_at(buf, 6), "ab\u00e4\u00f6\u00fc\0");
  });

  it("test_embedded_null", function () {
    class TestStruct extends Structure {
      static _fields_ = [["unicode", c_wchar_p]];
    }

    const t = new TestStruct();
    t.unicode = "foo\0bar\0\0";
    assert.equal(t.unicode, "foo");
  });
});

describe("StringTestCase", function () {
  it("test_func", function () {
    const dll = new CDLL(FIXTURE);
    const func = dll._testfunc_p_p;
    func.argtypes = [c_char_p];
    func.restype = c_char_p;
    // `bytes` results are JS strings decoded as UTF-8 (guides/python.md#differences):
    // an invalid UTF-8 byte reads as U+FFFD where CPython returns b"abc\xe4".
    // string_at() is the lossless (Latin1) reader.
    const sample = Buffer.from([0x61, 0x62, 0x63, 0xe4, 0]);
    assert.equal(func(sample), "abc\uFFFD");
  });

  it("test_buffers", function () {
    let buf = create_string_buffer(Buffer.from("abc"));
    assert.equal(buf.length, 4);
    const raw = Buffer.from([0x61, 0x62, 0xe4, 0xf6, 0xfc]);
    buf = create_string_buffer(raw);
    assert.deepEqual(buf.slice(), Buffer.from([0x61, 0x62, 0xe4, 0xf6, 0xfc, 0]));
  });
});
