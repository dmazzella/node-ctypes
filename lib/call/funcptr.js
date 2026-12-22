/**
 * @file funcptr.js
 * @module call/funcptr
 * @description Function pointer type factories for calling raw function pointers.
 *
 * Provides CFUNCTYPE and WINFUNCTYPE factories that create callable function
 * types from raw memory addresses (BigInt). This enables COM vtable dispatch
 * and other scenarios where function pointers are obtained at runtime.
 *
 * **Python ctypes Compatibility**:
 * - `CFUNCTYPE(restype, ...argtypes)` ≈ Python's `ctypes.CFUNCTYPE`
 * - `WINFUNCTYPE(restype, ...argtypes)` ≈ Python's `ctypes.WINFUNCTYPE`
 * - an options object last, `{ use_errno, use_last_error }`, as Python's keywords
 *
 * @example Calling a function by address
 * ```javascript
 * import { WinDLL, WINFUNCTYPE, c_int32, c_void_p, c_wchar_p, c_uint32 } from 'node-ctypes';
 *
 * const user32 = new WinDLL('user32.dll');
 * const msgBoxAddr = user32.symbol('MessageBoxW');
 *
 * const MsgBoxProto = WINFUNCTYPE(c_int32, c_void_p, c_wchar_p, c_wchar_p, c_uint32);
 * const msgBox = MsgBoxProto(msgBoxAddr);
 * msgBox(null, 'Hello from FuncPtr!', 'Test', 0);
 * ```
 *
 * @example COM vtable dispatch (Windows)
 * ```javascript
 * import { WINFUNCTYPE, POINTER, HRESULT, byref, c_void_p } from 'node-ctypes';
 *
 * // Python: prototype(vtbl_index, name). Create the method once and reuse it:
 * // each call reads slot 0 of the vtable of its `this` argument, a ctypes
 * // instance holding the interface pointer (e.g. a POINTER(T) or c_void_p).
 * const QueryInterface = WINFUNCTYPE(HRESULT, c_void_p, POINTER(c_void_p))(0, 'QueryInterface');
 * const out = new c_void_p();
 * QueryInterface(unknown, iidBuffer, byref(out));
 * ```
 *
 * Instantiating a prototype over an address (`Proto(address)`) prepares a new
 * native call interface each time: bind it once and keep the result, rather
 * than calling `Proto(vtable[i])(...)` per call.
 */
import { functionPrototypes, functionPrototypeOf, kFuncPtrState, byrefOwners, callbackPointer, callbackInstances, kDefaultFromParam } from "../protocol/brands.js";
import { checkArgtypeCount } from "./arguments/values.js";
import { createTypeKey, cacheWeakValue } from "../utils/cache.js";
import { addressOverflowMessage, inDllBuffer } from "../memory/ownership.js";
import { _toNativeReturnType, _toNativeArgtypes } from "./native-types.js";
import { argumentConverters } from "./arguments/convert.js";
import { resultConverter, resultCheck, composeResult, structResult, scalarResult } from "./results.js";
import { normalizeParamflags, applyParamflags } from "./paramflags.js";
import { mirrorsActive } from "../memory/mirror.js";
import { buildFunctionBinding, createCheckedInvoker, wrapAsyncErrors, canUseNativeEntry, canAcceptCanonicalBox } from "./invocation.js";
import { callOn } from "./executor.js";
import { guardCallbackCalls, addCallbackAlias, callback as createCallback } from "./callback/callback.js";
import { isTypeDescriptor, normalizeErrcheck } from "./plan/signature-utils.js";
import { AttributeError } from "../protocol/errors.js";
import { parameterTypeName } from "../protocol/type-names.js";

const reflectApply = Reflect.apply;

// A callable keeps its prototype alive (Python: the instance's type).
const prototypeOwners = functionPrototypes;

// The CFUNCTYPE / WINFUNCTYPE prototype of a function instance, or undefined.
export { functionPrototypeOf };

// Python: setting restype / argtypes on a function pointer instance changes
// its call. Its native call interface is fixed when the instance is created:
// an assignment must not be silently ignored.
function fixedSignature(what) {
  return () => {
    throw new TypeError(`${what} of a function pointer instance cannot change: create the instance from a prototype with the new ${what}`);
  };
}

// Shared accessors of the callables over an address (`prototype(address)`):
// the per-instance state is one symbol-keyed slot, not ten own properties.
const kFuncPtr = kFuncPtrState;
const registeredFallbackResolvers = new WeakSet();

