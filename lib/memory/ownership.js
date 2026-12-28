/** Pointer registrations and leases belong to the backing memory, not to an individual view. */
import { checkUsableMemory } from "./detached.js";
import { flush, mirrorBuffer, mirrorsActive, refresh } from "./mirror.js";
import { POINTER_SIZE } from "../native/abi-constants.js";
import { parameterTypeName } from "../protocol/type-names.js";
import { kNativeLibrary } from "../protocol/brands.js";

/**
 * resize() protocol (Python `ctypes.resize`). An instance kind whose
 * instances can own their memory defines `[kResizeMemory]` on its prototype:
 * - `instance[kResizeMemory]()` returns the Buffer the instance owns (the
 *   memory its constructor or from_buffer_copy allocated, or the one a
 *   previous resize gave it), or `undefined` when the instance views memory
 *   it does not own (from_buffer, from_address, in_dll, fields, elements,
 *   `contents`, mirrors);
 * - `instance[kResizeMemory](buffer)` rebinds the instance to `buffer`, a
 *   zero-filled Buffer from alloc() (never a mirror), at least as large as
 *   the type, with the old bytes and kept objects already copied. The
 *   instance keeps the layout of its type.
 */
export const kResizeMemory = Symbol("resizeMemory");
export const kBoundedView = Symbol("boundedView");

// memoryview_at() results that are Proxies (read-only views, synchronized
// mirrors): the view → { target, readonly }. Consulted only where a value is
// not an ArrayBufferView (from_buffer / from_buffer_copy of such a view).
const memoryViews = new WeakMap();

export function registerMemoryView(view, target, readonly) {
  memoryViews.set(view, { target, readonly });
  return view;
}

export function sourceBytes(source, offset, size, name) {
  let bytes = source !== null && typeof source === "object" && !ArrayBuffer.isView(source) && Buffer.isBuffer(source._buffer) ? source._buffer : source;
  if (!ArrayBuffer.isView(bytes)) {
    const view = bytes !== null && typeof bytes === "object" ? memoryViews.get(bytes) : undefined;
    // CPython: from_buffer needs a writable buffer.
    if (view !== undefined && view.readonly && name === "from_buffer") throw new TypeError("underlying buffer is not writable");
    if (view !== undefined) bytes = view.target;
  }
  if (!ArrayBuffer.isView(bytes)) {
    // CPython: from_buffer goes through memoryview(), from_buffer_copy does not.
    const prefix = name === "from_buffer" ? "memoryview: " : "";
    throw new TypeError(`${prefix}a bytes-like object is required, not '${parameterTypeName(source)}'`);
  }
  offset = offsetArgument(offset);
  if (offset < 0) throw new RangeError("offset cannot be negative");
  checkUsableMemory(bytes);
  if (bytes.byteLength - offset < size) throw new RangeError(`Buffer size too small (${bytes.byteLength} instead of at least ${size + offset} bytes)`);
  return bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/**
 * A Python `Py_ssize_t` argument (offsets): an integer Number or BigInt, or a
 * boolean (a Python int).
 *
 * @param {*} value - Argument
 * @returns {number} The offset as a safe integer
 * @throws {TypeError} For a non-integer
 * @throws {RangeError} Beyond the safe integer range
 */
export function offsetArgument(value) {
  if (Number.isSafeInteger(value)) return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "bigint") {
    if (value >= BigInt(Number.MIN_SAFE_INTEGER) && value <= BigInt(Number.MAX_SAFE_INTEGER)) return Number(value);
    throw new RangeError("Python int too large to convert to C ssize_t");
  }
  if (typeof value === "number" && Number.isInteger(value)) throw new RangeError("Python int too large to convert to C ssize_t");
  throw new TypeError(`'${parameterTypeName(value)}' object cannot be interpreted as an integer`);
}

