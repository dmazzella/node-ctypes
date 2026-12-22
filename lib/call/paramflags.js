import { byrefOwners, isFunctionPointer, callbackPointer } from "../protocol/brands.js";
import { scalarOutparam, isScalarSubclass } from "../cdata/scalars/scalar-protocol.js";
import { AttributeError } from "../protocol/errors.js";
import { parameterTypeName } from "../protocol/type-names.js";
import { convertArguments } from "./arguments/variadic.js";
import { composeResult } from "./results.js";
import { normalizeErrcheck } from "./plan/signature-utils.js";
import { createCheckedInvoker, wrapAsyncErrors } from "./invocation.js";
import { callOn } from "./executor.js";

const reflectApply = Reflect.apply;

// A Structure / Union passed by value also accepts a plain object.
function isAggregateType(type) {
  return (typeof type === "function" && typeof type._buildStruct === "function") || (type !== null && typeof type === "object" && type._isStructType === true);
}

// C data (CPython: has __ctypes_from_outparam__), or memory passed as such.
function isOutparamData(value) {
  if (value === null || (typeof value !== "object" && typeof value !== "function") || byrefOwners.has(value)) return false;
  return value._buffer !== undefined || value._pointerType !== undefined || ArrayBuffer.isView(value) || isFunctionPointer(value);
}

function unpackOutput(instance, { dir, simple, outType }) {
  if (dir === "inout") return instance;
  const convert = instance?.__ctypes_from_outparam__;
  // An "out" default can be an instance of another type than the created one.
  if (convert === scalarOutparam) return (instance.constructor === outType ? simple : !isScalarSubclass(instance.constructor)) ? instance.value : instance;
  if (convert !== undefined) {
    if (typeof convert !== "function") throw new TypeError("__ctypes_from_outparam__ must be callable");
    return convert.call(instance);
  }
  if (!isOutparamData(instance)) throw new AttributeError(`'${parameterTypeName(instance)}' object has no attribute '__ctypes_from_outparam__'`);
  return typeof outType === "function" ? instance : outType.toObject(instance._buffer);
}

// The argument of an "out" slot (CPython _build_callargs, PARAMFLAG_FOUT).
function outArgument(slot) {
  if (slot.default !== undefined) return slot.default;
  // c_void_p, c_char_p, c_wchar_p: there is no pointee type to instantiate.
  if (slot.defaultOnly) throw new TypeError(`${slot.outType.name} 'out' parameter must be passed as default value`);
  return newOutInstance(slot.outType, slot.name);
}

