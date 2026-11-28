import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ARRAY,
  ArgumentError,
  CDLL,
  CFUNCTYPE,
  POINTER,
  Structure,
  c_byte,
  c_char,
  c_double,
  c_float,
  c_int,
  c_long,
  c_longdouble,
  c_longlong,
  c_short,
  c_size_t,
  c_ubyte,
  c_uint,
  c_ulong,
  c_ulonglong,
  c_ushort,
  sizeof,
  find_library,
} from "node-ctypes";
import { FIXTURE, LIBC } from "../_support.js";

function checkType(typ, arg) {
  let gotArgs;
  const cbFn = (...args) => {
    gotArgs = args;
    return args[args.length - 1];
  };
  const P1 = CFUNCTYPE(typ, typ);
  const cb1 = P1(cbFn);
  try {
    const res1 = cb1(arg);
    if (typ === c_float) assert.ok(Math.abs(res1 - arg) < 1e-5);
    else {
      assert.deepEqual(gotArgs, [arg]);
      assert.deepEqual(res1, arg);
    }
  } finally {
    cb1.release();
  }

  const P2 = CFUNCTYPE(typ, c_byte, typ);
  const cb2 = P2(cbFn);
  try {
    const res2 = cb2(-3, arg);
    if (typ === c_float) assert.ok(Math.abs(res2 - arg) < 1e-5);
    else {
      assert.deepEqual(gotArgs, [-3, arg]);
      assert.deepEqual(res2, arg);
    }
  } finally {
    cb2.release();
  }
}

describe("Callbacks", function () {
  it("test_byte", function () {
    checkType(c_byte, 42);
    checkType(c_byte, -42);
  });

  it("test_ubyte", function () {
    checkType(c_ubyte, 42);
  });

  it("test_short", function () {
    checkType(c_short, -42);
  });

  it("test_ushort", function () {
    checkType(c_ushort, 42);
  });

  it("test_int", function () {
    checkType(c_int, -42);
  });

  it("test_uint", function () {
    checkType(c_uint, 42);
  });

  it("test_long", function () {
    checkType(c_long, -42n);
  });

  it("test_ulong", function () {
    checkType(c_ulong, 42n);
  });

  it("test_longlong", function () {
    checkType(c_longlong, -42n);
  });

  it("test_ulonglong", function () {
    checkType(c_ulonglong, 42n);
  });

  it("test_float", function () {
    checkType(c_float, Math.E);
  });

  it("test_double", function () {
    checkType(c_double, -3.14);
  });

  it("test_longdouble", function () {
    checkType(c_longdouble, 3.14);
  });

  it("test_char", function () {
    // `bytes` values are JS strings (guides/python.md#differences).
    checkType(c_char, "x");
    checkType(c_char, "a");
  });

  it("test_unsupported_restype_2", function () {
    assert.throws(() => CFUNCTYPE({})(() => null), TypeError);
  });

  it("test_issue_7959", function () {
    const proto = CFUNCTYPE(null);
    for (let i = 0; i < 32; i++) {
      const x = {
        v: proto(() => {}),
      };
      x.v.release();
    }
  });

  it("test_issue12483", function () {
    const cb = CFUNCTYPE(null)(() => {});
    cb();
    cb.release();
  });
});

