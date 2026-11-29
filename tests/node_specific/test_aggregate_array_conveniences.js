// Node factories, iterable syntax, absent-index representation and address validation.
import assert, { throws } from "node:assert";
import { describe, it } from "node:test";
import * as ctypes from "node-ctypes";

const IntArray3 = ctypes.array(ctypes.c_int32, 3);

describe("Node array creation, representation and functional aggregate APIs", function () {
  it("should create fixed-size arrays", function () {
    const IntArray5 = ctypes.array(ctypes.c_int32, 5);

    assert.strictEqual(IntArray5.getSize(), 20); // 5 * 4 bytes
    assert.strictEqual(IntArray5.getLength(), 5);
  });

  it("should support spread operator", function () {
    const IntArray3 = ctypes.array(ctypes.c_int32, 3);
    const arr = IntArray3.create([10, 20, 30]);

    const values = [...arr];
    assert.deepStrictEqual(values, [10, 20, 30]);
  });

  it("should expose element count via .length (Python parity)", function () {
    const IntArray5 = ctypes.array(ctypes.c_int32, 5);
    const arr = IntArray5.create([10, 20, 30, 40, 50]);
    assert.strictEqual(arr.length, 5, ".length must be element count");
    assert.strictEqual(arr.byteLength, 20, ".byteLength = element count × size");

    // Pattern idiomatico: for-loop indicizzato
    let sum = 0;
    for (let i = 0; i < arr.length; i++) sum += arr[i];
    assert.strictEqual(sum, 150);
  });

  it("should treat .length and .byteLength as read-only", function () {
    const A = ctypes.array(ctypes.c_uint8, 4);
    const a = A.create([1, 2, 3, 4]);
    // The Proxy set trap returns false on an assignment attempt: in strict
    // mode JS throws, in sloppy mode it is silently ignored.
    assert.throws(() => {
      "use strict";
      a.length = 10;
    });
    assert.strictEqual(a.length, 4);
  });

  it("should handle bounds correctly", function () {
    const IntArray3 = ctypes.array(ctypes.c_int32, 3);
    const arr = IntArray3.create([1, 2, 3]);

    // Valid indices
    assert.strictEqual(arr[0], 1);
    assert.strictEqual(arr[2], 3);

    // Invalid index should return undefined (JavaScript behavior)
    assert.strictEqual(arr[3], undefined);
    assert.strictEqual(arr[-1], undefined);
    // Negative indexes do not wrap as in Python (documented divergence): writes throw.
    assert.throws(() => {
      arr[-1] = 99;
    }, RangeError);
    assert.strictEqual(arr.at(-1), 3);
  });

  it("from_address is the memory at the address", function () {
    const source = IntArray3(1, 2, 3);
    const arr = IntArray3.from_address(ctypes.addressof(source));
    assert.deepStrictEqual([...arr], [1, 2, 3]);
    arr[2] = 30;
    assert.strictEqual(source[2], 30);
    source[0] = 10;
    assert.strictEqual(arr[0], 10);
    throws(() => IntArray3.from_address(0), TypeError);
  });

  it("should create arrays from strings", function () {
    const CharArray = ctypes.array(ctypes.c_int8, 100);
    const arr = CharArray.create("Hello, World!");

    // Should contain ASCII values
    assert.strictEqual(arr[0], "H".charCodeAt(0));
    assert.strictEqual(arr[1], "e".charCodeAt(0));
    assert.strictEqual(arr[7], "W".charCodeAt(0));
  });

  it("index elements as views and work as by-value struct fields", function () {
    const P = ctypes.struct({ x: ctypes.c_int32, y: ctypes.c_int8 });
    const A = ctypes.array(P, 3);
    assert.strictEqual(ctypes.sizeof(A), 24);
    assert.strictEqual(A.getAlignment(), 4);
    const a = A();
    a[1].x = 5;
    a[2] = { x: 7, y: 1 };
    assert.deepStrictEqual([a[1].x, a[2].x, a[2].y], [5, 7, 1]);
    class S extends ctypes.Structure {
      static _fields_ = [
        ["n", ctypes.c_int32],
        ["pts", A],
      ];
    }
    const s = new S();
    s.pts[2].y = 9;
    assert.strictEqual(s.pts[2].y, 9);
    assert.strictEqual(ctypes.sizeof(S), 28);
    const U = ctypes.union({ i: ctypes.c_int32, f: ctypes.c_float });
    const b = ctypes.array(U, 2)();
    b[1].i = 3;
    assert.strictEqual(b[1].i, 3);
    assert.throws(() => ctypes.array(ctypes.c_int32._type, 3), TypeError);
  });

  it("names array types after the element class and recognizes their instances", function () {
    const Int3 = ctypes.ARRAY(ctypes.c_int32, 3);
    // CPython names the platform C type (c_long_Array_3 on Windows, c_int_Array_3
    // on Linux); node-ctypes uses the element class name (documented divergence).
    assert.strictEqual(Int3.name, `${ctypes.c_int32.name}_Array_3`);
    assert.strictEqual(Int3(1, 2, 3) instanceof Int3, true);
    assert.strictEqual({} instanceof Int3, false);
  });

  it("wrap() views a caller's Buffer without adding properties to it", function () {
    const IA = ctypes.ARRAY(ctypes.c_int32, 4);
    const source = Buffer.alloc(16);
    const view = IA.wrap(source);
    assert.deepStrictEqual(Object.getOwnPropertySymbols(source), []);
    assert.deepStrictEqual(
      Object.getOwnPropertyNames(source).filter((name) => !/^\d+$/.test(name)),
      [],
    );
    view[1] = 7;
    assert.strictEqual(source.readInt32LE(4), 7);
    assert.ok(Buffer.isBuffer(view._buffer));
    const fromBuffer = IA.from_buffer(source);
    assert.strictEqual(fromBuffer[1], 7);
    assert.deepStrictEqual(Object.getOwnPropertySymbols(source), []);
    assert.strictEqual(
      Reflect.ownKeys(IA(1, 2, 3, 4)).some((key) => typeof key === "symbol"),
      false,
    );
  });

  it("from_buffer aliases and from_buffer_copy copies a typed array", function () {
    const Int4 = ctypes.ARRAY(ctypes.c_int32, 4);
    const i32View = new Int32Array([10, 20, 30, 40]);
    const aliased = Int4.from_buffer(i32View);
    assert.deepStrictEqual([...aliased], [10, 20, 30, 40]);
    aliased[0] = 77;
    assert.strictEqual(i32View[0], 77);
    const copied = Int4.from_buffer_copy(i32View);
    copied[0] = 88;
    assert.strictEqual(i32View[0], 77);
  });

  it("own keys and `in` are the element indices, for instances and fields", function () {
    class Holder extends ctypes.Structure {
      static _fields_ = [["arr", ctypes.ARRAY(ctypes.c_int32, 2)]];
    }
    const holder = new Holder();
    holder.arr[1] = 20;
    for (const arr of [ctypes.ARRAY(ctypes.c_int32, 2)(10, 20), holder.arr]) {
      assert.deepStrictEqual(Object.keys(arr), ["0", "1"]);
      assert.strictEqual("1" in arr, true);
      assert.strictEqual("2" in arr, false);
      assert.strictEqual("5" in arr, false);
      assert.deepStrictEqual(Object.getOwnPropertyDescriptor(arr, "1"), { value: 20, writable: true, enumerable: true, configurable: true });
      assert.strictEqual(Object.getOwnPropertyDescriptor(arr, "5"), undefined);
    }
  });
});