// Once the symbol is bound, capture slot metadata. Each call owns its output
// instances; errcheck may reenter the same wrapper or replace entries in args.
export function applyParamflags(rawFn, argtypes, paramflags, signature) {
  if (paramflags.length !== argtypes.length) {
    throw new TypeError(`paramflags length (${paramflags.length}) must match argtypes length (${argtypes.length})`);
  }

  // Classify slots and cache pointed-to types for out-params
  const slots = paramflags.map((pf, idx) => {
    if (!["in", "out", "inout"].includes(pf.dir)) throw new TypeError(`paramflags[${idx}] has an invalid direction`);
    const argtype = argtypes[idx];
    // "out": the type of the instance created for each call. "inout" takes
    // any argument, converted by its argtype, and returns it as it is.
    const outType = pf.dir === "out" ? outParameterType(argtype, idx) : pf.dir === "inout" ? (argtype?._pointerTo ?? null) : null;
    const defaultOnly = pf.dir === "out" && outType === argtype && argtype._isSimpleCData === true;
    return { idx, name: pf.name, dir: pf.dir, default: pf.default, lcid: pf.lcid === true, outType, defaultOnly, simple: outType?._isSimpleCData === true && !isScalarSubclass(outType) };
  });

  // An lcid slot always takes its default: it is not an input.
  const inputs = slots.filter((s) => s.dir !== "out" && !s.lcid);
  const outputs = slots.filter((s) => s.dir !== "in");
  const hasLcid = slots.some((s) => s.lcid);
  const inputNames = new Set(inputs.filter((s) => s.name !== undefined).map((s) => s.name));
  // The first input can take a plain object positionally (a struct value).
  const takesPlainObject = inputs.length > 0 && isAggregateType(argtypes[inputs[0].idx]);

  // Python keyword arguments: a single plain object of named inputs. For a
  // struct first input, a plain object is keywords only when all its keys are
  // input names, otherwise the struct value (whose conversion rejects unknown
  // fields). Any other plain object is keywords; unexpected ones are rejected.
  const keywordArguments = (callArgs) => {
    if (inputNames.size === 0 || callArgs.length !== 1) return null;
    const arg0 = callArgs[0];
    if (arg0 === null || typeof arg0 !== "object") return null;
    const proto = Object.getPrototypeOf(arg0);
    if ((proto !== Object.prototype && proto !== null) || arg0[callbackPointer] !== undefined || "_as_parameter_" in arg0 || arg0._buffer !== undefined || arg0._pointerType !== undefined) return null;
    const keys = Object.keys(arg0);
    if (takesPlainObject && (keys.length === 0 || !keys.every((key) => inputNames.has(key)))) return null;
    return keys;
  };

  let errcheck = null;
  const hasAdapters = signature.converters.some((convert) => convert.requiresOwners);
  let checkedInvoker;
  const runChecked =
    rawFn._invokeChecked ??
    ((method, rawArgs, finish, target) => {
      if (checkedInvoker === undefined) {
        const convertResult = composeResult(signature.represent, signature.check);
        checkedInvoker = createCheckedInvoker(rawFn._ffi, signature.converters, hasAdapters, convertResult, () => paramflagsWrapper);
      }
      return checkedInvoker(method, rawArgs, finish, target);
    });

  const callRawSync = (rawArgs) => {
    switch (rawArgs.length) {
      case 0:
        return rawFn();
      case 1:
        return rawFn(rawArgs[0]);
      case 2:
        return rawFn(rawArgs[0], rawArgs[1]);
      case 3:
        return rawFn(rawArgs[0], rawArgs[1], rawArgs[2]);
      default:
        return reflectApply(rawFn, undefined, rawArgs);
    }
  };

  // `call`: the callOn target when `method` is "callOn".
  const invokeWithFlags = (method, callArgs, call) => {
    const checked = errcheck;
    const keywords = keywordArguments(callArgs);
    const given = keywords === null ? callArgs.length : keywords.length;
    const rawArgs = new Array(slots.length);

    // Python _build_callargs: slot by slot, positional values first, then
    // keywords by name, then the defaults; every given argument must fill an
    // input. An "out" slot takes its default as the argument, or a new
    // instance; both are returned.
    let consumed = 0;
    const instances = outputs.length === 0 ? null : new Array(outputs.length);
    let output = 0;
    let nullOutput = false;
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      if (slot.dir === "out") {
        instances[output++] = rawArgs[slot.idx] = outArgument(slot);
        if (slot.default === null) nullOutput = true;
        continue;
      }
      if (slot.lcid) {
        rawArgs[slot.idx] = slot.default;
        continue;
      }
      let value;
      if (keywords === null) {
        if (consumed < callArgs.length) value = callArgs[consumed++];
      } else if (slot.name !== undefined && Object.hasOwn(callArgs[0], slot.name)) {
        value = callArgs[0][slot.name];
        consumed++;
      }
      if (value === undefined) value = slot.default;
      if (value === undefined) {
        throw new TypeError(slot.name !== undefined ? `required argument '${slot.name}' missing` : "not enough arguments");
      }
      rawArgs[slot.idx] = value;
      // CPython: an inout argument is converted by its argtype (its
      // ArgumentError) and returned as it is.
      if (slot.dir === "inout") instances[output++] = value;
    }
    if (consumed !== given) {
      throw new TypeError(`call takes exactly ${consumed} arguments (${given} given)`);
    }
    // CPython passes a None "out" default as NULL and, unless errcheck returns
    // something else, then fails to unpack it: without errcheck that error is
    // raised before the call, which could only write through NULL, but after
    // the argument conversion (its ArgumentError comes first, as in CPython).
    if (nullOutput && checked === null) {
      convertArguments(rawArgs, signature.converters, []);
      throw new AttributeError("'NoneType' object has no attribute '__ctypes_from_outparam__'");
    }

    if (checked === null && instances === null) {
      if (method === "call") return callRawSync(rawArgs);
      if (method === "callOn") return rawFn._callOn(call, rawArgs);
      return reflectApply(rawFn.callAsync, rawFn, rawArgs);
    }

    if (checked === null && method === "call" && !hasAdapters) {
      callRawSync(rawArgs);
      if (instances.length === 1) return unpackOutput(instances[0], outputs[0]);
      return instances.map((instance, i) => unpackOutput(instance, outputs[i]));
    }

    const finish = (result) => {
      // Returning the original args continues normal output unpacking.
      if (checked !== null) {
        const value = checked(result, paramflagsWrapper, rawArgs);
        if (value !== rawArgs) return value;
      }
      if (instances === null) return result;
      if (instances.length === 1) return unpackOutput(instances[0], outputs[0]);
      return instances.map((instance, i) => unpackOutput(instance, outputs[i]));
    };
    return runChecked(method === "callOn" ? "callAsync" : method, rawArgs, finish, call);
  };

  let paramflagsWrapper;
  if (outputs.length === 0 && !hasLcid && signature.represent === undefined && signature.check === undefined && signature.converters.every((convert) => convert.passesPrimitives === true)) {
    const arity = inputs.length;
    if (arity === 0) {
      paramflagsWrapper = {
        call() {
          if (errcheck === null && arguments.length === 0) return rawFn();
          return invokeWithFlags("call", arguments);
        },
      }.call;
    } else if (arity === 1) {
      paramflagsWrapper = {
        call(a0) {
          if (errcheck === null && arguments.length === 1 && Number.isFinite(a0)) return rawFn(a0);
          return invokeWithFlags("call", arguments);
        },
      }.call;
    } else if (arity === 2) {
      paramflagsWrapper = {
        call(a0, a1) {
          if (errcheck === null && arguments.length === 2 && Number.isFinite(a0) && Number.isFinite(a1)) return rawFn(a0, a1);
          return invokeWithFlags("call", arguments);
        },
      }.call;
    } else if (arity === 3) {
      paramflagsWrapper = {
        call(a0, a1, a2) {
          if (errcheck === null && arguments.length === 3 && Number.isFinite(a0) && Number.isFinite(a1) && Number.isFinite(a2)) return rawFn(a0, a1, a2);
          return invokeWithFlags("call", arguments);
        },
      }.call;
    } else {
      paramflagsWrapper = {
        call() {
          if (errcheck === null && arguments.length === arity) {
            let allFinite = true;
            for (let i = 0; i < arity; i++) {
              if (!Number.isFinite(arguments[i])) {
                allFinite = false;
                break;
              }
            }
            if (allFinite) return reflectApply(rawFn, undefined, arguments);
          }
          return invokeWithFlags("call", arguments);
        },
      }.call;
    }
  } else {
    paramflagsWrapper = {
      call() {
        return invokeWithFlags("call", arguments);
      },
    }.call;
  }
  Object.defineProperties(paramflagsWrapper, {
    length: { value: 0, configurable: true },
    funcName: { value: rawFn.funcName },
    address: { value: rawFn.address },
    _as_parameter_: { value: rawFn.address },
    _ffi: { value: rawFn._ffi },
    callAsync: {
      value: wrapAsyncErrors(function () {
        return invokeWithFlags("callAsync", arguments);
      }),
    },
    callOn: { value: (target, ...args) => callOn(paramflagsWrapper, target, args) },
    _callOn: { value: (call, args) => invokeWithFlags("callOn", args, call) },
    errcheck: {
      get: () => errcheck,
      set: (callback) => {
        errcheck = normalizeErrcheck(callback);
      },
      enumerable: false,
      configurable: true,
    },
  });
  // The raw function's fixed signature (a function pointer instance): an
  // assignment throws there instead of being silently ignored here.
  for (const name of ["restype", "argtypes"]) {
    const descriptor = Object.getOwnPropertyDescriptor(rawFn, name) ?? Object.getOwnPropertyDescriptor(Object.getPrototypeOf(rawFn), name);
    if (descriptor?.get !== undefined) {
      Object.defineProperty(paramflagsWrapper, name, {
        get: () => rawFn[name],
        set: (value) => {
          rawFn[name] = value;
        },
        configurable: true,
      });
    }
  }
  return paramflagsWrapper;
}

