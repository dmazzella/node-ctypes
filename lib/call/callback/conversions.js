/** Convert the native callback's arguments to JS and its return value back to C. */
import { isScalarSubclass, booleanValue, swapScalarValue, scalarView } from "../../cdata/scalars/scalar-protocol.js";
import { coerceObject } from "../arguments/values.js";
import { isStructType } from "../arguments/aggregate.js";
import { kFromCallbackBytes, kFromCallbackSlab, kHasDefaultConstructor } from "../../cdata/aggregates/Structure.js";
import { mirrorsActive, refresh } from "../../memory/mirror.js";
import { buildCallbackStructView } from "../../cdata/aggregates/wrap.js";
import { encodeWide, ensureBuffer } from "../../memory/buffer.js";
import { retainCallbackResultBytes } from "../../memory/ownership.js";
import { resultTypeName } from "../../protocol/type-names.js";
import { byrefOwners, structClass, structLayout } from "../../protocol/brands.js";

const reflectApply = Reflect.apply;
const BufferFrom = Buffer.from;

/**
 * Adapt a JS function used as a C callback to Python semantics: arguments
 * declared `POINTER(T)` are passed as pointer objects (`null` for NULL), and an
 * object returned by the function (pointer, SimpleCData instance, ...) is
 * converted like an argument.
 *
 * @param {Function} fn - JS callback
 * @param {Array} argTypes - Declared argument types
 * @returns {{ adapted: Function, objectResult: Function|undefined, slabState: { current: object|null }|undefined }}
 */
