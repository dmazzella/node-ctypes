import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ARRAY, Array as CTypesArray, SimpleCData, Structure, Union, c_byte, c_char, c_int, sizeof } from "node-ctypes";

class X extends Structure {
  static _fields_ = [["c_int", c_int]];
  constructor(...args) {
    super(...args);
    this.init_called = true;
  }
}

describe("Test", function () {
  it("test_from_buffer", function () {
    const a = new Int32Array(Array.from({ length: 16 }, (_, i) => i));
    const x = ARRAY(c_int, 16).from_buffer(a);

    const y = X.from_buffer(a);
    assert.equal(y.c_int, a[0]);
    assert.equal(Boolean(y.init_called), false);

    assert.deepEqual([...x], [...a]);

    a[0] = 200;
    a[15] = -200;
    assert.deepEqual([...x], [...a]);

    assert.throws(() => ARRAY(c_char, 16).from_buffer("a".repeat(16)), TypeError);
  });

  it("test_from_buffer_with_offset", function () {
    const a = new Int32Array(Array.from({ length: 16 }, (_, i) => i));
    const x = ARRAY(c_int, 15).from_buffer(a, sizeof(c_int));

    assert.deepEqual([...x], [...a].slice(1));
    assert.throws(() => c_int.from_buffer(a, -1), RangeError);
    assert.throws(() => ARRAY(c_int, 16).from_buffer(a, sizeof(c_int)), RangeError);
    assert.throws(() => ARRAY(c_int, 1).from_buffer(a, 16 * sizeof(c_int)), RangeError);
    assert.throws(() => c_byte.from_buffer(Buffer.alloc(0)), RangeError);
  });

  it("test_from_buffer_memoryview", function () {
    // `bytes` results are JS strings (guides/python.md#differences).
    const mv = new Uint8Array(Buffer.from("a"));
    const c = c_char.from_buffer(mv);
    assert.equal(c.value, "a");
    mv[0] = "z".charCodeAt(0);
    assert.equal(c.value, "z");
  });

  it("test_from_buffer_copy", function () {
    const a = new Int32Array(Array.from({ length: 16 }, (_, i) => i));
    const x = ARRAY(c_int, 16).from_buffer_copy(a);

    const y = X.from_buffer_copy(a);
    assert.equal(y.c_int, a[0]);
    assert.equal(Boolean(y.init_called), false);

    assert.deepEqual(
      [...x],
      Array.from({ length: 16 }, (_, i) => i),
    );

    a[0] = 200;
    a[15] = -200;
    assert.deepEqual(
      [...x],
      Array.from({ length: 16 }, (_, i) => i),
    );

    const xChars = ARRAY(c_char, 16).from_buffer_copy(Buffer.from("a".repeat(16)));
    assert.deepEqual(xChars.raw, Buffer.from("a".repeat(16)));
    assert.throws(() => ARRAY(c_char, 16).from_buffer_copy("a".repeat(16)), TypeError);
  });

  it("test_from_buffer_copy_with_offset", function () {
    const a = new Int32Array(Array.from({ length: 16 }, (_, i) => i));
    const x = ARRAY(c_int, 15).from_buffer_copy(a, sizeof(c_int));

    assert.deepEqual([...x], [...a].slice(1));
    assert.throws(() => c_int.from_buffer_copy(a, -1), RangeError);
    assert.throws(() => ARRAY(c_int, 16).from_buffer_copy(a, sizeof(c_int)), RangeError);
    assert.throws(() => ARRAY(c_int, 1).from_buffer_copy(a, 16 * sizeof(c_int)), RangeError);
  });

  it("test_abstract", function () {
    const buf = Buffer.alloc(10);
    const bytes = Buffer.from("123");
    assert.throws(() => CTypesArray.from_buffer(buf), TypeError);
    assert.throws(() => Structure.from_buffer(buf), TypeError);
    assert.throws(() => Union.from_buffer(buf), TypeError);
    assert.throws(() => SimpleCData.from_buffer(buf), TypeError);

    assert.throws(() => CTypesArray.from_buffer_copy(bytes), TypeError);
    assert.throws(() => Structure.from_buffer_copy(bytes), TypeError);
    assert.throws(() => Union.from_buffer_copy(bytes), TypeError);
    assert.throws(() => SimpleCData.from_buffer_copy(bytes), TypeError);
  });
});
