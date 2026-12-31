import { ArgumentError } from "../../protocol/errors.js";
import { pythonNamedError, retainArgument, resolveArgument, objectMemory, needsArgumentOwners, kNeedsArgumentOwners } from "./values.js";
import { parameterTypeName } from "../../protocol/type-names.js";
import { isCDataSubtype as compatibleType, booleanValue, scalarArgumentValue, scalarBuffer, scalarInstanceInfo, scalarArgumentKind, scalarTypeInfo, isScalarSubclass, ensureScalarFastBox } from "../../cdata/scalars/scalar-protocol.js";
import { mirrorsActive } from "../../memory/mirror.js";
import { isFunctionPointer } from "../../protocol/brands.js";

// The largest BigInt magnitude a float or double argument accepts here: the
// native conversion raises RangeError from 2 ** 1024.
const maxFloatBigInt = 2n ** 1023n;

/**
 * Conversion of a scalar argument as the native call does it, before the next
 * argument is converted (CPython: from_param, then the C conversion, argument
 * by argument). Values the call accepts as they are pass unchanged: integral
 * numbers, booleans and BigInts for the integer kinds (any integral Number is
 * reduced to the type's bits), numbers, booleans and BigInts up to 2 ** 1023
 * for float and double, a character below 256 or an integer in range(256) for
 * c_char, one UTF-16 unit (not a surrogate) for c_wchar, anything for bool.
 * Other values go to the native conversion itself (`checkArgument`): its
 * rules and ArgumentError messages are those of the call, and it returns the
 * converted C value, so code running afterwards (a later adapter changing a
 * Buffer passed to c_char) cannot change it; memory passed by address stays
 * the original value.
 *
 * @returns {Function|undefined} `(value) => value`, undefined for other kinds
 */
export function scalarCheck(kind, index, native) {
  const C = native.CType;
  let plain;
  switch (kind) {
    case C.BOOL:
      // ToBoolean, which runs no JavaScript and cannot change later.
      return (value) => value;
    case C.FLOAT:
    case C.DOUBLE:
    case C.LONGDOUBLE:
      plain = (value) => typeof value === "number" || typeof value === "boolean" || (typeof value === "bigint" && value >= -maxFloatBigInt && value <= maxFloatBigInt);
      break;
    case C.INT8:
    case C.UINT8:
    case C.INT16:
    case C.UINT16:
    case C.INT32:
    case C.UINT32:
    case C.INT64:
    case C.UINT64:
    case C.LONG:
    case C.ULONG:
    case C.SIZE_T:
    case C.SSIZE_T:
      plain = (value) => (typeof value === "number" && Number.isInteger(value)) || typeof value === "boolean" || typeof value === "bigint";
      break;
    case C.CHAR:
      plain = (value) => (typeof value === "string" && value.length === 1 && value.charCodeAt(0) < 256) || (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 255) || typeof value === "boolean";
      break;
    case C.WCHAR:
      plain = (value) => {
        if (typeof value !== "string" || value.length !== 1) return false;
        const unit = value.charCodeAt(0);
        return unit < 0xd800 || unit > 0xdfff;
      };
      break;
    default:
      return undefined;
  }
  const convert = (value, source) => {
    // c_char takes a Python int: a BigInt as the Number of the same value.
    if (kind === C.CHAR && typeof value === "bigint") value = Number(value);
    // Python c_wchar takes a 1-character str only (the native conversion also takes a code point).
    if (kind === C.WCHAR && typeof value === "number") throw new ArgumentError(`argument ${index + 1}: TypeError: a unicode character expected, not instance of ${Number.isInteger(value) ? "int" : "float"}`);
    try {
      return native.checkArgument(index, kind, value);
    } catch (error) {
      throw pythonNamedError(error, source);
    }
  };
  // `source`: the argument as given (`value` may be the memory of a C data instance).
  return (value, source = value) => (plain(value) ? value : convert(value, source));
}