export function adaptCallbackWithFallback(fn, argTypes, returnType, native, allowAggregateResult = true) {
  if (!isCallbackResultType(returnType, allowAggregateResult, native)) throw new TypeError("invalid result type for callback function");
  const scalarTypes = argTypes.map((type) => (isScalarSubclass(type) ? type : null));
  // Byte-swapped scalars (`__ctype_be__`): CPython's swapped getfunc/setfunc
  // convert the values the C caller passes and receives.
  const swappedTypes = argTypes.map((type) => (typeof type === "function" && type._swapped_ === true && !isScalarSubclass(type) ? type : null));
  const hasScalars = scalarTypes.some((type) => type !== null) || swappedTypes.some((type) => type !== null);
  const pointerTypes = argTypes.map((t) => (t !== null && (typeof t === "object" || typeof t === "function") && t._pointerTo !== undefined ? t : null));
  // CPython passes a CFUNCTYPE argument as an instance of its prototype (a
  // callable over the C address); NULL arrives as null, as for pointers.
  for (let i = 0; i < argTypes.length; i++) {
    const t = argTypes[i];
    if (typeof t === "function" && t._isFuncPtr === true) pointerTypes[i] = { fromAddress: t };
  }
  const hasPointers = pointerTypes.some((t) => t !== null);
  const hasAnyStruct = argTypes.some((type) => (typeof type === "function" && typeof type._buildStruct === "function") || (type !== null && typeof type === "object" && type._isStructType === true));
  const hasCustomStructCtor = argTypes.some((type) => typeof type === "function" && typeof type[kHasDefaultConstructor] === "function" && !type[kHasDefaultConstructor]());
  const slabState = hasAnyStruct && !hasCustomStructCtor && !mirrorsActive ? { current: null } : undefined;
  // The native trampoline supplies a slab byte offset or buffer for each by-value aggregate.
  const structViews = argTypes.map((type) => structView(type, slabState));
  const hasStructs = hasAnyStruct;
  const variantArgs = argTypes.map((type) => type?._isVariantBool === true);
  const hasVariants = variantArgs.some(Boolean);
  const variantResult = returnType?._isVariantBool === true;
  const toInstanceResult = instanceResult(returnType);
  const toStructResult = structResultConverter(returnType, native);
  const toResult = pointerResult(returnType, native) ?? charResult(returnType, native, toInstanceResult) ?? wcharResult(returnType, native, toInstanceResult);
  const swappedResult = typeof returnType === "function" && returnType._swapped_ === true;
  // CPython bool_set: the truth value of any result object (PyObject_IsTrue),
  // without _as_parameter_ ([] and b'' are false, other objects true).
  const booleanResult = returnType?._isBoolean === true;
  const canDelegateObjectResult = !swappedResult && !variantResult && toStructResult === undefined && toResult === undefined;
  let convertValue;
  let objectResult;
  if (toStructResult !== undefined) {
    convertValue = toStructResult;
  } else if (variantResult) {
    convertValue = (result) => returnType.from_param(result);
  } else if (booleanResult) {
    objectResult = booleanValue;
    convertValue = booleanValue;
  } else if (toResult !== undefined) {
    convertValue = toResult;
  } else if (returnType === null || returnType === undefined || simpleResultKind(returnType) === native?.CType.VOID) {
    convertValue = null;
  } else {
    objectResult = (result) => (result._isSimpleCDataInstance === true ? toInstanceResult(result) : coerceObject(result));
    convertValue = (result) => {
      if (result === null || (typeof result !== "object" && typeof result !== "function")) return result;
      return objectResult(result);
    };
  }
  const convertResult = convertValue === null ? null : swappedResult ? (result) => swapScalarValue(returnType, convertValue(result)) : convertValue;
  const delegatedObjectResult = canDelegateObjectResult ? objectResult : undefined;
  if (!hasScalars && !hasVariants && !hasPointers) {
    if (!hasStructs) {
      if (typeof fn === "function") {
        if (convertResult === null) {
          return { adapted: fn, objectResult: undefined, slabState: undefined };
        }
        if (canDelegateObjectResult) {
          return { adapted: fn, objectResult: delegatedObjectResult, slabState: undefined };
        }
      }
      // The native trampoline passes exactly argTypes.length values with an
      // undefined receiver. Like CPython (tp_call), the handler is invoked
      // directly: own `call`/`apply` properties are not consulted.
      if (convertResult === null) {
        switch (argTypes.length) {
          case 0:
            return {
              adapted: () => {
                fn();
              },
              objectResult: undefined,
              slabState: undefined,
            };
          case 1:
            return {
              adapted: (a0) => {
                fn(a0);
              },
              objectResult: undefined,
              slabState: undefined,
            };
          case 2:
            return {
              adapted: (a0, a1) => {
                fn(a0, a1);
              },
              objectResult: undefined,
              slabState: undefined,
            };
          case 3:
            return {
              adapted: (a0, a1, a2) => {
                fn(a0, a1, a2);
              },
              objectResult: undefined,
              slabState: undefined,
            };
          default:
            return {
              adapted: (...args) => {
                reflectApply(fn, undefined, args);
              },
              objectResult: undefined,
              slabState: undefined,
            };
        }
      }
      switch (argTypes.length) {
        case 0:
          return { adapted: () => convertResult(fn()), objectResult: undefined, slabState: undefined };
        case 1:
          return { adapted: (a0) => convertResult(fn(a0)), objectResult: undefined, slabState: undefined };
        case 2:
          return { adapted: (a0, a1) => convertResult(fn(a0, a1)), objectResult: undefined, slabState: undefined };
        case 3:
          return { adapted: (a0, a1, a2) => convertResult(fn(a0, a1, a2)), objectResult: undefined, slabState: undefined };
        default:
          return { adapted: (...args) => convertResult(reflectApply(fn, undefined, args)), objectResult: undefined, slabState: undefined };
      }
    }
    // Arity-specialized paths for struct-only callbacks avoid rest-array
    // allocation and Reflect.apply on hot native-to-JS calls.
    switch (argTypes.length) {
      case 1: {
        const v0 = structViews[0];
        return {
          adapted:
            convertResult === null
              ? (a0) => {
                  fn(v0(a0));
                }
              : canDelegateObjectResult
                ? (a0) => fn(v0(a0))
                : (a0) => convertResult(fn(v0(a0))),
          objectResult: delegatedObjectResult,
          slabState,
        };
      }
      case 2: {
        const [v0, v1] = structViews;
        return {
          adapted:
            convertResult === null
              ? (a0, a1) => {
                  fn(v0 !== null ? v0(a0) : a0, v1 !== null ? v1(a1) : a1);
                }
              : canDelegateObjectResult
                ? (a0, a1) => fn(v0 !== null ? v0(a0) : a0, v1 !== null ? v1(a1) : a1)
                : (a0, a1) => convertResult(fn(v0 !== null ? v0(a0) : a0, v1 !== null ? v1(a1) : a1)),
          objectResult: delegatedObjectResult,
          slabState,
        };
      }
      case 3: {
        const [v0, v1, v2] = structViews;
        return {
          adapted:
            convertResult === null
              ? (a0, a1, a2) => {
                  fn(v0 !== null ? v0(a0) : a0, v1 !== null ? v1(a1) : a1, v2 !== null ? v2(a2) : a2);
                }
              : canDelegateObjectResult
                ? (a0, a1, a2) => fn(v0 !== null ? v0(a0) : a0, v1 !== null ? v1(a1) : a1, v2 !== null ? v2(a2) : a2)
                : (a0, a1, a2) => convertResult(fn(v0 !== null ? v0(a0) : a0, v1 !== null ? v1(a1) : a1, v2 !== null ? v2(a2) : a2)),
          objectResult: delegatedObjectResult,
          slabState,
        };
      }
      default:
        break;
    }
  }
  if (!hasScalars && !hasVariants && !hasStructs && hasPointers) {
    switch (argTypes.length) {
      case 1: {
        const T0 = pointerTypes[0];
        return {
          adapted:
            convertResult === null
              ? (a0) => {
                  fn(a0 !== null ? T0.fromAddress(a0) : null);
                }
              : canDelegateObjectResult
                ? (a0) => fn(a0 !== null ? T0.fromAddress(a0) : null)
                : (a0) => convertResult(fn(a0 !== null ? T0.fromAddress(a0) : null)),
          objectResult: delegatedObjectResult,
          slabState: undefined,
        };
      }
      case 2: {
        const [T0, T1] = pointerTypes;
        return {
          adapted:
            convertResult === null
              ? (a0, a1) => {
                  fn(T0 !== null && a0 !== null ? T0.fromAddress(a0) : a0, T1 !== null && a1 !== null ? T1.fromAddress(a1) : a1);
                }
              : canDelegateObjectResult
                ? (a0, a1) => fn(T0 !== null && a0 !== null ? T0.fromAddress(a0) : a0, T1 !== null && a1 !== null ? T1.fromAddress(a1) : a1)
                : (a0, a1) => convertResult(fn(T0 !== null && a0 !== null ? T0.fromAddress(a0) : a0, T1 !== null && a1 !== null ? T1.fromAddress(a1) : a1)),
          objectResult: delegatedObjectResult,
          slabState: undefined,
        };
      }
      case 3: {
        const [T0, T1, T2] = pointerTypes;
        return {
          adapted:
            convertResult === null
              ? (a0, a1, a2) => {
                  fn(T0 !== null && a0 !== null ? T0.fromAddress(a0) : a0, T1 !== null && a1 !== null ? T1.fromAddress(a1) : a1, T2 !== null && a2 !== null ? T2.fromAddress(a2) : a2);
                }
              : canDelegateObjectResult
                ? (a0, a1, a2) => fn(T0 !== null && a0 !== null ? T0.fromAddress(a0) : a0, T1 !== null && a1 !== null ? T1.fromAddress(a1) : a1, T2 !== null && a2 !== null ? T2.fromAddress(a2) : a2)
                : (a0, a1, a2) => convertResult(fn(T0 !== null && a0 !== null ? T0.fromAddress(a0) : a0, T1 !== null && a1 !== null ? T1.fromAddress(a1) : a1, T2 !== null && a2 !== null ? T2.fromAddress(a2) : a2)),
          objectResult: delegatedObjectResult,
          slabState: undefined,
        };
      }
      default:
        break;
    }
  }
  return {
    adapted: (...args) => {
      if (hasScalars) {
        for (let i = 0; i < scalarTypes.length; i++) {
          if (scalarTypes[i] !== null) args[i] = scalarView(scalarTypes[i], args[i]);
          else if (swappedTypes[i] !== null) args[i] = swapScalarValue(swappedTypes[i], args[i]);
        }
      }
      if (hasVariants) {
        for (let i = 0; i < variantArgs.length; i++) {
          if (variantArgs[i] && scalarTypes[i] === null) args[i] = args[i] !== 0;
        }
      }
      if (hasPointers) {
        for (let i = 0; i < pointerTypes.length; i++) {
          const T = pointerTypes[i];
          if (T !== null && args[i] !== null) {
            args[i] = T.fromAddress(args[i]);
          }
        }
      }
      if (hasStructs) {
        for (let i = 0; i < structViews.length; i++) {
          if (structViews[i] !== null) args[i] = structViews[i](args[i]);
        }
      }
      const res = reflectApply(fn, undefined, args);
      return convertResult === null ? undefined : canDelegateObjectResult ? res : convertResult(res);
    },
    objectResult: delegatedObjectResult,
    slabState,
  };
}

