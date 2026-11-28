import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as c from "node-ctypes";

class P extends c.Structure {
  static _fields_ = [
    ["x", c.c_int32],
    ["y", c.c_int32],
  ];
}

class Q extends c.Structure {
  static _fields_ = [
    ["a", c.c_int64],
    ["b", c.c_int64],
  ];
}

class Point extends c.Structure {
  static _fields_ = [
    ["x", c.c_int32],
    ["y", c.c_int32],
  ];
}

describe("TestStructFieldAssignment", function () {
  it("test_rejects_bytes_arrays_integers_and_none", function () {
    class R extends c.Structure {
      static _fields_ = [["p", P]];
    }
    const r = new R();
    r.p = new P(7, 9);
    for (const value of [Buffer.from([1, 2]), Buffer.from([1, 0, 0, 0, 2, 0, 0, 0]), c.ARRAY(c.c_int32, 2)(1, 2), 5, null]) {
      assert.throws(() => {
        r.p = value;
      }, TypeError);
    }
    assert.deepEqual([r.p.x, r.p.y], [7, 9]);
  });

  it("test_tuple_assignment_is_atomic", function () {
    class R extends c.Structure {
      static _fields_ = [["q", Q]];
    }
    const r = new R();
    r.q = [1, 2];
    // CPython wraps the element error in RuntimeError; Node throws it directly.
    assert.throws(() => {
      r.q = [5, "x"];
    }, TypeError);
    assert.deepEqual([r.q.a, r.q.b], [1n, 2n]);
    assert.throws(() => {
      r.q = [1, 2, 3];
    }, TypeError);
  });
});

describe("TestArrayFieldAssignment", function () {
  it("test_rejects_other_types", function () {
    class R extends c.Structure {
      static _fields_ = [["a", c.ARRAY(c.c_int32, 3)]];
    }
    const r = new R();
    r.a = c.ARRAY(c.c_int32, 3)(7, 8, 9);
    for (const value of [new P(1, 2), Buffer.from([1, 0, 0, 0]), c.ARRAY(c.c_int16, 3)(1, 2, 3), c.ARRAY(c.c_int32, 2)(1, 2), 5, new c.c_double(1.5)]) {
      assert.throws(() => {
        r.a = value;
      }, TypeError);
    }
    assert.deepEqual([...r.a], [7, 8, 9]);
  });

  it("test_tuple_assignment_zero_fills_and_is_atomic", function () {
    class R extends c.Structure {
      static _fields_ = [
        ["a", c.ARRAY(c.c_int32, 3)],
        ["d", c.ARRAY(c.c_double, 2)],
      ];
    }
    const r = new R();
    r.a = [5];
    assert.deepEqual([...r.a], [5, 0, 0]);
    r.d = [3.0, 4.0];
    assert.throws(() => {
      r.d = [5.0, "x"];
    }, TypeError);
    assert.deepEqual([...r.d], [3.0, 4.0]);
    // CPython: RuntimeError wrapping IndexError.
    assert.throws(() => {
      r.a = [1, 2, 3, 4];
    }, RangeError);
    assert.deepEqual([...r.a], [5, 0, 0]);
  });

  it("test_char_array_takes_only_bytes", function () {
    class R extends c.Structure {
      static _fields_ = [["c", c.ARRAY(c.c_char, 4)]];
    }
    const r = new R();
    r.c = Buffer.from("ab");
    assert.equal(r.c, "ab");
    for (const value of [c.create_string_buffer(Buffer.from("ab"), 4), c.ARRAY(c.c_char, 4)("a", "b")]) {
      assert.throws(() => {
        r.c = value;
      }, TypeError);
    }
    assert.equal(r.c, "ab");
  });

  // Python bytes is a Uint8Array; bytearray, memoryview and array.array map to
  // Uint8ClampedArray, DataView and Int16Array.
  it("test_char_array_rejects_other_buffers_and_raw_takes_bytes_like", function () {
    class R extends c.Structure {
      static _fields_ = [["c", c.ARRAY(c.c_char, 4)]];
    }
    const r = new R();
    r.c = new Uint8Array([1, 2]);
    assert.equal(r.c, "\x01\x02");
    const a = new (c.ARRAY(c.c_char, 4))();
    a.value = new Uint8Array([3, 4]);
    assert.deepEqual(a.raw, Buffer.from([3, 4, 0, 0]));
    const ab = Buffer.from("ab");
    for (const value of [new Uint8ClampedArray(ab), new DataView(ab.buffer, ab.byteOffset, 2), new Int16Array([1, 2]), [1, 2], 12, null]) {
      assert.throws(() => {
        r.c = value;
      }, TypeError);
      assert.throws(() => {
        a.value = value;
      }, TypeError);
    }
    assert.equal(r.c, "\x01\x02");
    assert.deepEqual(a.raw, Buffer.from([3, 4, 0, 0]));
    a.raw = new Int16Array([0x0605, 0x0807]);
    assert.deepEqual(a.raw, Buffer.from([5, 6, 7, 8]));
    a.raw = new Uint8ClampedArray(Buffer.from("xy"));
    assert.deepEqual(a.raw, Buffer.from("xy\x07\x08", "latin1"));
    for (const value of [[1, 2], 12, null]) {
      assert.throws(() => {
        a.raw = value;
      }, TypeError);
    }
    assert.deepEqual(a.raw, Buffer.from("xy\x07\x08", "latin1"));
    const w = new (c.ARRAY(c.c_wchar, 4))();
    for (const value of [Buffer.from("ab"), 12, null, [1]]) {
      assert.throws(() => {
        w.value = value;
      }, TypeError);
    }
    assert.equal(w.value, "");
  });

  it("test_wchar_array_takes_only_str", function () {
    class R extends c.Structure {
      static _fields_ = [["w", c.ARRAY(c.c_wchar, 4)]];
    }
    const r = new R();
    r.w = "ab";
    assert.equal(r.w, "ab");
    for (const value of [Buffer.from("ab"), c.create_unicode_buffer("ab", 4), c.create_string_buffer(Buffer.from("ab"))]) {
      assert.throws(() => {
        r.w = value;
      }, TypeError);
    }
    assert.equal(r.w, "ab");
  });
});

