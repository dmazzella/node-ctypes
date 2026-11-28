import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CDLL, c_int, oledll } from "node-ctypes";
import { FIXTURE } from "../_support.js";

class CHECKED extends c_int {
  static _check_retval_(value) {
    return String(value.value);
  }
}

describe("Test", function () {
  it("test_checkretval", function () {
    const dll = new CDLL(FIXTURE);
    assert.equal(42, dll._testfunc_p_p(42));

    dll._testfunc_p_p.restype = CHECKED;
    assert.equal("42", dll._testfunc_p_p(42));

    dll._testfunc_p_p.restype = null;
    assert.equal(dll._testfunc_p_p(42), undefined);

    dll._testfunc_p_p.restype = undefined;
    assert.equal(dll._testfunc_p_p(42), 42);
  });

  it("test_oledll", { skip: process.platform !== "win32" && "ctypes.oledll is required" }, function () {
    const oleaut32 = oledll.oleaut32;
    assert.throws(() => oleaut32.CreateTypeLib2(0, null, null), Error);
  });
});
