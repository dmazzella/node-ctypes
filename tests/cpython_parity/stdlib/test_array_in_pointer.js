import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ARRAY, c_byte, Structure, POINTER, cast, string_at, sizeof } from "node-ctypes";

class Value extends Structure {
  static _fields_ = [["val", c_byte]];
}

class Container extends Structure {
  static _fields_ = [["pvalues", POINTER(Value)]];
}

// string_at() returns the bytes as a Latin1 string (guides/python.md#differences).
describe("Test", function () {
  it("test_struct_pointer", function () {
    const ValArray = ARRAY(Value, 4);
    const valArray = new ValArray();
    const c = new Container();
    c.pvalues = valArray;

    assert.equal(string_at(valArray, sizeof(valArray)), "\x00\x00\x00\x00");
    for (let i = 0; i < 4; i++) {
      c.pvalues[i].val = i + 1;
    }

    const values = [];
    for (let i = 0; i < 4; i++) {
      values.push(c.pvalues[i].val);
    }
    assert.deepEqual(values, [1, 2, 3, 4]);
    assert.equal(string_at(valArray, sizeof(valArray)), "\x01\x02\x03\x04");
  });

  it("test_2", function () {
    const ValArray = ARRAY(Value, 4);
    const valArray = new ValArray();
    assert.equal(string_at(valArray, sizeof(valArray)), "\x00\x00\x00\x00");

    const ptr = cast(valArray, POINTER(Value));
    for (let i = 0; i < 4; i++) {
      ptr[i].val = i + 1;
    }

    const values = [];
    for (let i = 0; i < 4; i++) {
      values.push(ptr[i].val);
    }
    assert.deepEqual(values, [1, 2, 3, 4]);
    assert.equal(string_at(valArray, sizeof(valArray)), "\x01\x02\x03\x04");
  });
});
