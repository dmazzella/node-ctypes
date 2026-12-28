// Retained common/test_errcheck_lifetime.js native handles, GC probes,
// asynchronous snapshots, named JS getters and explicit close/release coverage.
// Public synchronous hook snapshots are mirrored in cpython_parity/lifetime.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import v8 from "node:v8";
import vm from "node:vm";
import * as c from "node-ctypes";

const fixture = path.join(import.meta.dirname, "..", "..", "build", "fixture", `ctypes_test_fixture${process.platform === "win32" ? ".dll" : process.platform === "darwin" ? ".dylib" : ".so"}`);
v8.setFlagsFromString("--expose-gc");
const gc = vm.runInNewContext("gc");
async function collect() {
  for (let i = 0; i < 12; i++) {
    await new Promise((resolve) => setImmediate(resolve));
    gc();
  }
}

describe("errcheck ownership and per-call snapshots", { skip: !existsSync(fixture) && "native fixture not built" }, function () {
  let lib;
  let rawLib;
  before(() => {
    lib = new c.CDLL(fixture);
    rawLib = c.load(fixture);
  });
  after(() => {
    rawLib.close();
    lib.close();
  });

  function bind(library, kind, restype = c.c_int32, argtypes = [c.c_char_p, c.c_void_p], symbol = "fixture_first_char_after") {
    if (kind === "raw")
      return (library instanceof c.Library ? library : rawLib).func(
        symbol,
        restype._type,
        argtypes.map((type) => type._type),
      );
    if (kind === "prototype") return c.CFUNCTYPE(restype, ...argtypes)([symbol, library]);
    if (kind === "attribute") {
      const fn = library[symbol];
      fn.argtypes = argtypes;
      fn.restype = restype;
      return fn;
    }
    return library.func(symbol, restype, argtypes);
  }
  const setCheck = (fn, kind, check) => (kind === "raw" ? fn.setErrcheck(check) : (fn.errcheck = check));
  const invoke = (fn, kind, ...args) => (kind === "raw" ? fn.call(...args) : fn(...args));

  for (const kind of ["func", "attribute", "prototype"]) {
    for (const [mode, checked] of [
      ["sync", false],
      ["sync", true],
      ["async", false],
      ["async", true],
    ]) {
      it(`${kind} ${mode} ${checked ? "checked" : "unchecked"}: a throwing structure _check_retval_ releases owners and allows reuse`, async function (t) {
        const library = new c.CDLL(fixture);
        t.after(() => library.close());
        let owner = Buffer.alloc(4096, 65);
        let reference = new WeakRef(owner);
        let fail = true;
        const sentinel = new Error("structure result hook sentinel");
        let checks = 0;
        await new Promise(setImmediate);
        class Temporary extends c.c_void_p {
          static from_param() {
            const buffer = owner;
            owner = null;
            return c.cast(c.cast(buffer, c.c_void_p), c.POINTER(c.c_uint8));
          }
        }
        class Result extends c.Structure {
          static _fields_ = [
            ["x", c.c_int32],
            ["y", c.c_int32],
          ];
          static _check_retval_(value) {
            assert.deepEqual([value.x, value.y], [7, 8]);
            for (let i = 0; i < 4; i++) gc();
            assert.ok(reference.deref(), "the result hook lost the argument owner");
            if (fail) throw sentinel;
            return value;
          }
        }
        const fn = bind(library, kind, Result, [c.c_int32, c.c_int32, Temporary], "fixture_point_make_tail");
        fn.errcheck = checked
          ? (result, invoked, args) => {
              checks++;
              assert.equal(invoked, fn);
              assert.deepEqual(args, [7, 8, 0]);
              return result;
            }
          : null;
        try {
          if (mode === "async") await assert.rejects(fn.callAsync(7, 8, 0), (error) => error === sentinel);
          else
            assert.throws(
              () => fn(7, 8, 0),
              (error) => error === sentinel,
            );
          assert.equal(checks, 0);
          await collect();
          assert.equal(reference.deref(), undefined, "a throwing result hook retained the argument owner");
          fail = false;
          owner = Buffer.alloc(4096, 65);
          reference = new WeakRef(owner);
          await new Promise(setImmediate);
          const result = mode === "async" ? await fn.callAsync(7, 8, 0) : fn(7, 8, 0);
          assert.ok(result instanceof Result);
          assert.deepEqual([result.x, result.y], [7, 8]);
          assert.equal(checks, checked ? 1 : 0);
          await collect();
          assert.equal(reference.deref(), undefined, "the returned structure retained an unrelated pointer argument");
        } finally {
          fn.errcheck = null;
        }
      });

      const stage = checked ? "errcheck" : "result";
      it(`${kind} ${mode} ${checked ? "checked" : "unchecked"}: ${stage} failures retain owners until rejection and release them afterwards`, async function (t) {
        const library = new c.CDLL(fixture);
        t.after(() => library.close());
        let owner = Buffer.alloc(4096, 65);
        let reference = new WeakRef(owner);
        let fail = true;
        const sentinel = new Error(`${stage} sentinel`);
        const events = [];
        const input = { value: 65 };
        await new Promise(setImmediate);
        class Temporary extends c.c_void_p {
          static from_param(value) {
            assert.equal(value, input);
            const buffer = owner;
            owner = null;
            return c.cast(c.cast(buffer, c.c_void_p), c.POINTER(c.c_uint8));
          }
        }
        class Result extends c.c_int32 {
          static _check_retval_(value) {
            events.push("result");
            assert.equal(value.value, 65);
            for (let i = 0; i < 4; i++) gc();
            assert.ok(reference.deref(), "result conversion lost the argument owner");
            if (fail && stage === "result") throw sentinel;
            return value.value;
          }
        }
        const fn = bind(library, kind, Result, [Temporary, c.c_void_p]);
        fn.errcheck = checked
          ? (result, invoked, args) => {
              events.push("errcheck");
              assert.equal(result, 65);
              assert.equal(invoked, fn);
              assert.deepEqual(args, [input, null]);
              for (let i = 0; i < 4; i++) gc();
              assert.ok(reference.deref(), "errcheck lost the argument owner");
              if (fail && stage === "errcheck") throw sentinel;
              return result;
            }
          : null;
        try {
          if (mode === "async") await assert.rejects(fn.callAsync(input, null), (error) => error === sentinel);
          else
            assert.throws(
              () => fn(input, null),
              (error) => error === sentinel,
            );
          assert.deepEqual(events, stage === "result" ? ["result"] : ["result", "errcheck"]);
          await collect();
          assert.equal(reference.deref(), undefined, "the failed result pipeline retained its argument owner");
          fail = false;
          events.length = 0;
          owner = Buffer.alloc(4096, 65);
          reference = new WeakRef(owner);
          await new Promise(setImmediate);
          assert.equal(mode === "async" ? await fn.callAsync(input, null) : fn(input, null), 65);
          assert.deepEqual(events, checked ? ["result", "errcheck"] : ["result"]);
          await collect();
          assert.equal(reference.deref(), undefined, "reusing the callable retained its new argument owner");
        } finally {
          fn.errcheck = null;
        }
      });
    }
  }

  for (const kind of ["func", "attribute", "prototype", "raw"]) {
    if (kind !== "raw") {
      it(`${kind}: owner probes do not resnapshot hooks or run twice`, function () {
        const fn = bind(lib, kind, c.c_size_t, [c.c_void_p], "fixture_address");
        const buffer = Buffer.alloc(4);
        const address = c.addressof(buffer);
        const prototype = Object.getPrototypeOf(buffer);
        let probes = 0;
        const next = (result, invoked, args) => {
          assert.equal(invoked, fn);
          assert.ok(Array.isArray(args));
          assert.equal(args[0], buffer);
          return result + 1n;
        };
        Object.setPrototypeOf(
          buffer,
          new Proxy(prototype, {
            has(target, prop) {
              if (prop === "_buffer") {
                probes++;
                fn.errcheck = next;
                return true;
              }
              return Reflect.has(target, prop);
            },
          }),
        );
        fn.errcheck = null;
        try {
          assert.equal(fn(buffer), address, "a hook added by an owner probe starts with the next call");
          assert.equal(probes, 1);
          probes = 0;
          assert.equal(fn(buffer), address + 1n);
          assert.equal(probes, 1);
        } finally {
          fn.errcheck = null;
          Object.setPrototypeOf(buffer, prototype);
        }
      });
    }

    it(`${kind}: an abandoned self-referencing hook does not retain the function or library`, async function () {
      function abandon() {
        const library = kind === "raw" ? c.load(fixture) : new c.CDLL(fixture);
        const fn = bind(library, kind);
        const check = (result) => {
          assert.ok(fn);
          assert.ok(library);
          return result;
        };
        setCheck(fn, kind, check);
        assert.equal(invoke(fn, kind, "A", null), 65);
        return [new WeakRef(fn), new WeakRef(fn._ffi ?? fn), new WeakRef(library), new WeakRef(check)];
      }
      const references = abandon();
      await collect();
      assert.ok(references.every((reference) => reference.deref() === undefined));
    });

    if (kind === "func" || kind === "raw") {
      it(`${kind}: errcheck receives the invoked function and replacement affects only the next call`, function () {
        const fn = bind(lib, kind);
        const next = (result, func) => {
          assert.equal(func, fn);
          return 202;
        };
        const old = (result, func) => {
          assert.equal(func, fn);
          return 101;
        };
        let nested;
        const cb = c.callback(
          () => {
            setCheck(fn, kind, next);
            nested = invoke(fn, kind, "B", null);
          },
          null,
          [],
        );
        try {
          for (const text of ["A", "A".repeat(2048)]) {
            setCheck(fn, kind, old);
            assert.equal(invoke(fn, kind, text, cb.pointer), 101);
            assert.equal(nested, 202);
            assert.equal(invoke(fn, kind, "A", null), 202);
          }
        } finally {
          setCheck(fn, kind, null);
          cb.release();
        }
      });
    }

    it(`${kind}: async calls own their original hook, including clearing and adding hooks`, async function () {
      const fn = bind(lib, kind);
      const first = (result, func) => {
        assert.equal(func, fn);
        return 101;
      };
      setCheck(fn, kind, first);
      const pending = fn.callAsync("A", null);
      setCheck(fn, kind, () => 202);
      assert.equal(await pending, 101);
      const clearing = fn.callAsync("A", null);
      setCheck(fn, kind, null);
      assert.equal(await clearing, 202);
      const unchecked = fn.callAsync("A", null);
      setCheck(fn, kind, () => 303);
      assert.equal(await unchecked, 65);
      setCheck(fn, kind, () => {
        throw new Error("original async hook");
      });
      const rejected = fn.callAsync("A", null);
      setCheck(fn, kind, null);
      await assert.rejects(rejected, /original async hook/);
    });

    if (kind === "func") {
      it(`${kind}: snapshots precede from_param and errcheck receives the original argument`, function () {
        let fn;
        const next = () => 202;
        class Adapted extends c.c_char_p {
          static from_param(value) {
            fn.errcheck = next;
            return value.value;
          }
        }
        fn = bind(lib, kind, c.c_int32, [Adapted, c.c_void_p]);
        const input = { value: "A" };
        fn.errcheck = (result, func, args) => {
          assert.equal(func, fn);
          assert.equal(args[0], input);
          return 101;
        };
        try {
          assert.equal(fn(input, null), 101);
          assert.equal(fn(input, null), 202);
          fn.errcheck = null;
          assert.equal(fn(input, null), 65, "an adapter cannot add an errcheck to the call already in progress");
        } finally {
          fn.errcheck = null;
        }
      });
    }
  }

  it("raw hooks are kept alive by their handle and by a running call after removal", async function () {
    const fn = bind(lib, "raw");
    function install() {
      const check = () => 101;
      fn.setErrcheck(check);
      return new WeakRef(check);
    }
    const check = install();
    await collect();
    assert.ok(check.deref());
    await new Promise((resolve) => setImmediate(resolve));
    const cb = c.callback(
      () => {
        fn.setErrcheck(null);
        for (let i = 0; i < 8; i++) gc();
        assert.ok(check.deref(), "the active native call must keep its snapshot");
      },
      null,
      [],
    );
    try {
      assert.equal(fn.call("A", cb.pointer), 101);
    } finally {
      cb.release();
      fn.setErrcheck(null);
    }
    await collect();
    assert.equal(check.deref(), undefined);
  });

  for (const kind of ["func", "raw"]) {
    it(`${kind}: an async snapshot stays alive through native callbacks and is released on completion`, async function () {
      const fn = bind(lib, kind);
      function install() {
        const check = () => 101;
        setCheck(fn, kind, check);
        return new WeakRef(check);
      }
      const reference = install();
      const cb = c.threadSafeCallback(
        () => {
          setCheck(fn, kind, null);
          for (let i = 0; i < 8; i++) gc();
          assert.ok(reference.deref(), "the async worker must own the removed hook");
        },
        null,
        [],
      );
      try {
        assert.equal(await fn.callAsync("A", cb.pointer), 101);
      } finally {
        cb.release();
        setCheck(fn, kind, null);
      }
      await collect();
      assert.equal(reference.deref(), undefined, "the completed worker retained its snapshot");
    });
  }

  it("a raw detached call passes its native handle to errcheck", function () {
    const fn = bind(lib, "raw");
    fn.setErrcheck((result, func) => {
      assert.equal(func, fn);
      return result;
    });
    try {
      const call = fn.call;
      assert.equal(call("A", null), 65);
    } finally {
      fn.setErrcheck(null);
    }
  });

  it("raw hooks remain mutable when the native handle is frozen", function () {
    const fn = bind(lib, "raw");
    Object.freeze(fn);
    fn.setErrcheck(() => 101);
    try {
      assert.equal(fn.call("A", null), 101);
      fn.setErrcheck(() => 202);
      assert.equal(fn.call("A", null), 202);
    } finally {
      fn.setErrcheck(null);
    }
    assert.equal(fn.call("A", null), 65);
  });

  it("a raw slow-path fallback uses the entry snapshot even when an inferred value changes it", function () {
    const fn = rawLib.func("fixture_first_char_after", c.CType.INT32, []);
    class Text extends c.c_char_p {
      get value() {
        fn.setErrcheck(() => 202);
        return "A".repeat(2048);
      }
    }
    fn.setErrcheck(() => 101);
    try {
      assert.equal(fn.call(new Text(), null), 101);
    } finally {
      fn.setErrcheck(null);
    }
  });

  for (const kind of ["func", "prototype"]) {
    it(`${kind}: converted pointer results keep the async hook snapshot`, async function () {
      const fn = bind(lib, kind, c.POINTER(c.c_int32), [c.c_void_p], "fixture_address");
      const target = new c.c_int32(7);
      // c_void_p takes an address: byref(), as CPython (a c_int32 value is rejected).
      const input = c.byref(target);
      fn.errcheck = (result, func, args) => {
        assert.equal(func, fn);
        assert.equal(args[0], input);
        assert.equal(result.address, c.addressof(target));
        return 101;
      };
      const pending = fn.callAsync(input);
      fn.errcheck = () => 202;
      try {
        assert.equal(await pending, 101);
      } finally {
        fn.errcheck = null;
      }
    });
  }

  it("a result constructor cannot replace the hook of its own call", function () {
    let fn;
    class Bits extends c.Union {
      static _fields_ = [
        ["integer", c.c_int32],
        ["real", c.c_float],
      ];
    }
    class Tagged extends c.Structure {
      static _fields_ = [
        ["tag", c.c_int32],
        ["value", Bits],
      ];
      constructor(...args) {
        super(...args);
        fn.errcheck = () => 202;
      }
    }
    fn = lib.func("fixture_tagged_make", Tagged, [c.c_int32, c.c_int32]);
    fn.errcheck = (result, func) => {
      assert.equal(func, fn);
      assert.ok(result instanceof Tagged);
      return 101;
    };
    try {
      assert.equal(fn(0, 7), 101);
    } finally {
      fn.errcheck = null;
    }
  });

  it("invalid hook assignments do not replace a valid hook", function () {
    for (const kind of ["func", "raw"]) {
      const fn = bind(lib, kind);
      setCheck(fn, kind, () => 101);
      try {
        assert.throws(() => setCheck(fn, kind, {}), kind === "raw" ? /errcheck must be a function or null/ : /the errcheck attribute must be callable/);
        assert.equal(invoke(fn, kind, "A", null), 101);
      } finally {
        setCheck(fn, kind, null);
      }
    }
  });

  it("public hooks work with frozen native handles and preserve explicitly configured raw hooks", function () {
    const fn = bind(lib, "func");
    Object.freeze(fn._ffi);
    fn._ffi.setErrcheck(() => 303);
    fn.errcheck = () => 101;
    try {
      assert.equal(fn("A", null), 101);
      assert.equal(fn._ffi.call("A", null), 303);
      fn.errcheck = null;
      assert.equal(fn._ffi.call("A", null), 303);
    } finally {
      fn.errcheck = null;
      fn._ffi.setErrcheck(null);
    }
  });

  it("a public hook on a scalar call replaces rather than composes with a raw hook", function (t) {
    const library = new c.CDLL(fixture);
    t.after(() => library.close());
    const fn = library.func("fixture_scalar_i32", c.c_int32, [c.c_int32]);
    fn._ffi.setErrcheck(() => 303);
    fn.errcheck = (result) => result + 1;
    assert.equal(fn(7), 8);
    assert.equal(fn._ffi.call(7), 303);
  });

  it("keeps the library active during scalar errcheck and _check_retval_ even on reentry", function (t) {
    const library = new c.CDLL(fixture);
    t.after(() => library.close());
    const checkActive = () => assert.throws(() => library.close(), /calls to its functions are in progress/);
    class Result extends c.c_int32 {
      static _check_retval_(n) {
        checkActive();
        return n.value;
      }
    }
    const nested = c.CFUNCTYPE(Result, c.c_int32)(["fixture_scalar_i32", library]);
    const zero = library.fixture_benchmark_zero;
    zero.errcheck = (n) => {
      const result = nested(n);
      checkActive();
      return result;
    };
    assert.equal(zero(), 7);
    assert.equal(nested(8), 8);
    const sentinel = new Error("result check failed");
    zero.errcheck = () => {
      throw sentinel;
    };
    assert.throws(
      () => zero(),
      (error) => error === sentinel,
    );
    library.close();
  });

  it("keeps the library active during callable restype on sync, async and callOn", async function (t) {
    const library = new c.CDLL(fixture);
    const executor = new c.Executor();
    t.after(async () => {
      await executor.close();
      if (library.loaded) library.close();
    });
    const checkActive = () => assert.throws(() => library.close(), /calls to its functions are in progress/);
    const inner = library.func(
      "fixture_scalar_i32",
      (n) => {
        checkActive();
        return n * 2;
      },
      [c.c_int32],
    );
    const outer = library.fixture_benchmark_zero;
    outer.restype = (n) => {
      const result = inner(n);
      checkActive();
      return result;
    };
    assert.equal(outer(), 14);
    assert.equal(await outer.callAsync(), 14);
    assert.equal(await outer.callOn(executor), 14);
    const sentinel = new Error("callable restype failed");
    outer.restype = () => {
      checkActive();
      throw sentinel;
    };
    assert.throws(
      () => outer(),
      (error) => error === sentinel,
    );
    library.close();
  });

  it("checked variadic calls preserve all arguments beyond the inline callback capacity", async function () {
    const fn = lib.func("fixture_variadic_sum", c.c_int32, [c.c_void_p, c.c_int32]);
    const values = [null, 8, 1, 2, 3, 4, 5, 6, 7, 8];
    fn.errcheck = (result, func, args) => {
      assert.equal(func, fn);
      assert.deepEqual(args, values);
      return result;
    };
    try {
      assert.equal(fn(...values), 36);
      assert.equal(await fn.callAsync(...values), 36);
    } finally {
      fn.errcheck = null;
    }
  });

  it("paramflags use their own binding and snapshot the hook before named getters", function () {
    const argtypes = [c.c_int32, c.c_int32, c.POINTER(c.c_int32)];
    const shared = lib.func("fixture_divmod", c.c_int32, argtypes);
    shared.errcheck = () => 303;
    const fn = c.CFUNCTYPE(c.c_int32, ...argtypes).bind(lib, "fixture_divmod", [
      [1, "a"],
      [1, "b"],
      [2, "remainder"],
    ]);
    fn.errcheck = (result, func, args) => {
      assert.equal(result, 3);
      assert.equal(func, fn);
      return args;
    };
    try {
      assert.equal(
        fn({
          get a() {
            fn.errcheck = () => 202;
            return 17;
          },
          b: 5,
        }),
        2,
      );
      assert.equal(fn(17, 5), 202);
      assert.equal(shared(17, 5, new c.c_int32()), 303);
    } finally {
      shared.errcheck = null;
      fn.errcheck = null;
    }
  });

  it("paramflags async calls preserve output instances, hook identity and snapshots", async function () {
    const fn = c.CFUNCTYPE(c.c_int32, c.c_int32, c.c_int32, c.POINTER(c.c_int32)).bind(lib, "fixture_divmod", [
      [1, "a"],
      [1, "b"],
      [2, "remainder"],
    ]);
    fn.errcheck = (result, func, args) => {
      assert.equal(func, fn);
      assert.ok(args[2] instanceof c.c_int32);
      return args;
    };
    const pending = fn.callAsync(17, 5);
    fn.errcheck = () => 202;
    assert.equal(await pending, 2);
    assert.equal(await fn.callAsync(17, 5), 202);
    fn.errcheck = () => {
      throw new Error("output hook failed");
    };
    await assert.rejects(fn.callAsync(17, 5), /output hook failed/);
    fn.errcheck = null;
  });

  it("a nested positional call does not inherit the outer paramflags hook", function () {
    const fn = c.CFUNCTYPE(c.c_int32, c.c_int32).bind(lib, "fixture_scalar_i32", [[1, "x"]]);
    let hooks = 0;
    fn.errcheck = (value, called, args) => {
      assert.equal(++hooks, 1);
      assert.equal(called, fn);
      fn.errcheck = null;
      assert.equal(fn(9), 9);
      return value + args[0];
    };
    assert.equal(fn(5), 10);
    assert.equal(fn(7), 7);
    assert.equal(hooks, 1);
  });

  for (const async of [false, true]) {
    it(`paramflags retain adapter temporaries through ${async ? "async" : "sync"} errcheck`, async function () {
      let owner = Buffer.alloc(4096);
      const reference = new WeakRef(owner);
      await new Promise((resolve) => setImmediate(resolve));
      class Temporary extends c.c_void_p {
        static from_param() {
          const buffer = owner;
          owner = null;
          return c.cast(c.cast(buffer, c.c_void_p), c.POINTER(c.c_uint8));
        }
      }
      const fn = c.CFUNCTYPE(c.c_void_p, Temporary).bind(lib, "fixture_address", [[1, "value"]]);
      fn.errcheck = (result, func) => {
        assert.equal(func, fn);
        for (let i = 0; i < 8; i++) gc();
        assert.ok(reference.deref(), "output processing released argument temporaries too soon");
        return result;
      };
      try {
        const result = async ? await fn.callAsync(0) : fn(0);
        assert.equal(typeof result, "bigint");
      } finally {
        fn.errcheck = null;
      }
      await collect();
      assert.equal(reference.deref(), undefined);
    });
  }

  it("HRESULT validation remains before errcheck for synchronous and async output bindings", async function () {
    const ole = new c.OleDLL(fixture);
    const fn = c.WINFUNCTYPE(c.HRESULT, c.c_int32, c.c_int32, c.POINTER(c.c_int32)).bind(ole, "fixture_divmod", [
      [1, "a"],
      [1, "b"],
      [2, "remainder"],
    ]);
    let checks = 0;
    fn.errcheck = (_result, _func, args) => {
      checks++;
      return args;
    };
    try {
      assert.throws(() => fn(-7, 2), /\[WinError -\d+\] /);
      assert.equal(checks, 0);
      await assert.rejects(fn.callAsync(-7, 2), /\[WinError -\d+\] /);
      assert.equal(checks, 0);
      assert.equal(await fn.callAsync(17, 5), 2);
      assert.equal(checks, 1);
    } finally {
      fn.errcheck = null;
      ole.close();
    }
  });

  // Python: c_void_p passes a str as c_wchar_p, c_char_p as UTF-8 bytes.
  for (const [argtype, read] of [
    [c.c_void_p, c.wstring_at],
    [c.c_char_p, (address) => c.string_at(address).toString()],
  ]) {
    it(`keeps a JS string passed to ${argtype.name} alive across a reentrant errcheck of a library attribute`, function () {
      const own = new c.CDLL(fixture);
      const echo = own.fixture_echo_pointer;
      echo.argtypes = [argtype];
      echo.restype = c.c_void_p;
      let depth = 0;
      const seen = [];
      echo.errcheck = (result, func, args) => {
        assert.equal(func, echo);
        seen.push(args[0].length);
        if (depth++ === 0) func("Z".repeat(20000));
        for (let i = 0; i < 200; i++) Buffer.alloc(4096).fill(0x42);
        return read(result);
      };
      for (const length of [8, 4000]) {
        depth = 0;
        assert.equal(echo("A".repeat(length)), "A".repeat(length));
      }
      assert.deepEqual(seen, [8, 20000, 4000, 20000]);
      echo.errcheck = null;
      assert.equal(typeof echo("x"), "bigint");
      own.close();
    });
  }
});

