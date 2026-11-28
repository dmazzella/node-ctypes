import assert from "node:assert/strict";
import os from "node:os";
import { describe, it } from "node:test";
import { BigEndianStructure, LittleEndianStructure, Structure, c_byte, c_double, c_float, c_int, c_long, c_longlong, c_short, c_uint, c_ulong, c_ulonglong, c_ushort } from "node-ctypes";

const SwappedStructure = os.endianness() === "LE" ? BigEndianStructure : LittleEndianStructure;

const types = [c_short, c_int, c_long, c_longlong, c_float, c_double, c_ushort, c_uint, c_ulong, c_ulonglong];

const structures = types.map(
  (typ) =>
    class X extends Structure {
      static _pack_ = 1;
      static _layout_ = "ms";
      static _fields_ = [
        ["pad", c_byte],
        ["value", typ],
      ];
    },
);

const byteswappedStructures = types.map(
  (typ) =>
    class Y extends SwappedStructure {
      static _pack_ = 1;
      static _layout_ = "ms";
      static _fields_ = [
        ["pad", c_byte],
        ["value", typ],
      ];
    },
);

describe("TestStructures", function () {
  it("test_native", function () {
    for (const typ of structures) {
      assert.equal(typ.value.offset, 1);
      const o = new typ();
      o.value = 4;
      assert.equal(Number(o.value), 4);
    }
  });

  it("test_swapped", function () {
    for (const typ of byteswappedStructures) {
      assert.equal(typ.value.offset, 1);
      const o = new typ();
      o.value = 4;
      assert.equal(Number(o.value), 4);
    }
  });
});
