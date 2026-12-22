import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import v8 from "node:v8";
import vm from "node:vm";
import * as c from "node-ctypes";
import { activeArgumentOwners, activeOwnerStack } from "../../lib/protocol/parameters.js";
import { FIXTURE, LIBC } from "../cpython_parity/_support.js";

v8.setFlagsFromString("--expose-gc");
const gc = vm.runInNewContext("gc");

describe("Scalar argument storage", function () {
  let library;
  beforeEach(() => {
    library = new c.CDLL(FIXTURE);
  });
  afterEach(() => {
    library.close();
    assert.equal(activeOwnerStack.length, 0);
    assert.equal(activeArgumentOwners.size, 0);
  });

  const types = [c.c_uint64, c.c_uint64, c.c_uint64, c.c_uint64];
  const data = () => [1n, 2n, 3n, 4n].map((value) => new c.c_uint64(value));
  const bind = () => library.func("fixture_exact_u64_four", c.c_uint64, types);

  it("ignores public value getters through func, attributes and prototypes", function () {
    for (const binding of ["func", "attribute", "prototype"]) {
      let fn;
      if (binding === "attribute") {
        fn = library.fixture_exact_u64_four;
        fn.argtypes = types;
        fn.restype = c.c_uint64;
      } else {
        fn = binding === "func" ? bind() : c.CFUNCTYPE(c.c_uint64, ...types)(["fixture_exact_u64_four", library]);
      }
      const values = data();
      Object.defineProperty(values[0], "value", {
        get() {
          throw new Error("public value getter must not run");
        },
      });
      assert.equal(fn(...values), 4n);
    }
  });

  it("preserves primitives, original errcheck arguments, adapters and async calls", async function () {
    const fn = bind();
    const values = data();
    assert.equal(fn(1n, 2n, 3n, 4n), 4n);
    assert.equal(fn(values[0], 2n, 3n, 4n), 4n);
    fn.errcheck = (result, invoked, args) => {
      assert.equal(invoked, fn);
      assert.deepEqual(args, values);
      return result;
    };
    assert.equal(fn(...values), 4n);
    assert.equal(await fn.callAsync(...values), 4n);
    fn.errcheck = null;
    assert.equal(await fn.callAsync(...values), 4n);
    assert.equal(fn(values[0], { _as_parameter_: values[1] }, values[2], values[3]), 4n);
  });

  it("copies each scalar before the next adapter getter and recovers after failure", function () {
    const fn = bind();
    const values = data();
    assert.throws(() => {
      values[1]._buffer = Buffer.alloc(8);
    }, TypeError);
    let fail = true;
    let reads = 0;
    const sentinel = new Error("storage sentinel");
    const adapter = {
      get _as_parameter_() {
        reads++;
        values[0].value = 8n;
        if (fail) throw sentinel;
        return values[1];
      },
    };
    assert.throws(
      () => fn(values[0], adapter, values[2], values[3]),
      (error) => error.cause === sentinel,
    );
    assert.equal(activeOwnerStack.length, 0);
    fail = false;
    values[0].value = 1n;
    assert.equal(fn(values[0], adapter, values[2], values[3]), 4n);
    assert.equal(values[0].value, 8n);
    assert.equal(reads, 2);
  });

  it("keeps native errcheck values stable during reentry", function () {
    const fn = bind();
    let nested = false;
    const values = data();
    fn._ffi.setErrcheck((result, invoked, args) => {
      assert.equal(invoked, fn._ffi);
      if (nested) {
        assert.deepEqual(args, [2n, 4n, 0n, 0n]);
        return result;
      }
      assert.deepEqual(args, [1n, 2n, 3n, 4n]);
      values[0].value = 99n;
      nested = true;
      return fn(new c.c_uint64(2n), new c.c_uint64(4n), new c.c_uint64(0n), new c.c_uint64(0n)) ^ result;
    });
    assert.equal(fn(...values), 2n);
  });

  it("supports C callback reentry while collecting garbage", function () {
    const outer = library.func("fixture_u64_pair_callback", c.c_uint64, [c.c_void_p, c.c_uint64, c.c_uint64]);
    const inner = bind();
    const values = data();
    const callback = c.callback(
      (first, second) => {
        gc();
        return inner(...values) ^ first ^ second;
      },
      c.c_uint64,
      [c.c_uint64, c.c_uint64],
    );
    try {
      assert.equal(outer(callback, new c.c_uint64(1n), new c.c_uint64(8n)), 13n);
    } finally {
      callback.release();
    }
  });

  it("preserves aliases, resized buffers and constructor-free views", function () {
    const fn = bind();
    const value = new c.c_uint64(1n);
    const bytes = value._buffer;
    bytes.writeBigUInt64LE(7n);
    assert.equal(value.value, 7n);
    value.value = 9n;
    assert.equal(bytes.readBigUInt64LE(), 9n);
    assert.equal(fn(value, 2n, 3n, 4n), 12n);
    c.resize(value, 16);
    value.value = 1n;
    assert.equal(fn(value, 2n, 3n, 4n), 4n);
    assert.equal(bytes.readBigUInt64LE(), 9n);
    class Derived extends c.c_uint64 {
      constructor() {
        throw new Error("constructor must not run");
      }
    }
    const view = Derived.from_buffer(value);
    assert.equal(view.value, 1n);
    view.value = 7n;
    assert.equal(value.value, 7n);
    assert.equal(fn(value, 2n, 3n, 4n), 2n);
  });

  it("seals built-in scalar codecs while preserving subclass value overrides", function () {
    for (const key of ["_size", "_type", "_reader", "_writer", "_readerBE", "_writerBE"]) {
      const desc = Object.getOwnPropertyDescriptor(c.c_uint64, key);
      assert.equal(desc.writable, false);
      assert.equal(desc.configurable, false);
    }
    assert.throws(() => {
      c.c_uint64._reader = () => 99n;
    }, TypeError);
    class CustomU64 extends c.c_uint64 {
      get value() {
        return super.value + 98n;
      }
      set value(v) {
        super.value = v;
      }
    }
    const first = new CustomU64(1n);
    assert.equal(first.value, 99n);
    const fn = bind();
    const values = [first, new CustomU64(2n), new CustomU64(3n), new CustomU64(4n)];
    assert.equal(fn(...values), 4n);
  });

  it("preserves logical swapped-view values and refreshes mirrors", function () {
    class Value extends c.c_uint64 {}
    class Record extends c.BigEndianStructure {
      static _fields_ = [["value", Value]];
    }
    const record = new Record();
    record.value = 5n;
    // As in CPython, a field of a byte-swapped layout is a Value_be instance:
    // a Value argument rejects it, a Value_be argument takes its logical value.
    const fn = c.CFUNCTYPE(c.c_uint64, Value)(["fixture_scalar_u64", library]);
    assert.throws(() => fn(record.value), { name: "ArgumentError", message: "argument 1: TypeError: 'Value_be' object cannot be interpreted as an integer" });
    const swapped = c.CFUNCTYPE(c.c_uint64, Value.__ctype_be__)(["fixture_scalar_u64", library]);
    assert.equal(swapped(record.value), 5n);
    const source = new c.c_uint64(7n);
    const view = c.c_uint64.from_address(c.addressof(source));
    source.value = 9n;
    assert.equal(bind()(view, new c.c_uint64(2n), new c.c_uint64(3n), new c.c_uint64(4n)), 12n);
  });
});

