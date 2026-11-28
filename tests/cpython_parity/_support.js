import path from "node:path";
import { addressof, sizeof, string_at } from "node-ctypes";

export const LIBC = process.platform === "win32" ? "msvcrt.dll" : process.platform === "darwin" ? "libc.dylib" : "libc.so.6";
export const FIXTURE = path.join(import.meta.dirname, "../../build/fixture", `ctypes_test_fixture${process.platform === "win32" ? ".dll" : process.platform === "darwin" ? ".dylib" : ".so"}`);

// Skip reason (or false) for calls to a genuinely variadic C function with
// floating-point (or floating-point structure) arguments beyond argtypes.
export const SKIP_WINDOWS_ARM64_VARIADIC_FP =
  process.platform === "win32" && process.arch === "arm64" && "CPython on Windows prepares extra arguments with ffi_prep_cif, so variadic floating-point arguments are not passed per the Windows ARM64 variadic convention";

export function bytes(value) {
  return Buffer.from(string_at(addressof(value), sizeof(value)), "latin1");
}
