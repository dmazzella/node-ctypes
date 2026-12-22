/**
 * Original common/test_callbacks.js convenience callback entry points,
 * numeric-pointer extensions, disposal, warnings and thread-safe scheduling.
 * CFUNCTYPE/qsort contracts are mirrored in cpython_parity/calls/test_callbacks.
 */

import assert, { strictEqual, throws } from "node:assert";
import { spawnSync } from "node:child_process";
import os from "node:os";
import { describe, it, before, after } from "node:test";
import v8 from "node:v8";
import vm from "node:vm";
import * as ctypes from "node-ctypes";
import { FIXTURE } from "../cpython_parity/_support.js";
import { keptObject } from "../../lib/memory/ownership.js";

v8.setFlagsFromString("--expose-gc");
const gc = vm.runInNewContext("gc");
const platform = os.platform();

it("aggregate callback results retain the pointees actually returned, including through raw native callbacks", async () => {
  class Holder extends ctypes.Structure {
    static _fields_ = [["text", ctypes.c_wchar_p]];
  }
  const raw = new ctypes.StructType().addField("text", ctypes.CType.WSTRING);
  const word = ctypes.struct({ bits: ctypes.c_uint64 });
  const library = new ctypes.Library(FIXTURE);
  const live = [];
  const refs = [];
  try {
    for (const make of [(fn) => ctypes.callback(fn, raw, []), (fn) => new ctypes.Callback(fn, raw, []), (fn) => new ctypes.ThreadSafeCallback(fn, raw, []), (fn) => library.callback(raw, [], fn)]) {
      const holder = new Holder();
      const cb = make(() => {
        holder.text = "owned ".repeat(8192);
        const bytes = holder._buffer;
        refs.push(new WeakRef(keptObject(bytes, 0).buffer));
        return bytes;
      });
      live.push(cb);
      const call = ctypes.CFUNCTYPE(word)(cb.pointer);
      for (let i = 0; i < 2; ++i) {
        const result = call().bits;
        assert.equal(cb.getLastError(), null);
        assert.notEqual(result, 0n);
        assert.equal(result, holder._buffer.readBigUInt64LE());
      }
      holder.text = null;
    }
    // Native builders can acquire the pointee themselves, including through
    // nested array initialization and a subsequent by-value field assignment.
    const row = new ctypes.StructType().addField("p", new ctypes.ArrayType(ctypes.CType.POINTER, 1));
    const outer = new ctypes.StructType().addField("row", row);
    const stored = outer.create();
    const rawCallback = new ctypes.Callback(() => stored, outer, []);
    live.push(rawCallback);
    const call = ctypes.CFUNCTYPE(word)(rawCallback.pointer);
    for (let i = 0; i < 2; ++i) {
      const owner = Buffer.allocUnsafeSlow(65536);
      refs.push(new WeakRef(owner.buffer));
      stored.row = row.create({ p: [owner] })._buffer;
      assert.equal(call().bits, ctypes.addressof(owner));
    }
    stored.row = row.create({ p: [null] })._buffer;
  } finally {
    for (const cb of live) cb.release();
    library.close();
  }
  const control = new WeakRef(new ArrayBuffer(65536));
  for (let i = 0; i < 4; ++i) {
    await new Promise((resolve) => setImmediate(resolve));
    await gc({ type: "major", execution: "async" });
  }
  assert.equal(control.deref(), undefined);
  assert.ok(refs.every((ref) => ref.deref() !== undefined));
});

