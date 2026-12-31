/**
 * @file callback.js
 * @module call/callback/callback
 * @description Callback wrapper functions for creating C-callable JavaScript functions.
 *
 * This module provides two types of callbacks for different threading scenarios:
 * 1. **callback()**: Fast, main-thread-only callbacks (e.g., qsort, EnumWindows)
 * 2. **threadSafeCallback()**: Thread-safe callbacks for external threads (e.g., CreateThread)
 *
 * **Python ctypes Compatibility**:
 * Equivalent to Python's `ctypes.CFUNCTYPE` and `ctypes.WINFUNCTYPE`.
 *
 * @example Main-thread callback (fast)
 * ```javascript
 * import { callback, c_int, POINTER } from 'node-ctypes';
 *
 * // Comparison function for qsort: POINTER(c_int) arguments are pointers
 * // (c_void_p arguments arrive as addresses, bigint).
 * const compareInts = callback(
 *   (a, b) => a[0] - b[0],
 *   c_int,      // return type
 *   [POINTER(c_int), POINTER(c_int)]  // arg types
 * );
 *
 * // Use callback.pointer to pass to C
 * libc.func('qsort', c_void, [c_void_p, c_size_t, c_size_t, c_void_p])
 *     (arrayBuf, count, sizeof(c_int), compareInts.pointer);
 *
 * // CRITICAL: Release when done to prevent memory leak
 * compareInts.release();
 * ```
 *
 * @example Thread-safe callback (for external threads)
 * ```javascript
 * import { threadSafeCallback, c_int, c_void_p } from 'node-ctypes';
 *
 * // Callback that will be called from a C thread pool
 * const threadWorker = threadSafeCallback(
 *   (dataPtr) => {
 *     console.log('Called from C thread!');
 *     return 0;
 *   },
 *   c_int,
 *   [c_void_p]
 * );
 *
 * // Pass to CreateThread or similar
 * kernel32.func('CreateThread', c_void_p, [...])
 *           (null, 0, threadWorker.pointer, null, 0, null);
 *
 * // Release when done
 * threadWorker.release();
 * ```
 */

import { _toNativeReturnType, _toNativeTypes } from "../native-types.js";
import { adaptCallbackWithFallback } from "./conversions.js";
import { scalarResult } from "../results.js";
import { trackCallback } from "./tracker.js";
import { callbackInstances, callbackPointer, CallbackCarrier } from "../../protocol/brands.js";
import { activeOwnerStack, activeArgumentOwners } from "../../protocol/parameters.js";
import { allocSnapshot } from "../../memory/buffer.js";
import { mirrorsActive } from "../../memory/mirror.js";
import { createCallbackSlab } from "../../cdata/aggregates/wrap.js";
import { kHasDefaultConstructor } from "../../cdata/aggregates/Structure.js";

const reflectApply = Reflect.apply;

// CFUNCTYPE / WINFUNCTYPE instances over a wrapper (funcptr.js): released with it.
const callbackAliases = new WeakMap();

/**
 * Releases `alias` (a CFUNCTYPE instance over `wrapper`, which copies its
 * [callbackPointer]) together with `wrapper`.
 *
 * @param {Object} wrapper - A callback() / threadSafeCallback() wrapper
 * @param {Object} alias - The instance over it
 */
export function addCallbackAlias(wrapper, alias) {
  const aliases = callbackAliases.get(wrapper);
  if (aliases === undefined) callbackAliases.set(wrapper, [alias]);
  else aliases.push(alias);
}

// After release(): reading [callbackPointer] of the wrapper and of the
// instances over it throws instead of giving a dangling address, so passing
// them as arguments fails. The property is redefined once, at release: a
// live wrapper keeps a plain data property on the argument fast paths.
function retireCallback(wrapper, message) {
  const throwReleased = () => {
    throw new Error(message);
  };
  Object.defineProperty(wrapper, "pointer", {
    get: throwReleased,
    enumerable: true,
    configurable: true,
  });
  const released = {
    get: throwReleased,
    configurable: true,
  };
  for (const target of [wrapper, ...(callbackAliases.get(wrapper) ?? [])]) {
    callbackInstances.delete(target);
    Object.defineProperty(target, callbackPointer, released);
  }
  callbackAliases.delete(wrapper);
}

function snapshotAllocator(argTypes) {
  // A custom user Structure/Union constructor can detach or overwrite a pool
  // exposed by an earlier callback; default-constructor classes skip new this().
  if (argTypes.some((type) => typeof type === "function" && typeof type[kHasDefaultConstructor] === "function" && !type[kHasDefaultConstructor]())) {
    return undefined;
  }
  if (argTypes.some((type) => scalarResult(type) || (type !== null && typeof type === "object" && type._isStructType !== true && type._pointerTo === undefined))) {
    return allocSnapshot;
  }
  return true;
}

