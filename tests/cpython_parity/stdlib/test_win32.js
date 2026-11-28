import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CDLL, FormatError, POINTER, Structure, WinError, byref, c_char, c_int, c_long, c_void_p, create_string_buffer, memmove, memset, pointer, sizeof, string_at, windll, wintypes, wstring_at } from "node-ctypes";
import { FIXTURE } from "../_support.js";

describe("FunctionCallTestCase", { skip: process.platform !== "win32" && "Windows-specific test" }, function () {
  it("test_SEH", function () {
    const kernel32 = windll.kernel32;
    assert.throws(() => kernel32.GetModuleHandleA(32), /exception: access violation reading 0x0+20/);
    assert.throws(() => string_at(32), /exception: access violation reading 0x0+20/);
    assert.throws(() => string_at(32, 4), /exception: access violation reading 0x0+20/);
    assert.throws(() => wstring_at(32), /exception: access violation reading 0x0+20/);
    assert.throws(() => wstring_at(32, 4), /exception: access violation reading 0x0+20/);
    assert.throws(() => memmove(32, Buffer.from("a"), 1), /exception: access violation writing 0x0+20/);
    assert.throws(() => memmove(create_string_buffer(4), 32, 1), /exception: access violation reading 0x0+20/);
    assert.throws(() => memset(32, 0, 1), /exception: access violation writing 0x0+20/);
  });

  it("test_noargs", function () {
    const user32 = windll.user32;
    user32.GetDesktopWindow();
  });
});

describe("ReturnStructSizesTestCase", function () {
  it("test_sizes", function () {
    const dll = new CDLL(FIXTURE);
    try {
      for (let i = 1; i <= 10; i++) {
        const fields = [];
        for (let k = 1; k <= i; k++) {
          fields.push([`f${k}`, c_char]);
        }
        class S extends Structure {
          static _fields_ = fields;
        }
        const f = dll[`TestSize${i}`];
        f.restype = S;
        const res = f();
        for (let idx = 0; idx < fields.length; idx++) {
          const value = res[fields[idx][0]];
          // `bytes` results are JS strings (guides/python.md#differences).
          const expected = String.fromCharCode(97 + idx);
          assert.equal(value, expected);
        }
      }
    } finally {
      dll.close();
    }
  });
});

describe("TestWintypes", function () {
  it("test_HWND", function () {
    assert.equal(sizeof(wintypes.HWND), sizeof(c_void_p));
  });

  it("test_PARAM", function () {
    assert.equal(sizeof(wintypes.WPARAM), sizeof(c_void_p));
    assert.equal(sizeof(wintypes.LPARAM), sizeof(c_void_p));
  });
});

describe("TestWinError", { skip: process.platform !== "win32" && "Windows-specific test" }, function () {
  it("test_winerror", function () {
    const ERROR_INVALID_PARAMETER = 87;
    const msg = FormatError(ERROR_INVALID_PARAMETER).trim();
    const e = WinError(ERROR_INVALID_PARAMETER);
    assert.equal(e.winerror, ERROR_INVALID_PARAMETER);
    assert.ok(e.message.includes(msg));
  });
});

describe("Structures", function () {
  it("test_struct_by_value", function () {
    class POINT extends Structure {
      static _fields_ = [
        ["x", c_long],
        ["y", c_long],
      ];
    }
    class RECT extends Structure {
      static _fields_ = [
        ["left", c_long],
        ["top", c_long],
        ["right", c_long],
        ["bottom", c_long],
      ];
    }

    const dll = new CDLL(FIXTURE);
    try {
      const pt = new POINT(15, 25);
      const left = c_long.in_dll(dll, "left");
      const top = c_long.in_dll(dll, "top");
      const right = c_long.in_dll(dll, "right");
      const bottom = c_long.in_dll(dll, "bottom");
      const rect = new RECT(left.value, top.value, right.value, bottom.value);
      const PointInRect = dll.PointInRect;
      PointInRect.argtypes = [POINTER(RECT), POINT];
      PointInRect.restype = c_int;
      assert.equal(PointInRect(byref(rect), pt), 1);

      const ReturnRect = dll.ReturnRect;
      ReturnRect.argtypes = [c_int, RECT, POINTER(RECT), POINT, RECT, POINTER(RECT), POINT, RECT];
      ReturnRect.restype = RECT;
      for (let i = 0; i < 4; i++) {
        const ret = ReturnRect(i, rect, pointer(rect), pt, rect, byref(rect), pt, rect);
        assert.equal(ret.left, left.value);
        assert.equal(ret.right, right.value);
        assert.equal(ret.top, top.value);
        assert.equal(ret.bottom, bottom.value);
      }

      assert.equal(PointInRect.argtypes[0], ReturnRect.argtypes[2]);
      assert.equal(PointInRect.argtypes[0], ReturnRect.argtypes[5]);
    } finally {
      dll.close();
    }
  });
});
