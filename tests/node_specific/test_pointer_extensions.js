/**
 * Test suite for POINTER and pointer() functions
 * Buffer-backed pointer factories, convenience methods and lazy self references.
 */

import test from "node:test";
import assert from "node:assert";
import v8 from "node:v8";
import vm from "node:vm";
import * as c from "node-ctypes";
import { POINTER, pointer, cast, c_int32, c_double, c_char, struct, Structure } from "node-ctypes";

v8.setFlagsFromString("--expose-gc");
const gc = vm.runInNewContext("gc");

// Collects garbage and reuses the freed memory, so a dangling address reads other bytes.
async function collect() {
  for (let i = 0; i < 4; i++) {
    gc();
    await new Promise((resolve) => setImmediate(resolve));
    for (let j = 0; j < 200; j++) c.create_string_buffer("overwrite-overwrite-overwrite", 40);
  }
}

test("POINTER .contents property", async (t) => {
  await t.test(".contents reads value at pointer address", () => {
    const IntPtr = POINTER(c_int32);
    const buf = Buffer.alloc(4);
    buf.writeInt32LE(42, 0);

    const p = IntPtr.fromBuffer(buf);
    assert.strictEqual(p.contents.value, 42, ".contents should read the value");
  });

  await t.test(".contents writes value at pointer address", () => {
    const IntPtr = POINTER(c_int32);
    const buf = Buffer.alloc(4);
    buf.writeInt32LE(42, 0);

    const p = IntPtr.fromBuffer(buf);
    p.contents = 100;
    assert.strictEqual(buf.readInt32LE(0), 100, "Buffer should be modified");
    assert.strictEqual(p.contents.value, 100, ".contents should read new value");
  });

  await t.test(".contents throws on NULL pointer", () => {
    const IntPtr = POINTER(c_int32);
    const p = IntPtr.create();
    assert.throws(() => p.contents, /NULL pointer/);
  });
});

test("POINTER indexing", async (t) => {
  await t.test("[0] reads value at pointer address", () => {
    const IntPtr = POINTER(c_int32);
    const buf = Buffer.alloc(4);
    buf.writeInt32LE(42, 0);

    const p = IntPtr.fromBuffer(buf);
    assert.strictEqual(p[0], 42, "p[0] should read the value");
  });

  await t.test("[n] reads value with offset", () => {
    const IntPtr = POINTER(c_int32);
    // Array of 3 int32s
    const buf = Buffer.alloc(12);
    buf.writeInt32LE(10, 0);
    buf.writeInt32LE(20, 4);
    buf.writeInt32LE(30, 8);

    const p = IntPtr.fromBuffer(buf);
    assert.strictEqual(p[0], 10);
    assert.strictEqual(p[1], 20);
    assert.strictEqual(p[2], 30);
  });

  await t.test("[n] = value writes with offset", () => {
    const IntPtr = POINTER(c_int32);
    const buf = Buffer.alloc(12);

    const p = IntPtr.fromBuffer(buf);
    p[0] = 100;
    p[1] = 200;
    p[2] = 300;

    assert.strictEqual(buf.readInt32LE(0), 100);
    assert.strictEqual(buf.readInt32LE(4), 200);
    assert.strictEqual(buf.readInt32LE(8), 300);
  });

  await t.test("[n] throws on NULL pointer", () => {
    const IntPtr = POINTER(c_int32);
    const p = IntPtr.create();
    assert.throws(() => p[0], /NULL pointer/);
  });
});

test("POINTER deref() method", async (t) => {
  await t.test("deref() is alias for .contents", () => {
    const IntPtr = POINTER(c_int32);
    const buf = Buffer.alloc(4);
    buf.writeInt32LE(42, 0);

    const p = IntPtr.fromBuffer(buf);
    assert.strictEqual(p.deref().value, 42);
    assert.strictEqual(p.deref().value, p.contents.value);
  });
});

test("POINTER set() method", async (t) => {
  await t.test("set() changes pointer target buffer", () => {
    const IntPtr = POINTER(c_int32);
    const buf1 = Buffer.alloc(4);
    buf1.writeInt32LE(42, 0);
    const buf2 = Buffer.alloc(4);
    buf2.writeInt32LE(100, 0);

    const p = IntPtr.create();
    assert.ok(p.isNull);

    p.set(buf1);
    assert.strictEqual(p.contents.value, 42);

    p.set(buf2);
    assert.strictEqual(p.contents.value, 100);
  });

  await t.test("set() can set to address", () => {
    const IntPtr = POINTER(c_int32);
    const p = IntPtr.create();
    p.set(0x12345678n);
    assert.strictEqual(p.address, 0x12345678n);
  });
});

