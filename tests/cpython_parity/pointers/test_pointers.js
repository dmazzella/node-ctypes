import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import {
  POINTER,
  pointer,
  c_int16,
  c_int32,
  c_uint32,
  c_double,
  c_float,
  c_char,
  c_char_p,
  c_void_p,
  c_size_t,
  c_wchar,
  Structure,
  Union,
  cast,
  sizeof,
  alignment,
  addressof,
  byref,
  ARRAY,
  CDLL,
  CFUNCTYPE,
  create_string_buffer,
  create_unicode_buffer,
  string_at,
} from "node-ctypes";
import { LIBC } from "../_support.js";

class Pair extends Structure {
  static _fields_ = [
    ["a", c_int32],
    ["b", c_int32],
  ];
}

describe("TestPOINTERTypeCreation", function () {
  it("test_pointer_creates_pointer_type_factory", function () {
    const IntPtr = POINTER(c_int32);
    assert.notEqual(IntPtr, null);
    assert.equal(IntPtr._type_, c_int32);
  });
  it("test_pointer_type_repr", function () {
    assert.match(String(POINTER(c_int32)), /POINTER/);
  });
  it("test_pointer_type_name", function () {
    assert.equal(POINTER(Pair).name, "LP_Pair");
    assert.equal(POINTER(POINTER(Pair)).name, "LP_LP_Pair");
  });
  it("test_pointer_requires_a_type_argument", function () {
    assert.throws(() => POINTER(), TypeError);
    assert.equal(POINTER(null), c_void_p);
  });
});

describe("TestPOINTERInstanceCreation", function () {
  it("test_create_null_pointer", function () {
    const IntPtr = POINTER(c_int32);
    const p = IntPtr();
    assert.equal(p.isNull, true);
  });
  it("test_create_pointer_from_value", function () {
    const x = new c_int32(42);
    const p = pointer(x);
    assert.equal(p.isNull, false);
    assert.equal(p.contents.value, 42);
  });
  it("test_pointer_type_call_wraps_instance", function () {
    const LP = POINTER(c_int32);
    assert.equal(LP().isNull, true);
    const x = new c_int32(4);
    const p = LP(x);
    assert.equal(p.contents.value, 4);
    assert.equal(addressof(p.contents), addressof(x));
    assert.ok(p instanceof LP);
    assert.ok(pointer(x) instanceof LP);
    assert.ok(!(pointer(new c_double(1)) instanceof LP));
  });
  it("test_pointer_type_accepts_any_ctypes_instance", function () {
    const LP = POINTER(c_int32);
    const small = new c_int16(3);
    assert.equal(cast(LP(small), c_void_p).value, addressof(small));
    const wide = new c_double(1);
    assert.equal(cast(LP(wide), c_void_p).value, addressof(wide));
  });
  it("test_pointer_type_rejects_non_ctypes_values", function () {
    const LP = POINTER(Pair);
    for (const [value, name] of [
      [null, "NoneType"],
      [5, "int"],
      ["text", "str"],
      [Buffer.from("ab"), "bytes"],
      [[1], "list"],
    ]) {
      assert.throws(() => LP(value), { name: "TypeError", message: `expected Pair instead of ${name}` });
    }
  });
  it("test_pointer_type_from_array_instance", function () {
    const arr = ARRAY(c_int32, 3)(5, 6, 7);
    const pa = POINTER(c_int32)(arr);
    assert.equal(pa[1], 6);
    assert.equal(POINTER(POINTER(c_int32))(pa).contents[2], 7);
  });
  it("test_pointer_type_from_pointer_points_to_its_slot", function () {
    const LP = POINTER(c_int32);
    const x = new c_int32(7);
    const q = pointer(x);
    const r = LP(q);
    assert.equal(addressof(r.contents), addressof(q));
    assert.equal(POINTER(LP)(q).contents.contents.value, 7);
  });
});

