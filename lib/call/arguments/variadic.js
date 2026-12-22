import { retainArgument, nonEmptyView, coerceObject, CTYPES_MAX_ARGCOUNT } from "./values.js";
import { mirrorsActive, mirrorAddress, refresh } from "../../memory/mirror.js";
import { scalarInstanceInfo, scalarArgumentSnapshot, typedExtraCode, typedExtraValue, typedExtraFromBuffer, isScalarSubclass } from "../../cdata/scalars/scalar-protocol.js";
import { isFunctionPointer, structClass, aggregateLayoutOf } from "../../protocol/brands.js";
import { resolveParameter } from "../../protocol/parameters.js";
import { _buildNativeStructType as buildNativeAggregate } from "../native-aggregate.js";
import { ArgumentError } from "../../protocol/errors.js";
import { structBytes } from "./aggregate.js";
import { POINTER_SIZE } from "../../native/abi-constants.js";

/**
 * Conversion of an argument beyond `argtypes` (variadic, or without
 * argtypes): a numeric SimpleCData instance keeps its type and snapshots its
 * value before the next conversion (`printf("%f", c_double(2.0))`); a
 * structure or union instance is passed by value, as CPython does (its bytes,
 * see {@link structBytes}, with its native layout in `variadicStructType`).
 * Arrays, pointers and byref() stay addresses.
 */
export function coerceVariadic(a, owners, index = 0) {
  if (a === null || (typeof a !== "object" && typeof a !== "function")) return a;
  // A plain memory view (Buffer, typed array, char array) is its own memory:
  // the probes below (scalar instance, function pointer, adapter, aggregate)
  // all miss for it, so only the result of objectMemory remains.
  if (ArrayBuffer.isView(a) && !("_buffer" in a) && !("_as_parameter_" in a)) {
    retainArgument(owners, a);
    const address = mirrorsActive ? mirrorAddress(a) : undefined;
    return address !== undefined ? address : nonEmptyView(a, owners);
  }
  const info = scalarInstanceInfo(a);
  if (info !== undefined) {
    retainArgument(owners, a);
    return scalarArgumentSnapshot(a, info);
  }
  const functionPointer = isFunctionPointer(a);
  const mark = owners === undefined ? -1 : owners.length;
  a = resolveParameter(a, owners);
  // A function pointer's code address is a pointer, not a Python int, also
  // when an `_as_parameter_` chain reaches it: resolveParameter retains every
  // object of the chain, the last one being the object that gave the address.
  if (typeof a === "bigint" || typeof a === "number") {
    if (functionPointer || (owners !== undefined && owners.length > mark && isFunctionPointer(owners[owners.length - 1]))) return pointerExtra(a);
    return a;
  }
  retainArgument(owners, a);
  if (a !== null && typeof a === "object") {
    if (a._isSimpleCDataInstance === true) return scalarArgumentSnapshot(a);
    if (!ArrayBuffer.isView(a)) {
      const def = structInstanceDef(a);
      if (def !== undefined) return structExtra(a, def, owners, index);
    }
  }
  const memory = coerceObject(a, owners);
  return memory !== null && typeof memory === "object" && ArrayBuffer.isView(memory) ? nonEmptyView(memory, owners) : memory;
}

// The native layout of the structure the last coerceVariadic call passed by
// value: convertArguments takes it right after that call, before any other
// conversion can run user code.
let variadicStructType;

// An address passed as a void* extra argument (the native call reads
// `constructor._type` and `value`, as for a SimpleCData instance).
let PointerExtra;
function pointerExtra(address) {
  if (PointerExtra === undefined) {
    PointerExtra = function PointerArgument() {};
    Object.defineProperties(PointerExtra, { _isSimpleCData: { value: true }, _type: { value: nativeBinding.CType.POINTER } });
  }
  return { constructor: PointerExtra, value: address };
}

// The layout of a Structure/Union (or struct()/union()) instance, not of an
// array or a pointer.
function structInstanceDef(a) {
  if (a._arrayType !== undefined || a._pointerType !== undefined) return undefined;
  const def = aggregateLayoutOf(a);
  return def !== null && typeof def === "object" && Array.isArray(def.fields) ? def : undefined;
}

function structExtra(a, def, owners, index) {
  let type;
  try {
    type = buildNativeAggregate(def, nativeBinding);
  } catch (error) {
    throw new ArgumentError(`argument ${index + 1}: ${error?.name ?? "Error"}: ${error?.message ?? String(error)}`, { cause: error });
  }
  const bytes = a._buffer;
  retainArgument(owners, bytes);
  const value = structBytes(bytes, def, owners, POINTER_SIZE);
  variadicStructType = type;
  return value;
}