function sharedCallAsync(...args) {
  return this[kFuncPtr].getAsyncCallMethod().apply(this, args);
}

class FuncPtrState {
  constructor(address, funcName, prototype, ffiFunc, binding, materialize) {
    this.ffiFunc = ffiFunc;
    this.address = address;
    this.funcName = funcName;
    this.binding = binding;
    this.onExecutor = undefined;
    this.prototype = prototype;
    this._materialize = materialize;
    this._fastPtr = undefined;
    this._exposed = undefined;
    this._errcheckActive = false;
    this._useFull = false;
  }
  _activeFallback(binding = this.getBinding()) {
    return this._errcheckActive || !this._useFull ? binding.jsCall : binding.exposed;
  }
  getFfi(markFull = false) {
    if (this.binding === undefined) this._materialize(this);
    if (markFull && this._fastPtr !== undefined && !this._useFull) {
      this._useFull = true;
      this.ffiFunc._updateFastFuncPtr(this._fastPtr, this._activeFallback(this.binding), true, false);
    }
    return this.ffiFunc;
  }
  getBinding() {
    if (this.binding === undefined) this._materialize(this);
    return this.binding;
  }
  getAsyncCallMethod() {
    return this.getBinding().getAsyncCallMethod();
  }
  getErrcheck() {
    return this.binding === undefined ? null : this.binding.errcheckDescriptor.get();
  }
  setErrcheck(callback) {
    const binding = this.getBinding();
    binding.errcheckDescriptor.set(callback);
    this._errcheckActive = binding.errcheckDescriptor.get() !== null;
    if (this._fastPtr !== undefined) {
      this.ffiFunc._updateFastFuncPtr(this._fastPtr, this._activeFallback(binding), this._errcheckActive || this._useFull, false);
    }
  }
  resolveFallback(useFullEntry) {
    const binding = this.getBinding();
    if (useFullEntry) this._useFull = true;
    const fn = this._activeFallback(binding);
    if (this._fastPtr !== undefined) {
      this.ffiFunc._updateFastFuncPtr(this._fastPtr, fn, this._errcheckActive || this._useFull, false);
    }
    return fn;
  }
}

const FuncPtrPrototype = Object.create(Function.prototype, {
  // Python type(instance): the prototype that created it.
  constructor: {
    get() {
      return this[kFuncPtr]?.prototype ?? Function;
    },
    configurable: true,
  },
  funcName: {
    get() {
      const state = this[kFuncPtr];
      return state.funcName ?? `0x${state.address.toString(16)}`;
    },
    configurable: true,
  },
  _ffi: {
    get() {
      return this[kFuncPtr].getFfi(true);
    },
    configurable: true,
  },
  _callOn: {
    get() {
      const state = this[kFuncPtr];
      return (state.onExecutor ??= (target, args) => state.getBinding().getOnExecutor()(target, args));
    },
    configurable: true,
  },
  errcheck: {
    get() {
      return this[kFuncPtr].getErrcheck();
    },
    set(callback) {
      this[kFuncPtr].setErrcheck(callback);
    },
    configurable: true,
  },
  restype: {
    get() {
      return this[kFuncPtr].prototype.restype;
    },
    set: fixedSignature("restype"),
    configurable: true,
  },
  argtypes: {
    get() {
      return this[kFuncPtr].prototype.argtypes.slice();
    },
    set: fixedSignature("argtypes"),
    configurable: true,
  },
});

// Detect an optional trailing options object `{ use_errno?, use_last_error? }`
// in CFUNCTYPE / WINFUNCTYPE without colliding with ctypes descriptors.
function isProtoOptions(value) {
  if (value === null || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) return false;
  if (value._isStructType === true || value._isArrayType === true || value._pointerTo !== undefined) return false;
  return "use_errno" in value || "use_last_error" in value;
}

const isIntegerValue = (value) => typeof value === "bigint" || (typeof value === "number" && Number.isInteger(value));

// Python PyCFuncPtrType_new: each argtype needs a from_param method (checked
// first), the restype must be a type, a callable or None.
function checkSignature(restype, argtypes, native) {
  checkArgtypeCount(argtypes.length);
  for (let i = 0; i < argtypes.length; i++) {
    if (!isTypeDescriptor(argtypes[i], native)) throw new TypeError(`item ${i + 1} in _argtypes_ has no from_param method`);
  }
  if (restype !== null && restype !== undefined && typeof restype !== "function" && !isTypeDescriptor(restype, native)) {
    throw new TypeError("_restype_ must be a type, a callable, or None");
  }
}

