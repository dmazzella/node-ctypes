// Windows-only func(), struct(), funcName, wintypes convenience aliases,
// and native-error helper paths (the error helpers throw on other platforms).
// All public Win32 scenarios are also paired in cpython_parity/platform/test_winapi.

import assert, { strictEqual, throws } from "node:assert";
import { describe, it, before, after } from "node:test";
import {
  WinDLL,
  byref,
  WinError,
  SetLastError,
  GetLastError,
  get_last_error,
  set_last_error,
  struct,
  wintypes,
  c_void,
  c_void_p,
  c_uint16,
  c_uint32,
  c_int32,
  c_int64,
  c_uint64,
  c_long,
  c_ulong,
  c_size_t,
  c_ssize_t,
  c_wchar_p,
} from "node-ctypes";

describe("Node wintypes convenience aliases", function () {
  // These convenience names do not exist in CPython 3.14/3.15 ctypes.wintypes.
  it("exposes the wintypes namespace as an object", function () {
    strictEqual(typeof wintypes, "object");
  });

  it("has additional 64-bit integer aliases", function () {
    strictEqual(wintypes.QWORD, c_uint64);
    strictEqual(wintypes.DWORDLONG, c_uint64);
    strictEqual(wintypes.LONGLONG, c_int64);
    strictEqual(wintypes.ULONGLONG, c_uint64);
  });

  it("has PVOID as a void-pointer alias", function () {
    strictEqual(wintypes.PVOID, c_void_p);
  });

  it("has additional pointer-sized integer aliases", function () {
    strictEqual(wintypes.LRESULT, c_ssize_t);
    strictEqual(wintypes.UINT_PTR, c_size_t);
    strictEqual(wintypes.LONG_PTR, c_ssize_t);
    strictEqual(wintypes.ULONG_PTR, c_size_t);
  });

  it("has registry convenience aliases", function () {
    strictEqual(wintypes.LSTATUS, c_long);
    strictEqual(wintypes.REGSAM, c_ulong);
  });
});

describe("Windows API", { skip: process.platform !== "win32" }, function () {
  let kernel32;
  let user32;

  before(function () {
    kernel32 = new WinDLL("kernel32.dll");
    user32 = new WinDLL("user32.dll");
  });

  after(function () {
    if (kernel32) kernel32.close();
    if (user32) user32.close();
  });

  describe("GetLastError / SetLastError", function () {
    it("should get and set last error", function () {
      SetLastError(126);
      strictEqual(GetLastError(), 126);

      SetLastError(123);
      strictEqual(GetLastError(), 123);

      // Signed like ctypes.GetLastError (c_int restype).
      SetLastError(0xdeadbeef);
      strictEqual(GetLastError(), 0xdeadbeef | 0);

      SetLastError(0);
      strictEqual(GetLastError(), 0);
    });

    it("SetLastError writes the system value, not the ctypes-private copy of get_last_error()", function () {
      set_last_error(9);
      try {
        SetLastError(126);
        strictEqual(GetLastError(), 126);
        strictEqual(get_last_error(), 9);
        SetLastError(0);
      } finally {
        set_last_error(0);
      }
    });
  });

  describe("SYSTEMTIME Structure", function () {
    it("should get local time using GetLocalTime", function () {
      const SYSTEMTIME = struct({
        wYear: c_uint16,
        wMonth: c_uint16,
        wDayOfWeek: c_uint16,
        wDay: c_uint16,
        wHour: c_uint16,
        wMinute: c_uint16,
        wSecond: c_uint16,
        wMilliseconds: c_uint16,
      });

      const GetLocalTime = kernel32.func("GetLocalTime", c_void, [c_void_p]);

      const st = SYSTEMTIME.create();
      GetLocalTime(byref(st)); // c_void_p takes an address, as in Python: byref(st)
      const time = SYSTEMTIME.toObject(st); // Reload from st (automatically uses st._buffer)

      assert(time.wYear >= 2020, "Year should be reasonable");
      assert(time.wMonth >= 1 && time.wMonth <= 12, "Month should be 1-12");
      assert(time.wDay >= 1 && time.wDay <= 31, "Day should be 1-31");
      assert(time.wHour >= 0 && time.wHour < 24, "Hour should be 0-23");
      assert(time.wMinute >= 0 && time.wMinute < 60, "Minute should be 0-59");
      assert(time.wSecond >= 0 && time.wSecond < 60, "Second should be 0-59");
    });
  });

  describe("MessageBoxW", function () {
    it("should define MessageBoxW (without calling it)", function () {
      const MessageBoxW = user32.func("MessageBoxW", c_int32, [c_void_p, c_wchar_p, c_wchar_p, c_uint32]);

      assert(typeof MessageBoxW === "function");
      assert(MessageBoxW.funcName === "MessageBoxW");

      // Don't actually call it - would show a dialog!
    });
  });
});

describe("Windows API helpers on other platforms", { skip: process.platform === "win32" && "non-Windows only" }, function () {
  it("GetLastError, SetLastError and WinError throw a Windows-only error", function () {
    throws(() => GetLastError(), /Windows only/);
    throws(() => SetLastError(1), /Windows only/);
    throws(() => WinError(), /Windows only/);
  });
});
