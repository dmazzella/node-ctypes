import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import * as c from "node-ctypes";
const w = c.wintypes;

describe("TestWindowsAPI", function () {
  let kernel32, user32;
  before(() => {
    if (process.platform === "win32") {
      kernel32 = new c.WinDLL("kernel32");
      user32 = new c.WinDLL("user32");
    }
  });
  after(() => {
    kernel32?.close();
    user32?.close();
  });

  it("test_get_set_last_error", { skip: process.platform !== "win32" && "Windows only" }, function () {
    for (const value of [0, 123, 5]) {
      c.set_last_error(value);
      assert.equal(c.get_last_error(), value);
    }
  });
  it("test_last_error_is_a_signed_c_int", { skip: process.platform !== "win32" && "Windows only" }, function () {
    const old = c.set_last_error(-2147024891);
    try {
      assert.equal(c.get_last_error(), -2147024891);
      assert.equal(c.set_last_error(-(2 ** 31)), -2147024891);
      for (const value of [0x80070005, 2 ** 31, -(2 ** 31) - 1, 2n ** 64n]) {
        assert.throws(() => c.set_last_error(value), { name: "RangeError", message: "Python int too large to convert to C long" });
      }
      assert.equal(c.get_last_error(), -(2 ** 31));
      assert.throws(() => c.set_last_error(1.5), { name: "TypeError", message: "'float' object cannot be interpreted as an integer" });
      assert.throws(() => c.set_last_error(null), { name: "TypeError", message: "'NoneType' object cannot be interpreted as an integer" });
    } finally {
      c.set_last_error(old);
    }
  });
  it("test_native_get_set_last_error", { skip: process.platform !== "win32" && "Windows only" }, function () {
    const setError = kernel32.SetLastError;
    setError.argtypes = [c.c_uint32];
    setError.restype = null;
    const getError = kernel32.GetLastError;
    getError.argtypes = [];
    getError.restype = c.c_uint32;
    for (const value of [126, 123, 0xdeadbeef, 0]) {
      setError(value);
      assert.equal(getError(), value);
    }
  });
  it("test_get_module_handle", { skip: process.platform !== "win32" && "Windows only" }, function () {
    const fn = kernel32.GetModuleHandleW;
    fn.argtypes = [w.LPCWSTR];
    fn.restype = w.HMODULE;
    const handle = fn("kernel32.dll");
    assert.notEqual(handle, null);
    assert.notEqual(handle, 0n);
  });
  it("test_get_module_handle_nonexistent", { skip: process.platform !== "win32" && "Windows only" }, function () {
    const fn = kernel32.GetModuleHandleW;
    fn.argtypes = [w.LPCWSTR];
    fn.restype = w.HMODULE;
    fn.errcheck = null;
    assert.equal(fn("NonExistentModule99999.dll"), null);
  });
  it("test_get_current_process_id", { skip: process.platform !== "win32" && "Windows only" }, function () {
    const fn = kernel32.GetCurrentProcessId;
    fn.argtypes = [];
    fn.restype = w.DWORD;
    const pid = fn();
    assert.ok(pid > 0n);
    assert.equal(pid, BigInt(process.pid));
  });
  it("test_get_current_thread_id", { skip: process.platform !== "win32" && "Windows only" }, function () {
    const fn = kernel32.GetCurrentThreadId;
    fn.argtypes = [];
    fn.restype = w.DWORD;
    assert.ok(fn() > 0n);
  });
  it("test_get_tick_count", { skip: process.platform !== "win32" && "Windows only" }, async function () {
    const fn = kernel32.GetTickCount;
    fn.argtypes = [];
    fn.restype = w.DWORD;
    const first = fn();
    assert.ok(first > 0n);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.ok(fn() >= first);
  });
  it("test_systemtime_structure", { skip: process.platform !== "win32" && "Windows only" }, function () {
    class SYSTEMTIME extends c.Structure {
      static _fields_ = [
        ["wYear", w.WORD],
        ["wMonth", w.WORD],
        ["wDayOfWeek", w.WORD],
        ["wDay", w.WORD],
        ["wHour", w.WORD],
        ["wMinute", w.WORD],
        ["wSecond", w.WORD],
        ["wMilliseconds", w.WORD],
      ];
    }
    const fn = kernel32.GetLocalTime;
    fn.argtypes = [c.POINTER(SYSTEMTIME)];
    fn.restype = null;
    const time = new SYSTEMTIME();
    fn(c.byref(time));
    assert.ok(time.wYear >= 2020);
    assert.ok(time.wMonth >= 1 && time.wMonth <= 12);
    assert.ok(time.wDay >= 1 && time.wDay <= 31);
    assert.ok(time.wHour >= 0 && time.wHour < 24);
    assert.ok(time.wMinute >= 0 && time.wMinute < 60);
    assert.ok(time.wSecond >= 0 && time.wSecond < 60);
  });
  it("test_virtual_alloc_free", { skip: process.platform !== "win32" && "Windows only" }, function () {
    const allocate = kernel32.VirtualAlloc;
    allocate.argtypes = [c.c_void_p, c.c_size_t, w.DWORD, w.DWORD];
    allocate.restype = c.c_void_p;
    const free = kernel32.VirtualFree;
    free.argtypes = [c.c_void_p, c.c_size_t, w.DWORD];
    free.restype = c.c_int32;
    const pointer = allocate(null, 4096, 0x1000 | 0x2000, 0x04);
    assert.notEqual(pointer, null);
    assert.notEqual(pointer, 0n);
    assert.notEqual(free(pointer, 0, 0x8000), 0);
  });
  it("test_wide_strings", { skip: process.platform !== "win32" && "Windows only" }, function () {
    const fn = kernel32.GetEnvironmentVariableW;
    fn.argtypes = [w.LPCWSTR, w.LPWSTR, w.DWORD];
    fn.restype = w.DWORD;
    const buffer = c.create_unicode_buffer(1024);
    const length = fn("TEMP", buffer, 1024);
    assert.ok(length > 0n);
    assert.ok(buffer.value.length > 0);
    assert.ok(buffer.value.includes("\\"));
    assert.equal(c.wstring_at(buffer), buffer.value);
  });
  it("test_message_box_definition", { skip: process.platform !== "win32" && "Windows only" }, function () {
    const fn = user32.MessageBoxW;
    fn.argtypes = [c.c_void_p, w.LPCWSTR, w.LPCWSTR, c.c_uint32];
    fn.restype = c.c_int32;
    assert.equal(typeof fn, "function");
  });
  it("test_get_computer_name", { skip: process.platform !== "win32" && "Windows only" }, function () {
    const fn = kernel32.GetComputerNameW;
    fn.argtypes = [w.LPWSTR, c.POINTER(w.DWORD)];
    fn.restype = w.BOOL;
    const buffer = c.create_unicode_buffer(256);
    const size = new w.DWORD(256);
    assert.notEqual(fn(buffer, c.byref(size)), 0n);
    assert.ok(buffer.value.length > 0);
    assert.equal(c.wstring_at(buffer), buffer.value);
  });
  it("test_errcheck_with_windows_api", { skip: process.platform !== "win32" && "Windows only" }, function () {
    const fn = kernel32.GetModuleHandleW;
    fn.argtypes = [w.LPCWSTR];
    fn.restype = w.HMODULE;
    const checked = [];
    fn.errcheck = (result) => {
      checked.push(true);
      if (result === null || result === 0n) throw c.WinError(c.get_last_error());
      return result;
    };
    try {
      const handle = fn("kernel32.dll");
      assert.ok(checked.length);
      assert.notEqual(handle, null);
      assert.notEqual(handle, 0n);
      checked.length = 0;
      assert.throws(() => fn("NonExistentModule99999.dll"), Error);
      assert.ok(checked.length);
    } finally {
      fn.errcheck = null;
    }
  });
});

