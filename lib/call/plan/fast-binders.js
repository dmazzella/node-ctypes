/**
 * @file fast-binders.js
 * @module call/plan/fast-binders
 * @description Monomorphic per-arity call specializers and argument-ownership runners.
 */
import { needsArgumentOwners, kNeedsArgumentOwners as kNeedsOwners, CTYPES_MAX_ARGCOUNT } from "../arguments/values.js";
import { kMaxTypedExtras, convertArguments } from "../arguments/variadic.js";
import { scalarInstanceInfo, typedExtraCode } from "../../cdata/scalars/scalar-protocol.js";
import { activeOwnerStack, activeArgumentOwners } from "../../protocol/parameters.js";
import { ArgumentError } from "../../protocol/errors.js";
import { kExactPointerTarget, callbackInstances, ByrefBuffer, byrefOwners, callbackPointer, CallbackCarrier } from "../../protocol/brands.js";

const reflectApply = Reflect.apply;
const fastCallbackAddress = CallbackCarrier.fastAddressOf;

// Arguments whose conversion must retain objects for the call (owners). An
// extra argument that convertArguments passes as its C value (a SimpleCData
// instance beyond the converters) retains nothing.
export function argumentsNeedOwners(args, converters) {
  const declared = converters.length;
  for (let i = 0; i < args.length; i++) {
    const value = args[i];
    if (!needsArgumentOwners(value)) continue;
    if (i >= declared && i - declared < kMaxTypedExtras) {
      const info = scalarInstanceInfo(value);
      if (info !== undefined && typedExtraCode(info) !== 0) continue;
    }
    return true;
  }
  return false;
}

function allPrimitivesFrom(args, start) {
  for (let i = start; i < args.length; i++) {
    const value = args[i];
    if (value !== null && (typeof value === "object" || typeof value === "function")) return false;
  }
  return true;
}

function passesPrimitiveDirect(value) {
  return value === null || (typeof value !== "object" && typeof value !== "function");
}

function passesVoidPDirect(value) {
  if (value === null || value === undefined || typeof value === "bigint") return true;
  // An empty view would be NULL: the converter passes memory for it.
  return typeof value === "object" && ArrayBuffer.isView(value) && value.byteLength !== 0 && !("_buffer" in value) && !("_as_parameter_" in value);
}

function passesVoidPPrimitiveDirect(value) {
  return value === null || value === undefined || typeof value === "bigint";
}

function passesStringDirect(value) {
  return value === null || value === undefined || typeof value === "string";
}

function makeDirectCheck(convert) {
  if (convert.passesPrimitives === true) return passesPrimitiveDirect;
  if (convert.passesPlainView === true) return passesVoidPDirect;
  if (convert.passesStrings === true) return passesStringDirect;
  return undefined;
}

function makePrimitiveDirectCheck(convert) {
  if (convert.passesPrimitives === true) return passesPrimitiveDirect;
  if (convert.passesPlainView === true) return passesVoidPPrimitiveDirect;
  if (convert.passesStrings === true) return passesStringDirect;
  return undefined;
}

export function isPlainStructObject(value) {
  return value !== null && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype && !("_buffer" in value) && !("_as_parameter_" in value);
}

export function makePlainArgStep(C, N, R) {
  if (R !== undefined) {
    return (a) => (isPlainStructObject(a) ? R(a) : N(a) ? kNeedsOwners : C(a));
  }
  return (a) => (N(a) ? kNeedsOwners : C(a));
}

export function makeSyncPlainResolver(C, R) {
  return C.makeSyncPlainResolver !== undefined ? C.makeSyncPlainResolver() : R;
}

export function applyOrConvert(v, a, C, owners) {
  if (v === kNeedsOwners) return C(a, owners);
  return typeof v === "function" ? v(owners) : v;
}

export function finishOwned(sync, run) {
  const owners = [];
  activeOwnerStack.push(owners);
  let result;
  try {
    result = run(owners);
  } finally {
    activeOwnerStack.pop();
  }
  if (!sync) {
    activeArgumentOwners.add(owners);
    return result.finally(() => activeArgumentOwners.delete(owners));
  }
  return result;
}

export function readCallbackPointer(value) {
  let ptr;
  try {
    ptr = value[callbackPointer];
  } catch (error) {
    throw new ArgumentError(`argument 1: ${error?.name ?? "Error"}: ${error?.message ?? String(error)}`, { cause: error });
  }
  return typeof ptr === "bigint" ? ptr : undefined;
}

