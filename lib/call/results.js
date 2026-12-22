/** Result representation and checks captured from a declared restype. */
import { AggregateBytes } from "../cdata/aggregates/aggregate-bytes.js";
import { kFromBytes } from "../cdata/aggregates/Structure.js";
import { structResultReaders, ctypesStructCodecs } from "../protocol/brands.js";
import { isScalarSubclass, scalarView, swapScalarValue } from "../cdata/scalars/scalar-protocol.js";
import { winerrorToErrno } from "../platform/win-errors.js";
import { parameterTypeName } from "../protocol/type-names.js";
import { requireDescriptor } from "./native-types.js";

const callFn = Function.prototype.call;

function copyResultBytes(result) {
  const bytes = new AggregateBytes(result.byteLength);
  bytes.set(result, 0);
  return bytes;
}

/**
 * Python restype conversion done in JS: `POINTER(T)` returns a pointer object
 * (`null` for NULL), a CFUNCTYPE type returns a callable. Undefined when the
 * native result is already final.
 *
 * @param {*} restype - Declared return type
 * @param {Object} native - Native descriptor classes
 * @returns {Function|undefined} Converter `(result, owned = false)`; async
 * completion owns its struct buffer, while a sync call may reuse it.
 */
export function resultConverter(restype, native) {
  // Byte-swapped scalar (`__ctype_be__` on a little-endian host): the C value
  // read with the swapped getfunc, as CPython.
  if (typeof restype === "function" && restype._swapped_ === true && restype._size > 1 && !isScalarSubclass(restype)) return (r) => swapScalarValue(restype, r);
  if (isScalarSubclass(restype)) return (bytes) => scalarView(restype, bytes);
  if (restype?._isVariantBool === true) return (result) => result !== 0;
  if (restype !== null && (typeof restype === "object" || typeof restype === "function") && restype._pointerTo !== undefined) {
    return (r) => (r === null || r === 0n ? null : restype.fromAddress(r));
  }
  if (typeof restype === "function" && restype._isFuncPtr === true) {
    return (r) => (r === null || r === 0n ? null : restype(r));
  }
  if (typeof restype === "function" && typeof restype._buildStruct === "function") {
    // Materialize the C value without running subclass initializers.
    const materialize = restype[kFromBytes].bind(restype);
    const convert = (bytes, owned = false) => materialize(owned ? bytes : copyResultBytes(bytes));
    if (restype._check_retval_ === undefined) {
      Object.defineProperty(convert, "cacheAsyncHandler", { value: true });
    }
    const def = restype._structDef;
    const codec = def === undefined ? undefined : ctypesStructCodecs.get(def);
    if (codec !== undefined) {
      Object.defineProperty(convert, "structCodec", { value: { ...codec, materialize } });
    }
    return convert;
  }
  if (restype !== null && typeof restype === "object" && restype._isStructType === true) {
    // toObject may retain array views or union getters over its input.
    const makeReader = structResultReaders.get(restype);
    const convert =
      makeReader !== undefined
        ? makeReader(copyResultBytes)
        : (result, owned = false) => {
            const bytes = owned ? result : copyResultBytes(result);
            return restype.toObject(bytes);
          };
    Object.defineProperty(convert, "cacheAsyncHandler", { value: true });
    const codec = ctypesStructCodecs.get(restype);
    if (codec !== undefined) Object.defineProperty(convert, "structCodec", { value: codec });
    return convert;
  }
  if (plainCallableRestype(restype)) {
    // Plain JS callable restype (Python ctypes: called with the c_int return
    // value). Python calls a class to construct it; a JS class needs `new`.
    let convert;
    if (isClassConstructor(restype)) convert = (r) => new restype(r);
    // A bound class or a Proxy of one shows native source text: it is
    // constructed after its [[Call]] refuses to run without `new` (a class
    // throws before running any code; V8 words built-in classes differently).
    else if (!isNativeConstructor(restype)) convert = (r) => restype(r);
    else {
      let construct = false;
      convert = (r) => {
        if (construct) return new restype(r);
        try {
          return restype(r);
        } catch (error) {
          if (!(error instanceof TypeError) || !/without 'new'|requires 'new'/.test(error.message)) throw error;
          construct = true;
          return new restype(r);
        }
      };
    }
    convert.requiresCallScope = true;
    return convert;
  }
  if (restype !== null && typeof restype === "object" && restype._isArrayType !== true) requireDescriptor(restype, native);
  return undefined;
}

const functionToString = Function.prototype.toString;

// A JS callable restype that is not a ctypes type.
function plainCallableRestype(restype) {
  return typeof restype === "function" && restype._isSimpleCData !== true && restype._isArrayType !== true && restype._pointerTo === undefined && restype._isFuncPtr !== true && typeof restype._buildStruct !== "function";
}

function isClassConstructor(fn) {
  try {
    return /^class\b/.test(functionToString.call(fn));
  } catch {
    return false;
  }
}

// A constructor whose source is not visible (bound function, Proxy).
function isNativeConstructor(fn) {
  try {
    if (!/\[native code\]\s*\}$/.test(functionToString.call(fn))) return false;
    Reflect.construct(String, [], fn);
    return true;
  } catch {
    return false;
  }
}

export function scalarResult(restype) {
  return isScalarSubclass(restype);
}

// Text of a failed HRESULT (set by the library module, which can bind
// FormatMessageW); undefined when the system has none.
let describeHResult = () => undefined;

/**
 * Install the function that reads the system text of an HRESULT.
 *
 * @param {(code: number) => string | undefined} describe
 * @private
 */
export function setHResultDescriber(describe) {
  describeHResult = describe;
}

