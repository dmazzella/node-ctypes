/**
 * Node scheduling, close/release, WeakRef and native-buffer regressions retained
 * from common/test_call_lifetime.js. Shared ownership and reentrant contracts
 * are mirrored in cpython_parity/lifetime/test_call_lifetime.
 * Call state and lifetimes:
 * - concurrent calls of a thread-safe callback from native threads each get
 *   their own result;
 * - a function keeps its library loaded; close() is rejected while calls are
 *   in progress and calls after close() throw;
 * - a function called again from a callback during its own call (reentrancy)
 *   does not overwrite the arguments of the outer call.
 */

import assert from "node:assert";
import { before, after, describe, it } from "node:test";
import v8 from "node:v8";
import vm from "node:vm";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import * as ctypes from "node-ctypes";

const { CDLL, WinDLL, CFUNCTYPE, addressof, byref, callback, threadSafeCallback, readValue, c_int32, c_uint8, c_uint32, c_size_t, c_void_p, c_char_p } = ctypes;

const platform = process.platform;
const LIBC = platform === "win32" ? "msvcrt.dll" : platform === "darwin" ? "libc.dylib" : "libc.so.6";
const FIXTURE = path.join(import.meta.dirname, "..", "..", "build", "fixture", `ctypes_test_fixture${platform === "win32" ? ".dll" : platform === "darwin" ? ".dylib" : ".so"}`);

v8.setFlagsFromString("--expose-gc");
const gc = vm.runInNewContext("gc");

async function collectGarbage() {
  for (let i = 0; i < 10; i++) {
    gc();
    await new Promise((resolve) => setImmediate(resolve));
  }
}

// Starts one native thread per value; each thread calls `cb` once with its
// value and its exit code is the result of the callback.
function nativeThreadRunner() {
  if (platform === "win32") {
    const kernel32 = new WinDLL("kernel32.dll");
    const CreateThread = kernel32.func("CreateThread", c_void_p, [c_void_p, c_size_t, c_void_p, c_void_p, c_uint32, c_void_p]);
    const WaitForSingleObject = kernel32.func("WaitForSingleObject", c_uint32, [c_void_p, c_uint32]);
    const GetExitCodeThread = kernel32.func("GetExitCodeThread", c_int32, [c_void_p, c_void_p]);
    const CloseHandle = kernel32.func("CloseHandle", c_int32, [c_void_p]);
    return {
      makeCallback: (fn) => threadSafeCallback((arg) => fn(Number(arg)), c_uint32, [c_void_p]),
      async run(cb, values) {
        const handles = values.map((value) => CreateThread(null, 0, cb, BigInt(value), 0, null));
        return Promise.all(
          handles.map(async (handle) => {
            await WaitForSingleObject.callAsync(handle, 0xffffffff);
            const code = new c_uint32();
            GetExitCodeThread(handle, byref(code));
            CloseHandle(handle);
            return code.value;
          }),
        );
      },
      close: () => kernel32.close(),
    };
  }
  // glibc < 2.34 exports pthread_* from libpthread only (see test_callbacks.js).
  const pthread = new CDLL(platform === "darwin" ? LIBC : "libpthread.so.0");
  const pthread_create = pthread.func("pthread_create", c_int32, [c_void_p, c_void_p, c_void_p, c_void_p]);
  const pthread_join = pthread.func("pthread_join", c_int32, [c_void_p, c_void_p]);
  return {
    makeCallback: (fn) => threadSafeCallback((arg) => BigInt(fn(Number(arg))), c_void_p, [c_void_p]),
    async run(cb, values) {
      const threads = values.map((value) => {
        const thread = new c_void_p();
        assert.strictEqual(pthread_create(byref(thread), null, cb, BigInt(value)), 0);
        return thread;
      });
      // Joined on worker threads: the main thread must stay free to run the callbacks.
      return Promise.all(
        threads.map(async (thread) => {
          const result = new c_void_p();
          assert.strictEqual(await pthread_join.callAsync(thread.value, byref(result)), 0);
          return Number(result.value ?? 0n);
        }),
      );
    },
    close: () => pthread.close(),
  };
}

describe("threadSafeCallback called concurrently by native threads", function () {
  it("each call gets the result of its own invocation", async function () {
    const runner = nativeThreadRunner();
    const cb = runner.makeCallback((value) => value * 10);
    try {
      const values = [1, 2, 3, 4, 5, 6, 7, 8];
      // The threads all wait at the same time: the callbacks run only when
      // this function yields to the event loop.
      assert.deepStrictEqual(
        await runner.run(cb, values),
        values.map((value) => value * 10),
      );
    } finally {
      cb.release();
      runner.close();
    }
  });

  it("a call whose callback throws returns 0, not the result of another call", async function () {
    const runner = nativeThreadRunner();
    const cb = runner.makeCallback((value) => {
      if (value === 3) throw new Error("expected callback error");
      return value * 10;
    });
    const errors = [];
    cb._callback.setErrorHandler((message) => errors.push(message));
    try {
      assert.deepStrictEqual(await runner.run(cb, [1, 2, 3, 4]), [10, 20, 0, 40]);
      assert.deepStrictEqual(errors, ["expected callback error"]);
    } finally {
      cb.release();
      runner.close();
    }
  });
});