test("POINTER with different types", async (t) => {
  await t.test("POINTER(c_double)", () => {
    const DoublePtr = POINTER(c_double);
    const buf = Buffer.alloc(8);
    buf.writeDoubleLE(3.14159, 0);

    const p = DoublePtr.fromBuffer(buf);
    assert.ok(Math.abs(p.contents - 3.14159) < 0.00001);
  });

  await t.test("POINTER(c_char)", () => {
    const CharPtr = POINTER(c_char);
    const buf = Buffer.alloc(3);
    buf[0] = 65; // 'A'
    buf[1] = 66; // 'B'
    buf[2] = 67; // 'C'

    const p = CharPtr.fromBuffer(buf);
    // Python: p[0] == b'A'
    assert.strictEqual(p[0], "A");
    assert.strictEqual(p[1], "B");
    assert.strictEqual(p[2], "C");
  });
});

test("POINTER toString on instances", async (t) => {
  await t.test("instance toString shows address", () => {
    const IntPtr = POINTER(c_int32);
    const p = IntPtr.create();
    const str = p.toString();
    assert.ok(str.includes("pointer"), "Should contain 'pointer'");
    assert.ok(str.includes("0x0"), "Should contain address");
  });
});

test("Self-referential POINTER (linked list)", async (t) => {
  const ctypes = c;

  await t.test("POINTER(() => Self) thunk resolves lazily", () => {
    class Node extends ctypes.Structure {
      static _fields_ = [
        ["val", ctypes.c_int32],
        ["next", ctypes.POINTER(() => Node)],
      ];
    }
    const is64 = ctypes.POINTER_SIZE === 8;
    assert.strictEqual(Node.size, is64 ? 16 : 8);
  });

  await t.test("can build a 2-element chain and walk it", () => {
    class Node extends ctypes.Structure {
      static _fields_ = [
        ["val", ctypes.c_int32],
        ["next", ctypes.POINTER(() => Node)],
      ];
    }
    const a = new Node();
    a.val = 1;
    const b = new Node();
    b.val = 2;
    a.next = ctypes.pointer(b);
    assert.ok(!a.next.isNull);
    assert.strictEqual(a.next.contents.val, 2);
  });
});

test("POINTER arithmetic", async (t) => {
  await t.test("p.add(n) offsets by element count", () => {
    // Python: `p + n` on POINTER(T) — advances by n elements.
    const IntArr5 = Buffer.alloc(5 * 4);
    for (let i = 0; i < 5; i++) IntArr5.writeInt32LE(i + 1, i * 4);
    const p = POINTER(c_int32).fromBuffer(IntArr5);
    assert.strictEqual(p[0], 1);
    assert.strictEqual(p[4], 5);
    const q = p.add(2);
    assert.strictEqual(q[0], 3);
  });

  await t.test("p.slice(a, b) reads a range of consecutive elements", () => {
    // Python equivalent: p[start:end] on POINTER(T) (if supported).
    const IntArr5 = Buffer.alloc(5 * 4);
    for (let i = 0; i < 5; i++) IntArr5.writeInt32LE((i + 1) * 10, i * 4);
    const p = POINTER(c_int32).fromBuffer(IntArr5);
    assert.deepStrictEqual(p.slice(1, 4), [20, 30, 40]);
  });

  await t.test("an offset pointer reads and writes negative indexes inside its memory", () => {
    const arr = c.ARRAY(c_int32, 4)(10, 20, 30, 40);
    const p2 = POINTER(c_int32).fromBuffer(arr._buffer).add(2);
    assert.strictEqual(p2[0], 30);
    assert.strictEqual(p2[-1], 20);
    assert.strictEqual(p2[-2], 10);
    p2[-1] = 222;
    assert.strictEqual(arr[1], 222);
  });
});

