import assert from "node:assert/strict";
import { endianness } from "node:os";
import { describe, it } from "node:test";
import * as c from "node-ctypes";

describe("TestFieldDescriptors", function () {
  it("test_structure_descriptor_before_layout", function () {
    class O extends c.Structure {
      static _fields_ = [
        ["x", c.c_int32],
        ["z", c.c_double],
        ["b", c.c_uint32, 3],
        ["w", c.c_uint32, 5],
      ];
    }
    assert.equal(O.z.offset, 8);
    assert.equal(String(O.z), "<ctypes.CField 'z' type=c_double, ofs=8, size=8>");
    assert.deepEqual([O.z.size, O.z.bit_size, O.z.bit_offset, O.z.is_bitfield, O.z.byte_size, O.z.byte_offset, O.z.name], [8, 64, 0, false, 8, 8, "z"]);
    assert.equal(O.z.type, c.c_double);
    assert.deepEqual([O.w.offset, O.w.size, O.w.bit_size, O.w.bit_offset, O.w.byte_size, O.w.is_bitfield], [16, 327683, 5, 3, 4, true]);
  });

  it("test_union_descriptor_before_layout", function () {
    class U extends c.Union {
      static _fields_ = [
        ["a", c.c_int32],
        ["d", c.c_double],
      ];
    }
    assert.deepEqual([U.d.offset, U.d.size], [0, 8]);
  });

  it("test_anonymous_and_bitfield_descriptors", function () {
    class In extends c.Structure {
      static _fields_ = [["a", c.c_int32]];
    }
    class Outer extends c.Structure {
      static _fields_ = [
        ["inner", In],
        ["b", c.c_int32],
        ["flag", c.c_uint32, 3],
        ["flag2", c.c_uint32, 5],
      ];
      static _anonymous_ = ["inner"];
    }
    assert.strictEqual(c.sizeof(Outer), 12);
    assert.strictEqual(Outer.inner.is_anonymous, true);
    assert.strictEqual(Outer.a.is_anonymous, false);
    assert.strictEqual(Outer.a.offset, 0);
    assert.strictEqual(Outer.b.offset, 4);
    assert.strictEqual(Outer.b.byte_offset, 4);
    assert.strictEqual(Outer.b.size, 4);
    assert.strictEqual(Outer.b.bit_size, 32);
    assert.strictEqual(Outer.b.is_bitfield, false);
    assert.strictEqual(Outer.flag.is_bitfield, true);
    assert.strictEqual(Outer.flag.byte_size, 4);
    assert.strictEqual(Outer.flag.bit_size, 3);
    assert.strictEqual(Outer.flag.bit_offset, 0);
    assert.strictEqual(Outer.flag.size, 3 << 16);
    assert.strictEqual(Outer.flag2.bit_offset, 3);
    assert.strictEqual(Outer.flag2.size, (5 << 16) + 3);
    assert.match(String(Outer.b), /^<ctypes\.CField 'b' /);
  });

  it("test_byte_swapped_layout_descriptor_types", function () {
    class P extends c.Structure {
      static _fields_ = [["x", c.c_int32]];
    }
    class B extends c.BigEndianStructure {
      static _fields_ = [
        ["a", c.c_int32],
        ["d", c.c_double],
        ["bf", c.c_uint32, 3],
        ["u8", c.c_uint8],
        ["p", P],
      ];
    }
    class L extends c.LittleEndianStructure {
      static _fields_ = [["a", c.c_int32]];
    }
    class BU extends c.BigEndianUnion {
      static _fields_ = [["d", c.c_double]];
    }
    class In extends c.BigEndianStructure {
      static _fields_ = [["q", c.c_int16]];
    }
    class A extends c.Structure {
      static _anonymous_ = ["i"];
      static _fields_ = [
        ["i", In],
        ["n", c.c_int16],
      ];
    }
    assert.strictEqual(B.a.type, c.c_int32.__ctype_be__);
    assert.strictEqual(B.d.type, c.c_double.__ctype_be__);
    assert.strictEqual(B.bf.type, c.c_uint32.__ctype_be__);
    assert.strictEqual(B.u8.type, c.c_uint8);
    assert.strictEqual(B.p.type, P);
    assert.strictEqual(L.a.type, c.c_int32.__ctype_le__);
    assert.strictEqual(BU.d.type, c.c_double.__ctype_be__);
    assert.strictEqual(A.q.type, c.c_int16.__ctype_be__);
    assert.strictEqual(A.n.type, c.c_int16);
    assert.equal(String(B.d), `<ctypes.CField 'd' type=${c.c_double.__ctype_be__.name}, ofs=8, size=8>`);
  });

  it("test_function_pointer_field_type", function () {
    const F = c.CFUNCTYPE(c.c_int, c.c_int);
    class S extends c.Structure {
      static _fields_ = [
        ["f", F],
        ["fa", c.ARRAY(F, 2)],
      ];
    }
    assert.strictEqual(S.f.type, F);
    assert.equal(String(S.f), `<ctypes.CField 'f' type=CFunctionType, ofs=0, size=${c.sizeof(c.c_void_p)}>`);
    assert.equal(S.fa.type.name, "CFunctionType_Array_2");
    assert.strictEqual(S.fa.type._type_, F);
  });

  it("test_field_entry_diagnostics", function () {
    const cases = [
      [null, "TypeError", /^'NoneType' object is not iterable$/],
      [5, "TypeError", /^'int' object is not iterable$/],
      [[5], "TypeError", /^'int' object is not iterable$/],
      [["ab"], "TypeError", /^this type has no size$/],
      [[["x", 5]], "TypeError", /^this type has no size$/],
      [[[5, c.c_int]], "TypeError", /^CField\(\) argument 'name' must be str, not int$/],
      [[["x", c.c_int, 1.5]], "TypeError", /^an integer is required$/],
      [[["x", c.c_int, "3"]], "TypeError", /^'<=' not supported between instances of 'str' and 'int'$/],
      [[["x", c.c_int, 0]], "RangeError", /^number of bits invalid for bit field 'x'$/],
      [[["x", c.c_float, 3]], "TypeError", /^bit fields not allowed for type c_float$/],
    ];
    for (const [fields, name, message] of cases) {
      class X extends c.Structure {
        static _fields_ = fields;
      }
      assert.throws(() => c.sizeof(X), { name, message });
    }
  });

  it("test_definition_check_order", function () {
    const cases = [
      [{ _layout_: "5", _align_: -1, _pack_: -1, _fields_: [["x"]] }, "RangeError", /^unknown _layout_: '5'$/],
      [{ _align_: -1, _pack_: -1, _fields_: [["x"]] }, "RangeError", /^_align_ must be a non-negative integer$/],
      [{ _pack_: 2 ** 40, _fields_: [["x"]] }, "RangeError", /^_pack_ too big$/],
      [
        {
          _anonymous_: ["x"],
          _fields_: [
            ["x", c.c_int],
            ["y", 5],
          ],
        },
        "TypeError",
        /^this type has no size$/,
      ],
      [{ _anonymous_: ["x"], _fields_: [["x", c.c_int]] }, "AttributeError", /has no attribute '_fields_'$/],
      [{ _fields_: [["x", new c.c_int()]] }, "TypeError", /^type of field 'x' must be a C type$/],
      [{ _layout_: "gcc-sysv", _pack_: 2, _fields_: [["x", c.c_int, 99]] }, "RangeError", /^_pack_ is not compatible with gcc-sysv layout$/],
      [{ _align_: "4", _fields_: [["x", c.c_int]] }, "TypeError", /^'<' not supported between instances of 'str' and 'int'$/],
    ];
    for (const [attributes, name, message] of cases) {
      class X extends c.Structure {}
      Object.assign(X, attributes);
      assert.throws(() => c.sizeof(X), { name, message });
    }
    const swapped = [
      [{ _layout_: "5", _fields_: null }, "TypeError", /^'NoneType' object is not iterable$/],
      [{ _layout_: "5", _fields_: [["x"]] }, "RangeError", /^tuple index out of range$/],
      [
        {
          _layout_: "5",
          _fields_: [
            ["x", c.c_int],
            ["p", c.c_void_p],
          ],
        },
        "TypeError",
        /^This type does not support other endian: <class 'ctypes\.c_void_p'>$/,
      ],
      [{ _anonymous_: ["x"], _fields_: [["x", c.ARRAY(c.c_double, 1)]] }, "AttributeError", /^type object 'c_double_be_Array_1' has no attribute '_fields_'$/],
    ];
    for (const [attributes, name, message] of endianness() === "LE" ? swapped : []) {
      class B extends c.BigEndianStructure {}
      Object.assign(B, attributes);
      assert.throws(() => c.sizeof(B), { name, message });
    }
  });

  it("test_bit_widths_are_integers", function () {
    class P extends c.Structure {
      static _fields_ = [
        ["x", c.c_int, 3n],
        ["y", c.c_int, true],
      ];
    }
    assert.deepEqual([P.x.bit_size, P.y.bit_size, P.y.bit_offset], [3, 1, 3]);
  });

  it("test_byte_swapped_field_diagnostics", function (t) {
    if (endianness() !== "LE") {
      t.skip("little-endian host");
      return;
    }
    const cases = [
      [
        [
          ["p", c.c_void_p],
          ["b", c.c_int, 99],
        ],
        /^This type does not support other endian: <class 'ctypes\.c_void_p'>$/,
      ],
      [
        [
          [5, c.c_int],
          ["p", c.POINTER(c.c_int)],
        ],
        /^This type does not support other endian: <class 'ctypes\.LP_c_\w+'>$/,
      ],
      [[["w", c.ARRAY(c.c_wchar, 2)]], /^This type does not support other endian: <class 'ctypes\.c_wchar'>$/],
      [[["f", c.c_float, 3]], /^bit fields not allowed for type c_float_be$/],
    ];
    for (const [fields, message] of cases) {
      class B extends c.BigEndianStructure {
        static _fields_ = fields;
      }
      assert.throws(() => c.sizeof(B), { name: "TypeError", message });
    }
  });

  it("test_byte_swapped_field_types", function (t) {
    if (endianness() !== "LE") {
      t.skip("little-endian host");
      return;
    }
    class B extends c.BigEndianStructure {
      static _fields_ = [
        ["f", c.c_bool],
        ["a", c.ARRAY(c.c_int16, 2)],
      ];
    }
    assert.strictEqual(B.f.type, c.c_bool.__ctype_be__);
    assert.strictEqual(B.a.type._type_, c.c_int16.__ctype_be__);
    const b = new B();
    b.f = 5;
    assert.equal(b.f, 5);
    assert.equal(c.string_at(c.addressof(b), 1), "\x05");
  });

  it("test_byte_swapped_array_fields_take_swapped_arrays", function (t) {
    if (endianness() !== "LE") {
      t.skip("little-endian host");
      return;
    }
    class B extends c.BigEndianStructure {
      static _fields_ = [
        ["x", c.ARRAY(c.c_bool, 3)],
        ["y", c.ARRAY(c.c_int, 2)],
        ["z", c.ARRAY(c.ARRAY(c.c_uint8, 3), 2)],
      ];
    }
    const b = new B();
    b.x = c.ARRAY(c.c_bool.__ctype_be__, 3)(false, true);
    b.y = c.ARRAY(c.c_int.__ctype_be__, 2)(1, 2);
    b.z[1] = c.ARRAY(c.c_uint8, 3)(7, 8, 9);
    assert.deepEqual(
      [[...b.x], [...b.y], [...b.z[1]]],
      [
        [0, 1, 0],
        [1, 2],
        [7, 8, 9],
      ],
    );
    assert.throws(
      () => {
        b.y = c.ARRAY(c.c_int, 2)(1, 2);
      },
      { name: "TypeError", message: /^incompatible types, c_\w+_Array_2 instance instead of c_\w+_be_Array_2 instance$/ },
    );
  });

  it("test_bit_field_of_swapped_type_keeps_its_byte_order", function (t) {
    if (endianness() !== "LE") {
      t.skip("little-endian host");
      return;
    }
    class S extends c.Structure {
      static _fields_ = [["z", c.c_int.__ctype_be__, 4]];
    }
    const s = new S();
    s.z = 5;
    assert.equal(s.z, 5);
    assert.equal(c.string_at(c.addressof(s), 4), "\x00\x00\x00\x05");
  });
});
