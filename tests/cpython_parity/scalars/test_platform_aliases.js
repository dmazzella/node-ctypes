import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import * as c from "node-ctypes";
import { FIXTURE } from "../_support.js";

// The class c_long shares on this platform (CPython: c_int is c_long where
// long is 32-bit, c_longlong is c_long where it is 64-bit).
const LONG_ALIAS = c.sizeof(c.c_long) === c.sizeof(c.c_int) ? c.c_int : c.c_longlong;
const ULONG_ALIAS = c.sizeof(c.c_ulong) === c.sizeof(c.c_uint) ? c.c_uint : c.c_ulonglong;

describe("TestPlatformAliases", function () {
  let library;
  before(() => {
    library = new c.CDLL(FIXTURE);
  });
  after(() => library?.close());

  it("test_type_codes_follow_platform_c_types", function () {
    const longCode = "l";
    const int32Code = c.sizeof(c.c_long) === 4 ? "l" : "i";
    const int64Code = c.sizeof(c.c_long) === 8 ? "l" : "q";
    assert.equal(c.c_long._type_, longCode);
    assert.equal(c.c_int._type_, int32Code);
    assert.equal(c.c_int32._type_, int32Code);
    assert.equal(c.c_uint32._type_, int32Code.toUpperCase());
    assert.equal(c.c_int64._type_, int64Code);
    assert.equal(c.c_longlong._type_, int64Code);
    assert.equal(c.c_uint64._type_, int64Code.toUpperCase());
    assert.equal(c.c_size_t._type_, c.sizeof(c.c_void_p) === 8 ? c.c_uint64._type_ : c.c_uint32._type_);
  });

  it("test_from_param_accepts_alias_instances", function () {
    assert.equal(Number(c.c_long.from_param(new LONG_ALIAS(5)).value), 5);
    assert.equal(Number(LONG_ALIAS.from_param(new c.c_long(6)).value), 6);
    assert.equal(Number(c.c_ulong.from_param(new ULONG_ALIAS(7)).value), 7);
    class MyLong extends c.c_long {}
    assert.equal(Number(c.c_long.from_param(new MyLong(8)).value), 8);
    assert.throws(() => MyLong.from_param(new LONG_ALIAS(9)), TypeError);
    assert.throws(() => c.c_int32.from_param(new c.c_int16(1)), TypeError);
    assert.throws(() => c.c_int32.from_param(new c.c_int32.__ctype_be__(1)), TypeError);
  });

  it("test_subclass_of_alias_is_a_distinct_argument_type", function () {
    class MyLong extends c.c_long {}
    const fn = library.fixture_scalar_i32;
    fn.restype = c.c_int32;
    fn.argtypes = [MyLong];
    assert.equal(fn(new MyLong(-3)), -3);
    assert.throws(() => fn(new LONG_ALIAS(-3)), c.ArgumentError);
    assert.throws(() => fn(new c.c_long(-3)), c.ArgumentError);
    fn.argtypes = [c.c_long];
    assert.equal(fn(new LONG_ALIAS(-4)), -4);
    assert.equal(fn(new MyLong(-5)), -5);
    const address = library.fixture_address;
    address.restype = c.c_size_t;
    address.argtypes = [c.POINTER(MyLong)];
    assert.throws(() => address(c.byref(new LONG_ALIAS())), c.ArgumentError);
    assert.throws(() => address(c.pointer(new c.c_long())), c.ArgumentError);
  });

  it("test_alias_instances_assign_to_fields_and_elements", function () {
    class Fields extends c.Structure {
      static _fields_ = [
        ["l", c.c_long],
        ["u", c.c_ulong],
      ];
    }
    const s = new Fields();
    s.l = new LONG_ALIAS(3);
    assert.equal(s.l, 3n);
    s.u = new ULONG_ALIAS(4);
    assert.equal(s.u, 4n);
    const arr = c.ARRAY(c.c_long, 2)();
    arr[0] = new LONG_ALIAS(5);
    assert.equal(arr[0], 5n);
  });
});
