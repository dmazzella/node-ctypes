/**
 * @file pointer-ops.js
 * @module cdata/pointer-ops
 * @description Pointer operations: addressOf, byref, cast, ptrToBuffer and pointer().
 */
import { isFunctionPointer as isFunctionObject, ByrefBuffer, byrefOwners, aggregateClassOf, aggregateLayoutOf, functionPrototypeOf } from "../../protocol/brands.js";
import { parameterTypeName } from "../../protocol/type-names.js";
import { writePointerField } from "./pointer-field.js";
import { keepAlive, offsetArgument, boundToOwner, boundMemory, keepFunctionOwner, pointerValue } from "../../memory/ownership.js";
import { mirrorAddress } from "../../memory/mirror.js";
import { checkUsableMemory } from "../../memory/detached.js";
import { encodeWide } from "../../memory/buffer.js";
import { ArgumentError } from "../../protocol/errors.js";

export const kPointerMemory = Symbol("pointerMemory");

/**
 * Gets the memory address of a buffer or pointer.
 *
 * **Python ctypes Compatibility**:
 * Direct equivalent to Python's `ctypes.addressof()`.
 *
 * @param {Buffer|Object|Function} ptr - Memory, ctypes instance or function pointer
 * @param {Function} alloc - alloc function reference
 * @param {Object} native - Native module reference
 * @returns {bigint} Memory address as BigInt
 *
 * @example Get buffer address
 * ```javascript
 * import { addressOf } from 'node-ctypes';
 *
 * const buf = Buffer.alloc(64);
 * const addr = addressOf(buf);
 * console.log(addr); // 0x7f8e4c000000n (example address)
 * ```
 *
 * @example Address of SimpleCData instance
 * ```javascript
 * const val = new c_int32(42);
 * const addr = addressOf(val._buffer);
 * ```
 */
export function addressOf(ptr, alloc, native) {
  // Pointer: the address of the pointer itself (Python addressof(p)), not the
  // one of the memory it points to.
  if (ptr && typeof ptr === "object" && ptr._pointerType !== undefined) {
    ptr = ptr._pointerSlot;
  }
  // Object wrapper (SimpleCData, Structure, Union, array proxy) → unwrap to the Buffer.
  // Array instances are Proxies over a Buffer: Buffer.isBuffer() is true in JS
  // but the native module does not see a Buffer, so `_buffer` is always used if present.
  if (ptr && typeof ptr === "object" && Buffer.isBuffer(ptr._buffer)) {
    ptr = ptr._buffer;
  }
  // Function pointer: the address of the slot holding its code address.
  if (typeof ptr === "function" && isFunctionObject(ptr) && typeof ptr.address === "bigint") ptr = functionSlot(ptr, native);
  if (Buffer.isBuffer(ptr) || ArrayBuffer.isView(ptr) || ptr instanceof ArrayBuffer) {
    // Native API returns the buffer's memory address in one V8 boundary
    // crossing. The fallback path below (tempBuf + writeValue) is kept
    // for backward compatibility with older .node binaries that do not
    // expose `addressOf`.
    if (native.addressOf) return native.addressOf(ptr);
    const tempBuf = alloc(native.POINTER_SIZE);
    native.writeValue(tempBuf, native.CType.POINTER, ptr, 0);
    if (native.POINTER_SIZE === 8) return tempBuf.readBigUInt64LE(0);
    return BigInt(tempBuf.readUInt32LE(0));
  }
  throw new TypeError(`addressof() argument must be _ctypes._CData, not ${ptr === null || ptr === undefined ? "None" : parameterTypeName(ptr)}`);
}

// Pointer-sized slot holding the code address of a function pointer object
// (CPython's b_ptr of a CFuncPtr), kept alive with the function.
const functionSlots = new WeakMap();
export function functionSlot(fn, native) {
  let slot = functionSlots.get(fn);
  if (slot === undefined) {
    slot = Buffer.alloc(native.POINTER_SIZE);
    writePointerField(slot, 0, fn.address, native.POINTER_SIZE);
    keepAlive(slot, 0, fn);
    functionSlots.set(fn, slot);
  }
  return slot;
}

