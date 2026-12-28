import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import * as c from "node-ctypes";

const fixture = path.resolve(import.meta.dirname, "../../build/fixture", `ctypes_test_fixture${process.platform === "win32" ? ".dll" : process.platform === "darwin" ? ".dylib" : ".so"}`);
const size64 = c.sizeof(c.c_size_t) === 8;
const scalars = [
  ["i8", c.c_int8, [-128, -1, 0, 127]],
  ["u8", c.c_uint8, [0, 1, 128, 255]],
  ["i16", c.c_int16, [-32768, -1, 0, 32767]],
  ["u16", c.c_uint16, [0, 1, 32768, 65535]],
  ["i32", c.c_int32, [-2147483648, -1, 0, 2147483647]],
  ["u32", c.c_uint32, [0, 1, 2147483648, 4294967295]],
  ["i64", c.c_int64, [-(1n << 63n), -1n, 0n, (1n << 63n) - 1n]],
  ["u64", c.c_uint64, [0n, 1n << 63n, (1n << 64n) - 1n]],
  ["size", c.c_size_t, size64 ? [0n, (1n << 64n) - 1n] : [0, 4294967295]],
  ["ssize", c.c_ssize_t, size64 ? [-(1n << 63n), (1n << 63n) - 1n] : [-2147483648, 2147483647]],
  ["long", c.c_long, [-2147483648, -1, 0, 2147483647, ...(c.sizeof(c.c_long) === 8 ? [-(1n << 63n), (1n << 63n) - 1n] : [])]],
  ["ulong", c.c_ulong, [0, 1, 2147483648, 4294967295, ...(c.sizeof(c.c_ulong) === 8 ? [1n << 63n, (1n << 64n) - 1n] : [])]],
  ["float", c.c_float, [-0, 1.5, Math.PI, NaN, Infinity, -Infinity]],
  ["double", c.c_double, [-0, Math.PI, NaN, Infinity, -Infinity]],
  ["char", c.c_char, ["\0", "A", "\x7f", "\x80", "\xff"]],
  ["wchar", c.c_wchar, ["\0", "A", "\u00e9", "\u6c34"]],
  ["bool", c.c_bool, [false, true]],
];

