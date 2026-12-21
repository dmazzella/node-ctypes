/**
 * @file union-factory.js
 * @module cdata/aggregates/union-factory
 * @description Union type definition implementation for C-style unions.
 *
 * This module provides Python ctypes-compatible union types where all fields
 * share the same memory location (offset 0). The union size is the maximum
 * size of all fields, with proper alignment.
 *
 * **Python ctypes Compatibility**:
 * Similar to Python's `ctypes.Union` class with `_fields_` definition.
 *
 * @example Basic union
 * ```javascript
 * import { union, c_int32, c_float } from 'node-ctypes';
 *
 * const Value = union({
 *   asInt: c_int32,
 *   asFloat: c_float
 * });
 *
 * const val = Value.create();
 * val.asInt = 0x3F800000;
 * console.log(val.asFloat); // 1.0 (same memory, different interpretation)
 * ```
 *
 * @example Union with nested types
 * ```javascript
 * const Data = union({
 *   bytes: array(c_uint8, 8),
 *   int64: c_int64,
 *   floats: array(c_float, 2)
 * });
 * ```
 */
import { normalizePack } from "./layout.js";
import { declareFields, promotedFields, fromObject } from "./fields.js";
import { compileFieldAccessors, writeNestedField, writeArrayField } from "./field-access.js";
import { AggregateBytes, aggregateView } from "./aggregate-bytes.js";
import { buildWrapper } from "./wrap.js";
import { AttributeError } from "../../protocol/errors.js";
import { registerForeignMemory } from "../../memory/ownership.js";
import { kFromBytes } from "./Structure.js";
import { isMirror, syncDefinition } from "../../memory/mirror.js";
import { readArrayField } from "./array.js";
import { writePointerField } from "../pointer-field.js";
import { structGetters } from "../../protocol/brands.js";

/**
 * Creates a union type definition where all fields share offset 0.
 *
 * Returns a union definition object with methods to create instances,
 * read/write fields, and convert to/from JavaScript objects. All fields
 * in a union share the same memory location.
 *
 * **Python ctypes Compatibility**:
 * Similar to Python's `Union` class with `_fields_` attribute.
 *
 * @param {Object} fields - Field definitions { name: type, ... }
 * @param {Function} sizeof - sizeof function reference
 * @param {Function} alloc - alloc function reference
 * @param {Function} readValue - readValue function reference
 * @param {Function} writeValue - writeValue function reference
 * @param {Function} _isStruct - _isStruct function reference
 * @param {Function} _isArrayType - _isArrayType function reference
 * @param {Function} _isBitField - _isBitField function reference
 * @param {Function} Structure - Structure class reference
 * @param {Function} Union - Union class reference
 * @param {Object} native - Native module reference
 * @returns {Object} Union definition with create, get, set, toObject methods
 * @throws {TypeError} If field types are invalid
 *
 * @example Create union with different interpretations
 * ```javascript
 * const Value = union({
 *   asInt: c_int32,
 *   asFloat: c_float,
 *   bytes: array(c_uint8, 4)
 * });
 *
 * const val = Value.create({ asInt: 1065353216 });
 * console.log(val.asFloat); // 1.0
 * console.log([...val.bytes]); // [0, 0, 128, 63]
 * ```
 *
 * @example Union with structs
 * ```javascript
 * class Point extends Structure {
 *   static _fields_ = [['x', c_int32], ['y', c_int32]];
 * }
 *
 * const Variant = union({
 *   point: Point,
 *   int64: c_int64
 * });
 * ```
 */
