/** Field declarations, accessors and value assignment for aggregate types. */
import { swappedScalarType, LITTLE_ENDIAN, scalarAccessors } from "../scalars/scalar-io.js";
import { isCDataSubtype, arrayClassMatches, sameCDataType, isScalarSubclass, scalarView, scalarReader } from "../scalars/scalar-protocol.js";
import { copyInstance, clearKeepAlives } from "../../memory/ownership.js";
import { byrefOwners, structLayout } from "../../protocol/brands.js";
import { cdataName, parameterTypeName } from "../../protocol/type-names.js";
import { mirrorsActive, flush, refresh } from "../../memory/mirror.js";
import { AggregateBytes } from "./aggregate-bytes.js";
import { bitFieldAccessors } from "./bitfield.js";
import { pointerOrNull, writePointerField } from "../pointers/pointer-field.js";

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
    if (cls !== undefined ? value instanceof cls : value[structLayout] === def) {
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