describe("TestPOINTERContentsProperty", function () {
  it("test_contents_reads_value", function () {
    const x = new c_int32(42);
    const p = pointer(x);
    assert.equal(p.contents.value, 42);
  });
  it("test_contents_writes_value", function () {
    const x = new c_int32(42);
    const p = pointer(x);
    p.contents = new c_int32(100);
    assert.equal(p.contents.value, 100);
  });
  it("test_contents_assignment_retargets", function () {
    const original = new c_int32(42);
    const replacement = new c_int32(100);
    const p = pointer(original);
    p.contents = replacement;
    assert.equal(original.value, 42);
    assert.equal(addressof(p.contents), addressof(replacement));
  });
  it("test_aggregate_views_do_not_reinitialize_the_pointee", function () {
    for (const Base of [Structure, Union]) {
      let calls = 0;
      class Item extends Base {
        static _fields_ = [["value", c_int32]];
        constructor(...args) {
          super(...args);
          calls++;
          this.value = -1;
        }
      }
      const original = new Item();
      const replacement = new Item();
      for (const p of [pointer(original), cast(addressof(original), POINTER(Item))]) {
        original.value = 17;
        const view = p.contents;
        const indexed = p[0];
        assert.ok(view instanceof Item && indexed instanceof Item);
        assert.notEqual(view, indexed);
        assert.equal(view.value, 17);
        p.contents = replacement;
        indexed.value = 23;
        assert.equal(view.value, 23);
        assert.equal(original.value, 23);
        assert.equal(p.contents.value, -1);
      }
      assert.equal(calls, 2);
    }
  });
  it("test_null_pointer_contents_and_index_raise", function () {
    const p = POINTER(c_int32)();
    assert.equal(p.isNull, true);
    // Python ValueError is RangeError in node-ctypes.
    assert.throws(() => p.contents, { name: "RangeError", message: "NULL pointer access" });
    assert.throws(() => p[0], { name: "RangeError", message: "NULL pointer access" });
  });
  it("test_nested_contents_assignment_updates_inner_pointer", function () {
    const a = new c_int32(10);
    const b = new c_int32(20);
    const p = pointer(a);
    const pp = pointer(p);
    assert.equal(pp.contents.contents.value, 10);
    pp.contents.contents = b;
    assert.equal(p.contents.value, 20);
    assert.equal(pp.contents.contents.value, 20);
  });
  it("test_pointer_to_pointer_contents_rejects_non_instances", function () {
    const x = new c_int32(7);
    const q = pointer(x);
    const pp = pointer(q);
    for (const value of [null, 0x1234]) {
      assert.throws(() => {
        pp.contents = value;
      }, TypeError);
    }
    assert.equal(addressof(q.contents), addressof(x));
    assert.equal(addressof(pp.contents), addressof(q));
  });
  it("test_pointer_to_pointer_contents_accepts_other_pointer_types", function () {
    const q = pointer(new c_int32(7));
    const pp = pointer(q);
    const d = pointer(new c_double(1));
    pp.contents = d;
    assert.equal(addressof(pp.contents), addressof(d));
    assert.equal(q.contents.value, 7);
  });
  it("test_null_pointer_contents_accepts_pointer_instance", function () {
    const x = new c_int32(7);
    const p = pointer(x);
    const r = POINTER(c_int32)();
    r.contents = p;
    assert.equal(addressof(r.contents), addressof(p));
  });
  it("test_contents_accepts_smaller_instance", function () {
    const small = new c_int32(5);
    const q = POINTER(c_double)();
    q.contents = small;
    assert.equal(cast(q, c_void_p).value, addressof(small));
  });
});

