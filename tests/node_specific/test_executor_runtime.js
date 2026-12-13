/**
 * Executor: a native thread owned by node-ctypes with a FIFO queue.
 * fn.callOn(executor, ...args) is fn.callAsync(...args) on that thread:
 * - calls run one at a time, in arrival order, off the JavaScript thread and
 *   off the libuv pool, and each promise settles exactly once;
 * - conversions, out parameters, structures, variadic arguments and errcheck
 *   are those of callAsync;
 * - queued calls can be cancelled with an AbortSignal;
 * - close() drains the accepted calls, then stops the thread; later calls reject;
 * - an idle executor does not keep the process alive, a busy one does, and
 *   process.exit() / worker termination during a call do not hang.
 */

import assert from "node:assert";
import { describe, it } from "node:test";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { Worker } from "node:worker_threads";
import * as ctypes from "node-ctypes";

const { CDLL, WinDLL, CFUNCTYPE, Executor, Structure, POINTER, byref, c_char_p, c_int32, c_size_t, c_uint32, c_void_p } = ctypes;

const platform = process.platform;
const LIBC = platform === "win32" ? "msvcrt.dll" : platform === "darwin" ? "libc.dylib" : "libc.so.6";
const FIXTURE = path.join(import.meta.dirname, "..", "..", "build", "fixture", `ctypes_test_fixture${platform === "win32" ? ".dll" : platform === "darwin" ? ".dylib" : ".so"}`);

// Current thread identity and a blocking sleep in milliseconds.
function threadApi() {
  if (platform === "win32") {
    const kernel32 = new WinDLL("kernel32.dll");
    const sleep = kernel32.func("Sleep", null, [c_uint32]);
    return { threadId: kernel32.func("GetCurrentThreadId", c_uint32, []), sleep, ms: (value) => value };
  }
  const libc = new CDLL(LIBC);
  return { threadId: libc.func("pthread_self", c_void_p, []), sleep: libc.func("usleep", c_int32, [c_uint32]), ms: (value) => value * 1000 };
}

class FixturePoint extends Structure {
  static _fields_ = [
    ["x", c_int32],
    ["y", c_int32],
  ];
}

const childOptions = { cwd: import.meta.dirname, timeout: 20000, encoding: "utf8" };
const SLEEP_SOURCE = `
  const platform = process.platform;
  const lib = platform === "win32" ? new ctypes.WinDLL("kernel32.dll") : new ctypes.CDLL(platform === "darwin" ? "libc.dylib" : "libc.so.6");
  const sleep = platform === "win32" ? lib.func("Sleep", null, [ctypes.c_uint32]) : lib.func("usleep", ctypes.c_int32, [ctypes.c_uint32]);
  const ms = (value) => (platform === "win32" ? value : value * 1000);
`;

describe("Executor calls", function () {
  it("run on one thread, not the JavaScript thread, in order, each settled once", async function () {
    const { threadId } = threadApi();
    const executor = new Executor();
    try {
      const main = threadId();
      const settled = [];
      const calls = Array.from({ length: 500 }, (_, index) => threadId.callOn(executor).then((id) => (settled.push(index), id)));
      // Calls completed inline (spin) are already counted as completed.
      assert.strictEqual(executor.pending + executor.completed, 500);
      const ids = new Set(await Promise.all(calls));
      assert.strictEqual(ids.size, 1, "a single executor thread");
      assert.notStrictEqual([...ids][0], main, "not the JavaScript thread");
      assert.deepStrictEqual(
        settled,
        calls.map((_, index) => index),
      );
      assert.strictEqual(executor.pending, 0);
      assert.strictEqual(executor.completed, 500);
    } finally {
      await executor.close();
    }
  });

  it("keep the event loop free during a long call", async function () {
    const { sleep, ms } = threadApi();
    const executor = new Executor();
    let ticks = 0;
    const timer = setInterval(() => ticks++, 1);
    try {
      await sleep.callOn(executor, ms(200));
    } finally {
      clearInterval(timer);
      await executor.close();
    }
    assert.ok(ticks >= 5, `timers ran during the call (${ticks} ticks)`);
  });

  it("do not wait for the libuv pool", async function () {
    const { threadId, sleep, ms } = threadApi();
    const executor = new Executor();
    try {
      // Every pool worker is busy: a callAsync would wait, callOn does not.
      const workers = Number(process.env.UV_THREADPOOL_SIZE ?? 4);
      let poolDone = false;
      const pool = Promise.all(Array.from({ length: workers }, () => sleep.callAsync(ms(800)))).then(() => (poolDone = true));
      await threadId.callOn(executor);
      assert.strictEqual(poolDone, false, "the executor answered while the pool was busy");
      await pool;
    } finally {
      await executor.close();
    }
  });

  it("use the conversions, out parameters and errcheck of callAsync", async function () {
    const lib = new CDLL(FIXTURE);
    const libc = new CDLL(LIBC);
    const executor = new Executor();
    try {
      const make = lib.func("fixture_point_make", FixturePoint, [c_int32, c_int32]);
      const sum = lib.func("fixture_point_sum", c_int32, [FixturePoint]);
      const extra = lib.func("fixture_point_sum_extra", c_int32, [FixturePoint, c_int32]);
      const strlen = libc.func("strlen", c_size_t, [c_char_p]);

      const point = await make.callOn(executor, 3, 4);
      assert.ok(point instanceof FixturePoint);
      assert.deepStrictEqual([point.x, point.y], [3, 4]);
      assert.strictEqual(await sum.callOn(executor, FixturePoint.create({ x: 5, y: 6 })), await sum.callAsync(FixturePoint.create({ x: 5, y: 6 })));
      assert.strictEqual(await extra.callOn(executor, point, 2, new c_int32(10), new c_int32(20)), await extra.callAsync(point, 2, new c_int32(10), new c_int32(20)));
      assert.strictEqual(Number(await strlen.callOn(executor, "hello")), 5);

      // errcheck runs on the JavaScript thread with the call arguments.
      strlen.errcheck = (result, func, args) => `${args[0]}:${result}`;
      assert.strictEqual(await strlen.callOn(executor, "abc"), "abc:3");
      strlen.errcheck = null;

      // Out parameter through memory passed by reference.
      const divmod = lib.func("fixture_divmod", c_int32, [c_int32, c_int32, POINTER(c_int32)]);
      const remainder = new c_int32();
      assert.strictEqual(await divmod.callOn(executor, 17, 5, byref(remainder)), 3);
      assert.strictEqual(remainder.value, 2);

      // paramflags wrapper, CFUNCTYPE pointer and lazy library attribute.
      const paramflags = CFUNCTYPE(c_int32, c_int32, c_int32, POINTER(c_int32)).bind(lib, "fixture_divmod", [
        [1, "a"],
        [1, "b"],
        [2, "remainder"],
      ]);
      assert.strictEqual(await paramflags.callOn(executor, 17, 5), 2);
      const pointer = CFUNCTYPE(c_size_t, c_char_p)(strlen.address);
      assert.strictEqual(Number(await pointer.callOn(executor, "abcd")), 4);
      libc.strlen.restype = c_size_t;
      libc.strlen.argtypes = [c_char_p];
      assert.strictEqual(Number(await libc.strlen.callOn(executor, "abcdef")), 6);
      assert.strictEqual(executor.completed, 9);
    } finally {
      await executor.close();
      lib.close();
    }
  });

  it("reject an invalid target without running", async function () {
    const { threadId } = threadApi();
    await assert.rejects(threadId.callOn({}), /requires an Executor/);
    await assert.rejects(threadId.callOn(null), /requires an Executor/);
    await assert.rejects(threadId.callOn({ executor: new Executor(), signal: {} }), /AbortSignal/);
    const executor = new Executor();
    try {
      for (const key of ["executor", "signal"]) {
        const error = new Error(key);
        const target = {
          executor,
          get [key]() {
            throw error;
          },
        };
        await assert.rejects(threadId.callOn(target), (cause) => cause === error);
      }
      assert.strictEqual(executor.completed, 0);
    } finally {
      await executor.close();
    }
  });

  it("keep the library loaded until they complete", async function () {
    const lib = platform === "win32" ? new WinDLL("kernel32.dll") : new CDLL(LIBC);
    const sleep = platform === "win32" ? lib.func("Sleep", null, [c_uint32]) : lib.func("usleep", c_int32, [c_uint32]);
    const executor = new Executor();
    try {
      const pending = sleep.callOn(executor, platform === "win32" ? 50 : 50000);
      assert.throws(() => lib.close(), /calls to its functions are in progress/);
      await pending;
      lib.close();
    } finally {
      await executor.close();
    }
  });
});

