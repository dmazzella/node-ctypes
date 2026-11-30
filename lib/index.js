/**
 * node-ctypes - Python ctypes-like FFI for Node.js
 *
 * A simple FFI library that allows calling C functions from JavaScript,
 * similar to Python's ctypes module.
 *
 * @module node-ctypes
 * @see {@link https://github.com/dmazzella/node-ctypes|GitHub Repository}
 * @example
 * import { CDLL, c_int, c_char_p } from 'node-ctypes';
 *
 * const libc = new CDLL(null); // POSIX: the program and its libc (a TypeError on Windows, as in CPython)
 * const printf = libc.func('printf', c_int, [c_char_p]);
 * printf('Hello from Node.js!\\n');
 */

import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Import refactored modules
import { LRUCache, cacheWeakValue } from "./utils/cache.js";
import { _initConstants } from "./platform/constants.js";
import { _toNativeType, _toNativeTypes } from "./core/types.js";
import { createLazyLoader } from "./core/lazy-loader.js";
import { callback as createCallback, threadSafeCallback as createThreadSafeCallback } from "./core/callback.js";
import { createCFUNCTYPE, createWINFUNCTYPE } from "./core/funcptr.js";
import { createLibraryClasses } from "./core/Library.js";
import { initExecutor } from "./core/executor.js";
import {
  alloc as _alloc,
  cstring as _cstring,
  wstring as _wstring,
  create_string_buffer as _create_string_buffer,
  create_unicode_buffer as _create_unicode_buffer,
  string_at as _string_at,
  wstring_at as _wstring_at,
  memmove as _memmove,
  memset as _memset,
} from "./memory/buffer.js";
import { createMemoryOps, isFunctionPointer } from "./memory/operations.js";
import { enableMirrors, wrapNative } from "./memory/mirror.js";
import { addressOf as _addressOf, byref as _byref, cast as _cast, ptrToBuffer as _ptrToBuffer, POINTER as _POINTER, pointer as _pointer, pointerTypeFor, SetPointerType } from "./memory/pointer.js";
import { memoryviewAt } from "./memory/memoryview.js";
import { FormatError as _FormatError, WinError as _WinError, getSystemLastError, setSystemLastError, initSystemLastError, ArgumentError, AttributeError } from "./platform/errors.js";
import { bitfield as _bitfield, _isStruct, _isArrayType, _isBitField, ctypesTypeName } from "./structures/helpers/common.js";
import { initTypedExtras, registerSimpleType } from "./types/scalar-protocol.js";
import { registerEntryExtras } from "./core/conversions.js";
import { array as _array, createArrayBase, setArrayInterner } from "./structures/helpers/array.js";
import { union as _union } from "./structures/helpers/union.js";
import { struct as _struct } from "./structures/helpers/struct.js";
import { createStructureClass } from "./structures/Structure.js";
import { createUnionClass } from "./structures/Union.js";
import { createSimpleCDataClass } from "./types/SimpleCData.js";
import { createPrimitiveTypes } from "./types/primitives.js";
import { createWinTypes } from "./platform/win_types.js";

// Linux with musl (Alpine) uses separate binaries: ctypes-linux-<arch>-musl.node.
// /usr/bin/ldd runs ld-musl there; without it, the process report has no
// glibcVersionRuntime under musl.
const isMusl = () => {
  if (process.platform !== "linux") return false;
  try {
    return readFileSync("/usr/bin/ldd", "utf8").includes("musl");
  } catch {
    return !process.report?.getReport?.()?.header?.glibcVersionRuntime;
  }
};

/**
 * Locate the native module: the local build (`ctypes.node`) or the prebuilt
 * binary for this platform, first in this package (independent of
 * `process.cwd()`), then in the legacy locations (Electron resources and the
 * current directory) for bundled applications.
 *
 * @returns {string} Absolute path of the native module
 */