function nativeContextHook(value, name, owners, native) {
  if (value !== null && (typeof value === "object" || typeof value === "function")) {
    if (callbackPointer in value || value instanceof native.Callback || value instanceof native.ThreadSafeCallback) {
      throw new TypeError(`nativeContext.${name} must not execute JavaScript`);
    }
    const parameter = value._as_parameter_;
    const address = parameter === undefined ? value.address : parameter;
    if (typeof address !== "bigint") throw new TypeError(`nativeContext.${name} must be a native function or BigInt address`);
    owners.push(value);
    return address;
  }
  if (typeof value !== "bigint") throw new TypeError(`nativeContext.${name} must be a native function or BigInt address`);
  return value;
}

function nativeContextAddresses(context, owners, native) {
  if (context === null || typeof context !== "object") throw new TypeError("nativeContext must contain suspend, resume and onError hooks");
  const addresses = {
    suspend: nativeContextHook(context.suspend, "suspend", owners, native),
    resume: nativeContextHook(context.resume, "resume", owners, native),
    onError: nativeContextHook(context.onError, "onError", owners, native),
  };
  const notify = context.notify;
  if (notify !== undefined) addresses.notify = nativeContextHook(notify, "notify", owners, native);
  return addresses;
}

/**
 * Creates a C-callable callback from a JavaScript function (main-thread only).
 *
 * This callback is optimized for performance with minimal overhead, but it **MUST**
 * only be called from Node.js's main thread. Use this for standard C APIs that
 * invoke callbacks synchronously on the same thread (e.g., qsort, bsearch,
 * EnumWindows, etc.).
 *
 * **When to Use**:
 * - Callbacks invoked by C functions on the same thread (qsort, bsearch, etc.)
 * - Synchronous callbacks in event loops (Windows message processing)
 * - Callbacks that don't involve threading
 *
 * **When NOT to Use**:
 * - Callbacks invoked from external threads (CreateThread, pthread_create)
 * - Asynchronous callbacks from thread pools
 * - Any callback that might be called from a non-Node.js thread
 * → Use `threadSafeCallback()` instead
 *
 * **Python ctypes Compatibility**:
 * Equivalent to Python's `ctypes.CFUNCTYPE(restype, *argtypes)`.
 *
 * **Memory Management**:
 * - Callbacks must be manually released by calling `.release()` when done
 * - Failing to release callbacks will leak native memory
 * - Keep a reference to the callback object while it's in use to prevent GC
 *
 * @param {Function} fn - JavaScript function to wrap
 *   The function will receive converted arguments based on argTypes
 * @param {Function|Object|number} returnType - Return type (SimpleCData class, CType, or CType value)
 * @param {Array<Function|Object|number>} argTypes - Argument types array
 * @param {Object} native - Native module reference (internal use)
 * @param {string|Object} [options] - ABI name, or `{ abi, use_errno, use_last_error }`
 * @returns {Object} Callback wrapper with properties:
 *   - `pointer` (BigInt): Function pointer to pass to C
 *   - `release()`: Release native resources (MUST be called)
 *   - `getLastError()`: Message of the last error thrown by the function, or null
 *   - `setErrorHandler(handler)`: Receives the message of each error thrown by the function
 *
 * @example Basic callback usage
 * ```javascript
 * import { CDLL, callback, c_int, POINTER } from 'node-ctypes';
 *
 * const libc = new CDLL(null);
 *
 * // Create callback for qsort comparison
 * const compare = callback(
 *   (aPtr, bPtr) => aPtr.contents.value - bPtr.contents.value,
 *   c_int,
 *   [POINTER(c_int), POINTER(c_int)]
 * );
 *
 * // Sort array of integers
 * const arr = Buffer.from([5, 2, 8, 1].flatMap(n => [n, 0, 0, 0]));
 * const qsort = libc.func('qsort', c_void, [c_void_p, c_size_t, c_size_t, c_void_p]);
 * qsort(arr, 4, 4, compare.pointer);
 *
 * console.log([...arr].filter((_, i) => i % 4 === 0)); // [1, 2, 5, 8]
 *
 * // CRITICAL: Release callback
 * compare.release();
 * ```
 *
 * @example Windows API callback
 * ```javascript
 * import { WinDLL, callback, c_bool, c_void_p } from 'node-ctypes';
 *
 * const user32 = new WinDLL('user32.dll');
 *
 * // EnumWindows callback
 * const windowList = [];
 * const enumProc = callback(
 *   (hwnd, lParam) => {
 *     windowList.push(hwnd);
 *     return 1; // Continue enumeration
 *   },
 *   c_bool,
 *   [c_void_p, c_void_p]
 * );
 *
 * user32.func('EnumWindows', c_bool, [c_void_p, c_void_p])
 *       (enumProc.pointer, 0n);
 *
 * console.log(`Found ${windowList.length} windows`);
 * enumProc.release();
 * ```
 *
 * @throws {Error} If callback creation fails or type conversion fails
 * @see {@link threadSafeCallback} for thread-safe callbacks
 */
