import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import * as c from "node-ctypes";
import { FIXTURE } from "../_support.js";

describe("TestApiCompatibility", function () {
  let lib;
  before(() => {
    lib = new c.CDLL(FIXTURE);
  });

  it("test_typed_pointer_compatibility", function () {
    class Derived extends c.c_int32 {}
    const value = new c.c_int32(7),
      derived = new Derived(7);
    const array = c.ARRAY(c.c_int32, 2)();
    const fn = lib.fixture_address;
    fn.argtypes = [c.POINTER(c.c_int32)];
    fn.restype = c.c_size_t;
    for (const [source, expected] of [
      [null, 0n],
      [value, c.addressof(value)],
      [derived, c.addressof(derived)],
      [c.pointer(value), c.addressof(value)],
      [array, c.addressof(array)],
      [c.byref(value), c.addressof(value)],
    ])
      assert.equal(fn(source), expected);
    for (const incompatible of [new c.c_double(2), c.pointer(new c.c_double(2)), c.byref(new c.c_double(2)), new c.c_void_p()]) {
      assert.throws(() => fn(incompatible), c.ArgumentError);
    }
  });

  it("test_typed_pointer_rejects_integer_address", function () {
    const value = new c.c_int32(7);
    const fn = lib.fixture_address;
    fn.argtypes = [c.POINTER(c.c_int32)];
    fn.restype = c.c_size_t;
    const rejected = { name: "ArgumentError", message: /^argument 1: TypeError: expected LP_c_\w+ instance instead of int$/ };
    for (const address of [c.addressof(value), 0, 12345, 0n]) {
      assert.throws(() => fn(address), rejected);
    }
    const proto = c.CFUNCTYPE(c.c_size_t, c.POINTER(c.c_int32))(c.cast(fn, c.c_void_p).value);
    assert.throws(() => proto(12345), rejected);
    const typed = c.cast(c.addressof(value), c.POINTER(c.c_int32));
    assert.equal(fn(typed), c.addressof(value));
  });

  it("test_scalar_buffer_bounds", function () {
    for (const kind of [c.c_int32, c.c_uint64, c.c_double, c.c_void_p]) {
      for (const method of ["from_buffer", "from_buffer_copy"]) {
        assert.throws(() => kind[method](Buffer.alloc(c.sizeof(kind) - 1)), RangeError);
        assert.throws(() => kind[method](Buffer.alloc(16), -1), RangeError);
        assert.throws(() => kind[method](Buffer.alloc(16), 17), RangeError);
      }
    }
  });

  it("test_signed_byref_offset", function () {
    const value = new c.c_int32();
    const base = c.addressof(value);
    for (const offset of [-4, 0, 1, 4, 8]) {
      assert.equal(c.cast(c.byref(value, offset), c.c_void_p).value, base + BigInt(offset));
    }
  });

  it("test_memory_returns", function () {
    const destination = c.create_string_buffer(8),
      source = c.create_string_buffer("abc");
    assert.equal(c.memmove(destination, source, 4), c.addressof(destination));
    assert.equal(c.memset(destination, 0, 4), c.addressof(destination));
  });

  it("test_memory_helpers_follow_retargeted_pointer_slot", function () {
    const a = c.create_string_buffer("A");
    const b = c.create_string_buffer("B");
    const slot = new c.c_void_p();
    const alias = c.c_void_p.from_address(c.addressof(slot));
    function retarget() {
      slot.value = c.addressof(a);
      assert.equal(alias.value, c.addressof(a));
      slot.value = c.addressof(b);
      return alias;
    }
    assert.equal(c.cast(retarget(), c.c_void_p).value, c.addressof(b));
    assert.equal(c.string_at(retarget(), 1), "B");
    assert.equal(c.memoryview_at(retarget(), 1)[0], 66);
    assert.equal(c.memset(retarget(), 90, 1), c.addressof(b));
    assert.equal(b.value, "Z");
    assert.equal(c.memmove(retarget(), c.create_string_buffer("Y"), 1), c.addressof(b));
    assert.deepEqual([a.value, b.value], ["A", "Y"]);
  });

  it("test_memoryview_at_resolves_adapter_once", function () {
    const first = c.create_string_buffer("A");
    const second = c.create_string_buffer("B");
    let reads = 0;
    const adapter = {
      get _as_parameter_() {
        return ++reads === 1 ? first : second;
      },
    };
    const view = c.memoryview_at(adapter, 1);
    assert.equal(reads, 1);
    view[0] = 90;
    assert.deepEqual([first.value, second.value], ["Z", "B"]);
  });

  it("test_buffer_and_array_instance_alignment", function () {
    assert.equal(c.alignment(c.create_string_buffer(5)), 1);
    assert.equal(c.alignment(c.create_unicode_buffer(5)), c.sizeof(c.c_wchar));
    assert.equal(c.alignment(c.ARRAY(c.c_int32, 3)()), c.alignment(c.c_int32));
  });

  it("test_structure_pointer_covariance", function () {
    class Base extends c.Structure {
      static _fields_ = [["x", c.c_int32]];
    }
    class Derived extends Base {
      static _fields_ = [["y", c.c_int32]];
    }
    const fn = lib.fixture_address;
    fn.argtypes = [c.POINTER(Base)];
    fn.restype = c.c_size_t;
    const value = new Derived(1, 2);
    assert.equal(fn(value), c.addressof(value));
    assert.equal(fn(c.pointer(value)), c.addressof(value));
  });

  it("test_char_array_pointer_items_take_same_size_string_buffers", function () {
    const array = c.ARRAY(c.c_char, 4)();
    const p = c.pointer(array);
    p[0] = c.create_string_buffer(Buffer.from("ab"), 4);
    assert.deepEqual([...array.raw], [0x61, 0x62, 0, 0]);
    assert.throws(() => (p[0] = c.create_string_buffer(Buffer.from("ab"), 5)), { name: "TypeError", message: "incompatible types, c_char_Array_5 instance instead of c_char_Array_4 instance" });
    const wide = c.ARRAY(c.c_wchar, 2)();
    const q = c.pointer(wide);
    q[0] = c.create_unicode_buffer("a", 2);
    assert.equal(wide.value, "a");
    assert.throws(() => (q[0] = c.create_unicode_buffer("a", 3)), { name: "TypeError", message: "incompatible types, c_wchar_Array_3 instance instead of c_wchar_Array_2 instance" });
  });

  it("test_scalar_pointer_items_reject_other_c_data", function () {
    class S extends c.Structure {
      static _fields_ = [["a", c.c_int]];
    }
    const p = c.pointer(new c.c_bool());
    assert.throws(() => (p[0] = c.ARRAY(c.c_int, 3)()), { name: "TypeError", message: /^incompatible types, c_\w+_Array_3 instance instead of c_bool instance$/ });
    assert.throws(() => (c.pointer(new c.c_int())[0] = new S()), { name: "TypeError", message: /^incompatible types, S instance instead of c_\w+ instance$/ });
    assert.throws(() => (c.pointer(new c.c_void_p())[0] = c.pointer(new c.c_int())), { name: "TypeError", message: /^incompatible types, LP_c_\w+ instance instead of c_void_p instance$/ });
  });

  it("test_char_pointer_slices_are_strings", function () {
    const chars = c.ARRAY(c.c_char, 3)();
    chars.value = Buffer.from("abc");
    assert.equal(c.cast(chars, c.POINTER(c.c_char)).slice(0, 3), "abc");
    assert.equal(c.cast(c.create_unicode_buffer("abc"), c.POINTER(c.c_wchar)).slice(0, 2), "ab");
  });

  it("test_string_buffer_sizes", function () {
    assert.equal(c.create_string_buffer(Buffer.from("abc"), null).length, 4);
    assert.equal(c.create_string_buffer(5, 10).length, 5);
    assert.equal(c.create_string_buffer(true).length, 1);
    assert.equal(c.create_unicode_buffer("ab", null).value, "ab");
    assert.equal(c.sizeof(c.create_unicode_buffer("ab")), 3 * c.sizeof(c.c_wchar));
    assert.equal(c.sizeof(c.create_unicode_buffer(5)), 5 * c.sizeof(c.c_wchar));
    assert.throws(() => c.create_string_buffer(-1), { name: "RangeError", message: "Array length must be >= 0, not -1" });
    assert.throws(() => c.create_string_buffer(Buffer.from("abc"), -1), { name: "RangeError", message: "Array length must be >= 0, not -1" });
    assert.throws(() => c.create_unicode_buffer(-2), { name: "RangeError", message: "Array length must be >= 0, not -2" });
    assert.throws(() => c.create_string_buffer(0.5), { name: "TypeError", message: "0.5" });
    assert.throws(() => c.create_unicode_buffer(0.5), { name: "TypeError", message: "0.5" });
    assert.throws(() => c.create_string_buffer(null), { name: "TypeError", message: "None" });
    assert.throws(() => c.create_string_buffer(Buffer.from("abc"), 0.5), { name: "TypeError", message: "can't multiply sequence by non-int of type 'float'" });
    assert.throws(() => c.create_unicode_buffer("ab", "3"), { name: "TypeError", message: "can't multiply sequence by non-int of type 'str'" });
    assert.throws(() => c.create_string_buffer(Buffer.from("abc"), true), { name: "RangeError", message: "byte string too long" });
    assert.throws(() => c.create_string_buffer(2n ** 70n), { name: "RangeError", message: "cannot fit 'int' into an index-sized integer" });
  });

  it("test_string_buffer_value_and_raw_assignment", function () {
    const buffer = c.create_string_buffer(4);
    for (const [value, name] of [
      [5, "int"],
      [null, "NoneType"],
      [true, "bool"],
      [[1], "list"],
      [c.ARRAY(c.c_char, 2)(), "c_char_Array_2"],
    ]) {
      assert.throws(() => (buffer.value = value), { name: "TypeError", message: `bytes expected instead of ${name} instance` });
    }
    for (const [value, name] of [
      [5, "int"],
      [null, "NoneType"],
      [true, "bool"],
      ["s", "str"],
    ]) {
      assert.throws(() => (buffer.raw = value), { name: "TypeError", message: `a bytes-like object is required, not '${name}'` });
    }
    buffer.raw = c.ARRAY(c.c_char, 2)(Buffer.from("a"), Buffer.from("b"));
    assert.deepEqual([...buffer.raw], [0x61, 0x62, 0, 0]);
    buffer.raw = c.ARRAY(c.c_uint16, 1)(0x6463);
    assert.deepEqual([...buffer.raw], [0x63, 0x64, 0, 0]);
    const wide = c.create_unicode_buffer(4);
    for (const [value, name] of [
      [5, "int"],
      [Buffer.from("x"), "bytes"],
      [null, "NoneType"],
    ]) {
      assert.throws(() => (wide.value = value), { name: "TypeError", message: `unicode string expected instead of ${name} instance` });
    }
  });

  it("test_memset_fill_and_memmove_string_source", function () {
    const buffer = c.create_string_buffer(4);
    c.memset(buffer, 2n ** 64n + 65n, 1);
    assert.equal(buffer.raw[0], 0x41);
    c.memset(buffer, -1, 1);
    assert.equal(buffer.raw[0], 0xff);
    c.memset(buffer, true, 1);
    assert.equal(buffer.raw[0], 1);
    for (const [value, name] of [
      [0.5, "float"],
      ["a", "str"],
      [null, "NoneType"],
    ]) {
      assert.throws(
        () => c.memset(buffer, value, 1),
        (error) => error instanceof c.ArgumentError && error.message === `argument 2: TypeError: '${name}' object cannot be interpreted as an integer`,
      );
    }
    const wide = c.create_unicode_buffer(4);
    c.memmove(wide, "ab", 2 * c.sizeof(c.c_wchar));
    assert.equal(wide.value, "ab");
  });

  it("test_memory_functions_take_instances_of_their_argtypes", function () {
    // memset(c_void_p, c_int, c_size_t), memmove(..., c_size_t), string_at(c_void_p, c_int).
    const buffer = c.create_string_buffer(8);
    c.memset(buffer, new c.c_int(65), 4);
    assert.equal(buffer.raw.subarray(0, 5).toString("latin1"), "AAAA\0");
    c.memset(buffer, { _as_parameter_: new c.c_int(66) }, new c.c_size_t(2));
    c.memset(buffer, { _as_parameter_: 67 }, { _as_parameter_: 1 });
    assert.equal(buffer.raw.subarray(0, 4).toString("latin1"), "CBAA");
    c.memmove(buffer, Buffer.from("xyz"), new c.c_size_t(3));
    assert.equal(c.string_at(buffer, new c.c_int(4)), "xyzA");
    const integer = (position, name) => (error) => error instanceof c.ArgumentError && new RegExp(`^argument ${position}: TypeError: '${name}' object cannot be interpreted as an integer$`).test(error.message);
    assert.throws(() => c.memset(buffer, new c.c_short(1), 1), integer(2, "c_\\w+"));
    assert.throws(() => c.memset(buffer, { _as_parameter_: new c.c_uint(1) }, 1), integer(2, "c_\\w+"));
    assert.throws(() => c.memset(buffer, 0, new c.c_int(1)), integer(3, "c_\\w+"));
    assert.throws(() => c.memmove(buffer, Buffer.from("x"), 1.5), integer(3, "float"));
    assert.throws(() => c.string_at(buffer, new c.c_size_t(1)), integer(2, "c_\\w+"));
  });

  it("test_memory_functions_raise_on_access_violation", { skip: process.platform !== "win32" && "Windows SEH only" }, function () {
    // string_at, wstring_at, memmove and memset are foreign function calls.
    const buffer = c.create_string_buffer(8);
    const cases = [
      [() => c.string_at(16), "reading"],
      [() => c.string_at(16, 4), "reading"],
      [() => c.wstring_at(16), "reading"],
      [() => c.wstring_at(16, 2), "reading"],
      [() => c.memmove(16, buffer, 4), "writing"],
      [() => c.memmove(buffer, 16, 4), "reading"],
      [() => c.memset(16, 0, 4), "writing"],
      [() => c.memset(new c.c_void_p(16), 0, 4), "writing"],
    ];
    for (const [call, access] of cases) {
      assert.throws(call, (error) => error.constructor === Error && new RegExp(`^exception: access violation ${access} 0x0*10$`).test(error.message));
    }
    assert.deepEqual(buffer.raw, Buffer.alloc(8));
  });

  it("test_from_address_argument", function () {
    class S extends c.Structure {
      static _fields_ = [["x", c.c_int]];
    }
    const bits = 8n * BigInt(c.sizeof(c.c_void_p));
    // PyLong_AsVoidPtr goes through C long where a pointer fits one.
    const viaLong = !(process.platform === "win32" && bits === 64n);
    for (const type of [c.c_int, S, c.ARRAY(c.c_int, 2), c.POINTER(c.c_int)]) {
      for (const [address, message] of [
        [2n ** bits, viaLong ? "Python int too large to convert to C unsigned long" : "int too big to convert"],
        [-(2n ** (bits - 1n)) - 1n, viaLong ? "Python int too large to convert to C long" : "int too big to convert"],
      ]) {
        assert.throws(() => type.from_address(address), { name: "RangeError", message });
      }
      for (const address of [1.5, "16", null]) {
        assert.throws(() => type.from_address(address), { name: "TypeError", message: "integer expected" });
      }
    }
  });

  it("test_in_dll_name_must_be_str", function () {
    class S extends c.Structure {
      static _fields_ = [["x", c.c_int]];
    }
    for (const type of [c.c_int, S, c.ARRAY(c.c_int, 1), c.POINTER(c.c_int)]) {
      for (const [name, kind] of [
        [5, "int"],
        [null, "None"],
        [Buffer.from("fixture_global_value"), "bytes"],
      ]) {
        assert.throws(() => type.in_dll(lib, name), { name: "TypeError", message: `in_dll() argument 2 must be str, not ${kind}` });
      }
      assert.throws(() => type.in_dll(lib, "fixture_global_value\0"), { name: "RangeError", message: "embedded null character" });
    }
  });

  it("test_offset_arguments_are_python_integers", function () {
    const value = new c.c_int(5);
    const bytes = Buffer.from([1, 2, 0, 0, 0, 0, 0, 0]);
    assert.equal(c.c_int.from_buffer(bytes, true).value, 2);
    assert.equal(c.cast(c.byref(value, true), c.POINTER(c.c_byte))[-1], 5);
    for (const call of [() => c.byref(value, 0.5), () => c.c_int.from_buffer(bytes, 0.5)]) {
      assert.throws(call, { name: "TypeError", message: "'float' object cannot be interpreted as an integer" });
    }
    for (const call of [() => c.byref(value, 2n ** 70n), () => c.c_int.from_buffer(bytes, 2n ** 70n)]) {
      assert.throws(call, { name: "RangeError", message: "Python int too large to convert to C ssize_t" });
    }
  });

  it("test_pointer_classes_from_buffer_address_and_dll", function () {
    const value = new c.c_int(9);
    const slot = c.create_string_buffer(c.sizeof(c.c_void_p));
    c.memmove(slot, c.byref(c.pointer(value)), c.sizeof(c.c_void_p));
    const shared = c.POINTER(c.c_int).from_buffer(slot);
    assert.equal(shared.contents.value, 9);
    const copy = c.POINTER(c.c_int).from_buffer_copy(slot);
    assert.equal(copy[0], 9);
    const other = new c.c_int(3);
    shared.contents = other;
    assert.equal(c.POINTER(c.c_int).from_buffer(slot)[0], 3);
    assert.equal(copy[0], 9);
    // The offset is a Python int: a BigInt (or boolean) is accepted.
    const pair = c.create_string_buffer(2 * c.sizeof(c.c_void_p));
    c.memmove(c.byref(pair, c.sizeof(c.c_void_p)), c.byref(c.pointer(value)), c.sizeof(c.c_void_p));
    assert.equal(c.POINTER(c.c_int).from_buffer(pair, BigInt(c.sizeof(c.c_void_p)))[0], 9);
    assert.equal(c.POINTER(c.c_int).from_buffer_copy(pair, BigInt(c.sizeof(c.c_void_p)))[0], 9);
    const p = c.pointer(value);
    assert.equal(c.POINTER(c.c_int).from_address(c.addressof(p))[0], 9);
    assert.throws(() => c.POINTER(c.c_int).from_address(null), { name: "TypeError", message: "integer expected" });
    assert.equal(c.POINTER(c.c_int32).in_dll(lib, "fixture_global_pointer")[0], c.c_int32.in_dll(lib, "fixture_global_value").value);
  });

  it("test_array_in_dll", function () {
    const values = c.ARRAY(c.c_int32, 1).in_dll(lib, "fixture_global_value");
    assert.equal(values[0], c.c_int32.in_dll(lib, "fixture_global_value").value);
    assert.equal(c.addressof(values), c.addressof(c.c_int32.in_dll(lib, "fixture_global_value")));
  });

  it("test_pointer_to_pointer_from_param_takes_a_pointer_by_reference", function () {
    const value = new c.c_int(3);
    const fn = lib.fixture_address;
    fn.argtypes = [c.POINTER(c.POINTER(c.c_int))];
    fn.restype = c.c_size_t;
    const p = c.pointer(value);
    assert.equal(c.cast(c.POINTER(c.POINTER(c.c_int)).from_param(p), c.POINTER(c.POINTER(c.c_int)))[0][0], 3);
    assert.equal(fn(p), c.addressof(p));
  });

  it("test_cast_source_conversions", function () {
    assert.equal(c.cast(-1, c.c_void_p).value, 2n ** 64n - 1n);
    assert.equal(c.cast(2n ** 64n + 5n, c.c_void_p).value, 5n);
    assert.equal(c.cast(2n ** 64n, c.c_void_p).value, null);
    assert.equal(c.cast(c.cast(-1, c.POINTER(c.c_int)), c.c_void_p).value, 2n ** 64n - 1n);
    assert.equal(c.cast(true, c.c_void_p).value, 1n);
    for (const [value, name] of [
      [0.5, "float"],
      [NaN, "float"],
      [[1], "list"],
    ]) {
      assert.throws(
        () => c.cast(value, c.c_void_p),
        (error) => error instanceof c.ArgumentError && error.message === `argument 1: TypeError: '${name}' object cannot be interpreted as ctypes.c_void_p`,
      );
    }
  });

  it("test_cast_rejects_simple_data_sources", function () {
    const rejected = (error) => error instanceof c.ArgumentError && /^argument 1: TypeError: 'c_\w+' object cannot be interpreted as ctypes\.c_void_p$/.test(error.message);
    for (const source of [new c.c_int(5), new c.c_double(1), new c.c_char("a"), new c.c_bool(true), { _as_parameter_: new c.c_int(5) }]) {
      for (const target of [c.POINTER(c.c_int), c.c_void_p]) assert.throws(() => c.cast(source, target), rejected);
    }
    const value = new c.c_int(5);
    for (const source of [new c.c_void_p(c.addressof(value)), c.pointer(value), c.byref(value), { _as_parameter_: c.addressof(value) }]) {
      assert.equal(c.cast(source, c.POINTER(c.c_int))[0], 5);
    }
  });

  it("test_pointer_helpers_reject_non_c_data", function () {
    assert.throws(() => c.addressof(5), { name: "TypeError", message: "addressof() argument must be _ctypes._CData, not int" });
    assert.throws(() => c.addressof(null), { name: "TypeError", message: "addressof() argument must be _ctypes._CData, not None" });
    assert.throws(() => c.pointer(5), { name: "TypeError", message: "<class 'int'> must have storage info" });
    assert.throws(() => c.pointer(c.byref(new c.c_int())), { name: "TypeError", message: "<class '_ctypes.CArgObject'> must have storage info" });
    assert.throws(() => c.POINTER({}), { name: "TypeError", message: "'dict' object has no attribute '__name__'" });
    assert.throws(() => c.POINTER(5), { name: "TypeError", message: "'int' object has no attribute '__name__'" });
    assert.throws(() => c.POINTER(new c.c_int(1)), { name: "TypeError", message: /^'c_\w+' object has no attribute '__name__'$/ });
  });

  it("test_function_pointers_are_c_data", function () {
    const F = c.CFUNCTYPE(c.c_int);
    const f = new F(() => 7);
    assert.equal(typeof c.addressof(f), "bigint");
    assert.equal(c.cast(c.addressof(f), c.POINTER(F))[0](), 7);
    assert.ok(c.POINTER(c.c_int)(f) instanceof c.POINTER(c.c_int));
    const fn = lib.fixture_address;
    fn.argtypes = [c.c_void_p];
    fn.restype = c.c_size_t;
    assert.equal(fn(c.byref(f)), c.addressof(f));
  });
});
