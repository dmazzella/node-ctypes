import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  ARRAY,
  ArgumentError,
  CDLL,
  CFUNCTYPE,
  POINTER,
  addressof,
  byref,
  c_char,
  c_char_p,
  c_double,
  c_int,
  c_long,
  c_longlong,
  c_short,
  c_void_p,
  c_wchar,
  c_wchar_p,
  create_string_buffer,
  create_unicode_buffer,
  pointer,
  sizeof,
} from "node-ctypes";
import { FIXTURE } from "../_support.js";

describe("CharPointersTestCase", function () {
  let dll;
  beforeEach(() => {
    dll = new CDLL(FIXTURE);
  });

  it("test_paramflags", function () {
    const prototype = CFUNCTYPE(c_void_p, c_void_p);
    const func = prototype(["_testfunc_p_p", dll], [[1, "input"]]);
    assert.throws(() => func(), TypeError);
    assert.equal(func(null), null);
    assert.equal(func({ input: null }), null);
  });

  it("test_invalid_paramflags", function () {
    const prototype = CFUNCTYPE(c_int, c_char_p);
    assert.throws(
      () =>
        prototype(
          ["_testfunc_p_p", dll],
          [
            [1, "input"],
            [1, "arg1"],
          ],
        ),
      /paramflags/,
    );
  });

  it("test_invalid_setattr_argtypes", function () {
    const prototype = CFUNCTYPE(c_int, c_char_p);
    const func = prototype(["_testfunc_p_p", dll], [[1, "input"]]);
    // argtypes of a function pointer instance are fixed: every assignment
    // throws TypeError (guides/python.md#differences).
    assert.throws(() => {
      func.argtypes = 123;
    }, TypeError);
    assert.deepEqual([...func.argtypes], [c_char_p]);
    assert.throws(() => {
      func.argtypes = [c_char_p, c_int];
    }, TypeError);
    assert.deepEqual([...func.argtypes], [c_char_p]);
  });

  it("test_paramflags_outarg", function () {
    const prototype = CFUNCTYPE(c_int, c_char_p, c_int);
    assert.throws(
      () =>
        prototype(
          ["_testfunc_p_p", dll],
          [
            [1, "input"],
            [2, "out"],
          ],
        ),
      /must be a pointer type/,
    );
    const prototype2 = CFUNCTYPE(c_int, c_char_p, c_void_p);
    const func = prototype2(
      ["_testfunc_p_p", dll],
      [
        [1, "input"],
        [2, "out"],
      ],
    );
    // argtypes of a function pointer instance are fixed (guides/python.md#differences).
    assert.throws(() => {
      func.argtypes = [c_char_p, c_int];
    }, TypeError);
  });

  it("test_int_pointer_arg", function () {
    const func = dll._testfunc_p_p;
    func.restype = sizeof(c_longlong) === sizeof(c_void_p) ? c_longlong : c_long;
    const ci = new c_int(0);
    func.argtypes = [POINTER(c_int)];
    assert.equal(addressof(ci), func(byref(ci)));
    func.argtypes = [c_char_p];
    assert.throws(() => func(pointer(ci)), ArgumentError);
    func.argtypes = [POINTER(c_short)];
    assert.throws(() => func(byref(ci)), ArgumentError);
    func.argtypes = [POINTER(c_double)];
    assert.throws(() => func(byref(ci)), ArgumentError);
  });

  it("test_POINTER_c_char_arg", function () {
    // `bytes` results are JS strings (guides/python.md#differences).
    const func = dll._testfunc_p_p;
    func.restype = c_char_p;
    func.argtypes = [POINTER(c_char)];
    assert.equal(func(null), null);
    assert.equal(func(Buffer.from("123\0")), "123");
    assert.equal(func(new c_char_p(null)), null);
    assert.equal(func(new c_char_p(Buffer.from("123"))), "123");
    assert.equal(func(create_string_buffer(Buffer.from("123"))), "123");
    // The result is a C string, so the scalar passed by reference needs a trailing NUL.
    const ca = c_char.from_buffer(create_string_buffer(Buffer.from("a")));
    assert.equal(func(pointer(ca)).charCodeAt(0), "a".charCodeAt(0));
    assert.equal(func(byref(ca)).charCodeAt(0), "a".charCodeAt(0));
  });

  it("test_c_char_p_arg", function () {
    // `bytes` results are JS strings (guides/python.md#differences).
    const func = dll._testfunc_p_p;
    func.restype = c_char_p;
    func.argtypes = [c_char_p];
    assert.equal(func(null), null);
    assert.equal(func(Buffer.from("123\0")), "123");
    assert.equal(func(new c_char_p(null)), null);
    assert.equal(func(new c_char_p(Buffer.from("123"))), "123");
    assert.equal(func(create_string_buffer(Buffer.from("123"))), "123");
    const ca = c_char.from_buffer(create_string_buffer(Buffer.from("a")));
    assert.equal(func(pointer(ca)).charCodeAt(0), "a".charCodeAt(0));
    assert.equal(func(byref(ca)).charCodeAt(0), "a".charCodeAt(0));
  });

  it("test_c_void_p_arg", function () {
    // `bytes` results are JS strings (guides/python.md#differences).
    const func = dll._testfunc_p_p;
    func.restype = c_char_p;
    func.argtypes = [c_void_p];
    assert.equal(func(null), null);
    assert.equal(func(Buffer.from("123\0")), "123");
    assert.equal(func(new c_char_p(Buffer.from("123"))), "123");
    assert.equal(func(new c_char_p(null)), null);
    assert.equal(func(create_string_buffer(Buffer.from("123"))), "123");
    const ca = c_char.from_buffer(create_string_buffer(Buffer.from("a")));
    assert.equal(func(pointer(ca)).charCodeAt(0), "a".charCodeAt(0));
    assert.equal(func(byref(ca)).charCodeAt(0), "a".charCodeAt(0));
    func(byref(new c_int()));
    func(pointer(new c_int()));
    func(ARRAY(c_int, 3)());
  });

  it("test_c_void_p_arg_with_c_wchar_p", function () {
    const func = dll._testfunc_p_p;
    func.restype = c_wchar_p;
    func.argtypes = [c_void_p];
    assert.equal(func(new c_wchar_p(null)), null);
    assert.equal(func(new c_wchar_p("123")), "123");
  });

  it("test_instance", function () {
    const func = dll._testfunc_p_p;
    func.restype = c_void_p;
    class X {
      _as_parameter_ = null;
    }
    func.argtypes = [c_void_p];
    assert.equal(func(new X()), null);
    func.argtypes = null;
    assert.equal(func(new X()), null);
  });
});

