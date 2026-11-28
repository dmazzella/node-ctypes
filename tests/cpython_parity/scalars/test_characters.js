import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import * as ctypes from "node-ctypes";
import { LIBC, bytes } from "../_support.js";
const { CDLL, Structure, Union, POINTER, pointer, ARRAY, sizeof, alignment, CFUNCTYPE, ArgumentError, create_string_buffer, create_unicode_buffer, c_buffer, c_int, c_char, c_wchar, c_char_p, c_void_p, c_size_t } = ctypes;
const platform = process.platform;

describe("TestPythonParity", function () {
  let libc;
  before(() => {
    libc = new CDLL(LIBC);
  });
  after(() => {
    if (libc) libc.close();
  });
  it("test_char_values", function () {
    assert.strictEqual(new c_char(Buffer.from("A")).value, "A");
    assert.strictEqual(new c_char(66).value, "B");
    assert.strictEqual(new c_wchar("é").value, "é");
  });

  it("test_char_rejects", function () {
    for (const [v, message] of [
      [Buffer.alloc(0), "one character bytes, bytearray, or an integer in range(256) expected, not bytes of length 0"],
      [Buffer.from("ab"), "one character bytes, bytearray, or an integer in range(256) expected, not bytes of length 2"],
      [Buffer.from("ab"), "one character bytes, bytearray, or an integer in range(256) expected, not bytes of length 2"],
      [null, "one character bytes, bytearray, or an integer in range(256) expected, not NoneType"],
      [256, "integer not in range(256)"],
      [-1, "integer not in range(256)"],
    ]) {
      assert.throws(() => new c_char(v), { name: "TypeError", message });
    }
    for (const [v, message] of [
      ["", "a unicode character expected, not a string of length 0"],
      ["ab", "a unicode character expected, not a string of length 2"],
      [null, "a unicode character expected, not instance of NoneType"],
    ]) {
      assert.throws(() => new c_wchar(v), { name: "TypeError", message });
    }
  });

  it("test_char_conversion_of_ints_and_c_data", function () {
    assert.strictEqual(new c_char(65n).value, "A");
    assert.strictEqual(new c_char(true).value, "\x01");
    for (const [v, message] of [
      [2n ** 70n, "integer not in range(256)"],
      [new ctypes.c_double(1), "one character bytes, bytearray, or an integer in range(256) expected, not ctypes.c_double"],
      [new c_char_p("x"), "one character bytes, bytearray, or an integer in range(256) expected, not ctypes.c_char_p"],
    ]) {
      assert.throws(() => new c_char(v), { name: "TypeError", message });
    }
    for (const [v, message] of [
      [0.5, "a unicode character expected, not instance of float"],
      [new ctypes.c_double(1), "a unicode character expected, not instance of ctypes.c_double"],
    ]) {
      assert.throws(() => new c_wchar(v), { name: "TypeError", message });
    }
    if (sizeof(c_wchar) === 2) {
      assert.throws(() => new c_wchar("\u{1F600}"), { name: "TypeError", message: "the string '\\U0001f600' cannot be converted to a single wchar_t character" });
    }
  });

  it("test_char_argument", function () {
    const strchr = libc.strchr;
    strchr.restype = c_char_p;
    strchr.argtypes = [c_char_p, c_char];
    assert.strictEqual(strchr("abcdef", Buffer.from("d")), "def");
    assert.strictEqual(strchr("abcdef", Buffer.from("e")), "ef");
    assert.throws(
      () => strchr("abcdef", Buffer.from("de")),
      (e) => e instanceof ArgumentError && e instanceof TypeError && e.message === "argument 2: TypeError: one character bytes, bytearray, or an integer in range(256) expected, not bytes of length 2",
    );
  });

  it("test_wide_strings_outside_bmp", function () {
    const wcslen = libc.wcslen;
    wcslen.restype = c_size_t;
    wcslen.argtypes = [ctypes.c_wchar_p];
    const wcschr = libc.wcschr;
    wcschr.restype = ctypes.c_wchar_p;
    wcschr.argtypes = [ctypes.c_wchar_p, c_wchar];
    const units = ctypes.WCHAR_SIZE === 2 ? 4 : 3;
    assert.strictEqual(wcslen("a😀b"), BigInt(units));
    assert.strictEqual(wcschr("x😀ab", "a"), "ab");
    assert.strictEqual(wcschr("a\ud800b", "b"), "b");
    assert.strictEqual(ctypes.wstring_at(create_unicode_buffer("a\ud800b")), "a\ud800b");
    assert.strictEqual(ctypes.wstring_at(create_unicode_buffer("a😀b")), "a😀b");
    if (ctypes.WCHAR_SIZE === 4) {
      assert.strictEqual(wcschr("a😀b", "😀"), "😀b");
      assert.strictEqual(new c_wchar("😀").value, "😀");
    } else {
      // One character that a 16-bit wchar_t cannot hold: c_wchar.from_param's message.
      const message = "the string '\\U0001f600' cannot be converted to a single wchar_t character";
      assert.throws(() => new c_wchar("😀"), { name: "TypeError", message });
      assert.throws(
        () => wcschr("a😀b", "😀"),
        (e) => e instanceof ArgumentError && e.message === `argument 2: TypeError: ${message}`,
      );
    }
  });

  it("test_wchar_argument", function () {
    const wcschr = libc.wcschr;
    wcschr.restype = ctypes.c_wchar_p;
    wcschr.argtypes = [ctypes.c_wchar_p, c_wchar];
    for (const [value, message] of [
      ["ab", "a unicode character expected, not a string of length 2"],
      ["", "a unicode character expected, not a string of length 0"],
      [null, "a unicode character expected, not instance of NoneType"],
      [Buffer.from("a"), "a unicode character expected, not instance of bytes"],
      [65, "a unicode character expected, not instance of int"],
      [true, "a unicode character expected, not instance of bool"],
    ]) {
      assert.throws(
        () => wcschr("abc", value),
        (e) => e instanceof ArgumentError && e.message === `argument 2: TypeError: ${message}`,
      );
    }
  });

  it("test_wchar_rejects_integers", function () {
    const message = "a unicode character expected, not instance of int";
    const WArray = ARRAY(c_wchar, 2);
    class S extends Structure {
      static _fields_ = [
        ["w", c_wchar],
        ["ws", ARRAY(c_wchar, 2)],
      ];
    }
    const s = new S();
    const arr = new WArray();
    const p = pointer(new c_wchar("a"));
    const x = new c_wchar("a");
    for (const action of [
      () => new c_wchar(65),
      () => new c_wchar(0),
      () => c_wchar.from_param(65),
      () => {
        x.value = 65;
      },
      () => {
        arr[0] = 65;
      },
      () => new WArray(65),
      () => {
        s.w = 65;
      },
      () => new S(65),
      () => new S({ w: 65 }),
      () => {
        p[0] = 65;
      },
    ]) {
      assert.throws(action, { name: "TypeError", message });
    }
    assert.deepStrictEqual([x.value, arr[0], s.w, p[0]], ["a", "\0", "\0", "a"]);
  });
});
