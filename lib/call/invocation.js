/** Native call dispatch, checked result orchestration, and binding assembly. */
import { needsArgumentOwners, kNeedsArgumentOwners as kNeedsOwners } from "./arguments/values.js";
import { convertArguments } from "./arguments/variadic.js";
import { buildCtypesStructEntry } from "./plan/struct-call.js";
import { normalizeErrcheck } from "./plan/signature-utils.js";
import { argumentsNeedOwners, callWithArgumentOwners, specializeCall, isPlainStructObject, makePlainArgStep, makeSyncPlainResolver, applyOrConvert, finishOwned, invokeAsync, readCallbackPointer, callConvertWithOwner1 } from "./plan/fast-binders.js";

export { argumentsNeedOwners, callWithArgumentOwners, specializeCall };

const reflectApply = Reflect.apply;
const asyncResultHandlers = new WeakMap();

// CPython PyCFuncPtr_call: an errcheck returning the very arguments tuple it
// received continues with the normal result.
function checkedResult(checked, result, fn, args) {
  const value = checked(result, fn, args);
  return value === args ? result : value;
}

// Only the native entry belongs to the binding. Hook, public callable and
// original arguments belong to this invocation, even if a converter reenters.
export function createCheckedInvoker(ffiFunc, converters, hasAdapters, convertResult, publicCallable) {
  const entry = ffiFunc._makeCheckedCall();
  const direct = !hasAdapters && Object.hasOwn(entry, "direct") ? entry.direct : undefined;
  const scope = Object.hasOwn(entry, "scope") ? entry.scope : undefined;
  const arity = converters.length;
  const [C0, C1, C2] = converters;
  const [N0, N1, N2] = converters.map((convert) => convert.needsOwners ?? needsArgumentOwners);
  const finishDirect = (raw, checked, fn, original) => {
    // Restore the enclosing check on reentry, including through another binding.
    const previous = scope?.active;
    if (scope !== undefined) scope.active = true;
    try {
      const result = convertResult === undefined ? raw : convertResult(raw, false);
      return checked === null ? result : checkedResult(checked, result, fn, original);
    } finally {
      if (scope !== undefined) scope.active = previous;
    }
  };
  const invoker = (method, args, checked, target) => {
    const async = method === "callAsync";
    const fn = checked === null ? undefined : publicCallable();
    const short = !async && direct !== undefined && args.length === arity;
    if (short) {
      if (arity === 0) return finishDirect(direct(), checked, fn, []);
      const a0 = args[0];
      if (typeof a0 !== "string" && !N0(a0)) {
        if (arity === 1) return finishDirect(direct(C0(a0)), checked, fn, [a0]);
        const a1 = args[1];
        if (typeof a1 !== "string" && !N1(a1)) {
          if (arity === 2) return finishDirect(direct(C0(a0), C1(a1)), checked, fn, [a0, a1]);
          const a2 = args[2];
          if (typeof a2 !== "string" && !N2(a2)) return finishDirect(direct(C0(a0), C1(a1), C2(a2)), checked, fn, [a0, a1, a2]);
        }
      }
    }
    const original = Array.isArray(args) ? args : Array.prototype.slice.call(args);
    const finish = checked === null ? convertResult : (result) => checkedResult(checked, convertResult === undefined ? result : convertResult(result, async), fn, original);
    if (short || hasAdapters || argumentsNeedOwners(original, converters)) return callWithArgumentOwners(ffiFunc, method, original, converters, undefined, target, finish, entry);
    const converted = convertArguments(original, converters, undefined, ffiFunc);
    return async ? invokeAsync(ffiFunc, target, finish, converted) : entry(finish, ...converted);
  };
  if (arity === 1 && direct !== undefined && convertResult === undefined && C0.direct !== undefined) {
    const D0 = C0.direct;
    if (scope === undefined) {
      invoker.sync1 = (a0, checked) => {
        if (typeof a0 !== "string") {
          const v0 = D0(a0);
          if (v0 !== kNeedsOwners) return checkedResult(checked, direct(v0), publicCallable(), [a0]);
        }
        return invoker("call", [a0], checked);
      };
    } else {
      invoker.sync1 = (a0, checked) => {
        if (typeof a0 !== "string") {
          const v0 = D0(a0);
          if (v0 !== kNeedsOwners) return finishDirect(direct(v0), checked, publicCallable(), [a0]);
        }
        return invoker("call", [a0], checked);
      };
    }
  }
  return invoker;
}

