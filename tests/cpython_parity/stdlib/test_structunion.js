import assert from "node:assert/strict";
import os from "node:os";
import { describe, it } from "node:test";
import { ARRAY, POINTER, Structure, Union, alignment, c_byte, c_char, c_double, c_float, c_int, c_int8, c_int16, c_int32, c_long, c_longlong, c_short, c_ubyte, c_uint, c_ulong, c_ulonglong, c_ushort, sizeof } from "node-ctypes";

const FORMATS = [c_char, c_byte, c_ubyte, c_short, c_ushort, c_int, c_uint, c_long, c_ulong, c_longlong, c_ulonglong, c_float, c_double];

function makeCommon(cls, pickSize) {
  const isStruct = cls === Structure;
  return {
    test_subclass() {
      class X extends cls {
        static _fields_ = [["a", c_int]];
      }
      class Y extends X {
        static _fields_ = [["b", c_int]];
      }
      class Z extends X {}
      assert.equal(sizeof(X), sizeof(c_int));
      assert.equal(sizeof(Y), pickSize(sizeof(c_int) * 2, sizeof(c_int)));
      assert.equal(sizeof(Z), sizeof(c_int));
      assert.deepEqual(X._fields_, [["a", c_int]]);
      assert.deepEqual(Y._fields_, [["b", c_int]]);
    },
    test_subclass_delayed() {
      class X extends cls {}
      assert.equal(sizeof(X), 0);
      X._fields_ = [["a", c_int]];

      class Y extends X {}
      assert.equal(sizeof(Y), sizeof(X));
      Y._fields_ = [["b", c_int]];

      class Z extends X {}
      assert.equal(sizeof(X), sizeof(c_int));
      assert.equal(sizeof(Y), pickSize(sizeof(c_int) * 2, sizeof(c_int)));
      assert.equal(sizeof(Z), sizeof(c_int));
    },
    test_alignment() {
      class X extends cls {
        static _fields_ = [["x", ARRAY(c_char, 3)]];
      }
      assert.equal(alignment(X), 1);
      assert.equal(sizeof(X), 3);

      class Y extends cls {
        static _fields_ = [
          ["x", ARRAY(c_char, 3)],
          ["y", c_int],
        ];
      }
      assert.equal(alignment(Y), alignment(c_int));
      assert.equal(sizeof(Y), pickSize(8, 4));

      class SI extends cls {
        static _fields_ = [
          ["a", X],
          ["b", Y],
        ];
      }
      assert.equal(alignment(SI), Math.max(alignment(Y), alignment(X)));
      assert.equal(sizeof(SI), pickSize(12, Math.max(3, sizeof(c_int))));
    },
    test_empty() {
      class X extends cls {
        static _fields_ = [];
      }
      assert.equal(alignment(X), 1);
      assert.equal(sizeof(X), 0);

      class XX extends cls {
        static _fields_ = [
          ["a", X],
          ["b", X],
        ];
      }
      assert.equal(alignment(XX), 1);
      assert.equal(sizeof(XX), 0);
    },
    test_fields() {
      class X extends cls {
        static _fields_ = [
          ["x", c_int],
          ["y", c_char],
        ];
      }
      assert.equal(X.x.offset, 0);
      assert.equal(X.x.size, sizeof(c_int));
      assert.equal(X.y.offset, isStruct ? sizeof(c_int) : 0);
      assert.equal(X.y.size, sizeof(c_char));
      assert.throws(() => {
        X.x.offset = 92;
      }, TypeError);
      assert.throws(() => {
        X.x.size = 92;
      }, TypeError);
    },
    test_field_descriptor_attributes() {
      class Inner extends Structure {
        static _fields_ = [
          ["a", c_int16],
          ["b", c_int8, 1],
          ["c", c_int8, 2],
        ];
      }
      class X extends cls {
        static _fields_ = [
          ["x", c_int32],
          ["y", c_int16, 1],
          ["_", Inner],
        ];
        static _anonymous_ = ["_"];
      }
      const fieldNames = [..."xy_abc"];
      for (const name of fieldNames) {
        assert.equal(X[name].name, name);
      }
      const expectedTypes = { x: c_int32, y: c_int16, _: Inner, a: c_int16, b: c_int8, c: c_int8 };
      for (const [name, tp] of Object.entries(expectedTypes)) {
        assert.equal(X[name].type, tp);
        assert.equal(X[name].byte_size, sizeof(tp));
      }
      const expectedOffsets = { x: [0, 0], y: [0, 4], _: [0, 6], a: [0, 6], b: [2, 8], c: [2, 8] };
      for (const [name, [uOff, sOff]] of Object.entries(expectedOffsets)) {
        assert.equal(X[name].offset, X[name].byte_offset);
        assert.equal(X[name].offset, isStruct ? sOff : uOff);
      }
      const le = os.endianness() === "LE";
      const expectedBf = { b: [1, le ? 0 : 7], c: [2, le ? 1 : 5], y: [1, le ? 0 : 15] };
      for (const name of fieldNames) {
        if (name in expectedBf) {
          const [bs, bo] = expectedBf[name];
          assert.equal(X[name].is_bitfield, true);
          assert.equal(X[name].bit_size, bs);
          assert.equal(X[name].bit_offset, bo);
          assert.equal(X[name].size, (bs << 16) | bo);
        } else {
          assert.equal(X[name].is_bitfield, false);
          const ts = sizeof(expectedTypes[name]);
          assert.equal(X[name].bit_size, ts * 8);
          assert.equal(X[name].bit_offset, 0);
          assert.equal(X[name].size, ts);
        }
        assert.equal(X[name].is_anonymous, name === "_");
      }
    },
    test_invalid_field_types() {
      class POINT extends cls {}
      // JS class fields are validated when the class is materialized (tests/README.md).
      assert.throws(() => {
        POINT._fields_ = [
          ["x", 1],
          ["y", 2],
        ];
        sizeof(POINT);
      }, TypeError);
    },
    test_invalid_name() {
      for (const bad of [Buffer.from("x"), 3, null]) {
        class S extends cls {
          static _fields_ = [[bad, c_int]];
        }
        assert.throws(() => new S(), TypeError);
      }
    },
    test_intarray_fields() {
      class SomeInts extends cls {
        static _fields_ = [["a", ARRAY(c_int, 4)]];
      }
      assert.deepEqual(new SomeInts([1, 2]).a.slice(), [1, 2, 0, 0]);
      assert.deepEqual(new SomeInts([1, 2]).a.slice(0, 2), [1, 2]);
      assert.deepEqual(new SomeInts([1, 2, 3, 4]).a.slice(), [1, 2, 3, 4]);
      assert.throws(() => new SomeInts([1, 2, 3, 4, 5]), RangeError);
    },
    test_huge_field_name() {
      for (const length of [1, 10, 100, 1000, 10000]) {
        class S extends cls {
          static _fields_ = [["x".repeat(length), c_int]];
        }
        assert.equal(sizeof(S), sizeof(c_int));
      }
    },
    test_abstract_class() {
      class X extends cls {
        static _abstract_ = "something";
      }
      assert.throws(() => new X(), { name: "TypeError", message: "abstract class" });
    },
    test_methods() {
      assert.equal(typeof cls.in_dll, "function");
      assert.equal(typeof cls.from_address, "function");
      assert.equal(typeof cls.from_buffer, "function");
    },
    test_pack_layout_switch() {
      class X extends cls {
        static _pack_ = 1;
        static _fields_ = [
          ["a", c_int8, 1],
          ["b", c_int16, 2],
        ];
      }
      assert.equal(sizeof(X), pickSize(3, 2));
    },
  };
}

