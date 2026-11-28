import assert from "node:assert/strict";
import os from "node:os";
import { describe, it } from "node:test";
import { ARRAY, POINTER, addressof, c_byte, c_char_p, c_int, c_short, c_void_p, c_wchar_p, cast, sizeof } from "node-ctypes";

describe("Test", function () {
  it("test_array2pointer", function () {
    const array = ARRAY(c_int, 3)(42, 17, 2);
    let ptr = cast(array, POINTER(c_int));
    assert.deepEqual([ptr[0], ptr[1], ptr[2]], [42, 17, 2]);
    if (2 * sizeof(c_short) === sizeof(c_int)) {
      ptr = cast(array, POINTER(c_short));
      const expected = os.endianness() === "LE" ? [42, 0, 17, 0, 2, 0] : [0, 42, 0, 17, 0, 2];
      assert.deepEqual([ptr[0], ptr[1], ptr[2], ptr[3], ptr[4], ptr[5]], expected);
    }
  });

  it("test_address2pointer", function () {
    const array = ARRAY(c_int, 3)(42, 17, 2);
    const addr = addressof(array);
    const p1 = cast(new c_void_p(addr), POINTER(c_int));
    assert.deepEqual([p1[0], p1[1], p1[2]], [42, 17, 2]);
    const p2 = cast(addr, POINTER(c_int));
    assert.deepEqual([p2[0], p2[1], p2[2]], [42, 17, 2]);
    assert.equal(cast(null, c_void_p).value, null);
  });

  it("test_other", function () {
    const p = cast(ARRAY(c_int, 4)(1, 2, 3, 4), POINTER(c_int));
    assert.deepEqual([p[0], p[1], p[2], p[3]], [1, 2, 3, 4]);
    p[2] = 96;
    assert.deepEqual([p[0], p[1], p[2], p[3]], [1, 2, 96, 4]);
    const q = cast(p, c_void_p);
    assert.equal(cast(q, POINTER(c_int))[1], 2);
  });

  it("test_char_p", function () {
    const s = new c_char_p(Buffer.from("hiho"));
    // `bytes` results are JS strings (guides/python.md#differences).
    assert.equal(cast(cast(s, c_void_p), c_char_p).value, "hiho");
  });

  it("test_wchar_p", function () {
    const s = new c_wchar_p("hiho");
    assert.equal(cast(cast(s, c_void_p), c_wchar_p).value, "hiho");
  });

  it("test_bad_type_arg", function () {
    const arrayType = ARRAY(c_byte, sizeof(c_int));
    const arr = arrayType();
    assert.throws(() => cast(arr, null), TypeError);
    assert.throws(() => cast(arr, arrayType), TypeError);
    assert.throws(() => cast(arr, 123), TypeError);
  });
});
