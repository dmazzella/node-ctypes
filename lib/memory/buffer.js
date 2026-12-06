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
import { parameterTypeName } from "../protocol/type-names.js";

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
 * Returns `bytes` as a Node.js `Buffer` sharing the same backing `ArrayBuffer`
 * and byte range (no-op when `bytes` is already a `Buffer`).
 *
 * @param {Uint8Array} bytes
 * @returns {Buffer}
 */
export function ensureBuffer(bytes) {
  return Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}
