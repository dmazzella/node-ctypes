import { byrefOwners, functionPrototypeOf, callbackPointer, structClass, aggregateLayoutOf, isFunctionPointer } from "./brands.js";
import { WCHAR_SIZE } from "../native/abi-constants.js";

// Python type name of a rejected callback result (CArgObject is a static
// type of _ctypes: its name carries the module). A typed array or DataView
// other than a Buffer (Python bytes) keeps its JS class name.
export function resultTypeName(value) {
  if (value !== null && typeof value === "object") {
    if (byrefOwners.has(value)) return "_ctypes.CArgObject";
    if (ArrayBuffer.isView(value) && !Buffer.isBuffer(value) && value._charKind === undefined && value._arrayType === undefined && value._structDef === undefined) return value.constructor?.name ?? "object";
  }
  return parameterTypeName(value);
}

// CPython names byref() of a Z instance "pointer to Z" in "expected X instance instead of ..." messages.
export function referenceTypeName(value) {
  const reference = value !== null && typeof value === "object" ? byrefOwners.get(value) : undefined;
  return reference === undefined ? parameterTypeName(value) : `pointer to ${parameterTypeName(reference.owner)}`;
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
  const def = aggregateLayoutOf(value);
  if (def != null) return def.isUnion ? "union" : "struct";
  if (value._isSimpleCDataInstance === true) return value.constructor?.name ?? "object";
  const charKind = value._charKind;
  if (charKind !== undefined && ArrayBuffer.isView(value)) return charKind === "char" ? `c_char_Array_${value.length}` : `c_wchar_Array_${value.byteLength / WCHAR_SIZE}`;
  if (value instanceof Uint8Array) return "bytes";
  if (typeof value === "function") return isFunctionPointer(value) ? "_FuncPtr" : "function";
  const proto = Object.getPrototypeOf(value);
  if (proto === Object.prototype || proto === null) return "dict";
  return value.constructor?.name ?? "object";
}

// Name of a type in error messages (never the source of a factory function).
export function typeLabel(type) {
  if (type === null || (typeof type !== "function" && typeof type !== "object")) return String(type);
  return type.name || (typeof type === "function" ? "function" : "object");
}

/**
 * Name of a ctypes type for error messages: the class or array/pointer type
 * name, `CFunctionType` for function pointer prototypes, `struct`/`union`
 * for struct()/union() definitions.
 *
 * @param {*} type - Type
 * @returns {string}
 */
export function ctypesTypeName(type) {
  if (type === null || type === undefined) return String(type);
  if (typeof type === "string") return type;
  if (typeof type === "function") return type._isFuncPtr === true ? "CFunctionType" : type.name || "type";
  if (typeof type !== "object") return typeof type;
  if (type._isFuncPtrField === true) return "CFunctionType";
  if (type._pointerTo !== undefined) return type.name ?? String(type);
  if (type._isStructType === true) return type.isUnion ? "union" : "struct";
  if (type._isBitField === true) return "bitfield";
  return "object";
}

/**
 * Name of the ctypes type of a C data value (array, pointer, scalar,
 * structure/union instance, create_string_buffer result), or undefined when
 * `value` is not C data.
 *
 * @param {Object} value - Any object or function
 * @returns {string|undefined}
 */
export function cdataName(value) {
  const arrayType = value._arrayType;
  if (arrayType !== undefined) return arrayType.name;
  const pointerType = value._pointerType;
  if (pointerType !== undefined) return pointerType.name ?? String(pointerType);
  if (value._isSimpleCDataInstance === true) return value.constructor?.name;
  const def = aggregateLayoutOf(value);
  if (def !== undefined && def !== null) {
    const cls = value[structClass];
    return typeof cls === "function" ? cls.name : def.isUnion ? "union" : "struct";
  }
  const charKind = value._charKind;
  if (charKind !== undefined && ArrayBuffer.isView(value)) {
    return charKind === "char" ? `c_char_Array_${value.length}` : `c_wchar_Array_${value.length / WCHAR_SIZE}`;
  }
  return undefined;
}
