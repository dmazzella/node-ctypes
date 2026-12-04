/**
 * @file conversions.js
 * @module core/conversions
 * @description Convert outgoing JS arguments according to their declared ctypes types.
 */

import { isMirror, mirrorAddress, mirrorsActive, refresh } from "../memory/mirror.js";
import { ArgumentError } from "../platform/errors.js";
import { encodeWide } from "../memory/buffer.js";
import { isUnusableMemory } from "../memory/detached.js";
import { isFromParamAdapter, requireDescriptor } from "./types.js";
import { byrefOwners, callbackInstances, callbackPointer, exactPointerTypes, functionPrototypeOf, isFunctionPointer, kDefaultFromParam, parameterTypeName, resolveParameter } from "./parameters.js";
import { snapshotArgumentBytes } from "../memory/ownership.js";
import { POINTER_SIZE } from "../platform/constants.js";
import { buildNativeAggregate } from "./native-aggregate.js";
import { structArgumentFactories, structClass } from "../structures/protocol.js";
import {
  booleanValue,
  charPointerType,
  isCDataSubtype as compatibleType,
  isScalarSubclass,
  sameCDataType,
  scalarArgumentKind,
  scalarArgumentSnapshot,
  scalarArgumentValue,
  scalarInstanceInfo,
  typedExtraCode,
  typedExtraFromBuffer,
  typedExtraValue,
} from "../types/scalar-protocol.js";

// Python ctypes CTYPES_MAX_ARGCOUNT: the most arguments a prototype declares
// or a call passes (ArgumentError beyond).
export const CTYPES_MAX_ARGCOUNT = 1024;
const maxFunctionPointerAdapterDepth = 1000;

/** CPython converters_from_argtypes: at most CTYPES_MAX_ARGCOUNT argtypes. */
export function checkArgtypeCount(count) {
  if (count > CTYPES_MAX_ARGCOUNT) throw new ArgumentError(`_argtypes_ has too many arguments (${count}), maximum is ${CTYPES_MAX_ARGCOUNT}`);
}

function retainArgument(owners, value) {
  if (owners !== undefined && value !== null && (typeof value === "object" || typeof value === "function")) owners.push(value);
}

export function needsArgumentOwners(value) {
  if (value === null || (typeof value !== "object" && typeof value !== "function")) return false;
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
    return "_buffer" in value || "_as_parameter_" in value || (mirrorsActive && mirrorAddress(value) !== undefined);
  }
  return true;
}

// Returned by a conversion step without owners (a converter's `direct`, the
// plain-structure steps of invocation.js) for an argument that needs the
// owners path.
export const kNeedsArgumentOwners = Symbol("needsArgumentOwners");

/**
 * Base conversion of an object argument:
 * - struct/union/array instance or Buffer view → its Buffer (by reference)
 * - pointer created from an address → the address
 * - object with `_as_parameter_` (callbacks, adapters) → that value
 * - copy of native memory (no external buffers, memory/mirror.js) → the
 *   original address
 * - anything else unchanged
 */
export function coerceObject(a, owners) {
  return objectMemory(resolveParameter(a, owners), owners);
}

function objectMemory(a, owners) {
  if (a === null || typeof a !== "object") return a;
  retainArgument(owners, a);
  const b = a._buffer;
  if (b !== undefined) {
    retainArgument(owners, b);
    // Pointer created from a raw address (fromAddress): without a backing Buffer
    // pass its numeric address, otherwise C would receive NULL.
    if (b === null && a._pointerType !== undefined) return a.address;
    if (mirrorsActive) return mirrorAddress(b) ?? b;
    return b;
  }
  const parameter = a._as_parameter_;
  if (parameter !== undefined) {
    retainArgument(owners, parameter);
    return parameter;
  }
  if (mirrorsActive) return mirrorAddress(a) ?? a;
  return a;
}

// By-value arguments need the view, not the native address of its mirror.
function coerceStructValue(a, owners) {
  if (a !== null && typeof a === "object") {
    retainArgument(owners, a);
    const b = a._buffer ?? a;
    if (ArrayBuffer.isView(b)) {
      retainArgument(owners, b);
      return b;
    }
  }
  return coerceObject(a, owners);
}

const isStructType = (t) => t !== null && (typeof t === "function" || typeof t === "object") && (typeof t._buildStruct === "function" || t._isStructType === true);

/**
 * The bytes of a structure or union passed by value, as CPython's
 * StructUnionType_paramfunc: above sizeof(void*) a copy taken now, before
 * later conversions (from_param, `_as_parameter_` getters) can change the
 * instance; smaller ones are copied by the addon when it marshals them.
 */
function structBytes(bytes, def, owners, pointerSize) {
  const size = def.size;
  if (!ArrayBuffer.isView(bytes) || bytes.byteLength < size) return bytes; // Validated by the addon.
  if (size > pointerSize) {
    const copy = snapshotArgumentBytes(bytes, def);
    retainArgument(owners, copy);
    return copy;
  }
  if (mirrorsActive && isMirror(bytes)) {
    // Another alias can write native memory during a later from_param.
    // Read it when the addon marshals the argument, not during JS conversion.
    return {
      get _buffer() {
        refresh(bytes, 0, size);
        return bytes;
      },
    };
  }
  return bytes;
}

/**
 * Converter for a struct/union passed by value. A plain object (fields by
 * name, a node-ctypes extension) uses the type's field writers. Simple
 * functional structs omit the transient Proxy; other types still construct
 * an instance so custom constructors and complex layouts keep their behavior.
 * An array is rejected, as a Python tuple.
 */