test("POINTER type class", async (t) => {
  await t.test("is constructible with new, keeps create/fromBuffer/fromAddress and is the constructor of its instances", () => {
    const LP = POINTER(c_int32);
    const x = new c_int32(9);
    assert.strictEqual(typeof LP, "function");
    assert.strictEqual(new LP().isNull, true);
    assert.strictEqual(new LP(x).contents.value, 9);
    assert.strictEqual(LP.create(x).contents.value, 9);
    assert.strictEqual(LP.fromAddress(c.addressof(x), x).contents.value, 9);
    assert.strictEqual(LP.fromBuffer(x._buffer).contents.value, 9);
    assert.strictEqual(pointer(x).constructor, LP);
    assert.ok(LP.create(x) instanceof LP);
    assert.strictEqual(String(LP), "POINTER(c_int32)");
    assert.strictEqual(c.sizeof(LP), c.sizeof(c.c_void_p));
  });

  await t.test("create() accepts any ctypes instance, an address and null, but no plain value", () => {
    const LP = POINTER(c_int32);
    assert.strictEqual(LP.create(null).isNull, true);
    assert.strictEqual(LP.create(undefined).isNull, true);
    assert.strictEqual(LP.create().isNull, true);
    const x = new c_int32(77);
    const px = LP.create(x);
    px[0] = 88;
    assert.strictEqual(x.value, 88);
    assert.strictEqual(c.sizeof(px), c.sizeof(c.c_void_p));
    // CPython 3.14 accepts any ctypes instance.
    const small = new c.c_int16(1);
    assert.strictEqual(cast(LP.create(small), c.c_void_p).value, c.addressof(small));
    assert.strictEqual(LP.create(new c_double(1.5)).isNull, false);
    const q = pointer(new c_int32(3));
    assert.strictEqual(c.addressof(LP.create(q).contents), c.addressof(q));
    const pArr = LP.create(c.ARRAY(c_int32, 3)(5, 6, 7));
    assert.strictEqual(pArr[1], 6);
    assert.strictEqual(POINTER(LP).create(pArr).contents[2], 7);
    for (const value of ["text", {}, true]) assert.throws(() => LP.create(value), { name: "TypeError", message: /^expected c_int32 instance, Buffer, address or null instead of / });
    // As in 2.x, an integer is an address (as fromAddress()); LP(address) stays a TypeError, as in CPython.
    const target = new c_int32(5);
    for (const address of [c.addressof(target), Number(c.addressof(target))]) {
      const p = LP.create(address);
      assert.ok(p instanceof LP);
      assert.strictEqual(p.address, c.addressof(target));
      assert.strictEqual(p.contents.value, 5);
    }
    assert.strictEqual(LP.create(0).isNull, true);
    assert.throws(() => LP(c.addressof(target)), TypeError);
    // Unlike LP(...), create() keeps the Node Buffer input.
    assert.strictEqual(LP.create(Buffer.alloc(4)).contents.value, 0);
  });

  await t.test("POINTER(undefined) is c_void_p only as an explicit argument", () => {
    assert.strictEqual(POINTER(undefined), c.c_void_p);
    assert.throws(() => POINTER(), /missing 1 required positional argument/);
  });
});

test("PointerInstance targets and element assignment", async (t) => {
  await t.test("set() accepts array instances, address-only pointers and null, but no other value", () => {
    const LP = POINTER(c_int32);
    const p = LP.create();
    const arr = c.ARRAY(c_int32, 2)(10, 40);
    p.set(arr);
    assert.deepStrictEqual([p[0], p[1]], [10, 40]);
    const y = new c_int32(8);
    p.set(LP.fromAddress(c.addressof(y), y));
    assert.strictEqual(p.contents.value, 8);
    p.set(null);
    assert.strictEqual(p.isNull, true);
    assert.throws(() => p.set(new c.c_uint8(1)), TypeError);
    assert.throws(() => p.set(POINTER(c_double).create()), TypeError);
    assert.throws(() => p.set("bad"), TypeError);
  });

  await t.test("element assignment takes values or instances of the pointed type only", () => {
    const arr = c.ARRAY(c_int32, 3)(1, 2, 3);
    const p = POINTER(c_int32).fromBuffer(arr._buffer);
    p[1] = new c_int32(99);
    assert.strictEqual(arr[1], 99);
    assert.throws(() => {
      p[1] = new c_double(1.5);
    }, TypeError);
  });

  await t.test("an address-backed POINTER(array) copies arrays and accepts JS arrays", () => {
    const A = c.ARRAY(c_int32, 3);
    const a = A(1, 2, 3);
    const p = POINTER(A).fromAddress(c.addressof(a), a);
    p[0] = A(7, 8, 9);
    assert.deepStrictEqual([...a], [7, 8, 9]);
    p[0] = [4, 5, 6];
    assert.deepStrictEqual([...a], [4, 5, 6]);
    assert.throws(
      () => {
        p[0] = 5;
      },
      { message: "expected c_int32_Array_3 instance, got number" },
    );
  });

  await t.test("function pointer slots accept callback() wrappers and reject BigInt addresses", () => {
    const CB = c.CFUNCTYPE(c_int32);
    const slots = c.ARRAY(CB, 1)();
    const pf = cast(slots, POINTER(CB));
    const wrapper = c.callback(() => 12, c_int32, []);
    try {
      pf[0] = wrapper;
      assert.strictEqual(pf[0](), 12);
      assert.throws(() => {
        pf[0] = 0x1234n;
      }, TypeError);
    } finally {
      pf[0] = CB(() => 0);
      wrapper.release();
    }
  });

  await t.test("toBuffer() returns pointer-sized address bytes", () => {
    const buffer = Buffer.alloc(4);
    buffer.writeInt32LE(42);
    const ptr = POINTER(c_int32).fromBuffer(buffer);
    const address = ptr.toBuffer();
    assert.ok(Buffer.isBuffer(address));
    assert.strictEqual(address.length, c.POINTER_SIZE);
    assert.ok(c.POINTER_SIZE === 8 ? address.readBigUInt64LE() > 0n : address.readUInt32LE() > 0);
  });
});

