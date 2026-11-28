// Object conversion is a Node extension. As CPython, c_wchar arrays are
// rejected in non-native-endian containers.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as c from "node-ctypes";

describe("Node endian object conversion, wide strings and mirrored buffers", function () {
  for (const [name, Base] of [
    ["structure", c.BigEndianStructure],
    ["union", c.BigEndianUnion],
  ]) {
    it(`${name} reads, writes and serializes primitive arrays without changing the shared type`, function () {
      const A = c.array(c.c_uint16, 2);
      class BE extends Base {
        static _fields_ = [["values", A]];
      }
      class LE extends c.Structure {
        static _fields_ = [["values", A]];
      }
      const value = new BE();
      value.values = [0x1122, 0x3344];
      assert.equal(value._buffer.toString("hex"), "11223344");
      assert.deepEqual([...value.values], [0x1122, 0x3344]);
      assert.deepEqual([...value.toObject().values], [0x1122, 0x3344]);
      if (name === "union") {
        value.toObject().values = [0x1122, 0x3344];
        assert.equal(value._buffer.toString("hex"), "11223344");
      }
      value.values[1] = 0x5566;
      assert.equal(value._buffer.toString("hex"), "11225566");
      const little = new LE();
      little.values = [0x1122, 0x3344];
      assert.equal(little._buffer.toString("hex"), "22114433");
      assert.equal(A(0x1122, 0x3344)._buffer.toString("hex"), "22114433");
      assert.equal(c.array(c.c_uint16, 2), A);
    });

    it(`${name} swaps floats including mirrored memory and rejects wide strings`, function () {
      class Floats extends Base {
        static _fields_ = [["values", c.array(c.c_float, 2)]];
      }
      const source = Buffer.alloc(8);
      const value = Floats.from_address(c.addressof(source));
      value.values = [1.5, -2.25];
      assert.equal(source.toString("hex"), "3fc00000c0100000");
      source.writeFloatBE(3.5, 4);
      assert.deepEqual([...value.values], [1.5, 3.5]);
      class Wide extends Base {
        static _fields_ = [["text", c.array(c.c_wchar, 3)]];
      }
      assert.throws(() => c.sizeof(Wide), { name: "TypeError", message: /This type does not support other endian: <class 'ctypes.c_wchar'>/ });
    });
  }

  it("struct() and union() with swapped: true reject types without a big-endian form", function () {
    assert.throws(() => c.struct({ p: c.c_void_p }, { swapped: true }), /does not support other endian/);
    assert.throws(() => c.union({ p: c.POINTER(c.c_int32) }, { swapped: true }), /does not support other endian/);
    class X extends c.SimpleCData {
      static _size = 4;
      static _type = c.c_uint32._type;
      static _reader = (buf, off) => buf.readUInt32LE(off);
      static _writer = (buf, off, v) => buf.writeUInt32LE(v, off);
    }
    if (X._readerBE === undefined) {
      assert.throws(() => c.struct({ a: X }, { swapped: true }), /does not support other endian/);
    }
  });

  it("c_long.__ctype_be__ is the big-endian variant of the integer type of the same size", function () {
    const be = c.c_long.__ctype_be__;
    assert.equal(be, c.sizeof(c.c_long) === 4 ? c.c_int32.__ctype_be__ : c.c_int64.__ctype_be__);
    assert.equal(typeof new be(1).value, c.sizeof(c.c_long) === 4 ? "number" : "bigint");
  });
});
