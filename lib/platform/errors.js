/**
 * @file errors.js
 * @module platform/errors
 * @description Windows error formatting helpers.
 *
 * Provides `FormatError` and `WinError` — the Python ctypes equivalents of
 * `ctypes.FormatError()` and `ctypes.WinError()`. These wrap the Win32
 * `FormatMessageW` API to turn a numeric error code into a human-readable
 * message and (for `WinError`) an `Error` object with a `winerror` property.
 *
 * **Note**: `get_errno` / `set_errno` / `get_last_error` / `set_last_error`
 * read/write the private thread-local ctypes slots of the native addon (Python
 * ctypes parity): a library opened with `{ use_errno: true }` /
 * `{ use_last_error: true }` swaps them with the system values around each call.
 * `GetLastError()` / `SetLastError()` and the defaults of `WinError()` /
 * `FormatError()` use the system `kernel32.GetLastError` / `SetLastError`, as
 * `ctypes.GetLastError` (which is `windll.kernel32.GetLastError`) does.
 */

// Lazy-loaded Windows error functions (FormatMessageW, LocalFree)
let _win_error_funcs = null;
// kernel32 GetLastError / SetLastError, bound before any user call: loading
// kernel32 later would overwrite the system value the caller wants to read.
let _system_last_error = null;

/**
 * Binds kernel32 `GetLastError` / `SetLastError` (Windows only). Called once
 * while the module loads, so that a later `GetLastError()` / `WinError()`
 * reads the value of the user's last call instead of the loader's.
 *
 * @param {Function} WinDLL - WinDLL class reference
 * @param {Object} c_uint32 - c_uint32 type reference
 * @param {Object} c_void - c_void type reference
 * @private
 */
export function initSystemLastError(WinDLL, c_uint32, c_void) {
  if (_system_last_error !== null || process.platform !== "win32") return;
  try {
    const kernel32 = new WinDLL("kernel32.dll");
    _system_last_error = {
      get: kernel32.func("GetLastError", c_uint32, []),
      set: kernel32.func("SetLastError", c_void, [c_uint32]),
      _lib: kernel32,
    };
    // The first native calls of the process complete one-time setup that can
    // overwrite the thread's last error: run it here, not after a user call.
    _system_last_error.set(_system_last_error.get());
  } catch (e) {
    _system_last_error = { error: e.message };
  }
}

/**
 * Initializes Windows error functions (lazy loading).
 * Only available on Windows platform.
 *
 * @param {Function} WinDLL - WinDLL class reference
 * @param {Object} c_uint32 - c_uint32 type reference
 * @param {Object} c_void - c_void type reference
 * @param {Object} c_void_p - c_void_p type reference
 * @returns {Object} Windows error functions object (or { error } sentinel)
 * @private
 */
function _initWinError(WinDLL, c_uint32, c_void, c_void_p) {
  if (_win_error_funcs) return _win_error_funcs;

  if (process.platform !== "win32") {
    _win_error_funcs = { error: "Windows only" };
    return _win_error_funcs;
  }

  try {
    const kernel32 = new WinDLL("kernel32.dll");
    _win_error_funcs = {
      FormatMessageW: kernel32.func("FormatMessageW", c_uint32, [c_uint32, c_void_p, c_uint32, c_uint32, c_void_p, c_uint32, c_void_p]),
      LocalFree: kernel32.func("LocalFree", c_void_p, [c_void_p]),
      _lib: kernel32,
    };
  } catch (e) {
    _win_error_funcs = { error: e.message };
  }

  return _win_error_funcs;
}

function systemLastError(name) {
  if (process.platform !== "win32") throw new Error(`${name} not available: Windows only`);
  if (_system_last_error === null || _system_last_error.error !== undefined) {
    throw new Error(`${name} not available: ${_system_last_error?.error ?? "kernel32 not bound"}`);
  }
  return _system_last_error;
}

/**
 * The system (thread-local) `GetLastError()` value, read from kernel32.dll as
 * Python's `ctypes.GetLastError` does. **Windows only.**
 *
 * @returns {number} Last error code of the calling thread, as a signed 32-bit value
 * @throws {Error} If not on Windows
 */
export function getSystemLastError() {
  // ctypes.GetLastError is windll.kernel32.GetLastError with the default c_int
  // restype: a DWORD with the high bit set (an HRESULT) reads as negative.
  return systemLastError("GetLastError").get() | 0;
}

