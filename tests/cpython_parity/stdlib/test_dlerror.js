import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { CDLL, c_int, find_library } from "node-ctypes";
import { LIBC } from "../_support.js";

const FOO_C = `
#include <unistd.h>
asm (".type foo STT_GNU_IFUNC");
void *foo(void)
{
    write($DESCRIPTOR, "OK", 2);
    return NULL;
}
`;

const isMusl = process.platform === "linux" && !process.report?.getReport?.()?.header?.glibcVersionRuntime;

describe("TestNullDlsym", { skip: (process.platform !== "linux" || isMusl) && "test requires Linux glibc GNU IFUNC support" }, function () {
  it("test_null_dlsym", function (t) {
    try {
      execFileSync("gcc", ["--version"], { stdio: "ignore" });
    } catch {
      t.skip("gcc is missing");
      return;
    }

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "node-ctypes-ifunc-"));
    const sentinel = path.join(dir, "called.txt");
    const cSrc = `
#include <fcntl.h>
#include <unistd.h>
asm (".type foo STT_GNU_IFUNC");
void *foo(void)
{
    int fd = open("${sentinel.replace(/\\/g, "\\\\")}", O_WRONLY | O_CREAT | O_APPEND, 0644);
    if (fd >= 0) {
        write(fd, "OK", 2);
        close(fd);
    }
    return NULL;
}
`;
    const srcName = path.join(dir, "foo.c");
    const dstName = path.join(dir, "libfoo.so");
    try {
      fs.writeFileSync(srcName, cSrc, "utf8");
      const compiled = spawnSync("gcc", ["-fPIC", "-shared", "-o", dstName, srcName], { encoding: "utf8" });
      if (compiled.status !== 0) {
        if (process.arch === "x64") throw new Error(compiled.stderr || "gcc failed");
        t.skip("could not compile indirect function");
        return;
      }
      const lib = new CDLL(dstName);
      try {
        assert.throws(() => lib.foo, { name: "AttributeError" });
        assert.throws(() => c_int.in_dll(lib, "foo"), /not found/);
        assert.equal(fs.readFileSync(sentinel, "utf8"), "OKOK");
      } finally {
        lib.close();
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("TestLocalization", { skip: process.platform === "win32" && "test requires dlerror() calls" }, function () {
  const libcFilename = find_library("c") || LIBC;

  it("test_localized_error_from_dll", function () {
    const dll = new CDLL(libcFilename);
    try {
      assert.throws(() => dll.this_name_does_not_exist(), Error);
    } finally {
      dll.close();
    }
  });

  it("test_localized_error_in_dll", function () {
    const dll = new CDLL(libcFilename);
    try {
      assert.throws(() => c_int.in_dll(dll, "this_name_does_not_exist"), Error);
    } finally {
      dll.close();
    }
  });
});
