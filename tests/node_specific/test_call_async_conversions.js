// callAsync and callOn convert arguments and results like the synchronous
// call: JS views and native memory are passed in place, conversion errors
// reject the promise with the messages CPython prints, and restypes are
// converted the same way.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import * as c from "node-ctypes";
import { FIXTURE, LIBC, SKIP_WINDOWS_ARM64_VARIADIC_FP } from "../cpython_parity/_support.js";

const needsFixture = { skip: !existsSync(FIXTURE) && "native fixture not built" };

const lib = new c.CDLL(FIXTURE);
const libc = new c.CDLL(LIBC);
const alloc = lib.func("fixture_alloc", c.c_void_p, [c.c_size_t]);
const free = lib.func("fixture_free", null, [c.c_void_p]);
const address = lib.func("fixture_address", c.c_size_t, [c.c_void_p]);
const fill = lib.func("fixture_busy_fill", null, [c.c_void_p, c.c_int32, c.c_size_t, c.c_uint32, c.c_void_p]);

let executor;
before(() => {
  executor = new c.Executor();
});
after(async () => {
  await executor.close();
  lib.close();
  libc.close();
});

// The three ways to run a call: synchronous, libuv pool, Executor.
const runners = {
  sync: (f, ...args) => f(...args),
  callAsync: (f, ...args) => f.callAsync(...args),
  callOn: (f, ...args) => f.callOn(executor, ...args),
};

// Settles a value that must be a Promise: a synchronous throw fails the test.
async function settle(make) {
  const promise = make();
  assert.ok(promise instanceof Promise, "expected a Promise, not a synchronous result");
  try {
    return { value: await promise };
  } catch (error) {
    return { error };
  }
}

describe("asynchronous calls pass memory in place", function () {
  it("makes native writes into a view visible to errcheck and leaves the bytes around it untouched", async function () {
    for (const run of [runners.callAsync, runners.callOn]) {
      const backing = new Uint8Array(16).fill(1);
      const view = backing.subarray(4, 12);
      let seen;
      const checked = libc.func("memset", c.c_void_p, [c.c_void_p, c.c_int, c.c_size_t]);
      checked.errcheck = (result, func, args) => {
        seen = Array.from(args[0]);
        return result;
      };
      const result = await run(checked, view, 7, view.length);
      assert.deepEqual(seen, [7, 7, 7, 7, 7, 7, 7, 7], "errcheck sees the native writes");
      assert.deepEqual(Array.from(backing), [1, 1, 1, 1, 7, 7, 7, 7, 7, 7, 7, 7, 1, 1, 1, 1], "bytes outside the view are untouched");
      // memset returns its argument: the address of the view itself.
      assert.equal(result, c.addressof(Buffer.from(view.buffer, view.byteOffset, view.length)));
    }
  });

  it("passes variadic view arguments in place", async function () {
    const sprintf = libc.sprintf;
    sprintf.argtypes = [c.c_void_p, c.c_char_p];
    sprintf.restype = c.c_int;
    const source = Buffer.from("xyz\0");
    const out = Buffer.alloc(32);
    assert.equal(await sprintf.callAsync(out, "%s-%d", source, new c.c_int(7)), 5);
    assert.equal(out.toString("latin1", 0, 5), "xyz-7");
  });

  it("passes the address of a Buffer or a SharedArrayBuffer view, as the synchronous call", async function () {
    for (const view of [Buffer.alloc(8), new Uint8Array(new SharedArrayBuffer(64), 8, 16)]) {
      const own = BigInt(c.addressof(view));
      assert.equal(BigInt(address(view)), own);
      assert.equal(BigInt(await address.callAsync(view)), own);
      assert.equal(BigInt(await address.callOn(executor, view)), own);
    }
  });

  for (const [mode, run] of Object.entries(runners)) {
    it(`${mode}: passes instances created from an address at that address`, async function () {
      const p = alloc(16);
      try {
        const x = c.c_int32.from_address(p);
        assert.equal(BigInt(await run(address, c.byref(x))), BigInt(p));
        const ints = c.ARRAY(c.c_int32, 4).from_address(p);
        assert.equal(BigInt(await run(address, ints)), BigInt(p));
        // C writes the native memory itself: the instance sees it.
        await run(fill, c.byref(x), 0x11, 4, 0, new Int32Array(1));
        assert.equal(x.value, 0x11111111);
      } finally {
        free(p);
      }
    });
  }
});