export function scalarArgument(T, kind, index, native) {
  const boolean = T._isBoolean === true;
  // As CPython (from_param, then the C conversion, argument by argument), a
  // value the call would reject fails here, before the converters of the later
  // arguments can run user code (adapters, getters).
  const checked = scalarCheck(kind, index, native) ?? ((value) => value);
  // CPython 3.14: C data of another type is rejected by the declared type's
  // from_param (its message: "'c_short' object cannot be interpreted as an
  // integer", "must be real number, not c_int"); only on this error path.
  const reject = (value) => {
    try {
      T.from_param(value);
    } catch (error) {
      throw new ArgumentError(`argument ${index + 1}: ${error?.name ?? "Error"}: ${error?.message ?? String(error)}`, { cause: error });
    }
    throw new ArgumentError(`argument ${index + 1}: TypeError: incompatible types, ${parameterTypeName(value)} instance instead of ${T.name} instance`);
  };
  const stored = (value, info, owners, adapted) => {
    retainArgument(owners, value);
    if (!boolean && !compatibleType(info.type, T) && !(value instanceof T) && !(adapted && info.kind === kind)) {
      if (!adapted) reject(value);
      throw new ArgumentError(`argument ${index + 1}: TypeError: incompatible types, ${info.type.name} instance instead of ${T.name} instance`);
    }
    if (!boolean || info.type._isBoolean === true) ensureScalarFastBox(value, info);
    return boolean ? booleanValue(value) : scalarArgumentValue(value, info);
  };
  // Objects are converted out of line: the converter of a primitive (the
  // common case) stays small enough for TurboFan to inline it into the call.
  const make = (adapted) => {
    const objectArgument = (value, owners) => {
      const info = scalarInstanceInfo(value);
      if (info !== undefined) return stored(value, info, owners, adapted);
      // c_bool takes the truth value of the object itself, never its `_as_parameter_`.
      if (boolean && !adapted) {
        retainArgument(owners, value);
        return booleanValue(value);
      }
      // A function pointer is not a number: its `_as_parameter_` (the code
      // address) is not a Python one (CPython: "'CFunctionType' object cannot
      // be interpreted as an integer").
      if (!boolean && isFunctionPointer(value)) {
        retainArgument(owners, value);
        return checked(value);
      }
      return resolvedArgument(resolveArgument(value, owners, index), owners);
    };
    // The value of `_as_parameter_` (or the object itself).
    const resolvedArgument = (value, owners) => {
      if (value === null || typeof value !== "object") return checked(value);
      const info = scalarInstanceInfo(value);
      if (info !== undefined) return stored(value, info, owners, adapted);
      retainArgument(owners, value);
      if (boolean) return booleanValue(value);
      // A structure, union, array or pointer is not a number (CPython rejects
      // it); raw memory (Buffer, typed array) stays a Node extension.
      if (!adapted && (value._structDef !== undefined || value._pointerType !== undefined || value._arrayType !== undefined || value._charKind !== undefined)) reject(value);
      return checked(objectMemory(value, owners), value);
    };
    return (value, owners) => (value !== null && (typeof value === "object" || typeof value === "function") ? objectArgument(value, owners) : checked(value));
  };
  const convert = make(false);
  const expectedInfo = !boolean && T._swapped_ !== true ? scalarTypeInfo(T) : undefined;
  const exactReader = expectedInfo !== undefined ? T._reader : undefined;
  // Plain non-pointer built-in SimpleCData instances convert directly to a JS
  // primitive without retaining any native buffer across the call.
  convert.needsOwners = (a) => {
    if (!needsArgumentOwners(a)) return false;
    const info = scalarInstanceInfo(a);
    if (info === expectedInfo && info !== undefined) return false;
    return info === undefined || (!boolean && !compatibleType(info.type, T));
  };
  // needsOwners and the conversion without owners in one step: the C value,
  // or kNeedsArgumentOwners to resume conversion at this argument without
  // repeating earlier reads.
  Object.defineProperty(convert, "direct", {
    value: (a) => {
      if (a === null || (typeof a !== "object" && typeof a !== "function")) return checked(a);
      const info = scalarInstanceInfo(a);
      if (info !== undefined) {
        if (info === expectedInfo && !mirrorsActive) {
          ensureScalarFastBox(a, info);
          return exactReader.call(T, scalarBuffer(a), 0);
        }
        if (boolean) {
          if (info.type._isBoolean === true) ensureScalarFastBox(a, info);
          return booleanValue(a);
        }
        if (!compatibleType(info.type, T)) return kNeedsArgumentOwners;
        ensureScalarFastBox(a, info);
        return scalarArgumentValue(a, info);
      }
      return needsArgumentOwners(a) ? kNeedsArgumentOwners : convert(a);
    },
  });
  Object.defineProperty(convert, "marshalAdapted", { value: make(true) });
  // A valid primitive value (not an object or a function) is returned
  // unchanged; c_wchar rejects numbers, which its native conversion accepts.
  if (kind !== native.CType.WCHAR) Object.defineProperty(convert, "passesPrimitives", { value: true });
  // HRESULT extends c_int32: a parameter declared as HRESULT must reject a
  // base c_int32 ScalarFastBox (c_int32 is not a subtype of HRESULT).
  if (kind !== native.CType.WCHAR && T._swapped_ !== true && T._isHResult !== true && T._isVariantBool !== true && !isScalarSubclass(T)) {
    Object.defineProperty(convert, "acceptsCanonicalBox", { value: true });
  }
  const C = native.CType;
  if (T._swapped_ !== true && T._charKind === undefined && T._isHResult !== true && T._isVariantBool !== true && !isScalarSubclass(T)) {
    let numericMethod;
    switch (kind) {
      case C.BOOL:
        numericMethod = "Bool";
        break;
      case C.INT8:
        numericMethod = "Int8";
        break;
      case C.UINT8:
        numericMethod = "Uint8";
        break;
      case C.INT16:
        numericMethod = "Int16";
        break;
      case C.UINT16:
        numericMethod = "Uint16";
        break;
      case C.INT32:
        numericMethod = "Int32";
        break;
      case C.UINT32:
        numericMethod = "Uint32";
        break;
      case C.FLOAT:
        numericMethod = "Float32";
        break;
      case C.DOUBLE:
        numericMethod = "Float64";
        break;
      case C.INT64:
      case C.SSIZE_T:
        numericMethod = "Int64";
        break;
      case C.UINT64:
      case C.SIZE_T:
        numericMethod = "Uint64";
        break;
      case C.LONG:
        numericMethod = T._size === 4 ? "Int32" : "Int64";
        break;
      case C.ULONG:
        numericMethod = T._size === 4 ? "Uint32" : "Uint64";
        break;
    }
    if (numericMethod !== undefined) {
      Object.defineProperty(convert, "numericKind", { value: kind });
      Object.defineProperty(convert, "numericMethod", { value: numericMethod });
      Object.defineProperty(convert, "CType", { value: C });
    }
  }
  return convert;
}