function structArgument(T, index, native) {
  const pointerSize = native.POINTER_SIZE;
  const declaredClass = typeof T === "function" ? T : undefined;
  const typeName = T.name || (T.isUnion ? "union" : "structure");
  // CPython: "expected Point instance instead of bytes" for any value that
  // is not an instance of the type (raw memory, arrays, other C data, numbers).
  const reject = (value) => {
    throw new ArgumentError(`argument ${index + 1}: TypeError: expected ${typeName} instance instead of ${parameterTypeName(value)}`);
  };
  const ownDef = () => T._structDef ?? T;
  const isInstance = (value) => (declaredClass !== undefined ? value instanceof declaredClass || value[structClass] === declaredClass : value._structDef === ownDef());
  // An error of a field writer building a plain object: ArgumentError "argument N: <name>: <message>".
  const wrapBuildError = (error) => (error instanceof ArgumentError ? error : new ArgumentError(`argument ${index + 1}: ${error?.name ?? "Error"}: ${error?.message ?? String(error)}`, { cause: error }));
  const building = (fn) => (values, owners) => {
    try {
      return fn(values, owners);
    } catch (error) {
      throw wrapBuildError(error);
    }
  };
  const factory = typeof T === "function" ? undefined : structArgumentFactories.get(T);
  const instance = typeof T === "function" ? (values) => new T(values) : (values) => T.create(values);
  const memory = mirrorsActive ? coerceStructValue : coerceObject;
  const coerce = (value, owners) => structBytes(memory(value, owners), T._structDef ?? T, owners, pointerSize);
  const build = building(factory === undefined ? (values, owners) => coerce(instance(values), owners) : (values, owners) => factory(values, coerce, owners));
  const convert = (a, owners, adapted = false) => {
    // An instance of the declared class, the common case: passed as it is
    // (resolveParameter accepts it before any `_as_parameter_`), so only its
    // memory is read, without the generic probes below.
    if (!adapted && declaredClass !== undefined && a !== null && typeof a === "object" && a[structClass] === declaredClass && a._buffer !== undefined) {
      retainArgument(owners, a);
      return structBytes(memory === coerceObject ? objectMemory(a, owners) : memory(a, owners), T._structDef ?? T, owners, pointerSize);
    }
    // A plain object of field values, the common case, skips the generic
    // parameter probes: only `_as_parameter_` and `_buffer` change its meaning.
    // Their presence is tested without reading them, so an adapter getter runs
    // once, in resolveArgument, with its errors normalized there.
    if (a !== null && typeof a === "object" && Object.getPrototypeOf(a) === Object.prototype && !("_as_parameter_" in a) && !("_buffer" in a)) {
      retainArgument(owners, a);
      return build(a, owners);
    }
    a = resolveArgument(a, owners, index, adapted ? undefined : declaredClass);
    retainArgument(owners, a);
    if (Array.isArray(a)) {
      // Python rejects a tuple too.
      throw new ArgumentError(`argument ${index + 1}: TypeError: expected ${T.name || "structure"} instance instead of list`);
    }
    // A from_param result is marshalled as it is (the addon validates it). A
    // struct()/union() definition (no CPython counterpart) keeps taking raw
    // bytes, as the Node extension it is, and an instance of one is accepted
    // by a class parameter (its bytes are copied). Raw memory, other C data
    // and functions are rejected for a class, as CPython does.
    if (!adapted && declaredClass !== undefined) {
      if (a === null || typeof a !== "object") reject(a);
      if (
        !isInstance(a) &&
        (ArrayBuffer.isView(a) || a instanceof ArrayBuffer || a._arrayType !== undefined || a._pointerType !== undefined || a._isSimpleCDataInstance === true || (a._structDef !== undefined && !Buffer.isBuffer(a)) || byrefOwners.has(a))
      )
        reject(a);
    }
    if (a !== null && typeof a === "object" && a._buffer === undefined && a._as_parameter_ === undefined && !ArrayBuffer.isView(a) && !(a instanceof ArrayBuffer)) {
      return build(a, owners);
    }
    return coerce(a, owners);
  };
  // A plain object of field values becomes a fresh Buffer passed directly to
  // the call, so nothing else needs to stay reachable.
  convert.needsOwners = (a) => needsArgumentOwners(a) && !(Object.getPrototypeOf(a) === Object.prototype && !("_buffer" in a) && !("_as_parameter_" in a));
  if (factory?.resolvePlain !== undefined) {
    Object.defineProperty(convert, "resolvePlain", {
      value: (a) => {
        let out;
        try {
          out = factory.resolvePlain(a, coerce);
        } catch (error) {
          throw wrapBuildError(error);
        }
        if (typeof out !== "function") return out;
        return (owners) => {
          retainArgument(owners, a);
          try {
            return out(owners);
          } catch (error) {
            throw wrapBuildError(error);
          }
        };
      },
    });
  }
  if (factory?.makeSyncResolver !== undefined) {
    Object.defineProperty(convert, "makeSyncPlainResolver", {
      value: () => {
        const resolve = factory.makeSyncResolver(coerce);
        return (a) => {
          let out;
          try {
            out = resolve(a);
          } catch (error) {
            throw wrapBuildError(error);
          }
          if (typeof out !== "function") return out;
          return (owners) => {
            retainArgument(owners, a);
            try {
              return out(owners);
            } catch (error) {
              throw wrapBuildError(error);
            }
          };
        };
      },
    });
  }
  // A user from_param has already accepted the argument; marshal its result.
  if (declaredClass !== undefined) Object.defineProperty(convert, "marshalAdapted", { value: (a, owners) => convert(a, owners, true) });
  return convert;
}

/**
 * Conversion of an argument beyond `argtypes` (variadic, or without
 * argtypes): a numeric SimpleCData instance keeps its type and snapshots its
 * value before the next conversion (`printf("%f", c_double(2.0))`); a
 * structure or union instance is passed by value, as CPython does (its bytes,
 * see {@link structBytes}, with its native layout in `variadicStructType`).
 * Arrays, pointers and byref() stay addresses.
 */
export function coerceVariadic(a, owners, index = 0) {
  if (a === null || (typeof a !== "object" && typeof a !== "function")) return a;
  // A plain memory view (Buffer, typed array, char array) is its own memory:
  // the probes below (scalar instance, function pointer, adapter, aggregate)
  // all miss for it, so only the result of objectMemory remains.
  if (ArrayBuffer.isView(a) && !("_buffer" in a) && !("_as_parameter_" in a)) {
    retainArgument(owners, a);
    const address = mirrorsActive ? mirrorAddress(a) : undefined;
    return address !== undefined ? address : nonEmptyView(a, owners);
  }
  const info = scalarInstanceInfo(a);
  if (info !== undefined) {
    retainArgument(owners, a);
    return scalarArgumentSnapshot(a, info);
  }
  const functionPointer = isFunctionPointer(a);
  const mark = owners === undefined ? -1 : owners.length;
  a = resolveParameter(a, owners);
  // A function pointer's code address is a pointer, not a Python int, also
  // when an `_as_parameter_` chain reaches it: resolveParameter retains every
  // object of the chain, the last one being the object that gave the address.
  if (typeof a === "bigint" || typeof a === "number") {
    if (functionPointer || (owners !== undefined && owners.length > mark && isFunctionPointer(owners[owners.length - 1]))) return pointerExtra(a);
    return a;
  }
  retainArgument(owners, a);
  if (a !== null && typeof a === "object") {
    if (a._isSimpleCDataInstance === true) return scalarArgumentSnapshot(a);
    if (!ArrayBuffer.isView(a)) {
      const def = structInstanceDef(a);
      if (def !== undefined) return structExtra(a, def, owners, index);
    }
  }
  const memory = coerceObject(a, owners);
  return memory !== null && typeof memory === "object" && ArrayBuffer.isView(memory) ? nonEmptyView(memory, owners) : memory;
}

// The native layout of the structure the last coerceVariadic call passed by
// value: convertArguments takes it right after that call, before any other
// conversion can run user code.
let variadicStructType;

// An address passed as a void* extra argument (the native call reads
// `constructor._type` and `value`, as for a SimpleCData instance).
let PointerExtra;
function pointerExtra(address) {
  if (PointerExtra === undefined) {
    PointerExtra = function PointerArgument() {};
    Object.defineProperties(PointerExtra, { _isSimpleCData: { value: true }, _type: { value: nativeBinding.CType.POINTER } });
  }
  return { constructor: PointerExtra, value: address };
}