export function canUseNativeEntry(converters) {
  return converters.every((convert) => convert.passesPrimitives === true || convert.passesStrings === true);
}

export function canAcceptCanonicalBox(converters) {
  return converters.every((convert) => convert.acceptsCanonicalBox === true || convert.passesStrings === true || convert.passesPlainView === true);
}

function buildResultSyncMethod(ffiFunc, converters, hasAdapters, callState, checkedCall, rawCall, fastRaw, finish, convertResult) {
  const runFallback = (receiver, args) => (hasAdapters || argumentsNeedOwners(args, converters) ? callWithArgumentOwners(ffiFunc, "call", args, converters, finish) : finish(reflectApply(rawCall, receiver, args), args));
  if (!hasAdapters && converters.length <= 3) {
    const [N0, N1, N2] = converters.map((convert) => convert.needsOwners ?? needsArgumentOwners);
    const [R0, R1, R2] = converters.map((convert) => convert.resolvePlain);
    // The native entry returns an object passed to c_char_p (a Buffer, a char
    // array, byref()) to rawCall through a native-to-JS call, which costs more
    // than the C call: such calls go to rawCall directly.
    const [O0, O1, O2] = [0, 1, 2].map((i) => fastRaw !== rawCall && converters[i]?.passesStrings === true);
    if (converters.length === 0) {
      return function () {
        if (callState.errcheck !== null) return checkedCall("call", arguments, callState.errcheck);
        if (arguments.length !== 0) return runFallback(this, arguments);
        return convertResult(fastRaw());
      };
    }
    if (converters.length === 1) {
      const C0 = converters[0];
      if (C0.passesPlainView === true) {
        const call = ffiFunc.call;
        const callBuf = ffiFunc._callView ?? call;
        return function (a0) {
          if (callState.errcheck !== null) return checkedCall("call", arguments, callState.errcheck);
          if (arguments.length !== 1) return runFallback(this, arguments);
          if (typeof a0 === "bigint" || a0 === null || a0 === undefined) return convertResult(call(a0));
          if (typeof a0 === "object") {
            if (ArrayBuffer.isView(a0)) {
              if (!("_buffer" in a0) && !("_as_parameter_" in a0) && a0.byteLength !== 0) {
                return convertResult(callBuf(a0));
              }
            } else {
              const ptr = readCallbackPointer(a0);
              if (ptr !== undefined) return callConvertWithOwner1(call, convertResult, a0, ptr);
            }
          } else if (typeof a0 === "function") {
            const ptr = readCallbackPointer(a0);
            if (ptr !== undefined) return callConvertWithOwner1(call, convertResult, a0, ptr);
          }
          if (N0(a0)) return callWithArgumentOwners(ffiFunc, "call", arguments, converters, finish);
          return convertResult(call(C0(a0)));
        };
      }
      if (R0 !== undefined) {
        const call = ffiFunc.call;
        const E0 = makeSyncPlainResolver(C0, R0);
        return function (a0) {
          if (callState.errcheck !== null) return checkedCall("call", arguments, callState.errcheck);
          if (arguments.length !== 1) return runFallback(this, arguments);
          if (isPlainStructObject(a0)) {
            const v0 = E0(a0);
            if (typeof v0 !== "function") return convertResult(call(v0));
            return finishOwned(true, (owners) => convertResult(call(v0(owners))));
          }
          if (N0(a0)) return callWithArgumentOwners(ffiFunc, "call", arguments, converters, finish);
          return convertResult(rawCall(a0));
        };
      }
      return function (a0) {
        if (callState.errcheck !== null) return checkedCall("call", arguments, callState.errcheck);
        if (arguments.length !== 1) return runFallback(this, arguments);
        if (N0(a0)) return callWithArgumentOwners(ffiFunc, "call", arguments, converters, finish);
        return convertResult(O0 && a0 !== null && typeof a0 === "object" ? rawCall(a0) : fastRaw(a0));
      };
    }
    if (converters.length === 2) {
      if (R0 !== undefined || R1 !== undefined) {
        const [C0, C1] = converters;
        const call = ffiFunc.call;
        const F0 = makePlainArgStep(C0, N0, R0);
        const F1 = makePlainArgStep(C1, N1, R1);
        const S0 = makePlainArgStep(C0, N0, makeSyncPlainResolver(C0, R0));
        const S1 = makePlainArgStep(C1, N1, makeSyncPlainResolver(C1, R1));
        let scratchBusy = false;
        return function (a0, a1) {
          if (callState.errcheck !== null) return checkedCall("call", arguments, callState.errcheck);
          if (arguments.length !== 2) return runFallback(this, arguments);
          if (scratchBusy) {
            const v0 = F0(a0);
            if (v0 === kNeedsOwners || typeof v0 === "function") {
              return finishOwned(true, (owners) => convertResult(call(applyOrConvert(v0, a0, C0, owners), C1(a1, owners))));
            }
            const v1 = F1(a1);
            if (v1 === kNeedsOwners || typeof v1 === "function") {
              return finishOwned(true, (owners) => convertResult(call(v0, applyOrConvert(v1, a1, C1, owners))));
            }
            return convertResult(call(v0, v1));
          }
          scratchBusy = true;
          try {
            const v0 = S0(a0);
            if (v0 === kNeedsOwners || typeof v0 === "function") {
              return finishOwned(true, (owners) => convertResult(call(applyOrConvert(v0, a0, C0, owners), C1(a1, owners))));
            }
            const v1 = S1(a1);
            if (v1 === kNeedsOwners || typeof v1 === "function") {
              return finishOwned(true, (owners) => convertResult(call(v0, applyOrConvert(v1, a1, C1, owners))));
            }
            return convertResult(call(v0, v1));
          } finally {
            scratchBusy = false;
          }
        };
      }
      return function (a0, a1) {
        if (callState.errcheck !== null) return checkedCall("call", arguments, callState.errcheck);
        if (arguments.length !== 2) return runFallback(this, arguments);
        if (N0(a0) || N1(a1)) return callWithArgumentOwners(ffiFunc, "call", arguments, converters, finish);
        if ((O0 && a0 !== null && typeof a0 === "object") || (O1 && a1 !== null && typeof a1 === "object")) return convertResult(rawCall(a0, a1));
        return convertResult(fastRaw(a0, a1));
      };
    }
    if (R0 !== undefined || R1 !== undefined || R2 !== undefined) {
      const [C0, C1, C2] = converters;
      const call = ffiFunc.call;
      const F0 = makePlainArgStep(C0, N0, R0);
      const F1 = makePlainArgStep(C1, N1, R1);
      const F2 = makePlainArgStep(C2, N2, R2);
      const S0 = makePlainArgStep(C0, N0, makeSyncPlainResolver(C0, R0));
      const S1 = makePlainArgStep(C1, N1, makeSyncPlainResolver(C1, R1));
      const S2 = makePlainArgStep(C2, N2, makeSyncPlainResolver(C2, R2));
      let scratchBusy = false;
      return function (a0, a1, a2) {
        if (callState.errcheck !== null) return checkedCall("call", arguments, callState.errcheck);
        if (arguments.length !== 3) return runFallback(this, arguments);
        if (scratchBusy) {
          const v0 = F0(a0);
          if (v0 === kNeedsOwners || typeof v0 === "function") {
            return finishOwned(true, (owners) => convertResult(call(applyOrConvert(v0, a0, C0, owners), C1(a1, owners), C2(a2, owners))));
          }
          const v1 = F1(a1);
          if (v1 === kNeedsOwners || typeof v1 === "function") {
            return finishOwned(true, (owners) => convertResult(call(v0, applyOrConvert(v1, a1, C1, owners), C2(a2, owners))));
          }
          const v2 = F2(a2);
          if (v2 === kNeedsOwners || typeof v2 === "function") {
            return finishOwned(true, (owners) => convertResult(call(v0, v1, applyOrConvert(v2, a2, C2, owners))));
          }
          return convertResult(call(v0, v1, v2));
        }
        scratchBusy = true;
        try {
          const v0 = S0(a0);
          if (v0 === kNeedsOwners || typeof v0 === "function") {
            return finishOwned(true, (owners) => convertResult(call(applyOrConvert(v0, a0, C0, owners), C1(a1, owners), C2(a2, owners))));
          }
          const v1 = S1(a1);
          if (v1 === kNeedsOwners || typeof v1 === "function") {
            return finishOwned(true, (owners) => convertResult(call(v0, applyOrConvert(v1, a1, C1, owners), C2(a2, owners))));
          }
          const v2 = S2(a2);
          if (v2 === kNeedsOwners || typeof v2 === "function") {
            return finishOwned(true, (owners) => convertResult(call(v0, v1, applyOrConvert(v2, a2, C2, owners))));
          }
          return convertResult(call(v0, v1, v2));
        } finally {
          scratchBusy = false;
        }
      };
    }
    return function (a0, a1, a2) {
      if (callState.errcheck !== null) return checkedCall("call", arguments, callState.errcheck);
      if (arguments.length !== 3) return runFallback(this, arguments);
      if (N0(a0) || N1(a1) || N2(a2)) return callWithArgumentOwners(ffiFunc, "call", arguments, converters, finish);
      if ((O0 && a0 !== null && typeof a0 === "object") || (O1 && a1 !== null && typeof a1 === "object") || (O2 && a2 !== null && typeof a2 === "object")) return convertResult(rawCall(a0, a1, a2));
      return convertResult(fastRaw(a0, a1, a2));
    };
  }
  return function (...args) {
    if (callState.errcheck !== null) return checkedCall("call", args, callState.errcheck);
    return runFallback(this, args);
  };
}