describe("asynchronous argument conversions", function () {
  it("marshals mixed narrow and 64-bit integer arguments on fixture_exact_fallback.callAsync", needsFixture, async function () {
    const fn = lib.func("fixture_exact_fallback", c.c_int32, [c.c_int16, c.c_int32, c.c_uint64]);
    assert.equal(await fn.callAsync(-7, 8, 9n), 10);
  });

  it("passes a JS string to c_void_p as wchar_t* and a Buffer as char*", async function () {
    using fixture = new c.CDLL(FIXTURE);
    const wide = fixture.fixture_wstring_length;
    wide.argtypes = [c.c_void_p];
    wide.restype = c.c_size_t;
    assert.equal(wide("héllo"), 5n);
    assert.equal(await wide.callAsync("héllo"), 5n);
    assert.equal(await wide.callOn(executor, "héllo"), 5n);
    const narrow = fixture.fixture_string_length;
    narrow.argtypes = [c.c_void_p];
    narrow.restype = c.c_size_t;
    assert.equal(await narrow.callAsync(Buffer.from("abc\0")), 3n);
  });

  it("passes an untyped JS string as wchar_t* on callAsync and callOn", needsFixture, async function () {
    using fixture = new c.CDLL(FIXTURE);
    const wide = fixture.fixture_wstring_length;
    wide.restype = c.c_size_t;
    assert.equal(wide("héllo"), 5n);
    assert.equal(await wide.callAsync("héllo"), 5n);
    assert.equal(await wide.callOn(executor, "héllo"), 5n);
  });

  it("passes typed and structure extra arguments by value on callAsync and callOn", { skip: needsFixture.skip || SKIP_WINDOWS_ARM64_VARIADIC_FP }, async function () {
    class Point extends c.Structure {
      static _fields_ = [
        ["x", c.c_int32],
        ["y", c.c_int32],
      ];
    }
    // Integral doubles: an inferred type would pass them as ints.
    const sum = lib.func("fixture_variadic_double_sum", c.c_double, [c.c_int32]);
    const points = lib.func("fixture_variadic_point_sum", c.c_int32, [c.c_int32]);
    for (const run of [runners.callAsync, runners.callOn]) {
      assert.equal(await run(sum, 2, new c.c_double(1.0), new c.c_double(2.0)), 3.0);
      assert.equal(await run(points, 2, new Point(1, 2), new Point(3, 4)), 12 + 2 * 34);
    }
  });

  it("applies the extra argument types of a pointer and integer signature to their call only", { skip: needsFixture.skip || SKIP_WINDOWS_ARM64_VARIADIC_FP }, async function () {
    class Point extends c.Structure {
      static _fields_ = [
        ["x", c.c_int32],
        ["y", c.c_int32],
      ];
    }
    const f = lib.func("fixture_pointer_variadic", c.c_double, [c.c_void_p, c.c_int32]);
    assert.equal(f(null, 1, new c.c_double(2.0)), 2.0);
    assert.equal(await f.callAsync(null, 0, 7), 7.0);
    assert.equal(f(null, 2, new Point(3, 4)), 34.0);
    assert.equal(await f.callOn(executor, null, 0, 7), 7.0);
    assert.equal(await f.callOn(executor, null, 1, new c.c_double(2.0)), 2.0);
    assert.equal(await f.callAsync(null, 2, new Point(3, 4)), 34.0);
    assert.equal(f(null, 0, 7), 7.0);
  });

  it("rejects a c_int32 instance for c_void_p and passes a NULL pointer to c_bool as false", async function () {
    const pointerArgument = lib.fixture_address;
    pointerArgument.restype = c.c_size_t;
    pointerArgument.argtypes = [c.c_void_p];
    await assert.rejects((async () => pointerArgument.callAsync(new c.c_int32(1)))(), c.ArgumentError);
    const truth = lib.fixture_scalar_u8;
    truth.restype = c.c_uint8;
    truth.argtypes = [c.c_bool];
    assert.equal(await truth.callAsync(c.POINTER(c.c_int32).create()), 0);
  });

  it("reduces negative pointer arguments modulo the pointer width", needsFixture, async function () {
    const mask = c.sizeof(c.c_void_p) === 8 ? 0xffffffffffffffffn : 0xffffffffn;
    assert.equal(address(-1), mask);
    assert.equal(await address.callAsync(-1), mask);
    await assert.rejects(async () => address.callAsync(1.5), c.ArgumentError);
  });

  it("rejects untyped floats and out-of-range integers", needsFixture, async function () {
    const echo = lib.fixture_scalar_i32;
    echo.restype = c.c_int32;
    assert.equal(await echo.callAsync(-7), -7);
    await assert.rejects(echo.callAsync(2.5), { constructor: c.ArgumentError, message: "argument 1: TypeError: Don't know how to convert parameter 1" });
    await assert.rejects(echo.callAsync(2n ** 64n), { constructor: c.ArgumentError, message: "argument 1: OverflowError: int too long to convert" });
    const sum = lib.func("fixture_variadic_double_sum", c.c_double, [c.c_int32]);
    if (!SKIP_WINDOWS_ARM64_VARIADIC_FP) {
      assert.equal(await sum.callAsync(2, new c.c_double(1.5), new c.c_double(2.25)), 3.75);
    }
    await assert.rejects(sum.callAsync(2, 1.5, 2.25), { constructor: c.ArgumentError, message: "argument 2: TypeError: Don't know how to convert parameter 2" });
    // The fast variadic frame (MRU signature) rejects a float after an int.
    const total = lib.func("fixture_variadic_sum", c.c_int32, [c.c_void_p, c.c_int32]);
    assert.equal(total(null, 2, 3, 4), 7);
    assert.equal(total(null, 2, 3, 4), 7);
    assert.throws(() => total(null, 2, 3, 4.5), { constructor: c.ArgumentError, message: "argument 4: TypeError: Don't know how to convert parameter 4" });
  });

  it("passes a DataView by value for a native structure argument", needsFixture, async function () {
    const point = new c.StructType();
    point.addField("x", c.CType.INT32);
    point.addField("y", c.CType.INT32);
    const sum = lib.func("fixture_point_sum", c.c_int32, [point]);
    const bytes = new ArrayBuffer(8);
    new Int32Array(bytes).set([3, 4]);
    assert.equal(sum(new DataView(bytes)), 7);
    assert.equal(await sum.callAsync(new DataView(bytes)), 7);
  });

  it("names the Python type of a rejected native structure argument", async function () {
    const point = new c.StructType();
    point.addField("x", c.CType.INT32);
    point.addField("y", c.CType.INT32);
    const sum = lib.func("fixture_point_sum", c.c_int32, [point]);
    for (const [value, name] of [
      [5, "int"],
      [5n, "int"],
      [1.5, "float"],
      [null, "NoneType"],
      [undefined, "NoneType"],
      ["x", "str"],
      [true, "bool"],
    ]) {
      const message = `argument 1: TypeError: expected structure instance instead of ${name}`;
      assert.throws(() => sum(value), { constructor: c.ArgumentError, message });
      await assert.rejects(sum.callAsync(value), { constructor: c.ArgumentError, message });
    }
  });

  it("names the Python type of a rejected c_void_p argument", async function () {
    for (const [value, name] of [
      [{}, "dict"],
      [Object.create(null), "dict"],
      [[1, 2], "list"],
    ]) {
      const message = `argument 1: TypeError: '${name}' object cannot be interpreted as ctypes.c_void_p`;
      assert.throws(() => address(value), { constructor: c.ArgumentError, message });
      await assert.rejects(address.callAsync(value), { constructor: c.ArgumentError, message });
    }
  });

  it("names the Python type of a rejected scalar argument", async function () {
    const integer = (name) => `'${name}' object cannot be interpreted as an integer`;
    const real = (name) => `must be real number, not ${name}`;
    const char = (name) => `one character bytes, bytearray, or an integer in range(256) expected, not ${name}`;
    const wchar = (name) => `a unicode character expected, not instance of ${name}`;
    for (const [type, value, text] of [
      [c.c_int32, "s", integer("str")],
      [c.c_int32, null, integer("NoneType")],
      [c.c_int64, undefined, integer("NoneType")],
      [c.c_double, "s", real("str")],
      [c.c_double, null, real("NoneType")],
      [c.c_char, null, char("NoneType")],
      [c.c_char, 1.5, char("float")],
      [c.c_wchar, null, wchar("NoneType")],
      [c.c_wchar, true, wchar("bool")],
    ]) {
      // The conversion fails before the call: the C signature does not matter.
      const f = lib.func("fixture_echo_size_t", c.c_size_t, [type]);
      const message = `argument 1: TypeError: ${text}`;
      assert.throws(() => f(value), { constructor: c.ArgumentError, message });
      await assert.rejects(f.callAsync(value), { constructor: c.ArgumentError, message });
    }
  });
});

