import ctypes.util
from pathlib import Path
import sys
import sysconfig
import unittest


LIBC = "msvcrt.dll" if sys.platform == "win32" else ctypes.util.find_library("c")
if LIBC is None:
    raise RuntimeError("The platform C runtime library could not be located")

SUFFIX = ".dll" if sys.platform == "win32" else ".dylib" if sys.platform == "darwin" else ".so"
FIXTURE = Path(__file__).resolve().parents[2] / "build" / "fixture" / f"ctypes_test_fixture{SUFFIX}"

# This process is a Windows ARM64 one (an x64 Python on ARM64 hardware is win-amd64).
WINDOWS_ARM64 = sysconfig.get_platform() == "win-arm64"

# Calls to a genuinely variadic C function with floating-point (or
# floating-point structure) arguments beyond argtypes.
SKIP_WINDOWS_ARM64_VARIADIC_FP = unittest.skipIf(
    WINDOWS_ARM64,
    "CPython on Windows prepares extra arguments with ffi_prep_cif, so variadic floating-point arguments "
    "are not passed per the Windows ARM64 variadic convention",
)