describe("library lifetime", function () {
  it("a function keeps its library loaded", async function () {
    let lib = new CDLL(LIBC);
    const library = new WeakRef(lib._lib);
    const abs = lib.func("abs", c_int32, [c_int32]);
    let unused = new CDLL(LIBC);
    const unusedLibrary = new WeakRef(unused._lib);
    lib = null;
    unused = null;
    await collectGarbage();
    assert.strictEqual(unusedLibrary.deref(), undefined, "a library without functions is collected");
    assert.ok(library.deref(), "the library of a live function is not collected");
    assert.strictEqual(abs(-3), 3);
  });

  it("CFUNCTYPE([name, library]) keeps the library loaded", async function () {
    let lib = new CDLL(LIBC);
    const library = new WeakRef(lib._lib);
    const abs = CFUNCTYPE(c_int32, c_int32)(["abs", lib]);
    lib = null;
    await collectGarbage();
    assert.ok(library.deref());
    assert.strictEqual(abs(-4), 4);
  });

  it("calls after close() throw", async function () {
    const lib = new CDLL(LIBC);
    const abs = lib.func("abs", c_int32, [c_int32]);
    const absPtr = CFUNCTYPE(c_int32, c_int32)(["abs", lib]);
    assert.strictEqual(abs(-1), 1);
    lib.close();
    assert.throws(() => abs(-1), /Library is closed/);
    assert.throws(() => absPtr(-1), /Library is closed/);
    await assert.rejects(abs.callAsync(-1), /Library is closed/);
  });

  it("close() is rejected while a call to one of its functions is running", function () {
    const lib = new CDLL(LIBC);
    const qsort = lib.func("qsort", null, [c_void_p, c_size_t, c_size_t, c_void_p]);
    const values = ctypes.array(c_int32, 2)(2, 1);
    let closeError;
    const compare = callback(
      (a, b) => {
        try {
          lib.close();
        } catch (e) {
          closeError = e;
        }
        return readValue(a, c_int32) - readValue(b, c_int32);
      },
      c_int32,
      [c_void_p, c_void_p],
    );
    try {
      qsort(values, 2, 4, compare);
      assert.match(closeError?.message ?? "", /calls to its functions are in progress/);
      assert.deepStrictEqual([...values], [1, 2]);
      lib.close();
      assert.throws(() => qsort(values, 2, 4, compare), /Library is closed/);
    } finally {
      compare.release();
    }
  });

  it("close() is rejected until callAsync() has completed", async function () {
    const lib = platform === "win32" ? new WinDLL("kernel32.dll") : new CDLL(LIBC);
    const sleep = platform === "win32" ? lib.func("Sleep", null, [c_uint32]) : lib.func("usleep", c_int32, [c_uint32]);
    const pending = sleep.callAsync(platform === "win32" ? 20 : 20000);
    assert.throws(() => lib.close(), /calls to its functions are in progress/);
    await pending;
    lib.close();
    assert.strictEqual(lib.loaded, false);
  });
});

describe("result conversion of asynchronous calls", function () {
  // strchr returns a pointer into the converted string argument: restype and
  // _check_retval_ must read it while the call still owns that copy.
  for (const method of ["callAsync", "callOn"]) {
    it(`${method}: _check_retval_ reads a returned pointer into a string argument before the call releases it`, async function () {
      const libc = new CDLL(LIBC);
      class CheckedPtr extends c_void_p {
        static _check_retval_(value) {
          // Reuses freed native memory of the size of the argument copy.
          for (let i = 0; i < 500; i++) Buffer.allocUnsafeSlow(112).fill(0x58);
          return ctypes.string_at(value.value, 20);
        }
      }
      const strchr = libc.func("strchr", CheckedPtr, [c_char_p, c_int32]);
      const input = "UNIQUE_MARKER_" + "A".repeat(90);
      const executor = method === "callOn" ? new ctypes.Executor() : undefined;
      try {
        for (let i = 0; i < 300; i++) {
          const result = method === "callOn" ? await strchr.callOn(executor, input, 85) : await strchr.callAsync(input, 85);
          assert.strictEqual(result, "UNIQUE_MARKER_AAAAAA");
        }
      } finally {
        await executor?.close();
        libc.close();
      }
    });
  }
});

