import { isCDataSubtype } from "./scalar-protocol.js";
import { ArgumentError } from "../protocol/errors.js";
import { parameterTypeName } from "../protocol/type-names.js";
import { encodeWide } from "../memory/buffer.js";
import { mirrorAddress } from "../memory/mirror.js";
import { checkUsableMemory } from "../memory/detached.js";
import { resolveParameter } from "../protocol/parameters.js";

// Fixed backing stores do not move; resizable/growable stores are never cached.
const memoryAddresses = new WeakMap();

function destinationAddress(memory, native) {
  if (memory === null) return 0n;
  if (typeof memory === "bigint") return memory;
  const buffer = memory.buffer;
  const cached = memoryAddresses.get(buffer);
  if (cached !== undefined && cached.length === buffer.byteLength) {
    return memory.byteOffset === 0 ? cached.address : cached.address + BigInt(memory.byteOffset);
  }
  const address = native.addressOf(memory);
  if (buffer.byteLength !== 0 && !buffer.resizable && !buffer.growable) {
    memoryAddresses.set(buffer, { address: address - BigInt(memory.byteOffset), length: buffer.byteLength });
  }
  return address;
}

/**
 * Reads a C string from a memory address (Python ctypes compatible).
 *
 * **Python ctypes Compatibility**:
 * Direct equivalent to Python's `ctypes.string_at()`.
 *
 * @param {Buffer|bigint|number} address - Memory address or buffer
 * @param {number} [size] - Number of bytes to read (default: until null terminator)
 * @param {Object} native - Native module reference
 * @returns {string|null} String read from memory
 *
 * @example Read until null terminator
 * ```javascript
 * import { string_at, cstring } from 'node-ctypes';
 *
 * const buf = cstring("Hello");
 * const str = string_at(buf);
 * console.log(str); // "Hello"
 * ```
 *
 * @example Read fixed size
 * ```javascript
 * const buf = Buffer.from("Hello, World!\0");
 * const str = string_at(buf, 5);
 * console.log(str); // "Hello"
 * ```
 */
export function string_at(address, size, native, sizeType) {
  const source = stringSource(address, native);
  size = stringSize(integerArgument(size, sizeType));
  if (size === 0) return "";
  if (source === null || source === undefined) return null;
  if (size !== undefined && Buffer.isBuffer(source) && size > source.length) throw new RangeError("size exceeds the buffer length");
  // Sized (to the terminator otherwise) and read natively, also from a Buffer
  // (an external view of native memory may be invalid): like Python's FFI
  // call, an access violation is an Error on Windows. The bytes come back as
  // Latin-1 text (Python returns bytes): one JS code unit per byte.
  return native.readCString(source, size, true) ?? null;
}

/**
 * An integer argument as the from_param of its Python argtype converts it:
 * an instance of that type (or a subclass) gives its value, _as_parameter_
 * is resolved; other values are returned for the caller's own checks.
 */
function integerArgument(value, type) {
  while (value !== null && typeof value === "object") {
    if (value._isSimpleCDataInstance === true) return type !== undefined && isCDataSubtype(value.constructor, type) ? value.value : value;
    const parameter = value._as_parameter_;
    if (parameter === undefined) return value;
    value = parameter;
  }
  return value;
}

// The c_size_t count of memmove / memset (argument 3): a Python int, but a
// negative or unsafe count is a RangeError (CPython would wrap it).
function countArgument(count, type, name) {
  count = integerArgument(count, type);
  if (typeof count === "boolean") return count ? 1 : 0;
  if (typeof count === "bigint" && count >= 0n && count <= BigInt(Number.MAX_SAFE_INTEGER)) return Number(count);
  if (typeof count !== "bigint" && !(typeof count === "number" && Number.isInteger(count))) {
    throw new ArgumentError(`argument 3: TypeError: '${parameterTypeName(count)}' object cannot be interpreted as an integer`);
  }
  if (!Number.isSafeInteger(count) || count < 0) throw new RangeError(`${name}: count must be a non-negative safe integer`);
  return count;
}

/**
 * Size argument of string_at / wstring_at, as Python's `c_int` argument: an
 * integer (Number or BigInt) taken modulo 2**32 as a signed 32-bit value;
 * -1 (the default) or undefined reads up to the terminator. Fractional and
 * non-numeric sizes are an ArgumentError, other negative sizes a RangeError.
 */
