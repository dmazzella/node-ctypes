import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { afterEach, beforeEach, describe, it } from "node:test";
import * as c from "node-ctypes";
import { FIXTURE } from "../cpython_parity/_support.js";

describe("Library attribute lookup", function () {
  let lib;
  beforeEach(() => {
    lib = new c.CDLL(FIXTURE);
  });
  afterEach(() => {
    lib.close();
  });

  it("preserves cached identity, signature changes and errcheck", function () {
    const fn = lib.fixture_scalar_i32;
    fn.argtypes = [c.c_int32];
    fn.restype = c.c_int32;
    const received = [];
    fn.errcheck = (result, invoked, args) => {
      received.push([invoked === fn, args]);
      return result + 1;
    };
    assert.equal(lib.fixture_scalar_i32, fn);
    assert.equal(lib.fixture_scalar_i32(-7), -6);

    class Shifted extends c.c_int32 {
      static from_param(value) {
        return new Shifted(value + 1);
      }
    }
    fn.argtypes = [Shifted];
    fn.restype = c.c_int32;
    assert.equal(lib.fixture_scalar_i32, fn);
    assert.equal(lib.fixture_scalar_i32(-8), -6);
    assert.deepEqual(received, [
      [true, [-7]],
      [true, [-8]],
    ]);
    fn.errcheck = null;
    assert.equal(lib.fixture_scalar_i32(-9), -8);
  });

  it("keeps a cached func signature independent of later edits to its input array", function () {
    const args = [c.c_int32];
    const fn = lib.func("fixture_scalar_i32", c.c_int32, args);
    args.splice(0, 1, c.c_double, c.c_int32);
    assert.equal(lib.func("fixture_scalar_i32", c.c_int32, [c.c_int32]), fn);
    assert.deepEqual(fn.argtypes, [c.c_int32]);
  });

  it("keeps different symbol wrappers independent", function () {
    const signed = lib.fixture_scalar_i32;
    const unsigned = lib.fixture_scalar_u32;
    signed.argtypes = [c.c_int32];
    signed.restype = c.c_int32;
    signed.errcheck = (value) => value + 1;
    unsigned.argtypes = [c.c_uint32];
    unsigned.restype = c.c_uint32;
    assert.notEqual(signed, unsigned);
    assert.equal(lib.fixture_scalar_i32, signed);
    assert.equal(lib.fixture_scalar_u32, unsigned);
    assert.equal(lib.fixture_scalar_i32(-7), -6);
    assert.equal(lib.fixture_scalar_u32(0xffffffff), 0xffffffff);
  });

  it("preserves existing properties, symbols and accessor receivers", function () {
    const fn = lib.fixture_scalar_i32;
    const marker = Symbol("metadata");
    lib.zero = 0;
    lib.empty = null;
    lib[marker] = fn;
    Object.defineProperty(lib, "receiver", {
      get() {
        return this;
      },
    });
    assert.equal(lib.zero, 0);
    assert.equal(lib.empty, null);
    assert.equal(lib[marker], fn);
    assert.equal(lib[Symbol("missing")], undefined);
    assert.equal(lib.receiver, lib);
    assert.equal(lib.constructor, c.CDLL);
    Object.defineProperty(lib, "fixture_scalar_i32", { value: null });
    assert.equal(lib.fixture_scalar_i32, null);
  });

  // As in Python, where __getattr__ stores the function on the instance.
  it("lets assignment replace a looked-up function and delete forget it", function () {
    const fn = lib.fixture_scalar_i32;
    fn.argtypes = [c.c_int32];
    fn.restype = c.c_int32;
    assert.equal(lib.fixture_scalar_i32(5), 5);
    lib.fixture_scalar_i32 = 42;
    assert.equal(lib.fixture_scalar_i32, 42);
    assert.ok("fixture_scalar_i32" in lib);
    delete lib.fixture_scalar_i32;
    const fresh = lib.fixture_scalar_i32;
    assert.equal(typeof fresh, "function");
    assert.notEqual(fresh, fn);
    assert.deepEqual(fresh.argtypes, []);
    assert.equal(lib.fixture_scalar_i32, fresh);
    delete lib.fixture_scalar_i32;
    assert.notEqual(lib.fixture_scalar_i32, fresh);
  });

  it("keeps attribute functions of a library with use_last_error", function () {
    const tracked = new c.CDLL(FIXTURE, { use_last_error: true });
    try {
      const fn = tracked.fixture_scalar_i32;
      fn.argtypes = [c.c_int32];
      fn.restype = c.c_int32;
      const direct = tracked.func("fixture_scalar_i32", c.c_int32, [c.c_int32]);
      for (let i = 0; i < 3; i++) {
        assert.equal(tracked.fixture_scalar_i32(i), i);
        assert.equal(direct(-1 - i), -1 - i);
      }
      assert.equal(tracked.fixture_scalar_i32, fn);
      assert.equal(typeof tracked.get_last_error(), "number");
    } finally {
      tracked.close();
    }
  });

  it("reports a missing symbol on attribute access and refuses dunder names", function () {
    assert.throws(() => lib.node_ctypes_missing_lookup_symbol, {
      name: "AttributeError",
      // CPython: dlerror() text on POSIX.
      message: process.platform === "win32" ? "function 'node_ctypes_missing_lookup_symbol' not found" : /node_ctypes_missing_lookup_symbol/,
    });
    assert.equal("node_ctypes_missing_lookup_symbol" in lib, false);
    assert.equal(lib.__node_ctypes_missing_lookup_symbol__, undefined);
  });

  it("does not look up JS protocol and framework probes as exports", async function () {
    for (const name of ["then", "toJSON", "inspect", "nodeType", "asymmetricMatch", "$$typeof", "_isMockFunction", "__esModule__", "__esModule", "default", "__v_isRef", "__v_isReactive", "__v_skip", "__v_raw"]) {
      assert.equal(lib[name], undefined, name);
    }
    for (const name of ["then", "toJSON", "inspect", "nodeType", "asymmetricMatch", "$$typeof", "_isMockFunction", "__esModule__"]) {
      assert.equal(name in lib, false, name);
    }
    assert.equal(await lib, lib);
    assert.equal(await Promise.resolve(lib), lib);
    assert.doesNotThrow(() => JSON.stringify(lib));
    const interop = lib.__esModule ? lib : { default: lib };
    assert.equal(interop.default, lib);
  });

  it("resolves library members before exports of the same name; __getitem__ reaches the export", function () {
    assert.equal(lib.func, c.CDLL.prototype.func);
    assert.equal("func" in lib, true);
    const exported = lib.__getitem__("func");
    exported.argtypes = [c.c_int32];
    exported.restype = c.c_int32;
    assert.equal(exported(5), 15);
    assert.equal(lib.func("func", c.c_int32, [c.c_int32])(2), 6);
    assert.throws(() => lib.__getitem__(1.5), { name: "TypeError", message: "function name must be string, bytes object or integer" });
  });

  it("gives func() bindings a fixed restype and argtypes", function () {
    const fn = lib.func("fixture_scalar_i32", c.c_int32, [c.c_int32]);
    assert.equal(fn.restype, c.c_int32);
    assert.deepEqual(fn.argtypes, [c.c_int32]);
    assert.throws(() => (fn.restype = c.c_int64), TypeError);
    assert.throws(() => (fn.argtypes = []), TypeError);
    assert.equal(fn(-3), -3);
  });
});