/**
 * Whether a callback restype is a ctypes type (CPython: "invalid result type
 * for callback function" otherwise). A plain JS callable is a valid restype
 * only for foreign functions, which call it with the C int result.
 */
function isCallbackResultType(type, allowAggregateResult, native) {
  if (type === null || type === undefined || typeof type === "number") return true;
  if (typeof type !== "function" && typeof type !== "object") return false;
  // CPython: POINTER(T), function pointer types, and arrays cannot be returned
  // from callbacks. Structs/unions (including native StructType descriptors)
  // are allowed on Node-specific callback() / threadSafeCallback() when
  // allowAggregateResult is true, and rejected on CFUNCTYPE / WINFUNCTYPE for
  // CPython parity.
  const isNativeArray = native !== undefined && type instanceof native.ArrayType;
  if (type._pointerTo !== undefined || type._isFuncPtr === true || type._isArrayType === true || isNativeArray) return false;
  const isNativeStruct = native !== undefined && type instanceof native.StructType;
  if (isStructType(type) || isNativeStruct) return allowAggregateResult;
  return type._isSimpleCData === true || typeof type !== "function";
}

// Installed once per Node environment. The native constructors also use it
// for Library.callback and direct Callback / ThreadSafeCallback instances.
export function wrapAggregateCallback(fn, size, mayHavePointers) {
  function finalizeAggregateReturn(value) {
    const view = ArrayBuffer.isView(value) || value instanceof ArrayBuffer ? value : value?._buffer;
    let bytes;
    if (ArrayBuffer.isView(view)) bytes = ensureBuffer(view);
    else if (view instanceof ArrayBuffer) bytes = BufferFrom(view);
    else throw new TypeError(`expected StructType buffer instead of ${resultTypeName(value)}`);
    if (bytes.byteLength < size) throw new TypeError(`Callback struct return value must provide at least ${size} bytes`);
    if (mirrorsActive) refresh(bytes, 0, size);
    return mayHavePointers ? retainCallbackResultBytes(bytes, size, value?.[structLayout]) : bytes;
  }
  return function (a0, a1, a2) {
    const len = arguments.length;
    const value = len === 0 ? fn() : len === 1 ? fn(a0) : len === 2 ? fn(a0, a1) : len === 3 ? fn(a0, a1, a2) : reflectApply(fn, undefined, arguments);
    return finalizeAggregateReturn(value);
  };
}

