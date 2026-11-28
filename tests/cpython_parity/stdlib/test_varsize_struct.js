import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ARRAY, POINTER, Structure, addressof, c_char, c_int, c_void_p, cast, pointer, resize, sizeof, string_at } from "node-ctypes";

describe("VarSizeTest", function () {
  it("test_resize", function () {
    class X extends Structure {
      static _fields_ = [
        ["item", c_int],
        ["array", ARRAY(c_int, 1)],
      ];
    }

    assert.equal(sizeof(X), sizeof(c_int) * 2);
    const x = new X();
    x.item = 42;
    x.array[0] = 100;
    assert.equal(sizeof(x), sizeof(c_int) * 2);

    let newSize = sizeof(X) + sizeof(c_int);
    resize(x, newSize);
    assert.equal(sizeof(x), newSize);
    assert.deepEqual([x.item, x.array[0]], [42, 100]);

    newSize = sizeof(X) + sizeof(c_int) * 9;
    resize(x, newSize);
    assert.equal(sizeof(x), newSize);
    assert.deepEqual([x.item, x.array[0]], [42, 100]);

    newSize = sizeof(X) + sizeof(c_int);
    resize(x, newSize);
    assert.equal(sizeof(x), newSize);
    assert.deepEqual([x.item, x.array[0]], [42, 100]);

    const a = ARRAY(c_int, 2)(1, 2);
    assert.equal(sizeof(a), 2 * sizeof(c_int));
    resize(a, 4 * sizeof(c_int));
    assert.equal(sizeof(a), 4 * sizeof(c_int));
    assert.deepEqual([a[0], a[1]], [1, 2]);
    assert.throws(() => resize(a, sizeof(c_int)), RangeError);
  });

  it("test_resize_pointer", function () {
    const x = new c_int(7);
    const p = pointer(x);
    resize(p, 16);
    assert.equal(sizeof(p), 16);
    assert.deepEqual([p.contents.value, p[0]], [7, 7]);
    p.contents = new c_int(9);
    assert.equal(p[0], 9);
    assert.throws(() => resize(pointer(x), sizeof(c_void_p) - 1), { name: "RangeError", message: `minimum size is ${sizeof(c_void_p)}` });

    const q = POINTER(c_int)(x);
    resize(q, 32);
    assert.equal(sizeof(q), 32);
    assert.equal(q.contents.value, 7);
    // The new bytes are zero.
    assert.ok([...Buffer.from(string_at(addressof(q) + BigInt(sizeof(c_void_p)), 32 - sizeof(c_void_p)), "latin1")].every((b) => b === 0));

    const empty = POINTER(c_int)();
    resize(empty, 16);
    assert.equal(sizeof(empty), 16);
    const copied = POINTER(c_int).from_buffer_copy(Buffer.alloc(sizeof(c_void_p)));
    resize(copied, 16);
    assert.equal(sizeof(copied), 16);
    const casted = cast(pointer(x), POINTER(c_int));
    resize(casted, 16);
    assert.equal(sizeof(casted), 16);

    // Pointers over memory they do not own.
    class S extends Structure {
      static _fields_ = [["p", POINTER(c_int)]];
    }
    const s = new S(pointer(x));
    const storage = ARRAY(c_char, 16)();
    for (const borrowed of [POINTER(c_int).from_buffer(storage), POINTER(c_int).from_address(addressof(storage)), s.p, pointer(pointer(x)).contents]) {
      assert.throws(() => resize(borrowed, 16), { name: "RangeError", message: "Memory cannot be resized because this object doesn't own it" });
    }
  });

  it("test_array_invalid_length", function () {
    assert.throws(() => ARRAY(c_int, -1), RangeError);
    assert.throws(() => ARRAY(c_int, -3), RangeError);
  });

  it("test_zerosized_array", function () {
    const arr = ARRAY(c_int, 0)();
    assert.equal(arr.length, 0);
    assert.equal(arr[0], undefined);
    assert.equal(arr[1], undefined);
    // Reads outside the array return undefined and writes throw RangeError
    // (guides/python.md#differences).
    assert.throws(() => {
      arr[0] = 1;
    }, RangeError);
    assert.throws(() => {
      arr[1] = 1;
    }, RangeError);
  });
});
