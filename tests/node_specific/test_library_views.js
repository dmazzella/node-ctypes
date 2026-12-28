import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { CDLL, c_int32 } from "node-ctypes";

const fixture = path.join(import.meta.dirname, "..", "..", "build", "fixture", `ctypes_test_fixture${process.platform === "win32" ? ".dll" : process.platform === "darwin" ? ".dylib" : ".so"}`);

describe("Node library memory leases", { skip: !existsSync(fixture) && "native fixture not built" }, function () {
  // Child processes running forced GC rounds: the suite-wide --test-timeout is too short under load.
  const childTimeout = 60000;
  const slowChild = { timeout: childTimeout + 10000 };
  for (const explicitClose of [false, true]) {
    it(`${explicitClose ? "logical close" : "GC of the library"} keeps exported views valid until they are collected`, slowChild, function (t) {
      const script = `
        import assert from "node:assert/strict";
        import { existsSync, mkdtempSync, rmdirSync, unlinkSync } from "node:fs";
        import { constants, tmpdir } from "node:os";
        import path from "node:path";
        import * as c from "node-ctypes";
        const dir = mkdtempSync(path.join(tmpdir(), "ctypes-lease-"));
        const marker = path.join(dir, "unloaded");
        const Ptr = c.POINTER(c.c_int32);
        class Record extends c.Structure {
          static _fields_ = [["value", c.c_int32], ["pointer", Ptr]];
        }
        class Value extends c.Union { static _fields_ = [["number", c.c_int32]]; }
        class FunctionRecord extends c.Structure {
          static _fields_ = [["function", c.CFUNCTYPE(c.c_int32, c.c_int32)]];
        }
        async function collect() {
          for (let i = 0; i < 15; i++) { await new Promise(setImmediate); globalThis.gc(); }
          await new Promise(setImmediate);
        }
        async function open(kind) {
          const lib = kind === "record" ? c.load(${JSON.stringify(fixture)}) : new c.CDLL(${JSON.stringify(fixture)});
          if (kind === "record") {
            assert.equal(lib.func("fixture_set_unload_marker", c.CType.INT32, [c.CType.STRING]).call(marker), 1);
            lib.func("fixture_reset_global_pointer", c.CType.VOID, []).call();
          } else {
            assert.equal(lib.func("fixture_set_unload_marker", c.c_int32, [c.c_char_p])(marker), 1);
            lib.func("fixture_reset_global_pointer", null, [])();
          }
          const fn = kind === "record" ? lib.func("fixture_address", c.CType.SIZE_T, [c.CType.POINTER]) : lib.func("fixture_address", c.c_size_t, [c.c_void_p]);
          const scalar = c.c_int32.in_dll(lib, "fixture_global_value");
          let value, oldOwner;
          if (kind === "scalar") value = scalar;
          else if (kind === "record") value = Record.in_dll(lib, "fixture_global_record");
          else if (kind === "union") value = Value.in_dll(lib, "fixture_global_value");
          else if (kind === "pointer") value = Record.in_dll(lib, "fixture_global_record").pointer;
          else if (kind === "C-updated pointer" || kind === "C-updated typed copy") {
            const record = Record.in_dll(lib, "fixture_global_record");
            const target = new c.c_int32(5);
            oldOwner = new WeakRef(target._buffer);
            record.pointer = c.pointer(target);
            lib.func("fixture_reset_global_pointer", null, [])();
            value = kind === "C-updated pointer" ? record.pointer : Record.from_buffer_copy(record);
          }
          else if (kind === "C-cleared pointer") {
            const target = new c.c_int32(5);
            oldOwner = new WeakRef(target._buffer);
            value = Record.in_dll(lib, "fixture_global_record");
            value.pointer = c.pointer(target);
            lib.func("fixture_clear_global_pointer", null, [])();
            assert.equal(value.pointer, null);
          }
          else if (kind === "contents") value = c.cast(c.c_void_p.in_dll(lib, "fixture_global_pointer"), Ptr).contents;
          else if (kind === "function") value = FunctionRecord.in_dll(lib, "fixture_global_function").function;
          else if (kind === "typed copy") value = Record.from_buffer_copy(Record.in_dll(lib, "fixture_global_record"));
          else if (kind === "cleared typed copy") {
            value = Record.from_buffer_copy(Record.in_dll(lib, "fixture_global_record"));
            value.pointer = null;
          }
          else if (kind === "numeric copy") value = c.c_int32.from_buffer_copy(scalar._buffer);
          else if (kind === "Buffer") value = scalar._buffer.subarray(0);
          else if (kind === "typed array") value = new Uint8Array(scalar._buffer.buffer);
          else if (kind === "ArrayBuffer") value = scalar._buffer.buffer;
          else if (kind === "multiple views") value = [scalar, Record.in_dll(lib, "fixture_global_record")];
          if (${explicitClose}) {
            lib.close();
            assert.equal(lib.loaded, false);
            assert.throws(() => (kind === "record" ? fn.call(null) : fn(null)), /Library is closed/);
            await assert.rejects(async () => fn.callAsync(null), /Library is closed/);
            assert.throws(() => lib.symbol("fixture_global_value"), /Library is not loaded/);
            assert.throws(() => c.c_int32.in_dll(lib, "fixture_global_value"), /Library is not loaded/);
            lib.close();
          }
          return { value, oldOwner, library: new WeakRef(lib) };
        }
        try {
          // Probe the OS directly so a Library.close() leak cannot disable its own checks.
          const unloads = (() => {
            const windows = process.platform === "win32";
            const system = windows ? new c.WinDLL("kernel32.dll") : new c.CDLL(null);
            try {
              const load = system.func(windows ? "LoadLibraryW" : "dlopen", c.c_void_p, windows ? [c.c_wchar_p] : [c.c_char_p, c.c_int32]);
              const symbol = system.func(windows ? "GetProcAddress" : "dlsym", c.c_void_p, [c.c_void_p, c.c_char_p]);
              const close = system.func(windows ? "FreeLibrary" : "dlclose", c.c_int32, [c.c_void_p]);
              const handle = windows ? load(${JSON.stringify(fixture)}) : load(${JSON.stringify(fixture)}, constants.dlopen.RTLD_NOW | constants.dlopen.RTLD_LOCAL);
              assert.notEqual(handle, null, "the OS could not open the unload probe");
              try {
                const address = symbol(handle, "fixture_set_unload_marker");
                assert.notEqual(address, null, "unload probe symbol not found");
                assert.equal(c.CFUNCTYPE(c.c_int32, c.c_char_p)(address)(marker), 1);
              } finally {
                assert.equal(close(handle) !== 0, windows, "the OS could not close the unload probe");
              }
            } finally {
              system.close();
            }
            return existsSync(marker);
          })();
          if (unloads) unlinkSync(marker);
          else console.log("The loader keeps the fixture resident; physical unloading cannot be observed.");
          for (const kind of ["scalar", "record", "union", "pointer", "C-updated pointer", "C-updated typed copy", "C-cleared pointer", "contents", "function", "typed copy", "Buffer", "typed array", "ArrayBuffer", "multiple views", "cleared typed copy", "numeric copy"]) {
            let state = await open(kind);
            const view = new WeakRef(state.value);
            await collect();
            const dependent = kind !== "cleared typed copy" && kind !== "numeric copy";
            const expectedUnload = ${explicitClose} && unloads;
            assert.equal(existsSync(marker), expectedUnload && !dependent, kind + ": incorrect module dependency");
            assert.equal(state.library.deref(), undefined, "the lease must not keep the Library wrapper alive");
            // As in CPython (_objects), a pointee assigned to a field stays referenced
            // after C clears the slot, until the field is reassigned or its view dies.
            if (state.oldOwner && kind !== "C-cleared pointer") assert.equal(state.oldOwner.deref(), undefined, kind + ": the previous pointee is still retained");
            if (kind === "scalar" || kind === "contents") assert.equal(state.value.value, 42);
            if (kind === "union") assert.equal(state.value.number, 42);
            if (kind === "pointer" || kind === "C-updated pointer") assert.equal(state.value[0], 42);
            if (kind === "function") assert.equal(state.value(39), 40);
            if (kind === "record" || kind === "typed copy" || kind === "C-updated typed copy") {
              assert.equal(state.value.value, 7);
              assert.equal(state.value.pointer[0], 42);
            }
            if (kind === "multiple views") {
              state.value[0] = null;
              await collect();
              assert.equal(existsSync(marker), false, "the second view still needs the module");
            }
            state = null;
            await collect();
            assert.equal(view.deref(), undefined, kind + ": view was not collected");
            assert.equal(existsSync(marker), expectedUnload, kind + ": unexpected physical unload state");
            if (expectedUnload) unlinkSync(marker);
          }
        } finally {
          if (existsSync(marker)) unlinkSync(marker);
          rmdirSync(dir);
        }
      `;
      const child = spawnSync(process.execPath, ["--expose-gc", "--input-type=module", "-e", script], {
        cwd: import.meta.dirname,
        timeout: childTimeout,
        encoding: "utf8",
      });
      assert.equal(child.error, undefined, String(child.error));
      assert.equal(child.status, 0, child.stderr);
      if (child.stdout) t.diagnostic(child.stdout.trim());
    });
  }

  it("GC of a CDLL without close() keeps raw symbol addresses callable (CPython parity)", slowChild, function () {
    const script = `
      import assert from "node:assert/strict";
      import * as c from "node-ctypes";
      function open() {
        const lib = new c.CDLL(${JSON.stringify(fixture)});
        return { addr: lib.symbol("fixture_busy_wait_us"), libRef: new WeakRef(lib) };
      }
      const { addr, libRef } = open();
      for (let i = 0; i < 15; i++) {
        await new Promise(setImmediate);
        globalThis.gc();
      }
      assert.equal(libRef.deref(), undefined, "the JS Library wrapper was collected");
      const fn = c.CFUNCTYPE(c.c_uint32, c.c_uint32)(addr);
      assert.equal(fn(0), 0);
    `;
    const child = spawnSync(process.execPath, ["--expose-gc", "--input-type=module", "-e", script], {
      cwd: import.meta.dirname,
      timeout: childTimeout,
      encoding: "utf8",
    });
    assert.equal(child.error, undefined, String(child.error));
    assert.equal(child.status, 0, child.stderr);
  });

  it("closing the current-process handle changes its logical state too", function () {
    // Windows has no CDLL(null) (TypeError, as in CPython): close a module instead.
    const lib = process.platform === "win32" ? new CDLL("kernel32.dll") : new CDLL(null);
    const fn = process.platform === "win32" ? undefined : lib.func("abs", c_int32, [c_int32]);
    if (fn) assert.equal(fn(-7), 7);
    lib.close();
    assert.equal(lib.loaded, false);
    if (fn) assert.throws(() => fn(-7), /Library is closed/);
    lib.close();
  });
});
