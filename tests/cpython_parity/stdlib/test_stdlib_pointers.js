import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ARRAY, CDLL, CFUNCTYPE, POINTER, Structure, addressof, byref, c_byte, c_char_p, c_double, c_float, c_int, c_long, c_longlong, c_short, c_ubyte, c_uint, c_ulong, c_ulonglong, c_ushort, c_void_p, pointer, sizeof } from "node-ctypes";
import { FIXTURE } from "../_support.js";

const ctypeTypes = [c_byte, c_ubyte, c_short, c_ushort, c_int, c_uint, c_long, c_ulong, c_longlong, c_ulonglong, c_double, c_float];

describe("PointersTestCase", function () {
  it("test_pointer_crash", function () {
    class A extends POINTER(c_ulong) {}

    const p = POINTER(c_ulong)(new c_ulong(22));
    assert.equal(p.contents.value, 22n);
    assert.throws(() => new A(new c_ulong(33)), TypeError);
  });

  it("test_pass_pointers", function () {
    const dll = new CDLL(FIXTURE);
    const func = dll._testfunc_p_p;
    func.restype = sizeof(c_longlong) === sizeof(c_void_p) ? c_longlong : c_long;
    const i = new c_int(12345678);
    const address = func(byref(i));
    assert.equal(c_int.from_address(address).value, 12345678);

    func.restype = POINTER(c_int);
    const res = func(pointer(i));
    assert.equal(res.contents.value, 12345678);
    assert.equal(res[0], 12345678);
  });

  it("test_change_pointers", function () {
    const dll = new CDLL(FIXTURE);
    const func = dll._testfunc_p_p;
    const i = new c_int(87654);
    func.restype = POINTER(c_int);
    func.argtypes = [POINTER(c_int)];
    const res = func(pointer(i));
    assert.equal(res[0], 87654);
    res[0] = 54345;
    assert.equal(i.value, 54345);

    const x = new c_int(12321);
    res.contents = x;
    assert.equal(i.value, 54345);
    x.value = -99;
    assert.equal(res.contents.value, -99);
  });

  it("test_callbacks_with_pointers", function () {
    const PROTOTYPE = CFUNCTYPE(c_int, POINTER(c_int));
    const results = [];
    const cb = PROTOTYPE((arg) => {
      for (let idx = 0; idx < 10; idx++) results.push(arg[idx]);
      return 0;
    });
    const dll = new CDLL(FIXTURE);
    const doit = dll._testfunc_callback_with_pointer;
    doit.argtypes = [PROTOTYPE];
    try {
      doit(cb);
      assert.deepEqual(results, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    } finally {
      cb.release();
    }
  });

  it("test_basics", function () {
    for (const Ct of ctypeTypes) {
      const i = new Ct(42);
      const p = pointer(i);
      assert.ok(p.contents instanceof Ct);
      assert.equal(Number(p.contents.value), 42);
      assert.equal(Number(p[0]), 42);
    }
  });

  it("test_from_address", function () {
    const arr = ARRAY(c_int, 5)(100, 200, 300, 400, 500);
    const ptrSlot = pointer(c_int.from_address(addressof(arr)));
    const p = POINTER(c_int).from_address(addressof(ptrSlot));
    assert.equal(p.contents.value, 100);
  });

  it("test_pointer_from_pointer", function () {
    const p1 = POINTER(c_int);
    const p2 = POINTER(p1);
    assert.notEqual(p1, p2);
    assert.equal(p1.__pointer_type__, p2);
    assert.equal(p2._type_, p1);
  });

  it("test_other", function () {
    class Table extends Structure {
      static _fields_ = [
        ["a", c_int],
        ["b", c_int],
        ["c", c_int],
      ];
    }

    const pt = pointer(new Table(1, 2, 3));
    assert.deepEqual([pt.contents.a, pt.contents.b, pt.contents.c], [1, 2, 3]);
    pt.contents.c = 33;
    assert.equal(pt.contents.c, 33);
  });

  it("test_basic", function () {
    const p = pointer(new c_int(42));
    assert.equal(p.length, undefined);
    assert.equal(p[0], 42);
    assert.equal(p.contents.value, 42);
  });

  it("test_charpp", function () {
    // `bytes` results are JS strings (guides/python.md#differences).
    const dll = new CDLL(FIXTURE);
    const func = dll._testfunc_c_p_p;
    func.restype = c_char_p;
    func.argtypes = [POINTER(c_int), POINTER(c_char_p)];
    const argv = ARRAY(c_char_p, 2)();
    const argc = new c_int(2);
    argv[0] = Buffer.from("hello");
    argv[1] = Buffer.from("world");
    assert.equal(func(byref(argc), argv), "world");
  });

  it("test_bug_1467852", function () {
    const x = new c_int(5);
    const y = new c_int(6);
    const p = pointer(x);
    const pp = pointer(p);
    const q = pointer(y);
    pp[0] = q;
    assert.equal(p[0], 6);
  });

  it("test_c_void_p", function () {
    if (sizeof(c_void_p) === 4) {
      assert.equal(new c_void_p(0xffffffff).value, new c_void_p(-1).value);
      assert.equal(new c_void_p(0xffffffffffffffffn).value, new c_void_p(-1).value);
    } else {
      assert.equal(new c_void_p(0xffffffff).value, 0xffffffffn);
      assert.equal(new c_void_p(0xffffffffffffffffn).value, new c_void_p(-1).value);
      assert.equal(new c_void_p(0xffffffffffffffffffffffffn).value, new c_void_p(-1).value);
    }
    assert.throws(() => new c_void_p(3.14), TypeError);
    assert.throws(() => new c_void_p({}), TypeError);
  });

  it("test_read_null_pointer", function () {
    const nullPtr = POINTER(c_int)();
    assert.throws(() => nullPtr[0], /NULL pointer access/);
  });

  it("test_write_null_pointer", function () {
    const nullPtr = POINTER(c_int)();
    assert.throws(() => {
      nullPtr[0] = 1;
    }, /NULL pointer access/);
  });

  it("test_set_pointer_to_null_and_read", function () {
    class Bar extends Structure {
      static _fields_ = [["values", POINTER(c_int)]];
    }

    const bar = new Bar();
    bar.values = ARRAY(c_int, 3)(1, 2, 3);
    assert.deepEqual([bar.values[0], bar.values[1], bar.values[2]], [1, 2, 3]);
    bar.values = null;
    assert.equal(bar.values, null);
    assert.throws(() => bar.values[0], TypeError);
  });

  it("test_pointers_bool", function () {
    // bool(pointer) is !pointer.isNull (tests/README.md#python-shaped-javascript).
    assert.equal(!POINTER(c_int)().isNull, false);
    assert.equal(!pointer(new c_int()).isNull, true);
  });

  it("test_pointer_type_name", function () {
    class LargeNamedType extends Structure {}
    Object.defineProperty(LargeNamedType, "name", { value: "T".repeat(1000) });
    assert.ok(POINTER(LargeNamedType));
  });

  it("test_pointer_type_str_name", function () {
    const P = POINTER("T".repeat(1000));
    assert.ok(P);
  });

  it("test_pointer_types_equal", function () {
    const t1 = POINTER(c_int);
    const t2 = POINTER(c_int);
    assert.equal(t1, t2);
    const p1 = t1(new c_int(1));
    const p2 = pointer(new c_int(1));
    assert.ok(p1 instanceof t1);
    assert.ok(p2 instanceof t1);
  });

  it("test_incomplete_pointer_types_still_equal", function () {
    const t1 = POINTER("LP_C");
    const t2 = POINTER("LP_C");
    assert.equal(t1, t2);
  });

  it("test_incomplete_pointer_types_cannot_instantiate", function () {
    const t1 = POINTER("LP_C");
    assert.throws(() => t1(), TypeError);
  });

  it("test_pointer_set_type_twice", function () {
    const t1 = POINTER(c_int);
    assert.equal(c_int.__pointer_type__, t1);
    assert.equal(t1._type_, c_int);
    t1.set_type(c_int);
    assert.equal(c_int.__pointer_type__, t1);
    assert.equal(t1._type_, c_int);
  });

  it("test_pointer_set_wrong_type", function () {
    const intPtr = POINTER(c_int);
    const floatPtr = POINTER(c_float);
    try {
      class C extends c_int {}

      intPtr.set_type(c_float);
      assert.equal(intPtr(new c_float(1.5))[0], 1.5);
      assert.equal(intPtr._type_, c_float);
      assert.equal(c_int.__pointer_type__, intPtr);
      assert.equal(c_float.__pointer_type__, floatPtr);

      intPtr.set_type(C);
      assert.equal(intPtr(new C(123))[0].value, 123);
      assert.equal(c_int.__pointer_type__, intPtr);
      assert.equal(c_float.__pointer_type__, floatPtr);
    } finally {
      POINTER(c_int).set_type(c_int);
    }
    assert.equal(POINTER(c_int), intPtr);
    assert.equal(POINTER(c_int)._type_, c_int);
  });

  it("test_pointer_not_ctypes_type", function () {
    assert.throws(() => POINTER(Number), TypeError);
    assert.throws(() => pointer(Number), TypeError);
    assert.throws(() => pointer(1), TypeError);
  });

  it("test_pointer_set_python_type", function () {
    const p1 = POINTER(c_int);
    assert.throws(() => p1.set_type(Number), TypeError);
  });

  it("test_pointer_type_attribute_is_none", function () {
    class Cls extends Structure {
      static _fields_ = [
        ["a", c_int],
        ["b", c_float],
      ];
    }
    assert.equal(Cls.__pointer_type__, undefined);
    const p = POINTER(Cls);
    assert.equal(Cls.__pointer_type__, p);
  });

  it("test_arbitrary_pointer_type_attribute", function () {
    class Cls extends Structure {
      static _fields_ = [
        ["a", c_int],
        ["b", c_float],
      ];
    }
    const garbage = "garbage";
    const P = POINTER(Cls);
    assert.equal(Cls.__pointer_type__, P);
    Cls.__pointer_type__ = garbage;
    assert.equal(Cls.__pointer_type__, garbage);
    assert.equal(POINTER(Cls), garbage);
    assert.equal(P._type_, Cls);

    const instance = new Cls(1, 2.0);
    const ptr = P(instance);
    assert.deepEqual([ptr[0].a, ptr[0].b], [1, 2]);

    delete Cls.__pointer_type__;
    const NewP = POINTER(Cls);
    assert.notEqual(NewP, P);
    assert.equal(Cls.__pointer_type__, NewP);
    assert.equal(P._type_, Cls);
  });

  it("test_repeated_set_type", function () {
    class C extends Structure {
      static _fields_ = [["a", c_int]];
    }
    const ptr = POINTER(C);
    for (let i = 0; i < 5; i++) {
      assert.equal(ptr._type_, C);
    }
    ptr.set_type(c_int);
    assert.equal(ptr._type_, c_int);
  });

  it("test_pointer_in_struct", function () {
    class Node extends Structure {
      static _fields_ = [
        ["value", c_int],
        ["next", POINTER("Node")],
      ];
    }

    POINTER("Node").set_type(Node);
    const n1 = new Node(10);
    const n2 = new Node(20);
    n1.next = pointer(n2);
    assert.equal(n1.next.contents.value, 20);
  });

  it("test_set_type_keeps_incomplete_name", function () {
    const P = POINTER("KeepName");
    P.set_type(c_int);
    assert.equal(P.name, "LP_KeepName");
    assert.equal(P._type_, c_int);
  });

  it("test_pointer_null_and_metadata", function () {
    assert.equal(POINTER(null), c_void_p);
    assert.equal(POINTER(undefined), c_void_p);
    const x = new c_int(9);
    const p = pointer(x);
    assert.equal(p._type_, c_int);
    assert.equal(x._type_, c_int._type_);
    const arr = ARRAY(c_int, 3)(10, 20, 30);
    assert.equal(arr._type_, c_int);
    assert.equal(arr._length_, 3);
  });
});
