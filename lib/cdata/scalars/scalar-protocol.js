/** Scalar conversion and views must distinguish built-in ctypes from application subclasses. */
import { kScalarInfo } from "../../protocol/brands.js";
import { flush, kMirrorBase, mirrorBase, mirroredPrototype, mirrorsActive, refresh } from "../../memory/mirror.js";

const simpleTypes = new WeakSet();
const boxedScalars = new WeakSet();
const scalarTypeInfos = new WeakMap();
let primaryScalarAccessor = () => undefined;
let fastScalarViewFactory;
let fastScalarBufferGetter = (value) => value._buffer;
let fastScalarUnexposedChecker = () => false;
let fastScalarExtraMarshallerFactory;
let fastScalarPicUnboxers;
let nativeAttachBox;
let nativeRebindBox;
const hasSharedArrayBuffer = typeof SharedArrayBuffer === "function";
const scalarArgumentKinds = new Set();
const scalarArgumentTypes = new Map();

export function registerSimpleType(type) {
  simpleTypes.add(type);
  scalarArgumentKinds.add(type._type);
  scalarTypeInfo(type);
}

export function sealScalarClass(cls) {
  for (const key of ["_size", "_type", "_reader", "_writer", "_readerBE", "_writerBE"]) {
    const desc = Object.getOwnPropertyDescriptor(cls, key) ?? Object.getOwnPropertyDescriptor(Object.getPrototypeOf(cls), key);
    if (desc !== undefined && "value" in desc && (!Object.hasOwn(cls, key) || desc.configurable || desc.writable)) {
      Object.defineProperty(cls, key, { value: desc.value, writable: false, enumerable: desc.enumerable, configurable: false });
    }
  }
  const reader = cls._reader;
  const writer = cls._writer;
  Object.defineProperty(cls.prototype, "value", {
    get() {
      return this.constructor === cls ? reader(scalarBuffer(this), 0) : this.constructor._reader(this._buffer, 0);
    },
    set(v) {
      if (this.constructor === cls) writer(scalarBuffer(this), 0, v);
      else this.constructor._writer(this._buffer, 0, v);
    },
    enumerable: false,
    configurable: true,
  });
  registerSimpleType(cls);
}

const charPointerTypes = new Map();

/**
 * CPython binds `POINTER(c_char).from_param = c_char_p.from_param` (and the
 * c_wchar / c_wchar_p pair): a pointer to exactly `charType` converts its
 * arguments as `pointerType` does.
 */
export function registerCharPointerType(charType, pointerType) {
  const fromParam = pointerType.from_param;
  charPointerTypes.set(charType, { type: pointerType, fromParam: (value) => Reflect.apply(fromParam, pointerType, [value]) });
}

/** `{ type, fromParam }` of the string pointer type of `charType`, or undefined. */
export function charPointerType(charType) {
  return charPointerTypes.get(charType);
}

export function scalarTypeInfo(type, swapped = false) {
  if (!swapped) {
    const cached = type[kScalarInfo];
    if (cached !== undefined && cached.type === type) return cached;
  }
  let variants = scalarTypeInfos.get(type);
  if (variants === undefined) {
    const kind = type._type;
    // typedCode / typedBytes / entrySlot / entryRead: see typedExtraCode and conversions.js (computed on first use).
    const primary = { type, kind, size: type._size, swapped: type._swapped_ === true, pointer: type._isPointerValued === true, typedCode: undefined, typedBytes: undefined, entrySlot: undefined, entryRead: undefined };
    variants = [primary];
    scalarTypeInfos.set(type, variants);
    if (Object.isExtensible(type)) {
      Object.defineProperty(type, kScalarInfo, { value: primary });
    }
  }
  if (!swapped) return variants[0];
  if (variants[1] === undefined) variants[1] = variants[0].swapped ? variants[0] : { ...variants[0], swapped: true, entrySlot: undefined, entryRead: undefined };
  return variants[1];
}

export function registerScalarAccessor(accessor, viewFactory, bufferGetter, extraMarshallerFactory, unexposedChecker, picUnboxers) {
  primaryScalarAccessor = accessor;
  if (viewFactory !== undefined) fastScalarViewFactory = viewFactory;
  if (bufferGetter !== undefined) fastScalarBufferGetter = bufferGetter;
  if (extraMarshallerFactory !== undefined) {
    fastScalarExtraMarshallerFactory = extraMarshallerFactory;
  }
  if (unexposedChecker !== undefined) fastScalarUnexposedChecker = unexposedChecker;
  if (picUnboxers !== undefined) fastScalarPicUnboxers = picUnboxers;
}

