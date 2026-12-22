import { isFromParamAdapter } from "../native-types.js";
import { ArgumentError } from "../../protocol/errors.js";
import { parameterTypeName, referenceTypeName } from "../../protocol/type-names.js";
import { isScalarSubclass, scalarArgumentKind, scalarArgumentValue, charPointerType, isCDataSubtype as compatibleType } from "../../cdata/scalars/scalar-protocol.js";
import { resolveArgument, retainArgument, objectMemory, nonEmptyView, utf8Terminated, coerceObject, charArrayKind } from "./values.js";
import { encodeWide } from "../../memory/buffer.js";
import { mirrorsActive, mirrorAddress } from "../../memory/mirror.js";
import { pointerValue } from "../../memory/ownership.js";
import { callbackInstances, functionPrototypeOf, callbackPointer, isFunctionPointer, kExactPointerTarget, byrefOwners, structLayout } from "../../protocol/brands.js";

const maxFunctionPointerAdapterDepth = 1000;

// The from_param result marshaller of a pointer-like parameter (POINTER(T),
// array, c_void_p, function pointer), built only for a user from_param; undefined for others.
export function adaptedPointerConverter(t, index, native) {
  if (t._isArrayType === true || t._isFuncPtr === true) return adaptedPointerArgument(index, native, false);
  const base = t._pointerTo;
  if (base !== undefined) return adaptedPointerArgument(index, native, base?._charKind === "char");
  if ((typeof t === "function" ? t._type : t) === native.CType.POINTER) return adaptedPointerArgument(index, native, false);
  // Not a ctypes type: a pointer-sized parameter (see _toNativeArgtypes).
  if (isFromParamAdapter(t, native)) return adaptedPointerArgument(index, native, false);
  return undefined;
}

/**
 * c_void_p argument (CPython c_void_p.from_param): an integer address, null,
 * a pointer-valued instance (c_void_p, c_char_p, c_wchar_p), memory (pointer,
 * array, byref(), Buffer or typed array, function pointer), or a string,
 * passed as a NUL-terminated wchar_t string as CPython does. Other ctypes
 * instances (c_int, a structure) are values, not addresses: ArgumentError.
 */
export function voidPointerArgument(index, native, T) {
  const fail = (value) => {
    throw new ArgumentError(`argument ${index + 1}: TypeError: '${parameterTypeName(value)}' object cannot be interpreted as ctypes.c_void_p`);
  };
  // CPython c_void_p_from_param: a c_void_p instance only if it is an instance of the declared (sub)class.
  const subclass = isScalarSubclass(T) ? T : undefined;
  const convert = (value, owners) => {
    if (typeof value === "bigint" || value === null || value === undefined) return value;
    value = resolveArgument(value, owners, index);
    if (typeof value === "number" && !Number.isInteger(value)) fail(value);
    if (typeof value === "string") {
      const buffer = Buffer.concat([encodeWide(value, native.WCHAR_SIZE), Buffer.alloc(native.WCHAR_SIZE)]);
      retainArgument(owners, buffer);
      return buffer;
    }
    if (value !== null && typeof value === "object") {
      if (value._isSimpleCDataInstance === true) {
        if (value.constructor._isPointerValued !== true) fail(value);
        if (subclass !== undefined && value.constructor._type === native.CType.POINTER && !(value instanceof subclass)) fail(value);
        retainArgument(owners, value);
        return pointerValue(value);
      }
      if (value._structDef !== undefined && value._arrayType === undefined && value._pointerType === undefined) fail(value);
    }
    const memory = objectMemory(value, owners);
    if (memory !== null && typeof memory === "object" && ArrayBuffer.isView(memory)) return nonEmptyView(memory, owners);
    // Not memory nor an address (a dict, a list, a JS function).
    if (memory !== null && (typeof memory === "object" || typeof memory === "function") && !ArrayBuffer.isView(memory) && !(memory instanceof ArrayBuffer)) fail(value);
    return memory;
  };
  if (!mirrorsActive) Object.defineProperty(convert, "passesPlainView", { value: true });
  return convert;
}

/**
 * Marshalling of a user `from_param` result for a pointer, array or c_void_p
 * parameter, as CPython's ConvParam: the result is not checked against the
 * declared type. An integer is an address, null NULL, a string a wchar_t
 * string (a char one for a POINTER(c_char) parameter, as its own converter),
 * a pointer-valued instance its value, an integer instance its value, memory
 * (pointer, array, byref(), Buffer, structure, function pointer) its address.
 * Anything else: "Don't know how to convert parameter N".
 */