function structResultConverter(returnType, native) {
  if (native !== undefined && returnType instanceof native.StructType) return (value) => value;
  if (!isStructType(returnType)) return undefined;
  const declaredClass = typeof returnType === "function" ? returnType : undefined;
  const typeName = returnType.name || (returnType.isUnion ? "union" : "structure");
  const build = declaredClass !== undefined ? (values) => new declaredClass(values) : (values) => returnType.create(values);
  const isInstance = (value) => (declaredClass !== undefined ? value instanceof declaredClass || value[structClass] === declaredClass : value[structLayout] === returnType);
  return (value) => {
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      throw new TypeError(`expected ${typeName} instance instead of ${resultTypeName(value)}`);
    }
    if (isInstance(value)) return value;
    if (declaredClass === undefined && (ArrayBuffer.isView(value) || value instanceof ArrayBuffer)) return value;
    if (Object.getPrototypeOf(value) === Object.prototype && !("_buffer" in value) && !("_as_parameter_" in value)) {
      return build(value);
    }
    throw new TypeError(`expected ${typeName} instance instead of ${resultTypeName(value)}`);
  };
}

/**
 * View of a struct/union argument of a callback (slab offset or Buffer copy of
 * the C value): an instance of the class, or of the struct()/union() definition.
 *
 * @returns {Function|null} Converter, null for other argument types
 */
