/**
 * @file primitives.js
 * @module cdata/primitives
 * @description Primitive C type definitions (integers, floats, chars, pointers).
 *
 * This module provides all primitive C types that extend SimpleCData. Each type
 * defines its size, CType value, and read/write functions for buffer operations.
 *
 * **Type System**:
 * All types use numeric CType values from the native module as their `_type`
 * property. This enables efficient type passing to the native FFI layer without
 * string lookups.
 *
 * **Python ctypes Compatibility**:
 * All types are compatible with Python's ctypes module equivalents.
 *
 * @example Using integer types
 * ```javascript
 * import { c_int32, c_uint64 } from 'node-ctypes';
 *
 * const x = new c_int32(42);
 * console.log(x.value); // 42
 * x.value = -100;
 *
 * const big = new c_uint64(9007199254740991n);
 * console.log(big.value); // 9007199254740991n
 * ```
 *
 * @example Using float types
 * ```javascript
 * import { c_float, c_double } from 'node-ctypes';
 *
 * const pi = new c_float(3.14159);
 * console.log(pi.value); // ~3.1415898799896240 (float precision)
 *
 * const precise = new c_double(3.141592653589793);
 * console.log(precise.value); // 3.141592653589793
 * ```
 *
 * @example Using character types
 * ```javascript
 * import { c_char, c_wchar } from 'node-ctypes';
 *
 * const ch = new c_char('A'); // Python: c_char(b'A')
 * console.log(ch.value); // 'A'
 *
 * const wide = new c_wchar("中"); // Python: c_wchar("中")
 * console.log(wide.value); // '中'
 * ```
 *
 * @example Using pointer types
 * ```javascript
 * import { c_void_p, c_char_p } from 'node-ctypes';
 *
 * const ptr = new c_void_p(0x1234n);
 * console.log(ptr.value); // 4660n
 *
 * const str = new c_char_p("Hello");
 * console.log(str.value); // "Hello"
 * ```
 */
import { byrefOwners, callbackPointer, functionPrototypeOf, structClass, isFunctionPointer, kDefaultFromParam } from "../../protocol/brands.js";
import { isScalarSubclass, notIntegral, booleanValue, isCDataSubtype, registerCharPointerType, registerSimpleType, scalarBuffer } from "./scalar-protocol.js";
import { parameterTypeName } from "../../protocol/type-names.js";
import { keepAlive } from "../../memory/ownership.js";

/**
 * Python `%T` (fully qualified type name) of a value, as the c_char / c_wchar
 * conversion messages show it: the classes of the ctypes module carry it
 * (`ctypes.c_double`, `ctypes.LP_c_int32`, `_ctypes.CArgObject`); application
 * classes and array types do not.
 */
function qualifiedTypeName(value) {
  if (value !== null && typeof value === "object") {
    if (byrefOwners.has(value)) return "_ctypes.CArgObject";
    if (value._isSimpleCDataInstance === true) {
      const type = value.constructor;
      // A byte-swapped type has the qualified name of its native class.
      if (!isScalarSubclass(type)) return `ctypes.${type._isVariantBool === true ? "wintypes." : ""}${(type._leOrigin ?? type).name}`;
    } else if (value._pointerType !== undefined || (value._charKind !== undefined && value._arrayType === undefined && ArrayBuffer.isView(value))) {
      return `ctypes.${parameterTypeName(value)}`;
    }
  }
  if (value !== null && (typeof value === "object" || typeof value === "function") && (value[callbackPointer] !== undefined || functionPrototypeOf(value) !== undefined)) {
    const name = functionPrototypeOf(value)?.name ?? "CFunctionType";
    return `ctypes.${name === "WinFunctionType" ? "WINFUNCTYPE" : "CFUNCTYPE"}.<locals>.${name}`;
  }
  return parameterTypeName(value);
}

/** Python `ascii(text)`: the repr of a str with non-ASCII characters escaped. */
function pythonAscii(text) {
  const quote = text.includes("'") && !text.includes('"') ? '"' : "'";
  let out = quote;
  for (const ch of text) {
    const code = ch.codePointAt(0);
    if (ch === quote || ch === "\\") out += `\\${ch}`;
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (code >= 0x20 && code < 0x7f) out += ch;
    else if (code < 0x100) out += `\\x${code.toString(16).padStart(2, "0")}`;
    else if (code < 0x10000) out += `\\u${code.toString(16).padStart(4, "0")}`;
    else out += `\\U${code.toString(16).padStart(8, "0")}`;
  }
  return out + quote;
}