describe("Executor spin", function () {
  it("validates the spin option", function () {
    assert.throws(() => new Executor({ spin: "50" }), TypeError);
    assert.throws(() => new Executor({ spin: -1 }), RangeError);
    assert.throws(() => new Executor({ spin: 20000 }), RangeError);
    assert.throws(() => new Executor({ spin: NaN }), RangeError);
    for (const spin of [0, 1, 50, 10000]) new Executor({ spin }).close();
  });

  for (const spin of [0, 50]) {
    it(`settles awaited calls in order on the executor thread (spin ${spin})`, async function () {
      const { threadId } = threadApi();
      const executor = new Executor({ spin });
      try {
        const main = threadId();
        const ids = new Set();
        for (let index = 0; index < 300; index++) ids.add(await threadId.callOn(executor));
        // Awaited calls interleaved with a burst.
        const burst = Array.from({ length: 100 }, () => threadId.callOn(executor));
        ids.add(await threadId.callOn(executor));
        for (const id of await Promise.all(burst)) ids.add(id);
        assert.strictEqual(ids.size, 1);
        assert.notStrictEqual([...ids][0], main);
        assert.strictEqual(executor.completed, 401);
        assert.strictEqual(executor.pending, 0);
      } finally {
        await executor.close();
      }
    });
  }

  it("lets errcheck call the same executor while an awaited call completes", async function () {
    const { threadId } = threadApi();
    const inner = platform === "win32" ? new WinDLL("kernel32.dll").func("GetCurrentThreadId", c_uint32, []) : new CDLL(LIBC).func("pthread_self", c_void_p, []);
    const executor = new Executor();
    try {
      let order = [];
      threadId.errcheck = (result) => {
        order.push("errcheck");
        return inner.callOn(executor).then((again) => [result, again]);
      };
      for (let index = 0; index < 50; index++) {
        order = [];
        const pending = threadId.callOn(executor);
        order.push("returned");
        const [first, second] = await pending;
        assert.strictEqual(first, second, "both on the executor thread");
        assert.strictEqual(order.length, 2);
      }
    } finally {
      threadId.errcheck = null;
      await executor.close();
    }
  });

  it("validates the spinLimit option", function () {
    assert.throws(() => new Executor({ spinLimit: "500" }), TypeError);
    assert.throws(() => new Executor({ spinLimit: -1 }), RangeError);
    assert.throws(() => new Executor({ spinLimit: 20000 }), RangeError);
    for (const spinLimit of [0, 100, 500, 10000]) new Executor({ spinLimit }).close();
  });

  // The inline wait per function (_inlineBudget, in microseconds) follows the
  // durations measured on the executor thread: these tests do not depend on how
  // fast the machine is (whether a wait succeeds does).

  it("waits longer than spin for a function that needs it, up to spinLimit", async function () {
    const lib = new CDLL(FIXTURE);
    const busy = lib.func("fixture_busy_wait_us", c_uint32, [c_uint32]);
    // A wide spinLimit: under load (other tests in parallel) the measured durations grow.
    const executor = new Executor({ spinLimit: 2000 });
    const limited = new Executor({ spinLimit: 0 });
    try {
      assert.equal(executor._inlineBudget(busy.address), 50, "spin for a function not called yet");
      // 100 us: more than spin (50 us), within spinLimit.
      for (let index = 0; index < 10; index++) await busy.callOn(executor, 100);
      const budget = executor._inlineBudget(busy.address);
      assert.ok(budget > 50 && budget <= 2000, `budget ${budget.toFixed(0)} us`);
      // spinLimit 0: never more than spin, so no wait for a function slower than spin.
      for (let index = 0; index < 10; index++) await busy.callOn(limited, 100);
      assert.equal(limited._inlineBudget(busy.address), 0);
    } finally {
      await executor.close();
      await limited.close();
      lib.close();
    }
  });

  it("does not wait for a slow function, without penalizing the others", async function () {
    const lib = new CDLL(FIXTURE);
    const busy = lib.func("fixture_busy_wait_us", c_uint32, [c_uint32]);
    const fast = lib.func("fixture_benchmark_zero", c_int32, []);
    const executor = new Executor();
    try {
      for (let index = 0; index < 5; index++) {
        // 3 ms, beyond spinLimit, alternated with a fast function.
        await busy.callOn(executor, 3000);
        await fast.callOn(executor);
      }
      assert.equal(executor._inlineBudget(busy.address), 0, "no wait for the slow function");
      assert.ok(executor._inlineBudget(fast.address) >= 50, "the fast one keeps its wait");
    } finally {
      await executor.close();
      lib.close();
    }
  });

  it("waits again for a function that becomes fast", async function () {
    const lib = new CDLL(FIXTURE);
    const busy = lib.func("fixture_busy_wait_us", c_uint32, [c_uint32]);
    const executor = new Executor();
    try {
      for (let index = 0; index < 5; index++) await busy.callOn(executor, 3000);
      assert.equal(executor._inlineBudget(busy.address), 0);
      // Shorter durations weigh 1/2: a few calls bring the typical duration back within spinLimit.
      for (let index = 0; index < 30; index++) await busy.callOn(executor, 5);
      assert.ok(executor._inlineBudget(busy.address) >= 50);
    } finally {
      await executor.close();
      lib.close();
    }
  });

  it("lets the event loop turn during awaited calls and bursts", async function () {
    const { threadId } = threadApi();
    const executor = new Executor();
    try {
      // Awaited calls in sequence: immediates and timers still run between them.
      let immediates = 0;
      let ticks = 0;
      const timer = setInterval(() => ticks++, 1);
      const started = performance.now();
      let calls = 0;
      while (performance.now() - started < 200) {
        setImmediate(() => immediates++);
        await threadId.callOn(executor);
        calls++;
      }
      clearInterval(timer);
      // The loop turned between awaited calls (how often depends on the load of the machine).
      assert.ok(immediates > 0, `immediates ran (${immediates} for ${calls} calls)`);
      // Windows timers fire about every 15.6 ms, and less often on a loaded machine.
      assert.ok(ticks >= 3, `timers ran (${ticks})`);
      // A burst submitted in one go blocks the JavaScript thread for about one slice at most.
      const before = performance.now();
      const burst = Array.from({ length: 20000 }, () => threadId.callOn(executor));
      const submitting = performance.now() - before;
      assert.ok(executor.pending > 0, "the burst is still queued");
      await Promise.all(burst);
      assert.ok(submitting < 1000, `submitted in ${submitting.toFixed(1)} ms`);
    } finally {
      await executor.close();
    }
  });

  it("falls back to the notification for slow calls and recovers for fast ones", { timeout: 30000 }, async function () {
    const { threadId, sleep, ms } = threadApi();
    const executor = new Executor({ spin: 50 });
    try {
      let ticks = 0;
      const timer = setInterval(() => ticks++, 1);
      for (let index = 0; index < 10; index++) await sleep.callOn(executor, ms(5));
      clearInterval(timer);
      assert.ok(ticks >= 5, `timers ran between slow calls (${ticks})`);
      // After 10 slow calls the backoff skips at most a few tens of inline waits.
      for (let index = 0; index < 300; index++) await threadId.callOn(executor);
      assert.strictEqual(executor.completed, 310);
    } finally {
      await executor.close();
    }
  });

  it("serves thread-safe callbacks from the executor thread while waiting", async function () {
    const lib = new CDLL(FIXTURE);
    const executor = new Executor({ spin: 10000 });
    const Point = ctypes.struct({ x: c_int32, y: c_int32 });
    const callback = ctypes.threadSafeCallback((point) => point.x + point.y, c_int32, [Point]);
    try {
      const invoke = lib.func("fixture_point_callback", c_int32, [c_void_p, c_int32, c_int32]);
      for (let index = 0; index < 100; index++) assert.strictEqual(await invoke.callOn(executor, callback.pointer, index, 7), index + 7);
    } finally {
      callback.release();
      await executor.close();
      lib.close();
    }
  });
});

