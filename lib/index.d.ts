/**
 * node-ctypes - Python ctypes-like FFI for Node.js
 *
 * A foreign function interface library that mirrors the Python ctypes API,
 * built on a native C++20/assembly FFI backend and N-API.
 *
 * @example Loading a library and calling a function
 * ```javascript
 * import { CDLL, c_int } from 'node-ctypes';
 *
 * const libc = new CDLL('libc.so.6');  // Linux
 * // const libc = new CDLL('msvcrt.dll');  // Windows
 * // const libc = new CDLL('libc.dylib');  // macOS
 * const abs_func = libc.abs;
 * abs_func.argtypes = [c_int];
 * abs_func.restype = c_int;
 * console.log(abs_func(-42));  // 42
 * ```
 *
 * @example Defining a struct
 * ```javascript
 * import { Structure, c_int } from 'node-ctypes';
 *
 * class Point extends Structure {
 *     static _fields_ = [["x", c_int], ["y", c_int]];
 * }
 *
 * const p = new Point(10, 20);
 * console.log(p.x, p.y);  // 10 20
 * ```
 *
 * @example Callbacks
 * ```javascript
 * import { callback, c_int32, c_void_p, readValue } from 'node-ctypes';
 *
 * const compare = callback(
 *     (a, b) => readValue(a, c_int32) - readValue(b, c_int32),
 *     c_int32, [c_void_p, c_void_p]
 * );
 * // Pass compare.pointer to native functions
 * compare.release();  // Release when done
 * ```
 *
 * @example Pointers
 * ```javascript
 * import { POINTER, pointer, c_int32 } from 'node-ctypes';
 *
 * const x = new c_int32(42);
 * const p = pointer(x);
 * console.log(p.contents.value);  // 42
 * ```
 *
 * @packageDocumentation
 */

/// <reference types="node" />

// =============================================================================
// Basic Types
// =============================================================================

/**
 * Numeric type identifiers used internally by the native module.
 *
 * These constants identify C data types and are the single source of truth
 * for type values throughout the library.
 *
 * @category Types
 */
export interface CTypeValues {
  readonly VOID: number;
  readonly INT8: number;
  readonly UINT8: number;
  readonly INT16: number;
  readonly UINT16: number;
  readonly INT32: number;
  readonly UINT32: number;
  readonly INT64: number;
  readonly UINT64: number;
  readonly FLOAT: number;
  readonly DOUBLE: number;
  readonly POINTER: number;
  readonly STRING: number;
  readonly WSTRING: number;
  readonly WCHAR: number;
  readonly BOOL: number;
  readonly SIZE_T: number;
  readonly SSIZE_T: number;
  readonly LONG: number;
  readonly ULONG: number;
  readonly STRUCT: number;
  readonly UNION: number;
  readonly ARRAY: number;
  /** `char` as a 1-byte character (Python `c_char`). */
  readonly CHAR: number;
  /** C `long double` (Python `c_longdouble`): 8, 12 or 16 bytes per platform. */
  readonly LONGDOUBLE: number;
  readonly COUNT: number;
}

/**
 * CType enum with numeric type identifiers.
 * @category Types
 */
export const CType: CTypeValues;

/**
 * Any accepted type specification — a SimpleCData class, CType numeric value, or struct/union definition.
 * @category Types
 */
export type AnyType = SimpleCDataConstructor | number | StructDef | UnionDef;

/**
 * A {@link Structure} or {@link Union} subclass used as a type
 * (e.g. `class Point extends Structure { ... }` passed as `Point`).
 * @category Types
 */
export type StructureClass = abstract new (...args: any[]) => CDataAggregate<any>;

/**
 * Any type accepted in a function signature (`argtypes` / `restype`):
 * {@link AnyType}, a Structure/Union class (struct by value), a
 * {@link POINTER} type, an {@link array} type or a {@link CFUNCTYPE} prototype
 * (function pointer).
 * @category Types
 */
export type FFIType = AnyType | StructureClass | StructType | PointerTypeDef | ArrayTypeDef | FuncPtrFactory;

// =============================================================================
// Library & Function
// =============================================================================

/**
 * Version information for the native module.
 *
 * @example
 * ```javascript
 * import { Version } from 'node-ctypes';
 * console.log(Version.toString());  // node-ctypes package version
 * console.log(Version.aotffi);      // linked aotffi version
 * ```
 *
 * @category Library Loading
 */
export type Version = {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  readonly backend: "aot";
  readonly aotffi: string;
  toString(): string;
};
export const Version: Version;

/**
 * Low-level native library handle.
 *
 * For most use cases, prefer {@link CDLL} or {@link WinDLL} instead.
 *
 * @category Library Loading
 */
export class Library {
  constructor(path: string | null, mode?: number, winmode?: number, handle?: bigint | number);
  /** Typed overload: narrows args/return when argTypes is a literal tuple. */
  func<TRet extends FFIType | null, const TArgs extends readonly FFIType[]>(name: string, returnType: TRet, argTypes: TArgs, options?: FunctionOptions): NativeFFIFunction<TArgs, TRet>;
  func(name: string, returnType: FFIType | null, argTypes?: FFIType[], options?: FunctionOptions): NativeFFIFunction;

  /**
   * Create a native callback. Note the argument order (return type, argument
   * types, function), which differs from {@link callback} and {@link CDLL.callback}.
   */
  callback(returnType: AnyType | StructType, argTypes: (AnyType | StructType)[], fn: Function): Callback;

  /**
   * Get the address of a symbol in the library.
   * @param name - Symbol name
   * @returns Address as BigInt
   */
  symbol(name: string): bigint;

  /**
   * Logically close the library. Functions obtained from it
   * throw when called afterwards. Throws while a call to one of its
   * functions is in progress (from a callback, or a pending `callAsync()`).
   * Existing `in_dll()` views and dependent memory remain valid and defer
   * native handle release until their last owner is collected.
   * Physical unloading depends on the OS loader; musl keeps modules resident.
   */
  close(): void;

  /** Library file path. */
  readonly path: string;

  /** Native OS module handle address. */
  readonly handle: bigint;

  /** Whether the logical library handle is open (not a physical-unload probe). */
  readonly loaded: boolean;
}

/**
 * Options for FFI function calls.
 * @category Library Loading
 */
export interface FunctionOptions {
  /** Calling convention. Defaults to `"cdecl"` for CDLL, `"stdcall"` for WinDLL. */
  abi?: "cdecl" | "stdcall" | "fastcall" | "thiscall" | "default";
}

/**
 * Callback for intercepting function return values.
 *
 * Python equivalent: `func.errcheck`
 *
 * @param result - The raw return value
 * @param func - The function that was called
 * @param args - The arguments that were passed
 * @returns The (possibly transformed) return value
 *
 * @category Library Loading
 */
export type ErrcheckCallback = (result: any, func: CallableFunction, args: any[]) => any;

/**
 * A callable FFI function returned by {@link CDLL.func}.
 *
 * This interface only describes the shape of those callables, which are plain
 * JS functions: they are not instances of the runtime value `FFIFunction`
 * (the native class, see {@link NativeFFIFunction}), so
 * `lib.func(...) instanceof FFIFunction` is `false`.
 *
 * Its `restype` and `argtypes` are fixed when it is created (bindings are
 * shared by signature): assigning them throws a TypeError. Use the library
 * attribute (`lib.name`) or a {@link CFUNCTYPE} prototype to change them.
 *
 * @category Library Loading
 */
export interface FFIFunction {
  /** Call the native function synchronously. */
  (...args: any[]): any;

  /**
   * Call the native function asynchronously on a worker thread.
   *
   * Memory arguments (Buffer, TypedArray, DataView, ArrayBuffer) are passed in
   * place, as in synchronous calls: do not detach, resize or modify them until
   * the promise settles, and C must not keep their pointers after the call.
   * `transfer()` of such a view during the call rejects the promise, but
   * native code may already have accessed released memory.
   */
  callAsync(...args: any[]): Promise<any>;

  /** Like {@link callAsync}, on the thread of an {@link Executor}. */
  callOn(target: ExecutorTarget, ...args: any[]): Promise<any>;

  /** Return type, fixed at creation: assigning it throws a TypeError. */
  readonly restype: FFIType | ((value: any) => any) | null;

  /** Argument types, fixed at creation: assigning them throws a TypeError. */
  readonly argtypes: readonly FFIType[];

  /** The function name in the native library. */
  readonly funcName: string;

  /** The function address as BigInt. */
  readonly address: bigint;
  readonly _as_parameter_: bigint;

  /**
   * Error checking callback, called after every invocation (`null` when not set).
   * @see {@link ErrcheckCallback}
   */
  errcheck: ErrcheckCallback | null;
}

/**
 * Runtime native `FFIFunction` constructor exported by `node-ctypes`: binds a
 * raw native function address directly. Its instances are
 * {@link NativeFFIFunction} objects (`instanceof FFIFunction` is true for
 * them only). The callables returned by {@link CDLL.func}, library attributes
 * and `CFUNCTYPE` prototypes are JS functions, not instances: for them
 * `instanceof FFIFunction` is always `false`, although they have the
 * {@link FFIFunction} interface type.
 * @category Library Loading
 */
export const FFIFunction: {
  /** `address`: a BigInt (a Number is rejected by the native constructor). */
  new (address: bigint, name: string | null, returnType: number | StructType | ArrayType, argTypes: readonly (number | StructType | ArrayType)[], options?: FunctionOptions): NativeFFIFunction;
  readonly prototype: NativeFFIFunction;
};

/**
 * Class-level field descriptor exposed on {@link Structure} / {@link Union} subclasses
 * (`S.field.offset`, `S.field.size`, bitfield info), mirroring CPython's `ctypes.CField`.
 *
 * A class declared with `class S extends Structure { static _fields_ = ... }`
 * has these descriptors as statics (`S.x.offset`), but TypeScript cannot
 * derive static members from `_fields_`: use {@link CFieldsOf}
 * (`(S as typeof S & CFieldsOf<"x" | "y">).x.offset`). Classes returned by
 * {@link defineStruct} / {@link defineUnion} expose them typed.
 *
 * `S.x instanceof CField` holds. The constructor is internal API, as in
 * CPython: it takes the keyword arguments as one object and requires
 * `_internal_use: true`; a `byte_size` other than `sizeof(type)` or a bit
 * field that overflows its type throws `RangeError` (Python `ValueError`).
 * @category Structures
 */
export class CField {
  constructor(kwargs: { name: string; type: AnyType | StructureClass | ArrayTypeDef | PointerTypeDef; byte_size: number; byte_offset: number; index: number; _internal_use: boolean; bit_size?: number | null; bit_offset?: number | null });
  readonly name: string;
  readonly type: any;
  readonly offset: number;
  readonly size: number;
  readonly byte_offset: number;
  readonly byte_size: number;
  readonly is_bitfield: boolean;
  readonly bit_offset: number;
  readonly bit_size: number;
  readonly is_anonymous: boolean;
  toString(): string;
}

/**
 * The class-level {@link CField} descriptors of the fields `K` (Python
 * `S.x.offset`). The names the runtime reserves (the class's own statics
 * `name`, `length`, `size`, ..., `then`, `call`, `bind` and the other
 * `Function.prototype` members) are left out: such fields are instance-only.
 * @category Structures
 */
export type CFieldsOf<K extends PropertyKey> = { readonly [P in Exclude<K, ReservedStatic>]: CField };

/**
 * Names the runtime never installs as class-level field descriptors: the
 * class's own statics, the properties read to classify a type (and `then`,
 * read by `await`) and the members of `Function.prototype` / `Object.prototype`.
 */
type ReservedStatic =
  | keyof Function
  | keyof Object
  | "__proto__"
  | "__defineGetter__"
  | "__defineSetter__"
  | "__lookupGetter__"
  | "__lookupSetter__"
  | "size"
  | "alignment"
  | "fields"
  | "create"
  | "toObject"
  | "fromObject"
  | "from_buffer"
  | "from_buffer_copy"
  | "from_address"
  | "in_dll"
  | "from_param"
  | "_fields_"
  | "_anonymous_"
  | "_pack_"
  | "_align_"
  | "_layout_"
  | "_swapped_"
  | "_swappedbytes_"
  | "_structDef"
  | "_buildStruct"
  | "_finalizeFields"
  | "_baseLayoutClass"
  | "_fieldMap"
  | "_layoutOptions"
  | "_isUnion"
  | "then"
  | "_type"
  | "_type_"
  | "_size"
  | "_length_"
  | "_pointerTo"
  | "_pointerType"
  | "_isSimpleCData"
  | "_isSimpleCDataInstance"
  | "_isPointerValued"
  | "_isFuncPtr"
  | "_isFuncPtrField"
  | "_isArrayType"
  | "_isStructType"
  | "_isBitField"
  | "_isBoolean"
  | "_isHResult"
  | "_charKind"
  | "_cEquivalent"
  | "_acceptsPointerValues"
  | "_signed"
  | "_reader"
  | "_writer"
  | "_readerBE"
  | "_writerBE"
  | "_fromSlot"
  | "_native"
  | "_buffer"
  | "_objects"
  | "_arrayType"
  | "_swappedType"
  | "_as_parameter_"
  | "_check_retval_"
  | "__ctype_be__"
  | "__ctype_le__"
  | "elementType"
  | "getSize"
  | "getLength"
  | "getAlignment";

/**
 * Low-level native function handle returned by {@link Library.func}.
 *
 * Unlike the functions returned by {@link CDLL.func}, it is not directly
 * callable: invoke it with {@link NativeFFIFunction.call | call()}.
 *
 * @category Library Loading
 */
export interface NativeFFIFunction<TArgs extends readonly FFIType[] = FFIType[], TRet extends FFIType | null = FFIType> {
  /** Call the native function synchronously. */
  call(...args: FFIArgs<TArgs>): FFIReturn<TRet>;

  /** Call the native function asynchronously on a worker thread (see {@link FFIFunction.callAsync}). */
  callAsync(...args: FFIArgs<TArgs>): Promise<FFIReturn<TRet>>;

  /** Set (or clear with `null`) the hook captured at each call's entry, including async calls. */
  setErrcheck(callback: NativeErrcheckCallback<TArgs, TRet> | null): void;

  /** `GetLastError()` (Windows) or `errno` captured after the last call, with `use_last_error`. */
  getCapturedLastError(): number;

  /** `errno` captured after the last call, with `use_errno`. */
  getCapturedErrno(): number;

  /** The function name, or its hex address for raw function pointers. */
  readonly name: string;

  /** The function address as BigInt. */
  readonly address: bigint;
}

/**
 * Low-level errcheck: `func` is the native handle, invoked with `.call()`,
 * not a directly callable JavaScript function.
 * @category Library Loading
 */
export type NativeErrcheckCallback<TArgs extends readonly FFIType[] = FFIType[], TRet extends FFIType | null = FFIType> = (result: any, func: NativeFFIFunction<TArgs, TRet>, args: any[]) => any;

/**
 * Strongly-typed FFI function returned by `CDLL.func` when the
 * argument types and return type are given as a literal tuple and constant respectively.
 *
 * Args and return are narrowed from the supplied CType constructors.
 * Falls back to the untyped `FFIFunction` when types cannot be inferred.
 *
 * @category Library Loading
 */
export interface TypedFFIFunction<TArgs extends readonly FFIType[], TRet extends FFIType | null> {
  (...args: FFIArgs<TArgs>): FFIReturn<TRet>;
  /** Asynchronous call on a worker thread (see {@link FFIFunction.callAsync}). */
  callAsync(...args: FFIArgs<TArgs>): Promise<FFIReturn<TRet>>;
  /** Like {@link callAsync}, on the thread of an {@link Executor}. */
  callOn(target: ExecutorTarget, ...args: FFIArgs<TArgs>): Promise<FFIReturn<TRet>>;
  readonly funcName: string;
  readonly address: bigint;
  readonly _as_parameter_: bigint;
  /**
   * Return type, fixed when the function (a {@link CDLL.func} binding or a
   * {@link CFUNCTYPE} instance) is created: assigning it throws a TypeError.
   * Python applies the assignment; create a new instance from a prototype
   * with the new type instead.
   */
  readonly restype: TRet;
  /** Argument types, fixed at creation: assigning them throws a TypeError. */
  readonly argtypes: readonly FFIType[];
  errcheck: ErrcheckCallback | null;
}

/**
 * Load a shared library using the C calling convention (cdecl).
 *
 * This is the primary way to load and call functions from shared libraries.
 * Supports both a traditional syntax and a Python ctypes-compatible syntax.
 *
 * Python equivalent: `ctypes.CDLL`
 *
 * @example Traditional syntax
 * ```javascript
 * import { CDLL, c_int } from 'node-ctypes';
 *
 * const libc = new CDLL('libc.so.6');  // Linux
 * const abs = libc.func('abs', c_int, [c_int]);
 * console.log(abs(-42));  // 42
 * ```
 *
 * @example Python ctypes-like syntax
 * ```javascript
 * const libc = new CDLL('msvcrt.dll');  // Windows
 * const abs_func = libc.abs;
 * abs_func.argtypes = [c_int];
 * abs_func.restype = c_int;
 * console.log(abs_func(-42));  // 42
 * ```
 *
 * @category Library Loading
 */
/**
 * Options passed to the CDLL/WinDLL/OleDLL constructor.
 *
 * @category Library Loading
 */
export interface LibraryOptions {
  /**
   * `dlopen` flags combined with `RTLD_NOW` (e.g. {@link RTLD_GLOBAL}).
   * Ignored on Windows. Default: {@link DEFAULT_MODE}.
   *
   * Python ctypes parity: the `mode` argument of `CDLL(name, mode)`.
   */
  mode?: number;

  /**
   * `LoadLibraryExW` flags (Windows only). Default: `LOAD_LIBRARY_SEARCH_DEFAULT_DIRS`,
   * plus `LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR` (with the path made absolute) when the
   * name contains a path separator.
   *
   * Python ctypes parity: the `winmode` argument of `CDLL(name, winmode=...)`.
   */
  winmode?: number;

  /**
   * Maximum size of the internal function cache. Default: 1000.
   */
  cacheSize?: number;

  /**
   * If true, each call through this library snapshots `GetLastError()`
   * immediately after the native call returns, so subsequent JS code cannot
   * clobber it before the user reads it via {@link CDLL.get_last_error}.
   *
   * Python ctypes parity: `use_last_error=True` on CDLL/WinDLL.
   */
  use_last_error?: boolean;

  /**
   * If true, each call through this library snapshots `errno` immediately
   * after the native call returns. Read back via {@link CDLL.get_errno}.
   *
   * Python ctypes parity: `use_errno=True` on CDLL.
   */
  use_errno?: boolean;

  /**
   * Pre-loaded native module handle (`CDLL(name, { handle })`, Python ctypes: `handle=`).
   * The library wraps the handle without taking ownership (`close()` will not unload it).
   * As in CPython, `0` / `0n` is used as the handle (glibc `RTLD_DEFAULT`); only
   * `null` / `undefined` mean "load by name". A negative value is masked to the
   * pointer width (e.g. `-1` for glibc `RTLD_NEXT`) and `_handle` keeps the
   * given value (`-1n`); a value outside the pointer range is a RangeError
   * `could not convert the _handle attribute to a pointer`, a non-integer
   * Number a RangeError `Library handle must be a valid safe integer`.
   */
  handle?: bigint | number;
}