const findNativeModule = () => {
  // lib/.. — in Electron the .node files are unpacked next to app.asar.
  const asar = `${path.sep}app.asar${path.sep}`;
  const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..").replace(asar, `${path.sep}app.asar.unpacked${path.sep}`);
  const roots = [packageRoot];
  if (process.versions?.electron && process.resourcesPath) {
    roots.push(path.join(process.resourcesPath, "app.asar.unpacked", "node_modules", "node-ctypes"));
  }
  roots.push(path.join(process.cwd(), "node_modules", "node-ctypes"), process.cwd());

  let prebuilt;
  const searched = [];
  for (const root of new Set(roots)) {
    for (const config of ["Release", "Debug"]) {
      const local = path.join(root, "build", config, "ctypes.node");
      if (existsSync(local)) return local;
      prebuilt ??= `ctypes-${process.platform}-${process.arch}${isMusl() ? "-musl" : ""}.node`;
      const candidate = path.join(root, "build", config, prebuilt);
      if (existsSync(candidate)) return candidate;
      searched.push(local, candidate);
    }
  }
  throw new Error(`node-ctypes: native module not found. Searched:\n  ${searched.join("\n  ")}`);
};

const require = createRequire(import.meta.url);
const rawNative = require(findNativeModule());

// Without external Buffers (Electron) views of native memory become
// synchronized copies (memory/mirror.js). NODE_CTYPES_NO_EXTERNAL_BUFFERS=1
// forces the same mode on Node.js, to test it without Electron.
const externalBuffers = rawNative.externalBuffersAllowed !== false && process.env.NODE_CTYPES_NO_EXTERNAL_BUFFERS !== "1";
if (!externalBuffers) enableMirrors(rawNative);
const native = externalBuffers ? rawNative : wrapNative(rawNative);

// Initialize platform constants from native module
_initConstants(native);

// Re-export the native classes
const { Version, Library, FFIFunction, Callback, ThreadSafeCallback, StructType, ArrayType, CType, Executor } = native;
initTypedExtras(CType, native.WCHAR_SIZE);
registerEntryExtras(native);

// fn.callOn(executor, ...args) sets the Executor of the call in the native module.
initExecutor(native);

// Argument conversion errors in the native module are ctypes.ArgumentError.
native.setArgumentError(ArgumentError);

// Python ctypes parity: native callbacks (CDLL.callback / Library.callback) are
// also passed directly as arguments, through `_as_parameter_`.
for (const NativeCallback of [Callback, ThreadSafeCallback]) {
  Object.defineProperty(NativeCallback.prototype, "_as_parameter_", {
    get() {
      return this.pointer;
    },
    configurable: true,
  });
}

// ============================================================================
// Type Normalization Helpers
// Now imported from ./core/types.js - see that file for implementation details
// ============================================================================

/**
 * Loads a dynamic library
 * @param {string|null} libPath - Library path, or null for the current executable
 * @returns {Library} Library object
 */
function load(libPath) {
  return new Library(libPath);
}

// LRUCache is now imported from ./utils/cache.js
// See lib/utils/cache.js for implementation details

/**
 * Function wrapper with Python ctypes-like syntax (argtypes/restype)
 */
// Create Library classes (FunctionWrapper, CDLL, WinDLL, OleDLL)
const { FunctionWrapper, CDLL, WinDLL, OleDLL } = createLibraryClasses(Library, LRUCache, _toNativeType, _toNativeTypes, native);

// Function pointer type factories (Python ctypes CFUNCTYPE/WINFUNCTYPE)
const CFUNCTYPE = createCFUNCTYPE(native);
const WINFUNCTYPE = createWINFUNCTYPE(native);

// ============================================================================
// Callback Functions
// Now imported from ./core/callback.js - see that file for implementation details
// ============================================================================

/**
 * Creates a JS callback callable from C (main thread only)
 * @see ./core/callback.js for full documentation
 */
function callback(fn, returnType, argTypes = [], abi = undefined) {
  return createCallback(fn, returnType, argTypes, native, abi);
}

/**
 * Creates a JS callback callable from any thread
 * @see ./core/callback.js for full documentation
 */
function threadSafeCallback(fn, returnType, argTypes = [], abi = undefined) {
  return createThreadSafeCallback(fn, returnType, argTypes, native, abi);
}

// ============================================================================
// Buffer Operations
// Now imported from ./memory/buffer.js - see that file for implementation details
// ============================================================================

function alloc(size) {
  return _alloc(size);
}

function cstring(str) {
  return _cstring(str, native);
}

function wstring(str) {
  return _wstring(str, native);
}

// Internal wrappers for backward compatibility (used by SimpleCData _reader/_writer)
// c_char_p.value: the UTF-8 text up to the terminator (string_at decodes the
// same bytes as Latin-1).
function readCString(ptr, maxLen) {
  return maxLen === undefined ? native.readCString(ptr) : _string_at(ptr, maxLen, native);
}

