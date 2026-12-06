/**
 * @file find-library.js
 * @module platform/find-library
 * @description Cross-platform library name resolver, mirroring CPython's
 * `ctypes.util.find_library()`.
 *
 * Resolves a bare library name like "c", "ssl", "user32" to a platform-specific
 * filename or path suitable for passing to CDLL/WinDLL, or `null` when the
 * library cannot be found (on Windows also for "c" and "m", as in CPython).
 *
 * **Python ctypes Compatibility**:
 * Direct equivalent to Python's `ctypes.util.find_library(name)`.
 *
 * @example
 * ```javascript
 * import { find_library, CDLL } from "node-ctypes";
 * const path = find_library("z");
 * const libz = path === null ? null : new CDLL(path);
 * ```
 */

import { execSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";

// ntpath.join(directory, name) without normalization: CPython returns the
// joined PATH entry as spelled.
function joinWindows(directory, name) {
  if (/^[a-zA-Z]:/.test(name) || /^[\\/]{2}/.test(name)) return name;
  if (/^[\\/]/.test(name)) {
    const drive = /^[a-zA-Z]:/.exec(directory)?.[0] ?? "";
    return drive + name;
  }
  if (directory === "" || /[\\/:]$/.test(directory)) return directory + name;
  return `${directory}\\${name}`;
}

// ctypes.util.find_library on Windows (CPython 3.14): "c" and "m" have no
// loadable CRT since VS 2015 (find_msvcrt() is None); any other name is looked
// up in the PATH directories only, as given and then with ".dll", and the
// full path found is returned.
function findLibraryWindows(name) {
  if (name === "c" || name === "m") return null;
  const pathValue = process.env.PATH;
  if (pathValue === undefined) return null;
  for (const directory of pathValue.split(";")) {
    let fname = joinWindows(directory, name);
    if (isFile(fname)) return fname;
    if (fname.toLowerCase().endsWith(".dll")) continue;
    fname += ".dll";
    if (isFile(fname)) return fname;
  }
  return null;
}

// Search order of ctypes.macholib.dyld.dyld_find: DYLD_* paths, then the
// fallback directories of dyld, with Homebrew first as in Homebrew's Python
// (Apple's /usr/lib/libssl.dylib and libcrypto.dylib abort the process).
function findLibraryDarwin(name, inSharedCache) {
  const home = os.homedir();
  const envDirs = (variable) => (process.env[variable] ?? "").split(":").filter(Boolean);
  const libDirs = [...envDirs("DYLD_LIBRARY_PATH"), ...envDirs("DYLD_FALLBACK_LIBRARY_PATH"), "/opt/homebrew/lib", path.join(home, "lib"), "/usr/local/lib", "/lib", "/usr/lib"];
  const frameworkDirs = [
    ...envDirs("DYLD_FRAMEWORK_PATH"),
    ...envDirs("DYLD_FALLBACK_FRAMEWORK_PATH"),
    "/opt/homebrew/Frameworks",
    path.join(home, "Library/Frameworks"),
    "/Library/Frameworks",
    "/Network/Library/Frameworks",
    "/System/Library/Frameworks",
  ];
  const candidates = [
    ...libDirs.map((dir) => path.join(dir, `lib${name}.dylib`)),
    ...libDirs.map((dir) => path.join(dir, `${name}.dylib`)),
    ...frameworkDirs.map((dir) => path.join(dir, `${name}.framework`, name)),
    `/opt/homebrew/opt/${name}/lib/lib${name}.dylib`,
  ];
  for (const candidate of candidates) {
    if (isFile(candidate) || inSharedCache(candidate)) return candidate;
  }
  return null;
}

function isFile(file) {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

// ABI tag in `ldconfig -p` for the current process architecture, matching
// CPython's `ctypes.util._findSoname_ldconfig` mach_map on multiarch systems.
function ldconfigAbi() {
  switch (os.arch()) {
    case "x64":
      return "libc6,x86-64";
    case "arm64":
      return "libc6,AArch64";
    case "ppc64":
    case "s390x":
      return "libc6,64bit";
    default:
      return "libc6";
  }
}

function linuxMultiarchDirs() {
  switch (os.arch()) {
    case "x64":
      return ["/lib/x86_64-linux-gnu", "/usr/lib/x86_64-linux-gnu"];
    case "arm64":
      return ["/lib/aarch64-linux-gnu", "/usr/lib/aarch64-linux-gnu"];
    case "ia32":
      return ["/lib/i386-linux-gnu", "/usr/lib/i386-linux-gnu"];
    case "arm":
      return ["/lib/arm-linux-gnueabihf", "/usr/lib/arm-linux-gnueabihf", "/lib/arm-linux-gnueabi", "/usr/lib/arm-linux-gnueabi"];
    default:
      return [];
  }
}

// Numeric soname version comparison ("so.1.10" > "so.1.9").
function compareVersions(a, b) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? -1) - (pb[i] ?? -1);
    if (d !== 0) return d;
  }
  return 0;
}

