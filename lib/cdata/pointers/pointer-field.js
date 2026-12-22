import { sameCDataType } from "../scalars/scalar-protocol.js";
import { ctypesTypeName, cdataName, parameterTypeName } from "../../protocol/type-names.js";
import { resolveParameter } from "../../protocol/parameters.js";
import { byrefOwners, functionPrototypeOf } from "../../protocol/brands.js";
import { hasKeptObjects, keepFunctionOwner, keepAlive, pointerOwner } from "../../memory/ownership.js";

// Python: a pointer slot takes a pointer to a compatible type (c_long is c_int).
function checkPointerType(actualType, expectedType) {
  if (expectedType._isFuncPtrField === true || expectedType._isFuncPtr === true || !sameCDataType(actualType._pointerTo, expectedType._pointerTo)) {
    throw new TypeError(`incompatible types, ${actualType.name ?? String(actualType)} instance instead of ${ctypesTypeName(expectedType)} instance`);
  }
}

/**
 * Address stored by a pointer field, pointer array element or `pp[i]`
 * assignment, with Python ctypes rules: `null` (NULL), a pointer to a
 * compatible type, an array of compatible elements (its address; the array
 * is kept alive with the target) or, for a function pointer slot, a CFUNCTYPE
 * instance, callback or library function. Integers, Buffers and other values
 * are a TypeError. Only internal callers without `expectedType` (cast) store
 * a raw address.
 *
 * @param {*} value - Assigned value
 * @param {number} pointerSize - Native pointer size
 * @param {Object} [expectedType] - Pointer type of the slot
 * @returns {bigint} Address to store
 */
export function pointerFieldAddress(value, pointerSize, expectedType) {
  if (expectedType !== undefined && (expectedType._isFuncPtrField === true || expectedType._isFuncPtr === true)) {
    return functionFieldAddress(value, expectedType._isFuncPtrField === true ? expectedType._pointerTo : expectedType);
  }
  if (value === null || value === undefined) return 0n;
  if (typeof value === "object" || typeof value === "function") {
    const actualType = value._pointerType;
    if (actualType !== undefined) {
      // POINTER(T) is cached per T: the same type needs no further check.
      if (actualType !== expectedType && expectedType !== undefined) checkPointerType(actualType, expectedType);
      return value.address;
    }
    if (expectedType === undefined) {
      const resolved = resolveParameter(value);
      if (resolved !== value) return pointerFieldAddress(resolved, pointerSize);
    } else {
      const arrayType = value._arrayType;
      const charKind = arrayType === undefined && ArrayBuffer.isView(value) ? value._charKind : undefined;
      if (arrayType !== undefined || charKind !== undefined) {
        // Python: an array of T converts to POINTER(T) (its first element).
        const pointee = expectedType._pointerTo;
        // A char buffer is a c_char / c_wchar array: a subclass of the element
        // type (POINTER(MyChar)) is another type, as in CPython.
        const compatible = arrayType !== undefined ? sameCDataType(arrayType.elementType, pointee) : pointee?._isSimpleCData === true && Object.hasOwn(pointee, "_charKind") && pointee._charKind === charKind;
        if (!compatible) throw new TypeError(`incompatible types, ${cdataName(value)} instance instead of ${ctypesTypeName(expectedType)} instance`);
        return expectedType.create(value).address;
      }
      // CPython stores only pointer and array instances in a pointer slot:
      // an object with `_as_parameter_` and byref() are rejected.
      const name = byrefOwners.has(value) ? undefined : cdataName(value);
      if (name !== undefined) throw new TypeError(`incompatible types, ${name} instance instead of ${ctypesTypeName(expectedType)} instance`);
    }
  } else if (expectedType === undefined && (typeof value === "bigint" || typeof value === "number")) {
    return BigInt(value);
  }
  throw new TypeError(`expected ${expectedType === undefined ? "pointer" : ctypesTypeName(expectedType)} instance, got ${parameterTypeName(value)}`);
}

/**
 * Code address stored in a function pointer slot (CFUNCTYPE field, array
 * element or `pp[i]`), as CPython: an instance of the slot's prototype, or a
 * library function or callback() wrapper (no prototype, a Node extension).
 * Pointers and other C data, an instance of another prototype, integers and
 * null are a TypeError.
 *
 * @param {*} value - Assigned value
 * @param {Function} prototype - CFUNCTYPE / WINFUNCTYPE type of the slot
 * @returns {bigint} Code address
 */
export function functionFieldAddress(value, prototype) {
  if (value !== null && (typeof value === "object" || typeof value === "function")) {
    const name = cdataName(value);
    if (name !== undefined) throw new TypeError(`incompatible types, ${name} instance instead of CFunctionType instance`);
    if (!ArrayBuffer.isView(value)) {
      const owner = functionPrototypeOf(value);
      if (owner !== undefined && owner !== prototype) throw new TypeError("incompatible types, CFunctionType instance instead of CFunctionType instance");
      const address = resolveParameter(value);
      if (typeof address === "bigint") return address;
    }
  }
  throw new TypeError(`expected CFunctionType instance, got ${parameterTypeName(value)}`);
}

const funcPtrFieldTypes = new WeakMap();

/**
 * Field type for a CFUNCTYPE prototype: a pointer-sized field whose value is
 * the callable function (`null` for NULL), as Python ctypes.
 *
 * @param {Function} prototype - CFUNCTYPE/WINFUNCTYPE type
 * @returns {Object} Pointer-like field type
 */
export function funcPtrFieldType(prototype) {
  let fieldType = funcPtrFieldTypes.get(prototype);
  if (fieldType === undefined) {
    fieldType = {
      _pointerTo: prototype,
      _isFuncPtrField: true,
      fromAddress: (address, owner) => keepFunctionOwner(prototype(address), owner),
    };
    funcPtrFieldTypes.set(prototype, fieldType);
  }
  return fieldType;
}

/**
 * Write a pointer field (struct, union or array element) and keep the
 * assigned object alive with the buffer, as Python ctypes `_objects`.
 *
 * @param {Buffer} buf - Target buffer
 * @param {number} offset - Field offset
 * @param {*} value - Assigned value (see {@link pointerFieldAddress})
 * @param {number} pointerSize - Native pointer size
 */
export function writePointerField(buf, offset, value, pointerSize, bigEndian = false, expectedType = undefined) {
  const address = pointerFieldAddress(value, pointerSize, expectedType);
  if (bigEndian) {
    if (pointerSize === 8) buf.writeBigUInt64BE(address, offset);
    else buf.writeUInt32BE(Number(address), offset);
  } else {
    if (pointerSize === 8) buf.writeBigUInt64LE(address, offset);
    else buf.writeUInt32LE(Number(address), offset);
  }
  keepAlive(buf, offset, value);
}

// Python: a NULL POINTER(T) field is falsy; in JS it is `null`. Otherwise a
// POINTER(T) instance over the slot itself, as CPython's field getter: it
// follows later writes of the slot, and pointer(s.p) / addressof refer to the
// slot memory. A function pointer field is a callable at the address.
export function pointerOrNull(ptrType, address, buf, offset) {
  // pointerOwner also drops the owner of a slot that C has changed (or cleared).
  if (address === 0n) {
    if (hasKeptObjects(buf)) pointerOwner(buf, offset, 0n);
    return null;
  }
  const owner = hasKeptObjects(buf) ? pointerOwner(buf, offset, address) : buf;
  const fromSlot = ptrType._fromSlot;
  if (fromSlot !== undefined) return fromSlot(buf, owner, offset, address);
  return ptrType.fromAddress(address, owner);
}
