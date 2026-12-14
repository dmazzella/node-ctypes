import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import { ArgumentError, CDLL, CFUNCTYPE, Structure, Union, array, c_char_p, c_double, c_float, c_int32, c_longdouble, c_size_t, c_uint8, c_void_p, c_wchar, c_wchar_p, cast, create_unicode_buffer, sizeof } from "node-ctypes";
import { FIXTURE } from "../cpython_parity/_support.js";

class Point extends Structure {
  static _fields_ = [
    ["x", c_int32],
    ["y", c_int32],
  ];
}

class Bytes33 extends Structure {
  static _fields_ = [["data", array(c_uint8, 33)]];
}

class MixedUnion extends Union {
  static _fields_ = [
    ["i", c_int32],
    ["f", c_float],
  ];
}

class StructWithMixedUnion extends Structure {
  static _fields_ = [
    ["u", MixedUnion],
    ["tail", c_float],
  ];
}

class FloatUnion extends Union {
  static _fields_ = [
    ["a", c_float],
    ["b", c_float],
  ];
}

class StructWithFloatUnion extends Structure {
  static _fields_ = [
    ["u", FloatUnion],
    ["tail", c_float],
  ];
}

class LargeBytes300K extends Structure {
  static _fields_ = [["data", array(c_uint8, 300 * 1024)]];
}