function isRetainedCallbackOwner(wrapper, raw) {
  if (activeOwnerStack.length === 0 && activeArgumentOwners.size === 0) return false;
  const aliases = callbackAliases.get(wrapper);
  const matches = (entry) => entry === wrapper || entry === raw || (aliases !== undefined && aliases.includes(entry));
  for (let i = 0; i < activeOwnerStack.length; i++) {
    const item = activeOwnerStack[i];
    if (Array.isArray(item) ? item.some(matches) : matches(item)) return true;
  }
  for (const owners of activeArgumentOwners) {
    if (owners.some(matches)) return true;
  }
  return false;
}

class BaseCallbackWrapper extends CallbackCarrier {
  #callback;
  #released = false;
  static nativeOf(wrapper) {
    return wrapper.#callback;
  }
  constructor(cb, address, releasedMessage) {
    super(address);
    Object.defineProperty(this, "pointer", { value: address, writable: false, enumerable: true, configurable: true });
    this.release = () => {
      cb.release(isRetainedCallbackOwner(this, cb));
      if (!this.#released) {
        this.#released = true;
        CallbackCarrier.clearFastAddress(this);
        retireCallback(this, releasedMessage);
      }
    };
    this.#callback = cb;
    this[callbackPointer] = address;
  }
  get _as_parameter_() {
    return this.#callback.pointer;
  }
  [Symbol.dispose]() {
    this.release();
  }
  getLastError() {
    return this.#callback.getLastError();
  }
  setErrorHandler(handler) {
    this.#callback.setErrorHandler(handler);
  }
}

class CallbackWrapper extends BaseCallbackWrapper {
  constructor(cb, address) {
    super(cb, address, "Callback has been released");
  }
}

class ThreadSafeCallbackWrapper extends BaseCallbackWrapper {
  constructor(cb, address) {
    super(cb, address, "ThreadSafeCallback has been released");
  }
  ref() {
    BaseCallbackWrapper.nativeOf(this).ref();
    return this;
  }
  unref() {
    BaseCallbackWrapper.nativeOf(this).unref();
    return this;
  }
  setNativeError(error) {
    BaseCallbackWrapper.nativeOf(this).setNativeError(error);
  }
  drain() {
    return BaseCallbackWrapper.nativeOf(this).drain();
  }
}

export function createNativeCallback(fn, returnType, argTypes = [], native, options = undefined) {
  // `options`: the ABI name, or `{ abi, use_errno, use_last_error, allowAggregateResult }` from a
  // CFUNCTYPE / WINFUNCTYPE prototype.
  const { abi, use_errno: useErrno = false, use_last_error: useLastError = false, allowAggregateResult = true } = typeof options === "object" && options !== null ? options : { abi: options };
  const { adapted, objectResult, slabState } = adaptCallbackWithFallback(fn, argTypes, returnType, native, allowAggregateResult);
  const args = [adapted, _toNativeReturnType(returnType, native), _toNativeTypes(argTypes, native)];
  const buffers = argTypes.some(scalarResult) || args[2].some((type) => typeof type === "object" && type !== null);
  if (useErrno || useLastError) {
    // Python: the trampoline swaps errno / GetLastError with the private
    // ctypes slots around the JS function, as a use_errno call does.
    args.push(abi ?? "default", argTypes.map(scalarResult), undefined, buffers ? snapshotAllocator(argTypes) : undefined, { use_errno: useErrno, use_last_error: useLastError });
  } else if (buffers) args.push(abi ?? "default", argTypes.map(scalarResult), undefined, snapshotAllocator(argTypes));
  else if (abi) args.push(abi);
  const cb = new native.Callback(...args);
  if (objectResult !== undefined) cb._setObjectResultConverter(objectResult);
  if (slabState !== undefined && !mirrorsActive) {
    cb._setSlabNotifier?.((ab) => {
      slabState.current = createCallbackSlab(ab);
    });
  }
  return cb;
}