/**
 * Convert all call arguments: declared ones with their converter, the rest
 * (variadic or without argtypes) with the Python default conversion.
 *
 * An extra argument that is a non-pointer SimpleCData instance is passed as
 * its C value (a JS primitive) and its C type goes to the native function
 * (`_setTypedExtras`, 5 bits per extra position, at most
 * {@link kMaxTypedExtras} positions): the native call uses that type instead
 * of inferring one from the value, without reading the instance. The type is
 * set after every conversion, which can run user code, right before the
 * caller makes the native call.
 *
 * A structure or union instance among the extra arguments is passed by value:
 * its bytes, with the native layout of each such position going to the native
 * function too (an array by extra position, registered once per function and
 * set of layouts, see {@link setStructExtras}).
 */
export function convertArguments(args, converters, owners, ffiFunc) {
  const n = args.length;
  const declared = converters.length;
  // The arity first, as the native call (and CPython) report it before any
  // argument conversion error.
  if (n < declared) throw new TypeError(`this function takes at least ${declared} argument${declared === 1 ? "" : "s"} (${n} given)`);
  if (n > CTYPES_MAX_ARGCOUNT) throw new ArgumentError(`too many arguments (${n}), maximum is ${CTYPES_MAX_ARGCOUNT}`);
  const out = new Array(n);
  let typed = 0;
  let structs;
  for (let i = 0; i < n; i++) {
    if (i < declared) {
      out[i] = converters[i](args[i], owners);
      continue;
    }
    const a = args[i];
    if (a === null || (typeof a !== "object" && typeof a !== "function")) {
      // CPython: an untyped str is a wchar_t string, which cannot hold a NUL.
      if (typeof a === "string" && a.includes("\0")) throw new ArgumentError(`argument ${i + 1}: ValueError: embedded null character`);
      out[i] = a;
      continue;
    }
    const extra = i - declared;
    // SimpleCData instances are never memory views (Buffers, typed arrays, CData arrays).
    if (typeof a === "object" && !ArrayBuffer.isView(a)) {
      // A Structure / Union instance, by value as coerceVariadic passes it:
      // none of its other probes (scalar instance, function pointer,
      // `_as_parameter_`) applies to it.
      if (a[structClass] !== undefined) {
        const def = structInstanceDef(a);
        if (def !== undefined) {
          retainArgument(owners, a);
          out[i] = structExtra(a, def, owners, i);
          (structs ??= [])[extra] = variadicStructType;
          variadicStructType = undefined;
          continue;
        }
      }
      if (ffiFunc !== undefined && extra < kMaxTypedExtras) {
        const info = scalarInstanceInfo(a);
        const code = info === undefined ? 0 : typedExtraCode(info);
        if (code !== 0) {
          out[i] = typedExtraValue(a, info);
          typed += code * kTypedExtraScale[extra];
          continue;
        }
      }
    }
    out[i] = coerceVariadic(a, owners, i);
    if (variadicStructType !== undefined) {
      (structs ??= [])[extra] = variadicStructType;
      variadicStructType = undefined;
    }
  }
  if (ffiFunc !== undefined) {
    if (structs !== undefined) setStructExtras(ffiFunc, structs, typed, n);
    else if (typed !== 0) ffiFunc._setTypedExtras(typed, n);
  }
  return out;
}

// The structure layouts by extra position that a native function received,
// each set registered once (`_registerStructExtras`, which returns its index):
// a later call with the same layouts passes only that index, with its typed
// code. Beyond the native limit of sets, the layouts go with each call.
const kStructExtraSets = Symbol("structExtraSets");
const kMaxStructExtraSets = 8;

