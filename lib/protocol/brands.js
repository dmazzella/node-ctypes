// Keep the owner on the view, without inserting a short-lived WeakMap key for
// every byref() call or transitioning TypedArrays into V8 dictionary mode.
const kByrefRecord = Symbol("byrefRecord");
const byrefCarriers = new WeakMap();

export const kScalarInfo = Symbol("scalarInfo");

export class ByrefBuffer extends Uint8Array {
  #record;
  constructor(ab, byteOffset, byteLength, record) {
    super(ab, byteOffset, byteLength);
    this.#record = record;
  }
  static isByref(value) {
    return #record in value;
  }
  static recordOf(value) {
    return #record in value ? value.#record : undefined;
  }
  static offsetOf(value) {
    return #record in value ? value.#record.offset : undefined;
  }
}
Object.setPrototypeOf(ByrefBuffer.prototype, Buffer.prototype);

export const byrefOwners = {
  get(value) {
    if (value === null || typeof value !== "object") return undefined;
    const fast = ByrefBuffer.recordOf(value);
    if (fast !== undefined) return fast;
    return ArrayBuffer.isView(value) ? value[kByrefRecord] : byrefCarriers.get(value);
  },
  has(value) {
    if (value === null || typeof value !== "object") return false;
    if (ByrefBuffer.isByref(value)) return true;
    return ArrayBuffer.isView(value) ? value[kByrefRecord] !== undefined : byrefCarriers.has(value);
  },
  set(view, record) {
    if (ArrayBuffer.isView(view)) Object.defineProperty(view, kByrefRecord, { value: record });
    else byrefCarriers.set(view, record);
  },
};
export const kExactPointerTarget = Symbol("exactPointerTarget");

// Brand of callback wrappers: their constant pointer (the `_as_parameter_`
// value), read without the generic parameter probes.
export const callbackPointer = Symbol("callbackPointer");

export class CallbackCarrier {
  #fastPtr;
  constructor(address) {
    this.#fastPtr = address;
  }
  static fastAddressOf(value) {
    return #fastPtr in value ? value.#fastPtr : undefined;
  }
  static clearFastAddress(value) {
    value.#fastPtr = undefined;
  }
}

// Native Library handle backing a CDLL / WinDLL wrapper.
export const kNativeLibrary = Symbol("nativeLibrary");

// Marks built-in default `from_param` methods on SimpleCData / Structure so
// `argumentConverters()` keeps the native fast path unless a subclass overrides it.
export const kDefaultFromParam = Symbol("defaultFromParam");

// CFUNCTYPE / WINFUNCTYPE prototype of a function instance (Python: its type).
// A callable over an address keeps it in its state slot (kFuncPtrState),
// other instances (callbacks, symbols with paramflags, COM methods) here.
export const kFuncPtrState = Symbol("funcPtrState");
export const functionPrototypes = new WeakMap();

// Instances of a CFUNCTYPE / WINFUNCTYPE prototype over a JS callback:
// { prototype, pointer }, their functionPrototypeOf() and constant
// [callbackPointer], read by the argument converter with one lookup (their
// many own properties make each property read a dictionary lookup).
export const callbackInstances = new WeakMap();

/**
 * The CFUNCTYPE / WINFUNCTYPE prototype that created a function instance, or
 * undefined (library functions, callback() wrappers, other values).
 */
export function functionPrototypeOf(value) {
  if (value === null || (typeof value !== "function" && typeof value !== "object")) return undefined;
  return value[kFuncPtrState]?.prototype ?? functionPrototypes.get(value);
}

/**
 * True for a function pointer object: a CFUNCTYPE / WINFUNCTYPE instance, a
 * library function or a callback() wrapper. Their `_as_parameter_` (the code
 * address) is an implementation detail, not a Python `_as_parameter_`.
 */
export function isFunctionPointer(value) {
  if (value === null || (typeof value !== "object" && typeof value !== "function")) return false;
  if (callbackPointer in value || functionPrototypeOf(value) !== undefined) return true;
  // `in`, not a read: a lazy library symbol resolves itself in the getter.
  return typeof value === "function" && "_as_parameter_" in value && "address" in value;
}

export const structArgumentFactories = new WeakMap();
export const structResultReaders = new WeakMap();
export const ctypesStructCodecs = new WeakMap();

// A field may shadow the public constructor property.
export const structClass = Symbol("constructor");
export const structLayout = Symbol("structLayout");
export const arrayBytes = Symbol("arrayBytes");

export function aggregateLayoutOf(value) {
  return value[structLayout] ?? value._structDef;
}

/**
 * The Structure / Union class of an instance: its own marker when the class
 * has fields, else its constructor if that is an aggregate class (an empty
 * Structure), not a field named `constructor`.
 */
export function aggregateClassOf(instance) {
  const cls = instance[structClass];
  if (cls !== undefined) return cls;
  const ctor = instance.constructor;
  return typeof ctor === "function" && typeof ctor._buildStruct === "function" ? ctor : undefined;
}