// Bounds of pointer arithmetic on buffer-backed memory. Node Buffers from
// Buffer.from / allocUnsafe / concat share a pool ArrayBuffer with unrelated
// Buffers, so the backing store is not the allocation. Every entry point that
// adopts caller memory (pointer targets, from_buffer, wrap, create(buffer),
// set) registers the byte range of the caller's view on its backing store:
// every view of that store inside a registered range (element instances,
// `contents`, subviews) stays inside it. Memory ctypes allocated itself
// (Buffer.alloc, never pooled) registers nothing: a view outside every
// registered range is ctypes memory and spans its whole backing store, the
// allocation, even when a caller registered a subview of it. Marking ctypes
// allocations instead would make every allocation materialize its
// ArrayBuffer (several times the cost of Buffer.alloc for small structs).
//
// Registered ranges are non-overlapping intervals sorted by both ends
// (hi_k <= lo_{k+1}), kept in chunks of at most 2 * kChunk intervals: an
// insertion costs a binary search and a splice inside one chunk, whatever the
// registration order. Overlapping intervals merge, so a store holds at most
// one non-empty interval per byte plus one empty interval per offset.
const foreignExtents = new WeakMap();
const kChunk = 256;
let internalViews = 0;

// Bounds of views ctypes derives from a known memory (p.add(n), byref(obj, n)):
// those of the memory they come from, not of their own bytes.
const viewBounds = new WeakMap();

// Prototype mark of views that are the memory of ctypes instances
// (AggregateBytes): never caller memory, they register nothing.
export const kInstanceMemory = Symbol("instanceMemory");

// First chunk whose last interval ends after `lo` (at or after it when
// `orAt`), chunks.length if none.
function firstChunk(chunks, lo, orAt) {
  let left = 0;
  let right = chunks.length;
  while (left < right) {
    const mid = (left + right) >> 1;
    const chunk = chunks[mid];
    const hi = chunk[chunk.length - 1];
    if (orAt ? hi < lo : hi <= lo) left = mid + 1;
    else right = mid;
  }
  return left;
}

// First interval of `chunk` that ends after `lo` (at or after it when `orAt`).
function firstInterval(chunk, lo, orAt) {
  let left = 0;
  let right = chunk.length >> 1;
  while (left < right) {
    const mid = (left + right) >> 1;
    const hi = chunk[(mid << 1) + 1];
    if (orAt ? hi < lo : hi <= lo) left = mid + 1;
    else right = mid;
  }
  return left;
}

function insertInterval(chunks, c, k, lo, hi) {
  const chunk = chunks[c];
  chunk.splice(k << 1, 0, lo, hi);
  if (chunk.length > kChunk << 2) chunks.splice(c + 1, 0, chunk.splice(kChunk << 1));
}

function addRange(store, lo, hi) {
  const chunks = foreignExtents.get(store);
  if (chunks === undefined) {
    foreignExtents.set(store, [[lo, hi]]);
    return;
  }
  // Touching intervals are NEVER merged because adjacent slices of Node's
  // Buffer pool slab can belong to unrelated Buffers; only strictly
  // overlapping or contained intervals belong to the same allocation.
  const last = chunks[chunks.length - 1];
  const n = last.length;
  const lastLo = last[n - 2];
  const lastHi = last[n - 1];
  if (lo >= lastHi) {
    // O(1) tail fast path for sequential non-overlapping slices.
    if (lo === lastHi && lo === hi) return;
    if (n >= kChunk << 1) chunks.push([lo, hi]);
    else last.push(lo, hi);
    return;
  }
  if (lo >= lastLo && hi <= lastHi) return;

  // First interval with hi > lo (hi >= lo for an empty range): it exists, lo < lastHi.
  const empty = lo === hi;
  const c = firstChunk(chunks, lo, empty);
  const chunk = chunks[c];
  const k = firstInterval(chunk, lo, empty);
  if (chunk[k << 1] <= lo && hi <= chunk[(k << 1) + 1]) return;
  if (empty) {
    insertInterval(chunks, c, k, lo, hi);
    return;
  }

  // Merge the strictly overlapping intervals (lo_j < hi), possibly across chunks.
  let mergedLo = lo;
  let mergedHi = hi;
  let d = c;
  let start = k;
  while (d < chunks.length) {
    const current = chunks[d];
    const count = current.length >> 1;
    let end = start;
    while (end < count && current[end << 1] < mergedHi) {
      if (current[end << 1] < mergedLo) mergedLo = current[end << 1];
      if (current[(end << 1) + 1] > mergedHi) mergedHi = current[(end << 1) + 1];
      end++;
    }
    if (end > start) current.splice(start << 1, (end - start) << 1);
    if (end < count) break;
    d++;
    start = 0;
  }
  // Chunks after `c` emptied by the merge go away; chunk `c` receives the result.
  let emptied = 0;
  while (c + 1 + emptied < chunks.length && chunks[c + 1 + emptied].length === 0) emptied++;
  if (emptied > 0) chunks.splice(c + 1, emptied);
  insertInterval(chunks, c, k, mergedLo, mergedHi);
}

