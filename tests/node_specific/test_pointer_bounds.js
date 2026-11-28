// Node-only: pointer arithmetic over caller memory stays inside it whatever
// the entry point (pointer(), cast(), create(), set(), from_buffer() of any
// view, add(), wrap(), struct() accessors), since Buffer.from() / allocUnsafe()
// share a pool ArrayBuffer with unrelated Buffers. Memory owned by ctypes keeps
// C pointer arithmetic over the whole allocation.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inspect } from "node:util";
import * as c from "node-ctypes";

// A small pooled Buffer between two pooled neighbours.
function pooled(bytes) {
  const before = Buffer.from("BEFORE-SECRET-xx");
  const small = Buffer.from(bytes);
  const after = Buffer.from("AFTER-SECRET-xxx");
  assert.equal(small.buffer, after.buffer, "Buffer.from() of small sizes is pooled");
  return { before, small, after, snapshot: Buffer.concat([before, after]) };
}

function assertIntact({ before, after, snapshot }) {
  assert.deepEqual(Buffer.concat([before, after]), snapshot);
}

class S extends c.Structure {
  static _fields_ = [["a", c.c_int32]];
}

describe("pooled Buffer pointer bounds", function () {
  it("pointer() and cast() of a pooled Buffer stay inside its own bytes", function () {
    const victim = Buffer.from("SECRET-SECRET-SECRET");
    const small = Buffer.from([1, 2]);
    assert.equal(small.buffer, victim.buffer, "Buffer.from() of small sizes is pooled");
    const before = Buffer.from(victim);
    assert.throws(() => c.pointer(small).contents, RangeError);
    assert.throws(() => c.cast(small, c.POINTER(c.c_double))[0], RangeError);
    assert.throws(() => {
      c.cast(small, c.POINTER(c.c_double))[0] = 1.5;
    }, RangeError);
    assert.throws(() => c.cast(Buffer.from([0, 0, 0, 0]), c.POINTER(c.c_int32))[-1], RangeError);
    assert.throws(() => c.POINTER(c.c_int32).create(Buffer.from([1, 0, 0, 0]))[1], RangeError);
    assert.throws(() => c.cast(new Uint8Array(small.buffer, small.byteOffset, 2), c.POINTER(c.c_int16))[1], RangeError);
    assert.deepEqual(victim, before);
    assert.deepEqual([...small], [1, 2]);
    // Inside the Buffer, element access works.
    const inside = Buffer.from([1, 0, 0, 0, 2, 0, 0, 0]);
    const p = c.cast(inside, c.POINTER(c.c_int32));
    assert.equal(p[1], 2);
    assert.throws(() => p[2], RangeError);
  });

  it("set(Buffer) bounds the pointer to the Buffer", function () {
    const mem = pooled([1, 2, 3, 4, 5, 6, 7, 8]);
    const p = c.POINTER(c.c_double)();
    p.set(mem.small);
    assert.throws(() => p[1], RangeError);
    assert.throws(() => {
      p[1] = 0;
    }, RangeError);
    assertIntact(mem);
  });

  it("from_buffer() of a pooled Buffer bounds its instances and element views", function () {
    const mem = pooled([1, 0, 0, 0, 2, 0, 0, 0]);
    const s = S.from_buffer(mem.small);
    assert.equal(c.pointer(s)[1].a, 2);
    assert.throws(() => c.pointer(s)[2], RangeError);
    const i = c.c_int32.from_buffer(mem.small, 4);
    assert.equal(c.pointer(i)[-1], 1);
    assert.throws(() => c.pointer(i)[-2], RangeError);
    const arr = c.ARRAY(S, 4).from_buffer(Buffer.concat([mem.small, mem.small]));
    assert.equal(c.pointer(arr[0])[3].a, 2);
    assert.throws(() => c.pointer(arr[0])[4], RangeError);
    assertIntact(mem);
  });

  it("from_buffer() of a DataView or typed array bounds its instances", function () {
    const mem = pooled([1, 0, 0, 0, 2, 0, 0, 0]);
    const { small } = mem;
    const dv = new DataView(small.buffer, small.byteOffset, 4);
    assert.throws(() => c.pointer(c.c_int32.from_buffer(dv))[1], RangeError);
    assert.throws(() => c.pointer(c.c_int32.from_buffer(new Int16Array(small.buffer, small.byteOffset, 2)))[1], RangeError);
    assert.throws(() => c.pointer(S.from_buffer(dv))[1], RangeError);
    assert.throws(() => c.cast(c.ARRAY(c.c_int32, 1).from_buffer(dv), c.POINTER(c.c_int32))[1], RangeError);
    // Inside the view, arithmetic works.
    const whole = new DataView(small.buffer, small.byteOffset, 8);
    assert.equal(c.pointer(c.c_int32.from_buffer(whole, 4))[-1], 1);
    assert.equal(c.pointer(S.from_buffer(whole))[1].a, 2);
    assertIntact(mem);
  });

  it("add() keeps a buffer-backed pointer inside its memory", function () {
    const mem = pooled([1, 0, 0, 0, 2, 0, 0, 0]);
    const p = c.cast(mem.small, c.POINTER(c.c_int32));
    const q = p.add(1);
    assert.equal(q.address - p.address, 4n);
    assert.equal(q[0], 2);
    assert.equal(q[-1], 1);
    assert.throws(() => q[1], RangeError);
    assert.throws(() => p.add(2)[0], RangeError);
    assert.throws(() => p.add(3), RangeError);
    assert.throws(() => p.add(-1), RangeError);
    assert.throws(() => c.cast(mem.small, c.POINTER(c.c_double)).add(1)[0], RangeError);
    assertIntact(mem);
  });

  it("an empty view where two adjacent pooled Buffers meet does not span both", function () {
    const first = Buffer.from([1, 0, 0, 0, 2, 0, 0, 0]);
    const second = Buffer.from([3, 0, 0, 0, 4, 0, 0, 0]);
    assert.equal(second.buffer, first.buffer, "Buffer.from() of small sizes is pooled");
    assert.equal(second.byteOffset, first.byteOffset + 8, "consecutive pool slices");
    c.cast(first, c.POINTER(c.c_int32));
    c.cast(second, c.POINTER(c.c_int32));
    // first.subarray(8) and second.subarray(0, 0) are the same empty view:
    // it may belong to either Buffer, so it reaches neither.
    for (const empty of [first.subarray(8), second.subarray(0, 0)]) {
      const p = c.cast(empty, c.POINTER(c.c_int32));
      assert.throws(() => p[-1], RangeError);
      assert.throws(() => p[0], RangeError);
      assert.throws(() => {
        p[1] = 0;
      }, RangeError);
      assert.throws(() => {
        p[-1] = 0;
      }, RangeError);
      assert.throws(() => p.add(1), RangeError);
      assert.throws(() => p.add(-1), RangeError);
    }
    // One past the end of a pointer's memory, add() keeps that memory.
    const end = c.cast(first, c.POINTER(c.c_int32)).add(2);
    assert.equal(end[-1], 2);
    assert.equal(end[-2], 1);
    assert.equal(end.add(-1)[0], 2);
    assert.throws(() => end[0], RangeError);
    const start = c.cast(second, c.POINTER(c.c_int32));
    assert.throws(() => start[-1], RangeError);
    assert.throws(() => start.add(-1), RangeError);
    assert.deepEqual([...first], [1, 0, 0, 0, 2, 0, 0, 0]);
    assert.deepEqual([...second], [3, 0, 0, 0, 4, 0, 0, 0]);
  });

  it("cast(byref(buffer, offset)) can go back to the start of the Buffer, not before it", function () {
    const mem = pooled([1, 0, 0, 0, 2, 0, 0, 0]);
    const p = c.cast(c.byref(mem.small, 4), c.POINTER(c.c_int32));
    assert.equal(p[0], 2);
    assert.equal(p[-1], 1);
    assert.throws(() => p[-2], RangeError);
    assert.throws(() => p[1], RangeError);
    assertIntact(mem);
  });

  it("ARRAY(T, n).wrap() and Structure.create() of caller memory bound pointers", function () {
    const mem = pooled([9, 0, 0, 0]);
    const q = c.cast(c.ARRAY(c.c_int32, 1).wrap(mem.small), c.POINTER(c.c_int32));
    assert.equal(q[0], 9);
    assert.throws(() => q[-1], RangeError);
    assert.throws(() => {
      q[2] = 0x21212121;
    }, RangeError);
    assert.throws(() => c.pointer(S.create(mem.small))[1], RangeError);
    assert.throws(() => c.cast(S.create(mem.small), c.POINTER(c.c_int32))[-1], RangeError);
    assertIntact(mem);
  });

  it("struct() accessors and readValue() over caller memory bound their live views", function () {
    const mem = pooled([9, 0, 0, 0, 0, 0, 0, 0]);
    const SD = c.struct({ i: S, arr: c.ARRAY(c.c_int32, 1) });
    class MyInt extends c.c_int32 {}
    assert.throws(() => c.pointer(SD.get(mem.small, "i"))[2], RangeError);
    assert.throws(() => c.cast(SD.get(mem.small, "arr"), c.POINTER(c.c_int32))[2], RangeError);
    assert.throws(() => c.cast(SD.toObject(mem.small).arr, c.POINTER(c.c_int32))[2], RangeError);
    assert.throws(() => c.cast(c.readValue(mem.small, SD).arr, c.POINTER(c.c_int32))[2], RangeError);
    assert.throws(() => c.pointer(c.readValue(mem.small, MyInt))[2], RangeError);
    assertIntact(mem);
  });
});