// CPython PyErr_SetFromWindowsErr: an OSError with the winerror, its errno and
// the FormatMessage text without the trailing dots and blanks ("Windows Error
// 0x%x" when there is none).
export function windowsError(code) {
  const text = describeHResult(code);
  const strerror = text === undefined || text === "" ? `Windows Error 0x${(code >>> 0).toString(16)}` : text;
  const error = new Error(`[WinError ${code}] ${strerror}`);
  error.errno = winerrorToErrno(code);
  error.strerror = strerror;
  error.filename = null;
  error.winerror = code;
  return error;
}

// CPython HRESULT._check_retval_: PyErr_SetFromWindowsErr(hr), with the signed winerror.
function hresultError(code) {
  const error = windowsError(code);
  error.hresult = code;
  return error;
}

export function resultCheck(restype, name, loader = "FFI") {
  const check = restype?._check_retval_;
  // A restype's own _check_retval_ replaces the HRESULT one (CPython reads
  // the attribute, inherited or not).
  const hresult = restype?._isHResult === true && check === undefined;
  if (!hresult && check === undefined) return undefined;
  const callCheck = typeof check === "function" ? callFn.bind(check) : null;
  const validate = (result) => {
    if (check !== undefined && callCheck === null) throw new TypeError("_check_retval_ must be callable");
    if (hresult) {
      // A subclass result stays an instance, which HRESULT._check_retval_ cannot parse as an int.
      if (result?._isSimpleCDataInstance === true) throw new TypeError(`'${parameterTypeName(result)}' object cannot be interpreted as an integer`);
      const number = typeof result === "bigint" ? Number(result) : result;
      if (typeof number === "number" && number < 0) {
        const error = hresultError(number);
        // Not part of the Python error: the binding that failed.
        error.function = `${loader} '${name}'`;
        throw error;
      }
      return result;
    }
    return callCheck(restype, result);
  };
  if (check !== undefined) validate.requiresCallScope = true;
  return validate;
}

/**
 * True when `restype` is a struct or union returned by value: the native
 * function must then return its bytes (FFIFunction option `struct_buffer`),
 * which {@link resultConverter} turns into the result.
 *
 * @param {*} restype - Declared return type
 * @returns {boolean}
 */
export function structResult(restype) {
  return (typeof restype === "function" && typeof restype._buildStruct === "function") || (restype !== null && typeof restype === "object" && restype._isStructType === true);
}

/**
 * Python FUNCFLAG_HRESULT (OleDLL functions): whatever the restype, a result
 * that converts to a negative C long raises OSError [WinError N]. No restype
 * (c_void / null) is not checked; HRESULT itself uses its own `_check_retval_`
 * (see {@link resultCheck}). As CPython (PyLong_AsLong of the converted
 * result), a non-integer result is a TypeError and one outside the C long
 * range a RangeError (OverflowError). The result is then the C long, as the
 * Python int CPython returns (a c_bool result is 0 or 1).
 *
 * @param {boolean} [floating] - The restype converts to a Python float (c_float, c_double)
 * @param {boolean} [bytes] - A string result is Python bytes (c_char, c_char_p)
 * @returns {Function|undefined} `(result) => result`, throwing on failure
 */
export function hresultFlagCheck(restype, name, loader, longBits, floating = false, bytes = false) {
  const base = resultCheck(restype, name, loader);
  if (restype === null || restype === undefined || restype?._isHResult === true || (typeof restype === "function" && restype._isSimpleCData === true && restype._size === 0)) return base;
  // CPython: the library's HRESULT check is the fallback checker of a restype
  // without its own _check_retval_; one of its own replaces it.
  if (restype._check_retval_ !== undefined) return base;
  // A JS callable that is not a ctypes type has no StgInfo in CPython: its
  // result is returned without the HRESULT conversion.
  if (plainCallableRestype(restype)) return base;
  const min = -(2n ** BigInt(longBits - 1));
  const max = 2n ** BigInt(longBits - 1) - 1n;
  // CPython: "'<type>' object cannot be interpreted as an integer", with the
  // Python type of the converted result.
  const notInteger = (value) => {
    // An array restype is read as a JS array of its elements; a NULL pointer
    // or function pointer as null, where CPython has a NULL instance.
    let type;
    if (typeof value === "string") type = bytes ? "bytes" : "str";
    else if (Array.isArray(value) && restype._isArrayType === true) type = restype.name;
    else if (value === null && restype._pointerTo !== undefined) type = restype.name;
    else if (value === null && restype._isFuncPtr === true) type = "CFunctionType";
    else type = parameterTypeName(value);
    return new TypeError(`'${type}' object cannot be interpreted as an integer`);
  };
  const flag = (result) => {
    let value = result;
    // A SimpleCData subclass result stays an instance, which has no __index__.
    if (value !== null && typeof value === "object" && value._isSimpleCDataInstance === true) throw notInteger(value);
    if (typeof value === "boolean") value = value ? 1 : 0;
    // A float restype (c_float, c_double) converts to a Python float, even integral.
    if (floating || (typeof value === "number" && !Number.isInteger(value))) throw new TypeError("'float' object cannot be interpreted as an integer");
    if (typeof value !== "number" && typeof value !== "bigint") throw notInteger(value);
    const big = BigInt(value);
    if (big < min || big > max) throw new RangeError("Python int too large to convert to C long");
    if (big < 0n) {
      const error = hresultError(Number(big));
      error.function = `${loader} '${name}'`;
      throw error;
    }
    return value;
  };
  return base === undefined ? flag : (result) => flag(base(result));
}

export function composeResult(represent, check) {
  if (check === undefined) return represent;
  const convert = (value, owned) => check(represent === undefined ? value : represent(value, owned));
  if (represent?.requiresCallScope || check.requiresCallScope) convert.requiresCallScope = true;
  return convert;
}
