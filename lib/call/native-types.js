/** Normalize public ctypes declarations for native arguments and return values. */
import { _buildNativeStructType as buildNativeAggregate } from "./native-aggregate.js";

export function _toNativeType(type, native) {
  if (typeof type === "function" && type._isSimpleCData) {
    return type._type;
  }

  if (type && (typeof type === "object" || typeof type === "function") && type._pointerTo !== undefined) {
    return native.CType.POINTER;
  }

  if (typeof type === "function" && type._isFuncPtr === true) {
    return native.CType.POINTER;
  }

  if (typeof type === "function" && typeof type._buildStruct === "function") {
    const def = type._structDef || type._buildStruct();
    return buildNativeAggregate(def, native);
  }

  if (type && typeof type === "object" && type._isStructType && Array.isArray(type.fields)) {
    return buildNativeAggregate(type, native);
  }

  if (type && (typeof type === "object" || typeof type === "function") && type._isArrayType) {
    return type._native || type;
  }

  if (typeof type === "number") return type;

  return type;
}

// A null restype denotes void, not a null pointer.
// A plain JS callable restype (CPython parity) receives the raw c_int return value.
export function _toNativeReturnType(type, native) {
  if (type === null) return native.CType.VOID;
  const nativeType = _toNativeType(type, native);
  if (typeof nativeType === "function") return native.CType.INT32;
  return nativeType;
}

// Array parameters decay to pointers; array fields in aggregates do not.
export function _toNativeTypes(types, native) {
  if (!Array.isArray(types)) return types;
  return types.map((type) => (type && (typeof type === "object" || typeof type === "function") && type._isArrayType === true ? native.CType.POINTER : _toNativeType(type, native)));
}

/**
 * An argtypes item that is not a ctypes type but has a `from_param` (CPython
 * accepts any such object): its result is converted on each call.
 */
export function isFromParamAdapter(type, native) {
  if (type === null || (typeof type !== "object" && typeof type !== "function") || typeof type.from_param !== "function") return false;
  return !(
    type._isSimpleCData === true ||
    type._pointerTo !== undefined ||
    type._isFuncPtr === true ||
    typeof type._buildStruct === "function" ||
    type._isStructType === true ||
    type._isArrayType === true ||
    type instanceof native.StructType ||
    type instanceof native.ArrayType ||
    "_native" in type
  );
}

// Call argtypes: a from_param adapter is a pointer-sized parameter.
export function _toNativeArgtypes(types, native) {
  const nativeTypes = _toNativeTypes(types, native);
  if (!Array.isArray(types)) return nativeTypes;
  for (let i = 0; i < types.length; i++) {
    if (isFromParamAdapter(types[i], native)) nativeTypes[i] = native.CType.POINTER;
  }
  return nativeTypes;
}

export function requireDescriptor(type, native, index) {
  // A low-level array wrapper can resolve its _native getter later, at binding.
  if (type instanceof native.StructType || type instanceof native.ArrayType || "_native" in type) return;
  const position = index === undefined ? "return type" : `argument type at index ${index}`;
  throw new TypeError(`Invalid ${position}: expected a ctypes type descriptor`);
}
