/**
 * @file CField.js
 * @module cdata/aggregates/CField
 * @description Field descriptor of Structure and Union classes (Python `ctypes.CField`).
 *
 * `S.x` of a structure class is a frozen CField: `name`, `type`, `offset`,
 * `size`, `byte_offset`, `byte_size`, `bit_offset`, `bit_size`,
 * `is_bitfield`, `is_anonymous`. The constructor is internal API in CPython
 * too: it takes its keyword arguments as one object and requires
 * `_internal_use: true`.
 */
import { parameterTypeName, cdataName, ctypesTypeName } from "../../protocol/type-names.js";
import { byrefOwners } from "../../protocol/brands.js";

const REQUIRED = ["name", "type", "byte_size", "byte_offset", "index", "_internal_use"];

// Python Py_ssize_t argument (bool and int; a float is not an integer).
function ssizeArgument(value) {
  if (typeof value === "boolean") return Number(value);
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "number" && Number.isInteger(value)) return value;
  throw new TypeError(`'${parameterTypeName(value)}' object cannot be interpreted as an integer`);
}

// Python PyLong_AsSsize_t (bit_size / bit_offset): only an int.
function bitArgument(value) {
  if (typeof value === "boolean" || typeof value === "bigint") return Number(value);
  if (typeof value === "number" && Number.isInteger(value)) return value;
  throw new TypeError("an integer is required");
}

// Python PyStgInfo_FromType: a ctypes type, not an instance or another value.
function isCType(type) {
  if (typeof type === "function") return true;
  if (type === null || typeof type !== "object" || byrefOwners.has(type)) return false;
  return type._isBitField !== true && (cdataName(type) === undefined || type._pointerTo !== undefined || type._isStructType === true);
}

/**
 * Creates the CField class (Python `ctypes.CField`).
 *
 * @param {Function} sizeof - sizeof() of the library
 * @param {Function} bitfield - Bit field declaration, throws for types without bit fields
 * @returns {{CField: Function, makeCFieldObject: (props: Object) => Object}}
 * @private
 */
export function createCFieldClass(sizeof, bitfield) {
  /**
   * Descriptor of a structure or union field (Python `ctypes.CField`).
   * `new CField({ name, type, byte_size, byte_offset, index, _internal_use: true, bit_size, bit_offset })`
   * validates as CPython 3.14 (ValueError → RangeError).
   */
  class CField {
    constructor(kwargs) {
      // Python: keyword-only arguments, here one plain object.
      if (arguments.length > 1 || (kwargs !== undefined && (kwargs === null || typeof kwargs !== "object"))) throw new TypeError("CField() takes no positional arguments");
      const args = kwargs ?? {};
      REQUIRED.forEach((key, i) => {
        if (args[key] === undefined) throw new TypeError(`CField() missing required argument '${key}' (pos ${i + 1})`);
      });
      const { name, type } = args;
      if (typeof name !== "string") throw new TypeError(`CField() argument 'name' must be str, not ${parameterTypeName(name)}`);
      const byteSize = ssizeArgument(args.byte_size);
      const byteOffset = ssizeArgument(args.byte_offset);
      ssizeArgument(args.index);
      if (!args._internal_use) throw new TypeError("cannot create CField object");
      if (byteSize < 0) throw new RangeError(`byte size of field '${name}' must not be negative, got ${byteSize}`);
      let size;
      if (isCType(type)) {
        try {
          size = sizeof(type);
        } catch {
          size = undefined;
        }
      }
      if (typeof size !== "number") throw new TypeError(`type of field '${name}' must be a C type`);
      if (byteSize !== size) throw new RangeError(`byte size of field '${name}' (${byteSize}) does not match type size (${size})`);
      let bitSize = 0;
      let bitOffset = 0;
      const bitSizeArg = args.bit_size ?? null;
      const bitOffsetArg = args.bit_offset ?? null;
      if (bitSizeArg !== null) {
        bitfield(type, 1);
        if (byteSize > 100) throw new RangeError(`bit field '${name}' size too large, got ${byteSize}`);
        bitSize = bitArgument(bitSizeArg);
        if (bitSize <= 0 || bitSize > 255) throw new RangeError(`bit size of field '${name}' out of range, got ${bitSize}`);
        bitOffset = bitArgument(bitOffsetArg);
        if (bitOffset < 0 || bitOffset > 255) throw new RangeError(`bit offset of field '${name}' out of range, got ${bitOffset}`);
        if (bitSize + bitOffset > byteSize * 8) throw new RangeError(`bit field '${name}' overflows its type (${bitOffset} + ${bitSize} > ${byteSize * 8})`);
      } else if (bitOffsetArg !== null) {
        throw new RangeError(`field '${name}': bit_offset must be specified if bit_size is`);
      }
      const isBitfield = bitSize > 0;
      Object.assign(this, {
        name,
        type,
        offset: byteOffset,
        size: isBitfield ? (bitSize << 16) + bitOffset : byteSize,
        byte_offset: byteOffset,
        byte_size: byteSize,
        is_bitfield: isBitfield,
        bit_offset: bitOffset,
        bit_size: isBitfield ? bitSize : byteSize * 8,
        is_anonymous: false,
      });
      Object.freeze(this);
    }

    toString() {
      const typeLabel = ctypesTypeName(this.type);
      return this.is_bitfield
        ? `<ctypes.CField '${this.name}' type=${typeLabel}, ofs=${this.byte_offset}, bit_size=${this.bit_size}, bit_offset=${this.bit_offset}>`
        : `<ctypes.CField '${this.name}' type=${typeLabel}, ofs=${this.byte_offset}, size=${this.byte_size}>`;
    }
  }

  // Descriptor of a laid-out field (no validation: the layout computed it).
  function makeCFieldObject(props) {
    return Object.freeze(Object.assign(Object.create(CField.prototype), props));
  }

  return { CField, makeCFieldObject };
}
