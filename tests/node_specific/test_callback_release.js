/**
 * release() of a callback while it is in use: the trampoline stays valid for
 * the native caller still running (later calls return zero without running
 * JS), release() itself does not throw, and the pointer of a released
 * callback is no longer available (reading it or passing the wrapper throws).
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import v8 from "node:v8";
import vm from "node:vm";
import { Worker } from "node:worker_threads";
import * as c from "node-ctypes";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const FIXTURE = path.join(ROOT, "build", "fixture", `ctypes_test_fixture${process.platform === "win32" ? ".dll" : process.platform === "darwin" ? ".dylib" : ".so"}`);
const MAX_CALLBACKS = c.getCallbackPoolStats().capacity;

// Wrapper collection and the native ThreadSafeFunction's close callback happen on separate turns.
async function collectReleasedCallbacks(gc) {
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve) => setImmediate(resolve));
    await gc({ type: "major", execution: "async" });
  }
  await new Promise((resolve) => setImmediate(resolve));
}

describe("callback release while in use", function () {
  v8.setFlagsFromString("--expose-gc");
  const gc = vm.runInNewContext("gc");
  beforeEach(() => collectReleasedCallbacks(gc));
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
        if (MAX_CALLBACKS > 1) replacement = c.callback(() => (replacementCalls++, 1), c.c_int, [c.c_void_p, c.c_void_p]);
        return 0;
      },
      c.c_int,
      [c.c_void_p, c.c_void_p],
    );
    const address = compare.pointer;
    qsort(values, values.length, 4, compare);
    assert.equal(calls, 1);
    assert.equal(replacementCalls, 0);
    if (MAX_CALLBACKS > 1) {
      assert.notEqual(replacement.pointer, address);
      replacement.release();
    }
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

  it("pointer after release throws", async function () {
    for (const [create, message] of [
      [() => c.callback(() => 0, c.c_int, []), "Callback has been released"],
      [() => new c.Callback(() => 0, c.CType.INT32, []), "Callback has been released"],
      [() => c.threadSafeCallback(() => 0, c.c_int, []), "ThreadSafeCallback has been released"],
      [() => new c.ThreadSafeCallback(() => 0, c.CType.INT32, []), "ThreadSafeCallback has been released"],
    ]) {
      (() => {
        const cb = create();
        assert.equal(typeof cb.pointer, "bigint");
        cb.release();
        assert.throws(() => cb.pointer, { message });
        assert.throws(() => cb._as_parameter_, { message });
        // A second release() is a no-op.
        cb.release();
      })();
      await collectReleasedCallbacks(gc);
    }
  });

  it("passing a released wrapper as an argument throws", async function () {
    const values = new Int32Array([3, 1, 2]);
    const P = c.CFUNCTYPE(c.c_int, c.c_void_p, c.c_void_p);
    const typedQsort = libc.func("qsort", c.c_void, [c.c_void_p, c.c_size_t, c.c_size_t, P]);
    const sync = c.callback(() => 0, c.c_int, [c.c_void_p, c.c_void_p]);
    sync.release();
    const instance = P(() => 0);
    instance.release();
    const threadSafe = c.threadSafeCallback(() => 0, c.c_int, [c.c_void_p, c.c_void_p]);
    threadSafe.release();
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

  it("keeps live addresses and JS handlers distinct across Worker environments", { skip: (MAX_CALLBACKS < 2 && "requires two simultaneously live callbacks") || (!existsSync(FIXTURE) && "native fixture not built") }, async function (t) {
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
    const replacementsPerRound = Math.min(8, MAX_CALLBACKS - 1);
    const roundsPerPool = Math.floor(MAX_CALLBACKS / (1 + replacementsPerRound));
    try {
      for (let round = 0; round < 10; round++) {
        if (round > 0 && round % roundsPerPool === 0) await collectReleasedCallbacks(gc);
        const cb = c.threadSafeCallback(() => 1, c.c_int32, [c.c_int32]);
        const pending = [0, 1, 2].map(() => loop.callAsync(cb, count));
        await new Promise((resolve) => setImmediate(resolve));
        cb.release();
        // These could reuse a trampoline freed while the threads still call it.
        const replacements = Array.from({ length: replacementsPerRound }, () => c.threadSafeCallback(() => 1000, c.c_int32, [c.c_int32]));
        const sums = await Promise.all(pending);
        for (const replacement of replacements) replacement.release();
        // Each call returns 1 before the release and 0 after it.
        for (const sum of sums) assert.ok(sum >= 0n && sum <= BigInt(count), `round ${round}: ${sum}`);
      }
    } finally {
      lib.close();
    }
  });

  it("recycles static trampoline slots across thousands of release() cycles", { skip: !existsSync(FIXTURE) && "native fixture not built" }, function () {
    const lib = new c.CDLL(FIXTURE);
    const invoke = lib.func("fixture_callback_i32", c.c_int32, [c.c_void_p, c.c_int32]);
    try {
      for (let i = 0; i < 5000; i++) {
        const cb = c.callback((v) => v + (i & 7), c.c_int32, [c.c_int32]);
        if ((i & 511) === 0) {
          assert.equal(invoke(cb, 10), 10 + (i & 7));
        }
        cb.release();
      }
    } finally {
      lib.close();
    }
  });

  it("reports clear exhaustion error beyond configured maxCallbacks and recovers after release()", function () {
    const maxCallbacks = MAX_CALLBACKS;
    assert.ok(Number.isInteger(maxCallbacks) && maxCallbacks >= 1);
    const live = [];
    try {
      assert.throws(
        () => {
          for (let i = 0; i < maxCallbacks + 64; i++) {
            live.push(c.callback(() => 0, c.c_int32, []));
          }
        },
        { message: /Failed to allocate FFI closure/ },
      );
      assert.ok(live.length > 0 && live.length <= maxCallbacks);
    } finally {
      for (const cb of live) cb.release();
    }
    for (const create of [c.callback, c.threadSafeCallback]) {
      using recovered = create((x) => x + 1, c.c_int32, [c.c_int32]);
      assert.equal(typeof recovered.pointer, "bigint");
    }
  });

  it("reclaims threadSafeCallback slots after release() and garbage collection", function () {
    const entryUrl = new URL("../../lib/index.js", import.meta.url).href;
    const script = `
      const c = await import(${JSON.stringify(entryUrl)});
      const collect = ${collectReleasedCallbacks.toString()};
      const cap = ${MAX_CALLBACKS};
      const batchSize = Math.min(1024, Math.max(1, Math.floor(cap / 2)));
      const batches = Math.max(3, Math.ceil((cap * 1.5) / batchSize));
      function releaseBatch() {
        for (let i = 0; i < batchSize; i++) {
          const cb = c.threadSafeCallback(() => 1, c.c_int32, [c.c_int32]);
          cb.release();
        }
      }
      for (let batch = 0; batch < batches; batch++) {
        releaseBatch();
        await collect(globalThis.gc);
      }
      const check = c.threadSafeCallback((x) => x * 3, c.c_int32, [c.c_int32]);
      if (typeof check.pointer !== "bigint") throw new Error("missing pointer");
      check.release();
    `;
    execFileSync(process.execPath, ["--expose-gc", "--input-type=module", "-e", script], { stdio: "pipe" });
  });

  it("safely tears down a Worker while native threads invoke a non-void threadSafeCallback", { skip: !existsSync(FIXTURE) && "native fixture not built" }, async function () {
    using lib = new c.CDLL(FIXTURE);
    const loopF64 = lib.func("fixture_callback_f64_loop", c.c_double, [c.c_void_p, c.c_int32]);
    const entryUrl = new URL("../../lib/index.js", import.meta.url).href;
    const workerSrc = `
      import { parentPort } from "node:worker_threads";
      const c = await import(${JSON.stringify(entryUrl)});
      const cb = c.threadSafeCallback((v) => v * 0.5 + 1.25, c.c_double, [c.c_int32]);
      parentPort.postMessage(cb.pointer);
      setInterval(() => {}, 1000);
    `;
    for (let round = 0; round < 6; round++) {
      const worker = new Worker(new URL(`data:text/javascript,${encodeURIComponent(workerSrc)}`), { execArgv: [] });
      const [ptr] = await once(worker, "message");
      const callers = [0, 1, 2].map(() => loopF64.callAsync(ptr, 600));
      await new Promise((resolve) => setTimeout(resolve, 2));
      await worker.terminate();
      const results = await Promise.all(callers);
      for (const r of results) {
        assert.equal(typeof r, "number");
        assert.ok(Number.isFinite(r) && r >= 0);
      }
    }
  });

  it("keeps callback trampolines mapped after the only Worker loading node-ctypes exits", { skip: !existsSync(FIXTURE) && "native fixture not built" }, function () {
    const entryUrl = new URL("../../lib/index.js", import.meta.url).href;
    const childScript = `
      import assert from "node:assert/strict";
      import { once } from "node:events";
      import { Worker } from "node:worker_threads";

      const entryUrl = ${JSON.stringify(entryUrl)};
      const fixturePath = ${JSON.stringify(FIXTURE)};

      for (const mode of ["natural", "terminate"]) {
        const startSrc = \`
          import assert from "node:assert/strict";
          import { parentPort } from "node:worker_threads";
          const c = await import(\${JSON.stringify(entryUrl)});
          const lib = new c.CDLL(\${JSON.stringify(fixturePath)});
          const start = lib.func("fixture_bg_callback_start", c.c_int32, [c.c_void_p]);
          const calls = lib.func("fixture_bg_callback_calls", c.c_int64, []);
          let jsCalls = 0;
          const cb = c.threadSafeCallback((v) => {
            jsCalls++;
            return v + 1;
          }, c.c_int32, [c.c_int32]);
          if (\${JSON.stringify(mode)} === "natural") cb.unref();
          assert.equal(start(cb), 0);
          while (calls() < 4n || jsCalls < 2) {
            await new Promise((r) => setTimeout(r, 2));
          }
          parentPort.postMessage({ beforeExit: calls() });
          if (\${JSON.stringify(mode)} === "terminate") {
            setInterval(() => {}, 1000);
          }
        \`;
        const worker = new Worker(new URL(\`data:text/javascript,\${encodeURIComponent(startSrc)}\`), { execArgv: [] });
        const workerExited = once(worker, "exit");
        const [{ beforeExit }] = await once(worker, "message");
        if (mode === "terminate") {
          await worker.terminate();
          await workerExited;
        } else {
          const [code] = await workerExited;
          assert.equal(code, 0);
        }

        // Zero Node environments now hold node-ctypes while the C thread keeps invoking the trampoline.
        await new Promise((r) => setTimeout(r, 60));

        const stopSrc = \`
          import { parentPort } from "node:worker_threads";
          const c = await import(\${JSON.stringify(entryUrl)});
          const lib = new c.CDLL(\${JSON.stringify(fixturePath)});
          const calls = lib.func("fixture_bg_callback_calls", c.c_int64, []);
          const stop = lib.func("fixture_bg_callback_stop", c.c_int64, []);
          const deadline = Date.now() + 2000;
          while (calls() <= \${beforeExit}n && Date.now() < deadline) {
            await new Promise((r) => setTimeout(r, 2));
          }
          parentPort.postMessage({ totalCalls: stop() });
        \`;
        const cleaner = new Worker(new URL(\`data:text/javascript,\${encodeURIComponent(stopSrc)}\`), { execArgv: [] });
        const cleanerExited = once(cleaner, "exit");
        const [{ totalCalls }] = await once(cleaner, "message");
        const [cleanCode] = await cleanerExited;
        assert.equal(cleanCode, 0);
        assert.ok(totalCalls > beforeExit, \`expected post-exit trampoline calls in \${mode} mode (\${totalCalls} <= \${beforeExit})\`);
      }
    `;
    execFileSync(process.execPath, ["--input-type=module", "-e", childScript], { stdio: "pipe" });
  });

  it("rolls back or releases slot, TSFN, and cleanup hook cleanly on throwing or reentrant pointer setters", async function () {
    const beforeStats = c.getCallbackPoolStats();
    class BadCallback extends c.Callback {
      set pointer(_) {
        throw new Error("boom-sync");
      }
    }
    class BadThreadSafeCallback extends c.ThreadSafeCallback {
      set pointer(_) {
        throw new Error("boom-tsfn");
      }
    }
    class ReleasingCallback extends c.Callback {
      get pointer() {
        return super.pointer;
      }
      set pointer(_) {
        this.release();
      }
    }
    class ReleasingThreadSafeCallback extends c.ThreadSafeCallback {
      get pointer() {
        return super.pointer;
      }
      set pointer(_) {
        this.release();
      }
    }
    assert.throws(() => new BadCallback(() => 0, c.CType.INT32, []), { message: "boom-sync" });
    assert.throws(() => new BadThreadSafeCallback(() => 0, c.CType.INT32, []), { message: "boom-tsfn" });
    (() => {
      const relSync = new ReleasingCallback(() => 0, c.CType.INT32, []);
      const relTs = new ReleasingThreadSafeCallback(() => 0, c.CType.INT32, []);
      assert.throws(() => relSync.pointer, { message: "Callback has been released" });
      assert.throws(() => relTs.pointer, { message: "ThreadSafeCallback has been released" });
    })();
    await collectReleasedCallbacks(gc);
    const afterStats = c.getCallbackPoolStats();
    assert.equal(afterStats.active, beforeStats.active);
    assert.equal(afterStats.reserved, beforeStats.reserved);
    assert.equal(afterStats.free, beforeStats.free);

    // Verify in a Worker exiting naturally and via terminate() that no dangling CleanupHook or TSFN remains.
    const entryUrl = new URL("../../lib/index.js", import.meta.url).href;
    for (const mode of ["natural", "terminate"]) {
      const src = `
        import assert from "node:assert/strict";
        import { parentPort } from "node:worker_threads";
        const c = await import(${JSON.stringify(entryUrl)});
        class BadTs extends c.ThreadSafeCallback {
          set pointer(_) {
            throw new Error("worker-boom");
          }
        }
        class ReleasingTs extends c.ThreadSafeCallback {
          set pointer(_) {
            this.release();
          }
        }
        for (let i = 0; i < 4; i++) {
          assert.throws(() => new BadTs(() => 0, c.CType.INT32, []), { message: "worker-boom" });
        }
        const r = new ReleasingTs(() => 0, c.CType.INT32, []);
        assert.throws(() => r.getPointer(), { message: "ThreadSafeCallback has been released" });
        parentPort.postMessage("ok");
        if (${JSON.stringify(mode)} === "terminate") setInterval(() => {}, 1000);
      `;
      const worker = new Worker(new URL(`data:text/javascript,${encodeURIComponent(src)}`), { execArgv: [] });
      const exited = once(worker, "exit");
      assert.deepEqual(await once(worker, "message"), ["ok"]);
      if (mode === "terminate") {
        await worker.terminate();
        await exited;
      } else {
        assert.deepEqual(await exited, [0]);
      }
    }
  });
});
