import assert from "node:assert/strict";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import v8 from "node:v8";
import vm from "node:vm";
import * as c from "node-ctypes";

const fixture = path.join(import.meta.dirname, "../../build/fixture", `ctypes_test_fixture${process.platform === "win32" ? ".dll" : process.platform === "darwin" ? ".dylib" : ".so"}`);
v8.setFlagsFromString("--expose-gc");
const gc = vm.runInNewContext("gc");

describe("Node-specific parameter adapters", function () {
  let lib;
  before(() => {
    lib = new c.CDLL(fixture);
  });
  after(() => {
    if (lib) lib.close();
  });

  it("translates a throwing pointer metadata getter once, with its argument position and cause", async () => {
    const fn = lib.func("fixture_address", c.c_size_t, [c.POINTER(c.c_int32)]);
    const cause = new RangeError("metadata unavailable");
    let reads = 0;
    const arg = {
      get _pointerType() {
        reads++;
        throw cause;
      },
    };
    for (const run of [() => fn(arg), () => fn.callAsync(arg)]) {
      reads = 0;
      await assert.rejects(
        async () => run(),
        (error) => error instanceof c.ArgumentError && error.cause === cause && error.message === "argument 1: RangeError: metadata unavailable",
      );
      assert.equal(reads, 1);
    }
  });

  it("recursive adapters resolve ctypes and reject unbounded recursion for async calls", async function () {
    const fn = lib.func("fixture_scalar_i32", c.c_int32, [c.c_int32]);
    const pointer = lib.func("fixture_address", c.c_size_t, [c.POINTER(c.c_int32)]);
    assert.equal(await fn.callAsync({ _as_parameter_: { _as_parameter_: new c.c_int32(7) } }), 7);
    class Adapted extends c.c_int32 {
      static from_param(value) {
        return { _as_parameter_: { _as_parameter_: value } };
      }
    }
    const adapted = lib.func("fixture_scalar_i32", c.c_int32, [Adapted]);
    assert.equal(await adapted.callAsync(9), 9);
    const target = new c.c_int32(11);
    assert.equal(await pointer.callAsync({ _as_parameter_: { _as_parameter_: c.pointer(target) } }), c.addressof(target));
    const self = {};
    self._as_parameter_ = self;
    const first = {},
      second = {};
    first._as_parameter_ = second;
    second._as_parameter_ = first;
    let deep = 7;
    for (let i = 0; i < 256; i++) deep = { _as_parameter_: deep };
    assert.equal(await fn.callAsync(deep), 7);
    for (const bad of [self, first]) {
      await assert.rejects(
        async () => fn.callAsync(bad),
        (error) => error instanceof c.ArgumentError && /recurs|stack/i.test(error.message),
      );
    }
  });

  it("library and prototype async callers preserve typed pointer adapter rules", async function () {
    const prototype = c.CFUNCTYPE(c.c_size_t, c.POINTER(c.c_int32));
    const scalar = new c.c_int32(11);
    const array = c.array(c.c_int32, 2)(11, 12);
    for (const fn of [lib.func("fixture_address", c.c_size_t, [c.POINTER(c.c_int32)]), prototype(["fixture_address", lib])]) {
      for (const [source, expected, implicit] of [
        [scalar, c.addressof(scalar), true],
        [array, c.addressof(array), true],
        [null, 0n, true],
        [c.pointer(scalar), c.addressof(scalar), false],
        [c.byref(scalar), c.addressof(scalar), false],
        [c.cast(null, c.POINTER(c.c_int32)), 0n, false],
      ]) {
        for (const depth of [0, 1, 2]) {
          let value = source;
          for (let i = 0; i < depth; i++) value = { _as_parameter_: value };
          if (implicit && depth > 0) await assert.rejects(async () => fn.callAsync(value), c.ArgumentError);
          else assert.equal(await fn.callAsync(value), expected);
        }
      }
    }
  });

  it("bounds function-pointer adapter recursion without rejecting a getter that later resolves", async function (t) {
    const P = c.CFUNCTYPE(c.c_int32, c.c_int32);
    const cb = c.threadSafeCallback((i) => i + 7, c.c_int32, [c.c_int32]);
    t.after(() => cb.release());
    const run = lib.func("fixture_callback_loop", c.c_int64, [P, c.c_int32]);
    let chain = cb;
    for (let i = 0; i < 256; i++) chain = { _as_parameter_: chain };
    assert.equal(await run.callAsync(chain, 1), 7n);
    const adapter = (steps) => ({
      get _as_parameter_() {
        return --steps > 0 ? this : cb;
      },
    });
    assert.equal(run(adapter(3), 1), 7n);
    const recursionError = (e) => e instanceof c.ArgumentError && /argument 1: .*recursion/.test(e.message);
    assert.throws(() => run(adapter(1100), 1), recursionError);
    await assert.rejects(run.callAsync(adapter(1100), 1), recursionError);
  });

  it("async class parameters reject other aggregate classes and raw bytes but keep JS field and struct() inputs", async function (t) {
    class Point extends c.Structure {
      static _fields_ = [
        ["x", c.c_int32],
        ["y", c.c_int32],
      ];
    }
    class Other extends c.Structure {
      static _fields_ = [
        ["constructor", c.c_int32],
        ["y", c.c_int32],
      ];
    }
    class Child extends Point {}
    const executor = new c.Executor();
    t.after(() => executor.close());
    const direct = lib.func("fixture_point_sum", c.c_int32, [Point]);
    const address = c.CFUNCTYPE(c.c_int32, Point)(direct.address);
    const layout = c.struct({ x: c.c_int32, y: c.c_int32 });
    const fields = { x: 3, y: 4 };
    const record = layout.create(fields);
    const bad = new Other(3, 4);
    for (const fn of [direct, address]) {
      for (const run of [(a) => fn.callAsync(a), (a) => fn.callOn(executor, a)]) {
        await assert.rejects(async () => run(bad), { constructor: c.ArgumentError, message: "argument 1: TypeError: expected Point instance instead of Other" });
        for (const input of [new Child(3, 4), fields, record]) assert.equal(await run(input), 7);
        // CPython: "expected Point instance instead of bytes" for raw memory.
        await assert.rejects(async () => run(record._buffer), { constructor: c.ArgumentError, message: "argument 1: TypeError: expected Point instance instead of bytes" });
        await assert.rejects(async () => run(new Uint8Array(record._buffer)), { constructor: c.ArgumentError, message: "argument 1: TypeError: expected Point instance instead of bytes" });
        await assert.rejects(async () => run(() => 7), { constructor: c.ArgumentError, message: "argument 1: TypeError: expected Point instance instead of function" });
      }
    }
    assert.equal(lib.func("fixture_point_sum", c.c_int32, [layout])(bad), 7);
  });

  it("terminal adapters preserve primitive values and getter order for async calls", async function () {
    const integer = lib.func("fixture_scalar_i32", c.c_int32, [c.c_int32]);
    const length = lib.func("fixture_string_length", c.c_size_t, [c.c_char_p]);
    const address = lib.func("fixture_address", c.c_size_t, [c.c_void_p]);
    for (const [value, expected] of [
      [-7, -7],
      [-7n, -7],
      [true, 1],
      [false, 0],
    ]) {
      const reads = [];
      const adapter = {
        get _as_parameter_() {
          reads.push("parameter");
          return value;
        },
      };
      assert.equal(await integer.callAsync(adapter), expected);
      assert.deepEqual(reads, ["parameter"]);
    }
    assert.equal(await length.callAsync({ _as_parameter_: "é" }), 2n);
    assert.equal(await address.callAsync({ _as_parameter_: null }), 0n);
    await assert.rejects(async () => integer.callAsync({ _as_parameter_: Symbol("not an integer") }), c.ArgumentError);
  });

  it("BigInt, string and Symbol adapter terminals preserve synchronous Node conversions", function () {
    const integer = lib.func("fixture_scalar_i32", c.c_int32, [c.c_int32]);
    const length = lib.func("fixture_string_length", c.c_size_t, [c.c_char_p]);
    const reads = [];
    const adapter = {
      get _as_parameter_() {
        reads.push("parameter");
        return -7n;
      },
    };
    assert.equal(integer(adapter), -7);
    assert.deepEqual(reads, ["parameter"]);
    assert.equal(length({ _as_parameter_: "é" }), 2n);
    assert.throws(() => integer({ _as_parameter_: Symbol("not an integer") }), c.ArgumentError);
  });

  it("finite adapter chains and changing getters work for async calls", async function () {
    const fn = lib.func("fixture_scalar_i32", c.c_int32, [c.c_int32]);
    for (const count of [128, 129, 256]) {
      let value = 7;
      for (let i = 0; i < count; i++) value = { _as_parameter_: value };
      assert.equal(await fn.callAsync(value), 7);
    }
    for (const count of [2, 3, 32, 129]) {
      let reads = 0;
      const repeated = {
        get _as_parameter_() {
          return ++reads >= count ? 7 : repeated;
        },
      };
      assert.equal(await fn.callAsync(repeated), 7);
      assert.equal(reads, count);
    }
  });

  it("from_param ArgumentError retains argument context and cause for all callers", async function () {
    for (const failure of [0, 1, 3]) {
      const sentinel = new c.ArgumentError("adapter sentinel");
      class Word extends c.c_uint64 {
        static from_param(value) {
          if (value === failure) throw sentinel;
          return BigInt(value);
        }
      }
      const attribute = lib.fixture_exact_u64_four;
      attribute.argtypes = [Word, Word, Word, Word];
      attribute.restype = c.c_uint64;
      const callers = [attribute, lib.func("fixture_exact_u64_four", c.c_uint64, [Word, Word, Word, Word]), c.CFUNCTYPE(c.c_uint64, Word, Word, Word, Word)(["fixture_exact_u64_four", lib])];
      const check = (error) => error instanceof c.ArgumentError && error !== sentinel && error.cause === sentinel && error.message === `argument ${failure + 1}: ArgumentError: adapter sentinel`;
      for (const fn of callers) {
        assert.throws(() => fn(0, 1, 2, 3), check);
        await assert.rejects(async () => fn.callAsync(0, 1, 2, 3), check);
      }
    }
  });

  for (const async of [false, true]) {
    it(`recursive adapter getter errors preserve their cause for ${async ? "async" : "sync"} calls`, async function () {
      const fn = lib.func("fixture_scalar_i32", c.c_int32, [c.c_int32]);
      const sentinel = new RangeError("adapter sentinel");
      let reads = 0;
      const adapter = {
        get _as_parameter_() {
          if (++reads === 3) throw sentinel;
          return adapter;
        },
      };
      const check = (error) => error instanceof c.ArgumentError && error.cause === sentinel && /adapter sentinel/.test(error.message);
      if (async) await assert.rejects(async () => fn.callAsync(adapter), check);
      else assert.throws(() => fn(adapter), check);
      assert.equal(reads, 3);
    });

    it(`undefined terminal getters keep the original object for ${async ? "async" : "sync"} calls`, async function () {
      const fn = lib.func("fixture_scalar_i32", c.c_int32, [c.c_int32]);
      let reads = 0;
      const adapter = {
        get _as_parameter_() {
          return ++reads === 1 ? adapter : undefined;
        },
      };
      const check = (error) => error instanceof c.ArgumentError && !/cycle|maximum depth/i.test(error.message);
      if (async) await assert.rejects(async () => fn.callAsync(adapter), check);
      else assert.throws(() => fn(adapter), check);
      assert.ok(reads >= 2);
    });
  }

  it("recursive memory adapters retain parents and release recursion failures", async function () {
    const bytes = Buffer.alloc(4);
    let parentReference;
    const terminal = {
      get _as_parameter_() {
        gc();
        assert.ok(parentReference.deref(), "the parent adapter must survive nested getter collection");
        return bytes;
      },
    };
    let adapter = { _as_parameter_: terminal };
    parentReference = new WeakRef(adapter);
    await new Promise(setImmediate);
    c.memset(adapter, 0x5a, bytes.length);
    assert.deepEqual([...bytes], [0x5a, 0x5a, 0x5a, 0x5a]);
    adapter = null;
    for (let i = 0; i < 12; i++) {
      gc();
      await new Promise(setImmediate);
    }
    assert.equal(parentReference.deref(), undefined);

    function fail() {
      const cyclic = {};
      cyclic._as_parameter_ = cyclic;
      const reference = new WeakRef(cyclic);
      assert.throws(() => c.memset(cyclic, 0, 1), RangeError);
      return reference;
    }
    const failed = fail();
    for (let i = 0; i < 12; i++) {
      gc();
      await new Promise(setImmediate);
    }
    assert.equal(failed.deref(), undefined, "a failed recursive conversion must not leak its owners");
  });

  it("adapter intermediates keep otherwise opaque pointer owners alive through async callbacks", async function () {
    let weak;
    const callback = c.threadSafeCallback(
      () => {
        gc();
        return weak.deref() === undefined ? 0 : 1;
      },
      c.c_int32,
      [],
    );
    const fn = lib.func("fixture_owner_check", c.c_int32, [c.POINTER(c.c_int32), c.c_void_p]);
    try {
      const adapter = {
        get _as_parameter_() {
          const owner = new c.c_int32(7);
          weak = new WeakRef(owner);
          return {
            owner,
            _as_parameter_: c.POINTER(c.c_int32).fromAddress(c.addressof(owner)),
          };
        },
      };
      assert.equal(await fn.callAsync(adapter, callback), 1);
      for (let i = 0; i < 10; i++) {
        gc();
        await new Promise((resolve) => setImmediate(resolve));
      }
      assert.equal(weak.deref(), undefined);
    } finally {
      callback.release();
    }
  });

  // CPython passes a function pointer's own address and ignores an
  // _as_parameter_ added by a subclass or instance attribute.
  it("callback wrappers pass their own pointer despite an overridden _as_parameter_", async function () {
    const prototype = c.CFUNCTYPE(c.c_int32);
    const callback = c.callback(() => 0, c.c_int32, []);
    const instance = prototype(() => 0);
    try {
      const callers = [lib.func("fixture_address", c.c_size_t, [c.c_void_p]), lib.func("fixture_address", c.c_size_t, [prototype])];
      for (const [target, expected] of [
        [callback, callback.pointer],
        [instance, instance._as_parameter_],
      ]) {
        const derived = Object.create(target, { _as_parameter_: { value: 0x1234n } });
        const proxied = new Proxy(target, { get: (object, key) => (key === "_as_parameter_" ? 0x5678n : Reflect.get(object, key)) });
        for (const fn of callers) {
          for (const value of [target, derived, proxied]) {
            assert.equal(fn(value), expected);
            assert.equal(await fn.callAsync(value), expected);
          }
        }
      }
    } finally {
      callback.release();
    }
  });
});
