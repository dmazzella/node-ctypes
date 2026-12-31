/**
 * @file SimpleCData.js
 * @module cdata/SimpleCData
 * @description SimpleCData base class for primitive C types.
 *
 * This module provides the `SimpleCData` base class that serves as the foundation
 * for all primitive C types (integers, floats, chars, pointers). It handles
 * memory allocation, value reading/writing, and provides Python ctypes-compatible
 * methods.
 *
 * **Python ctypes Compatibility**:
 * Direct equivalent to Python's `ctypes._SimpleCData` base class.
 *
 * @example Creating custom type
 * ```javascript
 * import { SimpleCData, CType } from 'node-ctypes';
 *
 * class c_int32 extends SimpleCData {
 *   static _size = 4;
 *   static _type = CType.INT32;  // Numeric enum value from native module
 *   static _reader = (buf, off) => buf.readInt32LE(off);
 *   static _writer = (buf, off, val) => buf.writeInt32LE(val, off);
 * }
 *
 * const x = new c_int32(42);
 * console.log(x.value); // 42
 * x.value = 100;
 * console.log(x.value); // 100
 * ```
 *
 * @example Using from_buffer (zero-copy)
 * ```javascript
 * const buffer = Buffer.from([0x2A, 0x00, 0x00, 0x00]); // 42 in LE
 * const x = c_int32.from_buffer(buffer, 0);
 * console.log(x.value); // 42
 * x.value = 100; // Modifies original buffer!
 * console.log(buffer); // [0x64, 0x00, 0x00, 0x00]
 * ```
 *
 * @example Using from_buffer_copy
 * ```javascript
 * const buffer = Buffer.from([0x2A, 0x00, 0x00, 0x00]);
 * const x = c_int32.from_buffer_copy(buffer, 0);
 * x.value = 100; // Does NOT modify original buffer
 * console.log(buffer); // Still [0x2A, 0x00, 0x00, 0x00]
 * ```
 */

import { isFunctionPointer, kDefaultFromParam, kScalarInfo } from "../../protocol/brands.js";
import { mirrorsActive, refresh } from "../../memory/mirror.js";
import { addressBuffer, copyInstance, inDllBuffer, kInstanceMemory, kResizeMemory, offsetArgument, registerForeignMemory, sourceBytes } from "../../memory/ownership.js";
import {
  booleanValue,
  canonicalCData,
  ensureScalarFastBox,
  isCDataSubtype,
  isScalarSubclass,
  rebindScalarFastBox,
  registerScalarAccessor,
  registerSimpleType,
  scalarOutparam,
  scalarTypeInfo,
  scalarView,
  typedExtraFromBuffer,
} from "./scalar-protocol.js";

class ScalarBytes extends Uint8Array {}
Object.setPrototypeOf(ScalarBytes.prototype, Buffer.prototype);
Object.defineProperty(ScalarBytes.prototype, kInstanceMemory, { value: true });

const TypedArrayProto = Object.getPrototypeOf(Uint8Array.prototype);
const taBuffer = Object.getOwnPropertyDescriptor(TypedArrayProto, "buffer").get;
const taByteOffset = Object.getOwnPropertyDescriptor(TypedArrayProto, "byteOffset").get;
const taByteLength = Object.getOwnPropertyDescriptor(TypedArrayProto, "byteLength").get;
const isArrayBufferView = ArrayBuffer.isView;

/**
 * Creates the SimpleCData base class with required dependencies injected.
 *
 * @param {Function} alloc - Memory allocation function
 * @param {Function} ptrToBuffer - View of native memory at an address
 * @param {Function} addressOf - Address of an instance's memory (reprs)
 * @returns {Class} SimpleCData base class
 * @private
 */