function readWString(ptr, size) {
  return _wstring_at(ptr, size, native);
}

// ============================================================================
// Memory Operations
// Factory with late binding of Structure/Union (created further below).
// The factory returns closures that read `memoryDeps.Structure` / `.Union`
// on every call, so it is safe to instantiate it before Structure/Union
// exist — as long as nobody calls readValue/writeValue/sizeof before then.
// ============================================================================

const memoryDeps = { ptrToBuffer, Structure: undefined, Union: undefined };
const { readValue, writeValue, sizeof, resize } = createMemoryOps(memoryDeps);

function alignment(type) {
  // Instance of Structure/Union — use _structDef (Python: alignment(instance) works)
  if (type instanceof Structure || type instanceof Union) {
    const def = type._structDef;
    return def ? def.alignment : 1;
  }
  // SimpleCData instance — delegate to class (Python: alignment(c_int32(42)) works)
  if (typeof type === "object" && type !== null && type.constructor && type.constructor._isSimpleCData) {
    return alignment(type.constructor);
  }
  // Structure/Union class
  if (typeof type === "function" && (type.prototype instanceof Structure || type.prototype instanceof Union)) {
    const def = type._structDef || type._buildStruct?.();
    return def ? def.alignment : 1;
  }
  // StructDef / UnionDef object
  if (typeof type === "object" && type !== null && type._isStructType && type.alignment !== undefined) {
    return type.alignment;
  }
  // ArrayTypeDef
  if ((typeof type === "object" || typeof type === "function") && type !== null && type._isArrayType) {
    return type.getAlignment();
  }
  // SimpleCData class — natural alignment = min(size, POINTER_SIZE)
  if (typeof type === "function" && type._isSimpleCData) {
    return type._alignment ?? Math.min(type._size, native.POINTER_SIZE);
  }
  // POINTER / CFUNCTYPE type or pointer instance (Python: alignment(pointer(x)) == alignment(c_void_p))
  if ((typeof type === "function" && (type._isFuncPtr === true || type._pointerTo !== undefined)) || (typeof type === "object" && type !== null && (type._pointerTo !== undefined || type._pointerType !== undefined))) {
    return native.POINTER_SIZE;
  }
  // Array instance (Python: alignment((c_int * 3)()) == alignment(c_int))
  if (typeof type === "object" && type !== null && type._arrayType !== undefined) {
    return type._arrayType.getAlignment();
  }
  // create_string_buffer / create_unicode_buffer: c_char / c_wchar arrays
  if (typeof type === "object" && type !== null && type._charKind !== undefined) {
    return type._charKind === "wchar" ? native.WCHAR_SIZE : 1;
  }
  // struct() / union() instance
  if (typeof type === "object" && type !== null && type._structDef?.alignment !== undefined) {
    return type._structDef.alignment;
  }
  // CFUNCTYPE/WINFUNCTYPE instance, library function or callback
  if (isFunctionPointer(type)) {
    return native.POINTER_SIZE;
  }
  throw new TypeError("alignment() argument must be a ctypes type");
}

// ============================================================================
// Pointer Operations
// Now imported from ./memory/pointer.js - see that file for implementation details
// ============================================================================

function addressOf(ptr) {
  return _addressOf(ptr, alloc, native);
}

function byref(obj, offset = 0) {
  return _byref(obj, offset, native);
}

function cast(ptr, targetType) {
  return _cast(ptr, targetType, readValue, sizeof, ptrToBuffer, native);
}

// Internal use (from_address, cast, ...): a view of native memory, or a
// synchronized copy where external Buffers are not allowed.
function ptrToBuffer(address, size) {
  return _ptrToBuffer(address, size, native);
}

// Python: POINTER(T) is POINTER(T) (kept in T.__pointer_type__, see
// memory/pointer.js) and (T * n) is (T * n): one type per base.
const arrayTypes = new WeakMap();

const makePointerType = (baseType) => _POINTER(baseType, sizeof, alloc, readValue, writeValue, c_void_p, native);

function POINTER(baseType) {
  // Python: POINTER() requires its argument; POINTER(None) is c_void_p.
  if (arguments.length === 0) {
    throw new TypeError("POINTER() missing 1 required positional argument: 'cls'");
  }
  if (baseType === null || baseType === undefined) {
    return c_void_p;
  }
  return pointerTypeFor(baseType, makePointerType);
}