export function callConvertWithOwner1(fn, convertResult, owner, a0) {
  activeOwnerStack.push(owner);
  try {
    return convertResult(fn(a0));
  } finally {
    activeOwnerStack.pop();
  }
}

function callFnWithOwner1(fn, owner, a0) {
  activeOwnerStack.push(owner);
  try {
    return fn(a0);
  } finally {
    activeOwnerStack.pop();
  }
}

function callFnWithOwner1_2(fn, owner, a0, a1) {
  activeOwnerStack.push(owner);
  try {
    return fn(a0, a1);
  } finally {
    activeOwnerStack.pop();
  }
}

function callWithCallbackOwner2(call, owner, ptr, C1, a1) {
  const owners = [owner];
  activeOwnerStack.push(owners);
  try {
    return call(ptr, C1(a1, owners));
  } finally {
    activeOwnerStack.pop();
  }
}

function callOwned1(ffiFunc, method, C0, a0) {
  const owners = [];
  activeOwnerStack.push(owners);
  try {
    return ffiFunc[method](C0(a0, owners));
  } finally {
    activeOwnerStack.pop();
  }
}

function callOwned2(ffiFunc, method, C0, C1, a0, a1) {
  const owners = [];
  activeOwnerStack.push(owners);
  try {
    return ffiFunc[method](C0(a0, owners), C1(a1, owners));
  } finally {
    activeOwnerStack.pop();
  }
}

function callOwned3(ffiFunc, method, C0, C1, C2, a0, a1, a2) {
  const owners = [];
  activeOwnerStack.push(owners);
  try {
    return ffiFunc[method](C0(a0, owners), C1(a1, owners), C2(a2, owners));
  } finally {
    activeOwnerStack.pop();
  }
}

// The native asynchronous entry: on the Executor of `call` (callOn: the
// target of this invocation only) or, without it, on the libuv pool.
export function invokeAsync(ffiFunc, call, resultHandler, converted) {
  if (call === undefined) return resultHandler === undefined ? ffiFunc.callAsync(...converted) : ffiFunc._callAsyncWithErrcheck(resultHandler, ...converted);
  return resultHandler === undefined ? ffiFunc.callOn(call, ...converted) : ffiFunc._callOnWithErrcheck(call, resultHandler, ...converted);
}

// The registry is a GC root, including while another converter reenters JS.
// `call`: the callOn target of an asynchronous call.
export function callWithArgumentOwners(ffiFunc, method, args, converters, finish, call, resultHandler, checkedCall) {
  const owners = [];
  // Synchronous calls nest strictly, so a stack avoids hashing a fresh array.
  activeOwnerStack.push(owners);
  try {
    const converted = convertArguments(args, converters, owners, ffiFunc);
    // An asynchronous result is converted natively, before the call releases
    // the copies of its arguments (see buildResultAsyncMethod).
    const asyncFinish = method === "callAsync" && resultHandler === undefined && finish !== undefined ? (value) => finish(value, args) : undefined;
    const result =
      method === "callAsync"
        ? invokeAsync(ffiFunc, call, resultHandler ?? asyncFinish, converted)
        : resultHandler === undefined
          ? ffiFunc[method](...converted)
          : checkedCall === undefined
            ? ffiFunc._callWithErrcheck(resultHandler, ...converted)
            : checkedCall(resultHandler, ...converted);
    if (method === "callAsync") {
      const completed = finish === undefined || asyncFinish !== undefined ? result : result.then((value) => finish(value, args));
      activeArgumentOwners.add(owners);
      return completed.finally(() => activeArgumentOwners.delete(owners));
    }
    return finish === undefined ? result : finish(result, args);
  } finally {
    activeOwnerStack.pop();
  }
}

