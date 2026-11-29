import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import * as c from "node-ctypes";
import { FIXTURE, LIBC } from "../_support.js";

const { ARRAY } = c;

describe("TestCallbacks", function () {
  let libc;
  beforeEach(() => {
    libc = new c.CDLL(LIBC);
  });

  it("test_bool_result_truth", function () {
    // bool_set: the truth value of the result object, without _as_parameter_.
    const result = (value) => c.CFUNCTYPE(c.c_bool)(() => value)();
    assert.equal(result([]), false);
    assert.equal(result(Buffer.alloc(0)), false);
    assert.equal(result([0]), true);
    assert.equal(result({ _as_parameter_: 0 }), true);
    assert.equal(result(new c.c_int(0)), false);
    assert.equal(result(new c.c_int(2)), true);
  });

  it("test_qsort_callback", function () {
    const values = ARRAY(c.c_int, 5)(5, 2, 8, 1, 9);
    const compare_type = c.CFUNCTYPE(c.c_int, c.c_void_p, c.c_void_p);
    const compare = compare_type((first, second) => c.cast(first, c.POINTER(c.c_int)).contents.value - c.cast(second, c.POINTER(c.c_int)).contents.value);
    const qsort = libc.qsort;
    qsort.argtypes = [c.c_void_p, c.c_size_t, c.c_size_t, c.c_void_p];
    qsort.restype = null;
    qsort(values, 5, c.sizeof(c.c_int), compare);
    assert.deepEqual([...values], [1, 2, 5, 8, 9]);
  });

  it("test_qsort_reverse_callback", function () {
    const values = ARRAY(c.c_int, 4)(3, 1, 4, 2);
    const compare_type = c.CFUNCTYPE(c.c_int, c.c_void_p, c.c_void_p);
    const compare = compare_type((first, second) => c.cast(second, c.POINTER(c.c_int)).contents.value - c.cast(first, c.POINTER(c.c_int)).contents.value);
    const qsort = libc.qsort;
    qsort.argtypes = [c.c_void_p, c.c_size_t, c.c_size_t, c.c_void_p];
    qsort.restype = null;
    qsort(values, 4, c.sizeof(c.c_int), compare);
    assert.deepEqual([...values], [4, 3, 2, 1]);
  });

  it("test_qsort_float_callback", function () {
    const values = ARRAY(c.c_float, 3)(3.14, 1.41, 2.71);
    const compare_type = c.CFUNCTYPE(c.c_int, c.c_void_p, c.c_void_p);
    const callback = compare_type((first, second) => {
      const first_value = c.cast(first, c.POINTER(c.c_float)).contents.value;
      const second_value = c.cast(second, c.POINTER(c.c_float)).contents.value;
      return Number(first_value > second_value) - Number(first_value < second_value);
    });
    const qsort = libc.qsort;
    qsort.argtypes = [c.c_void_p, c.c_size_t, c.c_size_t, c.c_void_p];
    qsort.restype = null;
    qsort(values, 3, c.sizeof(c.c_float), callback);
    for (const [index, expected] of [1.41, 2.71, 3.14].entries()) {
      assert.ok(Math.abs(values[index] - expected) < 0.0005);
    }
  });

  it("test_callback_properties", function () {
    const callback = c.CFUNCTYPE(c.c_int, c.c_void_p, c.c_void_p)(() => 0);
    assert.equal(typeof callback, "function");
    assert.equal(callback(null, null), 0);
    assert.ok(c.cast(callback, c.c_void_p).value);
  });

  it("test_aggregate_callback_constructs_before_copying_c_fields", function () {
    using lib = new c.CDLL(FIXTURE);
    const Words = ARRAY(c.c_int32, 2);
    for (const Base of [c.Structure, c.Union]) {
      const initialized = [];
      const received = [];
      class Record extends Base {
        static _fields_ =
          Base === c.Structure
            ? [
                ["x", c.c_int32],
                ["y", c.c_int32],
              ]
            : [
                ["scalar", c.c_int64],
                ["values", Words],
              ];
        constructor(...args) {
          super(...args);
          const view = Words.from_buffer(this);
          initialized.push([this, args.length, [...view], view]);
          view[0] = 90;
        }
      }
      const prototype = c.CFUNCTYPE(c.c_int32, Record);
      const callback = prototype((record) => {
        received.push(record);
        return Base === c.Structure ? record.x + record.y : record.values[0] + record.values[1];
      });
      try {
        let result;
        if (Base === c.Structure) {
          const invoke = lib.fixture_point_callback;
          invoke.argtypes = [prototype, c.c_int32, c.c_int32];
          invoke.restype = c.c_int32;
          result = invoke(callback, 3, 4);
        } else {
          const make = lib.fixture_return_union_make;
          make.argtypes = [c.c_int32, c.c_int32];
          make.restype = Record;
          result = callback(make(3, 4));
        }
        assert.equal(result, 7);
        assert.equal(initialized.length, 1);
        const [obj, argc, before, view] = initialized[0];
        assert.deepEqual([argc, before], [0, [0, 0]]);
        assert.equal(received[0], obj);
        assert.deepEqual([...view], [3, 4]);
        view[1] = 12;
        assert.equal(Base === c.Structure ? obj.y : obj.values[1], 12);
      } finally {
        callback.release();
      }
    }
  });

  it("test_callback_ignores_instance_call_attribute", function () {
    // The handler is invoked directly, like CPython's tp_call: own call/apply are ignored.
    const add = (first, second) => first + second;
    add.call = () => 99;
    add.apply = () => 99;
    const callback = c.CFUNCTYPE(c.c_int, c.c_int, c.c_int)(add);
    assert.equal(callback(3, 4), 7);
  });

  it("test_function_pointer_ignores_as_parameter_attribute", function () {
    const callback = c.CFUNCTYPE(c.c_int, c.c_int, c.c_int)((first, second) => first + second);
    const address = c.cast(callback, c.c_void_p).value;
    // _as_parameter_ is a read-only getter on the instance, so the override
    // lives on an object derived from it.
    const overridden = Object.create(callback, { _as_parameter_: { value: 0x1234n } });
    // memmove(dst, src, 0) copies nothing and returns dst.
    const memmove = libc.memmove;
    memmove.argtypes = [c.c_void_p, c.c_void_p, c.c_size_t];
    memmove.restype = c.c_void_p;
    assert.equal(memmove(overridden, null, 0), address);
    assert.equal(callback(3, 4), 7);
  });

  it("test_callback_two_by_value_aggregates", function () {
    const lib = new c.CDLL(FIXTURE);
    class Bytes33 extends c.Structure {
      static _fields_ = [["values", c.ARRAY(c.c_uint8, 33)]];
    }
    const cbType = c.CFUNCTYPE(c.c_int32, Bytes33, Bytes33, c.c_void_p);
    const seen = [];
    const cb = cbType((first, second, rawPtr) => {
      first.values[0] = 99;
      seen.push([first.values[0], second.values[0], second.values[32], rawPtr !== null]);
      return first.values[0] + second.values[0] + second.values[32];
    });
    try {
      const invoke = lib.fixture_callback_large_alias;
      invoke.argtypes = [cbType, c.c_uint8];
      invoke.restype = c.c_int32;
      assert.equal(invoke(cb, 10), 99 + 10 + 42);
      assert.deepEqual(seen, [[99, 10, 42, true]]);
    } finally {
      cb.release();
    }
  });

  it("test_pointer_result_types_are_rejected", function () {
    for (const restype of [c.POINTER(c.c_int32), c.CFUNCTYPE(c.c_int32)]) {
      assert.throws(() => c.CFUNCTYPE(restype)(() => null), { name: "TypeError", message: "invalid result type for callback function" });
    }
  });

  it("test_char_p_result_rejects_char_array", function () {
    const lib = new c.CDLL(FIXTURE);
    const f = lib.fixture_callback_string;
    f.argtypes = [c.c_void_p, c.c_char_p];
    f.restype = c.c_void_p;
    const CB = c.CFUNCTYPE(c.c_char_p, c.c_char_p);
    // The conversion error is reported as unraisable and C never receives the
    // array address; the C result itself is unspecified.
    const errors = [];
    const cb = CB(() => c.create_string_buffer("A"));
    cb.setErrorHandler((message) => errors.push(message));
    try {
      f(cb, "in");
      assert.deepEqual(errors, ["bytes or integer address expected instead of c_char_Array_2 instance"]);
    } finally {
      cb.release();
    }
  });

  // Callback result conversion errors are unraisable: collect their messages.
  function collectResultErrors(makers) {
    const errors = [];
    const callbacks = [];
    try {
      const results = makers.map((make) => make((callback) => (callbacks.push(callback), callback.setErrorHandler((message) => errors.push(message)), callback))());
      return [results, errors];
    } finally {
      for (const callback of callbacks) callback.release();
    }
  }

  it("test_simple_results_convert_c_data_as_other_objects", function () {
    const direct = (restype, result) => (track) => track(c.CFUNCTYPE(restype)(() => result));
    const [results, errors] = collectResultErrors([
      direct(c.c_int32, new c.c_int32(3)),
      direct(c.c_double, new c.c_int32(3)),
      direct(c.c_char, new c.c_char("a")),
      direct(c.c_char, 300),
      direct(c.c_bool, new c.c_int32(2)),
      direct(c.c_bool, new c.c_int32(0)),
      direct(c.c_char, 65n),
    ]);
    assert.deepEqual(results.slice(4), [true, false, "A"]);
    assert.equal(errors.length, 4);
    assert.match(errors[0], /^'c_[a-z0-9]+' object cannot be interpreted as an integer$/);
    assert.match(errors[1], /^must be real number, not c_[a-z0-9]+$/);
    assert.deepEqual(errors.slice(2), ["one character bytes, bytearray, or an integer in range(256) expected, not ctypes.c_char", "integer not in range(256)"]);
  });

  it("test_wchar_result_rejects_numbers", function () {
    const direct = (result) => (track) => track(c.CFUNCTYPE(c.c_wchar)(() => result));
    const [results, errors] = collectResultErrors([direct(65), direct(1.5), direct("Z")]);
    assert.equal(results[2], "Z");
    assert.deepEqual(errors, ["a unicode character expected, not instance of int", "a unicode character expected, not instance of float"]);
  });

  it("test_pointer_results_take_integer_addresses", function () {
    const value = new c.c_int32(5);
    const addressOf = (restype, result) => (track) => {
      const callback = track(c.CFUNCTYPE(restype)(() => result));
      return () => c.CFUNCTYPE(c.c_void_p)(c.cast(callback, c.c_void_p).value)();
    };
    const [results, errors] = collectResultErrors([
      addressOf(c.c_char_p, true),
      addressOf(c.c_char_p, false),
      addressOf(c.c_wchar_p, true),
      addressOf(c.c_void_p, true),
      addressOf(c.c_char_p, c.byref(value)),
      addressOf(c.c_wchar_p, c.byref(value)),
      addressOf(c.c_char_p, {}),
      addressOf(c.c_void_p, 1.5),
    ]);
    assert.deepEqual(results.slice(0, 4), [1n, null, 1n, 1n]);
    assert.deepEqual(errors, [
      "bytes or integer address expected instead of _ctypes.CArgObject instance",
      "unicode string or integer address expected instead of _ctypes.CArgObject instance",
      "bytes or integer address expected instead of dict instance",
      "cannot be converted to pointer",
    ]);
  });

  it("test_function_pointer_arguments_are_prototype_instances", function () {
    const G = c.CFUNCTYPE(c.c_int);
    const g = G(() => 9);
    const P = c.CFUNCTYPE(c.c_int, G);
    const seen = [];
    const p = P((h) => (seen.push([h instanceof G, h.constructor === G, h()]), 1));
    try {
      assert.ok(g instanceof G);
      assert.equal(g.constructor, G);
      assert.equal(G.name, "CFunctionType");
      assert.equal(c.ARRAY(G, 2).name, "CFunctionType_Array_2");
      assert.ok(!(g instanceof P));
      assert.equal(p(g), 1);
      assert.deepEqual(seen, [[true, true, 9]]);
    } finally {
      p.release();
      g.release();
    }
  });

  it("test_prototype_from_library", function () {
    const lib = new c.CDLL(FIXTURE);
    const P = c.CFUNCTYPE(c.c_int32, c.c_int32);
    assert.equal(P.in_dll(lib, "fixture_global_function")(7), 8);
    assert.equal(P(["fixture_scalar_i32", lib])(7), 7);
    assert.throws(() => P(["fixture_no_such_export", lib]), {
      name: "AttributeError",
      message: process.platform === "win32" ? "function 'fixture_no_such_export' not found" : /fixture_no_such_export/,
    });
    assert.throws(() => c.CFUNCTYPE(5, null), { name: "TypeError", message: "item 1 in _argtypes_ has no from_param method" });
    assert.throws(() => c.CFUNCTYPE("x"), { name: "TypeError", message: "_restype_ must be a type, a callable, or None" });
  });
});