/**
 * Passes an object by reference (Python byref equivalent).
 *
 * Returns an owner-retaining byte view, or an address carrier for offsets
 * outside the known buffer range.
 * This is useful for passing arguments to C functions that expect pointers.
 *
 * **Python ctypes Compatibility**:
 * Direct equivalent to Python's `ctypes.byref()`. Used to pass arguments by
 * reference without creating a full POINTER() type.
 *
 * @param {Buffer|Object} obj - Object to pass by reference
 *   - SimpleCData instance (has _buffer property)
 *   - Buffer object
 *   - Structure instance (has _buffer property)
 * @param {number} [offset=0] - Signed byte offset
 * @returns {Buffer|Object} Buffer view or owner-retaining address carrier
 * @throws {TypeError} If obj is not a ctypes instance or Buffer
 *
 * @example Pass SimpleCData by reference
 * ```javascript
 * import { byref, c_int32, CDLL } from 'node-ctypes';
 *
 * const libc = new CDLL(null);
 * const value = new c_int32(0);
 *
 * // C function: void get_value(int *out);
 * const get_value = libc.func('get_value', c_void, [c_void_p]);
 * get_value(byref(value));
 *
 * console.log(value.value); // Value set by C function
 * ```
 *
 * @example Pass struct by reference
 * ```javascript
 * class Point extends Structure {
 *   static _fields_ = [['x', c_int32], ['y', c_int32]];
 * }
 *
 * const point = Point.create({ x: 10, y: 20 });
 *
 * // C function: void move_point(Point *p, int dx, int dy);
 * const move_point = libc.func('move_point', c_void, [c_void_p, c_int32, c_int32]);
 * move_point(byref(point), 5, 10);
 * ```
 */
export function byref(obj, offset = 0, native) {
  if (offset === 0 && obj !== null && typeof obj === "object" && obj._isSimpleCDataInstance === true) {
    const buffer = obj._buffer;
    if (Buffer.isBuffer(buffer)) {
      return new ByrefBuffer(buffer.buffer, buffer.byteOffset, buffer.byteLength, { owner: obj, type: obj.constructor, offset: 0 });
    }
  }
  offset = offsetArgument(offset);
  let buffer;
  // Pointer: the memory of the pointer (T**), so a C function can write an
  // address there and re-point it (Python byref(p)).
  if (obj && typeof obj === "object" && obj._pointerType !== undefined) {
    buffer = obj._pointerSlot;
  }
  // SimpleCData instance or Structure instance - return its buffer
  else if (obj && obj._buffer && Buffer.isBuffer(obj._buffer)) buffer = obj._buffer;
  // Buffer - return as-is (not another byref())
  else if (Buffer.isBuffer(obj) && !byrefOwners.has(obj)) buffer = obj;
  // Function pointer: the slot holding its code address (Python byref(f)).
  else if (isFunctionObject(obj) && typeof obj.address === "bigint") buffer = functionSlot(obj, native);
  if (buffer === undefined) throw new TypeError(`byref() argument must be a ctypes instance, not '${parameterTypeName(obj)}'`);
  const type = obj._pointerType ?? obj._arrayType ?? (obj.constructor?._isSimpleCData === true ? obj.constructor : (aggregateClassOf(obj) ?? aggregateLayoutOf(obj))) ?? (typeof obj === "function" ? functionPrototypeOf(obj) : undefined);
  const record = { owner: obj, type, offset };
  if (offset >= 0 && offset <= buffer.length) {
    return new ByrefBuffer(buffer.buffer, buffer.byteOffset + offset, buffer.length - offset, record);
  }
  const view = { address: (mirrorAddress(buffer) ?? native.addressOf(buffer)) + BigInt(offset) };
  Object.defineProperty(view, "_as_parameter_", { value: view.address });
  byrefOwners.set(view, record);
  return view;
}