describe("short Buffer pointer bounds", function () {
  it("create(), fromBuffer() and set() reject a raw Buffer smaller than the pointee", function () {
    const big = Buffer.alloc(16);
    const sub = big.subarray(0, 2);
    assert.throws(() => c.POINTER(c.c_double).create(sub), TypeError);
    assert.throws(() => c.POINTER(c.c_double).fromBuffer(sub), TypeError);
    assert.throws(() => c.POINTER(c.c_int32).create().set(Buffer.alloc(2)), TypeError);
    assert.deepEqual([...big], new Array(16).fill(0));
  });

  it("element and contents access never leave the backing store of the pointed memory", function () {
    const short = Buffer.alloc(2);
    const p = c.cast(short, c.POINTER(c.c_double));
    assert.throws(() => p[0], RangeError);
    assert.throws(() => {
      p[0] = 1.5;
    }, RangeError);
    assert.throws(() => p.contents, RangeError);
    const q = c.POINTER(c.c_double).create();
    q.contents = new c.c_int32(5);
    assert.throws(() => {
      q.contents = 1.5;
    }, RangeError);
  });

  it("pointer(Buffer) is POINTER(c_void_p) whatever the Buffer length and reads only inside it", function () {
    for (const length of [2, 4, 8, 16]) {
      const p = c.pointer(Buffer.alloc(length));
      assert.equal(p._pointerType, c.POINTER(c.c_void_p));
      if (length < c.sizeof(c.c_void_p)) assert.throws(() => p.contents, RangeError);
      else assert.equal(p.contents.value, null);
    }
  });
});

