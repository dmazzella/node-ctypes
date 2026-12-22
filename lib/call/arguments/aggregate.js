import { retainArgument, coerceObject, objectMemory, resolveArgument, needsArgumentOwners, charArrayKind } from "./values.js";
import { snapshotArgumentBytes } from "../../memory/ownership.js";
import { mirrorsActive, isMirror, refresh } from "../../memory/mirror.js";
import { ArgumentError } from "../../protocol/errors.js";
import { parameterTypeName, referenceTypeName } from "../../protocol/type-names.js";
import { structClass, structLayout, structArgumentFactories, ctypesStructCodecs, byrefOwners, kDefaultFromParam } from "../../protocol/brands.js";
import { sameCDataType, isCDataSubtype as compatibleType } from "../../cdata/scalars/scalar-protocol.js";

// By-value arguments need the view, not the native address of its mirror.
function coerceStructValue(a, owners) {
  if (a !== null && typeof a === "object") {
    retainArgument(owners, a);
    const b = a._buffer ?? a;
    if (ArrayBuffer.isView(b)) {
      retainArgument(owners, b);
      return b;
    }
  }
  return coerceObject(a, owners);
}

export const isStructType = (t) => t !== null && (typeof t === "function" || typeof t === "object") && (typeof t._buildStruct === "function" || t._isStructType === true);

/**
 * The bytes of a structure or union passed by value, as CPython's
 * StructUnionType_paramfunc: above sizeof(void*) a copy taken now, before
 * later conversions (from_param, `_as_parameter_` getters) can change the
 * instance; smaller ones are copied by the addon when it marshals them.
 */
export function structBytes(bytes, def, owners, pointerSize) {
  const size = def.size;
  if (!ArrayBuffer.isView(bytes) || bytes.byteLength < size) return bytes; // Validated by the addon.
  if (size > pointerSize) {
    const copy = snapshotArgumentBytes(bytes, def);
    retainArgument(owners, copy);
    return copy;
  }
  if (mirrorsActive && isMirror(bytes)) {
    // Another alias can write native memory during a later from_param.
    // Read it when the addon marshals the argument, not during JS conversion.
    return {
      get _buffer() {
        refresh(bytes, 0, size);
        return bytes;
      },
    };
  }
  return bytes;
}

/**
 * Converter for a struct/union passed by value. A plain object (fields by
 * name, a node-ctypes extension) uses the type's field writers. Simple
 * functional structs omit the transient Proxy; other types still construct
 * an instance so custom constructors and complex layouts keep their behavior.
 * An array is rejected, as a Python tuple.
 */
