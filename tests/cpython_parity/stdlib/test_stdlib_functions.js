import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { ArgumentError, CDLL, CFUNCTYPE, POINTER, Structure, WinDLL, byref, c_byte, c_char, c_char_p, c_double, c_float, c_int, c_long, c_longdouble, c_longlong, c_short, c_void_p, c_wchar, c_wchar_p, pointer } from "node-ctypes";
import { FIXTURE } from "../_support.js";

describe("FunctionTestCase", function () {
  let dll;
  beforeEach(() => {
    dll = new CDLL(FIXTURE);
  });

  it("test_c_char_parm", function () {
    const proto = CFUNCTYPE(c_int, c_char);
    const cb = proto(() => 0);
    try {
      assert.equal(cb(Buffer.from("a")), 0);
    } finally {
      cb.release();
    }
  });

  it("test_c_char_p_parm", function () {
    const proto = CFUNCTYPE(c_int, c_char_p);
    const cb = proto(() => 0);
    try {
      assert.equal(cb(Buffer.from("123")), 0);
      // A JS string is accepted for a declared c_char_p parameter (guides/functions.md),
      // where Python rejects a str.
      assert.equal(cb("123"), 0);
    } finally {
      cb.release();
    }
  });

  it("test_c_wchar_p_parm", function () {
    const proto = CFUNCTYPE(c_int, c_wchar_p);
    const cb = proto(() => 0);
    try {
      assert.equal(cb("123"), 0);
      assert.throws(() => cb(Buffer.from("123")), ArgumentError);
    } finally {
      cb.release();
    }
  });

  it("test_c_void_p_parm", function () {
    const proto = CFUNCTYPE(c_int, c_void_p);
    const cb = proto(() => 0);
    try {
      assert.equal(cb(123), 0);
      assert.throws(() => cb(2.5), ArgumentError);
    } finally {
      cb.release();
    }
  });

  it("test_wchar_parm", function () {
    const f = dll._testfunc_i_bhilfd;
    f.argtypes = [c_byte, c_wchar, c_int, c_long, c_float, c_double];
    assert.equal(f(1, "x", 3, 4, 5.0, 6.0), 139);
  });

  it("test_wchar_result", function () {
    const f = dll._testfunc_i_bhilfd;
    f.argtypes = [c_byte, c_short, c_int, c_long, c_float, c_double];
    f.restype = c_wchar;
    assert.equal(f(0, 0, 0, 0, 0, 0), "\0");
  });

  it("test_voidresult", function () {
    const f = dll._testfunc_v;
    f.restype = null;
    f.argtypes = [c_int, c_int, POINTER(c_int)];
    const res = new c_int();
    assert.equal(f(1, 2, byref(res)), undefined);
    assert.equal(res.value, 3);
  });

  it("test_intresult", function () {
    const f = dll._testfunc_i_bhilfd;
    f.argtypes = [c_byte, c_short, c_int, c_long, c_float, c_double];
    f.restype = c_int;
    assert.equal(f(1, 2, 3, 4, 5.0, 6.0), 21);
    assert.equal(f(-1, -2, -3, -4, -5.0, -6.0), -21);
    assert.throws(() => {
      f.restype = "i";
    }, TypeError);
  });

  it("test_floatresult", function () {
    const f = dll._testfunc_f_bhilfd;
    f.argtypes = [c_byte, c_short, c_int, c_long, c_float, c_double];
    f.restype = c_float;
    assert.equal(f(1, 2, 3, 4, 5.0, 6.0), 21.0);
  });

  it("test_doubleresult", function () {
    const f = dll._testfunc_d_bhilfd;
    f.argtypes = [c_byte, c_short, c_int, c_long, c_float, c_double];
    f.restype = c_double;
    assert.equal(f(-1, -2, -3, -4, -5.0, -6.0), -21.0);
  });

  it("test_longdoubleresult", function () {
    const f = dll._testfunc_D_bhilfD;
    f.argtypes = [c_byte, c_short, c_int, c_long, c_float, c_longdouble];
    f.restype = c_longdouble;
    assert.equal(f(1, 2, 3, 4, 5.0, 6.0), 21.0);
  });

  it("test_longlongresult", function () {
    const f = dll._testfunc_q_bhilfdq;
    f.restype = c_longlong;
    f.argtypes = [c_byte, c_short, c_int, c_long, c_float, c_double, c_longlong];
    assert.equal(f(1, 2, 3, 4, 5.0, 6.0, 21), 42n);
  });

  it("test_stringresult", function () {
    // `bytes` results are JS strings (guides/python.md#differences).
    const f = dll._testfunc_p_p;
    f.argtypes = [c_char_p];
    f.restype = c_char_p;
    assert.equal(f(Buffer.from("123\0")), "123");
    assert.equal(f(null), null);
  });

  it("test_pointers", function () {
    const f = dll._testfunc_p_p;
    f.restype = POINTER(c_int);
    f.argtypes = [POINTER(c_int)];
    const v = new c_int(42);
    const res = f(pointer(v));
    assert.equal(res.contents.value, 42);
  });

  it("test_shorts", function () {
    const f = dll._testfunc_callback_i_if;
    const args = [];
    const CallBack = CFUNCTYPE(c_int, c_int);
    f.argtypes = [c_int, CallBack];
    const cb = CallBack((v) => {
      args.push(v);
      return v;
    });
    try {
      f(16, cb);
      assert.deepEqual(args, [16, 8, 4, 2, 1]);
    } finally {
      cb.release();
    }
  });

  it("test_callbacks", function () {
    const f = dll._testfunc_callback_i_if;
    f.restype = c_int;
    const MyCallback = CFUNCTYPE(c_int, c_int);
    f.argtypes = [c_int, MyCallback];
    const cb = MyCallback((v) => v);
    try {
      assert.equal(f(-10, cb), -18);
    } finally {
      cb.release();
    }
  });

  it("test_longlong_callbacks", function () {
    const f = dll._testfunc_callback_q_qf;
    f.restype = c_longlong;
    const MyCallback = CFUNCTYPE(c_longlong, c_longlong);
    f.argtypes = [c_longlong, MyCallback];
    const cb = MyCallback((v) => v & 0x7fffffffn);
    try {
      assert.equal(f(1000000000000n, cb), 13577625587n);
    } finally {
      cb.release();
    }
  });

  it("test_byval", function () {
    class POINT extends Structure {
      static _fields_ = [
        ["x", c_int],
        ["y", c_int],
      ];
    }

    const ptin = new POINT(101, 102);
    const ptout = new POINT();
    dll._testfunc_byval.argtypes = [POINT, POINTER(POINT)];
    dll._testfunc_byval.restype = c_int;
    const result = dll._testfunc_byval(ptin, byref(ptout));
    assert.deepEqual([result, ptout.x, ptout.y], [203, 101, 102]);
  });

  it("test_struct_return_2H", function () {
    class S2H extends Structure {
      static _fields_ = [
        ["x", c_short],
        ["y", c_short],
      ];
    }

    dll.ret_2h_func.restype = S2H;
    dll.ret_2h_func.argtypes = [S2H];
    const s2h = dll.ret_2h_func(new S2H(99, 88));
    assert.deepEqual([s2h.x, s2h.y], [99 * 2, 88 * 3]);
  });

  it("test_struct_return_8H", function () {
    class S8I extends Structure {
      static _fields_ = [
        ["a", c_int],
        ["b", c_int],
        ["c", c_int],
        ["d", c_int],
        ["e", c_int],
        ["f", c_int],
        ["g", c_int],
        ["h", c_int],
      ];
    }

    dll.ret_8i_func.restype = S8I;
    dll.ret_8i_func.argtypes = [S8I];
    const s8i = dll.ret_8i_func(new S8I(9, 8, 7, 6, 5, 4, 3, 2));
    assert.deepEqual([s8i.a, s8i.b, s8i.c, s8i.d, s8i.e, s8i.f, s8i.g, s8i.h], [9 * 2, 8 * 3, 7 * 4, 6 * 5, 5 * 6, 4 * 7, 3 * 8, 2 * 9]);
  });

  it("test_callbacks_2", function () {
    const f = dll._testfunc_callback_i_if;
    f.restype = c_int;
    const MyCallback = CFUNCTYPE(c_int, c_int);
    f.argtypes = [c_int, MyCallback];
    const cb = MyCallback((v) => v);
    try {
      assert.equal(f(-10, cb), -18);
    } finally {
      cb.release();
    }
  });

  it("test_errors", function () {
    assert.throws(() => dll._xxx_yyy, { name: "AttributeError" });
    assert.throws(() => c_int.in_dll(dll, "_xxx_yyy"), RangeError);
  });

  it("test_struct_return_2H_stdcall", { skip: process.platform !== "win32" && "Windows-specific test" }, function () {
    class S2H extends Structure {
      static _fields_ = [
        ["x", c_short],
        ["y", c_short],
      ];
    }
    const windll = new WinDLL(FIXTURE);
    try {
      windll.s_ret_2h_func.restype = S2H;
      windll.s_ret_2h_func.argtypes = [S2H];
      const s2h = windll.s_ret_2h_func(new S2H(99, 88));
      assert.deepEqual([s2h.x, s2h.y], [99 * 2, 88 * 3]);
    } finally {
      windll.close();
    }
  });

  it("test_struct_return_8H_stdcall", { skip: process.platform !== "win32" && "Windows-specific test" }, function () {
    class S8I extends Structure {
      static _fields_ = [
        ["a", c_int],
        ["b", c_int],
        ["c", c_int],
        ["d", c_int],
        ["e", c_int],
        ["f", c_int],
        ["g", c_int],
        ["h", c_int],
      ];
    }
    const windll = new WinDLL(FIXTURE);
    try {
      windll.s_ret_8i_func.restype = S8I;
      windll.s_ret_8i_func.argtypes = [S8I];
      const s8i = windll.s_ret_8i_func(new S8I(9, 8, 7, 6, 5, 4, 3, 2));
      assert.deepEqual([s8i.a, s8i.b, s8i.c, s8i.d, s8i.e, s8i.f, s8i.g, s8i.h], [18, 24, 28, 30, 30, 28, 24, 18]);
    } finally {
      windll.close();
    }
  });

  it("test_sf1651235", function () {
    class RECT extends Structure {
      static _fields_ = [
        ["left", c_int],
        ["top", c_int],
        ["right", c_int],
        ["bottom", c_int],
      ];
    }
    class POINT extends Structure {
      static _fields_ = [
        ["x", c_int],
        ["y", c_int],
      ];
    }
    const cb = CFUNCTYPE(c_int, RECT, POINT)(() => 0);
    try {
      assert.throws(() => cb([1, 2, 3, 4], new POINT()), TypeError);
    } finally {
      cb.release();
    }
  });
});