// Python ctypes.memoryview_at(ptr, size, readonly=False).
function memoryview_at(ptr, size, readonly = false) {
  return memoryviewAt(ptr, size, readonly, native);
}

/**
 * Creates a pointer to an existing ctypes object.
 * Python ctypes compatible: pointer(obj) returns a pointer to obj.
 *
 * @param {Object} obj - Object to create pointer to (must have ._buffer or be a Buffer)
 * @returns {Object} Pointer instance pointing to obj
 *
 * @example
 * ```javascript
 * const x = new c_int32(42);
 * const p = pointer(x);
 * console.log(p.contents.value); // 42
 * p.contents = 100;
 * console.log(x.value); // 100
 * ```
 */
function pointer(obj) {
  return _pointer(obj, POINTER, sizeof, alloc, readValue, writeValue, c_void_p, native, array, c_char, c_wchar);
}

/**
 * Helper to define a union (all fields share offset 0)
 * Supports nested structs and bitfields like struct()
 * @param {Object} fields - Field definitions { name: type, ... }
 * @returns {Object} Union definition
 */
function union(fields, options) {
  return _union(fields, options, sizeof, alloc, readValue, writeValue, _isStruct, _isArrayType, _isBitField, Structure, Union, native);
}

/**
 * Helper to define a JS class backed by a struct definition.
 * Useful for TypeScript inference: const Point = defineStruct({ x: 'int32', y: 'int32' }, { packed: false });
 */
function applyLayoutOptions(Cls, options) {
  if (!options || typeof options !== "object") return;
  if (options.pack !== undefined) Cls._pack_ = options.pack;
  else if (options.packed === true) Cls._pack_ = 1;
  if (options.align !== undefined) Cls._align_ = options.align;
  if (options.layout !== undefined) Cls._layout_ = options.layout;
  if (options.swapped === true) Cls._swappedbytes_ = true;
}

function defineStruct(fields, options) {
  const def = struct(fields, options);
  class AutoStruct extends Structure {}
  applyLayoutOptions(AutoStruct, options);
  // Set `_fields_` before caching `_structDef`, since `_fields_` setter clears `_structDef`.
  AutoStruct._fields_ = fields;
  AutoStruct._structDef = def;
  return AutoStruct;
}

/**
 * Helper to define a JS class backed by a union definition.
 */
function defineUnion(fields, options) {
  const def = union(fields, options);
  class AutoUnion extends Union {}
  applyLayoutOptions(AutoUnion, options);
  AutoUnion._fields_ = fields;
  AutoUnion._structDef = def;
  return AutoUnion;
}
// --------------------------------------------------------------------------
// Structure and Union base classes (created via factory functions)
// These classes read static properties on the subclass:
// - `_fields_`: array of [name, type] or object map { name: type }
// - `_anonymous_`: optional array of anonymous field names (for structs)
// - `_pack_`: optional packing value (true/false)
// The classes expose `create()`, `toObject()`, `get()`, `set()` and a hidden
// `_buffer` when an instance is created via `new`.
// --------------------------------------------------------------------------

// Create Structure and Union classes with injected dependencies
// Structure and Union are separate classes (Python) with a common base.
const { Structure, BigEndianStructure, LittleEndianStructure, CDataAggregate, CField, libraryBases } = createStructureClass(alloc, struct, bitfield, ptrToBuffer, sizeof);
const { Union, BigEndianUnion, LittleEndianUnion } = createUnionClass(CDataAggregate, union, libraryBases);

// Late binding of the classes on the deps object of the memory ops (see the
// comment where memoryDeps is created above). The memory ops recognize the
// aggregate classes with `instanceof deps.Structure`: the common base covers Union too.
memoryDeps.Structure = CDataAggregate;
memoryDeps.Union = Union;

/**
 * Helper to create fixed-size arrays (like c_int * 5 in Python)
 * Returns an ArrayType wrapper supporting arr[i] indexing
 *
 * @param {Function|Object} elementType - Element type (c_int32, Structure, etc.)
 * @param {number} count - Number of elements
 * @returns {Object} ArrayType with getSize(), getLength(), create(), wrap() methods
 *
 * @example
 * const IntArray5 = array(c_int32, 5);
 * const arr = IntArray5.create([1, 2, 3, 4, 5]);
 * console.log(arr[0]);  // 1 - indexing Python-like!
 * arr[2] = 42;
 * console.log(arr[2]);  // 42
 */
