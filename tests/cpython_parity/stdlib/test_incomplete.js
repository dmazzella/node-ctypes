import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { POINTER, SetPointerType, Structure, c_char_p, pointer } from "node-ctypes";

describe("TestSetPointerType", function () {
  it("test_incomplete_example", function () {
    const lpcell = POINTER("cell");

    class cell extends Structure {
      static _fields_ = [
        ["name", c_char_p],
        ["next", lpcell],
      ];
    }

    SetPointerType(lpcell, cell);

    const c1 = new cell();
    c1.name = Buffer.from("foo");
    const c2 = new cell();
    c2.name = Buffer.from("bar");

    c1.next = pointer(c2);
    c2.next = pointer(c1);

    let p = c1;
    const result = [];
    for (let i = 0; i < 8; i++) {
      result.push(p.name);
      p = p.next[0];
    }
    // `bytes` results are JS strings (guides/python.md#differences).
    assert.deepEqual(result, ["foo", "bar", "foo", "bar", "foo", "bar", "foo", "bar"]);
  });

  it("test_deprecation", function () {
    const lpcell2 = POINTER("cell2");

    class cell2 extends Structure {
      static _fields_ = [
        ["name", c_char_p],
        ["next", lpcell2],
      ];
    }

    SetPointerType(lpcell2, cell2);
    assert.equal(POINTER(cell2), lpcell2);
  });
});
