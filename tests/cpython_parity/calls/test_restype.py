"""Result conversion: callable and class restypes, byte-swapped restypes and HRESULT errors."""

import ctypes as c
import re
import sys
import unittest

from .._support import FIXTURE

WINDOWS = sys.platform == "win32"


class Boxed:
    def __init__(self, value):
        self.value = value


class TestRestype(unittest.TestCase):
    def setUp(self):
        self.lib = c.CDLL(str(FIXTURE))

    def test_callable_restype_receives_int_result(self):
        f = self.lib.fixture_scalar_i32
        f.argtypes = [c.c_int32]
        f.restype = lambda n: f"val:{n}"
        self.assertEqual(f(42), "val:42")

    def test_class_restype_is_constructed_from_result(self):
        f = self.lib.fixture_scalar_i32
        f.argtypes = [c.c_int32]
        f.restype = Boxed
        result = f(-4)
        self.assertIsInstance(result, Boxed)
        self.assertEqual(result.value, -4)

    def test_byte_swapped_restype(self):
        f = self.lib.fixture_scalar_i32
        f.argtypes = [c.c_int32]
        f.restype = c.c_int32.__ctype_be__
        self.assertEqual(f(1), 16777216)
        self.assertEqual(f(0x01020304), 67305985)
        g = self.lib.fixture_scalar_i64
        g.argtypes = [c.c_int64]
        g.restype = c.c_int64.__ctype_be__
        self.assertEqual(g(1), 72057594037927936)


def system_text(code):
    # PyErr_SetFromWindowsErr drops trailing blanks and dots.
    return re.sub(r"[\x00-\x20.]+$", "", c.FormatError(code))


@unittest.skipUnless(WINDOWS, "HRESULT is a Windows ctypes type")
class TestHResultRestype(unittest.TestCase):
    def test_failure_raises_os_error_with_system_text(self):
        f = c.CDLL(str(FIXTURE)).fixture_scalar_i32
        f.argtypes = [c.c_int32]
        f.restype = c.HRESULT
        with self.assertRaises(OSError) as caught:
            f(-2147024809)
        error = caught.exception
        self.assertEqual(error.winerror, -2147024809)
        self.assertEqual(error.errno, 22)
        self.assertEqual(error.strerror, system_text(-2147024809))
        self.assertIsNone(error.filename)
        self.assertEqual(str(error), f"[WinError -2147024809] {error.strerror}")

    def test_failure_without_system_text(self):
        f = c.CDLL(str(FIXTURE)).fixture_scalar_i32
        f.argtypes = [c.c_int32]
        f.restype = c.HRESULT
        with self.assertRaises(OSError) as caught:
            f(-1)
        self.assertEqual(caught.exception.winerror, -1)
        self.assertEqual(caught.exception.strerror, "Windows Error 0xffffffff")
        self.assertEqual(str(caught.exception), "[WinError -1] Windows Error 0xffffffff")


if __name__ == "__main__":
    unittest.main()
