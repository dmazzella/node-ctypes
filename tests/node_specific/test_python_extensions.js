import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import v8 from "node:v8";
import vm from "node:vm";
import * as ctypes from "node-ctypes";
import { LIBC, SKIP_WINDOWS_ARM64_VARIADIC_FP } from "../cpython_parity/_support.js";

v8.setFlagsFromString("--expose-gc");
const gc = vm.runInNewContext("gc");
if (typeof globalThis.gc !== "function") globalThis.gc = gc;
const { CDLL, Structure, POINTER, pointer, sizeof, CFUNCTYPE, array, c_int, c_char, c_wchar, c_char_p, c_void_p, c_size_t } = ctypes;

describe("JavaScript extensions to the Python-shaped API", function () {
  let libc;
  before(() => {
    libc = new CDLL(LIBC);
  });
  after(() => {
    if (libc) libc.close();
  });
  it("set_last_error returns the previous value", function () {
    const old = ctypes.set_last_error(5);
    assert.strictEqual(ctypes.set_last_error(old), 5);
    assert.strictEqual(ctypes.get_last_error(), old);
  });

  it("Version reports node-ctypes and only the linked aotffi library", function () {
    const { Version } = ctypes;
    assert.strictEqual(Version.toString(), `${Version.major}.${Version.minor}.${Version.patch}`);
    assert.strictEqual(Version.backend, "aot");
    assert.match(Version.aotffi, /^\d+\.\d+\.\d+$/);
    assert.strictEqual("libffi" in Version, false);
  });

  it("rejects values that are not one character", function () {
    for (const [v, message] of [
      ["", "one character bytes, bytearray, or an integer in range(256) expected, not a string of length 0"],
      ["ab", "one character bytes, bytearray, or an integer in range(256) expected, not a string of length 2"],
      [Buffer.from("ab"), "one character bytes, bytearray, or an integer in range(256) expected, not bytes of length 2"],
      [{}, "one character bytes, bytearray, or an integer in range(256) expected, not dict"],
      [256, "integer not in range(256)"],
      [-1, "integer not in range(256)"],
    ]) {
      assert.throws(() => new c_char(v), { name: "TypeError", message });
    }
    for (const [v, message] of [
      ["", "a unicode character expected, not a string of length 0"],
      ["ab", "a unicode character expected, not a string of length 2"],
      [{}, "a unicode character expected, not instance of dict"],
    ]) {
      assert.throws(() => new c_wchar(v), { name: "TypeError", message });
    }
  });

  it("memmove / memset work on bytes of any typed array, DataView or ArrayBuffer", function () {
    const words = new Uint16Array([1, 2, 3, 4]);
    const bytes = new Uint8Array(8);
    ctypes.memmove(bytes, words, 8);
    assert.deepStrictEqual([...new Uint16Array(bytes.buffer)], [1, 2, 3, 4]);
    const doubles = new Float64Array(1);
    ctypes.memmove(new DataView(doubles.buffer), Buffer.from(new Float64Array([1.5]).buffer), 8);
    assert.strictEqual(doubles[0], 1.5);
    const raw = new ArrayBuffer(4);
    ctypes.memset(raw, 0x7f, 2);
    assert.deepStrictEqual([...new Uint8Array(raw)], [0x7f, 0x7f, 0, 0]);
    // Overlapping copy, as C memmove; the count stops at the end of JS memory.
    const ints = array(c_int, 4)(1, 2, 3, 4);
    ctypes.memmove(ints._buffer.subarray(sizeof(c_int)), ints, 3 * sizeof(c_int));
    assert.deepStrictEqual([...ints], [1, 1, 2, 3]);
    const small = new Uint32Array(1);
    ctypes.memset(small, 0xff, 16);
    assert.strictEqual(small[0], 0xffffffff);
  });

  it("struct() accepts a Structure class as anonymous field", function () {
    class P extends Structure {
      static _fields_ = [["x", c_int]];
    }
    const D = ctypes.struct({ id: ctypes.c_uint32, pos: { type: P, anonymous: true } });
    const d = D.create({ id: 1 });
    d.x = 4;
    assert.strictEqual(d.pos.x, 4);
  });

  it("pointer and CFUNCTYPE fields keep their objects alive", { skip: typeof globalThis.gc !== "function" }, function () {
    const FT = CFUNCTYPE(c_int, c_int);
    class S extends Structure {
      static _fields_ = [
        ["f", FT],
        ["p", POINTER(c_int)],
      ];
    }
    const s = new S();
    s.f = FT((x) => x * 2);
    s.p = pointer(new c_int(77));
    for (let i = 0; i < 3; i++) {
      globalThis.gc();
      for (let j = 0; j < 1000; j++) Buffer.alloc(4096, 1);
    }
    assert.strictEqual(s.f(21), 42);
    assert.strictEqual(s.p.contents.value, 77);
  });

  it("SimpleCData instances keep their type beyond argtypes", { skip: SKIP_WINDOWS_ARM64_VARIADIC_FP }, async function () {
    const sprintf = libc.func("sprintf", c_int, [c_char_p, c_char_p]);
    const buf = Buffer.alloc(128);
    sprintf(buf, "%.1f %d %lld|", new ctypes.c_double(2.0), new c_int(-3), new ctypes.c_longlong(1n << 40n));
    assert.strictEqual(buf.toString("latin1", 0, buf.indexOf(0)), "2.0 -3 1099511627776|");
    // node-ctypes also applies the C variadic promotions (Python: ffi_prep_cif_var fails).
    buf.fill(0);
    sprintf(buf, "%.1f %d %c|", new ctypes.c_float(1.5), new ctypes.c_int8(-3), new c_char("Z"));
    assert.strictEqual(buf.toString("latin1", 0, buf.indexOf(0)), "1.5 -3 Z|");
    buf.fill(0);
    await sprintf.callAsync(buf, "%.1f", new ctypes.c_double(3.0));
    assert.strictEqual(buf.toString("latin1", 0, buf.indexOf(0)), "3.0");
    const wcslen = libc.func("wcslen", c_size_t, [ctypes.c_wchar_p]);
    assert.strictEqual(Number(await wcslen.callAsync("a😀b")), ctypes.WCHAR_SIZE === 2 ? 4 : 3);
  });

  it("c_void_p accepts bytes, strings (as wchar_t *) and typed arrays", function () {
    const memcpy = libc.memcpy;
    memcpy.restype = c_void_p;
    memcpy.argtypes = [c_void_p, c_void_p, c_size_t];
    const dst = Buffer.alloc(3);
    memcpy(dst, Buffer.from("abc"), 3);
    assert.strictEqual(dst.toString(), "abc");
    // As CPython's c_void_p.from_param(str), a string is a c_wchar_p.
    const wide = Buffer.alloc(8);
    memcpy(wide, "ab", 8);
    assert.deepStrictEqual(wide.subarray(0, 2 * ctypes.sizeof(ctypes.c_wchar)), Buffer.from(ctypes.sizeof(ctypes.c_wchar) === 2 ? "a\0b\0" : "a\0\0\0b\0\0\0", "latin1"));
    const floats = new Float32Array(2);
    memcpy(floats, new Float32Array([1.5, 2.5]), 8);
    assert.deepStrictEqual([...floats], [1.5, 2.5]);
  });

  it("from_param of a simple type returns an instance of the type (CPython: a cparam object)", function () {
    const converted = ctypes.c_int32.from_param(42);
    assert.ok(converted instanceof ctypes.c_int32);
    assert.strictEqual(converted.value, 42);
  });
});