describe("reentrant calls", function () {
  it("a call from a callback does not overwrite the string arguments of the outer call", function () {
    const libc = new CDLL(LIBC);
    const bsearch = libc.func("bsearch", c_void_p, [c_char_p, c_void_p, c_size_t, c_size_t, c_void_p]);
    const base = Buffer.from("abc");
    let nested = false;
    const inner = [];
    const compare = callback(
      (key, element) => {
        if (!nested) {
          nested = true;
          try {
            inner.push(bsearch("z", base, base.length, 1, compare));
          } finally {
            nested = false;
          }
        }
        return readValue(key, c_uint8) - readValue(element, c_uint8);
      },
      c_int32,
      [c_void_p, c_void_p],
    );
    try {
      const found = bsearch("b", base, base.length, 1, compare);
      assert.ok(inner.length > 0, "the callback called bsearch again");
      assert.ok(inner.every((result) => result === null));
      assert.strictEqual(found - addressof(base), 1n);
    } finally {
      compare.release();
      libc.close();
    }
  });

  it("a reentrant call from an InferVariadic getter does not overwrite SimpleCall string buffers", { skip: !existsSync(FIXTURE) && "native fixture not built" }, function () {
    using lib = new CDLL(FIXTURE);
    // Declare only the first argument so the second goes through SimpleCall's InferVariadic path.
    // The callee must be variadic: on Apple ARM64 extras after a declared prefix go on the stack.
    const fn = lib._lib.func("fixture_first_char_variadic", ctypes.CType.INT32, [ctypes.CType.STRING]);
    let innerResult = -1;
    class ReenteringPtr extends c_void_p {
      get value() {
        innerResult = fn.call("inner", null);
        return null;
      }
    }
    const outerResult = fn.call("outer", new ReenteringPtr());
    assert.strictEqual(innerResult, "i".charCodeAt(0));
    assert.strictEqual(outerResult, "o".charCodeAt(0));
  });
});

describe("threadSafeCallback collected without release()", function () {
  it("releases its thread-safe function, so the process can exit", function () {
    const script = `
      import { threadSafeCallback, c_int32 } from "node-ctypes";
      let cb = threadSafeCallback(() => 0, c_int32, []);
      cb = null;
      for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(() => { globalThis.gc(); resolve(); }, 10));
    `;
    const child = spawnSync(process.execPath, ["--expose-gc", "--input-type=module", "-e", script], {
      cwd: import.meta.dirname,
      timeout: 10000,
      encoding: "utf8",
    });

    assert.strictEqual(child.error, undefined, "the process did not exit (the thread-safe function kept it alive)");
    assert.strictEqual(child.status, 0, child.stderr);
  });
});

