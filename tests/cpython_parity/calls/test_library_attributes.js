import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as c from "node-ctypes";
import { FIXTURE } from "../_support.js";

const WINDOWS = process.platform === "win32";

describe("TestLibraryAttributes", function () {
  it("test_missing_export_raises_attribute_error", function () {
    const lib = new c.CDLL(FIXTURE);
    // POSIX: the dlerror() text, which names the symbol.
    assert.throws(() => lib.fixture_no_such_export, {
      name: "AttributeError",
      message: WINDOWS ? "function 'fixture_no_such_export' not found" : /fixture_no_such_export/,
    });
    assert.equal("fixture_no_such_export" in lib, false);
    assert.equal("fixture_scalar_i32" in lib, true);
  });

  it("test_attribute_functions_have_pointer_size", function () {
    const lib = new c.CDLL(FIXTURE);
    assert.equal(c.sizeof(lib.fixture_scalar_i32), c.sizeof(c.c_void_p));
    assert.equal(c.alignment(lib.fixture_scalar_i32), c.alignment(c.c_void_p));
  });
  it("test_dunder_names_are_not_looked_up_as_exports", function () {
    const lib = new c.CDLL(FIXTURE);
    assert.equal("__fixture_scalar_i32__" in lib, false);
    assert.equal("__then__" in lib, false);
  });

  it("test_attribute_access_is_cached_and_item_access_is_not", function () {
    const lib = new c.CDLL(FIXTURE);
    assert.equal(lib.fixture_scalar_i32, lib.fixture_scalar_i32);
    const first = lib.__getitem__("fixture_scalar_i32");
    assert.notEqual(first, lib.__getitem__("fixture_scalar_i32"));
    assert.notEqual(first, lib.fixture_scalar_i32);
    first.argtypes = [c.c_int32];
    assert.equal(first(-9), -9);
  });

  it("test_item_access_to_missing_export_raises_attribute_error", function () {
    const lib = new c.CDLL(FIXTURE);
    assert.throws(() => lib.__getitem__("fixture_no_such_export"), { name: "AttributeError" });
  });

  it("test_item_access_reaches_export_named_like_a_member", function () {
    const lib = new c.CDLL(FIXTURE);
    const func = lib.__getitem__("func");
    func.argtypes = [c.c_int32];
    func.restype = c.c_int32;
    assert.equal(func(5), 15);
  });

  it("test_functions_looked_up_by_name_have_a_name", function () {
    const lib = new c.CDLL(FIXTURE);
    assert.equal(lib.fixture_scalar_i32.__name__, "fixture_scalar_i32");
    assert.equal(lib.__getitem__("fixture_scalar_i32").__name__, "fixture_scalar_i32");
    assert.throws(() => lib.__getitem__(1.5), { name: "TypeError", message: "function name must be string, bytes object or integer" });
    assert.throws(() => lib.__getitem__(null), { name: "TypeError", message: "function name must be string, bytes object or integer" });
  });

  it("test_signature_attributes_are_validated", function () {
    const f = new c.CDLL(FIXTURE).fixture_scalar_i32;
    f.argtypes = [c.c_int32];
    f.restype = c.c_int32;
    assert.throws(() => (f.argtypes = [null]), { name: "TypeError", message: "item 1 in _argtypes_ has no from_param method" });
    assert.throws(() => (f.argtypes = [c.c_int32, "x"]), { name: "TypeError", message: "item 2 in _argtypes_ has no from_param method" });
    assert.throws(() => (f.argtypes = 5), { name: "TypeError", message: "_argtypes_ must be a sequence of types" });
    assert.throws(() => (f.restype = "x"), { name: "TypeError", message: "restype must be a type, a callable, or None" });
    assert.throws(() => (f.errcheck = 5), { name: "TypeError", message: "the errcheck attribute must be callable" });
    assert.equal(f(-3), -3);
  });

  it("test_library_load_errors", { skip: !WINDOWS && "Windows only" }, function () {
    assert.throws(() => new c.CDLL(""), { message: /^\[WinError 87\] / });
    assert.throws(() => new c.CDLL("nope_does_not_exist.dll"), {
      message: "Could not find module 'nope_does_not_exist.dll' (or one of its dependencies). Try using the full path with constructor syntax.",
    });
  });

  it("test_item_access_by_ordinal", { skip: !WINDOWS && "Windows only" }, function () {
    const lib = new c.CDLL(FIXTURE);
    const first = lib.__getitem__(1);
    assert.equal("__name__" in first, false);
    assert.equal(c.cast(first, c.c_void_p).value, c.cast(lib.__getitem__(true), c.c_void_p).value);
    assert.throws(() => lib.__getitem__(-1), { name: "AttributeError", message: "function ordinal 65535 not found" });
    assert.throws(() => lib.__getitem__(70000), { name: "AttributeError", message: "function ordinal 4464 not found" });
  });

  it("test_library_from_handle_has_no_name", function () {
    const lib = new c.CDLL(FIXTURE);
    assert.equal(lib._name, FIXTURE);
    const alias = new c.CDLL(null, { handle: lib._handle });
    assert.equal(alias._name, null);
    assert.equal(alias._handle, lib._handle);
  });

  it("test_zero_handle_is_kept", function () {
    assert.equal(new c.CDLL(null, { handle: 0 })._handle, 0n);
  });

  it("test_negative_handle_is_accepted", function () {
    assert.equal(new c.CDLL(null, { handle: -1 })._name, null);
    assert.equal(new c.CDLL(null, { handle: -1 })._handle, -1n);
    for (const handle of [2n ** 64n, -(2n ** 63n) - 1n]) {
      assert.throws(() => new c.CDLL(null, { handle }).fixture_scalar_i32, { name: "RangeError", message: "could not convert the _handle attribute to a pointer" });
    }
  });

  it("test_embedded_null_in_name_raises_value_error", function () {
    // A name without separators: Windows makes a path absolute first.
    const message = WINDOWS ? "embedded null character" : "embedded null byte";
    assert.throws(() => new c.CDLL("ctypes_test_fixture\0"), { name: "RangeError", message });
  });

  it("test_in_dll_missing_symbol_raises_value_error", function () {
    const lib = new c.CDLL(FIXTURE);
    // POSIX: the dlerror() text, which names the symbol.
    assert.throws(() => c.c_int32.in_dll(lib, "fixture_no_such_symbol"), {
      name: "RangeError",
      message: WINDOWS ? "symbol 'fixture_no_such_symbol' not found" : /fixture_no_such_symbol/,
    });
  });
});
