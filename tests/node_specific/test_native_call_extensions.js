/**
 * Calls into tests/fixtures/ctypes_test_fixture.c (built into build/fixture/
 * by `npm run build:test-fixture`, run automatically by `npm test`):
 * - array parameters are passed by address, as in C and Python;
 * - structures by value with bit fields, a base class, `_align_` and arrays
 *   of structures, both as arguments and results;
 * - errcheck of a function with paramflags;
 * - reentrant calls (also variadic) from a callback;
 * - use_errno swaps the private errno copy with the system errno.
 *
 * Retained from common/test_native_fixture.js for CDLL.func(), Buffer/POJO
 * conversions, overridable functional helpers and worker-thread regressions.
 * Shared public contracts live in cpython_parity/calls/test_native_calls.
 */

import assert from "node:assert";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { before, after, describe, it } from "node:test";
import v8 from "node:v8";
import vm from "node:vm";
import * as ctypes from "node-ctypes";

const { CDLL, CFUNCTYPE, Structure, ArgumentError, POINTER, addressof, array, callback, sizeof, alignment, c_int8, c_uint8, c_int32, c_uint32, c_size_t, c_void_p, c_char_p } = ctypes;

const FIXTURE = path.join(import.meta.dirname, "..", "..", "build", "fixture", `ctypes_test_fixture${process.platform === "win32" ? ".dll" : process.platform === "darwin" ? ".dylib" : ".so"}`);