describe("Node array create() initialization paths", function () {
  it("should support partial initialization", function () {
    const IntArray5 = ctypes.array(ctypes.c_int32, 5);
    const arr = IntArray5.create([1, 2, 3]); // Rest filled with 0

    assert.strictEqual(arr[0], 1);
    assert.strictEqual(arr[2], 3);
    assert.strictEqual(arr[3], 0);
    assert.strictEqual(arr[4], 0);
  });

  it("should handle float arrays", function () {
    const FloatArray3 = ctypes.array(ctypes.c_float, 3);
    const arr = FloatArray3.create([1.5, 2.5, 3.5]);

    assert(Math.abs(arr[0] - 1.5) < 0.0001);
    assert(Math.abs(arr[1] - 2.5) < 0.0001);
    assert(Math.abs(arr[2] - 3.5) < 0.0001);

    arr[1] = 99.9;
    assert(Math.abs(arr[1] - 99.9) < 0.0001);
  });

  it("should handle empty array creation", function () {
    const IntArray5 = ctypes.array(ctypes.c_int32, 5);
    const arr = IntArray5.create(); // All zeros

    assert.strictEqual(arr[0], 0);
    assert.strictEqual(arr[4], 0);
  });
});

describe("Array subclasses (ctypes.Array)", function () {
  it("instances are arrays of the class layout with the class methods", function () {
    class Triple extends ctypes.Array {
      static _type_ = ctypes.c_int32;
      static _length_ = 3;
      sum() {
        return this[0] + this[1] + this[2];
      }
    }
    const t = new Triple(1, 2, 3);
    assert.strictEqual(t.sum(), 6);
    assert.strictEqual(t.constructor, Triple);
    assert.ok(t instanceof Triple && t instanceof ctypes.Array);
    assert.ok(!(t instanceof ctypes.ARRAY(ctypes.c_int32, 3)));
    assert.ok(ctypes.ARRAY(ctypes.c_int32, 3)() instanceof ctypes.Array);
    assert.ok(!(new ctypes.c_int32(1) instanceof ctypes.Array));
    assert.strictEqual(ctypes.sizeof(Triple), 12);
    assert.strictEqual(Triple.length, 3);
  });

  it("are usable as field and element types", function () {
    class Pair extends ctypes.Array {
      static _type_ = ctypes.c_int32;
      static _length_ = 2;
    }
    class S extends ctypes.Structure {
      static _fields_ = [
        ["p", Pair],
        ["pp", ctypes.ARRAY(Pair, 2)],
      ];
    }
    const s = new S();
    s.p = new Pair(4, 5);
    s.pp[1][0] = 7;
    assert.deepStrictEqual([ctypes.sizeof(S), ...s.p, s.pp[1][0]], [24, 4, 5, 7]);
    assert.ok(s.p instanceof Pair);
  });
});
