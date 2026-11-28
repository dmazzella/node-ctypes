import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import * as c from "node-ctypes";
import { FIXTURE } from "../_support.js";

class IObject extends c.Structure {
  static _fields_ = [["lpVtbl", c.c_void_p]];
}

describe("TestComMethods", { skip: process.platform !== "win32" && "COM methods are Windows-only" }, function () {
  let lib;
  let vtable;
  let obj;
  beforeEach(function () {
    lib = new c.CDLL(FIXTURE);
    const address = c.cast(lib.fixture_address, c.c_void_p).value;
    // Slot 1 returns its first argument: the interface pointer.
    vtable = c.ARRAY(c.c_void_p, 2)(null, address);
    obj = new IObject(c.addressof(vtable));
  });

  it("test_method_receives_interface_pointer", function () {
    const m = c.CFUNCTYPE(c.c_size_t)(1, "M");
    assert.equal(BigInt(m(c.pointer(obj))), c.addressof(obj));
    assert.equal(BigInt(m(new c.c_void_p(c.addressof(obj)))), c.addressof(obj));
    const m1 = c.CFUNCTYPE(c.c_size_t, c.c_int)(1, "M1");
    assert.equal(BigInt(m1(c.pointer(obj), 5)), c.addressof(obj));
  });

  it("test_this_must_be_a_ctypes_instance", function () {
    const m = c.CFUNCTYPE(c.c_size_t)(1, "M");
    for (const value of [16, null, c.byref(obj)]) {
      assert.throws(() => m(value), { name: "TypeError", message: "Expected a COM this pointer as first argument" });
    }
    assert.throws(() => m(), { name: "RangeError", message: "native com method call without 'this' parameter" });
  });

  it("test_null_interface_or_vtable_is_rejected", function () {
    const m = c.CFUNCTYPE(c.c_size_t)(1, "M");
    assert.throws(() => m(new c.c_void_p()), { name: "RangeError", message: "NULL COM pointer access" });
    assert.throws(() => m(c.pointer(new c.c_void_p())), { name: "RangeError", message: "COM method call without VTable" });
    // A Structure `this` holds the interface pointer in its first field.
    assert.throws(() => m(new IObject(c.addressof(new c.c_void_p()))), { name: "RangeError", message: "COM method call without VTable" });
  });

  it("test_errcheck_receives_arguments_without_this", function () {
    const seen = [];
    const m = c.CFUNCTYPE(c.c_size_t)(1, "M");
    m.errcheck = (result, func, args) => {
      seen.push([func === m, [...args]]);
      return result;
    };
    m(c.pointer(obj));
    const m1 = c.CFUNCTYPE(c.c_size_t, c.c_int)(1, "M1");
    m1.errcheck = (result, func, args) => {
      seen.push([func === m1, [...args]]);
      return result;
    };
    m1(c.pointer(obj), 5);
    const m2 = c.CFUNCTYPE(c.c_size_t, c.c_int)(1, "M2", [[1, "x"]]);
    m2.errcheck = (result, func, args) => {
      seen.push([func === m2, [...args]]);
      return result;
    };
    assert.equal(BigInt(m2(c.pointer(obj), 7)), c.addressof(obj));
    assert.deepEqual(seen, [
      [true, []],
      [true, [5]],
      [true, [7]],
    ]);
  });

  it("test_errcheck_returning_arguments_and_arity", function () {
    const m1 = c.CFUNCTYPE(c.c_size_t, c.c_int)(1, "M1");
    // An errcheck returning the arguments it received leaves the result.
    m1.errcheck = (result, func, args) => args;
    assert.equal(BigInt(m1(c.pointer(obj), 5)), c.addressof(obj));
    assert.throws(() => m1(c.pointer(obj)), { name: "TypeError", message: "this function takes at least 1 argument (0 given)" });
  });

  it("test_com_prototype_constructor_validates_arguments", function () {
    const P = c.CFUNCTYPE(c.c_long, c.c_int);
    assert.throws(() => P(3, [[1, "x"]]), { name: "TypeError", message: "argument 2 must be str, not list" });
    assert.throws(() => P(3, "M", 3), { name: "TypeError", message: "paramflags must be a tuple or None" });
    assert.throws(() => P("x"), { name: "TypeError", message: "argument must be callable or integer function address" });
    assert.equal(typeof P(-1, "M"), "function");
  });
});