function buildResultAsyncMethod(ffiFunc, converters, hasAdapters, callState, checkedCall, finishAsync, useCachedResultHandler = false) {
  // finishAsync runs natively before the call releases its argument copies:
  // restype and _check_retval_ may read memory those arguments own.
  const runFallback = (args) =>
    hasAdapters || argumentsNeedOwners(args, converters)
      ? callWithArgumentOwners(ffiFunc, "callAsync", args, converters, finishAsync)
      : useCachedResultHandler
        ? ffiFunc._callAsyncResult(...convertArguments(args, converters, undefined, ffiFunc))
        : ffiFunc._callAsyncWithErrcheck(finishAsync, ...convertArguments(args, converters, undefined, ffiFunc));
  if (!hasAdapters && converters.length <= 2) {
    const [N0, N1] = converters.map((convert) => convert.needsOwners ?? needsArgumentOwners);
    if (converters.length === 0) {
      return function () {
        if (callState.errcheck !== null) return checkedCall("callAsync", arguments, callState.errcheck);
        if (arguments.length !== 0) return runFallback(arguments);
        return useCachedResultHandler ? ffiFunc._callAsyncResult() : ffiFunc._callAsyncWithErrcheck(finishAsync);
      };
    }
    if (converters.length === 1) {
      const C0 = converters[0];
      return function (a0) {
        if (callState.errcheck !== null) return checkedCall("callAsync", arguments, callState.errcheck);
        if (arguments.length !== 1) return runFallback(arguments);
        if (N0(a0)) return callWithArgumentOwners(ffiFunc, "callAsync", arguments, converters, finishAsync);
        return useCachedResultHandler ? ffiFunc._callAsyncResult(C0(a0)) : ffiFunc._callAsyncWithErrcheck(finishAsync, C0(a0));
      };
    }
    const [C0, C1] = converters;
    return function (a0, a1) {
      if (callState.errcheck !== null) return checkedCall("callAsync", arguments, callState.errcheck);
      if (arguments.length !== 2) return runFallback(arguments);
      if (N0(a0) || N1(a1)) return callWithArgumentOwners(ffiFunc, "callAsync", arguments, converters, finishAsync);
      return useCachedResultHandler ? ffiFunc._callAsyncResult(C0(a0), C1(a1)) : ffiFunc._callAsyncWithErrcheck(finishAsync, C0(a0), C1(a1));
    };
  }
  return function (...args) {
    if (callState.errcheck !== null) return checkedCall("callAsync", args, callState.errcheck);
    return runFallback(args);
  };
}

