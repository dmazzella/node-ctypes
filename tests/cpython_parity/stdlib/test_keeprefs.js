import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ARRAY, POINTER, Structure, c_char_p, c_int, pointer } from "node-ctypes";

describe("SimpleTestCase", function () {
  it("test_cint", function () {
    const x = new c_int();
    assert.equal(x.value, 0);
    x.value = 42;
    assert.equal(x.value, 42);
    const x2 = new c_int(99);
    assert.equal(x2.value, 99);
  });

  it("test_ccharp", function () {
    // `bytes` results are JS strings (guides/python.md#differences).
    const x = new c_char_p();
    assert.equal(x.value, null);
    x.value = Buffer.from("abc");
    assert.equal(x.value, "abc");
    const x2 = new c_char_p(Buffer.from("spam"));
    assert.equal(x2.value, "spam");
    x2.value = null;
    assert.equal(x2.value, null);
  });
});

describe("StructureTestCase", function () {
  it("test_cint_struct", function () {
    class X extends Structure {
      static _fields_ = [
        ["a", c_int],
        ["b", c_int],
      ];
    }
    const x = new X();
    x.a = 42;
    x.b = 99;
    assert.deepEqual([x.a, x.b], [42, 99]);
  });

  it("test_ccharp_struct", function () {
    // `bytes` results are JS strings (guides/python.md#differences).
    class X extends Structure {
      static _fields_ = [
        ["a", c_char_p],
        ["b", c_char_p],
      ];
    }
    const x = new X();
    x.a = Buffer.from("spam");
    x.b = Buffer.from("foo");
    assert.equal(x.a, "spam");
    assert.equal(x.b, "foo");
    x.a = null;
    assert.equal(x.a, null);
    assert.equal(x.b, "foo");
  });

  it("test_struct_struct", function () {
    class POINT extends Structure {
      static _fields_ = [
        ["x", c_int],
        ["y", c_int],
      ];
    }
    class RECT extends Structure {
      static _fields_ = [
        ["ul", POINT],
        ["lr", POINT],
      ];
    }

    let r = new RECT();
    r.ul.x = 0;
    r.ul.y = 1;
    r.lr.x = 2;
    r.lr.y = 3;
    assert.deepEqual([r.ul.x, r.ul.y, r.lr.x, r.lr.y], [0, 1, 2, 3]);

    r = new RECT();
    const pt = new POINT(1, 2);
    r.ul = pt;
    r.ul.x = 22;
    r.ul.y = 44;
    assert.deepEqual([r.ul.x, r.ul.y], [22, 44]);
    assert.deepEqual([pt.x, pt.y], [1, 2]);
    r.lr = new POINT();
    assert.deepEqual([r.lr.x, r.lr.y], [0, 0]);
  });
});

describe("ArrayTestCase", function () {
  it("test_cint_array", function () {
    const INTARR = ARRAY(c_int, 3);
    const ia = INTARR();
    ia[0] = 1;
    ia[1] = 2;
    ia[2] = 3;
    assert.deepEqual([...ia], [1, 2, 3]);

    class X extends Structure {
      static _fields_ = [
        ["x", c_int],
        ["a", INTARR],
      ];
    }
    const x = new X();
    x.x = 1000;
    x.a[0] = 42;
    x.a[1] = 96;
    assert.deepEqual([...x.a], [42, 96, 0]);
    x.a = ia;
    assert.deepEqual([...x.a], [1, 2, 3]);
  });
});

describe("PointerTestCase", function () {
  it("test_p_cint", function () {
    const i = new c_int(42);
    const x = pointer(i);
    assert.equal(x.contents.value, 42);
    x.contents.value = 99;
    assert.equal(i.value, 99);
  });
});

describe("PointerToStructure", function () {
  it("test_pointer_to_struct", function () {
    class POINT extends Structure {
      static _fields_ = [
        ["x", c_int],
        ["y", c_int],
      ];
    }
    class RECT extends Structure {
      static _fields_ = [
        ["a", POINTER(POINT)],
        ["b", POINTER(POINT)],
      ];
    }

    const r = new RECT();
    const p1 = new POINT(1, 2);
    r.a = pointer(p1);
    r.b = pointer(p1);

    r.a[0].x = 42;
    r.a[0].y = 99;
    assert.deepEqual([p1.x, p1.y, r.b[0].x, r.b[0].y], [42, 99, 42, 99]);
  });
});