export function scalarPicUnboxers() {
  return fastScalarPicUnboxers;
}

export function bindFastScalarExtraMarshaller(computeSlot, entryScratch) {
  return fastScalarExtraMarshallerFactory !== undefined ? fastScalarExtraMarshallerFactory(computeSlot, entryScratch) : undefined;
}

export function scalarBuffer(value) {
  return fastScalarBufferGetter(value);
}

function isImmutableSharedBacking(buffer) {
  if (!hasSharedArrayBuffer) return false;
  const store = buffer.buffer;
  return store instanceof SharedArrayBuffer && store.growable !== true;
}

export function ensureScalarFastBox(value, info) {
  if (nativeAttachBox !== undefined && !mirrorsActive && !info.swapped && !info.pointer && !boxedScalars.has(value)) {
    const code = typedExtraCode(info);
    if (code === 0 || isScalarSubclass(info.type)) return;
    const buffer = scalarBuffer(value);
    if (!Buffer.isBuffer(buffer) || buffer.length < info.type._size) return;
    boxedScalars.add(value);
    const allowFixed = info.type._isVariantBool !== true;
    nativeAttachBox(value, buffer, code, info.type._size, allowFixed, fastScalarUnexposedChecker(value) || isImmutableSharedBacking(buffer));
  }
}

export function rebindScalarFastBox(value, buffer) {
  if (nativeRebindBox !== undefined && boxedScalars.has(value)) {
    nativeRebindBox(value, buffer, isImmutableSharedBacking(buffer));
  }
}

export function initScalarFastBox(native) {
  if (typeof native.attachScalarBox === "function") {
    nativeAttachBox = (instance, buffer, code, size, allowFixed, immutable) => native.attachScalarBox(instance, buffer, code, size, allowFixed, immutable);
    nativeRebindBox = (instance, buffer, immutable) => native.rebindScalarBox(instance, buffer, immutable);
  }
}

export function scalarInstanceInfo(value) {
  if (value === null || (typeof value !== "object" && typeof value !== "function")) return undefined;
  return primaryScalarAccessor(value);
}

export function scalarArgumentKind(value) {
  return scalarInstanceInfo(value)?.kind;
}

export function scalarArgumentValue(value, info = scalarInstanceInfo(value)) {
  if (info === undefined) return value.value;
  const buffer = scalarBuffer(value);
  if (mirrorsActive) refresh(buffer);
  const type = info.type;
  // A method call keeps the type as the reader's receiver without allocating an argument list.
  return info.swapped ? type._readerBE(buffer, 0) : type._reader(buffer, 0);
}

export function scalarArgumentSnapshot(value, info = scalarInstanceInfo(value)) {
  if (info === undefined || info.pointer || info.kind === 0 || !scalarArgumentKinds.has(info.kind)) return value;
  let constructor = scalarArgumentTypes.get(info.kind);
  if (constructor === undefined) {
    constructor = function ScalarArgument() {};
    Object.defineProperties(constructor, {
      _isSimpleCData: { value: true },
      _type: { value: info.kind },
    });
    scalarArgumentTypes.set(info.kind, constructor);
  }
  // Keep the inferred type, but snapshot the value before the next adapter.
  return { constructor, value: scalarArgumentValue(value, info) };
}

// Extra arguments (variadic, or without argtypes) that are SimpleCData
// instances, with their own C type. Only a suffix after a named prefix
// receives the C default argument promotions, in the native marshaller.
// kind -> { code: the CType passed to the native call, bytes: for the narrow
// integers, reader of the integer from the instance's bytes when the type's
// reader does not return a number (see typedExtraValue) }. Copied into each
// type's info (typedCode, typedBytes) on first use (typedExtraCode).
const typedExtraKinds = new Map();

/**
 * Build the kind table of the typed extra arguments (once, at load).
 *
 * @param {Object} CType - Native CType enum
 * @param {number} wcharSize - sizeof(wchar_t)
 */
