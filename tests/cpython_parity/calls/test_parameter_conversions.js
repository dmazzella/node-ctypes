import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import * as c from "node-ctypes";
import { FIXTURE, SKIP_WINDOWS_ARM64_VARIADIC_FP } from "../_support.js";

class Adapter {
  constructor(value) {
    this._as_parameter_ = value;
  }
}

class Point extends c.Structure {
  static _fields_ = [
    ["x", c.c_int32],
    ["y", c.c_int32],
  ];
}

class BitPoint extends c.Structure {
  static _fields_ = [
    ["x", c.c_int32, 3],
    ["y", c.c_int32],
  ];
}

class IntOrDouble extends c.Union {
  static _fields_ = [
    ["x", c.c_int32],
    ["d", c.c_double],
  ];
}

class Doubles5 extends c.Structure {
  static _fields_ = [["values", c.ARRAY(c.c_double, 5)]];
}

function doubles5() {
  const value = new Doubles5();
  for (let i = 0; i < 5; i++) value.values[i] = i + 1;
  return value;
}

describe("TestParameterConversions", function () {
  let lib;
  beforeEach(function () {
    lib = new c.CDLL(FIXTURE);
  });
  const prototype = (name, restype, argtype) => c.CFUNCTYPE(restype, argtype)([name, lib]);
  const argumentError = (message) => ({ constructor: c.ArgumentError, message: `argument 1: TypeError: ${message}` });

  it("test_scalar_argument_type_names", function () {
    const callback = c.CFUNCTYPE(c.c_int32)(() => 1);
    const i32 = prototype("fixture_scalar_i32", c.c_int32, c.c_int32);
    for (const [value, name] of [
      [{}, "dict"],
      [[1], "list"],
      [Buffer.from("ab"), "bytes"],
      [() => 1, "function"],
      [callback, "CFunctionType"],
      [lib.fixture_address, "_FuncPtr"],
      [c.ARRAY(c.c_double, 2)(), "c_double_Array_2"],
    ]) {
      assert.throws(() => i32(value), argumentError(`'${name}' object cannot be interpreted as an integer`));
    }
    const double = prototype("fixture_scalar_double", c.c_double, c.c_double);
    const char = prototype("fixture_scalar_char", c.c_char, c.c_char);
    for (const [value, name] of [
      [{}, "dict"],
      [[1], "list"],
    ]) {
      assert.throws(() => double(value), argumentError(`must be real number, not ${name}`));
      assert.throws(() => char(value), argumentError(`one character bytes, bytearray, or an integer in range(256) expected, not ${name}`));
    }
  });

  it("test_array_argument_type_names", function () {
    const byArray = prototype("fixture_address", c.c_size_t, c.ARRAY(c.c_double, 3));
    for (const [value, name] of [
      ["s", "str"],
      [1.5, "float"],
      [null, "NoneType"],
      [{}, "dict"],
      [[1.0], "list"],
      [c.ARRAY(c.c_double, 2)(), "c_double_Array_2"],
      [c.byref(new c.c_float(1)), "pointer to c_float"],
    ]) {
      assert.throws(() => byArray(value), argumentError(`expected c_double_Array_3 instance instead of ${name}`));
    }
  });

  it("test_array_and_pointer_from_param", function () {
    const chars = c.ARRAY(c.c_char, 3);
    const doubles = c.ARRAY(c.c_double, 3);
    assert.ok(chars.from_param(c.create_string_buffer(3)));
    assert.throws(() => chars.from_param(c.create_string_buffer(4)), { name: "TypeError", message: "expected c_char_Array_3 instance instead of c_char_Array_4" });
    assert.ok(doubles.from_param(c.byref(new c.c_double(1))));
    assert.ok(doubles.from_param(new Adapter(c.byref(new c.c_double(1)))));
    assert.throws(() => doubles.from_param(c.byref(new c.c_float(1))), { name: "TypeError", message: "expected c_double_Array_3 instance instead of pointer to c_float" });
    assert.ok(c.c_void_p.from_param(c.CFUNCTYPE(c.c_int32)(() => 1)));
    assert.throws(() => c.CFUNCTYPE(c.c_int32).from_param(() => 1), { name: "TypeError", message: "expected CFunctionType instance instead of function" });

    const charPointer = c.POINTER(c.c_char);
    assert.ok(charPointer.from_param(Buffer.from("ab")));
    assert.ok(charPointer.from_param(new c.c_char_p(Buffer.from("ab"))));
    assert.ok(charPointer.from_param(c.byref(new c.c_char("a"))));
    assert.ok(c.c_char_p.from_param(c.byref(new c.c_char("a"))));
    for (const [value, name] of [
      [5, "int"],
      [new c.c_char("a"), "c_char"],
      [{}, "dict"],
      [[1], "list"],
    ]) {
      const message = `'${name}' object cannot be interpreted as ctypes.c_char_p`;
      assert.throws(() => charPointer.from_param(value), { name: "TypeError", message });
      if (name !== "c_char") assert.throws(() => c.c_char_p.from_param(value), { name: "TypeError", message });
    }

    const doublePointer = c.POINTER(c.c_double);
    assert.ok(doublePointer.from_param(new Adapter(c.pointer(new c.c_double(1)))));
    assert.ok(doublePointer.from_param(new Adapter(c.byref(new c.c_double(1)))));
    for (const [value, message] of [
      [new Adapter(doubles()), "expected LP_c_double instance instead of c_double_Array_3"],
      [new Adapter(5), "expected LP_c_double instance instead of int"],
      [new Adapter(null), "expected LP_c_double instance instead of NoneType"],
      [c.byref(new c.c_float(1)), "expected LP_c_double instance instead of pointer to c_float"],
    ]) {
      assert.throws(() => doublePointer.from_param(value), { name: "TypeError", message });
    }
  });

  it("test_call_arguments_follow_from_param", function () {
    const byChars = prototype("fixture_address", c.c_size_t, c.ARRAY(c.c_char, 3));
    const buffer = c.create_string_buffer(3);
    assert.equal(byChars(buffer), c.addressof(buffer));
    assert.throws(() => byChars(c.create_string_buffer(4)), argumentError("expected c_char_Array_3 instance instead of c_char_Array_4"));

    const byDoubles = prototype("fixture_address", c.c_size_t, c.ARRAY(c.c_double, 3));
    const value = new c.c_double(1);
    assert.equal(byDoubles(c.byref(value)), c.addressof(value));
    assert.throws(() => byDoubles(c.byref(new c.c_float(1))), argumentError("expected c_double_Array_3 instance instead of pointer to c_float"));

    const byCharPointer = prototype("fixture_address", c.c_size_t, c.POINTER(c.c_char));
    const char = new c.c_char("a");
    assert.equal(byCharPointer(c.byref(char)), c.addressof(char));
    for (const [argument, name] of [
      [new c.c_char("a"), "c_char"],
      [5, "int"],
      [new c.c_wchar_p("a"), "c_wchar_p"],
    ]) {
      assert.throws(() => byCharPointer(argument), argumentError(`'${name}' object cannot be interpreted as ctypes.c_char_p`));
    }

    const byString = prototype("fixture_address", c.c_size_t, c.c_char_p);
    assert.equal(byString(c.byref(char)), c.addressof(char));

    const byAddress = prototype("fixture_address", c.c_size_t, c.c_void_p);
    const callback = c.CFUNCTYPE(c.c_int32)(() => 1);
    assert.equal(byAddress(callback), c.cast(callback, c.c_void_p).value);
  });
});

