import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ARRAY, Structure, c_char, c_int, pointer } from "node-ctypes";

class X extends Structure {
  static _fields_ = [["foo", c_int]];
}

describe("TestCase", function () {
  it("test_simple", function () {
    const x = new c_int(42);
    delete x.value;
    assert.equal("value" in x, true);
    assert.equal(x.value, 42);
  });

  it("test_chararray", function () {
    const chararray = ARRAY(c_char, 5)();
    assert.throws(() => {
      delete chararray.value;
    }, TypeError);
  });

  it("test_struct", function () {
    const struct = new X(42);
    delete struct.foo;
    assert.equal("foo" in struct, true);
    assert.equal(struct.foo, 42);
  });

  it("test_array_element", function () {
    const arr = ARRAY(c_int, 3)(1, 2, 3);
    assert.throws(() => {
      delete arr[0];
    }, TypeError);
  });

  it("test_pointer", function () {
    const x = new c_int(42);
    const p = pointer(x);
    assert.throws(() => {
      delete p[0];
    }, TypeError);
  });
});
