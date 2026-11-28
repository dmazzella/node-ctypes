import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import v8 from "node:v8";
import vm from "node:vm";
import * as c from "node-ctypes";

v8.setFlagsFromString("--expose-gc");
const gc = vm.runInNewContext("gc");

const WINDOWS = process.platform === "win32";
const fixture = path.join(import.meta.dirname, "../../build/fixture", `ctypes_test_fixture${process.platform === "win32" ? ".dll" : process.platform === "darwin" ? ".dylib" : ".so"}`);

describe("Node binding, buffer and function-pointer interoperability", { skip: !existsSync(fixture) && `${fixture} not built` }, function () {
  let lib;
  before(() => {
    lib = new c.CDLL(fixture);
  });
  after(() => lib.close());

  for (const async of [false, true]) {
    it(`typed pointers reject incompatible ctypes before ${async ? "async" : "sync"} C entry`, async function () {
      class Int extends c.c_int32 {}
      const P = c.POINTER(c.c_int32);
      const fn = lib.func("fixture_address", c.c_size_t, [P]);
      const invoke = (value) => (async ? fn.callAsync(value) : fn(value));
      const value = new c.c_int32(7);
      const derived = new Int(8);
      const array = c.array(c.c_int32, 2)(1, 2);
      for (const source of [value, derived, c.pointer(value), c.pointer(derived), array, c.byref(value), value._buffer, { _buffer: value._buffer }]) {
        assert.equal(await invoke(source), c.addressof(source?._pointerType ? source.contents : source));
      }
      assert.equal(await invoke(null), 0n);
      for (const wrong of [1.5, NaN, Infinity, c.addressof(value), Number(c.addressof(value)), 0, 0n]) {
        if (async) await assert.rejects(async () => invoke(wrong), c.ArgumentError);
        else assert.throws(() => invoke(wrong), c.ArgumentError);
      }
      for (const wrong of [new c.c_double(2), c.pointer(new c.c_double(2)), c.array(c.c_double, 1)(2), c.byref(new c.c_double(2)), new c.c_void_p(c.addressof(value))]) {
        if (async) await assert.rejects(async () => invoke(wrong), c.ArgumentError);
        else assert.throws(() => invoke(wrong), c.ArgumentError);
      }
      const cast = c.cast(c.pointer(new c.c_double(2)), P);
      assert.equal(await invoke(cast), cast.address);
    });
  }

  it("structure pointer covariance preserves the original allocation", function () {
    class Base extends c.Structure {
      static _fields_ = [["x", c.c_int32]];
    }
    class Derived extends Base {
      static _fields_ = [["y", c.c_int32]];
    }
    const fn = lib.func("fixture_address", c.c_size_t, [c.POINTER(Base)]);
    const value = new Derived(1, 2);
    assert.equal(fn(value), c.addressof(value));
    assert.equal(fn(c.pointer(value)), c.addressof(value));
  });

  it("function pointers read from fields round-trip through fields, arrays and arguments", async function () {
    const Prototype = c.CFUNCTYPE(c.c_int32, c.c_int32);
    class Record extends c.Structure {
      static _fields_ = [["function", Prototype]];
    }
    const source = Record.in_dll(lib, "fixture_global_function");
    const fn = source.function;
    const copy = new Record();
    copy.function = fn;
    assert.equal(copy.function(7), 8);
    const values = c.array(Prototype, 1)();
    values[0] = fn;
    assert.equal(values[0](7), 8);
    const invoke = lib.func("fixture_scalar_callback", c.c_int32, [Prototype, c.c_int32]);
    assert.equal(invoke(fn, 7), 8);
    assert.equal(await invoke.callAsync(fn, 7), 8);
    assert.throws(() => {
      copy.function = (value) => value;
    }, TypeError);
    assert.throws(() => invoke((value) => value, 7), c.ArgumentError);
  });

  it("library functions reach function-pointer parameters through cast or their address", function () {
    const Prototype = c.CFUNCTYPE(c.c_int32, c.c_int32);
    const invoke = lib.func("fixture_scalar_callback", c.c_int32, [Prototype, c.c_int32]);
    const direct = lib.func("fixture_scalar_i32", c.c_int32, [c.c_int32]);
    const attribute = lib.fixture_scalar_i32;
    attribute.argtypes = [c.c_int32];
    attribute.restype = c.c_int32;
    // CPython: a library _FuncPtr is not an instance of the CFUNCTYPE parameter
    // type; it is passed through cast() or the prototype's address constructor.
    for (const fn of [direct, attribute]) {
      assert.throws(() => invoke(fn, 7), { name: "ArgumentError", message: "argument 1: TypeError: expected CFunctionType instance instead of _FuncPtr" });
    }
    assert.equal(invoke(c.cast(direct, Prototype), 7), 7);
    assert.equal(invoke(Prototype(attribute.address), 8), 8);
  });

  it("function pointer callback results are returned as c_void_p addresses", function () {
    const Prototype = c.CFUNCTYPE(c.c_int32, c.c_int32);
    // CPython: a CFUNCTYPE type is not a callback result type (no setfunc).
    assert.throws(() => c.callback(() => null, Prototype, []), { name: "TypeError", message: "invalid result type for callback function" });
    const target = lib.func("fixture_scalar_i32", c.c_int32, [c.c_int32]);
    const callback = c.callback(() => target.address, c.c_void_p, []);
    try {
      const invoke = c.CFUNCTYPE(Prototype)(callback.pointer);
      assert.equal(invoke()(7), 7);
    } finally {
      callback.release();
    }
    const invalid = c.callback(() => () => 1, c.c_void_p, []);
    try {
      assert.equal(c.CFUNCTYPE(c.c_void_p)(invalid.pointer)(), null);
      assert.match(invalid._callback.getLastError(), /cannot be converted to pointer/);
    } finally {
      invalid.release();
    }
  });

  it("explicit null casts and pointers to entire arrays remain valid", function () {
    const P = c.POINTER(c.c_int32);
    assert.equal(c.cast(null, P).isNull, true);
    assert.equal(c.cast(null, c.c_void_p).value, null);
    const A = c.array(c.c_int32, 2);
    const value = A(1, 2);
    const fn = lib.func("fixture_address", c.c_size_t, [c.POINTER(A)]);
    assert.equal(fn(value), c.addressof(value));
    assert.equal(fn(c.byref(value)), c.addressof(value));
  });

  it("OleDLL checks HRESULT for any restype without altering other loaders", async function () {
    const library = new c.OleDLL(fixture);
    try {
      const fn = library.fixture_scalar_i32;
      assert.equal(fn.restype, c.HRESULT);
      fn.argtypes = [c.c_int32];
      assert.throws(() => fn(-1), /\[WinError -\d+\] /);
      await assert.rejects(fn.callAsync(-1), /\[WinError -\d+\] /);
      const defaultFn = library.func("fixture_scalar_i32");
      assert.throws(() => defaultFn(-1), /\[WinError -\d+\] /);
      // CPython FUNCFLAG_HRESULT: the check applies whatever the restype.
      fn.restype = c.c_int32;
      assert.throws(() => fn(-1), /\[WinError -\d+\] /);
      await assert.rejects(fn.callAsync(-1), /\[WinError -\d+\] /);
      assert.equal(fn(5), 5);
      assert.equal(lib.fixture_scalar_i32.restype, c.c_int32);
    } finally {
      library.close();
    }
  });
});