describe("TestPOINTERIndexing", function () {
  it("test_index_0_reads_value", function () {
    const x = new c_int32(42);
    assert.equal(pointer(x)[0], 42);
  });
  it("test_index_array", function () {
    const arr = ARRAY(c_int32, 3)(10, 20, 30);
    const p = cast(arr, POINTER(c_int32));
    assert.deepEqual([p[0], p[1], p[2]], [10, 20, 30]);
  });
  it("test_index_write", function () {
    const arr = ARRAY(c_int32, 3)(0, 0, 0);
    const p = cast(arr, POINTER(c_int32));
    p[0] = 100;
    p[1] = 200;
    p[2] = 300;
    assert.deepEqual([...arr], [100, 200, 300]);
  });
  it("test_negative_index", function () {
    const arr = ARRAY(c_int32, 4)(10, 20, 30, 40);
    const mid = cast(addressof(arr) + BigInt(sizeof(c_int32) * 2), POINTER(c_int32));
    assert.equal(mid[-2], 10);
    assert.equal(mid[-1], 20);
    assert.equal(mid[0], 30);
    mid[-1] = 25;
    assert.equal(arr[1], 25);
  });
  it("test_index_store_requires_compatible_instance", function () {
    const arr = ARRAY(c_int32, 3)(1, 2, 3);
    const p = cast(arr, POINTER(c_int32));
    p[1] = new c_int32(99);
    assert.equal(arr[1], 99);
    assert.throws(
      () => {
        p[1] = new c_double(1.5);
      },
      { name: "TypeError", message: /^incompatible types, c_double instance instead of c_/ },
    );
    assert.equal(arr[1], 99);
  });
  it("test_index_store_of_pointer_instance_aliases_target", function () {
    const buf = create_string_buffer("abc", 8);
    const cp = cast(buf, c_char_p);
    const p = pointer(new c_char_p("zzz"));
    p[0] = cp;
    buf[0] = 0x58;
    assert.equal(p[0], "Xbc");
    assert.equal(cast(p, POINTER(c_void_p))[0], addressof(buf));
  });
  it("test_index_store_of_void_pointer_keeps_source_alive", function () {
    const p = pointer(new c_void_p(0));
    const assign = () => {
      const b = create_string_buffer("keep-me-alive", 40);
      p[0] = cast(b, c_void_p);
    };
    assign();
    const filler = Array.from({ length: 200 }, () => create_string_buffer("overwrite-overwrite", 40));
    assert.equal(string_at(p[0]), "keep-me-alive");
    assert.equal(filler.length, 200);
  });
  it("test_pointer_to_array_index_store_copies_compatible_arrays", function () {
    const A = ARRAY(c_int32, 3);
    const a = A(1, 2, 3);
    const pa = pointer(a);
    pa[0] = A(7, 8, 9);
    assert.deepEqual([...a], [7, 8, 9]);
    pa[0] = [4, 5, 6];
    assert.deepEqual([...a], [4, 5, 6]);
    assert.throws(() => {
      pa[0] = 5;
    }, TypeError);
    assert.throws(() => {
      pa[0] = ARRAY(c_int32, 2)(1, 2);
    }, TypeError);
    assert.throws(() => {
      pa.contents = [1, 2, 3];
    }, TypeError);
    assert.deepEqual([...a], [4, 5, 6]);
  });
});

describe("TestPointerFunction", function () {
  it("test_pointer_to_aggregate_instance_class", function () {
    class Empty extends Structure {}
    class WithConstructor extends Structure {
      static _fields_ = [["constructor", c_int32]];
    }
    const pe = pointer(new Empty());
    assert.ok(pe instanceof POINTER(Empty));
    assert.ok(pe.contents instanceof Empty);
    const pc = pointer(new WithConstructor(7));
    assert.ok(pc instanceof POINTER(WithConstructor));
    assert.equal(pc.contents.constructor, 7);
  });

  it("test_pointer_subclass_accessors", function () {
    class IntPointer extends POINTER(c_int32) {
      static _type_ = c_int32;
      get first() {
        return this[0];
      }
    }
    assert.equal(new IntPointer(new c_int32(99)).first, 99);
  });

  it("test_pointer_creates_pointer_to_instance", function () {
    const x = new c_int32(42);
    const p = pointer(x);
    assert.notEqual(p, null);
    assert.equal(p.isNull, false);
    assert.equal(p[0], 42);
  });
  it("test_pointer_modifying_changes_original", function () {
    const x = new c_int32(42);
    pointer(x)[0] = 100;
    assert.equal(x.value, 100);
  });
  it("test_pointer_to_structure", function () {
    class Point extends Structure {
      static _fields_ = [
        ["x", c_int32],
        ["y", c_int32],
      ];
    }
    const pt = new Point(10, 20);
    const p = pointer(pt);
    assert.notEqual(p, null);
    assert.equal(p.isNull, false);
    assert.deepEqual([p.contents.x, p.contents.y], [10, 20]);
  });
  it("test_pointer_to_string_buffers", function () {
    const psb = pointer(create_string_buffer("hi"));
    assert.equal(sizeof(psb.contents), 3);
    assert.equal(psb.contents.value, "hi");
    const pwb = pointer(create_unicode_buffer("hi"));
    assert.equal(sizeof(pwb.contents), 3 * sizeof(c_wchar));
    assert.equal(pwb.contents.value, "hi");
  });
});

