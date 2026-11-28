import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as c from "node-ctypes";

describe("TestAnonymousFields", function () {
  it("test_positional_and_tuple_initialization", function () {
    class Inner extends c.Structure {
      static _fields_ = [
        ["a", c.c_int32],
        ["b", c.c_int32],
      ];
    }
    class Wrong extends c.Structure {
      static _fields_ = [
        ["x", c.c_int32],
        ["y", c.c_int32],
      ];
    }
    class Outer extends c.Structure {
      static _anonymous_ = ["u"];
      static _fields_ = [
        ["u", Inner],
        ["c", c.c_int32],
      ];
    }
    const o1 = new Outer(new Inner(10, 20), 30);
    assert.deepStrictEqual([o1.a, o1.b, o1.c], [10, 20, 30]);
    const o2 = new Outer([11, 22], 33);
    assert.deepStrictEqual([o2.a, o2.b, o2.c], [11, 22, 33]);
    assert.throws(
      () => {
        o2.u = new Wrong(1, 2);
      },
      { name: "TypeError", message: "incompatible types, Wrong instance instead of Inner instance" },
    );
    assert.deepStrictEqual([o2.a, o2.b], [11, 22]);
  });

  it("test_subclass_promotes_inherited_field", function () {
    class U extends c.Union {
      static _fields_ = [
        ["a", c.c_int32],
        ["b", c.c_int32],
      ];
    }
    class Base extends c.Structure {
      static _fields_ = [
        ["u", U],
        ["y", c.c_int32],
      ];
    }
    class Sub extends Base {
      static _anonymous_ = ["u"];
      static _fields_ = [["z", c.c_int32]];
    }
    assert.equal(c.sizeof(Sub), 12);
    const s = new Sub();
    s.a = 3;
    assert.deepEqual([s.u.a, s.b], [3, 3]);
    assert.equal(Sub.a.offset, 0);
  });

  it("test_subclass_keeps_base_promotions", function () {
    class In extends c.Structure {
      static _fields_ = [["a", c.c_int32]];
    }
    class Outer extends c.Structure {
      static _fields_ = [
        ["inner", In],
        ["b", c.c_int32],
      ];
      static _anonymous_ = ["inner"];
    }
    class Derived extends Outer {
      static _fields_ = [["extra", c.c_int32]];
    }
    const d = new Derived();
    d.a = 7;
    d.extra = 9;
    assert.strictEqual(d.a, 7);
    assert.strictEqual(d.inner.a, 7);
    assert.strictEqual(d.extra, 9);
  });

  it("test_missing_anonymous_field", function () {
    assert.throws(
      () => {
        class X extends c.Structure {
          static _anonymous_ = ["nope"];
          static _fields_ = [["z", c.c_int32]];
        }
        c.sizeof(X);
      },
      { name: "AttributeError" },
    );
  });

  it("test_promoted_name_replaces_outer_field", function () {
    class Inner extends c.Structure {
      static _fields_ = [["x", c.c_int32]];
    }
    class S extends c.Structure {
      static _anonymous_ = ["i"];
      static _fields_ = [
        ["x", c.c_int32],
        ["i", Inner],
      ];
    }
    assert.equal(c.sizeof(S), 8);
    const s = new S();
    s.x = 5;
    assert.deepEqual([s.x, s.i.x], [5, 5]);
    assert.equal(S.x.offset, 4);
    const t = new S(7);
    assert.deepEqual([t.x, t.i.x], [7, 7]);
  });

  it("test_later_promotion_replaces_earlier_name", function () {
    class U extends c.Union {
      static _fields_ = [["a", c.c_int]];
    }
    class S extends c.Structure {
      static _anonymous_ = ["p", "q"];
      static _fields_ = [
        ["p", U],
        ["q", U],
      ];
    }
    assert.equal(S.a.offset, 4);
    const s = new S();
    s.a = 7;
    assert.deepEqual([s.p.a, s.q.a], [0, 7]);
    class I extends c.Structure {
      static _fields_ = [
        ["a", c.c_int],
        ["b", c.c_int],
      ];
    }
    class O extends c.Structure {
      static _anonymous_ = ["i"];
      static _fields_ = [
        ["a", c.c_short],
        ["i", I],
      ];
    }
    assert.equal(O.a.offset, 4);
    const o = new O();
    o.a = 9;
    assert.equal(o.i.a, 9);
    class E extends c.Structure {
      static _fields_ = [["e", c.c_longlong]];
    }
    class F extends c.Structure {
      static _anonymous_ = ["e"];
      static _fields_ = [["e", E]];
    }
    const f = new F();
    f.e = 5;
    assert.equal(f.e, 5n);
    assert.strictEqual(F.e.type, c.c_longlong);
  });

  it("test_promotion_follows_anonymous_order", function () {
    class In extends c.Structure {
      static _fields_ = [["x", c.c_int]];
    }
    class S extends c.Structure {
      static _anonymous_ = ["b", "a"];
      static _fields_ = [
        ["a", In],
        ["b", In],
      ];
    }
    assert.equal(S.x.offset, 0);
    const s = new S();
    s.x = 7;
    assert.deepEqual([s.a.x, s.b.x, s.x], [7, 0, 7]);
    class V extends c.Union {
      static _fields_ = [["x", c.c_short]];
    }
    class T extends c.Union {
      static _anonymous_ = ["q", "p"];
      static _fields_ = [
        ["p", In],
        ["q", V],
      ];
    }
    assert.equal(T.x.size, 4);
    const t = new T();
    t.x = 0x10002;
    assert.deepEqual([t.p.x, t.q.x], [0x10002, 2]);
  });

  it("test_promoted_name_shadowing_a_later_anonymous_field", function () {
    class U extends c.Union {
      static _fields_ = [
        ["f8", c.c_int],
        ["p", c.c_short],
      ];
    }
    // "t" promotes U.f8 over the field f8, which is then not a structure.
    assert.throws(
      () => {
        class S extends c.Structure {
          static _anonymous_ = ["t", "f8"];
          static _fields_ = [
            ["f8", U],
            ["t", U],
          ];
        }
        return c.sizeof(S);
      },
      { name: "AttributeError", message: /^type object 'c_\w+' has no attribute '_fields_'$/ },
    );
    class S2 extends c.Structure {
      static _anonymous_ = ["f8", "t"];
      static _fields_ = [
        ["f8", U],
        ["t", U],
      ];
    }
    assert.equal(S2.f8.offset, 4);
  });

  it("test_nested_promotion_uses_the_inner_promoted_field", function () {
    class U extends c.Union {
      static _fields_ = [
        ["d", c.c_longlong],
        ["a", c.c_uint8],
      ];
    }
    class Mid extends c.Structure {
      static _anonymous_ = ["_u"];
      static _fields_ = [
        ["m0", c.c_int],
        ["_u", U],
        ["a", c.c_double],
      ];
    }
    class Out extends c.Union {
      static _anonymous_ = ["_m"];
      static _fields_ = [
        ["x", c.c_char],
        ["_m", Mid],
      ];
    }
    assert.deepEqual([Mid.a.offset, Mid.a.size, Out.a.offset, Out.a.size], [8, 1, 8, 1]);
    const o = new Out();
    o.a = 5;
    assert.deepEqual([o._m._u.a, o._m.a], [5, 5]);
  });

  it("test_nested_anonymous_field_is_not_promoted", function () {
    class In extends c.Structure {
      static _fields_ = [["x", c.c_int]];
    }
    class Mid extends c.Structure {
      static _anonymous_ = ["u"];
      static _fields_ = [
        ["u", In],
        ["y", c.c_int],
      ];
    }
    class Out extends c.Structure {
      static _anonymous_ = ["m"];
      static _fields_ = [["m", Mid]];
    }
    assert.equal(Out.u, undefined);
    assert.deepEqual([Out.x.offset, Out.y.offset], [0, 4]);
    const o = new Out();
    o.x = 3;
    assert.equal(o.m.u.x, 3);
  });
});