test("pointer slot keepalive", async (t) => {
  await t.test("p[i] = c_void_p instance keeps the memory it points to alive (buffer and address slots)", async () => {
    const slot = new c.c_void_p(0);
    const p = pointer(slot);
    const viaAddress = POINTER(c.c_void_p).fromAddress(c.addressof(slot), slot);
    const second = new c.c_void_p(0);
    const q = POINTER(c.c_void_p).fromAddress(c.addressof(second), second);
    (() => {
      p[0] = cast(c.create_string_buffer("keep-me-alive-please-0123456789", 40), c.c_void_p);
      q[0] = cast(c.create_string_buffer("address-slot-keepalive-0123456", 40), c.c_void_p);
    })();
    await collect();
    assert.strictEqual(c.string_at(p[0]), "keep-me-alive-please-0123456789");
    assert.strictEqual(c.string_at(viaAddress[0]), "keep-me-alive-please-0123456789");
    assert.strictEqual(c.string_at(q[0]), "address-slot-keepalive-0123456");
  });

  await t.test("pf.contents = function keeps the function slot alive", async () => {
    const CB = c.CFUNCTYPE(c_int32);
    const pf = POINTER(CB).create();
    (() => {
      pf.contents = CB(() => 11);
    })();
    await collect();
    assert.strictEqual(pf[0](), 11);
  });
});

test("cast() and memory helper inputs", async (t) => {
  await t.test("cast() goes through pointer types and rejects Buffers and struct() definitions as targets", () => {
    const buf = Buffer.from([0x00, 0x00, 0x80, 0x3f]);
    assert.strictEqual(cast(buf, POINTER(c_int32)).contents.value, 1065353216);
    assert.strictEqual(cast(buf, POINTER(c.c_float)).contents.value, 1);
    assert.throws(() => cast(buf, c.c_float), /argument 2 must be a pointer type, not c_float/);
    assert.throws(() => cast(Buffer.alloc(8), c_int32), TypeError);
    assert.throws(() => cast(0x1234n, struct({ x: c_int32 })), TypeError);
  });

  await t.test("sizeof and alignment accept callback() wrappers as function pointers", () => {
    const wrapper = c.callback(() => 1, c_int32, []);
    try {
      assert.strictEqual(c.sizeof(wrapper), c.sizeof(c.c_void_p));
      assert.strictEqual(c.alignment(wrapper), c.alignment(c.c_void_p));
    } finally {
      wrapper.release();
    }
  });

  await t.test("string_at and wstring_at preserve the address conversion cause", () => {
    for (const read of [c.string_at, c.wstring_at]) {
      assert.throws(
        () => read({}),
        (error) => error instanceof c.ArgumentError && error.cause instanceof TypeError && error.message === "argument 1: TypeError: 'dict' object cannot be interpreted as ctypes.c_void_p",
      );
    }
  });

  await t.test("string_at retains the exact adapter exception without swallowing it", () => {
    const sentinel = new Error("address adapter sentinel");
    const source = {
      get _as_parameter_() {
        throw sentinel;
      },
    };
    assert.throws(
      () => c.string_at(source, 0),
      (error) => error instanceof c.ArgumentError && error.cause === sentinel && error.message === "argument 1: Error: address adapter sentinel",
    );
  });

  await t.test("string_at keeps buffer bounds errors distinct from address conversion errors", () => {
    const bytes = Buffer.from([0, 0xff]);
    assert.throws(
      () => c.string_at(bytes, 3),
      (error) => error instanceof RangeError && !(error instanceof c.ArgumentError) && /buffer length/.test(error.message),
    );
  });

  await t.test("writeValue and readValue name an unsupported array type", () => {
    const A = c.ARRAY(c_int32, 3);
    assert.throws(() => c.writeValue(Buffer.alloc(12), A, 5), { message: "expected c_int32_Array_3 instance, got number" });
    assert.throws(() => c.readValue(Buffer.alloc(12), A), { message: "readValue: unsupported type c_int32_Array_3" });
  });
});