/**
 * The Promise-returning entry points (callAsync, callOn) never throw: an
 * error raised before the call is queued (argument conversion, wrong arity,
 * a closed library or a released callback) rejects the returned Promise, as
 * one raised by the call or by errcheck does. Classified by where it is
 * raised, not by its message.
 *
 * `arity`: the declared argument count. A call with exactly that many
 * arguments passes them on without a rest array (one per call otherwise).
 */
export function wrapAsyncErrors(fn, arity) {
  switch (arity) {
    case 0:
      return function () {
        try {
          return arguments.length === 0 ? fn.call(this) : reflectApply(fn, this, arguments);
        } catch (err) {
          return Promise.reject(err);
        }
      };
    case 1:
      return function (a0) {
        try {
          return arguments.length === 1 ? fn.call(this, a0) : reflectApply(fn, this, arguments);
        } catch (err) {
          return Promise.reject(err);
        }
      };
    case 2:
      return function (a0, a1) {
        try {
          return arguments.length === 2 ? fn.call(this, a0, a1) : reflectApply(fn, this, arguments);
        } catch (err) {
          return Promise.reject(err);
        }
      };
    case 3:
      return function (a0, a1, a2) {
        try {
          return arguments.length === 3 ? fn.call(this, a0, a1, a2) : reflectApply(fn, this, arguments);
        } catch (err) {
          return Promise.reject(err);
        }
      };
  }
  return function (...args) {
    try {
      return reflectApply(fn, this, args);
    } catch (err) {
      return Promise.reject(err);
    }
  };
}

