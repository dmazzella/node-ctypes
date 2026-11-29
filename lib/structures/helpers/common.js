/** Field declarations, accessors and value assignment for aggregate types. */
import { endianness } from "node:os";
import { byrefOwners, functionPrototypeOf, parameterTypeName, resolveParameter } from "../../core/parameters.js";
import { flush, mirrorsActive, refresh } from "../../memory/mirror.js";
import { clearKeepAlives, copyInstance, keepAlive, keepFunctionOwner, pointerOwner } from "../../memory/ownership.js";
import { WCHAR_SIZE } from "../../platform/constants.js";
import { AttributeError } from "../../platform/errors.js";
import { arrayClassMatches, isCDataSubtype, isScalarSubclass, sameCDataType, scalarReader, scalarView } from "../../types/scalar-protocol.js";
import { structClass } from "../protocol.js";
import { bitFieldAccessors } from "./bitfield.js";
import { AggregateBytes } from "./wrap.js";

/**
 * Creates a bitfield definition.
 *
 * Bitfields allow packing multiple boolean or small integer values into a single
 * integer type, useful for flags and compact data structures.
 *
 * **Python ctypes Compatibility**:
 * Similar to Python's ctypes bitfield syntax in Structure _fields_.
 *
 * @param {Function|Object} baseType - Base integer type (c_uint8, c_uint16, c_uint32, c_uint64)
 * @param {number} bits - Number of bits to allocate (1 to baseSize*8)
 * @param {Function} sizeof - sizeof function reference
 * @returns {Object} Bitfield definition object
 * @throws {Error} If bits is out of valid range for base type
 *
 * @example 8-bit flags in uint32
 * ```javascript
 * import { struct, bitfield, c_uint32 } from 'node-ctypes';
 *
 * const Flags = struct({
 *   isActive: bitfield(c_uint32, 1),   // 1 bit
 *   priority: bitfield(c_uint32, 3),   // 3 bits
 *   category: bitfield(c_uint32, 4),   // 4 bits
 * });
 * ```
 *
 * @example Using different base types
 * ```javascript
 * // Small bitfield (up to 8 bits)
 * const smallFlags = bitfield(c_uint8, 5);
 *
 * // Large bitfield (up to 64 bits)
 * const largeFlags = bitfield(c_uint64, 48);
 * ```
 */
export function bitfield(baseType, bits, sizeof) {
  const baseSize = sizeof(baseType);
  const maxBits = baseSize * 8;

  if (!Number.isInteger(bits) || bits < 1 || bits > maxBits) {
    throw new RangeError(`Bit field size must be between 1 and ${maxBits} for ${ctypesTypeName(baseType)}`);
  }

  return {
    _isBitField: true,
    baseType: baseType,
    bits: bits,
    baseSize: baseSize,
  };
}

/**
 * Checks if a type is a struct definition.
 *
 * @param {*} type - Type to check
 * @returns {boolean} True if type is a struct definition
 *
 * @example
 * ```javascript
 * const myStruct = struct({ x: c_int32, y: c_int32 });
 * console.log(_isStruct(myStruct)); // true
 * console.log(_isStruct(c_int32));  // false
 * ```
 *
 * @private
 */
export function _isStruct(type) {
  // Check for struct definition object (from struct() function)
  if (typeof type === "object" && type !== null && typeof type.size === "number" && Array.isArray(type.fields) && typeof type.create === "function") {
    return true;
  }
  // Check for Structure/Union class (has _fields_ or _structDef and _buildStruct)
  if (typeof type === "function" && (type._fields_ || type._structDef) && typeof type._buildStruct === "function") {
    return true;
  }
  return false;
}

/**
 * Checks if a type is an array type definition.
 *
 * @param {*} type - Type to check
 * @returns {boolean} True if type is an array type
 *
 * @example
 * ```javascript
 * const intArray = array(c_int32, 10);
 * console.log(_isArrayType(intArray)); // true
 * console.log(_isArrayType(c_int32));  // false
 * ```
 *
 * @private
 */
