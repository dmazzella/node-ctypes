import { endianness } from "node:os";

export const LITTLE_ENDIAN = endianness() === "LE";

/**
 * Python `_other_endian`: the type a SimpleCData field or element has in a
 * byte-swapped layout (`c_int.__ctype_be__` on a little-endian host). 1-byte
 * types other than c_bool are their own swapped type.
 *
 * @param {Function} type - SimpleCData class
 * @returns {Function}
 */
export function swappedScalarType(type) {
  return (LITTLE_ENDIAN ? type.__ctype_be__ : type.__ctype_le__) ?? type;
}

/**
 * Reader and writer of a SimpleCData field or element, in the byte order of
 * its layout. A byte-swapped type (CPython `c_bool.__ctype_be__` stores the
 * byte as an integer) has its own conversion.
 *
 * @param {Function} type - Declared SimpleCData class
 * @param {boolean} swapped - Field of a byte-swapped layout
 * @returns {{reader: Function, writer: Function}}
 */
export function scalarAccessors(type, swapped) {
  if (!swapped) return { reader: type._reader, writer: type._writer };
  const other = swappedScalarType(type);
  if (other !== type && other._swapped_ === true) return { reader: other._reader, writer: other._writer };
  return { reader: type._readerBE ?? type._reader, writer: type._writerBE ?? type._writer };
}

const isLittleEndian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
let lastDataViewAb = null;
let lastDataView = null;

function dataViewFor(bytes) {
  const ab = bytes.buffer;
  if (ab !== lastDataViewAb) {
    lastDataViewAb = ab;
    lastDataView = new DataView(ab);
  }
  return lastDataView;
}

/**
 * Direct little-endian scalar reader operating on any `Uint8Array` (including
 * pooled callback snapshots) without materializing a `Buffer`, or `null` when
 * the type requires the generic reader.
 *
 * @param {Function} type - Built-in SimpleCData class
 * @returns {((bytes: Uint8Array, offset: number) => number | bigint | boolean) | null}
 */
function readByteAt(bytes, offset) {
  const b = bytes[offset];
  if (b === undefined) throw new RangeError("Cannot read from detached or out-of-bounds buffer");
  return b;
}

export function directBytesReader(type) {
  if (!isLittleEndian || type._swapped_ === true || type.name === "c_longdouble") return null;
  if (type._isBoolean === true) return (b, off) => readByteAt(b, off) !== 0;
  if (type._isPointerValued === true || type._charKind !== undefined) return null;
  const size = type._size;
  const signed = type._signed === true;
  if (type.name === "c_float") return (b, off) => dataViewFor(b).getFloat32(b.byteOffset + off, true);
  if (type.name === "c_double") return (b, off) => dataViewFor(b).getFloat64(b.byteOffset + off, true);
  if (size === 1) return signed ? (b, off) => (readByteAt(b, off) << 24) >> 24 : (b, off) => readByteAt(b, off);
  if (size === 2) return signed ? (b, off) => ((readByteAt(b, off) | (readByteAt(b, off + 1) << 8)) << 16) >> 16 : (b, off) => readByteAt(b, off) | (readByteAt(b, off + 1) << 8);
  if (size === 4) {
    if (type.name === "c_long") return (b, off) => BigInt(readByteAt(b, off) | (b[off + 1] << 8) | (b[off + 2] << 16) | (readByteAt(b, off + 3) << 24));
    if (type.name === "c_ulong") return (b, off) => BigInt((readByteAt(b, off) | (b[off + 1] << 8) | (b[off + 2] << 16) | (readByteAt(b, off + 3) << 24)) >>> 0);
    return signed ? (b, off) => readByteAt(b, off) | (b[off + 1] << 8) | (b[off + 2] << 16) | (readByteAt(b, off + 3) << 24) : (b, off) => (readByteAt(b, off) | (b[off + 1] << 8) | (b[off + 2] << 16) | (readByteAt(b, off + 3) << 24)) >>> 0;
  }
  if (size === 8) return signed ? (b, off) => dataViewFor(b).getBigInt64(b.byteOffset + off, true) : (b, off) => dataViewFor(b).getBigUint64(b.byteOffset + off, true);
  return null;
}
const SAFE_IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

export function compiledScalarSpec(field, CType) {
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