describe("TestUntypedArguments", function () {
  let lib;
  beforeEach(function () {
    lib = new c.CDLL(FIXTURE);
  });

  it("test_str_is_passed_as_wide_string", function () {
    const wide = lib.fixture_wstring_length;
    wide.restype = c.c_size_t;
    const narrow = lib.fixture_string_length;
    narrow.restype = c.c_size_t;
    assert.equal(wide("abc\u6c34"), 4n);
    // A char * reads the wchar_t data: the first unit stops at its zero high byte.
    assert.equal(narrow("abc"), 1n);
    assert.equal(narrow(Buffer.from("abc\0")), 3n);
  });

  it("test_int_is_passed_as_c_int", function () {
    const f = lib.fixture_scalar_i32;
    f.restype = c.c_int32;
    assert.equal(f(-7), -7);
    assert.equal(f(2 ** 31), -(2 ** 31));
    assert.equal(f(-(2 ** 31)), -(2 ** 31));
    assert.equal(f(true), 1);
  });

  it("test_int_outside_c_long_overflows", function () {
    const f = lib.fixture_scalar_i32;
    f.restype = c.c_int32;
    const longBits = BigInt(8 * c.sizeof(c.c_long));
    for (const value of [2n ** longBits, -(2n ** (longBits - 1n)) - 1n, 2n ** 64n]) {
      assert.throws(() => f(value), { constructor: c.ArgumentError, message: "argument 1: OverflowError: int too long to convert" });
    }
  });

  it("test_float_is_rejected", function () {
    const f = lib.fixture_scalar_i32;
    f.restype = c.c_int32;
    for (const value of [2.5, NaN, Infinity]) {
      assert.throws(() => f(value), { constructor: c.ArgumentError, message: "argument 1: TypeError: Don't know how to convert parameter 1" });
    }
  });

  it("test_variadic_float_requires_c_double", { skip: SKIP_WINDOWS_ARM64_VARIADIC_FP }, function () {
    const f = lib.fixture_variadic_double_sum;
    f.argtypes = [c.c_int32];
    f.restype = c.c_double;
    assert.equal(f(2, new c.c_double(1.5), new c.c_double(2.25)), 3.75);
    assert.throws(() => f(2, 1.5, 2.25), { constructor: c.ArgumentError, message: "argument 2: TypeError: Don't know how to convert parameter 2" });
  });

  it("test_variadic_unconvertible_object_is_rejected", function () {
    const f = lib.fixture_variadic_double_sum;
    f.argtypes = [c.c_int32];
    f.restype = c.c_double;
    assert.throws(() => f(1, {}), { constructor: c.ArgumentError, message: "argument 2: TypeError: Don't know how to convert parameter 2" });
  });

  it("test_structure_is_passed_by_value", function () {
    const f = lib.fixture_point_sum;
    f.restype = c.c_int32;
    assert.equal(f(new Point(3, 4)), 7);
    assert.equal(f(new BitPoint(3, 4)), 7);
    // A union passes its own layout: x, then the zero bytes of the double.
    assert.equal(f(new IntOrDouble(5)), 5);
    assert.equal(f(new Adapter(new Point(3, 4))), 7);
  });

  it("test_large_structure_is_passed_by_value", function () {
    const f = lib.fixture_hfa_f64_5_sum;
    f.restype = c.c_double;
    assert.equal(f(doubles5()), 55.0);
  });

  it("test_array_and_byref_are_passed_as_pointers", function () {
    const f = lib.fixture_address;
    f.restype = c.c_size_t;
    const array = c.ARRAY(c.c_int32, 2)();
    assert.equal(f(array), BigInt(c.addressof(array)));
    const point = new Point(3, 4);
    assert.equal(f(c.byref(point)), BigInt(c.addressof(point)));
  });

  it("test_variadic_structures_are_passed_by_value", function () {
    const f = lib.fixture_variadic_point_sum;
    f.argtypes = [c.c_int32];
    f.restype = c.c_int32;
    assert.equal(f(2, new Point(1, 2), new Point(3, 4)), 12 + 2 * 34);
    assert.equal(f(2, new BitPoint(1, 2), new IntOrDouble(5)), 12 + 2 * 50);
  });

  it("test_variadic_large_structure_is_passed_by_value", function () {
    const f = lib.fixture_variadic_large_sum;
    f.argtypes = [c.c_int32];
    f.restype = c.c_double;
    const value = doubles5();
    assert.equal(f(2, 1, value, 2, value), 165.0);
  });

  it("test_variadic_extras_after_pointer_and_integer_parameters", { skip: SKIP_WINDOWS_ARM64_VARIADIC_FP }, function () {
    const f = lib.fixture_pointer_variadic;
    f.argtypes = [c.c_void_p, c.c_int32];
    f.restype = c.c_double;
    assert.equal(f(null, 1, new c.c_double(2.0)), 2.0);
    assert.equal(f(null, 0, 7), 7.0);
    assert.equal(f(c.create_string_buffer(4), 1, new c.c_double(0.5)), 1000.5);
    assert.equal(f(null, 2, new Point(3, 4)), 34.0);
    assert.equal(f(null, 0, 7), 7.0);
    // The extra argument types of a call do not apply to the next one.
    f(null, 2, new Point(3, 4));
    f.errcheck = (result, func, args) => result;
    assert.equal(f(null, 0, 7), 7.0);
    assert.equal(f(null, 1, new c.c_double(2.0)), 2.0);
    assert.equal(f(null, 0, 7), 7.0);
  });
});

