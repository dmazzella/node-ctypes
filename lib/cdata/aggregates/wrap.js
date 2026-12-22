/**
 * @file wrap.js
 * @module cdata/aggregates/wrap
 * @description Factory of the Proxy handler that wraps the Buffer of a
 * Structure/Union instance (both top-level and nested) and exposes the fields
 * as Python-like property access.
 *
 * `buildWrapper(def, { instanceTag, exposeAnonymous })` returns a
 * `ProxyHandler` with 6 traps (get/set/has/ownKeys/getOwnPropertyDescriptor
 * + `Symbol.toStringTag`). The two flags distinguish:
 *   - `instanceTag`     — string for `Symbol.toStringTag`
 *     ("StructInstance", "UnionInstance", "NestedStructInstance", ...)
 *   - `exposeAnonymous` — `true` for Structure (fields of `_anonymous_`
 *     promoted to top level), `false` for Union.
 *
 * It is used by 3 call sites: outer struct, nested struct, outer union.
 * The nested union has residual semantics (per-field filter
 * `!f.isAnonymous`) handled inline in `union.js`.
 */
import { aggregateView, SliceTarget } from "./aggregate-bytes.js";
import { structGetters, structLayout } from "../../protocol/brands.js";
import { ensureBuffer } from "../../memory/buffer.js";
import { internalView } from "../../memory/ownership.js";
import { isScalarSubclass } from "../scalars/scalar-protocol.js";
import { directBytesReader, scalarAccessors } from "../scalars/scalar-io.js";
import { simpleFieldWriter } from "./field-access.js";
import { mirroredAccessors } from "../../memory/mirror.js";

// Buffer metadata properties that must never be shadowed by struct field names.
const BUFFER_META_PROPS = new Set(["length", "byteLength", "byteOffset", "buffer", "BYTES_PER_ELEMENT"]);
const RESERVED_STRUCT_PROPS = new Set(["_buffer", "toObject", ...BUFFER_META_PROPS]);

const kStructBytes = Symbol("structBytes");
const kStructBuf = Symbol("structBuf");
const callbackStructViewCache = new WeakMap();

function makeArrayFieldGetter(def, defaultGet, field) {
  const { name, offset, size, type: arrType } = field;
  const end = offset + size;
  const fullSpan = offset === 0 && size === def.size;
  if (arrType._charKind !== undefined) {
    return function () {
      if (def.get !== defaultGet) return def.get(this._buffer, name, this);
      const buf = this._buffer;
      return arrType.getValue(fullSpan ? buf : buf.subarray(offset, end));
    };
  }
  const wrapFast = arrType._wrapFast;
  if (wrapFast !== undefined) {
    return function () {
      if (def.get !== defaultGet) return def.get(this._buffer, name, this);
      const bytes = this[kStructBytes];
      return wrapFast(fullSpan ? bytes : bytes.subarray(offset, end));
    };
  }
  return function () {
    if (def.get !== defaultGet) return def.get(this._buffer, name, this);
    return arrType.wrap(aggregateView(this._buffer, offset, size));
  };
}

/**
 * Builds a non-Proxy prototype-backed view factory for functional `struct()`
 * callback arguments. Preserves lazy `Buffer` materialization on `_buffer`,
 * live byte aliasing, and full CPython write validation.
 *
 * @param {object} def - structDef
 * @returns {(bytes: Uint8Array) => object}
 */