const registeredFixedViews = new WeakSet();

function addExtent(view) {
  if (view[kInstanceMemory] === true) return;
  if (registeredFixedViews.has(view)) return;
  const store = view.buffer;
  const off = view.byteOffset;
  const len = view.byteLength;
  if (store.resizable !== true && store.growable !== true) registeredFixedViews.add(view);
  addRange(store, off, off + len);
}

/** Caller memory (any ArrayBufferView) used as pointer memory: arithmetic stays inside its bytes. */
export function boundMemory(buf) {
  addExtent(buf);
  return buf;
}

/**
 * from_buffer() / wrap() over `source`: when it is a raw view of any kind
 * (Buffer, typed array, DataView), not the memory of a ctypes instance,
 * instances over it and their element views stay inside it.
 */
export function registerForeignMemory(source) {
  if (internalViews !== 0 || !ArrayBuffer.isView(source) || source[kInstanceMemory] === true || source._charKind !== undefined) return;
  addExtent(source);
}

/** Runs `make` (an internal from_buffer over ctypes memory) without registering it. */
export function internalView(make) {
  internalViews++;
  try {
    return make();
  } finally {
    internalViews--;
  }
}

/**
 * Byte range of `buf.buffer` that pointer arithmetic from `buf` may reach.
 *
 * @param {Buffer} buf - Memory a pointer refers to
 * @returns {number[]} [start, end) offsets in buf.buffer
 */
export function memoryBounds(buf) {
  if (buf[kBoundedView] === true) return [buf.byteOffset, buf.byteOffset + buf.byteLength];
  const known = viewBounds.get(buf);
  if (known !== undefined) return [known[0], known[1]];
  const store = buf.buffer;
  const chunks = foreignExtents.get(store);
  if (chunks === undefined) return [0, store.byteLength];
  const lo = buf.byteOffset;
  const hi = lo + buf.byteLength;
  // Intervals are non-overlapping, so at most one contains [lo, hi) when lo < hi.
  let c = firstChunk(chunks, lo, true);
  if (c < chunks.length) {
    let chunk = chunks[c];
    let k = firstInterval(chunk, lo, true);
    for (;;) {
      if (k === chunk.length >> 1) {
        if (++c === chunks.length) break;
        chunk = chunks[c];
        k = 0;
      }
      const rLo = chunk[k << 1];
      const rHi = chunk[(k << 1) + 1];
      if (rLo > lo) break;
      if (lo < hi) {
        if (hi <= rHi) return [rLo, rHi];
      } else {
        // An empty view strictly inside a registered range belongs to it; one
        // where registered memory starts or ends (two adjacent pooled Buffers
        // may meet there) is only its own bytes.
        return rLo < lo && lo < rHi ? [rLo, rHi] : [lo, hi];
      }
      k++;
    }
  }
  // Caller memory registers on entry: any other view is memory ctypes owns.
  return [0, store.byteLength];
}

/**
 * View of `buf.buffer` from store offset `start` to the end of the memory
 * `buf` may reach (pointer arithmetic, `p.add(n)`), with the same bounds as
 * `buf` (also when it is empty, one past the end); undefined when `start` is
 * outside that memory.
 *
 * @param {Uint8Array} buf - Memory a pointer refers to
 * @param {number} start - Offset in buf.buffer
 * @returns {Buffer|undefined}
 */
export function memoryFrom(buf, start) {
  const bounds = memoryBounds(buf);
  if (!Number.isSafeInteger(start) || start < bounds[0] || start > bounds[1]) return undefined;
  const view = Buffer.from(buf.buffer, start, bounds[1] - start);
  viewBounds.set(view, bounds);
  return view;
}

