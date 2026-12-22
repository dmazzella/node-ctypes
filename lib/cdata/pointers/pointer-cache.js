/**
 * @file pointer-cache.js
 * @module cdata/pointers/pointer-cache
 * @description Python 3.14 `POINTER(cls)` slot caching, incomplete named pointer registry,
 * and `SetPointerType()` validation.
 */
import { parameterTypeName } from "../../protocol/type-names.js";
import { AttributeError } from "../../protocol/errors.js";

// A ctypes type: a class (SimpleCData, Structure/Union, POINTER, array,
// CFUNCTYPE) or a struct()/union() definition, array or pointer type object;
// never an instance. An incomplete POINTER('Name') type is one (`_pointerTo`
// is null).
export function isCTypesType(type) {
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
export function storageInfoError(type) {
  return new TypeError(`<class '${type.name || "function"}'> must have storage info`);
}

// POINTER(T) takes a ctypes type or a lazy thunk; Python raises AttributeError
// (no `__name__`) for other values, an instance included.
export function checkPointeeType(type) {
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

export function definePointerTypeSlot(type, value) {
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

export function storedPointerType(type) {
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