const LIBC = process.platform === "win32" ? "msvcrt.dll" : process.platform === "darwin" ? "libc.dylib" : "libc.so.6";

describe("errcheck of library attributes and func() cache", function () {
  let libc;
  before(() => {
    libc = process.platform === "win32" ? new c.WinDLL("msvcrt.dll") : new c.CDLL(LIBC);
  });
  after(() => libc.close());

  it("is not shared with functions returned by func()", function () {
    const shared = libc.func("abs", c.c_int, [c.c_int]);
    const abs = libc.abs;
    abs.argtypes = [c.c_int];
    abs.restype = c.c_int;
    abs.errcheck = (result) => -result;
    try {
      assert.equal(abs(-3), -3);
      assert.equal(shared(-3), 3);
      assert.notEqual(shared.errcheck, abs.errcheck);
    } finally {
      abs.errcheck = null;
    }
  });

  it("func() caches functions per name, types and options", function () {
    const a = libc.func("abs", c.c_int, [c.c_int]);
    const b = libc.func("abs", c.c_int, [c.c_int], { abi: "default" });
    assert.equal(libc.func("abs", c.c_int, [c.c_int]), a);
    assert.notEqual(a, b);
    assert.equal(libc.func("abs", c.c_int, [c.c_int], { abi: "default" }), b);
  });
});