describe("pointer arithmetic over memory owned by ctypes", function () {
  it("follows C inside an array allocation (pointer(arr[0])[1])", function () {
    const arr = c.ARRAY(S, 3)();
    arr[1].a = 2;
    const p = c.pointer(arr[0]);
    assert.equal(p[1].a, 2);
    p[2] = { a: 30 };
    assert.equal(arr[2].a, 30);
    assert.throws(() => p[3], RangeError);
  });

  it("covers the whole allocation, whatever views were read or created over it", function () {
    class T extends c.Structure {
      static _fields_ = [
        ["a", c.c_int32],
        ["arr", c.ARRAY(c.c_int32, 2)],
      ];
    }
    const arr = c.ARRAY(T, 4)();
    arr[0].a = 1;
    arr[3].a = 7;
    // Reading instances through toObject/inspect/readValue registers nothing.
    arr[1].toObject();
    inspect(arr[2]);
    T.toObject(arr[1]);
    c.readValue(arr[1], T);
    c.POINTER(c.c_int32).fromBuffer(arr._buffer);
    // A from_buffer() over a ctypes instance does not narrow its memory.
    c.ARRAY(T, 2).from_buffer(arr, 12);
    assert.equal(c.pointer(arr[0])[3].a, 7);
    assert.equal(c.pointer(arr[2])[-2].a, 1);
    assert.equal(c.pointer(arr[0]).add(3)[0].a, 7);
    assert.equal(c.cast(arr, c.POINTER(c.c_int32)).add(4)[5], 7);
    assert.throws(() => c.pointer(arr[0])[4], RangeError);
    assert.throws(() => c.pointer(arr[0]).add(4)[0], RangeError);
    assert.throws(() => c.pointer(arr[0]).add(5), RangeError);
  });

  it("a caller view of part of an instance does not narrow the rest of the instance", function () {
    class P extends c.Structure {
      static _fields_ = [
        ["x", c.c_int32],
        ["y", c.c_int32],
      ];
    }
    const arr = c.ARRAY(P, 3)([1, 2], [3, 4], [5, 6]);
    const tail = P.from_buffer(arr._buffer.subarray(16, 24));
    c.c_int32.from_buffer(new Uint8Array(arr._buffer.buffer, arr._buffer.byteOffset + 8, 8));
    assert.equal(c.pointer(arr[0])[2].x, 5);
    assert.equal(c.pointer(arr[0])[1].y, 4);
    assert.equal(tail.x, 5);
    class H extends c.Structure {
      static _fields_ = [
        ["a", P],
        ["b", P],
      ];
    }
    const h = new H([1, 2], [3, 4]);
    c.c_int32.from_buffer(Buffer.from(h._buffer.buffer, h._buffer.byteOffset + 12, 4));
    assert.equal(c.pointer(h.a)[1].x, 3);
  });

  it("cast(byref(instance, offset)) reaches the whole instance", function () {
    const a = c.ARRAY(c.c_int32, 4)(1, 2, 3, 4);
    const p = c.cast(c.byref(a, 8), c.POINTER(c.c_int32));
    assert.equal(p[0], 3);
    assert.equal(p[-1], 2);
    assert.equal(p[-2], 1);
    assert.equal(p[1], 4);
    p[-2] = 10;
    assert.equal(a[0], 10);
    assert.throws(() => p[-3], RangeError);
    assert.throws(() => p[2], RangeError);
  });

  it("registers many caller views in any order in quasi-linear time", function () {
    const count = 40000;
    for (const order of ["descending", "random"]) {
      const backing = new Uint8Array(count * 8);
      const indexes = Array.from({ length: count }, (_, i) => count - 1 - i);
      if (order === "random") {
        for (let i = count - 1; i > 0; i--) {
          const j = (i * 7919) % (i + 1);
          [indexes[i], indexes[j]] = [indexes[j], indexes[i]];
        }
      }
      const started = process.hrtime.bigint();
      for (const i of indexes) c.c_int32.from_buffer(backing.subarray(i * 8, i * 8 + 4));
      // Quadratic insertion took several seconds here.
      assert.ok(Number(process.hrtime.bigint() - started) / 1e6 < 2000, order);
      const view = c.c_int32.from_buffer(backing.subarray(800, 804));
      assert.throws(() => c.pointer(view)[1], RangeError);
      assert.throws(() => c.pointer(view)[-1], RangeError);
    }
  });

  it("keeps touching subarrays isolated, merges overlapping extents, and scales linearly for many disjoint slices", function () {
    const backing = Buffer.alloc(4 * 4000);
    for (let i = 0; i < 4000; i++) backing.writeInt32LE(i + 1, i * 4);
    const views = [];
    for (let i = 0; i < 4000; i++) {
      views.push(S.from_buffer(backing.subarray(i * 4, i * 4 + 4)));
    }
    // Touching slices must stay isolated from their neighbors.
    assert.equal(c.pointer(views[0])[0].a, 1);
    assert.throws(() => c.pointer(views[0])[1], RangeError);
    assert.equal(c.pointer(views[100])[0].a, 101);
    assert.throws(() => c.pointer(views[100])[-1], RangeError);
    assert.throws(() => c.pointer(views[100])[1], RangeError);

    // Registering an overlapping range merges the covered slices into one contiguous extent.
    const pair = Buffer.alloc(16);
    pair.writeInt32LE(10, 0);
    pair.writeInt32LE(20, 4);
    pair.writeInt32LE(30, 8);
    pair.writeInt32LE(40, 12);
    const left = S.from_buffer(pair.subarray(0, 8));
    const mid = S.from_buffer(pair.subarray(4, 12));
    assert.equal(c.pointer(left)[2].a, 30);
    assert.equal(c.pointer(mid)[-1].a, 10);
    assert.throws(() => c.pointer(mid)[2], RangeError);
  });
});
