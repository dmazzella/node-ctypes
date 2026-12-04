/**
 * @file struct.js
 * @module structures/struct
 * @description Struct type definition implementation for C-style structures.
 *
 * This module provides Python ctypes-compatible struct types with proper
 * alignment, padding, nested structures, arrays, and bitfields support.
 *
 * **Python ctypes Compatibility**:
 * Similar to Python's `ctypes.Structure` class with `_fields_` definition.
 *
 * @example Basic struct
 * ```javascript
 * import { struct, c_int32, c_float } from 'node-ctypes';
 *
 * const Point = struct({
 *   x: c_int32,
 *   y: c_int32
 * });
 *
 * const point = Point.create({ x: 10, y: 20 });
 * console.log(point.x, point.y); // 10 20
 * ```
 *
 * @example Struct with nested types and bitfields
 * ```javascript
 * const Header = struct({
 *   magic: c_uint32,
 *   flags: bitfield(c_uint32, 8),
 *   version: bitfield(c_uint32, 8),
 *   reserved: bitfield(c_uint32, 16)
 * });
 * ```
 */

import { endianness } from "node:os";
import { readArrayField } from "./array.js";
import { declareFields } from "./fields.js";
import { normalizePack } from "./layout.js";
import { AggregateBytes, aggregateView, buildWrapper } from "./wrap.js";
import { isMirror, syncDefinition } from "../../memory/mirror.js";
import { allocTransient } from "../../memory/buffer.js";
import { kFromBytes } from "../Structure.js";
import { copyInstance, registerForeignMemory } from "../../memory/ownership.js";
import { compileFieldAccessors, fieldsOf, pointerOrNull, promotedFields, writeArrayField, writeNestedField, writePointerField } from "./common.js";
import { structArgumentFactories, structGetters, structResultReaders } from "../protocol.js";
import { isScalarSubclass } from "../../types/scalar-protocol.js";
import { AttributeError } from "../../platform/errors.js";

const LITTLE_ENDIAN = endianness() === "LE";
const SAFE_IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const hasOwnField = Function.prototype.call.bind(Object.prototype.hasOwnProperty);
const typedArrayProto = Object.getPrototypeOf(Uint8Array.prototype);
const backingBuffer = Function.prototype.call.bind(Object.getOwnPropertyDescriptor(typedArrayProto, "buffer").get);
const byteOffset = Function.prototype.call.bind(Object.getOwnPropertyDescriptor(typedArrayProto, "byteOffset").get);
const allocBytes = Buffer.alloc;

// The eager reader must not call application code while capturing borrowed bytes.
class ResultView extends DataView {}
for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(DataView.prototype))) {
  if (/^(get|set)/.test(key)) Object.defineProperty(ResultView.prototype, key, descriptor);
}
Object.freeze(ResultView.prototype);
const resultView = (bytes, size) => new ResultView(backingBuffer(bytes), byteOffset(bytes), size);