describe("converted argument ownership", { skip: !existsSync(FIXTURE) && "native fixture not built" }, function () {
  let lib;
  before(() => {
    lib = new CDLL(FIXTURE);
  });
  after(() => lib.close());

  function bind(binding, symbol, restype, argtypes) {
    if (binding === "func") return lib.func(symbol, restype, argtypes);
    if (binding === "prototype") return CFUNCTYPE(restype, ...argtypes)([symbol, lib]);
    const fn = lib[symbol];
    fn.argtypes = argtypes;
    fn.restype = restype;
    return fn;
  }

  for (const binding of ["func", "attribute", "prototype"]) {
    it(`${binding} retains conversion temporaries before native entry and releases them afterwards`, async function () {
      let owner = Buffer.alloc(4096, 65);
      const weak = new WeakRef(owner);
      await new Promise((resolve) => setImmediate(resolve));
      class Temporary extends c_void_p {
        static from_param() {
          const buffer = owner;
          owner = null;
          return ctypes.cast(ctypes.cast(buffer, c_void_p), ctypes.POINTER(c_uint8));
        }
      }
      class Collect extends c_void_p {
        static from_param() {
          const nested = lib.func("fixture_address", c_size_t, [c_void_p]);
          nested(ctypes.cast(Buffer.alloc(32), c_void_p));
          for (let i = 0; i < 10; i++) gc();
          // Failure stops conversion before C could read the pointer.
          assert.ok(weak.deref(), "the first converted argument lost its owner");
          return null;
        }
      }
      const fn = bind(binding, "fixture_first_char_after", c_int32, [Temporary, Collect]);
      assert.strictEqual(fn(0, null), 65);
      await collectGarbage();
      assert.strictEqual(weak.deref(), undefined, "completed conversions must not leak their owners");
    });
  }

  for (const binding of ["func", "attribute", "prototype"]) {
    for (const mode of ["sync", "async"]) {
      it(`${binding} ${mode}: later conversion failures release owners and allow reuse`, async function () {
        for (const stage of ["from_param", "getter"]) {
          let owner = Buffer.alloc(4096, 65);
          const weak = new WeakRef(owner);
          const sentinel = new RangeError("conversion stopped");
          let fail = true;
          let calls = 0;
          let checks = 0;
          await new Promise(setImmediate);
          class Temporary extends c_void_p {
            static from_param() {
              const buffer = owner;
              owner = null;
              return ctypes.cast(ctypes.cast(buffer, c_void_p), ctypes.POINTER(c_uint8));
            }
          }
          const reject = () => {
            for (let i = 0; i < 4; i++) gc();
            assert.ok(weak.deref(), "the earlier argument must survive until the conversion fails");
            throw sentinel;
          };
          class Later extends c_void_p {
            static from_param(value) {
              if (!fail) return value;
              if (stage === "from_param") return reject();
              return {
                get _as_parameter_() {
                  return reject();
                },
              };
            }
          }
          const fn = bind(binding, "fixture_owner_check", c_int32, [Temporary, Later]);
          const cb = threadSafeCallback(
            () => {
              calls++;
              return 17;
            },
            c_int32,
            [],
          );
          fn.errcheck = (result) => {
            checks++;
            return result;
          };
          try {
            const check = (error) => error instanceof ctypes.ArgumentError && error.cause === sentinel && /argument 2:/.test(error.message);
            if (mode === "async") await assert.rejects(async () => fn.callAsync(0, cb.pointer), check);
            else assert.throws(() => fn(0, cb.pointer), check);
            assert.strictEqual(calls, 0, "C must not invoke its callback after a conversion failure");
            assert.strictEqual(checks, 0);
            await collectGarbage();
            assert.strictEqual(weak.deref(), undefined, "a rejected conversion retained its temporary");
            fail = false;
            owner = Buffer.alloc(4096, 66);
            assert.strictEqual(mode === "async" ? await fn.callAsync(0, cb.pointer) : fn(0, cb.pointer), 17);
            assert.strictEqual(calls, 1);
            assert.strictEqual(checks, 1);
          } finally {
            fn.errcheck = null;
            cb.release();
          }
        }
      });

      it(`${binding} ${mode}: a reentrant getter preserves both calls' temporaries`, async function () {
        const owners = [Buffer.alloc(4096, 65), Buffer.alloc(4096, 66)];
        const references = owners.map((owner) => new WeakRef(owner));
        const addresses = owners.map((owner) => addressof(owner));
        const events = [];
        let nested;
        let fn;
        await new Promise(setImmediate);
        class Temporary extends c_void_p {
          static from_param(index) {
            events.push(`convert ${index}`);
            const buffer = owners[index];
            owners[index] = null;
            return ctypes.cast(ctypes.cast(buffer, c_void_p), ctypes.POINTER(c_uint8));
          }
        }
        class Reenter extends c_void_p {
          static from_param(outer) {
            return {
              get _as_parameter_() {
                events.push(outer ? "outer getter" : "inner getter");
                if (outer) nested = fn(1, false);
                for (let i = 0; i < 4; i++) gc();
                const index = outer ? 0 : 1;
                assert.ok(references[index].deref(), "reentrant conversion lost its active owner");
                assert.strictEqual(readValue(addresses[index], c_uint8), 65 + index);
                return null;
              },
            };
          }
        }
        fn = bind(binding, "fixture_first_char_after", c_int32, [Temporary, Reenter]);
        assert.strictEqual(mode === "async" ? await fn.callAsync(0, true) : fn(0, true), 65);
        assert.strictEqual(nested, 66);
        assert.deepStrictEqual(events, ["convert 0", "outer getter", "convert 1", "inner getter"]);
        await collectGarbage();
        assert.ok(
          references.every((reference) => reference.deref() === undefined),
          "completed reentrant calls retained owners",
        );
      });

      it(`${binding} ${mode}: native callback reentrancy preserves and releases both owners`, async function () {
        const owners = [Buffer.alloc(4096, 65), Buffer.alloc(4096, 66)];
        const references = owners.map((owner) => new WeakRef(owner));
        const addresses = owners.map((owner) => addressof(owner));
        const errors = [];
        const events = [];
        let inside = false;
        await new Promise(setImmediate);
        class Temporary extends c_void_p {
          static from_param(index) {
            events.push(`convert ${index}`);
            const buffer = owners[index];
            owners[index] = null;
            return ctypes.cast(ctypes.cast(buffer, c_void_p), ctypes.POINTER(c_uint8));
          }
        }
        const fn = bind(binding, "fixture_owner_check", c_int32, [Temporary, c_void_p]);
        const cb = threadSafeCallback(
          () => {
            if (inside) {
              events.push("inner callback");
              for (let i = 0; i < 4; i++) gc();
              assert.ok(references[1].deref(), "the nested native call lost its owner");
              return readValue(addresses[1], c_uint8);
            }
            events.push("outer callback");
            inside = true;
            let nested;
            try {
              nested = fn(1, cb.pointer);
            } finally {
              inside = false;
            }
            for (let i = 0; i < 4; i++) gc();
            assert.ok(references[0].deref(), "the nested native call released the outer owner");
            assert.strictEqual(readValue(addresses[0], c_uint8), 65);
            assert.strictEqual(nested, 66);
            return nested + 1;
          },
          c_int32,
          [],
        );
        cb._callback.setErrorHandler((message) => errors.push(message));
        try {
          assert.strictEqual(mode === "async" ? await fn.callAsync(0, cb.pointer) : fn(0, cb.pointer), 67);
          assert.deepStrictEqual(errors, []);
          assert.deepStrictEqual(events, ["convert 0", "outer callback", "convert 1", "inner callback"]);
        } finally {
          cb.release();
        }
        await collectGarbage();
        assert.ok(
          references.every((reference) => reference.deref() === undefined),
          "completed native calls retained owners",
        );
      });
    }
  }

  it("prevents close() while native getters materialize async arguments", async function () {
    const isolated = new CDLL(FIXTURE);
    const type = new ctypes.StructType();
    type.addField("value", ctypes.CType.POINTER);
    const fn = isolated._lib.func("fixture_pointer_value", ctypes.CType.SIZE_T, [type]);
    const owner = Buffer.alloc(32);
    try {
      const result = await fn.callAsync({
        get value() {
          assert.throws(() => isolated.close(), /calls to its functions are in progress/);
          return owner;
        },
      });
      assert.strictEqual(result, addressof(owner));
    } finally {
      isolated.close();
    }
  });

  it("keeps owners until a converted result has passed errcheck", async function () {
    let owner = Buffer.alloc(4096);
    const weak = new WeakRef(owner);
    await new Promise((resolve) => setImmediate(resolve));
    class Temporary extends c_void_p {
      static from_param() {
        const buffer = owner;
        owner = null;
        return ctypes.cast(ctypes.cast(buffer, c_void_p), ctypes.POINTER(c_uint8));
      }
    }
    const fn = lib.func("fixture_address", ctypes.POINTER(c_uint8), [Temporary]);
    fn.errcheck = (result) => {
      for (let i = 0; i < 10; i++) gc();
      assert.ok(weak.deref(), "owner was released before JS errcheck");
      return result.address;
    };
    try {
      assert.strictEqual(typeof fn(0), "bigint");
    } finally {
      fn.errcheck = null;
    }
    await collectGarbage();
    assert.strictEqual(weak.deref(), undefined);
  });

  it("retains queued async arguments, including native by-value and numeric-pointer extensions", { timeout: 12000 }, function () {
    const script = `
          import assert from "node:assert/strict";
          import * as c from "node-ctypes";
          const lib = new c.CDLL(${JSON.stringify(FIXTURE)});
          const system = process.platform === "win32" ? new c.WinDLL("kernel32.dll") : new c.CDLL(${JSON.stringify(LIBC)});
          const sleep = process.platform === "win32"
            ? system.func("Sleep", null, [c.c_uint32])
            : system.func("usleep", c.c_int32, [c.c_uint32]);
          let gateDone = false;
          const gate = sleep.callAsync(process.platform === "win32" ? 2000 : 2000000).then(() => { gateDone = true; });
          const Ptr = c.POINTER(c.c_uint8);
          const address = lib.func("fixture_address", c.c_size_t, [Ptr]);
          const proto = c.CFUNCTYPE(c.c_size_t, Ptr)(["fixture_address", lib]);
          const attribute = lib.fixture_address;
          attribute.argtypes = [Ptr];
          attribute.restype = c.c_size_t;
          const cases = [];
          function queue(name, fn) {
            const owner = Buffer.alloc(4096);
            const pointer = c.cast(c.cast(owner, c.c_void_p), Ptr);
            const expected = c.addressof(owner);
            const promise = fn(pointer).then(result => assert.equal(result, expected, name + " returned another address"));
            cases.push({ name, weak: new WeakRef(owner), promise });
          }
          queue("CDLL pointer", pointer => address.callAsync(pointer));
          queue("prototype pointer", pointer => proto.callAsync(pointer));
          queue("attribute pointer", pointer => attribute.callAsync(pointer));
          function queueCallback() {
            const callback = c.CFUNCTYPE(c.c_int32, c.c_int32)(value => value + 1);
            const address = lib.func("fixture_address", c.c_size_t, [c.c_void_p]);
            cases.push({ name: "callable callback argument", weak: new WeakRef(callback), promise: address.callAsync(callback) });
          }
          queueCallback();
          let convertedWeak;
          class Converted extends c.c_void_p {
            static from_param() {
              const owner = Buffer.alloc(4096);
              convertedWeak = new WeakRef(owner);
              return c.cast(c.cast(owner, c.c_void_p), Ptr);
            }
          }
          const converted = lib.func("fixture_address", c.c_size_t, [Converted]);
          const convertedPromise = converted.callAsync(0);
          cases.push({ name: "from_param result", weak: convertedWeak, promise: convertedPromise });
          const numeric = lib._lib.func("fixture_echo_size_t", c.CType.SIZE_T, [c.CType.SIZE_T]);
          function queueNumeric(kind) {
            const owner = kind === "Buffer" ? Buffer.alloc(4096) : new ArrayBuffer(4096);
            cases.push({ name: kind + " as integer address", weak: new WeakRef(owner), promise: numeric.callAsync(owner) });
          }
          queueNumeric("Buffer");
          queueNumeric("ArrayBuffer");
          const inferred = lib._lib.func("fixture_echo_size_t", c.CType.SIZE_T, []);
          function queueInferred() {
            const owner = Buffer.alloc(4096);
            const value = new c.c_size_t(c.addressof(owner));
            value.owner = owner;
            cases.push({ name: "inferred scalar owner", weak: new WeakRef(owner), promise: inferred.callAsync(value) });
          }
          queueInferred();
          const PointerValue = new c.StructType();
          PointerValue.addField("value", c.CType.POINTER);
          const byValue = lib._lib.func("fixture_pointer_value", c.CType.SIZE_T, [PointerValue]);
          function queueStruct() {
            const owner = Buffer.alloc(4096);
            cases.push({ name: "native object by value", weak: new WeakRef(owner), promise: byValue.callAsync({ value: owner }) });
          }
          queueStruct();
          let fieldWeak;
          const fieldPromise = byValue.callAsync({ get value() {
            const owner = Buffer.alloc(4096); fieldWeak = new WeakRef(owner); return owner;
          } });
          cases.push({ name: "materialized field", weak: fieldWeak, promise: fieldPromise });
          let bufferWeak;
          const bufferPromise = byValue.callAsync({ get _buffer() {
            const owner = Buffer.alloc(4096); bufferWeak = new WeakRef(owner);
            return c.cast(owner, c.c_void_p)._buffer;
          } });
          cases.push({ name: "materialized struct buffer", weak: bufferWeak, promise: bufferPromise });
          const PointerArray = new c.StructType();
          PointerArray.addField("values", new c.ArrayType(c.CType.POINTER, 1));
          const arrayValue = lib._lib.func("fixture_pointer_array_value", c.CType.SIZE_T, [PointerArray]);
          let elementWeak;
          const elements = [];
          Object.defineProperty(elements, "0", { get() {
            const owner = Buffer.alloc(4096); elementWeak = new WeakRef(owner); return owner;
          } });
          const elementPromise = arrayValue.callAsync({ values: elements });
          cases.push({ name: "materialized array element", weak: elementWeak, promise: elementPromise });
          const checked = lib.func("fixture_address", Ptr, [Converted]);
          checked.errcheck = () => {
            for (let i = 0; i < 10; i++) globalThis.gc();
            assert.ok(convertedWeak.deref(), "owner was released before async JS errcheck");
            throw new Error("expected result check failure");
          };
          const rejected = checked.callAsync(0).then(
            () => assert.fail("errcheck must reject"),
            error => assert.match(error.message, /expected result check failure/),
          );
          cases.push({ name: "async result check failure", weak: convertedWeak, promise: rejected });
          for (let i = 0; i < 8; i++) { await new Promise(setImmediate); globalThis.gc(); }
          assert.equal(gateDone, false, "the worker gate must still be pending");
          for (const item of cases) assert.ok(item.weak.deref(), item.name + " was collected while queued");
          await Promise.all([gate, ...cases.map(item => item.promise)]);
          checked.errcheck = null;
          for (let i = 0; i < 10; i++) { await new Promise(setImmediate); globalThis.gc(); }
          for (const item of cases) assert.equal(item.weak.deref(), undefined, item.name + " leaked after completion");
          lib.close(); system.close();
        `;
    const child = spawnSync(process.execPath, ["--expose-gc", "--input-type=module", "-e", script], {
      cwd: import.meta.dirname,
      env: { ...process.env, UV_THREADPOOL_SIZE: "1" },
      timeout: 10000,
      encoding: "utf8",
    });
    assert.strictEqual(child.error, undefined);
    assert.strictEqual(child.status, 0, child.stderr);
  });
});

