/**
 * @file operations.js
 * @module memory/operations
 * @description Memory operations factory: readValue, writeValue, sizeof.
 *
 * Python ctypes-compatible typed memory access.
 *
 * **Design note**: these three functions have dependencies (Structure, Union,
 * ptrToBuffer) that the old design passed as the last 4 positional
 * parameters at every call site — resulting in signatures such as
 * `readValue(buf, type, 0, sizeof, ptrToBuffer, Structure, Union)`, very
 * hard to read and easy to get wrong.
 *
 * They now expose a single entry `createMemoryOps({deps})` that captures the
 * dependencies in a closure and returns the 3 bound functions with the clean
 * logical signature (ptr/type/value/offset).
 *
 * @example
 * ```javascript
 * import { createMemoryOps } from './memory/operations.js';
 * const { readValue, writeValue, sizeof } = createMemoryOps({
 *   ptrToBuffer, Structure, Union,
 * });
 * readValue(buf, c_int32, 0);           // clean signature
 * writeValue(buf, c_int32, 42, 4);
 * sizeof(c_int32);                       // 4
 * ```
 */

import { checkUsableMemory } from "./detached.js";
import { flush, mirrorsActive, refresh } from "./mirror.js";
import { copyInstance, internalView, kResizeMemory, offsetArgument, registerForeignMemory } from "./ownership.js";
import { writeNestedField } from "../structures/helpers/common.js";
import { aggregateClassOf } from "../structures/protocol.js";
import { arrayClassMatches, isScalarSubclass, scalarView } from "../types/scalar-protocol.js";
import { isFunctionPointer as isFunctionObject, parameterTypeName } from "../core/parameters.js";

/**
 * Factory that captures the dependencies in a closure and returns a bundle of
 * memory-op functions with a clean logical signature.
 *
 * **NB late binding**: `Structure` and `Union` are read from the `deps` object
 * on every call, NOT captured by value. The init order of index.js creates
 * the memory ops before the Structure/Union classes — it is enough that
 * `deps.Structure` / `deps.Union` are set before actually calling
 * `readValue` / `sizeof` / etc.
 *
 * @param {Object} deps
 * @param {Function} deps.ptrToBuffer - Address → Buffer viewing external memory.
 * @param {Function} deps.Structure - Structure base class (per instanceof).
 * @param {Function} deps.Union - Union base class (per instanceof).
 * @returns {{ readValue: Function, writeValue: Function, sizeof: Function }}
 */