export function callback(fn, returnType, argTypes = [], native, options = undefined) {
  const cb = createNativeCallback(fn, returnType, argTypes, native, options);
  const wrapper = new CallbackWrapper(cb, cb.pointer);
  return trackCallback(wrapper, fn, "callback");
}

// Only a prototype constructed from JS owns a trampoline. Its release guard
// covers argument conversion, the native call and result hooks, not just C execution.
export function guardCallbackCalls(callback, call, asyncCall, onExecutor) {
  let released = false;
  let activeCalls = 0;
  const assertLive = () => {
    if (released) throw new Error("Callback has been released");
  };
  const release = () => {
    if (activeCalls !== 0) throw new Error("Cannot release callback while calls to it are in progress");
    if (!released) {
      callback.release();
      released = true;
    }
  };
  const leave = () => {
    activeCalls--;
  };
  function pending(invoke, args) {
    assertLive();
    activeCalls++;
    try {
      return invoke(...args).finally(leave);
    } catch (error) {
      // Argument conversion can throw before a Promise exists.
      leave();
      throw error;
    }
  }
  const properties = {
    pointer: {
      get() {
        return callback.pointer;
      },
      enumerable: true,
      configurable: true,
    },
    release: { value: release, writable: true, enumerable: true, configurable: true },
    [callbackPointer]: { value: callback[callbackPointer], writable: false, enumerable: false, configurable: true },
    [Symbol.dispose]: { value: release, writable: true, enumerable: false, configurable: true },
    getLastError: {
      value() {
        return callback.getLastError();
      },
      writable: false,
      enumerable: false,
      configurable: false,
    },
    setErrorHandler: {
      value(handler) {
        callback.setErrorHandler(handler);
      },
      writable: false,
      enumerable: false,
      configurable: false,
    },
    _as_parameter_: {
      get() {
        assertLive();
        return callback.pointer;
      },
      enumerable: false,
      configurable: false,
    },
  };
  return {
    properties,
    call: function (a0, a1, a2) {
      assertLive();
      activeCalls++;
      try {
        const len = arguments.length;
        if (len === 0) return call();
        if (len === 1) return call(a0);
        if (len === 2) return call(a0, a1);
        if (len === 3) return call(a0, a1, a2);
        return reflectApply(call, undefined, arguments);
      } finally {
        leave();
      }
    },
    callAsync: function (...args) {
      return pending(asyncCall, args);
    },
    callOnExecutor: function (target, args) {
      return pending(onExecutor, [target, args]);
    },
  };
}

