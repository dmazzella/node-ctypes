import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import * as c from "node-ctypes";
import { FIXTURE } from "../_support.js";

class Point extends c.Structure {
  static _fields_ = [
    ["x", c.c_int32],
    ["y", c.c_int32],
  ];
}

class IntAdapter {
  _as_parameter_ = 77;
}

describe("TestParamflags", function () {
  let lib;
  beforeEach(function () {
    lib = new c.CDLL(FIXTURE);
  });
  const divmod = () =>
    c.CFUNCTYPE(
      c.c_int32,
      c.c_int32,
      c.c_int32,
      c.POINTER(c.c_int32),
    )(
      ["fixture_divmod", lib],
      [
        [1, "a"],
        [1, "b"],
        [2, "rem"],
      ],
    );

  it("test_unknown_keyword_is_rejected", function () {
    const echo = c.CFUNCTYPE(c.c_size_t, c.c_size_t)(["fixture_echo_size_t", lib], [[1, "v", 9]]);
    assert.throws(() => echo({ vv: 5 }), { name: "TypeError", message: "call takes exactly 0 arguments (1 given)" });
    assert.equal(echo(), 9n);
    assert.equal(echo({ v: 3 }), 3n);
  });

  it("test_extra_positional_argument_is_rejected", function () {
    assert.throws(() => divmod()(17, 5, 1), { name: "TypeError", message: "call takes exactly 2 arguments (3 given)" });
  });

  it("test_keyword_for_output_parameter_is_rejected", function () {
    assert.throws(() => divmod()({ a: 17, b: 5, rem: new c.c_int32(0) }), { name: "TypeError", message: "call takes exactly 2 arguments (3 given)" });
  });

  it("test_extra_keyword_is_rejected", function () {
    assert.throws(() => divmod()({ a: 17, b: 5, zzz: 1 }), { name: "TypeError", message: "call takes exactly 2 arguments (3 given)" });
  });

  it("test_missing_required_argument_is_named", function () {
    assert.throws(() => divmod()(17), { name: "TypeError", message: "required argument 'b' missing" });
    assert.equal(divmod()({ a: 17, b: 5 }), 2);
  });

  it("test_structure_default_value", function () {
    const pointSum = c.CFUNCTYPE(c.c_int32, Point)(["fixture_point_sum", lib], [[1, "pt", new Point(10, 20)]]);
    assert.equal(pointSum(new Point(3, 4)), 7);
    assert.equal(pointSum({ pt: new Point(3, 4) }), 7);
    assert.equal(pointSum(), 30);
  });

  it("test_inout_parameter_requires_pointer_argument", function () {
    const proto = c.CFUNCTYPE(c.c_int32, c.c_int32, c.c_int32, c.POINTER(c.c_int32));
    const inout = proto(
      ["fixture_divmod", lib],
      [
        [1, "a"],
        [1, "b"],
        [3, "rem"],
      ],
    );
    assert.throws(() => inout(10, 3, 0), c.ArgumentError);
    // The argtype converts the argument, with its own message.
    for (const [value, name] of [
      [0, "int"],
      ["s", "str"],
      [true, "bool"],
      [1.5, "float"],
    ]) {
      assert.throws(() => inout(10, 3, value), { constructor: c.ArgumentError, message: new RegExp(`^argument 3: TypeError: expected LP_c_\\w+ instance instead of ${name}$`) });
    }
    const rem = new c.c_int32(0);
    inout(10, 3, c.byref(rem));
    assert.strictEqual(rem.value, 1);
  });

  it("test_inout_parameter_accepts_any_argtype", function () {
    const echo = c.CFUNCTYPE(c.c_int32, c.c_int32)(["fixture_scalar_i32", lib], [[3, "x"]]);
    assert.strictEqual(echo(9), 9);
    const address = c.CFUNCTYPE(c.c_size_t, c.c_void_p)(["fixture_address", lib], [[3, "p"]]);
    assert.strictEqual(address(5), 5);
  });

  it("test_output_parameter_requires_pointer_or_array_type", function () {
    for (const T of [c.c_int32, c.c_double]) {
      assert.throws(() => c.CFUNCTYPE(c.c_size_t, T)(["fixture_address", lib], [[2, "p"]]), { name: "TypeError", message: /^'out' parameter 1 must be a pointer type, not c_\w+$/ });
    }
    const A = c.ARRAY(c.c_int32, 2);
    const out = c.CFUNCTYPE(c.c_size_t, A)(["fixture_address", lib], [[2, "p"]]);
    const result = out();
    assert.ok(result instanceof A);
    assert.strictEqual(result.length, 2);
  });

  it("test_output_parameter_default_is_the_argument", function () {
    const proto = c.CFUNCTYPE(c.c_int32, c.c_int32, c.c_int32, c.POINTER(c.c_int32));
    const flags = (rem) => [
      [1, "a"],
      [1, "b"],
      [2, "rem", rem],
    ];
    const rem = new c.c_int32(0);
    const byInstance = proto(["fixture_divmod", lib], flags(rem));
    assert.strictEqual(byInstance(17, 5), 2);
    assert.strictEqual(rem.value, 2);
    byInstance.errcheck = (result, func, args) => [result, args[2] === rem];
    assert.deepEqual(byInstance(23, 5), [4, true]);
    assert.strictEqual(rem.value, 3);
    const pointer = c.pointer(new c.c_int32(0));
    const byPointer = proto(["fixture_divmod", lib], flags(pointer));
    assert.strictEqual(byPointer(17, 5), pointer);
    assert.strictEqual(pointer.contents.value, 2);
    assert.throws(() => byPointer(17, 5, pointer), { name: "TypeError", message: "call takes exactly 2 arguments (3 given)" });
    assert.throws(() => proto(["fixture_divmod", lib], flags(7))(17, 5), { constructor: c.ArgumentError, message: /^argument 3: TypeError: expected LP_c_\w+ instance instead of int$/ });
    // A default without __ctypes_from_outparam__ fails after the call.
    const address = c.CFUNCTYPE(c.c_size_t, c.POINTER(c.c_int32))(["fixture_address", lib], [[2, "p", null]]);
    assert.throws(() => address(), { name: "AttributeError", message: "'NoneType' object has no attribute '__ctypes_from_outparam__'" });
    // The arguments are converted first: their ArgumentError comes before it.
    const withNull = proto(["fixture_divmod", lib], flags(null));
    assert.throws(() => withNull(7, "x"), { constructor: c.ArgumentError, message: "argument 2: TypeError: 'str' object cannot be interpreted as an integer" });
    assert.throws(() => withNull("x", 2), { constructor: c.ArgumentError, message: "argument 1: TypeError: 'str' object cannot be interpreted as an integer" });
  });

  it("test_pointer_valued_output_requires_default", function () {
    for (const T of [c.c_void_p, c.c_char_p, c.c_wchar_p]) {
      const out = c.CFUNCTYPE(c.c_size_t, T)(["fixture_address", lib], [[2, "p"]]);
      for (const args of [[], [1]]) {
        assert.throws(() => out(...args), { name: "TypeError", message: `${T.name} 'out' parameter must be passed as default value` });
      }
    }
    const address = c.CFUNCTYPE(c.c_size_t, c.c_void_p)(["fixture_address", lib], [[2, "p", new c.c_void_p(0x1234)]]);
    assert.strictEqual(address(), 0x1234n);
    const second = c.CFUNCTYPE(
      c.c_size_t,
      c.c_void_p,
      c.c_void_p,
    )(
      ["fixture_address", lib],
      [
        [1, "a"],
        [2, "p"],
      ],
    );
    // Slots are bound in order: a missing input before it is reported first.
    assert.throws(() => second(), { name: "TypeError", message: "required argument 'a' missing" });
    assert.throws(() => second(1, 2), { name: "TypeError", message: "c_void_p 'out' parameter must be passed as default value" });
  });

  it("test_input_parameter_accepts_as_parameter", function () {
    const echo = c.CFUNCTYPE(c.c_int32, c.c_int32)(["fixture_scalar_i32", lib], [[1, "x"]]);
    assert.strictEqual(echo(new IntAdapter()), 77);
  });

  it("test_unsupported_flag_combinations_are_rejected", function () {
    const proto = c.CFUNCTYPE(c.c_size_t, c.c_size_t);
    for (const flag of [4, 6, 7, 12, -1]) {
      assert.throws(() => proto(["fixture_echo_size_t", lib], [[flag, "v"]]), { name: "TypeError", message: `paramflag value ${flag} not supported` });
    }
    for (const flag of [0, 8, 9]) {
      assert.equal(proto(["fixture_echo_size_t", lib], [[flag, "v"]])(3), 3n);
    }
  });

  it("test_lcid_parameter_takes_its_default", function () {
    const proto = c.CFUNCTYPE(c.c_size_t, c.c_size_t);
    const withDefault = proto(["fixture_echo_size_t", lib], [[5, "v", 7]]);
    assert.equal(withDefault(), 7n);
    assert.throws(() => withDefault(3), { name: "TypeError", message: "call takes exactly 0 arguments (1 given)" });
    assert.equal(proto(["fixture_echo_size_t", lib], [[5, "v"]])(), 0n);
  });

  it("test_malformed_paramflags_are_rejected", function () {
    const proto = c.CFUNCTYPE(c.c_size_t, c.c_size_t);
    for (const item of [[], ["1", "v"], [1, 5], [1, "v", 1, 2], [1.5, "v"], 1]) {
      assert.throws(() => proto(["fixture_echo_size_t", lib], [item]), { name: "TypeError", message: "paramflags must be a sequence of (int [,string [,value]]) tuples" });
    }
    assert.throws(
      () =>
        proto(
          ["fixture_echo_size_t", lib],
          [
            [1, "v"],
            [1, "w"],
          ],
        ),
      { name: "RangeError", message: "paramflags must have the same length as argtypes" },
    );
    assert.equal(proto(["fixture_echo_size_t", lib], [[1, null]])(4), 4n);
  });
});