test("Incomplete POINTER('Name') types and set_type()", async (t) => {
  await t.test("an incomplete type lays out as a pointer field and stores pointers before set_type", () => {
    const LP = POINTER("pending_node_ext");
    assert.strictEqual(LP._type_, undefined);
    assert.strictEqual(LP._pointerTo, null);
    assert.strictEqual(c.sizeof(LP), c.POINTER_SIZE);
    class Holder extends Structure {
      static _fields_ = [["p", LP]];
    }
    const h = new Holder();
    assert.strictEqual(h.p, null);
    assert.throws(() => LP.create(), { name: "TypeError", message: "Cannot create instance: has no _type_" });
    LP.set_type(c_int32);
    assert.strictEqual(LP._type_, c_int32);
    const x = new c_int32(5);
    h.p = LP(x);
    assert.strictEqual(h.p.contents.value, 5);
  });

  await t.test("set_type() rejects values that are not ctypes types", () => {
    const LP = POINTER("pending_node_ext_2");
    assert.throws(() => LP.set_type(42), { name: "TypeError", message: "_type_ must be a type" });
    assert.throws(() => LP.set_type(class Plain {}), { name: "TypeError", message: "<class 'Plain'> must have storage info" });
    assert.throws(() => c.SetPointerType(42, c_int32), c.AttributeError);
  });

  await t.test("POINTER() takes thunks but not other classes or builtins", () => {
    class Plain {}
    assert.throws(() => POINTER(Plain), { name: "TypeError", message: "<class 'Plain'> must have storage info" });
    assert.throws(() => POINTER(String), TypeError);
    assert.strictEqual(POINTER(() => c_int32)._type_, c_int32);
  });

  await t.test("__pointer_type__ is not inherited by subclasses", () => {
    class Base extends Structure {
      static _fields_ = [["a", c_int32]];
    }
    class Derived extends Base {}
    const P = POINTER(Base);
    assert.strictEqual(Base.__pointer_type__, P);
    assert.strictEqual(Derived.__pointer_type__, undefined);
    assert.notStrictEqual(POINTER(Derived), P);
  });

  await t.test("a POINTER subclass with its own _type_ creates its own instances", () => {
    const LP = POINTER(c_double);
    class Sub extends LP {
      static _type_ = c_double;
    }
    const p = new Sub(new c_double(1.5));
    assert.ok(p instanceof Sub);
    assert.strictEqual(p[0], 1.5);
    class Other extends LP {
      static _type_ = c_int32;
    }
    assert.throws(() => new Other(), TypeError);
  });

  await t.test("deleting contents of a pointer is a TypeError", () => {
    const p = pointer(new c_int32(1));
    assert.throws(() => delete p.contents, { name: "TypeError", message: "Pointer does not support item deletion" });
  });

  await t.test("POINTER() with a string and SetPointerType() report one DeprecationWarning each", async () => {
    const { spawnSync } = await import("node:child_process");
    const script = "import * as c from 'node-ctypes'; const a = c.POINTER('w1'); c.POINTER('w2'); c.SetPointerType(a, c.c_int); c.SetPointerType(a, c.c_int);";
    const result = spawnSync(process.execPath, ["--input-type=module", "-e", script], { cwd: import.meta.dirname, encoding: "utf8" });
    assert.strictEqual(result.status, 0, result.stderr);
    assert.strictEqual(result.stderr.match(/NODE_CTYPES_POINTER_STRING/g)?.length, 1);
    assert.strictEqual(result.stderr.match(/NODE_CTYPES_SET_POINTER_TYPE/g)?.length, 1);
  });
});