describe("TestScalarParameters", function () {
  let lib;
  beforeEach(function () {
    lib = new c.CDLL(FIXTURE);
  });

  it("test_c_bool_treats_nan_as_true", function () {
    const f = lib.fixture_scalar_bool;
    f.argtypes = [c.c_bool];
    f.restype = c.c_bool;
    assert.strictEqual(f(NaN), true);
    assert.strictEqual(f(0.5), true);
    assert.strictEqual(f(0.0), false);
    assert.strictEqual(f(-0.0), false);
  });

  it("test_c_bool_reads_instance_bytes", function () {
    const f = lib.fixture_scalar_bool;
    f.argtypes = [c.c_bool];
    f.restype = c.c_bool;
    assert.strictEqual(f(new c.c_double(-0.0)), true);
    assert.strictEqual(f(new c.c_char(0)), false);
  });

  it("test_c_void_p_passes_str_as_wide_string", function () {
    const wide = lib.fixture_wstring_length;
    wide.argtypes = [c.c_void_p];
    wide.restype = c.c_size_t;
    assert.equal(wide("héllo"), 5n);
    const narrow = lib.fixture_string_length;
    narrow.argtypes = [c.c_void_p];
    narrow.restype = c.c_size_t;
    assert.equal(narrow(Buffer.from("abc\0", "latin1")), 3n);
  });

  it("test_c_void_p_masks_negative_int", function () {
    const f = lib.fixture_address;
    f.argtypes = [c.c_void_p];
    f.restype = c.c_size_t;
    assert.strictEqual(f(-1), 2n ** BigInt(8 * c.sizeof(c.c_void_p)) - 1n);
  });

  it("test_bytes_are_nul_terminated_and_never_null", function () {
    const length = lib.fixture_string_length;
    length.argtypes = [c.c_char_p];
    length.restype = c.c_size_t;
    assert.strictEqual(length(Buffer.from("ab")), 2n);
    assert.strictEqual(length(Buffer.from("")), 0n);
    const echo = lib.fixture_echo_pointer;
    echo.argtypes = [c.c_char_p];
    echo.restype = c.c_char_p;
    assert.strictEqual(echo(Buffer.from("")), "");
    const address = lib.fixture_address;
    address.argtypes = [c.c_void_p];
    address.restype = c.c_size_t;
    assert.notStrictEqual(address(Buffer.from("")), 0n);
    const untyped = new c.CDLL(FIXTURE).fixture_address;
    untyped.restype = c.c_size_t;
    assert.notStrictEqual(untyped(Buffer.from("")), 0n);
  });

  it("test_from_param_bytes_are_nul_terminated", function () {
    class Text extends c.c_char_p {
      static from_param(value) {
        return value;
      }
    }
    const length = lib.fixture_string_length;
    length.argtypes = [Text];
    length.restype = c.c_size_t;
    // Bytes followed by other data in memory: C reads only the bytes.
    const bytes = () => Buffer.from("abcXYZ\0").subarray(0, 3);
    assert.strictEqual(length(bytes()), 3n);
    assert.strictEqual(length(Buffer.alloc(0)), 0n);
    const echo = lib.fixture_echo_pointer;
    echo.argtypes = [Text];
    echo.restype = c.c_char_p;
    assert.strictEqual(echo(bytes()), "abc");
  });

  it("test_c_long_parameters_accept_32_bit_instances", { skip: process.platform !== "win32" && "c_long is c_int32 only where long is 32-bit" }, function () {
    const f = lib.fixture_scalar_i32;
    f.argtypes = [c.c_long];
    f.restype = c.c_int32;
    assert.strictEqual(f(new c.c_int32(19)), 19);
    const g = lib.fixture_address;
    g.argtypes = [c.POINTER(c.c_ulong)];
    g.restype = c.c_size_t;
    const u = new c.c_uint32(1);
    assert.strictEqual(g(u), c.addressof(u));
  });

  it("test_other_c_data_is_rejected_by_the_declared_scalar_type", function () {
    const f = lib.fixture_scalar_i32;
    f.argtypes = [c.c_int32];
    f.restype = c.c_int32;
    for (const value of [new c.c_int16(5), new c.c_uint64(5), new Point(1, 2), c.pointer(new c.c_int32()), new (c.POINTER(c.c_int32))()]) {
      assert.throws(() => f(value), { name: "ArgumentError", message: /^argument 1: TypeError: '\w+' object cannot be interpreted as an integer$/ });
    }
    const g = lib.fixture_scalar_i64;
    g.argtypes = [c.c_int64];
    g.restype = c.c_int64;
    assert.throws(() => g(new Point(1, 2)), { name: "ArgumentError", message: "argument 1: TypeError: 'Point' object cannot be interpreted as an integer" });
    const d = lib.fixture_scalar_double;
    d.argtypes = [c.c_double];
    d.restype = c.c_double;
    assert.throws(() => d(new c.c_int32(5)), { name: "ArgumentError", message: /^argument 1: TypeError: must be real number, not c_\w+$/ });
    const ch = lib.fixture_scalar_char;
    ch.argtypes = [c.c_char];
    ch.restype = c.c_char;
    assert.throws(() => ch(new c.c_double(1)), { name: "ArgumentError", message: "argument 1: TypeError: one character bytes, bytearray, or an integer in range(256) expected, not ctypes.c_double" });
    assert.throws(() => ch(new Point(1, 2)), { name: "ArgumentError", message: /^argument 1: TypeError: one character bytes, bytearray, or an integer in range\(256\) expected, not (\w+\.)*Point$/ });
  });

  it("test_c_void_p_subclass_takes_only_its_own_c_void_p_instances", function () {
    class Handle extends c.c_void_p {}
    const f = lib.fixture_address;
    f.argtypes = [Handle];
    f.restype = c.c_size_t;
    assert.strictEqual(f(new Handle(16)), 16n);
    assert.notStrictEqual(f(new c.c_char_p(Buffer.from("x"))), 0n);
    assert.throws(() => f(new c.c_void_p(16)), { name: "ArgumentError", message: "argument 1: TypeError: 'c_void_p' object cannot be interpreted as ctypes.c_void_p" });
  });

  it("test_c_bool_takes_the_truth_of_the_object_not_its_as_parameter", function () {
    const f = lib.fixture_scalar_bool;
    f.argtypes = [c.c_bool];
    f.restype = c.c_bool;
    assert.strictEqual(f(new Adapter(null)), true);
    assert.strictEqual(f(new Adapter(0)), true);
  });

  it("test_c_char_takes_an_integer_in_range_256", function () {
    const f = lib.fixture_scalar_char;
    f.argtypes = [c.c_char];
    f.restype = c.c_char;
    assert.strictEqual(f(65n), "A");
    for (const value of [256n, -1n, 2n ** 100n]) {
      assert.throws(() => f(value), { name: "ArgumentError", message: "argument 1: TypeError: integer not in range(256)" });
    }
  });

  it("test_too_few_arguments", function () {
    const f = lib.fixture_scalar_i32;
    f.argtypes = [c.c_int32];
    assert.throws(() => f(), { name: "TypeError", message: "this function takes at least 1 argument (0 given)" });
    const g = lib.fixture_divmod_pair;
    g.argtypes = [c.c_int32, c.c_int32, c.c_void_p, c.c_void_p];
    assert.throws(() => g(1), { name: "TypeError", message: "this function takes at least 4 arguments (1 given)" });
  });

  it("test_function_pointer_without_argtypes_is_passed_as_its_address", function () {
    const callback = new (c.CFUNCTYPE(c.c_int32))(() => 0);
    const f = new c.CDLL(FIXTURE).fixture_address;
    f.restype = c.c_size_t;
    assert.strictEqual(f(callback), c.cast(callback, c.c_void_p).value);
    const target = lib.fixture_scalar_i32;
    assert.strictEqual(f(target), c.cast(target, c.c_void_p).value);
  });

  it("test_str_without_argtypes_cannot_hold_a_nul", function () {
    const f = new c.CDLL(FIXTURE).fixture_wstring_length;
    f.restype = c.c_size_t;
    assert.strictEqual(f("ab"), 2n);
    assert.throws(() => f("a\0b"), { name: "ArgumentError", message: "argument 1: ValueError: embedded null character" });
  });

  it("test_c_long_array_parameter_accepts_the_c_int_array", { skip: process.platform !== "win32" && "c_long is c_int32 only where long is 32-bit" }, function () {
    const f = lib.fixture_address;
    f.argtypes = [c.ARRAY(c.c_long, 3)];
    f.restype = c.c_size_t;
    const a = new (c.ARRAY(c.c_int32, 3))();
    assert.strictEqual(f(a), c.addressof(a));
    assert.throws(() => f(new (c.ARRAY(c.c_int32, 2))()), { name: "ArgumentError", message: /^argument 1: TypeError: expected c_\w+_Array_3 instance instead of c_\w+_Array_2$/ });
  });
});

