/**
 * @file mirror.js
 * @module memory/mirror
 * @description Memory access where external buffers are not allowed.
 *
 * Electron (V8 memory cage) forbids Buffers over memory not allocated by V8,
 * so the library cannot create a view of native memory. There, the view
 * is replaced by a "mirror": a V8 Buffer with a copy of the bytes, registered
 * with the address it mirrors. ctypes instances on a mirror (`from_address`,
 * `in_dll`, `pointer.contents`, ...) stay live: every read refreshes the
 * bytes from native memory, every write is copied back, and FFI arguments,
 * `addressof()` and pointers use the original address.
 *
 * On Node.js the mirrors are never created and every function here returns
 * immediately.
 */

// Native address of every mirror ArrayBuffer. Buffer.alloc does not use the
// pool, so the ArrayBuffer belongs to the copy only and sub-views (subarray)
// find it again as base address + byteOffset. The address is a Number when it
// is exact (below 2^53, i.e. always in user space), otherwise a BigInt: adding
// Numbers does not allocate.
const bases = new WeakMap();

let raw = null;

/**
 * True when external buffers are not allowed and mirrors are used.
 * @type {boolean}
 */
export let mirrorsActive = false;

const noop = () => {};
const returnFalse = () => false;
const returnUndefined = () => undefined;
const identity = (def) => def;

/**
 * True if `buf` is a mirror (or a subarray of one).
 * Bound to a pure no-op when external buffers are active.
 * @type {(buf: *) => boolean}
 */
export let isMirror = returnFalse;

/**
 * Native address mirrored by a Buffer (or a subarray of a mirror).
 * Bound to a pure no-op when external buffers are active.
 * @type {(buf: *) => bigint|undefined}
 */
export let mirrorAddress = returnUndefined;

/**
 * Refresh a mirror (or a range of it) with the current native bytes.
 * Bound to a pure no-op when external buffers are active.
 * @type {(buf: Buffer, offset?: number, length?: number) => void}
 */
export let refresh = noop;

/**
 * Copy a mirror (or a range of it) back to native memory.
 * Bound to a pure no-op when external buffers are active.
 * @type {(buf: Buffer, offset?: number, length?: number) => void}
 */
export let flush = noop;

/**
 * Make `get` / `set` / `toObject` of a struct/union definition mirror-aware.
 * Bound to identity when external buffers are active.
 * @type {<T>(def: T) => T}
 */
export let syncDefinition = identity;

/**
 * Enable mirrors for the given native module (called once at startup).
 *
 * @param {Object} native - Native module (unwrapped)
 */
export function enableMirrors(native) {
  raw = native;
  mirrorsActive = true;
  isMirror = isMirrorActive;
  mirrorAddress = mirrorAddressActive;
  refresh = refreshActive;
  flush = flushActive;
  syncDefinition = syncDefinitionActive;
}

const toBase = (address) => {
  const n = Number(address);
  return Number.isSafeInteger(n) ? n : BigInt(address);
};
const at = (base, offset) => (typeof base === "number" ? base + offset : base + BigInt(offset));

/**
 * Wrap the native module: `ptrToBuffer` returns a mirror, the address of a
 * mirror is the native one. Reads and writes on a mirror stay on the copy,
 * like the JS readers/writers, and are synchronized by refresh()/flush().
 *
 * @param {Object} native - Native module
 * @returns {Object} Native module with mirror-aware memory functions
 */
export function wrapNative(native) {
  return Object.create(native, {
    ptrToBuffer: { value: (address, size) => mirrorBuffer(address, size) },
    addressOf: { value: (buf) => mirrorAddressActive(buf) ?? native.addressOf(buf) },
    // A mirror Buffer written as a pointer value stands for its address.
    writeValue: { value: (ptr, type, value, offset) => native.writeValue(ptr, type, mirrorAddressActive(value) ?? value, offset) },
  });
}

/**
 * Copy `size` bytes at `address` into a new mirror Buffer.
 *
 * @param {bigint|number} address - Native address
 * @param {number} size - Size in bytes
 * @param {boolean} [read=true] - Copy the bytes now; without it (Python
 *   from_address, which reads nothing) the first refresh() copies them
 * @returns {Buffer|null} Mirror, `null` for a NULL address
 */
export function mirrorBuffer(address, size, read = true) {
  const base = toBase(address);
  if (base === 0 || base === 0n) return null;
  if (typeof size !== "number" || !(size > 0)) throw new RangeError("Invalid buffer size");
  const buf = Buffer.alloc(size);
  if (read) raw.readMemory(buf, 0, size, base);
  bases.set(buf.buffer, base);
  return buf;
}

function isMirrorActive(buf) {
  return buf instanceof Uint8Array && bases.has(buf.buffer);
}

function mirrorAddressActive(buf) {
  if (!(buf instanceof Uint8Array)) return undefined;
  const base = bases.get(buf.buffer);
  return base === undefined ? undefined : BigInt(at(base, buf.byteOffset));
}

/**
 * Symbol of the native address of an instance on a mirror, saved when the
 * instance is created so that each access skips the lookup.
 */
export const kMirrorBase = Symbol("mirrorBase");

/**
 * Native address of the first byte of a mirror, as stored (Number when
 * exact, otherwise BigInt).
 *
 * @param {*} buf - Any value
 * @returns {number|bigint|undefined} Address, `undefined` if not a mirror
 */
export function mirrorBase(buf) {
  if (!(buf instanceof Uint8Array)) return undefined;
  const base = bases.get(buf.buffer);
  return base === undefined ? undefined : at(base, buf.byteOffset);
}

