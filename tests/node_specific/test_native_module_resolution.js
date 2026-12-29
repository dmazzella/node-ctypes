import assert from "node:assert/strict";
import fs, { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { findNativeModule } from "../../lib/native/loader.js";

test("native module resolution uses the package or Electron, never the current directory", (t) => {
  const tmp = mkdtempSync(path.join(tmpdir(), "ctypes-resolution-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const pkg = path.join(tmp, "package");
  const makeFile = (file) => {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, "");
    return file;
  };
  const launch = path.join(tmp, "launch");
  makeFile(path.join(launch, "build", "Release", "ctypes.node"));
  makeFile(path.join(launch, "node_modules", "node-ctypes", "build", "Release", "ctypes.node"));
  const previous = process.cwd();
  process.chdir(launch);
  try {
    assert.throws(
      () => findNativeModule(pkg),
      (e) => e.message.includes(pkg) && !e.message.includes(launch),
    );
  } finally {
    process.chdir(previous);
  }
  const electron = makeFile(path.join(tmp, "app.asar.unpacked", "node_modules", "node-ctypes", "build", "Release", "ctypes.node"));
  assert.equal(findNativeModule(pkg, tmp), electron);
  const unpacked = makeFile(path.join(tmp, "app.asar.unpacked", "build", "Release", "ctypes.node"));
  assert.equal(findNativeModule(path.join(tmp, "app.asar")), unpacked);
  const local = makeFile(path.join(pkg, "build", "Release", "ctypes.node"));
  assert.equal(findNativeModule(pkg, tmp), local);
  assert.equal(findNativeModule(pkg, tmp, electron), electron);
  assert.throws(() => findNativeModule(pkg, tmp, "./relative.node"), /absolute path/);
  assert.throws(() => findNativeModule(pkg, tmp, path.join(tmp, "absent.node")), /NODE_CTYPES_NATIVE_PATH/);
});

test("Linux musl detection falls back to process.report when /usr/bin/ldd fails with EPERM or ERR_ACCESS_DENIED", (t) => {
  const tmp = mkdtempSync(path.join(tmpdir(), "ctypes-musl-eperm-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));

  const origReadFileSync = fs.readFileSync;
  const origPlatform = Object.getOwnPropertyDescriptor(process, "platform");
  const origReport = Object.getOwnPropertyDescriptor(process, "report");

  try {
    let simulatedCode = "EPERM";
    fs.readFileSync = (file, options) => {
      if (file === "/usr/bin/ldd") {
        const err = new Error("Access denied");
        err.code = simulatedCode;
        throw err;
      }
      return origReadFileSync(file, options);
    };
    syncBuiltinESMExports();
    Object.defineProperty(process, "platform", { ...origPlatform, value: "linux" });

    for (const code of ["EPERM", "ERR_ACCESS_DENIED"]) {
      simulatedCode = code;
      for (const [glibcVersionRuntime, suffix] of [
        ["2.39", ""],
        [undefined, "-musl"],
      ]) {
        const pkg = path.join(tmp, `${code}${suffix || "-glibc"}`);
        const prebuilt = path.join(pkg, "build", "Release", `ctypes-linux-${process.arch}${suffix}.node`);
        mkdirSync(path.dirname(prebuilt), { recursive: true });
        writeFileSync(prebuilt, "");
        Object.defineProperty(process, "report", {
          configurable: true,
          value: { getReport: () => ({ header: { glibcVersionRuntime } }) },
        });
        assert.equal(findNativeModule(pkg), prebuilt);
      }
    }
  } finally {
    fs.readFileSync = origReadFileSync;
    syncBuiltinESMExports();
    Object.defineProperty(process, "platform", origPlatform);
    if (origReport) Object.defineProperty(process, "report", origReport);
    else delete process.report;
  }
});
