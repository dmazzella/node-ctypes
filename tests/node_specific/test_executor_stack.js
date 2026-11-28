/**
 * A large structure passed by value is copied by libffi onto the stack of the
 * thread that makes the call: Executor threads have an explicit 8 MiB stack
 * (the default std::thread stack is 128 KiB on musl), as do the libuv pool
 * threads used by callAsync.
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import * as c from "node-ctypes";

const fixture = path.join(import.meta.dirname, "../../build/fixture", `ctypes_test_fixture${process.platform === "win32" ? ".dll" : process.platform === "darwin" ? ".dylib" : ".so"}`);

describe("large by-value arguments off the JS thread", { skip: !existsSync(fixture) && `${fixture} not built` }, function () {
  class Megabyte extends c.Structure {
    static _fields_ = [["data", c.array(c.c_uint8, 1 << 20)]];
  }
  let lib;
  let ends;
  let executor;
  before(() => {
    lib = new c.CDLL(fixture);
    ends = lib.fixture_megabyte_ends;
    ends.argtypes = [Megabyte];
    ends.restype = c.c_uint32;
    executor = new c.Executor();
  });
  after(async () => {
    await executor.close();
    lib.close();
  });

  const value = () => {
    const s = new Megabyte();
    s.data[0] = 3;
    s.data[(1 << 20) - 1] = 5;
    return s;
  };

  it("a 1 MiB structure by value, sync, callOn and callAsync", async function () {
    assert.equal(ends(value()), 3 + 5 * 256);
    assert.equal(await ends.callOn(executor, value()), 3 + 5 * 256);
    assert.equal(await ends.callAsync(value()), 3 + 5 * 256);
  });
});