function newOutInstance(type, name) {
  if (typeof type === "function" && (type._isSimpleCData || type._isArrayType || typeof type._buildStruct === "function")) {
    return new type();
  }
  // POINTER(T) (a function since pointer types are classes) and struct() definitions.
  if (type !== null && typeof type === "function" && type._pointerTo !== undefined) return type();
  if (type !== null && typeof type === "object" && typeof type.create === "function") {
    return type.create();
  }
  throw new TypeError(`paramflags "out" param "${name}": cannot determine the target type`);
}

const kShapeMessage = "paramflags must be a sequence of (int [,string [,value]]) tuples";

// A Python int that fits a C int (PyArg_ParseTuple "i").
function isCInt(flag) {
  if (typeof flag === "boolean") return true;
  if (typeof flag === "number") return Number.isInteger(flag) && flag >= -0x80000000 && flag <= 0x7fffffff;
  return typeof flag === "bigint" && flag >= -0x80000000n && flag <= 0x7fffffffn;
}

/**
 * Normalize a paramflags entry (CPython _validate_paramflags): a Python tuple
 * `[flag, name, default]` or `{ dir, name, default }`. Of the flag bits 1
 * (in), 2 (out) and 4 (lcid) only these combinations are supported: none or
 * 1 (in), 2 (out), 3 (inout) and 5 (lcid: always its default, 0 without one).
 * @private
 */