export function createMemoryOps(deps) {
  // Indirection through `deps.X` to support late binding without changing the
  // call sites.
  const getStructure = () => deps.Structure;
  const getUnion = () => deps.Union;
  const { ptrToBuffer } = deps;
  // Sizes given by resize() to instances; checked only after the first resize.
  const resizedSizes = new WeakMap();
  let anyResized = false;
  /**
   * Size in bytes of a type/instance. Python: `ctypes.sizeof()`.
   */
  function sizeof(type) {
    if (anyResized && type !== null && typeof type === "object") {
      const size = resizedSizes.get(type);
      if (size !== undefined) return size;
    }
    if (typeof type === "function") {
      // SimpleCData class (e.g., sizeof(c_uint64))
      if (type._isSimpleCData) return type._size;
      // Structure / Union class (deps.Structure is their shared base), before
      // the instance probes: a class's prototype chain ends in a Proxy.
      if (type.prototype instanceof getStructure()) {
        const def = type._structDef || type._buildStruct();
        return def.size;
      }
    }
    // Pointer instance (Python: sizeof(pointer(x)) == sizeof(c_void_p))
    if (type !== null && typeof type === "object" && type._pointerType !== undefined) {
      return deps.native.POINTER_SIZE;
    }
    // SimpleCData instance
    if (type && type._buffer && type.constructor && type.constructor._isSimpleCData) {
      return type.constructor._size;
    }
    // Structure/Union instance (Python: sizeof(instance))
    if (type && typeof type === "object" && type._structDef !== undefined && typeof type._structDef.size === "number") {
      return type._structDef.size;
    }
    // Buffer, create_string_buffer(), array instance, TypedArray/DataView:
    // size in bytes
    if (typeof type === "object" && type !== null && (Buffer.isBuffer(type) || ArrayBuffer.isView(type))) {
      return type.byteLength;
    }
    // structDef / unionDef
    if (typeof type === "object" && type !== null && typeof type.size === "number") {
      return type.size;
    }
    // Array type wrapper
    if ((typeof type === "object" || (typeof type === "function" && type._isArrayType === true)) && type !== null && typeof type.getSize === "function") {
      return type.getSize();
    }
    // CFUNCTYPE / POINTER type: pointer size
    if (typeof type === "function" && (type._isFuncPtr === true || type._pointerTo !== undefined)) {
      return deps.native.POINTER_SIZE;
    }
    // CFUNCTYPE/WINFUNCTYPE instance, library function or callback: a
    // function pointer (Python: sizeof(F(f)) == sizeof(c_void_p)).
    if (isFunctionPointer(type)) {
      return deps.native.POINTER_SIZE;
    }
    throw new TypeError("sizeof: unsupported type. Use SimpleCData classes like c_int32, c_uint64, etc.");
  }

  /**
   * Reads a typed value from a buffer or a raw address.
   * Python: like dereferencing `pointer.contents`.
   */
  // A pointer object (POINTER(T)) stands for its Buffer or its address:
  // e.g. the POINTER arguments of callbacks passed to readValue/writeValue.
  const pointerTarget = (ptr) => (ptr._buffer !== null ? ptr._buffer : ptr.address);

  // Memory of readValue/writeValue: Buffer, ctypes instance, pointer,
  // TypedArray/DataView or address (a Buffer over `offset + size()` bytes).
  const memoryAt = (ptr, offset, size, name) => {
    if (ptr !== null && typeof ptr === "object") {
      if (ptr._pointerType !== undefined) {
        ptr = pointerTarget(ptr);
      } else if (Buffer.isBuffer(ptr._buffer)) {
        ptr = ptr._buffer;
      } else if (ArrayBuffer.isView(ptr) && !Buffer.isBuffer(ptr)) {
        checkUsableMemory(ptr);
        return Buffer.from(ptr.buffer, ptr.byteOffset, ptr.byteLength);
      }
    }
    if (typeof ptr === "bigint" || typeof ptr === "number") {
      if (!ptr) throw new TypeError(`${name}: NULL pointer`);
      return ptrToBuffer(ptr, offset + size());
    }
    if (!Buffer.isBuffer(ptr)) throw new TypeError(`${name} requires a Buffer, a ctypes instance or a pointer address`);
    return checkUsableMemory(ptr);
  };
  const checkBounds = (ptr, offset, size, verb) => {
    if (offset + size > ptr.length) {
      throw new RangeError(`${verb} would exceed buffer bounds (offset: ${offset}, size: ${size}, buffer length: ${ptr.length})`);
    }
  };

  function readValue(ptr, type, offset = 0) {
    if (!Number.isSafeInteger(offset) || offset < 0) throw offsetError(offset);
    const source = ptr;
    if (ptr !== null && typeof ptr === "object" && ptr._pointerType !== undefined) {
      ptr = pointerTarget(ptr);
    }

    // SimpleCData class: uses _reader directly
    if (typeof type === "function" && type._isSimpleCData) {
      const size = type._size || sizeof(type);
      if ((typeof ptr === "bigint" || typeof ptr === "number") && ptr !== 0n && ptr !== 0) {
        const nativeType = deps.nativeReadTypes !== undefined ? deps.nativeReadTypes.get(type) : undefined;
        if (nativeType !== undefined) {
          return deps.native.readValue(ptr, nativeType, offset);
        }
      }
      ptr = memoryAt(ptr, offset, () => size, "readValue");
      checkBounds(ptr, offset, size, "Read");
      if (mirrorsActive) refresh(ptr, offset, size);
      if (isScalarSubclass(type)) {
        // A live instance over caller memory: pointer arithmetic from it stays inside that memory.
        registerForeignMemory(source);
        return scalarView(type, ptr.subarray(offset, offset + size));
      }
      return type._reader(ptr, offset);
    }

    let def;
    if (typeof type === "function" && type.prototype instanceof getStructure()) {
      def = type._structDef || type._buildStruct();
    } else if (typeof type === "object" && type !== null && type._isStructType && typeof type.toObject === "function") {
      def = type;
    } else {
      throw new TypeError(`readValue: unsupported type ${typeLabel(type)}`);
    }
    ptr = memoryAt(ptr, offset, () => def.size, "readValue");
    checkBounds(ptr, offset, def.size, "Read");
    const bytes = ptr.subarray(offset, offset + def.size);
    // Array fields are live views: over caller memory they stay inside it
    // (toObject registers it); the memory of a ctypes instance or pointer is not caller memory.
    return ArrayBuffer.isView(source) ? def.toObject(bytes) : internalView(() => def.toObject(bytes));
  }

  /**
   * Writes a typed value into a buffer.
   */
  function writeValue(ptr, type, value, offset = 0) {
    if (!Number.isSafeInteger(offset) || offset < 0) throw offsetError(offset);
    ptr = memoryAt(ptr, offset, () => sizeof(type), "writeValue");

    // SimpleCData class: uses _writer directly
    if (typeof type === "function" && type._isSimpleCData) {
      const size = type._size || sizeof(type);
      checkBounds(ptr, offset, size, "Write");
      type._writer(ptr, offset, value);
      if (mirrorsActive) flush(ptr, offset, size);
      return type._size;
    }

    // Array type (Python p[i] = array): copy of a compatible array instance;
    // a JS array is the Python tuple, which constructs one.
    if ((typeof type === "function" || typeof type === "object") && type !== null && type._isArrayType === true) {
      const size = type.getSize();
      checkBounds(ptr, offset, size, "Write");
      if (Array.isArray(value)) value = type(...value);
      const actual = value !== null && typeof value === "object" ? value._arrayType : undefined;
      // create_string_buffer() / create_unicode_buffer() are c_char * n / c_wchar * n.
      const charKind = actual === undefined && ArrayBuffer.isView(value) ? value._charKind : undefined;
      if (actual === undefined && charKind === undefined) {
        throw new TypeError(`expected ${type.name} instance, got ${value === null ? "null" : typeof value === "object" ? (value.constructor?.name ?? "object") : typeof value}`);
      }
      if (actual !== undefined ? !sameArrayType(actual, type) : charKind !== type._charKind || value.byteLength !== size) {
        const actualName = actual !== undefined ? actual.name : charKind === "char" ? `c_char_Array_${value.byteLength}` : `c_wchar_Array_${value.byteLength / deps.native.WCHAR_SIZE}`;
        throw new TypeError(`incompatible types, ${actualName} instance instead of ${type.name} instance`);
      }
      copyInstance(ptr, offset, size, value, 0, type);
      return size;
    }

    // Structure/Union class or def — all handled with the same logic:
    // value is either a Buffer (raw copy) or an object (set field by field).
    // Python p[i] = value for POINTER(Struct): an instance of the class (its
    // bytes are copied) or a tuple; a Node plain object updates the named
    // fields. Raw bytes and other C data are a TypeError, as for a field.
    const writeComposite = (def, cls) => {
      checkBounds(ptr, offset, def.size, "Write");
      const tempBuf = ptr.subarray(offset, offset + def.size);
      writeNestedField(tempBuf, { offset: 0, size: def.size, type: def, cls }, value);
      if (mirrorsActive) flush(tempBuf);
      return def.size;
    };
    if (typeof type === "function" && type.prototype instanceof getStructure()) {
      return writeComposite(type._structDef || type._buildStruct(), type);
    }
    if (typeof type === "object" && type !== null && type._isStructType && typeof type.set === "function") {
      return writeComposite(type, undefined);
    }

    throw new TypeError(`writeValue: unsupported type ${typeLabel(type)}`);
  }

  // Type of a ctypes instance and its size (the minimum of resize()).
  function instanceType(obj) {
    if (obj === null || typeof obj !== "object") return undefined;
    if (obj._pointerType !== undefined) return [obj._pointerType, deps.native.POINTER_SIZE];
    if (obj._arrayType !== undefined) return [obj._arrayType, obj._arrayType.getSize()];
    if (!Buffer.isBuffer(obj._buffer)) return undefined;
    if (obj._structDef !== undefined && typeof obj._structDef.size === "number") return [aggregateClassOf(obj) ?? obj._structDef, obj._structDef.size];
    if (obj.constructor?._isSimpleCData === true) return [obj.constructor, obj.constructor._size];
    return undefined;
  }

  /**
   * Python `ctypes.resize(obj, size)`: gives an instance that owns its memory
   * `size` bytes (at least the size of its type), keeping its contents; the
   * new bytes are zero. The instance moves to new memory: pointers, byref()
   * and views taken before keep referring to the old memory.
   */
  function resize(obj, size) {
    const info = instanceType(obj);
    if (info === undefined) {
      // create_string_buffer() / create_unicode_buffer() are Buffers: their memory cannot move.
      if (obj?._charKind !== undefined && ArrayBuffer.isView(obj)) throw new RangeError("Memory cannot be resized: create_string_buffer() and create_unicode_buffer() return Buffers, which have a fixed size");
      throw new TypeError(`resize() argument 1 must be _ctypes._CData, not ${parameterTypeName(obj)}`);
    }
    size = offsetArgument(size);
    const [type, minimum] = info;
    if (size < minimum) throw new RangeError(`minimum size is ${minimum}`);
    const rebind = obj[kResizeMemory];
    const owned = typeof rebind === "function" ? rebind.call(obj) : undefined;
    if (owned === undefined) throw new RangeError("Memory cannot be resized because this object doesn't own it");
    const memory = Buffer.alloc(size);
    copyInstance(memory, 0, Math.min(owned.length, size), owned, 0, type);
    rebind.call(obj, memory);
    resizedSizes.set(obj, size);
    anyResized = true;
  }

  return { readValue, writeValue, sizeof, resize };
}