describe("TestArrayElementAssignment", function () {
  it("test_nested_array_element_takes_tuple_or_same_array_type", function () {
    const m = c.ARRAY(c.ARRAY(c.c_int32, 3), 2)();
    for (const value of [42, new c.c_double(1.5), c.ARRAY(c.c_double, 2)(1.0, 2.0), Buffer.from([1, 0, 0, 0]), new P(1, 2)]) {
      assert.throws(() => {
        m[0] = value;
      }, TypeError);
    }
    m[0] = [1, 2];
    assert.deepEqual([...m[0]], [1, 2, 0]);
    const cm = c.ARRAY(c.ARRAY(c.c_char, 4), 2)();
    assert.throws(() => {
      cm[0] = Buffer.from("ab");
    }, TypeError);
    cm[0] = c.ARRAY(c.c_char, 4)("a", "b");
    assert.equal(cm[0].value, "ab");
  });

  it("test_struct_element_tuple_assignment_is_atomic", function () {
    const qa = c.ARRAY(Q, 2)();
    qa[0] = [1, 2];
    assert.throws(() => {
      qa[0] = [5, "x"];
    }, TypeError);
    assert.deepEqual([qa[0].a, qa[0].b], [1n, 2n]);
    assert.throws(() => {
      qa[1] = Buffer.alloc(16);
    }, TypeError);
  });

  it("test_struct_element_rejects_other_structure_type", function () {
    class Other extends c.Structure {
      static _fields_ = [
        ["x", c.c_int32],
        ["y", c.c_int32],
      ];
    }
    const ps = c.ARRAY(P, 2)([1, 2], [3, 4]);
    assert.deepEqual([ps[0].x, ps[0].y, ps[1].x, ps[1].y], [1, 2, 3, 4]);
    assert.throws(() => {
      ps[0] = new Other(5, 6);
    }, TypeError);
    assert.deepEqual([ps[0].x, ps[0].y], [1, 2]);
  });
});