export function structArgument(T, index, native) {
  const pointerSize = native.POINTER_SIZE;
  const declaredClass = typeof T === "function" ? T : undefined;
  const typeName = T.name || (T.isUnion ? "union" : "structure");
  // CPython: "expected Point instance instead of bytes" for any value that
  // is not an instance of the type (raw memory, arrays, other C data, numbers).
  const reject = (value) => {
    throw new ArgumentError(`argument ${index + 1}: TypeError: expected ${typeName} instance instead of ${parameterTypeName(value)}`);
  };
  const ownDef = () => T._structDef ?? T;
  const isInstance = (value) => (declaredClass !== undefined ? value instanceof declaredClass || value[structClass] === declaredClass : value[structLayout] === ownDef());
  // An error of a field writer building a plain object: ArgumentError "argument N: <name>: <message>".
  const wrapBuildError = (error) => (error instanceof ArgumentError ? error : new ArgumentError(`argument ${index + 1}: ${error?.name ?? "Error"}: ${error?.message ?? String(error)}`, { cause: error }));
  const building = (fn) => (values, owners) => {
    try {
      return fn(values, owners);
    } catch (error) {
      throw wrapBuildError(error);
    }
  };
  const factory = typeof T === "function" ? undefined : structArgumentFactories.get(T);
  const instance = typeof T === "function" ? (values) => new T(values) : (values) => T.create(values);
  const memory = mirrorsActive ? coerceStructValue : coerceObject;
  const coerce = (value, owners) => structBytes(memory(value, owners), T._structDef ?? T, owners, pointerSize);
  const build = building(factory === undefined ? (values, owners) => coerce(instance(values), owners) : (values, owners) => factory(values, coerce, owners));
  const convert = (a, owners, adapted = false) => {
    // An instance of the declared class, the common case: passed as it is
    // (resolveParameter accepts it before any `_as_parameter_`), so only its
    // memory is read, without the generic probes below.
    if (!adapted && declaredClass !== undefined && a !== null && typeof a === "object" && a[structClass] === declaredClass && a._buffer !== undefined) {
      retainArgument(owners, a);
      return structBytes(memory === coerceObject ? objectMemory(a, owners) : memory(a, owners), T._structDef ?? T, owners, pointerSize);
    }
    // A plain object of field values, the common case, skips the generic
    // parameter probes: only `_as_parameter_` and `_buffer` change its meaning.
    // Their presence is tested without reading them, so an adapter getter runs
    // once, in resolveArgument, with its errors normalized there.
    if (a !== null && typeof a === "object" && Object.getPrototypeOf(a) === Object.prototype && !("_as_parameter_" in a) && !("_buffer" in a)) {
      retainArgument(owners, a);
      return build(a, owners);
    }
    a = resolveArgument(a, owners, index, adapted ? undefined : declaredClass);
    retainArgument(owners, a);
    if (Array.isArray(a)) {
      // Python rejects a tuple too.
      throw new ArgumentError(`argument ${index + 1}: TypeError: expected ${T.name || "structure"} instance instead of list`);
    }
    // A from_param result is marshalled as it is (the addon validates it). A
    // struct()/union() definition (no CPython counterpart) keeps taking raw
    // bytes, as the Node extension it is, and an instance of one is accepted
    // by a class parameter (its bytes are copied). Raw memory, other C data
    // and functions are rejected for a class, as CPython does.
    if (!adapted && declaredClass !== undefined) {
      if (a === null || typeof a !== "object") reject(a);
      const foreignStruct = a._structDef !== undefined && !Buffer.isBuffer(a) && (a[structClass] !== undefined || a[structLayout] === undefined);
      if (!isInstance(a) && (ArrayBuffer.isView(a) || a instanceof ArrayBuffer || a._arrayType !== undefined || a._pointerType !== undefined || a._isSimpleCDataInstance === true || foreignStruct || byrefOwners.has(a))) {
        reject(a);
      }
    }
    if (a !== null && typeof a === "object" && a._buffer === undefined && a._as_parameter_ === undefined && !ArrayBuffer.isView(a) && !(a instanceof ArrayBuffer)) {
      return build(a, owners);
    }
    return coerce(a, owners);
  };
  // A plain object of field values becomes a fresh Buffer passed directly to
  // the call, so nothing else needs to stay reachable.
  convert.needsOwners = (a) => needsArgumentOwners(a) && !(Object.getPrototypeOf(a) === Object.prototype && !("_buffer" in a) && !("_as_parameter_" in a));
  if (factory?.resolvePlain !== undefined) {
    Object.defineProperty(convert, "resolvePlain", {
      value: (a) => {
        let out;
        try {
          out = factory.resolvePlain(a, coerce);
        } catch (error) {
          throw wrapBuildError(error);
        }
        if (typeof out !== "function") return out;
        return (owners) => {
          retainArgument(owners, a);
          try {
            return out(owners);
          } catch (error) {
            throw wrapBuildError(error);
          }
        };
      },
    });
  }
  if (factory?.makeSyncResolver !== undefined) {
    Object.defineProperty(convert, "makeSyncPlainResolver", {
      value: () => {
        const resolve = factory.makeSyncResolver(coerce);
        return (a) => {
          let out;
          try {
            out = resolve(a);
          } catch (error) {
            throw wrapBuildError(error);
          }
          if (typeof out !== "function") return out;
          return (owners) => {
            retainArgument(owners, a);
            try {
              return out(owners);
            } catch (error) {
              throw wrapBuildError(error);
            }
          };
        };
      },
    });
  }
  // A user from_param has already accepted the argument; marshal its result.
  if (declaredClass !== undefined) {
    Object.defineProperty(convert, "marshalAdapted", { value: (a, owners) => convert(a, owners, true) });
    if (T.from_param?.[kDefaultFromParam] === true) {
      const def = T._structDef;
      const codec = def === undefined ? undefined : ctypesStructCodecs.get(def);
      if (codec !== undefined) {
        Object.defineProperty(convert, "structCodec", { value: { ...codec, declaredClass: T, pointerSize } });
      }
    }
  } else {
    const codec = ctypesStructCodecs.get(T);
    if (codec !== undefined) {
      Object.defineProperty(convert, "structCodec", { value: { ...codec, pointerSize } });
      Object.defineProperty(convert, "slowStructOverride", {
        value: (currentCreate, val, owners) => {
          retainArgument(owners, val);
          const raw = currentCreate !== codec.origCreate ? currentCreate.call(T, val) : codec.createBuffer(val);
          return coerce(raw, owners);
        },
      });
    }
  }
  return convert;
}

/**
 * Converter for an array parameter (`argtypes = [c_int * 4]`): the array is
 * passed by address, as in C and Python. As Python (CDataType_from_param),
 * an instance of the same array type (element type and length), a
 * create_string_buffer / create_unicode_buffer of the same element type and
 * length, or byref() of an instance of the element type; Buffers and typed
 * arrays are also accepted as memory.
 *
 * @param {Function} T - Array type
 * @param {number} index - Parameter position (for the error message)
 * @param {Object} native - Native module (for WCHAR_SIZE)
 * @returns {Function} Converter
 */
export function arrayArgument(T, index, native) {
  const element = T.elementType;
  const charKind = T._swapped_ ? undefined : T._charKind;
  const charSize = charKind === "wchar" ? native.WCHAR_SIZE : 1;
  return (a, owners) => {
    a = resolveArgument(a, owners, index);
    retainArgument(owners, a);
    if (a !== null && typeof a === "object") {
      const arrayType = a._arrayType;
      if (arrayType !== undefined) {
        // An `Array` subclass instance is also an instance of its bases (Python isinstance).
        if (arrayType === T || sameCDataType(arrayType, T) || (T._arrayClass !== undefined && compatibleType(arrayType, T))) return coerceObject(a, owners);
      } else if (byrefOwners.has(a)) {
        const reference = byrefOwners.get(a);
        // byref(Buffer) has no type: raw memory, as a Buffer.
        if (reference.type === undefined ? charArrayKind(reference.owner) === undefined : compatibleType(reference.type, element)) return coerceObject(a, owners);
      } else if (charArrayKind(a) !== undefined) {
        if (a._charKind === charKind && a.byteLength === T.length * charSize && T._arrayClass === undefined) return coerceObject(a, owners);
      } else if (ArrayBuffer.isView(a) || a instanceof ArrayBuffer) {
        return coerceObject(a, owners);
      } else if (a._as_parameter_ !== undefined) {
        const parameter = a._as_parameter_;
        retainArgument(owners, parameter);
        return parameter;
      }
    }
    throw new ArgumentError(`argument ${index + 1}: TypeError: expected ${T.name} instance instead of ${referenceTypeName(a)}`);
  };
}