export class CDLL {
  /**
   * @param path - Path to the shared library, or `null` to load the current process
   *   (Linux and macOS; on Windows `null` throws `TypeError`
   *   `LoadLibrary() argument 1 must be str, not None` unless `options.handle` is given, as in CPython).
   *   A name with a NUL character is a RangeError (`embedded null character` on
   *   Windows, `embedded null byte` elsewhere; Python ValueError). On Windows,
   *   `""` throws `Error` `[WinError 87] <system text>` (`winerror` 87, as
   *   CPython's `OSError`), and a library that cannot be found throws `Error`
   *   `Could not find module '<name>' (or one of its dependencies). Try using
   *   the full path with constructor syntax.` with `errno` 2 (CPython:
   *   `FileNotFoundError`).
   * @param options - `dlopen` mode (as Python's `CDLL(name, mode)`) or library
   *   settings (mode, cache size, use_last_error, use_errno)
   */
  constructor(path: string | null, options?: number | LibraryOptions);

  /**
   * Get a callable function from the library.
   *
   * @param name - Function name in the library
   * @param returnType - Return type (e.g. `c_int`, `c_double`, `c_void`)
   * @param argTypes - Argument types array
   * @param options - Calling convention options
   * @returns A callable function
   */
  /** Typed overload: narrows args/return when argTypes is a literal tuple. */
  func<TRet extends FFIType | null, const TArgs extends readonly FFIType[]>(name: string, returnType: TRet, argTypes: TArgs, options?: FunctionOptions): TypedFFIFunction<TArgs, TRet>;
  func(name: string): TypedFFIFunction<readonly FFIType[], typeof c_int32>;
  func(name: string, returnType: FFIType | null, argTypes?: FFIType[], options?: FunctionOptions): FFIFunction;

  /**
   * Get the address of a symbol.
   * @param name - Symbol name
   * @returns Address as BigInt
   */
  symbol(name: string): bigint;

  /**
   * Close the library and clear the function cache. Functions obtained from
   * it throw when called afterwards. Throws while a call to one of its
   * functions is in progress (from a callback, or a pending `callAsync()`).
   * Existing `in_dll()` views defer native handle release until their dependent
   * memory is collected, but new calls and symbol lookups are rejected.
   * Physical unloading depends on the OS loader; musl keeps modules resident.
   */
  close(): void;

  /** Close the library at the end of a `using` block. */
  [Symbol.dispose](): void;

  /**
   * Create a native callback bound to this library's context.
   * Call `release()` when it is no longer needed.
   */
  callback<TRet extends NodeCallbackRestype, const TArgs extends readonly FFIType[] = readonly []>(fn: (...args: CallbackArgs<TArgs>) => NodeCallbackResult<TRet>, returnType: TRet, argTypes?: TArgs): Callback;

  /**
   * The thread's ctypes-private copy of `GetLastError()` (Windows), the same
   * value as the global {@link get_last_error} (a signed C `int`): functions
   * created with `use_last_error` swap it with the system value around each call.
   * A Node extension (Python has only the global): it throws `Error`
   * `Library was not opened with use_last_error: true` unless the library was
   * opened with {@link LibraryOptions.use_last_error}.
   *
   * Python ctypes parity: `ctypes.get_last_error()`.
   */
  get_last_error(): number;

  /**
   * The thread's ctypes-private copy of `errno`, the same value as the global
   * {@link get_errno}: functions created with `use_errno` swap it with the
   * system value around each call. A Node extension: it throws `Error`
   * `Library was not opened with use_errno: true` unless the library was
   * opened with {@link LibraryOptions.use_errno}.
   *
   * Python ctypes parity: `ctypes.get_errno()`.
   */
  get_errno(): number;

  /**
   * Python `lib[name]`: a new function for the C export `name`, also when a
   * library member has the same name (`lib.__getitem__("close")` is the C
   * `close`). Throws an error named `AttributeError` when the export is missing.
   *
   * An integer (Number, BigInt or boolean) is an export ordinal on Windows
   * (Python `lib[1]`; JS `lib[1]` is the name `"1"`, so use `__getitem__`):
   * it is masked to 16 bits, a missing one throws `AttributeError`
   * `function ordinal N not found`, and the function has no `__name__`.
   * Other values throw `TypeError`
   * `function name must be string, bytes object or integer`.
   */
  __getitem__(name: string | number | bigint | boolean): FunctionWrapper;

  /** Library file path. */
  readonly path: string;

  /** Python ctypes `lib._name`: the name passed to the constructor (`null` for the current process). */
  readonly _name: string | null;

  /**
   * Native OS module handle address (`lib._handle`); it stays the same after
   * `close()`. With an explicit {@link LibraryOptions.handle} it is the value
   * given, as a BigInt with its sign (`-1n` for `handle: -1`, as CPython).
   */
  readonly _handle: bigint;

  /** Whether the logical handle is open, independently of physical module residency. */
  readonly loaded: boolean;

  /**
   * Python-like function access. Accessing any property returns a {@link FunctionWrapper}
   * that supports `argtypes`/`restype` assignment. `name in lib` is true for
   * the exports that resolve; reading a missing export throws an error named
   * `AttributeError`.
   */
  [funcName: string]: FunctionWrapper | any;
}

/**
 * Wrapper returned by Python-like property access on {@link CDLL}.
 *
 * Supports the `argtypes`/`restype` pattern from Python ctypes.
 *
 * @example
 * ```javascript
 * const abs_func = libc.abs;
 * abs_func.argtypes = [c_int];
 * abs_func.restype = c_int;
 * console.log(abs_func(-42));  // 42
 * ```
 *
 * @category Library Loading
 */
export interface FunctionWrapper {
  /** Call the function. */
  (...args: any[]): any;

  /** Resolve the native function address. */
  readonly address: bigint;
  readonly _as_parameter_: bigint;

  /**
   * The export name, as Python's `fn.__name__`, for functions read from the
   * library (`lib.name`, `lib.__getitem__(name)`); `undefined` for an ordinal
   * lookup.
   */
  readonly __name__?: string;

  /** Call the function asynchronously on a worker thread (see {@link FFIFunction.callAsync}). */
  callAsync(...args: any[]): Promise<any>;

  /** Like {@link callAsync}, on the thread of an {@link Executor}. */
  callOn(target: ExecutorTarget, ...args: any[]): Promise<any>;

  /**
   * Argument types (`null` clears declared argtypes, as Python's `None`). Set
   * before calling. Reads `[]` when unset (Python: `None`). An item without a
   * `from_param` method throws `TypeError` `item N in _argtypes_ has no
   * from_param method`, a value that is not a sequence `_argtypes_ must be a
   * sequence of types`; a failed assignment keeps the previous value.
   */
  argtypes: FFIType[] | null;

  /**
   * Return type (`null` for `void`). As in Python it may be any callable taking
   * the raw `c_int` result; a class is constructed (`new restype(value)`).
   * Another value throws `TypeError` `restype must be a type, a callable, or
   * None` and keeps the previous value.
   */
  restype: FFIType | ((value: number) => any) | (new (value: number) => any) | null;

  /**
   * Optional error checking callback (`null` when not set). Another value
   * throws `TypeError` `the errcheck attribute must be callable`.
   */
  errcheck: ErrcheckCallback | null;
}

/**
 * Load a shared library using the stdcall calling convention.
 *
 * Used for Windows API functions (kernel32, user32, etc.).
 *
 * Python equivalent: `ctypes.WinDLL`
 *
 * @example
 * ```javascript
 * import { WinDLL, c_void, c_void_p } from 'node-ctypes';
 *
 * const kernel32 = new WinDLL('kernel32.dll');
 * const GetLocalTime = kernel32.func('GetLocalTime', c_void, [c_void_p]);
 * ```
 *
 * @category Library Loading
 */
export class WinDLL extends CDLL {
  constructor(path: string | null, options?: number | LibraryOptions);
}

/**
 * Load a Windows library whose functions return `HRESULT` (the default
 * restype). As Python's `FUNCFLAG_HRESULT`, a negative result raises whatever
 * the restype (`HRESULT`, `c_int`, `c_long`, ...; not `null`/`c_void`): an
 * Error with `message` `"[WinError N] <system text>"`, `errno` (mapped as
 * Python's OSError), `strerror` (the system text), `filename` `null`,
 * `winerror` and `hresult` (signed) and `function` (a description of the
 * binding, e.g. `"OleDLL 'CLSIDFromString'"`). A result
 * that does not convert to a C long is a TypeError (a float restype) or a
 * RangeError (out of range). A restype class with its own `_check_retval_`
 * replaces the HRESULT check, as in CPython.
 *
 * Python equivalent: `ctypes.OleDLL`
 *
 * @example
 * ```javascript
 * import { OleDLL, HRESULT, c_wchar_p, c_void_p } from 'node-ctypes';
 *
 * const ole32 = new OleDLL('ole32.dll');
 * const CLSIDFromString = ole32.func('CLSIDFromString', HRESULT, [c_wchar_p, c_void_p]);
 * // Throws automatically on HRESULT < 0
 * CLSIDFromString('{00000000-0000-0000-0000-000000000000}', Buffer.alloc(16));
 * ```
 *
 * @category Library Loading
 */
export class OleDLL extends WinDLL {
  constructor(path: string | null, options?: number | LibraryOptions);
}

/**
 * `HRESULT` return type marker. Explicit use as restype enables failure checks
 * for all library loaders and prototype callers, before errcheck.
 *
 * Python equivalent: `ctypes.HRESULT`
 *
 * @category Windows API
 */
export const HRESULT: SimpleCDataConstructor<"int32"> & { _isHResult: true };

/**
 * Lazy-loading namespace for CDLL libraries. Attribute access auto-loads on
 * first use and caches the instance.
 *
 * Python equivalent: `ctypes.cdll`
 *
 * @example
 * ```javascript
 * import { cdll, c_char_p, c_uint32 } from 'node-ctypes';
 * const strlen = cdll.msvcrt.func('strlen', c_uint32, [c_char_p]);
 * ```
 *
 * @category Library Loading
 */
export const cdll: LibraryNamespace<CDLL>;

/**
 * Lazy library namespace: attribute access loads (and caches) the library,
 * `LoadLibrary(name)` always creates a new instance.
 *
 * Python equivalent: `ctypes.LibraryLoader` instances (`cdll`, `windll`, ...)
 *
 * @category Library Loading
 */
export type LibraryNamespace<T extends CDLL> = { [libName: string]: T } & {
  /** Load a library (new instance each time). Python: `cdll.LoadLibrary(name)`. */
  LoadLibrary(name: string | null, options?: number | LibraryOptions): T;
};

/**
 * Create a lazy library namespace for a DLL class.
 *
 * Python equivalent: `ctypes.LibraryLoader(dlltype)`
 *
 * @example
 * ```javascript
 * const mydll = new LibraryLoader(CDLL);
 * const name = find_library("m"); // null when not found (always on Windows)
 * if (name !== null) mydll.LoadLibrary(name);
 * ```
 *
 * @category Library Loading
 */
export const LibraryLoader: {
  new <T extends CDLL>(dlltype: new (path: string, ...args: any[]) => T): LibraryNamespace<T>;
  <T extends CDLL>(dlltype: new (path: string, ...args: any[]) => T): LibraryNamespace<T>;
};

/**
 * Lazy-loading namespace for WinDLL libraries (Windows only).
 * Undefined on non-Windows platforms.
 *
 * Python equivalent: `ctypes.windll`
 *
 * @category Library Loading
 */
export const windll: LibraryNamespace<WinDLL> | undefined;

/**
 * Lazy-loading namespace for OleDLL libraries (Windows only).
 * Undefined on non-Windows platforms.
 *
 * Python equivalent: `ctypes.oledll`
 *
 * @category Library Loading
 */
export const oledll: LibraryNamespace<OleDLL> | undefined;

// =============================================================================
// Callbacks
// =============================================================================

/**
 * Wrapper around a native callback.
 *
 * **Important:** Always call {@link CallbackWrapper.release | release()} when the callback
 * is no longer needed to prevent memory leaks.
 *
 * @category Callbacks
 */
export interface CallbackWrapper {
  readonly _callback: Callback;
  /** The callback function pointer, passable to native functions. Throws after `release()`. */
  readonly pointer: bigint;

  /** Same as `pointer`: lets the callback be passed directly as an argument. */
  readonly _as_parameter_: bigint;

  /**
   * Release the callback and free native resources. Must be called when done. Can be
   * called from inside the callback (it does not throw): later invocations return zero.
   */
  release(): void;

  /** Release the callback at the end of a `using` block. */
  [Symbol.dispose](): void;

  /** Message of the last error thrown by the function or by its result conversion, or `null`. */
  getLastError(): string | null;

  /**
   * Receive the message of each error thrown by the function (or by the
   * conversion of its result). `null` restores the default
   * `process.emitWarning` report.
   */
  setErrorHandler(handler: ((message: string) => void) | null): void;
}

/**
 * Wrapper returned by {@link threadSafeCallback}.
 * @category Callbacks
 */
export interface ThreadSafeCallbackWrapper extends CallbackWrapper {
  readonly _callback: ThreadSafeCallback;
  /** Keep the Node.js event loop alive until released (the default). */
  ref(): this;

  /**
   * Do not keep the Node.js event loop alive: the process can exit while the
   * callback exists. Calls from other threads are delivered while it runs.
   */
  unref(): this;
  /**
   * Transfer a nonzero opaque error pointer to nativeContext.onError on the
   * original caller thread, after resume. Only during this callback; once per
   * invocation. The callback must also return its ABI's error sentinel.
   * Ownership transfers to onError, which must consume the pointer.
   */
  setNativeError(error: bigint): void;
  /** Return the last error recorded during callback execution or return conversion, or `null`. */
  getLastError(): string | null;
  /** Install (or clear with `null`) an error handler called on JS exceptions and return-conversion failures. */
  setErrorHandler(handler: ((message: string) => void) | null): void;
  /** Execute a snapshot of queued calls on the owning Node thread; return the number claimed. */
  drain(): number;
}

/**
 * A raw function address, ctypes callable or low-level native function handle.
 * JavaScript-backed callbacks are not valid hooks. Object targets are retained
 * by the native dispatcher until release and queued delivery cleanup.
 * @category Callbacks
 */
export type NativeCallbackHook = bigint | (({ readonly _as_parameter_: bigint } | { readonly address: bigint }) & { readonly _callback?: never });

/**
 * Opt-in native runtime hooks. Addresses are resolved once at construction.
 * Keep the callback and hook libraries alive until every invocation returns;
 * retaining a function does not prevent explicit close()/release().
 * Hooks use the default C ABI directly, bypassing JS argument conversion and
 * errcheck. They must not throw or execute JavaScript and do not provide
 * subinterpreter support.
 * @category Callbacks
 */
export interface NativeCallbackContext {
  /** `void *suspend(void)`: detach caller state before a foreign thread waits. */
  suspend: NativeCallbackHook;
  /** `void resume(void *)`: restore that state on the same thread, even on dispatch failure. */
  resume: NativeCallbackHook;
  /** `void onError(void *)`: consume setNativeError's pointer on the original thread. */
  onError: NativeCallbackHook;
  /** `void notify(void)`: after queueing on a foreign thread, while suspended; may wake the host, never run JS. */
  notify?: NativeCallbackHook;
}

/** @category Callbacks */
export interface ThreadSafeCallbackOptions {
  abi?: FunctionOptions["abi"];
  nativeContext?: NativeCallbackContext;
}

/**
 * A CFUNCTYPE/WINFUNCTYPE callback that is also a typed native caller.
 * @category Callbacks
 */
export type CallableCallback<TArgs extends readonly FFIType[], TRet extends FFIType | null> = TypedFFIFunction<TArgs, TRet> & CallbackWrapper;

/**
 * Native callback class for main-thread callbacks.
 * @category Callbacks
 */
export class Callback {
  constructor(fn: Function, returnType: AnyType | StructType, argTypes?: (AnyType | StructType)[]);
  /** The callback function pointer, passable to native functions. Throws after `release()`. */
  readonly pointer: bigint;
  /** Return the function pointer, throwing if the callback has been released. */
  getPointer(): bigint;
  /** Release the callback and free native resources. Must be called when done. */
  release(): void;
  /**
   * Handler called with the error message when the JS function throws.
   * Without a handler (or after `setErrorHandler(null)`) the error is
   * reported with `process.emitWarning`.
   */
  setErrorHandler(handler: ((message: string) => void) | null): void;
  /** Message of the last exception thrown by the JS function, or `null`. */
  getLastError(): string | null;
}

/**
 * Thread-safe callback that can be invoked from any thread.
 *
 * Use this when native code may call the callback from a thread other than the main thread.
 *
 * @category Callbacks
 */
export class ThreadSafeCallback extends Callback {
  /** Keep the Node.js event loop alive until released (the default). */
  ref(): this;
  /** Do not keep the Node.js event loop alive. */
  unref(): this;
  /** See {@link ThreadSafeCallbackWrapper.setNativeError}. */
  setNativeError(error: bigint): void;
  /** See {@link ThreadSafeCallbackWrapper.drain}. */
  drain(): number;
}

// =============================================================================
// Executor
// =============================================================================

/**
 * Options of {@link Executor}.
 * @category Async Calls
 */
export interface ExecutorOptions {
  /** Thread name shown by debuggers and profilers (default `"node-ctypes"`). */
  name?: string;
  /**
   * Busy-wait budget in microseconds (default 50, 0 to disable, at most
   * 10000). After a call the executor thread polls for the next one this long
   * (at most 50 µs) before sleeping, and the JavaScript thread waits for a call submitted to
   * an idle executor, completing it without a round trip through the event
   * loop: awaited calls in sequence cost a few microseconds instead of tens.
   * The JavaScript thread waits `spin` for a function not called yet; then,
   * per function, about one and a half times its typical duration (measured
   * on every call), at least `spin` and at most {@link spinLimit}. A function
   * that usually takes longer is not waited for: its calls complete through
   * the event loop, without delaying the others.
   */
  spin?: number;
  /**
   * Longest wait in microseconds for a function that usually takes longer
   * than {@link spin} (default 500, at most 10000; 0: never more than
   * `spin`).
   */
  spinLimit?: number;
}

/**
 * Where {@link FFIFunction.callOn} runs a call: an {@link Executor}, or an
 * executor with an `AbortSignal` that cancels the call while it is queued
 * (the promise rejects with `signal.reason`; a started call completes).
 * @category Async Calls
 */
export type ExecutorTarget = Executor | { readonly executor: Executor; readonly signal?: AbortSignal };

/**
 * A native thread owned by node-ctypes, with a FIFO queue of calls.
 *
 * `fn.callOn(executor, ...args)` is `fn.callAsync(...args)` (same conversions,
 * out parameters, errcheck and argument lifetime) run on this thread instead
 * of a libuv worker: calls run one at a time, in arrival order, so a slow call
 * never occupies the libuv pool (fs, dns, crypto) and calls that must share a
 * thread (thread-local state, thread-affine handles) can.
 *
 * The thread starts with the first call. While calls are pending the process
 * stays alive; an idle executor does not keep it alive and is collected with
 * its thread when unreferenced. When the process exits (or a worker thread
 * terminates) queued calls are discarded and the teardown waits for the
 * running call to return (`worker.terminate()` resolves after it).
 *
 * A call that completes within the {@link ExecutorOptions.spin} budget is
 * completed before `callOn` returns: its errcheck runs then, and the promise
 * is already settled (`await` still resumes asynchronously).
 *
 * No Python equivalent.
 *
 * @example
 * ```javascript
 * const executor = new Executor({ name: "device" });
 * const result = await lib.slow_read.callOn(executor, handle, buffer, size);
 * const controller = new AbortController();
 * const next = lib.slow_read.callOn({ executor, signal: controller.signal }, handle, buffer, size);
 * controller.abort(); // rejects `next` if it has not started
 * await executor.close();
 * ```
 *
 * @category Async Calls
 */