describe("Executor completion notifications", function () {
  // Each call of the burst marks its own byte from the executor thread. The
  // JavaScript thread waits for every mark without yielding, so all the
  // completions are queued before any delivery can run: however slow the
  // machine, coalescing must then deliver them together, not one by one.
  it("coalesces the notifications of a burst, completing each call once and in order", async function () {
    const { createHook } = await import("node:async_hooks");
    const memset = new CDLL(LIBC).func("memset", c_void_p, [c_void_p, c_int32, c_size_t]);
    const executor = new Executor({ spin: 0 });
    const resources = new Set();
    let deliveries = 0;
    const hook = createHook({
      init(asyncId, type) {
        if (type === "node-ctypes Executor") resources.add(asyncId);
      },
      before(asyncId) {
        if (resources.has(asyncId)) deliveries++;
      },
    }).enable();
    const count = 2000;
    const marks = Buffer.alloc(count);
    const base = BigInt(ctypes.addressof(marks));
    try {
      await memset.callOn(executor, marks, 0, 1);
      deliveries = 0;
      const order = [];
      const calls = Array.from({ length: count }, (_, index) => memset.callOn(executor, base + BigInt(index), 1, 1).then(() => order.push(index)));
      const deadline = Date.now() + 60_000;
      for (let next = 0; next < count;) {
        if (Atomics.load(marks, next) === 1) next++;
        else assert.ok(Date.now() < deadline, `executor marked ${next} of ${count} calls`);
      }
      await Promise.all(calls);
      // Without coalescing, notifications posted per call would still arrive.
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.deepStrictEqual(
        order,
        calls.map((_, index) => index),
        "each call completed once, in order",
      );
      assert.strictEqual(executor.pending, 0);
      assert.ok(deliveries <= 2, `${deliveries} deliveries for ${count} calls`);
    } finally {
      hook.disable();
      await executor.close();
    }
  });
});