describe("Callbacks", function () {
  let libc;

  before(function () {
    if (process.platform === "win32") {
      libc = new ctypes.CDLL("msvcrt.dll");
    } else {
      const LIBC = platform === "darwin" ? "libc.dylib" : "libc.so.6";
      libc = new ctypes.CDLL(LIBC);
    }
  });

  after(function () {
    if (libc) libc.close();
  });

  describe("Callback with qsort", function () {
    it("should sort array using callback", function () {
      // Python: arr = (c_int32 * 5)(5, 2, 8, 1, 9)
      const arr = ctypes.array(ctypes.c_int32, 5).create([5, 2, 8, 1, 9]);

      // Python: CMPFUNC = CFUNCTYPE(c_int, POINTER(c_int), POINTER(c_int))
      const compare = libc.callback(
        (a, b) => {
          const aVal = ctypes.readValue(a, ctypes.c_int32);
          const bVal = ctypes.readValue(b, ctypes.c_int32);
          return aVal - bVal;
        },
        ctypes.c_int32,
        [ctypes.c_void_p, ctypes.c_void_p],
      );

      // Python: libc.qsort(arr, len(arr), sizeof(c_int), compare)
      let qsort = libc.func("qsort", ctypes.c_void, [ctypes.c_void_p, ctypes.c_size_t, ctypes.c_size_t, ctypes.c_void_p]);
      if (!qsort || qsort.pointer === 0n) {
        qsort = libc.func("_qsort", ctypes.c_void, [ctypes.c_void_p, ctypes.c_size_t, ctypes.c_size_t, ctypes.c_void_p]);
      }

      try {
        qsort(ctypes.byref(arr), 5, ctypes.sizeof(ctypes.c_int32), compare);

        // Python: [arr[i] for i in range(5)]
        const sorted = [];
        for (let i = 0; i < 5; i++) {
          sorted.push(arr[i]);
        }

        assert.deepStrictEqual(sorted, [1, 2, 5, 8, 9]);
      } finally {
        compare.release();
      }
    });

    it("should sort array in reverse order", function () {
      // Python: arr = (c_int32 * 4)(3, 1, 4, 2)
      const arr = ctypes.array(ctypes.c_int32, 4).create([3, 1, 4, 2]);

      const compareReverse = libc.callback(
        (a, b) => {
          const aVal = ctypes.readValue(a, ctypes.c_int32);
          const bVal = ctypes.readValue(b, ctypes.c_int32);
          return bVal - aVal; // Reverse order
        },
        ctypes.c_int32,
        [ctypes.c_void_p, ctypes.c_void_p],
      );

      const qsort = libc.func("qsort", ctypes.c_void, [ctypes.c_void_p, ctypes.c_size_t, ctypes.c_size_t, ctypes.c_void_p]);
      qsort(ctypes.byref(arr), 4, ctypes.sizeof(ctypes.c_int32), compareReverse.pointer);

      // Python: [arr[i] for i in range(4)]
      const sorted = [];
      for (let i = 0; i < 4; i++) {
        sorted.push(arr[i]);
      }

      assert.deepStrictEqual(sorted, [4, 3, 2, 1]);
    });

    it("should handle callback with different types", function () {
      // Python: arr = (c_float * 3)(3.14, 1.41, 2.71)
      const arr = ctypes.array(ctypes.c_float, 3).create([3.14, 1.41, 2.71]);

      const compareFloat = libc.callback(
        (a, b) => {
          const aVal = ctypes.readValue(a, ctypes.c_float);
          const bVal = ctypes.readValue(b, ctypes.c_float);
          if (aVal < bVal) return -1;
          if (aVal > bVal) return 1;
          return 0;
        },
        ctypes.c_int32,
        [ctypes.c_void_p, ctypes.c_void_p],
      );

      const qsort = libc.func("qsort", ctypes.c_void, [ctypes.c_void_p, ctypes.c_size_t, ctypes.c_size_t, ctypes.c_void_p]);
      qsort(ctypes.byref(arr), 3, ctypes.sizeof(ctypes.c_float), compareFloat.pointer);

      // Python: [arr[i] for i in range(3)] → [1.41, 2.71, 3.14]
      assert(Math.abs(arr[0] - 1.41) < 0.001);
      assert(Math.abs(arr[1] - 2.71) < 0.001);
      assert(Math.abs(arr[2] - 3.14) < 0.001);
    });
  });

  describe("Regression: Buffer → c_size_t / c_ssize_t argtype", function () {
    // Regression for a bug where FFIFunction::Call's MarshalPrimitive fast path
    // for CTYPES_SIZE_T / CTYPES_SSIZE_T handled only BigInt/Number, leaving the
    // arg slot uninitialized when a Buffer was passed (e.g. SendMessageW's LPARAM).
    // That leaked stack garbage into the 8-byte slot and crashed Win32 APIs.
    it("c_size_t argtype should accept Buffer (treat as pointer address)", function () {
      const echo = ctypes.CFUNCTYPE(ctypes.c_size_t, ctypes.c_size_t)((x) => x);
      const call = ctypes.CFUNCTYPE(ctypes.c_size_t, ctypes.c_size_t)(echo.pointer);

      const buf = Buffer.alloc(16);
      const r1 = call(buf);
      const r2 = call(buf);

      assert.strictEqual(typeof r1, "bigint");
      assert.notStrictEqual(r1, 0n, "Buffer address must be non-zero");
      assert.strictEqual(r1, r2, "Same Buffer must yield same address on repeated calls");

      echo.release();
    });

    it("c_ssize_t argtype should accept Buffer", function () {
      const echo = ctypes.CFUNCTYPE(ctypes.c_ssize_t, ctypes.c_ssize_t)((x) => x);
      const call = ctypes.CFUNCTYPE(ctypes.c_ssize_t, ctypes.c_ssize_t)(echo.pointer);

      const buf = Buffer.alloc(16);
      const r1 = call(buf);
      const r2 = call(buf);

      assert.strictEqual(typeof r1, "bigint");
      assert.notStrictEqual(r1, 0n);
      assert.strictEqual(r1, r2);

      echo.release();
    });

    it("c_size_t rejects null while explicit zero remains valid", function () {
      const echo = ctypes.CFUNCTYPE(ctypes.c_size_t, ctypes.c_size_t)((x) => x);
      const call = ctypes.CFUNCTYPE(ctypes.c_size_t, ctypes.c_size_t)(echo.pointer);

      assert.throws(() => call(null), ctypes.ArgumentError);
      assert.strictEqual(call(0), 0n);
      assert.strictEqual(call(new ctypes.c_size_t(0)), 0n);

      echo.release();
    });
  });

  describe("Callback Properties", function () {
    it("should have pointer property", function () {
      const callback = libc.callback(() => 42, ctypes.c_int32, []);

      assert(typeof callback.pointer === "bigint");
      assert(callback.pointer > 0n);
    });

    it("should have release method", function () {
      const callback = libc.callback(() => 42, ctypes.c_int32, []);

      assert(typeof callback.release === "function");

      // Should not throw
      callback.release();
    });
  });

  describe("callable CFUNCTYPE runtime interfaces", function () {
    it("preserves pointer, native owner, hook identity and idempotent disposal", async function () {
      const callback = ctypes.CFUNCTYPE(ctypes.c_int32, ctypes.c_int32)((value) => value * 2);
      try {
        assert.strictEqual(typeof callback, "function");
        assert.strictEqual(callback.pointer, callback._callback.pointer);
        assert.strictEqual(callback.pointer, callback.address);
        assert.strictEqual(callback._as_parameter_, callback.pointer);
        assert.strictEqual(callback._objects, callback._ffi._objects);
        assert.deepStrictEqual(Object.keys(callback), ["pointer", "release", "_callback"]);
        const input = new ctypes.c_int32(7);
        callback.errcheck = (result, invoked, args) => {
          assert.strictEqual(invoked, callback);
          assert.strictEqual(args[0], input);
          return result + 1;
        };
        assert.strictEqual(callback(input), 15);
        callback.errcheck = null;
        assert.strictEqual(callback(7), 14);
        callback[Symbol.dispose]();
        assert.throws(() => callback(7), /released/);
        await assert.rejects(callback.callAsync(7), /released/);
        assert.throws(() => ctypes.cast(callback, ctypes.c_void_p), /released/);
      } finally {
        callback.release();
      }
    });

    it("refuses release while its callable native trampoline is active", function () {
      let callback;
      let releaseError;
      callback = ctypes.CFUNCTYPE(
        ctypes.c_int32,
        ctypes.c_int32,
      )((value) => {
        try {
          callback.release();
        } catch (error) {
          releaseError = error;
        }
        return value + 1;
      });
      try {
        assert.strictEqual(callback(7), 8);
        assert.match(releaseError?.message ?? "", /calls to it are in progress/);
      } finally {
        callback.release();
      }
    });
  });

  describe("Symbol.dispose (explicit resource management)", function () {
    // Use the top-level wrapper `ctypes.callback()` which exposes a plain
    // object with writable properties — suitable for `using`.
    function makeCb() {
      return ctypes.callback(() => 42, ctypes.c_int32, []);
    }
    function openLibc() {
      if (process.platform === "win32") return new ctypes.CDLL("msvcrt.dll");
      return new ctypes.CDLL(platform === "darwin" ? "libc.dylib" : "libc.so.6");
    }

    it("callback wrapper implements Symbol.dispose", function () {
      const cb = makeCb();
      assert.strictEqual(typeof cb[Symbol.dispose], "function");
      cb[Symbol.dispose](); // idempotent with release()
    });

    it("CDLL implements Symbol.dispose", function () {
      const lib = openLibc();
      assert.strictEqual(typeof lib[Symbol.dispose], "function");
      lib[Symbol.dispose]();
      assert.doesNotThrow(() => lib.close()); // idempotent
    });

    it("`using` releases callback at block exit", function () {
      let released = false;
      {
        const cb = makeCb();
        const orig = cb.release.bind(cb);
        cb.release = () => {
          released = true;
          orig();
        };
        cb[Symbol.dispose] = () => cb.release();
        using _guard = cb;
        assert.strictEqual(released, false);
      }
      assert.strictEqual(released, true, "release should have run on scope exit");
    });

    it("`using` on CDLL closes library at block exit", function () {
      let lib;
      {
        using tmp = openLibc();
        lib = tmp;
      }
      assert.doesNotThrow(() => lib.close());
    });

    it("dispose runs on thrown exception", function () {
      let released = false;
      assert.throws(() => {
        const cb = makeCb();
        const orig = cb.release.bind(cb);
        cb.release = () => {
          released = true;
          orig();
        };
        cb[Symbol.dispose] = () => cb.release();
        using _guard = cb;
        throw new Error("boom");
      }, /boom/);
      assert.strictEqual(released, true, "release runs even when the block throws");
    });
  });

  describe("Exceptions thrown by callbacks", function () {
    it("emit a process warning when no error handler is set", async function () {
      const arr = ctypes.array(ctypes.c_int32, 2).create([2, 1]);
      const compare = libc.callback(
        () => {
          throw new Error("compare exploded");
        },
        ctypes.c_int32,
        [ctypes.c_void_p, ctypes.c_void_p],
      );
      const qsort = libc.func("qsort", ctypes.c_void, [ctypes.c_void_p, ctypes.c_size_t, ctypes.c_size_t, ctypes.c_void_p]);

      const warning = new Promise((resolve) => process.once("warning", resolve));
      qsort(ctypes.byref(arr), 2, ctypes.sizeof(ctypes.c_int32), compare.pointer);
      const w = await warning;
      compare.release();

      assert.strictEqual(w.name, "CallbackError");
      assert.match(w.message, /compare exploded/);
    });
  });

  describe("Owned callback argument snapshots", function () {
    it("keeps C bytes intact if a class constructor detaches an earlier pool and reenters", async function () {
      using fixture = new ctypes.CDLL(FIXTURE);
      const invoke = fixture.func("fixture_point_callback", ctypes.c_int32, [ctypes.c_void_p, ctypes.c_int32, ctypes.c_int32]);
      let pool;
      using capture = ctypes.callback(
        (value) => {
          pool = value._buffer.buffer;
          return 0;
        },
        ctypes.c_int32,
        [ctypes.struct({ x: ctypes.c_int32, y: ctypes.c_int32 })],
      );
      for (const create of [ctypes.callback, ctypes.threadSafeCallback]) {
        let nested;
        class Point extends ctypes.Structure {
          static _fields_ = [
            ["x", ctypes.c_int32],
            ["y", ctypes.c_int32],
          ];
          constructor() {
            super();
            if (pool !== undefined) {
              pool.transfer();
              pool = undefined;
              nested = invoke(cb.pointer, 10, 20);
            }
            this.x = 90;
          }
        }
        using cb = create((p) => p.x + p.y, ctypes.c_int32, [Point]);
        invoke(capture.pointer, 1, 2);
        const outer = create === ctypes.callback ? invoke(cb.pointer, 3, 4) : await invoke.callAsync(cb.pointer, 3, 4);
        assert.equal(nested, 30);
        assert.equal(outer, 7);
      }
    });

    it("retains independent snapshots across pool rotation, reentry and release", async function () {
      using fixture = new ctypes.CDLL(FIXTURE);
      const Point = ctypes.struct({ x: ctypes.c_int32, y: ctypes.c_int32 });
      const invoke = fixture.func("fixture_point_callback", ctypes.c_int32, [ctypes.c_void_p, ctypes.c_int32, ctypes.c_int32]);
      for (const create of [ctypes.callback, ctypes.threadSafeCallback]) {
        const saved = [];
        let callback;
        let nested = false;
        callback = create(
          (value) => {
            saved.push(value);
            assert.ok(Buffer.isBuffer(value._buffer));
            strictEqual(value._buffer.length, 8);
            const result = value.x + value.y;
            if (!nested && value.x === -1) {
              nested = true;
              strictEqual(invoke(callback.pointer, 3, 7), 10);
              nested = false;
              strictEqual(value.x, -1);
            }
            return result;
          },
          ctypes.c_int32,
          [Point],
        );
        try {
          for (let i = 0; i < 1100; i++) strictEqual(invoke(callback.pointer, i, 7), i + 7);
          if (create === ctypes.threadSafeCallback) strictEqual(await invoke.callAsync(callback.pointer, 1100, 7), 1107);
          strictEqual(invoke(callback.pointer, -1, 7), 6);
        } finally {
          callback.release();
        }
        for (let i = 0; i < 1100; i++) {
          strictEqual(saved[i].x, i);
          strictEqual(saved[i].y, 7);
        }
        saved[0].x = 99;
        strictEqual(saved[1].x, 1);
        assert.notStrictEqual(saved[0]._buffer, saved[1]._buffer);
      }
    });

    it("isolates snapshots from call temporaries and survives a detached pool", function () {
      using fixture = new ctypes.CDLL(FIXTURE);
      const Point = ctypes.struct({ x: ctypes.c_int32, y: ctypes.c_int32 });
      const sum = fixture.func("fixture_point_sum", ctypes.c_int32, [Point]);
      const invoke = fixture.func("fixture_point_callback", ctypes.c_int32, [ctypes.c_void_p, ctypes.c_int32, ctypes.c_int32]);
      for (const create of [ctypes.callback, ctypes.threadSafeCallback]) {
        let saved;
        const callback = create(
          (value) => {
            saved = value;
            return value.x + value.y;
          },
          ctypes.c_int32,
          [Point],
        );
        try {
          // A call temporary (struct from an object) does not end up in the snapshot pool.
          strictEqual(sum({ x: 0x5a5a5a5a, y: 1 }), 0x5a5a5a5b);
          strictEqual(invoke(callback.pointer, 2, 3), 5);
          const pool = new Int32Array(saved._buffer.buffer);
          assert.ok(!pool.includes(0x5a5a5a5a));

          // User code can detach the pool of a snapshot it already received.
          saved._buffer.buffer.transfer();
          for (let i = 0; i < 3; i++) {
            strictEqual(invoke(callback.pointer, i, 10), i + 10);
            strictEqual(saved.x, i);
            strictEqual(sum({ x: i, y: 20 }), i + 20);
          }
        } finally {
          callback.release();
        }
      }
    });

    for (const [name, create] of [
      ["ordinary", ctypes.callback],
      ["thread-safe", ctypes.threadSafeCallback],
    ]) {
      it(`preserves fresh retained array views and direct invocation in ${name} callbacks`, async function () {
        using fixture = new ctypes.CDLL(FIXTURE);
        const Bytes = ctypes.struct({ values: ctypes.array(ctypes.c_uint8, 33) });
        const saved = [];
        const handler = function (value) {
          strictEqual(this, undefined);
          strictEqual(arguments.length, 1);
          const first = value.values;
          const second = value.values;
          assert.strictEqual(first, second);
          strictEqual(first.length, 33);
          strictEqual(first[0], 1);
          strictEqual(second[32], 33);
          first[0] = 90;
          strictEqual(second[0], 90);
          saved.push([value, first, second]);
          return BigInt(second[0] + second[32]);
        };
        const unexpected = () => {
          throw new Error("callback call/apply properties must not be consulted");
        };
        Object.defineProperties(handler, { call: { get: unexpected }, apply: { get: unexpected } });
        using callback = create(handler, ctypes.c_int64, [Bytes]);
        const invoke = fixture.func("fixture_bytes_33_callback", ctypes.c_int64, [ctypes.c_void_p]);
        strictEqual(invoke(callback.pointer), 123n);
        if (create === ctypes.threadSafeCallback) strictEqual(await invoke.callAsync(callback.pointer), 123n);
        callback.release();
        const [value, first, second] = saved[0];
        const third = value.values;
        assert.strictEqual(first, third);
        second[32] = 5;
        strictEqual(third[32], 5);
        first[0] = 13;
        strictEqual(second[0], 13);
        strictEqual(value.values[0], 13);
        if (saved.length > 1) strictEqual(saved[1][1][0], 90);
      });
    }

    it("reads HFA array fields consistently across repeated callback invocations with sealed get", function () {
      using fixture = new ctypes.CDLL(FIXTURE);
      const invoke = fixture.func("fixture_hfa_f64_4_callback", ctypes.c_double, [ctypes.c_void_p]);
      for (const create of [ctypes.callback, ctypes.threadSafeCallback]) {
        const HFA = ctypes.struct({ values: ctypes.array(ctypes.c_double, 4) });
        assert.throws(() => {
          HFA.get = () => {};
        }, TypeError);
        using callback = create((value) => value.values[0] + value.values[3], ctypes.c_double, [HFA]);
        strictEqual(invoke(callback), 3.75);
        strictEqual(invoke(callback), 3.75);
      }
    });

    it("uses captured allocation intrinsics without consulting later Buffer/ArrayBuffer patches", function () {
      using fixture = new ctypes.CDLL(FIXTURE);
      const Point = ctypes.struct({ x: ctypes.c_int32, y: ctypes.c_int32 });
      using callback = ctypes.callback((value) => value.x + value.y, ctypes.c_int32, [Point]);
      const pointer = callback.pointer;
      const invoke = fixture.func("fixture_point_callback", ctypes.c_int32, [ctypes.c_void_p, ctypes.c_int32, ctypes.c_int32]);
      const from = Buffer.from;
      const alloc = Buffer.alloc;
      const arrayBuffer = globalThis.ArrayBuffer;
      const patched = () => {
        throw new Error("patched buffer allocation must not run");
      };
      try {
        Buffer.from = patched;
        Buffer.alloc = patched;
        globalThis.ArrayBuffer = patched;
        for (let i = 0; i < 1100; i++) strictEqual(invoke(pointer, i, 7), i + 7);
      } finally {
        Buffer.from = from;
        Buffer.alloc = alloc;
        globalThis.ArrayBuffer = arrayBuffer;
      }
    });

    it("validates internal allocator metadata and rejects invalid snapshots without invoking the handler", async function () {
      using fixture = new ctypes.CDLL(FIXTURE);
      const Point = new ctypes.StructType();
      Point.addField("x", ctypes.CType.INT32);
      Point.addField("y", ctypes.CType.INT32);
      const invoke = fixture.func("fixture_point_callback", ctypes.c_int32, [ctypes.c_void_p, ctypes.c_int32, ctypes.c_int32]);
      for (const Constructor of [ctypes.Callback, ctypes.ThreadSafeCallback]) {
        throws(() => new Constructor(() => 0, ctypes.CType.INT32, [Point], "default", [false], undefined, 7), /allocator must be a function/);
        for (const [allocator, message] of [
          [() => ({}), /must return a Buffer/],
          [() => Buffer.alloc(7), /wrong size/],
          [
            () => {
              throw new Error("snapshot allocation failed");
            },
            /snapshot allocation failed/,
          ],
        ]) {
          let calls = 0;
          const callback = new Constructor(
            () => {
              calls++;
              return 10;
            },
            ctypes.CType.INT32,
            [Point],
            "default",
            [false],
            undefined,
            allocator,
          );
          try {
            strictEqual(Constructor === ctypes.ThreadSafeCallback ? await invoke.callAsync(callback.pointer, 3, 7) : invoke(callback.pointer, 3, 7), 0);
            strictEqual(calls, 0);
            assert.match(callback.getLastError(), message);
          } finally {
            callback.release();
          }
        }
      }
    });

    it("keeps over-aligned aggregate snapshots on the native allocator", function () {
      using fixture = new ctypes.CDLL(FIXTURE);
      const Aligned = new ctypes.StructType({ alignment: 16 });
      Aligned.addField("a", ctypes.CType.UINT8);
      Aligned.addField("b", ctypes.CType.UINT32);
      const invoke = fixture.func("fixture_aligned_callback", ctypes.c_uint32, [ctypes.c_void_p, ctypes.c_uint8, ctypes.c_uint32]);
      const callback = new ctypes.Callback(
        (value) => {
          assert.ok(Buffer.isBuffer(value));
          strictEqual(ctypes.addressof(value) % 16n, 0n);
          return value[0] * 1000 + value.readUInt32LE(4);
        },
        ctypes.CType.UINT32,
        [Aligned],
        "default",
        [false],
        undefined,
        () => {
          throw new Error("8-byte pool must not serve over-aligned snapshots");
        },
      );
      try {
        strictEqual(invoke(callback.pointer, 3, 7), 3007);
        strictEqual(callback.getLastError(), null);
      } finally {
        callback.release();
      }
    });

    it("prototype-backed callback views recover from detached snapshot pools and validate array writes", function () {
      using fixture = new ctypes.CDLL(FIXTURE);
      const Bytes = ctypes.struct({ values: ctypes.array(ctypes.c_uint8, 33) });
      const invoke = fixture.func("fixture_bytes_33_callback", ctypes.c_int64, [ctypes.c_void_p]);
      let calls = 0;
      const cb = ctypes.callback(
        (value) => {
          calls++;
          strictEqual(value.values[0], 1);
          strictEqual(value.values[32], 33);
          assert.throws(() => {
            value.values[0] = 1.5;
          }, /'float' object cannot be interpreted as an integer/);
          assert.throws(() => {
            value.values[0] = new ctypes.c_double(2);
          }, /incompatible types, c_double instance instead of/);
          value.values[0] = 42;
          assert.ok(Buffer.isBuffer(value._buffer));
          strictEqual(value._buffer[0], 42);
          if (calls === 1 && typeof value._buffer.buffer.transfer === "function") {
            value._buffer.buffer.transfer();
          }
          return 34n;
        },
        ctypes.c_int64,
        [Bytes],
      );
      try {
        strictEqual(invoke(cb), 34n);
        strictEqual(invoke(cb), 34n);
        strictEqual(cb._callback.getLastError(), null);
      } finally {
        cb.release();
      }
    });

    it("prototype-backed callback views handle non-zero array offsets, reserved props, all scalar widths, pool rotation and >2KB fallback", function () {
      using fixture = new ctypes.CDLL(FIXTURE);

      // 1. Array field at non-zero offset (fullSpan === false) + FastArrayView methods
      const TaggedBytes = ctypes.struct({ tag: ctypes.c_int32, values: ctypes.array(ctypes.c_uint8, 4) });
      const invokePoint = fixture.func("fixture_point_callback", ctypes.c_int32, [ctypes.c_void_p, ctypes.c_int32, ctypes.c_int32]);
      const offsetCb = ctypes.callback(
        (value) => {
          strictEqual(value.tag, 7);
          const v1 = value.values;
          const v2 = value.values;
          assert.strictEqual(v1, v2);
          strictEqual(v1.length, 4);
          strictEqual(v1.byteLength, 4);
          assert.deepStrictEqual([...v1], [0x11, 0x22, 0x33, 0x44]);
          assert.deepStrictEqual(v1.slice(1, 3), [0x22, 0x33]);
          assert.deepStrictEqual(
            v1.map((x) => x + 1),
            [0x12, 0x23, 0x34, 0x45],
          );
          strictEqual(v1.toString(), "[17, 34, 51, 68]");
          assert.deepStrictEqual(v1.toJSON(), [0x11, 0x22, 0x33, 0x44]);
          throws(() => {
            v1.length = 99;
          });
          v1[2] = 0x99;
          strictEqual(v2[2], 0x99);
          strictEqual(value._buffer[6], 0x99);
          return value.tag + v2[2];
        },
        ctypes.c_int32,
        [TaggedBytes],
      );
      try {
        strictEqual(invokePoint(offsetCb, 7, 0x44332211), 7 + 0x99);
        strictEqual(offsetCb._callback.getLastError(), null);
      } finally {
        offsetCb.release();
      }

      // 2. Reserved metadata properties (length, toObject) are not shadowed by fields
      const Reserved = ctypes.struct({ length: ctypes.c_int32, toObject: ctypes.c_int32 });
      const reservedCb = ctypes.callback(
        (value) => {
          strictEqual(value.length, 8);
          strictEqual(typeof value.toObject, "function");
          assert.deepStrictEqual(value.toObject(), { length: 11, toObject: 22 });
          return 1;
        },
        ctypes.c_int32,
        [Reserved],
      );
      try {
        strictEqual(invokePoint(reservedCb, 11, 22), 1);
      } finally {
        reservedCb.release();
      }

      // 3. Array field access on functional struct callback view with sealed def.get
      const CustomGet = ctypes.struct({ values: ctypes.array(ctypes.c_uint8, 33) });
      strictEqual(Object.getOwnPropertyDescriptor(CustomGet, "get").writable, false);
      const invoke33 = fixture.func("fixture_bytes_33_callback", ctypes.c_int64, [ctypes.c_void_p]);
      const customCb = ctypes.callback((value) => BigInt(value.values[0] + value.values[32]), ctypes.c_int64, [CustomGet]);
      try {
        strictEqual(invoke33(customCb), 34n);
      } finally {
        customCb.release();
      }

      // 4. All scalar widths in directBytesReader (i8, u8, i16, u16, i32, u32, i64, u64, f32, f64, bool)
      const MixedScalarsA = ctypes.struct(
        {
          i8: ctypes.c_int8,
          u8: ctypes.c_uint8,
          i16: ctypes.c_int16,
          u16: ctypes.c_uint16,
          i32: ctypes.c_int32,
          u32: ctypes.c_uint32,
          i64: ctypes.c_int64,
          f64: ctypes.c_double,
          b: ctypes.c_bool,
          pad: ctypes.c_uint16,
        },
        { packed: true },
      );
      strictEqual(MixedScalarsA.size, 33);
      const scalarCbA = ctypes.callback(
        (value) => {
          const buf = value._buffer;
          strictEqual(value.i8, buf.readInt8(0));
          strictEqual(value.u8, buf.readUInt8(1));
          strictEqual(value.i16, buf.readInt16LE(2));
          strictEqual(value.u16, buf.readUInt16LE(4));
          strictEqual(value.i32, buf.readInt32LE(6));
          strictEqual(value.u32, buf.readUInt32LE(10));
          strictEqual(value.i64, buf.readBigInt64LE(14));
          strictEqual(value.f64, buf.readDoubleLE(22));
          strictEqual(value.b, buf[30] !== 0);
          return 1n;
        },
        ctypes.c_int64,
        [MixedScalarsA],
      );
      const MixedScalarsB = ctypes.struct(
        {
          u64: ctypes.c_uint64,
          f32: ctypes.c_float,
          tail: ctypes.array(ctypes.c_uint8, 21),
        },
        { packed: true },
      );
      strictEqual(MixedScalarsB.size, 33);
      const scalarCbB = ctypes.callback(
        (value) => {
          const buf = value._buffer;
          strictEqual(value.u64, buf.readBigUInt64LE(0));
          strictEqual(value.f32, buf.readFloatLE(8));
          strictEqual(value.tail[0], buf[12]);
          strictEqual(value.tail[20], buf[32]);
          return 2n;
        },
        ctypes.c_int64,
        [MixedScalarsB],
      );
      try {
        strictEqual(invoke33(scalarCbA), 1n);
        strictEqual(scalarCbA._callback.getLastError(), null);
        strictEqual(invoke33(scalarCbB), 2n);
        strictEqual(scalarCbB._callback.getLastError(), null);
      } finally {
        scalarCbA.release();
        scalarCbB.release();
      }

      // 5. Native snapshot pool rotation (>8192B across 300 calls) + >2048B fallback (4097B) + 3-arg struct adapter
      const Bytes33 = ctypes.struct({ values: ctypes.array(ctypes.c_uint8, 33) });
      const retained = [];
      const rotateCb = ctypes.callback(
        (value) => {
          value.values[0] = (retained.length + 1) & 0xff;
          retained.push(value);
          return BigInt(value.values[0]);
        },
        ctypes.c_int64,
        [Bytes33],
      );
      try {
        for (let i = 0; i < 300; i++) {
          strictEqual(invoke33(rotateCb), BigInt((i + 1) & 0xff));
        }
        for (let i = 0; i < 300; i++) {
          strictEqual(retained[i].values[0], (i + 1) & 0xff);
          strictEqual(retained[i].values[32], 33);
        }
      } finally {
        rotateCb.release();
      }

      const Bytes4097 = ctypes.struct({ values: ctypes.array(ctypes.c_uint8, 4097) });
      const invoke4097 = fixture.func("fixture_bytes_4097_callback", ctypes.c_int64, [ctypes.c_void_p]);
      const bigCb = ctypes.callback(
        (value) => {
          assert.ok(Buffer.isBuffer(value._buffer));
          strictEqual(value._buffer.length, 4097);
          return BigInt(value.values[0] + value.values[4096]);
        },
        ctypes.c_int64,
        [Bytes4097],
      );
      try {
        strictEqual(invoke4097(bigCb), BigInt((1 & 0xff) + (4097 & 0xff)));
        strictEqual(bigCb._callback.getLastError(), null);
      } finally {
        bigCb.release();
      }

      const invokeAlias = fixture.func("fixture_callback_large_alias", ctypes.c_int32, [ctypes.c_void_p, ctypes.c_uint8]);
      const aliasCb = ctypes.callback(
        (first, second, rawPtr) => {
          assert.notStrictEqual(first, second);
          first.values[0] = 99;
          strictEqual(second.values[0], 10);
          assert.ok(rawPtr !== null && rawPtr !== 0n);
          return first.values[0] + second.values[0] + second.values[32];
        },
        ctypes.c_int32,
        [Bytes33, Bytes33, ctypes.c_void_p],
      );
      try {
        strictEqual(invokeAlias(aliasCb, 10), 99 + 10 + 42);
        strictEqual(aliasCb._callback.getLastError(), null);
      } finally {
        aliasCb.release();
      }
    });

    it("simple_args fast path handles NULL pointers, >2048 scopeless budget, int32/uint32 return edges, and non-Error throws", function () {
      using fixture = new ctypes.CDLL(FIXTURE);

      // 1. Exceed ScopelessCallbacks::kBudget (2048) inside a single C loop (2200 invocations) + nested reentry
      const invokeLoop = fixture.func("fixture_callback_loop", ctypes.c_int64, [ctypes.c_void_p, ctypes.c_int32]);
      const innerCb = ctypes.callback((x) => x * 2, ctypes.c_int32, [ctypes.c_int32]);
      const outerCb = ctypes.callback((x) => (x === 2050 ? Number(invokeLoop(innerCb, 5)) : x + 1), ctypes.c_int32, [ctypes.c_int32]);
      try {
        // fixture_callback_loop iterates 0..n-1: sum_{i=0..2199}(i+1) - 2051 + sum_{j=0..4}(2*j)
        const expected = (2200n * 2201n) / 2n - 2051n + 20n;
        strictEqual(invokeLoop(outerCb, 2200), expected);
        strictEqual(outerCb._callback.getLastError(), null);
      } finally {
        outerCb.release();
        innerCb.release();
      }

      // 2. SimpleCallbackArgToJS maps NULL c_void_p to null (not 0n)
      const seenPtrs = [];
      const ptrCb = ctypes.callback(
        (p) => {
          seenPtrs.push(p);
          return p === null ? 1 : 2;
        },
        ctypes.c_int32,
        [ctypes.c_void_p],
      );
      try {
        const callPtrCb = ctypes.CFUNCTYPE(ctypes.c_int32, ctypes.c_void_p)(ptrCb.pointer);
        strictEqual(callPtrCb(null), 1);
        strictEqual(callPtrCb(0n), 1);
        strictEqual(callPtrCb(0x1234n), 2);
        assert.deepStrictEqual(seenPtrs, [null, null, 0x1234n]);
      } finally {
        ptrCb.release();
      }

      // 3. StoreNumberResult fast-path edge values for c_int32 and c_uint32
      const errors = [];
      const i32ReturnValues = [1.5, Number.NaN, Number.POSITIVE_INFINITY, -0.0, -2147483648, 2147483648];
      let idx = 0;
      const i32Cb = ctypes.callback(() => i32ReturnValues[idx++], ctypes.c_int32, []);
      i32Cb._callback.setErrorHandler((msg) => errors.push(msg));
      const u32ReturnValues = [1.5, -1, 0, 0xffffffff];
      let uIdx = 0;
      const u32Cb = ctypes.callback(() => u32ReturnValues[uIdx++], ctypes.c_uint32, []);
      u32Cb._callback.setErrorHandler((msg) => errors.push(msg));
      try {
        const callI32 = ctypes.CFUNCTYPE(ctypes.c_int32)(i32Cb.pointer);
        const callU32 = ctypes.CFUNCTYPE(ctypes.c_uint32)(u32Cb.pointer);
        strictEqual(callI32(), 0); // 1.5 rejected -> zeroed
        strictEqual(callI32(), 0); // NaN rejected -> zeroed
        strictEqual(callI32(), 0); // Infinity rejected -> zeroed
        strictEqual(callI32(), 0); // -0.0 -> 0
        strictEqual(callI32(), -2147483648); // INT32_MIN
        strictEqual(callI32(), -2147483648); // 2^31 wraps mod 2^32
        strictEqual(callU32(), 0); // 1.5 rejected -> zeroed
        strictEqual(callU32(), 0xffffffff); // -1 wraps to UINT32_MAX (CPython parity)
        strictEqual(callU32(), 0);
        strictEqual(callU32(), 0xffffffff);
      } finally {
        i32Cb.release();
        u32Cb.release();
      }

      // 4. HandleCallbackCallFailure with non-Error throws (string, number) + error handler
      const nonErrRecorded = [];
      let throwKind = 0;
      const throwCb = ctypes.callback(
        () => {
          if (throwKind === 0) throw "plain string failure";
          throw 42;
        },
        ctypes.c_int32,
        [],
      );
      throwCb._callback.setErrorHandler((msg) => nonErrRecorded.push(msg));
      try {
        const callThrow = ctypes.CFUNCTYPE(ctypes.c_int32)(throwCb.pointer);
        strictEqual(callThrow(), 0);
        throwKind = 1;
        strictEqual(callThrow(), 0);
        strictEqual(nonErrRecorded.length, 2);
        assert.ok(nonErrRecorded[0].length > 0);
        assert.ok(nonErrRecorded[1].length > 0);
      } finally {
        throwCb.release();
      }
    });
  });

  describe("threadSafeCallback ref() / unref()", function () {
    // A child process: does a thread-safe callback keep the event loop alive?
    const runChild = (code, timeout) => spawnSync(process.execPath, ["--input-type=module", "-e", `import { threadSafeCallback, c_int } from "node-ctypes";\n${code}`], { cwd: import.meta.dirname, timeout, encoding: "utf8" });

    it("return the wrapper and throw after release()", function () {
      const cb = ctypes.threadSafeCallback(() => 0, ctypes.c_int, []);
      strictEqual(cb.unref(), cb);
      strictEqual(cb.ref(), cb);
      cb.release();
      throws(() => cb.unref(), /released/);
    });

    it("a referenced callback keeps the process alive, an unreferenced one does not", function () {
      const kept = runChild("threadSafeCallback(() => 0, c_int, []);", 1500);
      strictEqual(kept.signal, "SIGTERM", "the process should still be running");
      const exited = runChild("threadSafeCallback(() => 0, c_int, []).unref(); console.log('exiting');", 10000);
      strictEqual(exited.status, 0, exited.stderr);
      strictEqual(exited.stdout.trim(), "exiting");
    });

    it("process.exit() does not hang on a worker's Executor call that invokes a main-thread callback", { timeout: 60000 }, function () {
      // process.exit() joins the worker, whose Executor joins the running call:
      // the callbacks it invokes on the exiting main thread must return zero.
      const ctypesUrl = import.meta.resolve("node-ctypes");
      const workerSource = `
        import { workerData } from "node:worker_threads";
        import * as c from ${JSON.stringify(ctypesUrl)};
        const lib = new c.CDLL(${JSON.stringify(FIXTURE)});
        const loop = lib.func("fixture_callback_loop_done", c.c_int64, [c.c_void_p, c.c_int32, c.c_void_p]);
        loop.callOn(new c.Executor({ spin: 0 }), workerData, 100000, Buffer.alloc(4));
      `;
      const child = runChild(
        `import { Worker } from "node:worker_threads";
        let calls = 0;
        const cb = threadSafeCallback(() => {
          if (++calls === 5) setImmediate(() => { console.log("exiting"); process.exit(0); });
          return 1;
        }, c_int, [c_int]);
        new Worker(new URL("data:text/javascript," + encodeURIComponent(${JSON.stringify(workerSource)})), { execArgv: [], workerData: cb.pointer });`,
        30000,
      );
      strictEqual(child.error, undefined, "the process did not exit");
      strictEqual(child.status, 0, child.stderr);
      strictEqual(child.stdout.trim(), "exiting");
    });

    it("delivers calls from a native thread while unreferenced", async function () {
      const received = [];
      let done;
      const finished = new Promise((resolve) => (done = resolve));
      const keepAlive = setTimeout(() => {}, 10000); // the test keeps the event loop alive, not the callback
      const cb = ctypes
        .threadSafeCallback(
          (arg) => {
            received.push(Number(arg));
            done();
            return null;
          },
          ctypes.c_void_p,
          [ctypes.c_void_p],
        )
        .unref();
      try {
        if (process.platform === "win32") {
          const kernel32 = new ctypes.WinDLL("kernel32.dll");
          const CreateThread = kernel32.func("CreateThread", ctypes.c_void_p, [ctypes.c_void_p, ctypes.c_size_t, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_uint32, ctypes.c_void_p]);
          const CloseHandle = kernel32.func("CloseHandle", ctypes.c_int, [ctypes.c_void_p]);
          const handle = CreateThread(null, 0, cb.pointer, 42n, 0, null);
          assert.ok(handle, "CreateThread failed");
          await finished;
          CloseHandle(handle);
        } else {
          // glibc < 2.34 (manylinux_2_28) exports pthread_* from libpthread only;
          // newer glibc and musl resolve them from libc through this name too.
          const pthread = platform === "darwin" ? libc : new ctypes.CDLL("libpthread.so.0");
          const pthread_create = pthread.func("pthread_create", ctypes.c_int, [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p]);
          const pthread_join = pthread.func("pthread_join", ctypes.c_int, [ctypes.c_void_p, ctypes.c_void_p]);
          const thread = new ctypes.c_void_p();
          strictEqual(pthread_create(ctypes.byref(thread), null, cb.pointer, 42n), 0);
          await finished;
          // The thread returns once the callback has run on the main thread.
          strictEqual(pthread_join(thread.value, null), 0);
        }
        assert.deepStrictEqual(received, [42]);
      } finally {
        clearTimeout(keepAlive);
        cb.release();
      }
    });
  });
});