function findLibraryLinux(name) {
  // 1) ldconfig cache, as ctypes.util._findSoname_ldconfig: the soname (e.g.
  //    "libc.so.6") of the first entry with the ABI of this process.
  try {
    const out = execSync("/sbin/ldconfig -p", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, LC_ALL: "C", LANG: "C" } });
    const re = new RegExp(`\\s+(lib${escapeRegex(name)}\\.[^\\s]+)\\s+\\(${escapeRegex(ldconfigAbi())}`);
    const m = out.match(re);
    if (m) return m[1];
  } catch {}

  // 2) Walk LD_LIBRARY_PATH and common directories: highest versioned soname, then the bare name.
  const ldDirs = (process.env.LD_LIBRARY_PATH ?? "").split(":").filter(Boolean);
  const dirs = [...ldDirs, ...linuxMultiarchDirs(), "/usr/lib", "/usr/lib64", "/usr/local/lib", "/lib", "/lib64"];
  const prefix = `lib${name}.so.`;
  for (const dir of dirs) {
    let versions = [];
    try {
      versions = readdirSync(dir)
        .filter((entry) => entry.startsWith(prefix) && /^\d+(\.\d+)*$/.test(entry.slice(prefix.length)))
        .map((entry) => entry.slice(prefix.length));
    } catch {}
    if (versions.length > 0) {
      versions.sort(compareVersions);
      return path.join(dir, prefix + versions[versions.length - 1]);
    }
    const bare = path.join(dir, `lib${name}.so`);
    if (existsSync(bare)) return bare;
  }

  // On musl Linux (e.g. Alpine), libm/libpthread/libdl/librt live inside libc.
  if (name === "m" || name === "pthread" || name === "dl" || name === "rt") {
    try {
      if (readdirSync("/lib").some((entry) => entry.startsWith("ld-musl-"))) {
        return findLibraryLinux("c");
      }
    } catch {}
  }

  return null;
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Resolve a library name to a platform-specific filename/path.
 *
 * @param {string} name - Bare library name (e.g. "c", "ssl", "user32").
 * @param {Object} [native] - Native module (dyld shared cache lookup on macOS)
 * @returns {string|null} Resolved filename/path, or null if not found.
 *
 * @example
 * find_library("c")        // "libc.so.6" / null (Windows) / "/usr/lib/libc.dylib"
 * find_library("user32")   // "C:\\WINDOWS\\system32\\user32.dll" (first PATH match)
 */
export function find_library(name, native) {
  if (!name || typeof name !== "string") return null;
  switch (process.platform) {
    case "win32":
      return findLibraryWindows(name);
    case "darwin":
      return findLibraryDarwin(name, (file) => native?.dyldSharedCacheContains?.(file) === true);
    default:
      return findLibraryLinux(name);
  }
}
