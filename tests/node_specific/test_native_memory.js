/**
 * ctypes instances on native memory (from_address, in_dll, pointers) are
 * live: what C writes is read, what JS writes reaches C.
 *
 * Where external buffers are not allowed (Electron) these instances work on
 * a synchronized copy of the memory; run this file with
 * NODE_CTYPES_NO_EXTERNAL_BUFFERS=1 to test that mode on Node.js.
 */

import assert from "node:assert";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { after, before, describe, it } from "node:test";
import * as ctypes from "node-ctypes";
import { FIXTURE } from "../cpython_parity/_support.js";

const { BigEndianStructure, CDLL, POINTER, Structure, Union, addressof, array, byref, c_char, c_int16, c_int32, c_uint8, c_double, c_size_t, c_void_p, memmove, memset, pointer, sizeof } = ctypes;

class Point extends Structure {
  static _fields_ = [
    ["x", c_int32],
    ["y", c_int32],
  ];
}

class Shape extends Structure {
  static _fields_ = [
    ["id", c_int32],
    ["origin", Point],
    ["weights", array(c_double, 3)],
    ["flags", c_int32, 4],
  ];
}

describe("Instances on native memory", function () {
  let libc, malloc, free, cmemset, cmemcpy;
  const blocks = [];

  // Native memory (malloc), written and read by C with memset/memcpy.
  const allocate = (size) => {
    const address = malloc(size);
    blocks.push(address);
    cmemset(address, 0, size);
    return address;
  };
  const nativeBytes = (address, size) => {
    const out = Buffer.alloc(size);
    cmemcpy(out, address, size);
    return out;
  };
  const writeNative = (address, bytes) => cmemcpy(address, bytes, bytes.length);

  before(function () {
    const path = process.platform === "darwin" ? "/usr/lib/libSystem.dylib" : process.platform === "win32" ? "msvcrt.dll" : null;
    libc = new CDLL(path);
    malloc = libc.func("malloc", c_void_p, [c_size_t]);
    free = libc.func("free", ctypes.c_void, [c_void_p]);
    cmemset = libc.func("memset", c_void_p, [c_void_p, c_int32, c_size_t]);
    cmemcpy = libc.func("memcpy", c_void_p, [c_void_p, c_void_p, c_size_t]);
  });

  after(function () {
    for (const address of blocks) free(address);
    libc.close();
  });

  it("EXTERNAL_BUFFERS is a boolean", function () {
    assert.strictEqual(typeof ctypes.EXTERNAL_BUFFERS, "boolean");
  });

  it("simple types: C writes are read, JS writes reach C", function () {
    const address = allocate(4);
    const value = c_int32.from_address(address);
    cmemset(address, 1, 4);
    assert.strictEqual(value.value, 0x01010101);
    value.value = -7;
    assert.strictEqual(nativeBytes(address, 4).readInt32LE(0), -7);
    assert.strictEqual(addressof(value), address);
  });

  it("structures: fields, nested structures, arrays and bitfields", function () {
    const address = allocate(sizeof(Shape));
    const shape = Shape.from_address(address);
    const origin = sizeof(c_int32);
    const weights = Shape._structDef.fields.find((f) => f.name === "weights").offset;
    const flags = Shape._structDef.fields.find((f) => f.name === "flags").offset;

    const bytes = Buffer.alloc(sizeof(Shape));
    bytes.writeInt32LE(11, 0);
    bytes.writeInt32LE(-3, origin + 4);
    bytes.writeDoubleLE(2.5, weights + 8);
    writeNative(address, bytes);
    assert.strictEqual(shape.id, 11);
    assert.strictEqual(shape.origin.y, -3);
    assert.strictEqual(shape.weights[1], 2.5);
    assert.deepStrictEqual(Shape._structDef.toObject(shape._buffer).id, 11);

    const nested = shape.origin;
    shape.id = 42;
    nested.x = 5;
    shape.weights[2] = -1.25;
    shape.flags = 9;
    const after = nativeBytes(address, sizeof(Shape));
    assert.strictEqual(after.readInt32LE(0), 42);
    assert.strictEqual(after.readInt32LE(origin), 5);
    assert.strictEqual(after.readDoubleLE(weights + 16), -1.25);
    assert.strictEqual(after.readInt32LE(flags) & 0xf, 9);

    // An instance obtained before the C write still sees it.
    writeNative(address + BigInt(origin), Buffer.from([0x63, 0, 0, 0]));
    assert.strictEqual(nested.x, 0x63);
    assert.strictEqual(addressof(nested), address + BigInt(origin));
  });

  it("unions, arrays of structures, char arrays, big-endian and subclasses", function () {
    class Value extends Union {
      static _fields_ = [
        ["i", c_int32],
        ["b", array(c_uint8, 4)],
      ];
    }
    class Record extends Structure {
      static _fields_ = [
        ["name", array(c_char, 8)],
        ["points", array(Point, 2)],
        ["value", Value],
        ["low", c_int16, 3],
        ["high", c_int16, 5],
      ];
    }
    class Wire extends BigEndianStructure {
      static _fields_ = [["n", c_int32]];
    }
    class Counter extends c_int32 {}

    const address = allocate(sizeof(Record));
    const record = Record.from_address(address);
    const off = (name) => Record._structDef.fields.find((f) => f.name === name).offset;

    record.name = "abc";
    record.points[1].y = 9;
    record.value.i = 0x01020304;
    record.low = -2;
    record.high = 7;
    const bytes = nativeBytes(address, sizeof(Record));
    assert.strictEqual(bytes.toString("latin1", 0, 3), "abc");
    assert.strictEqual(bytes.readInt32LE(off("points") + 12), 9);
    assert.strictEqual(bytes.readInt32LE(off("value")), 0x01020304);
    const bits = bytes.readUInt16LE(off("low"));
    assert.deepStrictEqual([bits & 0x7, (bits >> 3) & 0x1f], [-2 & 0x7, 7]);

    writeNative(address, Buffer.from("xyz\0"));
    writeNative(address + BigInt(off("points") + 8), Buffer.from([4, 0, 0, 0]));
    writeNative(address + BigInt(off("value")), Buffer.from([0xaa]));
    assert.strictEqual(record.name, "xyz");
    assert.strictEqual(record.points[1].x, 4);
    assert.strictEqual(record.value.b[0], 0xaa);
    assert.deepStrictEqual([record.low, record.high], [-2, 7]);

    // A bit field written from JS does not overwrite the other one, changed by C.
    const unit = nativeBytes(address + BigInt(off("low")), 2).readUInt16LE(0);
    writeNative(address + BigInt(off("low")), Buffer.from([(unit & ~0xf8) | (3 << 3), unit >> 8]));
    record.low = 1;
    assert.deepStrictEqual([record.low, record.high], [1, 3]);

    const wire = Wire.from_address(address);
    wire.n = 0x01020304;
    assert.deepStrictEqual([...nativeBytes(address, 4)], [1, 2, 3, 4]);
    assert.strictEqual(wire.n, 0x01020304);

    const counter = Counter.from_address(address);
    assert.ok(counter instanceof Counter);
    counter.value = 5;
    assert.strictEqual(nativeBytes(address, 4).readInt32LE(0), 5);
  });

  it("pointers: contents and indexing", function () {
    const address = allocate(4 * 4);
    const p = POINTER(c_int32).fromAddress(address);
    p[2] = 77;
    assert.strictEqual(nativeBytes(address, 16).readInt32LE(8), 77);
    writeNative(address + 4n, Buffer.from([5, 0, 0, 0]));
    assert.strictEqual(p[1], 5);
    p.contents = 13;
    assert.strictEqual(nativeBytes(address, 4).readInt32LE(0), 13);

    const pp = POINTER(Point).fromAddress(address);
    pp.contents.y = 21;
    assert.strictEqual(nativeBytes(address, 8).readInt32LE(4), 21);
    assert.strictEqual(pp[1].x, 77);

    // A pointer to an instance over native memory has its address.
    const point = Point.from_address(address);
    assert.strictEqual(pointer(point).address, address);
    assert.strictEqual(pointer(point).contents.y, 21);
  });

  it("passed to C functions by reference, the native memory is used", function () {
    const address = allocate(sizeof(Point));
    const point = Point.from_address(address);
    const source = new Point();
    source.x = 3;
    source.y = 4;
    cmemcpy(byref(point), byref(source), sizeof(Point));
    assert.deepStrictEqual([point.x, point.y], [3, 4]);
    source.x = 30;
    cmemcpy(byref(point), byref(source), sizeof(Point));
    assert.strictEqual(point.x, 30);
    point.y = 40;
    const copy = new Point();
    cmemcpy(byref(copy), point._buffer, sizeof(Point));
    assert.strictEqual(copy.y, 40);
  });

  it("passed by value, the current bytes are used", function () {
    const address = allocate(sizeof(Point));
    const point = Point.from_address(address);
    writeNative(address, Buffer.from([0xfa, 0xff, 0xff, 0xff, 7, 0, 0, 0]));
    const fixture = new CDLL(FIXTURE);
    try {
      const sum = fixture.fixture_point_sum;
      sum.argtypes = [Point];
      sum.restype = c_int32;
      assert.strictEqual(sum(point), 1);
    } finally {
      fixture.close();
    }
  });

  it("memmove and memset with addresses and instances", function () {
    const address = allocate(8);
    const value = c_int32.from_address(address + 4n);
    memset(address, 0x7f, 8);
    assert.strictEqual(value.value, 0x7f7f7f7f);
    memmove(value, Buffer.from([1, 2, 3, 4]), 4);
    assert.deepStrictEqual([...nativeBytes(address, 8)], [0x7f, 0x7f, 0x7f, 0x7f, 1, 2, 3, 4]);
    memset(value, 0, 4);
    const out = Buffer.alloc(4);
    memmove(out, address, 4);
    assert.deepStrictEqual([...out], [0x7f, 0x7f, 0x7f, 0x7f]);
    assert.strictEqual(value.value, 0);
  });

  it("arrays: elements are live, _buffer is the memory or a copy", function () {
    const address = allocate(16);
    const bytes = array(c_uint8, 16).from_address(address);
    cmemset(address, 2, 4);
    assert.strictEqual(bytes[3], 2);
    bytes[5] = 9;
    assert.strictEqual(nativeBytes(address, 16)[5], 9);
    assert.strictEqual(addressof(bytes), address);
    // Buffer over the memory (Python: memoryview); a copy without external buffers.
    const view = new Uint32Array(bytes._buffer.buffer, bytes._buffer.byteOffset, 4);
    view[3] = 0x01020304;
    assert.strictEqual(nativeBytes(address, 16).readUInt32LE(12), ctypes.EXTERNAL_BUFFERS ? 0x01020304 : 0);
    // The array (and memmove) still write through, also from the copy.
    memmove(bytes, Buffer.from([7, 7]), 2);
    assert.deepStrictEqual([...nativeBytes(address, 2)], [7, 7]);
  });

  it("from_address reads nothing until a value is read: any address, a negative one wrapped (Python)", function () {
    // In a child process: a read of these addresses would end the process.
    const script = `import * as c from "node-ctypes";
class S extends c.Structure { static _fields_ = [["x", c.c_int32]]; }
const out = [];
for (const address of [16, -16, -1n]) {
  for (const T of [c.POINTER(c.c_int32), c.c_int32, S, c.array(c.c_int32, 2)]) out.push(c.addressof(T.from_address(address)).toString(16));
}
console.log(out.join(","));`;
    const child = spawnSync(process.execPath, ["--input-type=module", "-e", script], { cwd: import.meta.dirname, encoding: "utf8", timeout: 60000 });
    assert.strictEqual(child.status, 0, `exit ${child.status} (0x${(child.status >>> 0).toString(16)}) ${child.stderr}`);
    const top = 2n ** BigInt(8 * sizeof(c_void_p));
    const expected = [16n, top - 16n, top - 1n].flatMap((address) => Array(4).fill(address.toString(16)));
    assert.deepStrictEqual(child.stdout.trim().split(","), expected);
  });

  it("string_at / wstring_at / memmove / memset on an instance over invalid memory raise the access violation", { skip: process.platform !== "win32" && "Windows SEH only" }, function () {
    // In a child process, in both memory modes: a regression ends the process.
    const script = `import * as c from "node-ctypes";
class S extends c.Structure { static _fields_ = [["x", c.c_int32], ["y", c.c_int32]]; }
const buffer = c.create_string_buffer(8);
const out = [];
for (const T of [c.c_int32, S, c.array(c.c_char, 4)]) {
  const at = () => T.from_address(16);
  for (const call of [() => c.string_at(at()), () => c.string_at(at(), 4), () => c.wstring_at(at()), () => c.wstring_at(at(), 2), () => c.memmove(at(), buffer, 4), () => c.memmove(buffer, at(), 4), () => c.memset(at(), 0, 4)]) {
    try { out.push("returned " + call()); } catch (error) { out.push(error.message); }
  }
}
out.push(buffer.raw.toString("hex"));
console.log(JSON.stringify(out));`;
    const access = (kind) => `exception: access violation ${kind} 0x${"10".padStart(2 * sizeof(c_void_p), "0")}`;
    const perType = ["reading", "reading", "reading", "reading", "writing", "reading", "writing"].map(access);
    // string_at without a size runs the CRT strlen, which may read the whole
    // aligned block that holds the address (ARM64: from 0x0).
    const strlenRead = (message) => {
      const match = /^exception: access violation reading 0x([0-9a-f]+)$/.exec(message);
      return match && BigInt(`0x${match[1]}`) <= 16n ? access("reading") : message;
    };
    for (const mode of ["", "1"]) {
      const env = { ...process.env, NODE_CTYPES_NO_EXTERNAL_BUFFERS: mode };
      const child = spawnSync(process.execPath, ["--input-type=module", "-e", script], { cwd: import.meta.dirname, encoding: "utf8", timeout: 60000, env });
      assert.strictEqual(child.status, 0, `mode "${mode}": exit ${child.status} (0x${(child.status >>> 0).toString(16)}) ${child.stderr}`);
      const out = JSON.parse(child.stdout).map((message, i) => (i % perType.length === 0 ? strlenRead(message) : message));
      assert.deepStrictEqual(out, [...perType, ...perType, ...perType, "0000000000000000"]);
    }
  });
});