/**
 * Gives `view`, a view of the memory of `owner` (byref(owner, offset)), the
 * bounds of that memory: pointer arithmetic from it can go back to the start
 * of the instance, or of the caller's Buffer.
 *
 * @param {Uint8Array} view - View of the owner's memory
 * @param {*} owner - ctypes instance, pointer or Buffer
 * @returns {Uint8Array} view
 */
export function boundToOwner(view, owner) {
  if (viewBounds.has(view)) return view;
  let memory;
  if (owner !== null && typeof owner === "object" && owner._pointerType !== undefined) memory = owner._pointerSlot;
  else if (owner !== null && typeof owner === "object" && Buffer.isBuffer(owner._buffer)) memory = owner._buffer;
  else if (ArrayBuffer.isView(owner)) memory = boundMemory(owner);
  else return boundMemory(view);
  if (memory.buffer !== view.buffer) return boundMemory(view);
  viewBounds.set(view, memoryBounds(memory));
  return view;
}

export function keepFunctionOwner(fn, owner) {
  if (owner !== undefined) {
    Object.defineProperty(fn, "_objects", { value: owner });
    // AsyncWorker pins the native handle, not its public JS function.
    Object.defineProperty(fn._ffi, "_objects", { value: owner });
  }
  return fn;
}

const keptObjects = new WeakMap();
let hasAnyKeptObjects = false;

const memoryOwners = new WeakMap();

// Address-backed aliases share the reference table of their known owner.
const memoryDomains = new WeakMap();
let hasMemoryDomains = false;

const holdsReferencesCache = new WeakMap();

export function typeHoldsReferences(type) {
  if (type === null || (typeof type !== "object" && typeof type !== "function")) return false;
  if (type._isSimpleCData === true) return type._isPointerValued === true;
  if (type._pointerTo !== undefined || type._isFuncPtr === true) return true;
  const key = typeof type._buildStruct === "function" ? (type._structDef ?? type._buildStruct()) : type;
  if (key === null || (typeof key !== "object" && typeof key !== "function")) return false;
  const cached = holdsReferencesCache.get(key);
  if (cached !== undefined) return cached;
  holdsReferencesCache.set(key, true);
  let result;
  if (key._isArrayType === true) {
    result = typeHoldsReferences(key.elementType);
  } else if (Array.isArray(key.fields)) {
    result = false;
    for (let i = 0; i < key.fields.length; i++) {
      const field = key.fields[i];
      if (field.isPointer === true || typeHoldsReferences(field.type)) {
        result = true;
        break;
      }
    }
  } else {
    result = true;
  }
  holdsReferencesCache.set(key, result);
  return result;
}

export function hasKeptObjects(buf) {
  if (!hasAnyKeptObjects) return false;
  const ab = buf.buffer;
  const root = hasMemoryDomains ? (memoryDomains.get(ab)?.root ?? ab) : ab;
  return keptObjects.has(root);
}

export function memoryDomain(buf) {
  const ab = buf.buffer;
  return (hasMemoryDomains ? memoryDomains.get(ab) : undefined) ?? { root: ab, offset: 0n };
}

function memoryPosition(buf, offset, ab = buf.buffer) {
  const pos = buf.byteOffset + offset;
  if (!hasMemoryDomains) return pos === 0 ? 0n : BigInt(pos);
  return BigInt(pos) + (memoryDomains.get(ab)?.offset ?? 0n);
}

export function shareMemory(buf, memory, position) {
  hasMemoryDomains = true;
  memoryDomains.set(buf.buffer, { root: memory.root, offset: position - BigInt(buf.byteOffset) });
  return keepMemoryOwner(buf, memory);
}

// Attach to the backing store, so subarrays and typed arrays keep the lease too.
export function keepMemoryOwner(buf, owner) {
  if (owner === undefined || owner === null) return buf;
  let owners = memoryOwners.get(buf.buffer);
  if (owners === undefined) memoryOwners.set(buf.buffer, (owners = new Set()));
  owners.add(owner);
  return buf;
}

function storedAddress(buf, offset) {
  return POINTER_SIZE === 8 ? buf.readBigUInt64LE(offset) : BigInt(buf.readUInt32LE(offset));
}

