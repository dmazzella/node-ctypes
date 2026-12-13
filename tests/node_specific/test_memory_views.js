import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import util from "node:util";
import v8 from "node:v8";
import vm from "node:vm";
import * as c from "node-ctypes";

const fixture = path.join(import.meta.dirname, "../../build/fixture", `ctypes_test_fixture${process.platform === "win32" ? ".dll" : process.platform === "darwin" ? ".dylib" : ".so"}`);
v8.setFlagsFromString("--expose-gc");
const gc = vm.runInNewContext("gc");

describe("scalar factories on JavaScript byte views", function () {
  for (const method of ["from_buffer", "from_buffer_copy"]) {
    for (const T of [c.c_int32, c.c_uint64, c.c_double, c.c_void_p]) {
      it(`${T.name}.${method} validates before exposing memory`, function () {
        for (const offset of [-1, 0.5, NaN, Infinity, 2 ** 54]) {
          assert.throws(() => T[method](Buffer.alloc(16), offset), /offset|small|size|integer/i);
        }
        assert.throws(() => T[method](Buffer.alloc(c.sizeof(T) - 1)), /small|size/i);
        assert.throws(() => T[method](Buffer.alloc(16), 17), /small|size/i);
      });
    }
  }

  it("accepts byte-addressed typed views and bypasses derived constructors", function () {
    class Value extends c.c_int32 {
      constructor() {
        throw new Error("constructor must not run");
      }
      static _writer() {
        throw new Error("writer must not run");
      }
    }
    const source = Buffer.from(new Int32Array([7, 8]).buffer);
    for (const view of [source, new Uint8Array(source.buffer, source.byteOffset, source.byteLength), new DataView(source.buffer, source.byteOffset, source.byteLength)]) {
      const borrowed = Value.from_buffer(view, 4);
      const copied = Value.from_buffer_copy(view, 4);
      assert.ok(borrowed instanceof Value);
      assert.equal(borrowed.value, 8);
      assert.equal(copied.value, 8);
      assert.notEqual(copied._buffer.buffer, source.buffer);
    }
  });
});

describe("memory API address contracts", { skip: !existsSync(fixture) && `${fixture} not built` }, function () {
  let lib;
  before(() => {
    lib = new c.CDLL(fixture);
  });
  after(() => lib.close());

  it("byref offsets preserve the origin and signed address arithmetic", function () {
    const source = c.array(c.c_int32, 3)(1, 2, 3);
    const address = lib.func("fixture_address", c.c_size_t, [c.c_void_p]);
    for (const offset of [-4, 0, 1, 4, 8, 12, 16]) {
      assert.equal(address(c.byref(source, offset)), c.addressof(source) + BigInt(offset));
    }
    for (const offset of [0.5, NaN, Infinity, "4"]) assert.throws(() => c.byref(source, offset), { name: "TypeError", message: /object cannot be interpreted as an integer/ });
    assert.equal(c.cast(c.byref(source, 4), c.POINTER(c.c_int32))[0], 2);
    assert.ok(Buffer.isBuffer(c.byref(source)));
  });

  it("memmove and memset return destination addresses for views, pointers and zero counts", function () {
    const source = Buffer.from([1, 2, 3, 4]);
    const destination = Buffer.alloc(8);
    for (const value of [destination, new Uint8Array(destination.buffer, destination.byteOffset, 8), new DataView(destination.buffer, destination.byteOffset, 8), destination.buffer]) {
      const address = c.addressof(Buffer.from(value.buffer ?? value, value.byteOffset ?? 0, value.byteLength));
      assert.equal(c.memmove(value, source, 4), address);
      assert.equal(c.memset(value, 7, 2), address);
      assert.equal(c.memmove(value, source, 0), address);
    }
    const pointer = c.cast(destination, c.POINTER(c.c_uint8));
    assert.equal(c.memmove(pointer, source, 4), c.addressof(destination));
    assert.equal(c.memset(pointer, 0, 4), c.addressof(destination));
    assert.equal(c.memmove(null, null, 0), 0n);
    assert.equal(c.memset(0n, 0, 0), 0n);
    assert.throws(() => c.memmove(null, source, 1), /NULL/);
    assert.deepEqual([...destination.subarray(0, 4)], [0, 0, 0, 0]);
    const slice = destination.subarray(2);
    assert.equal(c.memset(slice, 1, 2), c.addressof(destination) + 2n);
    assert.throws(() => c.memmove(destination, source, -1), { name: "RangeError", message: /count/ });
    // Python c_size_t argument: a float is not an integer.
    for (const count of [NaN, 1.5, Infinity]) assert.throws(() => c.memmove(destination, source, count), { name: "ArgumentError", message: "argument 3: TypeError: 'float' object cannot be interpreted as an integer" });
  });

  it("byref views retain their original wrapper until the reference is discarded", async function () {
    function prepare() {
      const value = new c.c_int32(7);
      return { reference: c.byref(value, 1), weak: new WeakRef(value) };
    }
    const state = prepare();
    for (let i = 0; i < 10; i++) {
      gc();
      await new Promise((resolve) => setImmediate(resolve));
    }
    assert.ok(state.weak.deref());
    state.reference = null;
    for (let i = 0; i < 10; i++) {
      gc();
      await new Promise((resolve) => setImmediate(resolve));
    }
    assert.equal(state.weak.deref(), undefined);
  });

  it("address results never reuse cached pointers after resize or detachment", function () {
    const resizable = new ArrayBuffer(8, { maxByteLength: 16 });
    const view = new Uint8Array(resizable);
    assert.equal(c.memset(view, 1, 0), c.addressof(view));
    resizable.resize(16);
    assert.equal(c.memset(view, 1, 0), c.addressof(view));
    const fixed = new ArrayBuffer(8);
    const bytes = new Uint8Array(fixed);
    c.memset(bytes, 0, 0);
    structuredClone(fixed, { transfer: [fixed] });
    assert.throws(() => c.memset(bytes, 0, 0), { name: "TypeError", message: /detached or out-of-bounds/ });
  });
});

