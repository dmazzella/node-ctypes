import assert from "node:assert/strict";
import path from "node:path";
import { describe, it } from "node:test";
import { CDLL, CFUNCTYPE, WinDLL, addressof, c_int, c_void_p, cdll, windll, find_library } from "node-ctypes";
import { FIXTURE, LIBC } from "../_support.js";

const libcName = find_library("c") || LIBC;

describe("LoaderTest", function () {
  const unknowndll = "xxrandomnamexx";

  it("test_load", function (t) {
    if (!libcName) {
      t.skip("could not find library to load");
      return;
    }
    new CDLL(libcName);
    new CDLL(path.basename(libcName));
    assert.throws(() => new CDLL(unknowndll), Error);
  });

  it("test_load_version", function (t) {
    if (!libcName || path.basename(libcName) !== "libc.so.6") {
      t.skip("wrong libc path for test");
      return;
    }
    cdll.LoadLibrary("libc.so.6");
    assert.throws(() => cdll.LoadLibrary("libc.so.9"), Error);
    assert.throws(() => cdll.LoadLibrary(unknowndll), Error);
  });

  it("test_find", function (t) {
    let found = false;
    for (const name of ["c", "m"]) {
      const lib = find_library(name);
      if (lib) {
        found = true;
        cdll.LoadLibrary(lib);
        new CDLL(lib);
      }
    }
    if (!found) {
      t.skip("Could not find c and m libraries");
    }
  });

  it("test_load_library", function (t) {
    if (process.platform !== "win32") {
      t.skip("test specific to Windows");
      return;
    }
    assert.ok(windll.kernel32.GetModuleHandleW !== undefined);
    assert.ok(windll["kernel32"].GetModuleHandleW !== undefined);
    assert.ok(windll.LoadLibrary("kernel32").GetModuleHandleW !== undefined);
    assert.ok(new WinDLL("kernel32").GetModuleHandleW !== undefined);
    assert.throws(() => windll.LoadLibrary("kernel32\0"), RangeError);
  });

  it("test_load_hasattr", function (t) {
    if (process.platform !== "win32") {
      t.skip("test specific to Windows");
      return;
    }
    assert.throws(() => windll.test, Error);
  });

  it("test_handle_and_name", function (t) {
    if (!libcName) {
      t.skip("could not find library to load");
      return;
    }
    const lib = new CDLL(libcName);
    assert.equal(lib._name, libcName);
    assert.equal(typeof lib._handle, "bigint");
    assert.ok(lib._handle > 0n);
    const alias = new CDLL(libcName, { handle: lib._handle });
    assert.equal(alias._handle, lib._handle);
    assert.equal(alias._name, libcName);
    assert.equal(alias.abs(-7), 7);
    alias.close();
    lib.close();
  });

  it("test_load_ordinal_functions", { skip: process.platform !== "win32" && "test specific to Windows" }, function () {
    const dll = new WinDLL(FIXTURE);
    try {
      // lib[1] is lib.__getitem__(1): a JS property key is a string (guides/python.md#language-adaptations).
      const funcOrd = dll.__getitem__(1);
      const funcName = dll.fixture_ordinal_1;
      const aOrd = addressof(funcOrd);
      const aName = addressof(funcName);
      const fOrdAddr = c_void_p.from_address(aOrd).value;
      const fNameAddr = c_void_p.from_address(aName).value;
      assert.equal(fOrdAddr, fNameAddr);
      assert.equal(CFUNCTYPE(c_int, c_int)([1, dll])(41), 42);
      assert.throws(() => dll.__getitem__(9999), Error);
    } finally {
      dll.close();
    }
  });
});
