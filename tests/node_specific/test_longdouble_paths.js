// c_longdouble through every native path. Where long double is wider than
// double (Linux x86-64 and AArch64) it is its own C type, which the direct,
// frame and entry fast paths never take; elsewhere it is c_double, as in CPython.
import assert from "node:assert/strict";
import path from "node:path";
import { describe, it } from "node:test";
import { ARRAY, BigEndianStructure, CDLL, CFUNCTYPE, POINTER, Structure, Union, addressof, alignment, byref, c_byte, c_double, c_float, c_int, c_long, c_longdouble, c_short, c_size_t, pointer, sizeof } from "node-ctypes";
import { SKIP_WINDOWS_ARM64_VARIADIC_FP } from "../cpython_parity/_support.js";

const fixture = path.join(import.meta.dirname, "../../build/fixture", `ctypes_test_fixture${process.platform === "win32" ? ".dll" : process.platform === "darwin" ? ".dylib" : ".so"}`);

function func(name, restype, argtypes) {
  // A library per function: attributes are cached per library.
  const f = new CDLL(fixture)[name];
  f.restype = restype;
  if (argtypes !== undefined) f.argtypes = argtypes;
  return f;
}

class LDStruct extends Structure {
  static _fields_ = [
    ["c", c_byte],
    ["d", c_longdouble],
  ];
}
class LDUnion extends Union {
  static _fields_ = [["d", c_longdouble]];
}
class LDMixUnion extends Union {
  static _fields_ = [
    ["d", c_longdouble],
    ["i", c_int],
  ];
}

describe("c_longdouble", function () {
  it("has the size and alignment of the C long double", function () {
    const offset = Number(func("ld_struct_offset", c_size_t)());
    assert.equal(sizeof(LDStruct), Number(func("ld_struct_size", c_size_t)()));
    assert.equal(LDStruct.d.offset, offset);
    assert.equal(alignment(c_longdouble), offset);
    assert.equal(alignment(ARRAY(c_longdouble, 2)), offset);
    assert.equal(c_longdouble === c_double, sizeof(c_longdouble) === sizeof(c_double));
  });

  it("is a declared argument and result in sync, errcheck and async calls", async function () {
    assert.equal(func("tf_D", c_longdouble, [c_longdouble])(9), 3);
    const checked = func("tf_bD", c_longdouble, [c_byte, c_longdouble]);
    checked.errcheck = (result) => result * 2;
    assert.equal(checked(1, 9), 6);
    const many = func("_testfunc_D_bhilfD", c_longdouble, [c_byte, c_short, c_int, c_long, c_float, c_longdouble]);
    assert.equal(many(1, 2, 3, 4, 5.5, 6.25), 21.75);
    assert.equal(await many.callAsync(1, 2, 3, 4, 5.5, 6.25), 21.75);
  });

  it("keeps its type as an untyped or variadic argument (no promotion)", async function () {
    assert.equal(func("tf_D", c_longdouble)(new c_longdouble(9)), 3);
    if (!SKIP_WINDOWS_ARM64_VARIADIC_FP) {
      const sum = func("ld_sum", c_longdouble, [c_int]);
      assert.equal(sum(3, new c_longdouble(1.5), new c_longdouble(2), new c_longdouble(0.25)), 3.75);
      assert.equal(await sum.callAsync(2, new c_longdouble(1.5), new c_longdouble(2)), 3.5);
    }
  });

  it("is read and written through pointers, arrays and addresses", function () {
    const v = new c_longdouble();
    func("ld_store", null, [POINTER(c_longdouble), c_longdouble])(byref(v), 2.5);
    assert.equal(v.value, 2.5);
    v.value = -1.75;
    assert.equal(func("ld_load", c_longdouble, [POINTER(c_longdouble)])(pointer(v)), -1.75);
    assert.equal(c_longdouble.from_address(addressof(v)).value, -1.75);
    const arr = ARRAY(c_longdouble, 3)(1, 2, 3);
    assert.deepEqual([arr[0], arr[1], arr[2]], [1, 2, 3]);
    arr[0] = 0.5;
    assert.equal(func("ld_load", c_longdouble, [POINTER(c_longdouble)])(arr), 0.5);
  });

  it("is a field of structures and unions passed and returned by value", function () {
    const s = func("tf_ld_struct", LDStruct, [LDStruct])(new LDStruct(1, 1.25));
    assert.deepEqual([s.c, s.d], [2, 2.5]);
    assert.equal(func("tf_ld_union", LDUnion, [LDUnion])(new LDUnion(3)).d, 6);
    // A union of an x87 long double and an int: the SysV ABI (and libffi,
    // also for CPython) passes it in memory, while the Darwin x86-64 ABI of
    // clang passes and returns it in an integer and an SSE register.
    if (!(process.platform === "darwin" && process.arch === "x64")) {
      assert.equal(func("tf_ld_mix_union", LDMixUnion, [LDMixUnion])(new LDMixUnion(3)).d, 4);
    }
  });

  it("is a callback argument and result", function () {
    const CB = CFUNCTYPE(c_longdouble, c_byte, c_longdouble);
    const cb = CB((b, x) => b * x);
    try {
      assert.equal(func("ld_callback", c_longdouble, [CB, c_longdouble])(cb, 1.5), 4);
    } finally {
      cb.release();
    }
  });

  it("has no byte-swapped variant where it is its own type", function () {
    if (c_longdouble === c_double) return;
    assert.equal(c_longdouble.__ctype_be__, undefined);
    assert.equal(c_longdouble.__ctype_le__, undefined);
    assert.ok(String(new c_longdouble(2)).startsWith("c_longdouble("));
    class BE extends BigEndianStructure {
      static _fields_ = [["d", c_longdouble]];
    }
    assert.throws(() => sizeof(BE), TypeError);
  });
});
