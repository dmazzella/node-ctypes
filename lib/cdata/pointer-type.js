/**
 * @file pointer-type.js
 * @module cdata/pointer-type
 * @description Pointer type factory (POINTER(T)) and re-exports of pointer operations.
 */
import { parameterTypeName } from "../protocol/type-names.js";
import { AttributeError } from "../protocol/errors.js";
import { isScalarSubclass, scalarView, joinChars, charPointerType, isCDataSubtype } from "./scalar-protocol.js";
import {
  memoryBounds,
  shareMemory,
  pointerOwner,
  keepFunctionOwner,
  internalView,
  keepAlive,
  boundMemory,
  memoryDomain,
  keptObject,
  kResizeMemory,
  memoryFrom,
  sourceBytes,
  offsetArgument,
  registerForeignMemory,
  copyInstance,
  addressBuffer,
  inDllBuffer,
} from "../memory/ownership.js";
import { mirrorsActive, refresh, flush, mirrorAddress } from "../memory/mirror.js";
import { functionFieldAddress, writePointerField } from "./pointer-field.js";
import { kPointerMemory, functionSlot, byref } from "./pointer-ops.js";
import { isFunctionPointer as isFunctionObject, exactPointerTypes, byrefOwners, kDefaultFromParam } from "../protocol/brands.js";
import { cdataFromParam } from "../protocol/parameters.js";

export { addressOf, byref, cast, pointer, ptrToBuffer } from "./pointer-ops.js";

// Constructor validation of POINTER(T)(value) (Python), stricter than create().
const kStrict = 2;
// A slot at a caller address (from_address), read on first use only.
const kLazySlot = 3;

// Slots a pointer owns once allocated (lazily, by from_buffer_copy or by
// resize()); a pointer still without a slot owns the one it will allocate.
// The other slots (from_buffer, from_address, in_dll, fields, elements) are
// memory the pointer only views.
const ownedSlots = new WeakSet();

// Signed integer index for canonical base-10 keys ("0", "12", "-1", "-12");
// undefined for any non-integer property key (avoids regex on hot path).
function signedIndex(prop) {
  if (typeof prop !== "string" || prop.length === 0) return undefined;
  let start = 0;
  if (prop.charCodeAt(0) === 45) {
    // Reject "-" and "-0" (only canonical integer keys).
    if (prop.length === 1 || prop.charCodeAt(1) === 48) return undefined;
    start = 1;
  } else if (prop.length > 1 && prop.charCodeAt(0) === 48) {
    return undefined;
  }
  for (let i = start; i < prop.length; i++) {
    const c = prop.charCodeAt(i);
    if (c < 48 || c > 57) return undefined;
  }
  return parseInt(prop, 10);
}

// A ctypes type: a class (SimpleCData, Structure/Union, POINTER, array,
// CFUNCTYPE) or a struct()/union() definition, array or pointer type object;
// never an instance. An incomplete POINTER('Name') type is one (`_pointerTo`
// is null).
function isCTypesType(type) {
  if (typeof type === "function") {
    return type._isSimpleCData === true || typeof type._buildStruct === "function" || type._pointerTo !== undefined || type._isStructType === true || type._isArrayType === true || type._isFuncPtr === true;
  }
  if (type !== null && typeof type === "object" && type._buffer === undefined && type._pointerType === undefined && type._isSimpleCDataInstance !== true) {
    return type._isStructType === true || type._pointerTo !== undefined || type._isArrayType === true || typeof type.size === "number";
  }
  return false;
}

// A lazy base type `POINTER(() => Node)`: an arrow (or other function without
// `prototype`) or a plain function expression, never a class or a builtin
// such as Number (Python: POINTER(int) is a TypeError).
function isThunk(fn) {
  if (!Object.hasOwn(fn, "prototype")) return true;
  const source = Function.prototype.toString.call(fn);
  return !source.startsWith("class") && !/\{\s*\[native code\]\s*\}$/.test(source);
}

// CPython PyCPointerType_SetProto: "<class 'int'> must have storage info".
function storageInfoError(type) {
  return new TypeError(`<class '${type.name || "function"}'> must have storage info`);
}

// POINTER(T) takes a ctypes type or a lazy thunk; Python raises AttributeError
// (no `__name__`) for other values, an instance included.
function checkPointeeType(type) {
  if (isCTypesType(type)) return;
  if (typeof type === "function") {
    if (isThunk(type)) return;
    throw storageInfoError(type);
  }
  throw new TypeError(`'${parameterTypeName(type)}' object has no attribute '__name__'`);
}

// Python warnings.DeprecationWarning, reported once per process (as Node's
// own deprecations): --no-deprecation silences it, --throw-deprecation throws.
const deprecationsShown = new Set();
function deprecated(code, message) {
  if (deprecationsShown.has(code)) return;
  deprecationsShown.add(code);
  process.emitWarning(message, { type: "DeprecationWarning", code });
}

// Python 3.14: POINTER(T) is remembered in `T.__pointer_type__` (absent before
// the first POINTER(T), not inherited by subclasses, writable and deletable),
// and POINTER() returns whatever it holds. Types that cannot get the property
// (frozen) use a WeakMap.
const sealedPointerTypes = new WeakMap();

function definePointerTypeSlot(type, value) {
  if (Object.isExtensible(type)) {
    let current = value;
    try {
      Object.defineProperty(type, "__pointer_type__", {
        configurable: true,
        get() {
          return this === type ? current : undefined;
        },
        set(newValue) {
          if (this === type) current = newValue;
          else definePointerTypeSlot(this, newValue);
        },
      });
      return;
    } catch {
      // A non-configurable own property: keep it, use the WeakMap.
    }
  }
  sealedPointerTypes.set(type, value);
}

function storedPointerType(type) {
  const stored = type.__pointer_type__;
  return stored !== undefined ? stored : sealedPointerTypes.get(type);
}

