/**
 * @file detached.js
 * @module memory/detached
 * @description Rejects JavaScript memory that has no bytes of its own: a view
 * whose ArrayBuffer was detached (`transfer()`, a transfer list), a view out of
 * bounds of a shrunk resizable ArrayBuffer, or a detached ArrayBuffer. They
 * report byteLength 0 like a valid empty view, but their address (NULL or the
 * base of the ArrayBuffer) is not memory of the view.
 */

import { types } from "node:util";

export const kUnusableMemoryMessage = "memory of a detached or out-of-bounds ArrayBuffer cannot be used";

// Intrinsics taken at load time: both throw a TypeError for a detached or
// out-of-bounds view (ValidateTypedArray, the DataView byteLength getter).
const typedArrayAt = Object.getPrototypeOf(Uint8Array.prototype).at;
const dataViewByteLength = Object.getOwnPropertyDescriptor(DataView.prototype, "byteLength").get;

function isUnusableView(view) {
  try {
    if (types.isDataView(view)) dataViewByteLength.call(view);
    else typedArrayAt.call(view, 0);
    return false;
  } catch {
    return true;
  }
}

/**
 * Whether `memory` has no bytes of its own (see the module description). Only
 * empty memory is inspected further, so for a non-empty view this is a single
 * `byteLength` read.
 *
 * @param {*} memory - A view, an ArrayBuffer or any other value
 * @returns {boolean} True for a detached or out-of-bounds view or a detached ArrayBuffer
 */
export function isUnusableMemory(memory) {
  if (ArrayBuffer.isView(memory)) {
    try {
      if (memory.byteLength !== 0) return false;
    } catch {
      // The DataView getter throws by itself when detached or out of bounds.
      return true;
    }
    return isUnusableView(memory);
  }
  return memory instanceof ArrayBuffer && memory.detached === true;
}

/**
 * Throws a TypeError for memory without bytes of its own.
 *
 * @param {ArrayBufferView|ArrayBuffer} memory - A view or an ArrayBuffer
 * @returns {ArrayBufferView|ArrayBuffer} `memory`
 * @throws {TypeError} If `memory` is detached or out of bounds
 */
export function checkUsableMemory(memory) {
  if (isUnusableMemory(memory)) throw new TypeError(kUnusableMemoryMessage);
  return memory;
}
