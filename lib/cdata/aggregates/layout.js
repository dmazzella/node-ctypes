/**
 * @file layout.js
 * @module cdata/aggregates/layout
 * @description Field layout of structures and unions, ported from CPython's
 * `ctypes._layout.get_layout` (Python 3.14+), so that offsets, bitfields,
 * `_pack_`, `_align_`, `_layout_` and inheritance give the same result as
 * Python ctypes.
 *
 * Two layouts exist, as in Python:
 * - `"gcc-sysv"` (default except on Windows): fields are placed bit by bit; a
 *   bitfield that would cross a boundary of its type moves to the next one.
 * - `"ms"` (default on Windows, and whenever `_pack_` is set): adjacent
 *   bitfields share an allocation unit only if their types have the same size
 *   and the next one fits.
 */

import { parameterTypeName } from "../../protocol/type-names.js";

const roundDown = (n, multiple) => Math.floor(n / multiple) * multiple;
const roundUp = (n, multiple) => Math.ceil(n / multiple) * multiple;

const kMaxSsize = 2n ** 63n - 1n;

/**
 * Python `_align_`: compared with 0 first (TypeError for a value that is not a
 * number, ValueError, here RangeError, when negative); 0 means the default
 * alignment 1. A boolean or a BigInt is a Python int. A non-integer number
 * (a Python float) is kept: as in Python, only a type alignment that is not
 * an integer fails, in {@link computeLayout}.
 *
 * @param {*} value - `_align_`
 * @returns {number} The minimum alignment
 */
export function normalizeAlign(value) {
  if (typeof value === "boolean") return 1;
  if (typeof value === "bigint") {
    if (value < 0n) throw new RangeError("_align_ must be a non-negative integer");
    if (value > kMaxSsize) throw new RangeError("Python int too large to convert to C ssize_t");
    return value === 0n ? 1 : Number(value);
  }
  if (typeof value !== "number") throw new TypeError(`'<' not supported between instances of '${parameterTypeName(value)}' and 'int'`);
  if (value < 0) throw new RangeError("_align_ must be a non-negative integer");
  if (Number.isInteger(value) && value >= 2 ** 63) throw new RangeError("Python int too large to convert to C ssize_t");
  return value === 0 ? 1 : value;
}

export function normalizePack(value) {
  if (value === null || value === undefined) return 0;
  // Python: int(_pack_), ValueError (RangeError) when not convertible, negative or too big.
  if (typeof value === "string") {
    if (!/^\s*[+-]?\d+\s*$/.test(value)) throw new RangeError("_pack_ must be an integer");
    value = Number(value);
  } else if (typeof value === "boolean" || typeof value === "bigint") {
    value = Number(value);
  }
  if (typeof value !== "number" || Number.isNaN(value)) throw new RangeError("_pack_ must be an integer");
  if (!Number.isFinite(value)) throw new RangeError("cannot convert float infinity to integer");
  const pack = Math.trunc(value);
  if (pack < 0) throw new RangeError("_pack_ must be a non-negative integer");
  if (pack > 0x7fffffff) throw new RangeError("_pack_ too big");
  return pack;
}

/**
 * Layout mode of a class or definition, as Python: `_layout_` if given,
 * otherwise `"ms"` on Windows or with `_pack_`, `"gcc-sysv"` elsewhere.
 *
 * @param {string|undefined} layout - `_layout_`
 * @param {number} pack - `_pack_` (0 when absent)
 * @returns {boolean} true for the gcc-sysv layout
 */
export function isGccLayout(layout, pack, specified = pack !== 0) {
  if (layout === undefined || layout === null) {
    return process.platform !== "win32" && !specified;
  }
  if (layout === "ms") return false;
  if (layout === "gcc-sysv") {
    // Python ValueError.
    if (specified) throw new RangeError("_pack_ is not compatible with gcc-sysv layout");
    return true;
  }
  throw new RangeError(`unknown _layout_: ${typeof layout === "string" ? `'${layout}'` : String(layout)}`);
}

