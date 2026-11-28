import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CDLL, CFUNCTYPE, POINTER, c_char, c_double, c_int, c_size_t, c_void_p, create_string_buffer, sizeof } from "node-ctypes";
import { FIXTURE } from "../_support.js";

describe("LibTest", function () {
  it("test_sqrt", function () {
    const lib = new CDLL(FIXTURE);
    lib.my_sqrt.argtypes = [c_double];
    lib.my_sqrt.restype = c_double;
    assert.equal(lib.my_sqrt(4.0), 2.0);
    assert.equal(lib.my_sqrt(2.0), Math.sqrt(2.0));
  });

  it("test_qsort", function () {
    const lib = new CDLL(FIXTURE);
    const comparefunc = CFUNCTYPE(c_int, POINTER(c_char), POINTER(c_char));
    lib.my_qsort.argtypes = [c_void_p, c_size_t, c_size_t, comparefunc];
    lib.my_qsort.restype = null;

    const cb = comparefunc((a, b) => (a[0] > b[0]) - (a[0] < b[0]));
    try {
      const chars = create_string_buffer(Buffer.from("spam, spam, and spam"));
      lib.my_qsort(chars, chars.length - 1, sizeof(c_char), cb);
      assert.deepEqual(chars.raw, Buffer.from("   ,,aaaadmmmnpppsss\0"));
    } finally {
      cb.release();
    }
  });
});