// The layout of a Structure/Union (or struct()/union()) instance, not of an
// array or a pointer.
function structInstanceDef(a) {
  if (a._arrayType !== undefined || a._pointerType !== undefined) return undefined;
  const def = a._structDef;
  return def !== null && typeof def === "object" && Array.isArray(def.fields) ? def : undefined;
}

function structExtra(a, def, owners, index) {
  let type;
  try {
    type = buildNativeAggregate(def, nativeBinding);
  } catch (error) {
    throw new ArgumentError(`argument ${index + 1}: ${error?.name ?? "Error"}: ${error?.message ?? String(error)}`, { cause: error });
  }
  const bytes = a._buffer;
  retainArgument(owners, bytes);
  const value = structBytes(bytes, def, owners, POINTER_SIZE);
  variadicStructType = type;
  return value;
}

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

// The from_param result marshaller of a pointer-like parameter (POINTER(T),
// array, c_void_p, function pointer), built only for a user from_param; undefined for others.
function adaptedPointerConverter(t, index, native) {
  if (t._isArrayType === true || t._isFuncPtr === true) return adaptedPointerArgument(index, native, false);
  const base = t._pointerTo;
  if (base !== undefined) return adaptedPointerArgument(index, native, base?._charKind === "char");
  if ((typeof t === "function" ? t._type : t) === native.CType.POINTER) return adaptedPointerArgument(index, native, false);
  // Not a ctypes type: a pointer-sized parameter (see _toNativeArgtypes).
  if (isFromParamAdapter(t, native)) return adaptedPointerArgument(index, native, false);
  return undefined;
}

function readPointerBits(size, buffer) {
  return size === 8 ? buffer.readBigUInt64LE(0) : BigInt(buffer.readUInt32LE(0));
}

function pointerValue(value, native) {
  const buffer = value._buffer;
  if (mirrorsActive) refresh(buffer);
  return readPointerBits(native.POINTER_SIZE, buffer);
}

// Python name of the value of a rejected argument, in the messages of the
// native conversion ("'str' object cannot be interpreted as an integer").
function pythonNamedError(error, source) {
  if (!(error instanceof Error) || typeof error.message !== "string") return error;
  const name = parameterTypeName(source);
  const message = error.message
    .replace(/'[^']*' object cannot be interpreted as /, `'${name}' object cannot be interpreted as `)
    .replace(/, not instance of [^,]*$/, `, not instance of ${name}`)
    .replace(/, not (?!a string of length )(?!instance of )\S+( of length \d+)?$/, `, not ${name}$1`);
  if (message !== error.message) error.message = message;
  return error;
}

/**
 * c_void_p argument (CPython c_void_p.from_param): an integer address, null,
 * a pointer-valued instance (c_void_p, c_char_p, c_wchar_p), memory (pointer,
 * array, byref(), Buffer or typed array, function pointer), or a string,
 * passed as a NUL-terminated wchar_t string as CPython does. Other ctypes
 * instances (c_int, a structure) are values, not addresses: ArgumentError.
 */
function voidPointerArgument(index, native, T) {
  const fail = (value) => {
    throw new ArgumentError(`argument ${index + 1}: TypeError: '${parameterTypeName(value)}' object cannot be interpreted as ctypes.c_void_p`);
  };
  // CPython c_void_p_from_param: a c_void_p instance only if it is an instance of the declared (sub)class.
  const subclass = isScalarSubclass(T) ? T : undefined;
  const convert = (value, owners) => {
    value = resolveArgument(value, owners, index);
    if (typeof value === "number" && !Number.isInteger(value)) fail(value);
    if (typeof value === "string") {
      const buffer = Buffer.concat([encodeWide(value, native.WCHAR_SIZE), Buffer.alloc(native.WCHAR_SIZE)]);
      retainArgument(owners, buffer);
      return buffer;
    }
    if (value !== null && typeof value === "object") {
      if (value._isSimpleCDataInstance === true) {
        if (value.constructor._isPointerValued !== true) fail(value);
        if (subclass !== undefined && value.constructor._type === native.CType.POINTER && !(value instanceof subclass)) fail(value);
        retainArgument(owners, value);
        return pointerValue(value, native);
      }
      if (value._structDef !== undefined && value._arrayType === undefined && value._pointerType === undefined) fail(value);
    }
    const memory = objectMemory(value, owners);
    if (memory !== null && typeof memory === "object" && ArrayBuffer.isView(memory)) return nonEmptyView(memory, owners);
    // Not memory nor an address (a dict, a list, a JS function).
    if (memory !== null && (typeof memory === "object" || typeof memory === "function") && !ArrayBuffer.isView(memory) && !(memory instanceof ArrayBuffer)) fail(value);
    return memory;
  };
  if (!mirrorsActive) Object.defineProperty(convert, "passesPlainView", { value: true });
  return convert;
}

/**
 * Marshalling of a user `from_param` result for a pointer, array or c_void_p
 * parameter, as CPython's ConvParam: the result is not checked against the
 * declared type. An integer is an address, null NULL, a string a wchar_t
 * string (a char one for a POINTER(c_char) parameter, as its own converter),
 * a pointer-valued instance its value, an integer instance its value, memory
 * (pointer, array, byref(), Buffer, structure, function pointer) its address.
 * Anything else: "Don't know how to convert parameter N".
 */
function adaptedPointerArgument(index, native, narrow) {
  const C = native.CType;
  const fail = () => {
    throw new ArgumentError(`argument ${index + 1}: TypeError: Don't know how to convert parameter ${index + 1}`);
  };
  const integral = (value) => typeof value === "bigint" || (typeof value === "number" && Number.isInteger(value));
  // An integer address must fit the pointer, signed or unsigned (CPython: OverflowError).
  const bits = BigInt(8 * native.POINTER_SIZE);
  const min = -(2n ** (bits - 1n));
  const max = 2n ** bits - 1n;
  const address = (value) => {
    const big = BigInt(value);
    if (big < min || big > max) throw new ArgumentError(`argument ${index + 1}: OverflowError: int too long to convert`);
    return value;
  };
  return (value, owners) => {
    value = resolveArgument(value, owners, index);
    if (value === null || value === undefined) return null;
    switch (typeof value) {
      case "bigint":
        return address(value);
      case "boolean":
        return value ? 1 : 0;
      case "number":
        if (!Number.isInteger(value)) fail();
        return address(value);
      case "string": {
        if (narrow) return utf8Terminated(value, owners);
        const buffer = Buffer.concat([encodeWide(value, native.WCHAR_SIZE), Buffer.alloc(native.WCHAR_SIZE)]);
        retainArgument(owners, buffer);
        return buffer;
      }
    }
    if (value._isSimpleCDataInstance === true) {
      retainArgument(owners, value);
      if (value.constructor._isPointerValued === true) return pointerValue(value, native);
      // CPython passes the C value of a simple instance; only integers are addresses here.
      const kind = scalarArgumentKind(value) ?? value.constructor._type;
      if (kind === C.FLOAT || kind === C.DOUBLE || kind === C.LONGDOUBLE || kind === C.CHAR || kind === C.WCHAR) fail();
      const scalar = scalarArgumentValue(value);
      if (typeof scalar === "boolean") return scalar ? 1 : 0;
      if (!integral(scalar)) fail();
      return scalar;
    }
    const memory = objectMemory(value, owners);
    if (memory === null || integral(memory) || ArrayBuffer.isView(memory) || memory instanceof ArrayBuffer) return memory;
    fail();
  };
}