describe("StructureTestCase", function () {
  const c = makeCommon(Structure, (s) => s);
  it("test_subclass", () => c.test_subclass());
  it("test_subclass_delayed", () => c.test_subclass_delayed());
  it("test_alignment", () => c.test_alignment());
  it("test_empty", () => c.test_empty());
  it("test_fields", () => c.test_fields());
  it("test_field_descriptor_attributes", () => c.test_field_descriptor_attributes());
  it("test_invalid_field_types", () => c.test_invalid_field_types());
  it("test_invalid_name", () => c.test_invalid_name());
  it("test_intarray_fields", () => c.test_intarray_fields());
  it("test_huge_field_name", () => c.test_huge_field_name());
  it("test_abstract_class", () => c.test_abstract_class());
  it("test_methods", () => c.test_methods());
  it("test_pack_layout_switch", () => c.test_pack_layout_switch());
  it("test_simple_structs", function () {
    for (const tp of FORMATS) {
      class X extends Structure {
        static _fields_ = [
          ["x", c_char],
          ["y", tp],
        ];
      }
      const align = alignment(tp);
      const expected = Math.ceil((Math.ceil(1 / align) * align + sizeof(tp)) / align) * align;
      assert.equal(sizeof(X), expected);
    }
  });
});

describe("UnionTestCase", function () {
  const c = makeCommon(Union, (_s, u) => u);
  it("test_subclass", () => c.test_subclass());
  it("test_subclass_delayed", () => c.test_subclass_delayed());
  it("test_alignment", () => c.test_alignment());
  it("test_empty", () => c.test_empty());
  it("test_fields", () => c.test_fields());
  it("test_field_descriptor_attributes", () => c.test_field_descriptor_attributes());
  it("test_invalid_field_types", () => c.test_invalid_field_types());
  it("test_invalid_name", () => c.test_invalid_name());
  it("test_intarray_fields", () => c.test_intarray_fields());
  it("test_huge_field_name", () => c.test_huge_field_name());
  it("test_abstract_class", () => c.test_abstract_class());
  it("test_methods", () => c.test_methods());
  it("test_pack_layout_switch", () => c.test_pack_layout_switch());
  it("test_simple_unions", function () {
    for (const tp of FORMATS) {
      class X extends Union {
        static _fields_ = [
          ["x", c_char],
          ["y", tp],
        ];
      }
      assert.equal(sizeof(X), sizeof(tp));
    }
  });
  it("test_union_overlay", function () {
    class U extends Union {
      static _fields_ = [
        ["a", c_int],
        ["b", c_int],
      ];
    }
    const u = new U(42);
    assert.deepEqual([u.a, u.b], [42, 42]);
    u.b = -7;
    assert.deepEqual([u.a, u.b], [-7, -7]);
  });
});