// Read the current slot, not the decoded string or a previous mirror snapshot.
export function pointerValue(value) {
  const slot = value._buffer;
  if (mirrorsActive) refresh(slot, 0, POINTER_SIZE);
  return storedAddress(slot, 0);
}

export function pointerOwner(buf, offset, address) {
  if (!hasAnyKeptObjects) return buf;
  const ab = buf.buffer;
  const root = hasMemoryDomains ? (memoryDomains.get(ab)?.root ?? ab) : ab;
  const kept = keptObjects.get(root);
  if (kept === undefined) return buf;
  const position = memoryPosition(buf, offset, ab);
  const reference = kept.get(position);
  if (reference !== undefined && reference.address !== (address ?? storedAddress(buf, offset))) {
    kept.delete(position);
    if (kept.size === 0) keptObjects.delete(root);
    return buf;
  }
  return reference?.owner ?? buf;
}

/**
 * Python `T.from_address(address)`: the address as PyLong_AsVoidPtr converts
 * it (an integer; a negative one wraps), and a view of `size` bytes there.
 * The memory is not read (a mirror is refreshed on each read). NULL has no
 * view here (CPython accepts it).
 */
/**
 * The OverflowError (RangeError) message of CPython's PyLong_AsVoidPtr for an
 * address beyond the pointer width: it converts through C long where a
 * pointer fits one (POSIX, 32-bit Windows), through long long otherwise.
 *
 * @param {bigint} address - The rejected address
 * @returns {string}
 */
export function addressOverflowMessage(address) {
  if (process.platform === "win32" && POINTER_SIZE === 8) return "int too big to convert";
  return address < 0n ? "Python int too large to convert to C long" : "Python int too large to convert to C unsigned long";
}

export function addressBuffer(address, size, ptrToBuffer) {
  if (typeof address !== "bigint" && !(typeof address === "number" && Number.isInteger(address))) throw new TypeError("integer expected");
  const bits = POINTER_SIZE * 8;
  let addr = BigInt(address);
  if (addr < -(1n << BigInt(bits - 1)) || addr >= 1n << BigInt(bits)) throw new RangeError(addressOverflowMessage(addr));
  addr = BigInt.asUintN(bits, addr);
  const buf = addr === 0n ? null : mirrorsActive ? mirrorBuffer(addr, size, false) : ptrToBuffer(addr, size);
  if (buf === null) throw new TypeError("from_address: NULL address");
  return buf;
}

export function inDllBuffer(library, name, size, ptrToBuffer) {
  // Python parses the name (a str) before looking at the library.
  if (typeof name !== "string") throw new TypeError(`in_dll() argument 2 must be str, not ${name === null || name === undefined ? "None" : parameterTypeName(name)}`);
  // Python ValueError.
  if (name.includes("\0")) throw new RangeError("embedded null character");
  const lib = library?.[kNativeLibrary] ?? library;
  if (typeof lib?._symbolView !== "function") throw new TypeError("in_dll: first arg must be a Library (CDLL/WinDLL)");
  let view;
  try {
    view = lib._symbolView(name);
  } catch (error) {
    // Python: ValueError("symbol 'name' not found"), dlerror() on POSIX; a closed library keeps its own error.
    if (/not found/.test(error?.message ?? "")) throw new RangeError(typeof error?.dlerror === "string" ? error.dlerror : `symbol '${name}' not found`, { cause: error });
    throw error;
  }
  const { address, owner } = view;
  return keepMemoryOwner(ptrToBuffer(address, size), owner);
}

function pointerSlots(type, offset = 0, size) {
  if (type?._isPointerValued || type?._isFuncPtr || type?._pointerTo !== undefined) return [[offset, type._size ?? type.size ?? size]];
  if (type?._isArrayType) {
    const slots = [];
    const elementSize = type.length === 0 ? 0 : type.getSize() / type.length;
    const elements = pointerSlots(type.elementType, 0, elementSize);
    if (elements.length === 0) return slots;
    for (let i = 0; i < type.length; i++) {
      for (const [position, width] of elements) slots.push([offset + i * elementSize + position, width]);
    }
    return slots;
  }
  const def = typeof type?._buildStruct === "function" ? (type._structDef ?? type._buildStruct()) : type;
  const slots = [];
  for (const field of def?.fields ?? []) {
    if (field.isPointer) slots.push([offset + field.offset, field.size]);
    else slots.push(...pointerSlots(field.type, offset + field.offset, field.size));
  }
  return slots;
}