function array(elementType, count) {
  const cacheable = elementType !== null && (typeof elementType === "object" || typeof elementType === "function");
  let byCount = cacheable ? arrayTypes.get(elementType) : undefined;
  let type = byCount?.get(count)?.deref();
  if (type === undefined) {
    type = _array(elementType, count, sizeof, alloc, readValue, writeValue, Structure, Union, ArrayType, c_void_p, ptrToBuffer);
    if (cacheable) {
      if (byCount === undefined) arrayTypes.set(elementType, (byCount = new Map()));
      cacheWeakValue(byCount, count, type);
    }
  }
  return type;
}
setArrayInterner(array);

// Python `ctypes.Array`: `class T extends Array { static _type_ = c_int; static _length_ = 3 }`
// (one array type per class, not cached by element and length).
const CArray = createArrayBase((elementType, count, cls) => _array(elementType, count, sizeof, alloc, readValue, writeValue, Structure, Union, ArrayType, c_void_p, ptrToBuffer, false, cls));

// ============================================================================
// Error Handling
// ============================================================================
// ============================================================================

// ============================================================================
// Error Handling
// Now imported from ./platform/errors.js - see that file for implementation details
// ============================================================================

// get_errno / set_errno / get_last_error / set_last_error — Python ctypes
// parity: they read/write the native addon's private thread-local slot, which
// a library opened with use_errno / use_last_error: true swaps with the
// system value around each call.
//
// GetLastError / SetLastError and the defaults of WinError() / FormatError()
// use the system value (kernel32) instead, like ctypes.GetLastError, which is
// windll.kernel32.GetLastError. The kernel32 binding is created when the
// module loads (initSystemLastError, after the primitive types): loading it
// at the first WinError() would overwrite the code to read.

// Python's setters take exactly one positional argument.
function checkSingleArgument(count) {
  if (count !== 1) {
    throw new TypeError(`function takes exactly 1 argument (${count} given)`);
  }
}

function get_errno() {
  return native.getCapturedErrno();
}

function set_errno(value) {
  checkSingleArgument(arguments.length);
  return native.setCapturedErrno(value);
}

// Python: ctypes.GetLastError() — kernel32.GetLastError (Windows only).
function GetLastError() {
  return getSystemLastError();
}

// kernel32.SetLastError (Windows only; not in Python's ctypes).
function SetLastError(code) {
  setSystemLastError(code);
}

// Python: ctypes.get_last_error() / ctypes.set_last_error() — private slot.
function get_last_error() {
  return native.getCapturedLastError();
}

function set_last_error(code) {
  checkSingleArgument(arguments.length);
  return native.setCapturedLastError(code);
}

function FormatError(code) {
  // CPython: FormatError() and FormatError(0) format GetLastError(); None is a TypeError.
  return _FormatError(code === undefined ? 0 : code, WinDLL, alloc, c_uint32, c_void, c_void_p, ptrToBuffer);
}

function WinError(code, descr) {
  if (code === undefined || code === null) {
    code = getSystemLastError();
  }
  return _WinError(code, WinDLL, alloc, c_uint32, c_void, c_void_p, descr ?? undefined, ptrToBuffer);
}

/**
 * Helper to define a bit field
 * @param {string} baseType - Base type (uint8, uint16, uint32, uint64)
 * @param {number} bits - Number of bits
 * @returns {Object} Bit field definition
 */
// Python: bit fields only on integers and c_bool.
const bitFieldTypes = new Set([CType.INT8, CType.UINT8, CType.INT16, CType.UINT16, CType.INT32, CType.UINT32, CType.INT64, CType.UINT64, CType.LONG, CType.ULONG, CType.SIZE_T, CType.SSIZE_T, CType.BOOL]);

function bitfield(baseType, bits) {
  const allowed = typeof baseType === "function" && baseType._isSimpleCData === true && bitFieldTypes.has(baseType._type);
  if (!allowed) {
    throw new TypeError(`bit fields not allowed for type ${ctypesTypeName(baseType)}`);
  }
  return _bitfield(baseType, bits, sizeof);
}