export function buildCallbackStructView(def) {
  let factory = callbackStructViewCache.get(def);
  if (factory !== undefined) return factory;

  const { fieldReaders, fieldWriters, anonymousFieldNames } = def;
  const defaultGet = structGetters.get(def);
  const instanceTag = def.isUnion ? "UnionInstance" : "StructInstance";

  class StructCallbackView {
    constructor(bytes) {
      this[kStructBytes] = bytes;
      this[kStructBuf] = undefined;
    }
    get _buffer() {
      return (this[kStructBuf] ??= ensureBuffer(this[kStructBytes]));
    }
    get _structDef() {
      return def;
    }
    get [structLayout]() {
      return def;
    }
    toObject() {
      return internalView(() => def.toObject(this._buffer));
    }
    get [Symbol.toStringTag]() {
      return instanceTag;
    }
    get length() {
      return this[kStructBytes].byteLength;
    }
    get byteLength() {
      return this[kStructBytes].byteLength;
    }
    get byteOffset() {
      return this[kStructBytes].byteOffset;
    }
    get buffer() {
      return this[kStructBytes].buffer;
    }
    get BYTES_PER_ELEMENT() {
      return 1;
    }
    subarray(start, end) {
      return this._buffer.subarray(start, end);
    }
    slice(start, end) {
      return this._buffer.slice(start, end);
    }
    copy(target, targetStart, sourceStart, sourceEnd) {
      return this._buffer.copy(target, targetStart, sourceStart, sourceEnd);
    }
  }

  const proto = StructCallbackView.prototype;
  const defined = new Set();

  for (const field of def.fields) {
    const name = field.name;
    defined.add(name);
    if (RESERVED_STRUCT_PROPS.has(name)) continue;
    if (field.isArray && def.anonymousClash?.has(name) !== true) {
      Object.defineProperty(proto, name, {
        get: makeArrayFieldGetter(def, defaultGet, field),
        set(value) {
          def.set(this._buffer, name, value);
        },
        enumerable: !field.isAnonymous,
        configurable: true,
      });
      continue;
    }

    const offset = field.offset;
    const writer = fieldWriters?.[name];
    const reader = fieldReaders?.[name];
    const directRead = reader !== undefined && !field.isBitField && !field.isPointer && !field.swapped && field.type?._isSimpleCData === true && !isScalarSubclass(field.type) ? directBytesReader(field.type) : null;
    Object.defineProperty(proto, name, {
      get:
        directRead !== null
          ? function () {
              return directRead(this[kStructBytes], offset);
            }
          : reader !== undefined
            ? function () {
                return reader(this._buffer);
              }
            : function () {
                return def.get(this._buffer, name, this);
              },
      set:
        writer !== undefined
          ? function (value) {
              writer(this._buffer, value);
            }
          : function (value) {
              def.set(this._buffer, name, value);
            },
      enumerable: !field.isAnonymous,
      configurable: true,
    });
  }

  if (anonymousFieldNames !== undefined) {
    for (const subName of Object.keys(anonymousFieldNames)) {
      if (defined.has(subName) || RESERVED_STRUCT_PROPS.has(subName)) continue;
      Object.defineProperty(proto, subName, {
        get() {
          return def.get(this._buffer, subName, this);
        },
        set(value) {
          def.set(this._buffer, subName, value);
        },
        enumerable: true,
        configurable: true,
      });
    }
  }

  factory = (bytes) => new StructCallbackView(bytes);
  callbackStructViewCache.set(def, factory);
  return factory;
}

// The handler depends only on def and options (the Buffer is the target): one
// per combination, instead of recreating it on every access to a nested field.
const wrapperCache = new WeakMap();

/**
 * Builds a Proxy handler for a Structure/Union instance.
 *
 * @param {object} def - structDef or unionDef. It must expose:
 *   - `fieldMap`            Map<string, FieldInfo>
 *   - `fieldReaders`        null-proto obj   name → (buf) => value
 *   - `fieldWriters`        null-proto obj   name → (buf, val) => void
 *   - `anonymousFieldNames` null-proto obj   subName → true
 *   - `fields`              Array<FieldInfo>
 *   - `get(buf, name)`      generic dispatcher (bitfield, nested, etc.)
 *   - `set(buf, name, val)` generic dispatcher
 *   - `toObject(buf)`       serialization to a plain object
 *
 * @param {object} opts
 * @param {string}  opts.instanceTag      — value returned for Symbol.toStringTag
 * @param {boolean} opts.exposeAnonymous  — true for struct (`_anonymous_` sub-fields
 *                                           visible at top level), false for union.
 * @param {boolean} [opts.mirrored]       — Buffer copy of native memory (Electron):
 *                                           readers and writers that synchronize the field.
 * @returns {ProxyHandler<Buffer>}
 */
export function buildWrapper(def, { instanceTag, exposeAnonymous, mirrored = false }) {
  let byOptions = wrapperCache.get(def);
  if (byOptions === undefined) {
    byOptions = new Map();
    wrapperCache.set(def, byOptions);
  }
  const key = `${instanceTag}|${exposeAnonymous}|${mirrored}`;
  let handler = byOptions.get(key);
  if (handler === undefined) {
    handler = createWrapper(def, instanceTag, exposeAnonymous, mirrored);
    byOptions.set(key, handler);
  }
  return handler;
}

const sliceWrapperCache = new WeakMap();