export function createSimpleCDataClass(alloc, ptrToBuffer, addressOf) {
  /**
   * SimpleCData base class for primitive C types.
   *
   * Subclasses must define:
   * - `static _size`: Size in bytes
   * - `static _type`: CType numeric value (from native.CType)
   * - `static _reader(buffer, offset)`: Function to read value from buffer
   * - `static _writer(buffer, offset, value)`: Function to write value to buffer
   *
   * **Python ctypes Compatibility**:
   * Similar to Python's `ctypes._SimpleCData` with:
   * - `.value` property for get/set
   * - `.size` property
   * - `from_buffer()` for zero-copy wrapping
   * - `from_buffer_copy()` for copied data
   *
   * @class SimpleCData
   *
   * @example Integer type
   * ```javascript
   * class c_uint8 extends SimpleCData {
   *   static _size = 1;
   *   static _type = CType.UINT8;  // Numeric enum from native module
   *   static _reader = (buf, off) => buf.readUInt8(off);
   *   static _writer = (buf, off, val) => buf.writeUInt8(val, off);
   * }
   *
   * const byte = new c_uint8(255);
   * console.log(byte.value); // 255
   * console.log(byte.size); // 1
   * console.log(byte.toString()); // "c_uint8(255)"
   * ```
   *
   * @example Float type
   * ```javascript
   * class c_float extends SimpleCData {
   *   static _size = 4;
   *   static _type = CType.FLOAT;
   *   static _reader = (buf, off) => buf.readFloatLE(off);
   *   static _writer = (buf, off, val) => buf.writeFloatLE(val, off);
   * }
   *
   * const pi = new c_float(3.14159);
   * console.log(pi.value); // 3.1415898799896240
   * ```
   */
  const beVariants = new WeakMap();
  const kRawScalarView = Symbol("rawScalarView");
  // CPython: the abstract `_SimpleCData` base has no type code.
  const abstractClass = () => {
    throw new TypeError("abstract class");
  };

  class SimpleCData {
    #buffer;
    #scalarInfo;
    #owned;
    #bufferExposed = false;
    #i32;

    static {
      const initWords4 = (value) => {
        const b = value.#buffer;
        if (!isArrayBufferView(b) || taByteLength.call(b) < 4) return null;
        const off = taByteOffset.call(b);
        if ((off & 3) !== 0) return null;
        const words = new Int32Array(taBuffer.call(b), off, 1);
        value.#i32 = words;
        return words;
      };
      const initWords8 = (value) => {
        const b = value.#buffer;
        if (!isArrayBufferView(b) || taByteLength.call(b) < 8) return null;
        const off = taByteOffset.call(b);
        if ((off & 3) !== 0) return null;
        const words = new Int32Array(taBuffer.call(b), off, 2);
        value.#i32 = words;
        return words;
      };
      const picUnboxers = {
        canUnbox: (value, expectedInfo) => {
          if (value === null || typeof value !== "object" || !(#scalarInfo in value) || value.#scalarInfo !== expectedInfo) return false;
          const b = value.#buffer;
          if (!isArrayBufferView(b) || taByteLength.call(b) < expectedInfo.size) return false;
          return expectedInfo.size < 4 || (taByteOffset.call(b) & 3) === 0;
        },
        unbox1: (value, expectedInfo) => {
          if (value === null || typeof value !== "object" || !(#scalarInfo in value) || value.#scalarInfo !== expectedInfo) return -1;
          const b0 = value.#buffer[0];
          return b0 === undefined ? -1 : b0;
        },
        unbox2: (value, expectedInfo) => {
          if (value === null || typeof value !== "object" || !(#scalarInfo in value) || value.#scalarInfo !== expectedInfo) return -1;
          const b = value.#buffer;
          const b1 = b[1];
          return b1 === undefined ? -1 : b[0] | (b1 << 8);
        },
        unbox4: (v, info, dst, w) => {
          if (typeof v !== "object" || v === null || !(#scalarInfo in v) || v.#scalarInfo !== info) return false;
          const x = v.#i32 ?? initWords4(v);
          if (x === null) return false;
          const l = x[0];
          if (l === undefined) return false;
          dst[w] = l;
          return true;
        },
        unbox8: (v, info, dst, w) => {
          if (typeof v !== "object" || v === null || !(#scalarInfo in v) || v.#scalarInfo !== info) return false;
          const x = v.#i32 ?? initWords8(v);
          if (x === null) return false;
          const l = x[0];
          if (l === undefined) return false;
          dst[w] = l;
          dst[w + 1] = x[1];
          return true;
        },
      };
      registerScalarAccessor(
        (value) => (#scalarInfo in value ? value.#scalarInfo : undefined),
        (type, buffer, info, subclass) => (subclass ? Reflect.construct(SimpleCData, [kRawScalarView, buffer, info], type) : new type(kRawScalarView, buffer, info)),
        (value) => (#buffer in value ? value.#buffer : value._buffer),
        (computeSlot, entryScratch) => {
          const entryWords = new Uint32Array(entryScratch);
          const entryDoubles = new Float64Array(entryScratch);
          const entryInt64 = new BigInt64Array(entryScratch);
          const entryUint64 = new BigUint64Array(entryScratch);
          const marshal = (value, index) => {
            if (value === null || (typeof value !== "object" && typeof value !== "function") || !(#scalarInfo in value)) {
              return -1;
            }
            const info = value.#scalarInfo;
            let slot = info.entrySlot;
            if (slot === undefined) slot = info.entrySlot = isScalarSubclass(info.type) ? 0 : computeSlot(info);
            if (slot === 0) return -1;
            const buf = value.#buffer;
            if (buf.length < info.type._size) return -1;
            if (mirrorsActive) refresh(buf);
            if (slot === 4) {
              const w = index << 1;
              entryWords[w] = buf[0] | (buf[1] << 8) | (buf[2] << 16) | (buf[3] << 24);
              entryWords[w + 1] = buf[4] | (buf[5] << 8) | (buf[6] << 16) | (buf[7] << 24);
              return info.typedCode;
            }
            const read = info.entryRead;
            const out = read !== undefined ? read(buf, 0) : typedExtraFromBuffer(buf, info);
            if (slot === 5) entryWords[index << 1] = out;
            else if (slot === 1) entryDoubles[index] = out;
            else if (slot === 2) entryInt64[index] = typeof out === "bigint" ? out : BigInt(out);
            else entryUint64[index] = typeof out === "bigint" ? out : BigInt(out);
            return info.typedCode;
          };
          if (!mirrorsActive) {
            const seenExtraOnce = new WeakSet();
            marshal.maybeAttach = (value) => {
              const info = value.#scalarInfo;
              if (!info.swapped) {
                if (seenExtraOnce.has(value)) ensureScalarFastBox(value, info);
                else seenExtraOnce.add(value);
              }
            };
          }
          return marshal;
        },
        (value) => #owned in value && value.#owned && !value.#bufferExposed,
        picUnboxers,
      );
    }

    /**
     * @param {number|bigint} [value] - Initial value (default: 0)
     */
    constructor(value, rawBuffer, rawInfo) {
      if (value === kRawScalarView) {
        this.#buffer = rawBuffer;
        this.#scalarInfo = rawInfo;
        this.#owned = false;
        return;
      }
      const Ctor = this.constructor;
      const info = Ctor[kScalarInfo];
      if (info !== undefined && info.type === Ctor) {
        this.#buffer = new ScalarBytes(info.size);
        this.#scalarInfo = info;
      } else {
        if (Ctor === SimpleCData) abstractClass();
        const size = Ctor._size;
        this.#buffer = Number.isInteger(size) && size >= 0 ? new ScalarBytes(size) : alloc(size);
        this.#scalarInfo = scalarTypeInfo(Ctor);
      }
      this.#owned = true;
      if (value !== undefined) {
        this.value = value;
      }
    }

    get _buffer() {
      if (this.#owned && !this.#bufferExposed) {
        this.#bufferExposed = true;
        rebindScalarFastBox(this, this.#buffer);
      }
      return this.#buffer;
    }

    /**
     * Get the current value
     */
    get value() {
      const Ctor = this.constructor;
      return Ctor._reader(this._buffer, 0);
    }

    /**
     * Set the value
     */
    set value(v) {
      const Ctor = this.constructor;
      Ctor._writer(this._buffer, 0, v);
    }

    /**
     * Size of the type in bytes (instance property)
     */
    get size() {
      return this.constructor._size;
    }

    /**
     * Python type code of the instance's class (CPython: `c_int(1)._type_`,
     * a class attribute seen through the instance).
     */
    get _type_() {
      return this.constructor._type_;
    }

    /**
     * Create instance from existing buffer (Python ctypes compatible)
     * WARNING: Returns a VIEW into the buffer, not a copy!
     * @param {Buffer} buffer - Source buffer
     * @param {number} [offset=0] - Offset in buffer
     * @returns {SimpleCData} New instance wrapping the buffer slice
     */
    static from_buffer(buffer, offset = 0) {
      if (this === SimpleCData) abstractClass();
      offset = offsetArgument(offset);
      const bytes = sourceBytes(buffer, offset, this._size, "from_buffer");
      registerForeignMemory(buffer);
      return scalarView(this, Buffer.isBuffer(bytes) ? bytes.subarray(offset, offset + this._size) : Buffer.from(bytes.buffer, bytes.byteOffset + offset, this._size));
    }

    /**
     * Create instance from a COPY of buffer data (Python ctypes compatible)
     * @param {Buffer} buffer - Source buffer
     * @param {number} [offset=0] - Offset in buffer
     * @returns {SimpleCData} New instance with copied data
     */
    static from_buffer_copy(buffer, offset = 0) {
      if (this === SimpleCData) abstractClass();
      offset = offsetArgument(offset);
      const size = this._size;
      const bytes = sourceBytes(buffer, offset, size, "from_buffer_copy");
      const copy = Number.isInteger(size) && size >= 0 ? new ScalarBytes(size) : alloc(size);
      copyInstance(copy, 0, size, bytes, offset, this);
      const instance = scalarView(this, copy);
      if (#owned in instance) instance.#owned = true;
      return instance;
    }

    /**
     * Create instance viewing memory at an existing address.
     * Python ctypes parity: `T.from_address(addr)`.
     *
     * @param {bigint|number} address - Raw memory address
     * @returns {SimpleCData} Instance whose buffer aliases the given address
     */
    static from_address(address) {
      if (this === SimpleCData) abstractClass();
      if (!ptrToBuffer) {
        throw new Error("from_address requires ptrToBuffer injected at construction");
      }
      return scalarView(this, addressBuffer(address, this._size, ptrToBuffer));
    }

    /**
     * Bind the type to an exported global variable in a shared library.
     * Reads/writes through `.value` go to/from the DLL's memory.
     *
     * Python ctypes parity: `T.in_dll(library, name)`.
     *
     * NOTE on Linux glibc: `errno` is a thread-local macro expanding to
     * `*__errno_location()`, not a real exported symbol — use `get_errno()`
     * instead for that specific case.
     *
     * @param {Object} library - CDLL/WinDLL or native Library instance
     * @param {string} name - Exported symbol name
     * @returns {SimpleCData} Instance whose buffer aliases the symbol's memory
     */
    static in_dll(library, name) {
      if (this === SimpleCData) abstractClass();
      return scalarView(this, inDllBuffer(library, name, this._size, ptrToBuffer));
    }

    /**
     * Default CPython `from_param` hook so subclasses can delegate via `super.from_param(value)`.
     */
    static from_param(value) {
      if (this === SimpleCData) abstractClass();
      if (value !== null && (typeof value === "object" || typeof value === "function")) {
        // An instance of this class, a subclass or a platform alias (Windows:
        // c_long.from_param(c_int(5))); not a byte-swapped variant.
        if (value._isSimpleCDataInstance === true && isCDataSubtype(value.constructor, this)) return value;
        // CPython tries the conversion first and `_as_parameter_` only when
        // it fails: c_bool converts any object with its truth value. A
        // function pointer's `_as_parameter_` (its code address) is not a
        // Python one ("'CFunctionType' object cannot be interpreted as an integer").
        if (this._isBoolean !== true && !isFunctionPointer(value)) {
          const parameter = value._as_parameter_;
          if (parameter !== undefined) return this.from_param(parameter);
        }
      }
      // Python None: a missing argument is not the default value.
      return new this(value === undefined ? null : value);
    }

    static {
      SimpleCData.from_param[kDefaultFromParam] = true;
    }

    /**
     * Size of the type in bytes (static property)
     */
    static get size() {
      return this._size;
    }

    /**
     * Big-endian variant of this scalar type (Python ctypes: `c_int.__ctype_be__`).
     * Not defined on pointer types (`c_void_p`, `c_char_p`, `c_wchar_p`) and
     * `c_wchar`; a 1-byte integer or `c_char` is its own variant. Platform
     * aliases share one variant (Windows: `c_long.__ctype_be__ === c_int.__ctype_be__`).
     */
    static get __ctype_be__() {
      // CPython has no byte-swapped c_longdouble ('g').
      if (this._isPointerValued === true || this._charKind === "wchar" || this._type_ === "g") {
        return undefined;
      }
      // CPython: a subclass of a byte-swapped type is a native-order type
      // (its own __ctype_le__), with a swapped variant of its own.
      if (this._swapped_ === true || !this._readerBE || !this._writerBE || (this._size <= 1 && this._isBoolean !== true)) {
        return this;
      }
      const Base = canonicalCData(this);
      if (Base !== this) return Base.__ctype_be__;
      let be = beVariants.get(Base);
      if (be === undefined) {
        // A distinct class, neither a subclass nor an alias of Base: as in
        // CPython, Base arguments, fields and pointers reject its instances.
        // CPython's swapped c_bool stores and reads the byte as an integer
        // (c_bool.__ctype_be__(5).value == 5): it takes c_uint8's conversion.
        const Impl = Base._swappedAs ?? Base;
        // CPython derives the swapped type from Base's bases: c_int_be from
        // _SimpleCData, MyInt_be from c_int, so its fields return instances.
        const subclass = isScalarSubclass(Base);
        const Parent = subclass ? Object.getPrototypeOf(Base) : SimpleCData;
        be = class extends Parent {
          static _size = Base._size;
          static _type_ = Base._type_;
        };
        if (subclass) {
          Object.defineProperty(be.prototype, "value", simpleValueDesc);
        }
        // A subclass of the swapped type has the native conversions of Base.
        const variant = (swapped, nativeValue) => ({
          get() {
            return this === be ? swapped : nativeValue;
          },
          configurable: true,
        });
        Object.defineProperties(be, {
          name: { value: `${Base.name}_be` },
          _type: variant(Impl._type, Base._type),
          _signed: variant(Impl._signed, Base._signed),
          _isBoolean: variant(Impl._isBoolean, Base._isBoolean),
          _reader: variant(Impl._readerBE, Base._reader),
          _writer: variant(Impl._writerBE, Base._writer),
          _readerBE: variant(Impl._readerBE, Base._readerBE),
          _writerBE: variant(Impl._writerBE, Base._writerBE),
          _swapped_: variant(true, undefined),
          _leOrigin: variant(Base, undefined),
          _swappedSubclass: variant(false, true),
        });
        if (Base._isBoolean === true) {
          // CPython converts a c_bool.__ctype_be__ argument with c_bool's
          // setfunc (the truth value), not the swapped one.
          const from_param = function from_param(value) {
            if (value !== null && typeof value === "object" && value._isSimpleCDataInstance === true && isCDataSubtype(value.constructor, this)) return value;
            return new this(booleanValue(value) ? 1 : 0);
          };
          Object.defineProperty(be, "from_param", { value: from_param, writable: true, configurable: true });
        }
        if (!subclass) registerSimpleType(be);
        beVariants.set(Base, be);
      }
      return be;
    }

    /**
     * Little-endian variant of this scalar type (Python ctypes: `c_int.__ctype_le__`).
     */
    static get __ctype_le__() {
      if (this._isPointerValued === true || this._charKind === "wchar" || this._type_ === "g") {
        return undefined;
      }
      if (this._swappedSubclass === true) return this;
      return this._swapped_ === true ? this._leOrigin : this;
    }

    toString() {
      const Ctor = this.constructor;
      // CPython Simple_repr: an instance of a subclass of a simple type (not a
      // direct _SimpleCData subclass) has the default object repr.
      if (isScalarSubclass(Ctor) && Object.getPrototypeOf(Ctor) !== SimpleCData) {
        return `<${Ctor.name} object at 0x${addressOf(this).toString(16)}>`;
      }
      return `${Ctor.name}(${this.value})`;
    }

    // resize() protocol (memory/ownership.js): the Buffer this instance owns,
    // or rebind it to a larger one.
    [kResizeMemory](buffer) {
      if (buffer === undefined) return #owned in this && this.#owned ? this._buffer : undefined;
      this.#buffer = buffer;
      this.#owned = true;
      this.#bufferExposed = true;
      this.#i32 = undefined;
      rebindScalarFastBox(this, buffer);
    }

    toJSON() {
      const v = this.value;
      return typeof v === "bigint" ? v.toString() : v;
    }

    valueOf() {
      return this.value;
    }
  }

  SimpleCData._isSimpleCData = true;
  const simpleValueDesc = Object.getOwnPropertyDescriptor(SimpleCData.prototype, "value");
  const bufDesc = Object.getOwnPropertyDescriptor(SimpleCData.prototype, "_buffer");
  Object.defineProperty(SimpleCData.prototype, "_buffer", { get: bufDesc.get, enumerable: false, configurable: false });
  Object.defineProperty(SimpleCData.prototype, "__ctypes_from_outparam__", { value: scalarOutparam, writable: true, configurable: true });
  Object.defineProperty(SimpleCData.prototype, "_isSimpleCDataInstance", { value: true });

  return SimpleCData;
}