describe("SampleCallbacksTestCase", function () {
  it("test_integrate", function () {
    const dll = new CDLL(FIXTURE);
    const CALLBACK = CFUNCTYPE(c_double, c_double);
    const integrate = dll.integrate;
    integrate.argtypes = [c_double, c_double, CALLBACK, c_long];
    integrate.restype = c_double;
    const cb = CALLBACK((x) => x ** 2);
    try {
      const result = integrate(0.0, 1.0, cb, 10);
      assert.ok(Math.abs(result - 1.0 / 3.0) < 0.01);
    } finally {
      cb.release();
    }
  });

  it("test_callback_register_int", function () {
    const dll = new CDLL(FIXTURE);
    const CALLBACK = CFUNCTYPE(c_int, c_int, c_int, c_int, c_int, c_int);
    const func = dll._testfunc_cbk_reg_int;
    func.argtypes = [c_int, c_int, c_int, c_int, c_int, CALLBACK];
    func.restype = c_int;
    const cb = CALLBACK((a, b, c, d, e) => a + b + c + d + e);
    try {
      assert.equal(func(2, 3, 4, 5, 6, cb), 4 + 9 + 16 + 25 + 36);
    } finally {
      cb.release();
    }
  });

  it("test_callback_register_double", function () {
    const dll = new CDLL(FIXTURE);
    const CALLBACK = CFUNCTYPE(c_double, c_double, c_double, c_double, c_double, c_double);
    const func = dll._testfunc_cbk_reg_double;
    func.argtypes = [c_double, c_double, c_double, c_double, c_double, CALLBACK];
    func.restype = c_double;
    const cb = CALLBACK((a, b, c, d, e) => a + b + c + d + e);
    try {
      const result = func(1.1, 2.2, 3.3, 4.4, 5.5, cb);
      assert.ok(Math.abs(result - (1.1 ** 2 + 2.2 ** 2 + 3.3 ** 2 + 4.4 ** 2 + 5.5 ** 2)) < 1e-10);
    } finally {
      cb.release();
    }
  });

  it("test_callback_large_struct", function () {
    class X extends Structure {
      static _fields_ = [
        ["first", c_ulong],
        ["second", c_ulong],
        ["third", c_ulong],
      ];
    }

    const seen = [];
    const s = new X(0xdeadbeefn, 0xcafebaben, 0x0bad1dean);
    const CALLBACK = CFUNCTYPE(null, X);
    const dll = new CDLL(FIXTURE);
    const func = dll._testfunc_cbk_large_struct;
    func.argtypes = [X, CALLBACK];
    func.restype = null;
    const cb = CALLBACK((arg) => {
      seen.push([arg.first, arg.second, arg.third]);
      arg.first = 0x0badf00dn;
      arg.second = 0x0badf00dn;
      arg.third = 0x0badf00dn;
    });
    try {
      func(s, cb);
      assert.deepEqual(seen, [[0xdeadbeefn, 0xcafebaben, 0x0bad1dean]]);
      assert.deepEqual([s.first, s.second, s.third], [0xdeadbeefn, 0xcafebaben, 0x0bad1dean]);
    } finally {
      cb.release();
    }
  });

  it("test_issue_8959_a", function () {
    const libc = new CDLL(find_library("c") || LIBC);
    try {
      const CMPFUNC = CFUNCTYPE(c_int, POINTER(c_int), POINTER(c_int));
      const cmpFunc = CMPFUNC((a, b) => a[0] - b[0]);
      try {
        const arr = ARRAY(c_int, 5)(5, 1, 99, 7, 33);
        libc.qsort.argtypes = [POINTER(c_int), c_size_t, c_size_t, CMPFUNC];
        libc.qsort.restype = null;
        libc.qsort(arr, arr.length, sizeof(c_int), cmpFunc);
        assert.deepEqual([...arr], [1, 5, 7, 33, 99]);
      } finally {
        cmpFunc.release();
      }
    } finally {
      libc.close();
    }
  });

  it("test_convert_result_error", function () {
    const proto = CFUNCTYPE(c_int);
    const cb = proto(() => ["tuple"]);
    try {
      assert.equal(typeof cb(), "number");
    } finally {
      cb.release();
    }
  });

  it("test_callback_too_many_args", function () {
    const proto = CFUNCTYPE(c_int, ...Array(1024).fill(c_int));
    const cb = proto((...args) => args.length);
    try {
      assert.equal(cb(...Array(1024).fill(1)), 1024);
      assert.throws(
        () => cb(...Array(1025).fill(1)),
        (err) => err instanceof ArgumentError || err instanceof RangeError,
      );
      assert.throws(() => CFUNCTYPE(c_int, ...Array(1025).fill(c_int)), ArgumentError);
    } finally {
      cb.release();
    }
  });
});