class IObject extends c.Structure {
  static _fields_ = [["lpVtbl", c.c_void_p]];
}

describe("COM method prototypes", { skip: !WINDOWS && "COM methods are Windows-only" }, function () {
  it("callAsync keeps `this` reachable until the call settles", async function () {
    // `this` and the memory it points to (a pointer keeps its target's bytes).
    let targets;
    const slot = c.threadSafeCallback(
      () => {
        for (let i = 0; i < 5; i++) gc();
        return targets.some((target) => target.deref() === undefined) ? 1 : 0;
      },
      c.c_int,
      [c.c_void_p],
    );
    try {
      const vtable = c.ARRAY(c.c_void_p, 1)(slot.pointer);
      const m = c.CFUNCTYPE(c.c_int)(0, "M");
      const start = () => {
        const obj = new IObject(c.addressof(vtable));
        const thisPtr = c.pointer(obj);
        targets = [new WeakRef(thisPtr), new WeakRef(obj._buffer)];
        return m.callAsync(thisPtr);
      };
      assert.equal(await start(), 0);
    } finally {
      slot.release();
    }
  });

  it("callAsync and callOn reject argument errors instead of throwing", async function (t) {
    const executor = new c.Executor();
    t.after(() => executor.close());
    const m = c.CFUNCTYPE(c.c_size_t)(0, "M");
    for (const run of [(...args) => m.callAsync(...args), (...args) => m.callOn(executor, ...args)]) {
      let promise;
      assert.doesNotThrow(() => (promise = run(16)));
      await assert.rejects(promise, { name: "TypeError", message: "Expected a COM this pointer as first argument" });
      assert.doesNotThrow(() => (promise = run(new c.c_void_p())));
      await assert.rejects(promise, { name: "RangeError", message: "NULL COM pointer access" });
      assert.doesNotThrow(() => (promise = run()));
      await assert.rejects(promise, { name: "RangeError", message: "native com method call without 'this' parameter" });
    }
  });

  it("each call reads the current vtable and slot", async function (t) {
    const lib = new c.CDLL(fixture);
    t.after(() => lib.close());
    const address = c.cast(lib.fixture_address, c.c_void_p).value;
    const twice = c.CFUNCTYPE(c.c_size_t, c.c_void_p)((p) => 2n * BigInt(p));
    t.after(() => twice.release());
    const vtableA = c.ARRAY(c.c_void_p, 2)(null, address);
    const vtableB = c.ARRAY(c.c_void_p, 2)(null, twice.pointer);
    const obj = new IObject(c.addressof(vtableA));
    const self = c.addressof(obj);
    const m = c.CFUNCTYPE(c.c_size_t)(1, "M");
    assert.equal(BigInt(m(c.pointer(obj))), self);
    vtableA[1] = twice.pointer;
    assert.equal(BigInt(m(c.pointer(obj))), 2n * self);
    vtableA[1] = address;
    obj.lpVtbl = c.addressof(vtableB);
    assert.equal(BigInt(m(c.pointer(obj))), 2n * self);
    // A JS callback() runs on the main thread only: callAsync through the C slot.
    const other = new IObject(c.addressof(vtableA));
    assert.equal(BigInt(await m.callAsync(c.pointer(other))), c.addressof(other));
    // errcheck set after the slots were bound applies to all of them, and clears.
    m.errcheck = (result) => BigInt(result) + 1n;
    assert.equal(m(c.pointer(obj)), 2n * self + 1n);
    obj.lpVtbl = c.addressof(vtableA);
    assert.equal(m(c.pointer(obj)), self + 1n);
    m.errcheck = null;
    assert.equal(BigInt(m(c.pointer(obj))), self);
    // Arguments after `this` keep their count, including past three.
    const m4 = c.CFUNCTYPE(c.c_size_t, c.c_int, c.c_int, c.c_int, c.c_int)(1, "M4");
    assert.equal(BigInt(m4(c.pointer(obj), 1, 2, 3, 4)), self);
    assert.throws(() => m4(c.pointer(obj), 1, 2), { name: "TypeError", message: "this function takes at least 4 arguments (2 given)" });
  });

  it("rejects out-of-range vtable indexes and extra arguments", function () {
    const P = c.CFUNCTYPE(c.c_long, c.c_int);
    assert.throws(() => P(2n ** 40n, "M"), RangeError);
    assert.throws(() => P(1, "M", null, null, 5), { name: "TypeError", message: "function takes at most 4 arguments (5 given)" });
    assert.equal(P(3n, "M")._vtbl_index, 3);
  });
});