function compiledScalarSpec(field, CType) {
  const { name, offset: off, type } = field;
  if (!Number.isSafeInteger(off) || off < 0 || type._charKind !== undefined || type._isVariantBool === true || !SAFE_IDENTIFIER.test(name) || name === "__proto__" || name in Object.prototype) {
    return null;
  }
  const isSwapped = field.swapped === true || type._swapped_ === true;
  const leStr = (isSwapped ? !LITTLE_ENDIAN : LITTLE_ENDIAN) ? "true" : "false";
  const ctype = type._type;
  const size = type._size;
  switch (ctype) {
    case CType.INT8:
      if (size !== 1) return null;
      return {
        readExpr: `dv.getInt8(${off})`,
        checkExpr: (v) => `typeof ${v} === "number" && (${v} | 0) === ${v}`,
        writeStmt: (v) => `dv.setInt8(${off}, ${v} === undefined ? 0 : ${v});`,
      };
    case CType.UINT8:
      if (size !== 1) return null;
      return {
        readExpr: `dv.getUint8(${off})`,
        checkExpr: (v) => `typeof ${v} === "number" && (${v} | 0) === ${v}`,
        writeStmt: (v) => `dv.setUint8(${off}, ${v} === undefined ? 0 : ${v});`,
      };
    case CType.INT16:
      if (size !== 2) return null;
      return {
        readExpr: `dv.getInt16(${off}, ${leStr})`,
        checkExpr: (v) => `typeof ${v} === "number" && (${v} | 0) === ${v}`,
        writeStmt: (v) => `dv.setInt16(${off}, ${v} === undefined ? 0 : ${v}, ${leStr});`,
      };
    case CType.UINT16:
      if (size !== 2) return null;
      return {
        readExpr: `dv.getUint16(${off}, ${leStr})`,
        checkExpr: (v) => `typeof ${v} === "number" && (${v} | 0) === ${v}`,
        writeStmt: (v) => `dv.setUint16(${off}, ${v} === undefined ? 0 : ${v}, ${leStr});`,
      };
    case CType.INT32:
      if (size !== 4) return null;
      return {
        readExpr: `dv.getInt32(${off}, ${leStr})`,
        checkExpr: (v) => `typeof ${v} === "number" && (${v} | 0) === ${v}`,
        writeStmt: (v) => `dv.setInt32(${off}, ${v} === undefined ? 0 : ${v}, ${leStr});`,
      };
    case CType.UINT32:
      if (size !== 4) return null;
      return {
        readExpr: `dv.getUint32(${off}, ${leStr})`,
        checkExpr: (v) => `typeof ${v} === "number" && (${v} >>> 0) === ${v}`,
        writeStmt: (v) => `dv.setUint32(${off}, ${v} === undefined ? 0 : ${v}, ${leStr});`,
      };
    case CType.FLOAT:
      if (size !== 4) return null;
      return {
        readExpr: `dv.getFloat32(${off}, ${leStr})`,
        checkExpr: (v) => `typeof ${v} === "number"`,
        writeStmt: (v) => `dv.setFloat32(${off}, ${v} === undefined ? 0 : ${v}, ${leStr});`,
      };
    case CType.DOUBLE:
    case CType.LONGDOUBLE:
      if (size !== 8) return null;
      return {
        readExpr: `dv.getFloat64(${off}, ${leStr})`,
        checkExpr: (v) => `typeof ${v} === "number"`,
        writeStmt: (v) => `dv.setFloat64(${off}, ${v} === undefined ? 0 : ${v}, ${leStr});`,
      };
    case CType.BOOL:
      if (size !== 1) return null;
      if (!isSwapped) {
        return {
          readExpr: `dv.getUint8(${off}) !== 0`,
          checkExpr: (v) => `typeof ${v} === "boolean"`,
          writeStmt: (v) => `dv.setUint8(${off}, ${v} ? 1 : 0);`,
        };
      }
      return {
        readExpr: `dv.getUint8(${off})`,
        checkExpr: (v) => `typeof ${v} === "number" && (${v} | 0) === ${v}`,
        writeStmt: (v) => `dv.setUint8(${off}, ${v} === undefined ? 0 : ${v});`,
      };
    case CType.INT64:
    case CType.SSIZE_T:
      if (size !== 8) return null;
      return {
        readExpr: `dv.getBigInt64(${off}, ${leStr})`,
        checkExpr: (v) => `typeof ${v} === "bigint" || (typeof ${v} === "number" && (${v} | 0) === ${v})`,
        writeStmt: (v) =>
          `if (${v} === undefined) { dv.setInt32(${off}, 0, ${leStr}); dv.setInt32(${off + 4}, 0, ${leStr}); } else if (typeof ${v} === "bigint") { dv.setBigInt64(${off}, ${v}, ${leStr}); } else { dv.setInt32(${leStr === "true" ? off : off + 4}, ${v}, ${leStr}); dv.setInt32(${leStr === "true" ? off + 4 : off}, ${v} >> 31, ${leStr}); }`,
      };
    case CType.UINT64:
    case CType.SIZE_T:
      if (size !== 8) return null;
      return {
        readExpr: `dv.getBigUint64(${off}, ${leStr})`,
        checkExpr: (v) => `typeof ${v} === "bigint" || (typeof ${v} === "number" && (${v} >>> 0) === ${v})`,
        writeStmt: (v) =>
          `if (${v} === undefined) { dv.setUint32(${off}, 0, ${leStr}); dv.setUint32(${off + 4}, 0, ${leStr}); } else if (typeof ${v} === "bigint") { dv.setBigUint64(${off}, ${v}, ${leStr}); } else { dv.setUint32(${leStr === "true" ? off : off + 4}, ${v}, ${leStr}); dv.setUint32(${leStr === "true" ? off + 4 : off}, 0, ${leStr}); }`,
      };
    case CType.LONG:
      if (size === 8) {
        return {
          readExpr: `dv.getBigInt64(${off}, ${leStr})`,
          checkExpr: (v) => `typeof ${v} === "bigint" || (typeof ${v} === "number" && (${v} | 0) === ${v})`,
          writeStmt: (v) =>
            `if (${v} === undefined) { dv.setInt32(${off}, 0, ${leStr}); dv.setInt32(${off + 4}, 0, ${leStr}); } else if (typeof ${v} === "bigint") { dv.setBigInt64(${off}, ${v}, ${leStr}); } else { dv.setInt32(${leStr === "true" ? off : off + 4}, ${v}, ${leStr}); dv.setInt32(${leStr === "true" ? off + 4 : off}, ${v} >> 31, ${leStr}); }`,
        };
      }
      if (size === 4) {
        return {
          readExpr: `BigInt(dv.getInt32(${off}, ${leStr}))`,
          checkExpr: (v) => `typeof ${v} === "number" && (${v} | 0) === ${v}`,
          writeStmt: (v) => `dv.setInt32(${off}, ${v} === undefined ? 0 : ${v}, ${leStr});`,
        };
      }
      return null;
    case CType.ULONG:
      if (size === 8) {
        return {
          readExpr: `dv.getBigUint64(${off}, ${leStr})`,
          checkExpr: (v) => `typeof ${v} === "bigint" || (typeof ${v} === "number" && (${v} >>> 0) === ${v})`,
          writeStmt: (v) =>
            `if (${v} === undefined) { dv.setUint32(${off}, 0, ${leStr}); dv.setUint32(${off + 4}, 0, ${leStr}); } else if (typeof ${v} === "bigint") { dv.setBigUint64(${off}, ${v}, ${leStr}); } else { dv.setUint32(${leStr === "true" ? off : off + 4}, ${v}, ${leStr}); dv.setUint32(${leStr === "true" ? off + 4 : off}, 0, ${leStr}); }`,
        };
      }
      if (size === 4) {
        return {
          readExpr: `BigInt(dv.getUint32(${off}, ${leStr}))`,
          checkExpr: (v) => `typeof ${v} === "number" && (${v} >>> 0) === ${v}`,
          writeStmt: (v) => `dv.setUint32(${off}, ${v} === undefined ? 0 : ${v}, ${leStr});`,
        };
      }
      return null;
    default:
      return null;
  }
}