export function buildSliceWrapper(def, { instanceTag, exposeAnonymous }) {
  let byOptions = sliceWrapperCache.get(def);
  if (byOptions === undefined) {
    byOptions = new Map();
    sliceWrapperCache.set(def, byOptions);
  }
  const key = `${instanceTag}|${exposeAnonymous}`;
  let handler = byOptions.get(key);
  if (handler === undefined) {
    handler = createSliceWrapper(def, instanceTag, exposeAnonymous);
    byOptions.set(key, handler);
  }
  return handler;
}

function createSliceWrapper(def, instanceTag, exposeAnonymous) {
  const baseHandler = buildWrapper(def, { instanceTag, exposeAnonymous, mirrored: false });
  const get = structGetters.get(def);
  const defaultSet = def.set;
  const mayKeep = def.isUnion === true && def.fields.some((f) => f.isPointer || f.type?._isPointerValued || f.isNested || f.isArray);
  const sliceReaders = Object.create(null);
  const sliceWriters = Object.create(null);
  const sliceArrayReaders = Object.create(null);

  for (const field of def.fields) {
    const name = field.name;
    if (BUFFER_META_PROPS.has(name) || name === "_buffer" || name === "toObject" || def.anonymousClash?.has(name) === true) continue;
    if (field.isArray) {
      if (get !== undefined && field.type._charKind === undefined && field.type._wrapSlice !== undefined) {
        const off = field.offset;
        const sz = field.size;
        const wrapSlice = field.type._wrapSlice;
        sliceArrayReaders[name] = (st) => wrapSlice(SliceTarget.bytesOf(st), SliceTarget.offsetOf(st) + off, sz, SliceTarget.ownerOf(st));
      }
      continue;
    }
    if (field.isBitField || field.isNested || field.isPointer) continue;
    const fieldType = field.type;
    if (fieldType && fieldType._isSimpleCData === true && !isScalarSubclass(fieldType)) {
      const acc = scalarAccessors(fieldType, field.swapped === true);
      const off = field.offset;
      const r = (!field.swapped ? directBytesReader(fieldType) : null) ?? acc.reader;
      if (r) {
        sliceReaders[name] = (st) => r(SliceTarget.bytesOf(st), SliceTarget.offsetOf(st) + off);
      }
      if (!mayKeep && acc.writer) {
        const w = simpleFieldWriter(fieldType, acc.writer, off, field.swapped === true);
        sliceWriters[name] = (st, val) => w(SliceTarget.bytesOf(st), val, SliceTarget.offsetOf(st));
      }
    }
  }

  return {
    get(target, prop, receiver) {
      if (typeof prop === "string") {
        const r = sliceReaders[prop];
        if (r !== undefined) return r(target);
        const ar = sliceArrayReaders[prop];
        if (ar !== undefined && def.get === get) return ar(target);
        if (prop === "_buffer") return SliceTarget.materialize(target);
        if (prop === "toObject") return () => def.toObject(SliceTarget.materialize(target));
        if (prop === "_structDef") return def;
        if (prop === "length" || prop === "byteLength") return SliceTarget.sizeOf(target);
        if (prop === "BYTES_PER_ELEMENT") return 1;
      } else {
        if (prop === structLayout) return def;
        if (prop === Symbol.toStringTag) return instanceTag;
        if (prop === Symbol.iterator) return undefined;
      }
      return baseHandler.get(SliceTarget.materialize(target), prop, receiver);
    },
    set(target, prop, value, receiver) {
      if (typeof prop === "string") {
        const w = sliceWriters[prop];
        if (w !== undefined && def.set === defaultSet) {
          w(target, value);
          return true;
        }
      }
      return baseHandler.set(SliceTarget.materialize(target), prop, value, receiver);
    },
    has(target, prop) {
      return baseHandler.has(SliceTarget.materialize(target), prop);
    },
    ownKeys: baseHandler.ownKeys,
    getOwnPropertyDescriptor(target, prop) {
      return baseHandler.getOwnPropertyDescriptor(SliceTarget.materialize(target), prop);
    },
    deleteProperty(target, prop) {
      return Reflect.deleteProperty(SliceTarget.materialize(target), prop);
    },
  };
}