describe("function pointer instances", { skip: !existsSync(fixture) && `${fixture} not built` }, function () {
  it("keep per-instance native functions and errcheck behind shared accessors", async function (t) {
    const lib = new c.CDLL(fixture);
    t.after(() => lib.close());
    const address = lib.symbol("fixture_scalar_i32");
    const P = c.CFUNCTYPE(c.c_int32, c.c_int32);
    const f = P(address);
    const g = P(address);
    assert.equal(f.funcName, `0x${address.toString(16)}`);
    assert.equal(f._ffi.address, address);
    assert.equal(f._callOn, f._callOn);
    assert.notEqual(f._ffi, g._ffi);
    assert.deepEqual(Object.keys(f), []);
    f.errcheck = (result) => result * 2;
    assert.equal(f(4), 8);
    assert.equal(g(4), 4);
    assert.equal(await f.callAsync(5), 10);
    f.errcheck = null;
    assert.equal(f(4), 4);
    const executor = new c.Executor();
    t.after(() => executor.close());
    assert.equal(await f.callOn(executor, 6), 6);
    // Python: (int, str) is the COM form, whose index is a C int (Windows only).
    assert.throws(() => P(address, "x"), WINDOWS ? RangeError : TypeError);
    assert.throws(() => P(() => 0, "x"), { name: "TypeError", message: "argument must be callable or integer function address" });
  });

  it("bind the symbol name of a [name, library] pair", function (t) {
    const lib = new c.CDLL(fixture);
    t.after(() => lib.close());
    const P = c.CFUNCTYPE(c.c_int32, c.c_int32);
    assert.equal(P(["fixture_scalar_i32", lib]).funcName, "fixture_scalar_i32");
    assert.equal(P(["fixture_scalar_i32", lib], [[1, "x"]])({ x: 9 }), 9);
    assert.throws(() => P(["fixture_scalar_i32", lib], null, 1), { name: "TypeError", message: "function takes at most 2 arguments (3 given)" });
  });

  it("have read-only restype and argtypes, whether bound to a symbol, a callback or an address", function () {
    const lib = new c.CDLL(fixture);
    const P = c.CFUNCTYPE(c.c_int32, c.c_int32);
    const symbol = P(["fixture_scalar_i32", lib]);
    const callback = P((x) => x);
    for (const fn of [symbol, callback, P(symbol.address)]) {
      assert.equal(fn.restype, c.c_int32);
      assert.deepEqual(fn.argtypes, [c.c_int32]);
      assert.throws(() => {
        fn.restype = c.c_double;
      }, TypeError);
      assert.throws(() => {
        fn.argtypes = [];
      }, TypeError);
    }
    callback.release();
    lib.close();
  });
});