/**
 * Creates a struct type definition with proper alignment and padding.
 *
 * Returns a struct definition object with methods to create instances,
 * read/write fields, and convert to/from JavaScript objects. Handles
 * alignment, padding, nested structures, arrays, and bitfields.
 *
 * **Python ctypes Compatibility**:
 * Similar to Python's `Structure` class with `_fields_` attribute.
 *
 * @param {Object} fields - Field definitions { name: type, ... }
 * @param {Object} [options] - Options { packed: false }
 * @param {boolean} [options.packed=false] - If true, disable padding/alignment (pack 1)
 * @param {number} [options.pack] - Maximum field alignment (Python `_pack_`)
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
 * @returns {Object} Struct definition with create, get, set, toObject methods
 * @throws {TypeError} If fields are invalid or field names are duplicated
 *
 * @example Create struct with alignment
 * ```javascript
 * const Data = struct({
 *   a: c_uint8,   // offset 0, size 1
 *   // padding: 3 bytes for alignment
 *   b: c_uint32,  // offset 4, size 4
 *   c: c_uint16   // offset 8, size 2
 * });
 * console.log(Data.size); // 12 (with padding)
 * ```
 *
 * @example Packed struct (no padding)
 * ```javascript
 * const PackedData = struct({
 *   a: c_uint8,   // offset 0
 *   b: c_uint32,  // offset 1
 *   c: c_uint16   // offset 5
 * }, { packed: true });
 * console.log(PackedData.size); // 7 (no padding)
 * ```
 */