function createWrapper(def, instanceTag, exposeAnonymous, mirrored) {
  const { fieldMap, anonymousFieldNames } = def;
  const { fieldReaders, fieldWriters } = mirrored ? mirroredAccessors(def) : def;
  const get = structGetters.get(def);
  const fastReaders = Object.create(null);
  if (fieldReaders !== undefined) {
    for (const key of Object.keys(fieldReaders)) {
      if (!BUFFER_META_PROPS.has(key) && key !== "_buffer" && key !== "toObject") {
        fastReaders[key] = fieldReaders[key];
      }
    }
  }
  const arrayReaders = Object.create(null);
  if (!mirrored && get !== undefined) {
    for (const field of def.fields) {
      if (field.isArray && def.anonymousClash?.has(field.name) !== true && !BUFFER_META_PROPS.has(field.name) && field.name !== "_buffer" && field.name !== "toObject") {
        const off = field.offset;
        const sz = field.size;
        const wrapSlice = field.type._wrapSlice;
        arrayReaders[field.name] =
          field.type._charKind !== undefined
            ? (buf) => field.type.getValue(off === 0 && sz === buf.length ? buf : buf.subarray(off, off + sz))
            : wrapSlice !== undefined
              ? (buf) => wrapSlice(buf, off, sz)
              : (buf) => field.type.wrap(aggregateView(buf, off, sz));
      }
    }
  }

  // Precompute the list of visible keys (stable for the whole life of the
  // def). Avoids rebuilding it on every Object.keys / {...spread} / etc.
  // A name promoted from `_anonymous_` replaces the outer one (one key).
  const keys = new Set();
  const promoted = exposeAnonymous ? (anonymousFieldNames ?? {}) : {};
  const addPromoted = (fields) => {
    for (const sf of fields) {
      if (sf.isAnonymous && Array.isArray(sf.type?.fields)) addPromoted(sf.type.fields);
      else keys.add(sf.name);
    }
  };
  for (const f of def.fields) {
    if (f.isAnonymous && exposeAnonymous && f.type?.fields) addPromoted(f.type.fields);
    else if (!f.isAnonymous && promoted[f.name] !== true) keys.add(f.name);
  }
  const visibleKeys = [...keys];

  return {
    get(target, prop) {
      if (typeof prop === "string") {
        const r = fastReaders[prop];
        if (r !== undefined) return r(target);
        const arrayReader = arrayReaders[prop];
        if (arrayReader !== undefined && def.get === get) return arrayReader(target);
        if (prop === "_buffer") return target;
        if (prop === "toObject") return () => def.toObject(target);
        if (BUFFER_META_PROPS.has(prop)) return target[prop];
        // Mirrored arrays, nested fields and anonymous subfields use def.get.
        if (fieldMap?.has(prop) || (exposeAnonymous && anonymousFieldNames?.[prop] === true)) {
          return def.get(target, prop);
        }
        // Layout of the instance, as Structure instances (type checks, sizeof).
        if (prop === "_structDef") return def;
      } else {
        if (prop === structLayout) return def;
        if (prop === Symbol.toStringTag) return instanceTag;
        if (prop === Symbol.iterator) return undefined;
      }

      // Everything else: delegate to the underlying Buffer (e.g. .subarray, .slice).
      const v = target[prop];
      return typeof v === "function" ? v.bind(target) : v;
    },

    set(target, prop, value) {
      if (typeof prop === "string") {
        if (fieldWriters !== undefined) {
          const w = fieldWriters[prop];
          if (w !== undefined) {
            w(target, value);
            return true;
          }
        }
        if (fieldMap?.has(prop) || (exposeAnonymous && anonymousFieldNames?.[prop] === true)) {
          def.set(target, prop, value);
          return true;
        }
      }
      return Reflect.set(target, prop, value, target);
    },

    has(target, prop) {
      if (prop === "_buffer" || prop === "toObject") return true;
      if (typeof prop === "string") {
        if (fieldMap?.has(prop)) return true;
        if (exposeAnonymous && anonymousFieldNames?.[prop] === true) return true;
      }
      return Reflect.has(target, prop);
    },

    // visibleKeys is precomputed — zero allocations per enumeration.
    ownKeys() {
      return visibleKeys;
    },

    getOwnPropertyDescriptor(target, prop) {
      if (typeof prop === "string") {
        if (fieldMap?.has(prop) || prop === "_buffer" || prop === "toObject") {
          return {
            enumerable: prop !== "_buffer" && prop !== "toObject",
            configurable: true,
            writable: true,
          };
        }
        if (exposeAnonymous && anonymousFieldNames?.[prop] === true) {
          return { enumerable: true, configurable: true, writable: true };
        }
      }
      return Reflect.getOwnPropertyDescriptor(target, prop);
    },
  };
}