export class Executor {
  constructor(options?: ExecutorOptions);
  /**
   * Reject new calls, wait for the accepted ones, then stop the thread.
   * Always returns the same promise; a closed executor cannot be reopened.
   */
  close(): Promise<void>;
  /** Calls queued or running. */
  readonly pending: number;
  /** Calls settled since the executor was created. */
  readonly completed: number;
  /** Whether the thread is running (started by the first call, stopped by `close()`). */
  readonly running: boolean;
  /** Whether `close()` has been called. */
  readonly closed: boolean;
}

// =============================================================================
// Structures
// =============================================================================

/**
 * Metadata for a single field in a struct or union.
 * @category Structures
 */
export interface FieldDef {
  name: string;
  type: AnyType | StructDef | ArrayTypeDef | BitFieldDef | PointerTypeDef;
  offset: number;
  size: number;
  alignment: number;
  isNested?: boolean;
  isAnonymous?: boolean;
  isArray?: boolean;
  isBitField?: boolean;
  bitOffset?: number;
  bitSize?: number;
  baseSize?: number;
}

/**
 * A struct type definition created by the {@link struct} function.
 *
 * Provides low-level `create()`, `get()`, `set()`, and `toObject()` methods.
 * For Python-like syntax, use {@link Structure} class instead.
 *
 * @category Structures
 */
export interface StructDef<F extends Record<string, FieldSpec> = Record<string, any>> {
  /** Total size of the struct in bytes. */
  readonly size: number;
  /** Alignment requirement in bytes. */
  readonly alignment: number;
  /** Field definitions. */
  readonly fields: FieldDef[];
  /** Whether the struct is packed (no padding). */
  readonly packed: boolean;
  /** @internal */
  readonly _isStructType: true;

  /** Allocate a buffer and optionally initialize field values. */
  create(values?: FieldsInput<F>): StructBuffer<F>;
  /** Read a field value from a buffer. */
  get<K extends keyof F & string>(buf: Buffer, fieldName: K): FieldValue<F, K>;
  /** Write a field value to a buffer. */
  set<K extends keyof F & string>(buf: Buffer, fieldName: K, value: FieldArg<F, K>): void;
  /** Convert all fields to a plain JavaScript object. */
  toObject(buf: Buffer): FieldsObject<F>;
  /** Get a view of a nested struct's buffer region. */
  getNestedBuffer(buf: Buffer, fieldName: string): Buffer;
}

/**
 * A buffer returned by a {@link StructDef}'s `create()`, which records its
 * definition: a nested struct() field or element of that definition takes it
 * (or field values, or positional values), not arbitrary memory.
 * @category Structures
 */
export type StructBuffer<F extends Record<string, FieldSpec> = Record<string, any>> = Buffer & { readonly _structDef: StructDef<F> };

/**
 * One entry of `_fields_`: `[name, type]` or `[name, type, bits]` for bit fields.
 * The loose element form lets `static _fields_ = [["x", c_int]]` compile
 * without `as const`, as written in Python.
 * @category Structures
 */
export type FieldEntry = readonly [string, FieldSpec] | readonly [string, FieldSpec, number] | ReadonlyArray<string | number | FieldSpec>;

/** @category Structures */
export type FieldSpec = AnyType | StructDef | StructType | ArrayTypeDef | BitFieldDef | AnonymousField | PointerTypeDef | StructureClass | FuncPtrFactory;

/**
 * Map a field/arg type (CType constructor, struct, array, bitfield, pointer) to its
 * JavaScript **return** representation (what a read produces).
 *
 * @category Types
 */
export type JsFromCType<T> =
  T extends SimpleCDataConstructor<infer Tag>
    ? T extends { prototype: infer Instance }
      ? IsAny<Instance> extends true
        ? JsFromTag<Tag>
        : Instance
      : JsFromTag<Tag>
    : T extends BitFieldDef
      ? number
      : T extends PointerTypeDef<infer B>
        ? PointerInstance<B> | null
        : T extends FuncPtrFactory
          ? ((...args: any[]) => any) | null
          : T extends StructureClass
            ? InstanceType<T>
            : T extends StructDef<infer F>
              ? FieldsObject<F>
              : T extends ArrayTypeDef<infer E>
                ? CharArrayValue<E, ArrayInstance<E>>
                : any;

/**
 * Map a field/element type to the JavaScript **input** types a write accepts
 * (struct fields, array elements, {@link writeValue}), as Python's field
 * setters: a POINTER field takes a pointer of its type, an array of the
 * pointee or `null` (no address or Buffer); a {@link CFUNCTYPE} field an
 * instance of the prototype (not `null`); a nested structure an instance, a
 * plain object of field values or a sequence of positional values (a
 * {@link StructDef} also a `create()` result); an array a sequence of elements
 * or an array instance (a `c_char` array: bytes or a string; a `c_wchar`
 * array: a string). Function parameters are typed by `JsArgFromFFIType`.
 *
 * @category Types
 */
export type JsArgFromCType<T> =
  T extends SimpleCDataConstructor<infer Tag>
    ? JsArgFromTag<Tag>
    : T extends BitFieldDef
      ? number | bigint
      : T extends PointerTypeDef<infer B>
        ? PointerTo<B> | ArrayInstance | null
        : T extends FuncPtrFactory
          ? { readonly _as_parameter_: unknown }
          : T extends StructDef<infer F>
            ? StructBuffer<F> | FieldsInput<F> | ReadonlyArray<unknown>
            : T extends ArrayTypeDef<infer E>
              ? ArrayFieldArg<E>
              : T extends StructureClass
                ? AggregateArg<T>
                : any;

/** Value accepted when writing a whole array field of `E` (see {@link JsArgFromCType}). */
type ArrayFieldArg<E> =
  IsAny<E> extends true
    ? ArrayInstance | ReadonlyArray<any> | string | Uint8Array
    : [E] extends [SimpleCDataConstructor<"char">]
      ? string | Uint8Array
      : [E] extends [SimpleCDataConstructor<"wchar">]
        ? string
        : ArrayInstance<E> | ReadonlyArray<ArrayElementArg<E>>;

/** Value accepted when writing a Structure / Union class field or element: an instance, field values or positional values. */
type AggregateArg<T extends StructureClass> = InstanceType<T> | AggregateFieldsInput<InstanceType<T>> | ReadonlyArray<unknown>;

/** Plain-object field values accepted by a Structure / Union instance type (input-side field types, nested too). */
type AggregateFieldsInput<T> = T extends CDataAggregate<infer G> ? FieldsInput<G> : Record<string, any>;

type FieldsToInstance<F extends Record<string, FieldSpec>> = {
  [K in keyof F]: JsFromCType<F[K]>;
};

/** `true` when `T` is `any`. */
type IsAny<T> = 0 extends 1 & T ? true : false;

/** Field values of a definition; `any` when the fields are not statically known. */
type FieldsObject<F extends Record<string, FieldSpec>> = string extends keyof F ? Record<string, any> : FieldsToInstance<F>;

/** Initial values accepted by `create()`. */
type FieldsInput<F extends Record<string, FieldSpec>> = string extends keyof F ? Record<string, any> : { [K in keyof F]?: JsArgFromCType<F[K]> };

/** Value read from field `K`. */
type FieldValue<F extends Record<string, FieldSpec>, K extends keyof F> = string extends keyof F ? any : JsFromCType<F[K]>;

/** Value accepted when writing field `K`. */
type FieldArg<F extends Record<string, FieldSpec>, K extends keyof F> = string extends keyof F ? any : JsArgFromCType<F[K]>;

/**
 * Numeric elements and scalar subclass instances are typed; other element
 * representations retain the existing permissive array API.
 */
type ArrayElement<E> = IsAny<E> extends true ? any : JsFromCType<E> extends SimpleCDataInstance<unknown> ? JsFromCType<E> : JsFromCType<E> extends number ? number : any;

/** Element accepted when writing an array of `E`. */
type ArrayElementArg<E> = IsAny<E> extends true ? any : JsArgFromCType<E>;

/** Value read through a pointer to `T` (`p[i]`): the value for simple types, a live instance for structures. */
// Pointer targets first: checking a pointer type against StructureClass would
// compare constructor signatures and recurse through self-referencing layouts.
type PointerValue<T> = IsAny<T> extends true ? any : T extends PointerTypeDef ? JsFromCType<T> : T extends StructureClass ? InstanceType<T> : JsFromCType<T>;

/** `p.contents`: a live instance on the pointed memory (Python parity). */
type PointerContents<T> =
  IsAny<T> extends true
    ? any
    : T extends SimpleCDataConstructor<infer Tag>
      ? T extends { prototype: infer Instance }
        ? IsAny<Instance> extends true
          ? SimpleCDataInstance<JsFromTag<Tag>, Tag>
          : Instance
        : SimpleCDataInstance<JsFromTag<Tag>, Tag>
      : T extends StructureClass
        ? InstanceType<T>
        : JsFromCType<T>;

/**
 * Value assigned to `p.contents`: a ctypes instance re-points the pointer, a
 * plain value is written. A pointer to a pointer takes only a pointer of the
 * pointee type (`null` is a TypeError, as in Python).
 */
type ContentsArg<T> = IsAny<T> extends true ? any : T extends PointerTypeDef<infer B> ? PointerTo<B> : PointerContents<T> | JsArgFromCType<T>;

/**
 * A pointer to B, also as typed by {@link pointer} for a structure instance
 * (`pointer(s)`) and for a pointer to one (`pointer(pointer(s))`).
 */
// Pointer targets first: checking a pointer type against StructureClass would recurse.
type PointerTo<B> =
  | PointerInstance<B>
  | (IsAny<B> extends true
      ? never
      : B extends PointerTypeDef<infer C>
        ? IsAny<C> extends true
          ? never
          : C extends PointerTypeDef
            ? never
            : C extends StructureClass
              ? PointerInstance<PointerTypeDef<new (...args: any[]) => InstanceType<C>>>
              : never
        : B extends StructureClass
          ? PointerInstance<new (...args: any[]) => InstanceType<B>>
          : never);

/** `string` for `c_char`/`c_wchar` arrays (read as text, as Python), otherwise `Else`. */
type CharArrayValue<E, Else> = IsAny<E> extends true ? Else : [E] extends [SimpleCDataConstructor<"char">] ? string : [E] extends [SimpleCDataConstructor<"wchar">] ? string : Else;

/**
 * Array instance: a Buffer with index access; the Array methods (`slice`, `map`,
 * `includes`, ...) work on the elements, as Python's sequence operations.
 * `c_char` arrays also expose `.value`/`.raw` and `c_wchar` arrays `.value`.
 * @category Structures
 */
export type ArrayInstance<E = any> = Omit<Buffer, ElementMethod | "length" | "toJSON" | number> &
  (IsAny<E> extends true
    ? ArrayProxy<any>
    : [E] extends [SimpleCDataConstructor<"char">]
      ? Omit<ArrayProxy<ArrayElement<E>>, "slice"> & CharBufferValue & CharSlice
      : [E] extends [SimpleCDataConstructor<"wchar">]
        ? Omit<ArrayProxy<ArrayElement<E>>, "slice"> & WideBufferValue & CharSlice
        : ArrayProxy<ArrayElement<E>>);

/** Array methods that work on the elements of an array instance; the Buffer methods (`readInt32LE`, `subarray`, ...) work on the bytes. */
type ElementMethod = Exclude<keyof ArrayProxy, number | typeof Symbol.iterator | "length" | "toJSON">;

/** `c_char` / `c_wchar` arrays: a slice is a string (Python: bytes / str). */
interface CharSlice {
  slice(start?: number, end?: number): string;
}

/**
 * Text accessors of `c_char` buffers (arrays, {@link create_string_buffer}).
 * @category Memory
 */
export interface CharBufferValue {
  /** Bytes up to the first NUL, decoded as UTF-8. Python: `.value`. */
  get value(): string;
  set value(v: string | Uint8Array);
  /** All bytes. Python: `.raw`. */
  get raw(): Buffer;
  set raw(v: string | Uint8Array);
}

/**
 * Text accessor of `c_wchar` buffers (arrays, {@link create_unicode_buffer}).
 * @category Memory
 */
export interface WideBufferValue {
  /** Characters up to the first NUL. Python: `.value`. */
  get value(): string;
  set value(v: string);
}

/** A `c_char` buffer from {@link create_string_buffer}. @category Memory */
export type CharBuffer = Buffer & CharBufferValue;

/**
 * A `c_wchar` buffer from {@link create_unicode_buffer}: a Buffer (like
 * {@link CharBuffer}) whose `length` counts bytes (`n * sizeof(c_wchar)`).
 * @category Memory
 */
export type WideBuffer = Buffer & WideBufferValue;

type ArgsFromCTypes<TArgs extends readonly any[]> = {
  [K in keyof TArgs]: JsArgFromCType<TArgs[K]>;
};

/**
 * JS argument accepted for a function parameter of type `T`. As at runtime,
 * `c_char_p` takes bytes and `c_char` memory (arrays, `pointer(c_char)`,
 * `byref(c_char)`), `c_wchar_p` a string and `c_wchar` memory (no bytes);
 * each takes only instances of its own pointer type, and a structure by
 * value only an instance or field values (no raw memory, no positional array).
 * A `CFUNCTYPE` parameter takes an instance of its prototype (a callback or a
 * function pointer), not `null` or an address (Python: `expected
 * CFunctionType instance instead of int`); wrap a library function with
 * `cast(fn, Prototype)` (the runtime rejects it, the types cannot tell it apart).
 */
type JsArgFromFFIType<T> =
  | { readonly _as_parameter_: unknown }
  | (T extends StructureClass
      ? InstanceType<T> | StructParamFields<InstanceType<T>>
      : T extends ArrayTypeDef<infer E>
        ? ArrayInstance<E> | ArrayBufferView | ArrayBuffer
        : T extends SimpleCDataConstructor<"pointer">
          ? | JsArgFromTag<"pointer">
            | string
            | ArrayBufferView
            | ArrayBuffer
            | PointerInstance
            | ArrayInstance
            | SimpleCDataInstance<bigint | string | null, "pointer" | "string" | "wstring">
            | ByRefAddress
            | { readonly _buffer: Buffer; readonly value?: never }
            | CallbackWrapper
          : T extends SimpleCDataConstructor<"string">
            ? string | Buffer | null | CharBuffer | ArrayBufferView | ArrayBuffer | ArrayInstance<SimpleCDataConstructor<"char">> | PointerInstance<SimpleCDataConstructor<"char">> | SimpleCDataInstance<string | null, "string">
            : T extends SimpleCDataConstructor<"wstring">
              ? string | null | WideBuffer | CArgObject<"wchar"> | ArrayInstance<SimpleCDataConstructor<"wchar">> | PointerInstance<SimpleCDataConstructor<"wchar">> | SimpleCDataInstance<string | null, "wstring">
              : T extends PointerTypeDef<infer B>
                ? PointerTo<B> | ItemPointerArg<B> | ArrayInstance | ArrayBufferView | ArrayBuffer | { readonly _buffer: Buffer } | null
                : T extends FuncPtrFactory
                  ? never
                  : T extends StructDef<infer F>
                    ? Buffer | { readonly _buffer: Buffer } | FieldsInput<F>
                    : JsArgFromCType<T>);

/** Field values of a structure passed by value (Node extension): a plain object, not memory or an array. */
type StructParamFields<T> = T extends CDataAggregate<infer G> ? (string extends keyof G ? { readonly [field: string]: unknown; readonly length?: never } : FieldsInput<G>) : never;

/**
 * An instance of the pointee passed to a `POINTER(POINTER(X))` parameter: a
 * pointer to X, passed by reference (Python's `from_param` byref of an item
 * instance; struct fields and array elements take no such value).
 */
type ItemPointerArg<B> = IsAny<B> extends true ? never : B extends PointerTypeDef<infer C> ? PointerTo<C> : never;

/** Function arguments for `argtypes` `TArgs` (`any[]` when not a literal tuple). */
type FFIArgs<TArgs extends readonly any[]> = FFIType[] extends TArgs ? any[] : { [K in keyof TArgs]: JsArgFromFFIType<TArgs[K]> };

/**
 * JS value returned by a function with `restype` `T`. As in Python, a
 * `POINTER(T)` restype returns a {@link PointerInstance}, a {@link CFUNCTYPE}
 * restype a callable function (`null` for NULL) and a Structure/Union class an
 * instance of that class.
 */
type FFIReturn<T> = FFIType extends T ? any : T extends null ? undefined : T extends { _check_retval_: (...args: never[]) => infer Result } ? Result : T extends StructureClass ? InstanceType<T> : JsFromCType<T>;

/**
 * A union type definition created by the {@link union} function.
 *
 * All fields share the same memory region. The total size equals the
 * size of the largest field.
 *
 * @category Structures
 */
export interface UnionDef<F extends Record<string, FieldSpec> = Record<string, any>> extends StructDef<F> {
  readonly isUnion: true;
}

/**
 * A bit field definition created by the {@link bitfield} function.
 *
 * @example
 * ```javascript
 * class Flags extends Structure {
 *     static _fields_ = [
 *         ["enabled", bitfield(c_uint32, 1)],
 *         ["mode", bitfield(c_uint32, 3)],
 *     ];
 * }
 * ```
 *
 * @category Structures
 */
export interface BitFieldDef {
  /** @internal */
  readonly _isBitField: true;
  /** The underlying integer type. */
  readonly baseType: AnyType;
  /** Number of bits. */
  readonly bits: number;
  /** Size of the base type in bytes. */
  readonly baseSize: number;
}

/** Byte offset of `from_buffer` / `from_buffer_copy`: an integer Number, BigInt or boolean (Python int). */
type BufferOffset = number | bigint | boolean;

/**
 * An array type definition created by the {@link array} function.
 *
 * Python equivalent: `c_int * 5`. Call it (with or without `new`) with the
 * initial elements, as Python's `(c_int * 5)(1, 2, 3)`.
 *
 * @example
 * ```javascript
 * const IntArray5 = array(c_int32, 5);
 * const arr = IntArray5(1, 2, 3, 4, 5);  // or IntArray5.create([1, 2, 3, 4, 5])
 * console.log(arr[0]);  // 1
 * ```
 *
 * @category Structures
 */
export interface ArrayTypeDef<E = any> {
  /** Create an array initialized with the given elements (Python: `(c_int * 3)(1, 2, 3)`). */
  (...values: ArrayElementArg<E>[]): ArrayInstance<E>;
  /** Create an array initialized with the given elements. */
  new (...values: ArrayElementArg<E>[]): ArrayInstance<E>;
  /** Element type. */
  readonly elementType: AnyType | StructureClass | ArrayTypeDef | PointerTypeDef | FuncPtrFactory;
  /** Number of elements. */
  readonly length: number;
  /** Python ctypes alias for the element type. */
  readonly _type_: AnyType | StructureClass | ArrayTypeDef | PointerTypeDef | FuncPtrFactory;
  /** Python ctypes alias for the element count. */
  readonly _length_: number;
  /** Python 3.14 `T.__pointer_type__`: the type `POINTER(T)` returns (undefined before the first `POINTER(T)`). */
  __pointer_type__?: PointerTypeDef<ArrayTypeDef<E>>;
  /** @internal */
  readonly _isArrayType: true;
  /**
   * CPython `from_param`: an instance of this array type (or an object whose
   * `_as_parameter_` is one) is returned; other values throw `TypeError`
   * `expected <name> instance instead of <type>`.
   */
  from_param(value: unknown): ArrayInstance<E>;

