import { describe, it } from "node:test";
import assert from "node:assert";
import { struct, union, c_int32, c_void_p, readValue, writeValue, cast, Structure, StructType, ArrayType, CType, Library, addressof, create_unicode_buffer, sizeof, find_library } from "node-ctypes";

const POINTER_SIZE = sizeof(c_void_p);
const readAddress = (buffer, offset = 0) => (POINTER_SIZE === 8 ? buffer.readBigUInt64LE(offset) : BigInt(buffer.readUInt32LE(offset)));

function pointStruct() {
  const point = new StructType();
  point.addField("x", CType.INT32);
  point.addField("y", CType.INT32);
  return point;
}

// Node constructors, native binding classes, and Buffer/typed-array convenience
// validation. Public from_buffer/cast contracts are paired in scalars/test_validation.
describe("Input Validation", () => {
  it("should handle object with duplicate keys (JS limitation)", () => {
    // Note: JavaScript automatically deduplicates object literal keys
    // so { x: 1, x: 2 } becomes { x: 2 }
    // This is a JS language limitation, not a validation failure
    const s = struct({ x: c_int32 });
    assert.strictEqual(s.fields.length, 1);
  });

  it("should reject empty field names", () => {
    assert.throws(() => {
      struct({ "": c_int32 });
    }, /non-empty string/);
  });

  it("sequence field names preserve empty keys and own prototype-named data", () => {
    for (const define of [struct, union]) {
      const definition = define([
        ["", c_int32],
        ["constructor", c_int32],
        ["__proto__", c_int32],
        ["toString", c_int32],
      ]);
      const inherited = Object.create({ constructor: 99, toString: 88 });
      inherited[""] = 7;
      const instance = definition.create(inherited);
      assert.deepStrictEqual([instance[""], instance.constructor, instance.__proto__, instance.toString], define === union ? [7, 7, 7, 7] : [7, 0, 0, 0]);
      instance.constructor = 8;
      instance.__proto__ = 9;
      const plain = definition.toObject(instance);
      assert.strictEqual(Object.getPrototypeOf(plain), Object.prototype);
      assert.strictEqual(Object.hasOwn(plain, "__proto__"), true);
      assert.deepStrictEqual([plain[""], plain.constructor, plain.__proto__, plain.toString], define === union ? [9, 9, 9, 9] : [7, 8, 9, 0]);
    }
    const anonymous = struct({ inner: { anonymous: true, type: struct([["__proto__", c_int32]]) } });
    const plain = anonymous.toObject(anonymous.create({ ["__proto__"]: 11 }));
    assert.strictEqual(Object.getPrototypeOf(plain), Object.prototype);
    assert.strictEqual(Object.hasOwn(plain, "__proto__"), true);
    assert.strictEqual(plain.__proto__, 11);
  });

  it("constructor-named fields preserve inherited class tags", () => {
    class Parent extends Structure {
      static _fields_ = [["constructor", c_int32]];
    }
    class Inherited extends Parent {}
    class Child extends Inherited {
      static _fields_ = [["extra", c_int32]];
    }
    const parent = new Parent({ constructor: 3 }),
      inherited = new Inherited(4),
      child = new Child(5, 6);
    assert.deepStrictEqual([parent.constructor, inherited.constructor, child.constructor], [3, 4, 5]);
    assert.strictEqual(Object.prototype.toString.call(parent), "[object Parent]");
    assert.strictEqual(Object.prototype.toString.call(inherited), "[object Inherited]");
    assert.strictEqual(Object.prototype.toString.call(child), "[object Child]");
  });

  it("should validate buffer size in Structure.create(buffer)", () => {
    class Point extends Structure {
      static _fields_ = [
        ["x", c_int32],
        ["y", c_int32],
      ];
    }

    const smallBuf = Buffer.alloc(4);
    assert.throws(() => {
      Point.create(smallBuf);
    }, /Buffer size.*smaller than struct size/);
  });

  it("should validate offset in readValue", () => {
    const buf = Buffer.alloc(8);
    assert.throws(() => {
      readValue(buf, c_int32, -1);
    }, /non-negative/);
  });

  it("readValue / writeValue offsets are non-negative safe integers", () => {
    class Pair extends Structure {
      static _fields_ = [
        ["a", c_int32],
        ["b", c_int32],
      ];
    }
    const buf = Buffer.alloc(16);
    buf.writeInt32LE(0x11223344, 0);
    const address = addressof(buf);
    for (const offset of [NaN, Infinity, 1.5, -1, 2 ** 53]) {
      const range = { name: "RangeError", message: `offset must be a non-negative safe integer (got ${offset})` };
      assert.throws(() => readValue(address, c_int32, offset), range);
      assert.throws(() => readValue(buf, c_int32, offset), range);
      assert.throws(() => writeValue(buf, Pair, { a: 1, b: 2 }, offset), range);
      assert.throws(() => writeValue(address, c_int32, 1, offset), range);
    }
    for (const [offset, type] of [
      ["1", "string"],
      [1n, "bigint"],
      [null, "null"],
    ]) {
      const message = { name: "TypeError", message: `offset must be a number, not ${type}` };
      assert.throws(() => readValue(address, c_int32, offset), message);
      assert.throws(() => writeValue(buf, c_int32, 1, offset), message);
    }
    assert.strictEqual(buf.readInt32LE(0), 0x11223344);
    assert.strictEqual(buf.readInt32LE(4), 0);
    assert.strictEqual(readValue(address, c_int32, -0), 0x11223344);
  });

  it("should check bounds in readValue", () => {
    const buf = Buffer.alloc(4);
    assert.throws(() => {
      readValue(buf, c_int32, 2);
    }, /exceed buffer bounds/);
  });

  it("should check bounds in writeValue", () => {
    const buf = Buffer.alloc(4);
    assert.throws(() => {
      writeValue(buf, c_int32, 42, 2);
    }, /exceed buffer bounds/);
  });

  it("should validate cast arguments", () => {
    // CPython: the target must be a pointer type, even for a NULL source.
    assert.throws(() => {
      cast(null, c_int32);
    }, /argument 2 must be a pointer type, not c_int32/);

    const buf = Buffer.alloc(4);
    assert.throws(() => {
      cast(buf, null);
    }, /argument 2 must be a pointer type, not null/);
  });

  // Errors in the native module: JS errors, never process termination.
  it("native types reject invalid arguments with JS errors", () => {
    assert.throws(() => new StructType().addField("x", 999), /Invalid CType value: 999/);
    assert.throws(() => new ArrayType(999, 2), /Invalid CType value: 999/);
    for (const code of [CType.INT32 + 0.5, CType.INT32 + 2 ** 32, CType.INT32 - 2 ** 32, NaN, Infinity]) {
      assert.throws(() => new ArrayType(code, 2), { name: "TypeError", message: /Invalid CType value/ });
    }
    assert.throws(() => new ArrayType(CType.INT32, -1), RangeError);
    assert.throws(() => new ArrayType(CType.INT32, 1.5), RangeError);
    assert.deepStrictEqual([...new ArrayType(CType.CHAR, 0).create("a")], []);
  });

  it("native types are recognized by their instances, not by their methods", () => {
    // Objects with the methods of StructType / ArrayType / Library are not one.
    const fakeStruct = { addField() {}, getSize: () => 4, getAlignment: () => 4 };
    const fakeArray = { getLength: () => 2, getSize: () => 8, _native: {} };
    for (const fake of [fakeStruct, fakeArray]) {
      assert.throws(() => new StructType().addField("x", fake), { name: "TypeError", message: /StructType or ArrayType/ });
      assert.throws(() => new ArrayType(fake, 2), TypeError);
    }
    // The C runtime: Library(null) on Windows is node.exe, which does not export abs
    // (and find_library("c") is null there, as in CPython).
    const lib = new Library(process.platform === "win32" ? "msvcrt.dll" : find_library("c"));
    try {
      assert.throws(() => lib.func("abs", fakeStruct, []), { name: "TypeError", message: /^Invalid return type: / });
      assert.throws(() => lib.func("abs", CType.INT32, [fakeArray]), { name: "TypeError", message: /^Invalid argument type at index 0: / });
      // A struct type wrapped by array() is accepted through its `_native`.
      const inner = new StructType();
      inner.addField("v", CType.INT32);
      const outer = new StructType();
      outer.addField("items", { _native: new ArrayType(inner, 2) });
      assert.strictEqual(outer.getSize(), 8);
    } finally {
      lib.close();
    }
  });

  it("StructType.create() fields can be assigned", () => {
    const type = new StructType();
    type.addField("x", CType.INT32);
    type.addField("p", CType.STRING);
    const instance = type.create({ x: 1 });
    instance.x = 99;
    assert.strictEqual(instance.x, 99);
    assert.strictEqual(instance._buffer.readInt32LE(0), 99);
    assert.throws(() => {
      instance.p = "not a pointer";
    }, /Cannot assign field 'p'/);
  });

  it("readValue / writeValue accept addresses, instances and typed arrays for every type", () => {
    class P extends Structure {
      static _fields_ = [
        ["x", c_int32],
        ["y", c_int32],
      ];
    }
    const p = new P(3, 4);
    const addr = addressof(p);
    assert.deepStrictEqual(readValue(addr, P), { x: 3, y: 4 });
    assert.strictEqual(readValue(addr, c_int32, 4), 4);
    writeValue(addr, c_int32, 9);
    writeValue(addr, P, { y: 10 });
    assert.deepStrictEqual([p.x, p.y], [9, 10]);
    assert.strictEqual(readValue(p, c_int32, 4), 10);
    const bytes = new Uint8Array(8);
    writeValue(bytes, c_int32, 5, 4);
    assert.strictEqual(readValue(bytes, c_int32, 4), 5);
    assert.strictEqual(sizeof(new Float64Array(2)), 16);
    assert.throws(() => readValue(Buffer.alloc(4), P), RangeError);
    assert.throws(() => writeValue(0n, c_int32, 1), /NULL pointer/);
  });

  it("StructType.create() supports nested StructType/ArrayType fields and ArrayType rejects unfinalized struct overflow", () => {
    const Inner = new StructType();
    Inner.addField("x", CType.INT32);
    Inner.addField("y", CType.INT32);
    const Arr = new ArrayType(CType.INT32, 3);
    const Outer = new StructType();
    Outer.addField("inner", Inner);
    Outer.addField("nums", Arr);

    const inst = Outer.create();
    inst.inner = { x: 11, y: 22 };
    inst.nums = [3, 4, 5];
    assert.deepStrictEqual(inst.inner, { x: 11, y: 22 });
    assert.deepStrictEqual(inst.nums, [3, 4, 5]);

    const innerBuf = Inner.create()._buffer;
    innerBuf.writeInt32LE(77, 0);
    innerBuf.writeInt32LE(88, 4);
    inst.inner = innerBuf;
    assert.deepStrictEqual(inst.inner, { x: 77, y: 88 });

    // ArrayType and StructInfo reject layout sizes that would overflow size_t
    const BigElem = new StructType();
    BigElem.addField("slab", new ArrayType(CType.UINT8, 1 << 20));
    assert.throws(() => new ArrayType(BigElem, 2 ** 50), RangeError);
  });

  it("native JSToC rejects unsupported values for c_char_p and c_wchar_p instead of writing NULL", () => {
    const StrStruct = new StructType();
    StrStruct.addField("s", CType.STRING);
    StrStruct.addField("ws", CType.WSTRING);
    const inst = StrStruct.create();
    const marker = Buffer.from("ok\0");
    // A wide string field needs wchar_t-sized units with a wide terminator.
    const wideMarker = create_unicode_buffer("wk");
    inst.s = marker;
    inst.ws = wideMarker;
    assert.strictEqual(inst.s, "ok");
    assert.strictEqual(inst.ws, "wk");
    for (const bad of [{}, true, Symbol("x"), () => {}]) {
      assert.throws(() => {
        inst.s = bad;
      }, TypeError);
      assert.throws(() => {
        inst.ws = bad;
      }, TypeError);
    }
    assert.throws(() => {
      inst.s = "hello";
    }, Error);
    assert.throws(() => {
      inst.ws = "hello";
    }, Error);
    // Existing pointers must remain untouched on failed writes.
    assert.strictEqual(inst.s, "ok");
    assert.strictEqual(inst.ws, "wk");
    // Valid values (BigInt address, null) still succeed.
    inst.s = addressof(marker);
    assert.strictEqual(inst.s, "ok");
    inst.ws = addressof(wideMarker);
    assert.strictEqual(inst.ws, "wk");
    inst.s = null;
    assert.strictEqual(inst.s, null);
    inst.ws = null;
    assert.strictEqual(inst.ws, null);
  });
});