export function _isArrayType(type) {
  // Array types are callable functions (array(c_int, 3)(1, 2, 3)).
  return (typeof type === "object" || typeof type === "function") && type !== null && type._isArrayType === true;
}

/**
 * Checks if a type is a bitfield definition.
 *
 * @param {*} type - Type to check
 * @returns {boolean} True if type is a bitfield
 *
 * @example
 * ```javascript
 * const flags = bitfield(c_uint32, 8);
 * console.log(_isBitField(flags)); // true
 * console.log(_isBitField(c_int32)); // false
 * ```
 *
 * @private
 */
export function _isBitField(type) {
  return typeof type === "object" && type !== null && type._isBitField === true;
}

/**
 * Writer of a SimpleCData field of a struct/union. An instance assigned to the
 * field (or given as positional initializer) is copied when it has the same
 * type, as Python (pointers keep the instance alive); another SimpleCData type
 * is "incompatible types" (c_void_p fields accept the pointer types).
 *
 * @param {Function} fieldType - SimpleCData class of the field
 * @param {Function} writer - `(buf, offset, value)` writer
 * @param {number} offset - Field offset
 * @returns {Function} `(buf, value, relativeOffset = 0)` writer
 */
export function simpleFieldWriter(fieldType, writer, offset, swapped = false) {
  const pointerValued = fieldType._isPointerValued === true;
  // Python: the field of a byte-swapped layout has the swapped type
  // (c_int in a BigEndianStructure is c_int.__ctype_be__).
  const expected = swapped ? swappedScalarType(fieldType) : fieldType;
  return (buf, val, relativeOffset = 0) => {
    const fieldOffset = offset + relativeOffset;
    if (typeof val === "object" && val !== null) {
      const T = val.constructor;
      if (T?._isSimpleCData === true) {
        // Python isinstance with the platform aliases (c_long is c_int on
        // Windows): the same class or a subclass; a byte-swapped type is
        // another class.
        if (!isCDataSubtype(T, expected)) throw new TypeError(`incompatible types, ${T.name} instance instead of ${expected.name} instance`);
        if (!pointerValued) return writer(buf, fieldOffset, val.value);
        copyInstance(buf, fieldOffset, T._size, val, 0, fieldType);
        return;
      }
      // Other C data (pointer, array, structure, create_string_buffer, byref)
      // is not a value of this type.
      const name = byrefOwners.has(val) ? "CArgObject" : cdataName(val);
      if (name !== undefined) throw new TypeError(`incompatible types, ${name} instance instead of ${expected.name} instance`);
    }
    writer(buf, fieldOffset, val);
  };
}

const LITTLE_ENDIAN = endianness() === "LE";

/**
 * Python `_other_endian`: the type a SimpleCData field or element has in a
 * byte-swapped layout (`c_int.__ctype_be__` on a little-endian host). 1-byte
 * types other than c_bool are their own swapped type.
 *
 * @param {Function} type - SimpleCData class
 * @returns {Function}
 */
export function swappedScalarType(type) {
  return (LITTLE_ENDIAN ? type.__ctype_be__ : type.__ctype_le__) ?? type;
}

/**
 * Reader and writer of a SimpleCData field or element, in the byte order of
 * its layout. A byte-swapped type (CPython `c_bool.__ctype_be__` stores the
 * byte as an integer) has its own conversion.
 *
 * @param {Function} type - Declared SimpleCData class
 * @param {boolean} swapped - Field of a byte-swapped layout
 * @returns {{reader: Function, writer: Function}}
 */