  /** Total size in bytes (elementSize * length). */
  getSize(): number;
  /** Number of elements. */
  getLength(): number;
  /** Element alignment. */
  getAlignment(): number;
  /**
   * Create a new array, optionally initialized with values (a string writes
   * its char codes). Returns a Proxy with index access.
   */
  create(values?: ReadonlyArray<ArrayElementArg<E>> | string): ArrayInstance<E>;
  /** Wrap an existing buffer as an array with index access. */
  wrap(buffer: Buffer): ArrayInstance<E>;
  /**
   * Array sharing the memory of `source` from `offset` (Python:
   * `(c_int * 3).from_buffer(source, offset)`). A negative offset throws
   * `RangeError` `offset cannot be negative`, a short source `RangeError`
   * `Buffer size too small (N instead of at least M bytes)`.
   */
  from_buffer(source: ArrayBufferView | { readonly _buffer: Buffer }, offset?: BufferOffset): ArrayInstance<E>;
  /** Array with a copy of the bytes of `source` from `offset` (Python: `from_buffer_copy`). */
  from_buffer_copy(source: ArrayBufferView | { readonly _buffer: Buffer } | ReadonlyMemoryView, offset?: BufferOffset): ArrayInstance<E>;
  /**
   * Array on the memory at `address` (Python: `(c_int * 3).from_address(address)`).
   * Its `_buffer` is a Buffer over that memory, as Python's
   * `memoryview((c_char * n).from_address(address))`; where
   * {@link EXTERNAL_BUFFERS} is `false` it is a copy kept in sync by the
   * array's element accesses.
   */
  from_address(address: bigint | number): ArrayInstance<E>;
  /**
   * Array on the exported variable `name` (Python: `(c_int * 3).in_dll(lib, name)`).
   * A missing symbol throws `RangeError` `symbol 'name' not found`.
   */
  in_dll(library: CDLL | Library, name: string): ArrayInstance<E>;
}

/**
 * Proxy interface for array index access and iteration.
 * @category Structures
 */
export interface ArrayProxy<T = any> extends Pick<
  T[],
  keyof T[] &
    (
      | "at"
      | "copyWithin"
      | "entries"
      | "every"
      | "fill"
      | "filter"
      | "find"
      | "findIndex"
      | "findLast"
      | "findLastIndex"
      | "forEach"
      | "includes"
      | "indexOf"
      | "join"
      | "keys"
      | "lastIndexOf"
      | "map"
      | "reduce"
      | "reduceRight"
      | "reverse"
      | "slice"
      | "some"
      | "sort"
      | "toLocaleString"
      | "toReversed"
      | "toSorted"
      | "values"
      | "with"
    )
> {
  [index: number]: T;
  [Symbol.iterator](): Iterator<T>;
  /** Number of elements (Python `len(arr)`); the size in bytes is `byteLength`. */
  readonly length: number;
  /** The element type (Python: the class attribute `_type_` through the instance). */
  readonly _type_: any;
  /** The element count (Python: the class attribute `_length_` through the instance). */
  readonly _length_: number;
  /** The elements, for `JSON.stringify`. */
  toJSON(): T[];
  /**
   * The Buffer of the array: for an array on native memory
   * ({@link ArrayTypeDef.from_address}) a Buffer over that memory, as
   * Python's `memoryview()` (a copy where {@link EXTERNAL_BUFFERS} is `false`).
   */
  readonly _buffer: Buffer;
}

/**
 * Options for struct creation.
 * @category Structures
 */
export interface StructOptions {
  /** If `true`, disables padding between fields (as `pack: 1`). */
  packed?: boolean;
  /** Maximum field alignment in bytes, as Python's `_pack_`. */
  pack?: number | boolean | bigint | string | null;
  /** Bit field layout, as Python's `_layout_` (`"ms"` with `pack`, otherwise the platform's). */
  layout?: "gcc-sysv" | "ms";
  /** Minimum alignment in bytes, as Python's `_align_` (a boolean or BigInt is a Python int; `0` means `1`). */
  align?: number | boolean | bigint;
  /** If `true`, stores multi-byte fields in non-native (swapped) byte order. */
  swapped?: boolean;
}

/**
 * Wrapper for anonymous fields in structs/unions.
 * @category Structures
 */
export interface AnonymousField {
  type: StructDef;
  anonymous: true;
}

// =============================================================================
// Pointers
// =============================================================================

/**
 * A pointer instance created by {@link PointerTypeDef.create}, {@link PointerTypeDef.fromBuffer},
 * or {@link PointerTypeDef.fromAddress}.
 *
 * Supports Python ctypes-compatible `.contents` property and C-like `[index]` pointer arithmetic.
 *
 * @example
 * ```javascript
 * const IntPtr = POINTER(c_int32);
 * const p = IntPtr.fromBuffer(buf);
 * console.log(p.contents.value);  // dereferenced value (like *p in C)
 * console.log(p[0]);        // same as p.contents
 * console.log(p[5]);        // pointer arithmetic (like p[5] in C)
 * ```
 *
 * @example Access a native array via pointer from a struct field
 * ```javascript
 * // When a struct has a c_void_p field pointing to an array of structs:
 * const pValues = POINTER(ADSVALUE).fromAddress(col.pADsValues);
 * for (let i = 0; i < col.dwNumValues; i++) {
 *   console.log(pValues[i].dwType);  // struct view at pValues + i * sizeof(ADSVALUE)
 * }
 * ```
 *
 * @category Pointers
 */
export interface PointerInstance<T = any> {
  /** The pointer type definition this instance was created from. */
  readonly _pointerType: PointerTypeDef<T>;
  /** The base type this pointer points to. */
  readonly _baseType: AnyType | StructDef;
  /** Python `pointer(x)._type_`: the pointee type of the pointer's class (undefined while incomplete). */
  readonly _type_: T;
  /** Size of the pointed-to type in bytes. */
  readonly _baseSize: number;

  /** Raw memory address as BigInt. */
  readonly address: bigint;

  /**
   * The pointed object, as Python's `p.contents`: a live instance on the
   * pointed memory (`p.contents.value` for simple types, `p.contents.x` for
   * structures). Assigning any ctypes instance re-points the pointer to it
   * (a pointer through its own slot), whatever its type, as Python; assigning
   * a plain value writes it.
   *
   * @example
   * ```javascript
   * const p = POINTER(c_int32).fromBuffer(buf);
   * console.log(p.contents.value);  // read value
   * p.contents = 42;                // write value
   * p.contents = new c_int32(7);    // re-point
   * ```
   */
  get contents(): PointerContents<T>;
  set contents(value: ContentsArg<T>);

  /** The underlying buffer (if created from a buffer), or null. */
  readonly _buffer: Buffer | null;

  /** Alias for the contents getter. */
  deref(): PointerContents<T>;

  /**
   * Set pointer to a new target (buffer, ctypes instance, pointer, address, or null).
   */
  set(value: Buffer | bigint | number | null | { readonly _buffer: Buffer } | PointerInstance): void;

  /** Check if this is a NULL pointer. */
  readonly isNull: boolean;

  /** Get pointer as an 8-byte buffer containing the address. */
  toBuffer(): Buffer;

  toString(): string;

  /**
   * Pointer arithmetic — access elements at offset from the pointer.
   *
   * `p[i]` reads `sizeof(baseType)` bytes at `address + i * sizeof(baseType)`,
   * exactly like C pointer indexing.
   *
   * @example
   * ```javascript
   * const arr = POINTER(c_int32).fromAddress(arrayAddr);
   * arr[0]       // first element
   * arr[5]       // sixth element
   * arr[2] = 99; // write to third element
   * ```
   */
  [index: number]: PointerValue<T>;

  /**
   * Return a new pointer offset by `n` elements (not bytes), matching C's
   * `ptr + n`. The pointer keeps the same element type.
   */
  add(n: number): PointerInstance<T>;

  /**
   * Read `end - start` consecutive elements into a JS array, analogous to
   * Python's `p[start:end]` on a POINTER(T); a string for `c_char` / `c_wchar`
   * (Python: bytes / str).
   */
  slice(this: PointerInstance<SimpleCDataConstructor<"char">> | PointerInstance<SimpleCDataConstructor<"wchar">>, start: number, end: number): string;
  slice(start: number, end: number): PointerValue<T>[];
}

/**
 * A pointer type created by {@link POINTER}.
 *
 * @example
 * ```javascript
 * const IntPtr = POINTER(c_int32);
 *
 * // From existing buffer
 * const p = IntPtr.fromBuffer(buf);
 * console.log(p.contents.value);  // 42
 * console.log(p[0]);        // 42
 *
 * // From raw address (e.g., from a struct's c_void_p field)
 * const pValues = POINTER(MyStruct).fromAddress(someStruct.pData);
 * console.log(pValues[0].field1);
 * ```
 *
 * @category Pointers
 */
export interface PointerTypeDef<T = any> {
  /**
   * Python `LP()` / `LP(obj)`: a NULL pointer, or a pointer to a ctypes
   * instance (a pointer instance is pointed at through its slot).
   * `p instanceof LP` holds for the instances of this type. The type can also
   * be called without `new` (`LP(obj)`); only the construct signature is
   * declared, so that `[POINTER(T)]` keeps the inference of callback argument types.
   */
  new (value?: PointerConstructTarget): PointerInstance<T>;
  /** Python type name (`LP_c_int32`). */
  readonly name: string;
  readonly prototype: PointerInstance<T>;
  /**
   * Python `Pointer.from_param`: `null`, a compatible pointer or array,
   * `byref()` of a compatible instance, or an instance of the pointee type
   * (passed by reference); otherwise a TypeError.
   */
  from_param(value: unknown): unknown;
  /** The resolved base type, including for lazy pointer declarations; `null` for an incomplete `POINTER('Name')` type. */
  readonly _pointerTo: T;
  /** Python ctypes alias for the resolved base type (undefined for an incomplete type). */
  readonly _type_: T;
  /**
   * Python `P.set_type(T)`: completes an incomplete `POINTER('Name')` type,
   * or retargets this pointer type (its existing pointers included).
   * `T.__pointer_type__` is set only when T has none. A value that is not a
   * ctypes type is a TypeError (`_type_ must be a type`).
   */
  set_type(type: Exclude<AnyType, number> | StructureClass | ArrayTypeDef | PointerTypeDef): void;
  /** Python 3.14 `T.__pointer_type__`: the type `POINTER(T)` returns for this pointer type (undefined before the first one). */
  __pointer_type__?: PointerTypeDef<PointerTypeDef<T>>;
  /** Size of the pointed-to type. */
  readonly _baseSize: number;
  /** Pointer size (always 8 on 64-bit). */
  readonly size: number;

  /**
   * Create a pointer: NULL without an argument (or with `null`), to a ctypes
   * instance or Buffer, or to a raw address (Number/BigInt, a Node extension
   * kept from 2.x; Python's constructor takes no address).
   *
   * @example
   * ```javascript
   * const p = POINTER(c_int32).create();
   * console.log(p.isNull);  // true
   * const q = POINTER(c_int32).create(0x1000n); // q.address === 0x1000n
   * ```
   */
  create(value?: PointerTargetInstance | bigint | number | null): PointerInstance<T>;

  /**
   * Create a pointer from an existing buffer (points to that buffer's memory).
   *
   * @param targetBuf - Buffer to point to
   *
   * @example
   * ```javascript
   * const buf = Buffer.alloc(4);
   * buf.writeInt32LE(42, 0);
   * const p = POINTER(c_int32).fromBuffer(buf);
   * console.log(p.contents.value);  // 42
   * ```
   */
  fromBuffer(targetBuf: Buffer): PointerInstance<T>;

  /**
   * Create a pointer from a raw memory address.
   *
   * Use this to create typed access to native memory, especially useful with
   * `c_void_p` struct fields that point to arrays of structs.
   *
   * @param address - Memory address as BigInt or number
   *
   * @example
   * ```javascript
   * // Access array of structs from a c_void_p field
   * const pValues = POINTER(ADSVALUE).fromAddress(col.pADsValues);
   * for (let i = 0; i < col.dwNumValues; i++) {
   *   console.log(pValues[i].dwType);
   * }
   * ```
   */
  fromAddress(address: bigint | number): PointerInstance<T>;

  /**
   * Python `POINTER(T).from_buffer(source, offset)`: a pointer whose own slot
   * (the `void *` value) is the memory of `source` at `offset`, so writing
   * `.contents` updates `source` (unlike {@link fromBuffer}, which points *to*
   * the Buffer). A short source throws `RangeError`
   * `Buffer size too small (N instead of at least M bytes)`.
   */
  from_buffer(source: ArrayBufferView | { readonly _buffer: Buffer }, offset?: number | boolean): PointerInstance<T>;
  /** Python `POINTER(T).from_buffer_copy(source, offset)`: a pointer whose slot is a copy of the pointer value in `source`. */
  from_buffer_copy(source: ArrayBufferView | { readonly _buffer: Buffer } | ReadonlyMemoryView, offset?: number | boolean): PointerInstance<T>;
  /**
   * Python `POINTER(T).from_address(address)`: the pointer stored at
   * `address` (unlike {@link fromAddress}, which points *to* `address`).
   */
  from_address(address: bigint | number): PointerInstance<T>;
  /**
   * Python `POINTER(T).in_dll(lib, name)`: the exported pointer variable
   * `name`. A missing symbol throws `RangeError` `symbol 'name' not found`.
   */
  in_dll(library: CDLL | Library, name: string): PointerInstance<T>;

  /**
   * @deprecated Use pointer instance `.contents` instead.
   * Legacy API: Dereferences a pointer buffer.
   */
  deref(ptrBuf: Buffer): bigint | null;

  /**
   * @deprecated Use pointer instance `.set()` instead.
   * Legacy API: Sets pointer buffer value.
   */
  set(ptrBuf: Buffer, value: Buffer | bigint): void;

  toString(): string;
}

/** A ctypes instance a pointer can point to (Python `POINTER(T)(obj)`). A raw Buffer is rejected, as in Python. */
type PointerConstructTarget = SimpleCDataInstance | CDataAggregate<any> | ArrayInstance | PointerInstance | CharBuffer | WideBuffer;

/** A ctypes instance a pointer can point to, or a Buffer (Node: `create()` only). */
type PointerTargetInstance = Buffer | PointerConstructTarget;

// =============================================================================
// Native Struct/Array Types
// =============================================================================

/**
 * Low-level native struct type. Prefer {@link Structure} for most use cases.
 * Mutable only until captured by a field, array, prepared function/callback
 * signature or native value. Finalization includes nested descriptors.
 * Create a new descriptor rather than modifying a finalized layout.
 * @category Structures
 */
export class StructType {
  constructor(options?: { union?: boolean; alignment?: number; memoryClass?: boolean });
  /** Append a field while the builder is open. An optional packed alignment must not exceed the natural field alignment. */
  addField(name: string, type: number | StructType | ArrayType | { readonly _native: ArrayType }, options?: { anonymous?: boolean; alignment?: number }): this;
  /** Query without finalizing an unused builder. */
  getSize(): number;
  /** Query without finalizing an unused builder. */
  getAlignment(): number;
  /** Materialize a value and finalize its layout. */
  create(values?: Record<string, unknown>): Record<string, unknown> & { readonly _buffer: Buffer };
  read(buffer: Buffer): Record<string, any>;
  toObject(source: Buffer | { readonly _buffer: Buffer }): Record<string, unknown>;
}

/**
 * Low-level native array type. Prefer {@link array} for most use cases.
 * Captures and finalizes an aggregate element's layout, including at length zero.
 * @category Structures
 */
export class ArrayType {
  constructor(elementType: number | StructType, count: number);
  getSize(): number;
  getLength(): number;
  getAlignment(): number;
  create(values?: any[]): Buffer;
}

/**
 * Abstract base of the array types (Python `ctypes.Array`; not the native
 * {@link ArrayType}). Importing it as `Array` shadows the global `Array` in
 * that module (`import { Array as CArray } from "node-ctypes"` avoids it).
 *
 * `class T extends Array { static _type_ = c_int; static _length_ = 13 }` is
 * an array type with the layout of `ARRAY(c_int, 13)`, built when the class is
 * first used (CPython: when it is defined): then a missing `_length_` /
 * `_type_` throws `AttributeError` `class must define a '_length_' attribute`,
 * a non-integer `_length_` `TypeError`, a negative or unsafe one `RangeError`.
 * `new T(...elements)` returns its array instance (`instanceof T`, the
 * methods of T). `x instanceof Array` holds for every ctypes array; the base
 * itself has no instances (`TypeError` `abstract class`).
 * @category Structures
 */
declare class CArray {
  constructor(...values: any[]);
  [index: number]: any;
  /** Number of elements. */
  readonly length: number;
  readonly _type_: any;
  readonly _length_: number;
  readonly _buffer: Buffer;
  static from_param(value: unknown): any;
  static from_buffer(source: ArrayBufferView | { readonly _buffer: Buffer }, offset?: BufferOffset): any;
  static from_buffer_copy(source: ArrayBufferView | { readonly _buffer: Buffer } | ReadonlyMemoryView, offset?: BufferOffset): any;
  static from_address(address: bigint | number): any;
  static in_dll(library: CDLL | Library, name: string): any;
  /** Python 3.14 `T.__pointer_type__`: the type `POINTER(T)` returns (undefined before the first `POINTER(T)`). */
  static __pointer_type__?: PointerTypeDef<any>;
}
export { CArray as Array };

/**
 * Base class for Python-like struct definitions.
 *
 * Subclasses define fields via `static _fields_`. Field access is transparent —
 * `point.x` reads directly from the underlying buffer.
 *
 * `CDataAggregate` itself is the abstract base of `Structure` and `Union`: it
 * has no layout, so constructing it (or a direct subclass) and its layout
 * statics (`size`, `alignment`, `fields`, `create`, `toObject`, `from_buffer`,
 * `from_buffer_copy`, `from_address`, `in_dll`) throw `TypeError`
 * `abstract class`. Use it for `instanceof` checks; extend `Structure` or `Union`.
 *
 * Python equivalent: `ctypes.Structure`
 *
 * @example
 * ```javascript
 * import { Structure, c_int } from 'node-ctypes';
 *
 * class Point extends Structure {
 *     static _fields_ = [["x", c_int], ["y", c_int]];
 * }
 *
 * const p = new Point(10, 20);
 * console.log(p.x, p.y);  // 10 20
 *
 * // Nested structs
 * class Rect extends Structure {
 *     static _fields_ = [["topLeft", Point], ["bottomRight", Point]];
 * }
 * ```
 *
 * @category Structures
 */
export abstract class CDataAggregate<F extends Record<string, FieldSpec> = Record<string, any>> {
  /**
   * Create a new instance.
   * @param args - Positional values matching field order (a single Buffer is
   *   a positional value too, not the memory: use `from_buffer` / `create(buffer)`),
   *   or a single object with field names as keys
   */
  constructor(...args: any[]);

  /**
   * Field definitions. Array of `[name, type]` tuples, or `[name, type, bits]` for bit fields.
   *
   * @example
   * ```javascript
   * static _fields_ = [
   *     ["x", c_int],
   *     ["y", c_int],
   *     ["flags", c_uint32, 3],  // 3-bit bit field
   * ];
   * ```
   */
  static _fields_?: ReadonlyArray<FieldEntry> | Record<string, FieldSpec>;

