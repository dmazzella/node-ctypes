// Node's native builders require power-of-two ABI alignment.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as c from "node-ctypes";

describe("Node native ABI alignment validation", function () {
  it("rejects invalid packed field alignment without consuming a nested builder", function () {
    const child = new c.StructType().addField("x", c.CType.FLOAT);
    const outer = new c.StructType().addField("tag", c.CType.UINT8);
    assert.throws(() => outer.addField("bad", child, { alignment: 3 }), RangeError);
    assert.throws(() => outer.addField("bad", child, { alignment: 8 }), /natural alignment/);
    child.addField("y", c.CType.FLOAT);
    outer.addField("pair", child, { alignment: 1 });
    const value = outer.create({ tag: 7, pair: { x: 1.5, y: -2.25 } });
    assert.equal(value._buffer.length, 9);
    assert.deepEqual([value._buffer[0], value._buffer.readFloatLE(1), value._buffer.readFloatLE(5)], [7, 1.5, -2.25]);
  });

  it("non-power-of-two layouts are serializable but cannot pretend to be a native ABI", function () {
    class Record extends c.Structure {
      static _layout_ = "ms";
      static _pack_ = 3;
      static _fields_ = [
        ["a", c.c_uint8],
        ["b", c.c_uint32],
      ];
    }
    // CPython (and node-ctypes) reject CDLL(None) on Windows.
    const library = process.platform === "win32" ? new c.CDLL("msvcrt.dll") : new c.CDLL(null);
    try {
      assert.equal(c.sizeof(Record), 9);
      assert.throws(() => library.func("abs", c.c_int32, [Record]), /power-of-two alignment/);
      assert.throws(() => new c.StructType({ alignment: 3 }), /power of two/);
      assert.throws(() => new c.StructType({ alignment: 2.1 }), /power of two/);
    } finally {
      library.close();
    }
  });
});
