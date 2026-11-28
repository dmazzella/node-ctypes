import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import * as c from "node-ctypes";
import { FIXTURE } from "../_support.js";

const WINDOWS = process.platform === "win32";

class Boxed {
  constructor(value) {
    this.value = value;
  }
}

describe("TestRestype", function () {
  let lib;
  beforeEach(function () {
    lib = new c.CDLL(FIXTURE);
  });

  it("test_callable_restype_receives_int_result", function () {
    const f = lib.fixture_scalar_i32;
    f.argtypes = [c.c_int32];
    f.restype = (n) => `val:${n}`;
    assert.strictEqual(f(42), "val:42");
  });

  it("test_class_restype_is_constructed_from_result", function () {
    const f = lib.fixture_scalar_i32;
    f.argtypes = [c.c_int32];
    f.restype = Boxed;
    const result = f(-4);
    assert.ok(result instanceof Boxed);
    assert.equal(result.value, -4);
  });

  it("test_byte_swapped_restype", function () {
    const f = lib.fixture_scalar_i32;
    f.argtypes = [c.c_int32];
    f.restype = c.c_int32.__ctype_be__;
    assert.equal(f(1), 16777216);
    assert.equal(f(0x01020304), 67305985);
    const g = lib.fixture_scalar_i64;
    g.argtypes = [c.c_int64];
    g.restype = c.c_int64.__ctype_be__;
    assert.equal(g(1), 72057594037927936n);
  });
});

// PyErr_SetFromWindowsErr drops trailing blanks and dots.
const systemText = (code) => c.FormatError(code).replace(/[\x00-\x20.]+$/, "");

describe("TestHResultRestype", { skip: !WINDOWS && "HRESULT is a Windows ctypes type" }, function () {
  it("test_failure_raises_os_error_with_system_text", function () {
    const f = new c.CDLL(FIXTURE).fixture_scalar_i32;
    f.argtypes = [c.c_int32];
    f.restype = c.HRESULT;
    assert.throws(
      () => f(-2147024809),
      (error) => {
        assert.equal(error.winerror, -2147024809);
        assert.equal(error.errno, 22);
        assert.equal(error.strerror, systemText(-2147024809));
        assert.equal(error.filename, null);
        assert.equal(error.message, `[WinError -2147024809] ${error.strerror}`);
        return true;
      },
    );
  });

  it("test_failure_without_system_text", function () {
    const f = new c.CDLL(FIXTURE).fixture_scalar_i32;
    f.argtypes = [c.c_int32];
    f.restype = c.HRESULT;
    assert.throws(() => f(-1), { winerror: -1, strerror: "Windows Error 0xffffffff", message: "[WinError -1] Windows Error 0xffffffff" });
  });
});