describe("TestPointerFieldAssignment", function () {
  it("test_rejects_integers_and_bytes", function () {
    class S extends c.Structure {
      static _fields_ = [["p", c.POINTER(c.c_int64)]];
    }
    const s = new S();
    for (const value of [5, 2n ** 70n, Buffer.alloc(16, 0x78)]) {
      assert.throws(() => {
        s.p = value;
      }, TypeError);
    }
    const pa = c.ARRAY(c.POINTER(c.c_int32), 1)();
    assert.throws(() => {
      pa[0] = 5;
    }, TypeError);
    const pp = c.pointer(c.pointer(new c.c_int32(1)));
    assert.throws(() => {
      pp[0] = 5;
    }, TypeError);
  });

  it("test_accepts_compatible_arrays", function () {
    class S extends c.Structure {
      static _fields_ = [
        ["p", c.POINTER(c.c_int64)],
        ["c", c.POINTER(c.c_char)],
      ];
    }
    const s = new S();
    s.p = c.ARRAY(c.c_int64, 2)(7n, 8n);
    assert.equal(s.p[1], 8n);
    s.c = c.create_string_buffer(Buffer.from("hi"));
    assert.equal(s.c[0], "h");
    assert.equal(new S({ p: c.ARRAY(c.c_int64, 2)(7n, 9n) }).p[1], 9n);
    const pa = c.ARRAY(c.POINTER(c.c_int32), 1)();
    pa[0] = c.ARRAY(c.c_int32, 2)(7, 8);
    assert.equal(pa[0][1], 8);
    const pp = c.pointer(c.pointer(new c.c_int32(1)));
    pp[0] = c.ARRAY(c.c_int32, 2)(7, 8);
    assert.equal(pp[0][1], 8);
  });

  it("test_rejects_incompatible_pointers_and_arrays", function () {
    class S extends c.Structure {
      static _fields_ = [["p", c.POINTER(c.c_int64)]];
    }
    const s = new S();
    for (const value of [c.pointer(new c.c_int8(1)), c.ARRAY(c.c_int32, 2)(7, 8), c.create_string_buffer(Buffer.from("hi")), new c.c_int64(3n)]) {
      assert.throws(() => {
        s.p = value;
      }, TypeError);
    }
    s.p = c.pointer(new c.c_int64(9n));
    assert.equal(s.p[0], 9n);
  });

  it("test_function_pointer_field_accepts_only_callbacks", function () {
    const F = c.CFUNCTYPE(c.c_int32);
    class S extends c.Structure {
      static _fields_ = [["f", F]];
    }
    const s = new S();
    for (const value of [c.pointer(new c.c_int8(1)), 5, null]) {
      assert.throws(() => {
        s.f = value;
      }, TypeError);
    }
    const callback = F(() => 42);
    s.f = callback;
    assert.equal(s.f(), 42);
  });
});

describe("TestPositionalInitialization", function () {
  it("test_bytes_initialize_char_array_first_field", function () {
    class S extends c.Structure {
      static _fields_ = [["data", c.ARRAY(c.c_char, 4)]];
    }
    const source = Buffer.from("abcd");
    const s = new S(source);
    s.data = Buffer.from("zz");
    assert.equal(s.data, "zz");
    assert.equal(source.toString(), "abcd");

    class T extends c.Structure {
      static _fields_ = [
        ["data", c.ARRAY(c.c_char, 8)],
        ["n", c.c_int32],
      ];
    }
    const t = new T(Buffer.from("hi"));
    assert.deepEqual([t.data, t.n], ["hi", 0]);
  });

  it("test_array_initializes_array_first_field", function () {
    class S extends c.Structure {
      static _fields_ = [
        ["a", c.ARRAY(c.c_int32, 3)],
        ["n", c.c_int32],
      ];
    }
    const s = new S(c.ARRAY(c.c_int32, 3)(1, 2, 3));
    assert.deepEqual([[...s.a], s.n], [[1, 2, 3], 0]);
  });

  it("test_bytes_rejected_for_structure_first_field", function () {
    class S extends c.Structure {
      static _fields_ = [["p", P]];
    }
    assert.throws(() => new S(Buffer.from([1, 0, 0, 0, 2, 0, 0, 0])), TypeError);
  });
});