  /**
   * Maximum field alignment in bytes, as Python's `_pack_` (`1` = no padding).
   * `true` is accepted as `1`.
   */
  static _pack_?: number | boolean | bigint | string | null;

  /**
   * Bit field layout, as Python's `_layout_`: `"gcc-sysv"` (default except on
   * Windows) or `"ms"` (default on Windows and with `_pack_`).
   */
  static _layout_?: "gcc-sysv" | "ms";

  /** Minimum alignment in bytes, as Python's `_align_` (a boolean or BigInt is a Python int; `0` means `1`). */
  static _align_?: number | boolean | bigint;

  /**
   * List of field names whose members are promoted to the parent struct.
   *
   * Python equivalent: `_anonymous_`
   */
  static _anonymous_?: ReadonlyArray<string>;

  /**
   * Declaring `_abstract_` (any value, as in CPython) makes the class
   * abstract: construction, `from_buffer`, `from_buffer_copy`, `from_address`
   * and `in_dll` throw `TypeError` `abstract class`. Not inherited.
   */
  static _abstract_?: unknown;

  /**
   * Python 3.14 `T.__pointer_type__`: the type {@link POINTER}(T) returns,
   * set by the first `POINTER(T)` (undefined before, not inherited by
   * subclasses). Writable and deletable.
   */
  static __pointer_type__?: PointerTypeDef<any>;

  /** Size in bytes (Python: `sizeof(cls)`). */
  static readonly size: number;

  /** Alignment in bytes (Python: `alignment(cls)`). */
  static readonly alignment: number;

  /** Field descriptors, in layout order. */
  static readonly fields: FieldDef[];

  /** Create instance with optional initial values, or over a copy-free view of a Buffer. */
  static create<ThisT extends CDataAggregate<any>>(this: new (...args: any[]) => ThisT, values?: AggregateFieldsInput<ThisT> | Buffer): ThisT;

  /** Convert a buffer or instance to a plain object. */
  static toObject<ThisT extends CDataAggregate<any>>(this: new (...args: any[]) => ThisT, bufOrInstance: Buffer | ThisT): InstanceFields<ThisT>;

  /**
   * Create an instance that aliases memory inside an existing Buffer.
   * Writes through the instance propagate to the source Buffer.
   *
   * Python ctypes parity: `Structure.from_buffer(source, offset=0)`.
   */
  static from_buffer<ThisT extends CDataAggregate<any>>(this: new (...args: any[]) => ThisT, source: ArrayBufferView | { _buffer: Buffer }, offset?: BufferOffset): ThisT;

  /**
   * Create an instance whose buffer is an independent copy of the source bytes.
   *
   * Python ctypes parity: `Structure.from_buffer_copy(source, offset=0)`.
   */
  static from_buffer_copy<ThisT extends CDataAggregate<any>>(this: new (...args: any[]) => ThisT, source: ArrayBufferView | { _buffer: Buffer } | ReadonlyMemoryView, offset?: BufferOffset): ThisT;

  /**
   * Create an instance that views raw memory at `address`. Caller is
   * responsible for ensuring the memory stays valid and is at least
   * `sizeof(this)` bytes.
   *
   * Python ctypes parity: `Structure.from_address(address)`.
   */
  static from_address<ThisT extends CDataAggregate<any>>(this: new (...args: any[]) => ThisT, address: bigint | number): ThisT;

  /**
   * Bind the Structure to an exported global variable in a shared library.
   * Reads/writes through the returned instance go to/from the DLL's memory.
   *
   * Python ctypes parity: `Structure.in_dll(library, name)`; a missing
   * symbol is a RangeError (Python ValueError: "symbol 'name' not found" on
   * Windows, the `dlerror()` text on Linux and macOS).
   */
  static in_dll<ThisT extends CDataAggregate<any>>(this: new (...args: any[]) => ThisT, library: CDLL | Library, name: string): ThisT;
  /** Default CPython-compatible parameter adapter hook (`Structure.from_param`). */
  static from_param<ThisT extends CDataAggregate<any>>(this: new (...args: any[]) => ThisT, value: ThisT | { readonly _as_parameter_: ThisT }): ThisT;

  /** The underlying memory buffer. Passed automatically to native functions. */
  _buffer: Buffer;

  /** The struct definition metadata. */
  _structDef: StructDef;

  /** Read a field value by name. */
  get<K extends keyof F & string>(fieldName: K): FieldsToInstance<F>[K];

  /** Write a field value by name. */
  set<K extends keyof F & string>(fieldName: K, value: FieldsToInstance<F>[K]): void;

  /** Convert all fields to a plain JavaScript object (snapshot). */
  toObject(): FieldsToInstance<F>;

  /** The fields, for `JSON.stringify` (same as {@link toObject}). */
  toJSON(): FieldsToInstance<F>;

  /** Fields: accessors of the class (not own properties, as in Python). */
  [field: string]: any;
}

/** Field values of a Structure / Union instance type. */
type InstanceFields<T> = T extends CDataAggregate<infer G> ? FieldsToInstance<G> : Record<string, any>;

/**
 * Base class for Python-like struct definitions.
 *
 * As a function parameter (struct by value), only an instance of the class
 * (or a subclass), a plain object of field values (Node extension) or a
 * `from_param` result is accepted: raw memory, arrays and other C data are an
 * ArgumentError, as in Python.
 *
 * Python equivalent: `ctypes.Structure`
 *
 * @category Structures
 */
export class Structure<F extends Record<string, FieldSpec> = Record<string, any>> extends CDataAggregate<F> {}

/**
 * Base class for Python-like union definitions.
 *
 * All fields share the same memory. The size equals the largest field.
 *
 * Python equivalent: `ctypes.Union`
 *
 * @example
 * ```javascript
 * import { Union, c_int, c_float } from 'node-ctypes';
 *
 * class IntOrFloat extends Union {
 *     static _fields_ = [["i", c_int], ["f", c_float]];
 * }
 *
 * const u = new IntOrFloat();
 * u.f = 3.14;
 * console.log(u.i);  // bit pattern of 3.14 as integer
 * ```
 *
 * @category Structures
 */
export class Union<F extends Record<string, FieldSpec> = Record<string, any>> extends CDataAggregate<F> {}

/**
 * Structure subclass that lays out scalar fields in big-endian byte order.
 *
 * Scalar primitive fields (int*, uint*, float, double, size_t/ssize_t, wchar)
 * are byte-swapped transparently on read/write. 1-byte fields (int8, uint8,
 * bool, char) and pointers keep native layout. Bitfields follow the
 * underlying integer's endianness and currently match Python's LE layout.
 *
 * Python equivalent: `ctypes.BigEndianStructure`
 *
 * @example
 * ```javascript
 * class NetHeader extends BigEndianStructure {
 *   static _fields_ = [
 *     ['magic', c_uint32],
 *     ['length', c_uint32],
 *   ];
 * }
 * const h = new NetHeader();
 * h.magic = 0x12345678;   // stored as 12 34 56 78 on the wire
 * ```
 *
 * @category Structures
 */
export class BigEndianStructure<F extends Record<string, FieldSpec> = Record<string, any>> extends Structure<F> {}

/**
 * Structure subclass with explicit little-endian layout. On the LE hosts we
 * officially support this is identical to plain {@link Structure}; it exists
 * for API symmetry with {@link BigEndianStructure} and to document intent.
 *
 * Python equivalent: `ctypes.LittleEndianStructure`
 *
 * @category Structures
 */
export class LittleEndianStructure<F extends Record<string, FieldSpec> = Record<string, any>> extends Structure<F> {}

/**
 * Union subclass with big-endian primitive fields.
 *
 * Python equivalent: `ctypes.BigEndianUnion`
 *
 * @category Structures
 */
export class BigEndianUnion<F extends Record<string, FieldSpec> = Record<string, any>> extends Union<F> {}

/**
 * Union subclass with explicit little-endian layout (same as plain {@link Union}
 * on LE hosts).
 *
 * Python equivalent: `ctypes.LittleEndianUnion`
 *
 * @category Structures
 */
export class LittleEndianUnion<F extends Record<string, FieldSpec> = Record<string, any>> extends Union<F> {}

// =============================================================================
// Functions
// =============================================================================

/**
 * Load a shared library at the lowest level.
 *
 * For most use cases, prefer {@link CDLL} or {@link WinDLL}.
 *
 * @param path - Library path, or `null` for the current process
 * @returns A {@link Library} handle
 *
 * @category Library Loading
 */
export function load(path: string | null): Library;

/**
 * Create a callback that can be passed to native functions.
 *
 * The callback runs on the main thread. For thread-safe callbacks,
 * use {@link threadSafeCallback}.
 *
 * **Important:** Call `.release()` when the callback is no longer needed.
 *
 * Python equivalent: `ctypes.CFUNCTYPE(...)(func)`
 *
 * @param fn - JavaScript function to wrap
 * @param returnType - Return type of the callback
 * @param argTypes - Argument types
 * @returns A wrapper with a `.pointer` property and `.release()` method
 *
 * @example
 * ```javascript
 * import { callback, c_int32, c_void_p, readValue } from 'node-ctypes';
 *
 * const compare = callback(
 *     (a, b) => readValue(a, c_int32) - readValue(b, c_int32),
 *     c_int32, [c_void_p, c_void_p]
 * );
 * // Pass compare.pointer to qsort, etc.
 * compare.release();
 * ```
 *
 * @category Callbacks
 */
type CallbackRestype = SimpleCDataConstructor | number | null;
type NodeCallbackRestype = CallbackRestype | StructureClass | StructDef | StructType;
type CallbackArgs<T extends readonly FFIType[]> = { -readonly [K in keyof T]: JsFromCType<T[K]> };
/** Results a `c_char_p` / `c_wchar_p` / `c_void_p` callback may return (CPython setfunc): no ctypes instances or memory views. */
type PointerCallbackResult<Tag extends string> = Tag extends "string" ? string | Buffer | bigint | number | boolean | null : Tag extends "wstring" ? string | bigint | number | boolean | null : bigint | number | boolean | null;
type CallbackResult<T> = T extends null | SimpleCDataConstructor<"void">
  ? void
  : // Pointer targets first: checking a pointer type against StructureClass would recurse.
    T extends PointerTypeDef | FuncPtrFactory
    ? never
    : T extends StructureClass | StructDef | StructType | ArrayTypeDef
      ? never
      : T extends SimpleCDataConstructor<infer Tag>
        ? Tag extends "string" | "wstring" | "pointer"
          ? PointerCallbackResult<Tag>
          : JsArgFromTag<Tag> | InstanceType<T>
        : JsArgFromCType<T>;

type NodeCallbackResult<T> = T extends PointerTypeDef | FuncPtrFactory | ArrayTypeDef
  ? never
  : T extends StructType
    ? ArrayBuffer | ArrayBufferView | ReturnType<StructType["create"]>
    : T extends StructureClass
      ? InstanceType<T> | AggregateFieldsInput<InstanceType<T>>
      : T extends StructDef<infer F>
        ? StructBuffer<F> | FieldsInput<F> | ArrayBuffer | ArrayBufferView
        : CallbackResult<T>;

export function callback<TRet extends NodeCallbackRestype, const TArgs extends readonly FFIType[] = readonly []>(
  fn: (...args: CallbackArgs<TArgs>) => NodeCallbackResult<TRet>,
  returnType: TRet,
  argTypes?: TArgs,
  options?: FunctionOptions["abi"] | CallbackOptions,
): CallbackWrapper;

export interface CallbackPoolStats {
  capacity: number;
  active: number;
  reserved: number;
  retiring: number;
  inFlight: number;
  free: number;
}

export function getCallbackPoolStats(): CallbackPoolStats;

/**
 * Options of {@link callback}: the ABI, and Python's `use_errno` /
 * `use_last_error` (the trampoline swaps `errno` / `GetLastError()` with the
 * ctypes-private copies around the function, as CPython's callbacks do).
 * @category Callbacks
 */
export interface CallbackOptions {
  abi?: FunctionOptions["abi"];
  use_errno?: boolean;
  use_last_error?: boolean;
}

/**
 * Create a thread-safe callback that can be invoked from any thread.
 *
 * **Important:** Call `.release()` when the callback is no longer needed.
 * Like a timer, it keeps the Node.js event loop alive until released, unless
 * `.unref()` is called.
 *
 * **Deadlock warning:** a call from another thread waits for the JavaScript
 * thread to run the function. A *synchronous* FFI call on the JavaScript
 * thread that waits for that other thread (for example `WaitForSingleObject`
 * or `pthread_join` on it) therefore never returns while the callback is
 * pending. Wait through {@link FFIFunction.callAsync} or an {@link Executor}
 * (`callOn`) instead, so the JavaScript thread stays free to deliver the
 * callback. While the Node.js environment is being torn down (process exit,
 * `worker.terminate()`), an invocation does not wait: it returns zero (the
 * default value of the result type) and records an error.
 *
 * @param fn - JavaScript function to wrap
 * @param returnType - Return type of the callback
 * @param argTypes - Argument types
 *
 * @category Callbacks
 */
export function threadSafeCallback<TRet extends NodeCallbackRestype, const TArgs extends readonly FFIType[] = readonly []>(
  fn: (...args: CallbackArgs<TArgs>) => NodeCallbackResult<TRet>,
  returnType: TRet,
  argTypes?: TArgs,
  options?: FunctionOptions["abi"] | ThreadSafeCallbackOptions,
): ThreadSafeCallbackWrapper;

/**
 * Create a function pointer type with cdecl calling convention.
 *
 * Returns a factory that takes a BigInt address and returns a callable function.
 * Used for COM vtable dispatch and other scenarios with runtime function pointers.
 *
 * Python equivalent: `ctypes.CFUNCTYPE`
 *
 * @param restype - Return type
 * @param argtypes - Argument types
 * @returns A factory function: `(address: bigint) => callable`
 *
 * @example
 * ```javascript
 * import { CDLL, CFUNCTYPE, c_size_t, c_char_p } from 'node-ctypes';
 *
 * const libc = new CDLL('msvcrt.dll');
 * const addr = libc.symbol('strlen');
 * const StrlenType = CFUNCTYPE(c_size_t, c_char_p);
 * const strlen = StrlenType(addr);
 * console.log(strlen('Hello'));  // 5n
 * ```
 *
 * @category Callbacks
 */
/**
 * Single entry in a paramflags array: describes direction (in/out), parameter
 * name, and optional default value for that slot.
 *
 * Python ctypes parity: the tuple form `(flag, name[, default])` used with
 * `prototype((name, lib), paramflags)`.
 *
 * @category Function Pointers
 */
export interface ParamFlag {
  /**
   * OUT allocates the pointee of a `POINTER(T)` or array argtype (or passes
   * its `default`; `c_void_p` / `c_char_p` / `c_wchar_p` need one) and returns
   * it through `__ctypes_from_outparam__`; INOUT (any argtype) uses and
   * returns the supplied instance.
   */
  dir: "in" | "out" | "inout";
  /** Parameter name, used for the named-call form `fn({ name: value, ... })`. */
  name: string;
  /**
   * Optional default value: applied when the caller omits this `in` param;
   * for an `out` param, the C data passed to the function and returned.
   */
  default?: any;
}

/**
 * Factory returned by {@link CFUNCTYPE} / {@link WINFUNCTYPE}.
 *
 * @category Function Pointers
 */
export interface FuncPtrFactory<TRet extends FFIType | null = FFIType | null, TArgs extends readonly FFIType[] = readonly FFIType[]> {
  /**
   * Call with a raw address to produce a caller. Without an argument, or with
   * `0`/`0n`, it is a NULL function pointer (`address` `0n`, as Python's
   * `P()`); calling it throws `Error` `exception: access violation writing
   * 0x0000000000000000` (or rejects for `callAsync`/`callOn`). `P(null)` is a
   * TypeError, as in Python.
   */
  (address?: bigint | number): TypedFFIFunction<TArgs, TRet>;
  new (address?: bigint | number): TypedFFIFunction<TArgs, TRet>;
  /**
   * Call with a JS function to produce a directly callable, typed C callback,
   * usable as an argument or struct field. Keep it referenced while C may
   * call it; `release()` frees it. As in Python, a prototype whose restype
   * is a `POINTER`, a function pointer, a structure or an array cannot make
   * callbacks (TypeError `invalid result type for callback function`).
   */
  (fn: (...args: CallbackArgs<TArgs>) => CallbackResult<TRet>): CallableCallback<TArgs, TRet>;
  new (fn: (...args: CallbackArgs<TArgs>) => CallbackResult<TRet>): CallableCallback<TArgs, TRet>;
  /**
   * Bind an exported function of a library, optionally with paramflags.
   * Python: `prototype((name, dll))` / `prototype((name, dll), paramflags)`.
   */
  (spec: readonly [name: string, library: CDLL]): TypedFFIFunction<TArgs, TRet>;
  (spec: readonly [name: string, library: CDLL], paramflags: ReadonlyArray<ParamFlag | readonly [flag: number, name?: string, defaultValue?: any]>): FFIFunction;
  /**
   * Bind a COM vtable slot by index (`prototype(vtblIndex, name[, paramflags[, iid]])`),
   * Windows only (a TypeError elsewhere, as in Python). Each call takes the
   * interface as its first argument: a ctypes instance holding the interface
   * pointer (a POINTER instance, `c_void_p`, a Structure, a Buffer), not a
   * number, BigInt or `byref()`.
   */
  (vtblIndex: number | bigint, name: string, paramflags?: ReadonlyArray<ParamFlag | readonly [flag: number, name?: string, defaultValue?: any]> | null, iid?: unknown): FFIFunction;

  /** Shared metadata; assigning it does not recompile the captured signature. */
  restype: FFIType | null;
  /** Shared metadata; mutating it does not recompile the captured signature. */
  argtypes: FFIType[];
  readonly _isFuncPtr: true;

  /**
   * Bind the factory to a library export with Python-style paramflags.
   * Out params are allocated automatically and returned alone (one value or
   * an array). Returning the original `args` from errcheck keeps this behavior.
   * `callAsync()` uses the same output processing and per-call hook snapshot.
   *
   * Python ctypes parity: `prototype((name, lib), paramflags)`.
   *
   * @example
   * ```javascript
   * const proto = WINFUNCTYPE(DWORD, HWND, LPDWORD);
   * const fn = proto.bind(user32, "GetWindowThreadProcessId", [
   *   { dir: "in", name: "hWnd" },
   *   { dir: "out", name: "pid" },
   * ]);
   * const pid = fn(hwnd);                  // positional; thread ID is discarded
   * const pid2 = fn({ hWnd: hwnd });        // named
   * const pid3 = await fn.callAsync(hwnd);  // async, same output processing
   * ```
   */
  bind(library: CDLL, symbolName: string, paramflags: ReadonlyArray<ParamFlag | readonly [flag: number, name?: string, defaultValue?: any]>): FFIFunction;
  /**
   * CPython `from_param`: an instance of this prototype (or an object whose
   * `_as_parameter_` is one) is returned; other values throw `TypeError`
   * `expected CFunctionType instance instead of <type>`.
   */
  from_param(value: unknown): TypedFFIFunction<TArgs, TRet>;
  /**
   * Python `Prototype.in_dll(lib, name)`: a function pointer read once from
   * the exported variable `name` (a global function pointer). A missing
   * symbol throws `RangeError` `symbol 'name' not found`.
   */
  in_dll(library: CDLL | Library, name: string): TypedFFIFunction<TArgs, TRet>;
}

