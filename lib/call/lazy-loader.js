/**
 * @file lazy-loader.js
 * @module call/lazy-loader
 * @description Attribute-access lazy library loaders, mirroring Python's
 * `ctypes.cdll.<libname>` / `ctypes.windll.<libname>` namespaces.
 *
 * **Python ctypes Compatibility**:
 * ```python
 * import ctypes
 * ctypes.cdll.msvcrt.printf.restype = ctypes.c_int        # Python defaults to c_int
 * ctypes.cdll.msvcrt.printf(b"Hi\n")
 * ```
 *
 * As in Python, `restype` defaults to `c_int` and, without `argtypes`, the
 * arguments are converted from their JS values:
 *
 * ```javascript
 * import { cdll, windll, c_int, c_char_p } from "node-ctypes";
 *
 * // Attribute-style (Python parity):
 * cdll.msvcrt.printf.argtypes = [c_char_p];
 * cdll.msvcrt.printf.restype = c_int;
 * cdll.msvcrt.printf("Hi\n");
 *
 * // Or the one-shot .func(name, restype, [argtypes]) form:
 * const printf = cdll.msvcrt.func("printf", c_int, [c_char_p]);
 * printf("Hi\n");
 * ```
 *
 * Libraries are cached per-name so `cdll.msvcrt === cdll.msvcrt`.
 */

/**
 * Create a Proxy-backed namespace that lazily instantiates a DLL class on
 * first attribute access.
 *
 * @param {Function} DllClass - CDLL, WinDLL, or OleDLL constructor.
 * @returns {Proxy} Namespace object with `.<libname>` auto-loading.
 */
// Properties probed by String(), JSON.stringify, util.inspect, test runners
// and frameworks: they are not library names.
// Module interop (`__esModule`, `default`: TypeScript/Babel helpers, a C
// keyword) and Vue reactivity markers (`__v_isRef`, ...) are probes too.
const probes = new Set([
  "then",
  "toJSON",
  "valueOf",
  "constructor",
  "inspect",
  "nodeType",
  "asymmetricMatch",
  "$$typeof",
  "_isMockFunction",
  "@@__IMMUTABLE_ITERABLE__@@",
  "@@__IMMUTABLE_RECORD__@@",
  "__esModule",
  "default",
  "__v_isRef",
  "__v_isReactive",
  "__v_isReadonly",
  "__v_isShallow",
  "__v_skip",
  "__v_raw",
]);

/**
 * True for a property name that JS runtimes and tools probe on any object
 * (Promise resolution, JSON.stringify, test matchers, React): neither a
 * library name nor a C export.
 *
 * @param {string} name - Property name
 * @returns {boolean}
 * @private
 */
export function isProtocolProbe(name) {
  return probes.has(name);
}

export function createLazyLoader(DllClass) {
  const cache = new Map();
  // Python: cdll.LoadLibrary(name, ...) always creates a new instance.
  const LoadLibrary = (name, ...args) => new DllClass(name, ...args);
  const toString = () => `[object LibraryLoader ${DllClass.name}]`;
  // Python LibraryLoader.__getattr__: names starting with "_" are not libraries.
  const isLibraryName = (name) => typeof name === "string" && name !== "" && name[0] !== "_" && !isProtocolProbe(name) && name !== "toString" && name !== "LoadLibrary";
  return new Proxy(Object.create(null), {
    get(_, libName) {
      if (libName === "LoadLibrary") return LoadLibrary;
      if (libName === "toString") return toString;
      if (!isLibraryName(libName)) return undefined;
      if (!cache.has(libName)) {
        cache.set(libName, new DllClass(libName));
      }
      return cache.get(libName);
    },
    has(_, libName) {
      return libName === "LoadLibrary" || libName === "toString" || isLibraryName(libName);
    },
  });
}