/**
 * Casts a pointer to a different pointer type.
 *
 * Reinterprets the address of `ptr` as `targetType`: the result refers to the
 * same memory and keeps the source alive. This is a low-level operation that
 * should be used with caution.
 *
 * **Python ctypes Compatibility**:
 * Direct equivalent to Python's `ctypes.cast()`: `targetType` must be a
 * pointer type, otherwise a TypeError is thrown (also for a NULL source).
 *
 * @param {Buffer|bigint|number|Object|null} ptr - Source: an address, a Buffer,
 *   a ctypes instance or array (its memory), a pointer, c_void_p, c_char_p or
 *   c_wchar_p instance (its value), or null
 * @param {Function|Object} targetType - Pointer type: `POINTER(T)`, `c_void_p`,
 *   `c_char_p`, `c_wchar_p` or a CFUNCTYPE/WINFUNCTYPE prototype
 * @param {Function} readValue - readValue function reference
 * @param {Function} sizeof - sizeof function reference
 * @param {Function} ptrToBuffer - ptrToBuffer function reference
 * @returns {Object|Function} An instance of `targetType`
 * @throws {TypeError} If targetType is not a pointer type or ptr is invalid
 *
 * @example Reinterpret memory through a pointer
 * ```javascript
 * import { cast, POINTER, c_int32, c_float } from 'node-ctypes';
 *
 * const buf = Buffer.from([0x00, 0x00, 0x80, 0x3F]); // 1.0 as float
 * cast(buf, POINTER(c_int32)).contents.value; // 1065353216
 * cast(buf, POINTER(c_float)).contents.value; // 1.0
 * ```
 *
 * @example Cast to a struct pointer
 * ```javascript
 * class Header extends Structure {
 *   static _fields_ = [
 *     ['magic', c_uint32],
 *     ['version', c_uint32]
 *   ];
 * }
 *
 * const buf = Buffer.from([0x4D, 0x5A, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00]);
 * const header = cast(buf, POINTER(Header)).contents;
 * console.log(header.magic, header.version); // 23117 1
 * ```
 */