describe("TestPOINTERDifferentTypes", function () {
  it("test_pointer_to_double", function () {
    const x = new c_double(3.14159);
    assert.ok(Math.abs(pointer(x)[0] - 3.14159) < 0.000005);
  });
  it("test_pointer_to_char", function () {
    const arr = ARRAY(c_char, 3)("A", "B", "C");
    const p = cast(arr, POINTER(c_char));
    assert.deepEqual([p[0], p[1], p[2]], ["A", "B", "C"]);
  });
});

describe("TestPOINTERAddressOf", function () {
  it("test_addressof_returns_address", function () {
    const x = new c_int32(42);
    const addr = addressof(x);
    assert.equal(typeof addr, "bigint");
    assert.ok(addr > 0n);
  });
  it("test_pointer_and_addressof", function () {
    const x = new c_int32(42);
    const p = pointer(x);
    assert.equal(addressof(x), addressof(p.contents));
  });
});

describe("TestPOINTERInFunctionDefinitions", function () {
  let libc;
  before(() => {
    libc = new CDLL(LIBC);
  });
  it("test_pointer_as_argument_type", function () {
    const IntPtr = POINTER(c_int32);
    const memset = libc.memset;
    memset.argtypes = [IntPtr, c_int32, c_size_t];
    memset.restype = c_void_p;
    const buf = ARRAY(c_char, 10)();
    memset(cast(buf, IntPtr), 0x42, 10);
    assert.equal(buf[0], "B");
    assert.equal(buf[9], "B");
  });
  it("test_pointer_as_return_type", function () {
    const memchr = libc.memchr;
    memchr.argtypes = [c_void_p, c_int32, c_size_t];
    memchr.restype = POINTER(c_char);
    const buf = Buffer.from("Hello World");
    const result = memchr(buf, "W".charCodeAt(0), buf.length);
    assert.notEqual(result, null);
    assert.equal(result[0], "W");
  });
  it("test_incomplete_pointer_as_argument_type", function () {
    const LPNode = POINTER("IncompleteArgNode");
    const memset = libc.memset;
    memset.argtypes = [LPNode, c_int32, c_size_t];
    memset.restype = c_void_p;
    class IncompleteArgNode extends Structure {
      static _fields_ = [
        ["value", c_int32],
        ["next", LPNode],
      ];
    }
    // Completed after argtypes were set: the call uses the completed type.
    LPNode.set_type(IncompleteArgNode);
    const node = new IncompleteArgNode();
    assert.equal(memset(pointer(node), 1, 4), BigInt(addressof(node)));
    assert.equal(node.value, 0x01010101);
    memset(byref(node), 2, 4);
    assert.equal(node.value, 0x02020202);
  });
});

describe("TestCastWithPOINTER", function () {
  it("test_cast_array_to_pointer", function () {
    const arr = ARRAY(c_int32, 3)(100, 200, 300);
    const p = cast(arr, POINTER(c_int32));
    assert.deepEqual([p[0], p[1], p[2]], [100, 200, 300]);
  });
  it("test_cast_c_void_p_to_pointer", function () {
    const val = new c_int32(12345);
    const addr = addressof(val);
    const voidP = new c_void_p(addr);
    assert.equal(cast(voidP, POINTER(c_int32))[0], 12345);
  });
  it("test_cast_preserves_type", function () {
    const val = new c_double(3.14);
    assert.ok(Math.abs(cast(pointer(val), POINTER(c_double))[0] - 3.14) < 0.005);
  });
  it("test_cast_pointer_to_different_type", function () {
    const val = new c_float(1);
    assert.equal(cast(pointer(val), POINTER(c_uint32))[0], 0x3f800000);
  });
  it("test_cast_write_through", function () {
    const arr = ARRAY(c_int32, 2)(0, 0);
    const p = cast(arr, POINTER(c_int32));
    p[0] = 111;
    p[1] = 222;
    assert.deepEqual([...arr], [111, 222]);
  });
  it("test_cast_requires_pointer_target_type", function () {
    class Plain extends Structure {
      static _fields_ = [["x", c_int32]];
    }
    assert.throws(() => cast(0x1234, c_int32), { name: "TypeError", message: /^cast\(\) argument 2 must be a pointer type, not c_/ });
    assert.throws(() => cast(0x1234, Plain), { name: "TypeError", message: /^cast\(\) argument 2 must be a pointer type, not Plain$/ });
    for (const source of [0, null]) {
      assert.throws(() => cast(source, c_int32), TypeError);
    }
  });
  it("test_cast_none_gives_null_pointer", function () {
    assert.equal(cast(null, POINTER(c_int32)).isNull, true);
    assert.equal(cast(null, c_void_p).value, null);
  });
});

