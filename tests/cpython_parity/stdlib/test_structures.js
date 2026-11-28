import assert from "node:assert/strict";
import os from "node:os";
import { describe, it } from "node:test";
import { ARRAY, CDLL, POINTER, Structure, Union, byref, c_byte, c_char, c_double, c_float, c_int, c_long, c_longlong, c_ubyte, c_uint, c_uint8, c_uint16, c_uint32, c_ulong, c_wchar, sizeof, find_library } from "node-ctypes";
import { FIXTURE, LIBC } from "../_support.js";

describe("StructureTestCase", function () {
  it("test_pass_by_value", function () {
    class Test extends Structure {
      static _fields_ = [
        ["first", c_ulong],
        ["second", c_ulong],
        ["third", c_ulong],
      ];
    }

    const s = new Test();
    s.first = 0xdeadbeefn;
    s.second = 0xcafebaben;
    s.third = 0x0bad1dean;
    const dll = new CDLL(FIXTURE);
    const func = dll._testfunc_large_struct_update_value;
    func.argtypes = [Test];
    func.restype = null;
    func(s);
    assert.equal(s.first, 0xdeadbeefn);
    assert.equal(s.second, 0xcafebaben);
    assert.equal(s.third, 0x0bad1dean);
  });

  it("test_pass_by_value_in_register", function () {
    class X extends Structure {
      static _fields_ = [
        ["first", c_uint],
        ["second", c_uint],
      ];
    }

    const s = new X();
    s.first = 0xdeadbeef;
    s.second = 0xcafebabe;
    const dll = new CDLL(FIXTURE);
    const func = dll._testfunc_reg_struct_update_value;
    func.argtypes = [X];
    func.restype = null;
    func(s);
    assert.equal(s.first, 0xdeadbeef);
    assert.equal(s.second, 0xcafebabe);
    dll.get_last_tfrsuv_arg.argtypes = [];
    dll.get_last_tfrsuv_arg.restype = X;
    const got = dll.get_last_tfrsuv_arg();
    assert.equal(got.first, s.first);
    assert.equal(got.second, s.second);
  });

  it("test_packed", function () {
    class X1 extends Structure {
      static _fields_ = [
        ["a", c_byte],
        ["b", c_longlong],
      ];
      static _pack_ = 1;
      static _layout_ = "ms";
    }
    assert.equal(sizeof(X1), 9);
    assert.equal(X1.b.offset, 1);

    class X2 extends Structure {
      static _fields_ = [
        ["a", c_byte],
        ["b", c_longlong],
      ];
      static _pack_ = 2;
      static _layout_ = "ms";
    }
    assert.equal(sizeof(X2), 10);
    assert.equal(X2.b.offset, 2);

    class X4 extends Structure {
      static _fields_ = [
        ["a", c_byte],
        ["b", c_longlong],
      ];
      static _pack_ = 4;
      static _layout_ = "ms";
    }
    assert.equal(sizeof(X4), 12);
    assert.equal(X4.b.offset, 4);

    class X8 extends Structure {
      static _fields_ = [
        ["a", c_byte],
        ["b", c_longlong],
      ];
      static _pack_ = 8;
      static _layout_ = "ms";
    }
    assert.equal(sizeof(X8), 16);
    assert.equal(X8.b.offset, 8);

    class XNeg extends Structure {
      static _fields_ = [
        ["a", c_byte],
        ["b", c_longlong],
      ];
      static _pack_ = -1;
      static _layout_ = "ms";
    }
    assert.throws(() => new XNeg(), RangeError);
  });

  it("test_initializers", function () {
    // `bytes` results are JS strings (guides/python.md#differences).
    class Person extends Structure {
      static _fields_ = [
        ["name", ARRAY(c_char, 6)],
        ["age", c_int],
      ];
    }
    assert.throws(() => new Person(42), TypeError);
    assert.throws(() => new Person(Buffer.from("asldkjaslkdjaslkdj")), RangeError);
    assert.throws(() => new Person(Buffer.from("Name"), "HI"), TypeError);
    assert.equal(new Person(Buffer.from("12345"), 5).name, "12345");
    assert.equal(new Person(Buffer.from("123456"), 5).name, "123456");
    assert.throws(() => new Person(Buffer.from("1234567"), 5), RangeError);
  });

  it("test_keyword_initializers", function () {
    class POINT extends Structure {
      static _fields_ = [
        ["x", c_int],
        ["y", c_int],
      ];
    }
    const pt = new POINT(1, 2);
    assert.deepEqual([pt.x, pt.y], [1, 2]);
    const pt2 = new POINT({ y: 2, x: 1 });
    assert.deepEqual([pt2.x, pt2.y], [1, 2]);
  });

  it("test_nested_initializers", function () {
    // `bytes` results are JS strings (guides/python.md#differences).
    class Phone extends Structure {
      static _fields_ = [
        ["areacode", ARRAY(c_char, 6)],
        ["number", ARRAY(c_char, 12)],
      ];
    }
    class Person extends Structure {
      static _fields_ = [
        ["name", ARRAY(c_char, 12)],
        ["phone", Phone],
        ["age", c_int],
      ];
    }
    const p = new Person(Buffer.from("Someone"), [Buffer.from("1234"), Buffer.from("5678")], 5);
    assert.equal(p.name, "Someone");
    assert.equal(p.phone.areacode, "1234");
    assert.equal(p.phone.number, "5678");
    assert.equal(p.age, 5);
  });

  it("test_structures_with_wchar", function () {
    class PersonW extends Structure {
      static _fields_ = [
        ["name", ARRAY(c_wchar, 12)],
        ["age", c_int],
      ];
    }
    const p = new PersonW("Someone \xe9");
    assert.equal(p.name, "Someone \xe9");
    assert.equal(new PersonW("1234567890").name, "1234567890");
    assert.equal(new PersonW("123456789012").name, "123456789012");
    assert.throws(() => new PersonW("1234567890123"), RangeError);
  });

  it("test_positional_args", function () {
    class W extends Structure {
      static _fields_ = [
        ["a", c_int],
        ["b", c_int],
      ];
    }
    class X extends W {
      static _fields_ = [["c", c_int]];
    }
    class Y extends X {}
    class Z extends Y {
      static _fields_ = [
        ["d", c_int],
        ["e", c_int],
        ["f", c_int],
      ];
    }
    let z = new Z(1, 2, 3, 4, 5, 6);
    assert.deepEqual([z.a, z.b, z.c, z.d, z.e, z.f], [1, 2, 3, 4, 5, 6]);
    z = new Z(1);
    assert.deepEqual([z.a, z.b, z.c, z.d, z.e, z.f], [1, 0, 0, 0, 0, 0]);
    assert.throws(() => new Z(1, 2, 3, 4, 5, 6, 7), TypeError);
  });

  const skip18060 = (os.endianness() !== "LE" || process.platform === "win32") && "non-Windows little-endian";

  it("test_issue18060_a", { skip: skip18060 }, function () {
    class Base extends Structure {
      static _fields_ = [
        ["y", c_double],
        ["x", c_double],
      ];
    }
    class Mid extends Base {}
    Mid._fields_ = [];
    class Vector extends Mid {}
    const libm = new CDLL(find_library("m") || LIBC);
    try {
      libm.atan2.argtypes = [Vector];
      libm.atan2.restype = c_double;
      assert.ok(Math.abs(libm.atan2(new Vector({ y: 0.0, x: -1.0 })) - Math.PI) < 1e-12);
    } finally {
      libm.close();
    }
  });

  it("test_issue18060_b", { skip: skip18060 }, function () {
    class Base extends Structure {
      static _fields_ = [
        ["y", c_double],
        ["x", c_double],
      ];
    }
    class Mid extends Base {
      static _fields_ = [];
    }
    class Vector extends Mid {
      static _fields_ = [];
    }
    const libm = new CDLL(find_library("m") || LIBC);
    try {
      libm.atan2.argtypes = [Vector];
      libm.atan2.restype = c_double;
      assert.ok(Math.abs(libm.atan2(new Vector({ y: 0.0, x: -1.0 })) - Math.PI) < 1e-12);
    } finally {
      libm.close();
    }
  });

  it("test_issue18060_c", { skip: skip18060 }, function () {
    class Base extends Structure {
      static _fields_ = [["y", c_double]];
    }
    class Mid extends Base {
      static _fields_ = [];
    }
    class Vector extends Mid {
      static _fields_ = [["x", c_double]];
    }
    const libm = new CDLL(find_library("m") || LIBC);
    try {
      libm.atan2.argtypes = [Vector];
      libm.atan2.restype = c_double;
      assert.ok(Math.abs(libm.atan2(new Vector({ y: 0.0, x: -1.0 })) - Math.PI) < 1e-12);
    } finally {
      libm.close();
    }
  });

  it("test_union_by_value", { skip: "Test disabled in CPython - see gh-60779/gh-60780" }, function () {});

  it("test_array_in_struct", function () {
    class Test2 extends Structure {
      static _fields_ = [["data", ARRAY(c_ubyte, 16)]];
    }

    class Test3AParent extends Structure {
      static _fields_ = [["data", ARRAY(c_float, 2)]];
    }

    class Test3A extends Test3AParent {
      static _fields_ = [["more_data", ARRAY(c_float, 2)]];
    }

    class Test3B extends Structure {
      static _fields_ = [["data", ARRAY(c_double, 2)]];
    }

    class Test3C extends Structure {
      static _fields_ = [["data", ARRAY(c_double, 4)]];
    }

    const dll = new CDLL(FIXTURE);
    const s2 = new Test2();
    let expected2 = 0;
    for (let i = 0; i < 16; i++) {
      s2.data[i] = i;
      expected2 += i;
    }
    const f2 = dll._testfunc_array_in_struct2;
    f2.restype = c_int;
    f2.argtypes = [Test2];
    assert.equal(f2(s2), expected2);

    const s3a = new Test3A();
    s3a.data[0] = 1.5;
    s3a.data[1] = 2.5;
    s3a.more_data[0] = -3.0;
    s3a.more_data[1] = -2.0;
    const f3a = dll._testfunc_array_in_struct3A;
    f3a.restype = c_double;
    f3a.argtypes = [Test3A];
    assert.ok(Math.abs(f3a(s3a) - -1.0) < 1e-6);

    for (const [Cls, fn1, fn2, n] of [
      [Test3B, dll._testfunc_array_in_struct3B, dll._testfunc_array_in_struct3B_set_defaults, 2],
      [Test3C, dll._testfunc_array_in_struct3C, dll._testfunc_array_in_struct3C_set_defaults, 4],
    ]) {
      const inst = new Cls();
      let sum = 0;
      for (let i = 0; i < n; i++) {
        inst.data[i] = i;
        sum += i;
      }
      fn1.restype = c_double;
      fn1.argtypes = [Cls];
      assert.equal(fn1(inst), sum);
      fn2.restype = Cls;
      fn2.argtypes = [];
      const res = fn2();
      assert.deepEqual(
        Array.from({ length: n }, (_, i) => res.data[i]),
        Array.from({ length: n }, (_, i) => i + 1),
      );
    }
  });

  it("test_38368", function () {
    class U extends Union {
      static _fields_ = [
        ["f1", ARRAY(c_uint8, 16)],
        ["f2", ARRAY(c_uint16, 8)],
        ["f3", ARRAY(c_uint32, 4)],
      ];
    }

    const u = new U();
    u.f3[0] = 0x01234567;
    u.f3[1] = 0x89abcdef;
    u.f3[2] = 0x76543210;
    u.f3[3] = 0xfedcba98;
    assert.deepEqual([...u.f1], [0x67, 0x45, 0x23, 0x01, 0xef, 0xcd, 0xab, 0x89, 0x10, 0x32, 0x54, 0x76, 0x98, 0xba, 0xdc, 0xfe]);
    assert.deepEqual([...u.f2], [0x4567, 0x0123, 0xcdef, 0x89ab, 0x3210, 0x7654, 0xba98, 0xfedc]);
  });

  it("test_union_by_reference", function () {
    class Nested1 extends Structure {
      static _fields_ = [
        ["an_int", c_int],
        ["another_int", c_int],
      ];
    }

    class Test4 extends Union {
      static _fields_ = [
        ["a_long", c_long],
        ["a_struct", Nested1],
      ];
    }

    class Nested2 extends Structure {
      static _fields_ = [
        ["an_int", c_int],
        ["a_union", Test4],
      ];
    }

    class Test5 extends Structure {
      static _fields_ = [
        ["an_int", c_int],
        ["nested", Nested2],
        ["another_int", c_int],
      ];
    }

    const dll = new CDLL(FIXTURE);
    const t4 = new Test4();
    t4.a_long = 12345n;
    const f1 = dll._testfunc_union_by_reference1;
    f1.restype = c_long;
    f1.argtypes = [POINTER(Test4)];
    assert.equal(f1(byref(t4)), 12345n);
    assert.equal(t4.a_long, 0n);

    t4.a_struct.an_int = 0x12340000;
    t4.a_struct.another_int = 0x5678;
    const f2 = dll._testfunc_union_by_reference2;
    f2.restype = c_long;
    f2.argtypes = [POINTER(Test4)];
    assert.equal(f2(byref(t4)), 0x12345678n);
    assert.equal(t4.a_long, 0n);

    const t5 = new Test5();
    t5.an_int = 0x12000000;
    t5.nested.an_int = 0x345600;
    t5.another_int = 0x78;
    const f3 = dll._testfunc_union_by_reference3;
    f3.restype = c_long;
    f3.argtypes = [POINTER(Test5)];
    assert.equal(f3(byref(t5)), 0x12345678n);
    assert.equal(t5.an_int, 0);
  });

  it("test_do_not_share_pointer_type_cache_via_stginfo_clone", function () {
    class Base extends Structure {
      static _fields_ = [
        ["y", c_double],
        ["x", c_double],
      ];
    }

    const base_ptr = POINTER(Base);

    class Mid extends Base {
      static _fields_ = [];
    }

    const mid_ptr = POINTER(Mid);

    class Vector extends Mid {}

    const vector_ptr = POINTER(Vector);
    assert.notEqual(base_ptr, mid_ptr);
    assert.notEqual(base_ptr, vector_ptr);
    assert.notEqual(mid_ptr, vector_ptr);
  });

  it("test_conflicting_initializers", function () {
    class POINT extends Structure {
      static _fields_ = [
        ["phi", c_float],
        ["rho", c_float],
      ];
    }
    // JS has no keyword arguments: a plain object after positional
    // initializers is one more positional value, not keywords
    // (guides/python.md#differences).
    assert.throws(() => new POINT(2, 3, { phi: 4 }), { name: "TypeError", message: "too many initializers" });
    assert.throws(() => new POINT(2, 3, { rho: 4 }), { name: "TypeError", message: "too many initializers" });
    assert.throws(() => new POINT(2, { phi: 4 }), { name: "TypeError", message: /dict/ });
    assert.throws(() => new POINT(2, 3, 4), TypeError);
  });

  it("test_init_errors", function () {
    class Phone extends Structure {
      static _fields_ = [
        ["areacode", ARRAY(c_char, 6)],
        ["number", ARRAY(c_char, 12)],
      ];
    }
    class Person extends Structure {
      static _fields_ = [
        ["name", ARRAY(c_char, 12)],
        ["phone", Phone],
        ["age", c_int],
      ];
    }
    // Errors inside nested tuple initializers are thrown as they are, not
    // wrapped in RuntimeError (guides/python.md#differences).
    assert.throws(() => new Person(Buffer.from("Someone"), [1, 2]), { name: "TypeError", message: /^expected bytes/ });
    assert.throws(() => new Person(Buffer.from("Someone"), [Buffer.from("a"), Buffer.from("b"), Buffer.from("c")]), { name: "TypeError", message: /^too many initializers/ });
    assert.throws(() => new Person(Buffer.from("Someone"), 123), TypeError);
  });
});