describe("Callback error reporting", function () {
  let lib;
  before(function () {
    lib = new ctypes.CDLL(FIXTURE);
  });
  after(function () {
    lib.close();
  });

  it("callback() offers the getLastError and setErrorHandler API of threadSafeCallback()", function () {
    const cb = ctypes.callback(
      (value) => {
        if (value === 3) throw new Error("callback failed");
        return value;
      },
      ctypes.c_int32,
      [ctypes.c_int32],
    );
    try {
      assert.deepStrictEqual(Object.keys(cb), ["pointer", "release", "_callback"]);
      strictEqual(cb.getLastError(), null);
      const errors = [];
      cb.setErrorHandler((message) => errors.push(message));
      const caller = ctypes.CFUNCTYPE(ctypes.c_int32, ctypes.c_int32)(cb.pointer);
      strictEqual(caller(2), 2);
      strictEqual(caller(3), 0);
      assert.deepStrictEqual(errors, ["callback failed"]);
      strictEqual(cb.getLastError(), "callback failed");
      throws(() => cb.setErrorHandler(42), TypeError);
    } finally {
      cb.release();
    }
  });

  it("setErrorHandler(null) restores the default warning", async function () {
    for (const make of [ctypes.callback, ctypes.threadSafeCallback]) {
      const cb = make(
        () => {
          throw new Error("boom");
        },
        ctypes.c_int32,
        [],
      );
      const warnings = [];
      const onWarning = (warning) => warnings.push(warning.message);
      process.on("warning", onWarning);
      try {
        const handled = [];
        cb.setErrorHandler((message) => handled.push(message));
        const caller = ctypes.CFUNCTYPE(ctypes.c_int32)(cb.pointer);
        strictEqual(caller(), 0);
        cb.setErrorHandler(undefined);
        throws(() => cb.setErrorHandler(5), TypeError);
        cb.setErrorHandler(null);
        strictEqual(caller(), 0);
        await new Promise((resolve) => setImmediate(resolve));
        assert.deepStrictEqual(handled, ["boom"], make.name);
        assert.ok(
          warnings.some((message) => message.includes("boom")),
          `${make.name}: ${JSON.stringify(warnings)}`,
        );
      } finally {
        process.off("warning", onWarning);
        cb.release();
      }
    }
  });

  it("names the Python type of a callback result of the wrong type", async function () {
    const loop = lib.func("fixture_callback_loop", ctypes.c_int64, [ctypes.c_void_p, ctypes.c_int32]);
    const warnings = [];
    const onWarning = (warning) => {
      if (warning.message.includes("as an integer")) warnings.push(warning.message);
    };
    process.on("warning", onWarning);
    try {
      for (const result of ["s", null]) {
        const cb = ctypes.callback(() => result, ctypes.c_int32, [ctypes.c_int32]);
        strictEqual(loop(cb.pointer, 1), 0n);
        cb.release();
      }
      await new Promise((resolve) => setImmediate(resolve));
    } finally {
      process.off("warning", onWarning);
    }
    assert.deepStrictEqual(warnings, ["'str' object cannot be interpreted as an integer", "'NoneType' object cannot be interpreted as an integer"]);
  });

  it("threadSafeCallback reports a result conversion error to its error handler", function () {
    const seen = [];
    const cb = ctypes.threadSafeCallback(() => "bad_int", ctypes.c_int32, [ctypes.c_int32]);
    cb.setErrorHandler((msg) => seen.push(msg));
    try {
      const caller = lib.func("fixture_scalar_callback", ctypes.c_int32, [ctypes.c_void_p, ctypes.c_int32]);
      strictEqual(caller(cb.pointer, 5), 0);
      strictEqual(seen.length, 1);
      assert.match(seen[0], /cannot be interpreted as an integer/);
    } finally {
      cb.release();
    }
  });

  it("accepts the use_errno / use_last_error options of a prototype", function () {
    const cb = ctypes.CFUNCTYPE(ctypes.c_int32, ctypes.c_int32, { use_errno: true, use_last_error: true })((value) => value + 1);
    try {
      strictEqual(ctypes.CFUNCTYPE(ctypes.c_int32, ctypes.c_int32)(cb.pointer)(1), 2);
    } finally {
      cb.release();
    }
  });

  it("creates and releases many thread-safe callbacks", function () {
    const callbacks = [];
    for (let i = 0; i < 2000; i++) callbacks.push(ctypes.threadSafeCallback(() => i, ctypes.c_int32, []));
    for (const cb of callbacks) cb.release();
    const last = ctypes.threadSafeCallback(() => 5, ctypes.c_int32, [ctypes.c_int32]);
    const loop = lib.func("fixture_callback_loop", ctypes.c_int64, [ctypes.c_void_p, ctypes.c_int32]);
    strictEqual(loop(last.pointer, 3), 15n);
    last.release();
  });
});