describe("TestAddressofExtras", function () {
  it("test_struct_addressof", function () {
    class Point extends Structure {
      static _fields_ = [
        ["x", c_int32],
        ["y", c_int32],
      ];
    }
    const pt = new Point(10, 20);
    const addr = addressof(pt);
    assert.equal(typeof addr, "bigint");
    assert.ok(addr > 0n);
  });
  it("test_addressof_roundtrip", function () {
    const x = new c_int32(42);
    const addr = addressof(x);
    assert.equal(cast(new c_void_p(addr), POINTER(c_int32))[0], 42);
  });
});

describe("TestPointerDoubleArrayWalk", function () {
  it("test_double_array_walk", function () {
    const arr = ARRAY(c_double, 3)(1.1, 2.2, 3.3);
    const p = cast(arr, POINTER(c_double));
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(p[i] - [1.1, 2.2, 3.3][i]) < 0.05);
  });
});

describe("TestByref", function () {
  it("test_byref_returns_reference", function () {
    assert.notEqual(byref(new c_int32(42)), null);
  });
  it("test_byref_struct", function () {
    class Point extends Structure {
      static _fields_ = [
        ["x", c_int32],
        ["y", c_int32],
      ];
    }
    assert.notEqual(byref(new Point(10, 20)), null);
  });
});

describe("TestCastBufferToPointer", function () {
  it("test_cast_points_to_buffer_memory", function () {
    const buf = ARRAY(c_int32, 1)(0x12345678);
    assert.equal(cast(buf, POINTER(c_int32)).contents.value, 0x12345678);
  });
});

describe("TestPointerArithmetic", function () {
  it("test_indexing_via_cast", function () {
    const arr = ARRAY(c_int32, 5)(10, 20, 30, 40, 50);
    const p = cast(arr, POINTER(c_int32));
    for (let i = 0; i < 5; i++) assert.equal(p[i], (i + 1) * 10);
  });
  it("test_write_via_indexing", function () {
    const arr = ARRAY(c_int32, 3)(0, 0, 0);
    const p = cast(arr, POINTER(c_int32));
    p[0] = 11;
    p[1] = 22;
    p[2] = 33;
    assert.deepEqual([...arr], [11, 22, 33]);
  });
});

describe("TestSelfRefPointer", function () {
  it("test_pointer_does_not_finalize_incomplete_type", function () {
    class Node extends Structure {}
    const NodePointer = POINTER(Node);
    const p = NodePointer();
    Node._fields_ = [["val", c_int32]];
    const value = new Node(7);
    p.contents = value;
    assert.equal(p.contents.val, 7);
    assert.equal(addressof(p.contents), addressof(value));
  });
  it("test_linked_list_class_body", function () {
    class Node extends Structure {}
    Node._fields_ = [
      ["val", c_int32],
      ["next", POINTER(Node)],
    ];
    assert.equal(sizeof(Node), sizeof(c_void_p) === 8 ? 16 : 8);
  });
  it("test_walk_two_element_chain", function () {
    class Node extends Structure {}
    Node._fields_ = [
      ["val", c_int32],
      ["next", POINTER(Node)],
    ];
    const a = new Node();
    a.val = 1;
    const b = new Node();
    b.val = 2;
    a.next = pointer(b);
    assert.notEqual(a.next, null);
    assert.equal(a.next.contents.val, 2);
  });
});

