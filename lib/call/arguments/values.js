import { ArgumentError } from "../../protocol/errors.js";
import { mirrorsActive, mirrorAddress, refresh, isMirror } from "../../memory/mirror.js";
import { resolveParameter } from "../../protocol/parameters.js";
import { parameterTypeName } from "../../protocol/type-names.js";
import { isUnusableMemory } from "../../memory/detached.js";

// Python ctypes CTYPES_MAX_ARGCOUNT: the most arguments a prototype declares
// or a call passes (ArgumentError beyond).
export const CTYPES_MAX_ARGCOUNT = 1024;

/** CPython converters_from_argtypes: at most CTYPES_MAX_ARGCOUNT argtypes. */
export function checkArgtypeCount(count) {
  if (count > CTYPES_MAX_ARGCOUNT) throw new ArgumentError(`_argtypes_ has too many arguments (${count}), maximum is ${CTYPES_MAX_ARGCOUNT}`);
}

export function retainArgument(owners, value) {
  if (owners !== undefined && value !== null && (typeof value === "object" || typeof value === "function")) owners.push(value);
}

export function needsArgumentOwners(value) {
  if (value === null || (typeof value !== "object" && typeof value !== "function")) return false;
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
    return "_buffer" in value || "_as_parameter_" in value || (mirrorsActive && mirrorAddress(value) !== undefined);
  }
  return true;
}

// Returned by a conversion step without owners (a converter's `direct`, the
// plain-structure steps of invocation.js) for an argument that needs the
// owners path.
export const kNeedsArgumentOwners = Symbol("needsArgumentOwners");

/**
 * Base conversion of an object argument:
 * - struct/union/array instance or Buffer view → its Buffer (by reference)
 * - pointer created from an address → the address
 * - object with `_as_parameter_` (callbacks, adapters) → that value
 * - copy of native memory (no external buffers, memory/mirror.js) → the
 *   original address
 * - anything else unchanged
 */
export function coerceObject(a, owners) {
  return objectMemory(resolveParameter(a, owners), owners);
}

export function objectMemory(a, owners) {
  if (a === null || typeof a !== "object") return a;
  retainArgument(owners, a);
  const b = a._buffer;
  if (b !== undefined) {
    retainArgument(owners, b);
    // Pointer created from a raw address (fromAddress): without a backing Buffer
    // pass its numeric address, otherwise C would receive NULL.
    if (b === null && a._pointerType !== undefined) return a.address;
    if (mirrorsActive) return mirrorAddress(b) ?? b;
    return b;
  }
  const parameter = a._as_parameter_;
  if (parameter !== undefined) {
    retainArgument(owners, parameter);
    return parameter;
  }
  if (mirrorsActive) return mirrorAddress(a) ?? a;
  return a;
}

export function readPointerBits(size, buffer) {
  return size === 8 ? buffer.readBigUInt64LE(0) : BigInt(buffer.readUInt32LE(0));
}

export function pointerValue(value, native) {
  const buffer = value._buffer;
  if (mirrorsActive) refresh(buffer);
  return readPointerBits(native.POINTER_SIZE, buffer);
}

// Python name of the value of a rejected argument, in the messages of the
// native conversion ("'str' object cannot be interpreted as an integer").
export function pythonNamedError(error, source) {
  if (!(error instanceof Error) || typeof error.message !== "string") return error;
  const name = parameterTypeName(source);
  const message = error.message
    .replace(/'[^']*' object cannot be interpreted as /, `'${name}' object cannot be interpreted as `)
    .replace(/, not instance of [^,]*$/, `, not instance of ${name}`)
    .replace(/, not (?!a string of length )(?!instance of )\S+( of length \d+)?$/, `, not ${name}$1`);
  if (message !== error.message) error.message = message;
  return error;
}

// The bytes of `view` followed by a NUL of `unit` bytes (a wide NUL starts on
// a character boundary), kept alive for the call.
export function terminatedCopy(view, owners, unit = 1) {
  const length = unit === 1 ? view.byteLength : Math.ceil(view.byteLength / unit) * unit;
  const copy = Buffer.allocUnsafe(length + unit);
  copy.set(view);
  copy.fill(0, view.byteLength);
  retainArgument(owners, copy);
  return copy;
}

// Whether a byte view already ends with a NUL character of `unit` bytes.
export function endsWithNul(view, unit) {
  const length = view.byteLength;
  if (length < unit || length % unit !== 0) return false;
  for (let i = length - unit; i < length; i++) if (view[i] !== 0) return false;
  return true;
}

// A c_char_p argument: a byte view (not a structure's memory) without a final
// NUL, b"" included, whose bytes JS can read (not detached or out of bounds,
// which the addon rejects, not a mirror).
export function unterminatedBytes(value) {
  return value instanceof Uint8Array && value._structDef === undefined && (value.byteLength === 0 ? !isUnusableMemory(value) : value[value.byteLength - 1] !== 0) && !(mirrorsActive && isMirror(value));
}

// A JS string for a char pointer, as c_char_p.from_param takes it: NUL-terminated UTF-8.
export function utf8Terminated(value, owners) {
  const length = Buffer.byteLength(value);
  const buffer = Buffer.allocUnsafe(length + 1);
  buffer.write(value);
  buffer[length] = 0;
  retainArgument(owners, buffer);
  return buffer;
}

// An empty view has no memory and would be passed as NULL: CPython passes a
// valid pointer for b"" (to its NUL terminator). A detached or out-of-bounds
// view is passed on for the addon to reject; an empty view inside memory
// (byref(a, sizeof(a))) keeps its address.
export function nonEmptyView(view, owners) {
  if (view.byteLength !== 0 || isUnusableMemory(view) || (mirrorsActive && isMirror(view))) return view;
  if (view.buffer.byteLength !== 0) return view;
  const memory = Buffer.alloc(1);
  retainArgument(owners, memory);
  return memory;
}

export function resolveArgument(value, owners, index, expectedStruct) {
  try {
    return resolveParameter(value, owners, expectedStruct);
  } catch (error) {
    throw new ArgumentError(`argument ${index + 1}: ${error?.name ?? "Error"}: ${error?.message ?? String(error)}`, { cause: error });
  }
}

// Element kind of a create_string_buffer / create_unicode_buffer array.
export const charArrayKind = (value) => (value !== null && typeof value === "object" && ArrayBuffer.isView(value) ? value._charKind : undefined);