export function initTypedExtras(CType, wcharSize) {
  const narrow = (code, bytes) => ({ code, bytes });
  const byte = (buffer) => buffer[0];
  typedExtraKinds.set(
    CType.INT8,
    narrow(CType.INT8, (buffer) => buffer.readInt8(0)),
  );
  typedExtraKinds.set(CType.UINT8, narrow(CType.UINT8, byte));
  typedExtraKinds.set(CType.BOOL, narrow(CType.BOOL, byte));
  typedExtraKinds.set(CType.CHAR, narrow(CType.CHAR, byte));
  typedExtraKinds.set(
    CType.INT16,
    narrow(CType.INT16, (buffer) => buffer.readInt16LE(0)),
  );
  typedExtraKinds.set(
    CType.UINT16,
    narrow(CType.UINT16, (buffer) => buffer.readUInt16LE(0)),
  );
  typedExtraKinds.set(CType.WCHAR, narrow(CType.WCHAR, wcharSize === 2 ? (buffer) => buffer.readUInt16LE(0) : (buffer) => buffer.readInt32LE(0)));
  for (const kind of [CType.INT32, CType.UINT32, CType.INT64, CType.UINT64, CType.LONG, CType.ULONG, CType.SIZE_T, CType.SSIZE_T, CType.FLOAT, CType.DOUBLE]) {
    typedExtraKinds.set(kind, { code: kind, bytes: undefined });
  }
}

/**
 * The native CType with which an extra argument with this scalar info is
 * passed, or 0 when it has none (pointer types: the native call infers them
 * from the value). Its value is {@link typedExtraValue}.
 */
export function typedExtraCode(info) {
  let code = info.typedCode;
  if (code === undefined) {
    const typed = info.pointer || !scalarArgumentKinds.has(info.kind) ? undefined : typedExtraKinds.get(info.kind);
    // Only once the table exists (initTypedExtras, at load).
    if (typedExtraKinds.size === 0) return 0;
    code = info.typedCode = typed?.code ?? 0;
    info.typedBytes = typed?.bytes;
  }
  return code;
}

/**
 * The C value of an extra argument whose {@link typedExtraCode} is not 0, as
 * a JS primitive: the type's reader value (byte-swapped types have their own
 * reader), or for a reader that does not return a number (c_char and c_wchar
 * read a string, c_bool and VARIANT_BOOL a boolean) the integer in its bytes.
 */
export function typedExtraValue(value, info) {
  const buffer = scalarBuffer(value);
  if (mirrorsActive) refresh(buffer);
  else ensureScalarFastBox(value, info);
  return typedExtraFromBuffer(buffer, info);
}

export function typedExtraFromBuffer(buffer, info) {
  const result = info.swapped ? info.type._readerBE(buffer, 0) : info.type._reader(buffer, 0);
  const bytes = info.typedBytes;
  return bytes === undefined || typeof result === "number" ? result : bytes(buffer);
}

export function isScalarSubclass(type) {
  return typeof type === "function" && type._isSimpleCData === true && !simpleTypes.has(type);
}

export function scalarView(type, buffer, swapped = false) {
  const useSwapped = !!(swapped && type._readerBE && type._writerBE);
  const info = scalarTypeInfo(type, useSwapped);
  const value = fastScalarViewFactory(type, buffer, info, !simpleTypes.has(type));
  const base = mirrorsActive ? mirrorBase(buffer) : undefined;
  if (base !== undefined) {
    Object.setPrototypeOf(value, mirroredPrototype(type));
    value[kMirrorBase] = base;
  }
  if (useSwapped) {
    Object.defineProperty(value, "value", {
      get() {
        if (base !== undefined) refresh(buffer);
        return type._readerBE(buffer, 0);
      },
      set(v) {
        type._writerBE(buffer, 0, v);
        if (base !== undefined) flush(buffer);
      },
    });
  }
  return value;
}

export function scalarReader(type, reader, swapped = false) {
  return isScalarSubclass(type) ? (buffer, offset) => scalarView(type, buffer.subarray(offset, offset + type._size), swapped) : reader;
}

/**
 * Python: a slice of c_char / c_wchar memory is bytes / str, also for an
 * element type that subclasses them (its items are instances).
 */
export function joinChars(items) {
  let text = "";
  for (const item of items) text += item !== null && typeof item === "object" ? item.value : item;
  return text;
}

export function scalarOutparam() {
  return isScalarSubclass(this.constructor) ? this : this.value;
}

/**
 * Python: a float is not an integer ("'float' object cannot be interpreted as
 * an integer"); in JS, numbers that are not integral (or not finite).
 *
 * @throws {TypeError}
 */
export function notIntegral() {
  throw new TypeError("'float' object cannot be interpreted as an integer");
}

/**
 * Python truth value (`PyObject_IsTrue`) of a value converted to c_bool.
 * A SimpleCData instance is true when any byte of its C storage is non-zero
 * (CPython Simple_bool), a pointer when it is not NULL, a sized value (array,
 * Buffer, JS array) when it is not empty; NaN is true, as Python's float.
 */