/**
 * Trailing options of {@link CFUNCTYPE} / {@link WINFUNCTYPE}, as Python's
 * `use_errno` / `use_last_error`: a call swaps `errno` / `GetLastError()`
 * with the thread's ctypes-private copies ({@link get_errno},
 * {@link get_last_error}) around the C function; a callback made from the
 * prototype swaps them around the JavaScript function.
 * @category Function Pointers
 */
export interface FuncPtrOptions {
  use_errno?: boolean;
  use_last_error?: boolean;
}

export function CFUNCTYPE<TRet extends FFIType | null, const TArgs extends readonly FFIType[]>(restype: TRet, ...argtypes: TArgs): FuncPtrFactory<TRet, TArgs>;
export function CFUNCTYPE<TRet extends FFIType | null, const TArgs extends readonly FFIType[]>(restype: TRet, ...argtypes: [...TArgs, FuncPtrOptions]): FuncPtrFactory<TRet, TArgs>;

/**
 * Create a function pointer type with stdcall calling convention (Windows).
 *
 * Same as {@link CFUNCTYPE} but uses stdcall. Used for Windows API function pointers.
 *
 * Python equivalent: `ctypes.WINFUNCTYPE`
 *
 * @param restype - Return type
 * @param argtypes - Argument types
 * @returns A factory function: `(address: bigint) => callable`
 *
 * @category Callbacks
 */
export function WINFUNCTYPE<TRet extends FFIType | null, const TArgs extends readonly FFIType[]>(restype: TRet, ...argtypes: TArgs): FuncPtrFactory<TRet, TArgs>;
export function WINFUNCTYPE<TRet extends FFIType | null, const TArgs extends readonly FFIType[]>(restype: TRet, ...argtypes: [...TArgs, FuncPtrOptions]): FuncPtrFactory<TRet, TArgs>;

/**
 * Create a C string buffer (null-terminated).
 *
 * Python equivalent: `ctypes.create_string_buffer`
 *
 * @param init - Size in bytes, a string to copy, or an existing Buffer
 * @returns A Buffer containing the null-terminated string
 *
 * @example
 * ```javascript
 * const buf = create_string_buffer('Hello');
 * console.log(string_at(buf));  // "Hello"
 *
 * const buf2 = create_string_buffer(256);  // 256-byte zero-filled buffer
 * ```
 *
 * As in CPython, `size` `null` is the computed size and is ignored for an
 * integer `init`; a negative size throws `RangeError` `Array length must be
 * >= 0, not N`, a non-integer size `TypeError` `can't multiply sequence by
 * non-int of type 'float'`.
 *
 * @category Memory
 */
export function create_string_buffer(init: number | string | Uint8Array, size?: number | null): Buffer & CharBufferValue;

/**
 * Alias of {@link create_string_buffer}. Python equivalent: `ctypes.c_buffer`.
 * @category Memory
 */
export function c_buffer(init: number | string | Uint8Array, size?: number | null): Buffer & CharBufferValue;

/**
 * Create a wide string buffer (wchar_t, null-terminated).
 *
 * On Windows, this is UTF-16LE. On Unix, UTF-32.
 *
 * Python equivalent: `ctypes.create_unicode_buffer`. As with
 * {@link create_string_buffer}, the result is a Buffer: `length` counts bytes
 * (Python's `len()` counts characters: use `sizeof(buf) / sizeof(c_wchar)`);
 * `.value` takes only a string.
 *
 * @param init - Size in characters, or a string to copy
 * @param size - Size in characters (`null`: computed from `init`)
 *
 * @category Memory
 */
export function create_unicode_buffer(init: number | string, size?: number | null): WideBuffer;

/**
 * Read the bytes of a C string from an address or buffer.
 *
 * Python equivalent: `ctypes.string_at` (which returns `bytes`): each byte is
 * one character (Latin-1), with or without `size`; use
 * `Buffer.from(s, "latin1")` for the bytes. `c_char_p.value` decodes UTF-8.
 *
 * @param address - Buffer, BigInt address, or numeric address (a JS string
 *   is read as a `wchar_t *`, as CPython's `str`)
 * @param size - Bytes to read (`-1` or omitted: up to the terminator); a
 *   Number, BigInt or boolean, a C `int` as in CPython (modulo 2**32)
 *
 * @category Memory
 */
export function string_at(address: MemoryTarget | string, size?: IntegerArgument): string | null;

/**
 * Read a wide string from an address or buffer.
 *
 * Python equivalent: `ctypes.wstring_at`
 *
 * @param address - Buffer, ctypes instance, pointer, BigInt address, numeric
 *   address or a JS string (a `wchar_t *`); `wstring_at(null, 0)` is `""`
 * @param size - Characters to read (Number, BigInt or boolean, a C `int`
 *   modulo 2**32 as in CPython)
 *
 * @category Memory
 */
export function wstring_at(address: MemoryTarget | string, size?: IntegerArgument): string | null;

/**
 * A writable view returned by {@link memoryview_at}: a Buffer over the
 * memory (a Proxy of one over native memory where external buffers are not
 * allowed, such as Electron); `Buffer.from(view)` copies it.
 * @category Memory
 */
export type MemoryView = Buffer & { readonly readonly: false };

/**
 * A read-only view returned by `memoryview_at(ptr, size, true)`: a Proxy of a
 * Buffer whose index writes and mutating methods (`fill`, `set`,
 * `copyWithin`, `reverse`, `sort`, `write*`, `swap*`) throw `TypeError`
 * `cannot modify read-only memory`, whose `buffer` is `undefined`, and which
 * `from_buffer()` rejects (`TypeError` `underlying buffer is not writable`).
 * `from_buffer_copy()` and `Buffer.from(view)` copy it.
 * @category Memory
 */
export type ReadonlyMemoryView = Readonly<Omit<Buffer, "fill" | "set" | "copyWithin" | "reverse" | "sort" | `write${string}` | `swap${string}` | "buffer" | "subarray" | "slice">> & {
  readonly readonly: true;
  readonly buffer: undefined;
  /** A read-only view of a part of the memory. */
  subarray(start?: number, end?: number): ReadonlyMemoryView;
  /** A read-only view of a part of the memory (as `subarray`). */
  slice(start?: number, end?: number): ReadonlyMemoryView;
};

/**
 * View `size` bytes of memory.
 *
 * Python equivalent: `ctypes.memoryview_at(ptr, size, readonly=False)`
 *
 * @param ptr - What `c_void_p` takes: an address, a ctypes array, a pointer,
 *   a `c_void_p` instance, `byref()` or a Buffer; structure, union and other
 *   scalar instances are an ArgumentError, as in Python: pass `byref(x)`
 * @param size - Bytes (a C `ssize_t`; negative is a RangeError)
 * @param readonly - A read-only view (see {@link ReadonlyMemoryView})
 * @returns A live view of the memory
 *
 * @category Memory
 */
export function memoryview_at(ptr: MemoryTarget | string, size: IntegerArgument, readonly?: false): MemoryView;
export function memoryview_at(ptr: MemoryTarget | string, size: IntegerArgument, readonly: true): ReadonlyMemoryView;
export function memoryview_at(ptr: MemoryTarget | string, size: IntegerArgument, readonly: boolean): MemoryView | ReadonlyMemoryView;

/**
 * Give an instance that owns its memory `size` bytes (at least the size of
 * its type), keeping its contents; the instance moves to new memory, so
 * pointers, `byref()` and views taken before keep referring to the old one.
 * Below the type size, or for an instance that views memory it does not own,
 * a RangeError; `create_string_buffer()` Buffers cannot be resized. A pointer
 * instance owns its memory unless it views a field, an element,
 * `from_buffer()` / `from_address()` memory or another pointer's `contents`.
 *
 * Python equivalent: `ctypes.resize`
 *
 * @category Memory
 */
export function resize(obj: { readonly _buffer: Buffer } | PointerInstance<any> | ArrayBufferView, size: IntegerArgument): void;

/**
 * Get the address of memory, a ctypes instance or a function pointer as BigInt.
 *
 * Python equivalent: `ctypes.addressof`
 *
 * @category Memory
 */
export function addressof(ptr: ArrayBufferView | ArrayBuffer | { readonly _buffer: Buffer } | PointerInstance | Extract<FunctionPointerInstance, Function>): bigint;

/**
 * Memory argument of {@link memmove} / {@link memset}: a buffer (any typed
 * array, DataView or ArrayBuffer, as bytes), a ctypes instance, a pointer or an
 * address.
 */
export type MemoryTarget = ArrayBufferView | ArrayBufferLike | { readonly _buffer: Buffer } | { readonly _as_parameter_: unknown } | PointerInstance | bigint | number | null;

/**
 * Integer argument of {@link memset}, {@link memmove}, {@link string_at} and
 * {@link wstring_at}: a Number, BigInt or boolean, an instance of the Python
 * argtype (a `c_int` fill value or size, a `c_size_t` count; other C data is
 * an `ArgumentError`) or an object whose `_as_parameter_` is one of these.
 */
export type IntegerArgument = number | bigint | boolean | SimpleCDataInstance<number | bigint> | { readonly _as_parameter_: unknown };

/**
 * Copy memory from source to destination.
 *
 * Python equivalent: `ctypes.memmove`
 *
 * @category Memory
 */
export function memmove(dst: MemoryTarget, src: MemoryTarget | string, count: IntegerArgument): bigint;

/**
 * Fill memory with a byte value.
 *
 * Python equivalent: `ctypes.memset`. The value is taken modulo 256
 * (Number, BigInt or boolean); another type is an `ArgumentError`.
 *
 * @category Memory
 */
export function memset(dst: MemoryTarget, value: IntegerArgument, count: IntegerArgument): bigint;

/**
 * Read a typed value from a buffer at a given offset.
 *
 * @param ptr - Buffer to read from
 * @param type - Type to read (e.g. `c_int32`, `c_double`)
 * @param offset - Byte offset, a non-negative safe integer (default 0): a non-number is a `TypeError`, NaN, Infinity, a fraction or a negative value a `RangeError`
 *
 * @example
 * ```javascript
 * const buf = Buffer.alloc(8);
 * buf.writeInt32LE(42, 0);
 * console.log(readValue(buf, c_int32));  // 42
 * ```
 *
 * @category Memory
 */
export function readValue<T extends AnyType>(ptr: MemorySource, type: T, offset?: number): JsFromCType<T>;
export function readValue(ptr: MemorySource, type: AnyType | StructureClass, offset?: number): any;

/**
 * Write a typed value to a buffer at a given offset.
 *
 * @param ptr - Buffer to write to
 * @param type - Type to write (e.g. `c_int32`, `c_double`)
 * @param value - Value to write
 * @param offset - Byte offset, a non-negative safe integer (default 0): a non-number is a `TypeError`, NaN, Infinity, a fraction or a negative value a `RangeError`
 *
 * @category Memory
 */
export function writeValue<T extends AnyType>(ptr: MemorySource, type: T, value: JsArgFromCType<T>, offset?: number): number | void;
export function writeValue(ptr: MemorySource, type: AnyType | StructureClass, value: any, offset?: number): number | void;

/**
 * Get the size of a type in bytes.
 *
 * Python equivalent: `ctypes.sizeof`
 *
 * @example
 * ```javascript
 * sizeof(c_int32)   // 4
 * sizeof(c_double)  // 8
 * sizeof(c_void_p)  // 8 (on 64-bit)
 * ```
 *
 * @category Memory
 */
export function sizeof(type: SizedType): number;

/** Types and instances accepted by {@link sizeof}: also plain memory (a Buffer or typed array: its byte length). */
type SizedType = AlignedType | ArrayBufferView;

/** A function pointer instance: a CFUNCTYPE result, a library function or a callback wrapper (`sizeof(c_void_p)`). */
type FunctionPointerInstance = TypedFFIFunction<any, any> | FFIFunction | FunctionWrapper | CallbackWrapper;

/** Memory read/written by {@link readValue} / {@link writeValue}: a buffer, a ctypes instance, a pointer or an address. */
type MemorySource = Buffer | ArrayBufferView | { _buffer: Buffer } | bigint | number | PointerInstance;

/**
 * Get the alignment requirement of a type in bytes.
 *
 * Python equivalent: `ctypes.alignment`
 *
 * @example
 * ```javascript
 * alignment(c_int32)    // 4
 * alignment(c_double)   // 8
 * alignment(MyStruct)   // max field alignment
 * ```
 *
 * @category Memory
 */
export function alignment(type: AlignedType): number;

/** Types and instances accepted by {@link alignment}: as {@link sizeof}, except plain memory (a Buffer or typed array is a TypeError, as in Python). */
type AlignedType =
  AnyType | StructDef | ArrayTypeDef | typeof CArray | StructureClass | PointerTypeDef | FuncPtrFactory | SimpleCDataInstance | CDataAggregate<any> | PointerInstance | ArrayInstance | CharBuffer | WideBuffer | FunctionPointerInstance;

/**
 * Define a struct using the functional API.
 *
 * For Python-like class syntax, use {@link Structure} instead.
 *
 * @param fields - Object mapping field names to types
 * @param options - Struct options (e.g. `{ packed: true }`)
 *
 * @example
 * ```javascript
 * const PointDef = struct({ x: c_int32, y: c_int32 });
 * const buf = PointDef.create({ x: 10, y: 20 });
 * console.log(PointDef.get(buf, 'x'));  // 10
 * ```
 *
 * @category Structures
 */
export function struct<F extends Record<string, FieldSpec>>(fields: F, options?: StructOptions): StructDef<F>;

/**
 * Define a union using the functional API.
 *
 * For Python-like class syntax, use {@link Union} instead.
 *
 * @param fields - Object mapping field names to types
 * @param options - Union options (e.g. `{ pack: 1 }`)
 *
 * @category Structures
 */
export function union<F extends Record<string, FieldSpec>>(fields: F, options?: StructOptions): UnionDef<F>;

/**
 * Factory that returns a Structure subclass with typed fields.
 *
 * @param fields - Object mapping field names to types
 * @param options - Struct options
 *
 * @category Structures
 */
export function defineStruct<F extends Record<string, FieldSpec>>(fields: F, options?: StructOptions): DefinedClass<F, Structure<F> & FieldsToInstance<F>> & CFieldsOf<keyof F>;

/**
 * Factory that returns a Union subclass with typed fields.
 *
 * @param fields - Object mapping field names to types
 *
 * @category Structures
 */
export function defineUnion<F extends Record<string, FieldSpec>>(fields: F, options?: StructOptions): DefinedClass<F, Union<F> & FieldsToInstance<F>> & CFieldsOf<keyof F>;

/**
 * Class returned by {@link defineStruct} / {@link defineUnion}: the statics of
 * {@link Structure} and a constructor with positional values (field order),
 * an object of field values or a Buffer.
 * @category Structures
 */
export interface DefinedClass<F extends Record<string, FieldSpec>, I> {
  new (values?: FieldsInput<F> | Buffer): I;
  new (...values: any[]): I;
  readonly size: number;
  readonly alignment: number;
  readonly fields: FieldDef[];
  create(values?: FieldsInput<F> | Buffer): I;
  toObject(bufOrInstance: Buffer | I): FieldsToInstance<F>;
  from_buffer(source: ArrayBufferView | { _buffer: Buffer }, offset?: BufferOffset): I;
  from_buffer_copy(source: ArrayBufferView | { _buffer: Buffer } | ReadonlyMemoryView, offset?: BufferOffset): I;
  from_address(address: bigint | number): I;
  in_dll(library: CDLL | Library, name: string): I;
}

/**
 * Define a fixed-size array type.
 *
 * Weakly interned by element type and count: live types keep their identity,
 * including when retained by instances, signatures or containing types.
 * The cache does not keep unused types alive.
 *
 * Python equivalent: `c_int * 5`
 *
 * @param elementType - Type of each element
 * @param count - Number of elements
 *
 * @example
 * ```javascript
 * const IntArray5 = array(c_int32, 5);
 * const arr = IntArray5.create([1, 2, 3, 4, 5]);
 * console.log(arr[0]);  // 1
 * ```
 *
 * @category Structures
 */
export function array<E extends ArrayElementType>(elementType: E, count: number): ArrayTypeDef<E>;

/** Element types of {@link array}: C types, structures and unions (classes or definitions), arrays, pointers, function pointers. */
type ArrayElementType = SimpleCDataConstructor | StructDef | UnionDef | StructureClass | ArrayTypeDef | PointerTypeDef | FuncPtrFactory;

/**
 * Alias of {@link array}. Python equivalent: `ctypes.ARRAY(type, length)`.
 * @category Structures
 */
export function ARRAY<E extends ArrayElementType>(elementType: E, count: number): ArrayTypeDef<E>;

/**
 * Define a bit field for use in struct `_fields_`.
 *
 * @param baseType - The underlying integer type (e.g. `c_uint32`) or `c_bool`; other types raise TypeError, as in Python
 * @param bits - Number of bits
 *
 * @example
 * ```javascript
 * class Flags extends Structure {
 *     static _fields_ = [
 *         ["enabled", bitfield(c_uint32, 1)],
 *         ["mode", bitfield(c_uint32, 3)],
 *     ];
 * }
 * ```
 *
 * @category Structures
 */
export function bitfield(baseType: SimpleCDataConstructor, bits: number): BitFieldDef;

/** An out-of-range {@link byref} reference: an address carrier. @category Pointers */
export interface ByRefAddress {
  readonly address: bigint;
  readonly _as_parameter_: bigint;
}
/**
 * The result of {@link byref} (Python's `CArgObject`): a Buffer view of the
 * referenced memory, recognized as a reference by parameter conversions (a
 * `c_wchar_p` parameter takes `byref(c_wchar)` but no other Buffer or
 * reference). `Tag` is the scalar tag of the referenced instance.
 * @category Pointers
 */
export interface CArgObject<Tag extends string = any> extends Buffer {
  /** @internal Phantom brand for TS (erased at runtime). */
  readonly _byref_brand_: true;
  /** @internal Phantom tag of the referenced instance (erased at runtime). */
  readonly _byrefTag?: Tag;
}

/** The scalar tag of a {@link SimpleCDataInstance} (`any` when not known). */
type InstanceTag<I> = I extends SimpleCDataInstance<any, infer Tag> ? Tag : any;

/**
 * Pass an object by reference, retaining its owner and applying a signed byte offset.
 * In-range references are Buffer views; out-of-range offsets are address carriers.
 *
 * Python equivalent: `ctypes.byref`
 *
 * @param obj - A Buffer, SimpleCData instance, or any object with a `_buffer` property
 * @param offset - Signed byte offset; the caller is responsible for valid external memory
 *
 * @category Pointers
 */
export function byref<I extends SimpleCDataInstance>(obj: I, offset?: 0): CArgObject<InstanceTag<I>>;
export function byref<I extends SimpleCDataInstance>(obj: I, offset: number): CArgObject<InstanceTag<I>> | ByRefAddress;
export function byref(obj: Buffer | { _buffer: Buffer }, offset?: 0): CArgObject;
export function byref(obj: Buffer | { _buffer: Buffer }, offset: number): CArgObject | ByRefAddress;

