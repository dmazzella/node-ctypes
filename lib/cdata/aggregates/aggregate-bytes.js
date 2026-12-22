import { kBoundedView, kInstanceMemory } from "../../memory/ownership.js";

const INSPECT_CUSTOM = Symbol.for("nodejs.util.inspect.custom");
const inspectBuffer = Buffer.prototype[INSPECT_CUSTOM];

// util.inspect looks up the hook on a Proxy's target and calls it with the
// Proxy as `this`; Buffer's own hook rejects a Proxy receiver. Array and
// struct()/union() instances are Proxies over a view of this class, whose
// prototype (shared, not one property per Buffer) inspects the elements or
// fields instead. `instanceof Buffer` and Buffer.isBuffer() stay true.
function inspectAggregate(depth, options, inspect) {
  const arrayType = this._arrayType;
  if (arrayType !== undefined) return inspect(arrayType._charKind !== undefined ? this.value : Array.from(this), options);
  const toObject = this.toObject;
  // A union's toObject() has accessors: show their values.
  if (typeof toObject === "function") return `${this[Symbol.toStringTag]} ${inspect({ ...toObject() }, options)}`;
  return inspectBuffer.call(this, depth, options, inspect);
}

export class AggregateBytes extends Uint8Array {}
Object.setPrototypeOf(AggregateBytes.prototype, Buffer.prototype);
Object.defineProperty(AggregateBytes.prototype, INSPECT_CUSTOM, { value: inspectAggregate, writable: true, configurable: true });
Object.defineProperty(AggregateBytes.prototype, kInstanceMemory, { value: true });

export class SlabBytes extends Uint8Array {
  static [Symbol.species] = AggregateBytes;
}
Object.setPrototypeOf(SlabBytes.prototype, AggregateBytes.prototype);
Object.defineProperty(SlabBytes.prototype, kBoundedView, { value: true });

export class SliceTarget {
  #bytes;
  #offset;
  #size;
  #owner;
  #view = null;
  constructor(bytes, offset, size, owner = undefined) {
    if (#bytes in bytes) {
      this.#bytes = bytes.#bytes;
      this.#offset = bytes.#offset + offset;
    } else {
      this.#bytes = bytes;
      this.#offset = offset;
    }
    this.#size = size;
    this.#owner = owner;
  }
  static isSlice(v) {
    return v !== null && typeof v === "object" && #bytes in v;
  }
  static bytesOf(v) {
    return v.#bytes;
  }
  static offsetOf(v) {
    return v.#offset;
  }
  static sizeOf(v) {
    return v.#size;
  }
  static ownerOf(v) {
    return v.#owner;
  }
  static materialize(v) {
    let view = v.#view;
    if (view === null) {
      const b = v.#bytes;
      view = new AggregateBytes(b.buffer, b.byteOffset + v.#offset, v.#size);
      v.#view = view;
    }
    return view;
  }
}
Object.setPrototypeOf(SliceTarget.prototype, AggregateBytes.prototype);

/**
 * Bytes `[start, start + size)` of `bytes` as an {@link AggregateBytes} view
 * (same memory, so mirrors and kept references, keyed by the ArrayBuffer,
 * still apply).
 *
 * @param {Uint8Array} bytes - Source view
 * @param {number} [start=0] - Start offset in `bytes`
 * @param {number} [size] - Length (default: to the end)
 * @returns {AggregateBytes}
 */
export function aggregateView(bytes, start = 0, size = bytes.length - start) {
  return new AggregateBytes(bytes.buffer, bytes.byteOffset + start, size);
}

/**
 * `bytes` itself when it is already an {@link AggregateBytes}, otherwise a
 * view of the same memory: a caller's Buffer is never modified.
 *
 * @param {Uint8Array} bytes
 * @returns {AggregateBytes}
 */
export function asAggregateBytes(bytes) {
  return bytes instanceof AggregateBytes ? bytes : new AggregateBytes(bytes.buffer, bytes.byteOffset, bytes.length);
}
