/**
 * @file memoryview.js
 * @module cdata/memoryview
 * @description Python `ctypes.memoryview_at(ptr, size, readonly=False)`.
 *
 * A writable view is a Buffer over the memory: a view of the ctypes instance
 * or Buffer the argument refers to when it covers the range, otherwise an
 * external Buffer over the address. Two cases cannot be plain Buffers and are
 * Proxies of one (Buffer.from(view) copies them):
 * - read-only views (JavaScript has no read-only Buffer): index writes,
 *   mutating methods and from_buffer() are a TypeError, `buffer` is hidden;
 * - views of native memory where external buffers are not allowed (Electron,
 *   NODE_CTYPES_NO_EXTERNAL_BUFFERS=1): a mirror (memory/mirror.js) re-read
 *   before every index read or method call and written back after every
 *   index write or mutating method.
 */
import { ArgumentError } from "../protocol/errors.js";
import { parameterTypeName } from "../protocol/type-names.js";
import { keptObject, registerMemoryView } from "../memory/ownership.js";
import { byrefOwners } from "../protocol/brands.js";
import { resolveParameter } from "../protocol/parameters.js";
import { inspect } from "node:util";
import { refresh, flush, isMirror } from "../memory/mirror.js";
import { encodeWide } from "../memory/buffer.js";
import { checkUsableMemory } from "../memory/detached.js";
import { voidPointerAddress } from "./pointers/pointer-ops.js";

// Python: the size is a c_ssize_t argument (an int, masked to 64 bits); a
// negative result is a ValueError.
function viewSize(size) {
  if (typeof size === "boolean") return size ? 1 : 0;
  let value;
  if (typeof size === "bigint") value = BigInt.asIntN(64, size);
  else if (typeof size === "number" && Number.isInteger(size)) value = BigInt.asIntN(64, BigInt(size));
  else throw new ArgumentError(`argument 2: TypeError: '${parameterTypeName(size)}' object cannot be interpreted as an integer`);
  if (value < 0n) throw new RangeError(`memoryview_at: size is negative (or overflowed): ${value}`);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError(`memoryview_at: size too large: ${value}`);
  return Number(value);
}

// Memory the argument refers to (instances, Buffers, byref(), pointers,
// c_void_p and friends through the object they keep alive), from the most
// specific to the widest.
function referencedMemory(ptr) {
  const memories = [];
  for (let depth = 0; depth < 8 && ptr !== null && (typeof ptr === "object" || typeof ptr === "function"); depth++) {
    if (ptr._pointerType !== undefined) {
      const buffer = ptr._buffer;
      if (buffer) memories.push(buffer);
      break;
    }
    if (Buffer.isBuffer(ptr._buffer)) {
      if (ptr._isSimpleCDataInstance === true && ptr.constructor?._isPointerValued === true) {
        ptr = keptObject(ptr._buffer, 0);
        continue;
      }
      memories.push(ptr._buffer);
      break;
    }
    if (ArrayBuffer.isView(ptr)) {
      memories.push(Buffer.isBuffer(ptr) ? ptr : Buffer.from(ptr.buffer, ptr.byteOffset, ptr.byteLength));
      ptr = byrefOwners.get(ptr)?.owner;
      continue;
    }
    ptr = ptr._as_parameter_;
  }
  return memories;
}

function ownerView(ptr, address, size, native) {
  for (const memory of referencedMemory(ptr)) {
    const start = address - native.addressOf(memory);
    if (start >= 0n && start + BigInt(size) <= BigInt(memory.length)) return memory.subarray(Number(start), Number(start) + size);
  }
  return undefined;
}

const isIndex = (prop) => typeof prop === "string" && /^(?:0|[1-9]\d{0,15})$/.test(prop);
const inPlaceDecoders = new Set(["setFromHex", "setFromBase64"]);
const mutators = new Set(["fill", "set", "copyWithin", "reverse", "sort", ...inPlaceDecoders]);
const isMutator = (prop) => typeof prop === "string" && (mutators.has(prop) || prop.startsWith("write") || prop.endsWith("Write") || prop.startsWith("swap"));
const readonlyError = () => new TypeError("cannot modify read-only memory");
const visitors = new Map(["every", "some", "find", "findLast", "findIndex", "findLastIndex", "forEach", "reduce", "reduceRight", "entries", "keys", "values", Symbol.iterator].map((key) => [key, Array.prototype[key]]));
const bufferReaders = new Set(
  Object.getOwnPropertyNames(Buffer.prototype)
    .filter((key) => key.startsWith("read"))
    .map((key) => Buffer.prototype[key]),
);
const subarray = Buffer.prototype.subarray;
const typedArrayProto = Object.getPrototypeOf(Uint8Array.prototype);
const metadataGetters = new Map(["length", "byteLength", "byteOffset", Symbol.toStringTag].map((key) => [key, Object.getOwnPropertyDescriptor(typedArrayProto, key).get]));

function ownedBytes(source) {
  const copy = Buffer.alloc(source.length);
  copy.set(source);
  return copy;
}

