import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ARRAY,
  Array as CTypesArray,
  POINTER,
  Structure,
  Union,
  addressof,
  alignment,
  byref,
  c_char,
  c_double,
  c_float,
  c_int,
  c_int8,
  c_int32,
  c_long,
  c_uint,
  c_uint8,
  c_ulong,
  c_wchar,
  create_string_buffer,
  create_unicode_buffer,
  pointer,
  sizeof,
} from "node-ctypes";

describe("TestArrays", function () {
  it("test_array_creation", function () {
    const IntArray5 = ARRAY(c_int32, 5);
    assert.equal(sizeof(IntArray5), 20);
  });

  it("test_array_initialization", function () {
    const IntArray5 = ARRAY(c_int32, 5);
    const arr = IntArray5(1, 2, 3, 4, 5);
    assert.equal(arr[0], 1);
    assert.equal(arr[4], 5);
  });

  it("test_partial_initialization", function () {
    const IntArray5 = ARRAY(c_int32, 5);
    const arr = IntArray5(1, 2, 3);
    assert.equal(arr[0], 1);
    assert.equal(arr[2], 3);
    assert.equal(arr[3], 0);
    assert.equal(arr[4], 0);
  });

  it("test_array_indexing_read", function () {
    const IntArray5 = ARRAY(c_int32, 5);
    const arr = IntArray5(10, 20, 30, 40, 50);
    assert.equal(arr[0], 10);
    assert.equal(arr[1], 20);
    assert.equal(arr[2], 30);
    assert.equal(arr[3], 40);
    assert.equal(arr[4], 50);
  });

  it("test_array_indexing_write", function () {
    const IntArray5 = ARRAY(c_int32, 5);
    const arr = IntArray5(1, 2, 3, 4, 5);
    arr[0] = 100;
    arr[4] = 500;
    assert.equal(arr[0], 100);
    assert.equal(arr[4], 500);
  });

  it("test_float_arrays", function () {
    const FloatArray3 = ARRAY(c_float, 3);
    const arr = FloatArray3(1.5, 2.5, 3.5);
    assert.ok(Math.abs(arr[0] - 1.5) < 0.0001);
    assert.ok(Math.abs(arr[1] - 2.5) < 0.0001);
    assert.ok(Math.abs(arr[2] - 3.5) < 0.0001);
    arr[1] = 99.9;
    assert.ok(Math.abs(arr[1] - 99.9) < 0.0001);
  });

  it("test_array_iteration", function () {
    const IntArray5 = ARRAY(c_int32, 5);
    const arr = IntArray5(1, 2, 3, 4, 5);
    const values = Array.from(arr);
    assert.deepEqual(values, [1, 2, 3, 4, 5]);
  });

  it("test_arrays_in_structs", function () {
    class Data extends Structure {
      static _fields_ = [
        ["count", c_int32],
        ["values", ARRAY(c_int32, 10)],
      ];
    }
    const data = new Data();
    data.count = 5;
    for (let i = 0; i < 10; i++) data.values[i] = i + 1;
    assert.equal(data.count, 5);
    assert.equal(data.values[0], 1);
    assert.equal(data.values[9], 10);
  });

  it("test_modify_array_in_struct", function () {
    class Data extends Structure {
      static _fields_ = [["values", ARRAY(c_int32, 5)]];
    }
    const data = new Data();
    data.values[0] = 1;
    data.values[1] = 2;
    data.values[2] = 3;
    data.values[3] = 4;
    data.values[4] = 5;
    data.values[2] = 999;
    assert.equal(data.values[2], 999);
  });

  it("test_uint8_arrays", function () {
    const ByteArray = ARRAY(c_uint8, 4);
    const arr = ByteArray(0xff, 0xab, 0xcd, 0xef);
    assert.equal(arr[0], 0xff);
    assert.equal(arr[1], 0xab);
    assert.equal(arr[2], 0xcd);
    assert.equal(arr[3], 0xef);
  });

  it("test_double_arrays", function () {
    const DoubleArray = ARRAY(c_double, 3);
    const arr = DoubleArray(3.14159, 2.71828, 1.61803);
    assert.ok(Math.abs(arr[0] - 3.14159) < 0.00001);
    assert.ok(Math.abs(arr[1] - 2.71828) < 0.00001);
    assert.ok(Math.abs(arr[2] - 1.61803) < 0.00001);
  });

  it("test_empty_array_creation", function () {
    const IntArray5 = ARRAY(c_int32, 5);
    const arr = IntArray5();
    assert.equal(arr[0], 0);
    assert.equal(arr[4], 0);
  });

  it("test_from_buffer_shares_memory", function () {
    const IntArray3 = ARRAY(c_int32, 3);
    const buf = Buffer.alloc(16);
    const arr = IntArray3.from_buffer(buf, 4);
    arr[1] = 7;
    assert.equal(buf.readInt32LE(8), 7);
    buf.writeInt32LE(-3, 4);
    assert.equal(arr[0], -3);
    assert.equal(addressof(arr), addressof(c_uint8.from_buffer(buf)) + 4n);
    assert.throws(() => IntArray3.from_buffer(buf, 8), RangeError);
  });

  it("test_from_buffer_copy", function () {
    const IntArray3 = ARRAY(c_int32, 3);
    const source = IntArray3(1, 2, 3);
    const arr = IntArray3.from_buffer_copy(source);
    arr[0] = 100;
    assert.deepEqual(Array.from(arr), [100, 2, 3]);
    assert.equal(source[0], 1);
    assert.throws(() => IntArray3.from_buffer_copy(Buffer.alloc(8)), RangeError);
  });

  it("test_from_address", function () {
    const IntArray3 = ARRAY(c_int32, 3);
    const source = IntArray3(1, 2, 3);
    const arr = IntArray3.from_address(addressof(source));
    assert.deepEqual(Array.from(arr), [1, 2, 3]);
    arr[2] = 30;
    assert.equal(source[2], 30);
    source[0] = 10;
    assert.equal(arr[0], 10);
  });

  it("test_string_as_byte_array", function () {
    const CharArray = ARRAY(c_char, 100);
    const arr = CharArray();
    const s = Buffer.from("Hello, World!");
    for (const [i, char] of s.entries()) arr[i] = char;
    assert.equal(arr[0], "H");
    assert.equal(arr[1], "e");
    assert.equal(arr[7], "W");
  });

  it("test_array_length", function () {
    const IntArray5 = ARRAY(c_int32, 5);
    const arr = IntArray5(10, 20, 30, 40, 50);
    assert.equal(arr.length, 5);
    assert.equal(sizeof(arr), 20);
    let total = 0;
    for (let i = 0; i < arr.length; i++) total += arr[i];
    assert.equal(total, 150);
  });

  it("test_too_many_initializers_and_out_of_range_index", function () {
    const Int3 = ARRAY(c_int32, 3);
    // Python IndexError is RangeError in node-ctypes.
    assert.throws(() => Int3(1, 2, 3, 4), { name: "RangeError", message: /^invalid index$/ });
    const a = Int3(1, 2, 3);
    assert.throws(
      () => {
        a[5] = 99;
      },
      { name: "RangeError", message: /^invalid index$/ },
    );
    assert.deepStrictEqual([...a], [1, 2, 3]);
  });

  it("test_arrays_of_aggregates", function () {
    class P extends Structure {
      static _fields_ = [
        ["x", c_int32],
        ["y", c_int8],
      ];
    }
    const A = ARRAY(P, 3);
    assert.equal(sizeof(A), 24);
    assert.equal(alignment(A), 4);
    const a = A();
    a[1].x = 5;
    a[2] = new P(7, 1);
    assert.deepEqual([a[1].x, a[2].x, a[2].y], [5, 7, 1]);
    class S extends Structure {
      static _fields_ = [
        ["n", c_int32],
        ["pts", A],
      ];
    }
    const s = new S();
    s.pts[2].y = 9;
    assert.equal(s.pts[2].y, 9);
    assert.equal(sizeof(S), 28);
    class U extends Union {
      static _fields_ = [
        ["i", c_int32],
        ["f", c_float],
      ];
    }
    const b = ARRAY(U, 2)();
    b[1].i = 3;
    assert.equal(b[1].i, 3);
  });

  it("test_initializer_values_checked_before_count", function () {
    assert.throws(() => ARRAY(c_uint8, 2)(-Infinity, 1, 2), { name: "TypeError", message: /^'float' object cannot be interpreted as an integer$/ });
    assert.throws(() => ARRAY(c_uint8, 2)(1, 2, 3), { name: "RangeError", message: /^invalid index$/ });
  });

  it("test_zero_size_element_slices", function () {
    class E extends Structure {
      static _fields_ = [];
    }
    const part = ARRAY(E, 3)().slice(0, 2);
    assert.equal(part.length, 2);
    assert.ok(part.every((e) => e instanceof E));
  });

  it("test_char_array_value_and_raw_reject_c_data", function () {
    const a = ARRAY(c_char, 4)();
    for (const [value, name] of [
      [ARRAY(c_int32, 2)(1, 2), "c_\\w+_Array_2"],
      [create_string_buffer(2), "c_char_Array_2"],
      [byref(new c_int32(1)), "_ctypes.CArgObject"],
    ]) {
      assert.throws(
        () => {
          a.value = value;
        },
        { name: "TypeError", message: new RegExp(`^bytes expected instead of ${name} instance$`) },
      );
    }
    assert.throws(
      () => {
        a.raw = "ab";
      },
      { name: "TypeError", message: /^a bytes-like object is required, not 'str'$/ },
    );
    assert.throws(
      () => {
        a.raw = byref(new c_int32(1));
      },
      { name: "TypeError", message: /^a bytes-like object is required, not '_ctypes.CArgObject'$/ },
    );
    a.raw = ARRAY(c_uint8, 2)(0x61, 0x62);
    assert.deepEqual(a.raw, Buffer.from("ab\0\0", "latin1"));
  });

  it("test_char_array_elements_accept_string_buffers", function () {
    const A = ARRAY(ARRAY(c_char, 4), 2);
    const a = A(create_string_buffer(Buffer.from("zz"), 4));
    a[1] = create_string_buffer(Buffer.from("yy"), 4);
    assert.deepEqual([a[0].value, a[1].value], ["zz", "yy"]);
    assert.throws(
      () => {
        a[0] = create_string_buffer(Buffer.from("zz"), 5);
      },
      { name: "TypeError", message: /^incompatible types, c_char_Array_5 instance instead of c_char_Array_4 instance$/ },
    );
    const w = ARRAY(ARRAY(c_wchar, 3), 2)();
    w[1] = create_unicode_buffer("ab", 3);
    assert.equal(w[1].value, "ab");
    class S extends Structure {
      static _fields_ = [["g", ARRAY(ARRAY(c_char, 4), 2)]];
    }
    const s = new S();
    s.g = [create_string_buffer(Buffer.from("pq"), 4)];
    assert.deepEqual([s.g[0].value, s.g[1].value], ["pq", ""]);
  });

  it("test_platform_alias_array_and_pointer_types", function (t) {
    if (sizeof(c_long) !== sizeof(c_int)) {
      t.skip("c_long is not c_int on this platform");
      return;
    }
    class S extends Structure {
      static _fields_ = [
        ["pp", POINTER(POINTER(c_long))],
        ["pa", ARRAY(POINTER(c_long), 2)],
        ["parr", POINTER(ARRAY(c_ulong, 4))],
      ];
    }
    const s = new S();
    s.pp = pointer(pointer(new c_int(1)));
    s.pa = ARRAY(POINTER(c_int), 2)(pointer(new c_int(2)));
    s.parr = pointer(ARRAY(c_uint, 4)(3));
    assert.deepEqual([s.pp.contents.contents.value, s.pa[0].contents.value, s.parr.contents[0]].map(Number), [1, 2, 3]);
    const arr = ARRAY(c_int, 3)(4);
    assert.equal(ARRAY(c_long, 3).from_param(arr), arr);
  });

  it("test_array_subclass_is_its_own_type", function () {
    class T extends CTypesArray {
      static _type_ = c_int;
      static _length_ = 3;
    }
    class U extends T {}
    class V extends CTypesArray {
      static _type_ = c_int;
      static _length_ = 3;
    }
    const A3 = ARRAY(c_int, 3);
    class S extends Structure {
      static _fields_ = [
        ["t", T],
        ["a", A3],
      ];
    }
    const s = new S();
    s.t = new T(1, 2, 3);
    s.t = new U(4, 5, 6);
    assert.deepEqual([...s.t], [4, 5, 6]);
    assert.throws(() => (s.t = A3(1, 2, 3)), { name: "TypeError", message: /incompatible types, c_(int|int32|long)_Array_3 instance instead of T instance/ });
    assert.throws(() => (s.t = new V(1, 2, 3)), { name: "TypeError", message: /incompatible types, V instance instead of T instance/ });
    assert.throws(() => (s.a = new T(1, 2, 3)), { name: "TypeError", message: /incompatible types, T instance instead of c_(int|int32|long)_Array_3 instance/ });

    const u = new U(1, 2, 3);
    assert.equal(T.from_param(u), u);
    assert.throws(() => T.from_param(A3(1, 2, 3)), { name: "TypeError", message: /expected T instance instead of c_(int|int32|long)_Array_3/ });
    assert.throws(() => U.from_param(new T(1, 2, 3)), { name: "TypeError", message: /expected U instance instead of T/ });
    assert.throws(() => A3.from_param(new T(1, 2, 3)), { name: "TypeError", message: /expected c_(int|int32|long)_Array_3 instance instead of T/ });

    const p = pointer(new T(1, 2, 3));
    p[0] = new U(7, 8, 9);
    assert.equal(p[0][0], 7);
    assert.throws(() => (p[0] = A3(1, 2, 3)), TypeError);
    const items = ARRAY(T, 2)();
    items[1] = new U(1, 2, 3);
    assert.equal(items[1][2], 3);
    assert.throws(() => (items[0] = A3(1, 2, 3)), TypeError);
    assert.throws(() => (ARRAY(A3, 2)()[0] = new T(1, 2, 3)), TypeError);
  });

  it("test_from_buffer_checks", function () {
    assert.throws(() => ARRAY(c_int32, 2).from_buffer(Buffer.alloc(4)), { name: "RangeError", message: /Buffer size too small \(4 instead of at least 8 bytes\)/ });
    assert.throws(() => ARRAY(c_int32, 2).from_buffer_copy(Buffer.alloc(8), -1), { name: "RangeError", message: /offset cannot be negative/ });
    assert.throws(() => ARRAY(c_int32, 1).from_buffer(Buffer.alloc(2), 3), { name: "RangeError", message: /Buffer size too small \(2 instead of at least 7 bytes\)/ });
    assert.deepEqual([...ARRAY(c_uint8, 2).from_buffer_copy(Buffer.from([1, 2, 3]), true)], [2, 3]);
    assert.deepEqual([...ARRAY(c_uint8, 2).from_buffer(Buffer.from([1, 2, 3]), true)], [2, 3]);
  });
});