describe("nested class field view ownership", function () {
  class Leaf extends c.Structure {
    static _fields_ = [["n", c.c_int]];
  }
  it("does not write back siblings changed through another alias while assigning a nested field", function () {
    class Outer extends c.Structure {
      static _fields_ = [
        ["leaf", Leaf],
        ["sibling", c.c_int],
      ];
    }
    const owner = new Outer(new Leaf(1), 2);
    const alias = Outer.from_address(c.addressof(owner));
    alias.leaf = {
      get n() {
        owner.sibling = 99;
        return 17;
      },
    };
    assert.deepEqual([owner.leaf.n, owner.sibling], [17, 99]);
  });

  it("fromObject assigns promoted fields in structs and unions and ignores unknown keys", function () {
    for (const make of [c.struct, c.union]) {
      const def = make({ inner: { anonymous: true, type: c.struct({ x: c.c_int32 }) } });
      const buffer = Buffer.alloc(def.size);
      def.fromObject(buffer, { x: 7, missing: 8 });
      assert.equal(def.get(buffer, "x"), 7);
      const instance = def.create({ x: 9, missing: 10 });
      assert.equal(instance.x, 9);
    }
  });

  it("reads and writes promoted anonymous fields that shadow an outer field through an address alias", function () {
    class Inner extends c.Structure {
      static _fields_ = [["x", c.c_int32]];
    }
    class Outer extends c.Structure {
      static _anonymous_ = ["inner"];
      static _fields_ = [
        ["x", c.c_int32],
        ["inner", Inner],
      ];
    }
    const owner = new Outer();
    owner._buffer.writeInt32LE(11, 0);
    owner.inner.x = 22;
    const alias = Outer.from_address(c.addressof(owner));
    assert.equal(alias.x, 22);
    owner.inner.x = 33;
    assert.equal(alias.x, 33);
    alias.x = 44;
    assert.equal(owner.inner.x, 44);
    assert.equal(owner._buffer.readInt32LE(0), 11);
  });

  class Members extends c.Union {
    static _fields_ = [["leaf", Leaf]];
  }
  class Parent extends c.Structure {
    static _anonymous_ = ["members"];
    static _fields_ = [["members", Members]];
  }
  async function collect() {
    for (let i = 0; i < 4; i++) {
      await new Promise((resolve) => setImmediate(resolve));
      gc();
    }
  }

  for (const [access, readMember, readFromParent] of [
    ["property", (members) => members.leaf, (parent) => parent.leaf],
    ["get()", (members) => members.get("leaf"), (parent) => parent.get("members.leaf")],
    ["getFields()", (members) => members.getFields(["leaf"]).leaf, (parent) => parent.getFields(["leaf"]).leaf],
  ]) {
    it(`${access} retains the parent only while a view is live`, async function () {
      function prepare(parent) {
        const members = parent.members;
        return { direct: readMember(members), leaf: readFromParent(parent), dropped: new WeakRef(readMember(members)), middle: new WeakRef(members), parent: new WeakRef(parent) };
      }
      const storage = new Parent();
      const states = [prepare(new Parent()), prepare(Parent.from_address(c.addressof(storage)))];
      await collect();
      for (const state of states) {
        assert.equal(state.dropped.deref(), undefined);
        assert.ok(state.middle.deref(), "the view must retain its immediate parent");
        state.direct.n = 17;
        state.direct = null;
      }
      await collect();
      for (const state of states) {
        assert.equal(state.middle.deref(), undefined);
        assert.ok(state.parent.deref(), "the view obtained from the outer parent must retain it");
        assert.equal(state.leaf.n, 17);
        state.leaf = null;
      }
      await collect();
      for (const state of states) assert.equal(state.parent.deref(), undefined);
      assert.equal(storage.leaf.n, 17);
    });
  }
});

