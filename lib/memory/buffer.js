/**
 * @file buffer.js
 * @module memory/buffer
 * @description Buffer creation and string handling functions for C interoperability.
 *
 * This module provides Python ctypes-compatible functions for creating and managing
 * buffers, C strings, and wide strings. It handles platform-specific differences in
 * character encoding (UTF-16LE on Windows, UTF-32LE on Unix).
 *
 * **Python ctypes Compatibility**:
 * - `create_string_buffer()` ≈ Python's `ctypes.create_string_buffer()`
 * - `create_unicode_buffer()` ≈ Python's `ctypes.create_unicode_buffer()`
 * - `string_at()` ≈ Python's `ctypes.string_at()`
 * - `wstring_at()` ≈ Python's `ctypes.wstring_at()`
 *
 * @example Basic buffer operations
 * ```javascript
 * import { create_string_buffer, create_unicode_buffer } from 'node-ctypes';
 *
 * // Create C string buffer
 * const buf1 = create_string_buffer(64);        // 64-byte buffer
 * const buf2 = create_string_buffer("Hello");   // Buffer with string
 *
 * // Create wide string buffer
 * const wbuf1 = create_unicode_buffer(32);      // 32 wchar_t buffer
 * const wbuf2 = create_unicode_buffer("Hello"); // Wide string buffer
 * ```
 */

import { checkUsableMemory } from "./detached.js";
import { mirrorAddress } from "./mirror.js";
import { parameterTypeName, resolveParameter } from "../core/parameters.js";
import { ArgumentError } from "../platform/errors.js";
import { isCDataSubtype } from "../types/scalar-protocol.js";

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
 * Allocates a zero-initialized buffer of the specified size.
 *
 * This is a simple wrapper around `Buffer.alloc()` for consistency with
 * the ctypes API. All bytes are initialized to zero.
 *
 * @param {number} size - Size in bytes to allocate
 * @returns {Buffer} Zero-initialized buffer
 *
 * @example
 * ```javascript
 * import { alloc } from 'node-ctypes';
 *
 * const buf = alloc(256); // 256-byte zero-filled buffer
 * console.log(buf[0]); // 0
 * ```
 */
export function alloc(size) {
  return Buffer.alloc(size);
}

const kTransientPoolSize = 8192;
const FixedArrayBuffer = ArrayBuffer;
const bufferFrom = Buffer.from;
const zeroBuffer = Buffer.alloc;

let transientPool = new FixedArrayBuffer(kTransientPoolSize);
let transientOffset = 0;
let snapshotPool = new FixedArrayBuffer(kTransientPoolSize);
let snapshotOffset = 0;

/**
 * Zero-filled buffer for a value that only lives for one native call. A small
 * Buffer.alloc lives on the V8 heap and must be externalized when native code
 * reads it; slices of an off-heap pool avoid that. Slices are never reused, so
 * a fresh pool is already zeroed. The pool is never handed to user code:
 * native code may still use these slices while JavaScript runs (callbacks,
 * async calls).
 *
 * @param {number} size - Size in bytes to allocate
 * @returns {Buffer} Zero-initialized buffer
 */
export function allocTransient(size) {
  if (size > kTransientPoolSize >>> 2) return zeroBuffer(size);
  if (transientOffset + size > kTransientPoolSize) {
    transientPool = new FixedArrayBuffer(kTransientPoolSize);
    transientOffset = 0;
  }
  const buf = bufferFrom(transientPool, transientOffset, size);
  transientOffset += (size + 7) & ~7;
  return buf;
}

/**
 * Zero-filled buffer for an owned callback argument snapshot, sliced as
 * {@link allocTransient} from a separate pool: a snapshot's `.buffer` exposes
 * only other snapshots, and detaching it cannot affect native-call temporaries.
 * Retained slices keep their pool alive; a pool detached by user code
 * (`transfer()`, a transfer list) is replaced.
 *
 * @param {number} size - Size in bytes to allocate
 * @returns {Buffer} Zero-initialized buffer
 */