describe("TestStructureParameters", function () {
  it("test_by_value_structure_rejects_other_objects", function () {
    const f = new c.CDLL(FIXTURE).fixture_point_sum;
    f.argtypes = [Point];
    f.restype = c.c_int32;
    assert.equal(f(new Point(3, 4)), 7);
    for (const [value, kind] of [
      [Buffer.from([3, 0, 0, 0, 4, 0, 0, 0]), "bytes"],
      ["s", "str"],
      [[3, 4], "list"],
      [(x) => x, "function"],
      [5, "int"],
      [null, "NoneType"],
      [new c.c_int32(3), String.raw`c_\w+`],
      [new (c.ARRAY(c.c_int32, 2))(), String.raw`c_\w+_Array_2`],
    ]) {
      assert.throws(() => f(value), { constructor: c.ArgumentError, message: new RegExp(`^argument 1: TypeError: expected Point instance instead of ${kind}$`) });
    }
  });
});

describe("TestPointerParameters", function () {
  let lib;
  beforeEach(function () {
    lib = new c.CDLL(FIXTURE);
  });

  it("test_pointer_to_pointer_parameter_passes_pointer_by_reference", function () {
    const f = lib.fixture_point_to_static;
    f.argtypes = [c.POINTER(c.POINTER(c.c_int32))];
    f.restype = null;
    const x = new c.c_int32(5);
    const q = c.pointer(x);
    f(q);
    assert.equal(q.contents.value, 42);
    assert.equal(x.value, 5);
    const slot = c.pointer(x);
    const alias = c.POINTER(c.c_int32).from_address(c.addressof(slot));
    f(alias);
    assert.equal(slot.contents.value, 42);
    assert.equal(alias.contents.value, 42);
    assert.equal(x.value, 5);
  });

  it("test_pointer_to_pointer_parameter_names_rejected_type", function () {
    const f = lib.fixture_point_to_static;
    f.argtypes = [c.POINTER(c.POINTER(c.c_int32))];
    f.restype = null;
    assert.throws(() => f(new c.c_double(1)), { constructor: c.ArgumentError, message: /^argument 1: TypeError: expected LP_LP_c_\w+ instance instead of c_double$/ });
  });

  it("test_pointer_from_param_accepts_pointers_arrays_and_instances", function () {
    const P = c.POINTER(c.c_int32);
    assert.equal(P.from_param(null), null);
    const p = c.pointer(new c.c_int32(1));
    assert.equal(P.from_param(p), p);
    const a = new (c.ARRAY(c.c_int32, 2))();
    assert.equal(P.from_param(a), a);
    assert.notEqual(P.from_param(new c.c_int32(3)), null);
    for (const value of [new c.c_double(1), 5, c.create_string_buffer(4)]) {
      assert.throws(() => P.from_param(value), { name: "TypeError", message: /expected LP_c_\w+ instance instead of/ });
    }
    assert.notEqual(c.POINTER(c.c_char).from_param(c.create_string_buffer(4)), null);
  });

  it("test_pointer_parameter_rejects_byte_swapped_target", function () {
    const f = lib.fixture_address;
    f.argtypes = [c.POINTER(c.c_int32)];
    f.restype = c.c_size_t;
    assert.throws(() => f(c.byref(new c.c_int32.__ctype_be__(5))), c.ArgumentError);
  });

  it("test_function_pointer_parameter_requires_a_prototype_instance", function () {
    const proto = c.CFUNCTYPE(c.c_int32);
    const f = lib.fixture_address;
    f.argtypes = [proto];
    f.restype = c.c_size_t;
    const callback = new proto(() => 0);
    assert.strictEqual(f(callback), c.cast(callback, c.c_void_p).value);
    const rejected = [
      [null, "NoneType"],
      [5, "int"],
      [new c.c_int32(5), "c_\\w+"],
      [new (c.ARRAY(c.c_int32, 2))(), "c_\\w+_Array_2"],
      [c.pointer(new c.c_int32()), "LP_c_\\w+"],
      [new c.c_void_p(5), "c_void_p"],
      [new (c.CFUNCTYPE(c.c_int32, c.c_int32))((x) => 0), "CFunctionType"],
    ];
    for (const [value, name] of rejected) {
      assert.throws(() => f(value), { name: "ArgumentError", message: new RegExp(`^argument 1: TypeError: expected CFunctionType instance instead of ${name}$`) });
    }
  });

  it("test_none_as_parameter_is_null_only_for_character_pointers", function () {
    class NullAdapter {
      _as_parameter_ = null;
    }
    const f = lib.fixture_address;
    f.restype = c.c_size_t;
    for (const T of [c.POINTER(c.c_char), c.POINTER(c.c_wchar)]) {
      f.argtypes = [T];
      assert.strictEqual(f(new NullAdapter()), 0n);
    }
    f.argtypes = [c.POINTER(c.c_int32)];
    assert.throws(() => f(new NullAdapter()), { name: "ArgumentError", message: /^argument 1: TypeError: expected LP_c_\w+ instance instead of NoneType$/ });
  });

  it("test_function_pointer_is_not_a_data_pointer", function () {
    const callback = new (c.CFUNCTYPE(c.c_int32))(() => 0);
    const f = lib.fixture_address;
    f.restype = c.c_size_t;
    f.argtypes = [c.POINTER(c.c_int32)];
    assert.throws(() => f(callback), { name: "ArgumentError", message: /^argument 1: TypeError: expected LP_c_\w+ instance instead of CFunctionType$/ });
    for (const [T, name] of [
      [c.c_char_p, "c_char_p"],
      [c.c_wchar_p, "c_wchar_p"],
      [c.POINTER(c.c_char), "c_char_p"],
    ]) {
      f.argtypes = [T];
      assert.throws(() => f(callback), { name: "ArgumentError", message: `argument 1: TypeError: 'CFunctionType' object cannot be interpreted as ctypes.${name}` });
    }
  });
});
