/** Resolve _as_parameter_ while retaining objects across reentrant getters. */
import { WCHAR_SIZE } from "../platform/constants.js";
import { structClass } from "../structures/protocol.js";

export const activeArgumentOwners = new Set();

// GC roots of in-progress synchronous conversions, released in LIFO order.
export const activeOwnerStack = [];

// byref() results and their { owner, type, offset } records. A byte view keeps
// its record in a non-enumerable symbol property: inserting into a WeakMap
// costs more than the rest of byref(), and the many byref() probes of the
// argument converters read a property faster than they look up a WeakMap. Only
// views are probed this way (no Proxy traps can run); the address carrier of
// an offset outside the buffer stays in a WeakMap.
const kByrefRecord = Symbol("byrefRecord");
const byrefCarriers = new WeakMap();
export const byrefOwners = {
  get(value) {
    return ArrayBuffer.isView(value) ? value[kByrefRecord] : byrefCarriers.get(value);
  },
  has(value) {
    return (ArrayBuffer.isView(value) ? value[kByrefRecord] : byrefCarriers.get(value)) !== undefined;
  },
  set(view, record) {
    if (ArrayBuffer.isView(view)) Object.defineProperty(view, kByrefRecord, { value: record });
    else byrefCarriers.set(view, record);
  },
};

// Brand of callback wrappers: their constant pointer (the `_as_parameter_`
// value), read without the generic parameter probes.
export const callbackPointer = Symbol("callbackPointer");

// Marks built-in default `from_param` methods on SimpleCData / Structure so
// `argumentConverters()` keeps the native fast path unless a subclass overrides it.
export const kDefaultFromParam = Symbol("defaultFromParam");

// CFUNCTYPE / WINFUNCTYPE prototype of a function instance (Python: its type).
// A callable over an address keeps it in its state slot (kFuncPtrState),
// other instances (callbacks, symbols with paramflags, COM methods) here.
export const kFuncPtrState = Symbol("funcPtrState");
export const functionPrototypes = new WeakMap();

// Instances of a CFUNCTYPE / WINFUNCTYPE prototype over a JS callback:
// { prototype, pointer }, their functionPrototypeOf() and constant
// [callbackPointer], read by the argument converter with one lookup (their
// many own properties make each property read a dictionary lookup).
export const callbackInstances = new WeakMap();

/**
 * The CFUNCTYPE / WINFUNCTYPE prototype that created a function instance, or
 * undefined (library functions, callback() wrappers, other values).
 */
export function functionPrototypeOf(value) {
  if (value === null || (typeof value !== "function" && typeof value !== "object")) return undefined;
  return value[kFuncPtrState]?.prototype ?? functionPrototypes.get(value);
}

/**
 * True for a function pointer object: a CFUNCTYPE / WINFUNCTYPE instance, a
 * library function or a callback() wrapper. Their `_as_parameter_` (the code
 * address) is an implementation detail, not a Python `_as_parameter_`.
 */
export function isFunctionPointer(value) {
  if (value === null || (typeof value !== "object" && typeof value !== "function")) return false;
  if (value[callbackPointer] !== undefined || functionPrototypeOf(value) !== undefined) return true;
  // `in`, not a read: a lazy library symbol resolves itself in the getter.
  return typeof value === "function" && "_as_parameter_" in value && "address" in value;
}

/**
 * Python type name (`type(value).__name__`) of a value in error messages:
 * NoneType, int, float, str, bool, list, dict, bytes, function, CArgObject
 * for byref(), CFunctionType for function pointers and the type name of
 * ctypes instances (c_int32, LP_c_int32, c_int32_Array_3, Point...).
 *
 * @param {*} value - Rejected value
 * @returns {string}
 */