describe("TestSystemLastError", { skip: process.platform !== "win32" && "Windows only" }, function () {
  let setError;
  let closeHandle;
  beforeEach(function () {
    const k = new c.WinDLL("kernel32");
    setError = k.SetLastError;
    setError.argtypes = [c.c_uint32];
    setError.restype = null;
    closeHandle = k.CloseHandle;
    closeHandle.argtypes = [c.c_void_p];
    closeHandle.restype = c.c_int;
  });
  afterEach(function () {
    c.set_last_error(0);
  });

  it("test_getlasterror_reads_system_value", function () {
    c.set_last_error(5);
    setError(87);
    assert.equal(c.GetLastError(), 87);
    assert.equal(c.get_last_error(), 5);
  });
  it("test_winerror_default_uses_system_last_error", function () {
    c.set_last_error(87);
    setError(5);
    const e = c.WinError();
    assert.equal(e.winerror, 5);
    assert.equal(e.strerror, c.FormatError(5));
    assert.equal(c.get_last_error(), 87);
  });
  it("test_formaterror_default_uses_system_last_error", function () {
    c.set_last_error(5);
    setError(0);
    assert.equal(c.FormatError(), c.FormatError(0));
  });
  // The first native call of a new function must not overwrite the system
  // last error after it returns.
  it("test_failed_call_sets_system_last_error", function () {
    closeHandle(0x1234n);
    assert.equal(c.WinError().winerror, 6);
    closeHandle(0x1234n);
    assert.equal(c.GetLastError(), 6);
  });
  it("test_high_bit_system_last_error_is_signed", function () {
    setError(0x80070005);
    assert.equal(c.GetLastError(), -0x7ff8fffb);
    setError(0x80070005);
    const e = c.WinError();
    assert.equal(e.winerror, -0x7ff8fffb);
    assert.equal(e.errno, 13); // EACCES: FACILITY_WIN32 HRESULT of ERROR_ACCESS_DENIED
    assert.equal(e.strerror, c.FormatError(5));
    assert.ok(e.message.startsWith("[WinError -2147024891] "));
    setError(0x80070005);
    assert.equal(c.FormatError(), c.FormatError(-0x7ff8fffb));
  });
});