/**
 * Shared function-binding pipeline used by both `CDLL.#wrapFunction` and
 * `CFUNCTYPE`/`WINFUNCTYPE`: builds specialized sync, async and executor
 * wrappers, errcheck handling, optional native entry and optional callback guard.
 */
export function buildFunctionBinding({ ffiFunc, converters, convertResult, entryName, guard, getErrcheckTarget, lazyAsync = false }) {
  const convertAll = (args) => convertArguments(args, converters, undefined, ffiFunc);
  const hasAdapters = converters.some((convert) => convert.requiresOwners);
  const captureHere = convertResult === undefined;
  const callState = { errcheck: null };
  let checkedInvoker;
  let syncChecked1;
  const checkedCall = (method, args, checked, target) => {
    checkedInvoker ??= createCheckedInvoker(ffiFunc, converters, hasAdapters, convertResult, getErrcheckTarget);
    return checkedInvoker(method, args, checked, target);
  };
  const checkedCall1 = (a0, checked) => {
    if (syncChecked1 === undefined) {
      checkedInvoker ??= createCheckedInvoker(ffiFunc, converters, hasAdapters, convertResult, getErrcheckTarget);
      syncChecked1 = checkedInvoker.sync1 ?? ((x, c) => checkedInvoker("call", [x], c));
    }
    return syncChecked1(a0, checked);
  };
  const ownedCall = (method, args) => callWithArgumentOwners(ffiFunc, method, args, converters);
  const invoke = (method, args, checked) => {
    if (captureHere && checked !== null) return checkedCall(method, args, checked);
    return captureHere && (hasAdapters || argumentsNeedOwners(args, converters)) ? ownedCall(method, args) : ffiFunc[method](...convertAll(args));
  };

  let callMethod = specializeCall(ffiFunc, "call", converters, callState, (args, checked) => invoke("call", args, checked), captureHere, checkedCall1);

  let nativeEntryUsed = false;
  const canNative = guard === undefined && !hasAdapters && canUseNativeEntry(converters);
  const allowFixedBox = canAcceptCanonicalBox(converters);
  const makeEntry = (fallback) => ffiFunc._makeEntry(fallback, entryName, allowFixedBox);

  if (convertResult?.requiresCallScope) {
    callMethod = function () {
      return checkedCall("call", arguments, callState.errcheck);
    };
  } else if (convertResult !== undefined) {
    const rawCall = callMethod;
    const finish = (result) => convertResult(result);
    let fastRaw = rawCall;
    if (canNative) {
      const entry = makeEntry(rawCall);
      if (entry !== undefined) {
        fastRaw = entry;
        nativeEntryUsed = true;
      }
    }
    callMethod = buildResultSyncMethod(ffiFunc, converters, hasAdapters, callState, checkedCall, rawCall, fastRaw, finish, convertResult);
  }

  let exposed = callMethod;
  if (convertResult === undefined && canNative) {
    const entry = makeEntry(callMethod);
    if (entry !== undefined) {
      exposed = entry;
      nativeEntryUsed = true;
    }
  }

  // The JS dispatcher behind the native entry: a JS caller (the library
  // attribute) uses it while errcheck is set, without the native entry
  // deferring back into JS.
  const jsCall = callMethod;

  if (guard === undefined && !hasAdapters && !convertResult?.requiresCallScope && (convertResult === undefined || convertResult.structCodec !== undefined)) {
    const structEntry = buildCtypesStructEntry(ffiFunc, converters, convertResult === undefined ? null : convertResult.structCodec, callState, jsCall);
    if (structEntry !== undefined) {
      exposed = structEntry;
    }
  }

  const buildAsyncAndExecutor = () => {
    ffiFunc._installFastAsync?.();
    let asyncMethod = specializeCall(ffiFunc, "callAsync", converters, callState, (args, checked) => invoke("callAsync", args, checked), captureHere);
    let execMethod = (target, args) => {
      if (captureHere && callState.errcheck !== null) return checkedCall("callAsync", args, callState.errcheck, target);
      if (captureHere && (hasAdapters || argumentsNeedOwners(args, converters))) return callWithArgumentOwners(ffiFunc, "callAsync", args, converters, undefined, target);
      return ffiFunc.callOn(target, ...convertAll(args));
    };
    if (convertResult !== undefined) {
      const finishAsync = (result) => convertResult(result, true);
      const useCachedResultHandler = convertResult.cacheAsyncHandler === true;
      if (useCachedResultHandler) {
        const cachedHandler = convertResult.fromAsyncWord ?? convertResult.fromAsyncBorrowed ?? finishAsync;
        asyncResultHandlers.set(ffiFunc, cachedHandler);
        const mode = cachedHandler === convertResult.fromAsyncWord ? "word" : cachedHandler === convertResult.fromAsyncBorrowed ? "borrowed" : undefined;
        ffiFunc._setAsyncResultHandler(cachedHandler, mode);
      }
      asyncMethod = buildResultAsyncMethod(ffiFunc, converters, hasAdapters, callState, checkedCall, finishAsync, useCachedResultHandler);
      execMethod = (target, args) => {
        if (callState.errcheck !== null) return checkedCall("callAsync", args, callState.errcheck, target);
        if (hasAdapters || argumentsNeedOwners(args, converters)) return callWithArgumentOwners(ffiFunc, "callAsync", args, converters, finishAsync, target);
        return ffiFunc._callOnWithErrcheck(target, finishAsync, ...convertAll(args));
      };
    }
    return { asyncMethod: wrapAsyncErrors(asyncMethod, converters.length), execMethod };
  };

  let asyncPair;
  let guarded;
  if (guard !== undefined || !lazyAsync) {
    asyncPair = buildAsyncAndExecutor();
    guarded = guard === undefined ? undefined : guard(exposed, asyncPair.asyncMethod, asyncPair.execMethod);
    if (guarded?.call !== undefined) exposed = guarded.call;
    if (guarded?.callAsync !== undefined) guarded.callAsync = wrapAsyncErrors(guarded.callAsync);
  }

  const errcheckDescriptor = {
    get() {
      return callState.errcheck;
    },
    set(callback) {
      callback = normalizeErrcheck(callback);
      callState.errcheck = callback;
      if (nativeEntryUsed) ffiFunc._setEntryDefer(callback !== null);
    },
    enumerable: false,
    configurable: true,
  };

  return {
    exposed,
    jsCall,
    nativeEntryUsed,
    asyncCallMethod: guarded?.callAsync ?? asyncPair?.asyncMethod,
    onExecutor: guarded?.callOnExecutor ?? asyncPair?.execMethod,
    getAsyncCallMethod: () => (asyncPair ??= buildAsyncAndExecutor()).asyncMethod,
    getOnExecutor: () => (asyncPair ??= buildAsyncAndExecutor()).execMethod,
    errcheckDescriptor,
    guardedProperties: guarded?.properties,
  };
}