describe("owners of pointer views", function () {
  const Ptr = ctypes.POINTER(c_int32);
  class Record extends ctypes.Structure {
    static _fields_ = [["p", Ptr]];
  }
  class Value extends ctypes.Union {
    static _fields_ = [["p", Ptr]];
  }
  const Functional = ctypes.struct({ p: Ptr });

  it("a derived pointer snapshots a mutable c_void_p owner's memory", async function () {
    function create() {
      const target = new c_int32(48);
      const owner = ctypes.cast(target._buffer, c_void_p);
      const p = ctypes.cast(owner, Ptr);
      const derived = Ptr.fromAddress(p.address, p);
      owner.value = null;
      return { derived, weak: new WeakRef(target._buffer) };
    }
    let { derived, weak } = create();
    await collectGarbage();
    assert.ok(weak.deref(), "reassigning the owner must not free an existing derived pointer's memory");
    assert.strictEqual(derived[0], 48);
    derived = null;
    await collectGarbage();
    assert.strictEqual(weak.deref(), undefined);
  });

  it("overwriting union pointer storage releases the old owner", async function () {
    class Overlay extends ctypes.Union {
      static _fields_ = [
        ["p", Ptr],
        ["bits", ctypes.c_uint64],
      ];
    }
    function create() {
      const target = new c_int32(42);
      const overlay = new Overlay();
      overlay.p = ctypes.pointer(target);
      return { overlay, weak: new WeakRef(target._buffer) };
    }
    const { overlay, weak } = create();
    await collectGarbage();
    assert.ok(weak.deref());
    overlay.bits = 0n;
    await collectGarbage();
    assert.strictEqual(weak.deref(), undefined);
  });

  it("assignments through address-backed aliases update the owner's references", async function () {
    function assign() {
      const holder = new Record();
      const alias = ctypes.cast(ctypes.cast(holder._buffer, c_void_p), ctypes.POINTER(Record));
      const target = new c_int32(61);
      alias.contents.p = ctypes.pointer(target);
      return { holder, weak: new WeakRef(target._buffer) };
    }
    const { holder, weak } = assign();
    await collectGarbage();
    assert.ok(weak.deref(), "the alias's references must live with the original memory");
    assert.strictEqual(holder.p[0], 61);
    holder.p = null;
    await collectGarbage();
    assert.strictEqual(weak.deref(), undefined);
  });

  it("address-backed pointer slots keep assigned objects until overwritten", async function () {
    function assign() {
      const slots = ctypes.array(Ptr, 1)();
      const p = ctypes.cast(ctypes.cast(slots._buffer, c_void_p), ctypes.POINTER(Ptr));
      const target = new c_int32(73);
      p[0] = ctypes.pointer(target);
      return { slots, weak: new WeakRef(target._buffer) };
    }
    const { slots, weak } = assign();
    await collectGarbage();
    assert.ok(weak.deref(), "the temporary pointer must not own the only reference");
    assert.strictEqual(slots[0][0], 73);
    slots[0] = null;
    await collectGarbage();
    assert.strictEqual(weak.deref(), undefined);
  });

  it("assigning a pointer snapshots its current pointee", async function () {
    function escape() {
      const target = new c_int32(42);
      const p = ctypes.pointer(target);
      const holder = new Record();
      holder.p = p;
      p.contents = new c_int32(7);
      return { holder, weak: new WeakRef(target._buffer) };
    }
    let { holder, weak } = escape();
    await collectGarbage();
    assert.ok(weak.deref(), "repointing the source must not free memory stored in the field");
    assert.strictEqual(holder.p[0], 42);
    holder.p = null;
    await collectGarbage();
    assert.strictEqual(weak.deref(), undefined);
    holder = null;
  });

  const escapedPointer = (kind) => {
    const target = new c_int32(42);
    const weak = new WeakRef(target._buffer);
    const p = ctypes.pointer(target);
    let holder, result;
    if (kind === "array") {
      holder = ctypes.array(Ptr, 1)(p);
      result = holder[0];
      holder[0] = null;
    } else if (kind === "double pointer") {
      holder = ctypes.POINTER(Ptr).fromBuffer(byref(p));
      result = holder[0];
    } else {
      holder = kind === "union" ? new Value() : kind === "functional" ? Functional.create() : new Record();
      holder.p = p;
      result = holder.p;
      holder.p = null;
    }
    return { result, weak };
  };

  it("double pointer keeps the owner snapshot of the element it read", async function () {
    let { result, weak } = escapedPointer("double pointer");
    await collectGarbage();
    assert.ok(weak.deref(), "the pointer's known owner was collected");
    assert.strictEqual(result[0], 42);
    result = null;
    await collectGarbage();
    assert.strictEqual(weak.deref(), undefined, "the escaped pointer retained its owner after collection");
  });

  // As in CPython, a pointer read from a field or an array element is a live
  // view of that slot: clearing the slot makes it NULL, and the slot no longer
  // keeps the previous pointee alive.
  for (const kind of ["structure", "union", "functional", "array"]) {
    it(`${kind} pointer read from a slot follows the slot when it is cleared`, async function () {
      let { result, weak } = escapedPointer(kind);
      assert.throws(() => result[0], { name: "RangeError", message: "NULL pointer access" });
      result = null;
      await collectGarbage();
      assert.strictEqual(weak.deref(), undefined, "the cleared slot retained its previous pointee");
    });
  }

  for (const kind of ["contents", "element", "buffer", "typed array"]) {
    it(`an address-backed ${kind} keeps its pointer's owner`, async function () {
      function escape() {
        const target = new c_int32(37);
        const weak = new WeakRef(target._buffer);
        const p = ctypes.cast(ctypes.cast(target._buffer, c_void_p), Ptr);
        const instance = kind === "element" ? ctypes.POINTER(ctypes.array(c_int32, 1)).fromAddress(p.address, p)[0] : p.contents;
        const result = kind === "buffer" ? instance._buffer.subarray(0) : kind === "typed array" ? new Uint8Array(instance._buffer.buffer) : instance;
        return { result, weak };
      }
      let { result, weak } = escape();
      await collectGarbage();
      assert.ok(weak.deref(), "the borrowed view lost its owner");
      result = null;
      await collectGarbage();
      assert.strictEqual(weak.deref(), undefined);
    });
  }

  it("copying a pointer slot keeps its pointee after the pointer wrapper is collected", async function () {
    function escape() {
      const target = new c_int32(19);
      const p = ctypes.pointer(target);
      return { slot: p.toBuffer(), weak: new WeakRef(target._buffer) };
    }
    let { slot, weak } = escape();
    await collectGarbage();
    assert.ok(weak.deref(), "a pointer-slot buffer must keep the pointee alive");
    slot = null;
    await collectGarbage();
    assert.strictEqual(weak.deref(), undefined);
  });
});