describe("callAsync and callOn reject every error raised before the call", function () {
  it("rejects from_param errors as ArgumentError whatever their message says", async function () {
    class Handle extends c.c_int32 {
      static from_param() {
        throw new Error("handle was released by the owner (Library is closed)");
      }
    }
    const own = new c.CDLL(FIXTURE);
    const plain = own.func("fixture_scalar_i32", c.c_int32, [Handle]);
    const attribute = own.fixture_scalar_i32;
    attribute.argtypes = [Handle];
    const flagged = c.CFUNCTYPE(c.c_int32, Handle)(["fixture_scalar_i32", own], [[1, "v"]]);
    for (const fn of [plain, attribute, flagged]) {
      for (const run of [() => fn.callAsync(1), () => fn.callOn(executor, 1)]) {
        const { error } = await settle(run);
        assert.ok(error instanceof c.ArgumentError);
        assert.match(error.message, /released by the owner/);
      }
    }
    own.close();
  });

  it("rejects arity and paramflags binding errors", async function () {
    const own = new c.CDLL(FIXTURE);
    const fn = own.func("fixture_scalar_i32", c.c_int32, [c.c_int32]);
    const flagged = c.CFUNCTYPE(c.c_int32, c.c_int32)(["fixture_scalar_i32", own], [[1, "v"]]);
    assert.ok((await settle(() => fn.callAsync())).error instanceof TypeError);
    for (const run of [() => flagged.callAsync(), () => flagged.callOn(executor), () => flagged.callAsync({ w: 1 }), () => flagged.callOn(executor, 1, 2)]) {
      assert.ok((await settle(run)).error instanceof TypeError);
    }
    own.close();
  });

  it("rejects calls on a closed library and on a released callback", async function () {
    const own = new c.CDLL(FIXTURE);
    const fn = own.func("fixture_scalar_i32", c.c_int32, [c.c_int32]);
    const prototype = c.CFUNCTYPE(c.c_int32, c.c_int32)(["fixture_scalar_i32", own]);
    own.close();
    for (const run of [() => fn.callAsync(1), () => fn.callOn(executor, 1), () => prototype.callAsync(1), () => prototype.callOn(executor, 1)]) {
      assert.match((await settle(run)).error.message, /Library is closed/);
    }
    const callback = c.CFUNCTYPE(c.c_int32, c.c_int32)((value) => value);
    callback.release();
    assert.match((await settle(() => callback.callAsync(1))).error.message, /released/);
  });
});