// The bytes of `view` followed by a NUL of `unit` bytes (a wide NUL starts on
// a character boundary), kept alive for the call.
function terminatedCopy(view, owners, unit = 1) {
  const length = unit === 1 ? view.byteLength : Math.ceil(view.byteLength / unit) * unit;
  const copy = Buffer.allocUnsafe(length + unit);
  copy.set(view);
  copy.fill(0, view.byteLength);
  retainArgument(owners, copy);
  return copy;
}

// Whether a byte view already ends with a NUL character of `unit` bytes.
function endsWithNul(view, unit) {
  const length = view.byteLength;
  if (length < unit || length % unit !== 0) return false;
  for (let i = length - unit; i < length; i++) if (view[i] !== 0) return false;
  return true;
}

// A c_char_p argument: a byte view (not a structure's memory) without a final
// NUL, b"" included, whose bytes JS can read (not detached or out of bounds,
// which the addon rejects, not a mirror).
function unterminatedBytes(value) {
  return value instanceof Uint8Array && value._structDef === undefined && (value.byteLength === 0 ? !isUnusableMemory(value) : value[value.byteLength - 1] !== 0) && !(mirrorsActive && isMirror(value));
}

// A JS string for a char pointer, as c_char_p.from_param takes it: NUL-terminated UTF-8.
function utf8Terminated(value, owners) {
  const length = Buffer.byteLength(value);
  const buffer = Buffer.allocUnsafe(length + 1);
  buffer.write(value);
  buffer[length] = 0;
  retainArgument(owners, buffer);
  return buffer;
}

// An empty view has no memory and would be passed as NULL: CPython passes a
// valid pointer for b"" (to its NUL terminator). A detached or out-of-bounds
// view is passed on for the addon to reject; an empty view inside memory
// (byref(a, sizeof(a))) keeps its address.
function nonEmptyView(view, owners) {
  if (view.byteLength !== 0 || isUnusableMemory(view) || (mirrorsActive && isMirror(view))) return view;
  if (view.buffer.byteLength !== 0) return view;
  const memory = Buffer.alloc(1);
  retainArgument(owners, memory);
  return memory;
}

/**
 * Converter for a CFUNCTYPE / WINFUNCTYPE parameter (CPython
 * CDataType_from_param): an instance of that prototype, or an object whose
 * `_as_parameter_` is one; a callback() wrapper (a Node extension, a C
 * function pointer too). Anything else, NULL and integer addresses included,
 * is not a function pointer: "expected CFunctionType instance instead of X".
 */
function functionPointerArgument(T, index) {
  const fail = (value) => {
    throw new ArgumentError(`argument ${index + 1}: TypeError: expected CFunctionType instance instead of ${parameterTypeName(value)}`);
  };
  return (value, owners) => {
    // An instance of this prototype over a JS callback, the common argument:
    // its constant pointer, found with a single lookup.
    const instance = callbackInstances.get(value);
    if (instance !== undefined && instance.prototype === T) {
      retainArgument(owners, value);
      return instance.pointer;
    }
    let current = value;
    for (let depth = 0; ; depth++) {
      if (current === null || (typeof current !== "object" && typeof current !== "function")) fail(current);
      const prototype = functionPrototypeOf(current);
      if (prototype === T || (prototype === undefined && current[callbackPointer] !== undefined)) return coerceObject(current, owners);
      if (prototype !== undefined || isFunctionPointer(current)) fail(current);
      if (depth === maxFunctionPointerAdapterDepth) throw new ArgumentError(`argument ${index + 1}: maximum recursion depth exceeded while adapting a function pointer`);
      const parameter = current._as_parameter_;
      if (parameter === undefined) fail(current);
      retainArgument(owners, current);
      current = parameter;
    }
  };
}

function stringArgument(T, kind, index, native) {
  const wide = kind === native.CType.WSTRING;
  const charKind = wide ? "wchar" : "char";
  const typeName = wide ? "c_wchar_p" : "c_char_p";
  const fail = (value) => {
    throw new ArgumentError(`argument ${index + 1}: TypeError: '${parameterTypeName(value)}' object cannot be interpreted as ctypes.${typeName}`);
  };
  // The rarer kinds of argument are converted out of line: the converter
  // stays small enough for TurboFan to inline it into the call wrapper.
  // CPython takes byref() of a c_char / c_wchar instance only (a CArgObject).
  const referenceMemory = (value, reference, owners) => {
    const owner = reference.owner;
    if (owner?._isSimpleCDataInstance !== true || owner.constructor._charKind !== charKind) fail(value);
    return objectMemory(value, owners);
  };
  const instancePointer = (value) => {
    if (typeof T === "function" ? !(value instanceof T) : value.constructor._type !== kind) fail(value);
    return pointerValue(value, native);
  };
  // A char pointer, array or create_string_buffer() result of `valueKind` characters.
  const charMemory = (value, valueKind, owners) => {
    if (valueKind !== charKind) fail(value);
    return objectMemory(value, owners);
  };
  // Python bytes are not a wide string: a plain Buffer is rejected for
  // c_wchar_p; other views are raw memory (a Node extension).
  const wideMemory = (value, owners) => {
    if (Buffer.isBuffer(value) || !(ArrayBuffer.isView(value) || value instanceof ArrayBuffer)) fail(value);
    return objectMemory(value, owners);
  };
  const convert = (argument, owners) => {
    const value = resolveArgument(argument, owners, index);
    if (value === null || value === undefined || typeof value === "string") return value;
    // A function pointer is not a char pointer: CPython names it, not its address.
    if (typeof value !== "object" && value !== argument && isFunctionPointer(argument)) fail(argument);
    retainArgument(owners, value);
    const reference = byrefOwners.get(value);
    if (reference !== undefined) return referenceMemory(value, reference, owners);
    if (value._isSimpleCDataInstance === true) return instancePointer(value);
    const element = value._pointerType?._pointerTo ?? value._arrayType?.elementType;
    if (element !== undefined) return charMemory(value, element._charKind, owners);
    const bufCharKind = value._charKind;
    if (bufCharKind !== undefined) return charMemory(value, bufCharKind, owners);
    if (wide) return wideMemory(value, owners);
    // Python bytes are NUL-terminated and b"" is not NULL: a byte view
    // without a final NUL goes as a terminated copy.
    if (unterminatedBytes(value)) return terminatedCopy(value, owners);
    if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return objectMemory(value, owners);
    fail(value);
  };
  // A custom from_param result is already adapted and may be a c_void_p.
  // Python bytes returned by it are NUL-terminated: a plain byte view without
  // a final NUL (a wide one for c_wchar_p) goes as a terminated copy.
  const unit = wide ? native.WCHAR_SIZE : 1;
  Object.defineProperty(convert, "marshalAdapted", {
    value: (value, owners) => {
      value = resolveArgument(value, owners, index);
      if (value?._isSimpleCDataInstance === true) {
        retainArgument(owners, value);
        return value.constructor._isPointerValued === true ? pointerValue(value, native) : value.value;
      }
      if (
        value instanceof Uint8Array &&
        value._buffer === undefined &&
        value._charKind === undefined &&
        value._arrayType === undefined &&
        value._structDef === undefined &&
        (value.byteLength !== 0 || !isUnusableMemory(value)) &&
        !(mirrorsActive && isMirror(value)) &&
        !endsWithNul(value, unit)
      ) {
        retainArgument(owners, value);
        return terminatedCopy(value, owners, unit);
      }
      return objectMemory(value, owners);
    },
  });
  // c_char_p: strings, null and undefined are returned unchanged (the native
  // entry function converts them itself, see Library._createFunction).
  if (!wide) Object.defineProperty(convert, "passesStrings", { value: true });
  return convert;
}