// CPython keeps the incomplete types per name (`_pointer_type_cache_fallback`).
const incompletePointerTypes = new Map();

/**
 * Python `ctypes.POINTER(cls)` lookup: the type stored in
 * `cls.__pointer_type__`, the cached incomplete type of a name, or a new type
 * made by `create` (and stored in `cls.__pointer_type__`).
 *
 * @param {Function|Object|string} baseType - Pointee type, thunk or name
 * @param {Function} create - Makes the pointer type of `baseType`
 * @returns {Function} Pointer type (or what `__pointer_type__` holds)
 */
export function pointerTypeFor(baseType, create) {
  if (typeof baseType === "string") {
    deprecated("NODE_CTYPES_POINTER_STRING", "POINTER() with a string (an incomplete pointer type) is deprecated, as in Python 3.14: use POINTER(() => T), or set_type() on a pointer type");
    let type = incompletePointerTypes.get(baseType);
    if (type === undefined) {
      type = create(baseType);
      incompletePointerTypes.set(baseType, type);
    }
    return type;
  }
  if (baseType === null || (typeof baseType !== "object" && typeof baseType !== "function")) return create(baseType);
  const stored = storedPointerType(baseType);
  if (stored !== undefined) return stored;
  const type = create(baseType);
  if (storedPointerType(baseType) === undefined) definePointerTypeSlot(baseType, type);
  return type;
}

/**
 * Python `ctypes.SetPointerType(pointer, cls)` (deprecated in Python 3.14):
 * `pointer.set_type(cls)`.
 *
 * @param {Function} pointerType - POINTER type
 * @param {Function|Object} cls - New pointee type
 */
export function SetPointerType(pointerType, cls) {
  deprecated("NODE_CTYPES_SET_POINTER_TYPE", "SetPointerType() is deprecated, as in Python 3.14: use pointerType.set_type(T)");
  if (pointerType === null || (typeof pointerType !== "object" && typeof pointerType !== "function") || typeof pointerType.set_type !== "function") {
    throw new AttributeError(`'${parameterTypeName(pointerType)}' object has no attribute 'set_type'`);
  }
  pointerType.set_type(cls);
}

/**
 * Creates a POINTER type for a base type.
 *
 * **Python ctypes Compatibility**:
 * Direct equivalent to Python's `ctypes.POINTER()`.
 *
 * Returns a type definition object with methods to create, dereference, and
 * manipulate pointers to the specified base type.
 *
 * @param {Function|Object} baseType - Type to create pointer for
 * @param {Function} sizeof - sizeof function reference
 * @param {Function} alloc - alloc function reference
 * @param {Function} readValue - readValue function reference
 * @param {Function} writeValue - writeValue function reference
 * @param {Function} c_void_p - c_void_p type reference
 * @param {Object} native - Native module reference
 * @returns {Object} Pointer type definition with methods
 *
 * @example Create pointer type and NULL pointer
 * ```javascript
 * import { POINTER, c_int32 } from 'node-ctypes';
 *
 * const IntPtr = POINTER(c_int32);
 * const ptr = IntPtr.create(); // NULL pointer
 * ```
 *
 * @example Create pointer to existing buffer
 * ```javascript
 * const value_buf = Buffer.from([0x2A, 0x00, 0x00, 0x00]); // 42
 * const ptr = IntPtr.fromBuffer(value_buf);
 * ```
 *
 * @example Dereference pointer
 * ```javascript
 * const addr = ptr_func(); // Get pointer from C function
 * const IntPtr = POINTER(c_int32);
 * const ptr_buf = Buffer.alloc(8);
 * writeValue(ptr_buf, c_void_p, addr);
 * const addr_value = IntPtr.deref(ptr_buf);
 * ```
 *
 * @example Pointer to struct
 * ```javascript
 * class Point extends Structure {
 *   static _fields_ = [['x', c_int32], ['y', c_int32]];
 * }
 *
 * const PointPtr = POINTER(Point._structDef);
 * const ptr = PointPtr.create();
 * ```
 */
