/**
 * @file Library.js
 * @module core/Library
 * @description Library loading and FFI function wrapping for CDLL and WinDLL.
 *
 * This module provides the core library loading functionality including:
 * - FunctionWrapper for Python-like function attribute syntax
 * - CDLL class for loading C libraries (cdecl calling convention)
 * - WinDLL class for loading Windows libraries (stdcall calling convention)
 *
 * **Python ctypes Compatibility**:
 * - `CDLL` ≈ Python's `ctypes.CDLL`
 * - `WinDLL` ≈ Python's `ctypes.WinDLL`
 *
 * @example Loading a library
 * ```javascript
 * import { CDLL } from 'node-ctypes';
 *
 * const libc = new CDLL(null); // POSIX: the program and its libc (a TypeError on Windows, as in CPython)
 * const printf = libc.func('printf', c_int, [c_char_p]);
 * printf('Hello from Node.js!\n');
 * ```
 *
 * @example Python-like syntax
 * ```javascript
 * const libc = new CDLL(null);
 * const abs = libc.abs;
 * abs.argtypes = [c_int];
 * abs.restype = c_int;
 * console.log(abs(-42)); // 42
 * ```
 *
 * @example Windows DLL
 * ```javascript
 * import { WinDLL } from 'node-ctypes';
 *
 * const user32 = new WinDLL('user32.dll');
 * const MessageBoxW = user32.func('MessageBoxW', c_int, [c_void_p, c_wchar_p, c_wchar_p, c_uint]);
 * ```
 */

import { _toNativeArgtypes, _toNativeReturnType } from "./types.js";
import { adaptCallbackFunction } from "./callback-conversions.js";
import { argumentConverters, checkArgtypeCount } from "./conversions.js";
import { buildFunctionBinding } from "./invocation.js";
import { composeResult, hresultFlagCheck, resultCheck, resultConverter, scalarResult, setHResultDescriber, structResult, windowsError } from "./results.js";
import { createTypeKey } from "../utils/cache.js";
import { callOn } from "./executor.js";
import { isProtocolProbe } from "./lazy-loader.js";
// Python: a missing export raises AttributeError("function 'name' not found").
import { AttributeError } from "../platform/errors.js";

// Python CDLL.__getattr__ refuses dunder names; JS protocol probes (then,
// toJSON, asymmetricMatch, ...) are not C symbols either.
function isExportName(name) {
  return name !== "" && !(name.startsWith("__") && name.endsWith("__")) && !isProtocolProbe(name);
}

/**
 * Creates the Library-related classes with required dependencies injected.
 *
 * @param {Class} Library - Native Library class
 * @param {Class} LRUCache - LRU cache class
 * @param {Function} _toNativeType - Type conversion function
 * @param {Function} _toNativeTypes - Type array conversion function
 * @param {Object} native - Native module reference
 * @returns {Object} Object containing FunctionWrapper, CDLL, WinDLL classes
 * @private
 */