describe("Native memory primitives", function () {
  // The addon itself, below the JS layer that validates the same arguments first.
  const raw = createRequire(import.meta.url)("../../build/Release/ctypes.node");

  it("addressof accepts a DataView: the address of its first byte", function () {
    const backing = new ArrayBuffer(16);
    const base = addressof(new Uint8Array(backing));
    assert.strictEqual(addressof(new DataView(backing, 4, 8)), base + 4n);
    assert.strictEqual(raw.addressOf(new DataView(backing, 4, 8)), base + 4n);
    // memmove of the addon takes a DataView as well.
    const target = new DataView(new ArrayBuffer(8), 2, 4);
    raw.memmove(target, Buffer.from([1, 2, 3, 4]), 4);
    assert.deepStrictEqual([...new Uint8Array(target.buffer)], [0, 0, 1, 2, 3, 4, 0, 0]);
    assert.throws(() => raw.addressOf({}), { name: "TypeError", message: "addressOf requires a Buffer, typed view or ArrayBuffer" });
  });

  it("readValue / writeValue reject offsets that are not non-negative integers", function () {
    const bytes = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]);
    const { INT32 } = raw.CType;
    for (const offset of [NaN, 1.5, Infinity, -1, 2 ** 64]) {
      const expected = { name: "RangeError", message: "Offset must be a non-negative integer" };
      assert.throws(() => raw.readValue(bytes, INT32, offset), expected);
      assert.throws(() => raw.readValue(raw.addressOf(bytes), INT32, offset), expected);
      assert.throws(() => raw.writeValue(bytes, INT32, 1, offset), expected);
    }
    assert.deepStrictEqual([...bytes], [1, 2, 3, 4, 5, 6, 7, 8]);
    // offset + size past the end, without wrapping around.
    assert.throws(() => raw.readValue(bytes, INT32, 5), { name: "RangeError", message: "Read would exceed buffer bounds" });
    assert.throws(() => raw.writeValue(bytes, INT32, 1, Number.MAX_SAFE_INTEGER), { name: "RangeError", message: "Write would exceed buffer bounds" });
    assert.strictEqual(raw.readValue(bytes, INT32, 4), 0x08070605);
  });

  it("alloc, ptrToBuffer, readMemory and writeMemory reject fractional and out-of-range sizes", function () {
    const source = Buffer.from([1, 2, 3, 4]);
    const address = raw.addressOf(source);
    const size = { name: "RangeError", message: "Invalid buffer size: must be a positive integer within reasonable limits" };
    for (const n of [1.5, NaN, 0, -1]) {
      assert.throws(() => raw.alloc(n), size);
      assert.throws(() => raw.ptrToBuffer(address, n), size);
    }
    assert.throws(() => raw.ptrToBuffer(address, "4"), { name: "TypeError", message: "Size (number) expected" });
    const target = Buffer.alloc(4);
    const range = { name: "RangeError", message: "readMemory/writeMemory: range outside the buffer" };
    // 2 ** 32 is not taken modulo 2 ** 32 (a copy of 0 bytes).
    assert.throws(() => raw.readMemory(target, 0, 2 ** 32, address), range);
    assert.throws(() => raw.writeMemory(target, 2 ** 32, 4, address), range);
    for (const n of [1.5, -1, NaN]) {
      assert.throws(() => raw.readMemory(target, n, 2, address), { name: "RangeError", message: "readMemory/writeMemory: offset and length must be non-negative integers" });
    }
    raw.readMemory(target, 1, 3, address);
    assert.deepStrictEqual([...target], [0, 1, 2, 3]);
  });

  it("readCString / readWString reject sizes that are not non-negative integers", function () {
    const bytes = Buffer.from("abcd\0\0\0\0");
    const address = raw.addressOf(bytes);
    const size = { name: "RangeError", message: "Invalid size: must be a non-negative integer" };
    for (const n of [1.5, NaN, -1, Infinity]) {
      assert.throws(() => raw.readCString(address, n, true), size);
      assert.throws(() => raw.readWString(address, n), size);
    }
    assert.strictEqual(raw.readCString(address, 2, true), "ab");
  });

  it("readCString / readWString of a string longer than a JS string throw RangeError, reading only its first unit", function () {
    const bytes = Buffer.from("abcd\0\0\0\0");
    const address = raw.addressOf(bytes);
    const length = { name: "RangeError", message: /^Invalid string length: \d+ units exceed the maximum JS string length$/ };
    assert.throws(() => raw.readCString(address, 2 ** 30, true), length);
    assert.throws(() => ctypes.string_at(address, 2 ** 30), length);
    assert.throws(() => raw.readCString(address, 2 ** 40), length);
    assert.throws(() => raw.readWString(address, 2 ** 30), length);
    assert.throws(() => ctypes.wstring_at(address, 2 ** 30), length);
  });

  it("readCString / readWString of an invalid address with a huge size raise the access violation before allocating", { skip: process.platform !== "win32" && "Windows SEH only" }, function () {
    const message = `exception: access violation reading 0x${"10".padStart(2 * sizeof(c_void_p), "0")}`;
    for (const read of [() => raw.readCString(16n, 2 ** 34, true), () => raw.readWString(16n, 2 ** 34), () => ctypes.string_at(16n, 2 ** 31 - 1), () => ctypes.wstring_at(16n, 2 ** 31 - 1)]) {
      assert.throws(read, { message });
    }
  });

  it("memset of the addon returns 0n for a NULL destination with size zero, as memmove", function () {
    for (const dst of [null, 0n, 0]) {
      assert.strictEqual(raw.memset(dst, 1, 0), 0n);
      assert.strictEqual(raw.memmove(dst, null, 0), 0n);
    }
    const bytes = Buffer.from([1, 2]);
    assert.strictEqual(raw.memset(bytes, 9, 0), raw.addressOf(bytes));
    assert.deepStrictEqual([...bytes], [1, 2]);
    assert.throws(() => raw.memset(0n, 0, 1), { name: "TypeError", message: "memset: dst is a NULL pointer" });
  });
});