describe("WCharPointersTestCase", function () {
  let dll;
  beforeEach(() => {
    dll = new CDLL(FIXTURE);
  });

  it("test_POINTER_c_wchar_arg", function () {
    const func = dll._testfunc_p_p;
    func.restype = c_wchar_p;
    func.argtypes = [POINTER(c_wchar)];
    assert.equal(func(null), null);
    assert.equal(func("123"), "123");
    assert.equal(func(new c_wchar_p(null)), null);
    assert.equal(func(new c_wchar_p("123")), "123");
    assert.equal(func(create_unicode_buffer("123")), "123");
    const ca = c_wchar.from_buffer(create_unicode_buffer("a"));
    assert.equal(func(pointer(ca))[0], "a");
    assert.equal(func(byref(ca))[0], "a");
  });

  it("test_c_wchar_p_arg", function () {
    const func = dll._testfunc_p_p;
    func.restype = c_wchar_p;
    func.argtypes = [c_wchar_p];
    assert.equal(func(null), null);
    assert.equal(func("123"), "123");
    assert.equal(func(new c_wchar_p(null)), null);
    assert.equal(func(new c_wchar_p("123")), "123");
    assert.equal(func(create_unicode_buffer("123")), "123");
    const ca = c_wchar.from_buffer(create_unicode_buffer("a"));
    assert.equal(func(pointer(ca))[0], "a");
    assert.equal(func(byref(ca))[0], "a");
  });
});

describe("ArrayTest", function () {
  it("test_array", function () {
    const func = new CDLL(FIXTURE)._testfunc_ai8;
    func.restype = POINTER(c_int);
    func.argtypes = [ARRAY(c_int, 8)];
    const arr = ARRAY(c_int, 8)(1, 2, 3, 4, 5, 6, 7, 8);
    const res = func(arr);
    assert.deepEqual(
      Array.from({ length: 8 }, (_, i) => res[i]),
      [1, 2, 3, 4, 5, 6, 7, 8],
    );
  });
});
