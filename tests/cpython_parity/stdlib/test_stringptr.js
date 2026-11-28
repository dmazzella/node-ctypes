import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CDLL, POINTER, Structure, c_char, c_char_p, create_string_buffer } from "node-ctypes";
import { FIXTURE } from "../_support.js";

describe("StringPtrTestCase", function () {
  it("test__POINTER_c_char", function () {
    class X extends Structure {
      static _fields_ = [["str", POINTER(c_char)]];
    }

    const x = new X();
    assert.equal(x.str, null);
    const b = create_string_buffer(Buffer.from("Hello, World"));
    x.str = b;
    // create_string_buffer() is a Buffer of byte values; `bytes` results are
    // JS strings (guides/python.md#differences).
    for (let i = 0; i < b.length; i++) {
      assert.equal(String.fromCharCode(b[i]), x.str[i]);
    }
    assert.throws(() => {
      x.str = "Hello, World";
    }, TypeError);
  });

  it("test__c_char_p", function () {
    // `bytes` results are JS strings (guides/python.md#differences).
    class X extends Structure {
      static _fields_ = [["str", c_char_p]];
    }

    const x = new X();
    assert.equal(x.str, null);
    x.str = Buffer.from("Hello, World");
    assert.equal(x.str, "Hello, World");
    const b = create_string_buffer(Buffer.from("Hello, World"));
    assert.throws(() => {
      x.str = b;
    }, TypeError);
  });

  it("test_functions", function () {
    // `bytes` results are JS strings (guides/python.md#differences).
    const lib = new CDLL(FIXTURE);
    const strchr = lib.my_strchr;
    strchr.restype = c_char_p;
    strchr.argtypes = [c_char_p, c_char];
    // C-string Buffer inputs carry the terminator that Python bytes have implicitly (tests/README.md).
    assert.equal(strchr(Buffer.from("abcdef\0"), Buffer.from("c")), "cdef");
    assert.equal(strchr(create_string_buffer(Buffer.from("abcdef")), Buffer.from("c")), "cdef");

    strchr.argtypes = [POINTER(c_char), c_char];
    let buf = create_string_buffer(Buffer.from("abcdef"));
    assert.equal(strchr(buf, Buffer.from("c")), "cdef");
    assert.equal(strchr(Buffer.from("abcdef\0"), Buffer.from("c")), "cdef");

    strchr.restype = POINTER(c_char);
    buf = create_string_buffer(Buffer.from("abcdef"));
    const r = strchr(buf, Buffer.from("c"));
    assert.deepEqual([r[0], r[1], r[2], r[3], r[4]], ["c", "d", "e", "f", "\0"]);
  });
});
