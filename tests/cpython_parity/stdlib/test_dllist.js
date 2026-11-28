import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CDLL, util } from "node-ctypes";
import { FIXTURE } from "../_support.js";

let KNOWN_LIBRARIES;
if (process.platform === "win32") {
  KNOWN_LIBRARIES = ["KERNEL32.DLL"];
} else if (process.platform === "darwin") {
  KNOWN_LIBRARIES = ["libSystem.B.dylib"];
} else {
  // node-ctypes links libffi statically, and musl's libc is its dynamic
  // loader, listed as /lib/ld-musl-<arch>.so.1 (CPython finds libffi.so there).
  KNOWN_LIBRARIES = ["libc.so", "libffi.so", "/ld-musl-"];
}

describe("ListSharedLibraries", function () {
  it("test_lists_system", function () {
    const dlls = util.dllist();
    assert.ok(Array.isArray(dlls));
    assert.ok(dlls.length > 0);
    assert.ok(dlls.some((dll) => KNOWN_LIBRARIES.some((lib) => dll.includes(lib))));
  });

  it("test_lists_updates", function (t) {
    const dlls = util.dllist();
    if (dlls.some((dll) => dll.includes("ctypes_test_fixture"))) {
      t.skip("Test library is already loaded");
      return;
    }

    const loaded = new CDLL(FIXTURE);
    assert.ok(loaded);
    const dlls2 = util.dllist();
    assert.ok(Array.isArray(dlls2));
    const s1 = new Set(dlls);
    const s2 = new Set(dlls2);
    assert.ok(s2.size > s1.size);
    assert.ok(dlls2.some((dll) => dll.includes("ctypes_test_fixture")));
  });
});