function viewProxy(target, readonly, synced) {
  // util.inspect runs Buffer's inspect with the Proxy as `this`, which native
  // Buffer helpers reject: show a copy of the current bytes instead.
  Object.defineProperty(target, inspect.custom, {
    value: (depth, options, inspectValue) => {
      if (synced) refresh(target);
      return inspectValue(ownedBytes(target), options);
    },
  });
  const handler = {
    get(view, prop, receiver) {
      if (isIndex(prop)) {
        const index = Number(prop);
        if (synced && index < view.length) refresh(view, index, 1);
        return view[index];
      }
      if (prop === "readonly") return readonly;
      // A read-only view does not expose its writable memory.
      if (readonly) {
        if (prop === "buffer" || prop === "parent") return undefined;
        if (prop === inspect.custom) return view[prop];
        const getMetadata = metadataGetters.get(prop === "offset" ? "byteOffset" : prop);
        if (getMetadata !== undefined) return Reflect.apply(getMetadata, view, []);
        if (isMutator(prop) && prop in view)
          return () => {
            throw readonlyError();
          };
        const visitor = visitors.get(prop);
        if (visitor !== undefined) return visitor.bind(receiver);
        if (prop === "filter") return (callback, thisArg) => ownedBytes(Array.prototype.filter.call(receiver, callback, thisArg));
        if (prop === "map")
          return (callback, thisArg) => {
            if (typeof callback !== "function") throw new TypeError("callback must be a function");
            const out = Buffer.alloc(view.length);
            Array.prototype.forEach.call(receiver, (value, i) => {
              out[i] = Reflect.apply(callback, thisArg, [value, i, receiver]);
            });
            return out;
          };
      }
      if (prop === "valueOf") {
        return () => {
          if (synced) refresh(view);
          return readonly ? ownedBytes(view) : view;
        };
      }
      const value = Reflect.get(view, prop, readonly ? receiver : view);
      if (typeof value !== "function" || prop === "constructor") return value;
      // subarray() / slice() of a Buffer are views: they keep the same rules.
      if (prop === "subarray" || prop === "slice") return (...args) => viewProxy(Reflect.apply(subarray, view, args), readonly, synced);
      if (synced && inPlaceDecoders.has(prop)) {
        return (...args) => {
          refresh(view);
          let written;
          try {
            const result = Reflect.apply(value, view, args);
            written = result.written;
            return result;
          } finally {
            // A syntax error can leave a decoded prefix without returning its length.
            flush(view, 0, written);
          }
        };
      }
      return function (...args) {
        if (synced) refresh(view);
        // Only known byte readers may receive the actual readonly backing view.
        const result = Reflect.apply(value, readonly && !bufferReaders.has(value) ? ownedBytes(view) : view, args);
        if (synced && isMutator(prop)) {
          flush(view);
          if (result === view) return receiver;
        }
        return result;
      };
    },
    set(view, prop, value) {
      if (readonly) throw readonlyError();
      if (isIndex(prop)) {
        const index = Number(prop);
        view[index] = value;
        if (synced && index < view.length) flush(view, index, 1);
        return true;
      }
      return Reflect.set(view, prop, value, view);
    },
    defineProperty(view, prop, descriptor) {
      if (readonly) throw readonlyError();
      return Reflect.defineProperty(view, prop, descriptor);
    },
    deleteProperty(view, prop) {
      if (readonly) throw readonlyError();
      return Reflect.deleteProperty(view, prop);
    },
    setPrototypeOf(view, proto) {
      if (readonly) throw readonlyError();
      return Reflect.setPrototypeOf(view, proto);
    },
  };
  return registerMemoryView(new Proxy(target, handler), target, readonly);
}

/**
 * Python `ctypes.memoryview_at(ptr, size, readonly=False)`: a view of `size`
 * bytes at `ptr`, which takes what c_void_p takes (an address, a ctypes
 * instance or array, a pointer, c_void_p, byref(), a Buffer).
 *
 * @param {*} ptr - Memory
 * @param {number|bigint} size - Size in bytes (a negative size is a RangeError)
 * @param {boolean} readonly - Read-only view
 * @param {Object} native - Native module reference
 * @returns {Buffer} The view (a Proxy of one when read-only or mirrored)
 */
export function memoryviewAt(ptr, size, readonly, native) {
  // Address and owner lookup must use the same result of an adapter getter.
  ptr = resolveParameter(ptr);
  if (typeof ptr === "string") ptr = encodeWide(`${ptr}\0`, native.WCHAR_SIZE);
  else if (ArrayBuffer.isView(ptr) && !Buffer.isBuffer(ptr)) ptr = Buffer.from(checkUsableMemory(ptr).buffer, ptr.byteOffset, ptr.byteLength);
  else if (ptr instanceof ArrayBuffer) ptr = Buffer.from(checkUsableMemory(ptr));
  const address = voidPointerAddress(ptr, native);
  const length = viewSize(size);
  let view;
  if (length === 0) view = Buffer.alloc(0);
  else if (address === 0n) throw new RangeError("NULL pointer access");
  else view = ownerView(ptr, address, length, native) ?? native.ptrToBuffer(address, length);
  const synced = isMirror(view);
  if (readonly || synced) return viewProxy(view, Boolean(readonly), synced);
  Object.defineProperty(view, "readonly", { value: false, configurable: true });
  return view;
}