/**
 * Sets the system (thread-local) last error through kernel32 `SetLastError`.
 * **Windows only.**
 *
 * @param {number} code - Error code
 * @throws {Error} If not on Windows
 */
export function setSystemLastError(code) {
  systemLastError("SetLastError").set(code);
}

/**
 * Formats a Windows error code into a human-readable message.
 *
 * **Windows Only.**
 *
 * **Python ctypes Compatibility**: Direct equivalent to `ctypes.FormatError()`.
 *
 * @param {number} code - Error code
 * @param {Function} WinDLL - WinDLL class reference
 * @param {Function} alloc - alloc function reference
 * @param {Object} c_uint32 - c_uint32 type reference
 * @param {Object} c_void - c_void type reference
 * @param {Object} c_void_p - c_void_p type reference
 * @param {Function} [ptrToBuffer] - Optional ptrToBuffer helper for FORMAT_MESSAGE_ALLOCATE_BUFFER
 * @returns {string} Formatted error message
 * @throws {Error} If not on Windows or kernel32.dll unavailable
 */
export function FormatError(code, WinDLL, alloc, c_uint32, c_void, c_void_p, ptrToBuffer) {
  if (process.platform !== "win32") throw new Error("FormatError not available: Windows only");
  code = cLongCode(code);
  // Loading kernel32 and the first native calls can change the thread's last
  // error: the default code and a later argument-less WinError() /
  // GetLastError() must still see the caller's value.
  const system = _system_last_error?.error === undefined ? _system_last_error : null;
  const saved = system?.get();
  // CPython format_error: a code of 0 (the default) formats GetLastError().
  if (code === 0) code = getSystemLastError();
  try {
    const funcs = _initWinError(WinDLL, c_uint32, c_void, c_void_p);
    if (funcs.error) {
      throw new Error("FormatError not available: " + funcs.error);
    }
    return formatMessage(funcs, code, alloc, c_void_p, ptrToBuffer);
  } finally {
    system?.set(saved);
  }
}

const isIntegerCode = (code) => typeof code === "bigint" || typeof code === "boolean" || (typeof code === "number" && Number.isInteger(code));

// A Windows error code as a C long (32 bits on Windows), as CPython reads it:
// FormatError parses it with "|i" and OSError reads winerror with PyLong_AsLong.
function cLongCode(code) {
  if (!isIntegerCode(code)) {
    const name = typeof code === "number" ? "float" : typeof code === "string" ? "str" : code === null || code === undefined ? "NoneType" : (code.constructor?.name ?? typeof code);
    throw new TypeError(`'${name}' object cannot be interpreted as an integer`);
  }
  if (code < -0x80000000 || code > 0x7fffffff) throw new RangeError("Python int too large to convert to C long");
  return Number(code);
}

function formatMessage(funcs, code, alloc, c_void_p, ptrToBuffer) {
  const FORMAT_MESSAGE_ALLOCATE_BUFFER = 0x00000100;
  const FORMAT_MESSAGE_FROM_SYSTEM = 0x00001000;
  const FORMAT_MESSAGE_IGNORE_INSERTS = 0x00000200;

  if (typeof ptrToBuffer === "function") {
    const ptrSlot = alloc(c_void_p._size);
    const len = funcs.FormatMessageW(FORMAT_MESSAGE_ALLOCATE_BUFFER | FORMAT_MESSAGE_FROM_SYSTEM | FORMAT_MESSAGE_IGNORE_INSERTS, null, code, 0, ptrSlot, 0, null);
    if (len === 0) {
      return "<no description>";
    }
    const addr = c_void_p._reader(ptrSlot, 0);
    if (!addr) {
      return "<no description>";
    }
    try {
      const view = ptrToBuffer(addr, len * 2);
      // CPython (callproc.c FormatError) drops every trailing iswspace character.
      return view ? view.toString("utf16le", 0, len * 2).trimEnd() : "<no description>";
    } finally {
      funcs.LocalFree(addr);
    }
  }

  const bufSize = 512;
  const buf = alloc(bufSize * 2); // Wide chars

  const len = funcs.FormatMessageW(
    FORMAT_MESSAGE_FROM_SYSTEM | FORMAT_MESSAGE_IGNORE_INSERTS,
    null,
    code,
    0, // Default language
    buf,
    bufSize,
    null,
  );

  if (len === 0) {
    return "<no description>";
  }

  // Convert from UTF-16LE to string, trimming trailing whitespace as CPython does
  return buf.toString("utf16le", 0, len * 2).trimEnd();
}