export function cast(ptr, targetType, readValue, sizeof, ptrToBuffer, native) {
  // CPython parity: cast() only targets pointer types (POINTER(T), c_void_p,
  // c_char_p, c_wchar_p, CFUNCTYPE/WINFUNCTYPE), whatever the source (a NULL
  // source included). Dereferencing an address as another type would read
  // arbitrary memory.
  if (!isPointerType(targetType, native)) {
    throw new TypeError(`cast() argument 2 must be a pointer type, not ${targetType === null || targetType === undefined ? String(targetType) : (targetType.name ?? typeof targetType)}`);
  }
  if (ptr !== null && ptr !== undefined && typeof ptr !== "object" && typeof ptr !== "function") ptr = primitiveCastSource(ptr, native);
  else if (ArrayBuffer.isView(ptr) && !Buffer.isBuffer(ptr)) ptr = Buffer.from(checkUsableMemory(ptr).buffer, ptr.byteOffset, ptr.byteLength);
  else if (ptr instanceof ArrayBuffer) ptr = Buffer.from(checkUsableMemory(ptr));
  else if (isScalarSource(ptr, native)) throw castSourceError(ptr);

  // PointerTypeDef — return a PointerInstance via fromAddress() or fromBuffer()
  // Python equivalent: cast(c_void_p(addr), POINTER(c_int32)) — read stored address
  // Python equivalent: cast(arr, POINTER(c_int32))  — pointer to arr's memory
  // Python equivalent: cast(p, POINTER(c_double))   — pointer to same memory as p
  if ((typeof targetType === "object" || typeof targetType === "function") && targetType !== null && targetType._pointerTo !== undefined) {
    if (!ptr) return targetType.fromAddress(0n);
    // PointerInstance — use its address/buffer (Python: cast(p, POINTER(OtherType)))
    if (ptr && typeof ptr === "object" && typeof ptr.address === "bigint") {
      if (ptr._buffer) {
        return targetType._fromMemory(ptr._buffer);
      }
      return targetType.fromAddress(ptr.address, ptr);
    }

    // ctypes object with _buffer — distinguish data objects from pointer-value objects
    // Note: array proxies are Buffer.isBuffer()==true but also have ._buffer, so don't exclude Buffers
    if (ptr && typeof ptr === "object" && ptr._buffer && Buffer.isBuffer(ptr._buffer)) {
      // SimpleCData storing a pointer/address value (c_void_p, c_char_p,
      // c_wchar_p) → read the stored address value from the buffer
      if (ptr.constructor && ptr.constructor._isSimpleCData && isPointerValued(ptr.constructor, native)) {
        // Python: the result keeps the source alive (the string of a c_char_p).
        return targetType.fromAddress(castSourceAddress(ptr, native), ptr);
      }
      // Array, Structure, Union — pointer to their data buffer
      // Python: cast(arr, POINTER(c_int32)) points to arr's memory
      return targetType._fromMemory(ptr._buffer);
    }

    // Generic Buffer → Python ctypes semantics: `cast(buf, POINTER(T))`
    // returns a pointer TO the memory of the buffer (fromBuffer), it does NOT
    // read the bytes of the buffer as a pointer value.
    //
    // The "buffer read as address" branch above remains only for SimpleCData
    // of type CTYPES_POINTER (c_void_p, c_char_p, etc.), whose internal buffer
    // really stores a pointer.
    if (Buffer.isBuffer(ptr)) {
      // byref(obj, offset): the memory of obj, from its start.
      const reference = byrefOwners.get(ptr);
      return targetType._fromMemory(reference !== undefined ? boundToOwner(ptr, reference.owner) : boundMemory(ptr));
    }

    return targetType.fromAddress(castSourceAddress(ptr, native), ptr);
  }

  if (typeof targetType === "function" && targetType._isFuncPtr === true) {
    if (ptr === null || ptr === undefined) return targetType(0n);
    return keepFunctionOwner(targetType(castSourceAddress(ptr, native)), ptr);
  }

  // c_void_p / c_char_p / c_wchar_p: an instance pointing to the source,
  // which it keeps alive (Python: cast(buf, c_void_p).value == addressof(buf)).
  const result = new targetType();
  writePointerField(result._buffer, 0, ptr == null || ptr === 0 || ptr === 0n ? 0n : castSourceAddress(ptr, native), native.POINTER_SIZE);
  if (typeof ptr === "object" || typeof ptr === "function") keepAlive(result._buffer, 0, ptr);
  return result;
}

// Target types accepted by cast(): POINTER(T), CFUNCTYPE/WINFUNCTYPE and the
// pointer-valued simple types.
function isPointerType(type, native) {
  if (type === null || (typeof type !== "object" && typeof type !== "function")) return false;
  if (type._pointerTo !== undefined) return true;
  if (typeof type === "function" && type._isFuncPtr === true) return true;
  return typeof type === "function" && type._isSimpleCData === true && isPointerValued(type, native);
}

function isPointerValued(type, native) {
  return type._type === native.CType.POINTER || type._type === native.CType.STRING || type._type === native.CType.WSTRING;
}