function makeMultiPlainStructBinder(ffiFunc, method, converters, state, invoke, sync) {
  const arity = converters.length;
  const F = converters.map((c) => makePlainArgStep(c, c.needsOwners ?? needsArgumentOwners, c.resolvePlain));
  const runSteps = (steps, args, targetFn, receiver) => {
    const vals = new Array(arity);
    for (let i = 0; i < arity; i++) {
      const v = steps[i](args[i]);
      if (v === kNeedsOwners || typeof v === "function") {
        return finishOwned(sync, (owners) => {
          vals[i] = applyOrConvert(v, args[i], converters[i], owners);
          for (let j = i + 1; j < arity; j++) vals[j] = converters[j](args[j], owners);
          return reflectApply(targetFn, receiver, vals);
        });
      }
      vals[i] = v;
    }
    return reflectApply(targetFn, receiver, vals);
  };
  if (sync && converters.some((c) => c.makeSyncPlainResolver !== undefined)) {
    const call = ffiFunc.call;
    const S = converters.map((c) => makePlainArgStep(c, c.needsOwners ?? needsArgumentOwners, makeSyncPlainResolver(c, c.resolvePlain)));
    let scratchBusy = false;
    return function () {
      const checked = state.errcheck;
      if (checked !== null || arguments.length !== arity) return invoke(arguments, checked);
      if (scratchBusy) return runSteps(F, arguments, call, undefined);
      scratchBusy = true;
      try {
        return runSteps(S, arguments, call, undefined);
      } finally {
        scratchBusy = false;
      }
    };
  }
  return function () {
    const checked = state.errcheck;
    if (checked !== null || arguments.length !== arity) return invoke(arguments, checked);
    return runSteps(F, arguments, ffiFunc[method], ffiFunc);
  };
}

function makeVoidPLeadBinder(ffiFunc, converters, N, state, invoke) {
  const arity = converters.length;
  const call = ffiFunc.call;
  const directTail = converters.slice(1).map(makeDirectCheck);
  const primTail = converters.slice(1).map(makePrimitiveDirectCheck);
  if (directTail.some((fn) => fn === undefined) || primTail.some((fn) => fn === undefined)) return undefined;
  const [C0, C1, C2, C3] = converters;
  const [N0, N1, N2, N3] = N;
  const [d1, d2, d3] = directTail;
  const [p1, p2, p3] = primTail;
  if (arity === 3) {
    return function (a0, a1, a2) {
      const checked = state.errcheck;
      if (checked !== null || arguments.length !== 3) return invoke(arguments, checked);
      if (a0 !== null && typeof a0 === "object") {
        if (ArrayBuffer.isView(a0)) {
          if (a0.byteLength !== 0 && !("_buffer" in a0) && !("_as_parameter_" in a0) && d1(a1) && d2(a2)) return call(a0, a1, a2);
          return callOwned3(ffiFunc, "call", C0, C1, C2, a0, a1, a2);
        }
        const fastPtr = fastCallbackAddress(a0);
        if (fastPtr !== undefined) {
          if (p1(a1) && p2(a2)) return call(fastPtr, a1, a2);
          const owners = [a0];
          activeOwnerStack.push(owners);
          try {
            return call(fastPtr, C1(a1, owners), C2(a2, owners));
          } finally {
            activeOwnerStack.pop();
          }
        }
        const ptr = readCallbackPointer(a0);
        if (ptr !== undefined) {
          if (p1(a1) && p2(a2)) {
            activeOwnerStack.push(a0);
            try {
              return call(ptr, a1, a2);
            } finally {
              activeOwnerStack.pop();
            }
          }
          const owners = [a0];
          activeOwnerStack.push(owners);
          try {
            return call(ptr, C1(a1, owners), C2(a2, owners));
          } finally {
            activeOwnerStack.pop();
          }
        }
      } else if (a0 === null || a0 === undefined || typeof a0 === "bigint") {
        if (d1(a1) && d2(a2)) return call(a0, a1, a2);
      } else if (typeof a0 === "function") {
        const ptr = readCallbackPointer(a0);
        if (ptr !== undefined) {
          if (p1(a1) && p2(a2)) {
            activeOwnerStack.push(a0);
            try {
              return call(ptr, a1, a2);
            } finally {
              activeOwnerStack.pop();
            }
          }
          const owners = [a0];
          activeOwnerStack.push(owners);
          try {
            return call(ptr, C1(a1, owners), C2(a2, owners));
          } finally {
            activeOwnerStack.pop();
          }
        }
      }
      if (N0(a0) || N1(a1) || N2(a2)) return callOwned3(ffiFunc, "call", C0, C1, C2, a0, a1, a2);
      return call(C0(a0), C1(a1), C2(a2));
    };
  }
  return function (a0, a1, a2, a3) {
    const checked = state.errcheck;
    if (checked !== null || arguments.length !== 4) return invoke(arguments, checked);
    if (a0 !== null && typeof a0 === "object") {
      if (ArrayBuffer.isView(a0)) {
        if (a0.byteLength !== 0 && !("_buffer" in a0) && !("_as_parameter_" in a0) && d1(a1) && d2(a2) && d3(a3)) return call(a0, a1, a2, a3);
        return callWithArgumentOwners(ffiFunc, "call", arguments, converters);
      }
      const fastPtr = fastCallbackAddress(a0);
      if (fastPtr !== undefined) {
        if (p1(a1) && p2(a2) && p3(a3)) return call(fastPtr, a1, a2, a3);
        const owners = [a0];
        activeOwnerStack.push(owners);
        try {
          return call(fastPtr, C1(a1, owners), C2(a2, owners), C3(a3, owners));
        } finally {
          activeOwnerStack.pop();
        }
      }
      const ptr = readCallbackPointer(a0);
      if (ptr !== undefined) {
        if (p1(a1) && p2(a2) && p3(a3)) {
          activeOwnerStack.push(a0);
          try {
            return call(ptr, a1, a2, a3);
          } finally {
            activeOwnerStack.pop();
          }
        }
        const owners = [a0];
        activeOwnerStack.push(owners);
        try {
          return call(ptr, C1(a1, owners), C2(a2, owners), C3(a3, owners));
        } finally {
          activeOwnerStack.pop();
        }
      }
    } else if (a0 === null || a0 === undefined || typeof a0 === "bigint") {
      if (d1(a1) && d2(a2) && d3(a3)) return call(a0, a1, a2, a3);
    } else if (typeof a0 === "function") {
      const ptr = readCallbackPointer(a0);
      if (ptr !== undefined) {
        if (p1(a1) && p2(a2) && p3(a3)) {
          activeOwnerStack.push(a0);
          try {
            return call(ptr, a1, a2, a3);
          } finally {
            activeOwnerStack.pop();
          }
        }
        const owners = [a0];
        activeOwnerStack.push(owners);
        try {
          return call(ptr, C1(a1, owners), C2(a2, owners), C3(a3, owners));
        } finally {
          activeOwnerStack.pop();
        }
      }
    }
    if (N0(a0) || N1(a1) || N2(a2) || N3(a3)) return callWithArgumentOwners(ffiFunc, "call", arguments, converters);
    return call(C0(a0), C1(a1), C2(a2), C3(a3));
  };
}

