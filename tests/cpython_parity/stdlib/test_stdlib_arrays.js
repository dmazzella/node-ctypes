import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ARRAY,
  Array as CTypesArray,
  AttributeError,
  Structure,
  addressof,
  c_byte,
  c_char,
  c_double,
  c_float,
  c_int,
  c_long,
  c_longdouble,
  c_short,
  c_ubyte,
  c_uint,
  c_ulonglong,
  c_ushort,
  c_wchar,
  create_string_buffer,
  create_unicode_buffer,
  sizeof,
} from "node-ctypes";

const formats = [c_byte, c_ubyte, c_short, c_ushort, c_int, c_uint, c_long, c_ulonglong, c_float, c_double, c_longdouble];

describe("ArrayTestCase", function () {
  it("test_simple", function () {
    const init = Array.from({ length: 10 }, (_, i) => 15 + i);
    for (const fmt of formats) {
      const alen = init.length;
      const arrT = ARRAY(fmt, alen);
      let ia = arrT(...init);
      assert.equal(ia.length, alen);
      assert.deepEqual(
        Array.from({ length: alen }, (_, i) => Number(ia[i])),
        init,
      );
      assert.equal(ia[alen], undefined);

      const newValues = Array.from({ length: alen }, (_, i) => 42 + i);
      for (let n = 0; n < alen; n++) ia[n] = newValues[n];
      assert.deepEqual(
        Array.from({ length: alen }, (_, i) => Number(ia[i])),
        newValues,
      );

      ia = arrT();
      assert.deepEqual(
        Array.from({ length: alen }, (_, i) => Number(ia[i])),
        Array(alen).fill(0),
      );
      assert.throws(() => arrT(...init, ...init), RangeError);
    }

    const CharArray = ARRAY(c_char, 3);
    const ca = CharArray(Buffer.from("a"), Buffer.from("b"), Buffer.from("c"));
    assert.throws(() => CharArray("abc"), TypeError);
    // `bytes` results are JS strings (guides/python.md#differences).
    assert.deepEqual([ca[0], ca[1], ca[2]], ["a", "b", "c"]);
    assert.equal(ca.length, 3);
    assert.throws(() => {
      delete ca[0];
    }, TypeError);
  });

  it("test_numeric_arrays", function () {
    const alen = 5;
    const numarray = ARRAY(c_int, alen);

    let na = numarray();
    assert.deepEqual(Array.from(na), [0, 0, 0, 0, 0]);

    na = numarray(...Array.from({ length: alen }, () => new c_int()));
    assert.deepEqual(Array.from(na), [0, 0, 0, 0, 0]);

    na = numarray(1, 2, 3, 4, 5);
    assert.deepEqual(Array.from(na), [1, 2, 3, 4, 5]);

    na = numarray(...[1, 2, 3, 4, 5].map((v) => new c_int(v)));
    assert.deepEqual(Array.from(na), [1, 2, 3, 4, 5]);
  });

  it("test_from_address", function () {
    // `bytes` results are JS strings (guides/python.md#differences).
    const p = create_string_buffer(Buffer.from("foo"));
    const sz = ARRAY(c_char, 3).from_address(addressof(p));
    assert.equal(sz.slice(), "foo");
    assert.equal(sz.slice(1, 3), "oo");
    assert.equal(sz.value, "foo");
  });

  it("test_from_addressW", function () {
    const p = create_unicode_buffer("foo");
    const sz = ARRAY(c_wchar, 3).from_address(addressof(p));
    assert.equal(sz.slice(), "foo");
    assert.equal(sz.slice(1, 3), "oo");
    assert.equal(sz.value, "foo");
  });

  it("test_cache", function () {
    class my_int extends c_int {}
    assert.notEqual(ARRAY(c_int, 3), ARRAY(c_int, 4));
    assert.equal(ARRAY(c_int, 3), ARRAY(c_int, 3));
    assert.equal(ARRAY(my_int, 1), ARRAY(my_int, 1));
  });

  it("test_subclass", function () {
    class T extends CTypesArray {
      static _type_ = c_int;
      static _length_ = 13;
    }
    class U extends T {}
    class V extends U {}
    class W extends V {}
    class X extends T {
      static _type_ = c_short;
    }
    class Y extends T {
      static _length_ = 187;
    }

    for (const c of [T, U, V, W]) {
      assert.equal(c._type_, c_int);
      assert.equal(c._length_, 13);
      assert.equal(new c()._type_, c_int);
      assert.equal(new c()._length_, 13);
    }

    assert.equal(X._type_, c_short);
    assert.equal(X._length_, 13);
    assert.equal(new X()._type_, c_short);
    assert.equal(new X()._length_, 13);

    assert.equal(Y._type_, c_int);
    assert.equal(Y._length_, 187);
    assert.equal(new Y()._type_, c_int);
    assert.equal(new Y()._length_, 187);
  });

  it("test_bad_subclass", function () {
    class T extends CTypesArray {}
    class T2 extends CTypesArray {
      static _type_ = c_int;
    }
    class T3 extends CTypesArray {
      static _length_ = 13;
    }
    // The class is checked when first used (CPython: when it is defined).
    assert.throws(() => new T(), AttributeError);
    assert.throws(() => new T2(), AttributeError);
    assert.throws(() => new T3(), AttributeError);
  });

  it("test_bad_length", function () {
    class T extends CTypesArray {
      static _type_ = c_int;
      static _length_ = -Number.MAX_SAFE_INTEGER * 2;
    }
    class T2 extends CTypesArray {
      static _type_ = c_int;
      static _length_ = -1;
    }
    class T3 extends CTypesArray {
      static _type_ = c_int;
      static _length_ = 1.87;
    }
    class T4 extends CTypesArray {
      static _type_ = c_int;
      static _length_ = Number.MAX_SAFE_INTEGER * 2;
    }
    assert.throws(() => new T(), RangeError);
    assert.throws(() => new T2(), RangeError);
    assert.throws(() => new T3(), TypeError);
    assert.throws(() => new T4(), RangeError);
  });

  it("test_zero_length", function () {
    class T extends CTypesArray {
      static _type_ = c_int;
      static _length_ = 0;
    }
    const a = new T();
    assert.equal(a.length, 0);
  });

  it("test_empty_element_struct", function () {
    class EmptyStruct extends Structure {
      static _fields_ = [];
    }
    const obj = ARRAY(EmptyStruct, 2)();
    assert.equal(sizeof(obj), 0);
  });

  it("test_empty_element_array", function () {
    class EmptyArray extends CTypesArray {
      static _type_ = c_int;
      static _length_ = 0;
    }
    const obj = ARRAY(EmptyArray, 2)();
    assert.equal(sizeof(obj), 0);
  });

  it("test_bpo36504_signed_int_overflow", function () {
    // sys.maxsize is not a safe JS integer: (2**53 - 1) * 2**11 bytes also exceeds Py_ssize_t.
    assert.throws(() => ARRAY(ARRAY(c_char, Number.MAX_SAFE_INTEGER), 2 ** 11), RangeError);
  });
});