describe("FFI dispatch path diagnostics and wide-string fast entry", () => {
  const lib = new CDLL(FIXTURE);
  after(() => lib.close());

  it("reports fixed, direct_frame and general dispatch paths via _inspectPlan()", () => {
    const fixedScalar = lib.func("fixture_scalar_i32", c_int32, [c_int32]);
    const fixedPlan = fixedScalar._ffi._inspectPlan();
    assert.equal(fixedPlan.path, "fixed");
    assert.equal(fixedPlan.hasFixedInvoker, true);
    assert.equal(fixedPlan.directFrame, false);
    assert.equal(fixedPlan.simpleCall, true);

    const fixedStruct = lib.func("fixture_scalar_i32", c_int32, [Point]);
    const fixedStructPlan = fixedStruct._ffi._inspectPlan();
    assert.equal(fixedStructPlan.path, "fixed");
    assert.equal(fixedStructPlan.hasFixedInvoker, true);

    const directPtrs = lib.func("fixture_current_thread", c_size_t, [c_void_p, c_void_p, c_int32, c_int32]);
    const directPtrsPlan = directPtrs._ffi._inspectPlan();
    assert.equal(directPtrsPlan.path, "direct_frame");
    assert.equal(directPtrsPlan.hasFixedInvoker, false);
    assert.equal(directPtrsPlan.directFrame, true);
    assert.match(directPtrsPlan.signature, /direct=yes/);

    const generalLongDouble = lib.func("fixture_scalar_double", c_double, [c_longdouble]);
    const generalLdPlan = generalLongDouble._ffi._inspectPlan();
    if (generalLdPlan.hasFixedInvoker) {
      assert.equal(generalLdPlan.path, "fixed");
    } else {
      assert.equal(generalLdPlan.path, "general");
      assert.equal(generalLdPlan.directFrame, false);
      assert.match(generalLdPlan.signature, /direct=no/);
    }

    const generalStruct = lib.func("fixture_scalar_i32", c_int32, [Bytes33, c_int32]);
    const generalStructPlan = generalStruct._ffi._inspectPlan();
    assert.equal(generalStructPlan.path, "general");
    assert.equal(generalStructPlan.hasFixedInvoker, false);
    assert.equal(generalStructPlan.directFrame, false);
    assert.match(generalStructPlan.signature, /direct=no/);

    // Nested unions keep baseline behavior (general AOT invoker, not fixed invoker)
    for (const StructType of [StructWithMixedUnion, StructWithFloatUnion]) {
      const fn = lib.func("fixture_scalar_i32", c_int32, [StructType]);
      const plan = fn._ffi._inspectPlan();
      assert.equal(plan.path, "general");
      assert.equal(plan.hasFixedInvoker, false);
    }
  });

  it("uses direct_frame and native entry for c_wchar_p signatures while preserving CPython semantics", () => {
    const wlen = lib.func("fixture_wstring_length", c_size_t, [c_wchar_p]);
    const wlenPlan = wlen._ffi._inspectPlan();
    assert.equal(wlenPlan.path, "direct_frame");
    assert.equal(wlenPlan.directFrame, true);
    assert.equal(wlenPlan.hasNativeEntry, true);
    assert.match(wlenPlan.signature, /wcstr/);
    assert.match(wlenPlan.signature, /direct=yes/);

    const mixed = lib.func("fixture_mixed_string_lengths", c_size_t, [c_char_p, c_wchar_p, c_char_p]);
    const mixedPlan = mixed._ffi._inspectPlan();
    assert.equal(mixedPlan.path, "direct_frame");
    assert.equal(mixedPlan.directFrame, true);
    assert.equal(mixedPlan.hasNativeEntry, true);

    const ptrAndWide = lib.func("fixture_current_thread", c_size_t, [c_void_p, c_wchar_p]);
    const ptrAndWidePlan = ptrAndWide._ffi._inspectPlan();
    assert.equal(ptrAndWidePlan.path, "direct_frame");
    assert.equal(ptrAndWidePlan.directFrame, true);

    // Short ASCII & non-BMP (surrogate pair = 2 wchar_t on Windows UTF-16, 1 wchar_t on POSIX UTF-32)
    assert.equal(Number(wlen("hello")), 5);
    const emojiLen = sizeof(c_wchar) === 2 ? 2 : 1;
    assert.equal(Number(wlen("a😀b")), 2 + emojiLen);

    // Mixed UTF-8 + wide + UTF-8 via native entry
    assert.equal(Number(mixed("abc", "defg", "hi")), 9);

    // Long wide string exceeding 512-byte inline buffer uses reusable scratch cleanly
    const longWide = "x".repeat(400);
    assert.equal(Number(wlen(longWide)), 400);
    assert.equal(Number(mixed("p", longWide, "q")), 402);

    // c_wchar_p instance & create_unicode_buffer defer cleanly to JS wrapper
    const wp = new c_wchar_p("from-instance");
    assert.equal(Number(wlen(wp)), 13);
    const ubuf = create_unicode_buffer("unicode-buf");
    assert.equal(Number(wlen(ubuf)), 11);

    // Plain Buffer and numbers must still fail with CPython ArgumentError
    assert.throws(() => wlen(Buffer.from("nope")), ArgumentError);
    assert.throws(() => wlen(12345), ArgumentError);
  });

  it("rejects non-string primitives on reentrant c_wchar_p and c_char_p calls (callback and errcheck)", () => {
    for (const [strType, bufferAccepted] of [
      [c_wchar_p, false],
      [c_char_p, true],
    ]) {
      let calls = 0;
      let reenterOnNext = false;
      let reentrantResults = null;
      let fn;

      const values = [7, 7n, true, Buffer.from("x"), null, undefined, "ok"];
      const sample = () =>
        values.map((v) => {
          try {
            return fn(v);
          } catch (e) {
            if (!(e instanceof ArgumentError)) throw e;
            return e.name;
          }
        });

      const TargetType = CFUNCTYPE(c_int32, c_void_p);
      const target = TargetType((ptr) => {
        calls++;
        if (reenterOnNext) {
          reenterOnNext = false;
          reentrantResults = sample();
          return 91;
        }
        return ptr === null ? 72 : 71;
      });

      try {
        fn = CFUNCTYPE(c_int32, strType)(cast(target, c_void_p).value);
        assert.equal(fn._ffi._inspectPlan().hasNativeEntry, true);

        const expected = ["ArgumentError", "ArgumentError", "ArgumentError", bufferAccepted ? 71 : "ArgumentError", 72, 72, 71];
        const expectedValidCalls = bufferAccepted ? 4 : 3;

        // 1. Ordinary top-level call
        calls = 0;
        assert.deepEqual(sample(), expected);
        assert.equal(calls, expectedValidCalls);

        // 2. Reentry from inside a native callback (call_depth_ == 1, no errcheck)
        calls = 0;
        reenterOnNext = true;
        reentrantResults = null;
        assert.equal(fn("outer"), 91);
        assert.deepEqual(reentrantResults, expected);
        assert.equal(calls, 1 + expectedValidCalls);

        // 3. Reentry from inside a native callback with errcheck active
        calls = 0;
        reenterOnNext = true;
        reentrantResults = null;
        fn.errcheck = (res) => res;
        assert.equal(fn("outer"), 91);
        assert.deepEqual(reentrantResults, expected);
        assert.equal(calls, 1 + expectedValidCalls);

        // 4. Reentry from inside errcheck itself (even after clearing errcheck to re-enable FastEntry)
        calls = 0;
        reentrantResults = null;
        fn.errcheck = (res) => {
          fn.errcheck = null;
          reentrantResults = sample();
          return res;
        };
        assert.equal(fn("outer"), 71);
        assert.deepEqual(reentrantResults, expected);
        assert.equal(calls, 1 + expectedValidCalls);
      } finally {
        target.release();
      }
    }
  });

  it("handles >256 KiB by-value aggregates cleanly and trims external call scratch", () => {
    const target = CFUNCTYPE(c_int32, LargeBytes300K)((s) => s.data[0] + s.data[300 * 1024 - 1]);
    try {
      const fn = CFUNCTYPE(c_int32, LargeBytes300K)(cast(target, c_void_p).value);
      const payload = new LargeBytes300K();
      payload.data[0] = 17;
      payload.data[300 * 1024 - 1] = 25;
      assert.equal(fn(payload), 42);
      assert.equal(fn(payload), 42);
    } finally {
      target.release();
    }
  });
});