describe("TestFieldAssignment", function () {
  it("test_rejected_value_type_names", function () {
    class Record extends c.Structure {
      static _fields_ = [
        ["point", Point],
        ["pointer", c.POINTER(c.c_double)],
      ];
    }
    const points = c.ARRAY(Point, 2);
    for (const [value, name] of [
      [null, "NoneType"],
      [5, "int"],
      ["x", "str"],
      [Buffer.from("abcdefgh"), "bytes"],
      [true, "bool"],
      [1.5, "float"],
      [() => 1, "function"],
    ]) {
      const message = `expected Point instance, got ${name}`;
      assert.throws(
        () => {
          new Record().point = value;
        },
        { name: "TypeError", message },
      );
      assert.throws(
        () => {
          points()[0] = value;
        },
        { name: "TypeError", message },
      );
    }
    for (const [value, name] of [
      [5, "int"],
      ["x", "str"],
      [Buffer.from("ab"), "bytes"],
      [true, "bool"],
      [1.5, "float"],
      [{}, "dict"],
      [[1], "list"],
      [() => 1, "function"],
    ]) {
      assert.throws(
        () => {
          new Record().pointer = value;
        },
        { name: "TypeError", message: `expected LP_c_double instance, got ${name}` },
      );
    }
  });

  it("test_function_pointer_field_requires_same_prototype", function () {
    const P = c.CFUNCTYPE(c.c_int, c.c_int);
    const Q = c.CFUNCTYPE(c.c_int, c.c_double);
    class S extends c.Structure {
      static _fields_ = [["cb", P]];
    }
    const s = new S();
    const other = Q(() => 0);
    for (const [value, message] of [
      [null, "expected CFunctionType instance, got NoneType"],
      [5, "expected CFunctionType instance, got int"],
      [other, "incompatible types, CFunctionType instance instead of CFunctionType instance"],
    ]) {
      assert.throws(
        () => {
          s.cb = value;
        },
        { name: "TypeError", message },
      );
    }
    assert.throws(
      () => {
        s.cb = c.pointer(new c.c_int32(1));
      },
      { name: "TypeError", message: /^incompatible types, LP_c_\w+ instance instead of CFunctionType instance$/ },
    );
    const own = P((x) => x + 1);
    s.cb = own;
    assert.equal(s.cb(4), 5);
  });

  it("test_scalar_field_requires_matching_ctypes_instance", function () {
    class MyInt extends c.c_int32 {}
    class S extends c.Structure {
      static _fields_ = [
        ["i", c.c_int32],
        ["b", c.c_bool],
        ["vp", c.c_void_p],
      ];
    }
    const s = new S();
    s.i = new MyInt(9);
    assert.equal(s.i, 9);
    for (const [name, value] of [
      ["i", new c.c_int32.__ctype_be__(2)],
      ["i", new c.c_uint32(3)],
      ["b", c.pointer(new c.c_int32(1))],
      ["b", new S()],
      ["vp", new c.c_char_p("x")],
      ["vp", new (c.ARRAY(c.c_int32, 2))()],
    ]) {
      assert.throws(
        () => {
          s[name] = value;
        },
        { name: "TypeError", message: /incompatible types/ },
      );
    }
    const array = new (c.ARRAY(c.c_int32, 2))();
    assert.throws(
      () => {
        array[0] = new c.c_int32.__ctype_be__(2);
      },
      { name: "TypeError", message: /incompatible types/ },
    );
  });

  it("test_pointer_field_value_shares_owner_memory", function () {
    class S extends c.Structure {
      static _fields_ = [["p", c.POINTER(c.c_int32)]];
    }
    const a = new c.c_int32(9);
    const b = new c.c_int32(11);
    const s = new S();
    s.p = c.pointer(a);
    const field = s.p;
    s.p = c.pointer(b);
    assert.equal(field.contents.value, 11);
    const pa = new (c.ARRAY(c.POINTER(c.c_int32), 2))(c.pointer(a), c.pointer(b));
    const element = pa[0];
    pa[0] = c.pointer(b);
    assert.equal(element.contents.value, 11);
  });

  it("test_pointer_item_assignment_requires_structure_instance", function () {
    const p = c.pointer(new Point());
    assert.throws(() => {
      p[0] = Buffer.alloc(8);
    }, TypeError);
    assert.throws(
      () => {
        p[0] = new c.c_int32(1);
      },
      { name: "TypeError", message: /incompatible types/ },
    );
    p[0] = new Point(1, 2);
    assert.deepEqual([p[0].x, p[0].y], [1, 2]);
  });

  it("test_too_long_array_initializer", function () {
    const doubles = c.ARRAY(c.c_double, 3);
    class Record extends c.Structure {
      static _fields_ = [["values", doubles]];
    }
    // CPython: IndexError, wrapped in RuntimeError "(c_double_Array_3) IndexError: ..." by a field initializer.
    const tooLong = { name: "RangeError", message: "invalid index" };
    assert.throws(() => doubles(1, 2, 3, 4), tooLong);
    for (const build of [
      () => new Record([1, 2, 3, 4]),
      () => new Record({ values: [1, 2, 3, 4] }),
      () => {
        new Record().values = [1, 2, 3, 4];
      },
      () => c.ARRAY(doubles, 2)([1, 2, 3, 4]),
    ]) {
      assert.throws(build, tooLong);
    }
  });

  it("test_char_array_field_stops_at_nul", function () {
    class T extends c.Structure {
      static _fields_ = [["c", c.ARRAY(c.c_char, 3)]];
    }
    const t = T.from_buffer_copy(Buffer.from("xyz"));
    t.c = Buffer.from("a\0bc", "latin1");
    assert.equal(c.string_at(c.addressof(t), 3), "a\0z");
    assert.throws(
      () => {
        t.c = Buffer.from("abcd");
      },
      { name: "RangeError", message: /^bytes too long \(4, maximum length 3\)$/ },
    );
  });

  it("test_bit_field_value_errors", function () {
    class P extends c.Structure {
      static _fields_ = [["x", c.c_int, 3]];
    }
    const p = new P();
    for (const [value, name] of [
      ["1", "str"],
      [null, "NoneType"],
      [{}, "dict"],
    ]) {
      assert.throws(
        () => {
          p.x = value;
        },
        { name: "TypeError", message: new RegExp(`^'${name}' object cannot be interpreted as an integer$`) },
      );
    }
  });

  it("test_char_field_accepts_integer", function () {
    class P extends c.Structure {
      static _fields_ = [["x", c.c_char]];
    }
    const p = new P();
    p.x = 66n;
    assert.equal(p.x, "B");
  });
});