describe("Executor call identity", function () {
  // The executor of a call and its identity (for cancellation) belong to that
  // call: argument adapters and errcheck can run JavaScript, including other
  // callOn, between the start of callOn and its return.
  function threadFunctions() {
    const lib = new CDLL(FIXTURE);
    const plain = lib.func("fixture_current_thread", ctypes.c_uint64, [c_void_p]);
    return { lib, plain };
  }

  it("runs a call on its executor when an argument adapter calls another executor", async function () {
    const { lib, plain } = threadFunctions();
    const executor = new Executor({ spin: 0 });
    const other = new Executor({ spin: 0 });
    try {
      const executorThread = await plain.callOn(executor, null);
      const otherThread = await plain.callOn(other, null);
      assert.notStrictEqual(executorThread, otherThread);
      const nested = [];
      class Probe extends c_void_p {
        static from_param(value) {
          nested.push(plain.callOn(other, null), plain.callOn(executor, null));
          return value;
        }
      }
      const probed = lib.func("fixture_current_thread", ctypes.c_uint64, [Probe]);
      assert.strictEqual(await probed.callOn(executor, null), executorThread, "the outer call on its executor");
      assert.deepStrictEqual(await Promise.all(nested), [otherThread, executorThread], "the nested calls on theirs");
    } finally {
      await executor.close();
      await other.close();
      lib.close();
    }
  });

  it("runs a call on its executor when an argument adapter calls the same function", async function () {
    const { lib, plain } = threadFunctions();
    const executor = new Executor({ spin: 0 });
    const other = new Executor({ spin: 0 });
    try {
      const executorThread = await plain.callOn(executor, null);
      const otherThread = await plain.callOn(other, null);
      let nested = null;
      let reentered = false;
      class Probe extends c_void_p {
        static from_param(value) {
          if (!reentered) {
            reentered = true;
            // The same function, reentered from its own argument conversion.
            nested = probed.callOn(other, null);
          }
          return value;
        }
      }
      const probed = lib.func("fixture_current_thread", ctypes.c_uint64, [Probe]);
      assert.strictEqual(await probed.callOn(executor, null), executorThread);
      assert.strictEqual(await nested, otherThread);
      // A plain callAsync of the same function from the adapter stays on the libuv pool.
      reentered = false;
      let pooled = null;
      class PoolProbe extends c_void_p {
        static from_param(value) {
          if (!reentered) {
            reentered = true;
            pooled = pooledFn.callAsync(null);
          }
          return value;
        }
      }
      const pooledFn = lib.func("fixture_current_thread", ctypes.c_uint64, [PoolProbe]);
      assert.strictEqual(await pooledFn.callOn(executor, null), executorThread);
      const poolThread = await pooled;
      assert.notStrictEqual(poolThread, executorThread);
      assert.notStrictEqual(poolThread, otherThread);
    } finally {
      await executor.close();
      await other.close();
      lib.close();
    }
  });

  // The defect needs an inline completion. On a loaded machine an inline wait
  // can expire, and each expired wait makes the executor skip the next waits
  // of that function (per-executor backoff); the 1 ms of inline completions per
  // event loop turn can also be spent. So each attempt uses a new executor,
  // started with another function so that the measured one has no history, and
  // a fresh event loop turn. Attempts stop at `budget` milliseconds: an attempt
  // without inline completion waits for a 100 ms call, and the suite runs with
  // a 5 s timeout.
  async function cancelAfterInlineCompletion(options, budget) {
    const { sleep, ms, threadId } = threadApi();
    const deadline = Date.now() + budget;
    let attempts = 0;
    try {
      while (attempts < 50 && Date.now() < deadline) {
        attempts++;
        const executor = new Executor(options);
        try {
          await sleep.callOn(executor, 0);
          // The turn marker is delivered in the poll phase, before setImmediate runs.
          await new Promise((resolve) => setImmediate(resolve));
          const controller = new AbortController();
          let blocking = null;
          let behind = null;
          threadId.errcheck = (result) => {
            threadId.errcheck = null;
            blocking = sleep.callOn(executor, ms(100));
            behind = threadId.callOn(executor);
            return result;
          };
          const inlineBefore = executor._inlineCompleted;
          const outer = threadId.callOn({ executor, signal: controller.signal });
          const inline = executor._inlineCompleted > inlineBefore;
          threadId.errcheck = null;
          if (!inline) {
            await outer;
            await Promise.all([blocking, behind]);
            continue;
          }
          // The outer call completed inline: aborting its signal must not cancel the calls its errcheck queued.
          controller.abort(new Error("abort OUTER only"));
          await outer;
          await assert.doesNotReject(blocking, "the blocking call queued by errcheck");
          await assert.doesNotReject(behind, "the call queued behind it");
          return { checked: true, attempts };
        } finally {
          threadId.errcheck = null;
          await executor.close();
        }
      }
      return { checked: false, attempts };
    } finally {
      threadId.errcheck = null;
    }
  }

  // When every wait still expires (more busy threads than cores, as with many
  // test files in parallel) the scenario cannot be produced: the test is
  // skipped, within the suite timeout, not failed.
  it("cancels only its own call, also after an inline completion whose errcheck queued others", async function (t) {
    const { checked, attempts } = await cancelAfterInlineCompletion({ spin: 10_000, spinLimit: 10_000 }, 3000);
    if (!checked) t.skip(`no inline completion in ${attempts} attempts within 3 s: the executor thread never ran within 10 ms`);
  });

  // The branch without inline completions (spin: 0 never waits inline) stops
  // at its time budget instead of running into the test timeout.
  it("stops the inline cancellation attempts at their time budget", async function () {
    const started = Date.now();
    const { checked, attempts } = await cancelAfterInlineCompletion({ spin: 0 }, 300);
    const elapsed = Date.now() - started;
    assert.strictEqual(checked, false);
    assert.ok(attempts >= 1, `${attempts} attempts`);
    assert.ok(elapsed < 3000, `${elapsed} ms for a 300 ms budget`);
  });

  it("does not run a call whose signal is aborted while its arguments are prepared", async function () {
    const { sleep, ms } = threadApi();
    const { lib } = threadFunctions();
    const executor = new Executor();
    try {
      const blocking = sleep.callOn(executor, ms(100));
      const controller = new AbortController();
      const reason = new Error("aborted during preparation");
      class Aborting extends c_void_p {
        static from_param(value) {
          controller.abort(reason);
          return value;
        }
      }
      const aborting = lib.func("fixture_current_thread", ctypes.c_uint64, [Aborting]);
      await assert.rejects(aborting.callOn({ executor, signal: controller.signal }, null), (error) => error === reason);
      await blocking;
      assert.strictEqual(executor.completed, 1, "only the blocking call ran");
      // A call already queued is still cancelled, a started one completes.
      const running = sleep.callOn(executor, ms(100));
      const queuedController = new AbortController();
      const queued = sleep.callOn({ executor, signal: queuedController.signal }, ms(1));
      queuedController.abort(reason);
      await assert.rejects(queued, (error) => error === reason);
      await running;
    } finally {
      await executor.close();
      lib.close();
    }
  });
});