describe("Buffer arguments detached during a native call", function () {
  const N = 256;
  const reversedInts = () => {
    const buf = Buffer.from(new ArrayBuffer(N * 4));
    for (let i = 0; i < N; i++) buf.writeInt32LE(N - i, i * 4);
    return buf;
  };

  it("a synchronous call reports a buffer detached by a callback", function () {
    using libc = new CDLL(LIBC);
    const qsort = libc.func("qsort", ctypes.c_void, [c_void_p, c_size_t, c_size_t, c_void_p]);
    for (const create of [callback, threadSafeCallback]) {
      const buf = reversedInts();
      let calls = 0;
      let moved;
      const compare = create(
        (a, b) => {
          if (++calls === 5) moved = buf.buffer.transfer();
          return readValue(a, c_int32) - readValue(b, c_int32);
        },
        c_int32,
        [c_void_p, c_void_p],
      );
      try {
        assert.throws(() => qsort(buf, N, 4, compare), { message: /^argument 1: memory was detached/ });
        assert.ok(moved.byteLength === N * 4);
      } finally {
        compare.release();
      }
    }
  });

  it("a synchronous call with callbacks that keep their buffers still returns", function () {
    using libc = new CDLL(LIBC);
    const qsort = libc.func("qsort", ctypes.c_void, [c_void_p, c_size_t, c_size_t, c_void_p]);
    const buf = reversedInts();
    const compare = callback((a, b) => readValue(a, c_int32) - readValue(b, c_int32), c_int32, [c_void_p, c_void_p]);
    try {
      qsort(buf, N, 4, compare);
      assert.strictEqual(buf.readInt32LE(0), 1);
    } finally {
      compare.release();
    }
  });

  it("an async call rejects when a buffer argument is detached before it completes", { skip: !existsSync(FIXTURE) && "native fixture not built" }, async function () {
    using fixture = new CDLL(FIXTURE);
    const address = fixture.func("fixture_address", c_size_t, [c_void_p]);
    const views = [(backing) => Buffer.from(backing), (backing) => new Uint32Array(backing), (backing) => new DataView(backing), (backing) => backing];
    for (const view of views) {
      const backing = new ArrayBuffer(16);
      // The result arrives after the synchronous code: the detach always happens during the call.
      const pending = address.callAsync(view(backing));
      backing.transfer();
      await assert.rejects(pending, { message: /^buffer argument: memory was detached/ });
    }
    const kept = new ArrayBuffer(16);
    assert.ok((await address.callAsync(kept)) > 0n);
  });

  it("a view left out of bounds by shrinking its resizable ArrayBuffer is reported like a detached one", { skip: !existsSync(FIXTURE) && "native fixture not built" }, async function () {
    using fixture = new CDLL(FIXTURE);
    // spin 0: callOn never completes inline, so the resize always happens during the call.
    const executor = new ctypes.Executor({ spin: 0 });
    try {
      const address = fixture.func("fixture_address", c_size_t, [c_void_p]);
      const check = fixture.func("fixture_owner_check", c_int32, [c_void_p, c_void_p]);
      const views = [(rab) => new Uint8Array(rab, 8, 8), (rab) => new Uint32Array(rab, 8), (rab) => new DataView(rab, 4, 12), (rab) => new DataView(rab, 12)];
      for (const view of views) {
        for (const call of [(arg) => address.callAsync(arg), (arg) => address.callOn(executor, arg)]) {
          const rab = new ArrayBuffer(16, { maxByteLength: 32 });
          const pending = call(view(rab));
          rab.resize(4);
          await assert.rejects(pending, { message: /^buffer argument: memory was detached/ });
        }
        const rab = new ArrayBuffer(16, { maxByteLength: 32 });
        const shrink = callback(() => (rab.resize(4), 0), c_int32, []);
        try {
          assert.throws(() => check(view(rab), shrink), { message: /^argument 1: memory was detached/ });
        } finally {
          shrink.release();
        }
      }
      // Shrinking or growing that keeps the view in bounds, and empty views, are not errors.
      const rab = new ArrayBuffer(16, { maxByteLength: 32 });
      const tracking = new Uint8Array(rab, 4);
      const pending = address.callAsync(tracking);
      rab.resize(4);
      assert.ok((await pending) > 0n);
      for (const empty of [new Uint8Array(0), new DataView(new ArrayBuffer(8), 8)]) assert.ok((await address.callAsync(empty)) >= 0n);
    } finally {
      executor.close();
    }
  });

  it("a structure passed by value is a copy: detaching its memory during the call is not an error", { skip: !existsSync(FIXTURE) && "native fixture not built" }, async function () {
    using fixture = new CDLL(FIXTURE);
    class Point extends ctypes.Structure {
      static _fields_ = [
        ["x", ctypes.c_int32],
        ["y", ctypes.c_int32],
      ];
    }
    // Synchronous: a callback detaches the memory while the C function runs.
    const reenter = fixture.func("fixture_point_reenter", ctypes.c_int32, [Point, c_void_p]);
    for (const create of [callback, threadSafeCallback]) {
      const point = new Point(3, 4);
      const detach = create(() => void point._buffer.buffer.transfer(), ctypes.c_void, []);
      try {
        assert.strictEqual(reenter(point, detach), 7);
        assert.ok(point._buffer.buffer.detached);
      } finally {
        detach.release();
      }
    }
    // Asynchronous: detached before the call completes, as a fixed argument
    // and before variadic extras.
    const sum = fixture.func("fixture_point_sum", ctypes.c_int32, [Point]);
    const point = new Point(3, 4);
    const pending = sum.callAsync(point);
    point._buffer.buffer.transfer();
    assert.strictEqual(await pending, 7);
    const extra = fixture.fixture_point_sum_extra;
    extra.argtypes = [Point, ctypes.c_int32];
    extra.restype = ctypes.c_int32;
    const first = new Point(1, 2);
    const extraPending = extra.callAsync(first, 1, 10);
    first._buffer.buffer.transfer();
    assert.strictEqual(await extraPending, 13);
  });
});