describe("Callback pointer results", function () {
  let lib;
  before(function () {
    lib = new ctypes.CDLL(FIXTURE);
  });
  after(function () {
    lib.close();
  });

  async function collect() {
    for (let i = 0; i < 3; i++) {
      gc();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    const junk = [];
    for (let i = 0; i < 32; i++) junk.push(new Uint8Array(1 << 16).fill(0x5a));
    return junk;
  }

  it("keeps a Buffer returned for a c_char_p prototype readable by C for the process lifetime, with a RuntimeWarning", async function () {
    const F = ctypes.CFUNCTYPE(ctypes.c_char_p, ctypes.c_char_p);
    const f = lib.fixture_callback_string;
    f.restype = ctypes.c_void_p;
    f.argtypes = [F, ctypes.c_char_p];
    const warnings = [];
    const onWarning = (warning) => warnings.push(warning);
    process.on("warning", onWarning);
    try {
      const cb = F(() => Buffer.alloc(1 << 16, 0x41));
      const address = f(cb, "in");
      await collect();
      strictEqual(ctypes.string_at(address, 8), "AAAAAAAA");
      await new Promise(setImmediate);
      assert.ok(warnings.some((warning) => warning.name === "RuntimeWarning" && warning.message === "memory leak in callback function."));
    } finally {
      process.off("warning", onWarning);
    }
  });

  it("retains a wide callback result independently of the trampoline and warns like CPython", async function () {
    const f = lib.func("fixture_callback_wstring", ctypes.c_void_p, [ctypes.c_void_p, ctypes.c_wchar_p]);
    const warnings = [];
    const onWarning = (w) => warnings.push(w);
    process.on("warning", onWarning);
    try {
      const saved = (() => {
        const cb = ctypes.CFUNCTYPE(ctypes.c_wchar_p, ctypes.c_wchar_p)(() => "wide result");
        try {
          return f(cb, null);
        } finally {
          cb.release();
        }
      })();
      await collect();
      assert.ok(warnings.some((w) => w.name === "RuntimeWarning" && w.message === "memory leak in callback function."));
      assert.equal(ctypes.wstring_at(saved), "wide result");
    } finally {
      process.off("warning", onWarning);
    }
  });

  it("keeps a Buffer returned for a CType.STRING result readable by C after a garbage collection, with a RuntimeWarning", async function () {
    const f = lib.func("fixture_callback_string", ctypes.c_void_p, [ctypes.c_void_p, ctypes.c_char_p]);
    const warnings = [];
    const onWarning = (warning) => warnings.push(warning.message);
    process.on("warning", onWarning);
    try {
      const bytes = Buffer.alloc(1 << 16).fill(0x41);
      bytes[bytes.length - 1] = 0;
      const cb = ctypes.callback(() => bytes, ctypes.CType.STRING, [ctypes.c_char_p]);
      const result = f(cb.pointer, "in");
      strictEqual(ctypes.string_at(result, 8).toString(), "AAAAAAAA");
      await collect();
      strictEqual(ctypes.string_at(result, 8).toString(), "AAAAAAAA");
      cb.release();
      await new Promise(setImmediate);
      assert.ok(warnings.includes("memory leak in callback function."));
    } finally {
      process.off("warning", onWarning);
    }
  });

  it("rejects memory views returned for c_char_p, c_void_p and c_wchar_p prototypes, so C never receives collectable memory", function () {
    const cases = [
      [ctypes.c_char_p, "fixture_callback_string", () => new Uint8Array(4), "bytes or integer address expected instead of Uint8Array instance"],
      [ctypes.c_void_p, "fixture_callback_pointer", () => Buffer.alloc(4), "cannot be converted to pointer"],
      [ctypes.c_wchar_p, "fixture_callback_wstring", () => new DataView(new ArrayBuffer(4)), "unicode string or integer address expected instead of DataView instance"],
    ];
    for (const [type, name, make, message] of cases) {
      const F = ctypes.CFUNCTYPE(type, type);
      const f = lib[name];
      f.restype = ctypes.c_void_p;
      f.argtypes = [F, type];
      const errors = [];
      const cb = F(make);
      cb.setErrorHandler((error) => errors.push(error));
      strictEqual(f(cb, null), null);
      assert.deepStrictEqual(errors, [message]);
    }
  });

  it("rejects memory views returned for CType.STRING, WSTRING and POINTER results", function () {
    const f = lib.func("fixture_callback_string", ctypes.c_void_p, [ctypes.c_void_p, ctypes.c_char_p]);
    for (const [restype, make, message] of [
      [ctypes.CType.STRING, () => new Uint8Array([65, 0]), "bytes or integer address expected instead of Uint8Array instance"],
      [ctypes.CType.STRING, () => new DataView(new ArrayBuffer(2)), "bytes or integer address expected instead of DataView instance"],
      [ctypes.CType.WSTRING, () => Buffer.from("A\0"), "unicode string or integer address expected instead of bytes instance"],
      [ctypes.CType.POINTER, () => Buffer.alloc(8), "cannot be converted to pointer"],
    ]) {
      const errors = [];
      const cb = ctypes.callback(make, restype, [ctypes.c_char_p]);
      cb.setErrorHandler((error) => errors.push(error));
      try {
        const result = f(cb.pointer, "in");
        if (restype === ctypes.CType.STRING) strictEqual(result, null);
      } finally {
        cb.release();
      }
      assert.deepStrictEqual(errors, [message]);
    }
  });

  it("callback() rejects a POINTER result type", function () {
    throws(() => ctypes.callback(() => null, ctypes.POINTER(ctypes.c_int32), []), { name: "TypeError", message: "invalid result type for callback function" });
  });

  it("raw Library.callback() rejects a Buffer returned for CType.POINTER", function () {
    const rawLib = new ctypes.Library(FIXTURE);
    const f = rawLib.func("fixture_callback_pointer", ctypes.CType.POINTER, [ctypes.CType.POINTER, ctypes.CType.POINTER]);
    const errors = [];
    const cb = rawLib.callback(ctypes.CType.POINTER, [ctypes.CType.POINTER], () => Buffer.from("abc\0"));
    cb.setErrorHandler((error) => errors.push(error));
    try {
      strictEqual(f.call(cb.pointer, null), null);
    } finally {
      cb.release();
      rawLib.close();
    }
    assert.deepStrictEqual(errors, ["cannot be converted to pointer"]);
  });

  it("raw Library.callback() takes only byte views (Buffer, Uint8Array) as a CType.STRING result", function () {
    const rawLib = new ctypes.Library(FIXTURE);
    const f = rawLib.func("fixture_callback_string", ctypes.CType.POINTER, [ctypes.CType.POINTER, ctypes.CType.STRING]);
    try {
      for (const [make, message] of [
        [() => new Float32Array(2), "bytes or integer address expected instead of Float32Array instance"],
        [() => new Uint16Array(2), "bytes or integer address expected instead of Uint16Array instance"],
        [() => new DataView(new ArrayBuffer(4)), "bytes or integer address expected instead of DataView instance"],
      ]) {
        const errors = [];
        const cb = rawLib.callback(ctypes.CType.STRING, [ctypes.CType.STRING], make);
        cb.setErrorHandler((error) => errors.push(error));
        try {
          strictEqual(f.call(cb.pointer, null), null);
        } finally {
          cb.release();
        }
        assert.deepStrictEqual(errors, [message]);
      }
      const bytes = new Uint8Array([65, 66, 0]);
      const cb = rawLib.callback(ctypes.CType.STRING, [ctypes.CType.STRING], () => bytes);
      try {
        strictEqual(ctypes.string_at(f.call(cb.pointer, null)), "AB");
      } finally {
        cb.release();
      }
    } finally {
      rawLib.close();
    }
  });

  it("direct scalar callbacks support object result fallback, non-Error throws, CData parity, own fn.call ignore and shared fn reuse", function () {
    const { c_int32, c_void } = ctypes;

    // 1. Object result fallback: _as_parameter_, dict rejection, non-Error throw (throw 42), and SimpleCData instance parity
    let mode = "number";
    const handler = (x) => {
      switch (mode) {
        case "number":
          return x + 1;
        case "bool":
          return true;
        case "asParam":
          return { _as_parameter_: x + 20 };
        case "dict":
          return { valueOf: () => x + 10 };
        case "throwPrimitive":
          return {
            get _as_parameter_() {
              throw 42;
            },
          };
        case "cdata":
          return new c_int32(x + 30);
        default:
          return 0;
      }
    };

    for (const makeCb of [(fn) => ctypes.callback(fn, c_int32, [c_int32]), (fn) => ctypes.threadSafeCallback(fn, c_int32, [c_int32])]) {
      const errors = [];
      const cb = makeCb(handler);
      cb.setErrorHandler((msg) => errors.push(msg));
      try {
        const invoke = ctypes.CFUNCTYPE(c_int32, c_int32)(cb.pointer);
        mode = "number";
        strictEqual(invoke(5), 6);
        mode = "bool";
        strictEqual(invoke(5), 1);
        mode = "asParam";
        strictEqual(invoke(5), 25);
        strictEqual(errors.length, 0);

        mode = "dict";
        strictEqual(invoke(5), 0);
        strictEqual(errors.length, 1);
        assert.match(errors[0], /cannot be interpreted as an integer/);

        mode = "throwPrimitive";
        strictEqual(invoke(5), 0);
        strictEqual(errors.length, 2);

        mode = "cdata";
        strictEqual(invoke(5), 0);
        strictEqual(errors.length, 3);
        assert.match(errors[2], /cannot be interpreted as an integer/);
      } finally {
        cb.release();
      }
    }

    // Raw CType.INT32 callback accepts SimpleCData instance via instanceResult fallback
    const rawCb = ctypes.callback((x) => new c_int32(x + 7), ctypes.CType.INT32, [c_int32]);
    try {
      strictEqual(ctypes.CFUNCTYPE(c_int32, c_int32)(rawCb.pointer)(10), 17);
    } finally {
      rawCb.release();
    }

    // 2. Direct void callback ignores own fn.call / fn.apply properties and same fn works across return types
    let seen = 0;
    function sharedFn(x) {
      seen = x;
      return { _as_parameter_: x * 3 };
    }
    sharedFn.call = () => {
      throw new Error("own fn.call must not be consulted");
    };
    sharedFn.apply = () => {
      throw new Error("own fn.apply must not be consulted");
    };
    const voidCb = ctypes.callback(sharedFn, c_void, [c_int32]);
    const intCb = lib.callback(sharedFn, c_int32, [c_int32]);
    try {
      strictEqual(ctypes.CFUNCTYPE(c_void, c_int32)(voidCb.pointer)(9), undefined);
      strictEqual(seen, 9);
      strictEqual(ctypes.CFUNCTYPE(c_int32, c_int32)(intCb.pointer)(11), 33);
      strictEqual(seen, 11);
      assert.ok(intCb instanceof ctypes.Callback);
      strictEqual(intCb.getPointer(), intCb.pointer);
    } finally {
      voidCb.release();
      intCb.release();
    }
  });

  it("isolates callback slab pointer bounds, preserves Array subclasses, serializes toJSON, and handles tricky Structure sources", function () {
    using lib = new ctypes.CDLL(FIXTURE);
    const invokePoint = lib.func("fixture_point_callback", ctypes.c_int32, [ctypes.c_void_p, ctypes.c_int32, ctypes.c_int32]);

    // 1. Slab bounds isolation + toJSON on struct() and Structure callback arguments
    const FnPoint = ctypes.struct({ x: ctypes.c_int32, y: ctypes.c_int32 });
    class ClsPoint extends ctypes.Structure {
      static _fields_ = [
        ["x", ctypes.c_int32],
        ["y", ctypes.c_int32],
      ];
    }
    for (const T of [FnPoint, ClsPoint]) {
      using cb = ctypes.callback(
        (pt) => {
          strictEqual(JSON.stringify(pt), `{"x":${pt.x},"y":${pt.y}}`);
          const p = ctypes.pointer(pt);
          strictEqual(p[0].x, pt.x);
          throws(() => p[1], RangeError);
          throws(() => p[-1], RangeError);
          return pt.x + pt.y;
        },
        ctypes.c_int32,
        [T],
      );
      strictEqual(invokePoint(cb, 1, 2), 3);
      strictEqual(invokePoint(cb, 3, 4), 7);
      strictEqual(cb.getLastError(), null);
    }

    // 2. ctypes.Array subclass methods inside struct() callback argument
    class Vec2 extends ctypes.Array {
      static _type_ = ctypes.c_int32;
      static _length_ = 2;
      sum() {
        return this[0] + this[1];
      }
    }
    const WithVec2 = ctypes.struct({ v: Vec2 });
    using vecCb = ctypes.callback(
      (s) => {
        strictEqual(s.v.constructor, Vec2);
        return s.v.sum();
      },
      ctypes.c_int32,
      [WithVec2],
    );
    strictEqual(invokePoint(vecCb, 12, 30), 42);

    // 3. Structure subclasses with regex literals after `)` or Unicode line terminators after `//`
    let regexCtorCalls = 0;
    class RegexStruct extends ctypes.Structure {
      static _fields_ = [["x", ctypes.c_int32]];
      helper(v) {
        if (v) return /{[a]/;
        return null;
      }
      constructor(init) {
        super(init);
        regexCtorCalls++;
        if (0) void /}[a]/;
      }
    }
    const buf = Buffer.alloc(4);
    buf.writeInt32LE(55, 0);
    const viewed = RegexStruct.from_buffer(buf);
    strictEqual(regexCtorCalls, 0);
    strictEqual(viewed.x, 55);

    let lsCtorCalls = 0;
    const Evil = new Function(
      "Structure",
      "c_int32",
      "onCtor",
      "return class Evil extends Structure { static _fields_ = [['x', c_int32]]; // note\u2028 constructor(a) { super(a); onCtor(); } }",
    )(ctypes.Structure, ctypes.c_int32, () => {
      lsCtorCalls++;
    });
    const evilViewed = Evil.from_buffer(buf);
    strictEqual(lsCtorCalls, 0);
    strictEqual(evilViewed.x, 55);
  });
});