/**
 * Compute the layout of a structure or union.
 *
 * @param {Array<{size: number, align: number, bitSize?: number}>} fields -
 *   Size and alignment of each field type; `bitSize` for bitfields.
 * @param {Object} options
 * @param {boolean} options.isStruct - false for unions
 * @param {boolean} options.gccLayout - see {@link isGccLayout}
 * @param {number} [options.pack=0] - `_pack_` (ms layout only)
 * @param {*} [options.align=1] - `_align_` (minimum alignment, see {@link normalizeAlign})
 * @param {{size: number, alignment: number}} [options.base] - Layout of the base class
 * @param {boolean} [options.bigEndian=false] - Bitfields laid out from the big end
 * @returns {{offsets: Array<{offset: number, bitOffset?: number}>, size: number, alignment: number}}
 */
export function computeLayout(fields, { isStruct, gccLayout, pack = 0, align = 1, base = null, bigEndian = false }) {
  let alignment = normalizeAlign(align);
  if (base) alignment = Math.max(base.alignment, alignment);

  let size = base ? base.size : 0;
  let unionSize = isStruct ? 0 : size;
  let nextBit = size * 8; // SysV can reuse the tail of a partially occupied byte.
  let msUnitSize = 0;
  let msBitsLeft = 0;

  const offsets = [];
  for (const field of fields) {
    if (!isStruct) {
      size = nextBit = msUnitSize = msBitsLeft = 0;
    }

    const typeSize = field.size;
    const naturalAlign = field.align || 1;
    const typeAlign = !gccLayout && pack ? Math.min(pack, naturalAlign) : naturalAlign;
    const bitSize = field.bitSize;
    if (bitSize == null) {
      // MS reuses an empty allocation unit for another zero-sized field.
      const reuseEmptyUnit = !gccLayout && typeSize === 0 && msUnitSize === 0;
      const offset = reuseEmptyUnit ? size : roundUp(size, typeAlign);
      size = offset + typeSize;
      nextBit = size * 8;
      msUnitSize = typeSize;
      msBitsLeft = 0;
      offsets.push({ offset });
    } else {
      const typeBitSize = typeSize * 8;
      if (!Number.isInteger(bitSize) || bitSize <= 0 || bitSize > typeBitSize) {
        throw new RangeError(`number of bits invalid for bit field ${JSON.stringify(field.name)}`);
      }

      let offset, bitOffset;
      if (gccLayout) {
        const bitAlign = typeAlign * 8;
        // The aligned slot containing the first bit must also contain the last.
        const slotEnd = roundDown(nextBit, bitAlign) + typeBitSize;
        if (nextBit + bitSize > slotEnd) nextBit = roundUp(nextBit, bitAlign);
        offset = roundDown(nextBit, bitAlign) / 8;
        bitOffset = nextBit - offset * 8;
        nextBit += bitSize;
        size = Math.ceil(nextBit / 8);
      } else {
        if (msUnitSize !== typeSize || msBitsLeft < bitSize) {
          size = roundUp(size, typeAlign) + typeSize;
          msUnitSize = typeSize;
          msBitsLeft = typeBitSize;
        }
        offset = size - typeSize;
        bitOffset = typeBitSize - msBitsLeft;
        msBitsLeft -= bitSize;
      }
      offsets.push({ offset, bitOffset: bigEndian ? typeBitSize - bitSize - bitOffset : bitOffset });
    }
    alignment = Math.max(alignment, typeAlign);
    if (!isStruct) unionSize = Math.max(unionSize, size);
  }

  const totalSize = isStruct ? size : unionSize;
  // Python: the type alignment converts to Py_ssize_t (a float `_align_` that
  // remained the largest alignment).
  if (!Number.isInteger(alignment)) throw new TypeError("an integer is required");
  return { offsets, size: roundUp(totalSize, alignment), alignment };
}