// COM `this` objects whose asynchronous call is still pending: the interface
// pointer passed to C can point into their memory (CPython keeps the argument
// tuple alive for the whole call).
const pendingComThis = new Map();

function pinUntilSettled(promise, owner) {
  if (owner === null || (typeof owner !== "object" && typeof owner !== "function")) return promise;
  pendingComThis.set(owner, (pendingComThis.get(owner) ?? 0) + 1);
  return promise.finally(() => {
    const count = pendingComThis.get(owner) - 1;
    if (count === 0) pendingComThis.delete(owner);
    else pendingComThis.set(owner, count);
  });
}

// Interface pointer of a COM method's `this` (CPython PyCFuncPtr_call): any
// ctypes instance, whose first pointer-sized bytes hold the pointer — a
// POINTER(T) instance, c_void_p, a Structure or array, create_string_buffer.
// A number, BigInt, null or byref() is not a ctypes instance.
function comInterfacePointer(thisPtr, pointerSize) {
  if (thisPtr !== null && typeof thisPtr === "object") {
    if (thisPtr._pointerType !== undefined) return thisPtr.address;
    if (!byrefOwners.has(thisPtr)) {
      const buffer = Buffer.isBuffer(thisPtr) ? thisPtr : thisPtr._buffer;
      if (Buffer.isBuffer(buffer)) {
        if (buffer.length >= pointerSize) return pointerSize === 8 ? buffer.readBigUInt64LE(0) : BigInt(buffer.readUInt32LE(0));
        let value = 0n;
        for (let i = buffer.length - 1; i >= 0; i--) value = (value << 8n) | BigInt(buffer[i]);
        return value;
      }
    }
  }
  throw new TypeError("Expected a COM this pointer as first argument");
}