describe("memoryview_at views", function () {
  it("keeps chained mutators on the live view of native memory", function () {
    const bytes = Buffer.alloc(4);
    const view = c.memoryview_at(c.addressof(bytes), 4);
    assert.equal(view.fill(10).fill(22, 1, 3), view);
    assert.deepEqual([...bytes], [10, 22, 22, 10]);
  });

  it("a writable view is a Buffer over the instance memory", function () {
    const arr = c.ARRAY(c.c_uint8, 4)(1, 2, 3, 4);
    const view = c.memoryview_at(arr, 4);
    assert.ok(Buffer.isBuffer(view));
    assert.strictEqual(view.readonly, false);
    view.writeUInt16LE(0x0a0b, 0);
    assert.deepStrictEqual([arr[0], arr[1]], [0x0b, 0x0a]);
  });

  it("a read-only view rejects mutating methods, keeps them on sub-views and hides its ArrayBuffer", function () {
    const arr = c.ARRAY(c.c_uint8, 4)(1, 2, 3, 4);
    const view = c.memoryview_at(c.addressof(arr), 4, true);
    assert.strictEqual(view.readUInt8(2), 3);
    assert.strictEqual(view.buffer, undefined);
    for (const mutate of [() => view.fill(0), () => view.writeUInt8(9, 0), () => view.set([1]), () => (view.subarray(1)[0] = 7), () => delete view[0]]) {
      assert.throws(mutate, { name: "TypeError", message: "cannot modify read-only memory" });
    }
    assert.strictEqual(view.subarray(1).readonly, true);
    assert.deepStrictEqual([...arr], [1, 2, 3, 4]);
  });

  for (const [method, encoded, malformed] of [
    ["setFromHex", "aabb", "ccddeezz"],
    ["setFromBase64", "qrs=", "zN3u!!!!"],
  ]) {
    it(`a read-only view does not allow ${method}`, function () {
      const bytes = Buffer.from([1, 2, 3]);
      const view = c.memoryview_at(c.addressof(bytes), bytes.length, true);
      if (typeof Buffer.prototype[method] !== "function") {
        assert.equal(view[method], undefined);
        return;
      }
      assert.throws(() => view[method](encoded), { name: "TypeError", message: "cannot modify read-only memory" });
      assert.deepEqual([...bytes], [1, 2, 3]);
    });

    it(`${method} writes decoded bytes back to native memory`, { skip: typeof Buffer.prototype[method] !== "function" }, function () {
      const bytes = Buffer.from([1, 2, 3, 4, 5, 6]);
      const view = c.memoryview_at(c.addressof(bytes), bytes.length);
      assert.deepEqual(view[method](encoded), { read: 4, written: 2 });
      assert.deepEqual([...bytes], [0xaa, 0xbb, 3, 4, 5, 6]);
      assert.throws(() => view[method](malformed), SyntaxError);
      assert.deepEqual([...bytes], [0xcc, 0xdd, 0xee, 4, 5, 6]);
    });
  }

  it("util.inspect shows the bytes of read-only views and their sub-views", function () {
    const arr = c.ARRAY(c.c_uint8, 4)(1, 2, 3, 4);
    const view = c.memoryview_at(c.addressof(arr), 4, true);
    assert.strictEqual(util.inspect(view), "<Buffer 01 02 03 04>");
    arr[0] = 9;
    assert.strictEqual(util.inspect(view.subarray(0, 2)), "<Buffer 09 02>");
    assert.strictEqual(util.inspect(c.memoryview_at(Buffer.from([5, 6]), 2, true)), "<Buffer 05 06>");
  });

  it("readonly callbacks receive the live facade, not writable storage", function () {
    const arr = c.ARRAY(c.c_uint8, 3)(1, 2, 3);
    const view = c.memoryview_at(c.addressof(arr), 3, true);
    const sub = view.slice(1);
    assert.equal(view.parent, undefined);
    assert.equal(sub.parent, undefined);
    assert.deepEqual(
      [
        ...sub.map((byte, i, self) => {
          assert.equal(self, sub);
          if (i === 0) arr[2] = 9;
          return byte;
        }),
      ],
      [2, 9],
    );
    const seen = view.reduce((sum, byte, i, self) => {
      assert.equal(self, view);
      return sum + byte;
    }, 0);
    assert.equal(seen, 12);
    const iter = sub.values();
    assert.equal(iter.next().value, 2);
    arr[2] = 4;
    assert.equal(iter.next().value, 4);
    assert.throws(() => c.c_uint8.from_buffer(sub), /not writable/);
  });

  it("sizes follow c_ssize_t and NULL is not dereferenced", function () {
    assert.throws(() => c.memoryview_at(c.addressof(new c.c_int32()), 1.5), c.ArgumentError);
    assert.throws(() => c.memoryview_at(new c.c_int32(), 4), c.ArgumentError);
    assert.throws(() => c.memoryview_at(null, 4), { name: "RangeError", message: "NULL pointer access" });
    assert.strictEqual(c.memoryview_at(null, 0).length, 0);
  });
});