/**
 * Keep `value` alive as long as the memory of `targetBuf`, like Python ctypes
 * `_objects`: an object whose address is stored in the buffer (string,
 * pointer, callback) must not be garbage collected while native code can
 * still read that address. The table belongs to the memory, not to the view,
 * so assigning through a nested structure keeps the object alive with the
 * outer one.
 *
 * @param {Uint8Array} targetBuf - Buffer holding the address
 * @param {number} offset - Offset of the slot in `targetBuf`
 * @param {*} value - Referenced object (or null to clear the slot)
 */
export function keepAlive(targetBuf, offset, value) {
  if (value === null || (typeof value !== "object" && typeof value !== "function")) {
    if (!hasAnyKeptObjects) return;
    const ab = targetBuf.buffer;
    const root = hasMemoryDomains ? (memoryDomains.get(ab)?.root ?? ab) : ab;
    const kept = keptObjects.get(root);
    if (kept !== undefined) {
      kept.delete(memoryPosition(targetBuf, offset, ab));
      if (kept.size === 0) keptObjects.delete(root);
    }
    return;
  }
  hasAnyKeptObjects = true;
  const ab = targetBuf.buffer;
  const position = memoryPosition(targetBuf, offset, ab);
  const root = hasMemoryDomains ? (memoryDomains.get(ab)?.root ?? ab) : ab;
  let kept = keptObjects.get(root);
  if (kept === undefined) {
    kept = new Map();
    keptObjects.set(root, kept);
  }
  // A pointer wrapper can later be repointed; retain its current memory.
  if (value._pointerType !== undefined) value = value._buffer ?? value._objects ?? value;
  else if (value._isSimpleCDataInstance && value.constructor._isPointerValued) value = pointerOwner(value._buffer, 0);
  kept.set(position, { owner: value, address: storedAddress(targetBuf, offset) });
}

/**
 * Object kept alive at `offset` of `buf` (see {@link keepAlive}).
 *
 * @param {Uint8Array} buf - Buffer
 * @param {number} offset - Offset in `buf`
 * @returns {*} The object, or undefined
 */
export function keptObject(buf, offset) {
  if (!hasAnyKeptObjects) return undefined;
  const ab = buf.buffer;
  const root = hasMemoryDomains ? (memoryDomains.get(ab)?.root ?? ab) : ab;
  return keptObjects.get(root)?.get(memoryPosition(buf, offset, ab))?.owner;
}

export function clearKeepAlives(buf, offset, size) {
  if (!hasAnyKeptObjects) return;
  const ab = buf.buffer;
  const root = hasMemoryDomains ? (memoryDomains.get(ab)?.root ?? ab) : ab;
  const kept = keptObjects.get(root);
  if (kept === undefined) return;
  const start = BigInt(memoryPosition(buf, offset, ab));
  const end = start + BigInt(size);
  for (const position of kept.keys()) {
    if (position >= start && position < end) kept.delete(position);
  }
  if (kept.size === 0) keptObjects.delete(root);
}

/**
 * Copy a struct/union instance into a nested field: the bytes (as Python
 * does) plus the objects it keeps alive (strings, pointers, callbacks), so
 * the addresses copied with them stay valid.
 *
 * @param {Buffer} buf - Target buffer
 * @param {number} offset - Field offset
 * @param {number} size - Field size
 * @param {Object|Buffer} value - Instance with a `_buffer`, or source bytes
 * @param {number} [sourceOffset=0] - Byte offset in the source
 * @param {Function|Object} [type] - Layout used to retain references into leased memory
 */
export function copyInstance(buf, offset, size, value, sourceOffset = 0, type) {
  const bytes = value._buffer ?? value;
  const source = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (mirrorsActive) refresh(source, sourceOffset, size);
  // Source and destination can overlap, including their reference tables.
  const owners = snapshotOwners(source, sourceOffset, size, type);
  source.copy(buf, offset, sourceOffset, sourceOffset + size);
  clearKeepAlives(buf, offset, size);
  for (const [relative, owner] of owners) keepAlive(buf, offset + relative, owner);
  if (mirrorsActive) flush(buf, offset, size);
}