export function allocSnapshot(size) {
  if (size > kTransientPoolSize >>> 2) return zeroBuffer(size);
  if (snapshotOffset + size > kTransientPoolSize) {
    snapshotPool = new FixedArrayBuffer(kTransientPoolSize);
    snapshotOffset = 0;
  }
  let buf;
  try {
    buf = bufferFrom(snapshotPool, snapshotOffset, size);
  } catch (error) {
    // A detached pool has byteLength 0: the check stays off the hot path.
    if (!snapshotPool.detached) throw error;
    snapshotPool = new FixedArrayBuffer(kTransientPoolSize);
    snapshotOffset = 0;
    buf = bufferFrom(snapshotPool, 0, size);
  }
  snapshotOffset += (size + 7) & ~7;
  return buf;
}

/**
 * Creates a buffer containing a null-terminated C string.
 *
 * The resulting buffer is compatible with C `char*` strings and includes
 * the null terminator.
 *
 * **Platform Notes**:
 * - Uses the native module's cstring implementation
 * - Automatically adds null terminator
 * - Encoding is UTF-8 (standard for C strings)
 *
 * @param {string} str - JavaScript string to convert
 * @param {Object} native - Native module reference
 * @returns {Buffer} Buffer containing null-terminated C string
 *
 * @example
 * ```javascript
 * import { cstring } from 'node-ctypes';
 *
 * const buf = cstring("Hello, World!");
 * // Buffer: [72, 101, 108, 108, 111, 44, 32, 87, 111, 114, 108, 100, 33, 0]
 * //          H   e    l    l    o    ,  ' '  W   o    r    l    d    !   \0
 * ```
 */
// ----------------------------------------------------------------------------
// Character buffers returned by create_string_buffer / create_unicode_buffer:
// they stay Node Buffers, with the `.value` and `.raw` properties of Python's
// c_char / c_wchar arrays. Shared prototypes derived from Buffer.prototype.
// ----------------------------------------------------------------------------

// String without terminator as wchar_t (UTF-16LE or UTF-32LE).
export function encodeWide(str, wcharSize) {
  if (wcharSize === 2) {
    return Buffer.from(str, "utf16le");
  }
  const codePoints = Array.from(str, (ch) => ch.codePointAt(0));
  const buf = Buffer.alloc(codePoints.length * 4);
  codePoints.forEach((cp, i) => buf.writeUInt32LE(cp, i * 4));
  return buf;
}

/**
 * `str` as a NUL-terminated wchar_t string, in a single allocation: the
 * same units as {@link encodeWide} followed by a wide NUL.
 *
 * @param {string} str - The string
 * @param {number} wcharSize - sizeof(wchar_t): 2 (UTF-16) or 4 (UTF-32)
 * @returns {Buffer}
 */
export function encodeWideTerminated(str, wcharSize) {
  if (wcharSize === 2) {
    const bytes = str.length * 2;
    const buf = Buffer.allocUnsafe(bytes + 2);
    buf.write(str, 0, bytes, "utf16le");
    buf[bytes] = 0;
    buf[bytes + 1] = 0;
    return buf;
  }
  // A code point per surrogate pair; a lone surrogate is a code point of its own.
  let count = 0;
  for (let i = 0; i < str.length; i++, count++) {
    const unit = str.charCodeAt(i);
    if (unit >= 0xd800 && unit <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) i++;
    }
  }
  const buf = Buffer.allocUnsafe((count + 1) * 4);
  let offset = 0;
  for (let i = 0; i < str.length; i++, offset += 4) {
    const cp = str.codePointAt(i);
    if (cp > 0xffff) i++;
    buf.writeUInt32LE(cp, offset);
  }
  buf.writeUInt32LE(0, offset);
  return buf;
}

