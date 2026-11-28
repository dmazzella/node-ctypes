import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ARRAY,
  Array as CTypesArray,
  ArgumentError,
  CDLL,
  POINTER,
  SimpleCData,
  Structure,
  Union,
  byref,
  c_bool,
  c_byte,
  c_char,
  c_char_p,
  c_double,
  c_float,
  c_int,
  c_long,
  c_longdouble,
  c_longlong,
  c_short,
  c_ubyte,
  c_uint,
  c_ulong,
  c_ulonglong,
  c_ushort,
  c_void_p,
  c_wchar,
  c_wchar_p,
  pointer,
} from "node-ctypes";
import { FIXTURE } from "../_support.js";

describe("SimpleTypesTestCase", function () {
  it("test_subclasses", function () {
    class CVOIDP extends c_void_p {
      static from_param(value) {
        return value + value;
      }
    }

    class CCHARP extends c_char_p {
      static from_param(value) {
        return value.repeat(4);
      }
    }

    assert.equal(CVOIDP.from_param("abc"), "abcabc");
    assert.equal(CCHARP.from_param("abc"), "abcabcabcabc");
  });

  it("test_subclasses_c_wchar_p", function () {
    class CWCHARP extends c_wchar_p {
      static from_param(value) {
        return value.repeat(3);
      }
    }

    assert.equal(CWCHARP.from_param("abc"), "abcabcabc");
  });

  it("test_cstrings", function () {
    // Builtin from_param returns an instance, not a cparam with `_obj`, and a
    // JS string is accepted as UTF-8 bytes (guides/python.md#differences).
    const s = Buffer.from("123");
    assert.equal(c_char_p.from_param(s).value, "123");
    assert.throws(() => c_char_p.from_param(42), TypeError);
    const a = new c_char_p(Buffer.from("123"));
    assert.equal(c_char_p.from_param(a), a);
  });

  it("test_cw_strings", function () {
    c_wchar_p.from_param("123");
    assert.throws(() => c_wchar_p.from_param(42), TypeError);
    assert.throws(() => c_wchar_p.from_param(Buffer.from("123\xff", "latin1")), TypeError);
    const pa = c_wchar_p.from_param(new c_wchar_p("123"));
    assert.equal(pa.constructor, c_wchar_p);
  });

  it("test_c_char", function () {
    assert.throws(() => c_char.from_param(Buffer.from("abc")), TypeError);
  });

  it("test_c_wchar", function () {
    assert.throws(() => c_wchar.from_param("abc"), TypeError);
    assert.throws(() => c_wchar.from_param(""), TypeError);
    assert.throws(() => c_wchar.from_param(123), TypeError);
  });

  it("test_int_pointers", function () {
    const func = new CDLL(FIXTURE)._testfunc_p_p;
    func.restype = c_void_p;
    func.argtypes = [c_void_p];
    assert.equal(func(null), null);
    assert.throws(() => func(2.5), ArgumentError);
    for (const T of [c_bool, c_byte, c_ubyte, c_short, c_ushort, c_int, c_uint, c_long, c_ulong, c_longlong, c_ulonglong, c_float, c_double, c_longdouble]) {
      assert.equal(Number(T.from_param(new T(1)).value), 1);
    }
  });

  it("test_byref_pointer", function () {
    const LPINT = POINTER(c_int);
    LPINT.from_param(byref(new c_int(42)));
    assert.throws(() => LPINT.from_param(byref(new c_short(22))), TypeError);
    assert.throws(() => LPINT.from_param(byref(new c_uint(22))), TypeError);
  });

  it("test_byref_pointerpointer", function () {
    const LPLPINT = POINTER(POINTER(c_int));
    LPLPINT.from_param(byref(pointer(new c_int(42))));
    assert.throws(() => LPLPINT.from_param(byref(pointer(new c_short(22)))), TypeError);
    assert.throws(() => LPLPINT.from_param(byref(pointer(new c_uint(22)))), TypeError);
  });

  it("test_array_pointers", function () {
    const INTARRAY = ARRAY(c_int, 3);
    const ia = INTARRAY();
    assert.equal(ia.length, 3);
    assert.deepEqual([...ia], [0, 0, 0]);

    const LPINT = POINTER(c_int);
    LPINT.from_param(ARRAY(c_int, 3)());
    assert.throws(() => LPINT.from_param(ARRAY(c_short, 3)), TypeError);
    assert.throws(() => LPINT.from_param(ARRAY(c_long, 3)), TypeError);
    assert.throws(() => LPINT.from_param(ARRAY(c_uint, 3)), TypeError);
  });

  it("test_noctypes_argtype", function () {
    const func = new CDLL(FIXTURE)._testfunc_p_p;
    func.restype = c_void_p;
    assert.throws(() => {
      func.argtypes = [Object];
    }, TypeError);

    func.argtypes = [{ from_param: () => null }];
    assert.equal(func(null), null);
    assert.equal(func({}), null);

    func.argtypes = [{ from_param: (obj) => obj }];
    assert.throws(() => func({}), ArgumentError);
    assert.equal(func(new c_void_p(42)), 42n);

    func.argtypes = [
      {
        from_param(obj) {
          throw new Error(String(obj));
        },
      },
    ];
    assert.throws(() => func(99), ArgumentError);
  });

  it("test_abstract", function () {
    assert.throws(() => CTypesArray.from_param(42), TypeError);
    assert.throws(() => Structure.from_param(42), TypeError);
    assert.throws(() => Union.from_param(42), TypeError);
    assert.throws(() => SimpleCData.from_param(42), TypeError);
  });
});