export function scalarAccessors(type, swapped) {
  if (!swapped) return { reader: type._reader, writer: type._writer };
  const other = swappedScalarType(type);
  if (other !== type && other._swapped_ === true) return { reader: other._reader, writer: other._writer };
  return { reader: type._readerBE ?? type._reader, writer: type._writerBE ?? type._writer };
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
  const def = value._structDef;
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

/**
 * The anonymous fields in promotion order (CPython MakeAnonFields): those not
 * named by `_anonymous_` (inherited, or declared by struct()/union()) in
 * declaration order, then the `_anonymous_` names in their listed order, so
 * a later entry's promotion replaces an earlier one.
 *
 * @param {Array} fieldDefs - Normalized field descriptors
 * @param {string[]} [order] - The class `_anonymous_` names
 * @returns {Array} Anonymous field descriptors
 */
export function anonymousFieldsInOrder(fieldDefs, order) {
  const anonymous = fieldDefs.filter((field) => field.isAnonymous === true && Array.isArray(field.type?.fields));
  if (order === undefined || order.length === 0) return anonymous;
  const listed = [];
  for (const name of order) {
    const field = anonymous.find((f) => f.name === name);
    if (field !== undefined) listed.push(field);
  }
  return [...anonymous.filter((field) => !order.includes(field.name)), ...listed];
}

/**
 * Fields promoted by `_anonymous_`, as CPython MakeAnonFields: each field of
 * an anonymous field's type in declaration order, recursing into the nested
 * anonymous fields instead of promoting them; a later promotion of a name
 * replaces an earlier one. An `_anonymous_` name that an earlier promotion
 * replaced with a field of a simple type raises CPython's AttributeError.
 *
 * @param {Array} fieldDefs - Normalized field descriptors
 * @param {string[]} [order] - The class `_anonymous_` names
 * @returns {Map<string, Object>} Promoted name → outer anonymous field
 */
export function promotedFields(fieldDefs, order) {
  const owners = new Map();
  const promoted = new Map();
  const promote = (owner, fields) => {
    for (const sub of fields) {
      if (sub.isAnonymous === true && Array.isArray(sub.type?.fields)) promote(owner, sub.type.fields);
      else {
        owners.set(sub.name, owner);
        promoted.set(sub.name, sub);
      }
    }
  };
  for (const field of anonymousFieldsInOrder(fieldDefs, order)) {
    const replaced = promoted.get(field.name);
    if (replaced !== undefined && order?.includes(field.name) && !Array.isArray(replaced.type?.fields)) {
      throw new AttributeError(`type object '${ctypesTypeName(replaced.type)}' has no attribute '_fields_'`);
    }
    promote(field, field.type.fields);
  }
  return owners;
}

/**
 * Fields given to struct() / union(): `[name, type]` pairs in declaration
 * order (Structure._fieldMap; an object would put integer-like names such as
 * "1" first), a Map or a `{ name: type }` object.
 *
 * @param {Array|Map|Object} fields - Field declarations
 * @returns {Array} `[name, type]` pairs
 */
export function fieldEntries(fields) {
  if (Array.isArray(fields)) return fields;
  if (fields instanceof Map) return [...fields];
  return Object.entries(fields);
}

/**
 * Fields of a value used as "name → value" map: a struct/union instance (its
 * fields are accessors of its class, not own properties) becomes the object
 * of its fields, any other value is returned as is.
 *
 * @param {*} value - Plain object or instance
 * @returns {*} Object whose own properties are the fields
 */
export function fieldsOf(value) {
  if (value !== null && typeof value === "object" && Buffer.isBuffer(value._buffer) && typeof value.toObject === "function") {
    return value.toObject();
  }
  return value;
}

const isLittleEndian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
let lastDataViewAb = null;
let lastDataView = null;

function dataViewFor(bytes) {
  const ab = bytes.buffer;
  if (ab !== lastDataViewAb) {
    lastDataViewAb = ab;
    lastDataView = new DataView(ab);
  }
  return lastDataView;
}

/**
 * Returns `bytes` as a Node.js `Buffer` sharing the same backing `ArrayBuffer`
 * and byte range (no-op when `bytes` is already a `Buffer`).
 *
 * @param {Uint8Array} bytes
 * @returns {Buffer}
 */
export function ensureBuffer(bytes) {
  return Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/**
 * Direct little-endian scalar reader operating on any `Uint8Array` (including
 * pooled callback snapshots) without materializing a `Buffer`, or `null` when
 * the type requires the generic reader.
 *
 * @param {Function} type - Built-in SimpleCData class
 * @returns {((bytes: Uint8Array, offset: number) => number | bigint | boolean) | null}
 */
export function directBytesReader(type) {
  if (!isLittleEndian) return null;
  if (type._isBoolean === true) return (b, off) => b[off] !== 0;
  if (type._isPointerValued === true || type._charKind !== undefined) return null;
  const size = type._size;
  const signed = type._signed === true;
  if (type.name === "c_float") return (b, off) => dataViewFor(b).getFloat32(b.byteOffset + off, true);
  if (type.name === "c_double") return (b, off) => dataViewFor(b).getFloat64(b.byteOffset + off, true);
  if (size === 1) return signed ? (b, off) => (b[off] << 24) >> 24 : (b, off) => b[off];
  if (size === 2) return signed ? (b, off) => ((b[off] | (b[off + 1] << 8)) << 16) >> 16 : (b, off) => b[off] | (b[off + 1] << 8);
  if (size === 4) return signed ? (b, off) => b[off] | (b[off + 1] << 8) | (b[off + 2] << 16) | (b[off + 3] << 24) : (b, off) => (b[off] | (b[off + 1] << 8) | (b[off + 2] << 16) | (b[off + 3] << 24)) >>> 0;
  if (size === 8) return signed ? (b, off) => dataViewFor(b).getBigInt64(b.byteOffset + off, true) : (b, off) => dataViewFor(b).getBigUint64(b.byteOffset + off, true);
  return null;
}

function isPlainObject(value) {
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

const setBytes = Uint8Array.prototype.set;
const copyBytes = Buffer.prototype.copy;

// True when values of `type` can store an address whose owner is kept alive
// (pointers, pointer-valued scalars, function pointers), also nested.
const holdsReferencesCache = new WeakMap();
function holdsReferences(type) {
  if (type === null || (typeof type !== "object" && typeof type !== "function")) return false;
  let result = holdsReferencesCache.get(type);
  if (result !== undefined) return result;
  holdsReferencesCache.set(type, true); // recursive layouts: assume references
  if (type._isArrayType === true) result = holdsReferences(type.elementType);
  else if (type._isSimpleCData === true) result = type._isPointerValued === true;
  else if (Array.isArray(type.fields)) result = type.fields.some((field) => field.isPointer === true || holdsReferences(field.type));
  else result = true;
  holdsReferencesCache.set(type, result);
  return result;
}

// Copy a value built in `scratch` into the target (atomic tuple and named
// assignments): plain bytes need no reference bookkeeping.
function commitScratch(buf, offset, size, scratch, type) {
  if (holdsReferences(type)) {
    copyInstance(buf, offset, size, scratch, 0, type);
    return;
  }
  setBytes.call(buf, scratch, offset);
  clearKeepAlives(buf, offset, size);
  if (mirrorsActive) flush(buf, offset, size);
}

/**
 * Write a nested struct/union field (or struct array element) as Python
 * ctypes: an instance of the field's class (struct()/union() fields: an
 * instance of the same definition) is copied; a tuple (JS Array) builds a
 * new value from its positional fields. Node.js extension: a plain object
 * updates the named fields. Tuples and plain objects are written to a copy
 * first, so a failing element leaves the field unchanged. Raw bytes and other
 * C data are a TypeError (use `from_buffer` to view bytes as a structure).
 *
 * @param {Buffer} buf - Target buffer
 * @param {{offset: number, size: number, type: Object, cls?: Function}} field - Field or element
 * @param {*} value - Assigned value
 */
export function writeNestedField(buf, field, value) {
  const { offset, size, type: def, cls } = field;
  if (value !== null && typeof value === "object") {
    if (cls !== undefined ? value instanceof cls : value._structDef === def) {
      copyInstance(buf, offset, size, value, 0, def);
      return;
    }
    const expected = cls !== undefined ? cls.name : def.isUnion ? "union" : "struct";
    if (Array.isArray(value)) {
      const nestedFields = def.fields;
      const scratch = Buffer.alloc(size);
      // Python checks each value before the count.
      const n = Math.min(value.length, nestedFields.length);
      for (let i = 0; i < n; i++) def.set(scratch, nestedFields[i].name, value[i]);
      if (value.length > nestedFields.length) throw new TypeError("too many initializers");
      commitScratch(buf, offset, size, scratch, def);
      return;
    }
    const name = cdataName(value);
    if (name !== undefined) throw new TypeError(`incompatible types, ${name} instance instead of ${expected} instance`);
    if (isPlainObject(value)) {
      // Plain bytes (no pointers to keep alive) copy with one memcpy from a
      // transient (pooled) Buffer; others copy their references too.
      let scratch;
      if (holdsReferences(def)) {
        scratch = Buffer.alloc(size);
        copyInstance(scratch, 0, size, buf, offset, def);
      } else {
        if (mirrorsActive) refresh(buf, offset, size);
        scratch = Buffer.allocUnsafe(size);
        copyBytes.call(buf, scratch, 0, offset, offset + size);
      }
      for (const key of Object.keys(value)) def.set(scratch, key, value[key]);
      commitScratch(buf, offset, size, scratch, def);
      return;
    }
    throw new TypeError(`expected ${expected} instance, got ${parameterTypeName(value)}`);
  }
  throw new TypeError(`expected ${cls?.name ?? (def.isUnion ? "union" : "struct")} instance, got ${parameterTypeName(value)}`);
}

// Python: array types are cached by (element, length), so c_long * 3 is
// c_int * 3 where c_long is c_int, and the c_int * 3 field of a big-endian
// structure is c_int.__ctype_be__ * 3 (`_type_` is the swapped element).
// An `Array` subclass is its own class: an instance of it or of a subclass
// (`isinstance`; not for element types, compared as classes).
function sameArrayType(actual, expected, subclasses = true) {
  if (actual === expected) return true;
  if (!arrayClassMatches(actual, expected, subclasses)) return false;
  if (actual.length !== expected.length) return false;
  const a = actual._type_;
  const e = expected._type_;
  if (a === e || sameCDataType(a, e)) return true;
  return a?._isArrayType === true && e?._isArrayType === true && sameArrayType(a, e, false);
}

/**
 * Write an array field of a struct/union, or an element of an array of
 * arrays, as Python ctypes. A `c_char * n` field takes bytes (a Buffer or
 * Uint8Array) or a string, a `c_wchar * n` field a string. Other array fields and all array
 * elements take an instance of the same array type (copied) or a tuple (JS
 * Array; missing trailing elements are zero), written to a copy first so a
 * failing element leaves the target unchanged.
 *
 * @param {Buffer} buf - Target buffer
 * @param {{offset: number, size: number, type: Function}} field - Field or element
 * @param {*} value - Assigned value
 * @param {boolean} [isElement=false] - true for an element of an array of arrays
 */
export function writeArrayField(buf, field, value, isElement = false) {
  const { offset, size, type } = field;
  const charKind = type._charKind;
  if (charKind !== undefined && !isElement) {
    if (typeof value === "string" || (charKind === "char" && value instanceof Uint8Array && cdataName(value) === undefined && !byrefOwners.has(value))) {
      // Python (s_set): a c_char field takes the bytes up to the first NUL,
      // and a terminating NUL when there is room.
      if (charKind === "char") {
        const end = typeof value === "string" ? value.indexOf("\0") : value.indexOf(0);
        if (end !== -1) value = typeof value === "string" ? value.slice(0, end) : value.subarray(0, end);
      }
      type.setValue(buf.subarray(offset, offset + size), value, (len, max) => `${charKind === "char" ? "bytes" : "string"} too long (${len}, maximum length ${max})`);
      return;
    }
    throw new TypeError(charKind === "char" ? `expected bytes, ${parameterTypeName(value)} found` : `unicode string expected instead of ${parameterTypeName(value)} instance`);
  }
  if (value !== null && typeof value === "object") {
    const actual = value._arrayType;
    // A create_string_buffer / create_unicode_buffer result is an array of
    // c_char / c_wchar: the same type when its length matches (Python).
    if (actual !== undefined ? sameArrayType(actual, type) : charKind !== undefined && ArrayBuffer.isView(value) && value._charKind === charKind && value.byteLength === size) {
      copyInstance(buf, offset, size, value, 0, type);
      return;
    }
    if (Array.isArray(value)) {
      // Already the array view class: wrap() adds no second view. An extra
      // value is "invalid index" after the previous ones are checked (Python).
      const scratch = new AggregateBytes(size);
      const wrapped = type.wrap(scratch);
      for (let i = 0; i < value.length; i++) wrapped[i] = value[i];
      commitScratch(buf, offset, size, scratch, type);
      return;
    }
    const name = cdataName(value);
    if (name !== undefined) throw new TypeError(`incompatible types, ${name} instance instead of ${type.name} instance`);
  }
  throw new TypeError(`expected ${type.name} instance, got ${parameterTypeName(value)}`);
}

/**
 * Python ctypes `_other_endian`: a field of a byte-swapped (BigEndian on a
 * little-endian host) structure or union needs a type with a swapped form.
 * Integers, floats, 1-byte types, arrays of them and nested structures do;
 * pointers, function pointers, `c_void_p`/`c_char_p`/`c_wchar_p`, `c_wchar`
 * and custom types without big-endian accessors do not.
 *
 * @param {*} type - Declared field type
 * @throws {TypeError} "This type does not support other endian"
 */
export function checkOtherEndian(type) {
  let t = type;
  while ((typeof t === "function" || typeof t === "object") && t !== null && t._isArrayType === true) t = t.elementType;
  if (t !== null && typeof t === "object" && t._isBitField === true) t = t.baseType;
  if (typeof t === "function" && t._isSimpleCData === true) {
    if (t._isPointerValued !== true && t._charKind !== "wchar" && (t._size === 1 || (typeof t._readerBE === "function" && typeof t._writerBE === "function"))) return;
  } else if ((typeof t === "function" && typeof t._buildStruct === "function") || (typeof t === "object" && t !== null && (t._isStructType === true || (t.anonymous === true && t.type !== undefined)))) {
    return;
  }
  throw new TypeError(`This type does not support other endian: ${pythonClassRepr(t)}`);
}

// Python repr of a ctypes class in messages: the types of the ctypes module
// are qualified (<class 'ctypes.c_void_p'>), application classes are not.
function pythonClassRepr(type) {
  const prototype = type?._isFuncPtrField === true ? type._pointerTo : type;
  if (typeof prototype === "function" && prototype._isFuncPtr === true) {
    const name = prototype.name || "CFunctionType";
    return `<class 'ctypes.${name === "WinFunctionType" ? "WINFUNCTYPE" : "CFUNCTYPE"}.<locals>.${name}'>`;
  }
  const qualified = (type?._pointerTo !== undefined && type?._isStructType !== true) || (typeof type === "function" && type._isSimpleCData === true && !isScalarSubclass(type));
  if (type?._isVariantBool === true) return "<class 'ctypes.wintypes.VARIANT_BOOL'>";
  return `<class '${qualified ? "ctypes." : ""}${ctypesTypeName(type)}'>`;
}

// Python: a NULL POINTER(T) field is falsy; in JS it is `null`. Otherwise a
// POINTER(T) instance over the slot itself, as CPython's field getter: it
// follows later writes of the slot, and pointer(s.p) / addressof refer to the
// slot memory. A function pointer field is a callable at the address.
export function pointerOrNull(ptrType, address, buf, offset) {
  // pointerOwner also drops the owner of a slot that C has changed (or cleared).
  const owner = pointerOwner(buf, offset, address);
  if (address === 0n) return null;
  const fromSlot = ptrType._fromSlot;
  if (fromSlot !== undefined) return fromSlot(buf.subarray(offset, offset + ptrType.size), owner);
  return ptrType.fromAddress(address, owner);
}

/**
 * Pre-compiles `fieldReaders` and `fieldWriters` (null-prototype objects for
 * monomorphic V8 inline caches) for bitfield, pointer and primitive fields of
 * a struct or union definition.
 *
 * @param {Array} fieldDefs - Normalized field descriptors from `declareFields`
 * @param {Object} native - Native module (for `POINTER_SIZE`)
 * @param {Object} [options]
 * @param {boolean} [options.clearKeepAlivesOnScalarWrite=false] - Clear overlapping pointer owners on scalar writes (unions)
 * @returns {{ fieldReaders: Object, fieldWriters: Object }}
 */
export function compileFieldAccessors(fieldDefs, native, { clearKeepAlivesOnScalarWrite = false } = {}) {
  const fieldReaders = Object.create(null);
  const fieldWriters = Object.create(null);
  const is64 = native.POINTER_SIZE === 8;

  for (const field of fieldDefs) {
    if (field.isNested || field.isArray) continue;
    const offset = field.offset;
    const name = field.name;

    if (field.isBitField) {
      // Python: the bit field of a byte-swapped layout has the swapped type
      // (c_bool_be is an unsigned integer); an explicitly swapped type
      // (c_int.__ctype_be__) keeps its byte order in any layout.
      const bitType = field.swapped === true && field.type?._isSimpleCData === true ? swappedScalarType(field.type) : field.type;
      const { read, write } = bitFieldAccessors({
        offset,
        baseSize: field.baseSize,
        bitOffset: field.bitOffset,
        bitSize: field.bitSize,
        signed: bitType?._signed === true,
        bigEndian: field.swapped === true || bitType?._swapped_ === true ? LITTLE_ENDIAN : !LITTLE_ENDIAN,
        boolean: bitType?._isBoolean === true,
        variantBool: bitType?._isVariantBool === true,
      });
      field.readBits = read;
      field.writeBits = simpleFieldWriter(field.type, (buf, bitOffset, value) => write(buf, value), 0, field.swapped === true);
      // CPython: the bit field of a simple-type subclass is an instance over
      // the whole storage unit (PyCData_FromBaseObj), not the bits' value.
      const viewType = field.swapped === true && isScalarSubclass(field.type) ? swappedScalarType(field.type) : field.type;
      fieldReaders[name] = isScalarSubclass(viewType) ? (buf) => scalarView(viewType, buf.subarray(offset, offset + field.baseSize)) : read;
      fieldWriters[name] = field.writeBits;
      continue;
    }

    if (field.isPointer) {
      // Swapped layouts reject pointer fields (checkOtherEndian), as Python.
      const ptrType = field.type;
      if (is64) {
        fieldReaders[name] = (buf) => pointerOrNull(ptrType, buf.readBigUInt64LE(offset), buf, offset);
        fieldWriters[name] = (buf, val) => {
          writePointerField(buf, offset, val, 8, false, ptrType);
        };
      } else {
        fieldReaders[name] = (buf) => pointerOrNull(ptrType, BigInt(buf.readUInt32LE(offset)), buf, offset);
        fieldWriters[name] = (buf, val) => {
          writePointerField(buf, offset, val, 4, false, ptrType);
        };
      }
      continue;
    }

    const fieldType = field.type;
    if (fieldType && fieldType._isSimpleCData) {
      const accessors = scalarAccessors(fieldType, field.swapped === true);
      // A subclass field of a byte-swapped layout reads instances of its
      // swapped type (CPython: MyInt in a BigEndianStructure is MyInt_be).
      const swappedType = field.swapped === true && isScalarSubclass(fieldType) ? swappedScalarType(fieldType) : fieldType;
      const reader = swappedType !== fieldType && isScalarSubclass(swappedType) ? scalarReader(swappedType, accessors.reader) : scalarReader(fieldType, accessors.reader, field.swapped);
      const writer = accessors.writer;
      if (reader && writer) {
        fieldReaders[name] = (buf) => reader(buf, offset);
        const write = simpleFieldWriter(fieldType, writer, offset, field.swapped === true);
        fieldWriters[name] =
          clearKeepAlivesOnScalarWrite && !fieldType._isPointerValued
            ? (buf, value) => {
                write(buf, value);
                clearKeepAlives(buf, offset, fieldType._size);
              }
            : write;
      }
    }
  }

  return { fieldReaders, fieldWriters };
}
