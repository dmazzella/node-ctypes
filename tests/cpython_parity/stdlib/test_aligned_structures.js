import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ARRAY, BigEndianStructure, BigEndianUnion, LittleEndianStructure, LittleEndianUnion, Structure, Union, alignment, c_byte, c_char, c_ubyte, c_uint16, c_uint32, sizeof } from "node-ctypes";
import { bytes } from "../_support.js";

function packUInt32(val, be) {
  const b = Buffer.alloc(4);
  if (be) b.writeUInt32BE(val, 0);
  else b.writeUInt32LE(val, 0);
  return b;
}

describe("TestAlignedStructures", function () {
  it("test_aligned_string", function () {
    for (const [base, be] of [
      [LittleEndianStructure, false],
      [BigEndianStructure, true],
    ]) {
      const data = Buffer.alloc(32);
      if (be) data.writeInt32BE(7, 0);
      else data.writeInt32LE(7, 0);
      data.write("hello world!", 16, "ascii");

      class Aligned extends base {
        static _align_ = 16;
        static _fields_ = [["value", ARRAY(c_char, 12)]];
      }
      class Main extends base {
        static _fields_ = [
          ["first", c_uint32],
          ["string", Aligned],
        ];
      }

      const main = Main.from_buffer(data);
      assert.equal(main.first, 7);
      // guides/python.md#differences: `bytes` results are JS strings.
      assert.equal(main.string.value, "hello world!");
      assert.deepEqual(bytes(main.string), Buffer.from("hello world!\0\0\0\0"));
      assert.equal(Main.string.offset, 16);
      assert.equal(Main.string.size, 16);
      assert.equal(alignment(main.string), 16);
      assert.equal(alignment(main), 16);
    }
  });

  it("test_aligned_structures", function () {
    for (const [base, data] of [
      [LittleEndianStructure, Buffer.from([1, 0, 0, 0, 1, 0, 0, 0, 7, 0, 0, 0])],
      [BigEndianStructure, Buffer.from([1, 0, 0, 0, 1, 0, 0, 0, 7, 0, 0, 0])],
    ]) {
      class SomeBools extends base {
        static _align_ = 4;
        static _fields_ = [
          ["bool1", c_ubyte],
          ["bool2", c_ubyte],
        ];
      }
      class Main extends base {
        static _fields_ = [
          ["x", c_ubyte],
          ["y", SomeBools],
          ["z", c_ubyte],
        ];
      }

      const main = Main.from_buffer(data);
      assert.equal(alignment(SomeBools), 4);
      assert.equal(alignment(main), 4);
      assert.equal(alignment(main.y), 4);
      assert.equal(Main.x.size, 1);
      assert.equal(Main.y.offset, 4);
      assert.equal(Main.y.size, 4);
      assert.equal(main.y.bool1, 1);
      assert.equal(main.y.bool2, 0);
      assert.equal(Main.z.offset, 8);
      assert.equal(main.z, 7);
    }
  });

  it("test_negative_align", function () {
    for (const base of [Structure, LittleEndianStructure, BigEndianStructure]) {
      class MyStructure extends base {
        static _align_ = -1;
        static _fields_ = [];
      }
      assert.throws(() => new MyStructure(), RangeError);
    }
  });

  it("test_zero_align_no_fields", function () {
    for (const base of [Structure, LittleEndianStructure, BigEndianStructure]) {
      class MyStructure extends base {
        static _align_ = 0;
        static _fields_ = [];
      }
      assert.equal(alignment(MyStructure), 1);
      assert.equal(alignment(new MyStructure()), 1);
    }
  });

  it("test_zero_align_with_fields", function () {
    for (const base of [Structure, LittleEndianStructure, BigEndianStructure]) {
      class MyStructure extends base {
        static _align_ = 0;
        static _fields_ = [["x", c_ubyte]];
      }
      assert.equal(alignment(MyStructure), 1);
      assert.equal(alignment(new MyStructure()), 1);
    }
  });

  it("test_align_integer_kinds", function () {
    // A boolean or a BigInt is a Python int, a non-integer number a Python float.
    for (const base of [Structure, Union]) {
      const make = (align) =>
        class MyType extends base {
          static _align_ = align;
          static _fields_ = [["x", c_char]];
        };
      for (const [align, expected] of [
        [8n, 8],
        [3n, 3],
        [0n, 1],
        [true, 1],
        [false, 1],
        [0.5, 1],
      ]) {
        const MyType = make(align);
        assert.deepEqual([sizeof(MyType), alignment(MyType)], [expected, expected]);
      }
      assert.throws(() => sizeof(make(8.5)), { name: "TypeError", message: "an integer is required" });
      assert.throws(() => sizeof(make(Infinity)), { name: "TypeError", message: "an integer is required" });
      assert.throws(() => sizeof(make(-1n)), { name: "RangeError", message: "_align_ must be a non-negative integer" });
      assert.throws(() => sizeof(make(-1.5)), { name: "RangeError", message: "_align_ must be a non-negative integer" });
      assert.throws(() => sizeof(make(2n ** 63n)), { name: "RangeError", message: "Python int too large to convert to C ssize_t" });
      assert.throws(() => sizeof(make(null)), { name: "TypeError", message: "'<' not supported between instances of 'NoneType' and 'int'" });
    }
  });

  it("test_oversized_structure", function () {
    const data = Buffer.alloc(8);
    for (const base of [LittleEndianStructure, BigEndianStructure]) {
      class SomeBoolsTooBig extends base {
        static _align_ = 8;
        static _fields_ = [
          ["bool1", c_ubyte],
          ["bool2", c_ubyte],
          ["bool3", c_ubyte],
        ];
      }
      class Main extends base {
        static _fields_ = [
          ["y", SomeBoolsTooBig],
          ["z", c_uint32],
        ];
      }
      assert.throws(() => Main.from_buffer(data), RangeError);
    }
  });

  it("test_aligned_subclasses", function () {
    for (const [base, be] of [
      [LittleEndianStructure, false],
      [BigEndianStructure, true],
    ]) {
      const data = Buffer.concat([packUInt32(1, be), packUInt32(2, be), packUInt32(3, be), packUInt32(4, be)]);

      class UnalignedSub extends base {
        static _fields_ = [["x", c_uint32]];
      }
      class AlignedStruct extends UnalignedSub {
        static _align_ = 8;
        static _fields_ = [["y", c_uint32]];
      }
      class Main extends base {
        static _fields_ = [
          ["a", c_uint32],
          ["b", AlignedStruct],
        ];
      }

      const main = Main.from_buffer(data);
      assert.equal(alignment(main.b), 8);
      assert.equal(alignment(main), 8);
      assert.equal(sizeof(main.b), 8);
      assert.equal(sizeof(main), 16);
      assert.equal(main.a, 1);
      assert.equal(main.b.x, 3);
      assert.equal(main.b.y, 4);
      assert.equal(Main.b.offset, 8);
      assert.equal(Main.b.size, 8);
    }
  });

  it("test_aligned_union", function () {
    for (const [sbase, ubase, be] of [
      [LittleEndianStructure, LittleEndianUnion, false],
      [BigEndianStructure, BigEndianUnion, true],
    ]) {
      const data = Buffer.concat([packUInt32(1, be), packUInt32(2, be), packUInt32(3, be), packUInt32(4, be)]);

      class AlignedUnion extends ubase {
        static _align_ = 8;
        static _fields_ = [
          ["a", c_uint32],
          ["b", ARRAY(c_ubyte, 7)],
        ];
      }
      class Main extends sbase {
        static _fields_ = [
          ["first", c_uint32],
          ["union", AlignedUnion],
        ];
      }

      const main = Main.from_buffer(data);
      assert.equal(main.first, 1);
      assert.equal(main.union.a, 3);
      assert.deepEqual(bytes(main.union.b), data.subarray(8, data.length - 1));
      assert.equal(Main.union.offset, 8);
      assert.equal(Main.union.size, 8);
      assert.equal(alignment(main.union), 8);
      assert.equal(alignment(main), 8);
    }
  });

  it("test_aligned_struct_in_union", function () {
    for (const [sbase, ubase, be] of [
      [LittleEndianStructure, LittleEndianUnion, false],
      [BigEndianStructure, BigEndianUnion, true],
    ]) {
      const data = Buffer.concat([packUInt32(1, be), packUInt32(2, be), packUInt32(3, be), packUInt32(4, be)]);

      class Sub extends sbase {
        static _align_ = 8;
        static _fields_ = [
          ["x", c_uint32],
          ["y", c_uint32],
        ];
      }
      class MainUnion extends ubase {
        static _fields_ = [
          ["a", c_uint32],
          ["b", Sub],
        ];
      }
      class Main extends sbase {
        static _fields_ = [
          ["first", c_uint32],
          ["union", MainUnion],
        ];
      }

      const main = Main.from_buffer(data);
      assert.equal(Main.first.size, 4);
      assert.equal(alignment(main.union), 8);
      assert.equal(alignment(main), 8);
      assert.equal(Main.union.offset, 8);
      assert.equal(Main.union.size, 8);
      assert.equal(main.first, 1);
      assert.equal(main.union.a, 3);
      assert.equal(main.union.b.x, 3);
      assert.equal(main.union.b.y, 4);
    }
  });

  it("test_smaller_aligned_subclassed_union", function () {
    for (const [sbase, ubase, be] of [
      [LittleEndianStructure, LittleEndianUnion, false],
      [BigEndianStructure, BigEndianUnion, true],
    ]) {
      const data = Buffer.alloc(8);
      if (be) {
        data.writeUInt16BE(1, 0);
        data.writeUInt32BE(0xd60102d7, 4);
      } else {
        data.writeUInt16LE(1, 0);
        data.writeUInt32LE(0xd60102d7, 4);
      }

      class SubUnion extends ubase {
        static _align_ = 2;
        static _fields_ = [
          ["unsigned", c_ubyte],
          ["signed", c_byte],
        ];
      }
      class MainUnion extends SubUnion {
        static _fields_ = [["num", c_uint32]];
      }
      class Main extends sbase {
        static _fields_ = [
          ["first", c_uint16],
          ["union", MainUnion],
        ];
      }

      const main = Main.from_buffer(data);
      assert.equal(main.union.num, 0xd60102d7);
      assert.equal(main.union.unsigned, data[4]);
      assert.equal(main.union.signed, data[4] - 256);
      assert.equal(alignment(main), 4);
      assert.equal(alignment(main.union), 4);
      assert.equal(Main.union.offset, 4);
      assert.equal(Main.union.size, 4);
      assert.equal(Main.first.size, 2);
    }
  });

  it("test_larger_aligned_subclassed_union", function () {
    for (const [ubase, be] of [
      [LittleEndianUnion, false],
      [BigEndianUnion, true],
    ]) {
      const data = Buffer.alloc(8);
      if (be) data.writeUInt32BE(0xd60102d6, 0);
      else data.writeUInt32LE(0xd60102d6, 0);

      class SubUnion extends ubase {
        static _align_ = 8;
        static _fields_ = [
          ["unsigned", c_ubyte],
          ["signed", c_byte],
        ];
      }
      class Main extends SubUnion {
        static _fields_ = [["num", c_uint32]];
      }

      const main = Main.from_buffer(data);
      assert.equal(alignment(main), 8);
      assert.equal(sizeof(main), 8);
      assert.equal(main.num, 0xd60102d6);
      assert.equal(main.unsigned, 0xd6);
      assert.equal(main.signed, -42);
    }
  });

  it("test_aligned_packed_structures", function () {
    for (const [sbase, be] of [
      [LittleEndianStructure, false],
      [BigEndianStructure, true],
    ]) {
      const data = Buffer.alloc(10);
      data[0] = 1;
      if (be) {
        data.writeUInt16BE(2, 1);
        data.writeUInt16BE(3, 3);
      } else {
        data.writeUInt16LE(2, 1);
        data.writeUInt16LE(3, 3);
      }
      data[9] = 4;

      class Inner extends sbase {
        static _align_ = 8;
        static _fields_ = [
          ["x", c_uint16],
          ["y", c_uint16],
        ];
      }
      class Main extends sbase {
        static _pack_ = 1;
        static _layout_ = "ms";
        static _fields_ = [
          ["a", c_ubyte],
          ["b", Inner],
          ["c", c_ubyte],
        ];
      }

      const main = Main.from_buffer(data);
      assert.equal(sizeof(main), 10);
      assert.equal(Main.b.offset, 1);
      assert.equal(alignment(main.b), 8);
      assert.equal(sizeof(main.b), 8);
      assert.equal(Main.c.offset, 9);
      assert.equal(main.a, 1);
      assert.equal(main.b.x, 2);
      assert.equal(main.b.y, 3);
      assert.equal(main.c, 4);
    }
  });
});