// The general fallback receives the hook snapshot taken before any owner probe.
export function specializeCall(ffiFunc, method, converters, state, invoke, captureHere = true, checkedCall1 = undefined) {
  const [C0, C1, C2, C3, C4, C5] = converters;
  const [N0, N1, N2, N3, N4, N5] = converters.map((convert) => convert.needsOwners ?? needsArgumentOwners);
  const [R0, R1, R2, R3] = converters.map((convert) => convert.resolvePlain);
  const hasAdapters = converters.some((convert) => convert.requiresOwners);
  const primitivesPass = converters.every((convert) => convert.passesPrimitives === true);
  const sync = method !== "callAsync";
  const directSync = method === "call" && captureHere && !hasAdapters;
  const plainStructEligible = captureHere && !hasAdapters;
  const directSteps = captureHere && !hasAdapters && converters.every((convert) => convert.direct !== undefined);
  const [D0, D1, D2] = converters.map((convert) => convert.direct);
  switch (converters.length) {
    case 0:
      if (sync) {
        const call = ffiFunc.call;
        return function () {
          if (arguments.length !== 0) return invoke(arguments, captureHere ? state.errcheck : null);
          const checked = captureHere ? state.errcheck : null;
          if (checked !== null) return invoke(arguments, checked);
          return call();
        };
      }
      return function () {
        const checked = captureHere ? state.errcheck : null;
        if (checked !== null || arguments.length !== 0) return invoke(arguments, checked);
        return ffiFunc[method]();
      };
    case 1:
      if (directSync && C0.fastPointerType !== undefined) {
        const ptrType = C0.fastPointerType;
        const ptrBase = ptrType._pointerTo;
        const call = ffiFunc.call;
        const callView = ffiFunc._callView;
        const callBuf = callView ?? call;
        return function (a0) {
          const checked = state.errcheck;
          if (checked !== null || arguments.length !== 1) return invoke(arguments, checked);
          if (a0 !== null && typeof a0 === "object") {
            const raw = a0[kExactPointerTarget];
            if (raw !== undefined && raw._ptrType === ptrType) {
              if (raw._slot !== null) raw._sync();
              const b = raw._buf;
              if (b === null) return callFnWithOwner1(call, a0, raw._addr);
              if (b !== undefined && b.byteLength !== 0) return callFnWithOwner1(callBuf, a0, b);
            } else {
              const fastRef = ByrefBuffer.recordOf(a0);
              if (fastRef !== undefined) {
                if (fastRef.type === ptrBase && !(ArrayBuffer.isView(fastRef.owner) && fastRef.owner._charKind !== undefined) && a0.byteLength !== 0) {
                  return callBuf(a0);
                }
              } else if (ArrayBuffer.isView(a0)) {
                const ref = byrefOwners.get(a0);
                if (ref !== undefined && ref.type === ptrBase && !(ArrayBuffer.isView(ref.owner) && ref.owner._charKind !== undefined) && a0.byteLength !== 0) {
                  return callBuf(a0);
                }
              }
            }
          } else if (a0 === null || a0 === undefined) {
            return call(a0);
          }
          return callOwned1(ffiFunc, "call", C0, a0);
        };
      }
      if (directSync && C0.passesPlainView === true) {
        const call = ffiFunc.call;
        const callView = ffiFunc._callView;
        return function (a0) {
          const checked = state.errcheck;
          if (checked !== null || arguments.length !== 1) return invoke(arguments, checked);
          if (typeof a0 === "bigint" || a0 === null || a0 === undefined) return call(a0);
          if (typeof a0 === "object") {
            if (ArrayBuffer.isView(a0)) {
              if (!("_buffer" in a0) && !("_as_parameter_" in a0) && a0.byteLength !== 0) return callView !== undefined ? callView(a0) : call(a0);
              return callOwned1(ffiFunc, "call", C0, a0);
            }
            const fastPtr = fastCallbackAddress(a0);
            if (fastPtr !== undefined) return call(fastPtr);
            const ptr = readCallbackPointer(a0);
            if (ptr !== undefined) return callFnWithOwner1(call, a0, ptr);
            return callOwned1(ffiFunc, "call", C0, a0);
          }
          if (typeof a0 === "function") {
            const ptr = readCallbackPointer(a0);
            if (ptr !== undefined) return callFnWithOwner1(call, a0, ptr);
            return callOwned1(ffiFunc, "call", C0, a0);
          }
          return call(C0(a0));
        };
      }
      if (plainStructEligible && R0 !== undefined) {
        const E0 = makeSyncPlainResolver(C0, R0);
        if (sync) {
          const call = ffiFunc.call;
          return function (a0) {
            const checked = state.errcheck;
            if (checked !== null || arguments.length !== 1) return invoke(arguments, checked);
            if (isPlainStructObject(a0)) {
              const v0 = E0(a0);
              if (typeof v0 !== "function") return call(v0);
              return finishOwned(true, (owners) => call(v0(owners)));
            }
            if (N0(a0)) return callOwned1(ffiFunc, "call", C0, a0);
            return call(C0(a0));
          };
        }
        return function (a0) {
          const checked = state.errcheck;
          if (checked !== null || arguments.length !== 1) return invoke(arguments, checked);
          if (isPlainStructObject(a0)) {
            const v0 = E0(a0);
            if (typeof v0 !== "function") return ffiFunc[method](v0);
            return finishOwned(false, (owners) => ffiFunc[method](v0(owners)));
          }
          if (N0(a0)) return callWithArgumentOwners(ffiFunc, method, arguments, converters);
          return ffiFunc[method](C0(a0));
        };
      }
      if (directSteps) {
        if (sync) {
          const call = ffiFunc.call;
          return function (a0) {
            if (arguments.length !== 1) return invoke(arguments, state.errcheck);
            const checked = state.errcheck;
            if (checked !== null) return checkedCall1 !== undefined ? checkedCall1(a0, checked) : invoke([a0], checked);
            const v0 = D0(a0);
            if (v0 !== kNeedsOwners) return call(v0);
            return callOwned1(ffiFunc, "call", C0, a0);
          };
        }
        return function (a0) {
          const checked = state.errcheck;
          if (checked !== null || arguments.length !== 1) return invoke(arguments, checked);
          const v0 = D0(a0);
          if (v0 !== kNeedsOwners) return ffiFunc[method](v0);
          return callWithArgumentOwners(ffiFunc, method, arguments, converters);
        };
      }
      if (directSync && ffiFunc._callView !== undefined) {
        const callView = ffiFunc._callView;
        return function (a0) {
          const checked = state.errcheck;
          if (checked !== null || arguments.length !== 1) return invoke(arguments, checked);
          if (N0(a0)) return callOwned1(ffiFunc, "call", C0, a0);
          const v0 = C0(a0);
          return v0 !== null && typeof v0 === "object" && ArrayBuffer.isView(v0) && v0.byteLength !== 0 ? callView(v0) : ffiFunc.call(v0);
        };
      }
      return function (a0) {
        const checked = captureHere ? state.errcheck : null;
        if (checked !== null || arguments.length !== 1) return invoke(arguments, checked);
        if (captureHere && (hasAdapters || N0(a0))) return sync ? callOwned1(ffiFunc, method, C0, a0) : callWithArgumentOwners(ffiFunc, method, arguments, converters);
        return ffiFunc[method](C0(a0));
      };
    case 2:
      if (directSync && C0.fastFuncPtrProto !== undefined && (C1.fastPointerType !== undefined || C1.passesPlainView === true)) {
        const funcProto = C0.fastFuncPtrProto;
        const ptrType = C1.fastPointerType;
        const ptrBase = ptrType?._pointerTo;
        const plain1 = C1.passesPlainView === true;
        const call = ffiFunc.call;
        return function (a0, a1) {
          const checked = state.errcheck;
          if (checked !== null || arguments.length !== 2) return invoke(arguments, checked);
          const cb = callbackInstances.get(a0);
          if (cb !== undefined && cb.prototype === funcProto) {
            if (plain1 && (typeof a1 === "bigint" || a1 === null || a1 === undefined)) {
              return callFnWithOwner1_2(call, a0, cb.pointer, a1);
            }
            if (a1 !== null && typeof a1 === "object") {
              const owners = [a0];
              activeOwnerStack.push(owners);
              try {
                if (plain1) {
                  if (ArrayBuffer.isView(a1) && !("_buffer" in a1) && !("_as_parameter_" in a1) && a1.byteLength !== 0) {
                    return call(cb.pointer, a1);
                  }
                } else {
                  const raw = a1[kExactPointerTarget];
                  if (raw !== undefined && raw._ptrType === ptrType) {
                    if (raw._slot !== null) raw._sync();
                    const b = raw._buf;
                    if (b === null) {
                      owners.push(a1);
                      return call(cb.pointer, raw._addr);
                    }
                    if (b !== undefined && b.byteLength !== 0) {
                      owners.push(a1);
                      return call(cb.pointer, b);
                    }
                  } else {
                    const fastRef = ByrefBuffer.recordOf(a1);
                    if (fastRef !== undefined && fastRef.type === ptrBase && !(ArrayBuffer.isView(fastRef.owner) && fastRef.owner._charKind !== undefined) && a1.byteLength !== 0) {
                      return call(cb.pointer, a1);
                    }
                  }
                }
                return call(cb.pointer, C1(a1, owners));
              } finally {
                activeOwnerStack.pop();
              }
            }
            return callWithCallbackOwner2(call, a0, cb.pointer, C1, a1);
          }
          return callOwned2(ffiFunc, "call", C0, C1, a0, a1);
        };
      }
      if (directSync && C0.passesPlainView === true) {
        const call = ffiFunc.call;
        const callExtra = ffiFunc._callExtra ?? call;
        const c1Primitive = C1.passesPrimitives === true;
        const direct1 = makeDirectCheck(C1);
        const prim1 = makePrimitiveDirectCheck(C1);
        const E1 = R1 !== undefined ? makeSyncPlainResolver(C1, R1) : undefined;
        return function (a0, a1) {
          const checked = state.errcheck;
          if (checked !== null) return invoke(arguments, checked);
          const len = arguments.length;
          if (len !== 2) {
            if (len > 2 && len <= CTYPES_MAX_ARGCOUNT && c1Primitive && (a0 === null || a0 === undefined || typeof a0 === "bigint") && allPrimitivesFrom(arguments, 1)) {
              if (len === 3) return callExtra(a0, a1, arguments[2]);
              if (len === 4) return callExtra(a0, a1, arguments[2], arguments[3]);
              if (len === 5) return callExtra(a0, a1, arguments[2], arguments[3], arguments[4]);
              if (len === 6) return callExtra(a0, a1, arguments[2], arguments[3], arguments[4], arguments[5]);
              return reflectApply(callExtra, ffiFunc, arguments);
            }
            return invoke(arguments, checked);
          }
          if (typeof a0 === "bigint" || a0 === null || a0 === undefined) {
            if (direct1 !== undefined && direct1(a1)) return call(a0, a1);
            if (E1 !== undefined && isPlainStructObject(a1)) {
              const v1 = E1(a1);
              if (typeof v1 !== "function") return call(a0, v1);
              return finishOwned(true, (owners) => call(a0, v1(owners)));
            }
          } else if (typeof a0 === "object") {
            if (ArrayBuffer.isView(a0)) {
              if (!("_buffer" in a0) && !("_as_parameter_" in a0) && a0.byteLength !== 0) {
                if (direct1 !== undefined && direct1(a1)) return call(a0, a1);
                if (E1 !== undefined && isPlainStructObject(a1)) {
                  const v1 = E1(a1);
                  if (typeof v1 !== "function") return call(a0, v1);
                  return finishOwned(true, (owners) => call(a0, v1(owners)));
                }
              }
              return callOwned2(ffiFunc, "call", C0, C1, a0, a1);
            }
            const fastPtr = fastCallbackAddress(a0);
            if (fastPtr !== undefined) {
              if (prim1 !== undefined && prim1(a1)) return call(fastPtr, a1);
              return callWithCallbackOwner2(call, a0, fastPtr, C1, a1);
            }
            const ptr = readCallbackPointer(a0);
            if (ptr !== undefined) {
              if (prim1 !== undefined && prim1(a1)) return callFnWithOwner1_2(call, a0, ptr, a1);
              return callWithCallbackOwner2(call, a0, ptr, C1, a1);
            }
          } else if (typeof a0 === "function") {
            const ptr = readCallbackPointer(a0);
            if (ptr !== undefined) {
              if (prim1 !== undefined && prim1(a1)) return callFnWithOwner1_2(call, a0, ptr, a1);
              return callWithCallbackOwner2(call, a0, ptr, C1, a1);
            }
          }
          if (N0(a0) || N1(a1)) return callOwned2(ffiFunc, "call", C0, C1, a0, a1);
          return call(C0(a0), C1(a1));
        };
      }
      if (plainStructEligible && (R0 !== undefined || R1 !== undefined)) {
        return makeMultiPlainStructBinder(ffiFunc, method, converters, state, invoke, sync);
      }
      if (directSteps) {
        if (sync) {
          const call = ffiFunc.call;
          return function (a0, a1) {
            const checked = state.errcheck;
            if (checked !== null || arguments.length !== 2) return invoke(arguments, checked);
            const v0 = D0(a0);
            if (v0 !== kNeedsOwners) {
              const v1 = D1(a1);
              if (v1 !== kNeedsOwners) return call(v0, v1);
              return finishOwned(true, (owners) => call(v0, C1(a1, owners)));
            }
            return callOwned2(ffiFunc, "call", C0, C1, a0, a1);
          };
        }
        return function (a0, a1) {
          const checked = state.errcheck;
          if (checked !== null || arguments.length !== 2) return invoke(arguments, checked);
          const v0 = D0(a0);
          if (v0 !== kNeedsOwners) {
            const v1 = D1(a1);
            if (v1 !== kNeedsOwners) return ffiFunc[method](v0, v1);
            return finishOwned(false, (owners) => ffiFunc[method](v0, C1(a1, owners)));
          }
          return callWithArgumentOwners(ffiFunc, method, arguments, converters);
        };
      }
      return function (a0, a1) {
        const checked = captureHere ? state.errcheck : null;
        if (checked !== null || arguments.length !== 2) return invoke(arguments, checked);
        if (captureHere && (hasAdapters || N0(a0) || N1(a1))) return sync ? callOwned2(ffiFunc, method, C0, C1, a0, a1) : callWithArgumentOwners(ffiFunc, method, arguments, converters);
        return ffiFunc[method](C0(a0), C1(a1));
      };
    case 3:
      if (directSync && C0.passesPlainView === true) {
        const binder = makeVoidPLeadBinder(ffiFunc, converters, [N0, N1, N2], state, invoke);
        if (binder !== undefined) return binder;
      }
      if (plainStructEligible && (R0 !== undefined || R1 !== undefined || R2 !== undefined)) {
        return makeMultiPlainStructBinder(ffiFunc, method, converters, state, invoke, sync);
      }
      if (directSteps) {
        if (sync) {
          const call = ffiFunc.call;
          return function (a0, a1, a2) {
            const checked = state.errcheck;
            if (checked !== null || arguments.length !== 3) return invoke(arguments, checked);
            const v0 = D0(a0);
            if (v0 !== kNeedsOwners) {
              const v1 = D1(a1);
              if (v1 !== kNeedsOwners) {
                const v2 = D2(a2);
                if (v2 !== kNeedsOwners) return call(v0, v1, v2);
                return finishOwned(true, (owners) => call(v0, v1, C2(a2, owners)));
              }
              return finishOwned(true, (owners) => call(v0, C1(a1, owners), C2(a2, owners)));
            }
            return callOwned3(ffiFunc, "call", C0, C1, C2, a0, a1, a2);
          };
        }
        return function (a0, a1, a2) {
          const checked = state.errcheck;
          if (checked !== null || arguments.length !== 3) return invoke(arguments, checked);
          const v0 = D0(a0);
          if (v0 !== kNeedsOwners) {
            const v1 = D1(a1);
            if (v1 !== kNeedsOwners) {
              const v2 = D2(a2);
              if (v2 !== kNeedsOwners) return ffiFunc[method](v0, v1, v2);
              return finishOwned(false, (owners) => ffiFunc[method](v0, v1, C2(a2, owners)));
            }
            return finishOwned(false, (owners) => ffiFunc[method](v0, C1(a1, owners), C2(a2, owners)));
          }
          return callWithArgumentOwners(ffiFunc, method, arguments, converters);
        };
      }
      return function (a0, a1, a2) {
        const checked = captureHere ? state.errcheck : null;
        if (checked !== null || arguments.length !== 3) return invoke(arguments, checked);
        if (captureHere && (hasAdapters || N0(a0) || N1(a1) || N2(a2))) return sync ? callOwned3(ffiFunc, method, C0, C1, C2, a0, a1, a2) : callWithArgumentOwners(ffiFunc, method, arguments, converters);
        return ffiFunc[method](C0(a0), C1(a1), C2(a2));
      };
    case 4:
      if (directSync && C0.passesPlainView === true) {
        const binder = makeVoidPLeadBinder(ffiFunc, converters, [N0, N1, N2, N3], state, invoke);
        if (binder !== undefined) return binder;
      }
      if (plainStructEligible && (R0 !== undefined || R1 !== undefined || R2 !== undefined || R3 !== undefined)) {
        return makeMultiPlainStructBinder(ffiFunc, method, converters, state, invoke, sync);
      }
      return function (a0, a1, a2, a3) {
        const checked = captureHere ? state.errcheck : null;
        if (checked !== null || arguments.length !== 4) return invoke(arguments, checked);
        if (captureHere && (hasAdapters || N0(a0) || N1(a1) || N2(a2) || N3(a3))) return callWithArgumentOwners(ffiFunc, method, arguments, converters);
        return ffiFunc[method](C0(a0), C1(a1), C2(a2), C3(a3));
      };
    case 5:
      return function (a0, a1, a2, a3, a4) {
        const checked = captureHere ? state.errcheck : null;
        if (checked !== null || arguments.length !== 5) return invoke(arguments, checked);
        if (captureHere && (hasAdapters || N0(a0) || N1(a1) || N2(a2) || N3(a3) || N4(a4))) return callWithArgumentOwners(ffiFunc, method, arguments, converters);
        return ffiFunc[method](C0(a0), C1(a1), C2(a2), C3(a3), C4(a4));
      };
    case 6:
      return function (a0, a1, a2, a3, a4, a5) {
        const checked = captureHere ? state.errcheck : null;
        if (checked !== null || arguments.length !== 6) return invoke(arguments, checked);
        if (captureHere && (hasAdapters || N0(a0) || N1(a1) || N2(a2) || N3(a3) || N4(a4) || N5(a5))) return callWithArgumentOwners(ffiFunc, method, arguments, converters);
        return ffiFunc[method](C0(a0), C1(a1), C2(a2), C3(a3), C4(a4), C5(a5));
      };
    default:
      return function () {
        const checked = captureHere ? state.errcheck : null;
        const len = arguments.length;
        if (primitivesPass && checked === null && len === converters.length) {
          let allPrim = true;
          for (let i = 0; i < len; i++) {
            const v = arguments[i];
            if (v !== null && (typeof v === "object" || typeof v === "function")) {
              allPrim = false;
              break;
            }
          }
          if (allPrim) return reflectApply(ffiFunc[method], ffiFunc, arguments);
        }
        return invoke(arguments, checked);
      };
  }
}
