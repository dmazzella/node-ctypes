import assert from "node:assert/strict";
import path from "node:path";
import { describe, it } from "node:test";
import * as c from "node-ctypes";
import { FIXTURE } from "../_support.js";

const WINDOWS = process.platform === "win32";

describe("TestFindLibrary", function () {
  it("test_missing_library_returns_none", function () {
    assert.equal(c.find_library("nonexistent_ctypes_test_library_xyz"), null);
  });

  it("test_posix_library_names_return_none_on_windows", { skip: !WINDOWS && "Windows only" }, function () {
    for (const name of ["c", "m", "ssl", "crypt"]) {
      assert.equal(c.find_library(name), null, name);
    }
  });

  it("test_found_dll_is_absolute_path", { skip: !WINDOWS && "Windows only" }, function () {
    const name = c.find_library("kernel32");
    assert.ok(path.win32.isAbsolute(name));
    assert.equal(path.win32.basename(name).toLowerCase(), "kernel32.dll");
    assert.equal(c.find_library("kernel32.dll"), name);
  });

  it("test_dll_in_path_directory_is_found_and_loads", { skip: !WINDOWS && "Windows only" }, function () {
    const directory = path.dirname(FIXTURE);
    const saved = process.env.PATH;
    process.env.PATH = saved + path.delimiter + directory;
    let name;
    try {
      name = c.find_library("ctypes_test_fixture");
    } finally {
      process.env.PATH = saved;
    }
    assert.equal(name, path.win32.join(directory, "ctypes_test_fixture.dll"));
    const lib = new c.CDLL(name);
    const f = lib.fixture_scalar_i32;
    f.argtypes = [c.c_int32];
    f.restype = c.c_int32;
    assert.equal(f(-7), -7);
  });
});

describe("TestLibraryLoading", function () {
  it("test_none_name_requires_handle_on_windows", { skip: !WINDOWS && "Windows only" }, function () {
    for (const Loader of [c.CDLL, c.WinDLL, c.OleDLL]) {
      assert.throws(() => new Loader(null), { name: "TypeError", message: "LoadLibrary() argument 1 must be str, not None" });
    }
    const lib = new c.CDLL(FIXTURE);
    try {
      const view = new c.CDLL(null, { handle: lib._handle });
      assert.equal(view._handle, lib._handle);
      assert.equal(view._name, null);
    } finally {
      lib.close();
    }
  });
});