describe("Native callback ABI", { skip: !existsSync(fixture) && "native fixture not built" }, () => {
  let lib;
  const callbacks = [];
  beforeEach(() => {
    lib = new c.CDLL(fixture);
  });
  afterEach(() => {
    for (const callback of callbacks.splice(0)) callback.release();
    lib.close();
  });
  function caller(symbol, result, args = []) {
    return lib.func(symbol, result, [c.c_void_p, ...args]);
  }

  for (const safe of [false, true]) {
    describe(safe ? "Thread-safe delivery" : "Creation-thread delivery", () => {
      function make(fn, result, args) {
        const callback = (safe ? c.threadSafeCallback : c.callback)(fn, result, args);
        callbacks.push(callback);
        return callback;
      }

      it("reads explicitly swapped scalar and array fields and promoted names at their effective offsets", async () => {
        const BE = c.c_int32.__ctype_be__;
        const point = caller("fixture_point_callback", c.c_int32, [c.c_int32, c.c_int32]);
        for (const [type, read, expected] of [
          [c.struct({ x: BE, y: c.c_int32 }), (p) => p.x, 0x12345678],
          [c.struct({ x: c.array(BE, 1), y: c.c_int32 }), (p) => p.x[0], 0x12345678],
          [c.struct({ x: c.c_int32, inner: { anonymous: true, type: c.struct({ x: c.c_int32 }) } }), (p) => p.x, 7],
        ]) {
          const cb = make(read, c.c_int32, [type]);
          assert.equal(safe ? await point.callAsync(cb, 0x78563412, 7) : point(cb, 0x78563412, 7), expected);
        }
      });

      it("reports the byte size of a callback array field", async () => {
        const type = c.struct({ values: c.array(c.c_double, 4) });
        const cb = make((p) => c.sizeof(p.values), c.c_double, [type]);
        const invoke = caller("fixture_hfa_f64_4_callback", c.c_double);
        assert.equal(safe ? await invoke.callAsync(cb) : invoke(cb), 32);
      });

      it("wraps a non-null pointer before constructing an earlier struct argument", async () => {
        const trace = [];
        class Point extends c.Structure {
          static _fields_ = [
            ["x", c.c_int32],
            ["y", c.c_int32],
          ];
          constructor() {
            super();
            trace.push("point");
          }
        }
        class Scalar extends c.c_int32 {}
        const pointer = Object.create(c.POINTER(c.c_int32), {
          fromAddress: {
            value(address) {
              trace.push("pointer");
              return c.POINTER(c.c_int32).fromAddress(address);
            },
          },
        });
        const cb = make(
          (p, ptr, n, flag) => {
            trace.push([p.x, p.y, ptr === null ? null : ptr.contents.value, n instanceof Scalar, n.value, flag]);
            return n.value;
          },
          c.c_int32,
          [Point, pointer, Scalar, c.wintypes.VARIANT_BOOL],
        );
        const invoke = caller("fixture_mixed_callback_loop", c.c_int64, [c.c_int32]);
        const result = safe ? await invoke.callAsync(cb, 2) : invoke(cb, 2);
        assert.equal(result, 14n);
        assert.deepEqual(trace, ["pointer", "point", [3, 4, 5, true, 7, true], "point", [3, 4, null, true, 7, false]]);
      });

      // Inside a synchronous call the first callbacks reuse the caller's
      // handle scope; later ones, and callbacks of a nested call, open their own.
      it("runs many callbacks in one call and callbacks of nested calls", () => {
        const loop = caller("fixture_callback_loop", c.c_int64, [c.c_int32]);
        const increment = make((value) => value + 1, c.c_int32, [c.c_int32]);
        assert.equal(loop(increment, 100000), 5000050000n);
        const nested = make((value) => Number(loop(increment, 100)) + value, c.c_int32, [c.c_int32]);
        assert.equal(loop(nested, 200), 1029900n);
      });

      // A Number result of an integer callback is checked before any conversion:
      // outside the int64 range it wraps modulo 2^64, NaN and infinities are errors
      // (zero result, a CallbackError warning, the error recorded).
      it("converts out-of-range and non-finite Number results of integer callbacks", async () => {
        let next = 0;
        const integer = {
          i64: make(() => next, c.c_int64, [c.c_int64]),
          u64: make(() => next, c.c_uint64, [c.c_uint64]),
          i32: make(() => next, c.c_int32, [c.c_int32]),
        };
        const types = { i64: c.c_int64, u64: c.c_uint64, i32: c.c_int32 };
        const results = async (name) => {
          const call = caller(`fixture_callback_${name}`, types[name], [types[name]]);
          const value = name === "i32" ? 0 : 0n;
          return safe ? [call(integer[name], value), await call.callAsync(integer[name], value)] : [call(integer[name], value)];
        };
        for (const [value, i64, u64, i32] of [
          [2 ** 63, -(2n ** 63n), 2n ** 63n, 0],
          [2 ** 64, 0n, 0n, 0],
          [-(2 ** 63), -(2n ** 63n), 2n ** 63n, 0],
          [2 ** 32 + 5, 2n ** 32n + 5n, 2n ** 32n + 5n, 5],
        ]) {
          next = value;
          for (const result of await results("i64")) assert.equal(result, i64, `i64 ${value}`);
          for (const result of await results("u64")) assert.equal(result, u64, `u64 ${value}`);
          for (const result of await results("i32")) assert.equal(result, i32, `i32 ${value}`);
        }
        for (const callback of Object.values(integer)) assert.equal(callback.getLastError(), null);
        for (const value of [NaN, Infinity, -Infinity]) {
          next = value;
          for (const name of ["i64", "u64", "i32"]) {
            for (const result of await results(name)) assert.equal(result, name === "i32" ? 0 : 0n, `${name} ${value}`);
            assert.match(integer[name].getLastError(), /cannot be interpreted as an integer/);
          }
        }
      });

      for (const [name, type, values] of scalars) {
        it(`receives and returns ${name} through an independent C caller`, async () => {
          const received = [];
          const callback = make(
            (value) => {
              received.push(value);
              return value;
            },
            type,
            [type],
          );
          const call = caller(`fixture_callback_${name}`, type, [type]);
          for (const value of values) {
            // long/ulong keep their BigInt representation even when C long is 32 bits.
            const expected = name === "long" || name === "ulong" ? BigInt(value) : name === "float" ? Math.fround(value) : value;
            assert.equal(call(callback, value), expected);
            assert.equal(received.at(-1), expected);
            if (safe) {
              assert.equal(await call.callAsync(callback, value), expected);
              assert.equal(received.at(-1), expected);
            }
          }
        });
      }

      it("supports zero-argument and void callbacks", async () => {
        let calls = 0;
        const empty = make(() => 42, c.c_int32, []);
        const nothing = make(
          () => {
            calls++;
          },
          c.c_void,
          [],
        );
        const callEmpty = caller("fixture_callback_zero", c.c_int32);
        const callVoid = caller("fixture_callback_void", c.c_int32);
        assert.equal(safe ? await callEmpty.callAsync(empty) : callEmpty(empty), 42);
        assert.equal(safe ? await callVoid.callAsync(nothing) : callVoid(nothing), 73);
        assert.equal(calls, 1);
      });

      it("preserves null, raw/typed pointers, strings and wide strings", async () => {
        const buffer = Buffer.alloc(8);
        buffer.writeInt32LE(7);
        const pointer = make((value) => value, c.c_void_p, [c.c_void_p]);
        const callPointer = caller("fixture_callback_pointer", c.c_void_p, [c.c_void_p]);
        assert.equal(safe ? await callPointer.callAsync(pointer, null) : callPointer(pointer, null), null);
        assert.equal(safe ? await callPointer.callAsync(pointer, buffer) : callPointer(pointer, buffer), c.addressof(buffer));
        // A POINTER(T) result type is invalid (CPython): return the address.
        const typed = make(
          (value) => {
            value.contents.value++;
            return c.addressof(value.contents);
          },
          c.c_void_p,
          [c.POINTER(c.c_int32)],
        );
        assert.equal(safe ? await callPointer.callAsync(typed, buffer) : callPointer(typed, buffer), c.addressof(buffer));
        assert.equal(buffer.readInt32LE(), 8);
        for (const [symbol, type] of [
          ["fixture_callback_string", c.c_char_p],
          ["fixture_callback_wstring", c.c_wchar_p],
        ]) {
          const callback = make((value) => (value === null ? null : `${value}!`), type, [type]);
          const call = caller(symbol, type, [type]);
          assert.equal(safe ? await call.callAsync(callback, null) : call(callback, null), null);
          assert.equal(safe ? await call.callAsync(callback, "hello") : call(callback, "hello"), "hello!");
        }
      });

      it("keeps identical callback signatures in independent contexts", async () => {
        const first = make((value) => value + 1, c.c_int32, [c.c_int32]);
        const second = make((value) => value + 2, c.c_int32, [c.c_int32]);
        const call = caller("fixture_callback_i32", c.c_int32, [c.c_int32]);
        assert.notEqual(first.pointer, second.pointer);
        assert.equal(safe ? await call.callAsync(first, 7) : call(first, 7), 8);
        assert.equal(safe ? await call.callAsync(second, 7) : call(second, 7), 9);
        first.release();
        assert.equal(safe ? await call.callAsync(second, 7) : call(second, 7), 9);
      });

      it("receives narrow scalars and independently spilled GP/FP arguments", async () => {
        for (const [symbol, types, values, resultType] of [
          ["fixture_callback_narrow_stack", Array.from({ length: 4 }, () => [c.c_int8, c.c_uint8, c.c_int16, c.c_uint16]).flat(), [-128, 255, -32768, 65535, -1, 128, -2, 32768, -127, 254, -32767, 65534, -3, 129, -4, 32769], c.c_int64],
          ["fixture_callback_mixed_stack", Array.from({ length: 9 }, () => [c.c_int32, c.c_float, c.c_double]).flat(), Array.from({ length: 9 }, (_, i) => [-i - 1, i + 0.25, i + 0.5]).flat(), c.c_double],
          [
            "fixture_callback_narrow_mixed_stack",
            [...Array(8).fill(c.c_int32), ...Array(8).fill(c.c_double), c.c_int8, c.c_uint8, c.c_int16, c.c_uint16, c.c_int8, c.c_uint8, c.c_int16, c.c_uint16, c.c_float, c.c_double],
            [-1, -2, -3, -4, -5, -6, -7, -8, 0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, -128, 255, -32768, 65535, -127, 254, -32767, 65534, 8.25, 9.5],
            c.c_double,
          ],
        ]) {
          const expected = resultType === c.c_int64 ? values.reduce((sum, value, i) => sum + BigInt(value) * BigInt(i + 1), 0n) : values.reduce((sum, value, i) => sum + value * (i + 1), 0);
          const callback = make(
            (...args) => {
              assert.deepEqual(args, values);
              return expected;
            },
            resultType,
            types,
          );
          const call = caller(symbol, resultType);
          assert.equal(safe ? await call.callAsync(callback) : call(callback), expected);
        }
      });

      for (const count of [32, 33]) {
        it(`receives all ${count} arguments of a dense scalar signature`, async () => {
          const values = Array.from({ length: count }, (_, i) => i + 1);
          const expected = BigInt((count * (count + 1)) / 2);
          const callback = make(
            (...args) => {
              assert.deepEqual(args, values);
              return expected;
            },
            c.c_int64,
            Array(count).fill(c.c_int32),
          );
          const call = caller(`fixture_callback_i32_${count}`, c.c_int64);
          assert.equal(safe ? await call.callAsync(callback) : call(callback), expected);
        });
      }

      for (const count of [...Array.from({ length: 16 }, (_, i) => i + 1), 17, 19, 24, 31, 32, 33, 65, 257, 4097]) {
        it(`copies ${count}-byte aggregate arguments from compiled C registers/stack`, async () => {
          const Record = c.struct({ values: c.array(c.c_uint8, count) });
          const expected = Array.from({ length: count }, (_, i) => (i + 1) & 255);
          const checksum = expected.reduce((sum, value, i) => sum + BigInt(value) * BigInt(i + 1), 0n);
          for (const [suffix, prefix] of [
            ["", []],
            ["_stack", [1, 2, 3, 4, 5, 6, 7]],
            ["_stack_leading", [1, 2, 3, 4, 5, 6, 7, 8, -127]],
          ]) {
            let saved;
            const tail = prefix.length ? [-128, 65535] : [];
            const callback = make(
              (...args) => {
                assert.deepEqual(
                  args.slice(0, prefix.length),
                  prefix.map((value, i) => (suffix === "_stack_leading" && i === 8 ? value : BigInt(value))),
                );
                saved = args[prefix.length];
                assert.deepEqual([...saved.values], expected);
                assert.deepEqual(args.slice(prefix.length + 1), tail);
                saved.values[0] = 99;
                return checksum;
              },
              c.c_int64,
              [...Array(prefix.length === 9 ? 8 : prefix.length).fill(c.c_int64), ...(prefix.length === 9 ? [c.c_int8] : []), Record, ...(tail.length ? [c.c_int8, c.c_uint16] : [])],
            );
            const call = caller(`fixture_bytes_${count}_callback${suffix}`, c.c_int64);
            assert.equal(safe ? await call.callAsync(callback) : call(callback), checksum);
            assert.equal(saved.values[0], 99);
          }
        });
      }

      for (const [name, type] of [
        ["f32", c.c_float],
        ["f64", c.c_double],
      ]) {
        for (const count of [1, 2, 3, 4, 5]) {
          it(`receives homogeneous ${name}[${count}] arguments in registers, stack or memory`, async () => {
            const Record = c.struct({ values: c.array(type, count) });
            const expected = Array.from({ length: count }, (_, i) => 1.5 + i / 4);
            const result = expected.reduce((sum, value, i) => sum + value * (i + 1), 0);
            for (const [suffix, prefix] of [
              ["", []],
              ["_stack", [1, 2, 3, 4, 5, 6, 7]],
              ["_stack_full", [1, 2, 3, 4, 5, 6, 7, 8, 0.25]],
            ]) {
              let saved;
              const tail = prefix.length ? [8.25, -9] : [];
              const callback = make(
                (...args) => {
                  assert.deepEqual(args.slice(0, prefix.length), prefix);
                  saved = args[prefix.length];
                  assert.deepEqual([...saved.values], expected);
                  assert.deepEqual(args.slice(prefix.length + 1), tail);
                  return result;
                },
                c.c_double,
                [...Array(prefix.length === 9 ? 8 : prefix.length).fill(c.c_double), ...(prefix.length === 9 ? [c.c_float] : []), Record, ...(tail.length ? [c.c_float, c.c_int32] : [])],
              );
              const call = caller(`fixture_hfa_${name}_${count}_callback${suffix}`, c.c_double);
              assert.equal(safe ? await call.callAsync(callback) : call(callback), result);
              assert.deepEqual([...saved.values], expected);
            }
          });
        }
      }

      it("preserves nested homogeneous layouts and nonaliasing large-aggregate snapshots", async () => {
        const Pair = c.struct({ first: c.c_double, second: c.c_double });
        const Nested = c.struct({ pairs: c.array(Pair, 2) });
        const nested = make(
          (value) => {
            assert.deepEqual(
              [...value.pairs].map((pair) => [pair.first, pair.second]),
              [
                [1.25, 2.5],
                [3.75, 5],
              ],
            );
            return 37.5;
          },
          c.c_double,
          [Nested],
        );
        const callNested = caller("fixture_nested_hfa_callback", c.c_double);
        assert.equal(safe ? await callNested.callAsync(nested) : callNested(nested), 37.5);
        const Record = c.struct({ values: c.array(c.c_uint8, 33) });
        const saved = [];
        const alias = make(
          (first, second, original) => {
            saved.push(first, second);
            assert.notEqual(first, second);
            assert.equal(first.values[0], 7);
            first.values[0] = 99;
            assert.equal(second.values[0], 7);
            assert.equal(c.readValue(original, c.c_uint8), 7);
            second.values[1] = 88;
            assert.equal(first.values[1], 8);
            return 73;
          },
          c.c_int32,
          [Record, Record, c.c_void_p],
        );
        const callAlias = caller("fixture_callback_large_alias", c.c_int32, [c.c_uint8]);
        assert.equal(safe ? await callAlias.callAsync(alias, 7) : callAlias(alias, 7), 73);
        assert.equal(saved[0].values[0], 99);
        assert.equal(saved[1].values[1], 88);
      });

      it("receives 32-byte over-aligned aggregates after an odd stack slot", { skip: process.platform === "win32" && "MSVC cannot pass aggregates aligned beyond 16 bytes by value" }, async () => {
        class OverAligned32 extends c.Structure {
          static _align_ = 32;
          static _fields_ = [
            ["a", c.c_int64],
            ["b", c.c_int64],
            ["c", c.c_int64],
            ["d", c.c_int64],
          ];
        }
        const OverAligned32Def = c.struct({ a: c.c_int64, b: c.c_int64, c: c.c_int64, d: c.c_int64 }, { align: 32 });
        const Bytes24 = c.struct({ values: c.array(c.c_uint8, 24) });
        const call = caller("fixture_overaligned32_callback", c.c_int64, [c.c_int64]);
        for (const Type of [OverAligned32, OverAligned32Def]) {
          const cb = make(
            (a0, a1, a2, a3, a4, a5, a6, a7, odd, v, trio, tail) => {
              assert.deepEqual([a0, a1, a2, a3, a4, a5, a6, a7, odd, tail], [1n, -2n, 3n, -4n, 5n, -6n, 7n, -8n, -19, 12345]);
              assert.deepEqual([v.a, v.b, v.c, v.d], [110n, 120n, 130n, 140n]);
              assert.deepEqual(
                [...trio.values],
                Array.from({ length: 24 }, (_, i) => (100 + i) & 255),
              );
              return 777777n + v.a + v.d + BigInt(trio.values[23]);
            },
            c.c_int64,
            [...Array(8).fill(c.c_int64), c.c_int8, Type, Bytes24, c.c_int32],
          );
          assert.equal(safe ? await call.callAsync(cb, 100n) : call(cb, 100n), 777777n + 110n + 140n + 123n);
        }
      });

      it("receives 16-byte over-aligned single-field structs and single-double unions without register clobbering", async () => {
        const Aligned16Double = c.struct({ d: c.c_double }, { align: 16 });
        const Aligned16Int = c.struct({ x: c.c_int32 }, { align: 16 });
        const Aligned16Union = c.union({ a: c.c_double, b: c.c_double }, { align: 16 });

        let doubleSnapshot;
        const cbD = make(
          (tag, v) => {
            doubleSnapshot = v;
            return tag * 100 + v.d;
          },
          c.c_double,
          [c.c_int32, Aligned16Double],
        );
        const callD = caller("fixture_aligned16_double_callback", c.c_double, [c.c_int32, c.c_double]);
        assert.equal(safe ? await callD.callAsync(cbD, 37, 2.5) : callD(cbD, 37, 2.5), 3702.5);
        if (process.arch === "x64" && process.platform !== "win32") {
          // The trailing NO_CLASS eightbyte was never passed in a register.
          assert.deepEqual([...doubleSnapshot._buffer.subarray(8)], Array(8).fill(0));
        }

        const cbI = make((tag, v) => BigInt(tag) * 1000n + BigInt(v.x), c.c_int64, [c.c_int32, Aligned16Int]);
        const callI = caller("fixture_aligned16_int_callback", c.c_int64, [c.c_int32, c.c_int32]);
        assert.equal(safe ? await callI.callAsync(cbI, 41, 19) : callI(cbI, 41, 19), 41019n);

        const cbU = make((u, gpAfter, fpAfter) => BigInt(Math.trunc(u.a * 10)) + gpAfter * 100n + BigInt(Math.trunc(fpAfter * 1000)), c.c_int64, [Aligned16Union, c.c_int64, c.c_double]);
        const callU = caller("fixture_aligned16_union_double_callback", c.c_int64, [c.c_double, c.c_int64, c.c_double]);
        assert.equal(safe ? await callU.callAsync(cbU, 2.5, 7n, 0.239) : callU(cbU, 2.5, 7n, 0.239), 964n);
      });

      it("dispatches callbacks with more than 16 arguments through the heap scratch path", async () => {
        const argTypes = [...Array(10).fill(c.c_int32), ...Array(10).fill(c.c_double)];
        const cb = make(
          (...vals) => {
            assert.equal(vals.length, 20);
            let sum = 0;
            for (let i = 0; i < 20; i++) sum += vals[i];
            return BigInt(Math.round(sum * 10));
          },
          c.c_int64,
          argTypes,
        );
        const call20 = caller("fixture_callback_20_args", c.c_int64, [c.c_int32]);
        // Ints: 11..20 -> sum = 155; Doubles: 0.5..9.5 -> sum = 50; total = 205 -> *10 = 2050
        assert.equal(safe ? await call20.callAsync(cb, 10) : call20(cb, 10), 2050n);
      });

      it("returns small, mixed, HFA, union, and large sret aggregates by value", async () => {
        class Point extends c.Structure {
          static _fields_ = [
            ["x", c.c_int32],
            ["y", c.c_int32],
          ];
        }
        class Mixed16 extends c.Structure {
          static _fields_ = [
            ["tag", c.c_int32],
            ["value", c.c_double],
          ];
        }
        class Hfa4 extends c.Structure {
          static _fields_ = [["v", c.array(c.c_float, 4)]];
        }
        class Big48 extends c.Structure {
          static _fields_ = [["b", c.array(c.c_uint8, 48)]];
        }
        const PairDef = c.struct({ a: c.c_uint64, b: c.c_uint64 });
        const NumUnion = c.union({ u64: c.c_uint64, f64: c.c_double });

        const invoke = (proto, ptr, ...args) => {
          const fn = proto(ptr);
          return safe ? fn.callAsync(...args) : fn(...args);
        };

        // 1. 8B Structure returning class instance and plain object literal
        const cbPoint = make((x, y) => (x > 0 ? new Point(x * 2, y + 5) : { x: x - 1, y: y * 3 }), Point, [c.c_int32, c.c_int32]);
        const PointProto = c.CFUNCTYPE(Point, c.c_int32, c.c_int32);
        const p1 = await invoke(PointProto, cbPoint.pointer, 7, 10);
        assert.equal(p1.x, 14);
        assert.equal(p1.y, 15);
        const p2 = await invoke(PointProto, cbPoint.pointer, -4, 6);
        assert.equal(p2.x, -5);
        assert.equal(p2.y, 18);

        // 2. 16B mixed GP+SSE struct
        const cbMixed = make((tag, val) => new Mixed16(tag + 10, val * -2.5), Mixed16, [c.c_int32, c.c_double]);
        const MixedProto = c.CFUNCTYPE(Mixed16, c.c_int32, c.c_double);
        const m = await invoke(MixedProto, cbMixed.pointer, 3, 4.5);
        assert.equal(m.tag, 13);
        assert.equal(m.value, -11.25);

        // 3. 16B HFA float[4]
        const cbHfa = make((base) => ({ v: [base, base + 1.5, base + 3.0, base + 4.5] }), Hfa4, [c.c_float]);
        const HfaProto = c.CFUNCTYPE(Hfa4, c.c_float);
        const h = await invoke(HfaProto, cbHfa.pointer, 2.25);
        assert.deepEqual([...h.v], [2.25, 3.75, 5.25, 6.75]);

        // 4. 48B sret struct with multiple arguments (tests hidden gp[0]/x8 sret)
        const cbBig = make(
          (seed, step) => {
            const b = new Big48();
            for (let i = 0; i < 48; i++) b.b[i] = (seed + i * step) & 0xff;
            return b;
          },
          Big48,
          [c.c_uint8, c.c_int32],
        );
        const BigProto = c.CFUNCTYPE(Big48, c.c_uint8, c.c_int32);
        const big = await invoke(BigProto, cbBig.pointer, 9, 3);
        for (let i = 0; i < 48; i++) assert.equal(big.b[i], (9 + i * 3) & 0xff);

        // 5. Functional struct() and union()
        const cbPair = make((a, b) => PairDef.create({ a: a + 1n, b: b ^ 0xffn }), PairDef, [c.c_uint64, c.c_uint64]);
        const PairProto = c.CFUNCTYPE(PairDef, c.c_uint64, c.c_uint64);
        const pair = await invoke(PairProto, cbPair.pointer, 100n, 0x0fn);
        assert.equal(pair.a, 101n);
        assert.equal(pair.b, 0xf0n);

        const cbUnion = make((v) => ({ f64: v }), NumUnion, [c.c_double]);
        const UnionProto = c.CFUNCTYPE(NumUnion, c.c_double);
        const u = await invoke(UnionProto, cbUnion.pointer, 3.5);
        assert.equal(u.f64, 3.5);

        // A real field can have the same name as the historical layout getter.
        const Named = c.struct({ _structDef: c.c_uint64, b: c.c_uint64 });
        const cbId = make(
          (x) => {
            assert.equal(x._structDef, 42n);
            assert.equal(c.sizeof(x), 16);
            assert.equal(c.alignment(x), 8);
            return x;
          },
          Named,
          [Named],
        );
        const PairIdProto = c.CFUNCTYPE(PairDef, PairDef);
        const idOut = await invoke(PairIdProto, cbId.pointer, { a: 42n, b: 99n });
        assert.equal(idOut.a, 42n);
        assert.equal(idOut.b, 99n);

        const nativePair = new c.StructType().addField("a", c.CType.UINT64).addField("b", c.CType.UINT64);
        for (const prototype of [c.CFUNCTYPE, c.WINFUNCTYPE]) {
          assert.throws(() => prototype(nativePair)(() => Buffer.alloc(16)), { name: "TypeError", message: "invalid result type for callback function" });
        }
        const cbNative = make(() => nativePair.create({ a: 42n, b: 99n }), nativePair, []);
        assert.deepEqual(await invoke(c.CFUNCTYPE(PairDef), cbNative.pointer), { a: 42n, b: 99n });

        // 6. Error isolation: wrong return type or thrown exception zeroes all 48 sret bytes
        let capturedError = null;
        const cbBad = make(() => "not a struct", Big48, [c.c_uint8, c.c_int32]);
        cbBad.setErrorHandler((msg) => {
          capturedError = msg;
        });
        const zeroed = await invoke(BigProto, cbBad.pointer, 1, 2);
        assert.match(capturedError, /expected Big48 instance/);
        assert.deepEqual([...zeroed.b], Array(48).fill(0));
      });

      it("refreshes the exact byte range of a DataView returned from native memory", async () => {
        class Source extends c.Structure {
          static _fields_ = [
            ["prefix", c.c_uint32],
            ["x", c.c_uint32],
            ["y", c.c_uint32],
          ];
        }
        const pair = c.struct({ x: c.c_uint32, y: c.c_uint32 });
        const source = new Source(100, 11, 12);
        const alias = Source.from_address(c.addressof(source));
        const bytes = alias._buffer;
        const view = new DataView(bytes.buffer, bytes.byteOffset + 4, 8);
        source.x = 21;
        source.y = 22;
        const cb = make(() => view, pair, []);
        const call = c.CFUNCTYPE(pair)(cb.pointer);
        assert.deepEqual(safe ? await call.callAsync() : call(), { x: 21, y: 22 });
        assert.equal(source.prefix, 100);
      });
    });
  }

  for (const mode of ["ordinary", "thread-safe", "worker"]) {
    // CPython calls the handler through its type (tp_call): an instance-level
    // __call__ is ignored, so own call/apply properties must be ignored too.
    it(`${mode} callbacks invoke the handler directly with exact arity, undefined receiver and C-data arguments`, async () => {
      class Subclassed extends c.c_int32 {}
      for (const type of [c.c_int32, Subclassed]) {
        for (const values of [[], [3], [3, 4], [3, 4, 5], [1, 2, 3, 4, 5, 6, 7, 8, 9]]) {
          const types = values.map(() => type);
          const make = mode === "ordinary" ? c.callback : c.threadSafeCallback;
          const handler = function (...args) {
            assert.equal(this, undefined);
            const received = type === c.c_int32 ? args : args.map((arg) => (assert.ok(arg instanceof Subclassed), arg.value));
            assert.deepEqual(received, values);
            // CPython: an integer result must be an int, not a C-data instance.
            return received.reduce((sum, value) => sum + value, 0);
          };
          handler.call = () => 99;
          handler.apply = () => 99;
          const callback = make(handler, c.c_int32, types);
          const fn = c.CFUNCTYPE(c.c_int32, ...types)(callback.pointer);
          try {
            assert.equal(
              mode === "worker" ? await fn.callAsync(...values) : fn(...values),
              values.reduce((sum, value) => sum + value, 0),
            );
          } finally {
            callback.release();
          }
        }
      }
    });

    it(`${mode} callbacks retain fallback diagnostics for errors without a message`, async () => {
      const make = mode === "ordinary" ? c.callback : c.threadSafeCallback;
      const callback = make(
        () => {
          throw new Error();
        },
        c.c_int8,
        [c.c_int8],
      );
      const fn = lib.func("fixture_callback_i8", c.c_int8, [c.c_void_p, c.c_int8]);
      const errors = [];
      callback.setErrorHandler((message) => errors.push(message));
      const expected = mode === "ordinary" ? "Unknown error in callback" : mode === "worker" ? "Unknown error in thread-safe callback (external thread)" : "Unknown error in thread-safe callback";
      try {
        assert.equal(mode === "worker" ? await fn.callAsync(callback, 7) : fn(callback, 7), 0);
        assert.equal(callback.getLastError(), expected);
        assert.deepEqual(errors, [expected]);
      } finally {
        callback.release();
      }
    });

    it(`${mode} callback return conversion failures zero the result and retain diagnostics`, async () => {
      const make = mode === "ordinary" ? c.callback : c.threadSafeCallback;
      const callback = make(() => function invalidCallbackResult() {}, c.c_uint16, [c.c_uint16]);
      const fn = lib.func("fixture_callback_u16", c.c_uint16, [c.c_void_p, c.c_uint16]);
      callback.setErrorHandler(() => {});
      try {
        assert.equal(mode === "worker" ? await fn.callAsync(callback, 65535) : fn(callback, 65535), 0);
        assert.match(callback.getLastError(), /function.*cannot be interpreted/);
      } finally {
        callback.release();
      }
    });
  }

  it("invalid callback CIFs fail before closure allocation and tolerate partial cleanup", () => {
    for (const Callback of [c.Callback, c.ThreadSafeCallback]) {
      assert.throws(() => new Callback(() => 1, c.CType.INT32, [new c.StructType()]), /Failed to prepare callback CIF/);
    }
  });

  it("repeated release remains idempotent for both callback resource owners", () => {
    for (const [make, Raw] of [
      [c.callback, c.Callback],
      [c.threadSafeCallback, c.ThreadSafeCallback],
    ]) {
      const callback = make((value) => value, c.c_int32, [c.c_int32]);
      assert.equal(typeof callback.pointer, "bigint");
      callback.release();
      callback.release();
      assert.throws(() => callback.pointer, /has been released/);
      const raw = new Raw((value) => value, c.CType.INT32, [c.CType.INT32]);
      assert.equal(raw.getPointer(), raw.pointer);
      raw.release();
      raw.release();
      assert.throws(() => raw.getPointer(), /has been released/);
    }
  });

  it("reports callback pool stats via getCallbackPoolStats()", () => {
    const before = c.getCallbackPoolStats();
    assert.ok(before.capacity > 0);
    assert.equal(before.active + before.reserved + before.retiring + before.free, before.capacity);
    const cb = c.callback((x) => x + 1, c.c_int32, [c.c_int32]);
    try {
      const during = c.getCallbackPoolStats();
      assert.equal(during.active, before.active + 1);
      assert.equal(during.free, before.free - 1);
    } finally {
      cb.release();
    }
    const after = c.getCallbackPoolStats();
    assert.equal(after.active, before.active);
    assert.equal(after.free, before.free);
  });
});
