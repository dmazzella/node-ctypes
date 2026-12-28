// Aggregate accessors, async Structure results, and observable pointer-owner GC lifetimes.
import assert from "node:assert";
import { describe, it } from "node:test";
import * as ctypes from "node-ctypes";
import v8 from "node:v8";
import vm from "node:vm";
import { LIBC } from "../cpython_parity/_support.js";

const { Structure, Union, BigEndianStructure, CDLL, CFUNCTYPE, sizeof, alignment, cast, c_int8, c_uint8, c_int32, c_uint32, c_char_p, c_void_p } = ctypes;
v8.setFlagsFromString("--expose-gc");
const gc = vm.runInNewContext("gc");

async function collectAndChurn() {
  const churn = [];
  for (let i = 0; i < 6; i++) {
    gc();
    churn.push(Buffer.alloc(1024, 0x7a));
    await new Promise((resolve) => setImmediate(resolve));
  }
  return churn.length;
}

class Base extends Structure {
  static _fields_ = [
    ["x", c_int32],
    ["y", c_int8],
  ];
}
class Derived extends Base {
  static _fields_ = [["z", c_int8]];
}

describe("Node aggregate accessors, native descriptors and owner lifetimes", function () {
  it("a subclass with _fields_ extends the base layout", function () {
    assert.strictEqual(sizeof(new Base()), 8);
    const d = new Derived(1, 2, 3);
    assert.strictEqual(sizeof(Derived), 12);
    assert.deepStrictEqual([d.x, d.y, d.z], [1, 2, 3]);
    assert.deepStrictEqual(Object.keys(d.toObject()), ["x", "y", "z"]);
    assert.strictEqual(Derived.z.offset, 8);
    assert.deepStrictEqual(Derived.toObject(d), { x: 1, y: 2, z: 3 });
  });

  it("get(), set() and toObject() use the byte order of the structure", function () {
    class Wire extends BigEndianStructure {
      static _fields_ = [["magic", c_uint32]];
    }
    const w = new Wire(0x12345678);
    assert.deepStrictEqual([...w._buffer], [0x12, 0x34, 0x56, 0x78]);
    assert.strictEqual(w.get("magic"), 0x12345678);
    assert.strictEqual(w.toObject().magic, 0x12345678);
    w.set("magic", 0x0a0b0c0d);
    assert.deepStrictEqual([...w._buffer], [0x0a, 0x0b, 0x0c, 0x0d]);
  });

  it("a Structure restype returns an instance of the class", async function () {
    class DivT extends Structure {
      static _fields_ = [
        ["quot", c_int32],
        ["rem", c_int32],
      ];
    }
    const libc = new CDLL(LIBC);
    const div = libc.func("div", DivT, [c_int32, c_int32]);
    const r = div(17, 5);
    assert.ok(r instanceof DivT);
    assert.deepStrictEqual([r.quot, r.rem], [3, 2]);
    assert.strictEqual(sizeof(r), 8);
    const a = await div.callAsync(-17, 5);
    assert.ok(a instanceof DivT);
    assert.deepStrictEqual([a.quot, a.rem], [-3, -2]);
    libc.close();
  });

  it("complex bitfield, derived, over-aligned and nested array structures round-trip by value across C ABI", function () {
    class Bits extends Structure {
      static _layout_ = "gcc-sysv";
      static _fields_ = [
        ["a", c_uint8, 3],
        ["b", c_uint32, 5],
        ["tail", c_uint8],
      ];
    }
    class Aligned extends Structure {
      static _align_ = 16;
      static _fields_ = [
        ["a", c_uint8],
        ["b", c_uint32],
      ];
    }
    class Point extends Structure {
      static _fields_ = [
        ["x", c_int32],
        ["y", c_int32],
      ];
    }
    class Polyline extends Structure {
      static _fields_ = [
        ["count", c_int32],
        ["points", ctypes.array(Point, 2)],
      ];
    }
    for (const [T, make, read] of [
      [Bits, () => new Bits(5, 17, 9), (v) => v.a + v.b + v.tail],
      [Derived, () => new Derived(10, 20, 30), (v) => v.x + v.y + v.z],
      [Aligned, () => new Aligned(3, 40), (v) => v.a + v.b],
      [Polyline, () => new Polyline(2, [new Point(1, 2), new Point(3, 4)]), (v) => v.count + v.points[1].y],
    ]) {
      using cb = ctypes.callback(read, c_int32, [T]);
      const call = CFUNCTYPE(c_int32, T)(cb.pointer);
      const val = make();
      assert.strictEqual(call(val), read(val));
    }
  });

  it("a string assigned through a nested structure lives with the outer one across GC", async function () {
    class Child extends Structure {
      static _fields_ = [["text", c_char_p]];
    }
    class Outer extends Structure {
      static _fields_ = [
        ["id", c_int32],
        ["child", Child],
      ];
    }
    const outer = new Outer();
    let ref;
    (() => {
      const buf = ctypes.create_string_buffer("kept with outer", 8192);
      ref = new WeakRef(buf.buffer);
      outer.child.text = cast(buf, c_char_p);
    })();
    await collectAndChurn();
    assert.notStrictEqual(ref.deref(), undefined);
    assert.strictEqual(outer.child.text, "kept with outer");
  });

  it("copying a structure, self-assigning, or overlapping writeValue preserves pointee lifetimes across GC", async function () {
    class Child extends Structure {
      static _fields_ = [["text", c_char_p]];
    }
    class Outer extends Structure {
      static _fields_ = [
        ["id", c_int32],
        ["child", Child],
      ];
    }
    const outer = new Outer();
    let copiedRef;
    (() => {
      const buf = ctypes.create_string_buffer("copied", 8192);
      copiedRef = new WeakRef(buf.buffer);
      const source = new Child();
      source.text = cast(buf, c_char_p);
      outer.child = source;
      outer.child = outer.child;
    })();
    await collectAndChurn();
    assert.notStrictEqual(copiedRef.deref(), undefined);
    assert.strictEqual(outer.child.text, "copied");

    class Pair extends Structure {
      static _fields_ = [
        ["first", c_char_p],
        ["second", c_char_p],
      ];
    }
    const word = sizeof(c_char_p);
    const buffer = Buffer.alloc(word * 3);
    const destination = Pair.from_buffer(buffer, word);
    let r1;
    let r2;
    (() => {
      const b1 = ctypes.create_string_buffer("first", 8192);
      const b2 = ctypes.create_string_buffer("second", 8192);
      r1 = new WeakRef(b1.buffer);
      r2 = new WeakRef(b2.buffer);
      const source = Pair.from_buffer(buffer);
      source.first = cast(b1, c_char_p);
      source.second = cast(b2, c_char_p);
      ctypes.writeValue(destination, Pair, source);
      // Clear slot 0 so only the overlapping destination slots retain b1 and b2.
      buffer.fill(0, 0, word);
    })();
    await collectAndChurn();
    assert.notStrictEqual(r1.deref(), undefined);
    assert.notStrictEqual(r2.deref(), undefined);
    assert.strictEqual(destination.first, "first");
    assert.strictEqual(destination.second, "second");
  });

  it("array fields, nested array elements, and functional structure assignments transfer pointee lifetimes", async function () {
    const Strings = ctypes.array(c_char_p, 2);
    class Record extends Structure {
      static _fields_ = [["items", Strings]];
    }
    class Value extends Union {
      static _fields_ = [["items", Strings]];
    }
    const record = new Record();
    const unionVal = new Value();
    const nested = ctypes.array(Strings, 2)();
    const Child = ctypes.struct({ text: c_char_p });
    const Parent = ctypes.struct({ child: Child });
    const parentTarget = Parent.create();
    const refs = [];
    (() => {
      const b1 = ctypes.create_string_buffer("one", 8192);
      const b2 = ctypes.create_string_buffer("two", 8192);
      const bf = ctypes.create_string_buffer("functional", 8192);
      refs.push(new WeakRef(b1.buffer), new WeakRef(b2.buffer), new WeakRef(bf.buffer));
      const source = Strings(cast(b1, c_char_p), cast(b2, c_char_p));
      record.items = source;
      unionVal.items = source;
      nested[1] = source;
      const fnSource = Child.create({ text: cast(bf, c_char_p) });
      parentTarget.child = fnSource;
    })();
    await collectAndChurn();
    for (const ref of refs) assert.notStrictEqual(ref.deref(), undefined);
    assert.deepStrictEqual([...record.items], ["one", "two"]);
    assert.deepStrictEqual([...unionVal.items], ["one", "two"]);
    assert.deepStrictEqual([...nested[1]], ["one", "two"]);
    assert.strictEqual(parentTarget.child.text, "functional");
  });

  it("typed copies keep pointer owners alive across GC while raw memmove does not, and failed writes preserve previous owner", async function () {
    class Record extends Structure {
      static _fields_ = [["text", c_char_p]];
    }
    let typed;
    let strings;
    let scalar;
    let keptRef;
    let unkeptRef;
    const raw = Buffer.alloc(sizeof(Record));
    (() => {
      const keptBuf = ctypes.create_string_buffer("known owner", 8192);
      keptRef = new WeakRef(keptBuf.buffer);
      const source = new Record(cast(keptBuf, c_char_p));
      typed = Record.from_buffer_copy(source);
      strings = ctypes.array(c_char_p, 1).from_buffer_copy(source);
      scalar = c_char_p.from_buffer_copy(source._buffer);

      const rawBuf = ctypes.create_string_buffer("raw bytes only", 8192);
      unkeptRef = new WeakRef(rawBuf.buffer);
      const rawSource = new Record(cast(rawBuf, c_char_p));
      ctypes.memmove(raw, rawSource, raw.length);
    })();
    await collectAndChurn();
    assert.notStrictEqual(keptRef.deref(), undefined);
    assert.strictEqual(unkeptRef.deref(), undefined);
    assert.strictEqual(typed.text, "known owner");
    assert.strictEqual(strings[0], "known owner");
    assert.strictEqual(scalar.value, "known owner");

    assert.throws(() => {
      typed.text = 1.5;
    }, TypeError);
    await collectAndChurn();
    assert.notStrictEqual(keptRef.deref(), undefined);
    assert.strictEqual(typed.text, "known owner");
  });

  it("an array field of a callback struct view rejects writes out of range", function () {
    const SD = ctypes.struct({ a: ctypes.array(c_int32, 2) });
    using cb = ctypes.callback(
      (s) => {
        for (const index of [2, -1]) {
          assert.throws(
            () => {
              s.a[index] = 1;
            },
            { name: "RangeError", message: "invalid index" },
          );
        }
        s.a[1] = 7;
        assert.deepStrictEqual([...s.a], [0, 7]);
        return s.a[1];
      },
      c_int32,
      [SD],
    );
    const call = CFUNCTYPE(c_int32, SD)(cast(cb, c_void_p).value);
    assert.strictEqual(call({ a: [0, 0] }), 7);
  });
});