function refreshActive(buf, offset = 0, length = buf.length - offset) {
  if (length <= 0) return;
  const base = bases.get(buf.buffer);
  if (base !== undefined) raw.readMemory(buf, offset, length, at(base, buf.byteOffset + offset));
}

function flushActive(buf, offset = 0, length = buf.length - offset) {
  if (length <= 0) return;
  const base = bases.get(buf.buffer);
  if (base !== undefined) raw.writeMemory(buf, offset, length, at(base, buf.byteOffset + offset));
}

// Bytes of a field to synchronize: the storage unit for bit fields.
const fieldSize = (field) => (field.isBitField ? field.baseSize : field.size);

const mirroredCache = new WeakMap();

/**
 * Field readers and writers of a struct/union definition for instances on a
 * mirror: a read refreshes the bytes of the field, a write copies them back
 * (a bitfield refreshes its storage unit first). Instances on ordinary
 * Buffers keep using `def.fieldReaders` / `def.fieldWriters` unchanged.
 *
 * @param {Object} def - structDef / unionDef
 * @returns {{fieldReaders: Object, fieldWriters: Object}}
 */
export function mirroredAccessors(def) {
  let accessors = mirroredCache.get(def);
  if (accessors !== undefined) return accessors;
  const fieldReaders = Object.create(null);
  const fieldWriters = Object.create(null);
  for (const field of def.fields) {
    const read = def.fieldReaders?.[field.name];
    const write = def.fieldWriters?.[field.name];
    const offset = field.offset;
    const size = fieldSize(field);
    // `base` is the address of the Buffer, saved in the instance (Structure) or
    // looked up (nested structs).
    if (read !== undefined) {
      fieldReaders[field.name] = (buf, base = mirrorBase(buf)) => {
        raw.readMemory(buf, offset, size, at(base, offset));
        return read(buf);
      };
    }
    if (write !== undefined) {
      // A whole field is overwritten, so copying it back is enough; a bit field
      // changes only some bits of its unit, which must be read first.
      fieldWriters[field.name] = field.isBitField
        ? (buf, value, base = mirrorBase(buf)) => {
            raw.readMemory(buf, offset, size, at(base, offset));
            write(buf, value);
            raw.writeMemory(buf, offset, size, at(base, offset));
          }
        : (buf, value, base = mirrorBase(buf)) => {
            write(buf, value);
            raw.writeMemory(buf, offset, size, at(base, offset));
          };
    }
  }
  accessors = { fieldReaders, fieldWriters };
  mirroredCache.set(def, accessors);
  return accessors;
}

function syncDefinitionActive(def) {
  const size = def.size;
  const fieldMap = def.fieldMap;
  const { get, set, toObject } = def;
  def.get = function (bufOrObj, fieldName, owner) {
    if (isMirrorActive(bufOrObj)) {
      const field = fieldMap?.get(fieldName);
      if (field === undefined) {
        if (def.anonymousFieldNames?.[fieldName] !== true) refreshActive(bufOrObj, 0, size);
      } else if (!field.isNested && !field.isArray && !def.anonymousClash?.has(fieldName)) {
        refreshActive(bufOrObj, field.offset, fieldSize(field));
      }
    }
    return get.call(this, bufOrObj, fieldName, owner);
  };
  def.set = function (bufOrObj, fieldName, value) {
    if (!isMirrorActive(bufOrObj)) return set.call(this, bufOrObj, fieldName, value);
    const field = fieldMap?.get(fieldName);
    // Composite writers and delegated names synchronize their own ranges. A
    // whole-record flush here would undo sibling writes made by a getter.
    if (field === undefined || field.isNested || field.isArray || def.anonymousClash?.has(fieldName)) return set.call(this, bufOrObj, fieldName, value);
    const offset = field.offset;
    const length = fieldSize(field);
    if (field.isBitField) refreshActive(bufOrObj, offset, length);
    const result = set.call(this, bufOrObj, fieldName, value);
    flushActive(bufOrObj, offset, length);
    return result;
  };
  def.toObject = function (bufOrObj) {
    if (isMirrorActive(bufOrObj)) refreshActive(bufOrObj, 0, size);
    return toObject.call(this, bufOrObj);
  };
  return def;
}

const simpleCache = new WeakMap();

// Inherited `value` accessor (subclasses can redefine it).
function inheritedValue(proto) {
  for (let p = proto; p !== null; p = Object.getPrototypeOf(p)) {
    const descriptor = Object.getOwnPropertyDescriptor(p, "value");
    if (descriptor !== undefined) return descriptor;
  }
  return undefined;
}

/**
 * Prototype for SimpleCData instances on a mirror (with `kMirrorBase` set):
 * `value` refreshes the bytes before reading and copies them back after
 * writing. Instances on ordinary Buffers keep the class prototype, without
 * any check.
 *
 * @param {Function} Ctor - SimpleCData class
 * @returns {Object} Prototype inheriting from `Ctor.prototype`
 */
export function mirroredPrototype(Ctor) {
  let proto = simpleCache.get(Ctor);
  if (proto !== undefined) return proto;
  const { get, set } = inheritedValue(Ctor.prototype);
  const size = Ctor._size;
  proto = Object.create(Ctor.prototype, {
    value: {
      configurable: true,
      get() {
        raw.readMemory(this._buffer, 0, size, this[kMirrorBase]);
        return get.call(this);
      },
      set(value) {
        set.call(this, value);
        raw.writeMemory(this._buffer, 0, size, this[kMirrorBase]);
      },
    },
  });
  simpleCache.set(Ctor, proto);
  return proto;
}
