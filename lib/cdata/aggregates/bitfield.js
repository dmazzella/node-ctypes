/**
 * @file bitfield.js
 * @module cdata/aggregates/bitfield
 * @description Readers and writers of bitfields in structs and unions.
 *
 * A bitfield is `bitSize` bits at `bitOffset` inside an allocation unit of
 * its base type (`baseSize` bytes at `offset`), as computed by layout.js.
 * Values are truncated to the field width on write; signed base types are
 * sign-extended on read, as in Python ctypes. Fields up to 53 bits read as
 * numbers, wider ones (only possible with 64-bit base types) as BigInt.
 */
import { booleanValue, notIntegral } from "../scalars/scalar-protocol.js";
import { parameterTypeName, ctypesTypeName } from "../../protocol/type-names.js";

const readers = {
  1: { le: (buf, off) => buf.readUInt8(off), be: (buf, off) => buf.readUInt8(off) },
  2: { le: (buf, off) => buf.readUInt16LE(off), be: (buf, off) => buf.readUInt16BE(off) },
  4: { le: (buf, off) => buf.readUInt32LE(off), be: (buf, off) => buf.readUInt32BE(off) },
  8: { le: (buf, off) => buf.readBigUInt64LE(off), be: (buf, off) => buf.readBigUInt64BE(off) },
};

const writers = {
  1: { le: (buf, off, v) => buf.writeUInt8(v, off), be: (buf, off, v) => buf.writeUInt8(v, off) },
  2: { le: (buf, off, v) => buf.writeUInt16LE(v, off), be: (buf, off, v) => buf.writeUInt16BE(v, off) },
  4: { le: (buf, off, v) => buf.writeUInt32LE(v, off), be: (buf, off, v) => buf.writeUInt32BE(v, off) },
  8: { le: (buf, off, v) => buf.writeBigUInt64LE(v, off), be: (buf, off, v) => buf.writeBigUInt64BE(v, off) },
};

/**
 * Reader and writer of one bitfield.
 *
 * @param {Object} field
 * @param {number} field.offset - Byte offset of the allocation unit
 * @param {number} field.baseSize - Size of the base type (1, 2, 4 or 8)
 * @param {number} field.bitOffset - First bit inside the unit
 * @param {number} field.bitSize - Width in bits
 * @param {boolean} [field.signed=false] - Signed base type
 * @param {boolean} [field.bigEndian=false] - Unit stored big-endian
 * @param {boolean} [field.boolean=false] - Normalize and return boolean values
 * @param {boolean} [field.variantBool=false] - VARIANT_BOOL: true sets every bit of the field (VARIANT_TRUE is -1)
 * @returns {{read: (buf: Buffer) => number|bigint|boolean, write: (buf: Buffer, value: number|bigint|boolean) => void}}
 */
export function bitFieldAccessors({ offset, baseSize, bitOffset, bitSize, signed = false, bigEndian = false, boolean = false, variantBool = false }) {
  const order = bigEndian ? "be" : "le";
  const readUnit = readers[baseSize]?.[order];
  const writeUnit = writers[baseSize]?.[order];
  if (readUnit === undefined) throw new RangeError(`Unsupported bitfield base size: ${baseSize}`);
  const trueValue = variantBool ? -1 : 1;
  const integerValue = (value) => {
    if (boolean) return booleanValue(value) ? trueValue : 0;
    if (typeof value === "number") {
      if (!Number.isInteger(value)) notIntegral();
      return value;
    }
    if (typeof value === "bigint" || typeof value === "boolean") return value;
    throw new TypeError(`'${parameterTypeName(value)}' object cannot be interpreted as an integer`);
  };

  if (baseSize === 8) {
    const shift = BigInt(bitOffset);
    const width = BigInt(bitSize);
    const mask = ((1n << width) - 1n) << shift;
    const toValue = boolean ? Boolean : bitSize <= 53 ? Number : (v) => v;
    return {
      read: (buf) => {
        const raw = (readUnit(buf, offset) & mask) >> shift;
        return toValue(signed ? BigInt.asIntN(bitSize, raw) : raw);
      },
      write: (buf, value) => {
        const bits = BigInt.asUintN(bitSize, BigInt(integerValue(value))) << shift;
        writeUnit(buf, offset, (readUnit(buf, offset) & ~mask) | bits);
      },
    };
  }

  // Units up to 32 bits: >>> 0 keeps the results unsigned (also for 32-bit fields).
  const fieldMask = bitSize === 32 ? 0xffffffff : 2 ** bitSize - 1;
  const unitMask = (fieldMask * 2 ** bitOffset) >>> 0;
  const unsignedValue = (value) => {
    value = integerValue(value);
    if (typeof value === "bigint") return Number(BigInt.asUintN(bitSize, value)) >>> 0;
    return (Number(value) & fieldMask) >>> 0;
  };
  const signShift = 32 - bitSize;
  return {
    read: boolean ? (buf) => (readUnit(buf, offset) & unitMask) !== 0 : signed ? (buf) => (((readUnit(buf, offset) & unitMask) >>> bitOffset) << signShift) >> signShift : (buf) => (readUnit(buf, offset) & unitMask) >>> bitOffset,
    write: (buf, value) => {
      const bits = (unsignedValue(value) << bitOffset) >>> 0;
      writeUnit(buf, offset, ((readUnit(buf, offset) & ~unitMask) | bits) >>> 0);
    },
  };
}

/**
 * Creates a bitfield definition.
 *
 * Bitfields allow packing multiple boolean or small integer values into a single
 * integer type, useful for flags and compact data structures.
 *
 * **Python ctypes Compatibility**:
 * Similar to Python's ctypes bitfield syntax in Structure _fields_.
 *
 * @param {Function|Object} baseType - Base integer type (c_uint8, c_uint16, c_uint32, c_uint64)
 * @param {number} bits - Number of bits to allocate (1 to baseSize*8)
 * @param {Function} sizeof - sizeof function reference
 * @returns {Object} Bitfield definition object
 * @throws {Error} If bits is out of valid range for base type
 *
 * @example 8-bit flags in uint32
 * ```javascript
 * import { struct, bitfield, c_uint32 } from 'node-ctypes';
 *
 * const Flags = struct({
 *   isActive: bitfield(c_uint32, 1),   // 1 bit
 *   priority: bitfield(c_uint32, 3),   // 3 bits
 *   category: bitfield(c_uint32, 4),   // 4 bits
 * });
 * ```
 *
 * @example Using different base types
 * ```javascript
 * // Small bitfield (up to 8 bits)
 * const smallFlags = bitfield(c_uint8, 5);
 *
 * // Large bitfield (up to 64 bits)
 * const largeFlags = bitfield(c_uint64, 48);
 * ```
 */
export function bitfield(baseType, bits, sizeof) {
  const baseSize = sizeof(baseType);
  const maxBits = baseSize * 8;

  if (!Number.isInteger(bits) || bits < 1 || bits > maxBits) {
    throw new RangeError(`Bit field size must be between 1 and ${maxBits} for ${ctypesTypeName(baseType)}`);
  }

  return {
    _isBitField: true,
    baseType: baseType,
    bits: bits,
    baseSize: baseSize,
  };
}
