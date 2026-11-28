import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Structure, c_int } from "node-ctypes";

describe("InitTest", function () {
  it("test_get", function () {
    class X extends Structure {
      static _fields_ = [
        ["a", c_int],
        ["b", c_int],
      ];

      constructor() {
        super();
        this.a = 9;
        this.b = 12;
        this.initCalled = true;
      }
    }
    X.prototype.initCalled = false;

    class Y extends Structure {
      static _fields_ = [["x", X]];
    }

    const y = new Y();
    assert.deepEqual([y.x.a, y.x.b], [0, 0]);
    assert.equal(y.x.initCalled, false);

    const x = new X();
    assert.deepEqual([x.a, x.b], [9, 12]);
    assert.equal(x.initCalled, true);

    y.x = x;
    assert.deepEqual([y.x.a, y.x.b], [9, 12]);
    assert.equal(y.x.initCalled, false);
  });
});
