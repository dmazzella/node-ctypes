import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ArgumentError, CDLL, CFUNCTYPE, POINTER, Structure, byref, c_byte, c_char_p, c_double, c_float, c_int, c_long, c_longlong, c_short, c_void_p, c_wchar, c_wchar_p, pointer } from "node-ctypes";
import { FIXTURE } from "../_support.js";

class POINT extends Structure {
  static _fields_ = [
    ["x", c_int],
    ["y", c_int],
  ];
}

class AsParamWrapper {
  constructor(param) {
    this._as_parameter_ = param;
  }
}

class AsParamPropertyWrapper {
  constructor(param) {
    this._param = param;
  }
  get _as_parameter_() {
    return this._param;
  }
}

function asParamNestedWrap(param) {
  return new AsParamWrapper(new AsParamWrapper(new AsParamWrapper(param)));
}

function makeSuiteMethods(wrapFn) {
  return {
    test_wchar_parm() {
      const dll = new CDLL(FIXTURE);
      const f = dll._testfunc_i_bhilfd;
      f.restype = c_int;
      f.argtypes = [c_byte, c_wchar, c_int, c_long, c_float, c_double];
      const result = f(wrapFn(1), wrapFn("x"), wrapFn(3), wrapFn(4), wrapFn(5.0), wrapFn(6.0));
      assert.equal(result, 139);
    },
    test_pointers() {
      const dll = new CDLL(FIXTURE);
      const f = dll._testfunc_p_p;
      f.restype = POINTER(c_int);
      f.argtypes = [POINTER(c_int)];
      const v = new c_int(42);
      const r1 = f(wrapFn(pointer(v)));
      assert.equal(r1.contents.value, 42);
      const p = pointer(new c_int(99));
      const r2 = f(wrapFn(p));
      assert.equal(r2.contents.value, 99);
    },
    test_shorts() {
      const dll = new CDLL(FIXTURE);
      const f = dll._testfunc_callback_i_if;
      f.restype = c_int;
      f.argtypes = [c_int, CFUNCTYPE(c_int, c_int)];
      const args = [];
      const expected = [262144, 131072, 65536, 32768, 16384, 8192, 4096, 2048, 1024, 512, 256, 128, 64, 32, 16, 8, 4, 2, 1];
      const CallBack = CFUNCTYPE(c_int, c_int);
      const cb = CallBack((v) => {
        args.push(v);
        return v;
      });
      try {
        f(wrapFn(2 ** 18), wrapFn(cb));
        assert.deepEqual(args, expected);
      } finally {
        cb.release();
      }
    },
    test_callbacks() {
      const dll = new CDLL(FIXTURE);
      const f = dll._testfunc_callback_i_if;
      f.restype = c_int;
      f.argtypes = undefined;
      const MyCallback = CFUNCTYPE(c_int, c_int);
      const cb = MyCallback((v) => v);
      const AnotherCallback = CFUNCTYPE(c_int, c_int, c_int, c_int, c_int);
      const cb2 = AnotherCallback((a) => a);
      try {
        assert.equal(f(wrapFn(-10), wrapFn(cb)), -18);
        f.argtypes = [c_int, MyCallback];
        assert.equal(f(wrapFn(-10), wrapFn(cb)), -18);
        assert.throws(() => f(wrapFn(-10), wrapFn(cb2)), ArgumentError);
      } finally {
        cb.release();
        cb2.release();
      }
    },
    test_callbacks_2() {
      const dll = new CDLL(FIXTURE);
      const f = dll._testfunc_callback_i_if;
      f.restype = c_int;
      const MyCallback = CFUNCTYPE(c_int, c_int);
      f.argtypes = [c_int, MyCallback];
      const cb = MyCallback((v) => v);
      try {
        assert.equal(f(wrapFn(-10), wrapFn(cb)), -18);
      } finally {
        cb.release();
      }
    },
    test_longlong_callbacks() {
      const dll = new CDLL(FIXTURE);
      const f = dll._testfunc_callback_q_qf;
      f.restype = c_longlong;
      const MyCallback = CFUNCTYPE(c_longlong, c_longlong);
      f.argtypes = [c_longlong, MyCallback];
      const cb = MyCallback((v) => BigInt(v) & 0x7fffffffn);
      try {
        assert.equal(BigInt(f(wrapFn(1000000000000n), wrapFn(cb))), 13577625587n);
      } finally {
        cb.release();
      }
    },
    test_byval() {
      const dll = new CDLL(FIXTURE);
      const ptin = new POINT(1, 2);
      const ptout = new POINT();
      dll._testfunc_byval.argtypes = [POINT, POINTER(POINT)];
      dll._testfunc_byval.restype = c_int;
      assert.deepEqual([dll._testfunc_byval(ptin, byref(ptout)), ptout.x, ptout.y], [3, 1, 2]);
      const ptin2 = new POINT(101, 102);
      const ptout2 = new POINT();
      assert.deepEqual([dll._testfunc_byval(wrapFn(ptin2), byref(ptout2)), ptout2.x, ptout2.y], [203, 101, 102]);
    },
    test_struct_return_2H() {
      class S2H extends Structure {
        static _fields_ = [
          ["x", c_short],
          ["y", c_short],
        ];
      }
      const dll = new CDLL(FIXTURE);
      dll.ret_2h_func.restype = S2H;
      dll.ret_2h_func.argtypes = [S2H];
      const inp = new S2H(99, 88);
      const s2h = dll.ret_2h_func(wrapFn(inp));
      assert.deepEqual([s2h.x, s2h.y], [99 * 2, 88 * 3]);
      assert.deepEqual([inp.x, inp.y], [99, 88]);
    },
    test_struct_return_8H() {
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
      const dll = new CDLL(FIXTURE);
      dll.ret_8i_func.restype = S8I;
      dll.ret_8i_func.argtypes = [S8I];
      const inp = new S8I(9, 8, 7, 6, 5, 4, 3, 2);
      const s8i = dll.ret_8i_func(wrapFn(inp));
      assert.deepEqual([s8i.a, s8i.b, s8i.c, s8i.d, s8i.e, s8i.f, s8i.g, s8i.h], [18, 24, 28, 30, 30, 28, 24, 18]);
    },
    test_recursive_as_param() {
      const a = {};
      a._as_parameter_ = a;
      // RecursionError: the host stack guard is hit, with its own wording (tests/README.md).
      for (const cType of [c_wchar_p, c_char_p, c_void_p, c_int, POINT]) {
        assert.throws(() => cType.from_param(a), /recurs|stack/i);
      }
    },
  };
}