/**
 * Creates an Error object from a Windows error code.
 *
 * **Windows Only.**
 *
 * **Python ctypes Compatibility**: Direct equivalent to `ctypes.WinError()`.
 *
 * @param {number} code - Error code
 * @param {Function} WinDLL - WinDLL class reference
 * @param {Function} alloc - alloc function reference
 * @param {Object} c_uint32 - c_uint32 type reference
 * @param {Object} c_void - c_void type reference
 * @param {Object} c_void_p - c_void_p type reference
 * @returns {Error} Error with `.winerror = code` and a formatted message
 */
export function WinError(code, WinDLL, alloc, c_uint32, c_void, c_void_p, descr, ptrToBuffer) {
  const msg = descr ?? FormatError(code, WinDLL, alloc, c_uint32, c_void, c_void_p, ptrToBuffer);
  // With an explicit descr, OSError still converts an integer winerror to a C long.
  if (isIntegerCode(code)) {
    const value = cLongCode(code);
    if (typeof code === "bigint") code = value;
  }
  const err = new Error(`[WinError ${code}] ${msg}`);
  // Python: OSError(None, descr, None, code) — errno derived from winerror.
  err.winerror = code;
  err.errno = winerrorToErrno(code);
  err.strerror = msg;
  err.filename = null;
  err.filename2 = null;
  return err;
}

// errno (Microsoft CRT values) of a Windows error code, as CPython's
// winerror_to_errno (PC/errmap.h).
const ENOENT = 2;
const errnoGroups = [
  [ENOENT, [2, 3, 15, 18, 53, 67, 161, 206]],
  [7, [10]], // E2BIG
  [8, [11, 188, 189, 190, 191, 192, 193, 194, 195, 196, 197, 198, 199, 200, 201, 202]], // ENOEXEC
  [9, [6, 114, 130]], // EBADF
  [10, [128, 129]], // ECHILD
  [11, [89, 164, 215]], // EAGAIN
  [12, [7, 8, 9, 1816]], // ENOMEM
  [13, [5, 16, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 65, 82, 83, 108, 132, 158, 167]], // EACCES
  [17, [80, 183]], // EEXIST
  [18, [17]], // EXDEV
  [20, [267]], // ENOTDIR
  [24, [4]], // EMFILE
  [28, [112]], // ENOSPC
  [32, [109, 232]], // EPIPE
  [41, [145]], // ENOTEMPTY
  [42, [1113]], // EILSEQ
  [138, [258]], // ETIMEDOUT
];
const errnoByWinerror = new Map(errnoGroups.flatMap(([errno, codes]) => codes.map((code) => [code, errno])));
const EINVAL = 22;

/**
 * errno of a Windows error code (CPython `winerror_to_errno`).
 *
 * @param {number} winerror - Windows error code (or FACILITY_WIN32 HRESULT)
 * @returns {number} errno value
 */
export function winerrorToErrno(winerror) {
  let code = winerror >>> 0;
  if ((code & 0xffff0000) >>> 0 === 0x80070000) code &= 0xffff;
  if (code >= 10000 && code < 12000) {
    // Winsock: the codes are already errno values (some offset by 10000).
    return [10004, 10009, 10013, 10014, 10022, 10024].includes(code) ? code - 10000 : code;
  }
  return errnoByWinerror.get(code) ?? EINVAL;
}

/**
 * Raised when a foreign function call cannot convert one of the passed
 * arguments (Python ctypes `ctypes.ArgumentError`). Subclass of `TypeError`.
 *
 * @example
 * ```javascript
 * try {
 *   abs("12");
 * } catch (e) {
 *   if (e instanceof ArgumentError) console.log(e.message); // "argument 1: TypeError: ..."
 * }
 * ```
 */
export class ArgumentError extends TypeError {
  constructor(message, options) {
    super(message, options);
    this.name = "ArgumentError";
  }
}

/**
 * Python's AttributeError: a missing library export (`lib.missing`,
 * `lib.__getitem__("missing")`) or an `_anonymous_` name that is not a field.
 * Its `name` is "AttributeError".
 */
export class AttributeError extends Error {}
Object.defineProperty(AttributeError.prototype, "name", { value: "AttributeError", writable: true, configurable: true });
