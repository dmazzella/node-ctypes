/** Resolve _as_parameter_ while retaining objects across reentrant getters. */
import { byrefOwners, isFunctionPointer, callbackPointer, structClass } from "./brands.js";
import { parameterTypeName } from "./type-names.js";

export const activeArgumentOwners = new Set();

// GC roots of in-progress synchronous conversions, released in LIFO order.
export const activeOwnerStack = [];

/**
 * CPython CDataType_from_param for a type without its own conversions: an
 * instance of the type; byref() of an instance of its item type (`_type_`
 * of a pointer or array type); or an object whose `_as_parameter_` is one of
 * these (resolved with the same rules). Otherwise TypeError "expected X
 * instance instead of Y" ("pointer to Z" for byref() of a Z instance).
 *
 * @param {Function} type - Parameter type (its `name` is used in the message)
 * @param {*} value - Argument
 * @param {(value: *) => boolean} isInstance - Instance test of `type`
 * @param {(reference: {owner: *, type: *}) => boolean} [isItemReference] - byref() test
 * @returns {*} The accepted value
 */
export function cdataFromParam(type, value, isInstance, isItemReference) {
  if (isInstance(value)) return value;
  if (value !== null && (typeof value === "object" || typeof value === "function")) {
    const reference = byrefOwners.get(value);
    if (reference !== undefined) {
      if (isItemReference?.(reference) === true) return value;
      throw new TypeError(`expected ${type.name} instance instead of pointer to ${parameterTypeName(reference.owner)}`);
    }
    if (!isFunctionPointer(value)) {
      const parameter = value._as_parameter_;
      if (parameter !== undefined) return cdataFromParam(type, parameter, isInstance, isItemReference);
    }
  }
  throw new TypeError(`expected ${type.name} instance instead of ${parameterTypeName(value)}`);
}

export function resolveParameter(value, owners, expectedStruct) {
  if (value === null || (typeof value !== "object" && typeof value !== "function")) return value;
  const pointer = value[callbackPointer];
  if (pointer !== undefined) {
    if (owners !== undefined) owners.push(value);
    return pointer;
  }
  if (owners !== undefined) owners.push(value);
  if (ArrayBuffer.isView(value) && !("_as_parameter_" in value)) return value;
  const actual = expectedStruct === undefined ? undefined : value[structClass];
  if (actual !== undefined) {
    if (actual === expectedStruct || value instanceof expectedStruct) return value;
    // An unrelated aggregate is not interchangeable, but may be an adapter.
  } else if (value._isSimpleCDataInstance === true || value._pointerType !== undefined || value._arrayType !== undefined || value._structDef !== undefined || byrefOwners.has(value)) return value;
  const parameter = value._as_parameter_;
  if (parameter === undefined) {
    if (actual !== undefined) throw new TypeError(`expected ${expectedStruct.name} instance instead of ${actual.name}`);
    return value;
  }
  if (parameter === null || (typeof parameter !== "object" && typeof parameter !== "function")) return parameter;
  if (owners !== undefined) return resolveParameter(parameter, owners, expectedStruct);

  // Resolver-only memory operations also retain parents while nested getters can collect.
  const retained = [value];
  activeOwnerStack.push(retained);
  try {
    return resolveParameter(parameter, retained, expectedStruct);
  } finally {
    activeOwnerStack.pop();
  }
}
