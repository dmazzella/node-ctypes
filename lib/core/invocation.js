/** Native call dispatch and the lifetime of per-invocation arguments. */
import { activeArgumentOwners, activeOwnerStack, callbackPointer } from "./parameters.js";
import { convertArguments, kMaxTypedExtras, kNeedsArgumentOwners as kNeedsOwners, needsArgumentOwners } from "./conversions.js";
import { scalarInstanceInfo, typedExtraCode } from "../types/scalar-protocol.js";

const reflectApply = Reflect.apply;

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

function isPlainStructObject(value) {
  return value !== null && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype && !("_buffer" in value) && !("_as_parameter_" in value);
}

function makePlainArgStep(C, N, R) {
  if (R !== undefined) {
    return (a) => (isPlainStructObject(a) ? R(a) : N(a) ? kNeedsOwners : C(a));
  }
  return (a) => (N(a) ? kNeedsOwners : C(a));
}

function applyOrConvert(v, a, C, owners) {
  if (v === kNeedsOwners) return C(a, owners);
  return typeof v === "function" ? v(owners) : v;
}

function finishOwned(sync, run) {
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

function callWithOwner1(ffiFunc, owner, a0) {
  activeOwnerStack.push(owner);
  try {
    return ffiFunc.call(a0);
  } finally {
    activeOwnerStack.pop();
  }
}

function callWithOwner2(ffiFunc, owner, a0, a1) {
  activeOwnerStack.push(owner);
  try {
    return ffiFunc.call(a0, a1);
  } finally {
    activeOwnerStack.pop();
  }
}

function callWithOwner3(ffiFunc, owner, a0, a1, a2) {
  activeOwnerStack.push(owner);
  try {
    return ffiFunc.call(a0, a1, a2);
  } finally {
    activeOwnerStack.pop();
  }
}

// The general fallback receives the hook snapshot taken before any owner probe.
export function specializeCall(ffiFunc, method, converters, state, invoke, captureHere = true) {
  const [C0, C1, C2, C3, C4, C5] = converters;
  const [N0, N1, N2, N3, N4, N5] = converters.map((convert) => convert.needsOwners ?? needsArgumentOwners);
  const [R0, R1, R2, R3] = converters.map((convert) => convert.resolvePlain);
  const hasAdapters = converters.some((convert) => convert.requiresOwners);
  const primitivesPass = converters.every((convert) => convert.passesPrimitives === true);
  const sync = method !== "callAsync";
  const directSync = method === "call" && captureHere && !hasAdapters;
  const plainStructEligible = captureHere && !hasAdapters;
  // Every converter decides and converts in one step (`direct`): an argument
  // that needs no owners is converted once.
  const directSteps = captureHere && !hasAdapters && converters.every((convert) => convert.direct !== undefined);
  const [D0, D1, D2] = converters.map((convert) => convert.direct);
  switch (converters.length) {
    case 0:
      return function () {
        const checked = captureHere ? state.errcheck : null;
        if (checked !== null || arguments.length !== 0) return invoke(arguments, checked);
        return ffiFunc[method]();
      };
    case 1:
      if (directSync && C0.passesPlainView === true) {
        // A plain non-empty view goes to the native entry that does not read
        // its length again (`_callView`, one-pointer signatures): byteLength is
        // read last, with no JS code between that read and the call.
        const callView = ffiFunc._callView;
        return function (a0) {
          const checked = state.errcheck;
          if (checked !== null || arguments.length !== 1) return invoke(arguments, checked);
          if (a0 !== null && typeof a0 === "object") {
            if (ArrayBuffer.isView(a0)) {
              if (!("_buffer" in a0) && !("_as_parameter_" in a0) && a0.byteLength !== 0) return callView !== undefined ? callView(a0) : ffiFunc.call(a0);
              return callOwned1(ffiFunc, "call", C0, a0);
            }
            const ptr = a0[callbackPointer];
            if (ptr !== undefined) return callWithOwner1(ffiFunc, a0, ptr);
            return callOwned1(ffiFunc, "call", C0, a0);
          }
          if (typeof a0 === "function") return callOwned1(ffiFunc, "call", C0, a0);
          return ffiFunc.call(C0(a0));
        };
      }
      if (plainStructEligible && R0 !== undefined) {
        return function (a0) {
          const checked = state.errcheck;
          if (checked !== null || arguments.length !== 1) return invoke(arguments, checked);
          if (isPlainStructObject(a0)) {
            const v0 = R0(a0);
            if (typeof v0 !== "function") return ffiFunc[method](v0);
            return finishOwned(sync, (owners) => ffiFunc[method](v0(owners)));
          }
          if (N0(a0)) return sync ? callOwned1(ffiFunc, method, C0, a0) : callWithArgumentOwners(ffiFunc, method, arguments, converters);
          return ffiFunc[method](C0(a0));
        };
      }
      if (directSteps) {
        return function (a0) {
          const checked = state.errcheck;
          if (checked !== null || arguments.length !== 1) return invoke(arguments, checked);
          const v0 = D0(a0);
          if (v0 !== kNeedsOwners) return ffiFunc[method](v0);
          return sync ? callOwned1(ffiFunc, method, C0, a0) : callWithArgumentOwners(ffiFunc, method, arguments, converters);
        };
      }
      if (directSync && ffiFunc._callView !== undefined) {
        const callView = ffiFunc._callView;
        return function (a0) {
          const checked = state.errcheck;
          if (checked !== null || arguments.length !== 1) return invoke(arguments, checked);
          if (N0(a0)) return callOwned1(ffiFunc, "call", C0, a0);
          const v0 = C0(a0);
          // The converted memory's byteLength is read last, as above.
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
      if (directSync && C0.passesPlainView === true) {
        const c1Primitive = C1.passesPrimitives === true;
        const c1PlainView = C1.passesPlainView === true;
        return function (a0, a1) {
          const checked = state.errcheck;
          if (checked !== null) return invoke(arguments, checked);
          const len = arguments.length;
          if (len !== 2) {
            if (len > 2 && c1Primitive && (a0 === null || a0 === undefined || typeof a0 === "bigint") && allPrimitivesFrom(arguments, 1)) {
              return reflectApply(ffiFunc.call, ffiFunc, arguments);
            }
            return invoke(arguments, checked);
          }
          if (a0 !== null && typeof a0 === "object") {
            if (ArrayBuffer.isView(a0)) {
              if (a0.byteLength !== 0 && !("_buffer" in a0) && !("_as_parameter_" in a0)) {
                if ((c1Primitive && passesPrimitiveDirect(a1)) || (c1PlainView && passesVoidPDirect(a1))) {
                  return ffiFunc.call(a0, a1);
                }
                if (R1 !== undefined && isPlainStructObject(a1)) {
                  const v1 = R1(a1);
                  if (typeof v1 !== "function") return ffiFunc.call(a0, v1);
                  return finishOwned(true, (owners) => ffiFunc.call(a0, v1(owners)));
                }
              }
              return callOwned2(ffiFunc, "call", C0, C1, a0, a1);
            }
            const ptr = a0[callbackPointer];
            if (ptr !== undefined && !N1(a1)) return callWithOwner2(ffiFunc, a0, ptr, C1(a1));
          }
          if (N0(a0) || N1(a1)) return callOwned2(ffiFunc, "call", C0, C1, a0, a1);
          return ffiFunc.call(C0(a0), C1(a1));
        };
      }
      if (plainStructEligible && (R0 !== undefined || R1 !== undefined)) {
        const S0 = makePlainArgStep(C0, N0, R0);
        const S1 = makePlainArgStep(C1, N1, R1);
        return function (a0, a1) {
          const checked = state.errcheck;
          if (checked !== null || arguments.length !== 2) return invoke(arguments, checked);
          const v0 = S0(a0);
          if (v0 === kNeedsOwners || typeof v0 === "function") {
            return finishOwned(sync, (owners) => ffiFunc[method](applyOrConvert(v0, a0, C0, owners), C1(a1, owners)));
          }
          const v1 = S1(a1);
          if (v1 === kNeedsOwners || typeof v1 === "function") {
            return finishOwned(sync, (owners) => ffiFunc[method](v0, applyOrConvert(v1, a1, C1, owners)));
          }
          return ffiFunc[method](v0, v1);
        };
      }
      if (directSteps) {
        return function (a0, a1) {
          const checked = state.errcheck;
          if (checked !== null || arguments.length !== 2) return invoke(arguments, checked);
          const v0 = D0(a0);
          if (v0 !== kNeedsOwners) {
            const v1 = D1(a1);
            if (v1 !== kNeedsOwners) return ffiFunc[method](v0, v1);
          }
          return sync ? callOwned2(ffiFunc, method, C0, C1, a0, a1) : callWithArgumentOwners(ffiFunc, method, arguments, converters);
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
        const c1Primitive = C1.passesPrimitives === true;
        const c1PlainView = C1.passesPlainView === true;
        const c2Primitive = C2.passesPrimitives === true;
        const c2PlainView = C2.passesPlainView === true;
        return function (a0, a1, a2) {
          const checked = state.errcheck;
          if (checked !== null || arguments.length !== 3) return invoke(arguments, checked);
          if (a0 !== null && typeof a0 === "object") {
            if (ArrayBuffer.isView(a0)) {
              if (
                a0.byteLength !== 0 &&
                !("_buffer" in a0) &&
                !("_as_parameter_" in a0) &&
                ((c1Primitive && passesPrimitiveDirect(a1)) || (c1PlainView && passesVoidPDirect(a1))) &&
                ((c2Primitive && passesPrimitiveDirect(a2)) || (c2PlainView && passesVoidPDirect(a2)))
              ) {
                return ffiFunc.call(a0, a1, a2);
              }
              return callOwned3(ffiFunc, "call", C0, C1, C2, a0, a1, a2);
            }
            const ptr = a0[callbackPointer];
            if (ptr !== undefined && !N1(a1) && !N2(a2)) return callWithOwner3(ffiFunc, a0, ptr, C1(a1), C2(a2));
          }
          if (N0(a0) || N1(a1) || N2(a2)) return callOwned3(ffiFunc, "call", C0, C1, C2, a0, a1, a2);
          return ffiFunc.call(C0(a0), C1(a1), C2(a2));
        };
      }
      if (plainStructEligible && (R0 !== undefined || R1 !== undefined || R2 !== undefined)) {
        const S0 = makePlainArgStep(C0, N0, R0);
        const S1 = makePlainArgStep(C1, N1, R1);
        const S2 = makePlainArgStep(C2, N2, R2);
        return function (a0, a1, a2) {
          const checked = state.errcheck;
          if (checked !== null || arguments.length !== 3) return invoke(arguments, checked);
          const v0 = S0(a0);
          if (v0 === kNeedsOwners || typeof v0 === "function") {
            return finishOwned(sync, (owners) => ffiFunc[method](applyOrConvert(v0, a0, C0, owners), C1(a1, owners), C2(a2, owners)));
          }
          const v1 = S1(a1);
          if (v1 === kNeedsOwners || typeof v1 === "function") {
            return finishOwned(sync, (owners) => ffiFunc[method](v0, applyOrConvert(v1, a1, C1, owners), C2(a2, owners)));
          }
          const v2 = S2(a2);
          if (v2 === kNeedsOwners || typeof v2 === "function") {
            return finishOwned(sync, (owners) => ffiFunc[method](v0, v1, applyOrConvert(v2, a2, C2, owners)));
          }
          return ffiFunc[method](v0, v1, v2);
        };
      }
      if (directSteps) {
        return function (a0, a1, a2) {
          const checked = state.errcheck;
          if (checked !== null || arguments.length !== 3) return invoke(arguments, checked);
          const v0 = D0(a0);
          if (v0 !== kNeedsOwners) {
            const v1 = D1(a1);
            if (v1 !== kNeedsOwners) {
              const v2 = D2(a2);
              if (v2 !== kNeedsOwners) return ffiFunc[method](v0, v1, v2);
            }
          }
          return sync ? callOwned3(ffiFunc, method, C0, C1, C2, a0, a1, a2) : callWithArgumentOwners(ffiFunc, method, arguments, converters);
        };
      }
      return function (a0, a1, a2) {
        const checked = captureHere ? state.errcheck : null;
        if (checked !== null || arguments.length !== 3) return invoke(arguments, checked);
        if (captureHere && (hasAdapters || N0(a0) || N1(a1) || N2(a2))) return sync ? callOwned3(ffiFunc, method, C0, C1, C2, a0, a1, a2) : callWithArgumentOwners(ffiFunc, method, arguments, converters);
        return ffiFunc[method](C0(a0), C1(a1), C2(a2));
      };
    case 4:
      if (directSync && C0.passesPlainView === true && (C1.passesPrimitives === true || C1.passesPlainView === true) && (C2.passesPrimitives === true || C2.passesPlainView === true) && (C3.passesPrimitives === true || C3.passesPlainView === true)) {
        const c1Primitive = C1.passesPrimitives === true;
        const c2Primitive = C2.passesPrimitives === true;
        const c3Primitive = C3.passesPrimitives === true;
        return function (a0, a1, a2, a3) {
          const checked = state.errcheck;
          if (checked !== null || arguments.length !== 4) return invoke(arguments, checked);
          if (a0 !== null && typeof a0 === "object" && ArrayBuffer.isView(a0)) {
            if (
              a0.byteLength !== 0 &&
              !("_buffer" in a0) &&
              !("_as_parameter_" in a0) &&
              (c1Primitive ? passesPrimitiveDirect(a1) : passesVoidPDirect(a1)) &&
              (c2Primitive ? passesPrimitiveDirect(a2) : passesVoidPDirect(a2)) &&
              (c3Primitive ? passesPrimitiveDirect(a3) : passesVoidPDirect(a3))
            ) {
              return ffiFunc.call(a0, a1, a2, a3);
            }
            return callWithArgumentOwners(ffiFunc, "call", arguments, converters);
          }
          if (N0(a0) || N1(a1) || N2(a2) || N3(a3)) return callWithArgumentOwners(ffiFunc, "call", arguments, converters);
          return ffiFunc.call(C0(a0), C1(a1), C2(a2), C3(a3));
        };
      }
      if (plainStructEligible && (R0 !== undefined || R1 !== undefined || R2 !== undefined || R3 !== undefined)) {
        const S0 = makePlainArgStep(C0, N0, R0);
        const S1 = makePlainArgStep(C1, N1, R1);
        const S2 = makePlainArgStep(C2, N2, R2);
        const S3 = makePlainArgStep(C3, N3, R3);
        return function (a0, a1, a2, a3) {
          const checked = state.errcheck;
          if (checked !== null || arguments.length !== 4) return invoke(arguments, checked);
          const v0 = S0(a0);
          if (v0 === kNeedsOwners || typeof v0 === "function") {
            return finishOwned(sync, (owners) => ffiFunc[method](applyOrConvert(v0, a0, C0, owners), C1(a1, owners), C2(a2, owners), C3(a3, owners)));
          }
          const v1 = S1(a1);
          if (v1 === kNeedsOwners || typeof v1 === "function") {
            return finishOwned(sync, (owners) => ffiFunc[method](v0, applyOrConvert(v1, a1, C1, owners), C2(a2, owners), C3(a3, owners)));
          }
          const v2 = S2(a2);
          if (v2 === kNeedsOwners || typeof v2 === "function") {
            return finishOwned(sync, (owners) => ffiFunc[method](v0, v1, applyOrConvert(v2, a2, C2, owners), C3(a3, owners)));
          }
          const v3 = S3(a3);
          if (v3 === kNeedsOwners || typeof v3 === "function") {
            return finishOwned(sync, (owners) => ffiFunc[method](v0, v1, v2, applyOrConvert(v3, a3, C3, owners)));
          }
          return ffiFunc[method](v0, v1, v2, v3);
        };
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
        // Scalar parameters receiving primitives need no conversion and no
        // owners: the arguments object goes to the native call as it is.
        if (primitivesPass && checked === null && arguments.length === converters.length && allPrimitivesFrom(arguments, 0)) {
          return reflectApply(ffiFunc[method], ffiFunc, arguments);
        }
        return invoke(arguments, checked);
      };
  }
}

// Synchronous owned calls nest strictly: the owners array is a stack entry
// and the converters run without an intermediate argument array.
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
function invokeAsync(ffiFunc, call, resultHandler, converted) {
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

// CPython PyCFuncPtr_call: an errcheck returning the very arguments tuple it
// received continues with the normal result.
function checkedResult(checked, result, fn, args) {
  const value = checked(result, fn, args);
  return value === args ? result : value;
}

// Only the native entry belongs to the binding. Hook, public callable and
// original arguments belong to this invocation, even if a converter reenters.
export function createCheckedInvoker(ffiFunc, converters, hasAdapters, convertResult, publicCallable) {
  let checkedSync;
  const arity = converters.length;
  const hasStringArgs = converters.some((convert) => convert.passesStrings === true);
  const [C0, C1, C2] = converters;
  const [N0, N1, N2] = converters.map((convert) => convert.needsOwners ?? needsArgumentOwners);
  return (method, args, checked, target) => {
    const async = method === "callAsync";
    const fn = publicCallable();
    let probedOwners = false;
    if (!async && !hasAdapters && !hasStringArgs && args.length === arity && arity <= 3) {
      if (arity === 0) {
        const raw = ffiFunc.call();
        return checkedResult(checked, convertResult === undefined ? raw : convertResult(raw, false), fn, []);
      }
      if (arity === 1) {
        const a0 = args[0];
        if (typeof a0 !== "string" && !N0(a0)) {
          const raw = ffiFunc.call(C0(a0));
          return checkedResult(checked, convertResult === undefined ? raw : convertResult(raw, false), fn, [a0]);
        }
        probedOwners = typeof a0 !== "string";
      } else if (arity === 2) {
        const a0 = args[0];
        const a1 = args[1];
        if (typeof a0 !== "string" && typeof a1 !== "string" && !N0(a0) && !N1(a1)) {
          const raw = ffiFunc.call(C0(a0), C1(a1));
          return checkedResult(checked, convertResult === undefined ? raw : convertResult(raw, false), fn, [a0, a1]);
        }
        probedOwners = typeof a0 !== "string" && typeof a1 !== "string";
      } else {
        const a0 = args[0];
        const a1 = args[1];
        const a2 = args[2];
        if (typeof a0 !== "string" && typeof a1 !== "string" && typeof a2 !== "string" && !N0(a0) && !N1(a1) && !N2(a2)) {
          const raw = ffiFunc.call(C0(a0), C1(a1), C2(a2));
          return checkedResult(checked, convertResult === undefined ? raw : convertResult(raw, false), fn, [a0, a1, a2]);
        }
        probedOwners = typeof a0 !== "string" && typeof a1 !== "string" && typeof a2 !== "string";
      }
    }
    const original = Array.isArray(args) ? args : Array.prototype.slice.call(args);
    const finish = (result) => checkedResult(checked, convertResult === undefined ? result : convertResult(result, async), fn, original);
    const entry = async ? undefined : (checkedSync ??= ffiFunc._makeCheckedCall());
    if (probedOwners || hasAdapters || argumentsNeedOwners(original, converters)) return callWithArgumentOwners(ffiFunc, method, original, converters, undefined, target, finish, entry);
    if (entry !== undefined) return entry(finish, ...convertArguments(original, converters, undefined, ffiFunc));
    if (async) return invokeAsync(ffiFunc, target, finish, convertArguments(original, converters, undefined, ffiFunc));
    return ffiFunc._callWithErrcheck(finish, ...convertArguments(original, converters, undefined, ffiFunc));
  };
}

function canUseNativeEntry(converters) {
  return converters.every((convert) => convert.passesPrimitives === true || convert.passesStrings === true);
}

function buildResultSyncMethod(ffiFunc, converters, hasAdapters, callState, checkedCall, rawCall, fastRaw, finish) {
  const runFallback = (receiver, args) => (hasAdapters || argumentsNeedOwners(args, converters) ? callWithArgumentOwners(ffiFunc, "call", args, converters, finish) : finish(reflectApply(rawCall, receiver, args), args));
  if (!hasAdapters && converters.length <= 3) {
    const [N0, N1, N2] = converters.map((convert) => convert.needsOwners ?? needsArgumentOwners);
    // The native entry returns an object passed to c_char_p (a Buffer, a char
    // array, byref()) to rawCall through a native-to-JS call, which costs more
    // than the C call: such calls go to rawCall directly.
    const [O0, O1, O2] = [0, 1, 2].map((i) => fastRaw !== rawCall && converters[i]?.passesStrings === true);
    if (converters.length === 0) {
      return function () {
        if (callState.errcheck !== null) return checkedCall("call", arguments, callState.errcheck);
        if (arguments.length !== 0) return runFallback(this, arguments);
        return finish(fastRaw());
      };
    }
    if (converters.length === 1) {
      return function (a0) {
        if (callState.errcheck !== null) return checkedCall("call", arguments, callState.errcheck);
        if (arguments.length !== 1) return runFallback(this, arguments);
        if (N0(a0)) return callWithArgumentOwners(ffiFunc, "call", arguments, converters, finish);
        return finish(O0 && a0 !== null && typeof a0 === "object" ? rawCall(a0) : fastRaw(a0));
      };
    }
    if (converters.length === 2) {
      return function (a0, a1) {
        if (callState.errcheck !== null) return checkedCall("call", arguments, callState.errcheck);
        if (arguments.length !== 2) return runFallback(this, arguments);
        if (N0(a0) || N1(a1)) return callWithArgumentOwners(ffiFunc, "call", arguments, converters, finish);
        if ((O0 && a0 !== null && typeof a0 === "object") || (O1 && a1 !== null && typeof a1 === "object")) return finish(rawCall(a0, a1));
        return finish(fastRaw(a0, a1));
      };
    }
    return function (a0, a1, a2) {
      if (callState.errcheck !== null) return checkedCall("call", arguments, callState.errcheck);
      if (arguments.length !== 3) return runFallback(this, arguments);
      if (N0(a0) || N1(a1) || N2(a2)) return callWithArgumentOwners(ffiFunc, "call", arguments, converters, finish);
      if ((O0 && a0 !== null && typeof a0 === "object") || (O1 && a1 !== null && typeof a1 === "object") || (O2 && a2 !== null && typeof a2 === "object")) return finish(rawCall(a0, a1, a2));
      return finish(fastRaw(a0, a1, a2));
    };
  }
  return function (...args) {
    if (callState.errcheck !== null) return checkedCall("call", args, callState.errcheck);
    return runFallback(this, args);
  };
}

function buildResultAsyncMethod(ffiFunc, converters, hasAdapters, callState, checkedCall, finishAsync) {
  // finishAsync runs natively before the call releases its argument copies:
  // restype and _check_retval_ may read memory those arguments own.
  const runFallback = (args) =>
    hasAdapters || argumentsNeedOwners(args, converters) ? callWithArgumentOwners(ffiFunc, "callAsync", args, converters, finishAsync) : ffiFunc._callAsyncWithErrcheck(finishAsync, ...convertArguments(args, converters, undefined, ffiFunc));
  if (!hasAdapters && converters.length <= 2) {
    const [N0, N1] = converters.map((convert) => convert.needsOwners ?? needsArgumentOwners);
    if (converters.length === 0) {
      return function () {
        if (callState.errcheck !== null) return checkedCall("callAsync", arguments, callState.errcheck);
        if (arguments.length !== 0) return runFallback(arguments);
        return ffiFunc._callAsyncWithErrcheck(finishAsync);
      };
    }
    if (converters.length === 1) {
      const C0 = converters[0];
      return function (a0) {
        if (callState.errcheck !== null) return checkedCall("callAsync", arguments, callState.errcheck);
        if (arguments.length !== 1) return runFallback(arguments);
        if (N0(a0)) return callWithArgumentOwners(ffiFunc, "callAsync", arguments, converters, finishAsync);
        return ffiFunc._callAsyncWithErrcheck(finishAsync, C0(a0));
      };
    }
    const [C0, C1] = converters;
    return function (a0, a1) {
      if (callState.errcheck !== null) return checkedCall("callAsync", arguments, callState.errcheck);
      if (arguments.length !== 2) return runFallback(arguments);
      if (N0(a0) || N1(a1)) return callWithArgumentOwners(ffiFunc, "callAsync", arguments, converters, finishAsync);
      return ffiFunc._callAsyncWithErrcheck(finishAsync, C0(a0), C1(a1));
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
  const checkedCall = (method, args, checked, target) => {
    checkedInvoker ??= createCheckedInvoker(ffiFunc, converters, hasAdapters, convertResult, getErrcheckTarget);
    return checkedInvoker(method, args, checked, target);
  };
  const ownedCall = (method, args) => callWithArgumentOwners(ffiFunc, method, args, converters);
  const invoke = (method, args, checked) => {
    if (captureHere && checked !== null) return checkedCall(method, args, checked);
    return captureHere && (hasAdapters || argumentsNeedOwners(args, converters)) ? ownedCall(method, args) : ffiFunc[method](...convertAll(args));
  };

  let callMethod = specializeCall(ffiFunc, "call", converters, callState, (args, checked) => invoke("call", args, checked), captureHere);

  let nativeEntryUsed = false;
  const canNative = guard === undefined && !hasAdapters && canUseNativeEntry(converters);
  const makeEntry = (fallback) => (entryName === undefined ? ffiFunc._makeEntry(fallback) : ffiFunc._makeEntry(fallback, entryName));

  if (convertResult !== undefined) {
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
    callMethod = buildResultSyncMethod(ffiFunc, converters, hasAdapters, callState, checkedCall, rawCall, fastRaw, finish);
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

  const buildAsyncAndExecutor = () => {
    let asyncMethod = specializeCall(ffiFunc, "callAsync", converters, callState, (args, checked) => invoke("callAsync", args, checked), captureHere);
    let execMethod = (target, args) => {
      if (captureHere && callState.errcheck !== null) return checkedCall("callAsync", args, callState.errcheck, target);
      if (captureHere && (hasAdapters || argumentsNeedOwners(args, converters))) return callWithArgumentOwners(ffiFunc, "callAsync", args, converters, undefined, target);
      return ffiFunc.callOn(target, ...convertAll(args));
    };
    if (convertResult !== undefined) {
      const finishAsync = (result) => convertResult(result, true);
      asyncMethod = buildResultAsyncMethod(ffiFunc, converters, hasAdapters, callState, checkedCall, finishAsync);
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
      callback = callback ?? null;
      if (callback !== null && typeof callback !== "function") throw new TypeError("the errcheck attribute must be callable");
      callState.errcheck = callback;
      if (nativeEntryUsed) ffiFunc._setEntryDefer(callback !== null);
    },
    enumerable: false,
    configurable: true,
  };

  return {
    exposed,
    jsCall,
    asyncCallMethod: guarded?.callAsync ?? asyncPair?.asyncMethod,
    onExecutor: guarded?.callOnExecutor ?? asyncPair?.execMethod,
    getAsyncCallMethod: () => (asyncPair ??= buildAsyncAndExecutor()).asyncMethod,
    getOnExecutor: () => (asyncPair ??= buildAsyncAndExecutor()).execMethod,
    errcheckDescriptor,
    guardedProperties: guarded?.properties,
  };
}