describe("resize", function () {
  it("rejects memory the instance does not own and fixed-size Buffers", function () {
    const view = c.c_int32.from_buffer(Buffer.alloc(16));
    assert.throws(() => c.resize(view, 8), { name: "RangeError", message: "Memory cannot be resized because this object doesn't own it" });
    assert.throws(() => c.resize(c.create_string_buffer(4), 8), RangeError);
    assert.throws(() => c.resize(42, 8), TypeError);
  });

  it("keeps the value of a simple instance and reports its new size", function () {
    const x = new c.c_int32(42);
    c.resize(x, 8);
    assert.strictEqual(c.sizeof(x), 8);
    assert.strictEqual(x.value, 42);
    assert.throws(() => c.resize(x, 2), { name: "RangeError", message: "minimum size is 4" });
  });

  it("moves a structure to new zero-filled memory that FFI and memmove see", function () {
    class Header extends c.Structure {
      static _fields_ = [["n", c.c_int32]];
    }
    const h = new Header(7);
    c.resize(h, 12);
    assert.strictEqual(c.sizeof(h), 12);
    const tail = c.ARRAY(c.c_int32, 2).from_address(c.addressof(h) + 4n);
    assert.deepStrictEqual([h.n, tail[0], tail[1]], [7, 0, 0]);
    tail[1] = 9;
    assert.strictEqual(c.string_at(c.addressof(h) + 8n, 4).charCodeAt(0), 9);
  });
});