function snapshotOwners(source, sourceOffset, size, type) {
  const start = memoryPosition(source, sourceOffset);
  const sourceRoot = memoryDomains.get(source.buffer)?.root ?? source.buffer;
  const sourceKept = keptObjects.get(sourceRoot);
  const snapshot = new Map();
  if (sourceKept !== undefined) {
    for (const [position, reference] of sourceKept) {
      if (position < start || position + BigInt(POINTER_SIZE) > start + BigInt(size)) continue;
      const relative = Number(position - start);
      if (reference.address === storedAddress(source, sourceOffset + relative)) {
        snapshot.set(relative, reference.owner);
      } else {
        // A leased copy can retain the source buffer, so don't leave a stale owner on it.
        sourceKept.delete(position);
      }
    }
  }
  if (type !== undefined && memoryOwners.has(source.buffer)) {
    for (const [position, width] of pointerSlots(type)) {
      if (snapshot.has(position) || position + width > size) continue;
      for (let i = 0; i < width; i++) {
        if (source[sourceOffset + position + i] !== 0) {
          snapshot.set(position, source);
          break;
        }
      }
    }
  }
  return snapshot;
}

// Raw StructType/ArrayType writers have already stored these bytes. Register
// a pointer's backing store, or transfer the references in a by-value copy.
export function recordNativeAggregateWrite(target, offset, size, value, byValue) {
  if (!Buffer.isBuffer(target)) target = Buffer.from(target.buffer, target.byteOffset, target.byteLength);
  if (!byValue) {
    clearKeepAlives(target, offset, size);
    if (value !== null && typeof value === "object") keepAlive(target, offset, ArrayBuffer.isView(value) ? value.buffer : value);
    return;
  }
  const source = ArrayBuffer.isView(value) ? Buffer.from(value.buffer, value.byteOffset, value.byteLength) : Buffer.from(value);
  const owners = snapshotOwners(source, 0, size);
  clearKeepAlives(target, offset, size);
  for (const [relative, owner] of owners) keepAlive(target, offset + relative, owner);
  const leases = memoryOwners.get(source.buffer);
  if (leases !== undefined) for (const lease of leases) keepMemoryOwner(target, lease);
}

// C may keep a returned pointer even after the callback is released. Retain
// the pointees, not just the mutable struct that happened to contain them.
const callbackResultOwners = new Set();
export function retainCallbackResultBytes(source, size, def) {
  const store = source.buffer;
  const leases = memoryOwners.get(store);
  if (leases === undefined && !keptObjects.has(memoryDomains.get(store)?.root ?? store)) return source;
  const owners = snapshotOwners(source, 0, size, def);
  // A raw descriptor has no JS field metadata. Its native bytes might refer
  // into a leased library even when no individual owner was registered.
  const opaqueLease = def === undefined && leases !== undefined && source.subarray(0, size).some((v) => v !== 0);
  if (!opaqueLease && owners.size === 0) return source;
  // A warning hook may reenter JS and overwrite the original pointer fields.
  const bytes = Buffer.from(new Uint8Array(store, source.byteOffset, size));
  for (const owner of owners.values()) callbackResultOwners.add(owner);
  if (opaqueLease) for (const lease of leases) callbackResultOwners.add(lease);
  process.emitWarning("memory leak in callback function.", "RuntimeWarning");
  return bytes;
}

// Keep the owners of the copied addresses even if a later adapter overwrites
// the original pointer fields. Plain bytes need no reference bookkeeping.
export function snapshotArgumentBytes(view, def) {
  const size = def.size;
  const copy = Buffer.alloc(size);
  if (memoryOwners.has(view.buffer) || keptObjects.has(memoryDomains.get(view.buffer)?.root ?? view.buffer)) {
    copyInstance(copy, 0, size, Buffer.from(view.buffer, view.byteOffset, size), 0, def);
  } else {
    const source = view instanceof Uint8Array && view.length === size ? view : Buffer.from(view.buffer, view.byteOffset, size);
    if (mirrorsActive) refresh(source, 0, size);
    copy.set(source);
  }
  return copy;
}
