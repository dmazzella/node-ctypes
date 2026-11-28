/**
 * Memory without bytes of its own: a view whose ArrayBuffer was detached
 * (transfer(), a transfer list), a view out of bounds of a shrunk resizable
 * ArrayBuffer, or a detached ArrayBuffer. They report byteLength 0 like a valid
 * empty view; passed where memory is taken they are a TypeError, never NULL or
 * the base address of the ArrayBuffer. Valid empty views keep their address.
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import * as c from "node-ctypes";

const fixture = path.join(import.meta.dirname, "../../build/fixture", `ctypes_test_fixture${process.platform === "win32" ? ".dll" : process.platform === "darwin" ? ".dylib" : ".so"}`);

const unusable = {
  "detached Uint8Array": () => {
    const view = new Uint8Array(new ArrayBuffer(8));
    view.buffer.transfer();
    return view;
  },
  "detached Buffer": () => {
    const view = Buffer.from(new ArrayBuffer(8));
    view.buffer.transfer();
    return view;
  },
  "detached Int32Array": () => {
    const view = new Int32Array(new ArrayBuffer(8));
    view.buffer.transfer();
    return view;
  },
  "detached DataView": () => {
    const view = new DataView(new ArrayBuffer(8));
    view.buffer.transfer();
    return view;
  },
  "detached ArrayBuffer": () => {
    const buffer = new ArrayBuffer(8);
    buffer.transfer();
    return buffer;
  },
  "fixed-length view out of bounds": () => {
    const buffer = new ArrayBuffer(8, { maxByteLength: 16 });
    const view = new Uint8Array(buffer, 0, 8);
    buffer.resize(4);
    return view;
  },
  "length-tracking view out of bounds": () => {
    const buffer = new ArrayBuffer(8, { maxByteLength: 16 });
    const view = new Uint8Array(buffer, 6);
    buffer.resize(4);
    return view;
  },
  "DataView out of bounds": () => {
    const buffer = new ArrayBuffer(8, { maxByteLength: 16 });
    const view = new DataView(buffer, 0, 8);
    buffer.resize(4);
    return view;
  },
};

const isTypeError = (error) => error instanceof TypeError;

describe("detached and out-of-bounds memory", { skip: !existsSync(fixture) && `${fixture} not built` }, function () {
  const libs = [];
  let executor;
  before(() => {
    executor = new c.Executor();
  });
  after(async () => {
    await executor.close();
    for (const handle of libs) handle.close();
  });

  const uint8Pointer = c.POINTER(c.c_uint8);
  const pointerTypes = () => ({
    c_char_p: [c.c_char_p],
    c_wchar_p: [c.c_wchar_p],
    c_void_p: [c.c_void_p],
    "POINTER(c_uint8)": [uint8Pointer],
    untyped: undefined,
  });
  // One library handle per signature: an attribute keeps its argtypes.
  const functions = new Map();
  const addressFunction = (argtypes) => {
    const key = argtypes?.[0] ?? null;
    if (!functions.has(key)) {
      const handle = new c.CDLL(fixture);
      libs.push(handle);
      const fn = handle.fixture_address;
      fn.restype = c.c_size_t;
      if (argtypes !== undefined) fn.argtypes = argtypes;
      functions.set(key, fn);
    }
    return functions.get(key);
  };

  for (const [name, make] of Object.entries(unusable)) {
    describe(name, function () {
      it("is a TypeError as a pointer argument, sync and async", async function () {
        for (const [label, argtypes] of Object.entries(pointerTypes())) {
          const fn = addressFunction(argtypes);
          assert.throws(() => fn(make()), isTypeError, `${label} sync`);
          await assert.rejects(fn.callAsync(make()), isTypeError, `${label} callAsync`);
          await assert.rejects(fn.callOn(executor, make()), isTypeError, `${label} callOn`);
        }
      });

      it("is a TypeError for addressof, memmove, memset, readValue, writeValue and string_at", function () {
        assert.throws(() => c.addressof(make()), isTypeError);
        assert.throws(() => c.memmove(make(), Buffer.alloc(4), 4), isTypeError);
        assert.throws(() => c.memmove(Buffer.alloc(4), make(), 4), isTypeError);
        assert.throws(() => c.memset(make(), 1, 4), isTypeError);
        assert.throws(() => c.memmove(make(), Buffer.alloc(4), 0), isTypeError);
        assert.throws(() => c.memset(make(), 1, 0), isTypeError);
        if (!(make() instanceof ArrayBuffer)) {
          assert.throws(() => c.readValue(make(), c.c_uint8), isTypeError);
          assert.throws(() => c.writeValue(make(), c.c_uint8, 1), isTypeError);
          assert.throws(() => c.string_at(make()), isTypeError);
          assert.throws(() => c.string_at(make(), 0), isTypeError);
        }
      });

      it("is a TypeError for from_buffer and from_buffer_copy", function () {
        if (make() instanceof ArrayBuffer) return;
        class Pair extends c.Structure {
          static _fields_ = [["a", c.c_uint8]];
        }
        for (const T of [c.c_uint8, Pair, c.array(c.c_uint8, 1)]) {
          assert.throws(() => T.from_buffer(make()), isTypeError, `${T.name}.from_buffer`);
          assert.throws(() => T.from_buffer_copy(make()), isTypeError, `${T.name}.from_buffer_copy`);
        }
      });
    });
  }

  it("excludes a view that goes out of bounds once the one-pointer fast path is hot", function () {
    const handle = new c.CDLL(fixture);
    libs.push(handle);
    for (const [argtype, values] of [
      [c.c_void_p, () => [c.create_string_buffer(8), Buffer.alloc(8), new Uint8Array(8)]],
      [c.POINTER(c.c_char), () => [c.create_string_buffer(8)]],
      [uint8Pointer, () => [Buffer.alloc(8), new Uint8Array(8)]],
    ]) {
      const fn = handle.func("fixture_address", c.c_size_t, [argtype]);
      for (const value of values()) assert.equal(fn(value), c.addressof(value), argtype.name);
      const buffer = new ArrayBuffer(8, { maxByteLength: 16 });
      const view = new Uint8Array(buffer, 0, 8);
      const address = c.addressof(view);
      let same = true;
      for (let i = 0; i < 20000; i++) same &&= fn(view) === address;
      assert.ok(same, argtype.name);
      buffer.resize(4);
      assert.throws(() => fn(view), isTypeError, argtype.name);
      buffer.resize(8);
      assert.equal(fn(view), address, argtype.name);
    }
  });

  it("keeps the address of valid empty views", async function () {
    const buffer = new ArrayBuffer(8);
    const resizable = new ArrayBuffer(8, { maxByteLength: 16 });
    const views = [new Uint8Array(buffer, 8, 0), new DataView(buffer, 4, 0), new Uint8Array(resizable, 4, 0), new Uint8Array(resizable, 8)];
    for (const view of views) {
      const address = c.addressof(view);
      assert.notEqual(address, 0n);
      for (const [label, argtypes] of Object.entries(pointerTypes())) {
        if (label === "c_char_p") continue; // b"" goes as a terminated copy
        const fn = addressFunction(argtypes);
        assert.equal(fn(view), address, label);
        assert.equal(await fn.callAsync(view), address, `${label} callAsync`);
      }
      assert.equal(c.memmove(view, Buffer.alloc(0), 0), address);
      assert.equal(c.memset(view, 0, 0), address);
      assert.equal(c.string_at(view, 0), "");
    }
    // An empty ArrayBuffer that was not detached is still memory.
    assert.equal(typeof c.addressof(new ArrayBuffer(0)), "bigint");
    assert.equal(addressFunction([c.c_char_p])(new Uint8Array(0)) !== 0n, true);
  });
});