describe("Executor cancellation", function () {
  it("rejects a queued call with the abort reason and runs the others", async function () {
    const { sleep, threadId, ms } = threadApi();
    const executor = new Executor();
    try {
      const controller = new AbortController();
      const running = sleep.callOn(executor, ms(100));
      const queued = threadId.callOn({ executor, signal: controller.signal });
      const after = threadId.callOn(executor);
      const reason = new Error("stop");
      controller.abort(reason);
      await assert.rejects(queued, (error) => error === reason);
      await running;
      await after;
      assert.strictEqual(executor.pending, 0);
      assert.strictEqual(executor.completed, 2);
    } finally {
      await executor.close();
    }
  });

  it("lets a started call complete", async function () {
    const lib = new CDLL(FIXTURE);
    const executor = new Executor();
    const controller = new AbortController();
    const Point = ctypes.struct({ x: c_int32, y: c_int32 });
    // The native call invokes this callback from the executor thread: the call
    // has started when it runs (no timing assumption), and it aborts there.
    const callback = ctypes.threadSafeCallback(
      (point) => {
        controller.abort(new Error("too late"));
        return point.x + point.y;
      },
      c_int32,
      [Point],
    );
    try {
      const invoke = lib.func("fixture_point_callback", c_int32, [c_void_p, c_int32, c_int32]);
      assert.strictEqual(await invoke.callOn({ executor, signal: controller.signal }, callback.pointer, 2, 3), 5);
      assert.ok(controller.signal.aborted);
    } finally {
      callback.release();
      await executor.close();
      lib.close();
    }
  });

  it("rejects at once with an aborted signal", async function () {
    const { threadId } = threadApi();
    const executor = new Executor();
    try {
      const reason = new Error("already");
      await assert.rejects(threadId.callOn({ executor, signal: AbortSignal.abort(reason) }), (error) => error === reason);
      assert.strictEqual(executor.completed, 0);
      assert.strictEqual(executor.running, false, "no thread started");
    } finally {
      await executor.close();
    }
  });
});

describe("Executor close", function () {
  it("drains accepted calls, then stops the thread; later calls reject", async function () {
    const { sleep, threadId, ms } = threadApi();
    const executor = new Executor();
    const accepted = Array.from({ length: 5 }, () => sleep.callOn(executor, ms(20)));
    assert.strictEqual(executor.running, true);
    const closing = executor.close();
    assert.strictEqual(executor.close(), closing, "the same promise");
    assert.strictEqual(executor.closed, true);
    await assert.rejects(threadId.callOn(executor), /Executor is closed/);
    let settled = 0;
    for (const call of accepted) call.then(() => settled++);
    await closing;
    assert.strictEqual(settled, 5, "accepted calls settled before close()");
    assert.strictEqual(executor.running, false);
    assert.strictEqual(executor.completed, 5);
  });

  it("closes an executor that never ran", async function () {
    const executor = new Executor();
    await executor.close();
    assert.strictEqual(executor.running, false);
  });
});