export function struct(fields, options = {}, sizeof, alloc, readValue, writeValue, _isStruct, _isArrayType, _isBitField, Structure, Union, native) {
  // Validate inputs
  // An object { name: type }, or the [name, type] pairs in order (Structure).
  if (!fields || typeof fields !== "object") {
    throw new TypeError("fields must be a non-null object");
  }

  // Python _pack_: `pack` (maximum alignment), or `packed: true` (= pack 1).
  const packValue = normalizePack(options.pack ?? (options.packed ? 1 : 0));
  // `swapped` selects _readerBE/_writerBE on primitive SimpleCData fields and
  // lays out bitfields from the big end. Used by BigEndianStructure /
  // LittleEndianStructure (on LE host, swapped=true means "use BE").
  const swapped = options.swapped === true;
  const { base, fieldDefs, fieldMap, size: totalSize, alignment: maxAlignment } = declareFields(fields, options, { isStruct: true, pack: packValue, swapped, sizeof, _isStruct, _isArrayType, _isBitField, native });

  // Precompute the flat lookup of every name reachable through the Proxy,
  // including the sub-fields of _anonymous_ fields. Otherwise the Proxy
  // get/set/has would linearly scan every anonymous field and its subfields
  // on each access. Uses a null-proto object for a monomorphic IC.
  // As in Python, promotion is recursive: an anonymous field inside an
  // anonymous field is reachable from the outer struct.
  const anonymousOwner = promotedFields(fieldDefs, options.anonymousOrder); // subField.name -> outer anonymous field
  const anonymousFieldNames = Object.create(null); // subField.name -> true
  for (const name of anonymousOwner.keys()) anonymousFieldNames[name] = true;
  const { fieldReaders, fieldWriters } = compileFieldAccessors(fieldDefs, native);
  // Python: a field promoted by `_anonymous_` replaces an outer field of the
  // same name (MakeAnonFields runs after the class is created), the
  // anonymous field itself included.
  let anonymousClash;
  for (const field of fieldDefs) {
    if (anonymousFieldNames[field.name] === true) {
      (anonymousClash ??= new Set()).add(field.name);
      delete fieldReaders[field.name];
      delete fieldWriters[field.name];
    }
  }
  const lookupField = anonymousClash === undefined ? (name) => fieldMap.get(name) : (name) => (anonymousClash.has(name) ? undefined : fieldMap.get(name));

  function createBuffer(values, buf = new AggregateBytes(totalSize)) {
    // Precompiled writers unless `set` was replaced (it then sees every field).
    const writers = structDef.set === defaultSet ? fieldWriters : undefined;
    for (const field of fieldDefs) {
      const name = field.name;
      // A name replaced by a promoted field is written below.
      if (anonymousClash?.has(name)) continue;
      if (!Object.hasOwn(values, name)) continue;
      if (writers === undefined) {
        // An overridden setter keeps its observable validation/assignment order.
        if (values[name] !== undefined) structDef.set(buf, name, values[name]);
        continue;
      }
      const value = values[name];
      if (value === undefined) continue;
      const write = writers[name];
      if (write !== undefined) write(buf, value);
      else structDef.set(buf, name, value);
    }

    for (const name of anonymousOwner.keys()) {
      if (Object.hasOwn(values, name) && values[name] !== undefined) {
        structDef.set(buf, name, values[name]);
      }
    }
    return buf;
  }

  const structDef = {
    size: totalSize,
    alignment: maxAlignment,
    fields: fieldDefs,
    fieldMap,
    fieldReaders,
    fieldWriters,
    anonymousFieldNames, // used by nested proxies to avoid rebuilding it
    anonymousClash, // names of outer fields replaced by a promoted field
    anonymousOrder: options.anonymousOrder, // the class `_anonymous_` names, in promotion order
    packed: packValue !== 0,
    swapped,
    base, // definition of the base class (its fields come first in `fields`)
    _isStructType: true,

    /**
     * Allocates and initializes a new instance
     * @param {Object} [values] - Initial values
     * @returns {Proxy} Proxy-based struct instance
     */
    create(values = {}) {
      return new Proxy(createBuffer(values), (structDef._createHandler ??= buildWrapper(structDef, { instanceTag: "StructInstance", exposeAnonymous: true })));
    },

    /**
     * Reads a field of the structure
     * @param {Buffer|Object} bufOrObj - Buffer of the structure OR object wrapper
     * @param {string} fieldName - Field name (supports 'outer.inner' for nested fields)
     * @returns {*} Field value
     */
    get(bufOrObj, fieldName, owner) {
      // supports a buffer, an object wrapper or a plain object
      let buf;
      if (Buffer.isBuffer(bufOrObj)) {
        // A struct()/union()/array instance is a Proxy that passes isBuffer: use its bytes.
        buf = bufOrObj._buffer ?? bufOrObj;
      } else if (bufOrObj && bufOrObj._buffer) {
        // Object wrapper - handle dot notation
        if (fieldName.includes(".")) {
          const parts = fieldName.split(".");
          let current = bufOrObj;
          for (const part of parts) {
            current = current[part];
            if (current === undefined) return undefined;
          }
          return current;
        }
        // Direct property access
        return bufOrObj[fieldName];
      } else if (typeof bufOrObj === "object" && bufOrObj !== null) {
        // Plain object (from toObject/create) - direct access
        if (fieldName.includes(".")) {
          const parts = fieldName.split(".");
          let current = bufOrObj;
          for (const part of parts) {
            current = current[part];
            if (current === undefined) return undefined;
          }
          return current;
        }
        // Direct property access
        return bufOrObj[fieldName];
      } else {
        throw new TypeError("Expected Buffer or struct instance");
      }

      // Fast path: simple name without dot notation
      // Lookup with Map
      let field = lookupField(fieldName);

      if (field) {
        // Bit field
        if (field.isBitField) {
          return field.readBits(buf);
        }

        // Nested struct (without dot = return live view)
        if (field.isNested) {
          // A live view of caller memory (no owning instance): bounded to it.
          if (owner === undefined) registerForeignMemory(buf);
          // Structure/Union class: return a live instance over the same bytes (Python).
          if (field.cls !== undefined) return field.cls[kFromBytes](buf.subarray(field.offset, field.offset + field.size), owner);
          const nestedBuf = aggregateView(buf, field.offset, field.size);
          if (field.type.create) {
            const handler = isMirror(nestedBuf)
              ? (field._mirroredHandler ??= buildWrapper(field.type, { instanceTag: "NestedStructInstance", exposeAnonymous: true, mirrored: true }))
              : (field._nestedHandler ??= buildWrapper(field.type, { instanceTag: "NestedStructInstance", exposeAnonymous: true, mirrored: false }));
            return new Proxy(nestedBuf, handler);
          }
          return field.type.toObject(nestedBuf);
        }

        // POINTER() field — return PointerInstance
        if (field.isPointer) {
          const addr = native.POINTER_SIZE === 8 ? buf.readBigUInt64LE(field.offset) : BigInt(buf.readUInt32LE(field.offset));
          return pointerOrNull(field.type, addr, buf, field.offset);
        }

        // Array field (Python: c_char * n / c_wchar * n read as a string)
        if (field.isArray) {
          if (owner === undefined && field.type._charKind === undefined) registerForeignMemory(buf);
          const arrayBuf = buf.subarray(field.offset, field.offset + field.size);
          return readArrayField(field.type, arrayBuf, owner);
        }

        // Base type: same accessor as the fast path (honors the endianness)
        return fieldReaders[field.name](buf);
      }

      // support for nested 'outer.inner' access or anonymous fields
      const parts = fieldName.split(".");
      const firstPart = parts[0];

      field = lookupField(firstPart);

      // Not found: look in the anonymous fields
      if (!field) {
        const f = anonymousOwner.get(firstPart);
        if (f !== undefined) {
          const nestedBuf = buf.subarray(f.offset, f.offset + f.size);
          return f.type.get(nestedBuf, fieldName, owner);
        }
        throw new AttributeError(`Unknown field: ${firstPart}`);
      }

      // Nested struct with dot notation
      if (field.isNested && parts.length > 1) {
        const nestedBuf = buf.subarray(field.offset, field.offset + field.size);
        return field.type.get(nestedBuf, parts.slice(1).join("."), owner);
      }

      throw new AttributeError(`Unknown field: ${fieldName}`);
    },

    /**
     * Writes a field of the structure
     * @param {Buffer|Object} bufOrObj - Buffer of the structure OR object wrapper
     * @param {string} fieldName - Field name (supports 'outer.inner' for nested fields)
     * @param {*} value - Value to write
     */
    set(bufOrObj, fieldName, value) {
      // supports a buffer, an object wrapper or a plain object
      let buf;
      if (Buffer.isBuffer(bufOrObj)) {
        // A struct()/union()/array instance is a Proxy that passes isBuffer: use its bytes.
        buf = bufOrObj._buffer ?? bufOrObj;
      } else if (bufOrObj && bufOrObj._buffer) {
        // Object wrapper - direct property access
        bufOrObj[fieldName] = value;
        return;
      } else if (typeof bufOrObj === "object" && bufOrObj !== null) {
        // Plain object (from toObject/create) - direct access
        bufOrObj[fieldName] = value;
        return;
      } else {
        throw new TypeError("Expected Buffer or struct instance");
      }

      // Fast path: simple name without dot notation
      // Lookup with Map
      let field = lookupField(fieldName);

      if (field) {
        // Bit field
        if (field.isBitField) {
          field.writeBits(buf, value);
          return;
        }

        // Nested struct (without a dot = set from an object, instance or tuple)
        if (field.isNested) {
          writeNestedField(buf, field, value);
          return;
        }

        // POINTER() field — write address
        if (field.isPointer) {
          writePointerField(buf, field.offset, value, native.POINTER_SIZE, false, field.type);
          return;
        }

        // Array field
        if (field.isArray) {
          writeArrayField(buf, field, value);
          return;
        }

        // Base type: same accessor as the fast path (honors the endianness)
        fieldWriters[field.name](buf, value);
        return;
      }

      // Slow path: support for nested 'outer.inner' access or anonymous fields
      const parts = fieldName.split(".");
      const firstPart = parts[0];

      field = lookupField(firstPart);

      // Not found: look in the anonymous fields
      if (!field) {
        const f = anonymousOwner.get(firstPart);
        if (f !== undefined) {
          // Writes the field of the anonymous field
          const nestedBuf = buf.subarray(f.offset, f.offset + f.size);
          f.type.set(nestedBuf, fieldName, value);
          return;
        }
        throw new AttributeError(`Unknown field: ${firstPart}`);
      }

      // Bit field
      if (field.isBitField) {
        field.writeBits(buf, value);
        return;
      }

      // Nested struct
      if (field.isNested) {
        if (parts.length > 1) {
          // Access to a single nested field
          const nestedBuf = buf.subarray(field.offset, field.offset + field.size);
          field.type.set(nestedBuf, parts.slice(1).join("."), value);
        } else {
          writeNestedField(buf, field, value);
        }
        return;
      }

      // Array field
      if (field.isArray) {
        writeArrayField(buf, field, value);
        return;
      }

      // Base type
      fieldWriters[field.name](buf, value);
    },

    /**
     * Reads all fields as an object (recursive for nested fields)
     * @param {Buffer} buf - Buffer of the structure
     * @returns {Object} Object with all the fields
     */
    /**
     * Converts a buffer to a plain object (KOFFI EAGER APPROACH)
     * Reads ALL values ONCE and creates PLAIN properties (no getters)
     * Much faster! Lazy synchronization when _buffer is needed
     */
    toObject(bufOrObj) {
      // Already an object (not a buffer): check whether it has _buffer
      if (!Buffer.isBuffer(bufOrObj)) {
        // With _buffer, extract it and reload the values (useful after FFI changes)
        if (bufOrObj && bufOrObj._buffer && Buffer.isBuffer(bufOrObj._buffer)) {
          bufOrObj = bufOrObj._buffer; // Extract the buffer and reload
        } else if (typeof bufOrObj === "object" && bufOrObj !== null) {
          // Already a plain object: return it as is
          return bufOrObj;
        } else {
          throw new TypeError("Expected Buffer or struct instance");
        }
      }

      const buf = bufOrObj;
      const result = {};

      // Read all fields at once (eager approach)
      for (const field of fieldDefs) {
        // An outer field replaced by a promoted one is read with the latter.
        if (anonymousClash?.has(field.name) && !field.isAnonymous) continue;
        if (field.name === "__proto__" && !field.isAnonymous) {
          Object.defineProperty(result, field.name, { value: undefined, writable: true, enumerable: true, configurable: true });
        }
        if (field.isBitField) {
          result[field.name] = field.readBits(buf);
        } else if (field.isNested) {
          const nestedBuf = buf.subarray(field.offset, field.offset + field.size);
          const nestedObj = field.type.toObject(nestedBuf);
          if (field.isAnonymous) {
            // Anonymous fields: promote their fields to parent level
            if (Object.hasOwn(nestedObj, "__proto__")) {
              Object.defineProperty(result, "__proto__", { value: undefined, writable: true, enumerable: true, configurable: true });
            }
            Object.assign(result, nestedObj);
          } else {
            result[field.name] = nestedObj;
          }
        } else if (field.isPointer) {
          // Same reader as the field accessor.
          result[field.name] = fieldReaders[field.name](buf);
        } else if (field.isArray) {
          // Live view: over caller memory (not a ctypes instance) it stays inside it.
          if (field.type._charKind === undefined) registerForeignMemory(buf);
          const arrayBuf = aggregateView(buf, field.offset, field.size);
          result[field.name] = field.type._charKind !== undefined ? field.type.getValue(arrayBuf) : field.type.wrap(arrayBuf);
        } else {
          // Base type - direct read
          result[field.name] = fieldReaders[field.name](buf);
        }
      }

      return result;
    },

    /**
     * Gets the buffer of a nested struct
     * @param {Buffer} buf - Buffer of the parent structure
     * @param {string} fieldName - Name of the nested field
     * @returns {Buffer} Slice of the buffer for the nested struct
     */
    getNestedBuffer(buf, fieldName) {
      // O(1) lookup with Map
      const field = fieldMap.get(fieldName);
      if (!field) throw new Error(`Unknown field: ${fieldName}`);
      if (!field.isNested) throw new Error(`Field ${fieldName} is not a nested struct`);
      return buf.subarray(field.offset, field.offset + field.size);
    },
  };

  // fromObject: write plain object values into buffer
  structDef.fromObject = function (buf, obj) {
    for (const [key, value] of Object.entries(fieldsOf(obj))) {
      if (this.fields.some((f) => f.name === key)) {
        this.set(buf, key, value);
      }
    }
  };

  syncDefinition(structDef);
  const defaultSet = structDef.set;

  if (fieldDefs.every((field) => !field.isBitField && !field.isNested && !field.isArray && !field.isPointer && !field.type._isPointerValued && !isScalarSubclass(field.type))) {
    const create = structDef.create;
    const set = structDef.set;
    // Only scalar fields: `set` would resolve each name to its precompiled writer.
    const names = fieldDefs.map((field) => field.name);
    const writers = fieldDefs.map((field) => fieldWriters[field.name]);
    const writeField = (buf, values, name, write) => {
      if (!Object.hasOwn(values, name)) return;
      const value = values[name];
      if (value !== undefined) write(buf, value);
    };
    const buildCreateScalar = () => {
      const [n0, n1, n2, n3, n4] = names;
      const [w0, w1, w2, w3, w4] = writers;
      switch (writers.length) {
        case 1:
          return (values) => {
            const buf = allocTransient(totalSize);
            writeField(buf, values, n0, w0);
            return buf;
          };
        case 2:
          return (values) => {
            const buf = allocTransient(totalSize);
            writeField(buf, values, n0, w0);
            writeField(buf, values, n1, w1);
            return buf;
          };
        case 3:
          return (values) => {
            const buf = allocTransient(totalSize);
            writeField(buf, values, n0, w0);
            writeField(buf, values, n1, w1);
            writeField(buf, values, n2, w2);
            return buf;
          };
        case 4:
          return (values) => {
            const buf = allocTransient(totalSize);
            writeField(buf, values, n0, w0);
            writeField(buf, values, n1, w1);
            writeField(buf, values, n2, w2);
            writeField(buf, values, n3, w3);
            return buf;
          };
        case 5:
          return (values) => {
            const buf = allocTransient(totalSize);
            writeField(buf, values, n0, w0);
            writeField(buf, values, n1, w1);
            writeField(buf, values, n2, w2);
            writeField(buf, values, n3, w3);
            writeField(buf, values, n4, w4);
            return buf;
          };
        default:
          return (values) => {
            const buf = allocTransient(totalSize);
            for (let i = 0; i < writers.length; i++) {
              writeField(buf, values, names[i], writers[i]);
            }
            return buf;
          };
      }
    };
    const scalarWriters = writers.every((write) => typeof write === "function");
    const createScalar = scalarWriters ? buildCreateScalar() : undefined;
    const specs = scalarWriters && fieldDefs.length > 0 && fieldDefs.length <= 16 && totalSize > 0 && totalSize <= 256 ? fieldDefs.map((field) => compiledScalarSpec(field, native.CType)) : undefined;
    const canCompile = specs !== undefined && specs.every((spec) => spec !== null);
    let compiledEncodeInto;
    if (canCompile) {
      try {
        const writerConsts = fieldDefs.map((_, i) => `const w${i} = writers[${i}];`).join("\n");
        const readAndValidate = fieldDefs
          .map((field, i) => {
            const v = `v${i}`;
            const replayPrev = Array.from({ length: i }, (_, j) => `if (v${j} !== undefined) w${j}(b, v${j});`).join(" ");
            const writeTail = Array.from({ length: fieldDefs.length - i - 1 }, (_, k) => `writeField(b, obj, names[${i + 1 + k}], w${i + 1 + k});`).join(" ");
            const key = JSON.stringify(field.name);
            return `const ${v} = hasOwn(obj, ${key}) ? obj[${key}] : undefined;
if (${v} !== undefined && !(${specs[i].checkExpr(v)})) {
  const b = allocTransient(${totalSize});
  ${replayPrev}
  w${i}(b, ${v});
  ${writeTail}
  return b;
}`;
          })
          .join("\n");
        const writeAll = specs.map((spec, i) => spec.writeStmt(`v${i}`)).join("\n");
        const factoryBody = `${writerConsts}
return function encodeStruct(obj, dv, scratch) {
${readAndValidate}
${writeAll}
return scratch;
};`;
        compiledEncodeInto = new Function("allocTransient", "writeField", "names", "writers", "hasOwn", factoryBody)(allocTransient, writeField, names, writers, hasOwnField);
      } catch {
        compiledEncodeInto = undefined;
      }
    }
    // The Buffer built here is fresh and passed as is; with `convert` the
    // result of a create override goes through it as any other argument.
    const factory = (values, convert, owners) => {
      // A later create override must still run, with the definition as receiver.
      const current = structDef.create;
      if (current !== create) {
        const value = current.call(structDef, values);
        return convert === undefined ? value : convert(value, owners);
      }
      if (structDef.set === set && scalarWriters) return createScalar(values);
      // A custom setter receives the buffer and may publish it to a later adapter.
      const bytes = createBuffer(values);
      return convert === undefined ? bytes : convert(bytes, owners);
    };
    if (scalarWriters) {
      factory.resolvePlain = (values, convert) => {
        const current = structDef.create;
        if (current === create && structDef.set === set) return createScalar(values);
        return (owners) => {
          const value = current !== create ? current.call(structDef, values) : createBuffer(values);
          return convert === undefined ? value : convert(value, owners);
        };
      };
      if (compiledEncodeInto !== undefined) {
        factory.makeSyncResolver = (convert) => {
          const scratch = Buffer.alloc(totalSize);
          const dv = new DataView(scratch.buffer, scratch.byteOffset, scratch.byteLength);
          return (values) => {
            const current = structDef.create;
            if (current === create && structDef.set === set) return compiledEncodeInto(values, dv, scratch);
            return (owners) => {
              const value = current !== create ? current.call(structDef, values) : createBuffer(values);
              return convert === undefined ? value : convert(value, owners);
            };
          };
        };
      }
    }
    structArgumentFactories.set(structDef, factory);
    const toObject = structDef.toObject;
    const readers = fieldDefs.map((field) => fieldReaders[field.name]);
    if (names.every((name) => name !== "__proto__") && readers.every((read) => typeof read === "function")) {
      let compiledReadView;
      let readBorrowed;
      if (canCompile) {
        try {
          compiledReadView = new Function("BigInt", `return dv => ({ ${fieldDefs.map((field, i) => `${JSON.stringify(field.name)}: ${specs[i].readExpr}`).join(", ")} });`)(BigInt);
          // Keep the exact bits (including padding and NaN payloads) in locals
          // across the toObject lookup. Only an override needs a physical Buffer.
          const save = [],
            restore = [];
          for (let offset = 0; offset < totalSize;) {
            const remaining = totalSize - offset;
            const n = remaining >= 4 ? 4 : remaining >= 2 ? 2 : 1;
            save.push(`const w${offset} = dv.getUint${8 * n}(${offset}, true);`);
            restore.push(`dest.setUint${8 * n}(${offset}, w${offset}, true);`);
            offset += n;
          }
          readBorrowed = new Function(
            "def",
            "original",
            "read",
            "alloc",
            "asView",
            "apply",
            `return dv => {
            ${save.join("\n")}
            const result = read(dv);
            const current = def.toObject;
            if (current === original) return result;
            const bytes = alloc(${totalSize}), dest = asView(bytes, ${totalSize});
            ${restore.join("\n")}
            return apply(current, def, [bytes]);
          };`,
          )(structDef, toObject, compiledReadView, allocBytes, resultView, Reflect.apply);
        } catch {
          compiledReadView = undefined;
          readBorrowed = undefined;
        }
      }
      const [n0, n1, n2, n3, n4] = names;
      const [r0, r1, r2, r3, r4] = readers;
      const readAll =
        readers.length === 1
          ? (bytes) => {
              const result = {};
              result[n0] = r0(bytes);
              return result;
            }
          : readers.length === 2
            ? (bytes) => {
                const result = {};
                result[n0] = r0(bytes);
                result[n1] = r1(bytes);
                return result;
              }
            : readers.length === 3
              ? (bytes) => {
                  const result = {};
                  result[n0] = r0(bytes);
                  result[n1] = r1(bytes);
                  result[n2] = r2(bytes);
                  return result;
                }
              : readers.length === 4
                ? (bytes) => {
                    const result = {};
                    result[n0] = r0(bytes);
                    result[n1] = r1(bytes);
                    result[n2] = r2(bytes);
                    result[n3] = r3(bytes);
                    return result;
                  }
                : readers.length === 5
                  ? (bytes) => {
                      const result = {};
                      result[n0] = r0(bytes);
                      result[n1] = r1(bytes);
                      result[n2] = r2(bytes);
                      result[n3] = r3(bytes);
                      result[n4] = r4(bytes);
                      return result;
                    }
                  : (bytes) => {
                      const result = {};
                      for (let i = 0; i < readers.length; i++) result[names[i]] = readers[i](bytes);
                      return result;
                    };
      structResultReaders.set(structDef, (copy) => {
        const readOwned = (bytes) => {
          const current = structDef.toObject;
          if (current !== toObject) return Reflect.apply(current, structDef, [bytes]);
          return compiledReadView === undefined ? readAll(bytes) : compiledReadView(resultView(bytes, totalSize));
        };
        if (readBorrowed === undefined) return (bytes, owned) => readOwned(owned ? bytes : copy(bytes));
        let cachedBytes, cachedView;
        const convert = (bytes, owned) => {
          if (owned) return readOwned(bytes);
          if (cachedBytes !== bytes) {
            cachedView = resultView(bytes, totalSize);
            cachedBytes = bytes;
          }
          return readBorrowed(cachedView);
        };
        if (totalSize === 4 || totalSize === 8) {
          const wordView = new ResultView(new ArrayBuffer(totalSize));
          Object.defineProperty(convert, "fromAsyncWord", {
            value: (word) => {
              if (totalSize === 8) wordView.setBigUint64(0, word, LITTLE_ENDIAN);
              else wordView.setUint32(0, word, LITTLE_ENDIAN);
              return readBorrowed(wordView);
            },
          });
        } else {
          Object.defineProperty(convert, "fromAsyncBorrowed", {
            value: (bytes) => convert(bytes, false),
          });
        }
        return convert;
      });
    }
  }

  structGetters.set(structDef, structDef.get);
  return structDef;
}