/**
 * Helper to define a struct with support for:
 * - Correct alignment
 * - Nested structs
 * - Bit fields
 *
 * @param {Object} fields - Field definitions { name: type, ... }
 *   - type can be: 'int32', 'uint8', etc. (base types)
 *   - type can be: another struct (nested)
 *   - type can be: bitfield('uint32', 4) (bit field)
 * @param {Object} [options] - Options { packed: false }
 * @returns {Object} Structure definition
 */
function struct(fields, options = {}) {
  return _struct(fields, options, sizeof, alloc, readValue, writeValue, _isStruct, _isArrayType, _isBitField, Structure, Union, native);
}

// ============================================================================
// Python-compatible Simple C Data Types (instantiable)
// Usage: const v = new c_uint64(42); v.value; byref(v);
// ============================================================================
// SimpleCData base class (created via factory function)
const SimpleCData = createSimpleCDataClass(alloc, ptrToBuffer, addressOf);

// Create all primitive type classes
const primitiveTypes = createPrimitiveTypes(SimpleCData, native, addressOf, cstring, wstring, readCString, readWString);

// Destructure all types for easy access
const {
  c_void,
  c_int8,
  c_int16,
  c_int32,
  c_int64,
  c_uint8,
  c_uint16,
  c_uint32,
  c_uint64,
  c_float,
  c_double,
  c_longdouble,
  c_bool,
  c_char,
  c_wchar,
  c_void_p,
  c_char_p,
  c_wchar_p,
  c_size_t,
  c_ssize_t,
  c_long,
  c_ulong,
  c_byte,
  c_ubyte,
  c_short,
  c_ushort,
  c_int,
  c_uint,
  c_longlong,
  c_ulonglong,
} = primitiveTypes;

// kernel32 GetLastError / SetLastError for GetLastError() and WinError().
initSystemLastError(WinDLL, c_uint32, c_void);

// Built-in primitives whose native read (CToJS) gives the same value as
// `_reader`: readValue(address, type) reads them with native.readValue instead
// of creating an external Buffer with ptrToBuffer each time (~400 ns → ~30 ns).
memoryDeps.native = native;
memoryDeps.nativeReadTypes = new Map([c_int8, c_int16, c_int32, c_int64, c_uint8, c_uint16, c_uint32, c_uint64, c_size_t, c_ssize_t, c_float, c_double, c_longdouble, c_void_p, c_bool].map((t) => [t, t._type]));

// Python ctypes: functions obtained as attributes (libc.strlen) have restype c_int.
FunctionWrapper.defaultRestype = c_int;

// Other Python ctypes names: deprecated but still used aliases, dlopen constants.
const ARRAY = (type, length) => array(type, length);
const c_buffer = (init, size) => create_string_buffer(init, size);
const c_voidp = c_void_p;
// time_t is 64-bit on every supported 64-bit platform.
const c_time_t = c_int64;
const SIZEOF_TIME_T = 8;
const { RTLD_GLOBAL, RTLD_LOCAL } = native;
const DEFAULT_MODE = RTLD_LOCAL;
const LibraryLoader = createLazyLoader;

// HRESULT: c_int32 subclass tagged for OleDLL auto-error-raising.
// Python ctypes parity: `from ctypes import HRESULT`.
class HRESULT extends c_int32 {
  static _isHResult = true;
}
registerSimpleType(HRESULT);
OleDLL.defaultRestype = HRESULT;

// Windows API type aliases (Python ctypes.wintypes parity).
// Factory consistent with the rest of the lib: captures the primitives already created.
const wintypes = createWinTypes(primitiveTypes, { Structure, POINTER, array });

// ============================================================================
// Python-compatible aliases for Memory Management
// ============================================================================

// ============================================================================
// Memory Management Functions
// Now imported from ./memory/buffer.js - see that file for implementation details
// ============================================================================

function create_string_buffer(init, size) {
  return _create_string_buffer(init, size);
}

function create_unicode_buffer(init, size) {
  // A WideBuffer (a Buffer, like create_string_buffer's result) keeps the
  // fast Buffer argument paths and Buffer interop; .length counts bytes.
  return _create_unicode_buffer(init, size, native);
}

// Python: string_at / wstring_at take a c_int size, memmove / memset a
// c_size_t count and memset a c_int fill value (instances of those types too).
function string_at(address, size) {
  return _string_at(address, size, native, c_int);
}

function wstring_at(address, size) {
  return _wstring_at(address, size, native, c_int);
}

// Lowercase alias for Python compatibility (addressof instead of addressOf)
const addressof = addressOf;