function toParamFlag(pf, idx, argtypes) {
  if (!Array.isArray(pf)) {
    if (pf === null || typeof pf !== "object") throw new TypeError(kShapeMessage);
    return pf;
  }
  const [flag, name] = pf;
  if (pf.length < 1 || pf.length > 3 || !isCInt(flag) || (name !== undefined && name !== null && typeof name !== "string")) throw new TypeError(kShapeMessage);
  const result = { name: name ?? undefined };
  switch (Number(flag) & 7) {
    case 0:
    case 1:
      result.dir = "in";
      break;
    case 3:
      result.dir = "inout";
      break;
    case 5:
      result.dir = "in";
      result.lcid = true;
      result.default = pf[2] === undefined ? 0 : pf[2];
      return result;
    case 2:
      result.dir = "out";
      outParameterType(argtypes[idx], idx);
      break;
    default:
      throw new TypeError(`paramflag value ${flag} not supported`);
  }
  if (pf.length > 2) result.default = pf[2];
  return result;
}

export function normalizeParamflags(paramflags, argtypes) {
  // Only shape and pointer requirements precede lookup. Names, defaults and
  // full direction validation belong to the successfully bound wrapper.
  if (!Array.isArray(paramflags)) {
    throw new TypeError("paramflags must be a tuple or None");
  }
  if (paramflags.length !== argtypes.length) {
    throw new RangeError("paramflags must have the same length as argtypes");
  }
  paramflags = paramflags.map((pf, i) => toParamFlag(pf, i, argtypes));
  for (let i = 0; i < paramflags.length; i++) {
    if (paramflags[i].dir === "out") outParameterType(argtypes[i], i);
  }
  return paramflags;
}

/**
 * The type instantiated for an "out" parameter (CPython _check_outarg_type):
 * the pointee of a POINTER(T) argtype, or the array type itself. c_void_p,
 * c_char_p and c_wchar_p (and subclasses) are accepted as themselves: such a
 * parameter needs a default value (see outArgument).
 * @private
 */
function outParameterType(argtype, idx) {
  if (argtype !== null && (typeof argtype === "function" || typeof argtype === "object")) {
    if (argtype._pointerTo !== undefined) return argtype._pointerTo;
    if (argtype._isArrayType === true) return argtype;
    if (argtype._isSimpleCData === true && argtype._isPointerValued === true) return argtype;
  }
  const name = argtype === null || argtype === undefined ? "NoneType" : (argtype.name ?? typeof argtype);
  throw new TypeError(`'out' parameter ${idx + 1} must be a pointer type, not ${name}`);
}
