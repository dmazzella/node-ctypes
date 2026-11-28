import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CDLL, c_int } from "node-ctypes";
import { FIXTURE } from "../_support.js";

describe("ValuesTestCase", function () {
  it("test_an_integer", function () {
    const ctdll = new CDLL(FIXTURE);
    const an_integer = c_int.in_dll(ctdll, "an_integer");
    const x = an_integer.value;
    assert.equal(x, ctdll.get_an_integer());
    an_integer.value = x * 2;
    assert.equal(x * 2, ctdll.get_an_integer());
    an_integer.value = x;
    assert.equal(x, ctdll.get_an_integer());
  });

  it("test_undefined", function () {
    const ctdll = new CDLL(FIXTURE);
    assert.throws(() => c_int.in_dll(ctdll, "Undefined_Symbol"), RangeError);
  });
});