// CFUNCTYPE/WINFUNCTYPE instances, library functions (also library
// attributes, which have no `_ffi` before their first call) and callback()
// wrappers.
export function isFunctionPointer(value) {
  if (value === null || (typeof value !== "function" && typeof value !== "object") || value._pointerType !== undefined) return false;
  return value._ffi !== undefined || value._callback !== undefined || isFunctionObject(value);
}

// Byte offset of readValue / writeValue: a non-negative safe integer Number
// (NaN, Infinity and fractions would be truncated by the native reader).
function offsetError(offset) {
  if (typeof offset !== "number") return new TypeError(`offset must be a number, not ${offset === null ? "null" : typeof offset}`);
  return new RangeError(`offset must be a non-negative safe integer (got ${offset})`);
}

// Name of a type in error messages (never the source of a factory function).
function typeLabel(type) {
  if (type === null || (typeof type !== "function" && typeof type !== "object")) return String(type);
  return type.name || (typeof type === "function" ? "function" : "object");
}

// Python: array types are cached by (element, length), so c_long * 3 is
// c_int * 3 where c_long is c_int. An `Array` subclass is its own class (instances of
// its subclasses match it, as isinstance).
function sameArrayType(actual, expected) {
  if (actual === expected) return true;
  if (!arrayClassMatches(actual, expected, true)) return false;
  if (actual.length !== expected.length) return false;
  const a = actual.elementType;
  const e = expected.elementType;
  return a === e || (a?._cEquivalent ?? a) === (e?._cEquivalent ?? e);
}