function sameLayouts(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function setStructExtras(ffiFunc, structs, typed, n) {
  let sets = ffiFunc[kStructExtraSets];
  if (sets === undefined) {
    sets = [];
    Object.defineProperty(ffiFunc, kStructExtraSets, { value: sets });
  }
  for (let i = 0; i < sets.length; i++) {
    if (sameLayouts(sets[i], structs)) {
      ffiFunc._setTypedExtras(typed, n, i);
      return;
    }
  }
  if (sets.length < kMaxStructExtraSets) {
    const index = ffiFunc._registerStructExtras(structs);
    if (index === sets.length) {
      sets.push(structs);
      ffiFunc._setTypedExtras(typed, n, index);
      return;
    }
  }
  ffiFunc._setStructExtras(structs, n);
  if (typed !== 0) ffiFunc._setTypedExtras(typed, n);
}

// Positions of the typed extra arguments: 5 bits each, within a Number's 53 bits.
export const kMaxTypedExtras = 10;
const kTypedExtraScale = Array.from({ length: kMaxTypedExtras }, (_, i) => 2 ** (5 * i));

// The native entry's converter (FFIFunction::ConvertEntryExtras): it receives
// the extra arguments of a call and writes the C values of the instances of
// built-in SimpleCData types into `entryScratch`, 8 bytes per extra position
// (a double for floats, integer bits otherwise). Reading the backing buffer can run user code. Returns
// their typed code (see convertArguments), or -1 when an extra argument needs
// the JS wrapper.
const entryScratch = new ArrayBuffer(8 * kMaxTypedExtras);
const entryBytes = new Uint8Array(entryScratch);
const entryDoubles = new Float64Array(entryScratch);
const entryWords = new Uint32Array(entryScratch);
const entryInt64 = new BigInt64Array(entryScratch);
const entryUint64 = new BigUint64Array(entryScratch);
let entryInt64Codes;
let entryUint64Codes;
// The native module (registerEntryExtras): native layouts of structure extras.
let nativeBinding;

const entryInfos = new Array(kMaxTypedExtras);
const entryIndices = new Uint8Array(kMaxTypedExtras);
const allInt32Codes = [0];
let entryInt32;

function convertEntryExtras() {
  const n = arguments.length;
  if (n > kMaxTypedExtras) return -1;
  let typed = allInt32Codes[n],
    count = 0;
  // Reject the whole shape before reading any observable value: the wrapper
  // must not repeat a getter if a later argument needs an adapter.
  for (let i = 0; i < n; i++) {
    const a = arguments[i];
    if (typeof a === "number" && (a | 0) === a) {
      entryWords[2 * i] = a;
      continue;
    }
    const info = scalarInstanceInfo(a);
    if (info === undefined) return -1;
    if ((info.entrySlot ??= entrySlotOf(info)) === 0) return -1;
    entryInfos[count] = info;
    entryIndices[count++] = i;
    typed += (info.typedCode - entryInt32) * kTypedExtraScale[i];
  }
  if (typeof this === "number" && typed !== this) return -1;
  for (let j = 0; j < count; j++) {
    const i = entryIndices[j];
    const info = entryInfos[j];
    const slot = info.entrySlot;
    const buf = arguments[i]._buffer;
    if (mirrorsActive) refresh(buf);
    if (slot === 4 && buf.length >= 8) {
      const base = i << 3;
      entryBytes[base] = buf[0];
      entryBytes[base + 1] = buf[1];
      entryBytes[base + 2] = buf[2];
      entryBytes[base + 3] = buf[3];
      entryBytes[base + 4] = buf[4];
      entryBytes[base + 5] = buf[5];
      entryBytes[base + 6] = buf[6];
      entryBytes[base + 7] = buf[7];
      continue;
    }
    const read = info.entryRead;
    const value = read !== undefined ? read(buf, 0) : typedExtraFromBuffer(buf, info);
    if (slot === 5) entryWords[2 * i] = value;
    else if (slot === 1 || slot === 4) entryDoubles[i] = value;
    else if (slot === 2) entryInt64[i] = typeof value === "bigint" ? value : BigInt(value);
    else entryUint64[i] = typeof value === "bigint" ? value : BigInt(value);
  }
  return typed;
}

function entrySlotOf(info) {
  const code = typedExtraCode(info);
  if (code === 0 || isScalarSubclass(info.type)) return 0;
  if (info.typedBytes === undefined) info.entryRead = info.swapped ? info.type._readerBE : info.type._reader;
  if (!info.swapped && info.type._size === 8 && (code === nativeBinding.CType.DOUBLE || entryInt64Codes.has(code) || entryUint64Codes.has(code))) {
    return 4;
  }
  return entryInt64Codes.has(code) ? 2 : entryUint64Codes.has(code) ? 3 : code === nativeBinding.CType.FLOAT || code === nativeBinding.CType.DOUBLE ? 1 : 5;
}

/** Register the native entry's converter of typed extra arguments (once, at load). */
export function registerEntryExtras(native) {
  const C = native.CType;
  nativeBinding = native;
  entryInt32 = C.INT32;
  for (let i = 0; i < kMaxTypedExtras; i++) allInt32Codes[i + 1] = allInt32Codes[i] + entryInt32 * kTypedExtraScale[i];
  entryInt64Codes = new Set([C.INT64, C.SSIZE_T]);
  entryUint64Codes = new Set([C.UINT64, C.SIZE_T]);
  native.setEntryExtrasConverter(convertEntryExtras, entryScratch);
}