export function POINTER(baseType, sizeof, alloc, readValue, writeValue, c_void_p, native) {
  // Python 3.14 POINTER('Name'): an incomplete pointer type (no `_type_`, not
  // instantiable) until set_type(T) completes it; usable as a field type.
  let incomplete = typeof baseType === "string";
  const incompleteName = incomplete ? baseType : undefined;
  if (incomplete) baseType = null;
  else checkPointeeType(baseType);
  // Python ctypes parity: linked-list style `class Node extends Structure {
  // static _fields_ = [['next', POINTER(Node)]] }` fails because `Node` is
  // only partially bound when the static field is evaluated. A thunk
  // `POINTER(() => Node)` is accepted and resolved lazily on first access
  // (when the class is fully defined).
  //
  // A thunk is a function that is not a ctypes type (checkPointeeType has
  // rejected the other functions).
  const isLazyThunk = typeof baseType === "function" && !isCTypesType(baseType);

  const isAggregate = (type) => typeof type === "function" && typeof type._buildStruct === "function";
  // A pointer does not materialize or finalize its incomplete pointee.
  let baseSize;
  let scalarSubclass = isScalarSubclass(baseType);
  let _lazyResolved = false;
  function resolveType() {
    if (!isLazyThunk || _lazyResolved) return;
    baseType = baseType();
    scalarSubclass = isScalarSubclass(baseType);
    _lazyResolved = true;
    classify();
    if (!isAggregate(baseType)) baseSize = baseType._pointerTo !== undefined ? native.POINTER_SIZE : typeof baseType === "object" ? baseType.size : sizeof(baseType);
  }
  // CPython: an incomplete pointer type has no `_type_`; its pointers can be
  // stored and passed, not dereferenced.
  function incompleteError() {
    return new TypeError(`${PointerType.name}: incomplete pointer type has no _type_ (complete it with set_type())`);
  }
  function resolveSize() {
    if (incomplete) throw incompleteError();
    resolveType();
    baseSize ??= baseType._pointerTo !== undefined ? native.POINTER_SIZE : typeof baseType === "object" ? baseType.size : sizeof(baseType);
  }
  if (!incomplete && !isLazyThunk && !isAggregate(baseType)) {
    baseSize = baseType._pointerTo !== undefined ? native.POINTER_SIZE : typeof baseType === "object" ? baseType.size : sizeof(baseType);
  }

  const nameOf = (type) => (type._pointerTo !== undefined ? String(type) : typeof type === "object" ? "struct" : type.name || String(type._type ?? "unknown"));
  let typeName = incomplete ? incompleteName : isLazyThunk ? "lazy" : nameOf(baseType);
  // Python type(p).__name__: LP_c_int32, LP_LP_c_int32, LP_Point.
  const pointeeName = () => {
    // CPython: the name given by POINTER('Name') stays after set_type().
    if (incompleteName !== undefined) return incompleteName;
    if (isLazyThunk && !_lazyResolved) return "lazy";
    if (typeof baseType === "function" && baseType._isFuncPtr === true) return "CFunctionType";
    if (typeof baseType === "object") return baseType._pointerTo !== undefined ? baseType.name : "struct";
    return baseType.name || String(baseType._type ?? "unknown");
  };
  // Python type name of a value in TypeError messages (NoneType, int, bytes, LP_c_int32...).
  const valueKind = parameterTypeName;

  /**
   * Helper to get buffer's memory address using native writeValue
   */
  function getBufferAddress(buf) {
    // Direct native.addressOf (single V8 boundary).
    if (native.addressOf) return native.addressOf(buf);
    const tempBuf = alloc(native.POINTER_SIZE);
    native.writeValue(tempBuf, native.CType.POINTER, buf, 0);
    if (native.POINTER_SIZE === 8) return tempBuf.readBigUInt64LE(0);
    return BigInt(tempBuf.readUInt32LE(0));
  }

  // Python: for simple types and Structure/Union, `contents` (and p[i] for
  // structs) is a live instance over the pointed-to memory, not a copy of the value.
  // Arrays (Python POINTER(c_int * 3)): contents and p[i] are array instances.
  // Kind of the (resolved) base type, fixed once resolved: the element
  // accessors test these flags instead of the type's metadata.
  let arrayBase = false;
  let pointerBase = false;
  let simpleBase = false;
  function classify() {
    arrayBase = baseType !== null && (typeof baseType === "function" || typeof baseType === "object") && baseType._isArrayType === true;
    // POINTER(POINTER(T)) / POINTER(CFUNCTYPE): pointer elements, read as a
    // pointer / function object (NULL → null) and written as an address.
    pointerBase = ((typeof baseType === "object" || typeof baseType === "function") && baseType !== null && baseType._pointerTo !== undefined) || (typeof baseType === "function" && baseType._isFuncPtr === true);
    simpleBase = typeof baseType === "function" && baseType._isSimpleCData === true;
  }
  if (!isLazyThunk) classify();
  const isArrayBase = () => arrayBase;
  const hasInstances = () => arrayBase || simpleBase || (typeof baseType === "function" && typeof baseType._buildStruct === "function");
  const isStructBase = () => scalarSubclass || arrayBase || (typeof baseType === "function" && typeof baseType._buildStruct === "function");
  const isPointerBase = () => pointerBase;

  // Element at `offset` of a buffer-backed pointer outside its view: pointer
  // arithmetic stays inside the backing store (e.g. pointer(arr[0])[1]), never
  // past the allocation, where an address-based access would read or write
  // foreign memory.
  function outerView(buffer, offset) {
    const start = buffer.byteOffset + offset;
    const [lo, hi] = memoryBounds(buffer);
    if (start < lo || start + baseSize > hi) {
      throw new RangeError(`pointer index out of bounds: ${baseSize} bytes at offset ${offset} exceed the ${hi - lo}-byte memory the pointer refers to`);
    }
    return Buffer.from(buffer.buffer, start, baseSize);
  }

  // A raw Buffer (not a ctypes instance) must hold at least one pointee.
  function checkedBuffer(buf, who) {
    resolveSize();
    if (buf.length < baseSize) {
      throw new TypeError(`${who}: Buffer (${buf.length} bytes) is smaller than the pointed type (${baseSize} bytes)`);
    }
    return buf;
  }

  // Memory of the element at `offset`: [buffer, offset] for a buffer-backed
  // pointer, else a view of the address sharing the owner's reference table.
  function elementMemory(buffer, address, offset, owner) {
    if (buffer) {
      if (offset >= 0 && offset + baseSize <= buffer.length) return [buffer, offset];
      return [outerView(buffer, offset), 0];
    }
    const view = native.ptrToBuffer(address + BigInt(offset), baseSize);
    shareMemory(view, owner, address + BigInt(offset) - owner.origin);
    return [view, 0];
  }

  function readPointerAt(buffer, address, offset, owner, liveView = false) {
    const [src, off] = elementMemory(buffer, address, offset, owner);
    if (mirrorsActive) refresh(src, off, baseSize);
    const target = baseSize === 8 ? src.readBigUInt64LE(off) : BigInt(src.readUInt32LE(off));
    const keep = pointerOwner(src, off, target);
    if (baseType._pointerTo !== undefined) {
      if (target === 0n && !liveView) return null;
      return baseType._fromSlot(src.subarray(off, off + baseSize), keep);
    }
    if (target === 0n) return null;
    return keepFunctionOwner(baseType(target), keep);
  }

  // Python: a CFUNCTYPE slot takes only function pointer objects of its
  // prototype, never a data pointer, an integer or None (calling it would
  // jump into data).
  function checkFunctionValue(value) {
    functionFieldAddress(value, baseType);
  }

  function writePointerAt(buffer, address, offset, value, owner) {
    if (baseType._isFuncPtr === true) checkFunctionValue(value);
    const [target, off] = elementMemory(buffer, address, offset, owner);
    writePointerField(target, off, value, baseSize, false, baseType);
    if (mirrorsActive) flush(target, off, baseSize);
  }

  function instanceAt(buffer, address, offset, owner) {
    if (scalarSubclass) {
      const [view, off] = elementMemory(buffer, address, offset, owner);
      return scalarView(baseType, off === 0 && view.length === baseSize ? view : view.subarray(off, off + baseSize));
    }
    if (buffer) {
      if (offset >= 0 && offset + baseSize <= buffer.length) return internalView(() => baseType.from_buffer(buffer, offset));
      const view = outerView(buffer, offset);
      return internalView(() => baseType.from_buffer(view, 0));
    }
    const result = baseType.from_address(address + BigInt(offset));
    shareMemory(result._buffer, owner, address + BigInt(offset) - owner.origin);
    return result;
  }

  // Python p[i] = instance of a c_void_p/c_char_p/c_wchar_p base: the stored
  // address is copied with the objects it keeps alive (`_objects`), not
  // re-encoded from `.value`.
  function storeAddressInstance(buffer, address, offset, value, owner) {
    const [target, off] = elementMemory(buffer, address, offset, owner);
    const source = value._buffer;
    if (mirrorsActive) refresh(source, 0, baseSize);
    source.copy(target, off, 0, baseSize);
    keepAlive(target, off, value);
    if (mirrorsActive) flush(target, off, baseSize);
  }

  // Python p[i] = array instance (or tuple) of a POINTER(T * n): byte copy of
  // a compatible array, with its references.
  function storeArray(buffer, address, offset, value, owner) {
    const [target, off] = elementMemory(buffer, address, offset, owner);
    writeValue(target, baseType, value, off);
  }

  // Write to an address without an associated Buffer: for primitives the value
  // goes into a V8 Buffer (one per pointer type, reused) and the native module
  // copies it to the address, instead of creating an external Buffer (~400 ns,
  // forbidden in Electron).
  let scratch = null;
  function writeAtAddress(addr, value, owner) {
    if (typeof baseType === "function" && baseType._isSimpleCData && !baseType._isPointerValued) {
      scratch ??= alloc(baseSize);
      baseType._writer(scratch, 0, value);
      native.writeMemory(scratch, 0, baseSize, addr);
      return;
    }
    const buf = native.ptrToBuffer(addr, baseSize);
    shareMemory(buf, owner, addr - owner.origin);
    writeValue(buf, baseType, value, 0);
  }

  // Read from an address without an associated Buffer: for primitives
  // readValue(address) avoids the external Buffer of ptrToBuffer.
  function readAtAddress(addr, owner) {
    if (typeof baseType === "function" && baseType._isSimpleCData) {
      return readValue(addr, baseType, 0);
    }
    const buf = native.ptrToBuffer(addr, baseSize);
    shareMemory(buf, owner, addr - owner.origin);
    return readMemory(buf, 0);
  }

  // readValue over the memory this pointer refers to, which is not caller
  // memory to register (struct() values can hold live array views).
  function readMemory(buf, offset) {
    return internalView(() => readValue(buf, baseType, offset));
  }

  const ptrSize = native.POINTER_SIZE;
  const is64 = ptrSize === 8;

  // Lightweight pointer instance class shared across all instances of this PointerType
  // (avoids per-instance closure, getter/setter and Proxy-handler allocations).
  class PointerInstance {
    constructor(addressOrBuffer, keep, memory, slotBuffer, validate) {
      resolveType();
      this._addr = 0n;
      this._buf = null;
      this._obj = keep?._pointerType !== undefined ? (keep._buffer ?? keep._objects) : keep;
      this._mem = memory === undefined && this._obj?.[kPointerMemory] ? this._obj : memory;
      this._slot = slotBuffer;

      if (slotBuffer !== null) {
        // Python POINTER(T).from_address() does not read the slot: _sync()
        // reads it (and resolves its owner) on first use.
        if (validate === kLazySlot) {
          this._addr = undefined;
          return;
        }
        if (mirrorsActive) refresh(slotBuffer, 0, ptrSize);
        this._addr = is64 ? slotBuffer.readBigUInt64LE(0) : BigInt(slotBuffer.readUInt32LE(0));
      } else if (validate) {
        // Python POINTER(T)(obj) / Node create(obj): any ctypes instance, as
        // Pointer_set_contents (a pointer instance is pointed at, not copied).
        if (addressOrBuffer === undefined || (addressOrBuffer === null && validate !== kStrict)) return;
        // Node extension: create(address) points at a raw address, as fromAddress().
        if (validate !== kStrict && (typeof addressOrBuffer === "bigint" || typeof addressOrBuffer === "number")) {
          this._addr = BigInt(addressOrBuffer);
          return;
        }
        if (!this._pointToInstance(addressOrBuffer)) {
          if (validate !== kStrict && Buffer.isBuffer(addressOrBuffer)) {
            this._pointTo(boundMemory(checkedBuffer(addressOrBuffer, "create()")));
          } else {
            // CPython Pointer_set_contents: "expected c_long instead of int".
            throw new TypeError(`expected ${pointeeName()}${validate === kStrict ? "" : " instance, Buffer, address or null"} instead of ${valueKind(addressOrBuffer)}`);
          }
        }
      } else if (addressOrBuffer === undefined || addressOrBuffer === null) {
        this._addr = 0n;
      } else if (typeof addressOrBuffer === "bigint") {
        this._addr = addressOrBuffer;
      } else if (typeof addressOrBuffer === "number") {
        this._addr = BigInt(addressOrBuffer);
      } else if (typeof addressOrBuffer === "object" && addressOrBuffer._pointerType !== undefined) {
        this._addr = addressOrBuffer.address;
        this._buf = addressOrBuffer._buffer;
        this._obj = addressOrBuffer._objects;
      } else if (typeof addressOrBuffer === "object" && Buffer.isBuffer(addressOrBuffer._buffer)) {
        this._pointTo(addressOrBuffer._buffer);
      } else if (Buffer.isBuffer(addressOrBuffer)) {
        this._pointTo(addressOrBuffer);
      }
    }

    // Re-point to a ctypes instance (Python Pointer_set_contents): a pointer
    // is pointed at through its own slot, other instances through their
    // memory; CPython accepts any C data type here. False for other values.
    _pointToInstance(value) {
      if (value === null || (typeof value !== "object" && typeof value !== "function")) return false;
      if (value._pointerType !== undefined) {
        this._pointTo(value._pointerSlot);
        return true;
      }
      if (Buffer.isBuffer(value._buffer)) {
        this._pointTo(value._buffer);
        return true;
      }
      // create_string_buffer / create_unicode_buffer: c_char / c_wchar arrays.
      if (value._charKind !== undefined && Buffer.isBuffer(value)) {
        this._pointTo(value);
        return true;
      }
      // A function pointer: the slot holding its code address (any C data, as CPython).
      if (typeof value === "function" && isFunctionObject(value) && typeof value.address === "bigint") {
        this._pointTo(functionSlot(value, native));
        return true;
      }
      return false;
    }

    _sync() {
      const slot = this._slot;
      if (slot === null) return;
      if (mirrorsActive) refresh(slot, 0, ptrSize);
      const addr = is64 ? slot.readBigUInt64LE(0) : BigInt(slot.readUInt32LE(0));
      if (addr !== this._addr) {
        this._addr = addr;
        this._buf = null;
        // Adopt any owner already registered for this slot address instead of
        // clearing keepalive (which would drop owners written via another view).
        const owner = pointerOwner(slot, 0, addr);
        this._obj = owner;
        this._mem = owner !== undefined && owner !== null && owner[kPointerMemory] === true ? owner : undefined;
      }
    }

    _store() {
      const slot = this._slot;
      if (slot === null) return;
      if (is64) slot.writeBigUInt64LE(BigInt.asUintN(64, this._addr), 0);
      else slot.writeUInt32LE(Number(BigInt.asUintN(32, this._addr)), 0);
      if (mirrorsActive) flush(slot, 0, ptrSize);
      keepAlive(slot, 0, this._mem ?? this._buf ?? this._obj);
    }

    _pointTo(buf) {
      this._obj = undefined;
      this._mem = undefined;
      const mirrored = mirrorAddress(buf);
      if (mirrored !== undefined) {
        this._buf = null;
        this._addr = mirrored;
        this._obj = buf;
        const domain = memoryDomain(buf);
        const mem = { owner: buf, root: domain.root, origin: mirrored - domain.offset - BigInt(buf.byteOffset) };
        mem[kPointerMemory] = true;
        this._mem = mem;
      } else {
        this._buf = buf;
        this._addr = getBufferAddress(buf);
      }
      this._store();
    }

    _getMemory() {
      if (this._mem === undefined) {
        let buffer = this._buf;
        let address = this._addr;
        const objects = this._obj;
        if (buffer === null && objects !== null && typeof objects === "object") {
          const known = objects.constructor?._isPointerValued ? keptObject(objects._buffer, 0) : objects;
          // Array proxies pass Buffer.isBuffer: their memory is _buffer.
          const candidate = Buffer.isBuffer(known?._buffer) ? known._buffer : known;
          if (Buffer.isBuffer(candidate)) {
            const base = getBufferAddress(candidate);
            if (address >= base && address < base + BigInt(candidate.length)) {
              buffer = candidate;
              address = base;
            }
          }
        }
        const domain = buffer === null ? { root: {}, offset: 0n } : memoryDomain(buffer);
        const mem = {
          owner: buffer ?? objects,
          root: domain.root,
          origin: buffer === null ? 0n : address - domain.offset - BigInt(buffer.byteOffset),
        };
        mem[kPointerMemory] = true;
        this._mem = mem;
        if (this._slot !== null) keepAlive(this._slot, 0, mem);
      }
      return this._mem;
    }

    get _pointerType() {
      return PointerType;
    }

    get _baseType() {
      resolveType();
      return baseType;
    }

    // Python: `pointer(x)._type_` is the class attribute.
    get _type_() {
      resolveType();
      return incomplete ? undefined : baseType;
    }

    get _baseSize() {
      resolveSize();
      return baseSize;
    }

    get address() {
      this._sync();
      return this._addr;
    }

    get _pointerSlot() {
      if (this._slot === null) {
        this._slot = alloc(ptrSize);
        ownedSlots.add(this._slot);
        this._store();
      }
      return this._slot;
    }

    // resize() protocol (memory/ownership.js): the slot this pointer owns, or
    // a new (larger, already filled) one for it.
    [kResizeMemory](buffer) {
      if (buffer === undefined) {
        if (this._slot !== null && !ownedSlots.has(this._slot)) return undefined;
        return this._pointerSlot;
      }
      this._slot = buffer;
      ownedSlots.add(buffer);
    }

    get _objects() {
      this._sync();
      return this._getMemory();
    }

    get contents() {
      this._sync();
      if (this._addr === 0n && !this._buf) {
        throw new RangeError("NULL pointer access");
      }
      resolveSize();
      if (isPointerBase()) {
        return readPointerAt(this._buf, this._addr, 0, this._getMemory(), true);
      }
      if (hasInstances()) {
        return instanceAt(this._buf, this._addr, 0, this._getMemory());
      }
      if (this._buf) {
        return readMemory(this._buf.length >= baseSize ? this._buf : outerView(this._buf, 0), 0);
      }
      return readAtAddress(this._addr, this._getMemory());
    }

    set contents(value) {
      this._sync();
      // Python: any ctypes instance re-points the pointer (a pointer through
      // its own slot), whatever the pointee type.
      if (this._pointToInstance(value)) return;
      resolveSize();
      if (isPointerBase() || isArrayBase()) {
        if (baseType._isFuncPtr === true) {
          // A function object has no slot of its own: point to a new one
          // holding its address, as CPython points to the CFuncPtr object.
          checkFunctionValue(value);
          const slot = alloc(ptrSize);
          writePointerField(slot, 0, value, ptrSize, false, baseType);
          this._pointTo(slot);
          return;
        }
        throw new TypeError(`expected ${pointeeName()} instead of ${valueKind(value)}`);
      }
      // Node extension: a plain value is written to the pointed memory.
      if (this._addr === 0n && !this._buf) {
        throw new RangeError("NULL pointer access");
      }
      if (this._buf) {
        writeValue(this._buf.length >= baseSize ? this._buf : outerView(this._buf, 0), baseType, value, 0);
      } else {
        writeAtAddress(this._addr, value, this._getMemory());
      }
    }

    get _buffer() {
      this._sync();
      return this._buf;
    }

    deref() {
      return this.contents;
    }

    set(value) {
      if (value === null || value === undefined) {
        this._addr = 0n;
        this._buf = null;
        this._obj = undefined;
        this._mem = undefined;
        this._store();
      } else if (typeof value === "object" && value._pointerType !== undefined) {
        // Copies the other pointer's value (its address and owner).
        resolveType();
        const otherBase = value._pointerType._pointerTo;
        if ((otherBase?._cEquivalent ?? otherBase) !== (baseType?._cEquivalent ?? baseType)) {
          throw new TypeError(`set(): incompatible pointer type for POINTER(${typeName})`);
        }
        this._addr = value.address;
        this._buf = value._buffer;
        this._obj = value._objects;
        this._mem = undefined;
        this._store();
      } else if (typeof value === "object" && Buffer.isBuffer(value._buffer)) {
        // ctypes instance (array proxies included, before the Buffer check);
        // unlike contents, set() requires memory for a whole pointee.
        resolveSize();
        if (value._buffer.length < baseSize) {
          throw new TypeError(`set(): ${value.constructor?.name ?? "instance"} (${value._buffer.length} bytes) is smaller than the pointed type (${baseSize} bytes)`);
        }
        this._pointTo(value._buffer);
      } else if (Buffer.isBuffer(value)) {
        this._pointTo(boundMemory(checkedBuffer(value, "set()")));
      } else if (typeof value === "bigint" || typeof value === "number") {
        this._addr = BigInt(value);
        this._buf = null;
        this._obj = undefined;
        this._mem = undefined;
        this._store();
      } else {
        throw new TypeError(`set(): expected Buffer, ctypes instance, address, or null instead of ${typeof value}`);
      }
    }

    get isNull() {
      this._sync();
      return this._addr === 0n && !this._buf;
    }

    toBuffer() {
      this._sync();
      const buf = alloc(ptrSize);
      writeValue(buf, c_void_p, this._addr);
      keepAlive(buf, 0, this._mem ?? this._buf ?? this._obj);
      return buf;
    }

    toString() {
      this._sync();
      return `<${typeName} pointer at 0x${this._addr.toString(16)}>`;
    }

    add(n) {
      this._sync();
      resolveSize();
      const offsetBytes = BigInt(n) * BigInt(baseSize);
      const buffer = this._buf;
      if (buffer) {
        // Buffer-backed: the result keeps referring to the same memory (its
        // elements are bounded like this pointer's), never to a bare address.
        const start = buffer.byteOffset + Number(offsetBytes);
        const view = memoryFrom(buffer, start);
        if (view === undefined) {
          const [lo, hi] = memoryBounds(buffer);
          throw new RangeError(`pointer arithmetic out of bounds: offset ${offsetBytes} leaves the ${hi - lo}-byte memory the pointer refers to`);
        }
        const result = createPointerInstance(this._addr + offsetBytes);
        result._buf = view;
        return result;
      }
      return createPointerInstance(this._addr + offsetBytes, this._obj, this._getMemory());
    }

    slice(start, end) {
      if (this.isNull) throw new RangeError("NULL pointer access");
      const out = new Array(Math.max(0, end - start));
      for (let i = start; i < end; i++) {
        out[i - start] = this[i];
      }
      // Python: a slice of a POINTER(c_char) / POINTER(c_wchar) is bytes / str.
      if (simpleBase && baseType._charKind !== undefined) return joinChars(out);
      return out;
    }
  }

  // Single Proxy handler shared by every instance of this PointerType.
  const proxyHandler = {
    get(target, prop, receiver) {
      const index = signedIndex(prop);
      if (index !== undefined) {
        if (target.isNull) {
          throw new RangeError("NULL pointer access");
        }
        resolveSize();
        const offset = index * baseSize;
        if (isPointerBase()) {
          return readPointerAt(target._buf, target._addr, offset, target._getMemory());
        }
        if (isStructBase()) {
          return instanceAt(target._buf, target._addr, offset, target._getMemory());
        }
        const buf = target._buf;
        if (buf) {
          if (offset >= 0 && offset + baseSize <= buf.length) {
            if (simpleBase) {
              return baseType._reader(buf, offset);
            }
            return readMemory(buf, offset);
          }
          return readMemory(outerView(buf, offset), 0);
        }
        return readAtAddress(target._addr + BigInt(offset), target._getMemory());
      }
      return Reflect.get(target, prop, target);
    },

    set(target, prop, value, receiver) {
      const index = signedIndex(prop);
      if (index !== undefined) {
        if (target.isNull) {
          throw new RangeError("NULL pointer access");
        }
        resolveSize();
        const offset = index * baseSize;
        if (pointerBase) {
          writePointerAt(target._buf, target._addr, offset, value, target._getMemory());
          return true;
        }
        if (arrayBase) {
          storeArray(target._buf, target._addr, offset, value, target._getMemory());
          return true;
        }
        // Python ctypes: p[i] = c_int(7) stores a compatible SimpleCData instance.
        if (simpleBase && value !== null && typeof value === "object" && value._isSimpleCDataInstance === true) {
          const canonBase = baseType._cEquivalent ?? baseType;
          const ctor = value.constructor;
          if (!(value instanceof baseType) && (ctor?._cEquivalent ?? ctor) !== canonBase) {
            throw new TypeError(`incompatible types, ${ctor?.name ?? "object"} instance instead of ${baseType.name} instance`);
          }
          if (baseType._isPointerValued === true) {
            storeAddressInstance(target._buf, target._addr, offset, value, target._getMemory());
            return true;
          }
          value = value.value;
        } else if (simpleBase && value !== null && typeof value === "object" && (value._arrayType !== undefined || value._pointerType !== undefined || Buffer.isBuffer(value._buffer) || (value._charKind !== undefined && ArrayBuffer.isView(value)))) {
          // Python: other C data (arrays, structures, pointers) is never converted as a value.
          throw new TypeError(`incompatible types, ${valueKind(value)} instance instead of ${baseType.name} instance`);
        }
        const buf = target._buf;
        if (buf) {
          if (offset >= 0 && offset + baseSize <= buf.length) {
            if (simpleBase) {
              baseType._writer(buf, offset, value);
              if (mirrorsActive) flush(buf, offset, baseSize);
            } else {
              writeValue(buf, baseType, value, offset);
            }
          } else {
            writeValue(outerView(buf, offset), baseType, value, 0);
          }
          return true;
        }
        writeAtAddress(target._addr + BigInt(offset), value, target._getMemory());
        return true;
      }
      return Reflect.set(target, prop, value, target);
    },

    // Python: `del p[0]` and `del p.contents` are a TypeError.
    deleteProperty(target, prop) {
      if (prop === "contents" || signedIndex(prop) !== undefined) throw new TypeError("Pointer does not support item deletion");
      return Reflect.deleteProperty(target, prop);
    },
  };

  function createPointerInstance(addressOrBuffer, keep, memory, slotBuffer = null, validate = false) {
    const pointer = new Proxy(new PointerInstance(addressOrBuffer, keep, memory, slotBuffer, validate), proxyHandler);
    exactPointerTypes.set(pointer, PointerType);
    return pointer;
  }

  // Instances of `class A extends POINTER(T)`: accessors the subclass defines
  // run with the pointer itself as `this` (so `this[0]` reads the pointee).
  const subclassProxyHandler = {
    ...proxyHandler,
    get(target, prop, receiver) {
      return signedIndex(prop) !== undefined ? proxyHandler.get(target, prop, receiver) : Reflect.get(target, prop, receiver);
    },
  };

  // CPython Pointer_new: "Cannot create instance: has no _type_".
  const noTypeError = () => new TypeError("Cannot create instance: has no _type_");

  // `class A extends POINTER(T)`: CPython gives the subclass its own pointee
  // type only from its own `_type_`; without it, instances cannot be created.
  function subclassInstance(Sub, args) {
    resolveType();
    if (incomplete || !Object.hasOwn(Sub, "_type_")) throw noTypeError();
    if (Sub._type_ !== baseType) throw new TypeError(`${Sub.name}._type_ must be the pointee type of ${PointerType.name}: use POINTER() for another type`);
    const instance = args.length === 0 ? new PointerInstance(undefined, undefined, undefined, null, false) : new PointerInstance(args[0], undefined, undefined, null, kStrict);
    Object.setPrototypeOf(instance, Sub.prototype);
    return new Proxy(instance, subclassProxyHandler);
  }

  // Python: POINTER(T) is a class. `LP()` is a NULL pointer, `LP(obj)` (or
  // `new LP(obj)`) points to a ctypes instance, and `p instanceof LP` holds
  // for its instances. The Node factories (create, fromBuffer, fromAddress)
  // remain static members.
  function PointerType(value) {
    if (new.target !== undefined && new.target !== PointerType) return subclassInstance(new.target, arguments);
    if (incomplete) throw noTypeError();
    if (arguments.length === 0) return createPointerInstance(undefined, undefined, undefined, null, false);
    return createPointerInstance(value, undefined, undefined, null, kStrict);
  }
  PointerType.prototype = PointerInstance.prototype;
  Object.defineProperty(PointerInstance.prototype, "constructor", { value: PointerType, writable: true, configurable: true });

  // Python `P.set_type(T)`: completes an incomplete pointer type, or retargets
  // a complete one (its existing pointers included). `T.__pointer_type__` is
  // set only when T has none.
  function set_type(type) {
    if (!isCTypesType(type)) {
      if (typeof type === "function") throw storageInfoError(type);
      throw new TypeError("_type_ must be a type");
    }
    baseType = type;
    incomplete = false;
    _lazyResolved = true;
    scalarSubclass = isScalarSubclass(type);
    classify();
    baseSize = isAggregate(type) ? undefined : type._pointerTo !== undefined ? native.POINTER_SIZE : typeof type === "object" ? type.size : sizeof(type);
    if (incompleteName === undefined) typeName = nameOf(type);
    scratch = null;
    if (storedPointerType(type) === undefined) definePointerTypeSlot(type, PointerType);
  }

  Object.defineProperties(PointerType, {
    name: {
      get() {
        return `LP_${pointeeName()}`;
      },
      configurable: true,
    },
    // null for an incomplete type (which is still a pointer type).
    _pointerTo: {
      get() {
        resolveType();
        return baseType;
      },
      enumerable: true,
    },
    _type_: {
      get() {
        resolveType();
        return incomplete ? undefined : baseType;
      },
      enumerable: true,
    },
    set_type: { value: set_type, writable: true, configurable: true },
    _baseSize: {
      get() {
        resolveSize();
        return baseSize;
      },
      enumerable: true,
    },
    size: { value: ptrSize, enumerable: true },
    create: {
      value(value) {
        if (incomplete) throw noTypeError();
        return createPointerInstance(value, undefined, undefined, null, true);
      },
      enumerable: true,
    },
    fromBuffer: {
      value(targetBuf) {
        // Python T.from_buffer: a raw Buffer must hold one pointee.
        if (Buffer.isBuffer(targetBuf) && targetBuf._buffer === undefined && targetBuf._charKind === undefined) boundMemory(checkedBuffer(targetBuf, "fromBuffer()"));
        return createPointerInstance(targetBuf);
      },
      enumerable: true,
    },
    // pointer() / cast(): any memory, also shorter than one pointee (Python
    // cast(b"ab", POINTER(c_int))); element access stays inside its store.
    _fromMemory: {
      value(targetBuf) {
        return createPointerInstance(targetBuf);
      },
    },
    _fromSlot: {
      value(slotBuf, keep) {
        return createPointerInstance(undefined, keep, undefined, slotBuf);
      },
    },
    fromAddress: {
      value(address, keep) {
        return createPointerInstance(typeof address === "bigint" ? address : BigInt(address), keep);
      },
      enumerable: true,
    },
    // Python T.from_buffer / from_buffer_copy / from_address / in_dll: a
    // pointer whose slot is that memory (the Node fromBuffer / fromAddress
    // point *to* it instead).
    from_buffer: {
      value(source, offset = 0) {
        const bytes = sourceBytes(source, offset, ptrSize, "from_buffer");
        offset = offsetArgument(offset);
        registerForeignMemory(source);
        const slot = Buffer.from(bytes.buffer, bytes.byteOffset + offset, ptrSize);
        return createPointerInstance(undefined, pointerOwner(slot, 0), undefined, slot);
      },
      writable: true,
      configurable: true,
    },
    from_buffer_copy: {
      value(source, offset = 0) {
        const bytes = sourceBytes(source, offset, ptrSize, "from_buffer_copy");
        offset = offsetArgument(offset);
        const slot = alloc(ptrSize);
        copyInstance(slot, 0, ptrSize, bytes, offset, PointerType);
        ownedSlots.add(slot);
        return createPointerInstance(undefined, pointerOwner(slot, 0), undefined, slot);
      },
      writable: true,
      configurable: true,
    },
    from_address: {
      value(address) {
        const slot = addressBuffer(address, ptrSize, native.ptrToBuffer);
        return createPointerInstance(undefined, undefined, undefined, slot, kLazySlot);
      },
      writable: true,
      configurable: true,
    },
    in_dll: {
      value(library, name) {
        const slot = inDllBuffer(library, name, ptrSize, native.ptrToBuffer);
        return createPointerInstance(undefined, pointerOwner(slot, 0), undefined, slot);
      },
      writable: true,
      configurable: true,
    },
    deref: {
      value(ptrBuf) {
        const addr = readValue(ptrBuf, c_void_p);
        if (addr === 0n || addr === null) {
          return null;
        }
        return addr;
      },
      enumerable: true,
    },
    set: {
      value(ptrBuf, value) {
        writeValue(ptrBuf, c_void_p, value);
      },
      enumerable: true,
    },
    toString: {
      value() {
        return `POINTER(${typeName})`;
      },
      enumerable: true,
    },
  });

  // CPython Pointer_from_param: None, a compatible pointer or array, byref()
  // of a compatible instance, or an instance of the pointee type (passed by
  // reference); then CDataType_from_param (an instance, or `_as_parameter_`
  // resolved with those rules only). POINTER(c_char) / POINTER(c_wchar) use
  // c_char_p / c_wchar_p.from_param, as CPython. The default call path does
  // not use it (kDefaultFromParam): pointer arguments keep their own converter.
  function from_param(value) {
    resolveType();
    const self = typeof this === "function" ? this : PointerType;
    const stringPointer = charPointerType(baseType);
    if (stringPointer !== undefined) return stringPointer.fromParam(value);
    if (value === null || value === undefined) return null;
    if (typeof value === "object" || typeof value === "function") {
      if (value._pointerType !== undefined) {
        if (value instanceof self || value._pointerType === PointerType || isCDataSubtype(value._pointerType._pointerTo, baseType)) return value;
        // POINTER(POINTER(T)).from_param(pointer(x)): an instance of the
        // pointee type, passed by reference.
        if (pointerBase && baseType._pointerTo !== undefined && (value instanceof baseType || isCDataSubtype(value._pointerType, baseType))) return byref(value, 0, native);
      } else if (value._arrayType !== undefined) {
        if (isCDataSubtype(value._arrayType.elementType, baseType)) return value;
      } else if (byrefOwners.has(value)) {
        const reference = byrefOwners.get(value);
        if (reference.type !== undefined && isCDataSubtype(reference.type, baseType)) return value;
      } else if (typeof baseType === "function" && (value instanceof baseType || (value._isSimpleCDataInstance === true && isCDataSubtype(value.constructor, baseType)))) {
        return byref(value, 0, native);
      } else if (value._charKind !== undefined && ArrayBuffer.isView(value)) {
        if (baseType !== null && Object.hasOwn(baseType, "_charKind") && baseType._charKind === value._charKind) return value;
      }
    }
    return cdataFromParam(
      self,
      value,
      (v) => v instanceof self || v?._pointerType === PointerType,
      (reference) => reference.type !== undefined && isCDataSubtype(reference.type, baseType),
    );
  }
  from_param[kDefaultFromParam] = true;
  Object.defineProperty(PointerType, "from_param", { value: from_param, writable: true, configurable: true });

  return PointerType;
}
