/**
 * @file convert.js
 * @module call/arguments/convert
 * @description Convert outgoing JS arguments according to their declared ctypes types.
 */
import { isStructType, structArgument, arrayArgument } from "./aggregate.js";
import { pointerArgument, functionPointerArgument, voidPointerArgument, adaptedPointerConverter } from "./pointer.js";
import { stringArgument } from "./string.js";
import { scalarArgument, scalarCheck } from "./scalar.js";
import { coerceObject, objectMemory, checkArgtypeCount, retainArgument } from "./values.js";
import { resolveParameter } from "../../protocol/parameters.js";
import { kDefaultFromParam } from "../../protocol/brands.js";
import { requireDescriptor } from "../native-types.js";
import { ArgumentError } from "../../protocol/errors.js";

function declaredArgument(t, index, native) {
  if (isStructType(t)) return structArgument(t, index, native);
  if (t !== null && (typeof t === "function" || typeof t === "object") && t._isArrayType === true) return arrayArgument(t, index, native);
  if (t !== null && (typeof t === "object" || typeof t === "function") && t._pointerTo !== undefined) return pointerArgument(t, index, native);
  if (typeof t === "function" && t._isFuncPtr === true) return functionPointerArgument(t, index);
  const kind = typeof t === "function" ? t._type : t;
  if (kind === native.CType.STRING || kind === native.CType.WSTRING) return stringArgument(t, kind, index, native);
  if (kind === native.CType.POINTER) return voidPointerArgument(index, native, t);
  if (typeof t === "function" && t._isSimpleCData === true) return scalarArgument(t, kind, index, native);
  // A scalar CType number as argtype: the same conversion order.
  const check = typeof kind === "number" ? scalarCheck(kind, index, native) : undefined;
  if (check === undefined) return coerceObject;
  return (a, owners) => {
    const value = resolveParameter(a, owners);
    return check(objectMemory(value, owners), value);
  };
}

/**
 * Argument converters for `argtypes`, one per position. A SimpleCData instance
 * passed to a simple-type parameter is its value; to a pointer-like parameter
 * (c_void_p, c_char_p, c_wchar_p) only when it is of that type, otherwise its
 * address is passed.
 *
 * @param {Array} argTypes - Declared argument types
 * @param {Object} native - Native module (for CType)
 * @returns {Function[]} One converter per declared argument
 */
export function argumentConverters(argTypes, native) {
  checkArgtypeCount(argTypes.length);
  return argTypes.map((t, index) => {
    const base = declaredArgument(t, index, native);
    if (t === null || (typeof t !== "function" && typeof t !== "object")) return base;
    const fromParam = t.from_param;
    if (fromParam === undefined || fromParam[kDefaultFromParam] === true) {
      if (typeof t === "object" && base === coerceObject) requireDescriptor(t, native, index);
      return base;
    }
    return fromParamArgument(t, base.marshalAdapted ?? adaptedPointerConverter(t, index, native) ?? base, index, fromParam);
  });
}

const callFn = Function.prototype.call;

/**
 * Converter for an argtype with a `from_param` method (Python protocol): it
 * receives the argument as passed, its result (or the result's
 * `_as_parameter_`) is converted as the declared type. Its errors become
 * ArgumentError "argument N: <name>: <message>", as in Python.
 */
function fromParamArgument(T, base, index, fromParam) {
  const callFromParam = typeof fromParam === "function" ? callFn.bind(fromParam) : null;
  const converter = (a, owners) => {
    retainArgument(owners, a);
    let converted;
    try {
      if (callFromParam === null) Reflect.apply(fromParam, T, [a]);
      converted = callFromParam(T, a);
    } catch (e) {
      throw new ArgumentError(`argument ${index + 1}: ${e?.name ?? "Error"}: ${e?.message ?? String(e)}`, { cause: e });
    }
    retainArgument(owners, converted);
    return base(converted, owners);
  };
  Object.defineProperty(converter, "requiresOwners", { value: true });
  return converter;
}