function stringSize(size) {
  if (size === undefined) return undefined;
  // bool is an int in Python.
  if (typeof size === "boolean") return size ? 1 : 0;
  if (typeof size === "number" && Number.isInteger(size)) size |= 0;
  else if (typeof size === "bigint") size = Number(BigInt.asIntN(32, size));
  else throw new ArgumentError(`argument 2: TypeError: '${parameterTypeName(size)}' object cannot be interpreted as an integer`);
  if (size === -1) return undefined;
  if (size < 0) throw new RangeError("size must be -1 or a non-negative integer");
  return size;
}

/**
 * Reads a wide string from a memory address (Python ctypes compatible).
 *
 * **Platform-Specific Behavior**:
 * - **Windows**: Reads UTF-16LE (2 bytes per character)
 * - **Unix**: Reads UTF-32LE (4 bytes per character)
 *
 * **Python ctypes Compatibility**:
 * Direct equivalent to Python's `ctypes.wstring_at()`.
 *
 * @param {Buffer|bigint|number} address - Memory address or buffer
 * @param {number} [size] - Number of wide characters to read (not bytes)
 * @param {Object} native - Native module reference
 * @returns {string|null} Wide string read from memory
 *
 * @example Read wide string
 * ```javascript
 * import { wstring_at, wstring } from 'node-ctypes';
 *
 * const buf = wstring("Hello");
 * const str = wstring_at(buf);
 * console.log(str); // "Hello"
 * ```
 */
export function wstring_at(address, size, native, sizeType) {
  const source = stringSource(address, native);
  size = stringSize(integerArgument(size, sizeType));
  if (size === 0) return "";
  return native.readWString(source, size);
}

/**
 * Source of string_at / wstring_at, as Python's c_void_p.from_param: the
 * memory of instances and arrays, the value of pointers, c_void_p, c_char_p
 * and c_wchar_p, `_as_parameter_`. Buffer or address; NULL gives null.
 */
function stringSource(value, native) {
  if (value === null || value === undefined || typeof value === "bigint" || (typeof value === "number" && Number.isInteger(value))) return value;
  // Python passes a str as its wchar_t* (c_void_p.from_param).
  if (typeof value === "string") return encodeWide(`${value}\0`, native.WCHAR_SIZE);
  if (typeof value !== "object" && typeof value !== "function") throw voidPointerError(value, 1);
  try {
    // Array proxies pass Buffer.isBuffer but are resolved through _buffer.
    if (Buffer.isBuffer(value) && value._buffer === undefined) return mirrorAddress(value) ?? checkUsableMemory(value);
    const memory = memoryOf(value, native, "address", true);
    return memory instanceof Uint8Array && !Buffer.isBuffer(memory) ? Buffer.from(memory.buffer, memory.byteOffset, memory.byteLength) : memory;
  } catch (error) {
    if (error instanceof ArgumentError) throw error;
    // Not a pointer: Python's c_void_p message; an exception raised while
    // converting (an `_as_parameter_` getter) is kept as its cause.
    if (error?.[kNotMemory] === true) throw voidPointerError(value, 1, error);
    throw new ArgumentError(`argument 1: ${error?.name ?? "Error"}: ${error?.message ?? String(error)}`, { cause: error });
  }
}

// Mark of the memoryOf() error for a value that is not memory.
const kNotMemory = Symbol("notMemory");

// Python ArgumentError of a c_void_p argument that is not a pointer.
function voidPointerError(value, position, cause) {
  return new ArgumentError(`argument ${position}: TypeError: '${parameterTypeName(value)}' object cannot be interpreted as ctypes.c_void_p`, cause === undefined ? undefined : { cause });
}

/**
 * Copies memory from source to destination (like C's memmove).
 *
 * **Python ctypes Compatibility**:
 * Equivalent to Python's `ctypes.memmove()`.
 *
 * @param {Buffer} dst - Destination buffer
 * @param {Buffer|bigint} src - Source buffer or address
 * @param {number} count - Number of bytes to copy
 * @param {Object} native - Native module reference
 * @throws {TypeError} If dst is not a Buffer
 *
 * @example
 * ```javascript
 * import { memmove } from 'node-ctypes';
 *
 * const dst = Buffer.alloc(10);
 * const src = Buffer.from("Hello");
 * memmove(dst, src, 5);
 * console.log(dst.toString('utf8', 0, 5)); // "Hello"
 * ```
 */
