/**
 * @file dllist.js
 * @module platform/dllist
 * @description CPython 3.14 `ctypes.util.dllist()`: the shared libraries
 * loaded in the current process, listed with node-ctypes itself as CPython
 * lists them with ctypes (Lib/ctypes/util.py).
 *
 * - Windows: EnumProcessModules + GetModuleFileNameW.
 * - macOS: _dyld_image_count + _dyld_get_image_name.
 * - Other POSIX systems with dl_iterate_phdr (glibc, musl, the BSDs): one
 *   name per loaded object, the main program included (usually "").
 *
 * The bindings are created on first use.
 */

/**
 * Creates `dllist()` for this platform, or returns undefined where CPython
 * defines none (a POSIX system without dl_iterate_phdr).
 *
 * @param {Object} ctypes - The node-ctypes API the implementation uses
 * @returns {(() => string[])|undefined}
 */
export function createDllist(ctypes) {
  if (process.platform === "win32") return windowsDllist(ctypes);
  if (process.platform === "darwin") return darwinDllist(ctypes);
  return phdrDllist(ctypes);
}

function windowsDllist({ WinDLL, POINTER, ARRAY, wintypes, byref, sizeof, get_last_error, FormatError, WinError }) {
  let bindings;
  const bind = () => {
    if (bindings !== undefined) return bindings;
    const { BOOL, DWORD, HANDLE, HMODULE, LPDWORD, LPWSTR, WCHAR } = wintypes;
    const kernel32 = new WinDLL("kernel32", { use_last_error: true });
    const getCurrentProcess = kernel32.GetCurrentProcess;
    getCurrentProcess.restype = HANDLE;
    const getModuleFileName = kernel32.GetModuleFileNameW;
    getModuleFileName.restype = DWORD;
    getModuleFileName.argtypes = [HMODULE, LPWSTR, DWORD];
    const psapi = new WinDLL("psapi", { use_last_error: true });
    const enumProcessModules = psapi.EnumProcessModules;
    enumProcessModules.restype = BOOL;
    enumProcessModules.argtypes = [HANDLE, POINTER(HMODULE), DWORD, LPDWORD];
    bindings = { getCurrentProcess, getModuleFileName, enumProcessModules, HMODULE, DWORD, WCHAR };
    return bindings;
  };

  // UNICODE_STRING_MAX_CHARS
  const kMaxPath = 32767;

  return function dllist() {
    const { getCurrentProcess, getModuleFileName, enumProcessModules, HMODULE, DWORD, WCHAR } = bind();
    const hProcess = getCurrentProcess();
    const spaceNeeded = new DWORD();
    let n = 1024;
    let modules;
    for (;;) {
      modules = new (ARRAY(HMODULE, n))();
      if (!enumProcessModules(hProcess, modules, sizeof(modules), byref(spaceNeeded))) {
        const err = get_last_error();
        throw WinError(err, `EnumProcessModules failed: ${FormatError(err).trim()}`);
      }
      const needed = Math.floor(Number(spaceNeeded.value) / sizeof(HMODULE));
      if (needed <= n) {
        n = needed;
        break;
      }
      n = needed;
    }
    const name = new (ARRAY(WCHAR, kMaxPath))();
    const libraries = [];
    for (let i = 0; i < n; i++) {
      if (getModuleFileName(modules[i], name, kMaxPath)) libraries.push(name.value);
    }
    return libraries;
  };
}

function darwinDllist({ CDLL, c_char_p, c_uint32 }) {
  let bindings;
  const bind = () => {
    if (bindings !== undefined) return bindings;
    // The process's own symbols: libSystem, which every program links.
    const libc = new CDLL(null);
    const imageCount = libc._dyld_image_count;
    imageCount.restype = c_uint32;
    imageCount.argtypes = [];
    const imageName = libc._dyld_get_image_name;
    imageName.restype = c_char_p;
    imageName.argtypes = [c_uint32];
    bindings = { imageCount, imageName };
    return bindings;
  };

  return function dllist() {
    const { imageCount, imageName } = bind();
    const count = imageCount();
    const libraries = [];
    for (let i = 0; i < count; i++) {
      const name = imageName(i);
      if (name !== null) libraries.push(name);
    }
    return libraries;
  };
}

function phdrDllist({ CDLL, CFUNCTYPE, Structure, POINTER, c_int, c_size_t, c_void_p, c_char_p, c_ushort }) {
  let libc;
  try {
    libc = new CDLL(null);
  } catch {
    return undefined;
  }
  if (!("dl_iterate_phdr" in libc)) return undefined;

  let bindings;
  // The list being filled by the running dl_iterate_phdr (it calls back
  // synchronously, on the calling thread).
  let libraries;
  const bind = () => {
    if (bindings !== undefined) return bindings;
    class dl_phdr_info extends Structure {
      static _fields_ = [
        ["dlpi_addr", c_void_p],
        ["dlpi_name", c_char_p],
        ["dlpi_phdr", c_void_p],
        ["dlpi_phnum", c_ushort],
      ];
    }
    const callbackType = CFUNCTYPE(c_int, POINTER(dl_phdr_info), c_size_t, c_void_p);
    // Kept for the life of the process, as CPython's module-level callback.
    const infoCallback = callbackType((info) => {
      libraries.push(info.contents.dlpi_name ?? "");
      return 0;
    });
    const iterate = libc.dl_iterate_phdr;
    iterate.argtypes = [callbackType, c_void_p];
    iterate.restype = c_int;
    bindings = { iterate, infoCallback };
    return bindings;
  };

  return function dllist() {
    const { iterate, infoCallback } = bind();
    const outer = libraries;
    libraries = [];
    try {
      iterate(infoCallback, null);
      return libraries;
    } finally {
      libraries = outer;
    }
  };
}