// The largest BigInt magnitude a float or double argument accepts here: the
// native conversion raises RangeError from 2 ** 1024.
const maxFloatBigInt = 2n ** 1023n;

/**
 * Conversion of a scalar argument as the native call does it, before the next
 * argument is converted (CPython: from_param, then the C conversion, argument
 * by argument). Values the call accepts as they are pass unchanged: integral
 * numbers, booleans and BigInts for the integer kinds (any integral Number is
 * reduced to the type's bits), numbers, booleans and BigInts up to 2 ** 1023
 * for float and double, a character below 256 or an integer in range(256) for
 * c_char, one UTF-16 unit (not a surrogate) for c_wchar, anything for bool.
 * Other values go to the native conversion itself (`checkArgument`): its
 * rules and ArgumentError messages are those of the call, and it returns the
 * converted C value, so code running afterwards (a later adapter changing a
 * Buffer passed to c_char) cannot change it; memory passed by address stays
 * the original value.
 *
 * @returns {Function|undefined} `(value) => value`, undefined for other kinds
 */
function scalarCheck(kind, index, native) {
  const C = native.CType;
  let plain;
  switch (kind) {
    case C.BOOL:
      // ToBoolean, which runs no JavaScript and cannot change later.
      return (value) => value;
    case C.FLOAT:
    case C.DOUBLE:
    case C.LONGDOUBLE:
      plain = (value) => typeof value === "number" || typeof value === "boolean" || (typeof value === "bigint" && value >= -maxFloatBigInt && value <= maxFloatBigInt);
      break;
    case C.INT8:
    case C.UINT8:
    case C.INT16:
    case C.UINT16:
    case C.INT32:
    case C.UINT32:
    case C.INT64:
    case C.UINT64:
    case C.LONG:
    case C.ULONG:
    case C.SIZE_T:
    case C.SSIZE_T:
      plain = (value) => (typeof value === "number" && Number.isInteger(value)) || typeof value === "boolean" || typeof value === "bigint";
      break;
    case C.CHAR:
      plain = (value) => (typeof value === "string" && value.length === 1 && value.charCodeAt(0) < 256) || (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 255) || typeof value === "boolean";
      break;
    case C.WCHAR:
      plain = (value) => {
        if (typeof value !== "string" || value.length !== 1) return false;
        const unit = value.charCodeAt(0);
        return unit < 0xd800 || unit > 0xdfff;
      };
      break;
    default:
      return undefined;
  }
  const convert = (value, source) => {
    // c_char takes a Python int: a BigInt as the Number of the same value.
    if (kind === C.CHAR && typeof value === "bigint") value = Number(value);
    // Python c_wchar takes a 1-character str only (the native conversion also takes a code point).
    if (kind === C.WCHAR && typeof value === "number") throw new ArgumentError(`argument ${index + 1}: TypeError: a unicode character expected, not instance of ${Number.isInteger(value) ? "int" : "float"}`);
    try {
      return native.checkArgument(index, kind, value);
    } catch (error) {
      throw pythonNamedError(error, source);
    }
  };
  // `source`: the argument as given (`value` may be the memory of a C data instance).
  return (value, source = value) => (plain(value) ? value : convert(value, source));
}

function scalarArgument(T, kind, index, native) {
  const boolean = T._isBoolean === true;
  // As CPython (from_param, then the C conversion, argument by argument), a
  // value the call would reject fails here, before the converters of the later
  // arguments can run user code (adapters, getters).
  const checked = scalarCheck(kind, index, native) ?? ((value) => value);
  // CPython 3.14: C data of another type is rejected by the declared type's
  // from_param (its message: "'c_short' object cannot be interpreted as an
  // integer", "must be real number, not c_int"); only on this error path.
  const reject = (value) => {
    try {
      T.from_param(value);
    } catch (error) {
      throw new ArgumentError(`argument ${index + 1}: ${error?.name ?? "Error"}: ${error?.message ?? String(error)}`, { cause: error });
    }
    throw new ArgumentError(`argument ${index + 1}: TypeError: incompatible types, ${parameterTypeName(value)} instance instead of ${T.name} instance`);
  };
  const stored = (value, info, owners, adapted) => {
    retainArgument(owners, value);
    if (!boolean && !compatibleType(info.type, T) && !(value instanceof T) && !(adapted && info.kind === kind)) {
      if (!adapted) reject(value);
      throw new ArgumentError(`argument ${index + 1}: TypeError: incompatible types, ${info.type.name} instance instead of ${T.name} instance`);
    }
    return boolean ? booleanValue(value) : scalarArgumentValue(value, info);
  };
  // Objects are converted out of line: the converter of a primitive (the
  // common case) stays small enough for TurboFan to inline it into the call.
  const make = (adapted) => {
    const objectArgument = (value, owners) => {
      const info = scalarInstanceInfo(value);
      if (info !== undefined) return stored(value, info, owners, adapted);
      // c_bool takes the truth value of the object itself, never its `_as_parameter_`.
      if (boolean && !adapted) {
        retainArgument(owners, value);
        return booleanValue(value);
      }
      // A function pointer is not a number: its `_as_parameter_` (the code
      // address) is not a Python one (CPython: "'CFunctionType' object cannot
      // be interpreted as an integer").
      if (!boolean && isFunctionPointer(value)) {
        retainArgument(owners, value);
        return checked(value);
      }
      return resolvedArgument(resolveArgument(value, owners, index), owners);
    };
    // The value of `_as_parameter_` (or the object itself).
    const resolvedArgument = (value, owners) => {
      if (value === null || typeof value !== "object") return checked(value);
      const info = scalarInstanceInfo(value);
      if (info !== undefined) return stored(value, info, owners, adapted);
      retainArgument(owners, value);
      if (boolean) return booleanValue(value);
      if (value._isSimpleCDataInstance === true) {
        if (!compatibleType(value.constructor, T) && !(value instanceof T) && !(adapted && scalarArgumentKind(value) === kind)) {
          if (!adapted) reject(value);
          throw new ArgumentError(`argument ${index + 1}: TypeError: incompatible types, ${value.constructor.name} instance instead of ${T.name} instance`);
        }
        return scalarArgumentValue(value);
      }
      // A structure, union, array or pointer is not a number (CPython rejects
      // it); raw memory (Buffer, typed array) stays a Node extension.
      if (!adapted && (value._structDef !== undefined || value._pointerType !== undefined || value._arrayType !== undefined || value._charKind !== undefined)) reject(value);
      return checked(objectMemory(value, owners), value);
    };
    return (value, owners) => (value !== null && (typeof value === "object" || typeof value === "function") ? objectArgument(value, owners) : checked(value));
  };
  const convert = make(false);
  // Plain non-pointer built-in SimpleCData instances convert directly to a JS
  // primitive without retaining any native buffer across the call.
  convert.needsOwners = (a) => {
    if (!needsArgumentOwners(a)) return false;
    const info = scalarInstanceInfo(a);
    return info === undefined || (!boolean && !compatibleType(info.type, T));
  };
  // needsOwners and the conversion without owners in one step: the C value,
  // or kNeedsArgumentOwners when the argument needs the owners path (where it
  // is converted again, before any user code can run).
  Object.defineProperty(convert, "direct", {
    value: (a) => {
      if (a === null || (typeof a !== "object" && typeof a !== "function")) return checked(a);
      const info = scalarInstanceInfo(a);
      if (info !== undefined) {
        if (boolean) return booleanValue(a);
        return compatibleType(info.type, T) ? scalarArgumentValue(a, info) : kNeedsArgumentOwners;
      }
      return needsArgumentOwners(a) ? kNeedsArgumentOwners : convert(a);
    },
  });
  Object.defineProperty(convert, "marshalAdapted", { value: make(true) });
  // A valid primitive value (not an object or a function) is returned
  // unchanged; c_wchar rejects numbers, which its native conversion accepts.
  if (kind !== native.CType.WCHAR) Object.defineProperty(convert, "passesPrimitives", { value: true });
  return convert;
}