describe("Library loading and closing", function () {
  it("reports the closed library for an export looked up after close()", function () {
    const lib = new c.CDLL(FIXTURE);
    lib.close();
    assert.throws(() => lib.fixture_scalar_i32, /Library is not loaded/);
    assert.equal("fixture_scalar_i32" in lib, false);
  });

  it("binds an attribute's callAsync / callOn when called, rejecting binding errors", async function () {
    const lib = new c.CDLL(FIXTURE);
    const fn = lib.fixture_scalar_i32;
    fn.argtypes = [c.c_int32];
    fn.restype = c.c_int32;
    lib.close();
    // Reading the methods does not bind the function (the library is closed).
    const callAsync = fn.callAsync;
    const callOn = fn.callOn;
    assert.equal(typeof callAsync, "function");
    assert.equal(typeof callOn, "function");
    await assert.rejects(callAsync(1), /Library is not loaded/);
    await assert.rejects(fn.callAsync(1), /Library is not loaded/);
    const executor = new c.Executor();
    try {
      await assert.rejects(callOn(executor, 1), /Library is not loaded/);
      await assert.rejects(fn.callOn(executor, 1), /Library is not loaded/);
      // The target is still validated first, as for a bound function.
      await assert.rejects(fn.callOn({}, 1), { name: "TypeError", message: "callOn requires an Executor or { executor, signal }" });
    } finally {
      await executor.close();
    }
  });

  it("calls through callAsync / callOn read before the first call", async function () {
    using lib = new c.CDLL(FIXTURE);
    const fn = lib.fixture_scalar_i32;
    const callAsync = fn.callAsync;
    const callOn = fn.callOn;
    // Declared after reading the methods: the call uses the current signature.
    fn.argtypes = [c.c_int32];
    fn.restype = c.c_int32;
    assert.equal(await callAsync(41), 41);
    const executor = new c.Executor();
    try {
      assert.equal(await callOn(executor, 42), 42);
    } finally {
      await executor.close();
    }
  });

  it("keeps _handle and _name after close()", function () {
    const lib = new c.CDLL(FIXTURE);
    const handle = lib._handle;
    assert.equal(typeof handle, "bigint");
    lib.close();
    assert.equal(lib.loaded, false);
    assert.equal(lib._handle, handle);
    assert.equal(lib._name, FIXTURE);
  });

  it("rejects paths with an embedded NUL and trims Windows load errors", { skip: !existsSync(FIXTURE) && "native fixture not built" }, function () {
    // CPython: "embedded null character" on Windows (str path), "embedded null byte" on POSIX.
    const nulMessage = process.platform === "win32" ? "embedded null character" : "embedded null byte";
    assert.throws(() => new c.CDLL(`${FIXTURE}\0evil`), { name: "RangeError", message: nulMessage });
    if (process.platform === "win32") {
      assert.throws(
        () => new c.CDLL("nonexistent_ctypes_missing_library_9999.dll"),
        (err) => err instanceof Error && !err.message.endsWith(" "),
      );
    }
  });

  it("wraps an existing native handle without unloading it on close", { skip: !existsSync(FIXTURE) && "native fixture not built" }, function () {
    using owner = new c.CDLL(FIXTURE);
    const borrowed = new c.CDLL(FIXTURE, { handle: owner._handle });
    assert.equal(borrowed._handle, owner._handle);
    const echo = borrowed.func("fixture_scalar_i32", c.c_int32, [c.c_int32]);
    assert.equal(echo(123), 123);
    borrowed.close();
    // Closing the borrowed wrapper must not unload the module owned by `owner`.
    assert.equal(owner.func("fixture_scalar_i32", c.c_int32, [c.c_int32])(456), 456);
    // As in CPython, an explicit handle 0 is accepted (glibc RTLD_DEFAULT is 0).
    assert.equal(new c.CDLL(FIXTURE, { handle: 0n })._handle, 0n);
  });
});

