import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ArgumentError, CDLL, CFUNCTYPE, c_char, c_char_p, c_void_p } from "node-ctypes";
import { FIXTURE } from "../_support.js";

describe("ReturnFuncPtrTestCase", function () {
  it("test_with_prototype", function () {
    // `bytes` results are JS strings (guides/python.md#differences).
    const dll = new CDLL(FIXTURE);
    const get_strchr = dll.get_strchr;
    get_strchr.restype = CFUNCTYPE(c_char_p, c_char_p, c_char);
    const strchr = get_strchr();
    assert.equal(strchr(Buffer.from("abcdef\0"), Buffer.from("b")), "bcdef");
    assert.equal(strchr(Buffer.from("abcdef\0"), Buffer.from("x")), null);
    assert.equal(strchr(Buffer.from("abcdef\0"), 98), "bcdef");
    assert.throws(() => strchr(Buffer.from("abcdef\0"), 3.5), ArgumentError);
  });

  it("test_without_prototype", function () {
    // `bytes` results are JS strings (guides/python.md#differences).
    const dll = new CDLL(FIXTURE);
    const get_strchr = dll.get_strchr;
    get_strchr.restype = c_void_p;
    const addr = get_strchr();
    const strchr = CFUNCTYPE(c_char_p, c_char_p, c_char)(addr);
    assert.equal(strchr(Buffer.from("abcdef\0"), Buffer.from("b")), "bcdef");
    assert.equal(strchr(Buffer.from("abcdef\0"), Buffer.from("x")), null);
  });

  it("test_from_dll", function () {
    // `bytes` results are JS strings (guides/python.md#differences).
    const dll = new CDLL(FIXTURE);
    const strchr = CFUNCTYPE(c_char_p, c_char_p, c_char)(["my_strchr", dll]);
    assert.equal(strchr(Buffer.from("abcdef\0"), Buffer.from("b")), "bcdef");
    assert.equal(strchr(Buffer.from("abcdef\0"), Buffer.from("x")), null);
  });
});