describe("Executor and the process lifetime", function () {
  it("an idle executor does not keep the process alive", function () {
    const script = `
      import * as ctypes from "node-ctypes";
      ${SLEEP_SOURCE}
      const executor = new ctypes.Executor();
      await sleep.callOn(executor, ms(10));
      console.log("idle");
    `;
    const child = spawnSync(process.execPath, ["--input-type=module", "-e", script], childOptions);
    assert.strictEqual(child.error, undefined, "the process did not exit");
    assert.strictEqual(child.status, 0, child.stderr);
    assert.match(child.stdout, /idle/);
  });

  it("an idle executor without references is collected and its thread stopped", function () {
    const script = `
      import * as ctypes from "node-ctypes";
      ${SLEEP_SOURCE}
      let executor = new ctypes.Executor();
      await sleep.callOn(executor, ms(5));
      // An errcheck that queues another call while the executor settles.
      let inner;
      sleep.errcheck = (result) => {
        sleep.errcheck = null;
        inner = sleep.callOn(executor, ms(5));
        return result;
      };
      await sleep.callOn(executor, ms(5));
      await inner;
      if (executor.pending !== 0 || executor.completed !== 3) throw new Error("unbalanced");
      const weak = new WeakRef(executor);
      executor = null;
      for (let i = 0; i < 10 && weak.deref() !== undefined; i++) {
        await new Promise((resolve) => setTimeout(resolve, 10));
        globalThis.gc();
      }
      console.log(weak.deref() === undefined ? "collected" : "alive");
    `;
    const child = spawnSync(process.execPath, ["--expose-gc", "--input-type=module", "-e", script], childOptions);
    assert.strictEqual(child.status, 0, child.stderr);
    assert.match(child.stdout, /collected/);
  });

  it("a pending call keeps the process alive until it completes", function () {
    const script = `
      import * as ctypes from "node-ctypes";
      ${SLEEP_SOURCE}
      const executor = new ctypes.Executor();
      sleep.callOn(executor, ms(200)).then(() => console.log("completed"));
    `;
    const child = spawnSync(process.execPath, ["--input-type=module", "-e", script], childOptions);
    assert.strictEqual(child.status, 0, child.stderr);
    assert.match(child.stdout, /completed/);
  });

  it("process.exit() during a call does not hang", function () {
    const script = `
      import * as ctypes from "node-ctypes";
      ${SLEEP_SOURCE}
      const executor = new ctypes.Executor();
      sleep.callOn(executor, ms(5000));
      sleep.callOn(executor, ms(5000));
      setTimeout(() => process.exit(0), 100);
    `;
    const started = performance.now();
    const child = spawnSync(process.execPath, ["--input-type=module", "-e", script], childOptions);
    assert.strictEqual(child.status, 0, child.stderr);
    assert.ok(performance.now() - started < 4000, "exit did not wait for the running call");
  });

  it("works in a worker thread, whose terminate() waits for the running call", { timeout: 15000 }, async function () {
    // A data: module resolves only absolute specifiers.
    const source = `
      import { parentPort } from "node:worker_threads";
      import * as ctypes from "${import.meta.resolve("node-ctypes")}";
      ${SLEEP_SOURCE}
      const executor = new ctypes.Executor();
      await sleep.callOn(executor, ms(10));
      sleep.callOn(executor, ms(900));
      sleep.callOn(executor, ms(5000));
      // "ready" only once the 900 ms call is running: a call still queued at
      // terminate() is dropped, not joined.
      setTimeout(() => parentPort.postMessage("ready"), 100);
    `;
    const worker = new Worker(new URL(`data:text/javascript,${encodeURIComponent(source)}`), { execArgv: [] });
    const message = await new Promise((resolve, reject) => {
      worker.once("message", resolve);
      worker.once("error", reject);
    });
    assert.strictEqual(message, "ready");
    const started = performance.now();
    await worker.terminate();
    // The running call is joined (its memory and callbacks belong to the worker); the queued one is dropped.
    const elapsed = performance.now() - started;
    assert.ok(elapsed > 300, `terminate() returned after ${elapsed} ms, before the running call`);
    assert.ok(elapsed < 4500, `terminate() ran the queued call too (${elapsed} ms)`);
  });

  it("worker.terminate() during callOn does not crash when the worker is the sole loader of a DLL", { timeout: 15000 }, function () {
    // Run in a fresh child process whose main thread never loads FIXTURE so
    // the worker is the sole module holder when terminate() joins the executor.
    const ctypesUrl = import.meta.resolve("node-ctypes");
    const workerSource = `
      import { parentPort } from "node:worker_threads";
      import * as ctypes from ${JSON.stringify(ctypesUrl)};
      const lib = new ctypes.CDLL(${JSON.stringify(FIXTURE)});
      const waitUs = lib.func("fixture_busy_wait_us", ctypes.c_uint32, [ctypes.c_uint32]);
      const executor = new ctypes.Executor({ spin: 0 });
      await waitUs.callOn(executor, 100);
      waitUs.callOn(executor, 300_000);
      parentPort.postMessage("running");
    `;
    const script = `
      import { Worker } from "node:worker_threads";
      const worker = new Worker(new URL("data:text/javascript," + encodeURIComponent(${JSON.stringify(workerSource)})), { execArgv: [] });
      await new Promise((resolve, reject) => {
        worker.once("message", resolve);
        worker.once("error", reject);
      });
      await new Promise((resolve) => setTimeout(resolve, 30));
      await worker.terminate();
      await new Promise((resolve) => setTimeout(resolve, 350));
      console.log("survived");
    `;
    const child = spawnSync(process.execPath, ["--input-type=module", "-e", script], childOptions);
    assert.strictEqual(child.error, undefined);
    assert.strictEqual(child.status, 0, child.stderr);
    assert.match(child.stdout, /survived/);
  });

  // Worker startup dominates: the suite-wide --test-timeout is too short under load.
  it("a worker can terminate at any point of its calls, with calls queued", { timeout: 60000 }, async function () {
    // Termination can land while a call (sync, callAsync or callOn) is being
    // prepared, queued, running or completing: none of these may crash the
    // process, also when Node-API can no longer throw a JavaScript exception.
    const source = `
      import { parentPort } from "node:worker_threads";
      import * as ctypes from "${import.meta.resolve("node-ctypes")}";
      ${SLEEP_SOURCE}
      const executor = new ctypes.Executor();
      parentPort.postMessage("ready");
      for (;;) {
        sleep(0);
        sleep.callAsync(ms(1));
        sleep.callOn(executor, ms(1));
        sleep.callOn(executor, ms(2));
        await sleep.callOn(executor, ms(1));
      }
    `;
    for (let round = 0; round < 16; round++) {
      const worker = new Worker(new URL(`data:text/javascript,${encodeURIComponent(source)}`), { execArgv: [] });
      await new Promise((resolve, reject) => {
        worker.once("message", resolve);
        worker.once("error", reject);
      });
      await new Promise((resolve) => setTimeout(resolve, round % 8));
      await worker.terminate();
    }
  });
});