function adaptedPointerArgument(index, native, narrow) {
  const C = native.CType;
  const fail = () => {
    throw new ArgumentError(`argument ${index + 1}: TypeError: Don't know how to convert parameter ${index + 1}`);
  };
  const integral = (value) => typeof value === "bigint" || (typeof value === "number" && Number.isInteger(value));
  // An integer address must fit the pointer, signed or unsigned (CPython: OverflowError).
  const bits = BigInt(8 * native.POINTER_SIZE);
  const min = -(2n ** (bits - 1n));
  const max = 2n ** bits - 1n;
  const address = (value) => {
    const big = BigInt(value);
    if (big < min || big > max) throw new ArgumentError(`argument ${index + 1}: OverflowError: int too long to convert`);
    return value;
  };
  return (value, owners) => {
    value = resolveArgument(value, owners, index);
    if (value === null || value === undefined) return null;
    switch (typeof value) {
      case "bigint":
        return address(value);
      case "boolean":
        return value ? 1 : 0;
      case "number":
        if (!Number.isInteger(value)) fail();
        return address(value);
      case "string": {
        if (narrow) return utf8Terminated(value, owners);
        const buffer = Buffer.concat([encodeWide(value, native.WCHAR_SIZE), Buffer.alloc(native.WCHAR_SIZE)]);
        retainArgument(owners, buffer);
        return buffer;
      }
    }
    if (value._isSimpleCDataInstance === true) {
      retainArgument(owners, value);
      if (value.constructor._isPointerValued === true) return pointerValue(value);
      // CPython passes the C value of a simple instance; only integers are addresses here.
      const kind = scalarArgumentKind(value) ?? value.constructor._type;
      if (kind === C.FLOAT || kind === C.DOUBLE || kind === C.LONGDOUBLE || kind === C.CHAR || kind === C.WCHAR) fail();
      const scalar = scalarArgumentValue(value);
      if (typeof scalar === "boolean") return scalar ? 1 : 0;
      if (!integral(scalar)) fail();
      return scalar;
    }
    const memory = objectMemory(value, owners);
    if (memory === null || integral(memory) || ArrayBuffer.isView(memory) || memory instanceof ArrayBuffer) return memory;
    fail();
  };
}

/**
 * Converter for a CFUNCTYPE / WINFUNCTYPE parameter (CPython
 * CDataType_from_param): an instance of that prototype, or an object whose
 * `_as_parameter_` is one; a callback() wrapper (a Node extension, a C
 * function pointer too). Anything else, NULL and integer addresses included,
 * is not a function pointer: "expected CFunctionType instance instead of X".
 */
export function functionPointerArgument(T, index) {
  const fail = (value) => {
    throw new ArgumentError(`argument ${index + 1}: TypeError: expected CFunctionType instance instead of ${parameterTypeName(value)}`);
  };
  const convert = (value, owners) => {
    // An instance of this prototype over a JS callback, the common argument:
    // its constant pointer, found with a single lookup.
    const instance = callbackInstances.get(value);
    if (instance !== undefined && instance.prototype === T) {
      retainArgument(owners, value);
      return instance.pointer;
    }
    let current = value;
    for (let depth = 0; ; depth++) {
      if (current === null || (typeof current !== "object" && typeof current !== "function")) fail(current);
      const prototype = functionPrototypeOf(current);
      if (prototype === T || (prototype === undefined && current[callbackPointer] !== undefined)) return coerceObject(current, owners);
      if (prototype !== undefined || isFunctionPointer(current)) fail(current);
      if (depth === maxFunctionPointerAdapterDepth) throw new ArgumentError(`argument ${index + 1}: maximum recursion depth exceeded while adapting a function pointer`);
      const parameter = current._as_parameter_;
      if (parameter === undefined) fail(current);
      retainArgument(owners, current);
      current = parameter;
    }
  };
  Object.defineProperty(convert, "fastFuncPtrProto", { value: T });
  return convert;
}

/**
 * Converter for a parameter of an incomplete POINTER('Name') type: the
 * pointee is resolved at call time, so a later set_type() applies. Until
 * then only NULL is accepted (CPython crashes on anything else).
 */
function incompletePointerArgument(T, index, native) {
  let complete;
  const convert = (value, owners) => {
    if (complete === undefined) {
      if (T._pointerTo === null) {
        if (value === null || value === undefined) return null;
        throw new ArgumentError(`argument ${index + 1}: TypeError: expected ${T.name} instance instead of ${referenceTypeName(value)}`);
      }
      complete = pointerArgument(T, index, native);
    }
    return complete(value, owners);
  };
  // The completed type may be POINTER(c_wchar), whose converter needs owners.
  Object.defineProperty(convert, "requiresOwners", { value: true });
  return convert;
}

