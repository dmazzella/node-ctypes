import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as c from "node-ctypes";
import { FIXTURE } from "../_support.js";

describe("TestFromParam", function () {
  it("test_string_pointer_from_param_rejects_numbers", function () {
    for (const [T, name] of [
      [c.c_char_p, "c_char_p"],
      [c.c_wchar_p, "c_wchar_p"],
    ]) {
      for (const [value, kind] of [
        [5, "int"],
        [5n, "int"],
        [true, "bool"],
        [5.5, "float"],
      ]) {
        assert.throws(() => T.from_param(value), { name: "TypeError", message: `'${kind}' object cannot be interpreted as ctypes.${name}` });
      }
    }
    assert.equal(c.c_char_p.from_param(null), null);
  });

  it("test_void_pointer_from_param_accepts_bool", function () {
    assert.equal(Number(c.c_void_p.from_param(true)), 1);
    assert.equal(Number(c.c_void_p.from_param(false)), 0);
    assert.throws(() => c.c_void_p.from_param(5.5), { name: "TypeError", message: "'float' object cannot be interpreted as ctypes.c_void_p" });
  });

  it("test_pointer_subclass_from_param_rejects_base_instances", function () {
    class Handle extends c.c_void_p {}
    assert.throws(() => Handle.from_param(new c.c_void_p(5)), { name: "TypeError", message: "'c_void_p' object cannot be interpreted as ctypes.c_void_p" });
    const handle = new Handle(5);
    assert.equal(Handle.from_param(handle), handle);
    assert.equal(c.c_void_p.from_param(handle), handle);
  });

  it("test_void_pointer_from_param_masks_integers", function () {
    const bits = c.sizeof(c.c_void_p) * 8;
    const mask = (1n << BigInt(bits)) - 1n;
    // The address C receives, and the value from_param() returns.
    const address = new c.CDLL(FIXTURE).fixture_address;
    address.argtypes = [c.c_void_p];
    address.restype = c.c_size_t;
    assert.equal(address(-1), mask);
    assert.equal(address(1n << BigInt(bits + 1)), 0n);
    assert.equal(address(mask + 6n), 5n);
    assert.equal(c.c_void_p.from_param(-1), mask);
    assert.equal(c.c_void_p.from_param(-1n), mask);
    assert.equal(c.c_void_p.from_param(1n << BigInt(bits + 1)), 0n);
  });

  it("test_array_from_param_requires_same_array_type", function () {
    const A = c.ARRAY(c.c_int32, 3);
    const a = A(1, 2, 3);
    assert.equal(A.from_param(a), a);
    class Wrapper {
      get _as_parameter_() {
        return a;
      }
    }
    assert.equal(A.from_param(new Wrapper()), a);
    for (const [value, kind] of [
      [[1, 2, 3], "list"],
      [null, "NoneType"],
      [5, "int"],
    ]) {
      assert.throws(() => A.from_param(value), { name: "TypeError", message: new RegExp(`^expected c_\\w+_Array_3 instance instead of ${kind}$`) });
    }
    assert.throws(() => A.from_param(c.ARRAY(c.c_int32, 2)()), { name: "TypeError", message: /^expected c_\w+_Array_3 instance instead of c_\w+_Array_2$/ });
    assert.throws(() => A.from_param(c.pointer(a)), { name: "TypeError", message: /^expected c_\w+_Array_3 instance instead of LP_c_\w+_Array_3$/ });
  });

  it("test_function_type_from_param_requires_same_prototype", function () {
    const F = c.CFUNCTYPE(c.c_int32, c.c_int32);
    const f = F((x) => x);
    try {
      assert.equal(F.from_param(f), f);
      assert.throws(() => F.from_param(null), { name: "TypeError", message: "expected CFunctionType instance instead of NoneType" });
      assert.throws(() => F.from_param(5), { name: "TypeError", message: "expected CFunctionType instance instead of int" });
      const other = c.CFUNCTYPE(c.c_int32)(() => 1);
      try {
        assert.throws(() => F.from_param(other), { name: "TypeError", message: "expected CFunctionType instance instead of CFunctionType" });
      } finally {
        other.release();
      }
    } finally {
      f.release();
    }
  });

  it("test_pointer_like_parameters_marshal_from_param_results", function () {
    const lib = new c.CDLL(FIXTURE);
    const value = new c.c_int32(7);
    const other = new c.c_double(1.5);
    const array = c.ARRAY(c.c_int32, 3)(1, 2, 3);
    const buffer = c.create_string_buffer(3);
    class Wrapper {
      constructor(value) {
        this._as_parameter_ = value;
      }
    }
    for (const Base of [c.POINTER(c.c_int32), c.ARRAY(c.c_int32, 3), c.c_void_p]) {
      const call = (result, symbol = "fixture_address") => {
        class Adapted extends Base {
          static from_param() {
            return result;
          }
        }
        return c.CFUNCTYPE(c.c_size_t, Adapted)([symbol, lib])(0);
      };
      // The result is marshalled as it is, whatever the declared type.
      assert.equal(call(0x1234), 0x1234n);
      assert.equal(call(null), 0n);
      assert.equal(call(c.pointer(other)), c.addressof(other));
      assert.equal(call(c.byref(other)), c.addressof(other));
      assert.equal(call(array), c.addressof(array));
      assert.equal(call(buffer), c.addressof(buffer));
      assert.equal(call(value), 7n);
      assert.equal(call(new c.c_void_p(0x55)), 0x55n);
      assert.equal(call(new Wrapper(0x77)), 0x77n);
      assert.equal(call(new Wrapper(array)), c.addressof(array));
      assert.equal(call("abc", "fixture_wstring_length"), 3n);
      for (const bad of [1.5, [1]]) {
        assert.throws(() => call(bad), { constructor: c.ArgumentError, message: "argument 1: TypeError: Don't know how to convert parameter 1" });
      }
    }
  });
});
