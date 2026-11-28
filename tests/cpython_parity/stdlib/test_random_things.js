import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CFUNCTYPE, c_char_p, c_double, c_int } from "node-ctypes";

function throwingCb(arg) {
  if (arg === 42) throw new Error("42");
  if (arg === 0 || arg === 0.0) throw new RangeError("division by zero");
  throw new TypeError("bad operand");
}

describe("CallbackTracbackTestCase", function () {
  it("test_ValueError", function () {
    const cb = CFUNCTYPE(c_int, c_int)(throwingCb);
    try {
      assert.equal(cb(42), 0);
    } finally {
      cb.release();
    }
  });

  it("test_IntegerDivisionError", function () {
    const cb = CFUNCTYPE(c_int, c_int)(throwingCb);
    try {
      assert.equal(cb(0), 0);
    } finally {
      cb.release();
    }
  });

  it("test_FloatDivisionError", function () {
    const cb = CFUNCTYPE(c_int, c_double)(throwingCb);
    try {
      assert.equal(cb(0.0), 0);
    } finally {
      cb.release();
    }
  });

  it("test_TypeErrorDivisionError", function () {
    const cb = CFUNCTYPE(c_int, c_char_p)(throwingCb);
    try {
      assert.equal(cb(Buffer.from("spam")), 0);
    } finally {
      cb.release();
    }
  });
});
