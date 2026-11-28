import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, it } from "node:test";
import { CDLL, RTLD_GLOBAL, find_library } from "node-ctypes";

let gl = null;
let glu = null;
let gle = null;
let libGl = null;
let libGlu = null;
let libGle = null;
if (process.platform === "win32") {
  libGl = find_library("OpenGL32");
  libGlu = find_library("Glu32");
} else if (process.platform === "darwin") {
  libGl = libGlu = find_library("OpenGL");
} else {
  libGl = find_library("GL");
  libGlu = find_library("GLU");
  libGle = find_library("gle");
}
if (libGl) {
  try {
    gl = new CDLL(libGl, RTLD_GLOBAL);
  } catch {
    gl = null;
  }
}
if (libGlu) {
  try {
    glu = new CDLL(libGlu, RTLD_GLOBAL);
  } catch {
    glu = null;
  }
}
if (libGle) {
  try {
    gle = new CDLL(libGle);
  } catch {
    gle = null;
  }
}

describe("Test_OpenGL_libs", function () {
  it("test_gl", function (t) {
    if (!gl) {
      t.skip("lib_gl not available");
      return;
    }
    assert.ok(gl["glClearIndex"] !== undefined);
  });

  it("test_glu", function (t) {
    if (!glu) {
      t.skip("lib_glu not available");
      return;
    }
    assert.ok(glu["gluBeginCurve"] !== undefined);
  });

  it("test_gle", function (t) {
    if (!gle) {
      t.skip("lib_gle not available");
      return;
    }
    assert.ok(gle["gleGetJoinStyle"] !== undefined);
  });

  it("test_shell_injection", function () {
    const probe = "__ctypes_shell_injection_probe__";
    const result = find_library("; echo Hello shell > " + probe);
    assert.equal(fs.existsSync(probe), false);
    assert.equal(result, null);
  });
});

describe("FindLibraryLinux", function () {
  it("test_gh114257", function (t) {
    if (process.platform !== "linux") {
      t.skip("Test only valid for Linux");
      return;
    }
    assert.equal(find_library("libc"), null);
  });
});
