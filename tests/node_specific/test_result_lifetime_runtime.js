// Original common/test_result_lifetime.js: functional result shapes, CDLL.func,
// symbol-address bindings, async scheduling and borrowed native-buffer details.
// Class-based ownership contracts are mirrored in cpython_parity/lifetime.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import * as c from "node-ctypes";

const fixture = path.join(import.meta.dirname, "../../build/fixture", `ctypes_test_fixture${process.platform === "win32" ? ".dll" : process.platform === "darwin" ? ".dylib" : ".so"}`);

const PointDef = c.struct({ x: c.c_int32, y: c.c_int32 });
const NumberDef = c.union({ scalar: c.c_int64, values: c.array(c.c_int32, 2) });
const TaggedValue = c.union({ f: c.c_float, i: c.c_int32 });
class Point extends c.Structure {
  static _fields_ = [
    ["x", c.c_int32],
    ["y", c.c_int32],
  ];
}
class NumberValue extends c.Union {
  static _fields_ = [
    ["scalar", c.c_int64],
    ["values", c.array(c.c_int32, 2)],
  ];
}
class Large extends c.Structure {
  static _fields_ = [["values", c.array(c.c_int32, 96)]];
}

const cases = [
  {
    name: "plain functional structure",
    type: PointDef,
    symbol: "fixture_point_make",
    argtypes: [c.c_int32, c.c_int32],
    args: (seed) => [seed, seed + 1],
    read: (value) => [value.x, value.y],
    expected: (seed) => [seed, seed + 1],
    mutate: (value) => {
      value.x = -100;
    },
    shape: (value) => assert.equal(Object.getPrototypeOf(value), Object.prototype),
  },
  {
    name: "structure class",
    type: Point,
    symbol: "fixture_point_make",
    argtypes: [c.c_int32, c.c_int32],
    args: (seed) => [seed, seed + 1],
    read: (value) => [value.x, value.y],
    expected: (seed) => [seed, seed + 1],
    mutate: (value) => {
      value.x = -100;
    },
    shape: (value) => assert.ok(value instanceof Point),
  },
  {
    name: "functional union with array getters",
    type: NumberDef,
    symbol: "fixture_return_union_make",
    argtypes: [c.c_int32, c.c_int32],
    args: (seed) => [seed, seed + 1],
    read: (value) => [...value.values],
    expected: (seed) => [seed, seed + 1],
    mutate: (value) => {
      value.values = [-100, -101];
    },
    shape: (value) => {
      assert.equal(Object.getPrototypeOf(value), Object.prototype);
      assert.equal(typeof Object.getOwnPropertyDescriptor(value, "scalar").get, "function");
      assert.ok(Array.isArray(value.values));
    },
  },
  {
    name: "union class with array views",
    type: NumberValue,
    symbol: "fixture_return_union_make",
    argtypes: [c.c_int32, c.c_int32],
    args: (seed) => [seed, seed + 1],
    read: (value) => [...value.values],
    expected: (seed) => [seed, seed + 1],
    mutate: (value) => {
      value.values[0] = -100;
    },
    shape: (value) => assert.ok(value instanceof NumberValue),
  },
  {
    name: "functional array of nested structures",
    type: c.struct({ count: c.c_int32, points: c.array(PointDef, 2) }),
    symbol: "fixture_polyline_make",
    argtypes: [c.c_int32],
    args: (seed) => [seed],
    read: (value) => [value.count, ...Array.from(value.points, (point) => [point.x, point.y]).flat()],
    expected: (seed) => [2, seed, seed + 1, seed + 2, seed + 3],
    mutate: (value) => {
      value.points[0].x = -100;
    },
    shape: (value) => {
      assert.equal(Object.getPrototypeOf(value), Object.prototype);
      assert.equal(value.points._arrayType.elementType, PointDef);
    },
  },
  {
    name: "functional nested union",
    type: c.struct({ tag: c.c_int32, value: TaggedValue }),
    symbol: "fixture_tagged_make",
    argtypes: [c.c_int32, c.c_int32],
    args: (seed) => [0, seed],
    read: (value) => [value.tag, value.value.i],
    expected: (seed) => [0, seed],
    mutate: (value) => {
      value.value.i = -100;
    },
    shape: (value) => assert.equal(typeof Object.getOwnPropertyDescriptor(value.value, "i").get, "function"),
  },
  {
    name: "large functional array",
    type: c.struct({ values: c.array(c.c_int32, 96) }),
    symbol: "fixture_return_block_make",
    argtypes: [c.c_int32],
    args: (seed) => [seed],
    read: (value) => [...value.values],
    expected: (seed) => Array.from({ length: 96 }, (_, i) => seed + i),
    mutate: (value) => {
      value.values[0] = -100;
    },
    shape: (value) => assert.equal(value.values.length, 96),
  },
  {
    name: "large structure class",
    type: Large,
    symbol: "fixture_return_block_make",
    argtypes: [c.c_int32],
    args: (seed) => [seed],
    read: (value) => [...value.values],
    expected: (seed) => Array.from({ length: 96 }, (_, i) => seed + i),
    mutate: (value) => {
      value.values[0] = -100;
    },
    shape: (value) => assert.ok(value instanceof Large),
  },
];