function structView(type, slabState) {
  if (typeof type === "function" && typeof type._buildStruct === "function") {
    if (slabState !== undefined && type[kHasDefaultConstructor]?.() === true) {
      const size = type.size;
      return (arg) => (typeof arg === "number" ? type[kFromCallbackSlab](slabState.current.ab, arg, size) : type[kFromCallbackBytes](arg));
    }
    return (bytes) => type[kFromCallbackBytes](bytes);
  }
  if (type !== null && typeof type === "object" && type._isStructType === true) {
    const factory = buildCallbackStructView(type);
    return slabState !== undefined ? factory.forSlab(slabState) : factory;
  }
  return null;
}

/**
 * Native CType of a simple restype (class or raw CType number).
 */
function simpleResultKind(returnType) {
  if (typeof returnType === "number") return returnType;
  if (typeof returnType === "function" && returnType._isSimpleCData === true) return returnType._type;
  return undefined;
}

function stringResult(returnType, native) {
  if (native === undefined) return undefined;
  const kind = simpleResultKind(returnType);
  const wide = kind === native.CType.WSTRING;
  if (!wide && kind !== native.CType.STRING) return undefined;
  // The native callback retains returned buffers for the environment lifetime.
  if (wide)
    return (value) => {
      const body = encodeWide(value, native.WCHAR_SIZE);
      const buf = Buffer.allocUnsafeSlow(body.length + native.WCHAR_SIZE);
      body.copy(buf);
      buf.fill(0, body.length);
      process.emitWarning("memory leak in callback function.", "RuntimeWarning");
      return buf;
    };
  const kept = new Map();
  return (value) => {
    let buf = kept.get(value);
    if (buf === undefined) {
      const byteLen = Buffer.byteLength(value, "utf8");
      buf = Buffer.allocUnsafeSlow(byteLen + 1);
      if (byteLen > 0) buf.write(value, 0, byteLen, "utf8");
      buf[byteLen] = 0;
      kept.set(value, buf);
    }
    return buf;
  };
}

// Bytes returned for a c_char_p result: CPython keeps them for the process
// lifetime (the setfunc 'keep' object) and warns of the leak.
const leakedResults = [];

/**
 * Converter of a ctypes instance returned by a callback with a simple restype:
 * as CPython's setfunc, the restype converts it as any other value, so only
 * c_bool takes it (its truth value) and the others raise their TypeError
 * ("'c_int32' object cannot be interpreted as an integer", "must be real
 * number, not c_int32"). Other restypes take its value.
 *
 * @returns {Function} Converter
 */
function instanceResult(returnType) {
  if (typeof returnType !== "function" || returnType._isSimpleCData !== true || typeof returnType._writer !== "function") return (value) => value.value;
  let scratch;
  return (value) => {
    scratch ??= Buffer.alloc(Math.max(returnType._size, 1));
    returnType._writer(scratch, 0, value);
    return returnType._reader(scratch, 0);
  };
}

