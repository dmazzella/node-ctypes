import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Structure, Union, c_int, sizeof } from "node-ctypes";

describe("AnonTest", function () {
  it("test_anon", function () {
    class ANON extends Union {
      static _fields_ = [
        ["a", c_int],
        ["b", c_int],
      ];
    }

    class Y extends Structure {
      static _fields_ = [
        ["x", c_int],
        ["_", ANON],
        ["y", c_int],
      ];
      static _anonymous_ = ["_"];
    }

    assert.equal(Y.a.offset, sizeof(c_int));
    assert.equal(Y.b.offset, sizeof(c_int));
    assert.equal(ANON.a.offset, 0);
    assert.equal(ANON.b.offset, 0);
  });

  it("test_anon_nonseq", function () {
    class Bad extends Structure {
      static _fields_ = [];
      static _anonymous_ = 42;
    }
    assert.throws(() => new Bad(), TypeError);
  });

  it("test_anon_nonmember", function () {
    class Bad extends Structure {
      static _fields_ = [];
      static _anonymous_ = ["x"];
    }
    assert.throws(() => new Bad(), { name: "AttributeError" });
  });

  it("test_issue31490", function () {
    class Name extends Structure {
      static _fields_ = [];
      static _anonymous_ = ["x"];
      static x = 42;
    }
    assert.throws(() => new Name(), { name: "AttributeError" });
  });

  it("test_nested", function () {
    class ANON_S extends Structure {
      static _fields_ = [["a", c_int]];
    }

    class ANON_U extends Union {
      static _fields_ = [
        ["_", ANON_S],
        ["b", c_int],
      ];
      static _anonymous_ = ["_"];
    }

    class Y extends Structure {
      static _fields_ = [
        ["x", c_int],
        ["_", ANON_U],
        ["y", c_int],
      ];
      static _anonymous_ = ["_"];
    }

    assert.equal(Y.x.offset, 0);
    assert.equal(Y.a.offset, sizeof(c_int));
    assert.equal(Y.b.offset, sizeof(c_int));
    assert.equal(Y._.offset, sizeof(c_int));
    assert.equal(Y.y.offset, sizeof(c_int) * 2);
  });
});