export function union(fields, options, sizeof, alloc, readValue, writeValue, _isStruct, _isArrayType, _isBitField, Structure, Union, native) {
  // Backward-compat: legacy positional signature (fields, sizeof, alloc, ...)
  // had `options` missing. Detect that shape and shift arguments.
  if (typeof options === "function") {
    native = Union;
    Union = Structure;
    Structure = _isBitField;
    _isBitField = _isArrayType;
    _isArrayType = _isStruct;
    _isStruct = writeValue;
    writeValue = readValue;
    readValue = alloc;
    alloc = sizeof;
    sizeof = options;
    options = {};
  }
  options = options || {};
  const swapped = options.swapped === true;
  // Python _pack_: `pack` alone, or `packed: true` (= pack 1).
  const packValue = normalizePack(options.pack ?? (options.packed ? 1 : 0));
  const { base, fieldDefs, fieldMap, size: maxSize, alignment: maxAlignment } = declareFields(fields, options, { isStruct: false, pack: packValue, swapped, sizeof, _isStruct, _isArrayType, _isBitField, native });

  const mayKeepObjects = fieldDefs.some((field) => field.isPointer || field.type?._isPointerValued || field.isNested || field.isArray);
  const { fieldReaders, fieldWriters } = compileFieldAccessors(fieldDefs, native, { clearKeepAlivesOnScalarWrite: mayKeepObjects });

  // Fields reachable through the _anonymous_ fields (also nested ones).
  const anonymousOwner = promotedFields(fieldDefs, options.anonymousOrder);
  const anonymousFieldNames = Object.create(null);
  for (const name of anonymousOwner.keys()) anonymousFieldNames[name] = true;
  // Python: a field promoted by `_anonymous_` replaces an outer field of the
  // same name, the anonymous field itself included.
  let anonymousClash;
  for (const field of fieldDefs) {
    if (anonymousFieldNames[field.name] === true) {
      (anonymousClash ??= new Set()).add(field.name);
      delete fieldReaders[field.name];
      delete fieldWriters[field.name];
    }
  }
  const lookupField = anonymousClash === undefined ? (name) => fieldMap.get(name) : (name) => (anonymousClash.has(name) ? undefined : fieldMap.get(name));
  const anonymousView = (buf, fieldName) => {
    const owner = anonymousOwner.get(fieldName);
    return owner === undefined ? undefined : { def: owner.type, buf: buf.subarray(owner.offset, owner.offset + owner.size) };
  };

  const unionDef = {
    size: maxSize,
    alignment: maxAlignment,
    fields: fieldDefs,
    fieldMap,
    fieldReaders,
    fieldWriters,
    anonymousFieldNames,
    anonymousClash,
    anonymousOrder: options.anonymousOrder,
    isUnion: true,
    swapped,
    base, // definition of the base union (its fields come first in `fields`)
    _isStructType: true, // For compatibility with _isStruct()

    create(values = {}) {
      const buf = new AggregateBytes(maxSize);
      // Precompiled writers unless `set` was replaced (it then sees every field).
      const writers = unionDef.set === defaultSet ? fieldWriters : undefined;
      for (const field of fieldDefs) {
        const name = field.name;
        // A name replaced by a promoted field is written below.
        if (anonymousClash?.has(name)) continue;
        if (!Object.hasOwn(values, name)) continue;
        if (writers === undefined) {
          if (values[name] !== undefined) unionDef.set(buf, name, values[name]);
          continue;
        }
        const value = values[name];
        if (value === undefined) continue;
        const write = writers[name];
        if (write !== undefined) write(buf, value);
        else unionDef.set(buf, name, value);
      }

      for (const name of anonymousOwner.keys()) {
        if (Object.hasOwn(values, name) && values[name] !== undefined) {
          unionDef.set(buf, name, values[name]);
        }
      }

      // As in Python, the fields of _anonymous_ are reachable from the instance.
      return new Proxy(buf, (unionDef._createHandler ??= buildWrapper(unionDef, { instanceTag: "UnionInstance", exposeAnonymous: true })));
    },

    get(bufOrObj, fieldName, owner) {
      // Supports both a buffer and an object wrapper
      let buf;
      if (Buffer.isBuffer(bufOrObj)) {
        // A struct()/union()/array instance is a Proxy that passes isBuffer: use its bytes.
        buf = bufOrObj._buffer ?? bufOrObj;
      } else if (bufOrObj && bufOrObj._buffer) {
        // Object wrapper - direct property access
        return bufOrObj[fieldName];
      } else {
        throw new TypeError("Expected Buffer or union instance");
      }

      // O(1) lookup with Map
      const field = lookupField(fieldName);
      if (!field) {
        const view = anonymousView(buf, fieldName);
        if (view === undefined) throw new AttributeError(`Unknown field: ${fieldName}`);
        return view.def.get(view.buf, fieldName, owner);
      }

      // Bit field
      if (field.isBitField) {
        return field.readBits(buf);
      }

      // Nested struct
      if (field.isNested) {
        // A live view of caller memory (no owning instance): bounded to it.
        if (owner === undefined) registerForeignMemory(buf);
        // Structure/Union class: return a live instance over the same bytes (Python).
        if (field.cls !== undefined) return field.cls[kFromBytes](buf.subarray(field.offset, field.offset + field.size), owner);
        const nestedBuf = aggregateView(buf, field.offset, field.size);
        if (field.type.create) {
          const handler = isMirror(nestedBuf)
            ? (field._mirroredHandler ??= buildWrapper(field.type, { instanceTag: "NestedUnionInstance", exposeAnonymous: true, mirrored: true }))
            : (field._nestedHandler ??= buildWrapper(field.type, { instanceTag: "NestedUnionInstance", exposeAnonymous: true, mirrored: false }));
          return new Proxy(nestedBuf, handler);
        }
        return field.type.toObject(nestedBuf);
      }

      // Array (Python: c_char * n / c_wchar * n read as a string)
      if (field.isArray) {
        if (owner === undefined && field.type._charKind === undefined) registerForeignMemory(buf);
        const arrayBuf = buf.subarray(field.offset, field.offset + field.size);
        return readArrayField(field.type, arrayBuf, owner);
      }

      // POINTER() field — return PointerInstance
      if (field.isPointer) {
        return fieldReaders[field.name](buf);
      }

      // Base type: same accessor as the fast path (honors the endianness)
      return fieldReaders[field.name](buf);
    },

    set(bufOrObj, fieldName, value) {
      // Supports both a buffer and an object wrapper
      let buf;
      if (Buffer.isBuffer(bufOrObj)) {
        // A struct()/union()/array instance is a Proxy that passes isBuffer: use its bytes.
        buf = bufOrObj._buffer ?? bufOrObj;
      } else if (bufOrObj && bufOrObj._buffer) {
        // Object wrapper - direct property access
        bufOrObj[fieldName] = value;
        return;
      } else {
        throw new TypeError("Expected Buffer or union instance");
      }

      // Lookup with Map
      const field = lookupField(fieldName);
      if (!field) {
        const view = anonymousView(buf, fieldName);
        if (view === undefined) throw new AttributeError(`Unknown field: ${fieldName}`);
        view.def.set(view.buf, fieldName, value);
        return;
      }

      // Bit field
      if (field.isBitField) {
        field.writeBits(buf, value);
        return;
      }

      // Nested struct
      if (field.isNested) {
        writeNestedField(buf, field, value);
        return;
      }

      // Array
      if (field.isArray) {
        writeArrayField(buf, field, value);
        return;
      }

      // POINTER() field — write address
      if (field.isPointer) {
        writePointerField(buf, field.offset, value, native.POINTER_SIZE, false, field.type);
        return;
      }

      // Base type: same accessor as the fast path (honors the endianness)
      fieldWriters[field.name](buf, value);
    },

    toObject(bufOrObj) {
      // Already an object (not a buffer): return it as is
      if (!Buffer.isBuffer(bufOrObj)) {
        if (bufOrObj && bufOrObj._structDef !== undefined && Buffer.isBuffer(bufOrObj._buffer)) {
          bufOrObj = bufOrObj._buffer;
        } else if (bufOrObj && bufOrObj._buffer && bufOrObj._buffer.length === maxSize) {
          return bufOrObj; // Already converted
        } else if (typeof bufOrObj === "object" && bufOrObj !== null) {
          // A plain object: convert it to a union
          const buf = alloc(maxSize);
          for (const [name, value] of Object.entries(bufOrObj)) {
            unionDef.set(buf, name, value);
          }
          return unionDef.toObject(buf);
        } else {
          throw new TypeError("Expected Buffer or union instance");
        }
      }

      const buf = bufOrObj;
      const obj = {};

      // Cache of nested objects (struct/union) to avoid recreating them every time
      const nestedCache = new Map();

      // Add _buffer as a hidden property
      Object.defineProperty(obj, "_buffer", {
        value: buf,
        writable: false,
        enumerable: false,
        configurable: false,
      });

      // For a union, all properties read/write at offset 0
      for (const field of fieldDefs) {
        // Python: a field promoted by `_anonymous_` replaces the outer one of the same name.
        const promoted = anonymousClash?.has(field.name) === true;
        Object.defineProperty(obj, field.name, {
          get() {
            if (promoted) {
              return unionDef.get(buf, field.name);
            } else if (field.isBitField) {
              return field.readBits(buf);
            } else if (field.isNested) {
              // Cache nested objects to avoid recreating them every time
              if (!nestedCache.has(field.name)) {
                const nestedBuf = buf.subarray(0, field.size);
                const nestedObj = field.type.toObject(nestedBuf);
                nestedCache.set(field.name, nestedObj);
              }
              return nestedCache.get(field.name);
            } else if (field.isArray) {
              if (field.type._charKind !== undefined) return field.type.getValue(buf.subarray(0, field.size));
              const wrapped = field.type._wrapView(buf.subarray(0, field.size));
              return [...wrapped];
            } else if (field.isPointer) {
              // Same reader as the field accessor.
              return fieldReaders[field.name](buf);
            } else if (fieldReaders[field.name] !== undefined) {
              return fieldReaders[field.name](buf);
            } else {
              return unionDef.get(buf, field.name);
            }
          },
          set(value) {
            if (promoted) {
              unionDef.set(buf, field.name, value);
            } else if (field.isBitField) {
              field.writeBits(buf, value);
            } else if (field.isNested || field.isArray) {
              unionDef.set(buf, field.name, value);
            } else if (field.isPointer) {
              writePointerField(buf, 0, value, native.POINTER_SIZE, false, field.type);
            } else if (fieldWriters[field.name] !== undefined) {
              fieldWriters[field.name](buf, value);
            } else {
              unionDef.set(buf, field.name, value);
            }
            // All union fields alias offset 0, so any write invalidates cached nested snapshots.
            nestedCache.clear();
          },
          enumerable: true,
          configurable: false,
        });
      }

      return obj;
    },

    fromObject,
  };

  syncDefinition(unionDef);
  const defaultSet = unionDef.set;
  structGetters.set(unionDef, unionDef.get);
  return unionDef;
}