/**
 * Interpret a pointer as a different pointer type.
 *
 * Python equivalent: `ctypes.cast`
 *
 * When the target is a {@link PointerTypeDef}, returns a {@link PointerInstance} with
 * `.contents` and `[index]` access — equivalent to Python's
 * `cast(c_void_p(addr), POINTER(MyStruct))`.
 * A {@link FuncPtrFactory} target returns a caller with that prototype
 * (`cast(null, P)` / `cast(0, P)`: a NULL function pointer, `address` `0n`).
 * Any other target (a scalar type, a structure) is a TypeError, as in Python.
 * An integer source is masked to 64 bits (`cast(-1, c_void_p).value` is
 * `2n ** 64n - 1n`), a boolean is 1/0 and a JS string a `wchar_t *`; `NaN`,
 * fractional numbers and JS arrays are an `ArgumentError`.
 *
 * @param ptr - Memory, a pointer/address, a native function/callback, or null
 * @param targetType - `POINTER(T)`, a CFUNCTYPE/WINFUNCTYPE prototype, `c_void_p`, `c_char_p` or `c_wchar_p`
 *
 * @example Cast to POINTER for typed array access
 * ```javascript
 * // Python: cast(c_void_p(addr), POINTER(MyStruct))
 * const pValues = cast(col.pADsValues, POINTER(ADSVALUE));
 * for (let i = 0; i < col.dwNumValues; i++) {
 *   console.log(pValues[i].dwType);
 * }
 * ```
 *
 * @category Pointers
 */
type CastSource = MemorySource | ArrayBuffer | ByRefAddress | FFIFunction | CallbackWrapper | boolean | string | null;
export function cast<T>(ptr: CastSource, targetType: PointerTypeDef<T>): PointerInstance<T>;
export function cast<TRet extends FFIType | null, TArgs extends readonly FFIType[]>(ptr: CastSource, targetType: FuncPtrFactory<TRet, TArgs>): TypedFFIFunction<TArgs, TRet>;
export function cast<T extends SimpleCDataConstructor<"pointer"> | SimpleCDataConstructor<"string"> | SimpleCDataConstructor<"wstring">>(ptr: CastSource, targetType: T): InstanceType<T>;

/**
 * Create a pointer type for a given base type.
 *
 * Python equivalent: `ctypes.POINTER`
 *
 * @param baseType - The type to point to
 * @returns A pointer type with `create()`, `fromBuffer()`, etc.
 *
 * @example Basic pointer
 * ```javascript
 * const IntPtr = POINTER(c_int32);
 * const buf = Buffer.alloc(4);
 * buf.writeInt32LE(42, 0);
 *
 * const p = IntPtr.fromBuffer(buf);
 * console.log(p.contents.value);  // 42
 * console.log(p[0]);        // 42
 * ```
 *
 * @example Typed access to a native array through a pointer field
 * ```javascript
 * class Column extends Structure {
 *   static _fields_ = [["pValues", POINTER(ValueStruct)], ["count", c_uint32]];
 * }
 * const pValues = col.pValues; // a POINTER(ValueStruct) over the field
 * for (let i = 0; i < col.count; i++) {
 *   console.log(pValues[i].field);  // struct view at offset i
 * }
 * // A c_void_p field holds an address: POINTER(ValueStruct).fromAddress(col.pRaw)
 * ```
 *
 * @category Pointers
 */
export function POINTER<T extends AnyType | StructureClass | PointerTypeDef | ArrayTypeDef | FuncPtrFactory<any, any> | typeof CArray>(baseType: T): PointerTypeDef<T>;
/** Lazy base type, for self-referential structs: `POINTER(() => Node)`. */
export function POINTER<T extends AnyType | StructureClass>(baseType: () => T): PointerTypeDef<T>;
/**
 * Python 3.14 incomplete pointer type `POINTER('Name')` (deprecated, as in
 * CPython: a DeprecationWarning, code `NODE_CTYPES_POINTER_STRING`, is
 * emitted once per process): the same type per name, usable as a field or
 * parameter type and with `from_buffer()` / `from_address()`; creating an
 * instance throws TypeError `Cannot create instance: has no _type_` until
 * `set_type(T)` completes it.
 */
export function POINTER(name: string): PointerTypeDef<any>;
/** Python ctypes: `POINTER(None)` returns `c_void_p`. */
export function POINTER(baseType: null | undefined): typeof c_void_p;

/**
 * Python `ctypes.SetPointerType(pointer, cls)`: `pointer.set_type(cls)`
 * (deprecated, as in CPython 3.14: a DeprecationWarning, code
 * `NODE_CTYPES_SET_POINTER_TYPE`, is emitted once per process).
 *
 * @category Pointers
 */
export function SetPointerType(pointerType: PointerTypeDef, cls: Exclude<AnyType, number> | StructureClass | ArrayTypeDef | PointerTypeDef): void;

/**
 * Create a pointer to an existing ctypes object.
 *
 * Python equivalent: `ctypes.pointer`
 *
 * @param obj - A SimpleCData instance or object with `_buffer`
 * @returns A pointer with `.contents` property and index access
 *
 * @example
 * ```javascript
 * const x = new c_int32(42);
 * const p = pointer(x);
 * console.log(p.contents.value);  // 42
 * p.contents = 100;
 * console.log(x.value);     // 100
 * ```
 *
 * @category Pointers
 */
export function pointer<T>(obj: PointerInstance<T>): PointerInstance<PointerTypeDef<T>>;
export function pointer<T extends Structure<any>>(obj: T): PointerInstance<new (...args: any[]) => T>;
export function pointer<I extends SimpleCDataInstance>(obj: I): PointerInstance<SimpleCDataPointee<I>>;
export function pointer(obj: Buffer | { _buffer: Buffer }): PointerInstance;

/** The pointee type of `pointer(obj)` for a scalar instance: its type (`any` when the instance type is not known). */
type SimpleCDataPointee<I> = I extends SimpleCDataInstance<any, infer Tag> ? (IsAny<Tag> extends true ? any : SimpleCDataConstructor<Tag> & { readonly prototype: I }) : any;

/**
 * The thread's ctypes-private copy of `errno`. Functions and callbacks created
 * with `use_errno` swap it with the system `errno` around each call.
 *
 * Python equivalent: `ctypes.get_errno()`
 *
 * @category Error Handling
 */
export function get_errno(): number;

/**
 * Set the ctypes-private copy of `errno`; returns the previous value.
 * As in CPython, `value` must be an integer in the C `int` range (a BigInt or
 * boolean is accepted): out of range is a RangeError (`Python int too large to
 * convert to C long` on Windows; `signed integer is greater than maximum` /
 * `signed integer is less than minimum` elsewhere), a non-integer a TypeError
 * (`'float' object cannot be interpreted as an integer`), and any number of
 * arguments other than one a TypeError (`function takes exactly 1 argument (N given)`).
 *
 * Python equivalent: `ctypes.set_errno()`
 *
 * @category Error Handling
 */
export function set_errno(value: number | bigint | boolean): number;

/**
 * The system value of `GetLastError()` (kernel32), Windows only: the value
 * left by the last call, which a later call can overwrite. Signed, as
 * CPython's (`0x80070005` reads as `-2147024891`).
 *
 * Python equivalent: `ctypes.GetLastError()`
 *
 * @category Error Handling
 */
export function GetLastError(): number;

/**
 * Set the system value of `GetLastError()` (kernel32 `SetLastError`), Windows only.
 * Returns `undefined`. Not in Python's ctypes.
 *
 * @category Error Handling
 */
export function SetLastError(code: number): void;

/**
 * The thread's ctypes-private copy of the last error (not the system value,
 * see {@link GetLastError}), a signed C `int` as in CPython (`0x80070005`
 * reads as `-2147024891`). Functions and callbacks created with
 * `use_last_error` swap it with `GetLastError()` around each call.
 *
 * Python equivalent: `ctypes.get_last_error()`
 *
 * @category Error Handling
 */
export function get_last_error(): number;

/**
 * Set the ctypes-private copy of the last error; returns the previous value.
 * `code` is checked as {@link set_errno}'s value (a C `int`: pass an
 * HRESULT-style code signed, e.g. `0x80070005 | 0`).
 *
 * Python equivalent: `ctypes.set_last_error(value)`
 *
 * @category Error Handling
 */
export function set_last_error(code: number | bigint | boolean): number;

/**
 * Raised when a function argument cannot be converted to its `argtypes` type,
 * with the message `"argument N: TypeError: ..."`. Subclass of `TypeError`.
 *
 * Python equivalent: `ctypes.ArgumentError`
 *
 * @category Error Handling
 */
export class ArgumentError extends TypeError {
  constructor(message?: string, options?: { cause?: unknown });
}

/**
 * Raised for a missing library export (`lib.missing`, `lib.__getitem__(name)`),
 * with CPython's message: `"function 'name' not found"` on Windows, the
 * `dlerror()` text on Linux and macOS. Its `name` is
 * `"AttributeError"`.
 *
 * Python equivalent: `AttributeError`
 *
 * @category Error Handling
 */
export class AttributeError extends Error {
  constructor(message?: string, options?: { cause?: unknown });
}

/**
 * Format a Windows error code into a human-readable message (Windows only).
 *
 * Python equivalent: `ctypes.FormatError()`
 *
 * @param code - Error code, a C `long` (Number, BigInt or boolean, as a Python int); `0` or omitted formats `GetLastError()`
 *
 * @category Error Handling
 */
export function FormatError(code?: number | bigint | boolean): string;

/**
 * Create an Error object from a Windows error code (Windows only).
 *
 * Python equivalent: `ctypes.WinError()`
 *
 * @param code - Error code, a C `long` (Number, BigInt or boolean, as a Python int; defaults to `GetLastError()`).
 *   A BigInt is stored in `winerror` as a Number, a boolean as is (Python keeps `True`).
 * @param descr - Message (defaults to `FormatError(code)`)
 * @returns Error with `winerror`, `errno` (mapped as Python's OSError) and `strerror`
 *
 * @category Error Handling
 */
export function WinError(code: boolean, descr?: string): Error & { winerror: boolean; errno: number; strerror: string };
export function WinError(code?: number | bigint | null, descr?: string): Error & { winerror: number; errno: number; strerror: string };

// =============================================================================
// SimpleCData - Base class for simple C data types
// =============================================================================

/**
 * Constructor interface for simple C data types (`c_int`, `c_float`, etc.).
 *
 * Each type class has a static `_size` (byte size) and `_type` (CType identifier),
 * and instances hold a value in a buffer.
 *
 * @category Types
 */
/**
 * `__ctype_be__` / `__ctype_le__` of a scalar type: a constructor for numeric
 * types and `c_char`, `undefined` for `c_void_p`, `c_char_p`, `c_wchar_p`,
 * `c_wchar` and `VARIANT_BOOL` (as in Python).
 * `c_long` / `c_ulong` share the variant of the C type of the same size, as
 * in CPython: `c_int32_be` (Number values) where long is 32-bit (Windows),
 * `c_int64_be` (BigInt) on LP64. `c_longdouble` has one only where it is
 * `c_double` (Windows, macOS ARM64), so it is typed `... | undefined`.
 */
export type SwappedConstructor<Tag extends string> = Tag extends "pointer" | "string" | "wstring" | "wchar" | "variant_bool"
  ? undefined
  : Tag extends "longdouble"
    ? SimpleCDataConstructor<"double"> | undefined
    : Tag extends "long"
      ? SimpleCDataConstructor<"int32" | "int64">
      : Tag extends "ulong"
        ? SimpleCDataConstructor<"uint32" | "uint64">
        : SimpleCDataConstructor<Tag extends "bool" ? "uint8" : Tag>;

export interface SimpleCDataConstructor<Tag extends string = string> {
  new (value?: any): SimpleCDataInstance<JsFromTag<Tag>, Tag>;
  /** Size of this type in bytes. */
  readonly _size: number;
  /** CType numeric identifier. */
  readonly _type: number;
  /**
   * Python ctypes single-character type code (e.g. `'i'`, `'d'`, `'P'`). It is
   * platform-dependent, as in Python: `'l'` for `c_int32` on Windows, `'l'` /
   * `'L'` for `c_int64` / `c_uint64` on LP64 systems.
   */
  readonly _type_?: string;
  /**
   * Big-endian variant of this scalar type (`c_int.__ctype_be__`), undefined
   * for `c_void_p`, `c_char_p`, `c_wchar_p`, `c_wchar` and `VARIANT_BOOL` (as in Python).
   * `c_bool.__ctype_be__` reads and writes numbers (uint8 semantics).
   */
  readonly __ctype_be__: SwappedConstructor<Tag>;
  /** Little-endian variant of this scalar type (`c_int.__ctype_le__`), undefined where `__ctype_be__` is. */
  readonly __ctype_le__: SwappedConstructor<Tag>;
  /**
   * Python 3.14 `T.__pointer_type__`: the type {@link POINTER}(T) returns,
   * set by the first `POINTER(T)` (undefined before, not inherited by
   * subclasses). Writable and deletable; `POINTER(T)` returns what it holds.
   */
  __pointer_type__?: PointerTypeDef<SimpleCDataConstructor<Tag>>;
  /** @internal */
  readonly _isSimpleCData: true;
  /** Default CPython-compatible parameter adapter hook. */
  from_param(value: any): any;
  /** @internal Phantom tag for TS inference (erased at runtime). */
  readonly _tag?: Tag;
  /** @internal */
  _reader(buf: Buffer, offset: number): JsFromTag<Tag>;
  /** @internal */
  _writer(buf: Buffer, offset: number, value: JsArgFromTag<Tag>): void;

  /** Create an instance that aliases an existing Buffer (zero-copy). */
  from_buffer<T extends SimpleCDataConstructor<Tag>>(this: T, buffer: ArrayBufferView | { readonly _buffer: Buffer }, offset?: BufferOffset): InstanceType<T>;
  /** Create an instance whose buffer is a copy of the source bytes. */
  from_buffer_copy<T extends SimpleCDataConstructor<Tag>>(this: T, buffer: ArrayBufferView | { readonly _buffer: Buffer } | ReadonlyMemoryView, offset?: BufferOffset): InstanceType<T>;
  /** Create an instance viewing raw memory at the given address. */
  from_address<T extends SimpleCDataConstructor<Tag>>(this: T, address: bigint | number): InstanceType<T>;
  /** Bind this type to an exported global variable in a shared library. */
  in_dll<T extends SimpleCDataConstructor<Tag>>(this: T, library: CDLL | Library, name: string): InstanceType<T>;
}

/**
 * Maps a SimpleCData tag to its JavaScript **return** type (what reads produce).
 *
 * @category Types
 */
export type JsFromTag<Tag extends string> = Tag extends "void"
  ? void
  : Tag extends "char" | "wchar"
    ? string
    : Tag extends "int8" | "uint8" | "int16" | "uint16" | "int32" | "uint32" | "float" | "double" | "longdouble"
      ? number
      : Tag extends "int64" | "uint64" | "size_t" | "ssize_t" | "long" | "ulong"
        ? bigint
        : Tag extends "bool" | "variant_bool"
          ? boolean
          : Tag extends "string"
            ? string | null
            : Tag extends "wstring"
              ? string | null
              : Tag extends "pointer"
                ? bigint | null
                : any;

/**
 * Maps a SimpleCData tag to accepted JavaScript **input** types (what writes/args accept).
 * Generally a superset of `JsFromTag` (e.g. strings accept Buffer too, ints accept bigint).
 *
 * @category Types
 */
export type JsArgFromTag<Tag extends string> = Tag extends "void"
  ? never
  : Tag extends "char"
    ? string | number | Uint8Array
    : Tag extends "wchar"
      ? string
      : Tag extends "int8" | "uint8" | "int16" | "uint16" | "int32" | "uint32" | "float" | "double" | "longdouble"
        ? number
        : Tag extends "int64" | "uint64" | "size_t" | "ssize_t" | "long" | "ulong"
          ? bigint | number
          : Tag extends "bool" | "variant_bool"
            ? boolean | number
            : Tag extends "string"
              ? string | Buffer | bigint | number | boolean | null
              : Tag extends "wstring"
                ? string | bigint | number | boolean | null
                : Tag extends "pointer"
                  ? bigint | number | boolean | null | undefined
                  : any;

/**
 * Instance of a simple C data type.
 *
 * @example
 * ```javascript
 * const x = new c_int32(42);
 * console.log(x.value);    // 42
 * console.log(x._buffer);  // <Buffer 2a 00 00 00>
 * ```
 *
 * @category Types
 */
export interface SimpleCDataInstance<T = any, Tag extends string = any> {
  /** @internal Phantom tag of the instance's type (erased at runtime): a `c_char_p` parameter takes no `c_char` instance. */
  readonly _instanceTag?: Tag;
  /** The current value. */
  value: T;
  /** The type code of its class (Python: the class attribute `_type_` through the instance, e.g. `"i"`). */
  readonly _type_: string;
  /** The underlying memory buffer. */
  _buffer: Buffer;
  toString(): string;
  toJSON(): T;
  valueOf(): T;
  /** OUT conversion; defaults to the value for builtins and the instance for subclasses. */
  __ctypes_from_outparam__(): unknown;
}

// =============================================================================
// Type Aliases (Python-compatible)
// =============================================================================

/**
 * Void type — use as return type for functions that return nothing.
 *
 * Python equivalent: `None` (as restype)
 *
 * @category Types
 */
export const c_void: SimpleCDataConstructor<"void">;

/** 32-bit signed integer. Python: `ctypes.c_int` @category Types */
export const c_int: SimpleCDataConstructor<"int32">;
/** 32-bit unsigned integer. Python: `ctypes.c_uint` @category Types */
export const c_uint: SimpleCDataConstructor<"uint32">;
/** 8-bit signed integer. Python: `ctypes.c_int8` @category Types */
export const c_int8: SimpleCDataConstructor<"int8">;
/** 8-bit unsigned integer. Python: `ctypes.c_uint8` @category Types */
export const c_uint8: SimpleCDataConstructor<"uint8">;
/** 16-bit signed integer. Python: `ctypes.c_int16` @category Types */
export const c_int16: SimpleCDataConstructor<"int16">;
/** 16-bit unsigned integer. Python: `ctypes.c_uint16` @category Types */
export const c_uint16: SimpleCDataConstructor<"uint16">;
/** 32-bit signed integer. Python: `ctypes.c_int32` @category Types */
export const c_int32: SimpleCDataConstructor<"int32">;
/** 32-bit unsigned integer. Python: `ctypes.c_uint32` @category Types */
export const c_uint32: SimpleCDataConstructor<"uint32">;
/** 64-bit signed integer (BigInt). Python: `ctypes.c_int64` @category Types */
export const c_int64: SimpleCDataConstructor<"int64">;
/** 64-bit unsigned integer (BigInt). Python: `ctypes.c_uint64` @category Types */
export const c_uint64: SimpleCDataConstructor<"uint64">;
/** 32-bit float. Python: `ctypes.c_float` @category Types */
export const c_float: SimpleCDataConstructor<"float">;
/** 64-bit double. Python: `ctypes.c_double` @category Types */
export const c_double: SimpleCDataConstructor<"double">;
/**
 * C `long double`. Python: `ctypes.c_longdouble`. Where `long double` is a
 * double (Windows, macOS ARM64) it is `c_double` itself, as in CPython;
 * elsewhere it is its own type (`_type_` `"g"`, 16 bytes on x86-64 and Linux
 * ARM64, 12 on 32-bit x86) without `__ctype_be__` / `__ctype_le__`. Its value
 * is a number rounded to double precision, as CPython's Python float
 * (`±Infinity` beyond the double range). @category Types
 */
export const c_longdouble: SimpleCDataConstructor<"longdouble">;
/**
 * 1-byte character. Python: `ctypes.c_char`. Values are 1-character strings
 * (Python `bytes` of length 1); writes also accept a byte number (0..255) or a
 * 1-byte Buffer.
 * @category Types
 */