// Address given by a cast() source, as Python's c_void_p.from_param: the value
// of pointers, c_void_p, c_char_p and c_wchar_p, the memory of the others.
// Primitive cast() source, as c_void_p.from_param: an integer (bool included)
// wraps to the pointer width, a string is its wchar_t* (a Buffer the result
// keeps alive); other primitives are an ArgumentError.
function primitiveCastSource(ptr, native) {
  const bits = native.POINTER_SIZE * 8;
  if (typeof ptr === "bigint") return BigInt.asUintN(bits, ptr);
  if (typeof ptr === "number" && Number.isInteger(ptr)) return BigInt.asUintN(bits, BigInt(ptr));
  if (typeof ptr === "boolean") return ptr ? 1n : 0n;
  if (typeof ptr === "string") return encodeWide(`${ptr}\0`, native.WCHAR_SIZE);
  throw castSourceError(ptr);
}

// Python c_void_p.from_param takes no simple instance other than c_void_p,
// c_char_p and c_wchar_p (cast(c_int(5), ...) is an ArgumentError).
function isScalarSource(ptr, native) {
  return ptr !== null && typeof ptr === "object" && ptr._isSimpleCDataInstance === true && !isPointerValued(ptr.constructor, native);
}

function castSourceError(ptr) {
  return new ArgumentError(`argument 1: TypeError: '${parameterTypeName(ptr)}' object cannot be interpreted as ctypes.c_void_p`);
}

/**
 * Address of a `c_void_p` argument of a Python ctypes helper (memoryview_at),
 * as c_void_p.from_param: an integer, null, an array, pointer, c_void_p /
 * c_char_p / c_wchar_p instance, byref(), a function pointer or bytes-like
 * memory, after `_as_parameter_` resolution; other simple instances and
 * Structure / Union instances are an ArgumentError.
 *
 * @param {*} ptr - Argument
 * @param {Object} native - Native module reference
 * @returns {bigint} Address
 */
export function voidPointerAddress(ptr, native) {
  if (ptr !== null && (typeof ptr === "object" || typeof ptr === "function")) {
    const aggregate = aggregateLayoutOf(ptr) !== undefined && ptr._arrayType === undefined && ptr._pointerType === undefined && Buffer.isBuffer(ptr._buffer);
    if (aggregate || isScalarSource(ptr, native)) throw castSourceError(ptr);
    if (ptr._pointerType === undefined && !Buffer.isBuffer(ptr) && !Buffer.isBuffer(ptr._buffer) && !byrefOwners.has(ptr)) throw castSourceError(ptr);
  }
  return castSourceAddress(ptr, native);
}

function castSourceAddress(ptr, native) {
  if (ptr === null || ptr === undefined) return 0n;
  if (typeof ptr !== "object" && typeof ptr !== "function") {
    ptr = primitiveCastSource(ptr, native);
    if (typeof ptr === "bigint") return ptr;
  }
  if (ptr !== null && (typeof ptr === "object" || typeof ptr === "function")) {
    if (ptr._pointerType !== undefined) return ptr.address;
    const T = ptr.constructor;
    if (T?._isSimpleCData === true && isPointerValued(T, native)) {
      return pointerValue(ptr);
    }
    if (Buffer.isBuffer(ptr._buffer)) return addressOf(ptr._buffer, null, native);
    if (Buffer.isBuffer(ptr)) return addressOf(ptr, null, native);
    const parameter = ptr._as_parameter_;
    if (parameter !== undefined) {
      if (isScalarSource(parameter, native)) throw castSourceError(parameter);
      return castSourceAddress(parameter, native);
    }
  }
  throw castSourceError(ptr);
}

/**
 * Buffer over the memory at an address, used by `from_address`, `cast` and
 * pointers (not exported: the public, Python-compatible way is
 * `array(c_uint8, n).from_address(address)`). Where external buffers are not
 * allowed it is a synchronized copy (see memory/mirror.js).
 *
 * @param {bigint|number} address - Memory address
 * @param {number} size - Size in bytes
 * @param {Object} native - Native module reference
 * @returns {Buffer|null} Buffer over the address, `null` for NULL
 * @private
 */
export function ptrToBuffer(address, size, native) {
  return native.ptrToBuffer(address, size);
}

