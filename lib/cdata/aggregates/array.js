/**
 * @file array.js
 * @module cdata/aggregates/array
 * @description Array type implementation for fixed-size arrays of C types.
 *
 * This module provides Python ctypes-compatible array types that support:
 * - Fixed-size arrays of any C type (primitives, structs, unions)
 * - Python-like indexing with bracket notation
 * - Iteration support (for...of, spread operator)
 * - String initialization for character arrays
 *
 * **Python ctypes Compatibility**:
 * Similar to Python's `type * count` array syntax or explicit array types.
 *
 * @example Basic usage
 * ```javascript
 * import { array, c_int32 } from 'node-ctypes';
 *
 * const IntArray5 = array(c_int32, 5);
 * const arr = IntArray5.create([1, 2, 3, 4, 5]);
 * console.log(arr[0]);  // 1
 * arr[2] = 42;
 * console.log(arr[2]);  // 42
 * ```
 *
 * @example Array of structs
 * ```javascript
 * class Point extends Structure {
 *   static _fields_ = [['x', c_int32], ['y', c_int32]];
 * }
 *
 * const PointArray = array(Point, 3);
 * const points = PointArray.create();
 * points[0].x = 10;
 * points[0].y = 20;
 * ```
 *
 * @example Iteration
 * ```javascript
 * const arr = IntArray5.create([1, 2, 3, 4, 5]);
 * for (const val of arr) {
 *   console.log(val);
 * }
 * const values = [...arr]; // Spread operator
 * ```
 */
import { asAggregateBytes, aggregateView, AggregateBytes, SliceTarget } from "./aggregate-bytes.js";
import { decodeWide, encodeWide, ensureBuffer } from "../../memory/buffer.js";
import { cdataName, parameterTypeName, ctypesTypeName } from "../../protocol/type-names.js";
import { arrayBytes as kArrayBytes, byrefOwners, kDefaultFromParam } from "../../protocol/brands.js";
import { joinChars, scalarReader, isScalarSubclass, sameCDataType, isCDataSubtype } from "../scalars/scalar-protocol.js";
import { LITTLE_ENDIAN, scalarAccessors, directBytesReader, swappedScalarType } from "../scalars/scalar-io.js";
import { simpleFieldWriter, writeArrayField, writeNestedField } from "./field-access.js";
import { funcPtrFieldType, writePointerField } from "../pointers/pointer-field.js";
import { pointerOwner, kResizeMemory, registerForeignMemory, offsetArgument, sourceBytes, copyInstance, addressBuffer, inDllBuffer } from "../../memory/ownership.js";
import { kFromBytes } from "./Structure.js";
import { isMirror, refresh, flush, mirrorsActive } from "../../memory/mirror.js";
import { buildWrapper, buildSliceWrapper } from "./wrap.js";
import { cdataFromParam } from "../../protocol/parameters.js";
import { AttributeError } from "../../protocol/errors.js";
import { nonNegativeIndex as fastIndex, signedIndex } from "../index-key.js";

const INSPECT_CUSTOM = Symbol.for("nodejs.util.inspect.custom");
const kArrayData = Symbol("arrayData");
const kArrayOffset = Symbol("arrayOffset");
const kArrayBuf = Symbol("arrayBuf");

// ARRAY(type, length) with its cache, registered by the package entry: the
// byte-swapped form of an array type is an interned array type.
let internArrayType;
export function setArrayInterner(intern) {
  internArrayType = intern;
}

// resize(): the instances that own their bytes (created by the array type
// or from_buffer_copy) have the `owned` handler of their type (same traps);
// the current bytes of a resized instance by its original bytes (the Proxy
// target cannot change).
const resizedBytes = new WeakMap();
const originalBytes = new WeakMap();
const redirectedHandlers = new WeakSet();

// The traps of the owned handler of an array type with a resized instance
// read the current bytes of their target; other handlers stay unchanged.
function redirectHandler(handler) {
  if (redirectedHandlers.has(handler)) return;
  redirectedHandlers.add(handler);
  for (const name of ["has", "get", "set", "deleteProperty", "ownKeys", "getOwnPropertyDescriptor"]) {
    const trap = handler[name];
    handler[name] = function (target, ...args) {
      return trap.call(this, resizedBytes.get(target) ?? target, ...args);
    };
  }
}

// `instance[kResizeMemory]()` / `instance[kResizeMemory](buffer)`, see memory/ownership.js.
function resizeArrayMemory(handler, bytes, buffer) {
  if (handler.owned !== true) return undefined;
  if (buffer === undefined) return bytes;
  const resized = asAggregateBytes(buffer);
  const original = originalBytes.get(bytes) ?? bytes;
  resizedBytes.set(original, resized);
  originalBytes.set(resized, original);
  redirectHandler(handler);
}

const fieldWrappers = new WeakMap();
export function readArrayField(type, buffer, owner) {
  if (type._charKind !== undefined) return type.getValue(buffer);
  const wrapField = owner === undefined ? undefined : fieldWrappers.get(type);
  return wrapField === undefined ? type._wrapView(buffer) : wrapField(buffer, owner);
}

// Python: c_char / c_wchar arrays (also as struct fields) have a string
// `.value` up to the first NUL; c_char arrays also have `.raw` (bytes).
function charArrayValue(buf, charKind, wcharSize, swapped) {
  if (charKind === "char") {
    const end = buf.indexOf(0);
    return buf.toString("utf8", 0, end === -1 ? buf.length : end);
  }
  if (swapped) {
    buf = Buffer.from(buf);
    wcharSize === 2 ? buf.swap16() : buf.swap32();
  }
  return decodeWide(buf, wcharSize);
}

