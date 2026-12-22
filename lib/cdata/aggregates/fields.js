/** Resolve aggregate field declarations before compiling their accessors or ABI descriptors. */
import { AttributeError } from "../../protocol/errors.js";
import { ctypesTypeName } from "../../protocol/type-names.js";
import { isScalarSubclass } from "../scalars/scalar-protocol.js";
import { funcPtrFieldType } from "../pointers/pointer-field.js";
import { isGccLayout, computeLayout } from "./layout.js";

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
function fieldsOf(value) {
  if (value !== null && typeof value === "object" && Buffer.isBuffer(value._buffer) && typeof value.toObject === "function") {
    return value.toObject();
  }
  return value;
}

export function fromObject(buf, obj) {
  for (const [key, value] of Object.entries(fieldsOf(obj))) {
    if (this.fieldMap.has(key) || this.anonymousFieldNames[key] === true) this.set(buf, key, value);
  }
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

function nestedField(name, type, cls, anonymous, isStruct) {
  const field = { name, type };
  if (anonymous || cls !== undefined) field.cls = cls;
  // `fields` is public: unions enumerate the kind flags before size/alignment.
  if (!isStruct) {
    field.isNested = true;
    if (anonymous) field.isAnonymous = true;
  }
  field.size = type.size;
  field.alignment = type.alignment;
  if (isStruct) {
    field.isNested = true;
    if (anonymous) field.isAnonymous = true;
  }
  return field;
}

function bitField(name, declaration, native, isStruct) {
  if (isStruct) {
    const { baseType, bits, baseSize } = declaration;
    return { name, type: baseType, size: 0, alignment: Math.min(baseSize, native.POINTER_SIZE), isBitField: true, bitSize: bits, baseSize };
  }
  const size = declaration.baseSize;
  const alignment = Math.min(size, native.POINTER_SIZE);
  const bitSize = declaration.bits;
  const baseSize = declaration.baseSize;
  return { name, type: declaration.baseType, isBitField: true, bitSize, baseSize, size, alignment };
}

function arrayField(name, declaration, { isStruct, swapped, sizeof, native }) {
  const type = swapped ? (declaration._swappedType ?? declaration) : declaration;
  if (isStruct) {
    const elementSize = sizeof(type.elementType);
    const alignment = typeof type.getAlignment === "function" ? type.getAlignment() : Math.min(elementSize, native.POINTER_SIZE);
    return { name, type, size: type.getSize(), alignment, isArray: true };
  }
  // Union views use the swapped type, but their layout comes from the declaration.
  const size = declaration.getSize();
  const alignment = typeof declaration.getAlignment === "function" ? declaration.getAlignment() : Math.min(sizeof(declaration.elementType), native.POINTER_SIZE);
  return { name, type, isArray: true, size, alignment };
}

function pointerType(type) {
  return typeof type === "function" && type._isFuncPtr === true ? funcPtrFieldType(type) : type;
}

function describeField(name, type, context) {
  const { isStruct, swapped, native, _isStruct, _isArrayType, _isBitField } = context;
  if (swapped) checkOtherEndian(type);
  if (typeof type === "object" && type !== null && type.anonymous === true && type.type) {
    let { type: def, cls } = type;
    if (typeof def === "function" && typeof def._buildStruct === "function") {
      cls = def;
      def = def._finalizeFields();
    }
    if (def === null || typeof def !== "object" || !Array.isArray(def.fields)) throw new TypeError(`anonymous field "${name}" must be a structure or union`);
    return nestedField(name, def, cls, true, isStruct);
  }
  // Structs recognize bitfields before nested/array protocols, unions after them.
  if (isStruct && _isBitField(type)) return bitField(name, type, native, true);
  // Structure or Union class (separate hierarchies, as in Python).
  const isClass = typeof type === "function" && typeof type._buildStruct === "function" && typeof type._finalizeFields === "function";
  if (isClass || _isStruct(type)) {
    return nestedField(name, isClass ? type._finalizeFields() : type, isClass ? type : undefined, false, isStruct);
  }
  if (_isArrayType(type)) return arrayField(name, type, context);
  if (!isStruct && _isBitField(type)) return bitField(name, type, native, false);
  if (((typeof type === "object" || typeof type === "function") && type !== null && type._pointerTo !== undefined) || (typeof type === "function" && type._isFuncPtr === true)) {
    if (isStruct) return { name, type: pointerType(type), size: native.POINTER_SIZE, alignment: native.POINTER_SIZE, isPointer: true };
    const size = native.POINTER_SIZE;
    const alignment = native.POINTER_SIZE;
    return { name, type: pointerType(type), isPointer: true, size, alignment };
  }
  if (!(typeof type === "function" && type._isSimpleCData)) throw new TypeError(`${isStruct ? "struct" : "union"} field "${name}": type must be a SimpleCData class, struct, union, or array`);
  const size = type._size;
  // `_alignment`: a type aligned beyond min(size, pointer size) (c_longdouble on 64-bit Linux).
  return { name, type, size, alignment: type._alignment ?? Math.min(isStruct ? type._size : size, native.POINTER_SIZE) };
}

export function declareFields(fields, options, context) {
  const { isStruct, pack, swapped } = context;
  const gccLayout = isGccLayout(options.layout, pack, options.pack != null || options.packed === true);
  const base = options.base ?? null;
  // Python: `_anonymous_` of a subclass may name a field of its base.
  const inheritedAnonymous = options.anonymousBase ?? [];
  const fieldDefs = base
    ? base.fields.map((f) => {
        if (!inheritedAnonymous.includes(f.name) || f.isAnonymous) return { ...f };
        if (!f.isNested || !Array.isArray(f.type?.fields)) throw new AttributeError(`type object '${ctypesTypeName(f.type)}' has no attribute '_fields_'`);
        return { ...f, isAnonymous: true };
      })
    : [];
  const names = new Set(fieldDefs.map((f) => f.name));
  const own = [];
  for (const [name, type] of fieldEntries(fields)) {
    if (isStruct && (typeof name !== "string" || (!Array.isArray(fields) && !(fields instanceof Map) && name.trim().length === 0))) throw new TypeError("Field name must be a non-empty string");
    if (names.has(name)) throw new TypeError(`Duplicate field name: ${name}`);
    names.add(name);
    own.push(describeField(name, type, context));
  }

  const layout = computeLayout(
    own.map((f) => (f.isBitField ? { name: f.name, size: f.baseSize, align: f.alignment, bitSize: f.bitSize } : { name: f.name, size: f.size, align: f.alignment })),
    { isStruct, gccLayout, pack, align: options.align ?? 1, base, bigEndian: swapped },
  );
  own.forEach((f, i) => {
    f.offset = layout.offsets[i].offset;
    if (f.isBitField) f.bitOffset = layout.offsets[i].bitOffset;
    f.naturalAlignment = f.alignment;
    if (pack) f.alignment = Math.min(f.alignment, pack);
    f.swapped = swapped;
    fieldDefs.push(f);
  });
  const fieldMap = new Map();
  for (const field of fieldDefs) fieldMap.set(field.name, field);
  return { base, fieldDefs, fieldMap, size: layout.size, alignment: layout.alignment };
}
// Python repr of a class rejected in a swapped aggregate: ctypes types are qualified, application classes are not.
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