/**
 * Creates a thread-safe C-callable callback from a JavaScript function.
 *
 * This callback can be invoked from **any thread**, including threads created
 * by C code (e.g., CreateThread, pthread_create, thread pools). It uses Node.js's
 * thread-safe function mechanism to safely execute JavaScript on the main thread.
 *
 * **Performance Trade-off**:
 * - Thread-safe callbacks have higher overhead than regular callbacks
 * - They involve cross-thread synchronization and event loop scheduling
 * - Use regular `callback()` if you know the callback is main-thread-only
 *
 * **When to Use**:
 * - Callbacks invoked from C threads (CreateThread, pthread_create)
 * - Asynchronous callbacks from thread pools
 * - Any callback where you're unsure about the calling thread
 *
 * **When NOT to Use**:
 * - Main-thread-only callbacks (qsort, bsearch, etc.)
 * → Use `callback()` instead for better performance
 *
 * **Python ctypes Compatibility**:
 * Python's ctypes doesn't distinguish between thread-safe and regular callbacks.
 * This is a Node.js-specific requirement due to V8's threading model.
 *
 * **Memory Management**:
 * - Must be manually released by calling `.release()` when done
 * - Failing to release will leak native memory
 * - Keep a reference while in use to prevent GC
 *
 * **Event loop**: like a timer, a thread-safe callback keeps the Node.js
 * event loop alive until it is released. `.unref()` lets the process exit
 * when nothing else is pending (calls from other threads are still delivered
 * while it runs); `.ref()` restores the default. Both return the wrapper.
 *
 * @param {Function} fn - JavaScript function to wrap
 *   The function will be executed on Node.js's main thread regardless of
 *   which thread invokes the callback
 * @param {Function|Object|number} returnType - Return type (SimpleCData class, CType, or CType value)
 * @param {Array<Function|Object|number>} argTypes - Argument types array
 * @param {Object} native - Native module reference (internal use)
 * @returns {Object} Callback wrapper with properties:
 *   - `pointer` (BigInt): Function pointer to pass to C
 *   - `release()`: Release native resources (MUST be called)
 *   - `ref()` / `unref()`: Keep / do not keep the event loop alive
 *
 * @example Windows thread callback
 * ```javascript
 * import { WinDLL, threadSafeCallback, c_int, c_uint32, c_size_t, c_void_p } from 'node-ctypes';
 *
 * const kernel32 = new WinDLL('kernel32.dll');
 *
 * // Thread function invoked on a foreign OS thread; executes on the Node.js JS thread.
 * // IMPORTANT: Never wait for that thread synchronously on the JS thread (e.g.
 * // synchronous WaitForSingleObject), or the JS thread cannot service the callback
 * // and both threads will deadlock. Always await via callAsync() or an Executor.
 * const threadFunc = threadSafeCallback(
 *   (param) => {
 *     console.log('Running in C thread, executed on Node.js main thread');
 *     return 0;
 *   },
 *   c_int,
 *   [c_void_p]
 * );
 *
 * const CreateThread = kernel32.func('CreateThread', c_void_p,
 *   [c_void_p, c_size_t, c_void_p, c_void_p, c_uint32, c_void_p]);
 * const WaitForSingleObject = kernel32.func('WaitForSingleObject', c_uint32, [c_void_p, c_uint32]);
 * const CloseHandle = kernel32.func('CloseHandle', c_int, [c_void_p]);
 *
 * const threadHandle = CreateThread(null, 0, threadFunc.pointer, null, 0, null);
 * await WaitForSingleObject.callAsync(threadHandle, 0xffffffff);
 * CloseHandle(threadHandle);
 * threadFunc.release();
 * ```
 *
 * @example POSIX thread callback
 * ```javascript
 * import { CDLL, threadSafeCallback, c_int, c_void_p } from 'node-ctypes';
 *
 * const pthread = new CDLL('libpthread.so.0');
 *
 * // Always join via callAsync() so the Node.js event loop stays free to dispatch the callback.
 * const threadFunc = threadSafeCallback(
 *   (arg) => {
 *     console.log('POSIX thread callback');
 *     return null;
 *   },
 *   c_void_p,
 *   [c_void_p]
 * );
 *
 * const pthread_create = pthread.func('pthread_create', c_int,
 *   [c_void_p, c_void_p, c_void_p, c_void_p]);
 * const pthread_join = pthread.func('pthread_join', c_int, [c_void_p, c_void_p]);
 *
 * const tidBuf = Buffer.alloc(8);
 * pthread_create(tidBuf, null, threadFunc.pointer, null);
 * await pthread_join.callAsync(tidBuf.readBigUInt64LE(0), null);
 * threadFunc.release();
 * ```
 *
 * @throws {Error} If callback creation fails or type conversion fails
 * @see {@link callback} for main-thread-only callbacks
 */
export function threadSafeCallback(fn, returnType, argTypes = [], native, options = undefined) {
  const { abi, nativeContext } = typeof options === "object" && options !== null ? options : { abi: options };
  const owners = [];
  const context = nativeContext === undefined ? undefined : nativeContextAddresses(nativeContext, owners, native);
  const { adapted, objectResult, slabState } = adaptCallbackWithFallback(fn, argTypes, returnType, native);
  // Both the native callback and TSFN pin this function through queued delivery.
  const dispatch =
    owners.length === 0
      ? adapted
      : Object.defineProperty(
          function (...args) {
            return Reflect.apply(adapted, this, args);
          },
          "_objects",
          { value: owners },
        );
  const args = [dispatch, _toNativeReturnType(returnType, native), _toNativeTypes(argTypes, native)];
  // A scalar argument needs a snapshot buffer, so `buffers` covers it.
  const buffers = argTypes.some(scalarResult) || args[2].some((type) => typeof type === "object" && type !== null);
  if (buffers) args.push(abi ?? "default", argTypes.map(scalarResult), context, snapshotAllocator(argTypes));
  else if (context !== undefined) args.push(abi ?? "default", argTypes.map(scalarResult), context);
  else if (abi) args.push(abi);
  const cb = new native.ThreadSafeCallback(...args);
  if (objectResult !== undefined) cb._setObjectResultConverter(objectResult);
  if (slabState !== undefined && !mirrorsActive) {
    cb._setSlabNotifier?.((ab) => {
      slabState.current = createCallbackSlab(ab);
    });
  }
  const wrapper = new ThreadSafeCallbackWrapper(cb, cb.pointer);
  return trackCallback(wrapper, fn, "threadSafeCallback");
}