describe("Worker termination joins the running native call", function () {
  const needsFixture = { skip: !existsSync(FIXTURE) && "native fixture not built" };
  // Child processes and worker startup dominate: the suite-wide --test-timeout is too short under load.
  const slowChild = { ...needsFixture, timeout: 90000 };
  const CTYPES_URL = import.meta.resolve("node-ctypes");

  // Runs an ES module in a fresh process (worker termination and GC must not
  // leak into the test runner) and returns its stdout lines.
  function runChild(source, { args = [], timeout = 30000 } = {}) {
    const child = spawnSync(process.execPath, [...args, "--input-type=module", "-e", source], {
      cwd: import.meta.dirname,
      timeout,
      encoding: "utf8",
    });
    // On a timeout the child's output shows the stage it reached.
    assert.strictEqual(child.error, undefined, `${child.error}\nstdout:\n${child.stdout}\nstderr:\n${child.stderr}`);
    assert.strictEqual(child.status, 0, `exit ${child.status} signal ${child.signal}\n${child.stdout}\n${child.stderr}`);
    return child.stdout.trim().split(/\r?\n/);
  }

  const COMMON = `
    import assert from "node:assert";
    import { Worker } from "node:worker_threads";
    import * as c from ${JSON.stringify(CTYPES_URL)};
    const FIXTURE = ${JSON.stringify(FIXTURE)};
    const LIBC = ${JSON.stringify(LIBC)};
    const CTYPES_URL = ${JSON.stringify(CTYPES_URL)};
  `;

  // Worker body: the call runs on an Executor; `body` must post "ready" once it
  // is running. `done` (an Int32Array on memory shared with the main thread) is
  // set by fixture_callback_loop_done when the call completes: after
  // terminate() it shows whether the running call was joined.
  function terminateDuring(body, { waitMs = 200, limitMs = 10000 } = {}) {
    return runChild(`${COMMON}
      const workerSource = \`
        import { parentPort, workerData } from "node:worker_threads";
        import * as c from \${JSON.stringify(CTYPES_URL)};
        const lib = new c.CDLL(\${JSON.stringify(FIXTURE)});
        const libc = new c.CDLL(\${JSON.stringify(LIBC)});
        const executor = new c.Executor({ spin: 0 });
        // By address: an object argument would change how the call is retained.
        const done = c.addressof(Buffer.from(workerData, 0, 4));
        // Queued right before the call under test: once it has run, the Executor
        // thread is taking that call, however slow the machine.
        const memset = libc.func("memset", c.c_void_p, [c.c_void_p, c.c_int32, c.c_size_t]);
        const started = c.addressof(Buffer.from(workerData, 4, 4));
        const markStarted = () => memset.callOn(executor, started, 1, 1);
        ${body.replaceAll("`", "\\`").replaceAll("${", "\\${")}
      \`;
      const shared = new SharedArrayBuffer(8);
      const t0 = performance.now();
      // Stages on stderr (stdout is compared): they show where a timed-out child stopped.
      const stage = (name) => console.error(name + " " + Math.round(performance.now() - t0) + " ms");
      const worker = new Worker(new URL("data:text/javascript," + encodeURIComponent(workerSource)), { execArgv: [], workerData: shared });
      await new Promise((resolve, reject) => {
        worker.once("message", resolve);
        worker.once("error", reject);
      });
      stage("ready");
      // Wait for the call under test to run, then let it reach its steady state.
      const startDeadline = Date.now() + 20000;
      while (Atomics.load(new Int32Array(shared), 1) === 0) {
        assert.ok(Date.now() < startDeadline, "the call under test never started");
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      stage("started");
      await new Promise((resolve) => setTimeout(resolve, ${waitMs}));
      const started = performance.now();
      stage("terminate");
      const outcome = await Promise.race([worker.terminate().then(() => "terminated"), new Promise((resolve) => setTimeout(() => resolve("timeout"), ${limitMs}))]);
      stage(outcome);
      console.log(outcome);
      console.log("done " + Atomics.load(new Int32Array(shared), 0));
      // The worker's memory and closures are gone: churn the heap to expose a use after free.
      const junk = [];
      for (let i = 0; i < 4000; i++) junk.push(new Uint8Array(4096).fill(i));
      await new Promise((resolve) => setTimeout(resolve, 500));
      console.log("alive");
      process.exit(0);`);
  }

  it("does not deadlock while a running call keeps invoking a threadSafeCallback", slowChild, function () {
    const lines = terminateDuring(`
      const cb = c.threadSafeCallback((i) => 1, c.c_int32, [c.c_int32]);
      const loop = lib.func("fixture_callback_loop_done", c.c_int64, [c.c_void_p, c.c_int32, c.c_void_p]);
      const busy = lib.func("fixture_busy_wait_us", c.c_uint32, [c.c_uint32]);
      busy.callOn(executor, 100000);
      markStarted();
      loop.callOn(executor, cb.pointer, 200, done);
      parentPort.postMessage("ready");
      // The JavaScript thread never serves the callback queue again.
      const until = Date.now() + 60000;
      while (Date.now() < until) {}
    `);
    assert.deepStrictEqual(lines, ["terminated", "done 1", "alive"]);
  });

  it("still joins a running callback loop after failed threadSafeCallback constructions", slowChild, function () {
    const lines = terminateDuring(`
      class Empty extends c.Structure { static _fields_ = []; }
      for (let i = 0; i < 3; i++) {
        try { c.threadSafeCallback(() => 0, c.c_int32, [Empty]); } catch {}
      }
      const cb = c.threadSafeCallback((i) => 1, c.c_int32, [c.c_int32]);
      const loop = lib.func("fixture_callback_loop_done", c.c_int64, [c.c_void_p, c.c_int32, c.c_void_p]);
      markStarted();
      loop.callOn(executor, cb.pointer, 3000000, done);
      parentPort.postMessage("ready");
      const until = Date.now() + 60000;
      while (Date.now() < until) {}
    `);
    assert.deepStrictEqual(lines, ["terminated", "done 1", "alive"]);
  });

  it("keeps a plain callback invoked from the Executor thread valid until the call ends", slowChild, function () {
    const lines = terminateDuring(`
      const cb = c.callback((i) => 1, c.c_int32, [c.c_int32]);
      const loop = lib.func("fixture_callback_loop_done", c.c_int64, [c.c_void_p, c.c_int32, c.c_void_p]);
      markStarted();
      loop.callOn(executor, cb.pointer, 3000000, done);
      parentPort.postMessage("ready");
    `);
    assert.deepStrictEqual(lines, ["terminated", "done 1", "alive"]);
  });

  it("keeps JS memory passed as a view, a cast pointer or an address valid until the call ends", slowChild, function () {
    for (const argument of ["view", "cast", "address"]) {
      // The running call writes into worker memory after terminate() starts.
      const lines = terminateDuring(`
        const N = 16 << 20;
        const fill = lib.func("fixture_busy_fill", null, [c.c_void_p, c.c_int32, c.c_size_t, c.c_uint32, c.c_void_p]);
        const owner = new Uint8Array(N);
        globalThis.owner = owner;
        const kind = ${JSON.stringify(argument)};
        const arg = kind === "view" ? owner : kind === "cast" ? c.cast(owner, c.c_void_p) : c.addressof(Buffer.from(owner.buffer));
        globalThis.arg = arg;
        markStarted();
        fill.callOn(executor, arg, 0x41, N, 400000, done);
        fill.callOn(executor, arg, 0x42, N, 400000, done).catch(() => {});
        parentPort.postMessage("ready");
      `);
      assert.deepStrictEqual(lines, ["terminated", "done 1", "alive"], argument);
    }
  });

  it("destroys a joined call with its copied arguments instead of leaking them", slowChild, function () {
    const lines = runChild(`${COMMON}
      // The running call owns a 96 MB copy of its string argument.
      const workerSource = \`
        import { parentPort } from "node:worker_threads";
        import * as c from \${JSON.stringify(CTYPES_URL)};
        const lib = new c.CDLL(\${JSON.stringify(FIXTURE)});
        const wait = lib.func("fixture_busy_wait_strlen", c.c_size_t, [c.c_char_p, c.c_uint32]);
        const text = "x".repeat(96 << 20);
        const executor = new c.Executor({ spin: 0 });
        wait.callOn(executor, text, 300000).catch(() => {});
        parentPort.postMessage("ready");
      \`;
      const rss = [];
      for (let round = 0; round < 8; round++) {
        const worker = new Worker(new URL("data:text/javascript," + encodeURIComponent(workerSource)), { execArgv: [] });
        await new Promise((resolve, reject) => {
          worker.once("message", resolve);
          worker.once("error", reject);
        });
        await worker.terminate();
        rss.push(process.memoryUsage().rss);
      }
      // A leaked call would keep its 96 MB copy: 6 rounds would add ~576 MB.
      const growth = rss[7] - rss[1];
      assert.ok(growth < 256 * 1024 * 1024, "rss grew by " + growth);
      console.log("ok");`);
    assert.deepStrictEqual(lines, ["ok"]);
  });

  it("does not wait for each thread-safe callback still queued by a running callAsync call", needsFixture, async function () {
    // The main thread keeps the fixture loaded: the worker is not its sole loader.
    using _host = new CDLL(FIXTURE);
    const code = `
      const { parentPort, workerData } = require("node:worker_threads");
      (async () => {
        const c = await import(${JSON.stringify(new URL("../../lib/index.js", import.meta.url).href)});
        const lib = new c.CDLL(workerData.fixture);
        const f = lib.func("fixture_callback_loop_done", c.c_int64, [c.c_void_p, c.c_int32, c.c_void_p]);
        const cb = c.threadSafeCallback(() => { Atomics.add(workerData.counter, 0, 1); return 1; }, c.c_int32, [c.c_int32]);
        const done = new Int32Array(new SharedArrayBuffer(4));
        globalThis.keep = [cb, done];
        f.callAsync(cb.pointer, 200000, done);
        parentPort.postMessage("ready");
        const start = Date.now();
        while (Date.now() - start < 60000) {}
      })();`;
    const counter = new Int32Array(new SharedArrayBuffer(4));
    const worker = new Worker(code, { eval: true, workerData: { fixture: FIXTURE, counter } });
    await new Promise((resolve) => worker.once("message", resolve));
    await new Promise((resolve) => setTimeout(resolve, 200));
    const start = Date.now();
    await worker.terminate();
    // Routing every invocation through the stopped JS thread costs about 40 us each (about 8 s here).
    assert.ok(Date.now() - start < 4000, `terminate took ${Date.now() - start} ms`);
    // The JS thread was busy: no callback ran, before or after terminate().
    assert.strictEqual(Atomics.load(counter, 0), 0);
  });
});
