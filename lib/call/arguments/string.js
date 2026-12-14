import { ArgumentError } from "../../protocol/errors.js";
import { parameterTypeName } from "../../protocol/type-names.js";
import { objectMemory, resolveArgument, retainArgument, unterminatedBytes, terminatedCopy, endsWithNul } from "./values.js";
import { pointerValue } from "../../memory/ownership.js";
import { isFunctionPointer, byrefOwners } from "../../protocol/brands.js";
import { isUnusableMemory } from "../../memory/detached.js";
import { mirrorsActive, isMirror } from "../../memory/mirror.js";

export function stringArgument(T, kind, index, native) {
  const wide = kind === native.CType.WSTRING;
  const charKind = wide ? "wchar" : "char";
  const typeName = wide ? "c_wchar_p" : "c_char_p";
  const fail = (value) => {
    throw new ArgumentError(`argument ${index + 1}: TypeError: '${parameterTypeName(value)}' object cannot be interpreted as ctypes.${typeName}`);
  };
  // The rarer kinds of argument are converted out of line: the converter
  // stays small enough for TurboFan to inline it into the call wrapper.
  // CPython takes byref() of a c_char / c_wchar instance only (a CArgObject).
  const referenceMemory = (value, reference, owners) => {
    const owner = reference.owner;
    if (owner?._isSimpleCDataInstance !== true || owner.constructor._charKind !== charKind) fail(value);
    return objectMemory(value, owners);
  };
  const instancePointer = (value) => {
    if (typeof T === "function" ? !(value instanceof T) : value.constructor._type !== kind) fail(value);
    return pointerValue(value);
  };
  // A char pointer, array or create_string_buffer() result of `valueKind` characters.
  const charMemory = (value, valueKind, owners) => {
    if (valueKind !== charKind) fail(value);
    return objectMemory(value, owners);
  };
  // Python bytes are not a wide string: a plain Buffer is rejected for
  // c_wchar_p; other views are raw memory (a Node extension).
  const wideMemory = (value, owners) => {
    if (Buffer.isBuffer(value) || !(ArrayBuffer.isView(value) || value instanceof ArrayBuffer)) fail(value);
    return objectMemory(value, owners);
  };
  const convert = (argument, owners) => {
    const value = resolveArgument(argument, owners, index);
    if (value === null || value === undefined || typeof value === "string") return value;
    // A function pointer is not a char pointer: CPython names it, not its address.
    if (typeof value !== "object" && value !== argument && isFunctionPointer(argument)) fail(argument);
    retainArgument(owners, value);
    const reference = byrefOwners.get(value);
    if (reference !== undefined) return referenceMemory(value, reference, owners);
    if (value._isSimpleCDataInstance === true) return instancePointer(value);
    const element = value._pointerType?._pointerTo ?? value._arrayType?.elementType;
    if (element !== undefined) return charMemory(value, element._charKind, owners);
    const bufCharKind = value._charKind;
    if (bufCharKind !== undefined) return charMemory(value, bufCharKind, owners);
    if (wide) return wideMemory(value, owners);
    // Python bytes are NUL-terminated and b"" is not NULL: a byte view
    // without a final NUL goes as a terminated copy.
    if (unterminatedBytes(value)) return terminatedCopy(value, owners);
    if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return objectMemory(value, owners);
    fail(value);
  };
  // A custom from_param result is already adapted and may be a c_void_p.
  // Python bytes returned by it are NUL-terminated: a plain byte view without
  // a final NUL (a wide one for c_wchar_p) goes as a terminated copy.
  const unit = wide ? native.WCHAR_SIZE : 1;
  Object.defineProperty(convert, "marshalAdapted", {
    value: (value, owners) => {
      value = resolveArgument(value, owners, index);
      if (value?._isSimpleCDataInstance === true) {
        retainArgument(owners, value);
        return value.constructor._isPointerValued === true ? pointerValue(value) : value.value;
      }
      if (
        value instanceof Uint8Array &&
        value._buffer === undefined &&
        value._charKind === undefined &&
        value._arrayType === undefined &&
        value._structDef === undefined &&
        (value.byteLength !== 0 || !isUnusableMemory(value)) &&
        !(mirrorsActive && isMirror(value)) &&
        !endsWithNul(value, unit)
      ) {
        retainArgument(owners, value);
        return terminatedCopy(value, owners, unit);
      }
      return objectMemory(value, owners);
    },
  });
  // c_char_p and c_wchar_p: strings, null and undefined are returned unchanged
  // (the native entry function converts them itself, see Library._createFunction).
  Object.defineProperty(convert, "passesStrings", { value: true });
  return convert;
}
