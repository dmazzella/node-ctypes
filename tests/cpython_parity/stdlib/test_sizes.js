import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SIZEOF_TIME_T, c_int8, c_int16, c_int32, c_int64, c_size_t, c_ssize_t, c_time_t, c_uint8, c_uint16, c_uint32, c_uint64, c_void_p, sizeof } from "node-ctypes";

describe("SizesTestCase", function () {
  it("test_8", function () {
    assert.equal(1, sizeof(c_int8));
    assert.equal(1, sizeof(c_uint8));
  });

  it("test_16", function () {
    assert.equal(2, sizeof(c_int16));
    assert.equal(2, sizeof(c_uint16));
  });

  it("test_32", function () {
    assert.equal(4, sizeof(c_int32));
    assert.equal(4, sizeof(c_uint32));
  });

  it("test_64", function () {
    assert.equal(8, sizeof(c_int64));
    assert.equal(8, sizeof(c_uint64));
  });

  it("test_size_t", function () {
    assert.equal(sizeof(c_void_p), sizeof(c_size_t));
  });

  it("test_ssize_t", function () {
    assert.equal(sizeof(c_void_p), sizeof(c_ssize_t));
  });

  it("test_time_t", function () {
    assert.equal(sizeof(c_time_t), SIZEOF_TIME_T);
  });
});