export function parameterTypeName(value) {
  if (value === null || value === undefined) return "NoneType";
  if (typeof value === "bigint" || (typeof value === "number" && Number.isInteger(value))) return "int";
  if (typeof value === "number") return "float";
  if (typeof value === "string") return "str";
  if (typeof value === "boolean") return "bool";
  if (typeof value !== "object" && typeof value !== "function") return typeof value;
  if (Array.isArray(value)) return "list";
  if (byrefOwners.has(value)) return "CArgObject";
  if (value._arrayType !== undefined) return value._arrayType.name ?? "array";
  if (value._pointerType !== undefined) return value._pointerType.name ?? "pointer";
  if (functionPrototypeOf(value) !== undefined || value[callbackPointer] !== undefined) return "CFunctionType";
  const cls = value[structClass];
  if (cls !== undefined) return cls.name;
  if (value._structDef !== undefined && value._structDef !== null) return value._structDef.isUnion ? "union" : "struct";
  if (value._isSimpleCDataInstance === true) return value.constructor?.name ?? "object";
  const charKind = value._charKind;
  if (charKind !== undefined && ArrayBuffer.isView(value)) return charKind === "char" ? `c_char_Array_${value.length}` : `c_wchar_Array_${value.byteLength / WCHAR_SIZE}`;
  if (value instanceof Uint8Array) return "bytes";
  if (typeof value === "function") return isFunctionPointer(value) ? "_FuncPtr" : "function";
  const proto = Object.getPrototypeOf(value);
  if (proto === Object.prototype || proto === null) return "dict";
  return value.constructor?.name ?? "object";
}

/**
 * CPython CDataType_from_param for a type without its own conversions: an
 * instance of the type; byref() of an instance of its item type (`_type_`
 * of a pointer or array type); or an object whose `_as_parameter_` is one of
 * these (resolved with the same rules). Otherwise TypeError "expected X
 * instance instead of Y" ("pointer to Z" for byref() of a Z instance).
 *
 * @param {Function} type - Parameter type (its `name` is used in the message)
 * @param {*} value - Argument
 * @param {(value: *) => boolean} isInstance - Instance test of `type`
 * @param {(reference: {owner: *, type: *}) => boolean} [isItemReference] - byref() test
 * @returns {*} The accepted value
 */
export function cdataFromParam(type, value, isInstance, isItemReference) {
  if (isInstance(value)) return value;
  if (value !== null && (typeof value === "object" || typeof value === "function")) {
    const reference = byrefOwners.get(value);
    if (reference !== undefined) {
      if (isItemReference?.(reference) === true) return value;
      throw new TypeError(`expected ${type.name} instance instead of pointer to ${parameterTypeName(reference.owner)}`);
    }
    if (!isFunctionPointer(value)) {
      const parameter = value._as_parameter_;
      if (parameter !== undefined) return cdataFromParam(type, parameter, isInstance, isItemReference);
    }
  }
  throw new TypeError(`expected ${type.name} instance instead of ${parameterTypeName(value)}`);
}

export function resolveParameter(value, owners, expectedStruct) {
  if (value === null || (typeof value !== "object" && typeof value !== "function")) return value;
  const pointer = value[callbackPointer];
  if (pointer !== undefined) {
    if (owners !== undefined) owners.push(value);
    return pointer;
  }
  if (owners !== undefined) owners.push(value);
  if (ArrayBuffer.isView(value) && !("_as_parameter_" in value)) return value;
  const actual = expectedStruct === undefined ? undefined : value[structClass];
  if (actual !== undefined) {
    if (actual === expectedStruct || value instanceof expectedStruct) return value;
    // An unrelated aggregate is not interchangeable, but may be an adapter.
  } else if (value._isSimpleCDataInstance === true || value._pointerType !== undefined || value._arrayType !== undefined || value._structDef !== undefined || byrefOwners.has(value)) return value;
  const parameter = value._as_parameter_;
  if (parameter === undefined) {
    if (actual !== undefined) throw new TypeError(`expected ${expectedStruct.name} instance instead of ${actual.name}`);
    return value;
  }
  if (parameter === null || (typeof parameter !== "object" && typeof parameter !== "function")) return parameter;
  if (owners !== undefined) return resolveParameter(parameter, owners, expectedStruct);

  // Resolver-only memory operations also retain parents while nested getters can collect.
  const retained = [value];
  activeOwnerStack.push(retained);
  try {
    return resolveParameter(parameter, retained, expectedStruct);
  } finally {
    activeOwnerStack.pop();
  }
}