/**
 * Creates all primitive type classes with required dependencies injected.
 *
 * Each type class has:
 * - `_size`: Size in bytes
 * - `_type`: CType numeric value (from native.CType)
 * - `_reader`: Function to read value from buffer
 * - `_writer`: Function to write value to buffer
 *
 * @param {Class} SimpleCData - SimpleCData base class
 * @param {Object} native - Native module with POINTER_SIZE and CType
 * @param {Function} addressOf - addressOf function for pointers
 * @param {Function} cstring - cstring function for c_char_p
 * @param {Function} wstring - wstring function for c_wchar_p
 * @param {Function} readCString - readCString function for c_char_p
 * @param {Function} readWString - readWString function for c_wchar_p
 * @returns {Object} Object containing all primitive type classes
 * @private
 */
export function createPrimitiveTypes(SimpleCData, native, addressOf, cstring, wstring, readCString, readWString) {
  // Get CType from native module - single source of truth
  const CType = native.CType;

  // ============================================================================
  // Void type
  // ============================================================================

  class c_void extends SimpleCData {
    static _size = 0;
    static _type = CType.VOID;
    static _reader = (buf, off) => undefined;
    static _writer = (buf, off, val) => {};
  }

  // ============================================================================
  // Integer types - signed
  // ============================================================================

  // Python: an integer is truncated to the bits of the type (c_uint8(256) → 0,
  // c_int64(2**64 + 7) → 7). Signed and unsigned have the same bits, so the
  // writers (except c_int32, faster with writeInt32) write the unsigned
  // representation. Number via ToInt32/ToUint32 (exact for every double),
  // BigInt via asIntN/asUintN.
  // The number case is tested first: it is the hot path of fields.
  // A non-integer number is a float, which Python rejects for integer types.
  const integerBoolean = (val) => {
    if (typeof val === "boolean") return +val;
    throw new TypeError(`'${parameterTypeName(val)}' object cannot be interpreted as an integer`);
  };
  const u32 = (val) => (typeof val === "number" ? (Number.isInteger(val) ? val >>> 0 : notIntegral()) : typeof val === "bigint" ? Number(BigInt.asUintN(32, val)) : integerBoolean(val));
  const i32 = (val) => (typeof val === "number" ? (Number.isInteger(val) ? val | 0 : notIntegral()) : typeof val === "bigint" ? Number(BigInt.asIntN(32, val)) : integerBoolean(val));
  const u64 = (val) => BigInt.asUintN(64, typeof val === "bigint" ? val : typeof val === "number" ? (Number.isInteger(val) ? BigInt(val) : notIntegral()) : BigInt(integerBoolean(val)));
  const real = (val) => {
    if (typeof val === "number") return val;
    if (typeof val === "boolean") return +val;
    if (typeof val === "bigint") {
      const number = Number(val);
      if (!Number.isFinite(number)) throw new RangeError("int too large to convert to float");
      return number;
    }
    throw new TypeError(`must be real number, not ${parameterTypeName(val)}`);
  };
  const writeU8 = (buf, off, val) => {
    buf[off] = u32(val);
  };
  // 64-bit integers: a safe integer number (the common case) is written as two
  // 32-bit halves, without going through BigInt (~10x slower).
  const TWO_32 = 4294967296;
  const writeU64LE = (buf, off, val) => {
    if (typeof val === "number" && Number.isSafeInteger(val) && off + 8 <= buf.length) {
      buf.writeUInt32LE(val >>> 0, off);
      buf.writeUInt32LE(Math.floor(val / TWO_32) >>> 0, off + 4);
    } else {
      buf.writeBigUInt64LE(u64(val), off);
    }
  };
  const writeU64BE = (buf, off, val) => {
    if (typeof val === "number" && Number.isSafeInteger(val) && off + 8 <= buf.length) {
      buf.writeUInt32BE(Math.floor(val / TWO_32) >>> 0, off);
      buf.writeUInt32BE(val >>> 0, off + 4);
    } else {
      buf.writeBigUInt64BE(u64(val), off);
    }
  };

  // Get actual long size from native module (4 on Windows, 4 or 8 on Unix depending on arch)
  const _longSize = native.sizeof(CType.LONG);

  // CPython `_type_` codes name the C type each class is on this platform:
  // where long is 32-bit, c_int32 is c_long ("l"); where it is 64-bit,
  // c_int64 is c_long ("l") and c_longlong is the same class.
  const int32Code = _longSize === 4 ? "l" : "i";
  const int64Code = _longSize === 8 ? "l" : "q";

  // Each numeric primitive carries both a default LE _reader/_writer AND BE
  // variants (_readerBE/_writerBE). BigEndianStructure / LittleEndianStructure
  // opt-in via the struct's _swapped_ flag; native-order code is unaffected.
  // For 1-byte types, BE == LE (same Buffer op).

  class c_int8 extends SimpleCData {
    static _size = 1;
    static _type = CType.INT8;
    static _type_ = "b";
    static _signed = true;
    static _reader = (buf, off) => buf.readInt8(off);
    static _writer = writeU8;
    static _readerBE = c_int8._reader;
    static _writerBE = c_int8._writer;
  }

  class c_int16 extends SimpleCData {
    static _size = 2;
    static _type = CType.INT16;
    static _type_ = "h";
    static _signed = true;
    static _reader = (buf, off) => buf.readInt16LE(off);
    static _writer = (buf, off, val) => buf.writeUInt16LE(u32(val) & 0xffff, off);
    static _readerBE = (buf, off) => buf.readInt16BE(off);
    static _writerBE = (buf, off, val) => buf.writeUInt16BE(u32(val) & 0xffff, off);
  }

  class c_int32 extends SimpleCData {
    static _size = 4;
    static _type = CType.INT32;
    static _type_ = int32Code;
    static _signed = true;
    static _reader = (buf, off) => buf.readInt32LE(off);
    static _writer = (buf, off, val) => buf.writeInt32LE(i32(val), off);
    static _readerBE = (buf, off) => buf.readInt32BE(off);
    static _writerBE = (buf, off, val) => buf.writeInt32BE(i32(val), off);
  }

  class c_int64 extends SimpleCData {
    static _size = 8;
    static _type = CType.INT64;
    static _type_ = int64Code;
    static _signed = true;
    static _reader = (buf, off) => buf.readBigInt64LE(off);
    static _writer = writeU64LE;
    static _readerBE = (buf, off) => buf.readBigInt64BE(off);
    static _writerBE = writeU64BE;
  }

  // ============================================================================
  // Integer types - unsigned
  // ============================================================================

  class c_uint8 extends SimpleCData {
    static _size = 1;
    static _type = CType.UINT8;
    static _type_ = "B";
    static _reader = (buf, off) => buf.readUInt8(off);
    static _writer = writeU8;
    static _readerBE = c_uint8._reader;
    static _writerBE = c_uint8._writer;
  }

  class c_uint16 extends SimpleCData {
    static _size = 2;
    static _type = CType.UINT16;
    static _type_ = "H";
    static _reader = (buf, off) => buf.readUInt16LE(off);
    static _writer = (buf, off, val) => buf.writeUInt16LE(u32(val) & 0xffff, off);
    static _readerBE = (buf, off) => buf.readUInt16BE(off);
    static _writerBE = (buf, off, val) => buf.writeUInt16BE(u32(val) & 0xffff, off);
  }

  class c_uint32 extends SimpleCData {
    static _size = 4;
    static _type = CType.UINT32;
    static _type_ = int32Code.toUpperCase();
    static _reader = (buf, off) => buf.readUInt32LE(off);
    static _writer = (buf, off, val) => buf.writeUInt32LE(u32(val), off);
    static _readerBE = (buf, off) => buf.readUInt32BE(off);
    static _writerBE = (buf, off, val) => buf.writeUInt32BE(u32(val), off);
  }

  class c_uint64 extends SimpleCData {
    static _size = 8;
    static _type = CType.UINT64;
    static _type_ = int64Code.toUpperCase();
    static _reader = (buf, off) => buf.readBigUInt64LE(off);
    static _writer = writeU64LE;
    static _readerBE = (buf, off) => buf.readBigUInt64BE(off);
    static _writerBE = writeU64BE;
  }

  // ============================================================================
  // Floating point types
  // ============================================================================

  class c_float extends SimpleCData {
    static _size = 4;
    static _type = CType.FLOAT;
    static _type_ = "f";
    static _reader = (buf, off) => buf.readFloatLE(off);
    static _writer = (buf, off, val) => buf.writeFloatLE(real(val), off);
    static _readerBE = (buf, off) => buf.readFloatBE(off);
    static _writerBE = (buf, off, val) => buf.writeFloatBE(real(val), off);
  }

  class c_double extends SimpleCData {
    static _size = 8;
    static _type = CType.DOUBLE;
    static _type_ = "d";
    static _reader = (buf, off) => buf.readDoubleLE(off);
    static _writer = (buf, off, val) => buf.writeDoubleLE(real(val), off);
    static _readerBE = (buf, off) => buf.readDoubleBE(off);
    static _writerBE = (buf, off, val) => buf.writeDoubleBE(real(val), off);
  }

  // CPython: c_longdouble is c_double where long double is a double (Windows,
  // macOS ARM64). Elsewhere it is its own type ('g'): 80-bit x87 in 12/16
  // bytes, IEEE binary128 in 16 (Linux AArch64), aligned as the C type. Its
  // value is a Python float: reads round the long double to a double, as
  // CPython does. CPython has no byte-swapped variant of it.
  const longDoubleSize = native.sizeof(CType.LONGDOUBLE);
  const c_longdouble =
    longDoubleSize === c_double._size
      ? c_double
      : class c_longdouble extends SimpleCData {
          static _size = longDoubleSize;
          static _alignment = native.alignof(CType.LONGDOUBLE);
          static _type = CType.LONGDOUBLE;
          static _type_ = "g";
          static _reader = (buf, off) => native.readValue(buf, CType.LONGDOUBLE, off);
          static _writer = (buf, off, val) => {
            native.writeValue(buf, CType.LONGDOUBLE, real(val), off);
          };
        };

  // ============================================================================
  // Boolean type
  // ============================================================================

  class c_bool extends SimpleCData {
    static _size = 1;
    static _type = CType.BOOL;
    static _type_ = "?";
    static _isBoolean = true;
    // Conversion of c_bool.__ctype_be__ (CPython swaps '?' as an unsigned byte).
    static _swappedAs = c_uint8;
    static _reader = (buf, off) => buf.readUInt8(off) !== 0;
    static _writer = (buf, off, val) => buf.writeUInt8(booleanValue(val) ? 1 : 0, off);
    // CPython: a c_bool field of a byte-swapped structure or array is
    // c_bool.__ctype_be__, which stores and reads the byte as an integer.
    static _readerBE = c_uint8._reader;
    static _writerBE = c_uint8._writer;
  }

  // ============================================================================
  // Character types
  // ============================================================================

  // Python c_char: the value is a 1-byte bytes; in JS a 1-character string
  // with code 0-255. Writes also accept a number or a Buffer.
  // Python ctypes accepts only a single character (or an integer 0..255 for c_char).
  const CHAR_EXPECTED = "one character bytes, bytearray, or an integer in range(256) expected";
  const charCode = (val) => {
    if (typeof val === "string") {
      if (val.length !== 1) throw new TypeError(`${CHAR_EXPECTED}, not a string of length ${val.length}`);
      const code = val.charCodeAt(0);
      if (code > 0xff) throw new TypeError("character not in range(256)");
      return code;
    }
    // Python bytes / bytearray: a plain byte view, not C data (array,
    // structure, create_string_buffer, byref) laid over a Uint8Array.
    if (val instanceof Uint8Array && val._arrayType === undefined && val._charKind === undefined && val._structDef === undefined && val[structClass] === undefined && !byrefOwners.has(val)) {
      if (val.length !== 1) throw new TypeError(`${CHAR_EXPECTED}, not ${parameterTypeName(val)} of length ${val.length}`);
      return val[0];
    }
    if (typeof val === "number" && Number.isInteger(val)) {
      if (val < 0 || val > 0xff) throw new TypeError("integer not in range(256)");
      return val;
    }
    if (typeof val === "bigint") {
      if (val < 0n || val > 0xffn) throw new TypeError("integer not in range(256)");
      return Number(val);
    }
    if (typeof val === "boolean") return val ? 1 : 0;
    throw new TypeError(`${CHAR_EXPECTED}, not ${qualifiedTypeName(val)}`);
  };

  // Python c_wchar: a single character. Where wchar_t is 16-bit, a character
  // outside the BMP takes two wchar_t and is not accepted.
  const WCHAR_LIMIT = native.WCHAR_SIZE === 2 ? 0x10000 : 0x110000;
  const wcharCode = (val) => {
    if (typeof val === "string") {
      const code = val.codePointAt(0);
      if (val.length === 1 || (val.length === 2 && code > 0xffff)) {
        if (code < WCHAR_LIMIT) return code;
        throw new TypeError(`the string ${pythonAscii(val)} cannot be converted to a single wchar_t character`);
      }
      let length = 0;
      for (const _ of val) length++;
      throw new TypeError(`a unicode character expected, not a string of length ${length}`);
    }
    throw new TypeError(`a unicode character expected, not instance of ${qualifiedTypeName(val)}`);
  };

  const wcharString = (code) => String.fromCodePoint(code > 0x10ffff ? 0xfffd : code);

  class c_char extends SimpleCData {
    static _size = 1;
    static _type = CType.CHAR;
    static _type_ = "c";
    static _charKind = "char";
    static _reader = (buf, off) => String.fromCharCode(buf.readUInt8(off));
    static _writer = (buf, off, val) => {
      buf.writeUInt8(charCode(val), off);
    };
    static _readerBE = c_char._reader;
    static _writerBE = c_char._writer;
  }

  class c_wchar extends SimpleCData {
    static _size = native.WCHAR_SIZE;
    static _type = CType.WCHAR;
    static _type_ = "u";
    static _charKind = "wchar";
    static _reader = (buf, off) => {
      if (native.WCHAR_SIZE === 2) {
        return String.fromCharCode(buf.readUInt16LE(off));
      }
      return wcharString(buf.readUInt32LE(off));
    };
    static _writer = (buf, off, val) => {
      const code = wcharCode(val);
      if (native.WCHAR_SIZE === 2) {
        buf.writeUInt16LE(code, off);
      } else {
        buf.writeUInt32LE(code, off);
      }
    };
    static _readerBE = (buf, off) => {
      if (native.WCHAR_SIZE === 2) {
        return String.fromCharCode(buf.readUInt16BE(off));
      }
      return wcharString(buf.readUInt32BE(off));
    };
    static _writerBE = (buf, off, val) => {
      const code = wcharCode(val);
      if (native.WCHAR_SIZE === 2) {
        buf.writeUInt16BE(code, off);
      } else {
        buf.writeUInt32BE(code, off);
      }
    };
  }

  // ============================================================================
  // Pointer types
  // ============================================================================

  const ptrBits = native.POINTER_SIZE * 8;
  const readPtrLE = (buf, off) => (native.POINTER_SIZE === 8 ? buf.readBigUInt64LE(off) : BigInt(buf.readUInt32LE(off)));
  const readPtrBE = (buf, off) => (native.POINTER_SIZE === 8 ? buf.readBigUInt64BE(off) : BigInt(buf.readUInt32BE(off)));
  const writePtrLE = (buf, off, addr) => {
    if (native.POINTER_SIZE === 8) buf.writeBigUInt64LE(addr, off);
    else buf.writeUInt32LE(Number(addr), off);
  };
  const writePtrBE = (buf, off, addr) => {
    if (native.POINTER_SIZE === 8) buf.writeBigUInt64BE(addr, off);
    else buf.writeUInt32BE(Number(addr), off);
  };

  class c_void_p extends SimpleCData {
    static _size = native.POINTER_SIZE;
    static _type = CType.POINTER;
    static _type_ = "P";
    static _isPointerValued = true;
    static _reader = (buf, off) => {
      const ptr = readPtrLE(buf, off);
      return ptr ? ptr : null;
    };
    static _writer = (buf, off, val) => {
      writePtrLE(buf, off, voidPointerAddress(val));
      keepAlive(buf, off, null);
    };
    static _readerBE = (buf, off) => {
      const ptr = readPtrBE(buf, off);
      return ptr ? ptr : null;
    };
    static _writerBE = (buf, off, val) => {
      writePtrBE(buf, off, voidPointerAddress(val));
      keepAlive(buf, off, null);
    };
  }

  // Address assigned to a c_void_p (CPython P_set): an integer or BigInt,
  // masked to the pointer width (-1 becomes 0xffff...), a boolean, or
  // null/undefined. Memory (Buffer, pointer, c_char_p) is not an address:
  // use addressof() or cast(), as in Python.
  function voidPointerAddress(val) {
    if (typeof val === "bigint") return BigInt.asUintN(ptrBits, val);
    if (val === null || val === undefined) return 0n;
    if (typeof val === "number" && Number.isInteger(val)) return BigInt.asUintN(ptrBits, BigInt(val));
    if (typeof val === "boolean") return val ? 1n : 0n;
    throw new TypeError("cannot be converted to pointer");
  }

  // ============================================================================
  // Platform-specific types
  // ============================================================================

  // Pointer-sized integers alias the exact fixed-width class (CPython parity:
  // `c_size_t is c_uint64`, `c_ssize_t is c_int64` on 64-bit platforms).
  const c_size_t = native.POINTER_SIZE === 8 ? c_uint64 : c_uint32;
  const c_ssize_t = native.POINTER_SIZE === 8 ? c_int64 : c_int32;

  // On LP64 platforms (64-bit Unix/macOS) `c_long` / `c_ulong` are exact
  // aliases of `c_int64` / `c_uint64` (already BigInt). Where long is 32-bit
  // (Windows) they keep returning BigInt for cross-platform consistency while
  // declaring `_cEquivalent`: CPython's `c_long is c_int`, so arguments,
  // fields, array elements, from_param and pointers treat them as one class.
  const writeWord = (size) => (size === 8 ? writeU64LE : (buf, off, val) => buf.writeUInt32LE(u32(val), off));
  const writeWordBE = (size) => (size === 8 ? writeU64BE : (buf, off, val) => buf.writeUInt32BE(u32(val), off));

  const c_long =
    _longSize === 8
      ? c_int64
      : class c_long extends SimpleCData {
          static _size = _longSize;
          static _type = CType.LONG;
          static _type_ = "l";
          static _signed = true;
          // CPython: c_long is c_int. A getter, so a subclass is its own class.
          static get _cEquivalent() {
            return this === c_long ? c_int32 : undefined;
          }
          static _reader = (buf, off) => BigInt(buf.readInt32LE(off));
          static _writer = writeWord(_longSize);
          static _readerBE = (buf, off) => BigInt(buf.readInt32BE(off));
          static _writerBE = writeWordBE(_longSize);
        };

  const c_ulong =
    _longSize === 8
      ? c_uint64
      : class c_ulong extends SimpleCData {
          static _size = _longSize;
          static _type = CType.ULONG;
          static _type_ = "L";
          static get _cEquivalent() {
            return this === c_ulong ? c_uint32 : undefined;
          }
          static _reader = (buf, off) => BigInt(buf.readUInt32LE(off));
          static _writer = writeWord(_longSize);
          static _readerBE = (buf, off) => BigInt(buf.readUInt32BE(off));
          static _writerBE = writeWordBE(_longSize);
        };

  // ============================================================================
  // String pointer types (special handling)
  // ============================================================================

  // Keepalive: when assigning a JS string (or an arbitrary Buffer) to a
  // c_char_p / c_wchar_p field, the converted Buffer is kept alive with the
  // memory of the structure (see keepAlive), otherwise the field would point
  // to collected memory. This mirrors Python ctypes' `_objects`.
  const _stringKeepalive = keepAlive;

  // A Buffer assigned to c_char_p is Python bytes: it is copied with a NUL
  // terminator, so the C string stays bounded by memory c_char_p owns. ctypes
  // arrays (create_string_buffer, create_unicode_buffer) and other views are
  // rejected, as CPython's z_set/Z_set do; c_wchar_p takes no bytes at all.
  const ownedBytes = (val) => {
    const bytes = Buffer.allocUnsafe(val.length + 1);
    bytes.set(val);
    bytes[val.length] = 0;
    return bytes;
  };

  const writeStringField = (writePtr, encode, wide) => (buf, off, val) => {
    let owner = null;
    let address;
    if (typeof val === "string") {
      owner = encode(val);
      address = BigInt(addressOf(owner));
    } else if (val === null || val === undefined) {
      address = 0n;
    } else if (typeof val === "bigint") {
      address = BigInt.asUintN(ptrBits, val);
    } else if (typeof val === "number" && Number.isInteger(val)) {
      address = BigInt.asUintN(ptrBits, BigInt(val));
    } else if (typeof val === "boolean") {
      address = val ? 1n : 0n;
    } else if (!wide && Buffer.isBuffer(val) && val._charKind === undefined && val._arrayType === undefined && !byrefOwners.has(val)) {
      owner = ownedBytes(val);
      address = BigInt(addressOf(owner));
    } else {
      throw new TypeError(`${wide ? "unicode string" : "bytes"} or integer address expected instead of ${parameterTypeName(val)} instance`);
    }
    writePtr(buf, off, address);
    // Keep the encoded memory alive with the buffer (Python `_objects`).
    _stringKeepalive(buf, off, owner);
  };

  class c_char_p extends SimpleCData {
    static _size = native.POINTER_SIZE;
    static _type = CType.STRING;
    static _type_ = "z";
    static _isPointerValued = true;
    static _reader = (buf, off) => {
      const ptr = readPtrLE(buf, off);
      return ptr ? readCString(ptr) : null;
    };
    static _writer = writeStringField(writePtrLE, cstring, false);
    static _readerBE = (buf, off) => {
      const ptr = readPtrBE(buf, off);
      return ptr ? readCString(ptr) : null;
    };
    static _writerBE = writeStringField(writePtrBE, cstring, false);
  }

  class c_wchar_p extends SimpleCData {
    static _size = native.POINTER_SIZE;
    static _type = CType.WSTRING;
    static _type_ = "Z";
    static _isPointerValued = true;
    static _reader = (buf, off) => {
      const ptr = readPtrLE(buf, off);
      return ptr ? readWString(ptr) : null;
    };
    static _writer = writeStringField(writePtrLE, wstring, true);
    static _readerBE = (buf, off) => {
      const ptr = readPtrBE(buf, off);
      return ptr ? readWString(ptr) : null;
    };
    static _writerBE = writeStringField(writePtrBE, wstring, true);
  }

  // ============================================================================
  // from_param of the pointer types (CPython c_void_p/c_char_p/c_wchar_p_from_param)
  // ============================================================================

  const cannotInterpret = (value, typeName_) => {
    throw new TypeError(`'${parameterTypeName(value)}' object cannot be interpreted as ctypes.${typeName_}`);
  };
  const isMemory = (value) => value._pointerType !== undefined || value._arrayType !== undefined || byrefOwners.has(value) || ArrayBuffer.isView(value) || value instanceof ArrayBuffer;
  const charMemoryKind = (value) => value._charKind ?? value._arrayType?.elementType?._charKind ?? value._pointerType?._pointerTo?._charKind;
  const defineFromParam = (T, convert) => {
    const from_param = function from_param(value) {
      if (value !== null && (typeof value === "object" || typeof value === "function") && value._isSimpleCDataInstance !== true && !isFunctionPointer(value)) {
        const parameter = value._as_parameter_;
        if (parameter !== undefined) return this.from_param(parameter);
      }
      return convert.call(this, value);
    };
    from_param[kDefaultFromParam] = true;
    Object.defineProperty(T, "from_param", { value: from_param, writable: true, configurable: true });
  };
  const ownInstance = (T, value) => value._isSimpleCDataInstance === true && value instanceof T;

  // c_void_p: an integer address, null, a string (as c_wchar_p), a
  // pointer-valued instance, memory or a function pointer; a value instance
  // or a structure is not an address.
  defineFromParam(c_void_p, function (value) {
    if (value === null || value === undefined) return null;
    // CPython: a bool is an int (True is the address 1), and integers are masked to pointer width.
    if (typeof value === "boolean") return value ? 1n : 0n;
    if (typeof value === "bigint") return BigInt.asUintN(ptrBits, value);
    if (typeof value === "number" && Number.isInteger(value)) return BigInt.asUintN(ptrBits, BigInt(value));
    if (typeof value === "string") return new c_wchar_p(value);
    if (isFunctionPointer(value)) return value;
    if (typeof value === "object") {
      if (value._isSimpleCDataInstance === true) {
        // CPython: an instance of this class, or a c_char_p / c_wchar_p one
        // (a plain c_void_p is not a subclass's instance).
        const type = value.constructor;
        if (isCDataSubtype(type, this) || type._type_ === "z" || type._type_ === "Z") return value;
      } else if (isMemory(value)) {
        return value;
      }
    }
    cannotInterpret(value, "c_void_p");
  });

  // c_char_p / c_wchar_p: a string, an address, null, an instance of the type,
  // c_char / c_wchar memory (array, pointer, create_*_buffer) or byref() of a
  // c_char / c_wchar instance.
  for (const [T, kind, name] of [
    [c_char_p, "char", "c_char_p"],
    [c_wchar_p, "wchar", "c_wchar_p"],
  ]) {
    defineFromParam(T, function (value) {
      if (value === null || value === undefined) return null;
      if (typeof value === "object") {
        if (ownInstance(this, value)) return value;
        const reference = byrefOwners.get(value);
        if (reference !== undefined) {
          const owner = reference.owner;
          if (owner?._isSimpleCDataInstance === true && owner.constructor._charKind === kind) return value;
          cannotInterpret(value, name);
        }
        if (value._isSimpleCDataInstance !== true && isMemory(value) && charMemoryKind(value) === kind) return value;
        // Python bytes: a plain Buffer, copied by the c_char_p writer.
        if (kind === "char" && Buffer.isBuffer(value) && value._charKind === undefined && value._arrayType === undefined) return new this(value);
        if (value._isSimpleCDataInstance === true || isMemory(value)) cannotInterpret(value, name);
      }
      // CPython: an int is not a string address here ("'int' object cannot
      // be interpreted as ctypes.c_char_p"); only a JS string is converted.
      if (typeof value !== "string") cannotInterpret(value, name);
      return new this(value);
    });
  }
  // CPython: POINTER(c_char).from_param is c_char_p.from_param (and
  // POINTER(c_wchar).from_param is c_wchar_p.from_param).
  registerCharPointerType(c_char, c_char_p);
  registerCharPointerType(c_wchar, c_wchar_p);

  // ============================================================================
  // Python-compatible aliases
  // ============================================================================

  const c_byte = c_int8;
  const c_ubyte = c_uint8;
  const c_short = c_int16;
  const c_ushort = c_uint16;
  const c_int = c_int32;
  const c_uint = c_uint32;
  const c_longlong = c_int64;
  const c_ulonglong = c_uint64;

  // Return all types
  const types = {
    // Void
    c_void,
    // Signed integers
    c_int8,
    c_int16,
    c_int32,
    c_int64,
    // Unsigned integers
    c_uint8,
    c_uint16,
    c_uint32,
    c_uint64,
    // Floating point
    c_float,
    c_double,
    c_longdouble,
    // Boolean
    c_bool,
    // Characters
    c_char,
    c_wchar,
    // Pointers
    c_void_p,
    c_char_p,
    c_wchar_p,
    // Platform-specific
    c_size_t,
    c_ssize_t,
    c_long,
    c_ulong,
    // Python-compatible aliases
    c_byte,
    c_ubyte,
    c_short,
    c_ushort,
    c_int,
    c_uint,
    c_longlong,
    c_ulonglong,
  };
  const sealScalarClass = (cls) => {
    for (const key of ["_size", "_type", "_reader", "_writer", "_readerBE", "_writerBE"]) {
      const desc = Object.getOwnPropertyDescriptor(cls, key);
      if (desc !== undefined && "value" in desc && desc.configurable) {
        Object.defineProperty(cls, key, { value: desc.value, writable: false, enumerable: desc.enumerable, configurable: false });
      }
    }
    const reader = cls._reader;
    const writer = cls._writer;
    Object.defineProperty(cls.prototype, "value", {
      get() {
        const buf = scalarBuffer(this);
        return this.constructor === cls ? reader(buf, 0) : this.constructor._reader(buf, 0);
      },
      set(v) {
        const buf = scalarBuffer(this);
        if (this.constructor === cls) writer(buf, 0, v);
        else this.constructor._writer(buf, 0, v);
      },
      enumerable: false,
      configurable: true,
    });
    registerSimpleType(cls);
  };
  for (const type of new Set(Object.values(types))) sealScalarClass(type);
  return types;
}