describe("functional definitions take align like _align_", function () {
  it("struct(), union() and defineStruct() normalize align as a Python int", function () {
    for (const define of [ctypes.struct, ctypes.union, ctypes.defineStruct]) {
      for (const [align, expected] of [
        [8n, 8],
        [true, 1],
        [0, 1],
      ]) {
        const def = define({ x: c_uint8 }, { align });
        assert.deepStrictEqual([sizeof(def), alignment(def)], [expected, expected]);
      }
      assert.throws(() => sizeof(define({ x: c_uint8 }, { align: 8.5 })), { name: "TypeError", message: "an integer is required" });
      assert.throws(() => sizeof(define({ x: c_uint8 }, { align: "8" })), { name: "TypeError", message: "'<' not supported between instances of 'str' and 'int'" });
    }
  });
});

describe("native StructType field setters", function () {
  it("convert the value before writing and reject memory detached meanwhile", function () {
    const Inner = new ctypes.StructType();
    Inner.addField("v", ctypes.CType.UINT64);
    const Outer = new ctypes.StructType();
    Outer.addField("inner", Inner);
    const instance = Outer.create();
    const memory = new ArrayBuffer(64);
    instance._buffer = Buffer.from(memory);
    const value = {
      get v() {
        memory.transfer();
        return 5n;
      },
    };
    assert.throws(() => (instance.inner = value), { name: "TypeError", message: "Invalid struct buffer" });
  });

  it("set the fields a partial object omits to zero, as before staging", function () {
    const Pair = new ctypes.StructType();
    Pair.addField("x", ctypes.CType.INT32);
    Pair.addField("y", ctypes.CType.INT32);
    const Holder = new ctypes.StructType();
    Holder.addField("pair", Pair);
    const holder = Holder.create({ pair: { x: 1, y: 2 } });
    holder.pair = { y: 7 };
    assert.deepStrictEqual(holder.pair, { x: 0, y: 7 });
  });
});