describe("BasicWrapTestCase", function () {
  const m = makeSuiteMethods((x) => x);
  it("test_wchar_parm", () => m.test_wchar_parm());
  it("test_pointers", () => m.test_pointers());
  it("test_shorts", () => m.test_shorts());
  it("test_callbacks", () => m.test_callbacks());
  it("test_callbacks_2", () => m.test_callbacks_2());
  it("test_longlong_callbacks", () => m.test_longlong_callbacks());
  it("test_byval", () => m.test_byval());
  it("test_struct_return_2H", () => m.test_struct_return_2H());
  it("test_struct_return_8H", () => m.test_struct_return_8H());
  it("test_recursive_as_param", () => m.test_recursive_as_param());
});

describe("AsParamWrapperTestCase", function () {
  const m = makeSuiteMethods((x) => new AsParamWrapper(x));
  it("test_wchar_parm", () => m.test_wchar_parm());
  it("test_pointers", () => m.test_pointers());
  it("test_shorts", () => m.test_shorts());
  it("test_callbacks", () => m.test_callbacks());
  it("test_callbacks_2", () => m.test_callbacks_2());
  it("test_longlong_callbacks", () => m.test_longlong_callbacks());
  it("test_byval", () => m.test_byval());
  it("test_struct_return_2H", () => m.test_struct_return_2H());
  it("test_struct_return_8H", () => m.test_struct_return_8H());
  it("test_recursive_as_param", () => m.test_recursive_as_param());
});

describe("AsParamPropertyWrapperTestCase", function () {
  const m = makeSuiteMethods((x) => new AsParamPropertyWrapper(x));
  it("test_wchar_parm", () => m.test_wchar_parm());
  it("test_pointers", () => m.test_pointers());
  it("test_shorts", () => m.test_shorts());
  it("test_callbacks", () => m.test_callbacks());
  it("test_callbacks_2", () => m.test_callbacks_2());
  it("test_longlong_callbacks", () => m.test_longlong_callbacks());
  it("test_byval", () => m.test_byval());
  it("test_struct_return_2H", () => m.test_struct_return_2H());
  it("test_struct_return_8H", () => m.test_struct_return_8H());
  it("test_recursive_as_param", () => m.test_recursive_as_param());
});

describe("AsParamNestedWrapperTestCase", function () {
  const m = makeSuiteMethods(asParamNestedWrap);
  it("test_wchar_parm", () => m.test_wchar_parm());
  it("test_pointers", () => m.test_pointers());
  it("test_shorts", () => m.test_shorts());
  it("test_callbacks", () => m.test_callbacks());
  it("test_callbacks_2", () => m.test_callbacks_2());
  it("test_longlong_callbacks", () => m.test_longlong_callbacks());
  it("test_byval", () => m.test_byval());
  it("test_struct_return_2H", () => m.test_struct_return_2H());
  it("test_struct_return_8H", () => m.test_struct_return_8H());
  it("test_recursive_as_param", () => m.test_recursive_as_param());
});