export function pointerArgument(T, index, native) {
  if (T._pointerTo === null) return incompletePointerArgument(T, index, native);
  const base = T._pointerTo;
  // CPython: POINTER(c_char) / POINTER(c_wchar) arguments are converted by
  // c_char_p / c_wchar_p.from_param, with their messages.
  const stringPointer = charPointerType(base)?.type;
  // CPython: "expected LP_c_int instance instead of c_double".
  const fail = (value) => {
    if (stringPointer !== undefined) throw new ArgumentError(`argument ${index + 1}: TypeError: '${parameterTypeName(value)}' object cannot be interpreted as ctypes.${stringPointer.name}`);
    throw new ArgumentError(`argument ${index + 1}: TypeError: expected ${T.name} instance instead of ${referenceTypeName(value)}`);
  };
  const convert = (value, owners) => {
    if (value !== null && typeof value === "object") {
      const raw = value[kExactPointerTarget];
      if (raw !== undefined && raw._ptrType === T) {
        retainArgument(owners, value);
        if (raw._slot !== null) raw._sync();
        const b = raw._buf;
        if (b === null) return raw._addr;
        if (b !== undefined) {
          retainArgument(owners, b);
          return mirrorsActive ? (mirrorAddress(b) ?? b) : b;
        }
      } else if (ArrayBuffer.isView(value)) {
        const ref = byrefOwners.get(value);
        if (ref !== undefined && ref.type === base && charArrayKind(ref.owner) === undefined) {
          retainArgument(owners, value);
          return mirrorsActive ? (mirrorAddress(value) ?? value) : value;
        }
      }
    }
    const argument = value;
    value = resolveArgument(value, owners, index);
    const direct = value === argument;
    // CPython's implicit byref, array decay and NULL conversions apply only to
    // the original argument (c_char_p / c_wchar_p.from_param also take a None `_as_parameter_`).
    if (!direct && value === null && stringPointer === undefined) fail(value);
    if (value === null || value === undefined) return value;
    // CPython: an integer address is not a pointer instance (cast() it first),
    // nor is a function pointer (named, not its address).
    if (typeof value === "number" || typeof value === "bigint") fail(!direct && isFunctionPointer(argument) ? argument : value);
    if (typeof value === "string" && base._charKind === "char") return utf8Terminated(value, owners);
    if (typeof value === "string" && base._charKind === "wchar") {
      const buffer = Buffer.concat([encodeWide(value, native.WCHAR_SIZE), Buffer.alloc(native.WCHAR_SIZE)]);
      retainArgument(owners, buffer);
      return buffer;
    }
    // A pointer first: the SimpleCData probes below do not apply to it.
    const pointerType = value._pointerType;
    if (pointerType !== undefined) {
      // CPython's implicit byref of an instance of the pointee type, here a
      // pointer (argtype POINTER(POINTER(T))): C receives the address of the
      // pointer's own slot, so a write re-points it (f(q) in Python).
      if (base._pointerTo !== undefined && value instanceof base) {
        if (!direct) fail(value);
        retainArgument(owners, value);
        const slot = value._pointerSlot;
        retainArgument(owners, slot);
        return mirrorsActive ? (mirrorAddress(slot) ?? slot) : slot;
      }
      if (!compatibleType(pointerType._pointerTo, base)) fail(value);
      return objectMemory(value, owners);
    }
    if (typeof base === "function" && (value instanceof base || (value._isSimpleCDataInstance === true && compatibleType(value.constructor, base)))) {
      // c_char_p.from_param takes no c_char instance (only byref() of one).
      if (!direct || stringPointer !== undefined) fail(value);
      return objectMemory(value, owners);
    }
    // POINTER(struct()/union() definition): an instance of that definition, by address.
    if (typeof base === "object" && value[structLayout] === base && value._arrayType === undefined) {
      if (!direct) fail(value);
      return objectMemory(value, owners);
    }
    const reference = value !== null && (typeof value === "object" || typeof value === "function") ? byrefOwners.get(value) : undefined;
    if (reference !== undefined) {
      // byref() of a create_string_buffer/create_unicode_buffer array: CPython
      // rejects it for every POINTER(T) parameter (only c_void_p takes it).
      if (charArrayKind(reference.owner) !== undefined) fail(value);
      if (reference.type !== undefined && !compatibleType(reference.type, base)) fail(value);
      return objectMemory(value, owners);
    }
    if (value?._arrayType !== undefined) {
      if (!direct) fail(value);
      if ((!compatibleType(value._arrayType, base) && !compatibleType(value._arrayType.elementType, base)) || value._arrayType._swapped_) fail(value);
      return coerceObject(value, owners);
    }
    if (value?._isSimpleCDataInstance === true || value?._structDef !== undefined) {
      if (typeof base === "function" && (value instanceof base || (value._isSimpleCDataInstance === true && compatibleType(value.constructor, base)))) return objectMemory(value, owners);
      const kind = value.constructor?._type;
      if ((base._charKind === "char" && kind === native.CType.STRING) || (base._charKind === "wchar" && kind === native.CType.WSTRING)) {
        return pointerValue(value);
      }
      fail(value);
    }
    const charKind = charArrayKind(value);
    if (charKind !== undefined) {
      // A c_char / c_wchar array decays only to a pointer to its own element type.
      if (!direct || !Object.hasOwn(base, "_charKind") || base._charKind !== charKind) fail(value);
      return objectMemory(value, owners);
    }
    if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer || Buffer.isBuffer(value?._buffer)) return objectMemory(value, owners);
    fail(value);
  };
  if (base._charKind === "wchar") Object.defineProperty(convert, "requiresOwners", { value: true });
  else if (!mirrorsActive) Object.defineProperty(convert, "fastPointerType", { value: T });
  return convert;
}