export function createLibraryClasses(Library, LRUCache, _toNativeType, _toNativeTypes, native) {
  const typeKey = createTypeKey();
  // Captured at load so calls are not affected by later patches.
  const reflectApply = Reflect.apply;
  // Library Proxy -> the CDLL instance behind it.
  const libraryTargets = new WeakMap();
  // Function passed to errcheck when the call goes through a library attribute (FunctionWrapper).
  const kErrcheckFunc = Symbol("errcheckFunc");
  // The JS dispatcher of a bound function (see buildFunctionBinding).
  const kJsCall = Symbol("jsCall");
  // Python `_name` / `_handle`: the values given to (or found by) the
  // constructor, unchanged by close().
  const kName = Symbol("name");
  const kHandle = Symbol("handle");

  // The export `name` of `cdll`, looked up when the attribute is created as
  // Python's _FuncPtr((name, cdll)) does. On POSIX CPython's message is dlerror().
  function requireExport(cdll, name) {
    try {
      cdll._lib.symbol(name);
    } catch (cause) {
      if (cdll._lib.loaded) {
        const message = typeof name === "number" ? `function ordinal ${name} not found` : typeof cause?.dlerror === "string" ? cause.dlerror : `function '${name}' not found`;
        throw new AttributeError(message, { cause });
      }
      throw cause;
    }
  }

  // HRESULT failures carry the system text, as PyErr_SetFromWindowsErr.
  let formatMessageW;
  setHResultDescriber((code) => {
    if (process.platform !== "win32") return undefined;
    try {
      const { UINT32, POINTER } = native.CType;
      formatMessageW ??= new WinDLL("kernel32.dll").func("FormatMessageW", UINT32, [UINT32, POINTER, UINT32, UINT32, POINTER, UINT32, POINTER]);
      // FORMAT_MESSAGE_FROM_SYSTEM | FORMAT_MESSAGE_IGNORE_INSERTS, MAKELANGID(LANG_NEUTRAL, SUBLANG_DEFAULT)
      const chars = 0x8000;
      const buffer = Buffer.alloc(chars * 2);
      let length = formatMessageW(0x1200, null, code >>> 0, 0x400, buffer, chars, null);
      while (length > 0) {
        const unit = buffer.readUInt16LE((length - 1) * 2);
        if (unit > 0x20 && unit !== 0x2e) break;
        length--;
      }
      return length === 0 ? undefined : buffer.toString("utf16le", 0, length * 2);
    } catch {
      return undefined;
    }
  });

  // CPython load_library on Windows: a missing module (or dependency) is
  // FileNotFoundError with its own message, other failures OSError [WinError N].
  function loadError(name, error) {
    const code = process.platform === "win32" ? /LoadLibraryExW failed: 0x([0-9a-f]+)/i.exec(error?.message ?? "")?.[1] : undefined;
    if (code === undefined) return error;
    const winerror = Number.parseInt(code, 16);
    if (winerror !== 126) return Object.assign(windowsError(winerror), { cause: error });
    const missing = new Error(`Could not find module '${name}' (or one of its dependencies). Try using the full path with constructor syntax.`, { cause: error });
    missing.errno = 2;
    return missing;
  }

  // Cache key of the func() options (abi, ...), independent of their order.
  const optionsKey = (options) => {
    let key = "";
    for (const name of Object.keys(options).sort()) {
      key += `;${name}=${typeKey(options[name])}`;
    }
    return key;
  };

  function captureResult(cdll, name, type) {
    return { represent: resultConverter(type, native), check: cdll._resultCheck(type, name) };
  }

  // A type for argtypes / restype: a ctypes type (from_param), a structure,
  // array or pointer definition, or a native CType number (Node extension).
  function isTypeDescriptor(type) {
    if (typeof type === "number") return Number.isInteger(type);
    if (type === null || (typeof type !== "object" && typeof type !== "function")) return false;
    return type.from_param !== undefined || type._isStructType === true || type._isArrayType === true || type._pointerTo !== undefined || type instanceof native.StructType || type instanceof native.ArrayType || "_native" in type;
  }

  // CPython PyCFuncPtr_set_argtypes: a sequence of types with from_param.
  function argtypeList(value) {
    if (value === null || value === undefined) return [];
    if (typeof value[Symbol.iterator] !== "function") throw new TypeError("_argtypes_ must be a sequence of types");
    const types = [...value];
    checkArgtypeCount(types.length);
    for (let i = 0; i < types.length; i++) {
      if (!isTypeDescriptor(types[i])) throw new TypeError(`item ${i + 1} in _argtypes_ has no from_param method`);
    }
    return types;
  }

  class AttributeSignature {
    // The exposed array is stable; only assignment changes the bound signature.
    argtypes = [];
    #declaredArgtypes;
    #converters;
    #restype;
    #result;

    setArguments(value) {
      const types = argtypeList(value);
      const converters = argumentConverters(types, native);
      this.argtypes.splice(0, this.argtypes.length, ...types);
      this.#declaredArgtypes = types;
      this.#converters = converters;
    }

    returnType(cdll) {
      return this.#restype === undefined ? cdll._defaultRestype() : this.#restype;
    }

    setResult(cdll, name, value) {
      // CPython PyCFuncPtr_set_restype.
      if (value !== null && value !== undefined && typeof value !== "function" && !isTypeDescriptor(value)) throw new TypeError("restype must be a type, a callable, or None");
      const type = value === undefined ? cdll._defaultRestype() : value;
      this.#result = captureResult(cdll, name, type);
      this.#restype = value;
    }

    bind(cdll, name) {
      const type = this.returnType(cdll);
      const { represent, check } = this.#result ?? captureResult(cdll, name, type);
      this.#declaredArgtypes ??= [];
      this.#converters ??= [];
      return cdll._createFunction(name, type, this.#declaredArgtypes, {}, { represent, check, converters: this.#converters });
    }
  }

  class FunctionWrapper {
    constructor(cdll, name) {
      let declaration;
      const signature = () => (declaration ??= new AttributeSignature());
      let errcheck = null;
      let cachedFunc = null;
      // What a call runs: the bound function, or its JS dispatcher while
      // errcheck is set (the native entry would defer back into JS).
      let cachedCall = null;

      // Python ctypes: default restype is c_int. Each attribute (libc.abs) has
      // its own function, not the shared func() cache entry, so errcheck does
      // not affect other users of the same signature and survives argtypes /
      // restype changes, as in Python.
      const resolve = () => {
        if (!cachedFunc) {
          cachedFunc = signature().bind(cdll, name);
          Object.defineProperty(cachedFunc, kErrcheckFunc, { value: func });
          if (errcheck !== null) {
            cachedFunc.errcheck = errcheck;
          }
          cachedCall = errcheck === null ? cachedFunc : cachedFunc[kJsCall];
        }
        return cachedFunc;
      };
      const resolveCall = () => {
        resolve();
        return cachedCall;
      };

      // A plain function with accessors instead of a Proxy: each call through
      // a Proxy cost ~20 ns more. The arguments are forwarded as `arguments`,
      // without the array of (...args): called as `lib.name(...)` (through the
      // library's Proxy) V8 does not inline it and the array cost ~60 ns. A
      // method, like an arrow function, is not a constructor.
      const { func } = {
        func() {
          return reflectApply(cachedCall ?? resolveCall(), undefined, arguments);
        },
      };

      // Reading callAsync / callOn before the first call does not bind the
      // function: these bind it when called, and a binding error (closed
      // library, invalid restype) rejects the returned promise instead of
      // throwing on property access. Once bound, the getters return the
      // bound methods themselves.
      const lazyCallAsync = (...args) => {
        let bound;
        try {
          bound = resolve();
        } catch (error) {
          return Promise.reject(error);
        }
        return reflectApply(bound.callAsync, bound, args);
      };
      // callOn rejects every error raised before the call is queued, including
      // the one of the `_callOn` getter below.
      const lazyCallOn = (target, ...args) => callOn(func, target, args);

      Object.defineProperties(func, {
        address: { get: () => resolve().address },
        _as_parameter_: { get: () => resolve().address },
        argtypes: {
          get: () => signature().argtypes,
          set: (value) => {
            signature().setArguments(value);
            cachedFunc = cachedCall = null; // Invalidate cache
          },
          configurable: true,
        },
        restype: {
          get: () => signature().returnType(cdll),
          set: (value) => {
            signature().setResult(cdll, name, value);
            cachedFunc = cachedCall = null; // Invalidate cache
          },
          configurable: true,
        },
        errcheck: {
          get: () => errcheck,
          set: (value) => {
            if (value !== null && value !== undefined && typeof value !== "function") throw new TypeError("the errcheck attribute must be callable");
            errcheck = value ?? null;
            if (cachedFunc) {
              cachedFunc.errcheck = errcheck;
              cachedCall = errcheck === null ? cachedFunc : cachedFunc[kJsCall];
            }
          },
          configurable: true,
        },
        callAsync: {
          get: () => cachedFunc?.callAsync ?? lazyCallAsync,
          // Keep assignment as a no-op, matching the previous Proxy behavior.
          set: () => {},
          configurable: true,
        },
        callOn: {
          get: () => cachedFunc?.callOn ?? lazyCallOn,
          set: () => {},
          configurable: true,
        },
        _callOn: {
          get: () => resolve()._callOn,
          configurable: true,
        },
      });
      // Python: lib[name] sets __name__ (not for an ordinal).
      if (typeof name === "string") Object.defineProperty(func, "__name__", { value: name, writable: true, configurable: true });

      return func;
    }
  }

  /**
   * Convenience wrapper for CDLL (as in Python ctypes)
   */
  class CDLL {
    constructor(libPath, options = {}) {
      // Python ctypes: CDLL(name, mode) takes the dlopen mode positionally.
      if (typeof options === "number") {
        options = { mode: options };
      }
      // CPython on Windows: LoadLibrary(None) is a TypeError (there is no
      // dlopen(NULL) "main program" handle); an explicit handle is accepted.
      if (process.platform === "win32" && (libPath === null || libPath === undefined) && (options.handle === null || options.handle === undefined)) {
        throw new TypeError("LoadLibrary() argument 1 must be str, not None");
      }
      // CPython LoadLibraryExW(""): ERROR_INVALID_PARAMETER (not the main program).
      if (process.platform === "win32" && libPath === "" && (options.handle === null || options.handle === undefined)) throw windowsError(87);
      try {
        this._lib = new Library(libPath, options.mode, options.winmode, options.handle);
      } catch (error) {
        throw loadError(libPath, error);
      }
      this[kName] = libPath ?? null;
      // CPython keeps an explicit handle as given (-1 stays -1); the native
      // library masks it to pointer width for dlsym/GetProcAddress.
      this[kHandle] = options.handle === null || options.handle === undefined ? this._lib.handle : BigInt(options.handle);
      // Use LRU cache to prevent unbounded memory growth
      const cacheSize = options.cacheSize ?? 1000;
      this._cache = new LRUCache(cacheSize);
      // Cache for FunctionWrapper instances (Python-like syntax)
      this._funcWrapperCache = new Map();
      // Python ctypes: if the library is opened with these flags, each FFI
      // call swaps errno / GetLastError with the ctypes-private copy, read by
      // get_errno() / get_last_error() (and lib.get_errno() / lib.get_last_error()).
      this._use_last_error = !!options.use_last_error;
      this._use_errno = !!options.use_errno;

      // Return a proxy to enable Python-like syntax: libc.abs.argtypes = [...]; libc.abs.restype = ...; libc.abs(...)
      const wrappers = this._funcWrapperCache;
      const proxy = new Proxy(this, {
        get(target, prop, receiver) {
          if (typeof prop !== "string") return Reflect.get(target, prop, receiver);
          // A function already looked up comes first, as in Python, where
          // __getattr__ stores it on the instance: one Map lookup instead of
          // the `in` walk of the prototype chain, which misses for functions.
          const cached = wrappers.get(prop);
          if (cached !== undefined) {
            return cached;
          }
          // Members of the library (close, func, symbol, ...) win over exports
          // of the same name: lib.__getitem__(name) reaches those.
          if (prop in target) {
            return Reflect.get(target, prop, receiver);
          }
          // Dunder names and JS protocol probes (`then`, `toJSON`, ...): absent,
          // so `await lib`, JSON.stringify and test matchers see no function.
          if (!isExportName(prop)) {
            return undefined;
          }
          // Python CDLL.__getattr__: a missing export raises AttributeError.
          requireExport(target, prop);
          const wrapper = new FunctionWrapper(target, prop);
          wrappers.set(prop, wrapper);
          return wrapper;
        },
        // Python hasattr(lib, name): true for a member or an export.
        has(target, prop) {
          if (Reflect.has(target, prop) || (typeof prop === "string" && wrappers.has(prop))) return true;
          if (typeof prop !== "string" || !isExportName(prop)) return false;
          try {
            target._lib.symbol(prop);
            return true;
          } catch {
            return false;
          }
        },
        // As in Python, a property set later with the name of a function
        // replaces it, and `delete lib.name` forgets the function: the next
        // access creates a new one.
        defineProperty(target, prop, descriptor) {
          wrappers.delete(prop);
          return Reflect.defineProperty(target, prop, descriptor);
        },
        deleteProperty(target, prop) {
          wrappers.delete(prop);
          return Reflect.deleteProperty(target, prop);
        },
      });
      libraryTargets.set(proxy, this);
      return proxy;
    }

    /**
     * Gets a function from the library
     * @param {string} name - Function name
     * @param {Function|number|CType} returnType - Return type (SimpleCData class, CType value or CType)
     * @param {Array<Function|number|CType>} argTypes - Argument types
     * @param {Object} [options] - Additional options (e.g. { abi: 'stdcall' })
     * @returns {Function} Callable function
     */
    _defaultRestype() {
      return FunctionWrapper.defaultRestype;
    }

    func(name, returnType = this._defaultRestype(), argTypes = [], options = {}) {
      const cacheKey = `${name}:${typeKey(returnType)}:${argTypes.map(typeKey).join(",")}${optionsKey(options)}`;
      let fn = this._cache.get(cacheKey);
      if (fn === undefined) {
        fn = this._createFunction(name, returnType, argTypes, options);
        this._cache.set(cacheKey, fn);
      }
      return fn;
    }

    /**
     * Result check run before errcheck (Python: `_check_retval_` of the
     * restype, e.g. HRESULT in OleDLL). undefined if there is none.
     * @protected
     */
    _resultCheck(returnType, name) {
      return resultCheck(returnType, name, this.constructor.name);
    }

    /**
     * Creates a new function, without caching (see func()).
     * @protected
     */
    _createFunction(name, returnType, argTypes = [], options = {}, signature) {
      const nativeOptions = {
        ...options,
        ...(this._use_last_error ? { use_last_error: true } : {}),
        ...(this._use_errno ? { use_errno: true } : {}),
        ...(structResult(returnType) ? { struct_buffer: true } : {}),
        ...(scalarResult(returnType) ? { scalar_buffer: true } : {}),
      };
      const ffiFunc = this._lib.func(name, signature?.nativeRestype ?? _toNativeReturnType(returnType, native), signature?.nativeArgtypes ?? _toNativeArgtypes(argTypes, native), nativeOptions);
      // Bind first: a missing symbol must fail before reading from_param or _check_retval_ here.
      return CDLL.#wrapFunction(this, ffiFunc, name, returnType, argTypes, signature);
    }

    static #wrapFunction(library, ffiFunc, name, returnType, argTypes, signature) {
      const converters = signature?.converters ?? argumentConverters(argTypes, native);
      const baseConvert = signature === undefined ? resultConverter(returnType, native) : signature.represent;
      const check = signature === undefined ? library._resultCheck(returnType, name) : signature.check;
      const convertResult = composeResult(baseConvert, check);
      const { exposed, jsCall, asyncCallMethod, onExecutor, errcheckDescriptor } = buildFunctionBinding({
        ffiFunc,
        converters,
        convertResult,
        entryName: name,
        getErrcheckTarget: () => exposed[kErrcheckFunc] ?? exposed,
      });

      Object.defineProperties(exposed, {
        funcName: { value: name },
        address: { value: ffiFunc.address },
        _as_parameter_: { value: ffiFunc.address },
        _ffi: { value: ffiFunc },
        callAsync: { value: asyncCallMethod, writable: false, enumerable: false, configurable: false },
        callOn: { value: (target, ...args) => callOn(exposed, target, args), writable: false, enumerable: false, configurable: false },
        _callOn: { value: onExecutor },
        [kJsCall]: { value: jsCall },
        errcheck: errcheckDescriptor,
      });
      if (signature === undefined) {
        // func() bindings are shared by signature: their types are fixed, and
        // an assignment must not be silently ignored.
        const fixed = (what) => () => {
          throw new TypeError(`${what} of a func() binding cannot change: use the library attribute (lib.${name}) or a CFUNCTYPE prototype`);
        };
        Object.defineProperties(exposed, {
          restype: { get: () => returnType, set: fixed("restype"), configurable: true },
          argtypes: { get: () => [...argTypes], set: fixed("argtypes"), configurable: true },
        });
      }

      return exposed;
    }

    /**
     * Gets the address of a symbol
     * @param {string} name - Symbol name
     * @returns {BigInt} Symbol address
     */
    symbol(name) {
      return this._lib.symbol(name);
    }

    /**
     * Python `lib[name]`: a new function for the export `name`, also when a
     * library member has the same name (`lib.__getitem__("close")` is the C
     * `close`, `lib.close` closes the library).
     * On Windows an integer is an export ordinal, as in CPython (`lib[1]`;
     * the function has no `__name__`).
     * @param {string|number|bigint|boolean} name - Export name (or ordinal, Windows only)
     * @returns {Function} Function with argtypes / restype / errcheck
     * @throws {AttributeError} If the library has no such export
     */
    __getitem__(name) {
      if (process.platform === "win32" && (typeof name === "bigint" || typeof name === "boolean" || (typeof name === "number" && Number.isInteger(name)))) {
        // CPython: MAKEINTRESOURCE(PyLong_AsUnsignedLongMask(n) & 0xFFFF).
        name = Number(BigInt.asUintN(16, BigInt(name)));
      } else if (typeof name !== "string") {
        throw new TypeError("function name must be string, bytes object or integer");
      }
      const target = libraryTargets.get(this) ?? this;
      requireExport(target, name);
      return new FunctionWrapper(target, name);
    }

    /**
     * Creates a JS callback callable from C
     * @param {Function} fn - JavaScript function
     * @param {Function|number|CType} returnType - Return type (SimpleCData class, CType value or CType)
     * @param {Array<Function|number|CType>} argTypes - Argument types
     * @returns {Object} Callback object with a pointer property and methods
     */
    callback(fn, returnType, argTypes = []) {
      const args = [_toNativeReturnType(returnType, native), _toNativeTypes(argTypes, native), adaptCallbackFunction(fn, argTypes, returnType, native)];
      const scalarArgs = argTypes.map(scalarResult);
      if (scalarArgs.some(Boolean)) args.push(scalarArgs);
      return this._lib.callback(...args);
    }

    /**
     * Closes the library
     */
    close() {
      this._lib.close();
      this._cache.clear();
    }

    [Symbol.dispose]() {
      this.close();
    }

    /**
     * The thread's ctypes-private GetLastError copy, the same value as
     * `ctypes.get_last_error()` (Python has no per-library value): written by
     * `set_last_error()` and by the calls of every function created with
     * `use_last_error` (libraries, prototypes, callbacks) on this thread.
     * A Node extension, kept from 2.x: it throws unless this library was
     * opened with `use_last_error: true`.
     *
     * @returns {number}
     * @throws {Error} If the library was not opened with `use_last_error`
     */
    get_last_error() {
      if (!this._use_last_error) {
        throw new Error("Library was not opened with use_last_error: true");
      }
      return native.getCapturedLastError();
    }

    /**
     * The thread's ctypes-private errno copy, the same value as
     * `ctypes.get_errno()`: written by `set_errno()` and by the calls of every
     * function created with `use_errno` on this thread. A Node extension, kept
     * from 2.x: it throws unless this library was opened with `use_errno: true`.
     *
     * @returns {number}
     * @throws {Error} If the library was not opened with `use_errno`
     */
    get_errno() {
      if (!this._use_errno) {
        throw new Error("Library was not opened with use_errno: true");
      }
      return native.getCapturedErrno();
    }

    get path() {
      return this._lib.path;
    }

    // Python: the name given to the constructor (None for CDLL(None)).
    get _name() {
      return this[kName];
    }

    // Python: the module handle, unchanged after close() (see `loaded`).
    get _handle() {
      return this[kHandle];
    }

    get loaded() {
      return this._lib.loaded;
    }
  }

  /**
   * WinDLL - like CDLL but stdcall by default (for Windows)
   */
  class WinDLL extends CDLL {
    _createFunction(name, returnType, argTypes = [], options = {}, signature) {
      return super._createFunction(
        name,
        returnType,
        argTypes,
        {
          abi: "stdcall",
          ...options,
        },
        signature,
      );
    }
  }

  /**
   * OleDLL - like WinDLL but with an HRESULT restype: a negative value (an
   * HRESULT error code) throws an error.
   *
   * Python ctypes parity: `ctypes.OleDLL`; as HRESULT._check_retval_, the
   * check runs before errcheck and is not replaced by it.
   */
  class OleDLL extends WinDLL {
    _defaultRestype() {
      return OleDLL.defaultRestype;
    }

    // Python FUNCFLAG_HRESULT: a negative result raises OSError whatever the
    // restype (c_int, c_long, ...), not only for HRESULT. OleDLL is Windows-only: a C long has 32 bits.
    _resultCheck(returnType, name) {
      const kind = typeof returnType === "function" ? returnType._type : returnType;
      const C = native.CType;
      return hresultFlagCheck(returnType, name, this.constructor.name, 32, kind === C.FLOAT || kind === C.DOUBLE, kind === C.CHAR || kind === C.STRING);
    }
  }

  return { FunctionWrapper, CDLL, WinDLL, OleDLL };
}