describe("TestPointerSlotViews", function () {
  it("test_array_element_pointer_tracks_slot_updates", function () {
    const a = new c_int32(5);
    const b = new c_int32(11);
    const pa = ARRAY(POINTER(c_int32), 2)(pointer(a));
    const el = pa[0];
    pa[0] = pointer(b);
    assert.equal(el.contents.value, 11);
  });
  it("test_structure_field_pointer_tracks_slot_updates", function () {
    class Holder extends Structure {
      static _fields_ = [["p", POINTER(c_int32)]];
    }
    const a = new c_int32(5);
    const b = new c_int32(11);
    const s = new Holder(pointer(a));
    const f = s.p;
    s.p = pointer(b);
    assert.equal(f.contents.value, 11);
  });
  it("test_pointer_to_field_pointer_targets_the_slot", function () {
    class Holder extends Structure {
      static _fields_ = [["p", POINTER(c_int32)]];
    }
    const s = new Holder(pointer(new c_int32(5)));
    assert.equal(addressof(pointer(s.p).contents), addressof(s));
  });
});

describe("TestPointerFields", function () {
  it("test_pointer_field_rejects_incompatible_values", function () {
    class S extends Structure {
      static _fields_ = [["p", POINTER(c_int32)]];
    }
    const x = new c_int32(3);
    class A {
      get _as_parameter_() {
        return pointer(x);
      }
    }
    const s = new S();
    assert.throws(() => {
      s.p = pointer(new c_double(1.5));
    }, TypeError);
    assert.throws(
      () => {
        s.p = new A();
      },
      { name: "TypeError", message: /^expected LP_c_\w+ instance, got A$/ },
    );
    assert.throws(
      () => {
        s.p = byref(x);
      },
      { name: "TypeError", message: /^expected LP_c_\w+ instance, got (_ctypes\.)?CArgObject$/ },
    );
    assert.throws(
      () => {
        s.p = true;
      },
      { name: "TypeError", message: /^expected LP_c_\w+ instance, got bool$/ },
    );
    s.p = pointer(x);
    assert.equal(s.p.contents.value, 3);
  });
});

describe("TestFunctionPointerPointers", function () {
  it("test_pointer_to_function_pointer_instance", function () {
    const CB = CFUNCTYPE(c_int32);
    const cb = CB(() => 3);
    try {
      const pf = pointer(cb);
      assert.equal(POINTER(CB).name, "LP_CFunctionType");
      assert.equal(pf[0](), 3);
      assert.equal(pf.contents(), 3);
      const other = CFUNCTYPE(c_int32, c_int32)((x) => x);
      try {
        assert.throws(
          () => {
            pf[0] = other;
          },
          { name: "TypeError", message: /^incompatible types/ },
        );
      } finally {
        other.release();
      }
    } finally {
      cb.release();
    }
  });
  it("test_function_pointer_slot_rejects_data_pointers", function () {
    const CB = CFUNCTYPE(c_int32);
    const slots = ARRAY(CB, 1)();
    const pf = cast(slots, POINTER(CB));
    for (const value of [pointer(new c_int32(1)), 1234, null]) {
      assert.throws(() => {
        pf[0] = value;
      }, TypeError);
    }
    const four = CB(() => 4);
    pf[0] = four;
    assert.equal(pf[0](), 4);
    const five = CB(() => 5);
    pf.contents = five;
    assert.equal(pf[0](), 5);
    assert.equal(slots[0](), 4);
  });
});

describe("TestPointerSizeofAlignment", function () {
  it("test_pointer_sizeof_alignment", function () {
    const p = pointer(new c_int32(5));
    assert.equal(sizeof(p), sizeof(c_void_p));
    assert.equal(alignment(p), alignment(c_void_p));
    assert.equal(sizeof(POINTER(c_int32)), sizeof(c_void_p));
  });
  it("test_function_pointer_sizeof_alignment", function () {
    const F = CFUNCTYPE(c_int32, c_int32);
    for (const f of [F((x) => x), F(1234n)]) {
      assert.equal(sizeof(f), sizeof(c_void_p));
      assert.equal(alignment(f), alignment(c_void_p));
    }
  });
});