describe("native fixture", { skip: !existsSync(FIXTURE) && `${FIXTURE} not built (npm run build:test-fixture)` }, function () {
  let lib;
  before(() => {
    lib = new CDLL(FIXTURE);
  });
  after(() => lib.close());

  describe("array parameters", function () {
    const Int4 = array(c_int32, 4);

    it("an array is passed by address", function () {
      const values = Int4(1, 2, 3, 4);
      assert.strictEqual(lib.func("fixture_sum_int4", c_int32, [Int4])(values), 10);
      assert.strictEqual(lib.func("fixture_address", c_size_t, [Int4])(values), addressof(values));
      lib.func("fixture_fill_int4", null, [Int4, c_int32])(values, 7);
      assert.deepStrictEqual([...values], [7, 8, 9, 10]);
    });

    it("an array of the same element type and length from another array() call is accepted", function () {
      const sum = lib.func("fixture_sum_int4", c_int32, [Int4]);
      assert.strictEqual(sum(array(c_int32, 4)(5, 5, 5, 5)), 20);
      assert.strictEqual(sum(Buffer.from(new Int32Array([1, 1, 1, 1]).buffer)), 4);
    });

    it("other values raise ArgumentError, as in Python", function () {
      const sum = lib.func("fixture_sum_int4", c_int32, [Int4]);
      for (const [value, kind] of [
        [[1, 2, 3, 4], "list"],
        [null, "NoneType"],
        [array(c_int32, 3)(1, 2, 3), "c_int32_Array_3"],
        [7, "int"],
      ]) {
        assert.throws(
          () => sum(value),
          (e) => e instanceof ArgumentError && e.message === `argument 1: TypeError: expected c_int32_Array_4 instance instead of ${kind}`,
        );
      }
    });
  });

  describe("structures by value", function () {
    class Bits extends Structure {
      static _fields_ = [
        ["a", c_uint8, 3],
        ["b", c_uint32, 5],
        ["tail", c_uint8],
      ];
    }
    class Base extends Structure {
      static _fields_ = [
        ["x", c_int32],
        ["y", c_int8],
      ];
    }
    class Derived extends Base {
      static _fields_ = [["z", c_int8]];
    }
    class Aligned extends Structure {
      static _align_ = 16;
      static _fields_ = [
        ["a", c_uint8],
        ["b", c_uint32],
      ];
    }
    class Point extends Structure {
      static _fields_ = [
        ["x", c_int32],
        ["y", c_int32],
      ];
    }
    class Polyline extends Structure {
      static _fields_ = [
        ["count", c_int32],
        ["points", array(Point, 2)],
      ];
    }

    it("bit fields have the layout of the C compiler", function () {
      assert.strictEqual(BigInt(sizeof(Bits)), lib.func("fixture_bits_size", c_size_t, [])());
      assert.strictEqual(lib.func("fixture_bits_sum", c_uint32, [Bits])(new Bits(5, 17, 66)), 51766);
      const made = lib.func("fixture_bits_make", Bits, [c_uint8, c_uint32, c_uint8])(5, 17, 66);
      assert.ok(made instanceof Bits);
      assert.deepStrictEqual([made.a, made.b, made.tail], [5, 17, 66]);
    });

    it("a subclass is passed and returned with its base", function () {
      assert.strictEqual(lib.func("fixture_derived_sum", c_int32, [Derived])(new Derived(3, 4, 5)), 30405);
      const made = lib.func("fixture_derived_make", Derived, [c_int32, c_int8, c_int8])(3, 4, 5);
      assert.ok(made instanceof Derived);
      assert.deepStrictEqual([made.x, made.y, made.z], [3, 4, 5]);
    });

    it("_align_ structures", function () {
      assert.deepStrictEqual([sizeof(Aligned), alignment(Aligned)], [16, 16]);
      assert.strictEqual(lib.func("fixture_aligned_sum", c_uint32, [Aligned])(new Aligned(7, 42)), 7042);
      const made = lib.func("fixture_aligned_make", Aligned, [c_uint8, c_uint32])(7, 42);
      assert.deepStrictEqual([made.a, made.b], [7, 42]);
    });

    it("arrays of structures inside a structure", function () {
      const polyline = new Polyline();
      polyline.count = 2;
      polyline.points[1].y = 99;
      assert.strictEqual(lib.func("fixture_polyline_last_y", c_int32, [Polyline])(polyline), 99);
    });
  });

  describe("plain-object structure arguments", function () {
    function rawNumericRecord(library, position = "position") {
      const { StructType, CType } = ctypes;
      const pair = new StructType().addField("first", CType.DOUBLE).addField("second", CType.DOUBLE);
      const record = new StructType().addField("weight", CType.FLOAT).addField(position, pair);
      return { record, echo: library.func("fixture_numeric_record_echo", record, [record]) };
    }

    it("raw numeric records read getters once in order and isolate reentrant writes", function () {
      const raw = new ctypes.Library(FIXTURE);
      try {
        const { echo } = rawNumericRecord(raw);
        const trace = [];
        const result = echo.call({
          get _buffer() {
            trace.push("_buffer");
          },
          get weight() {
            trace.push("weight");
            return -0;
          },
          get position() {
            trace.push("position");
            return {
              get first() {
                trace.push("first");
                return 17n;
              },
              get second() {
                trace.push("second");
                assert.deepStrictEqual(echo.call({ weight: 99, position: { first: 7, second: 5 } }), { weight: 99, position: { first: 7, second: 5 } });
                return true;
              },
            };
          },
        });
        assert.deepStrictEqual(trace, ["_buffer", "weight", "position", "first", "second"]);
        assert.deepStrictEqual(result, { weight: -0, position: { first: 17, second: 1 } });
        const memory = new Float64Array([321, Infinity, NaN, 123]);
        const view = new DataView(memory.buffer, 8, 16);
        assert.deepStrictEqual(echo.call({ position: view }), { weight: 0, position: { first: Infinity, second: NaN } });
        const whole = Buffer.alloc(24);
        whole.writeFloatLE(7, 0);
        whole.writeDoubleLE(-4, 8);
        let accesses = 0;
        const fromView = echo.call({
          get _buffer() {
            accesses++;
            return new DataView(whole.buffer, whole.byteOffset, whole.length);
          },
          get weight() {
            throw new Error("packed input must not read fields");
          },
        });
        assert.strictEqual(accesses, 1);
        assert.deepStrictEqual(fromView, { weight: 7, position: { first: -4, second: 0 } });
        assert.throws(() => echo.call({ position: new Uint8Array(15) }), /argument 1: TypeError: Field position requires exactly 16 bytes, got 15/);
        memory.buffer.transfer();
        assert.throws(() => echo.call({ position: view }), /detached|bounds/i);
        assert.throws(
          () =>
            echo.call({
              weight: 1n << 2048n,
              get position() {
                throw new Error("read out of order");
              },
            }),
          /int too large to convert to float/,
        );
        assert.deepStrictEqual(echo.call({}), { weight: 0, position: { first: 0, second: 0 } });
        assert.deepStrictEqual(result, { weight: -0, position: { first: 17, second: 1 } });
      } finally {
        raw.close();
      }
    });

    it("raw numeric results materialize NaN payloads like StructType.read", function () {
      const raw = new ctypes.Library(FIXTURE);
      try {
        const { record, echo } = rawNumericRecord(raw);
        const bytes = Buffer.alloc(record.getSize());
        for (const [weight, first] of [
          [0xffc12345, 0n],
          [0, 0xfff8000012345678n],
        ]) {
          bytes.writeUInt32LE(weight);
          bytes.writeBigUInt64LE(first, 8);
          assert.deepStrictEqual(record.create(echo.call(bytes))._buffer, record.create(record.read(bytes))._buffer);
        }
      } finally {
        raw.close();
      }
    });

    it("snapshots multiple by-value records in order, including reentry and partial conversion", function () {
      const raw = new ctypes.Library(FIXTURE);
      try {
        const { record } = rawNumericRecord(raw);
        const { CType, StructType } = ctypes;
        const pair = new StructType().addField("first", CType.DOUBLE).addField("second", CType.DOUBLE);
        const blend = raw.func("fixture_record_blend", CType.DOUBLE, [CType.DOUBLE, record, CType.DOUBLE, pair]);
        const left = { weight: 1, position: { first: 2, second: 3 } };
        let reads = 0;
        const right = {
          get first() {
            ++reads;
            left.weight = 99;
            assert.strictEqual(blend.call(1, { weight: 10 }, 3, { first: 5 }), 26);
            return 4;
          },
          second: 5,
        };
        assert.strictEqual(blend.call(7, left, 2, right), 49);
        assert.strictEqual(reads, 1);
        const bytes = pair.create({ first: 4, second: 5 })._buffer;
        const log = [];
        const late = {};
        const changing = {
          weight: 1,
          get position() {
            log.push("left");
            Object.defineProperty(late, "_buffer", {
              get() {
                log.push("right");
                return bytes;
              },
            });
            return { first: 2, second: 3 };
          },
        };
        assert.strictEqual(blend.call(7, changing, 2, late), 49);
        assert.deepStrictEqual(log, ["left", "right"]);
        const opaque = new Proxy(
          { first: 4, second: 5 },
          {
            has() {
              throw new Error("unexpected has");
            },
            getPrototypeOf() {
              throw new Error("unexpected prototype probe");
            },
          },
        );
        for (const scale of [2, 2n]) assert.strictEqual(blend.call(7, { weight: 1, position: { first: 2, second: 3 } }, scale, opaque), 49);
        assert.strictEqual(blend.call(5, {}, 1, {}), 5);
        const cause = new TypeError("last record");
        let failures = 0;
        assert.throws(
          () =>
            blend.call(7, left, 2, {
              get first() {
                ++failures;
                throw cause;
              },
            }),
          (e) => e instanceof ArgumentError && e.cause === cause && e.message === "argument 4: TypeError: last record",
        );
        assert.strictEqual(failures, 1);
        assert.throws(
          () =>
            blend.call(7, left, Symbol(), {
              get first() {
                throw new Error("read too early");
              },
            }),
          /argument 3:/,
        );
      } finally {
        raw.close();
      }
    });

    it("round-trips literal field names and does not retry a throwing getter", function () {
      const raw = new ctypes.Library(FIXTURE);
      try {
        const key = 'axes["01"]\\\n',
          { echo } = rawNumericRecord(raw, key);
        const arg = { weight: 1, [key]: { first: 3, second: 5 } };
        assert.deepStrictEqual(echo.call(arg), arg);
        let reads = 0;
        Object.defineProperty(arg, key, {
          get() {
            ++reads;
            throw new Error("record getter failed");
          },
        });
        assert.throws(() => echo.call(arg), /record getter failed/);
        assert.strictEqual(reads, 1);
      } finally {
        raw.close();
      }
    });

    it("calls numeric records when the host forbids compiling strings", function () {
      execFileSync(
        process.execPath,
        [
          "--disallow-code-generation-from-strings",
          "--input-type=module",
          "-e",
          `
        import assert from "node:assert/strict";
        import { Library, StructType, CType } from "node-ctypes";
        const raw = new Library(process.argv[1]);
        try {
          const pair = new StructType().addField("x", CType.DOUBLE).addField("y", CType.DOUBLE);
          const rec = new StructType().addField("w", CType.FLOAT).addField("p", pair);
          const echo = raw.func("fixture_numeric_record_echo", rec, [rec]);
          const arg = { w: 1.5, p: { x: 2, y: -3 } };
          assert.deepEqual(echo.call(arg), arg);
          const blend = raw.func("fixture_record_blend", CType.DOUBLE, [CType.DOUBLE, rec, CType.DOUBLE, pair]);
          assert.equal(blend.call(1, arg, 2, { x: 3, y: 1 }), 7.5);
        } finally { raw.close(); }
      `,
          FIXTURE,
        ],
        { cwd: import.meta.dirname },
      );
    });

    it("raw numeric record returns preserve inherited setters and independent async objects", async function () {
      const raw = new ctypes.Library(FIXTURE);
      const name = "fixtureNumericPair";
      try {
        const { echo } = rawNumericRecord(raw, name);
        const a = { weight: 1, [name]: { first: 2, second: 3 } },
          b = { weight: 4, [name]: { first: 5, second: 6 } };
        const callbacks = [];
        const old = echo.call(a);
        Object.defineProperty(Object.prototype, name, {
          configurable: true,
          set(pair) {
            callbacks.push(pair);
            Object.defineProperty(this, name, { value: pair, writable: true, configurable: true, enumerable: true });
          },
        });
        let current;
        try {
          current = echo.call(b);
        } finally {
          delete Object.prototype[name];
        }
        assert.deepStrictEqual(callbacks, [b[name]]);
        assert.deepStrictEqual(current, b);
        const [left, right] = await Promise.all([echo.callAsync(a), echo.callAsync(b)]);
        assert.deepStrictEqual(left, a);
        assert.deepStrictEqual(right, b);
        assert.strictEqual(Object.getPrototypeOf(left[name]), Object.prototype);
        left[name].first = 88;
        assert.deepStrictEqual(old, a);
        assert.deepStrictEqual(current, b);
      } finally {
        raw.close();
      }
    });

    it("compiled numeric call handles integer/bool/packed layouts, __proto__, errcheck, cloning, and library close", function () {
      const { Library, StructType, CType } = ctypes;
      const raw = new Library(FIXTURE);
      try {
        const ints16 = new StructType().addField("flag", CType.BOOL).addField("i8", CType.INT8).addField("i16", CType.INT16).addField("u16", CType.UINT16).addField("u8", CType.UINT8).addField("i32", CType.INT32).addField("u32", CType.UINT32);
        assert.strictEqual(ints16.getSize(), 16);
        const echoInts = raw.func("fixture_bytes_16_echo", ints16, [ints16]);

        const fastOut = echoInts.call({
          flag: true,
          i8: -128,
          i16: -32768,
          u16: 65535,
          u8: 255,
          i32: -2147483648,
          u32: 4294967295,
        });
        assert.deepStrictEqual(fastOut, {
          flag: true,
          i8: -128,
          i16: -32768,
          u16: 65535,
          u8: 255,
          i32: -2147483648,
          u32: 4294967295,
        });

        const wrappedOut = echoInts.call({
          flag: NaN,
          i8: 128,
          i16: 32768,
          u16: -1,
          u8: -2,
          i32: 2147483648,
          u32: -1,
        });
        assert.deepStrictEqual(wrappedOut, {
          flag: true,
          i8: -128,
          i16: -32768,
          u16: 65535,
          u8: 254,
          i32: -2147483648,
          u32: 4294967295,
        });

        const protoStruct = new StructType().addField("__proto__", CType.UINT32).addField("pad0", CType.UINT32).addField("pad1", CType.UINT32).addField("pad2", CType.UINT32);
        const echoProto = raw.func("fixture_bytes_16_echo", protoStruct, [protoStruct]);
        const protoOut = echoProto.call({ ["__proto__"]: 0xdeadbeef, pad0: 7, pad1: 8, pad2: 9 });
        assert.strictEqual(Object.getPrototypeOf(protoOut), Object.prototype);
        assert.deepStrictEqual(protoOut, protoStruct.read(protoStruct.create({ ["__proto__"]: 0xdeadbeef, pad0: 7, pad1: 8, pad2: 9 })._buffer));

        assert.throws(() => echoInts.call({ i32: 1.5 }), /argument 1: TypeError/);
        assert.throws(
          () =>
            echoInts.call({
              get i32() {
                throw "primitive_boom";
              },
            }),
          (err) => err instanceof ArgumentError && err.cause === "primitive_boom" && /primitive_boom/.test(err.message),
        );
        assert.throws(
          () =>
            echoInts.call({
              get i32() {
                throw null;
              },
            }),
          (err) => err instanceof ArgumentError && err.cause === null && /argument 1:/.test(err.message),
        );
        const symCause = Symbol("boom");
        assert.throws(
          () =>
            echoInts.call({
              get i32() {
                throw symCause;
              },
            }),
          (err) => err instanceof ArgumentError && err.cause === symCause && /Symbol\(boom\)/.test(err.message),
        );
        const poisonCause = {
          get name() {
            throw new Error("nested name error");
          },
          get message() {
            throw new Error("nested message error");
          },
        };
        assert.throws(
          () =>
            echoInts.call({
              get i32() {
                throw poisonCause;
              },
            }),
          (err) => err instanceof ArgumentError && err.cause === poisonCause && /argument 1: TypeError:/.test(err.message),
        );

        // #pragma pack(1) unaligned fields + top-level narrow integer scalar args
        const packed = new StructType().addField("a", CType.UINT8, { alignment: 1 }).addField("b", CType.UINT32, { alignment: 1 }).addField("c", CType.DOUBLE, { alignment: 1 }).addField("d", CType.UINT16, { alignment: 1 });
        assert.strictEqual(packed.getSize(), 15);
        const packedMake = raw.func("fixture_packed_make", packed, [CType.UINT8, CType.UINT32, CType.DOUBLE, CType.UINT16]);
        const packedSum = raw.func("fixture_packed_sum", CType.DOUBLE, [packed]);
        assert.deepStrictEqual(packedMake.call(7, 100000, 3.25, 50000), { a: 7, b: 100000, c: 3.25, d: 50000 });
        assert.deepStrictEqual(packedMake.call(-1, -2, 2n, -3), { a: 255, b: 4294967294, c: 2, d: 65533 });
        assert.strictEqual(packedSum.call({ a: 3, b: 1000, c: 2.5, d: 400 }), 1405.5);

        // Mid-call setErrcheck inside argument getter must persist after finally clears kInUse
        const { echo } = rawNumericRecord(raw);
        let errcheckCalls = 0;
        const firstRes = echo.call({
          get weight() {
            echo.setErrcheck((res) => {
              errcheckCalls++;
              return { wrapped: res.weight };
            });
            return 5;
          },
          position: { first: 1, second: 2 },
        });
        assert.deepStrictEqual(firstRes, { weight: 5, position: { first: 1, second: 2 } });
        assert.strictEqual(errcheckCalls, 0);
        assert.deepStrictEqual(echo.call({ weight: 9, position: { first: 3, second: 4 } }), { wrapped: 9 });
        assert.strictEqual(errcheckCalls, 1);
        echo.setErrcheck(null);
        assert.deepStrictEqual(echo.call({ weight: 11, position: { first: 3, second: 4 } }), { weight: 11, position: { first: 3, second: 4 } });
        assert.strictEqual(errcheckCalls, 1);

        // Mid-call _setTypedExtras inside argument getter preserves kHasPendingExtras and clears on next call
        const midExtrasRes = echo.call({
          get weight() {
            echo._setTypedExtras(5, 1);
            return 13;
          },
          position: { first: 2, second: 3 },
        });
        assert.deepStrictEqual(midExtrasRes, { weight: 13, position: { first: 2, second: 3 } });
        assert.deepStrictEqual(echo.call({ weight: 15, position: { first: 4, second: 5 } }), { weight: 15, position: { first: 4, second: 5 } });
        assert.deepStrictEqual(echo.call({ weight: 17, position: { first: 6, second: 7 } }), { weight: 17, position: { first: 6, second: 7 } });

        // True C -> JS callback reentrancy while NumericCodecInvoke is active on the C stack
        const { record } = rawNumericRecord(raw);
        const setHook = raw.func("fixture_set_numeric_record_hook", CType.VOID, [CType.POINTER]);
        const reenterRecord = raw.func("fixture_numeric_record_reenter", record, [record]);
        let cbInvoked = false;
        const hookCb = new ctypes.Callback(
          () => {
            cbInvoked = true;
            assert.throws(() => raw.close(), /Cannot close the library while calls to its functions are in progress/);
            const inner = reenterRecord.call({ weight: 42, position: { first: 100, second: 200 } });
            assert.deepStrictEqual(inner, { weight: 42, position: { first: 100, second: 200 } });
          },
          CType.VOID,
          [],
        );
        try {
          setHook.call(hookCb.pointer);
          const outerReenter = reenterRecord.call({ weight: 7, position: { first: 8, second: 9 } });
          assert.strictEqual(cbInvoked, true);
          assert.deepStrictEqual(outerReenter, { weight: 7, position: { first: 8, second: 9 } });
        } finally {
          setHook.call(null);
          hookCb.release();
        }

        // use_errno swap-in and capture through NumericCodecInvoke
        const errBox = new StructType().addField("code", CType.INT32);
        const errnoSetStruct = raw.func("fixture_errno_struct_set", CType.VOID, [errBox], { use_errno: true });
        const errnoGetStruct = raw.func("fixture_errno_struct_get", errBox, [], { use_errno: true });
        ctypes.set_errno(19);
        assert.deepStrictEqual(errnoGetStruct.call(), { code: 19 });
        errnoSetStruct.call({ code: 37 });
        assert.strictEqual(errnoSetStruct.getCapturedErrno(), 37);
        assert.strictEqual(ctypes.get_errno(), 37);
        assert.deepStrictEqual(errnoGetStruct.call(), { code: 37 });
        ctypes.set_errno(0);

        // _cloneAtAddress gets its own NumericCall buffer without aliasing
        const cloned = echo._cloneAtAddress(echo.address);
        const outer = echo.call({
          weight: 3,
          get position() {
            assert.deepStrictEqual(cloned.call({ weight: 77, position: { first: 8, second: 9 } }), { weight: 77, position: { first: 8, second: 9 } });
            return { first: 1, second: 2 };
          },
        });
        assert.deepStrictEqual(outer, { weight: 3, position: { first: 1, second: 2 } });
      } finally {
        if (raw.loaded) raw.close();
      }

      // Library close: forbidden inside nested getters across sibling NumericCall bindings, and prevents getter evaluation once closed
      const tempLib = new Library(FIXTURE);
      const { record: tempRec, echo: tempEcho } = rawNumericRecord(tempLib);
      const tempPair = new StructType().addField("first", CType.DOUBLE).addField("second", CType.DOUBLE);
      const tempBlend = tempLib.func("fixture_record_blend", CType.DOUBLE, [CType.DOUBLE, tempRec, CType.DOUBLE, tempPair]);
      const nestedCloseChecks = [];
      const outerResult = tempEcho.call({
        get weight() {
          const blended = tempBlend.call(1, { weight: 2, position: { first: 3, second: 4 } }, 2, {
            get first() {
              assert.throws(() => tempLib.close(), /Cannot close the library while calls to its functions are in progress/);
              nestedCloseChecks.push("inner");
              return 5;
            },
            second: 6,
          });
          assert.strictEqual(blended, 55);
          assert.throws(() => tempLib.close(), /Cannot close the library while calls to its functions are in progress/);
          nestedCloseChecks.push("outer_after_inner");
          return 9;
        },
        position: { first: 1, second: 2 },
      });
      assert.deepStrictEqual(nestedCloseChecks, ["inner", "outer_after_inner"]);
      assert.deepStrictEqual(outerResult, { weight: 9, position: { first: 1, second: 2 } });
      assert.throws(
        () =>
          tempEcho.call({
            get weight() {
              tempLib.close();
              return 1;
            },
          }),
        /Cannot close the library while calls to its functions are in progress/,
      );
      tempLib.close();
      let getterRanAfterClose = false;
      assert.throws(
        () =>
          tempEcho.call({
            get weight() {
              getterRanAfterClose = true;
              return 1;
            },
          }),
        /Library is closed/,
      );
      assert.strictEqual(getterRanAfterClose, false);
    });

    for (const [name, bind] of [
      ["CDLL.func", (Point) => lib.func("fixture_point_sum", c_int32, [Point])],
      [
        "library attribute",
        (Point) => {
          const sum = lib.fixture_point_sum;
          sum.argtypes = [Point];
          sum.restype = c_int32;
          return sum;
        },
      ],
      ["CFUNCTYPE address", (Point) => CFUNCTYPE(c_int32, Point)(lib.symbol("fixture_point_sum"))],
      ["CFUNCTYPE library", (Point) => CFUNCTYPE(c_int32, Point)(["fixture_point_sum", lib])],
    ]) {
      it(`${name} preserves values, zero defaults and concurrent async arguments`, async function () {
        const Point = ctypes.struct({ x: c_int32, y: c_int32 });
        const sum = bind(Point);
        assert.strictEqual(sum({ x: 3, y: 4 }), 7);
        assert.strictEqual(sum({ x: new c_int32(-3), y: 4 }), 1);
        assert.strictEqual(sum({ y: 4 }), 4);
        assert.strictEqual(sum({}), 0);
        assert.deepStrictEqual(await Promise.all([{ x: 3, y: 4 }, { x: -10, y: 7 }, { x: 2 }, {}].map((value) => sum.callAsync(value))), [7, -3, 2, 0]);
        assert.throws(() => sum([3, 4]), ArgumentError);
      });
    }

    it("preserves scalar validation before native entry", async function () {
      const Point = ctypes.struct({ x: c_int32, y: c_int32 });
      const sum = lib.func("fixture_point_sum", c_int32, [Point]);
      for (const value of ["3", null, {}, new ctypes.c_double(3)]) {
        assert.throws(() => sum({ x: value, y: 4 }), TypeError);
        await assert.rejects(async () => sum.callAsync({ x: value, y: 4 }), TypeError);
      }
      assert.strictEqual(sum({ x: 3, y: 4 }), 7);
    });

    it("uses own-property semantics on Proxy inputs regardless of has trap", async function () {
      const Point = ctypes.struct({ x: c_int32, y: c_int32 });
      const sum = lib.func("fixture_point_sum", c_int32, [Point]);
      const hidingHas = new Proxy(
        { x: 7, y: 8 },
        {
          has(target, key) {
            return key !== "x" && Reflect.has(target, key);
          },
        },
      );
      assert.strictEqual(sum(hidingHas), 15);
      assert.strictEqual(await sum.callAsync(hidingHas), 15);
      const created = Point.create(hidingHas);
      assert.deepStrictEqual([created.x, created.y], [7, 8]);

      const inherited = Object.assign(Object.create({ x: 99 }), { y: 8 });
      const claimingHas = new Proxy(inherited, {
        has() {
          return true;
        },
      });
      assert.strictEqual(sum(claimingHas), 8);
      assert.strictEqual(await sum.callAsync(claimingHas), 8);
    });

    it("preserves field access order, custom setters and reentrant initialization", function () {
      const Point = ctypes.struct({ x: c_int32, y: c_int32 });
      const sum = lib.func("fixture_point_sum", c_int32, [Point]);
      const events = [];
      const set = Point.set;
      Point.set = function (buffer, name, value) {
        events.push(`set ${name}`);
        return set.call(this, buffer, name, value);
      };
      let entered = false;
      const values = {
        get x() {
          events.push("get x");
          if (!entered) {
            entered = true;
            assert.strictEqual(sum({ x: 10, y: 20 }), 30);
          }
          return 3;
        },
        get y() {
          events.push("get y");
          return 4;
        },
      };
      assert.strictEqual(sum(values), 7);
      assert.deepStrictEqual(events, ["get x", "set x", "set y", "get x", "set x", "get y", "get y", "set y"]);
    });

    it("honors a create override installed after binding without extra getter reads", function () {
      const Point = ctypes.struct({ x: c_int32, y: c_int32 });
      const sum = lib.func("fixture_point_sum", c_int32, [Point]);
      const create = Point.create;
      let reads = 0;
      let calls = 0;
      Object.defineProperty(Point, "create", {
        get() {
          reads++;
          return function (values) {
            assert.strictEqual(this, Point);
            calls++;
            return create.call(this, { x: values.x + 10, y: values.y });
          };
        },
      });
      assert.strictEqual(sum({ x: 3, y: 4 }), 17);
      assert.deepStrictEqual([reads, calls], [1, 1]);
    });

    it("supports single-probe plain-object structs across 2-4 arguments (sync, async, overrides and error order)", async function () {
      const Point = ctypes.struct({ x: c_int32, y: c_int32 });
      const sumExtra = lib.func("fixture_point_sum_extra", c_int32, [Point, c_int32]);
      assert.strictEqual(sumExtra({ x: 3, y: 4 }, 0), 7);
      assert.strictEqual(await sumExtra.callAsync({ x: 5, y: 6 }, 0), 11);

      // 3-arg and 4-arg callbacks exercising case 3 & case 4 resolvePlain paths
      const cb3 = ctypes.callback((a, p, b) => a + p.x + p.y + b, c_int32, [c_int32, Point, c_int32]);
      const cb4 = ctypes.callback((a, p1, b, p2) => a + p1.x + p1.y + b + p2.x + p2.y, c_int32, [c_int32, Point, c_int32, Point]);
      try {
        const fn3 = ctypes.CFUNCTYPE(c_int32, c_int32, Point, c_int32)(cb3.pointer);
        const fn4 = ctypes.CFUNCTYPE(c_int32, c_int32, Point, c_int32, Point)(cb4.pointer);
        assert.strictEqual(fn3(10, { x: 2, y: 3 }, 20), 35);
        assert.strictEqual(fn4(1, { x: 2, y: 3 }, 4, { x: 5, y: 6 }), 21);

        // Left-to-right error order: invalid argument 1 must throw before reading argument 2 getters
        let readSecond = false;
        const second = {
          get x() {
            readSecond = true;
            return 1;
          },
          y: 2,
        };
        assert.throws(() => fn3(1.5, second, 0), /argument 1/);
        assert.strictEqual(readSecond, false);

        // create override on multi-arg binding still reads getter once
        const origCreate = Point.create;
        let createReads = 0;
        Object.defineProperty(Point, "create", {
          configurable: true,
          get() {
            createReads++;
            return function (v) {
              return origCreate.call(this, { x: v.x + 100, y: v.y });
            };
          },
        });
        try {
          assert.strictEqual(fn3(1, { x: 2, y: 3 }, 4), 110);
          assert.strictEqual(createReads, 1);
          assert.strictEqual(await sumExtra.callAsync({ x: 3, y: 4 }, 0), 107);
          assert.strictEqual(createReads, 2);
        } finally {
          Object.defineProperty(Point, "create", { configurable: true, writable: true, value: origCreate });
        }

        // case 2 combined (c_void_p plain Buffer, Point plain object) including create override
        const cbPtrPt = ctypes.callback((ptr, p) => (ptr === null ? 0 : p.x + p.y), c_int32, [ctypes.c_void_p, Point]);
        try {
          const fnPtrPt = ctypes.CFUNCTYPE(c_int32, ctypes.c_void_p, Point)(cbPtrPt.pointer);
          const buf = Buffer.alloc(8);
          assert.strictEqual(fnPtrPt(buf, { x: 4, y: 6 }), 10);
          let ptrPtReads = 0;
          Object.defineProperty(Point, "create", {
            configurable: true,
            get() {
              ptrPtReads++;
              return function (v) {
                return origCreate.call(this, { x: v.x + 50, y: v.y });
              };
            },
          });
          try {
            assert.strictEqual(fnPtrPt(buf, { x: 4, y: 6 }), 60);
            assert.strictEqual(ptrPtReads, 1);
          } finally {
            Object.defineProperty(Point, "create", { configurable: true, writable: true, value: origCreate });
          }
        } finally {
          cbPtrPt.release();
        }

        // Single-probe Proxy prototype on Buffer across case 2, case 3 and case 4 (c_void_p first arg)
        const cb2 = ctypes.callback((p, a) => (p ? a + 1 : 0), c_int32, [ctypes.c_void_p, c_int32]);
        const cb3p = ctypes.callback((p, a, b) => (p ? a + b : 0), c_int32, [ctypes.c_void_p, c_int32, c_int32]);
        const cb4p = ctypes.callback((p, a, b, c) => (p ? a + b + c : 0), c_int32, [ctypes.c_void_p, c_int32, c_int32, c_int32]);
        try {
          const fn2p = ctypes.CFUNCTYPE(c_int32, ctypes.c_void_p, c_int32)(cb2.pointer);
          const fn3p = ctypes.CFUNCTYPE(c_int32, ctypes.c_void_p, c_int32, c_int32)(cb3p.pointer);
          const fn4p = ctypes.CFUNCTYPE(c_int32, ctypes.c_void_p, c_int32, c_int32, c_int32)(cb4p.pointer);
          let probes = 0;
          const proto = new Proxy(Buffer.prototype, {
            has(target, prop) {
              if (prop === "_buffer") probes++;
              return Reflect.has(target, prop);
            },
          });
          const probedBuf = Object.setPrototypeOf(Buffer.alloc(8), proto);
          probes = 0;
          assert.strictEqual(fn2p(probedBuf, 10), 11);
          assert.strictEqual(probes, 1);
          probes = 0;
          assert.strictEqual(fn3p(probedBuf, 10, 20), 30);
          assert.strictEqual(probes, 1);
          probes = 0;
          assert.strictEqual(fn4p(probedBuf, 10, 20, 30), 60);
          assert.strictEqual(probes, 1);
        } finally {
          cb2.release();
          cb3p.release();
          cb4p.release();
        }

        // Unrolled createScalar / readAll boundaries: 1, 5, 6 fields and toObject override
        const S1 = ctypes.struct({ a: c_int32 });
        const S5 = ctypes.struct({ a: c_int32, b: c_int32, c: c_int32, d: c_int32, e: c_int32 });
        const S6 = ctypes.struct({ a: c_int32, b: c_int32, c: c_int32, d: c_int32, e: c_int32, f: c_int32 });
        const cbS1 = ctypes.callback((v) => v.a * 2, c_int32, [S1]);
        const cbS5 = ctypes.callback((v) => v.a + v.b + v.c + v.d + v.e, c_int32, [S5]);
        const cbS6 = ctypes.callback((v) => v.a + v.b + v.c + v.d + v.e + v.f, c_int32, [S6]);
        try {
          assert.strictEqual(ctypes.CFUNCTYPE(c_int32, S1)(cbS1.pointer)({ a: 21 }), 42);
          assert.strictEqual(ctypes.CFUNCTYPE(c_int32, S5)(cbS5.pointer)({ a: 1, b: 2, c: 3, d: 4, e: 5 }), 15);
          assert.strictEqual(ctypes.CFUNCTYPE(c_int32, S6)(cbS6.pointer)({ a: 1, b: 2, c: 3, d: 4, e: 5, f: 6 }), 21);
        } finally {
          cbS1.release();
          cbS5.release();
          cbS6.release();
        }

        // toObject override on struct return still runs and receives an independent Buffer copy
        const origToObject = Point.toObject;
        let toObjectCalls = 0;
        Point.toObject = function (buf) {
          toObjectCalls++;
          assert.ok(Buffer.isBuffer(buf));
          return { x: origToObject.call(this, buf).x + 1, y: origToObject.call(this, buf).y + 2 };
        };
        try {
          const makePt = lib.func("fixture_point_make", Point, [c_int32, c_int32]);
          assert.deepStrictEqual(makePt(3, 4), { x: 4, y: 6 });
          assert.strictEqual(toObjectCalls, 1);
        } finally {
          Point.toObject = origToObject;
        }
      } finally {
        cb3.release();
        cb4.release();
      }
    });

    it("does not replay earlier scalar readers when a later argument needs owners", async function () {
      let reads = 0;
      class First extends c_int32 {
        static _reader(buf, offset) {
          reads++;
          return c_int32._reader(buf, offset);
        }
      }
      const value = new First(7);
      const adapter = { _as_parameter_: 3 };
      const two = lib.func("fixture_bool_byte_sum", c_uint8, [c_int32, c_int32]);
      const three = lib.func("fixture_inferred_mixed", ctypes.c_double, [c_int32, ctypes.c_double, c_int32]);
      for (const [fn, args, result] of [
        [two, [value, adapter], 10],
        [three, [value, 1.5, adapter], 322],
      ]) {
        reads = 0;
        assert.strictEqual(fn(...args), result);
        assert.strictEqual(reads, 1);
        assert.strictEqual(await fn.callAsync(...args), result);
        assert.strictEqual(reads, 2);
      }
    });

    it("captures from_param adapters per binding and preserves original errcheck arguments", async function () {
      const Point = ctypes.struct({ x: c_int32, y: c_int32 });
      Point.from_param = function (value) {
        assert.strictEqual(this, Point);
        return { _as_parameter_: value };
      };
      const sum = lib.func("fixture_point_sum", c_int32, [Point]);
      const values = { x: 3, y: 4 };
      sum.errcheck = (result, fn, args) => {
        assert.strictEqual(fn, sum);
        assert.strictEqual(args[0], values);
        return result;
      };
      assert.strictEqual(sum(values), 7);
      assert.strictEqual(await sum.callAsync(values), 7);
      Point.from_param = (value) => ({ x: value.x + 1, y: value.y });
      assert.strictEqual(sum(values), 7);
      assert.strictEqual(await sum.callAsync(values), 7);
      const rebound = lib.func("fixture_point_sum", c_int32, [Point], { abi: "default" });
      assert.strictEqual(rebound(values), 8);
      assert.strictEqual(await rebound.callAsync(values), 8);
    });

    // CPython converts each argument before the next one; node-ctypes validates
    // a scalar the native call would reject before the later converters run,
    // in every binding form and with callAsync.
    it("rejects an invalid scalar before later adapters in every binding form", async function () {
      const log = [];
      const logged = () => ({
        get _as_parameter_() {
          log.push("getter");
          return 7;
        },
      });
      const forms = {
        func: (T) => lib.func("fixture_benchmark_zero", c_int32, [T, c_int32]),
        errcheck: (T) => {
          const fn = lib.func("fixture_benchmark_zero", c_int32, [T, c_int32], { abi: "default" });
          fn.errcheck = (result) => result;
          return fn;
        },
        lastError: (T) => new CDLL(FIXTURE, { use_last_error: true }).func("fixture_benchmark_zero", c_int32, [T, c_int32]),
        attribute: (T) => {
          const fn = new CDLL(FIXTURE).fixture_benchmark_zero;
          fn.argtypes = [T, c_int32];
          fn.restype = c_int32;
          return fn;
        },
        prototype: (T) => CFUNCTYPE(c_int32, T, c_int32)(lib.fixture_benchmark_zero.address),
        // The CType numbers as argtypes (node-ctypes extension).
        ctypeNumbers: (T) => lib.func("fixture_benchmark_zero", c_int32, [T._type, ctypes.CType.INT32]),
      };
      const message = /^argument 1: TypeError: /;
      for (const [name, make] of Object.entries(forms)) {
        for (const [T, invalid] of [
          [c_int32, "12"],
          [c_int32, 1.5],
          [c_int32, undefined],
          [c_int32, [1]],
          [ctypes.c_double, null],
          [ctypes.c_char, "ab"],
        ]) {
          const fn = make(T);
          assert.throws(
            () => fn(invalid, logged()),
            (error) => error instanceof ArgumentError && message.test(error.message),
            name,
          );
          await assert.rejects(
            async () => fn.callAsync(invalid, logged()),
            (error) => error instanceof ArgumentError && message.test(error.message),
            name,
          );
        }
        assert.deepStrictEqual(log, [], name);
        // Too few arguments: the arity error comes first, also with an invalid value.
        for (const T of [c_int32, ctypes.c_double, ctypes.c_char]) {
          const fn = make(T);
          const arity = (error) => error instanceof TypeError && !(error instanceof ArgumentError) && /^this function takes at least 2 arguments \(1 given\)$/.test(error.message);
          assert.throws(() => fn(1.5), arity, name);
          await assert.rejects(async () => fn.callAsync(1.5), arity, name);
        }
        // Valid values reaching the native check (BigInt, a Buffer for 64 bits).
        assert.strictEqual(make(c_int32)(5n, logged()), 7);
        assert.strictEqual(make(ctypes.c_int64)(Buffer.alloc(8), logged()), 7);
        assert.strictEqual(make(ctypes.c_char)(65, logged()), 7);
        log.length = 0;
      }
    });

    // As CPython's Point.from_param(adapter): the _as_parameter_ getter of a
    // plain object runs once per call, and its errors become ArgumentError.
    it("reads an _as_parameter_ adapter once and normalizes its errors", async function () {
      const Point = ctypes.struct({ x: c_int32, y: c_int32 });
      const sum = lib.func("fixture_point_sum", c_int32, [Point]);
      let reads = 0;
      const adapter = {
        get _as_parameter_() {
          reads++;
          return reads % 2 === 1 ? { x: 3, y: 4 } : { x: 30, y: 40 };
        },
      };
      assert.strictEqual(sum(adapter), 7);
      assert.strictEqual(reads, 1);
      reads = 0;
      assert.strictEqual(await sum.callAsync(adapter), 7);
      assert.strictEqual(reads, 1);

      const failure = new RangeError("adapter failed");
      const failing = {
        get _as_parameter_() {
          throw failure;
        },
      };
      const check = (error) => error instanceof ArgumentError && /argument 1: RangeError: adapter failed/.test(error.message) && error.cause === failure;
      assert.throws(() => sum(failing), check);
      await assert.rejects(async () => sum.callAsync(failing), check);
    });

    it("keeps Structure subclass constructors in the conversion path", function () {
      let calls = 0;
      class Point extends Structure {
        static _fields_ = [
          ["x", c_int32],
          ["y", c_int32],
        ];
        constructor(values) {
          super(values);
          calls++;
          this.x += 10;
        }
      }
      assert.strictEqual(lib.func("fixture_point_sum", c_int32, [Point])({ x: 3, y: 4 }), 17);
      assert.strictEqual(calls, 1);
    });
  });

  describe("structures by value with _pack_ and padding", function () {
    class Packed extends Structure {
      static _pack_ = 1;
      static _layout_ = "ms";
      static _fields_ = [
        ["a", c_uint8],
        ["b", c_uint32],
        ["c", ctypes.c_double],
        ["d", ctypes.c_uint16],
      ];
    }
    class BitsFloat extends Structure {
      static _fields_ = [
        ["bits", ctypes.c_uint64, 60],
        ["f", ctypes.c_float],
      ];
    }

    it("unions by value use the class of all their members (x86-64 System V)", function () {
      class Num extends ctypes.Union {
        static _fields_ = [
          ["d", ctypes.c_double],
          ["i", ctypes.c_int64],
        ];
      }
      class Floats extends ctypes.Union {
        static _fields_ = [
          ["f", ctypes.array(ctypes.c_float, 2)],
          ["d", ctypes.c_double],
        ];
      }
      class Inner extends ctypes.Union {
        static _fields_ = [
          ["f", ctypes.c_float],
          ["i", ctypes.c_int32],
        ];
      }
      class Tagged extends Structure {
        static _fields_ = [
          ["tag", ctypes.c_int32],
          ["value", Inner],
        ];
      }
      const n = new Num();
      n.i = 0x123456789n;
      assert.strictEqual(lib.func("fixture_number_bits", ctypes.c_int64, [Num])(n), 0x123456789n);
      assert.strictEqual(lib.func("fixture_number_from_bits", Num, [ctypes.c_int64])(42n).i, 42n);
      const fl = new Floats();
      fl.f[0] = 1.5;
      fl.f[1] = 2;
      assert.strictEqual(lib.func("fixture_floats_sum", ctypes.c_double, [Floats])(fl), 3.5);
      const tagged = new Tagged();
      tagged.tag = 1;
      tagged.value.f = 2.5;
      assert.strictEqual(lib.func("fixture_tagged_int", ctypes.c_int32, [Tagged, ctypes.c_double])(tagged, 4), 10);
      assert.strictEqual(lib.func("fixture_tagged_make", Tagged, [ctypes.c_int32, ctypes.c_int32])(0, 7).value.i, 7);
    });

    it("a packed structure with misaligned fields keeps its layout", function () {
      assert.strictEqual(sizeof(Packed), Number(lib.func("fixture_packed_size", c_size_t, [])()));
      assert.strictEqual(lib.func("fixture_packed_sum", ctypes.c_double, [Packed])(new Packed(1, 2, 3.5, 4)), 10.5);
      const made = lib.func("fixture_packed_make", Packed, [c_uint8, c_uint32, ctypes.c_double, ctypes.c_uint16])(1, 2, 3.5, 4);
      assert.deepStrictEqual([made.a, made.b, made.c, made.d], [1, 2, 3.5, 4]);
    });

    it("a plain object for a structure argument gets bit fields and packed fields", function () {
      class Bits extends Structure {
        static _fields_ = [
          ["a", c_uint8, 3],
          ["b", c_uint32, 5],
          ["tail", c_uint8],
        ];
      }
      assert.strictEqual(lib.func("fixture_bits_sum", c_uint32, [Bits])({ a: 5, b: 17, tail: 66 }), 51766);
      assert.strictEqual(lib.func("fixture_packed_sum", ctypes.c_double, [Packed])({ a: 1, b: 2, c: 3.5, d: 4 }), 10.5);
      // As in Python (a tuple), an array is not a structure.
      assert.throws(() => lib.func("fixture_bits_sum", c_uint32, [Bits])([5, 17, 66]), ArgumentError);
    });

    it("padding is not passed as bytes (a float after a bit field stays a float)", function () {
      assert.strictEqual(sizeof(BitsFloat), Number(lib.func("fixture_bits_float_size", c_size_t, [])()));
      assert.strictEqual(lib.func("fixture_bits_float_get", ctypes.c_float, [BitsFloat])(new BitsFloat(2, 1.5)), 3.5);
      const made = lib.func("fixture_bits_float_make", BitsFloat, [ctypes.c_uint64, ctypes.c_float])(3n, 2.5);
      // Bit fields wider than 53 bits read as BigInt.
      assert.deepStrictEqual([made.bits, made.f], [3n, 2.5]);
    });
  });

  describe("paramflags", function () {
    const prototype = CFUNCTYPE(c_int32, c_int32, c_int32, POINTER(c_int32));
    const flags = [
      [1, "a"],
      [1, "b"],
      [2, "remainder"],
    ];

    it("output parameters are the result", function () {
      assert.strictEqual(prototype(["fixture_divmod", lib], flags)(17, 5), 2);
    });

    it("errcheck receives the result and the arguments, with the output instances", function () {
      const divmod = prototype(["fixture_divmod", lib], flags);
      divmod.errcheck = (result, func, args) => [result, func === divmod, args[0], args[1], args[2].value];
      assert.deepStrictEqual(divmod(17, 5), [3, true, 17, 5, 2]);
      divmod.errcheck = (result, func, args) => args;
      assert.strictEqual(divmod(17, 5), 2);
      divmod.errcheck = () => {
        throw new Error("checked");
      };
      assert.throws(() => divmod(17, 5), /checked/);
    });

    it("an inout POINTER parameter rejects 0n as well as 0", function () {
      const inout = CFUNCTYPE(c_size_t, POINTER(c_int32))(["fixture_address", lib], [[3, "p"]]);
      assert.throws(() => inout(0n), ArgumentError);
    });

    it("an out parameter defaulting to null fails before the call instead of passing NULL", function () {
      const divmod = prototype(["fixture_divmod", lib], [...flags.slice(0, 2), [2, "remainder", null]]);
      assert.throws(() => divmod(17, 5), { name: "AttributeError", message: "'NoneType' object has no attribute '__ctypes_from_outparam__'" });
    });

    it("a plain-object structure value is a positional argument, not keywords", async function () {
      class Point extends Structure {
        static _fields_ = [
          ["x", c_int32],
          ["y", c_int32],
        ];
      }
      const pointSum = CFUNCTYPE(c_int32, Point)(["fixture_point_sum", lib], [[1, "pt", new Point(10, 20)]]);
      assert.strictEqual(pointSum({ x: 3, y: 4 }), 7);
      assert.strictEqual(await pointSum.callAsync({ x: 3, y: 4 }), 7);
      assert.strictEqual(pointSum({ pt: { x: 1, y: 2 } }), 3);
      assert.strictEqual(pointSum({}), 0);
      assert.strictEqual(pointSum(), 30);
      // Neither all keywords nor a structure value: rejected, never the default.
      assert.throws(() => pointSum({ pt: { x: 1, y: 2 }, bogus: 1 }));
      const fieldNamed = CFUNCTYPE(c_int32, Point)(["fixture_point_sum", lib], [[1, "x"]]);
      assert.strictEqual(fieldNamed({ x: 3, y: 4 }), 7);
    });

    it("an _as_parameter_ object and a callback wrapper are positional arguments", function () {
      const scalar = CFUNCTYPE(c_int32, c_int32)(["fixture_scalar_i32", lib], [[1, "x"]]);
      assert.strictEqual(scalar({ _as_parameter_: 9 }), 9);
      const echo = CFUNCTYPE(c_void_p, c_void_p)(["fixture_echo_pointer", lib], [[1, "p"]]);
      const wrapper = callback((value) => value, c_int32, [c_int32]);
      try {
        assert.strictEqual(echo(wrapper), wrapper.pointer);
      } finally {
        wrapper.release();
      }
    });
  });

  describe("reentrant calls", function () {
    it("a nested call with longer heap strings does not overwrite the outer string", function () {
      const first = lib.func("fixture_first_char_after", c_int32, [c_char_p, c_void_p]);
      const inner = callback(
        () => {
          assert.strictEqual(first("inner" + "x".repeat(90000), null), "i".charCodeAt(0));
        },
        null,
        [],
      );
      try {
        assert.strictEqual(first("outer" + "x".repeat(9000), inner), "o".charCodeAt(0));
        assert.strictEqual(first("again" + "x".repeat(700), inner), "a".charCodeAt(0));
      } finally {
        inner.release();
      }
    });

    it("a call from a callback does not overwrite the string arguments of the outer call", function () {
      const first = lib.func("fixture_first_char_after", c_int32, [c_char_p, c_void_p]);
      const inner = callback(
        () => {
          first("inner", null);
        },
        null,
        [],
      );
      try {
        assert.strictEqual(first("outer", inner), "o".charCodeAt(0));
      } finally {
        inner.release();
      }
    });

    it("variadic calls from a callback do not replace the interface of the outer call", function () {
      const sum = lib.func("fixture_variadic_sum", c_int32, [c_void_p, c_int32]);
      const inner = [];
      // More variadic signatures than the interfaces kept in cache (16).
      const nested = callback(
        () => {
          for (let n = 1; n <= 20; n++) {
            inner.push(sum(null, n, ...Array.from({ length: n }, (_, i) => i + 1)));
          }
        },
        null,
        [],
      );
      try {
        assert.strictEqual(sum(nested, 3, 10, 20, 30), 60);
        assert.deepStrictEqual(
          inner,
          Array.from({ length: 20 }, (_, i) => ((i + 1) * (i + 2)) / 2),
        );
        assert.strictEqual(sum(null, 3, 1, 2, 3), 6);
      } finally {
        nested.release();
      }
    });
  });

  describe("pointers", function () {
    it("byref(pointer) passes the memory of the pointer (T**), so C can re-point it", function () {
      const p = POINTER(c_int32).create();
      lib.func("fixture_point_to_static", null, [c_void_p])(ctypes.byref(p));
      assert.strictEqual(p.contents.value, 42);
      assert.notStrictEqual(addressof(p), p.address);
      const q = ctypes.pointer(new ctypes.c_int32(7));
      assert.notStrictEqual(addressof(q), addressof(q.contents));
    });

    it("a POINTER(struct()) parameter takes an instance of that definition by address, also as an out parameter", function () {
      const Def = ctypes.struct({ x: c_int32, y: c_int32 });
      const Other = ctypes.struct({ x: c_int32, y: c_int32 });
      const address = lib.__getitem__("fixture_address");
      address.argtypes = [POINTER(Def)];
      address.restype = c_size_t;
      const s = Def.create({ x: 1, y: 2 });
      assert.strictEqual(address(s), BigInt(addressof(s)));
      assert.throws(() => address(Other.create()), ArgumentError);
      const out = CFUNCTYPE(c_size_t, POINTER(Def))(["fixture_address", lib], [[2, "p"]]);
      assert.deepStrictEqual(out(), { x: 0, y: 0 });
    });

    it("a c_char_p Buffer view without a final NUL is passed as a terminated copy (sync and async); one ending in NUL is passed as is", async function () {
      const length = lib.func("fixture_string_length", c_size_t, [c_char_p]);
      const view = Buffer.from("abXYZ\0").subarray(0, 2);
      assert.strictEqual(length(view), 2n);
      assert.strictEqual(await length.callAsync(view), 2n);
      const echo = lib.func("fixture_echo_pointer", c_void_p, [c_char_p]);
      const terminated = Buffer.from("ab\0");
      assert.strictEqual(echo(terminated), BigInt(addressof(terminated)));
      const empty = lib.func("fixture_echo_pointer", c_void_p, [c_void_p]);
      assert.notStrictEqual(empty(Buffer.alloc(0)), null);
      assert.notStrictEqual(await empty.callAsync(Buffer.alloc(0)), null);
    });

    it("memory views without argtypes pass their address, an empty one a valid pointer (sync and async)", async function () {
      const address = lib.func("fixture_address", c_size_t, []);
      const text = ctypes.create_string_buffer(8);
      const units = new Uint16Array(4);
      assert.strictEqual(address(text), BigInt(addressof(text)));
      assert.strictEqual(await address.callAsync(text), BigInt(addressof(text)));
      assert.strictEqual(address(units), BigInt(addressof(units)));
      assert.notStrictEqual(address(Buffer.alloc(0)), 0n);
      assert.notStrictEqual(await address.callAsync(Buffer.alloc(0)), 0n);
    });

    it("a byte view returned by a c_wchar_p subclass from_param is passed with a wide NUL after it", async function () {
      class Wide extends ctypes.c_wchar_p {
        static from_param(value) {
          return value;
        }
      }
      const length = lib.func("fixture_wstring_length", c_size_t, [Wide]);
      const units = Buffer.from("abcX\0", "utf16le");
      if (ctypes.sizeof(ctypes.c_wchar) === 2) {
        assert.strictEqual(length(units.subarray(0, 6)), 3n);
        // An odd length ends with a partial character, then the wide NUL.
        assert.strictEqual(length(units.subarray(0, 5)), 3n);
        assert.strictEqual(await length.callAsync(units.subarray(0, 4)), 2n);
      } else {
        const wide = Buffer.alloc(20);
        for (const [i, ch] of [..."abcX"].entries()) wide.writeUInt32LE(ch.charCodeAt(0), i * 4);
        assert.strictEqual(length(wide.subarray(0, 12)), 3n);
        assert.strictEqual(await length.callAsync(wide.subarray(0, 8)), 2n);
      }
    });

    it("a JS string for a POINTER(c_char) parameter is passed as NUL-terminated UTF-8, as c_char_p.from_param takes it", async function () {
      const length = lib.func("fixture_string_length", c_size_t, [POINTER(ctypes.c_char)]);
      assert.strictEqual(length("h\u00e9llo"), 6n);
      assert.strictEqual(await length.callAsync("abc"), 3n);
    });
  });

  describe("callbacks and threads", function () {
    it("a callback called from another thread does not run JavaScript", async function () {
      const first = lib.func("fixture_first_char_after", c_int32, [c_char_p, c_void_p]);
      let called = false;
      const cb = callback(
        () => {
          called = true;
        },
        null,
        [],
      );
      try {
        // callAsync runs the C function on a worker thread, which calls cb there.
        assert.strictEqual(await first.callAsync("xyz", cb), "x".charCodeAt(0));
        assert.strictEqual(called, false);
        assert.match(cb._callback.getLastError(), /thread other than the one that created it/);
        assert.strictEqual(first("abc", cb), "a".charCodeAt(0));
        assert.strictEqual(called, true);
      } finally {
        cb.release();
      }
    });
  });

  describe("use_errno", { skip: process.platform === "win32" && "errno belongs to each C runtime on Windows" }, function () {
    it("the call sees set_errno() and get_errno() returns the errno it left, as in Python", async function () {
      const plain = new CDLL(FIXTURE);
      const withErrno = new CDLL(FIXTURE, { use_errno: true });
      try {
        plain.func("fixture_errno_set", null, [c_int32])(5);
        const get = withErrno.func("fixture_errno_get", c_int32, []);
        ctypes.set_errno(77);
        assert.strictEqual(get(), 77);
        withErrno.func("fixture_errno_set", null, [c_int32])(123);
        assert.strictEqual(ctypes.get_errno(), 123);
        // The system errno is restored after each call.
        assert.strictEqual(plain.func("fixture_errno_get", c_int32, [])(), 5);
        ctypes.set_errno(88);
        assert.strictEqual(await get.callAsync(), 88);
        assert.strictEqual(ctypes.get_errno(), 88);
      } finally {
        withErrno.close();
        plain.close();
      }
    });
  });

  describe("per-call native state", function () {
    it("numeric pointer hints preserve the declared pointer type in argument errors", function () {
      const raw = new ctypes.Library(FIXTURE);
      try {
        for (const [type, name] of [
          [ctypes.CType.POINTER, "c_void_p"],
          [ctypes.CType.STRING, "c_char_p"],
        ]) {
          const address = raw.func("fixture_address", ctypes.CType.SIZE_T, [type]);
          const error = { name: "ArgumentError", message: `argument 1: TypeError: 'float' object cannot be interpreted as ctypes.${name}` };
          assert.throws(() => address.call(0.5), error);
          assert.strictEqual(address.call(0), 0n);
          assert.throws(() => address.call(0.5), error);
        }
      } finally {
        raw.close();
      }
    });

    it("extra argument types set for a call with another argument count do not reach the next call", function () {
      const raw = new ctypes.Library(FIXTURE);
      try {
        const sum = raw.func("fixture_variadic_sum", ctypes.CType.INT32, [ctypes.CType.POINTER, ctypes.CType.INT32]);
        // As left by a JS wrapper whose native call never started (e.g. a
        // spread of too many arguments): 40000 arguments, not 3.
        sum._setTypedExtras(ctypes.CType.DOUBLE, 40000);
        assert.strictEqual(sum.call(null, 1, 7), 7);
        const point = new ctypes.StructType();
        point.addField("x", ctypes.CType.INT32);
        sum._setStructExtras([point], 40000);
        assert.strictEqual(sum.call(null, 1, 7), 7);
        // The same for a registered set of layouts, which only exists once registered.
        assert.throws(() => sum._setTypedExtras(0, 3, 0), { name: "TypeError" });
        const set = sum._registerStructExtras([point]);
        assert.strictEqual(set, 0);
        assert.throws(() => sum._setTypedExtras(0, 3, 1), { name: "TypeError" });
        sum._setTypedExtras(0, 40000, set);
        assert.strictEqual(sum.call(null, 1, 7), 7);
      } finally {
        raw.close();
      }
    });

    it("a one-pointer call takes the extra argument types left for it, so they do not reach a later call", function () {
      const raw = new ctypes.Library(FIXTURE);
      try {
        const rows = raw.func("fixture_packed_rows_reference", ctypes.CType.UINT32, [ctypes.CType.POINTER]);
        const bytes = Buffer.alloc(256);
        const point = new ctypes.StructType();
        point.addField("x", ctypes.CType.INT32);
        // As left by a JS wrapper whose native call with 2 arguments never
        // started; the direct path of the next one-pointer call drops them.
        rows._setStructExtras([point], 2);
        assert.strictEqual(rows.call(bytes), 0);
        assert.strictEqual(rows.call(bytes, 0), 0);
      } finally {
        raw.close();
      }
    });

    it("callAsync rejects a string extra argument holding a NUL, as the synchronous call", async function () {
      const length = new CDLL(FIXTURE).fixture_wstring_length;
      length.restype = c_size_t;
      await assert.rejects(length.callAsync("a\0b"), { name: "ArgumentError", message: "argument 1: ValueError: embedded null character" });
      assert.strictEqual(await length.callAsync("ab"), 2n);
    });

    it("callAsync reads any non-zero c_bool result byte as true", async function () {
      const byte = lib.func("fixture_bool_byte", ctypes.c_bool, []);
      const flag = lib.func("fixture_bool_byte_from", ctypes.c_bool, [ctypes.c_bool]);
      assert.deepStrictEqual(await Promise.all([byte.callAsync(), flag.callAsync(true), flag.callAsync(false)]), [true, true, false]);
    });

    it("an access violation in callAsync rejects with the Windows exception", { skip: process.platform !== "win32" && "Windows SEH only" }, async function () {
      const read = lib.func("fixture_fault_read", c_int32, [c_size_t]);
      await assert.rejects(read.callAsync(8), { message: "exception: access violation reading 0x0000000000000008" });
      assert.strictEqual(await lib.func("fixture_bool_byte", ctypes.c_bool, []).callAsync(), true);
    });

    it("guards ctypes-struct-call against mid-getter close(), SliceTarget custom keys, prototype pollution, read-only callback.pointer, and StructType own fields", function () {
      // 1. Mid-getter lib.close() on CDLL.func(..., [struct()]) must fail while call is active
      const tempLib = new CDLL(FIXTURE);
      try {
        const Point = ctypes.struct({ x: c_int32, y: c_int32 });
        const sumPoint = tempLib.func("fixture_point_sum", c_int32, [Point]);
        assert.throws(
          () =>
            sumPoint({
              get x() {
                tempLib.close();
                return 1;
              },
              y: 2,
            }),
          /Cannot close|while calls|Library is closed/,
        );
        if (tempLib._lib.loaded) {
          assert.strictEqual(sumPoint({ x: 10, y: 20 }), 30);
        }
      } finally {
        tempLib.close();
      }

      // 2. SliceTarget custom properties/symbols on array.from_buffer and array(struct)[0]
      const arr = ctypes.ARRAY(c_int32, 3).from_buffer(Buffer.alloc(12));
      arr.tag = "hello";
      assert.strictEqual(arr.tag, "hello");
      assert.strictEqual("tag" in arr, true);
      assert.strictEqual(delete arr.tag, true);
      assert.strictEqual("tag" in arr, false);

      const PairDef = ctypes.struct({ x: c_int32, y: c_int32 });
      const elem = ctypes.ARRAY(PairDef, 2)()[0];
      elem.extra = 42;
      assert.strictEqual(elem.extra, 42);
      assert.strictEqual("extra" in elem, true);
      assert.strictEqual(delete elem.extra, true);
      assert.strictEqual("extra" in elem, false);

      // 3. Mid-getter Object.prototype pollution on struct().create()
      const S = ctypes.struct({ x: c_int32, y: c_int32 });
      try {
        const s = S.create({
          get x() {
            Object.prototype.y = 42;
            return 1;
          },
        });
        assert.strictEqual(s.x, 1);
        assert.strictEqual(s.y, 0);
      } finally {
        delete Object.prototype.y;
      }

      // 4. callback().pointer and threadSafeCallback().pointer are read-only while live
      const cb = ctypes.callback((v) => v, c_int32, [c_int32]);
      const ts = ctypes.threadSafeCallback((v) => v, c_int32, [c_int32]);
      try {
        assert.throws(() => {
          cb.pointer = 0n;
        }, TypeError);
        assert.throws(() => {
          ts.pointer = 0n;
        }, TypeError);
      } finally {
        cb.release();
        ts.release();
      }

      // 5. StructType.create() keeps own field accessors, Object constructor, and resists Object.prototype.value pollution
      const rawType = new ctypes.StructType().addField("x", ctypes.CType.INT32).addField("y", ctypes.CType.INT32);
      Object.prototype.value = 123;
      try {
        const rawInst = rawType.create({ x: 7, y: 9 });
        assert.strictEqual(Object.hasOwn(rawInst, "x"), true);
        assert.strictEqual(Object.hasOwn(rawInst, "y"), true);
        assert.strictEqual(rawInst.constructor, Object);
        assert.strictEqual(rawInst.x, 7);
        assert.strictEqual(rawInst.y, 9);
      } finally {
        delete Object.prototype.value;
      }

      // 6. POINTER(T).fromBuffer captures address even on non-zero byteOffset detachable ArrayBuffer views
      const ab = new ArrayBuffer(8);
      const offsetBuf = Buffer.from(ab, 4, 4);
      const pFromBuf = ctypes.POINTER(c_int32).fromBuffer(offsetBuf);
      const addrBefore = pFromBuf.address;
      ab.transfer();
      assert.strictEqual(pFromBuf.address, addrBefore);

      // 7. Array Proxy and FastArrayView treat only canonical integer keys as indices (no "" / "01" / "1.0" coercion)
      const IntArr2 = ctypes.array(c_int32, 2);
      const arrInst = IntArr2.create([10, 20]);
      assert.strictEqual("01" in arrInst, false);
      assert.strictEqual("1.0" in arrInst, false);
      assert.strictEqual(Object.getOwnPropertyDescriptor(arrInst, "01"), undefined);
      assert.strictEqual(arrInst[""], undefined);
      assert.strictEqual(arrInst["01"], undefined);
      arrInst[""] = 77;
      arrInst["01"] = 88;
      assert.strictEqual(arrInst[0], 10);
      assert.strictEqual(arrInst[1], 20);
      assert.strictEqual(arrInst[""], 77);
      assert.strictEqual(arrInst["01"], 88);

      // 8. union().toObject() stays synchronized with native memory in both external-buffer and mirror modes
      const UMirror = ctypes.union({ i: c_int32, u: c_uint32 });
      const backing = Buffer.alloc(8);
      backing.writeInt32LE(1234, 0);
      const backingAddr = ctypes.addressof(backing);
      const uFromMirror = ctypes.defineUnion({ i: c_int32, u: c_uint32 }, { anonymousOrder: [] });
      assert.deepStrictEqual(uFromMirror._anonymous_, []);
      const uInst = uFromMirror.from_address(backingAddr);
      const liveUnionObj = UMirror.toObject(uInst._buffer);
      assert.strictEqual(liveUnionObj.i, 1234);
      backing.writeInt32LE(5678, 0);
      assert.strictEqual(liveUnionObj.i, 5678);
      liveUnionObj.i = -42;
      assert.strictEqual(backing.readInt32LE(0), -42);

      // 9. FastFuncPtr reading ._ffi caches the resolved fallback without breaking subsequent primitive or CData calls
      const doubleCb = ctypes.callback((v) => v * 2, c_int32, [c_int32]);
      try {
        const fnWithFfi = ctypes.CFUNCTYPE(c_int32, c_int32)(doubleCb.pointer);
        void fnWithFfi._ffi;
        assert.strictEqual(fnWithFfi(19), 38);
        assert.strictEqual(fnWithFfi(new c_int32(23)), 46);
      } finally {
        doubleCb.release();
      }
    });

    it("exercises BinarySameEntry, CoreDirectEntry arities 1..4, UnaryStringEntry<R>, UnaryPointerCall<R> and struct-call zero/copy plans", function () {
      const { c_bool, c_double, c_float, c_int64, c_size_t, c_uint8, c_void, c_void_p, c_char_p } = ctypes;

      // 1. BinarySameEntry<T> across int32, double, int64, bool (entry, .call, errcheck, object fallback, wrong arity)
      const addI32Cb = ctypes.callback((a, b) => (a + b) | 0, c_int32, [c_int32, c_int32]);
      const addF64Cb = ctypes.callback((a, b) => a + b, c_double, [c_double, c_double]);
      const addI64Cb = ctypes.callback((a, b) => a + b, c_int64, [c_int64, c_int64]);
      const xorBoolCb = ctypes.callback((a, b) => a !== b, c_bool, [c_bool, c_bool]);
      // 2. CoreDirectEntry<R, 1..4>
      const core1Cb = ctypes.callback((a) => a * 1.5, c_double, [c_int32]);
      const core2Cb = ctypes.callback((a, b) => Math.trunc(a + b), c_int32, [c_int32, c_double]);
      const core3Cb = ctypes.callback((a, b, c) => a + b + c, c_double, [c_int32, c_double, c_float]);
      const core4Cb = ctypes.callback((a, b, c, d) => Math.trunc(a + b + c + d), c_int32, [c_int32, c_double, c_float, c_int32]);
      let voidAcc = 0;
      const coreVoidCb = ctypes.callback(
        (a, b) => {
          voidAcc = Math.trunc(a + b);
        },
        c_void,
        [c_int32, c_double],
      );
      // 3. UnaryStringEntry<R> (size_t, int32, double, void) & UnaryPointerCall<VerifiedView, R>
      const strLenCb = ctypes.callback((s) => (s === null ? 999n : BigInt(Buffer.byteLength(s, "utf8"))), c_size_t, [c_char_p]);
      const strCodeCb = ctypes.callback((s) => (s === null ? -1 : s.charCodeAt(0) || 0), c_int32, [c_char_p]);
      let detachNext = null;
      const ptrReadCb = ctypes.callback(
        (p) => {
          if (p === null) return -7;
          const v = ctypes.POINTER(c_int32).fromAddress(p)[0];
          if (detachNext !== null) {
            const ab = detachNext;
            detachNext = null;
            ab.transfer();
          }
          return v;
        },
        c_int32,
        [c_void_p],
      );

      // 4. struct-call padding-only zeroing, omitted fields, union overlap, instance copy, custom from_param, Structure return
      const Padded = ctypes.struct({ a: c_uint8, b: c_int32 });
      const PaddedBytes = ctypes.struct({ raw: ctypes.array(c_uint8, 8) });
      const inspectPaddedCb = ctypes.callback(
        (v) => {
          // Verify padding bytes 1..3 are always zeroed
          assert.strictEqual(v.raw[1], 0);
          assert.strictEqual(v.raw[2], 0);
          assert.strictEqual(v.raw[3], 0);
          const view = new DataView(v._buffer.buffer, v._buffer.byteOffset, 8);
          return v.raw[0] + view.getInt32(4, true) * 1000;
        },
        c_int32,
        [PaddedBytes],
      );
      const NumUnion = ctypes.union({ i: c_int32, d: c_double });
      const readUnionCb = ctypes.callback((u) => u.i, c_int32, [NumUnion]);

      class PointClass extends ctypes.Structure {
        static _fields_ = [
          ["x", c_int32],
          ["y", c_int32],
        ];
      }
      let customFromParamCalls = 0;
      class CustomPointClass extends ctypes.Structure {
        static _fields_ = [
          ["x", c_int32],
          ["y", c_int32],
        ];
        static from_param(val) {
          customFromParamCalls++;
          return super.from_param(val);
        }
      }

      try {
        const addI32 = ctypes.CFUNCTYPE(c_int32, c_int32, c_int32)(addI32Cb.pointer);
        const addF64 = ctypes.CFUNCTYPE(c_double, c_double, c_double)(addF64Cb.pointer);
        const addI64 = ctypes.CFUNCTYPE(c_int64, c_int64, c_int64)(addI64Cb.pointer);
        const xorBool = ctypes.CFUNCTYPE(c_bool, c_bool, c_bool)(xorBoolCb.pointer);
        assert.strictEqual(addI32(14, 28), 42);
        assert.strictEqual(addI32(new c_int32(5), { _as_parameter_: 6 }), 11);
        assert.throws(() => addI32(5, { valueOf: () => 6 }), /'dict' object cannot be interpreted as an integer/);
        assert.throws(() => addI32(1), /takes at least 2 arguments/);
        addI32.errcheck = (res) => res + 100;
        assert.strictEqual(addI32(2, 3), 105);
        addI32.errcheck = null;
        assert.strictEqual(addF64(1.25, 2.75), 4.0);
        assert.strictEqual(addI64(10000000000n, 23n), 10000000023n);
        assert.strictEqual(xorBool(true, false), true);
        assert.strictEqual(xorBool(true, true), false);

        // Also exercise CDLL.prototype.func fast entries directly (CoreDirectEntry<double, 4>, UnaryStringEntry<uint64_t>, UnaryPointerCall<true, uint64_t>)
        const exactMixed = lib.func("fixture_exact_mixed", c_double, [c_int32, c_double, c_float, c_int32]);
        const fixtureStrLen = lib.func("fixture_string_length", c_size_t, [c_char_p]);
        const fixtureAddr = lib.func("fixture_address", c_size_t, [c_void_p]);
        assert.strictEqual(exactMixed(1, 2.5, 0.5, 4), exactMixed(new c_int32(1), 2.5, 0.5, 4));
        assert.strictEqual(fixtureStrLen("hello world"), 11n);
        const addrBuf = Buffer.alloc(8);
        assert.strictEqual(fixtureAddr(addrBuf), ctypes.addressof(addrBuf));

        const core1 = ctypes.CFUNCTYPE(c_double, c_int32)(core1Cb.pointer);
        const core2 = ctypes.CFUNCTYPE(c_int32, c_int32, c_double)(core2Cb.pointer);
        const core3 = ctypes.CFUNCTYPE(c_double, c_int32, c_double, c_float)(core3Cb.pointer);
        const core4 = ctypes.CFUNCTYPE(c_int32, c_int32, c_double, c_float, c_int32)(core4Cb.pointer);
        const coreVoid = ctypes.CFUNCTYPE(c_void, c_int32, c_double)(coreVoidCb.pointer);
        assert.strictEqual(core1(6), 9.0);
        assert.strictEqual(core2(10, 2.75), 12);
        assert.strictEqual(core3(1, 2.5, 0.5), 4.0);
        assert.strictEqual(core4(1, 2.0, 3.0, 4), 10);
        assert.strictEqual(core4(new c_int32(1), 2.0, 3.0, 4), 10);
        assert.strictEqual(coreVoid(7, 8.9), undefined);
        assert.strictEqual(voidAcc, 15);

        const strLen = ctypes.CFUNCTYPE(c_size_t, c_char_p)(strLenCb.pointer);
        const strCode = ctypes.CFUNCTYPE(c_int32, c_char_p)(strCodeCb.pointer);
        assert.strictEqual(strLen("hello"), 5n);
        assert.strictEqual(strLen(null), 999n);
        // Multibyte boundary near 512 B inline string buffer and >512 B long string hint
        const nearBoundary = "a".repeat(506) + "😀";
        assert.strictEqual(strLen(nearBoundary), BigInt(Buffer.byteLength(nearBoundary, "utf8")));
        const longStr = "x".repeat(1200);
        assert.strictEqual(strLen(longStr), 1200n);
        assert.strictEqual(strCode("Z"), 90);
        assert.strictEqual(strCode(Buffer.from("A\0")), 65);

        const ptrRead = ctypes.CFUNCTYPE(c_int32, c_void_p)(ptrReadCb.pointer);
        const i32View = new Int32Array([12345]);
        assert.strictEqual(ptrRead(i32View), 12345);
        assert.strictEqual(ptrRead(null), -7);
        const detachableAb = new ArrayBuffer(4);
        new Int32Array(detachableAb)[0] = 777;
        detachNext = detachableAb;
        assert.throws(() => ptrRead(new Int32Array(detachableAb)), /memory was detached/);

        // Padding-only zeroing + omitted field clearing after dirty slot
        const callPadded = ctypes.CFUNCTYPE(c_int32, Padded)(inspectPaddedCb.pointer);
        assert.strictEqual(callPadded({ a: 9, b: 77 }), 77009);
        assert.strictEqual(callPadded({ a: 5 }), 5);
        assert.strictEqual(callPadded({}), 0);

        // Union omitted second field must NOT overwrite field 0
        const callUnion = ctypes.CFUNCTYPE(c_int32, NumUnion)(readUnionCb.pointer);
        assert.strictEqual(callUnion({ i: 4242 }), 4242);

        // Direct instance copy for struct() and class extends Structure + custom from_param + Proxy
        const Point = ctypes.struct({ x: c_int32, y: c_int32 });
        const sumStruct = lib.func("fixture_point_sum", c_int32, [Point]);
        const sumClass = lib.func("fixture_point_sum", c_int32, [PointClass]);
        const sumCustomClass = lib.func("fixture_point_sum", c_int32, [CustomPointClass]);
        const makeClass = lib.func("fixture_point_make", PointClass, [c_int32, c_int32]);

        const ptStruct = Point.create({ x: 11, y: 22 });
        assert.strictEqual(sumStruct(ptStruct), 33);
        let proxyGets = 0;
        const proxiedPlain = new Proxy(
          { x: 4, y: 6 },
          {
            get(target, prop, recv) {
              if (prop === "x" || prop === "y") proxyGets++;
              return Reflect.get(target, prop, recv);
            },
          },
        );
        assert.strictEqual(sumStruct(proxiedPlain), 10);
        assert.ok(proxyGets >= 2);

        const ptClass = new PointClass({ x: 15, y: 25 });
        assert.strictEqual(sumClass(ptClass), 40);
        const ptCustom = new CustomPointClass({ x: 8, y: 9 });
        assert.strictEqual(sumCustomClass(ptCustom), 17);
        assert.strictEqual(customFromParamCalls, 1);

        // Single-copy Structure return produces independent instances across calls
        const r1 = makeClass(3, 4);
        const r2 = makeClass(30, 40);
        assert.ok(r1 instanceof PointClass);
        assert.ok(r2 instanceof PointClass);
        assert.deepStrictEqual([r1.x, r1.y], [3, 4]);
        assert.deepStrictEqual([r2.x, r2.y], [30, 40]);

        // Adversarial struct-call guards:
        // (a) mid-getter lib.close() blocked by scope.active on struct-call (or rejected as closed in mirror mode)
        {
          using tempLib = new ctypes.CDLL(FIXTURE);
          const tempSum = tempLib.func("fixture_point_sum", c_int32, [Point]);
          const expectedCloseErr = process.env.NODE_CTYPES_NO_EXTERNAL_BUFFERS === "1" ? /Library is closed/ : /Cannot close the library while calls to its functions are in progress/;
          assert.throws(
            () =>
              tempSum({
                get x() {
                  tempLib.close();
                  return 1;
                },
                y: 2,
              }),
            expectedCloseErr,
          );
          if (process.env.NODE_CTYPES_NO_EXTERNAL_BUFFERS !== "1") {
            assert.strictEqual(tempLib._lib.loaded, true);
            assert.strictEqual(tempSum({ x: 10, y: 20 }), 30);
          }
        }

        // (b) Point.create getter mutating Object.prototype.x before field 0 read does not leak inherited field
        {
          const origCreate = Point.create;
          Object.defineProperty(Point, "create", {
            configurable: true,
            get() {
              Object.prototype.x = 999;
              return origCreate;
            },
          });
          try {
            assert.strictEqual(sumStruct({ y: 4 }), 4);
          } finally {
            delete Object.prototype.x;
            Object.defineProperty(Point, "create", { configurable: true, writable: true, value: origCreate });
          }
        }

        // (c) Object.prototype setter installed mid-call cannot hijack struct() return own properties (matches structResultReaders)
        {
          const SingleI32 = ctypes.struct({ x: c_int32 });
          const makeFromStruct = lib.func("fixture_point_make", Point, [SingleI32, c_int32]);
          let setterRan = false;
          try {
            const out = makeFromStruct(
              {
                get x() {
                  Object.defineProperty(Object.prototype, "y", {
                    configurable: true,
                    set() {
                      setterRan = true;
                    },
                  });
                  return 3;
                },
              },
              4,
            );
            assert.strictEqual(setterRan, false);
            assert.strictEqual(Object.hasOwn(out, "y"), true);
            assert.deepStrictEqual([out.x, out.y], [3, 4]);
          } finally {
            delete Object.prototype.y;
          }
          assert.deepStrictEqual(makeFromStruct({ x: 5 }, 6), { x: 5, y: 6 });
        }

        // (d) Oversized from_buffer Structure instance ignores patched subarray on Buffer.prototype
        {
          const bigBuf = Buffer.alloc(32);
          bigBuf.writeInt32LE(12, 0);
          bigBuf.writeInt32LE(34, 4);
          const fromBig = PointClass.from_buffer(bigBuf);
          const origSubarray = Buffer.prototype.subarray;
          Buffer.prototype.subarray = () => {
            throw new Error("patched Buffer.prototype.subarray must not run");
          };
          try {
            assert.strictEqual(sumClass(fromBig), 46);
          } finally {
            Buffer.prototype.subarray = origSubarray;
          }
        }

        // (e) size <= pointerSize struct instance observes mutation from later argument's _as_parameter_ getter
        {
          const sumExtra = lib.func("fixture_point_sum_extra", c_int32, [Point, c_int32]);
          const mutablePt = Point.create({ x: 1, y: 2 });
          assert.strictEqual(
            sumExtra(mutablePt, {
              get _as_parameter_() {
                mutablePt.x = 100;
                return 0;
              },
            }),
            102,
          );
        }
      } finally {
        addI32Cb.release();
        addF64Cb.release();
        addI64Cb.release();
        xorBoolCb.release();
        core1Cb.release();
        core2Cb.release();
        core3Cb.release();
        core4Cb.release();
        coreVoidCb.release();
        strLenCb.release();
        strCodeCb.release();
        ptrReadCb.release();
        inspectPaddedCb.release();
        readUnionCb.release();
      }
    });

    it("GetLastError() keeps the value of the previous call across garbage collections", { skip: process.platform !== "win32" && "Windows only" }, function () {
      v8.setFlagsFromString("--expose-gc");
      const gc = vm.runInNewContext("gc");
      const kernel32 = new ctypes.WinDLL("kernel32");
      try {
        const setError = kernel32.SetLastError;
        setError.argtypes = [c_uint32];
        setError.restype = null;
        const getError = kernel32.GetLastError;
        getError.argtypes = [];
        getError.restype = c_uint32;
        for (let i = 0; i < 20; i++) {
          setError(126 + i);
          gc();
          assert.strictEqual(getError(), 126 + i);
          assert.strictEqual(ctypes.GetLastError(), 126 + i);
        }
      } finally {
        kernel32.close();
      }
    });
  });
});