export function booleanValue(value) {
  if (typeof value !== "object" || value === null) return value === value ? !!value : true;
  const rawBuf = value._isSimpleCDataInstance === true ? scalarBuffer(value) : undefined;
  if (Buffer.isBuffer(rawBuf)) {
    const buf = rawBuf;
    // A mirror (no external buffers) copies C memory: read its current bytes.
    if (mirrorsActive) refresh(buf);
    for (let i = 0; i < buf.length; i++) {
      if (buf[i] !== 0) return true;
    }
    return false;
  }
  if (value._pointerType !== undefined) return !value.isNull;
  const arrayType = value._arrayType;
  if (arrayType !== undefined) return arrayType.length !== 0;
  if (ArrayBuffer.isView(value)) return value.byteLength !== 0;
  if (Array.isArray(value)) return value.length !== 0;
  return true;
}

/**
 * CPython class identity of a ctypes type. An own `_cEquivalent` names the
 * class this one is on the current platform (Windows: `c_long is c_int`); a
 * subclass does not inherit it, since in CPython a subclass is its own class.
 */
export function canonicalCData(type) {
  return type !== null && typeof type === "function" && Object.hasOwn(type, "_cEquivalent") ? (type._cEquivalent ?? type) : type;
}

/**
 * Python `issubclass(actual, expected)` for ctypes types, with platform
 * aliases resolved: `actual` or one of its base classes is `expected`, or the
 * same CPython class. A byte-swapped type is a distinct class.
 */
export function isCDataSubtype(actual, expected) {
  if (actual === expected) return true;
  if (typeof actual !== "function" || typeof expected !== "function") return false;
  const target = canonicalCData(expected);
  for (let type = actual; typeof type === "function" && type !== Function.prototype; type = Object.getPrototypeOf(type)) {
    if (type === expected || type === target || canonicalCData(type) === target) return true;
  }
  return sameDerivedType(actual, expected);
}

/**
 * Python `actual is expected` for ctypes types, with platform aliases
 * resolved also inside pointer and array types: where `c_long is c_int`,
 * `POINTER(POINTER(c_long))` is `POINTER(POINTER(c_int))` and
 * `c_ulong * 4` is `c_uint * 4`. Subclasses are distinct classes.
 */
export function sameCDataType(actual, expected) {
  if (actual === expected) return true;
  if (typeof actual !== "function" || typeof expected !== "function") return false;
  return canonicalCData(actual) === canonicalCData(expected) || sameDerivedType(actual, expected);
}

/**
 * Python: an array type defined by subclassing `ctypes.Array` (`_arrayClass`)
 * is a class of its own, never the `ARRAY(T, n)` of the same shape; with
 * `subclasses` (Python isinstance) its subclasses match it too.
 */
export function arrayClassMatches(actual, expected, subclasses) {
  const a = actual._arrayClass;
  const e = expected._arrayClass;
  return a === e || (subclasses === true && a !== undefined && e !== undefined && Object.prototype.isPrototypeOf.call(e, a));
}

// POINTER(T) and array types are created per element type, so platform
// aliases give distinct objects for the same CPython class.
function sameDerivedType(actual, expected) {
  if (Object.hasOwn(actual, "_pointerTo")) return Object.hasOwn(expected, "_pointerTo") && sameCDataType(actual._pointerTo, expected._pointerTo);
  if (actual._isArrayType === true) {
    return expected._isArrayType === true && arrayClassMatches(actual, expected, false) && actual.length === expected.length && actual._swapped_ === expected._swapped_ && sameCDataType(actual.elementType, expected.elementType);
  }
  return false;
}

const swapBuffers = new Map();

/**
 * Value of the opposite byte order for a byte-swapped scalar type (`T._swapped_`):
 * `value` written in native order and read back swapped, or the reverse
 * (the swap is its own inverse). CPython converts results and callback values
 * of `__ctype_be__` types with the swapped getfunc/setfunc.
 */
export function swapScalarValue(type, value) {
  const native = type._leOrigin;
  if (native === undefined || type._size <= 1) return value;
  let buffer = swapBuffers.get(type._size);
  if (buffer === undefined) {
    buffer = Buffer.alloc(type._size);
    swapBuffers.set(type._size, buffer);
  }
  native._writer(buffer, 0, value);
  return type._reader(buffer, 0);
}