describe("PointerMemberTestCase_Struct", function () {
  it("test_pointer_member", function () {
    class S extends Structure {
      static _fields_ = [["array", POINTER(c_int)]];
    }
    const s = new S();
    s.array = ARRAY(c_int, 3)(1, 2, 3);
    assert.deepEqual([s.array[0], s.array[1], s.array[2]], [1, 2, 3]);
    s.array[0] = 42;
    assert.deepEqual([s.array[0], s.array[1], s.array[2]], [42, 2, 3]);
  });

  it("test_none_to_pointer_fields", function () {
    class S extends Structure {
      static _fields_ = [
        ["x", c_int],
        ["p", POINTER(c_int)],
      ];
    }
    const s = new S();
    s.x = 12345678;
    s.p = null;
    assert.equal(s.x, 12345678);
  });
});

describe("PointerMemberTestCase_Union", function () {
  it("test_pointer_member", function () {
    class S extends Union {
      static _fields_ = [["array", POINTER(c_int)]];
    }
    const s = new S();
    s.array = ARRAY(c_int, 3)(1, 2, 3);
    assert.deepEqual([s.array[0], s.array[1], s.array[2]], [1, 2, 3]);
    s.array[0] = 42;
    assert.deepEqual([s.array[0], s.array[1], s.array[2]], [42, 2, 3]);
  });

  it("test_none_to_pointer_fields", function () {
    class S extends Union {
      static _fields_ = [
        ["x", c_int],
        ["p", POINTER(c_int)],
      ];
    }
    const s = new S();
    s.x = 12345678;
    s.p = null;
    assert.equal(Boolean(s.p), false);
  });
});

describe("TestRecursiveStructure", function () {
  it("test_contains_itself", function () {
    class Recursive extends Structure {}
    // JS class fields are validated when the class is materialized (tests/README.md).
    assert.throws(
      () => {
        Recursive._fields_ = [["next", Recursive]];
        sizeof(Recursive);
      },
      { name: "AttributeError", message: /Structure or union cannot contain itself/ },
    );
  });

  it("test_vice_versa", function () {
    class First extends Structure {}
    class Second extends Structure {}
    First._fields_ = [["second", Second]];
    sizeof(First);
    assert.throws(
      () => {
        Second._fields_ = [["first", First]];
      },
      { name: "AttributeError", message: /_fields_ is final/ },
    );
  });
});

describe("TestRecursiveUnion", function () {
  it("test_contains_itself", function () {
    class Recursive extends Union {}
    // JS class fields are validated when the class is materialized (tests/README.md).
    assert.throws(
      () => {
        Recursive._fields_ = [["next", Recursive]];
        sizeof(Recursive);
      },
      { name: "AttributeError", message: /Structure or union cannot contain itself/ },
    );
  });

  it("test_vice_versa", function () {
    class First extends Union {}
    class Second extends Union {}
    First._fields_ = [["second", Second]];
    sizeof(First);
    assert.throws(
      () => {
        Second._fields_ = [["first", First]];
      },
      { name: "AttributeError", message: /_fields_ is final/ },
    );
  });
});