function resolveArgument(value, owners, index, expectedStruct) {
  try {
    return resolveParameter(value, owners, expectedStruct);
  } catch (error) {
    throw new ArgumentError(`argument ${index + 1}: ${error?.name ?? "Error"}: ${error?.message ?? String(error)}`, { cause: error });
  }
}

// Element kind of a create_string_buffer / create_unicode_buffer array.
const charArrayKind = (value) => (value !== null && typeof value === "object" && ArrayBuffer.isView(value) ? value._charKind : undefined);

// CPython names byref() of a Z instance "pointer to Z" in "expected X instance instead of ..." messages.
function referenceTypeName(value) {
  const reference = value !== null && typeof value === "object" ? byrefOwners.get(value) : undefined;
  return reference === undefined ? parameterTypeName(value) : `pointer to ${parameterTypeName(reference.owner)}`;
}

/**
 * Converter for a parameter of an incomplete POINTER('Name') type: the
 * pointee is resolved at call time, so a later set_type() applies. Until
 * then only NULL is accepted (CPython crashes on anything else).
 */
function incompletePointerArgument(T, index, native) {
  let complete;
  const convert = (value, owners) => {
    if (complete === undefined) {
      if (T._pointerTo === null) {
        if (value === null || value === undefined) return null;
        throw new ArgumentError(`argument ${index + 1}: TypeError: expected ${T.name} instance instead of ${referenceTypeName(value)}`);
      }
      complete = pointerArgument(T, index, native);
    }
    return complete(value, owners);
  };
  // The completed type may be POINTER(c_wchar), whose converter needs owners.
  Object.defineProperty(convert, "requiresOwners", { value: true });
  return convert;
}

function pointerArgument(T, index, native) {
  if (T._pointerTo === null) return incompletePointerArgument(T, index, native);
  const base = T._pointerTo;
  // CPython: POINTER(c_char) / POINTER(c_wchar) arguments are converted by
  // c_char_p / c_wchar_p.from_param, with their messages.
  const stringPointer = charPointerType(base)?.type;
  // CPython: "expected LP_c_int instance instead of c_double".
  const fail = (value) => {
    if (stringPointer !== undefined) throw new ArgumentError(`argument ${index + 1}: TypeError: '${parameterTypeName(value)}' object cannot be interpreted as ctypes.${stringPointer.name}`);
    throw new ArgumentError(`argument ${index + 1}: TypeError: expected ${T.name} instance instead of ${referenceTypeName(value)}`);
  };
  const convert = (value, owners) => {
    if (value !== null && typeof value === "object") {
      if (exactPointerTypes.get(value) === T) {
        retainArgument(owners, value);
        const b = value._buffer;
        if (b === null) return value.address;
        if (b !== undefined) {
          retainArgument(owners, b);
          return mirrorsActive ? (mirrorAddress(b) ?? b) : b;
        }
      } else if (ArrayBuffer.isView(value)) {
        const ref = byrefOwners.get(value);
        if (ref !== undefined && ref.type === base && charArrayKind(ref.owner) === undefined) {
          retainArgument(owners, value);
          return mirrorsActive ? (mirrorAddress(value) ?? value) : value;
        }
      }
    }
    const argument = value;
    value = resolveArgument(value, owners, index);
    const direct = value === argument;
    // CPython's implicit byref, array decay and NULL conversions apply only to
    // the original argument (c_char_p / c_wchar_p.from_param also take a None `_as_parameter_`).
    if (!direct && value === null && stringPointer === undefined) fail(value);
    if (value === null || value === undefined) return value;
    // CPython: an integer address is not a pointer instance (cast() it first),
    // nor is a function pointer (named, not its address).
    if (typeof value === "number" || typeof value === "bigint") fail(!direct && isFunctionPointer(argument) ? argument : value);
    if (typeof value === "string" && base._charKind === "char") return utf8Terminated(value, owners);
    if (typeof value === "string" && base._charKind === "wchar") {
      const buffer = Buffer.concat([encodeWide(value, native.WCHAR_SIZE), Buffer.alloc(native.WCHAR_SIZE)]);
      retainArgument(owners, buffer);
      return buffer;
    }
    // A pointer first: the SimpleCData probes below do not apply to it.
    const pointerType = value._pointerType;
    if (pointerType !== undefined) {
      // CPython's implicit byref of an instance of the pointee type, here a
      // pointer (argtype POINTER(POINTER(T))): C receives the address of the
      // pointer's own slot, so a write re-points it (f(q) in Python).
      if (base._pointerTo !== undefined && value instanceof base) {
        if (!direct) fail(value);
        retainArgument(owners, value);
        const slot = value._pointerSlot;
        retainArgument(owners, slot);
        return slot;
      }
      if (!compatibleType(pointerType._pointerTo, base)) fail(value);
      return objectMemory(value, owners);
    }
    if (typeof base === "function" && (value instanceof base || (value._isSimpleCDataInstance === true && compatibleType(value.constructor, base)))) {
      // c_char_p.from_param takes no c_char instance (only byref() of one).
      if (!direct || stringPointer !== undefined) fail(value);
      return objectMemory(value, owners);
    }
    // POINTER(struct()/union() definition): an instance of that definition, by address.
    if (typeof base === "object" && value._structDef === base && value._arrayType === undefined) {
      if (!direct) fail(value);
      return objectMemory(value, owners);
    }
    const reference = value !== null && (typeof value === "object" || typeof value === "function") ? byrefOwners.get(value) : undefined;
    if (reference !== undefined) {
      // byref() of a create_string_buffer/create_unicode_buffer array: CPython
      // rejects it for every POINTER(T) parameter (only c_void_p takes it).
      if (charArrayKind(reference.owner) !== undefined) fail(value);
      if (reference.type !== undefined && !compatibleType(reference.type, base)) fail(value);
      return objectMemory(value, owners);
    }
    if (value?._arrayType !== undefined) {
      if (!direct) fail(value);
      if ((!compatibleType(value._arrayType, base) && !compatibleType(value._arrayType.elementType, base)) || value._arrayType._swapped_) fail(value);
      return coerceObject(value, owners);
    }
    if (value?._isSimpleCDataInstance === true || value?._structDef !== undefined) {
      if (typeof base === "function" && (value instanceof base || (value._isSimpleCDataInstance === true && compatibleType(value.constructor, base)))) return objectMemory(value, owners);
      const kind = value.constructor?._type;
      if ((base._charKind === "char" && kind === native.CType.STRING) || (base._charKind === "wchar" && kind === native.CType.WSTRING)) {
        // Unlike pointerValue, this path reads _buffer again after refreshing a mirror. A getter can observe both reads.
        if (mirrorsActive) refresh(value._buffer);
        return readPointerBits(native.POINTER_SIZE, value._buffer);
      }
      fail(value);
    }
    const charKind = charArrayKind(value);
    if (charKind !== undefined) {
      // A c_char / c_wchar array decays only to a pointer to its own element type.
      if (!direct || !Object.hasOwn(base, "_charKind") || base._charKind !== charKind) fail(value);
      return objectMemory(value, owners);
    }
    if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer || Buffer.isBuffer(value?._buffer)) return objectMemory(value, owners);
    fail(value);
  };
  if (base._charKind === "wchar") Object.defineProperty(convert, "requiresOwners", { value: true });
  else if (!mirrorsActive) Object.defineProperty(convert, "fastPointerType", { value: T });
  return convert;
}