describe("TestWinError", function () {
  it("test_fields", { skip: process.platform !== "win32" && "Windows only" }, function () {
    const error = c.WinError(2);
    assert.equal(error.winerror, 2);
    assert.equal(error.errno, 2);
    assert.equal(typeof error.strerror, "string");
    assert.ok(error.message.startsWith("[WinError 2] "));
    assert.equal(c.WinError(5).errno, 13);
    assert.equal(c.WinError(87, "bad").strerror, "bad");
  });
  it("test_formaterror_strips_trailing_whitespace", { skip: process.platform !== "win32" && "Windows only" }, function () {
    for (const code of [5, 87, 334, 360, 445]) {
      const message = c.FormatError(code);
      assert.equal(message, message.trimEnd());
      assert.equal(c.WinError(code).strerror, message);
    }
  });
  it("test_formaterror_unknown_code_has_no_description", { skip: process.platform !== "win32" && "Windows only" }, function () {
    assert.equal(c.FormatError(0x12345), "<no description>");
  });
  it("test_error_code_must_fit_c_long", { skip: process.platform !== "win32" && "Windows only" }, function () {
    const overflow = { name: "RangeError", message: "Python int too large to convert to C long" };
    for (const code of [0x8000500d, -(2 ** 31) - 1, 2n ** 40n]) {
      assert.throws(() => c.WinError(code), overflow);
      assert.throws(() => c.WinError(code, "x"), overflow);
      assert.throws(() => c.FormatError(code), overflow);
    }
    assert.equal(c.WinError(-0x7fffaff3).winerror, -0x7fffaff3);
    assert.equal(c.WinError(2 ** 31 - 1).winerror, 2 ** 31 - 1);
    assert.throws(() => c.FormatError(1.5), { name: "TypeError", message: "'float' object cannot be interpreted as an integer" });
  });
  it("test_zero_code_formats_the_system_last_error", { skip: process.platform !== "win32" && "Windows only" }, function () {
    const setError = new c.WinDLL("kernel32.dll").SetLastError;
    setError.argtypes = [c.c_uint32];
    setError.restype = null;
    setError(5);
    assert.equal(c.FormatError(0), c.FormatError(5));
    setError(5);
    const error = c.WinError(0);
    assert.equal(error.winerror, 0);
    assert.equal(error.strerror, c.FormatError(5));
    assert.throws(() => c.FormatError(null), { name: "TypeError", message: "'NoneType' object cannot be interpreted as an integer" });
    assert.equal(c.WinError(5).filename, null);
    assert.equal(c.WinError(5).filename2, null);
  });
});