/**
 * Converter of a c_char callback result: an integer in range(256), BigInt
 * included (Python int), as c_char's setfunc; ctypes instances as
 * {@link instanceResult}. Other values go to the native conversion.
 *
 * @returns {Function|undefined} Converter, undefined for other result types
 */
function charResult(returnType, native, toInstanceResult) {
  if (native === undefined || simpleResultKind(returnType) !== native.CType.CHAR) return undefined;
  return (value) => {
    if (typeof value === "bigint") {
      if (value < 0n || value > 0xffn) throw new TypeError("integer not in range(256)");
      return Number(value);
    }
    if (value === null || (typeof value !== "object" && typeof value !== "function")) return value;
    return value._isSimpleCDataInstance === true ? toInstanceResult(value) : coerceObject(value);
  };
}

/**
 * Converter of a c_wchar callback result: as c_wchar's setfunc, a number is a
 * TypeError (the native conversion would take it as a code point); ctypes
 * instances as {@link instanceResult}. Other values go to the native conversion.
 *
 * @returns {Function|undefined} Converter, undefined for other result types
 */
function wcharResult(returnType, native, toInstanceResult) {
  if (native === undefined || simpleResultKind(returnType) !== native.CType.WCHAR) return undefined;
  return (value) => {
    if (typeof value === "number") throw new TypeError(`a unicode character expected, not instance of ${Number.isInteger(value) ? "int" : "float"}`);
    if (value === null || (typeof value !== "object" && typeof value !== "function")) return value;
    return value._isSimpleCDataInstance === true ? toInstanceResult(value) : coerceObject(value);
  };
}

/**
 * Converter of a c_char_p / c_wchar_p / c_void_p callback result, as
 * CPython's setfunc: NULL (null/undefined), an integer address or a boolean;
 * for c_char_p a JS string (UTF-8, kept per value) or a Buffer (bytes, kept
 * for the process lifetime with a RuntimeWarning); for c_wchar_p a JS string.
 * Any other object, ctypes instances included, is a TypeError, so C never
 * receives memory that the garbage collector can free.
 *
 * @returns {Function|undefined} Converter, undefined for other result types
 */
function pointerResult(returnType, native) {
  if (native === undefined) return undefined;
  // A raw CType number (CType.STRING / WSTRING / POINTER) has the same rules:
  // the generic conversion would pass the address of a JS view unretained.
  const kind = simpleResultKind(returnType);
  const C = native.CType;
  if (kind !== C.STRING && kind !== C.WSTRING && kind !== C.POINTER) return undefined;
  const toString = stringResult(returnType, native);
  const reject = (value) => {
    if (kind === C.POINTER) throw new TypeError("cannot be converted to pointer");
    const expected = kind === C.STRING ? "bytes or integer address" : "unicode string or integer address";
    throw new TypeError(`${expected} expected instead of ${resultTypeName(value)} instance`);
  };
  return (value) => {
    if (value === null || value === undefined) return null;
    // CPython: a bool is an int (True is the address 1).
    if (typeof value === "boolean") return value ? 1n : null;
    if (typeof value === "bigint") return value;
    if (typeof value === "number") return Number.isInteger(value) ? value : reject(value);
    if (typeof value === "string") return toString !== undefined ? toString(value) : reject(value);
    // Python bytes: a plain Buffer, not C data (array, structure, byref()).
    if (kind === C.STRING && Buffer.isBuffer(value) && value._charKind === undefined && value._buffer === undefined && value._structDef === undefined && !byrefOwners.has(value)) {
      const bytes = Buffer.alloc(value.length + 1);
      value.copy(bytes);
      leakedResults.push(bytes);
      process.emitWarning("memory leak in callback function.", "RuntimeWarning");
      return bytes;
    }
    return reject(value);
  };
}