describe("returned structure and union ownership", { skip: !existsSync(fixture) && `${fixture} not built` }, function () {
  let lib;
  before(() => {
    lib = new c.CDLL(fixture);
  });
  after(() => lib.close());

  function bind(kind, symbol, type, argtypes) {
    if (kind === "func") return lib.func(symbol, type, argtypes);
    if (kind === "attribute") {
      const fn = lib[symbol];
      fn.restype = type;
      fn.argtypes = argtypes;
      return fn;
    }
    const factory = c.CFUNCTYPE(type, ...argtypes);
    return kind === "prototype" ? factory([symbol, lib]) : factory(lib.symbol(symbol));
  }

  it("keeps result snapshots independent across reentrant sync and async errcheck", async function () {
    const type = c.struct({ x: c.c_int32, y: c.c_int32 });
    const make = bind("func", "fixture_point_make", type, [c.c_int32, c.c_int32]);
    let nested,
      calls = 0;
    make.errcheck = (res) => {
      if (++calls % 2 === 1) nested = make(90, 91);
      return res;
    };
    try {
      assert.deepEqual(make(1, 2), { x: 1, y: 2 });
      assert.deepEqual(nested, { x: 90, y: 91 });
      assert.deepEqual(await make.callAsync(3, 4), { x: 3, y: 4 });
      assert.deepEqual(nested, { x: 90, y: 91 });
      assert.equal(calls, 4);
    } finally {
      make.errcheck = null;
    }
  });

  it("marshals only own fields on custom prototypes and reads each present field once", async function () {
    const type = c.struct({ x: c.c_int32, y: c.c_int32 });
    const sum = bind("func", "fixture_point_sum", c.c_int32, [type]);
    let reads = 0;
    const input = {
      get x() {
        reads++;
        return 1;
      },
    };
    const value = type.create(input);
    assert.deepEqual([value.x, value.y, reads], [1, 0, 1]);
    assert.equal(sum({ x: 1, y: 9 }), 10);
    assert.equal(sum(input), 1);
    assert.equal(await sum.callAsync(input), 1);
    const inherited = Object.assign(Object.create({ y: 99 }), { x: 4 });
    assert.equal(sum(inherited), 4);
    sum.errcheck = (result) => result;
    assert.equal(sum(input), 1);
    assert.equal(reads, 4);
  });

  it("preserves independent values for small padded structs across reentrant sync and async calls", async function () {
    for (const [size, last] of [
      [4, c.c_uint16],
      [8, c.c_uint32],
    ]) {
      const type = c.struct({ first: c.c_uint8, last });
      const echo = bind("func", `fixture_bytes_${size}_echo`, type, [type]);
      const input = type.create({ first: 0xf0, last: size === 4 ? 0xf3f2 : 0xf7f6f5f4 });
      const other = type.create({ first: 3, last: 7 });
      let nested;
      echo.errcheck = (res) => {
        if (nested === undefined) {
          nested = null;
          nested = echo(other);
        }
        return res;
      };
      try {
        const sync = echo(input);
        nested = undefined;
        const async = await echo.callAsync(input);
        assert.deepEqual(sync, { first: 0xf0, last: size === 4 ? 0xf3f2 : 0xf7f6f5f4 });
        assert.deepEqual(async, { first: 0xf0, last: size === 4 ? 0xf3f2 : 0xf7f6f5f4 });
        assert.deepEqual(nested, { first: 3, last: 7 });
      } finally {
        echo.errcheck = null;
      }
    }
  });

  for (const kind of ["func", "attribute", "prototype", "address"]) {
    for (const test of cases) {
      for (const mode of ["sync", "async"]) {
        it(`${kind} ${mode}: ${test.name} retains its own values and public shape`, async function () {
          const fn = bind(kind, test.symbol, test.type, test.argtypes);
          const invoke = (seed) => (mode === "sync" ? fn(...test.args(seed)) : fn.callAsync(...test.args(seed)));
          const first = await invoke(1);
          test.shape(first);
          assert.deepEqual(test.read(first), test.expected(1));
          const later = mode === "sync" ? Array.from({ length: 32 }, (_, i) => invoke(i + 2)) : await Promise.all(Array.from({ length: 32 }, (_, i) => invoke(i + 2)));
          assert.deepEqual(test.read(first), test.expected(1));
          for (let i = 0; i < later.length; i++) assert.deepEqual(test.read(later[i]), test.expected(i + 2));
          const firstBytes = first._buffer ?? first.points?._buffer ?? first.values?._buffer ?? first.value?._buffer;
          const laterBytes = later[0]._buffer ?? later[0].points?._buffer ?? later[0].values?._buffer ?? later[0].value?._buffer;
          if (firstBytes !== undefined) assert.notEqual(firstBytes.buffer, laterBytes.buffer);
          test.mutate(first);
          const changed = test.read(first);
          assert.deepEqual(test.read(later[0]), test.expected(2));
          test.mutate(later[0]);
          assert.deepEqual(test.read(first), changed);
          const next = await invoke(100);
          assert.deepEqual(test.read(next), test.expected(100));
          assert.deepEqual(test.read(first), changed);
        });
      }
    }

    it(`${kind}: a reentrant errcheck cannot overwrite even a purely eager result`, function () {
      const type = c.struct({ x: c.c_int32, y: c.c_int32 });
      const fn = bind(kind, "fixture_point_make", type, [c.c_int32, c_int32Check()]);
      function c_int32Check() {
        return c.c_int32;
      }
      let nested;
      let reenter = true;
      fn.errcheck = (result) => {
        if (reenter) {
          reenter = false;
          nested = fn(90, 91);
        }
        return result;
      };
      try {
        assert.deepEqual(fn(1, 2), { x: 1, y: 2 });
        assert.deepEqual(nested, { x: 90, y: 91 });
      } finally {
        fn.errcheck = null;
      }
    });

    it(`${kind}: reentrant errcheck cannot mutate its already converted result`, function () {
      const type = c.struct({ count: c.c_int32, points: c.array(PointDef, 2) });
      const fn = bind(kind, "fixture_polyline_make", type, [c.c_int32]);
      let nested;
      let reenter = true;
      fn.errcheck = (result) => {
        if (reenter) {
          reenter = false;
          nested = fn(90);
        }
        return result;
      };
      try {
        const first = fn(1);
        assert.equal(first.points[0].x, 1);
        assert.equal(nested.points[0].x, 90);
        assert.equal(fn(200).points[0].x, 200);
        assert.equal(first.points[0].x, 1);
      } finally {
        fn.errcheck = null;
      }
    });
  }

  it("generic long-string calls snapshot even eagerly converted functional results", function () {
    const type = c.struct({ x: c.c_int32, y: c.c_int32 });
    const fn = lib.func("fixture_point_make_tail", type, [c.c_int32, c.c_int32, c.c_char_p]);
    let nested;
    let reenter = true;
    fn.errcheck = (result) => {
      if (reenter) {
        reenter = false;
        nested = fn(90, 91, "x".repeat(16384));
      }
      return result;
    };
    try {
      assert.deepEqual(fn(1, 2, "x".repeat(16384)), { x: 1, y: 2 });
      assert.deepEqual(nested, { x: 90, y: 91 });
    } finally {
      fn.errcheck = null;
    }
  });

  it("a reentrant class _check_retval_ cannot overwrite the outer snapshot", function () {
    let fn;
    let nested;
    let reenter = true;
    class Result extends Point {
      static _check_retval_(value) {
        if (reenter) {
          reenter = false;
          nested = fn(90, 91);
        }
        return value;
      }
    }
    fn = lib.func("fixture_point_make", Result, [c.c_int32, c.c_int32]);
    const result = fn(1, 2);
    assert.ok(result instanceof Result);
    assert.deepEqual([result.x, result.y], [1, 2]);
    assert.deepEqual([nested.x, nested.y], [90, 91]);
  });

  for (const kind of ["func", "address"]) {
    it(`${kind}: async structure results use independently transferable completion buffers`, async function (t) {
      class CheckedPoint extends Point {
        constructor() {
          throw new Error("a native result must bypass the constructor");
        }
        static _check_retval_(value) {
          assert.ok(value instanceof CheckedPoint);
          return value;
        }
      }
      const make = bind(kind, "fixture_point_make", CheckedPoint, [c.c_int32, c.c_int32]);
      const executor = new c.Executor();
      t.after(() => executor.close());

      // Observe the actual addon completions independently of the public conversion:
      // the result handler receives the native value before converting it.
      const nativeResults = [];
      const observe = (handler) => (value) => {
        nativeResults.push(value);
        return handler(value);
      };
      const nativeAsync = make._ffi._callAsyncWithErrcheck.bind(make._ffi);
      const nativeOn = make._ffi._callOnWithErrcheck.bind(make._ffi);
      Object.defineProperty(make._ffi, "_callAsyncWithErrcheck", { configurable: true, value: (handler, ...args) => nativeAsync(observe(handler), ...args) });
      Object.defineProperty(make._ffi, "_callOnWithErrcheck", { configurable: true, value: (target, handler, ...args) => nativeOn(target, observe(handler), ...args) });
      t.after(() => {
        delete make._ffi._callAsyncWithErrcheck;
        delete make._ffi._callOnWithErrcheck;
      });
      const [first, second] = await Promise.all([make.callAsync(1, 2), make.callOn(executor, new c.c_int32(3), 4)]);
      const [firstBytes, secondBytes] = [first, second].map((value) => nativeResults.find((bytes) => bytes === value._buffer));
      assert.equal(nativeResults.length, 2);
      assert.strictEqual(first._buffer, firstBytes, "callAsync copied an already owned buffer");
      assert.strictEqual(second._buffer, secondBytes, "callOn copied an already owned buffer");
      assert.notEqual(firstBytes.buffer, secondBytes.buffer);
      const moved = Buffer.from(firstBytes.buffer.transfer());
      assert.equal(first._buffer.length, 0);
      assert.deepEqual([moved.readInt32LE(0), moved.readInt32LE(4)], [1, 2]);
      assert.deepEqual([second.x, second.y], [3, 4]);
    });
  }

  it("paramflags errcheck receives independent results for sync and async calls", async function () {
    const type = c.struct({ count: c.c_int32, points: c.array(PointDef, 2) });
    const fn = c.CFUNCTYPE(type, c.c_int32).bind(lib, "fixture_polyline_make", [[1, "seed"]]);
    fn.errcheck = (result) => result;
    try {
      const first = fn(1);
      const second = fn(90);
      assert.equal(first.points[0].x, 1);
      assert.equal(second.points[0].x, 90);
      const asyncResults = await Promise.all([fn.callAsync(200), fn.callAsync(300)]);
      assert.equal(asyncResults[0].points[0].x, 200);
      assert.equal(asyncResults[1].points[0].x, 300);
      assert.equal(first.points[0].x, 1);
    } finally {
      fn.errcheck = null;
    }
  });

  it("explicit toObject(buffer) remains a view rather than changing helper semantics", function () {
    const bytes = Buffer.alloc(8);
    const value = NumberDef.toObject(bytes);
    bytes.writeBigInt64LE(7n);
    assert.equal(value.scalar, 7n);
    value.scalar = 8n;
    assert.equal(bytes.readBigInt64LE(), 8n);
  });

  it("raw native struct_buffer remains borrowed while public results own their snapshot", function () {
    const fn = lib.func("fixture_point_make", PointDef, [c.c_int32, c.c_int32]);
    const result = fn(1, 2);
    const first = fn._ffi.call(90, 91);
    assert.ok(Buffer.isBuffer(first));
    const second = fn._ffi.call(100, 101);
    assert.equal(first, second);
    assert.equal(first.readInt32LE(), 100);
    assert.deepEqual(result, { x: 1, y: 2 });
  });

  it("a borrowed raw struct_buffer cannot be detached, or is replaced when its memory was transferred", function () {
    const fn = lib.func("fixture_point_make", Point, [c.c_int32, c.c_int32]);
    const borrowed = fn._ffi.call(1, 2);
    // A view of a SharedArrayBuffer: no transfer() and no transfer list.
    assert.ok(borrowed.buffer instanceof SharedArrayBuffer);
    assert.throws(() => structuredClone(borrowed, { transfer: [borrowed.buffer] }), { name: "DataCloneError" });
    assert.equal(fn._ffi.call(3, 4), borrowed);
    assert.deepEqual([borrowed.readInt32LE(0), borrowed.readInt32LE(4)], [3, 4]);
    // Without SharedArrayBuffer the borrowed Buffer is a plain one, replaced after a transfer().
    const script = `
      import * as c from ${JSON.stringify(import.meta.resolve("node-ctypes"))};
      class Point extends c.Structure { static _fields_ = [["x", c.c_int32], ["y", c.c_int32]]; }
      const fn = new c.CDLL(${JSON.stringify(fixture)}).func("fixture_point_make", Point, [c.c_int32, c.c_int32]);
      const borrowed = fn._ffi.call(1, 2);
      const moved = Buffer.from(borrowed.buffer.transfer());
      const next = fn(3, 4);
      const replacement = fn._ffi.call(5, 6);
      console.log(JSON.stringify([typeof SharedArrayBuffer, next.x, next.y, moved.readInt32LE(0), moved.readInt32LE(4), replacement !== borrowed, replacement.readInt32LE(0), replacement.readInt32LE(4)]));
    `;
    const child = spawnSync(process.execPath, ["--enable-sharedarraybuffer-per-context", "--input-type=module", "-e", script], { encoding: "utf8" });
    assert.equal(child.status, 0, child.stderr);
    assert.deepEqual(JSON.parse(child.stdout), ["undefined", 3, 4, 1, 2, true, 5, 6]);
  });

  it("packed struct with pointer fields stays alive while queued asynchronously", async function () {
    const script = `
      import * as c from ${JSON.stringify(import.meta.resolve("node-ctypes"))};
      const lib = new c.CDLL(${JSON.stringify(fixture)});
      const invoke = lib.func("fixture_callback_zero", c.c_int32, [c.c_void_p]);
      const exec = new c.Executor({ spin: 0 });
      class PackedPtr extends c.Structure {
        static _pack_ = 4;
        static _fields_ = [["tag", c.c_int32], ["ptr", c.c_char_p]];
      }
      const fn = lib.func("fixture_bytes_12_echo", PackedPtr, [PackedPtr]);
      let weakBuf;
      // The executor cannot start its next job until this JS callback returns.
      const check = c.threadSafeCallback(() => {
        gc();
        return weakBuf.deref() !== undefined ? 1 : 0;
      }, c.c_int32, []);
      try {
        const blocker = invoke.callOn(exec, check.pointer);
        const pending = (() => {
          const s = new PackedPtr(1, "queued value");
          weakBuf = new WeakRef(s._buffer);
          return fn._ffi.callOn({ executor: exec, signal: undefined, job: 0 }, s._buffer);
        })();
        const [alive] = await Promise.all([blocker, pending]);
        console.log(JSON.stringify(alive === 1));
      } finally {
        await exec.close();
        check.release();
        lib.close();
      }
    `;
    const child = spawnSync(process.execPath, ["--expose-gc", "--input-type=module", "-e", script], { encoding: "utf8", timeout: 15000 });
    assert.equal(child.status, 0, child.stderr);
    assert.equal(JSON.parse(child.stdout), true);
  });

  it("cached async result handler on struct()-returning functions does not prevent GC", function () {
    const script = `
      import * as c from ${JSON.stringify(import.meta.resolve("node-ctypes"))};
      const Point = c.struct({ x: c.c_int32, y: c.c_int32 });
      const { weakFn, p } = (() => {
        const l = new c.CDLL(${JSON.stringify(fixture)});
        const fn = l.func("fixture_point_make", Point, [c.c_int32, c.c_int32]);
        return { weakFn: new WeakRef(fn), p: fn.callAsync(1, 2) };
      })();
      const res = await p;
      for (let i = 0; i < 12; i++) {
        gc();
        await new Promise((r) => setTimeout(r, 10));
      }
      console.log(JSON.stringify([res.x, res.y, weakFn.deref() === undefined]));
    `;
    const child = spawnSync(process.execPath, ["--expose-gc", "--input-type=module", "-e", script], { encoding: "utf8" });
    assert.equal(child.status, 0, child.stderr);
    assert.deepEqual(JSON.parse(child.stdout), [1, 2, true]);
  });

  it("raw _callAsyncResult rejects/throws without an installed handler", async function () {
    const fn = lib.func("fixture_busy_wait_us", c.c_uint32, [c.c_uint32]);
    assert.throws(() => fn._ffi._callAsyncResult(1), TypeError);
  });
});