/**
 * Creates a pointer to an existing ctypes object.
 * Python ctypes compatible: pointer(obj) returns a pointer to obj.
 *
 * @param {Object} obj - Object to create pointer to (must have ._buffer or be a Buffer)
 * @param {Function} POINTER_fn - POINTER function reference
 * @param {Function} sizeof - sizeof function reference
 * @param {Function} alloc - alloc function reference
 * @param {Function} readValue - readValue function reference
 * @param {Function} writeValue - writeValue function reference
 * @param {Function} c_void_p - c_void_p type reference
 * @param {Object} native - Native module reference
 * @returns {Object} Pointer instance pointing to obj
 */
export function pointer(obj, POINTER_fn, sizeof, alloc, readValue, writeValue, c_void_p, native, array_fn, c_char, c_wchar) {
  if (obj !== null && typeof obj === "object" && obj._isSimpleCDataInstance === true) {
    const buf = obj._buffer;
    if (Buffer.isBuffer(buf)) {
      const Ctor = obj.constructor;
      const PtrType = Ctor.__pointer_type__ ?? POINTER_fn(Ctor, sizeof, alloc, readValue, writeValue, c_void_p, native);
      return PtrType._fromMemory(buf);
    }
  }
  let targetBuffer;
  let baseType;

  if (obj !== null && typeof obj === "object" && obj._pointerType !== undefined) {
    targetBuffer = obj._pointerSlot;
    baseType = obj._pointerType;
  }
  // Array proxies expose their actual memory through _buffer.
  else if (obj !== null && typeof obj === "object" && Buffer.isBuffer(obj._buffer)) {
    // Structure/Union instance, array or SimpleCData with _buffer
    targetBuffer = obj._buffer;
    // Get the base type for POINTER creation
    if (obj._arrayType !== undefined) {
      // Python: pointer(c_int * 3 instance) is a POINTER(c_int * 3).
      baseType = obj._arrayType;
    } else if (obj.constructor?._isSimpleCData === true) {
      // SimpleCData instance - use the class itself (c_int32, c_double, etc.)
      baseType = obj.constructor;
    } else {
      const def = aggregateLayoutOf(obj);
      baseType = def ? (aggregateClassOf(obj) ?? def) : c_void_p;
    }
  } else if (Buffer.isBuffer(obj) && !byrefOwners.has(obj)) {
    // Raw memory: element access stays inside this Buffer (a pooled Buffer
    // shares its backing store with unrelated Buffers).
    targetBuffer = boundMemory(obj);
    // create_string_buffer() / create_unicode_buffer() are c_char * N / c_wchar * N in CPython.
    if (obj._charKind === "char" && array_fn && c_char) {
      baseType = array_fn(c_char, obj.length);
    } else if (obj._charKind === "wchar" && array_fn && c_wchar) {
      baseType = array_fn(c_wchar, Math.floor(obj.length / native.WCHAR_SIZE));
    } else {
      // Generic memory: POINTER(c_void_p) whatever the length; an element
      // outside the Buffer's backing store is a RangeError, not a foreign read.
      baseType = c_void_p;
    }
  } else if (typeof obj === "function" && functionPrototypeOf(obj) !== undefined && typeof obj.address === "bigint") {
    // Python pointer(CFUNCTYPE instance): an LP_<prototype> to the object's
    // pointer-sized slot holding the code address; the slot keeps it alive.
    baseType = functionPrototypeOf(obj);
    targetBuffer = alloc(native.POINTER_SIZE);
    writePointerField(targetBuffer, 0, obj.address, native.POINTER_SIZE);
    keepAlive(targetBuffer, 0, obj);
  } else {
    const name = parameterTypeName(obj);
    throw new TypeError(`<class '${name === "CArgObject" ? "_ctypes.CArgObject" : name}'> must have storage info`);
  }

  const PtrType = POINTER_fn(baseType, sizeof, alloc, readValue, writeValue, c_void_p, native);
  return PtrType._fromMemory(targetBuffer);
}