describe("Scalar argument and result conversions", { skip: !existsSync(FIXTURE) && "native fixture not built" }, function () {
  let library;
  before(() => {
    library = new c.CDLL(FIXTURE);
  });
  after(() => library.close());

  it("reads same-class SimpleCData instances natively and keeps the JS rules for other classes", async function () {
    const f = library.fixture_scalar_i32;
    f.argtypes = [c.c_int32];
    f.restype = c.c_int32;
    class MyInt extends c.c_int32 {}
    assert.equal(f(new c.c_int32(5)), 5);
    assert.equal(f(new c.c_int32(-7)), -7);
    // A subclass is not read natively (its accessors may differ).
    assert.equal(f(new MyInt(5)), 5);
    assert.throws(() => f(new c.c_int16(3)), { name: "ArgumentError", message: "argument 1: TypeError: 'c_int16' object cannot be interpreted as an integer" });
    assert.throws(() => f(new c.c_double(1)), { name: "ArgumentError" });
    assert.equal(await f.callAsync(new c.c_int32(8)), 8);
    const g = library.fixture_scalar_i64;
    g.argtypes = [c.c_int64];
    g.restype = c.c_int64;
    assert.equal(g(new c.c_int64(-(2n ** 40n))), -(2n ** 40n));
    const d = library.fixture_scalar_double;
    d.argtypes = [c.c_double];
    d.restype = c.c_double;
    assert.equal(d(new c.c_double(1.5)), 1.5);
    // errcheck still sees the original instance.
    let seen;
    f.errcheck = (result, func, args) => {
      seen = args[0];
      return result;
    };
    const instance = new c.c_int32(4);
    assert.equal(f(instance), 4);
    assert.equal(seen, instance);
    f.errcheck = null;
  });

  it("returns every scalar kind from the direct entry of an int32 signature", function () {
    const expect = [
      ["fixture_scalar_i32", c.c_uint32, -1, 4294967295],
      ["fixture_widen_i64", c.c_int64, -1, -1n],
      ["fixture_widen_u64", c.c_uint64, -1, 2n ** 64n - 1n],
      ["fixture_narrow_u8", c.c_uint8, -1, 255],
      ["fixture_narrow_i16", c.c_int16, 65535, -1],
      ["fixture_narrow_bool", c.c_bool, 2, true],
      ["fixture_narrow_bool", c.c_bool, 0, false],
    ];
    for (const [symbol, restype, input, output] of expect) {
      const f = library.func(symbol, restype, [c.c_int32]);
      for (let i = 0; i < 3; i++) assert.strictEqual(f(input), output);
      assert.strictEqual(f(0x100000000n + BigInt(input >>> 0)), output);
      assert.strictEqual(f({ _as_parameter_: input }), output);
      assert.throws(() => f(1.5), { constructor: c.ArgumentError, message: /^argument 1: TypeError: 'float' object cannot be interpreted as an integer/ });
    }
    const pointer = library.func("fixture_scalar_i32", c.c_void_p, [c.c_int32]);
    assert.strictEqual(pointer(0), null);
    assert.strictEqual(pointer(16), 16n);
  });

  it("passes NaN to a c_bool parameter as true on the direct entry, the generic call and callAsync", async function () {
    const unary = library.func("fixture_scalar_bool", c.c_bool, [c.c_bool]);
    assert.strictEqual(unary(NaN), true);
    assert.strictEqual(await unary.callAsync(NaN), true);
    const bits = library.func("fixture_bool_bits", c.c_uint8, [c.c_int32, c.c_int32]);
    assert.equal(bits(1, 0), 1);
    const both = library.func("fixture_promote_bool", c.c_int32, [c.c_bool]);
    assert.equal(both(NaN), 1);
    assert.equal(both(0), 0);
    const truth = library.func("fixture_scalar_u8", c.c_uint8, [c.c_bool]);
    assert.equal(await truth.callAsync(NaN), 1);
  });

  it("c_bool takes the Python truth value of Buffers and JS arrays", function () {
    assert.equal(new c.c_bool(Buffer.alloc(0)).value, false);
    assert.equal(new c.c_bool(Buffer.alloc(1)).value, true);
    assert.equal(new c.c_bool([]).value, false);
    assert.equal(new c.c_bool([0]).value, true);
    assert.equal(new c.c_bool(c.create_string_buffer(0)).value, false);
  });

  it("c_bool reads the current bytes of mirrored native memory", function () {
    const script = `
      import * as c from "node-ctypes";
      const libc = new c.CDLL(${JSON.stringify(LIBC)});
      const malloc = libc.malloc; malloc.restype = c.c_void_p; malloc.argtypes = [c.c_size_t];
      const memset = libc.memset; memset.restype = c.c_void_p; memset.argtypes = [c.c_void_p, c.c_int, c.c_size_t];
      const free = libc.free; free.restype = null; free.argtypes = [c.c_void_p];
      const lib = new c.CDLL(${JSON.stringify(FIXTURE)});
      const truth = lib.fixture_scalar_u8; truth.restype = c.c_uint8; truth.argtypes = [c.c_bool];
      const p = malloc(8);
      memset(p, 0, 8);
      const x = c.c_int32.from_address(p);
      const before = x.value;
      memset(p, 1, 4);
      const out = [c.EXTERNAL_BUFFERS, before, truth(x), new c.c_bool(x).value, c.c_bool.from_param(x).value];
      free(p);
      console.log(JSON.stringify(out));
    `;
    const child = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
      cwd: import.meta.dirname,
      env: { ...process.env, NODE_CTYPES_NO_EXTERNAL_BUFFERS: "1" },
      encoding: "utf8",
      timeout: 20000,
    });
    assert.equal(child.status, 0, child.stderr);
    assert.deepEqual(JSON.parse(child.stdout.trim()), [false, 0, 1, true, true]);
  });

  it("c_char_p copies an assigned Buffer up to its terminator, as Python bytes", function () {
    const source = Buffer.alloc(64, 0x41);
    const value = new c.c_char_p(source);
    assert.equal(value.value, "A".repeat(64));
    source.fill(0x42);
    assert.equal(value.value, "A".repeat(64));
    class Record extends c.Structure {
      static _fields_ = [["s", c.c_char_p]];
    }
    const record = new Record();
    record.s = Buffer.from("ab\0cd", "latin1");
    assert.equal(record.s, "ab");
    assert.throws(() => {
      record.s = c.byref(new c.c_int32(1));
    }, TypeError);
  });
});