/**
 * Converter for an argtype with a `from_param` method (Python protocol): it
 * receives the argument as passed, its result (or the result's
 * `_as_parameter_`) is converted as the declared type. Its errors become
 * ArgumentError "argument N: <name>: <message>", as in Python.
 */
function fromParamArgument(T, base, index, fromParam) {
  const converter = (a, owners) => {
    retainArgument(owners, a);
    let converted;
    try {
      converted = Reflect.apply(fromParam, T, [a]);
    } catch (e) {
      throw new ArgumentError(`argument ${index + 1}: ${e?.name ?? "Error"}: ${e?.message ?? String(e)}`, { cause: e });
    }
    retainArgument(owners, converted);
    return base(converted, owners);
  };
  Object.defineProperty(converter, "requiresOwners", { value: true });
  return converter;
}

/**
 * Converter for an array parameter (`argtypes = [c_int * 4]`): the array is
 * passed by address, as in C and Python. As Python (CDataType_from_param),
 * an instance of the same array type (element type and length), a
 * create_string_buffer / create_unicode_buffer of the same element type and
 * length, or byref() of an instance of the element type; Buffers and typed
 * arrays are also accepted as memory.
 *
 * @param {Function} T - Array type
 * @param {number} index - Parameter position (for the error message)
 * @param {Object} native - Native module (for WCHAR_SIZE)
 * @returns {Function} Converter
 */
function arrayArgument(T, index, native) {
  const element = T.elementType;
  const charKind = T._swapped_ ? undefined : T._charKind;
  const charSize = charKind === "wchar" ? native.WCHAR_SIZE : 1;
  return (a, owners) => {
    a = resolveArgument(a, owners, index);
    retainArgument(owners, a);
    if (a !== null && typeof a === "object") {
      const arrayType = a._arrayType;
      if (arrayType !== undefined) {
        // An `Array` subclass instance is also an instance of its bases (Python isinstance).
        if (arrayType === T || sameCDataType(arrayType, T) || (T._arrayClass !== undefined && compatibleType(arrayType, T))) return coerceObject(a, owners);
      } else if (byrefOwners.has(a)) {
        const reference = byrefOwners.get(a);
        // byref(Buffer) has no type: raw memory, as a Buffer.
        if (reference.type === undefined ? charArrayKind(reference.owner) === undefined : compatibleType(reference.type, element)) return coerceObject(a, owners);
      } else if (charArrayKind(a) !== undefined) {
        if (a._charKind === charKind && a.byteLength === T.length * charSize && T._arrayClass === undefined) return coerceObject(a, owners);
      } else if (ArrayBuffer.isView(a) || a instanceof ArrayBuffer) {
        return coerceObject(a, owners);
      } else if (a._as_parameter_ !== undefined) {
        const parameter = a._as_parameter_;
        retainArgument(owners, parameter);
        return parameter;
      }
    }
    throw new ArgumentError(`argument ${index + 1}: TypeError: expected ${T.name} instance instead of ${referenceTypeName(a)}`);
  };
}

/**
 * Convert all call arguments: declared ones with their converter, the rest
 * (variadic or without argtypes) with the Python default conversion.
 *
 * An extra argument that is a non-pointer SimpleCData instance is passed as
 * its C value (a JS primitive) and its C type goes to the native function
 * (`_setTypedExtras`, 5 bits per extra position, at most
 * {@link kMaxTypedExtras} positions): the native call uses that type instead
 * of inferring one from the value, without reading the instance. The type is
 * set after every conversion, which can run user code, right before the
 * caller makes the native call.
 *
 * A structure or union instance among the extra arguments is passed by value:
 * its bytes, with the native layout of each such position going to the native
 * function too (an array by extra position, registered once per function and
 * set of layouts, see {@link setStructExtras}).
 */
