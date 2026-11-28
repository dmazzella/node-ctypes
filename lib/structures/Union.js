/**
 * @file UnionClass.js
 * @module structures/UnionClass
 * @description Union base class for Python ctypes-compatible unions.
 *
 * This module provides the `Union` base class that users extend to create
 * custom union types where all fields share the same memory location.
 *
 * **Python ctypes Compatibility**:
 * Direct equivalent to Python's `ctypes.Union` class with `_fields_` attribute.
 *
 * @example Basic Union subclass
 * ```javascript
 * import { Union, c_int32, c_float } from 'node-ctypes';
 *
 * class Value extends Union {
 *   static _fields_ = [
 *     ['as_int', c_int32],
 *     ['as_float', c_float]
 *   ];
 * }
 *
 * const v = new Value();
 * v.as_int = 0x40490FDB; // IEEE 754 for ~3.14159
 * console.log(v.as_float); // ~3.14159
 * ```
 *
 * @example Type reinterpretation
 * ```javascript
 * class ByteWord extends Union {
 *   static _fields_ = [
 *     ['bytes', array(c_uint8, 4)],
 *     ['word', c_uint32]
 *   ];
 * }
 *
 * const bw = new ByteWord();
 * bw.word = 0x12345678;
 * console.log([...bw.bytes]); // [0x78, 0x56, 0x34, 0x12] (little-endian)
 * ```
 */

import { kBuildLayout } from "./Structure.js";

/**
 * Creates the Union base class with required dependencies injected.
 *
 * @param {Class} CDataAggregate - Base class shared with Structure (not Structure itself)
 * @param {Function} union - Union definition function
 * @param {WeakSet} [libraryBases] - Library base classes, never finalized (Structure.js)
 * @returns {Class} Union base class
 * @private
 */
export function createUnionClass(CDataAggregate, union, libraryBases) {
  /**
   * Union base class for creating C-style unions.
   *
   * Shares its instance protocol with `Structure` but, as in Python, is not
   * a Structure subclass. All fields share the same memory location
   * (offset 0); the union size is the maximum of all field sizes.
   *
   * **Python ctypes Compatibility**:
   * Similar to Python's `ctypes.Union` with:
   * - `_fields_` attribute (array or object)
   * - All fields at same memory location
   * - Size equals largest field size
   *
   * @class Union
   *
   * @example RGB color union
   * ```javascript
   * class Color extends Union {
   *   static _fields_ = [
   *     ['rgba', c_uint32],
   *     ['components', array(c_uint8, 4)]
   *   ];
   * }
   *
   * const color = new Color();
   * color.rgba = 0xFF0080FF; // RGBA: 255, 0, 128, 255
   * console.log([...color.components]); // [255, 128, 0, 255] (little-endian)
   * ```
   */
  class Union extends CDataAggregate {
    static [kBuildLayout](fields, options) {
      return union(fields, options);
    }
  }

  /**
   * Union subclass with big-endian primitive fields.
   * Python ctypes parity: `ctypes.BigEndianUnion`.
   */
  class BigEndianUnion extends Union {
    static _swapped_ = true;
  }

  /**
   * Union subclass with explicit little-endian layout (same as plain Union on
   * LE hosts). Exists for API symmetry.
   * Python ctypes parity: `ctypes.LittleEndianUnion`.
   */
  class LittleEndianUnion extends Union {
    static _swapped_ = false;
  }

  for (const base of [Union, BigEndianUnion, LittleEndianUnion]) libraryBases?.add(base);
  return { Union, BigEndianUnion, LittleEndianUnion };
}
