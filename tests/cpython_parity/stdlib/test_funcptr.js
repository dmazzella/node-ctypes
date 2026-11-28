import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CDLL, CFUNCTYPE, Structure, c_byte, c_char_p, c_int, c_long, c_uint, c_void_p, create_string_buffer, sizeof } from "node-ctypes";
import { FIXTURE } from "../_support.js";

describe("CFuncPtrTestCase", function () {
  it("test_basic", function () {
    const X = CFUNCTYPE(c_int, c_int, c_int);
    const x = X((...args) => args.length);
    try {
      assert.equal(x.restype, c_int);
      assert.deepEqual([...x.argtypes], [c_int, c_int]);
      assert.equal(sizeof(x), sizeof(c_void_p));
    } finally {
      x.release();
    }
  });

  it("test_first", function () {
    const CdeclCallback = CFUNCTYPE(c_int, c_int, c_int);
    const c = CdeclCallback((a, b) => a + b);
    try {
      assert.equal(c(1, 2), 3);
    } finally {
      c.release();
    }
  });

  it("test_structures", function () {
    const WNDPROC = CFUNCTYPE(c_long, c_int, c_int, c_int, c_int);

    class WNDCLASS extends Structure {
      static _fields_ = [
        ["style", c_uint],
        ["lpfnWndProc", WNDPROC],
        ["lpszMenuName", c_char_p],
      ];
    }

    const wc = new WNDCLASS();
    const cb = WNDPROC((a, b, c, d) => a + b + c + d);
    try {
      wc.lpfnWndProc = cb;
      assert.equal(wc.lpfnWndProc(1, 2, 3, 4), 10n);
    } finally {
      cb.release();
    }
  });

  it("test_dllfunctions", function () {
    // `bytes` results are JS strings (guides/python.md#differences).
    const lib = new CDLL(FIXTURE);
    try {
      const strchr = lib.my_strchr;
      strchr.restype = c_char_p;
      strchr.argtypes = [c_char_p, c_byte];
      assert.equal(strchr(Buffer.from("abcdefghi\0"), "b".charCodeAt(0)), "bcdefghi");
      assert.equal(strchr(Buffer.from("abcdefghi\0"), "x".charCodeAt(0)), null);

      const strtok = lib.my_strtok;
      strtok.restype = c_char_p;
      strtok.argtypes = [c_char_p, c_char_p];
      const buf = create_string_buffer(Buffer.from("a\nb\nc"));
      assert.equal(strtok(buf, Buffer.from("\n")), "a");
      assert.equal(strtok(null, Buffer.from("\n")), "b");
      assert.equal(strtok(null, Buffer.from("\n")), "c");
      assert.equal(strtok(null, Buffer.from("\n")), null);
    } finally {
      lib.close();
    }
  });

  it("test_abstract", function () {
    assert.throws(() => CFUNCTYPE()("invalid"), TypeError);
  });
});