describe("Native StructType / ArrayType memory inputs", () => {
  it("copies a nested struct field from a Buffer, TypedArray or DataView of exactly its size", () => {
    const outer = new StructType();
    outer.addField("s", pointStruct());
    const bytes = Buffer.from("0700000009000000", "hex");
    for (const view of [bytes, new Uint8Array(bytes), new DataView(bytes.buffer, bytes.byteOffset, 8)]) {
      const created = outer.create({ s: view });
      assert.deepStrictEqual([...created._buffer], [...bytes]);
    }
    assert.throws(() => outer.create({ s: Buffer.alloc(4) }), { name: "TypeError", message: "Field s requires exactly 8 bytes, got 4" });
    assert.throws(() => outer.create({ s: Buffer.alloc(12) }), { name: "TypeError", message: "Field s requires exactly 8 bytes, got 12" });
  });

  it("rejects whole-array and struct-element memory of another size instead of truncating it", () => {
    const ints = new ArrayType(CType.INT32, 2);
    assert.deepStrictEqual([...ints.create(Buffer.from("0100000002000000", "hex"))], [1, 0, 0, 0, 2, 0, 0, 0]);
    assert.throws(() => ints.create(Buffer.from("01", "hex")), { name: "TypeError", message: "Array requires exactly 8 bytes, got 1" });
    assert.throws(() => ints.create(Buffer.alloc(14)), { name: "TypeError", message: "Array requires exactly 8 bytes, got 14" });

    const points = new ArrayType(pointStruct(), 2);
    const element = new DataView(new ArrayBuffer(8));
    element.setInt32(0, 5, true);
    assert.strictEqual(points.create([element]).readInt32LE(0), 5);
    assert.throws(() => points.create([Buffer.alloc(32, 1)]), { name: "TypeError", message: "Array element 0 requires exactly 8 bytes, got 32" });
    assert.throws(() => points.create([Buffer.alloc(3)]), { name: "TypeError", message: "Array element 0 requires exactly 8 bytes, got 3" });
    assert.throws(() => points.create([42]), { name: "TypeError", message: "Array element 0 must be a struct object or Buffer" });
  });

  it("copies Buffer and object elements of a struct array and validates element types and lengths", () => {
    const raw = new ArrayType(pointStruct(), 2).create([Buffer.from("0700000009000000", "hex"), { x: 1, y: 2 }]);
    assert.deepStrictEqual([raw.readInt32LE(0), raw.readInt32LE(4), raw.readInt32LE(8), raw.readInt32LE(12)], [7, 9, 1, 2]);

    assert.throws(() => new ArrayType(CType.VOID, 3), TypeError);
    assert.throws(() => new ArrayType(CType.STRUCT, 3), TypeError);
    assert.throws(() => new StructType().addField("bad", CType.VOID), TypeError);

    assert.throws(() => new ArrayType(CType.INT32, 2).create([1, 2, 3]), RangeError);
    const chars = new ArrayType(CType.CHAR, 3);
    assert.deepStrictEqual([...chars.create("abc")], [0x61, 0x62, 0x63]);
    assert.throws(() => chars.create("abcd"), RangeError);
  });

  it("stores the address of a DataView in pointer and string fields", () => {
    const holder = new StructType();
    holder.addField("p", CType.POINTER);
    holder.addField("s", CType.STRING);
    holder.addField("w", CType.WSTRING);
    const memory = new ArrayBuffer(16);
    const base = holder.create({ p: new Uint8Array(memory) });
    const start = readAddress(base._buffer);
    const created = holder.create({ p: new DataView(memory, 4), s: new DataView(memory, 8), w: new DataView(memory, 2) });
    assert.strictEqual(readAddress(created._buffer, 0), start + 4n);
    assert.strictEqual(readAddress(created._buffer, POINTER_SIZE), start + 8n);
    assert.strictEqual(readAddress(created._buffer, 2 * POINTER_SIZE), start + 2n);
  });

  it("stores NaN in a c_bool field as true, as Python truthiness", () => {
    const flags = new StructType();
    flags.addField("a", CType.BOOL);
    flags.addField("b", CType.BOOL);
    assert.deepStrictEqual([...flags.create({ a: NaN, b: 0 })._buffer], [1, 0]);
  });
});