export function convertArguments(args, converters, owners, ffiFunc) {
  const n = args.length;
  const declared = converters.length;
  // The arity first, as the native call (and CPython) report it before any
  // argument conversion error.
  if (n < declared) throw new TypeError(`this function takes at least ${declared} argument${declared === 1 ? "" : "s"} (${n} given)`);
  if (n > CTYPES_MAX_ARGCOUNT) throw new ArgumentError(`too many arguments (${n}), maximum is ${CTYPES_MAX_ARGCOUNT}`);
  const out = new Array(n);
  let typed = 0;
  let structs;
  for (let i = 0; i < n; i++) {
    if (i < declared) {
      out[i] = converters[i](args[i], owners);
      continue;
    }
    const a = args[i];
    if (a === null || (typeof a !== "object" && typeof a !== "function")) {
      // CPython: an untyped str is a wchar_t string, which cannot hold a NUL.
      if (typeof a === "string" && a.includes("\0")) throw new ArgumentError(`argument ${i + 1}: ValueError: embedded null character`);
      out[i] = a;
      continue;
    }
    const extra = i - declared;
    // SimpleCData instances are never memory views (Buffers, typed arrays, CData arrays).
    if (typeof a === "object" && !ArrayBuffer.isView(a)) {
      // A Structure / Union instance, by value as coerceVariadic passes it:
      // none of its other probes (scalar instance, function pointer,
      // `_as_parameter_`) applies to it.
      if (a[structClass] !== undefined) {
        const def = structInstanceDef(a);
        if (def !== undefined) {
          retainArgument(owners, a);
          out[i] = structExtra(a, def, owners, i);
          (structs ??= [])[extra] = variadicStructType;
          variadicStructType = undefined;
          continue;
        }
      }
      if (ffiFunc !== undefined && extra < kMaxTypedExtras) {
        const info = scalarInstanceInfo(a);
        const code = info === undefined ? 0 : typedExtraCode(info);
        if (code !== 0) {
          out[i] = typedExtraValue(a, info);
          typed += code * kTypedExtraScale[extra];
          continue;
        }
      }
    }
    out[i] = coerceVariadic(a, owners, i);
    if (variadicStructType !== undefined) {
      (structs ??= [])[extra] = variadicStructType;
      variadicStructType = undefined;
    }
  }
  if (ffiFunc !== undefined) {
    if (structs !== undefined) setStructExtras(ffiFunc, structs, typed, n);
    else if (typed !== 0) ffiFunc._setTypedExtras(typed, n);
  }
  return out;
}

// The structure layouts by extra position that a native function received,
// each set registered once (`_registerStructExtras`, which returns its index):
// a later call with the same layouts passes only that index, with its typed
// code. Beyond the native limit of sets, the layouts go with each call.
const kStructExtraSets = Symbol("structExtraSets");
const kMaxStructExtraSets = 8;

function sameLayouts(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function setStructExtras(ffiFunc, structs, typed, n) {
  let sets = ffiFunc[kStructExtraSets];
  if (sets === undefined) {
    sets = [];
    Object.defineProperty(ffiFunc, kStructExtraSets, { value: sets });
  }
  for (let i = 0; i < sets.length; i++) {
    if (sameLayouts(sets[i], structs)) {
      ffiFunc._setTypedExtras(typed, n, i);
      return;
    }
  }
  if (sets.length < kMaxStructExtraSets) {
    const index = ffiFunc._registerStructExtras(structs);
    if (index === sets.length) {
      sets.push(structs);
      ffiFunc._setTypedExtras(typed, n, index);
      return;
    }
  }
  ffiFunc._setStructExtras(structs, n);
  if (typed !== 0) ffiFunc._setTypedExtras(typed, n);
}

// Positions of the typed extra arguments: 5 bits each, within a Number's 53 bits.
export const kMaxTypedExtras = 10;
const kTypedExtraScale = Array.from({ length: kMaxTypedExtras }, (_, i) => 2 ** (5 * i));

// The native entry's converter (FFIFunction::ConvertEntryExtras): it receives
// the extra arguments of a call and writes the C values of the instances of
// built-in SimpleCData types into `entryScratch`, 8 bytes per extra position
// (a double for floats, integer bits otherwise). Reading the backing buffer can run user code. Returns
// their typed code (see convertArguments), or -1 when an extra argument needs
// the JS wrapper.
const entryScratch = new ArrayBuffer(8 * kMaxTypedExtras);
const entryBytes = new Uint8Array(entryScratch);
const entryDoubles = new Float64Array(entryScratch);
const entryWords = new Uint32Array(entryScratch);
const entryInt64 = new BigInt64Array(entryScratch);
const entryUint64 = new BigUint64Array(entryScratch);
let entryInt64Codes;
let entryUint64Codes;
// The native module (registerEntryExtras): native layouts of structure extras.
let nativeBinding;

const entryInfos = new Array(kMaxTypedExtras);
const entryIndices = new Uint8Array(kMaxTypedExtras);
const allInt32Codes = [0];
let entryInt32;

function convertEntryExtras() {
  const n = arguments.length;
  if (n > kMaxTypedExtras) return -1;
  let typed = allInt32Codes[n],
    count = 0;
  // Reject the whole shape before reading any observable value: the wrapper
  // must not repeat a getter if a later argument needs an adapter.
  for (let i = 0; i < n; i++) {
    const a = arguments[i];
    if (typeof a === "number" && (a | 0) === a) {
      entryWords[2 * i] = a;
      continue;
    }
    const info = scalarInstanceInfo(a);
    if (info === undefined) return -1;
    if ((info.entrySlot ??= entrySlotOf(info)) === 0) return -1;
    entryInfos[count] = info;
    entryIndices[count++] = i;
    typed += (info.typedCode - entryInt32) * kTypedExtraScale[i];
  }
  if (typeof this === "number" && typed !== this) return -1;
  for (let j = 0; j < count; j++) {
    const i = entryIndices[j];
    const info = entryInfos[j];
    const slot = info.entrySlot;
    const buf = arguments[i]._buffer;
    if (mirrorsActive) refresh(buf);
    if (slot === 4 && buf.length >= 8) {
      const base = i << 3;
      entryBytes[base] = buf[0];
      entryBytes[base + 1] = buf[1];
      entryBytes[base + 2] = buf[2];
      entryBytes[base + 3] = buf[3];
      entryBytes[base + 4] = buf[4];
      entryBytes[base + 5] = buf[5];
      entryBytes[base + 6] = buf[6];
      entryBytes[base + 7] = buf[7];
      continue;
    }
    const read = info.entryRead;
    const value = read !== undefined ? read(buf, 0) : typedExtraFromBuffer(buf, info);
    if (slot === 5) entryWords[2 * i] = value;
    else if (slot === 1 || slot === 4) entryDoubles[i] = value;
    else if (slot === 2) entryInt64[i] = typeof value === "bigint" ? value : BigInt(value);
    else entryUint64[i] = typeof value === "bigint" ? value : BigInt(value);
  }
  return typed;
}

function entrySlotOf(info) {
  const code = typedExtraCode(info);
  if (code === 0 || isScalarSubclass(info.type)) return 0;
  if (info.typedBytes === undefined) info.entryRead = info.swapped ? info.type._readerBE : info.type._reader;
  if (!info.swapped && info.type._size === 8 && (code === nativeBinding.CType.DOUBLE || entryInt64Codes.has(code) || entryUint64Codes.has(code))) {
    return 4;
  }
  return entryInt64Codes.has(code) ? 2 : entryUint64Codes.has(code) ? 3 : code === nativeBinding.CType.FLOAT || code === nativeBinding.CType.DOUBLE ? 1 : 5;
}

/** Register the native entry's converter of typed extra arguments (once, at load). */
export function registerEntryExtras(native) {
  const C = native.CType;
  nativeBinding = native;
  entryInt32 = C.INT32;
  for (let i = 0; i < kMaxTypedExtras; i++) allInt32Codes[i + 1] = allInt32Codes[i] + entryInt32 * kTypedExtraScale[i];
  entryInt64Codes = new Set([C.INT64, C.SSIZE_T]);
  entryUint64Codes = new Set([C.UINT64, C.SIZE_T]);
  native.setEntryExtrasConverter(convertEntryExtras, entryScratch);
}