export function decodeWide(buf, wcharSize) {
  if (wcharSize === 2) {
    let end = 0;
    while (end + 1 < buf.length && buf.readUInt16LE(end) !== 0) end += 2;
    return buf.toString("utf16le", 0, end);
  }
  let out = "";
  for (let off = 0; off + 3 < buf.length; off += 4) {
    const cp = buf.readUInt32LE(off);
    if (cp === 0) break;
    out += String.fromCodePoint(cp > 0x10ffff ? 0xfffd : cp);
  }
  return out;
}

// Python: assigning .value copies the bytes and appends the terminator if there
// is room; assigning .raw copies the bytes without terminator. Longer than the
// buffer → error.
function assignChars(buf, bytes, terminate, message) {
  if (bytes.length > buf.length) {
    throw new RangeError(message);
  }
  bytes.copy(buf);
  if (terminate && bytes.length < buf.length) {
    buf[bytes.length] = 0;
  }
}

// Bytes of a `.value` assignment, as for a c_char array: a string (UTF-8), a
// Buffer or Uint8Array; not another ctypes array or other typed arrays.
function valueBytes(value) {
  if (typeof value === "string") return Buffer.from(value, "utf8");
  if (value instanceof Uint8Array && value._arrayType === undefined && value._charKind === undefined) return Buffer.isBuffer(value) ? value : Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  throw new TypeError(`bytes expected instead of ${parameterTypeName(value)} instance`);
}