describe("Library errno accessors", function () {
  it("lib.get_errno() / lib.get_last_error() require the library flag", function () {
    const lib = new c.CDLL(FIXTURE);
    try {
      assert.throws(() => lib.get_errno(), { constructor: Error, message: "Library was not opened with use_errno: true" });
      assert.throws(() => lib.get_last_error(), { constructor: Error, message: "Library was not opened with use_last_error: true" });
    } finally {
      lib.close();
    }
  });

  it("lib.get_errno() reads the thread's ctypes-private errno", function () {
    const lib = new c.CDLL(FIXTURE, { use_errno: true });
    try {
      c.set_errno(17);
      assert.equal(lib.get_errno(), 17);
      assert.equal(lib.get_errno(), c.get_errno());
    } finally {
      c.set_errno(0);
      lib.close();
    }
  });

  it("lib.get_last_error() reads the thread's ctypes-private last error", { skip: process.platform !== "win32" && "Windows only" }, function () {
    const lib = new c.CDLL(FIXTURE, { use_last_error: true });
    try {
      const fn = lib.fixture_scalar_i32;
      fn.argtypes = [c.c_int32];
      c.set_last_error(77);
      assert.equal(fn(1), 1);
      assert.equal(lib.get_last_error(), c.get_last_error());
      c.set_last_error(78);
      assert.equal(lib.get_last_error(), 78);
    } finally {
      c.set_last_error(0);
      lib.close();
    }
  });
});