export function memmove(dst, src, count, native, countType) {
  count = countArgument(count, countType, "memmove");
  const to = memoryOf(dst, native, "dst", count === 0);
  // Python passes a str source as its wchar_t* (c_void_p.from_param).
  const from = typeof src === "string" ? encodeWide(`${src}\0`, native.WCHAR_SIZE) : memoryOf(src, native, "src", count === 0);
  if (count === 0) return destinationAddress(to, native);
  // As Buffer.copy, the copy stops at the end of the Buffers involved.
  let n = count;
  if (typeof to !== "bigint") n = Math.min(n, to.length);
  if (typeof from !== "bigint") n = Math.min(n, from.length);
  if (n <= 0) return destinationAddress(to, native);
  // Always native (memmove semantics for overlap), also between Buffers: an
  // external view of native memory may be invalid and, as Python's FFI call,
  // an access violation is an Error on Windows.
  return native.memmove(to, from, n);
}

// Memory of a memmove/memset argument, as in Python: Buffer, any
// TypedArray/DataView/ArrayBuffer (as a byte view), ctypes instances (struct,
// array, c_*), pointers or an address (BigInt/number).
// Addresses (also the original one of a copy, memory/mirror.js) are read and
// written by the native module, without creating an external Buffer.
function memoryOf(value, native, name, allowNull = false) {
  value = resolveParameter(value);
  if (ArrayBuffer.isView(value) && value._buffer === undefined) {
    checkUsableMemory(value);
    return mirrorAddress(value) ?? (value instanceof Uint8Array ? value : new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
  }
  if (value !== null && typeof value === "object") {
    // c_void_p / c_char_p / c_wchar_p: the memory they point to, as in Python.
    const T = value.constructor;
    if (T?._isSimpleCData === true && (T._type === native.CType.POINTER || T._type === native.CType.STRING || T._type === native.CType.WSTRING)) {
      const slot = value._buffer;
      return addressOrNull(native.POINTER_SIZE === 8 ? slot.readBigUInt64LE(0) : BigInt(slot.readUInt32LE(0)), name, allowNull);
    }
    if (Buffer.isBuffer(value._buffer)) return mirrorAddress(value._buffer) ?? value._buffer;
    if (value._pointerType !== undefined) return addressOrNull(value.address, name, allowNull);
    if (ArrayBuffer.isView(value)) {
      checkUsableMemory(value);
      return mirrorAddress(value) ?? (value instanceof Uint8Array ? value : new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
    }
    if (value instanceof ArrayBuffer || (typeof SharedArrayBuffer === "function" && value instanceof SharedArrayBuffer)) {
      return new Uint8Array(checkUsableMemory(value));
    }
    if (value._as_parameter_ !== undefined) return memoryOf(value._as_parameter_, native, name, allowNull);
  }
  if (typeof value === "bigint" || typeof value === "number") return addressOrNull(value, name, allowNull);
  if (value === null) return addressOrNull(0n, name, allowNull);
  throw Object.assign(new TypeError(`${name} must be a Buffer, a ctypes instance, a pointer or an address`), { [kNotMemory]: true });
}

function addressOrNull(value, name, allowNull = false) {
  if (!value) {
    if (allowNull) return null;
    throw new TypeError(`${name} is a NULL pointer`);
  }
  return BigInt(value);
}

/**
 * Fills memory with a byte value (like C's memset).
 *
 * **Python ctypes Compatibility**:
 * Equivalent to Python's `ctypes.memset()`.
 *
 * @param {Buffer} dst - Destination buffer
 * @param {number} value - Byte value to fill (0-255)
 * @param {number} count - Number of bytes to fill
 * @throws {TypeError} If dst is not a Buffer
 *
 * @example
 * ```javascript
 * import { memset } from 'node-ctypes';
 *
 * const buf = Buffer.alloc(10);
 * memset(buf, 0xFF, 5);
 * console.log([...buf]); // [255, 255, 255, 255, 255, 0, 0, 0, 0, 0]
 * ```
 */
export function memset(dst, value, count, native, valueType, countType) {
  count = countArgument(count, countType, "memset");
  value = fillByte(integerArgument(value, valueType));
  const to = memoryOf(dst, native, "dst", count === 0);
  if (count === 0) return destinationAddress(to, native);
  // As memmove, it stops at the end of the JS memory.
  const n = typeof to === "bigint" ? count : Math.min(count, to.length);
  if (n === 0) return destinationAddress(to, native);
  // Native also for Buffers, as memmove.
  return native.memset(to, value, n);
}

// Python: the fill value is a C int, stored as an unsigned char.
function fillByte(value) {
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "number" && Number.isInteger(value)) return Number.isSafeInteger(value) ? value & 0xff : Number(BigInt(value) & 0xffn);
  if (typeof value === "bigint") return Number(value & 0xffn);
  throw new ArgumentError(`argument 2: TypeError: '${parameterTypeName(value)}' object cannot be interpreted as an integer`);
}