describe("callAsync with use_errno / use_last_error", function () {
  it("get_errno() sees the errno of the call, also inside errcheck", { skip: process.platform === "win32" }, async function () {
    const libc = new c.CDLL(LIBC, { use_errno: true });
    try {
      const open = libc.func("open", c.c_int32, [c.c_char_p, c.c_int32]);
      const ENOENT = 2;
      c.set_errno(0);
      let inErrcheck;
      open.errcheck = (result) => {
        inErrcheck = c.get_errno();
        return result;
      };
      assert.equal(await open.callAsync("/path/that/does/not/exist/test.txt", 0), -1);
      assert.equal(inErrcheck, ENOENT);
      assert.equal(c.get_errno(), ENOENT);
      assert.equal(libc.get_errno(), ENOENT);
    } finally {
      libc.close();
    }
  });

  it("get_last_error() sees the GetLastError of the call", { skip: process.platform !== "win32" }, async function () {
    const k32 = new c.WinDLL("kernel32.dll", { use_last_error: true });
    try {
      const LoadLibraryW = k32.func("LoadLibraryW", c.c_void_p, [c.c_wchar_p]);
      c.set_last_error(0);
      assert.equal(await LoadLibraryW.callAsync("C:/NoSuchFile_ABCXYZ_async.dll"), null);
      const err = k32.get_last_error();
      // 126 = ERROR_MOD_NOT_FOUND, 3 = PATH_NOT_FOUND
      assert.ok(err === 126 || err === 3, `unexpected error code: ${err}`);
      assert.equal(c.get_last_error(), err);
    } finally {
      k32.close();
    }
  });
});
