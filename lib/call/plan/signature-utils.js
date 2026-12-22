/**
 * @file signature-utils.js
 * @module call/plan/signature-utils
 * @description Shared signature and `errcheck` validation helpers for `CDLL` and `CFUNCTYPE`.
 */
import { checkArgtypeCount } from "../arguments/values.js";

/**
 * True if `type` is a valid `argtypes` / `restype` descriptor: a ctypes type
 * (`from_param`), a structure/array/pointer definition, or a native `CType` enum value.
 */
export function isTypeDescriptor(type, native) {
  if (typeof type === "number") return Number.isInteger(type);
  if (type === null || (typeof type !== "object" && typeof type !== "function")) return false;
  return type.from_param !== undefined || type._isStructType === true || type._isArrayType === true || type._pointerTo !== undefined || type instanceof native.StructType || type instanceof native.ArrayType || "_native" in type;
}

/**
 * CPython `PyCFuncPtr_set_argtypes`: validates a sequence of types with `from_param`.
 */
export function argtypeList(value, native) {
  if (value === null || value === undefined) return [];
  if (typeof value[Symbol.iterator] !== "function") throw new TypeError("_argtypes_ must be a sequence of types");
  const types = [...value];
  checkArgtypeCount(types.length);
  for (let i = 0; i < types.length; i++) {
    if (!isTypeDescriptor(types[i], native)) throw new TypeError(`item ${i + 1} in _argtypes_ has no from_param method`);
  }
  return types;
}

/**
 * Validates and normalizes an `errcheck` attribute assignment (`callable` or `null`).
 */
export function normalizeErrcheck(callback) {
  const normalized = callback ?? null;
  if (normalized !== null && typeof normalized !== "function") {
    throw new TypeError("the errcheck attribute must be callable");
  }
  return normalized;
}