describe("asynchronous result conversions", function () {
  it("converts a byte-swapped restype like the synchronous call", async function () {
    using own = new c.CDLL(FIXTURE);
    const f = own.fixture_scalar_i32;
    f.argtypes = [c.c_int32];
    f.restype = c.c_int32.__ctype_be__;
    assert.equal(f(1), 16777216);
    assert.equal(await f.callAsync(1), 16777216);
  });

  it("constructs class restypes, also bound and proxied ones, on sync, callAsync and callOn calls", async function () {
    using own = new c.CDLL(FIXTURE);
    class Foo {
      constructor(v) {
        this.v = v;
      }
    }
    const f = own.fixture_scalar_i32;
    f.argtypes = [c.c_int32];
    for (const restype of [Foo, Foo.bind(null), new Proxy(Foo, {})]) {
      f.restype = restype;
      for (const result of [f(-6), await f.callAsync(-6), await f.callOn(executor, -6)]) {
        assert.ok(result instanceof Foo);
        assert.equal(result.v, -6);
      }
    }
    assert.equal(c.CFUNCTYPE(Foo, c.c_int32)(["fixture_scalar_i32", own])(-7).v, -7);
    // A plain function and a native function are called, not constructed.
    f.restype = (x) => x * 2;
    assert.equal(f(-6), -12);
    f.restype = Math.abs;
    assert.equal(f(-6), 6);
    // Built-in classes refuse [[Call]] with "requires 'new'": they are constructed too.
    for (const restype of [Uint8Array, Uint8Array.bind(null), new Proxy(Uint8Array, {})]) {
      f.restype = restype;
      const result = f(6);
      assert.ok(result instanceof Uint8Array);
      assert.equal(result.length, 6);
    }
  });
});
