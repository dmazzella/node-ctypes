/**
 * release() of a callback while it is in use: the trampoline stays valid for
 * the native caller still running (later calls return zero without running
 * JS), release() itself does not throw, and the pointer of a released
 * callback is no longer available (reading it or passing the wrapper throws).
 */
import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync } from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { Worker } from "node:worker_threads";
import * as c from "node-ctypes";

const FIXTURE = path.join(import.meta.dirname, "..", "..", "build", "fixture", `ctypes_test_fixture${process.platform === "win32" ? ".dll" : process.platform === "darwin" ? ".dylib" : ".so"}`);

describe("callback release while in use", function () {
  let libc;
  let qsort;
  before(() => {
    libc = process.platform === "win32" ? new c.CDLL("msvcrt.dll") : new c.CDLL(null);
    qsort = libc.func("qsort", c.c_void, [c.c_void_p, c.c_size_t, c.c_size_t, c.c_void_p]);
  });
  after(() => libc.close?.());

  it("a qsort comparator that releases itself on the first call", function () {
    const values = new Int32Array(64).map((_, i) => (i * 37) % 64);
    let calls = 0;
    let replacement;
    let replacementCalls = 0;
    const compare = c.callback(
      () => {
        calls++;
        compare.release();
        // A trampoline freed here could be handed to this new callback, and
        // qsort would call it instead.
        replacement = c.callback(() => (replacementCalls++, 1), c.c_int, [c.c_void_p, c.c_void_p]);
        return 0;
      },
      c.c_int,
      [c.c_void_p, c.c_void_p],
    );
    const address = compare.pointer;
    qsort(values, values.length, 4, compare);
    assert.equal(calls, 1);
    assert.equal(replacementCalls, 0);
    assert.notEqual(replacement.pointer, address);
    replacement.release();
  });

  it("threadSafeCallback release() inside callAsync does not throw", async function () {
    const values = new Int32Array(32).map((_, i) => 31 - i);
    let calls = 0;
    let error;
    const compare = c.threadSafeCallback(
      () => {
        calls++;
        try {
          compare.release();
        } catch (cause) {
          error = cause;
        }
        return 0;
      },
      c.c_int,
      [c.c_void_p, c.c_void_p],
    );
    await qsort.callAsync(values, values.length, 4, compare);
    assert.equal(error, undefined);
    assert.equal(calls, 1);
  });

  it("pointer after release throws", function () {
    const sync = c.callback(() => 0, c.c_int, []);
    const threadSafe = c.threadSafeCallback(() => 0, c.c_int, []);
    assert.equal(typeof sync.pointer, "bigint");
    assert.equal(typeof threadSafe.pointer, "bigint");
    sync.release();
    threadSafe.release();
    assert.throws(() => sync.pointer, { message: "Callback has been released" });
    assert.throws(() => sync._callback.pointer, { message: "Callback has been released" });
    assert.throws(() => sync._as_parameter_, { message: "Callback has been released" });
    assert.throws(() => threadSafe.pointer, { message: "ThreadSafeCallback has been released" });
    assert.throws(() => threadSafe._callback.pointer, { message: "ThreadSafeCallback has been released" });
    // A second release() is a no-op.
    sync.release();
    threadSafe.release();
  });

  it("passing a released wrapper as an argument throws", async function () {
    const values = new Int32Array([3, 1, 2]);
    const P = c.CFUNCTYPE(c.c_int, c.c_void_p, c.c_void_p);
    const typedQsort = libc.func("qsort", c.c_void, [c.c_void_p, c.c_size_t, c.c_size_t, P]);
    const sync = c.callback(() => 0, c.c_int, [c.c_void_p, c.c_void_p]);
    const threadSafe = c.threadSafeCallback(() => 0, c.c_int, [c.c_void_p, c.c_void_p]);
    const instance = P(() => 0);
    sync.release();
    threadSafe.release();
    instance.release();
    for (const [released, message] of [
      [sync, /Callback has been released/],
      [threadSafe, /ThreadSafeCallback has been released/],
      [instance, /Callback has been released/],
    ]) {
      assert.throws(() => qsort(values, values.length, 4, released), { message });
      await assert.rejects(qsort.callAsync(values, values.length, 4, released), { message });
    }
    assert.throws(() => typedQsort(values, values.length, 4, instance), { message: /Callback has been released/ });
    assert.deepEqual([...values], [3, 1, 2]);
  });

  it("keeps live addresses and JS handlers distinct across Worker environments", { skip: !existsSync(FIXTURE) && "native fixture not built" }, async function (t) {
    using lib = new c.CDLL(FIXTURE);
    using local = c.callback((v) => v - 4, c.c_int32, [c.c_int32]);
    const invoke = lib.func("fixture_callback_i32", c.c_int32, [c.c_void_p, c.c_int32]);
    const source = `
      import { parentPort, workerData } from "node:worker_threads";
      const { threadSafeCallback, c_int32 } = await import(workerData);
      const callback = threadSafeCallback((v) => v + 21, c_int32, [c_int32]);
      parentPort.once("message", () => { callback.release(); parentPort.close(); });
      parentPort.postMessage(callback.pointer);`;
    const worker = new Worker(new URL(`data:text/javascript,${encodeURIComponent(source)}`), { execArgv: [], workerData: new URL("../../lib/index.js", import.meta.url).href });
    t.after(() => worker.terminate());
    const [remote] = await once(worker, "message");
    assert.notEqual(remote, local.pointer);
    assert.equal(invoke(local, 7), 3);
    assert.equal(await invoke.callAsync(remote, 7), 28);
    const exited = once(worker, "exit");
    worker.postMessage("release");
    assert.deepEqual(await exited, [0]);
    assert.equal(invoke(local, 7), 3);
  });

  it("threadSafeCallback release() while native threads keep calling it", { skip: !existsSync(FIXTURE) && "native fixture not built" }, async function () {
    const lib = new c.CDLL(FIXTURE);
    const loop = lib.func("fixture_callback_loop", c.c_int64, [c.c_void_p, c.c_int32]);
    const count = 400;
    try {
      for (let round = 0; round < 10; round++) {
        const cb = c.threadSafeCallback(() => 1, c.c_int32, [c.c_int32]);
        const pending = [0, 1, 2].map(() => loop.callAsync(cb, count));
        await new Promise((resolve) => setImmediate(resolve));
        cb.release();
        // These could reuse a trampoline freed while the threads still call it.
        const replacements = Array.from({ length: 8 }, () => c.threadSafeCallback(() => 1000, c.c_int32, [c.c_int32]));
        const sums = await Promise.all(pending);
        for (const replacement of replacements) replacement.release();
        // Each call returns 1 before the release and 0 after it.
        for (const sum of sums) assert.ok(sum >= 0n && sum <= BigInt(count), `round ${round}: ${sum}`);
      }
    } finally {
      lib.close();
    }
  });
});