// Python bytes for c_char arrays: a Uint8Array (Buffer included) is bytes and
// is read in place; a JS string is UTF-8 encoded (Node extension). C data
// (a ctypes array, create_string_buffer, byref) is not bytes.
function charBytes(value) {
  if (typeof value === "string") return Buffer.from(value, "utf8");
  if (value instanceof Uint8Array && cdataName(value) === undefined && !byrefOwners.has(value)) return Buffer.isBuffer(value) ? value : Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  throw new TypeError(`bytes expected instead of ${byrefOwners.has(value) ? "_ctypes.CArgObject" : parameterTypeName(value)} instance`);
}

// Python `.raw` takes any bytes-like object: every ArrayBufferView gives its
// bytes, a ctypes instance (array, scalar, structure) its memory.
function rawBytes(value) {
  if (value !== null && typeof value === "object" && !byrefOwners.has(value)) {
    const bytes = cdataName(value) !== undefined ? (value._buffer ?? value) : value;
    if (Buffer.isBuffer(bytes) && bytes === value) return bytes;
    if (ArrayBuffer.isView(bytes)) return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  throw new TypeError(`a bytes-like object is required, not '${byrefOwners.has(value) ? "_ctypes.CArgObject" : parameterTypeName(value)}'`);
}

function setCharArrayValue(buf, charKind, wcharSize, value, message, swapped) {
  if (charKind !== "char" && typeof value !== "string") throw new TypeError(`unicode string expected instead of ${parameterTypeName(value)} instance`);
  const units = charKind === "char" ? charBytes(value) : encodeWide(value, wcharSize);
  if (units.length > buf.length) {
    throw new RangeError(message(units.length / (charKind === "char" ? 1 : wcharSize), buf.length / (charKind === "char" ? 1 : wcharSize)));
  }
  if (swapped && charKind === "wchar") wcharSize === 2 ? units.swap16() : units.swap32();
  units.copy(buf);
  const unit = charKind === "char" ? 1 : wcharSize;
  if (units.length + unit <= buf.length) {
    buf.fill(0, units.length, units.length + unit);
  }
}

// Array methods that operate on the elements of the proxy (Python: arr[1:3],
// x in arr, list(arr)), not on the bytes of the Buffer: the generic versions
// of Array.prototype use the `length` and the indices of the proxy. The
// Buffer/TypedArray methods (readInt32LE, subarray, copy, ...) stay on the bytes.
const elementMethods = new Map(
  [
    "at",
    "copyWithin",
    "entries",
    "every",
    "fill",
    "filter",
    "find",
    "findIndex",
    "findLast",
    "findLastIndex",
    "forEach",
    "includes",
    "indexOf",
    "join",
    "keys",
    "lastIndexOf",
    "map",
    "reduce",
    "reduceRight",
    "reverse",
    "slice",
    "some",
    "sort",
    "toLocaleString",
    "toReversed",
    "toSorted",
    "values",
    "with",
  ]
    .filter((name) => typeof Array.prototype[name] === "function")
    .map((name) => [name, Array.prototype[name]]),
);

function elementsToJSON() {
  return Array.from(this);
}

// Python: a slice of c_char * n / c_wchar * n is bytes / str.
function charSlice(...args) {
  return joinChars(Array.prototype.slice.apply(this, args));
}

export function array(elementType, count, sizeof, alloc, readValue, writeValue, Structure, Union, ArrayType, voidPointerType, ptrToBuffer, swapped = false, publicType = undefined) {
  // Validate elementType: accept SimpleCData classes, Structure/Union classes,
  // or native CType-like objects.
  const isSimple = typeof elementType === "function" && elementType._isSimpleCData;
  const isStruct = typeof elementType === "function" && (elementType.prototype instanceof Structure || elementType.prototype instanceof Union);
  // Array of pointers (Python: POINTER(T) * n, CFUNCTYPE * n).
  const isPointerElem = ((typeof elementType === "object" || typeof elementType === "function") && elementType !== null && elementType._pointerTo !== undefined) || (typeof elementType === "function" && elementType._isFuncPtr === true);
  // struct()/union() definition: like a Structure/Union class.
  const isStructDef = !isPointerElem && typeof elementType === "object" && elementType !== null && elementType._isStructType === true;
  const isNativeTypeObj = !isPointerElem && !isStructDef && typeof elementType === "object" && elementType !== null && (typeof elementType.getSize === "function" || elementType.size !== undefined);
  // Array of arrays (Python: (c_int * 2) * 3).
  const isArrayElem = typeof elementType === "function" && elementType._isArrayType === true;
  if (!isSimple && !isStruct && !isStructDef && !isNativeTypeObj && !isArrayElem && !isPointerElem) {
    throw new TypeError("array elementType must be a SimpleCData class or a Structure/Union class");
  }
  if (swapped && isArrayElem) elementType = elementType._swappedType ?? elementType;

  const elementSize = sizeof(elementType);
  // Python: OverflowError when the size exceeds Py_ssize_t; here the sizes
  // must stay exact JS integers.
  if (typeof count === "number" && count * elementSize > Number.MAX_SAFE_INTEGER) throw new RangeError("array too large");
  // Array alignment == element alignment (C standard), NOT element size.
  // For Structure/Union: ask the class. For SimpleCData: alignment == size
  // (each primitive is self-aligned on all platforms we target).
  const elementAlignment = isStruct ? (elementType.alignment ?? elementSize) : isStructDef ? elementType.alignment : isArrayElem ? elementType.getAlignment() : elementSize;
  let nativeArray;
  if (isPointerElem && ArrayType && voidPointerType) {
    nativeArray = new ArrayType(voidPointerType._type, count);
  } else if (isNativeTypeObj && ArrayType) {
    nativeArray = new ArrayType(elementType, count);
  } else if (isSimple && ArrayType) {
    // Array of SimpleCData: build a real native ArrayType passing the numeric
    // CType as element. This enables arrays as fields of by-value structs
    // (the native StructType.addField duck-typing on `getLength` works with
    // the JS shim but `ObjectWrap::Unwrap` does not — it needs a real
    // instance).
    nativeArray = new ArrayType(elementType._type, count);
  } else {
    // Memory views need only the layout. Aggregate and nested arrays acquire
    // their ABI descriptor lazily when used in a by-value field.
    nativeArray = {
      getSize: () => count * elementSize,
      getLength: () => count,
      getAlignment: () => elementAlignment,
      create: () => alloc(count * elementSize),
    };
  }

  // Precomputed once per type: the Proxy handler used to repeat them on every
  // indexed access (instanceof Structure/Union + readValue dispatch).
  const isStructElem = typeof elementType === "function" && (elementType.prototype instanceof Structure || elementType.prototype instanceof Union);
  const elemAccessors = isSimple ? scalarAccessors(elementType, swapped) : null;
  const elemReader = isSimple ? (!swapped && !isScalarSubclass(elementType) ? (directBytesReader(elementType) ?? elemAccessors.reader) : scalarReader(elementType, elemAccessors.reader, swapped)) : null;
  const elemWriter = isSimple ? simpleFieldWriter(elementType, elemAccessors.writer, 0, swapped) : null;

  // Character array (Python: c_char * n / c_wchar * n): `.value` and `.raw`.
  const charKind = isSimple ? elementType._charKind : undefined;
  const tooLong = charKind === "char" ? () => "byte string too long" : () => "string too long";
  const getValue = charKind === undefined ? undefined : (buf) => charArrayValue(buf, charKind, elementSize, swapped);
  const setValue = charKind === undefined ? undefined : (buf, value, message = tooLong) => setCharArrayValue(buf, charKind, elementSize, value, message, swapped);
  const setRaw = (buf, value) => {
    const bytes = rawBytes(value);
    if (bytes.length > buf.length) throw new RangeError("byte string too long");
    bytes.copy(buf);
  };
  const getRaw = (buf) => Buffer.from(buf);

  // Pointer elements: NULL → null, otherwise a pointer / function object.
  const pointerElemType = !isPointerElem ? null : typeof elementType === "function" && elementType._isFuncPtr === true ? funcPtrFieldType(elementType) : elementType;
  const readPointer = (target, off) => {
    const address = swapped ? (elementSize === 8 ? target.readBigUInt64BE(off) : BigInt(target.readUInt32BE(off))) : elementSize === 8 ? target.readBigUInt64LE(off) : BigInt(target.readUInt32LE(off));
    // pointerOwner also drops the owner of a slot that C has changed (or cleared).
    const owner = pointerOwner(target, off, address);
    if (address === 0n) return null;
    // A POINTER(T) element over its slot (CPython): it follows later writes of
    // the element, and addressof(pa[i]) is the element's address.
    const fromSlot = swapped ? undefined : pointerElemType._fromSlot;
    if (fromSlot !== undefined) return fromSlot(target, owner, off, address);
    return pointerElemType.fromAddress(address, owner);
  };
  const writePointer = (target, off, value) => writePointerField(target, off, value, elementSize, swapped, pointerElemType);

  let structDefHandler;
  let structDefSliceHandler;
  let structDefMirroredHandler;
  const readAtOffset = (bytes, off, owner) => {
    if (pointerElemType !== null) {
      return readPointer(bytes, off);
    }
    if (isStructElem) {
      return elementType[kFromBytes](bytes.subarray(off, off + elementSize), owner);
    }
    if (isStructDef) {
      if (!mirrorsActive) {
        return new Proxy(new SliceTarget(bytes, off, elementSize, owner), (structDefSliceHandler ??= buildSliceWrapper(elementType, { instanceTag: "NestedStructInstance", exposeAnonymous: true })));
      }
      const view = aggregateView(bytes, off, elementSize);
      const handler = isMirror(view)
        ? (structDefMirroredHandler ??= buildWrapper(elementType, { instanceTag: "NestedStructInstance", exposeAnonymous: true, mirrored: true }))
        : (structDefHandler ??= buildWrapper(elementType, { instanceTag: "NestedStructInstance", exposeAnonymous: true, mirrored: false }));
      return new Proxy(view, handler);
    }
    if (isArrayElem) {
      if (!mirrorsActive && elementType._wrapSlice !== undefined) {
        return elementType._wrapSlice(bytes, off, elementSize, owner);
      }
      return elementType.wrap(aggregateView(bytes, off, elementSize));
    }
    if (elemReader !== null && off + elementSize <= bytes.length) {
      return elemReader(bytes, off);
    }
    return readValue(bytes, elementType, off);
  };

  const readAt = (target, index, owner) => {
    if (index >= 0 && index < count) {
      return readAtOffset(target, index * elementSize, owner);
    }
    // Numeric index out of bounds -> undefined (JavaScript behavior)
    return undefined;
  };

  const readSliceAt = (target, index, receiver) => {
    if (index >= 0 && index < count) {
      return readAtOffset(SliceTarget.bytesOf(target), SliceTarget.offsetOf(target) + index * elementSize, receiver);
    }
    return undefined;
  };

  const writeAtOffset = (bytes, off, value) => {
    if (pointerElemType !== null) {
      writePointer(bytes, off, value);
    } else if (isArrayElem) {
      writeArrayField(bytes, { offset: off, size: elementSize, type: elementType }, value, true);
    } else if (isStructElem || isStructDef) {
      const def = isStructElem ? elementType._structDef || elementType._buildStruct() : elementType;
      writeNestedField(bytes, { offset: off, size: elementSize, type: def, cls: isStructElem ? elementType : undefined }, value);
    } else if (elemWriter !== null && off + elementSize <= bytes.length) {
      elemWriter(bytes, value, off);
    } else {
      writeValue(bytes, elementType, value, off);
    }
    return true;
  };

  const writeAt = (target, index, value) => {
    if (index < 0 || index >= count) {
      // CPython: IndexError("invalid index").
      throw new RangeError("invalid index");
    }
    return writeAtOffset(target, index * elementSize, value);
  };

  const writeSliceAt = (target, index, value) => {
    if (index < 0 || index >= count) {
      throw new RangeError("invalid index");
    }
    return writeAtOffset(SliceTarget.bytesOf(target), SliceTarget.offsetOf(target) + index * elementSize, value);
  };

  // Array over a copy of native memory (memory/mirror.js): a scalar or pointer
  // element is refreshed before it is read and copied back after it is
  // written (it is overwritten whole). Struct and array elements are
  // instances that synchronize themselves.
  const scalarElem = !isStructElem && !isStructDef && !isArrayElem;
  const mirroredReadAt = (target, index, owner) => {
    if (scalarElem && index >= 0 && index < count) refresh(target, index * elementSize, elementSize);
    return readAt(target, index, owner);
  };
  const mirroredWriteAt = (target, index, value) => {
    const result = writeAt(target, index, value);
    if (result && (scalarElem || (isArrayElem && (Buffer.isBuffer(value) || Buffer.isBuffer(value?._buffer))))) {
      flush(target, index * elementSize, elementSize);
    }
    return result;
  };
  const synced =
    (fn) =>
    (buf, ...args) => {
      refresh(buf);
      const result = fn(buf, ...args);
      flush(buf);
      return result;
    };
  const mirroredGetValue =
    getValue &&
    ((buf) => {
      refresh(buf);
      return getValue(buf);
    });
  const mirroredSetValue = setValue && synced(setValue);
  const mirroredSetRaw = synced(setRaw);
  const mirroredGetRaw = (buf) => {
    refresh(buf);
    return Buffer.from(buf);
  };

  // Proxy handler for array-like indexing: one per array type (and one for
  // copies of native memory), the buffer is the target.
  const makeHandler = (readAt, writeAt, getValue, setValue, setRaw, getRaw, isSlice = false) => ({
    // The elements are the indices below the count, whatever the byte size
    // (Array.prototype methods skip missing indices: zero-size elements).
    has(target, prop) {
      const index = fastIndex(prop);
      if (index === index) return index < count;
      return Reflect.has(isSlice ? SliceTarget.materialize(target) : target, prop);
    },
    // Object.keys / for...in / spread of properties: the element indices, not
    // the byte indices of the memory the array views.
    ownKeys(target) {
      const realTarget = isSlice ? SliceTarget.materialize(target) : target;
      const keys = Array.from({ length: count }, (_, i) => String(i));
      for (const key of Reflect.ownKeys(realTarget)) {
        if (typeof key !== "string" || fastIndex(key) !== fastIndex(key)) keys.push(key);
      }
      return keys;
    },
    getOwnPropertyDescriptor(target, prop) {
      const index = fastIndex(prop);
      if (index === index) return index < count ? { value: readAt(target, index, target), writable: true, enumerable: true, configurable: true } : undefined;
      const realTarget = isSlice ? SliceTarget.materialize(target) : target;
      return Reflect.getOwnPropertyDescriptor(realTarget, prop);
    },
    get(target, prop, receiver) {
      const fast = fastIndex(prop);
      if (fast === fast) {
        return readAt(target, fast, receiver);
      }

      if (charKind !== undefined) {
        if (prop === "value") return getValue(isSlice ? SliceTarget.materialize(target) : target);
        if (prop === "raw" && charKind === "char") return getRaw(isSlice ? SliceTarget.materialize(target) : target);
      }

      // Special case for _buffer to return the underlying buffer
      if (prop === "_buffer") {
        return isSlice ? SliceTarget.materialize(target) : target;
      }
      // Type of the array (argument checks: Python accepts only instances of
      // the same array type).
      if (prop === "_arrayType") {
        return publicType ?? ArrayCType;
      }
      // Python: the class attributes `_type_` and `_length_` through the instance.
      if (prop === "_type_") return ArrayCType._type_;
      if (prop === "_length_") return count;

      // Python ctypes parity: `len(arr)` returns the number of elements, not
      // the size in bytes of the buffer. Without this trap, `arr.length`
      // falls through to the underlying buffer and returns the byte count,
      // breaking the idiomatic `for (let i = 0; i < arr.length; i++)` pattern.
      if (prop === "length") return count;
      if (prop === "byteLength") return isSlice ? SliceTarget.sizeOf(target) : target.length;

      // Special case for toString to show array contents
      if (prop === "toString") {
        return function () {
          try {
            const arr = Array.from(this);
            return `[${arr.join(", ")}]`;
          } catch (e) {
            return "[error]";
          }
        }.bind(receiver);
      }

      // Intercept Symbol.iterator to iterate over elements, not bytes
      if (prop === Symbol.iterator) {
        return function* () {
          for (let i = 0; i < count; i++) {
            yield readAt(target, i, receiver);
          }
        };
      }

      // Ignore other Symbols
      if (typeof prop === "symbol") {
        if (prop === kResizeMemory) return isSlice ? () => undefined : (buffer) => resizeArrayMemory(this, target, buffer);
        const realTarget = isSlice ? SliceTarget.materialize(target) : target;
        const value = Reflect.get(realTarget, prop, realTarget);
        if (typeof value === "function") {
          return value.bind(realTarget);
        }
        return value;
      }

      // Canonical negative integer index (e.g. "-1") - intercept BEFORE checking target
      const index = signedIndex(prop);
      if (index !== undefined) {
        return readAt(target, index, receiver);
      }

      const method = elementMethods.get(prop);
      if (method !== undefined) return charKind !== undefined && prop === "slice" ? charSlice : method;
      if (prop === "toJSON") return elementsToJSON;

      // Members of an `Array` subclass (its methods, `constructor`).
      if (publicType !== undefined) {
        for (let proto = publicType.prototype; proto !== null && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
          if (Object.hasOwn(proto, prop)) return Reflect.get(proto, prop, receiver);
        }
      }

      // For everything else, use the normal buffer
      const realTarget = isSlice ? SliceTarget.materialize(target) : target;
      const value = Reflect.get(realTarget, prop, realTarget);
      // If it's a function, bind it to the target
      if (typeof value === "function") {
        return value.bind(realTarget);
      }
      return value;
    },
    set(target, prop, value) {
      const fast = fastIndex(prop);
      if (fast === fast) {
        return writeAt(target, fast, value);
      }

      if (charKind !== undefined) {
        if (prop === "value") {
          setValue(isSlice ? SliceTarget.materialize(target) : target, value);
          return true;
        }
        if (prop === "raw" && charKind === "char") {
          setRaw(isSlice ? SliceTarget.materialize(target) : target, value);
          return true;
        }
      }

      // Ignore Symbols
      if (typeof prop === "symbol") {
        const realTarget = isSlice ? SliceTarget.materialize(target) : target;
        return Reflect.set(realTarget, prop, value, realTarget);
      }

      // `length`/`byteLength` are read-only (Python Array parity).
      if (prop === "length" || prop === "byteLength") return false;

      const index = signedIndex(prop);
      if (index !== undefined) {
        return writeAt(target, index, value);
      }
      const realTarget = isSlice ? SliceTarget.materialize(target) : target;
      return Reflect.set(realTarget, prop, value, realTarget);
    },
    // Python: `del arr.value` is TypeError, `del arr.raw` AttributeError
    // (TypeError here, as for any delete that fails in strict mode).
    deleteProperty(target, prop) {
      if (charKind !== undefined && (prop === "value" || (prop === "raw" && charKind === "char"))) throw new TypeError(prop === "value" ? "can't delete attribute" : "cannot delete attribute");
      const realTarget = isSlice ? SliceTarget.materialize(target) : target;
      return Reflect.deleteProperty(realTarget, prop);
    },
  });
  const handler = makeHandler(readAt, writeAt, getValue, setValue, setRaw, getRaw, false);
  const sliceHandler = !mirrorsActive ? makeHandler(readSliceAt, writeSliceAt, getValue, setValue, setRaw, getRaw, true) : null;
  const mirroredHandler = mirrorsActive ? makeHandler(mirroredReadAt, mirroredWriteAt, mirroredGetValue, mirroredSetValue, mirroredSetRaw, mirroredGetRaw, false) : null;
  const handlerFor = (buffer) => (mirroredHandler !== null && isMirror(buffer) ? mirroredHandler : handler);
  // Instances owning their bytes (resize()): the same traps, another handler.
  const ownedHandler = { ...handler, owned: true };
  const wrapOwned = (bytes) => new Proxy(bytes, ownedHandler);
  // The target is an AggregateBytes view (inspect hook on its prototype); a
  // caller's Buffer is viewed, never modified.
  const wrap = (buffer) => {
    const bytes = asAggregateBytes(buffer);
    return new Proxy(bytes, handlerFor(bytes));
  };
  const wrapSlice = !mirrorsActive ? (bytes, offset, size, owner) => new Proxy(new SliceTarget(bytes, offset, size, owner), sliceHandler) : undefined;
  // Caller memory (an AggregateBytes is ctypes memory and registers nothing).
  const wrapCallerMemory = (buffer) => {
    registerForeignMemory(buffer);
    return wrap(buffer);
  };

  // Non-Proxy indexed view class for fixed-size native-endian scalar arrays
  // (used by callback struct fields): avoids Proxy allocation/trap overhead
  // while preserving full CPython write validation via elemWriter.
  const byteSize = count * elementSize;
  const directReader = publicType === undefined && isSimple && !isScalarSubclass(elementType) && charKind === undefined && !isPointerElem && !swapped && count <= 64 ? directBytesReader(elementType) : null;
  let wrapFast;
  if (directReader !== null) {
    class FastArrayView {
      // Own fields: defined, not assigned, so construction skips the Proxy guard below.
      [kArrayData];
      [kArrayOffset];
      [kArrayBuf];
      constructor(bytes, baseOffset = 0) {
        this[kArrayData] = bytes;
        this[kArrayOffset] = baseOffset;
        this[kArrayBuf] = undefined;
      }
      get [kArrayBytes]() {
        const b = this[kArrayData];
        return this[kArrayOffset] === 0 && b.byteLength === byteSize ? b : this._buffer;
      }
      get _buffer() {
        let buf = this[kArrayBuf];
        if (buf === undefined) {
          const b = this[kArrayData];
          const base = this[kArrayOffset];
          const slice = base === 0 && b.byteLength === byteSize ? b : b.subarray(base, base + byteSize);
          buf = ensureBuffer(slice);
          this[kArrayBuf] = buf;
        }
        return buf;
      }
      get _arrayType() {
        return publicType ?? ArrayCType;
      }
      get _type_() {
        return ArrayCType._type_;
      }
      get _length_() {
        return count;
      }
      get length() {
        return count;
      }
      get byteLength() {
        return this[kArrayData].byteLength === 0 ? 0 : byteSize;
      }
      toString() {
        try {
          return `[${Array.from(this).join(", ")}]`;
        } catch {
          return "[error]";
        }
      }
      [INSPECT_CUSTOM](_depth, options, inspect) {
        return inspect(Array.from(this), options);
      }
      toJSON() {
        return elementsToJSON.call(this);
      }
      *[Symbol.iterator]() {
        const b = this[kArrayData];
        const base = this[kArrayOffset];
        for (let i = 0; i < count; i++) {
          yield directReader(b, base + i * elementSize);
        }
      }
    }
    const proto = FastArrayView.prototype;
    for (const [methodName, methodFn] of elementMethods) {
      Object.defineProperty(proto, methodName, { value: methodFn, enumerable: false, configurable: true, writable: true });
    }
    for (let i = 0; i < count; i++) {
      const off = i * elementSize;
      Object.defineProperty(proto, i, {
        get() {
          return directReader(this[kArrayData], this[kArrayOffset] + off);
        },
        set(value) {
          elemWriter(this._buffer, value, off);
        },
        enumerable: true,
        configurable: true,
      });
    }
    // Python: assigning an element out of range is IndexError ("invalid
    // index"). Indices in range are accessors of the prototype; any other
    // index reaches this guard instead of becoming a plain property.
    Object.setPrototypeOf(
      proto,
      new Proxy(Object.create(Object.getPrototypeOf(proto)), {
        set(target, prop, value, receiver) {
          if (signedIndex(prop) !== undefined) throw new RangeError("invalid index");
          return Reflect.set(target, prop, value, receiver);
        },
      }),
    );
    wrapFast = (bytes, baseOffset = 0) => new FastArrayView(bytes, baseOffset);
  }

  const fastScalarWriter = !pointerElemType && !isArrayElem && !isStructElem && !isStructDef && elemWriter !== null && elementSize > 0 ? elemWriter : null;

  // create automatically returns the proxy
  const create = (values) => {
    const buffer = new AggregateBytes(byteSize);
    if (Array.isArray(values)) {
      const len = values.length;
      if (fastScalarWriter !== null && len <= count) {
        for (let i = 0; i < len; i++) {
          fastScalarWriter(buffer, values[i], i * elementSize);
        }
      } else {
        // Python checks each value before the count (writeAt: "invalid index").
        for (let i = 0; i < len; i++) {
          writeAt(buffer, i, values[i]);
        }
      }
    } else if (typeof values === "string" && setValue !== undefined) {
      // c_char * n / c_wchar * n: same encoding as `.value` (UTF-8 / wchar_t).
      setValue(buffer, values);
    } else if (typeof values === "string") {
      if (values.length > count) {
        throw new RangeError(`too many initializers (${values.length} > ${count})`);
      }
      for (let i = 0; i < values.length; i++) {
        writeAt(buffer, i, values.charCodeAt(i));
      }
    }
    return wrapOwned(buffer);
  };

  // Python: (c_int * 3).from_buffer / from_buffer_copy / from_address, with
  // the checks and messages of Structure / SimpleCData.
  const from_buffer = (source, offset = 0) => {
    offset = offsetArgument(offset);
    const bytes = sourceBytes(source, offset, byteSize, "from_buffer");
    registerForeignMemory(source, bytes);
    if (wrapSlice !== undefined && Buffer.isBuffer(bytes)) return wrapSlice(bytes, offset, byteSize);
    return wrap(aggregateView(bytes, offset, byteSize));
  };
  const from_buffer_copy = (source, offset = 0) => {
    offset = offsetArgument(offset);
    const bytes = sourceBytes(source, offset, byteSize, "from_buffer_copy");
    const copy = new AggregateBytes(byteSize);
    copyInstance(copy, 0, byteSize, bytes, offset, ArrayCType);
    return wrapOwned(copy);
  };
  const from_address = (address) => {
    if (byteSize === 0) {
      addressBuffer(address, 1, () => undefined);
      return wrap(new AggregateBytes(0));
    }
    return wrap(addressBuffer(address, byteSize, ptrToBuffer));
  };

  // A byte-swapped array is named after the swapped element type, as in
  // CPython (c_long_be_Array_3 in a BigEndianStructure on a little-endian host).
  const swappedElement = swapped && isSimple ? swappedScalarType(elementType) : undefined;
  const elemName = swappedElement !== undefined && swappedElement !== elementType ? swappedElement.name : typeof elementType === "function" ? ctypesTypeName(elementType) : elementType?._pointerTo !== undefined ? String(elementType) : "struct";
  // Python: the array type is called with the elements, (c_int * 3)(1, 2, 3)
  // → array(c_int, 3)(1, 2, 3) (also with `new`). `.create([...])` remains.
  const off2 = elementSize * 2;
  const off3 = elementSize * 3;
  const ArrayCType =
    fastScalarWriter !== null
      ? function (a0, a1, a2, a3) {
          const buffer = new AggregateBytes(byteSize);
          const len = arguments.length;
          if (len === 0) return wrapOwned(buffer);
          if (len <= count) {
            if (len === 1) {
              fastScalarWriter(buffer, a0, 0);
              return wrapOwned(buffer);
            }
            if (len === 2) {
              fastScalarWriter(buffer, a0, 0);
              fastScalarWriter(buffer, a1, elementSize);
              return wrapOwned(buffer);
            }
            if (len === 3) {
              fastScalarWriter(buffer, a0, 0);
              fastScalarWriter(buffer, a1, elementSize);
              fastScalarWriter(buffer, a2, off2);
              return wrapOwned(buffer);
            }
            if (len === 4) {
              fastScalarWriter(buffer, a0, 0);
              fastScalarWriter(buffer, a1, elementSize);
              fastScalarWriter(buffer, a2, off2);
              fastScalarWriter(buffer, a3, off3);
              return wrapOwned(buffer);
            }
            for (let i = 0; i < len; i++) {
              fastScalarWriter(buffer, arguments[i], i * elementSize);
            }
            return wrapOwned(buffer);
          }
          for (let i = 0; i < len; i++) {
            writeAt(buffer, i, arguments[i]);
          }
          return wrapOwned(buffer);
        }
      : function () {
          const buffer = new AggregateBytes(byteSize);
          const len = arguments.length;
          for (let i = 0; i < len; i++) {
            writeAt(buffer, i, arguments[i]);
          }
          return wrapOwned(buffer);
        };
  let swappedType;
  // An instance, or a create_string_buffer / create_unicode_buffer array of
  // the same element type and length (a c_char / c_wchar array in CPython).
  const isArrayParameter = (value) =>
    value instanceof ArrayCType ||
    sameCDataType(value?._arrayType, ArrayCType) ||
    (charKind !== undefined && !swapped && publicType === undefined && ArrayBuffer.isView(value) && value._arrayType === undefined && value._charKind === charKind && value.byteLength === count * elementSize);
  function arrayFromParam(value) {
    return cdataFromParam(ArrayCType, value, isArrayParameter, (reference) => reference.type !== undefined && isCDataSubtype(reference.type, elementType));
  }
  arrayFromParam[kDefaultFromParam] = true;

  // `length` (number of elements) and `name` are non-writable own properties
  // of functions: they must be redefined with defineProperties.
  Object.defineProperties(ArrayCType, {
    name: { value: publicType?.name ?? `${elemName}_Array_${count}`, configurable: true },
    [Symbol.hasInstance]: {
      value(instance) {
        return instance !== null && typeof instance === "object" && instance._arrayType === (publicType ?? ArrayCType);
      },
      configurable: true,
    },
    // Type information (Python ctypes: _type_ and _length_)
    elementType: { value: elementType, enumerable: true },
    length: { value: count, enumerable: true },
    // Python: the element type of a byte-swapped array is the swapped type.
    _type_: { value: swappedElement ?? elementType, enumerable: true },
    _length_: { value: count, enumerable: true },

    // Delegated methods
    getSize: { value: () => nativeArray.getSize(), enumerable: true },
    getLength: { value: () => nativeArray.getLength(), enumerable: true },
    getAlignment: { value: () => nativeArray.getAlignment(), enumerable: true },

    create: { value: create, enumerable: true },

    // Explicit wrap method: Node API over caller memory, which bounds pointer
    // arithmetic from the array (a pooled Buffer shares its backing store).
    // Internal views of ctypes memory use _wrapView.
    wrap: { value: wrapCallerMemory, enumerable: true },
    _wrapView: { value: wrap },
    _wrapSlice: { value: wrapSlice },
    _wrapFast: { value: wrapFast },

    // CPython CDataType_from_param: an instance of this array type (or an
    // object whose `_as_parameter_` is one), else TypeError. The call path
    // keeps its own converter (kDefaultFromParam).
    from_param: { value: arrayFromParam, writable: true, configurable: true },

    // Python ctypes: instances on existing memory
    from_buffer: { value: from_buffer, enumerable: true },
    from_buffer_copy: { value: from_buffer_copy, enumerable: true },
    from_address: { value: from_address, enumerable: true },
    // Python: (c_int * 3).in_dll(library, name), an exported array variable.
    in_dll: { value: (library, name) => wrap(inDllBuffer(library, name, byteSize, ptrToBuffer)), enumerable: true },

    // Character arrays: type and conversion from/to string (struct fields).
    _charKind: { value: charKind },
    getValue: { value: mirrorsActive && getValue ? (buf) => (isMirror(buf) ? mirroredGetValue : getValue)(buf) : getValue },
    setValue: { value: mirrorsActive && setValue ? (buf, ...args) => (isMirror(buf) ? mirroredSetValue : setValue)(buf, ...args) : setValue },

    // For compatibility, expose the native array (needed for StructType.addField)
    _native: { value: nativeArray },

    // Helper to check if this is an ArrayType wrapper
    _isArrayType: { value: true },
    // The `Array` subclass this type was built for (a class of its own, see arrayClassMatches);
    // its byte-swapped form is a plain array type (CPython: _type_.__ctype_be__ * _length_).
    _arrayClass: { value: publicType },
    _swapped_: { value: swapped },
    _swappedType: {
      get() {
        if (swapped) return ArrayCType;
        if (swappedType === undefined) {
          // CPython: the byte-swapped form of T * n is _other_endian(T) * n,
          // the interned array type (a 1-byte element is its own other endian).
          const swappedElement = isSimple ? (LITTLE_ENDIAN ? elementType.__ctype_be__ : elementType.__ctype_le__) : isArrayElem ? elementType._swappedType : undefined;
          if (internArrayType !== undefined && swappedElement !== undefined) {
            swappedType = internArrayType(swappedElement, count);
          } else {
            swappedType = array(elementType, count, sizeof, alloc, readValue, writeValue, Structure, Union, ArrayType, voidPointerType, ptrToBuffer, true);
            Object.defineProperty(swappedType, "_baseArrayType", { value: ArrayCType });
          }
        }
        return swappedType;
      },
    },
  });

  const wrapField =
    wrapSlice !== undefined
      ? (buffer, owner) => wrapSlice(buffer, 0, buffer.length, owner)
      : (buffer, owner) => {
          // Keep the owner on this proxy's handler, not on the shared bytes or array type.
          const bytes = asAggregateBytes(buffer);
          const { get, set, has, ownKeys, getOwnPropertyDescriptor, deleteProperty } = handlerFor(bytes);
          return new Proxy(bytes, { get, set, has, ownKeys, getOwnPropertyDescriptor, deleteProperty, owner });
        };
  fieldWrappers.set(ArrayCType, wrapField);
  if (publicType !== undefined) fieldWrappers.set(publicType, wrapField);
  return ArrayCType;
}

// Static members of an array type that an `Array` subclass takes from the
// array type built from its `_type_` and `_length_`.
const delegatedMembers = ["elementType", "getSize", "getLength", "getAlignment", "create", "wrap", "_wrapView", "_wrapSlice", "_wrapFast", "_charKind", "getValue", "setValue", "_native", "_swapped_", "_swappedType"];

/**
 * Creates the abstract `Array` base class (Python `ctypes.Array`):
 * `class T extends Array { static _type_ = c_int; static _length_ = 13 }`
 * is an array type with the layout of `ARRAY(c_int, 13)`, built when the
 * class is first used. Its instances are the array instances of that layout
 * (`instanceof T`, `_type_`, `_length_`, the methods of the class).
 *
 * @param {Function} makeArrayType - (elementType, length, publicType) => array type, not cached
 * @returns {Function} The Array base class
 * @private
 */
export function createArrayBase(makeArrayType) {
  const arrayTypes = new WeakMap();

  // Python (PyCArrayType_init): `_length_` is checked before `_type_`.
  function arrayTypeOf(cls) {
    let type = arrayTypes.get(cls);
    if (type !== undefined) return type;
    if (cls === CArray) throw new TypeError("abstract class");
    let length = cls._length_;
    if (length === undefined) throw new AttributeError("class must define a '_length_' attribute");
    if (typeof length === "boolean" || typeof length === "bigint") length = Number(length);
    else if (typeof length !== "number" || !Number.isInteger(length)) throw new TypeError("The '_length_' attribute must be an integer");
    if (length < 0) throw new RangeError("The '_length_' attribute must not be negative");
    // Python: larger than Py_ssize_t (OverflowError); here an exact JS integer.
    if (!Number.isSafeInteger(length)) throw new RangeError("The '_length_' attribute is too large");
    const elementType = cls._type_;
    if (elementType === undefined) throw new AttributeError("class must define a '_type_' attribute");
    type = makeArrayType(elementType, length, cls);
    arrayTypes.set(cls, type);
    // Python len(T()) / T._length_; Node: `type.length` is the element count.
    Object.defineProperty(cls, "length", { value: length, configurable: true });
    return type;
  }

  /**
   * Abstract base of the array types (Python `ctypes.Array`). Exported as
   * `Array`: importing it shadows the global `Array` in that module.
   */
  class CArray {
    constructor(a0, a1, a2, a3) {
      // The instance is the array of the layout (a Proxy over its bytes).
      const fn = arrayTypeOf(new.target);
      switch (arguments.length) {
        case 0:
          return fn();
        case 1:
          return fn(a0);
        case 2:
          return fn(a0, a1);
        case 3:
          return fn(a0, a1, a2);
        case 4:
          return fn(a0, a1, a2, a3);
        default:
          return Reflect.apply(fn, undefined, arguments);
      }
    }

    // `x instanceof Array`: any ctypes array (create_string_buffer included);
    // `x instanceof T`: an instance of T or of a subclass of T.
    static [Symbol.hasInstance](value) {
      if (value === null || (typeof value !== "object" && typeof value !== "function")) return false;
      const type = value._arrayType;
      if (this === CArray) return type?._isArrayType === true || (type === undefined && ArrayBuffer.isView(value) && value._charKind !== undefined);
      for (let c = type; typeof c === "function"; c = Object.getPrototypeOf(c)) {
        if (c === this) return true;
        if (c === CArray) break;
      }
      return false;
    }

    static get _isArrayType() {
      return this === CArray ? undefined : true;
    }

    static get _arrayClass() {
      return this === CArray ? undefined : this;
    }

    static from_param(value) {
      if (value instanceof this) return value;
      if (this === CArray) throw new TypeError(`expected _ctypes.Array instance instead of ${parameterTypeName(value)}`);
      return arrayTypeOf(this).from_param(value);
    }

    static from_buffer(source, offset) {
      return arrayTypeOf(this).from_buffer(source, offset);
    }

    static from_buffer_copy(source, offset) {
      return arrayTypeOf(this).from_buffer_copy(source, offset);
    }

    static from_address(address) {
      return arrayTypeOf(this).from_address(address);
    }

    static in_dll(library, name) {
      return arrayTypeOf(this).in_dll(library, name);
    }
  }
  Object.defineProperty(CArray, "length", { value: 0, configurable: true });
  CArray.from_param[kDefaultFromParam] = true;
  for (const name of delegatedMembers) {
    Object.defineProperty(CArray, name, {
      get() {
        return this === CArray ? undefined : arrayTypeOf(this)[name];
      },
      configurable: true,
    });
  }
  return CArray;
}
