import assert from "node:assert/strict";
import os from "node:os";
import { describe, it } from "node:test";
import { CDLL, WinDLL, c_char_p, c_int, c_wchar_p, get_errno, get_last_error, set_errno, set_last_error } from "node-ctypes";
import { LIBC } from "../_support.js";

describe("Test", function () {
  it("test_open", { skip: process.platform === "win32" && "errno belongs to each C runtime on Windows" }, function () {
    const libc = new CDLL(LIBC, { use_errno: true });
    const libcOpen = process.platform === "win32" ? libc["_open"] : libc["open"];
    libcOpen.argtypes = [c_char_p, c_int];
    libcOpen.restype = c_int;

    assert.equal(libcOpen(Buffer.from(""), 0), -1);
    assert.equal(get_errno(), os.constants.errno.ENOENT);

    assert.equal(set_errno(32), os.constants.errno.ENOENT);
    assert.equal(get_errno(), 32);
    const libcNoErrno = new CDLL(LIBC, { use_errno: false });
    const fn2 = process.platform === "win32" ? libcNoErrno["_open"] : libcNoErrno["open"];
    fn2.argtypes = [c_char_p, c_int];
    assert.equal(fn2(Buffer.from(""), 0), -1);
    assert.equal(get_errno(), 32);
    assert.equal(set_errno(0), 32);
    assert.equal(get_errno(), 0);
  });

  it("test_GetLastError", { skip: process.platform !== "win32" && "Test specific to Windows" }, function () {
    const dll = new WinDLL("kernel32", { use_last_error: true });
    const GetModuleHandle = dll.GetModuleHandleW;
    GetModuleHandle.argtypes = [c_wchar_p];
    assert.equal(GetModuleHandle("foo"), 0);
    assert.equal(get_last_error(), 126);
    assert.equal(set_last_error(0), 126);
  });
});
