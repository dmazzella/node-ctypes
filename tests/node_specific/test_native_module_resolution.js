import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { findNativeModule } from "../../lib/core/native-module.js";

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