export const c_char: SimpleCDataConstructor<"char">;
/** Pointer to null-terminated string. Python: `ctypes.c_char_p` @category Types */
export const c_char_p: SimpleCDataConstructor<"string">;
/**
 * Wide character (`wchar_t`). Python: `ctypes.c_wchar`. Values are 1-character
 * strings, as in Python (a number is a `TypeError`).
 * @category Types
 */
export const c_wchar: SimpleCDataConstructor<"wchar">;
/** Pointer to null-terminated wide string. Python: `ctypes.c_wchar_p` @category Types */
export const c_wchar_p: SimpleCDataConstructor<"wstring">;
/**
 * Void pointer. Python: `ctypes.c_void_p`.
 *
 * As a function parameter (`c_void_p.from_param`) it takes an integer
 * address, `null`, a pointer-valued instance, memory (pointer, array,
 * `byref()`, Buffer, typed array, function pointer) and a JS string, passed
 * as a NUL-terminated `wchar_t*` (Python passes a `str` as `c_wchar_p`; a
 * Buffer passes its bytes). Also in `callAsync` / `callOn`.
 *
 * Arguments beyond `argtypes` (variadic, or without `argtypes`): a number
 * must be an integer within C `long` / `unsigned long` (passed as `int`);
 * pass a double as `new c_double(x)`. A Structure / Union instance passed
 * there is passed by value, as in CPython (pass `byref(s)` for its address);
 * an array is passed as a pointer.
 *
 * @category Types
 */
export const c_void_p: SimpleCDataConstructor<"pointer">;
/** Boolean (1 byte). Python: `ctypes.c_bool` @category Types */
export const c_bool: SimpleCDataConstructor<"bool">;
/** Platform-dependent unsigned size type (BigInt). Python: `ctypes.c_size_t` @category Types */
export const c_size_t: SimpleCDataConstructor<"size_t">;
/** Platform-dependent signed size type (BigInt). Python: `ctypes.c_ssize_t` @category Types */
export const c_ssize_t: SimpleCDataConstructor<"ssize_t">;
/** Platform-dependent signed long. Python: `ctypes.c_long` @category Types */
export const c_long: SimpleCDataConstructor<"long">;
/** Platform-dependent unsigned long. Python: `ctypes.c_ulong` @category Types */
export const c_ulong: SimpleCDataConstructor<"ulong">;

/** Alias for `c_int8`. Python: `ctypes.c_byte` @category Types */
export const c_byte: SimpleCDataConstructor<"int8">;
/** Alias for `c_uint8`. Python: `ctypes.c_ubyte` @category Types */
export const c_ubyte: SimpleCDataConstructor<"uint8">;
/** Alias for `c_int16`. Python: `ctypes.c_short` @category Types */
export const c_short: SimpleCDataConstructor<"int16">;
/** Alias for `c_uint16`. Python: `ctypes.c_ushort` @category Types */
export const c_ushort: SimpleCDataConstructor<"uint16">;
/** Alias for `c_int64`. Python: `ctypes.c_longlong` @category Types */
export const c_longlong: SimpleCDataConstructor<"int64">;
/** Alias for `c_uint64`. Python: `ctypes.c_ulonglong` @category Types */
export const c_ulonglong: SimpleCDataConstructor<"uint64">;
/** Alias of {@link c_void_p}. Python: `ctypes.c_voidp` @category Types */
export const c_voidp: SimpleCDataConstructor<"pointer">;
/** `time_t` (64-bit). Python: `ctypes.c_time_t` @category Types */
export const c_time_t: SimpleCDataConstructor<"int64">;

/**
 * A Structure class with known fields (used by {@link wintypes}).
 * @category Types
 */
export type StructureOf<T> = (new (...args: any[]) => Structure<any> & T) & Omit<typeof Structure, "prototype">;

type W_BYTE = SimpleCDataConstructor<"uint8">;
type W_WORD = SimpleCDataConstructor<"uint16">;
type W_DWORD = SimpleCDataConstructor<"ulong">;
type W_LONG = SimpleCDataConstructor<"long">;
type W_SHORT = SimpleCDataConstructor<"int16">;
type W_HANDLE = SimpleCDataConstructor<"pointer">;
type W_RECT = StructureOf<{ left: bigint; top: bigint; right: bigint; bottom: bigint }>;
type W_POINT = StructureOf<{ x: bigint; y: bigint }>;
type W_SIZE = StructureOf<{ cx: bigint; cy: bigint }>;
type W_SMALL_RECT = StructureOf<{ Left: number; Top: number; Right: number; Bottom: number }>;
type W_FILETIME = StructureOf<{ dwLowDateTime: bigint; dwHighDateTime: bigint }>;
type W_MSG = StructureOf<{ hWnd: bigint | null; message: number; wParam: bigint; lParam: bigint; time: bigint; pt: InstanceType<W_POINT> }>;
type W_FIND_DATA = StructureOf<{
  dwFileAttributes: bigint;
  ftCreationTime: InstanceType<W_FILETIME>;
  ftLastAccessTime: InstanceType<W_FILETIME>;
  ftLastWriteTime: InstanceType<W_FILETIME>;
  nFileSizeHigh: bigint;
  nFileSizeLow: bigint;
  dwReserved0: bigint;
  dwReserved1: bigint;
  cFileName: string;
  cAlternateFileName: string;
}>;

/**
 * Windows API types, as Python's `ctypes.wintypes`: the same names, aliases,
 * structures (`RECT`, `POINT`, `SIZE`, `MSG`, `FILETIME`, ...) and pointer
 * types (`LPDWORD = POINTER(DWORD)`, ...), plus common extras (`QWORD`,
 * `LRESULT`, `UINT_PTR`, `LSTATUS`, ...). Available on every platform.
 *
 * @example
 * ```javascript
 * import { wintypes } from "node-ctypes";
 * const { HWND, UINT, RECT, LPRECT } = wintypes;
 * ```
 *
 * @category Types
 */
export const wintypes: {
  readonly BYTE: W_BYTE;
  readonly WORD: W_WORD;
  readonly DWORD: W_DWORD;
  readonly CHAR: SimpleCDataConstructor<"char">;
  readonly WCHAR: SimpleCDataConstructor<"wchar">;
  readonly UINT: SimpleCDataConstructor<"uint32">;
  readonly INT: SimpleCDataConstructor<"int32">;
  readonly DOUBLE: SimpleCDataConstructor<"double">;
  readonly FLOAT: SimpleCDataConstructor<"float">;
  readonly BOOLEAN: W_BYTE;
  readonly BOOL: W_LONG;
  /** VARIANT_BOOL (`_type_` "v"): boolean values, no `__ctype_be__` / `__ctype_le__` (as in Python). */
  readonly VARIANT_BOOL: SimpleCDataConstructor<"variant_bool">;
  readonly ULONG: W_DWORD;
  readonly LONG: W_LONG;
  readonly USHORT: W_WORD;
  readonly SHORT: W_SHORT;
  readonly _LARGE_INTEGER: SimpleCDataConstructor<"int64">;
  readonly LARGE_INTEGER: SimpleCDataConstructor<"int64">;
  readonly _ULARGE_INTEGER: SimpleCDataConstructor<"uint64">;
  readonly ULARGE_INTEGER: SimpleCDataConstructor<"uint64">;
  readonly LPCOLESTR: SimpleCDataConstructor<"wstring">;
  readonly LPOLESTR: SimpleCDataConstructor<"wstring">;
  readonly OLESTR: SimpleCDataConstructor<"wstring">;
  readonly LPCWSTR: SimpleCDataConstructor<"wstring">;
  readonly LPWSTR: SimpleCDataConstructor<"wstring">;
  readonly LPCSTR: SimpleCDataConstructor<"string">;
  readonly LPSTR: SimpleCDataConstructor<"string">;
  readonly LPCVOID: W_HANDLE;
  readonly LPVOID: W_HANDLE;
  readonly WPARAM: SimpleCDataConstructor<"size_t">;
  readonly LPARAM: SimpleCDataConstructor<"ssize_t">;
  readonly ATOM: W_WORD;
  readonly LANGID: W_WORD;
  readonly COLORREF: W_DWORD;
  readonly LGRPID: W_DWORD;
  readonly LCTYPE: W_DWORD;
  readonly LCID: W_DWORD;
  readonly HANDLE: W_HANDLE;
  readonly HFILE: SimpleCDataConstructor<"int32">;
  readonly HRESULT: W_LONG;
  readonly HACCEL: W_HANDLE;
  readonly HBITMAP: W_HANDLE;
  readonly HBRUSH: W_HANDLE;
  readonly HCOLORSPACE: W_HANDLE;
  readonly HCONV: W_HANDLE;
  readonly HCONVLIST: W_HANDLE;
  readonly HDC: W_HANDLE;
  readonly HDDEDATA: W_HANDLE;
  readonly HDESK: W_HANDLE;
  readonly HDROP: W_HANDLE;
  readonly HDWP: W_HANDLE;
  readonly HENHMETAFILE: W_HANDLE;
  readonly HFONT: W_HANDLE;
  readonly HGDIOBJ: W_HANDLE;
  readonly HGLOBAL: W_HANDLE;
  readonly HHOOK: W_HANDLE;
  readonly HICON: W_HANDLE;
  readonly HINSTANCE: W_HANDLE;
  readonly HKEY: W_HANDLE;
  readonly HKL: W_HANDLE;
  readonly HLOCAL: W_HANDLE;
  readonly HMENU: W_HANDLE;
  readonly HMETAFILE: W_HANDLE;
  readonly HMODULE: W_HANDLE;
  readonly HMONITOR: W_HANDLE;
  readonly HPALETTE: W_HANDLE;
  readonly HPEN: W_HANDLE;
  readonly HRGN: W_HANDLE;
  readonly HRSRC: W_HANDLE;
  readonly HSTR: W_HANDLE;
  readonly HSZ: W_HANDLE;
  readonly HTASK: W_HANDLE;
  readonly HWINSTA: W_HANDLE;
  readonly HWND: W_HANDLE;
  readonly SC_HANDLE: W_HANDLE;
  readonly SERVICE_STATUS_HANDLE: W_HANDLE;
  readonly RECT: W_RECT;
  readonly tagRECT: W_RECT;
  readonly _RECTL: W_RECT;
  readonly RECTL: W_RECT;
  readonly _SMALL_RECT: W_SMALL_RECT;
  readonly SMALL_RECT: W_SMALL_RECT;
  readonly _COORD: StructureOf<{ X: number; Y: number }>;
  readonly POINT: W_POINT;
  readonly tagPOINT: W_POINT;
  readonly _POINTL: W_POINT;
  readonly POINTL: W_POINT;
  readonly SIZE: W_SIZE;
  readonly tagSIZE: W_SIZE;
  readonly SIZEL: W_SIZE;
  /** `red + (green << 8) + (blue << 16)` */
  RGB(red: number, green: number, blue: number): number;
  readonly FILETIME: W_FILETIME;
  readonly _FILETIME: W_FILETIME;
  readonly MSG: W_MSG;
  readonly tagMSG: W_MSG;
  readonly MAX_PATH: 260;
  readonly WIN32_FIND_DATAA: W_FIND_DATA;
  readonly WIN32_FIND_DATAW: W_FIND_DATA;
  readonly LPBOOL: PointerTypeDef<W_LONG>;
  readonly PBOOL: PointerTypeDef<W_LONG>;
  readonly PBOOLEAN: PointerTypeDef<W_BYTE>;
  readonly LPBYTE: PointerTypeDef<W_BYTE>;
  readonly PBYTE: PointerTypeDef<W_BYTE>;
  readonly PCHAR: PointerTypeDef<SimpleCDataConstructor<"char">>;
  readonly LPCOLORREF: PointerTypeDef<W_DWORD>;
  readonly LPDWORD: PointerTypeDef<W_DWORD>;
  readonly PDWORD: PointerTypeDef<W_DWORD>;
  readonly LPFILETIME: PointerTypeDef<W_FILETIME>;
  readonly PFILETIME: PointerTypeDef<W_FILETIME>;
  readonly PFLOAT: PointerTypeDef<SimpleCDataConstructor<"float">>;
  readonly LPHANDLE: PointerTypeDef<W_HANDLE>;
  readonly PHANDLE: PointerTypeDef<W_HANDLE>;
  readonly PHKEY: PointerTypeDef<W_HANDLE>;
  readonly LPHKL: PointerTypeDef<W_HANDLE>;
  readonly LPINT: PointerTypeDef<SimpleCDataConstructor<"int32">>;
  readonly PINT: PointerTypeDef<SimpleCDataConstructor<"int32">>;
  readonly PLARGE_INTEGER: PointerTypeDef<SimpleCDataConstructor<"int64">>;
  readonly PLCID: PointerTypeDef<W_DWORD>;
  readonly LPLONG: PointerTypeDef<W_LONG>;
  readonly PLONG: PointerTypeDef<W_LONG>;
  readonly LPMSG: PointerTypeDef<W_MSG>;
  readonly PMSG: PointerTypeDef<W_MSG>;
  readonly LPPOINT: PointerTypeDef<W_POINT>;
  readonly PPOINT: PointerTypeDef<W_POINT>;
  readonly PPOINTL: PointerTypeDef<W_POINT>;
  readonly LPRECT: PointerTypeDef<W_RECT>;
  readonly PRECT: PointerTypeDef<W_RECT>;
  readonly LPRECTL: PointerTypeDef<W_RECT>;
  readonly PRECTL: PointerTypeDef<W_RECT>;
  readonly LPSC_HANDLE: PointerTypeDef<W_HANDLE>;
  readonly PSHORT: PointerTypeDef<W_SHORT>;
  readonly LPSIZE: PointerTypeDef<W_SIZE>;
  readonly PSIZE: PointerTypeDef<W_SIZE>;
  readonly LPSIZEL: PointerTypeDef<W_SIZE>;
  readonly PSIZEL: PointerTypeDef<W_SIZE>;
  readonly PSMALL_RECT: PointerTypeDef<W_SMALL_RECT>;
  readonly LPUINT: PointerTypeDef<SimpleCDataConstructor<"uint32">>;
  readonly PUINT: PointerTypeDef<SimpleCDataConstructor<"uint32">>;
  readonly PULARGE_INTEGER: PointerTypeDef<SimpleCDataConstructor<"uint64">>;
  readonly PULONG: PointerTypeDef<W_DWORD>;
  readonly PUSHORT: PointerTypeDef<W_WORD>;
  readonly PWCHAR: PointerTypeDef<SimpleCDataConstructor<"wchar">>;
  readonly LPWIN32_FIND_DATAA: PointerTypeDef<W_FIND_DATA>;
  readonly PWIN32_FIND_DATAA: PointerTypeDef<W_FIND_DATA>;
  readonly LPWIN32_FIND_DATAW: PointerTypeDef<W_FIND_DATA>;
  readonly PWIN32_FIND_DATAW: PointerTypeDef<W_FIND_DATA>;
  readonly LPWORD: PointerTypeDef<W_WORD>;
  readonly PWORD: PointerTypeDef<W_WORD>;
  readonly HCURSOR: W_HANDLE;
  // Extras (not in Python's wintypes)
  readonly QWORD: SimpleCDataConstructor<"uint64">;
  readonly DWORDLONG: SimpleCDataConstructor<"uint64">;
  readonly LONGLONG: SimpleCDataConstructor<"int64">;
  readonly ULONGLONG: SimpleCDataConstructor<"uint64">;
  readonly PVOID: W_HANDLE;
  readonly LRESULT: SimpleCDataConstructor<"ssize_t">;
  readonly UINT_PTR: SimpleCDataConstructor<"size_t">;
  readonly LONG_PTR: SimpleCDataConstructor<"ssize_t">;
  readonly ULONG_PTR: SimpleCDataConstructor<"size_t">;
  readonly LSTATUS: W_LONG;
  readonly REGSAM: W_DWORD;
};

/**
 * Base class for creating custom simple C data types.
 * @category Types
 */
export const SimpleCData: SimpleCDataConstructor;

// =============================================================================
// Constants
// =============================================================================

/**
 * Size of a pointer in bytes (4 on 32-bit, 8 on 64-bit).
 * @category Constants
 */
export const POINTER_SIZE: number;

/**
 * `false` where the runtime does not allow Buffers over native memory
 * (Electron, or `NODE_CTYPES_NO_EXTERNAL_BUFFERS=1`). ctypes instances on
 * native memory (`from_address`, `in_dll`, pointers) then work on a
 * synchronized copy, and their `_buffer` is that copy.
 * @category Constants
 */
export const EXTERNAL_BUFFERS: boolean;

/**
 * Size of `wchar_t` in bytes (2 on Windows, 4 on Unix).
 * @category Constants
 */
export const WCHAR_SIZE: number;

/**
 * Null pointer constant.
 * @category Constants
 */
export const NULL: null;

/**
 * Size of `time_t` in bytes. Python: `ctypes.SIZEOF_TIME_T`
 * @category Constants
 */
export const SIZEOF_TIME_T: number;

/**
 * `dlopen` flag: symbols are available to subsequently loaded libraries
 * (0 on Windows). Python: `ctypes.RTLD_GLOBAL`
 * @category Constants
 */
export const RTLD_GLOBAL: number;

/**
 * `dlopen` flag: symbols stay local to the library (0 on Windows).
 * Python: `ctypes.RTLD_LOCAL`
 * @category Constants
 */
export const RTLD_LOCAL: number;

/**
 * Default `mode` of {@link CDLL} (`RTLD_LOCAL`). Python: `ctypes.DEFAULT_MODE`
 * @category Constants
 */
export const DEFAULT_MODE: number;

/**
 * Resolve a library name to a platform-specific filename or path.
 *
 * Python equivalent: `ctypes.util.find_library(name)`
 *
 * - On Windows, as Python: the full path of the first match on `PATH`
 *   (bare names get `.dll` appended), and `null` for `"c"` / `"m"`.
 * - On Linux, the `ldconfig` cache and common library directories are
 *   searched for the best-matching `libNAME.so.VERSION`.
 * - On macOS, the `DYLD_*` paths, the dyld fallback directories, Homebrew and
 *   the framework directories are searched, including the dyld shared cache
 *   (system libraries and frameworks are not on disk since macOS 11).
 *
 * Returns `null` when nothing is found (or the input is invalid), on every
 * platform, as Python does: check the result before loading it.
 *
 * @example
 * ```javascript
 * import { find_library, CDLL } from 'node-ctypes';
 * const path = find_library('z');
 * if (path !== null) {
 *   const libz = new CDLL(path);
 * }
 * ```
 *
 * @category Library Loading
 */
export function find_library(name: string): string | null;

/**
 * Python `ctypes.util`: {@link find_library} and `dllist()`.
 *
 * `dllist()` (CPython 3.14 `ctypes.util.dllist()`) returns the paths of the
 * shared libraries loaded in the process: EnumProcessModules on Windows, dyld
 * on macOS, `dl_iterate_phdr` on other POSIX systems (glibc lists the main
 * program as `""`). It is `undefined` only on a POSIX system without
 * `dl_iterate_phdr`, where CPython has none.
 *
 * @example
 * ```javascript
 * import { util } from 'node-ctypes';
 * console.log(util.dllist().filter((name) => name.includes('ssl')));
 * ```
 *
 * @category Library Loading
 */
export const util: {
  readonly find_library: typeof find_library;
  readonly dllist: () => string[];
};