// CFUNCTYPE / WINFUNCTYPE function type: called with an address it returns a
// callable function, with a JS function it creates a C callback.
function createFuncPtrType(native, typeName, abi) {
  if (!registeredFallbackResolvers.has(native) && typeof native.setFuncPtrFallbackResolver === "function") {
    registeredFallbackResolvers.add(native);
    native.setFuncPtrFallbackResolver((state, useFullEntry) => state.resolveFallback(useFullEntry));
  }
  const cache = new Map();
  const signatures = new WeakMap();
  const typeKey = createTypeKey();
  const prototypeName = typeName === "WINFUNCTYPE" ? "WinFunctionType" : "CFunctionType";
  const pointerSize = native.POINTER_SIZE;
  // Python PyLong_AsVoidPtr: an integer of the pointer width, a negative one
  // in two's complement; larger ones are OverflowError.
  const addressBits = pointerSize * 8;
  const addressLimit = 1n << BigInt(addressBits);
  const functionAddress = (value) => {
    const address = BigInt(value);
    if (address >= addressLimit || address < -(addressLimit >> 1n)) throw new RangeError(addressOverflowMessage(address));
    return BigInt.asUintN(addressBits, address);
  };
  let recent;
  return function (restype, ...rawArgtypes) {
    let useErrno = false;
    let useLastError = false;
    let argtypes = rawArgtypes;
    if (rawArgtypes.length > 0 && isProtoOptions(rawArgtypes[rawArgtypes.length - 1])) {
      const opts = rawArgtypes[rawArgtypes.length - 1];
      useErrno = !!opts.use_errno;
      useLastError = !!opts.use_last_error;
      argtypes = rawArgtypes.slice(0, -1);
    }
    const previous = recent?.deref();
    if (previous !== undefined) {
      const signature = signatures.get(previous);
      let same = signature.restype === restype && signature.useErrno === useErrno && signature.useLastError === useLastError && signature.argtypes.length === argtypes.length;
      for (let i = 0; same && i < argtypes.length; i++) same = signature.argtypes[i] === argtypes[i];
      if (same) return previous;
    }
    checkSignature(restype, argtypes, native);
    const key = `${typeKey(restype)};${useErrno ? 1 : 0};${useLastError ? 1 : 0};${argtypes.map(typeKey).join(";")}`;
    const cached = cache.get(key)?.deref();
    if (cached !== undefined) {
      recent = cache.get(key);
      return cached;
    }
    const nativeRestype = _toNativeReturnType(restype, native);
    const nativeArgtypes = _toNativeArgtypes(argtypes, native);
    const converters = argumentConverters(argtypes, native);
    const represent = resultConverter(restype, native);
    const check = resultCheck(restype, typeName);
    const convertResult = composeResult(represent, check);
    const signature = { nativeRestype, nativeArgtypes, converters, represent, check };
    // Python: only the prototype's own flags apply, also to prototype((name, dll)).
    const baseOptions = { raw_call: true };
    if (abi) baseOptions.abi = abi;
    if (useErrno) baseOptions.use_errno = true;
    if (useLastError) baseOptions.use_last_error = true;
    if (structResult(restype)) baseOptions.struct_buffer = true;
    if (scalarResult(restype)) baseOptions.scalar_buffer = true;
    const callbackOptions = { abi, use_errno: useErrno, use_last_error: useLastError, allowAggregateResult: false };

    // Python COM method: prototype(vtbl_index, name[, paramflags[, iid]]). Each
    // call reads the method from the vtable of its `this` argument, which C
    // receives as the interface pointer in front of the declared arguments.
    function createComMethod(vtblIndex, methodName, comParamflags, iid) {
      const comArgtypes = [native.CType.POINTER, ...argtypes];
      const comNativeArgtypes = [native.CType.POINTER, ...nativeArgtypes];
      const comConverters = argumentConverters(comArgtypes, native);
      const comCheck = resultCheck(restype, methodName, typeName);
      const comConvertResult = composeResult(represent, comCheck);
      const comSignature = { nativeRestype, nativeArgtypes, converters, represent, check: comCheck };
      const flags = comParamflags === undefined || comParamflags === null ? null : normalizeParamflags(comParamflags, argtypes);
      const arity = argtypes.length;
      const slotOffset = BigInt(vtblIndex * pointerSize);
      const slotCache = new Map();
      let errcheck = null;
      // The interface pointer of the call being prepared (paramflags form).
      let activeThis = 0n;
      // Most recent vtable view and slot: the objects of a class share a vtable.
      let lastVtable = -1n;
      let lastSlotView = null;
      let lastSlot = 0n;
      let lastBound;
      // Interface pointer of the call being resolved, read right after resolve().
      let resolvedThis = 0n;

      // Python: errcheck receives the COM method itself and the arguments
      // without `this`.
      const errcheckWithoutThis = (result, _func, args) => {
        // Returning its own arguments continues with the result (CPython
        // `v != callargs`): map the slice back to the array the caller passed.
        const sliced = args.slice(1);
        const value = errcheck(result, comMethod, sliced);
        return value === sliced ? args : value;
      };
      const errcheckForFlags = (result, _func, args) => errcheck(result, comMethod, args);
      const boundErrcheck = () => (errcheck === null ? null : flags === null ? errcheckWithoutThis : errcheckForFlags);

      // Views of this method's slot in the vtables seen (one per interface
      // class, static data of its module), read again on every call.
      const slotViews = new Map();
      const readSlot = (vtable) => {
        // A mirrored view is a copy: read the slot itself.
        if (mirrorsActive) return native.readValue(vtable + slotOffset, native.CType.POINTER, 0);
        if (vtable !== lastVtable) {
          let view = slotViews.get(vtable);
          if (view === undefined) {
            if (slotViews.size >= 16) slotViews.clear();
            view = native.ptrToBuffer(vtable + slotOffset, pointerSize);
            slotViews.set(vtable, view);
          }
          lastSlotView = view;
          lastVtable = vtable;
        }
        return pointerSize === 8 ? lastSlotView.readBigUInt64LE(0) : BigInt(lastSlotView.readUInt32LE(0));
      };

      const bindSlot = (slotAddr) => {
        const ffiFunc = new native.FFIFunction(slotAddr, methodName, nativeRestype, comNativeArgtypes, baseOptions);
        const binding = buildFunctionBinding({
          ffiFunc,
          converters: comConverters,
          convertResult: comConvertResult,
          getErrcheckTarget: () => comMethod,
          lazyAsync: true,
        });
        const { exposed, errcheckDescriptor } = binding;
        Object.defineProperties(exposed, {
          funcName: { value: methodName },
          address: { value: ffiFunc.address },
          _ffi: { value: ffiFunc },
          callAsync: { value: (...args) => binding.getAsyncCallMethod()(...args) },
          _callOn: { value: (call, args) => binding.getOnExecutor()(call, args) },
          errcheck: errcheckDescriptor,
        });
        let bound = exposed;
        if (flags !== null) {
          let comCheckedInvoker;
          const hasComAdapters = comConverters.some((convert) => convert.requiresOwners);
          const rawForFlags = (...args) => exposed(activeThis, ...args);
          Object.defineProperties(rawForFlags, {
            funcName: { value: methodName },
            address: { value: ffiFunc.address },
            _ffi: { value: ffiFunc },
            callAsync: { value: (...args) => exposed.callAsync(activeThis, ...args) },
            _callOn: { value: (call, args) => exposed._callOn(call, [activeThis, ...args]) },
            _invokeChecked: {
              value: (method, rawArgs, finish, target) => {
                comCheckedInvoker ??= createCheckedInvoker(ffiFunc, comConverters, hasComAdapters, comConvertResult, () => comMethod);
                return comCheckedInvoker(method, [activeThis, ...rawArgs], finish, target);
              },
            },
          });
          bound = applyParamflags(rawForFlags, argtypes, flags, comSignature);
        }
        bound.errcheck = boundErrcheck();
        slotCache.set(slotAddr, bound);
        return bound;
      };

      // The binding the method of `this` dispatches to; its interface
      // pointer is left in `resolvedThis`.
      const resolve = (thisPtr) => {
        const thisAddr = comInterfacePointer(thisPtr, pointerSize);
        if (!thisAddr) throw new RangeError("NULL COM pointer access");
        const vtable = native.readValue(thisAddr, native.CType.POINTER, 0);
        if (!vtable) throw new RangeError("COM method call without VTable");
        const slotAddr = readSlot(vtable);
        if (!slotAddr) throw new RangeError(`NULL COM vtable slot ${vtblIndex} (${methodName})`);
        resolvedThis = thisAddr;
        if (slotAddr === lastSlot) return lastBound;
        const bound = slotCache.get(slotAddr) ?? bindSlot(slotAddr);
        lastSlot = slotAddr;
        lastBound = bound;
        return bound;
      };

      // Python: ValueError without `this`; the declared arguments follow it.
      const checkArity = (count) => {
        if (count === 0) throw new RangeError("native com method call without 'this' parameter");
        if (flags === null && count - 1 < arity) throw new TypeError(`this function takes at least ${arity} argument${arity === 1 ? "" : "s"} (${count - 1} given)`);
      };

      // The arguments after `this`, without allocating for up to three.
      const comMethod = function (thisPtr, a0, a1, a2) {
        const count = arguments.length;
        if (count === 0 || (flags === null && count - 1 < arity)) checkArity(count);
        const bound = resolve(thisPtr);
        const thisAddr = resolvedThis;
        if (flags === null) {
          switch (count) {
            case 1:
              return bound(thisAddr);
            case 2:
              return bound(thisAddr, a0);
            case 3:
              return bound(thisAddr, a0, a1);
            case 4:
              return bound(thisAddr, a0, a1, a2);
            default:
              return bound(thisAddr, ...Array.prototype.slice.call(arguments, 1));
          }
        }
        const prev = activeThis;
        activeThis = thisAddr;
        try {
          return bound(...Array.prototype.slice.call(arguments, 1));
        } finally {
          activeThis = prev;
        }
      };

      // `call`: the callOn target, undefined for callAsync. `this` stays
      // reachable until the promise settles, after errcheck.
      const invokeAsync = (call, args) => {
        checkArity(args.length);
        const thisPtr = args[0];
        const bound = resolve(thisPtr);
        const thisAddr = resolvedThis;
        const rest = args.slice(1);
        let promise;
        if (flags === null) {
          promise = call === undefined ? bound.callAsync(thisAddr, ...rest) : bound._callOn(call, [thisAddr, ...rest]);
        } else {
          const prev = activeThis;
          activeThis = thisAddr;
          try {
            promise = call === undefined ? bound.callAsync(...rest) : bound._callOn(call, rest);
          } finally {
            activeThis = prev;
          }
        }
        return pinUntilSettled(promise, thisPtr);
      };

      Object.defineProperties(comMethod, {
        name: { value: methodName, configurable: true },
        funcName: { value: methodName },
        _vtbl_index: { value: vtblIndex },
        _iid: { value: iid ?? null },
        callAsync: {
          value: (...args) => {
            try {
              return invokeAsync(undefined, args);
            } catch (error) {
              return Promise.reject(error);
            }
          },
        },
        _callOn: { value: (call, args) => invokeAsync(call, args) },
        callOn: { value: (target, ...args) => callOn(comMethod, target, args) },
        errcheck: {
          get: () => errcheck,
          set: (cb) => {
            if (cb !== null && cb !== undefined && typeof cb !== "function") {
              throw new TypeError("errcheck must be a function or null");
            }
            errcheck = cb ?? null;
            const handler = boundErrcheck();
            for (const bound of slotCache.values()) bound.errcheck = handler;
          },
          enumerable: false,
          configurable: true,
        },
      });
      prototypeOwners.set(comMethod, factory);
      return comMethod;
    }

    // A callable over a C address: a function pointer, an exported symbol
    // (with its name and library) or the trampoline of a JS callback.
    let templateFfi;
    const hasAdapters = converters.some((convert) => convert.requiresOwners);
    const canFastBind = !hasAdapters && convertResult === undefined && canUseNativeEntry(converters);
    const allowFixedBox = canAcceptCanonicalBox(converters);
    let fastBindSupported;
    function materializeFastState(state) {
      const ffiFunc = templateFfi._cloneAtAddress(state.address, state.funcName ?? null);
      state.ffiFunc = ffiFunc;
      state.binding = buildFunctionBinding({
        ffiFunc,
        converters,
        convertResult,
        entryName: "callMethod",
        getErrcheckTarget: () => state._exposed,
        lazyAsync: true,
      });
    }
    function bindAddress(address, funcName, ownerLibrary) {
      if (ownerLibrary === undefined && canFastBind && fastBindSupported !== false) {
        if (templateFfi === undefined) {
          templateFfi = new native.FFIFunction(1n, null, nativeRestype, nativeArgtypes, baseOptions);
        }
        const state = new FuncPtrState(address, funcName, factory, undefined, undefined, materializeFastState);
        let fastEntry;
        const callOnFn = (target, ...args) => callOn(fastEntry, target, args);
        fastEntry = templateFfi._makeFastFuncPtr(address, state, kFuncPtr, sharedCallAsync, callOnFn, allowFixedBox);
        if (fastEntry !== undefined) {
          fastBindSupported = true;
          state._exposed = fastEntry;
          Object.setPrototypeOf(fastEntry, FuncPtrPrototype);
          return fastEntry;
        }
        fastBindSupported = false;
      }
      let ffiFunc;
      if (ownerLibrary === undefined) {
        if (templateFfi === undefined) {
          templateFfi = new native.FFIFunction(1n, null, nativeRestype, nativeArgtypes, baseOptions);
        }
        ffiFunc = templateFfi._cloneAtAddress(address, funcName ?? null);
      } else {
        ffiFunc = new native.FFIFunction(address, null, nativeRestype, nativeArgtypes, { ...baseOptions, library: ownerLibrary });
      }

      const binding = buildFunctionBinding({
        ffiFunc,
        converters,
        convertResult,
        entryName: "callMethod",
        getErrcheckTarget: () => exposed,
        lazyAsync: true,
      });
      const { exposed } = binding;
      // Metadata through the shared prototype; the async wrappers are built
      // on first use.
      // `prototype` keeps the factory alive as long as the callable.
      exposed[kFuncPtr] = new FuncPtrState(address, funcName, factory, ffiFunc, binding, undefined);
      Object.setPrototypeOf(exposed, FuncPtrPrototype);
      Object.defineProperties(exposed, {
        name: { value: "callMethod", configurable: true },
        length: { value: 0, configurable: true },
        address: { value: address },
        _as_parameter_: { value: address },
        callOn: { value: (target, ...args) => callOn(exposed, target, args) },
        callAsync: { value: sharedCallAsync },
      });
      return exposed;
    }

    function bindCallback(callback) {
      const address = callback.pointer;
      let ffiFunc;
      let binding;
      let syncCall;
      let errcheck = null;
      const ensureBinding = () => {
        if (binding === undefined) {
          if (templateFfi === undefined) {
            templateFfi = new native.FFIFunction(1n, null, nativeRestype, nativeArgtypes, baseOptions);
          }
          ffiFunc = templateFfi._cloneAtAddress(address, null);
          Object.defineProperty(ffiFunc, "_objects", { value: callback, configurable: true });
          binding = buildFunctionBinding({
            ffiFunc,
            converters,
            convertResult,
            getErrcheckTarget: () => exposed,
            lazyAsync: true,
          });
          if (errcheck !== null) {
            binding.errcheckDescriptor.set(errcheck);
          }
          syncCall = binding.exposed;
        }
        return binding;
      };
      const guarded = guardCallbackCalls(
        callback,
        function (a0, a1, a2) {
          const fn = syncCall ?? ensureBinding().exposed;
          switch (arguments.length) {
            case 0:
              return fn();
            case 1:
              return fn(a0);
            case 2:
              return fn(a0, a1);
            case 3:
              return fn(a0, a1, a2);
            default:
              return reflectApply(fn, this, arguments);
          }
        },
        function () {
          return reflectApply(ensureBinding().getAsyncCallMethod(), this, arguments);
        },
        (target, args) => ensureBinding().getOnExecutor()(target, args),
      );
      const exposed = guarded.call;
      Object.defineProperties(exposed, {
        ...guarded.properties,
        constructor: { value: factory, configurable: true },
        name: { value: "callMethod", configurable: true },
        length: { value: 0, configurable: true },
        funcName: { value: `0x${address.toString(16)}` },
        address: { value: address },
        _objects: { value: callback, configurable: true },
        _ffi: {
          get() {
            ensureBinding();
            return ffiFunc;
          },
          configurable: true,
        },
        callAsync: { value: wrapAsyncErrors(guarded.callAsync, converters.length), writable: false, enumerable: false, configurable: false },
        callOn: { value: (target, ...args) => callOn(exposed, target, args), writable: false, enumerable: false, configurable: false },
        _callOn: { value: guarded.callOnExecutor },
        errcheck: {
          get() {
            return binding === undefined ? errcheck : binding.errcheckDescriptor.get();
          },
          set(cb) {
            if (binding !== undefined) {
              binding.errcheckDescriptor.set(cb);
              errcheck = binding.errcheckDescriptor.get();
            } else {
              errcheck = normalizeErrcheck(cb);
            }
          },
          enumerable: false,
          configurable: true,
        },
        restype: { get: () => factory.restype, set: fixedSignature("restype"), configurable: true },
        argtypes: { get: () => factory.argtypes.slice(), set: fixedSignature("argtypes"), configurable: true },
      });
      prototypeOwners.set(exposed, factory);
      // Its [callbackPointer], copied from the callback, is constant until release().
      const pointer = exposed[callbackPointer];
      if (pointer !== undefined) {
        callbackInstances.set(exposed, { prototype: factory, pointer });
        addCallbackAlias(callback, exposed);
      }
      return exposed;
    }

    // [name, library]: the symbol and the native library that keeps it loaded.
    // Python PyCFuncPtr_FromDll: (name, dll), the name a string or (Windows)
    // an export ordinal; a missing export is AttributeError, as for a library attribute.
    function resolveSymbol(target) {
      if (target.length !== 2) throw new TypeError("illegal func_spec argument");
      const [name, library] = target;
      if (typeof name !== "string" && !(process.platform === "win32" && typeof name === "number" && Number.isInteger(name))) {
        throw new TypeError("function name must be string, bytes object or integer");
      }
      if (library === null || (typeof library !== "object" && typeof library !== "function") || typeof library.symbol !== "function") {
        throw new AttributeError(`'${parameterTypeName(library)}' object has no attribute '_handle'`);
      }
      const nativeLibrary = library._lib ?? library;
      let address;
      try {
        address = library.symbol(name);
      } catch (cause) {
        if (!(nativeLibrary instanceof native.Library) || !nativeLibrary.loaded) throw cause;
        const message = typeof cause?.dlerror === "string" ? cause.dlerror : typeof name === "number" ? cause?.message : `function '${name}' not found`;
        throw new AttributeError(message, { cause });
      }
      return { name: typeof name === "string" ? name : undefined, address, ownerLibrary: nativeLibrary instanceof native.Library ? nativeLibrary : undefined };
    }

    // Python PyCFuncPtr_new: an integer address, (name, dll)[, paramflags],
    // (vtbl_index, name[, paramflags[, iid]]) on Windows, or a callable.
    function factory(addressOrFn, paramflags, comParamflags, iid) {
      let count = arguments.length;
      while (count > 0 && arguments[count - 1] === undefined) count--;

      // Python: P() is a NULL function pointer, which fails when called.
      if (arguments.length === 0) return bindAddress(0n, undefined, undefined);

      if (Array.isArray(addressOrFn)) {
        if (count > 2) throw new TypeError(`function takes at most 2 arguments (${count} given)`);
        if (paramflags !== undefined && paramflags !== null) return bindSymbol(addressOrFn, paramflags);
        const { name, address, ownerLibrary } = resolveSymbol(addressOrFn);
        return bindAddress(address, name, ownerLibrary);
      }

      // Python: a bool is an int (P(True) is the address 1).
      if (typeof addressOrFn === "boolean") addressOrFn = addressOrFn ? 1 : 0;
      if (isIntegerValue(addressOrFn)) {
        if (count <= 1) return bindAddress(functionAddress(addressOrFn), undefined, undefined);
        // The COM method form exists only on Windows, as in CPython.
        if (process.platform !== "win32") throw new TypeError("argument must be callable or integer function address");
        if (count > 4) throw new TypeError(`function takes at most 4 arguments (${count} given)`);
        if (typeof paramflags !== "string") throw new TypeError(`argument 2 must be str, not ${parameterTypeName(paramflags)}`);
        const index = BigInt(addressOrFn);
        if (index < -0x80000000n || index > 0x7fffffffn) throw new RangeError("Python int too large to convert to C long");
        if (comParamflags !== undefined && comParamflags !== null && !Array.isArray(comParamflags)) {
          throw new TypeError("paramflags must be a tuple or None");
        }
        return createComMethod(Number(index), paramflags, comParamflags, iid);
      }

      // Python ctypes parity: CFUNCTYPE(...)(jsFunc) wraps a JS function as a C callback.
      if (typeof addressOrFn === "function" && count === 1) {
        const callback = createCallback(addressOrFn, restype, argtypes, native, callbackOptions);
        return bindCallback(callback);
      }

      throw new TypeError("argument must be callable or integer function address");
    }

    // Python prototype((name, dll), paramflags). As for prototype((name, dll)),
    // the library's own use_errno / use_last_error do not apply.
    function bindSymbol(target, paramflags) {
      const flags = normalizeParamflags(paramflags, argtypes);
      const { name, address, ownerLibrary } = resolveSymbol(target);
      const bound = applyParamflags(bindAddress(address, name, ownerLibrary), argtypes, flags, signature);
      prototypeOwners.set(bound, factory);
      return bound;
    }

    // CPython CDataType_from_param: an instance of this prototype (or an
    // object whose `_as_parameter_` is one), else TypeError. The call path
    // keeps its own converter (kDefaultFromParam).
    function from_param(value) {
      const prototype = functionPrototypeOf(value);
      if (prototype === factory) return value;
      if (prototype === undefined && value !== null && (typeof value === "object" || typeof value === "function")) {
        const parameter = value._as_parameter_;
        if (parameter !== undefined) return factory.from_param(parameter);
      }
      throw new TypeError(`expected ${factory.name} instance instead of ${parameterTypeName(value)}`);
    }
    from_param[kDefaultFromParam] = true;
    Object.defineProperty(factory, "from_param", { value: from_param, writable: true, configurable: true });
    // Python: the class created by CFUNCTYPE / WINFUNCTYPE is named
    // CFunctionType / WinFunctionType (array types: CFunctionType_Array_2).
    Object.defineProperty(factory, "name", { value: prototypeName, configurable: true });
    // Python isinstance(instance, prototype): instances are callables, not
    // objects inheriting factory.prototype.
    Object.defineProperty(factory, Symbol.hasInstance, { value: (value) => functionPrototypeOf(value) === factory, configurable: true });

    // Attach metadata + paramflags binding to the factory
    factory.restype = restype;
    factory.argtypes = argtypes.slice();
    factory._isFuncPtr = true;
    factory.bind = function bindWithFlags(library, symbolName, paramflags) {
      return bindSymbol([symbolName, library], paramflags);
    };
    // Python prototype.in_dll(dll, name): the function pointer stored in an
    // exported variable. The pointer is read here (CPython reads it at each call).
    factory.in_dll = function in_dll(library, name) {
      const slot = inDllBuffer(library, name, pointerSize, native.ptrToBuffer);
      const address = pointerSize === 8 ? slot.readBigUInt64LE(0) : BigInt(slot.readUInt32LE(0));
      const nativeLibrary = library?._lib ?? library;
      return bindAddress(address, undefined, nativeLibrary instanceof native.Library ? nativeLibrary : undefined);
    };

    signatures.set(factory, { restype, argtypes, useErrno, useLastError });
    cacheWeakValue(cache, key, factory);
    recent = cache.get(key);
    return factory;
  };
}

/**
 * Creates a function pointer type factory with cdecl calling convention.
 *
 * @param {Object} native - Native module reference
 * @returns {Function} `CFUNCTYPE(restype, ...argtypes)`: factory that accepts an
 *   address (BigInt or number) and returns a callable, or a JS function and
 *   returns a callback
 */
export function createCFUNCTYPE(native) {
  return createFuncPtrType(native, "CFUNCTYPE", undefined);
}

/**
 * Creates a function pointer type factory with stdcall calling convention.
 *
 * @param {Object} native - Native module reference
 * @returns {Function} `WINFUNCTYPE(restype, ...argtypes)`, as {@link createCFUNCTYPE}
 */
export function createWINFUNCTYPE(native) {
  return createFuncPtrType(native, "WINFUNCTYPE", "stdcall");
}