// Bytes of a `.raw` assignment: any bytes-like object (ctypes arrays, typed
// arrays and DataView as their bytes).
function rawBytes(value) {
  const bytes = value !== null && typeof value === "object" && ArrayBuffer.isView(value._buffer) ? value._buffer : value;
  if (!ArrayBuffer.isView(bytes)) throw new TypeError(`a bytes-like object is required, not '${parameterTypeName(value)}'`);
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

// Uint8Array subclasses with their prototype chained to Buffer.prototype, like
// Node's internal FastBuffer: instanceof Buffer / Buffer.isBuffer stay true and
// allocation does not go through Object.setPrototypeOf. The classes are
// declared with their name: redefining `name` afterwards slows `new` in V8.
function makeBufferClass(BufferClass, properties) {
  Object.setPrototypeOf(BufferClass.prototype, Buffer.prototype);
  Object.defineProperties(BufferClass.prototype, properties);
  return BufferClass;
}

const CharBuffer = makeBufferClass(class CharBuffer extends Uint8Array {}, {
  _charKind: { value: "char" },
  value: {
    get() {
      const end = this.indexOf(0);
      return this.toString("utf8", 0, end === -1 ? this.length : end);
    },
    set(value) {
      assignChars(this, valueBytes(value), true, "byte string too long");
    },
  },
  raw: {
    get() {
      return Buffer.from(this);
    },
    set(value) {
      assignChars(this, rawBytes(value), false, "byte string too long");
    },
  },
});

function makeWideBufferClass(wcharSize) {
  return makeBufferClass(class WideBuffer extends Uint8Array {}, {
    _charKind: { value: "wchar" },
    value: {
      get() {
        return decodeWide(this, wcharSize);
      },
      set(value) {
        if (typeof value !== "string") throw new TypeError(`unicode string expected instead of ${parameterTypeName(value)} instance`);
        const units = encodeWide(value, wcharSize);
        assignChars(this, units, false, "string too long");
        if (units.length + wcharSize <= this.length) {
          this.fill(0, units.length, units.length + wcharSize);
        }
      },
    },
  });
}

const WideBuffer2 = makeWideBufferClass(2);
const WideBuffer4 = makeWideBufferClass(4);

export function cstring(str, native) {
  return native.cstring(str);
}

/**
 * Creates a buffer containing a null-terminated wide string (wchar_t*).
 *
 * **Platform-Specific Behavior**:
 * - **Windows**: 2 bytes per character (UTF-16LE)
 * - **Unix/Linux/macOS**: 4 bytes per character (UTF-32LE)
 *
 * The function automatically detects the platform and encodes accordingly.
 *
 * **Python ctypes Compatibility**:
 * Equivalent to creating a wide string in Python ctypes, handling the
 * platform's native wchar_t representation.
 *
 * @param {string} str - JavaScript string to convert
 * @param {Object} native - Native module reference (provides WCHAR_SIZE)
 * @returns {Buffer} Buffer containing null-terminated wide string
 *
 * @example Windows (UTF-16LE)
 * ```javascript
 * import { wstring } from 'node-ctypes';
 *
 * // On Windows (WCHAR_SIZE = 2):
 * const buf = wstring("Hi");
 * // Buffer: [72, 0, 105, 0, 0, 0]
 * //          H      i      \0
 * ```
 *
 * @example Unix (UTF-32LE)
 * ```javascript
 * // On Unix (WCHAR_SIZE = 4):
 * const buf = wstring("Hi");
 * // Buffer: [72, 0, 0, 0, 105, 0, 0, 0, 0, 0, 0, 0]
 * //          H           i           \0
 * ```
 */
export function wstring(str, native) {
  const wcharSize = native.WCHAR_SIZE;

  // Windows: UTF-16LE (2 bytes per character)
  if (wcharSize === 2) {
    return Buffer.from(str + "\0", "utf16le");
  }

  // Unix: UTF-32LE (4 bytes per character)
  // Manually construct UTF-32LE buffer from code points
  const codePoints = [];
  for (const ch of str) {
    codePoints.push(ch.codePointAt(0));
  }

  const buf = Buffer.alloc((codePoints.length + 1) * 4);
  for (let i = 0; i < codePoints.length; i++) {
    buf.writeUInt32LE(codePoints[i], i * 4);
  }
  // Null terminator already initialized (Buffer.alloc zeros memory)

  return buf;
}

/**
 * Creates a C string buffer (Python ctypes compatible).
 *
 * **Overloaded Function**:
 * - `create_string_buffer(size)` - Allocates empty buffer of size bytes
 * - `create_string_buffer(string)` - Creates buffer from string (with null terminator)
 * - `create_string_buffer(bytes)` - Copies buffer and adds null terminator
 * - `create_string_buffer(init, size)` - Buffer of `size` bytes initialized with `init`
 *
 * **Python ctypes Compatibility**:
 * Direct equivalent to Python's `ctypes.create_string_buffer()`. The result is a
 * Node Buffer with Python's `.value` (string up to the first NUL) and `.raw`
 * (copy of all bytes) properties, both assignable.
 *
 * @param {number|string|Buffer} init - Size, string, or buffer to copy
 * @param {number} [size] - Buffer size in bytes (default: length of `init` + 1)
 * @returns {Buffer} Created buffer
 * @throws {TypeError} If init is not number, string, or Buffer
 * @throws {RangeError} If `init` is longer than `size`
 *
 * @example Empty buffer
 * ```javascript
 * import { create_string_buffer } from 'node-ctypes';
 *
 * const buf = create_string_buffer(256);
 * // 256-byte zero-filled buffer
 * ```
 *
 * @example From string
 * ```javascript
 * const buf = create_string_buffer("Hello");
 * // Buffer: "Hello\0" (6 bytes including null terminator)
 * ```
 *
 * @example From buffer
 * ```javascript
 * const src = Buffer.from([72, 101, 108, 108, 111]);
 * const buf = create_string_buffer(src);
 * // Buffer: [72, 101, 108, 108, 111, 0] (adds null terminator)
 * ```
 */
export function create_string_buffer(init, size) {
  let bytes = null;
  if (typeof init === "string") {
    bytes = Buffer.from(init, "utf8");
  } else if (Buffer.isBuffer(init)) {
    bytes = init;
  } else if (isInteger(init)) {
    // Python: an int init is the length, `size` is ignored.
    size = arrayLength(init);
  } else {
    throw invalidInit(init, "create_string_buffer requires number, string, or Buffer");
  }
  if (bytes !== null) {
    if (size === undefined || size === null) {
      size = bytes.length + 1;
    } else {
      size = arrayLength(size);
      if (bytes.length > size) throw new RangeError("byte string too long");
    }
  }
  const buf = new CharBuffer(size);
  if (bytes !== null) {
    bytes.copy(buf);
  }
  return buf;
}

// Python int arguments of create_*_buffer (bool is an int).
function isInteger(value) {
  return typeof value === "bigint" || typeof value === "boolean" || (typeof value === "number" && Number.isInteger(value));
}

// Python `c_char * n` / `c_wchar * n` with the n of create_*_buffer.
function arrayLength(value) {
  if (typeof value === "boolean") return value ? 1 : 0;
  if (!isInteger(value)) throw new TypeError(`can't multiply sequence by non-int of type '${parameterTypeName(value)}'`);
  if (!Number.isSafeInteger(Number(value))) {
    if (value < 0) throw new RangeError(`Array length must be >= 0, not ${value}`);
    throw new RangeError("cannot fit 'int' into an index-sized integer");
  }
  const length = Number(value);
  if (length < 0) throw new RangeError(`Array length must be >= 0, not ${length}`);
  return length;
}

// Python: TypeError(init), its str() as the message.
function invalidInit(init, message) {
  if (init === null || init === undefined) return new TypeError("None");
  if (typeof init === "number") return new TypeError(Number.isNaN(init) ? "nan" : init === Infinity ? "inf" : init === -Infinity ? "-inf" : String(init));
  return new TypeError(message);
}

/**
 * Creates a Unicode (wide string) buffer (Python ctypes compatible).
 *
 * **Overloaded Function**:
 * - `create_unicode_buffer(size)` - Allocates buffer for size characters
 * - `create_unicode_buffer(string)` - Creates wide string buffer from string
 *
 * **Platform-Specific Behavior**:
 * - **Windows**: size * 2 bytes (UTF-16LE)
 * - **Unix**: size * 4 bytes (UTF-32LE)
 *
 * **Python ctypes Compatibility**:
 * Direct equivalent to Python's `ctypes.create_unicode_buffer()`.
 *
 * @param {number|string} init - Size in characters or string
 * @param {number} [size] - Buffer size in characters (default: length of `init` + 1)
 * @param {Object} native - Native module reference (provides WCHAR_SIZE)
 * @param {Function} [array] - Array type factory (`ARRAY`); with `c_wchar`,
 *   the result is a `c_wchar * size` instance, as in Python
 * @param {Function} [c_wchar] - The c_wchar type
 * @returns {Buffer} Created wide string buffer, with Python's `.value` property
 * @throws {TypeError} If init is not number or string
 * @throws {RangeError} If `init` is longer than `size`
 *
 * @example Empty wide buffer
 * ```javascript
 * import { create_unicode_buffer } from 'node-ctypes';
 *
 * // On Windows (2 bytes per wchar_t):
 * const buf = create_unicode_buffer(64);
 * // 128-byte buffer (64 characters * 2 bytes)
 *
 * // On Unix (4 bytes per wchar_t):
 * const buf = create_unicode_buffer(64);
 * // 256-byte buffer (64 characters * 4 bytes)
 * ```
 *
 * @example From string
 * ```javascript
 * const buf = create_unicode_buffer("Hello");
 * // Wide string buffer with "Hello\0"
 * ```
 */
export function create_unicode_buffer(init, size, native) {
  const wcharSize = native.WCHAR_SIZE;
  let units = null;
  if (typeof init === "string") {
    units = encodeWide(init, wcharSize);
  } else if (isInteger(init)) {
    size = arrayLength(init);
  } else {
    throw invalidInit(init, "create_unicode_buffer requires number or string");
  }
  if (units !== null) {
    const count = units.length / wcharSize;
    if (size === undefined || size === null) {
      size = count + 1;
    } else {
      size = arrayLength(size);
      if (count > size) throw new RangeError("string too long");
    }
  }
  const buf = wcharSize === 2 ? new WideBuffer2(size * 2) : new WideBuffer4(size * 4);
  if (units !== null) {
    units.copy(buf);
  }
  return buf;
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
