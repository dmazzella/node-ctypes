import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { POINTER, cast, c_int16, wintypes } from "node-ctypes";

describe("WinTypesTest", function () {
  it("test_variant_bool", function () {
    for (const trueValue of [1, 32767, 32768, 65535, 65537]) {
      const truePtr = POINTER(c_int16)(new c_int16(trueValue));
      const value = cast(truePtr, POINTER(wintypes.VARIANT_BOOL));
      assert.equal(value.contents.value, true);

      const vb = new wintypes.VARIANT_BOOL();
      assert.equal(vb.value, false);
      vb.value = true;
      assert.equal(vb.value, true);
      vb.value = trueValue;
      assert.equal(vb.value, true);
    }

    for (const falseValue of [0, 65536, 262144, 2 ** 33]) {
      const falsePtr = POINTER(c_int16)(new c_int16(falseValue));
      const value = cast(falsePtr, POINTER(wintypes.VARIANT_BOOL));
      assert.equal(value.contents.value, false);
    }

    for (const setValue of [65536, 262144, 2 ** 33]) {
      const vb = new wintypes.VARIANT_BOOL();
      vb.value = setValue;
      assert.equal(vb.value, true);
    }
  });

  it("test_signedness", function () {
    for (const ctype of [wintypes.BYTE, wintypes.WORD, wintypes.DWORD, wintypes.BOOLEAN, wintypes.UINT, wintypes.ULONG]) {
      assert.ok(new ctype(-1).value > 0);
    }

    for (const ctype of [wintypes.BOOL, wintypes.INT, wintypes.LONG]) {
      assert.ok(new ctype(-1).value < 0);
    }
  });
});