function memmove(dst, src, count) {
  return _memmove(dst, src, count, native, c_size_t);
}

function memset(dst, value, count) {
  return _memset(dst, value, count, native, c_int, c_size_t);
}

// ES module exports
export {
  // Classes
  Version,
  Library,
  CDLL,
  WinDLL,
  OleDLL,
  HRESULT,
  FFIFunction,
  Callback,
  ThreadSafeCallback,
  Executor,
  CType,

  // Basic functions
  load,
  callback,
  threadSafeCallback,
  CFUNCTYPE,
  WINFUNCTYPE,

  // Memory Management - Python-compatible
  create_string_buffer,
  create_unicode_buffer,
  string_at,
  wstring_at,
  addressof,
  memmove,
  memset,
  memoryview_at,
  resize,

  // Memory - utilities without a direct Python equivalent
  readValue,
  writeValue,
  sizeof,
  alignment,

  // Structures
  struct,
  union,
  defineStruct,
  defineUnion,
  array,
  bitfield,
  StructType,
  ArrayType,
  Structure,
  CDataAggregate,
  BigEndianStructure,
  LittleEndianStructure,
  Union,
  BigEndianUnion,
  LittleEndianUnion,
  CField,
  // Python ctypes.Array (abstract base of the array types; shadows the global Array where imported)
  CArray as Array,

  // Classes for Python-like subclassing: class X extends Structure { static _fields_ = [...] }
  // See Structure/Union implementation below

  // Pointers (Python-compatible)
  byref,
  cast,
  POINTER,
  pointer,
  SetPointerType,

  // Error handling
  ArgumentError,
  AttributeError,
  get_errno,
  set_errno,
  get_last_error,
  set_last_error,
  GetLastError,
  SetLastError,
  FormatError,
  WinError,

  // SimpleCData base class
  SimpleCData,

  // Python-compatible type classes
  c_void,
  c_int,
  c_uint,
  c_int8,
  c_uint8,
  c_int16,
  c_uint16,
  c_int32,
  c_uint32,
  c_int64,
  c_uint64,
  c_float,
  c_double,
  c_longdouble,
  c_char,
  c_char_p,
  c_wchar,
  c_wchar_p,
  c_void_p,
  c_bool,
  c_size_t,
  c_ssize_t,
  c_long,
  c_ulong,
  // Python-compatible aliases
  c_byte,
  c_ubyte,
  c_short,
  c_ushort,
  c_longlong,
  c_ulonglong,
  // Windows API type aliases (Python ctypes.wintypes parity)
  wintypes,
  // Other Python ctypes names
  ARRAY,
  c_buffer,
  c_voidp,
  c_time_t,
  SIZEOF_TIME_T,
  RTLD_GLOBAL,
  RTLD_LOCAL,
  DEFAULT_MODE,
  LibraryLoader,
};

// Re-export constants from platform module
export { POINTER_SIZE, WCHAR_SIZE, NULL } from "./platform/constants.js";

// false where Buffers over native memory are not allowed (Electron): instances
// over native memory use a synchronized copy (memory/mirror.js).
export const EXTERNAL_BUFFERS = externalBuffers;

// Python ctypes.util.find_library equivalent
import { find_library as findLibrary } from "./platform/find_library.js";
export const find_library = (name) => findLibrary(name, native);

// Python `ctypes.util`: find_library and CPython 3.14's dllist(), created on
// first access (undefined where CPython has none: POSIX without dl_iterate_phdr).
import { createDllist } from "./platform/dllist.js";
let dllist;
export const util = Object.freeze({
  find_library,
  get dllist() {
    if (dllist === undefined) {
      const api = { CDLL, WinDLL, CFUNCTYPE, Structure, POINTER, ARRAY, wintypes, byref, sizeof, get_last_error, FormatError, WinError, c_int, c_uint32, c_ushort, c_size_t, c_void_p, c_char_p };
      dllist = createDllist(api) ?? null;
    }
    return dllist ?? undefined;
  },
});

// Lazy loader namespaces (Python's `ctypes.cdll.libname` / `ctypes.windll.libname`).
export const cdll = createLazyLoader(CDLL);
export const windll = process.platform === "win32" ? createLazyLoader(WinDLL) : undefined;
export const oledll = process.platform === "win32" ? createLazyLoader(OleDLL) : undefined;
