import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as c from "node-ctypes";
import { FIXTURE } from "../_support.js";

describe("TestDataModel", function () {
  it("test_size_and_long_type_aliases", function () {
    if (c.sizeof(c.c_void_p) === 8) {
      assert.strictEqual(c.c_size_t, c.c_uint64);
      assert.strictEqual(c.c_ssize_t, c.c_int64);
    } else {
      assert.strictEqual(c.c_size_t, c.c_uint32);
      assert.strictEqual(c.c_ssize_t, c.c_int32);
    }
    if (c.sizeof(c.c_long) === 8) {
      assert.strictEqual(c.c_long, c.c_int64);
      assert.strictEqual(c.c_ulong, c.c_uint64);
    }
  });

  it("test_unsigned_long_pointer_parameter_follows_data_model", function () {
    const f = new c.CDLL(FIXTURE).fixture_address;
    f.argtypes = [c.POINTER(c.c_ulong)];
    f.restype = c.c_size_t;
    if (c.sizeof(c.c_long) === 4) {
      // LLP64: c_uint32 (UINT) and c_ulong (DWORD) are the same type.
      const u = new c.c_uint32(7);
      assert.strictEqual(f(c.byref(u)), c.addressof(u));
      assert.strictEqual(f(c.pointer(u)), c.addressof(u));
      assert.throws(() => f(c.byref(new c.c_int32(7))), c.ArgumentError);
    } else {
      // LP64: c_ulong is c_uint64.
      const u64 = new c.c_uint64(7n);
      assert.strictEqual(f(c.byref(u64)), c.addressof(u64));
      assert.throws(() => f(c.byref(new c.c_uint32(7))), c.ArgumentError);
    }
  });
});
