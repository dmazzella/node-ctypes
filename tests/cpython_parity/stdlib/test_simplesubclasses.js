import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BigEndianStructure, CFUNCTYPE, Structure, c_double, c_int } from "node-ctypes";
import { bytes } from "../_support.js";

class MyInt extends c_int {}

describe("Test", function () {
  it("test_int_subclass", function () {
    const x = new MyInt(42);
    assert.ok(x instanceof MyInt);
    assert.ok(x instanceof c_int);
    assert.equal(x.value, 42);
  });

  it("test_subclass_in_struct", function () {
    class MyDouble extends c_double {}

    class S extends Structure {
      static _fields_ = [["d", MyDouble]];
    }

    const s = new S();
    assert.ok(s.d instanceof MyDouble);
    s.d = 3.5;
    assert.equal(s.d.value, 3.5);
  });

  it("test_compare", function () {
    assert.equal(new MyInt(3).value, new MyInt(3).value);
    assert.notEqual(new MyInt(42).value, new MyInt(43).value);
  });

  it("test_ignore_retval", function () {
    const proto = CFUNCTYPE(null);
    const cb = proto(() => [1, "abc", null]);
    try {
      assert.equal(cb(), undefined);
    } finally {
      cb.release();
    }
  });

  it("test_int_callback", function () {
    const args = [];
    const fn = (arg) => {
      args.push(arg);
      return arg;
    };

    const cb1 = CFUNCTYPE(null, MyInt)(fn);
    try {
      assert.equal(cb1(42), undefined);
      assert.ok(args[args.length - 1] instanceof MyInt);
    } finally {
      cb1.release();
    }

    const cb2 = CFUNCTYPE(c_int, c_int)(fn);
    try {
      assert.equal(cb2(42), 42);
      assert.equal(typeof args[args.length - 1], "number");
    } finally {
      cb2.release();
    }
  });

  it("test_int_struct", function () {
    class X extends Structure {
      static _fields_ = [["x", MyInt]];
    }

    const def = new X();
    assert.ok(def.x instanceof MyInt);
    assert.equal(def.x.value, 0);

    const s = new X();
    s.x = new MyInt(42);
    assert.ok(s.x instanceof MyInt);
    assert.equal(s.x.value, 42);
  });

  it("test_swapped_type_creation", function () {
    assert.equal(MyInt.__ctype_le__, MyInt);
    assert.equal(MyInt.__ctype_be__.__ctype_le__, MyInt);
    assert.equal(MyInt.__ctype_be__.__ctype_be__, MyInt.__ctype_be__);
    const beVal = new MyInt.__ctype_be__(0x12345678);
    assert.deepEqual(bytes(beVal), Buffer.from([0x12, 0x34, 0x56, 0x78]));
    class S extends BigEndianStructure {
      static _fields_ = [["x", MyInt]];
    }
    assert.deepEqual(bytes(new S(0x01020304)), Buffer.from([0x01, 0x02, 0x03, 0x04]));
  });
});
