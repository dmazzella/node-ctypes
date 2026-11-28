"""find_library() results and library loading errors."""

import ctypes as c
import ctypes.util
import os
import sys
import unittest

from .._support import FIXTURE

WINDOWS = sys.platform == "win32"


class TestFindLibrary(unittest.TestCase):
    def test_missing_library_returns_none(self):
        self.assertIsNone(ctypes.util.find_library("nonexistent_ctypes_test_library_xyz"))

    @unittest.skipUnless(WINDOWS, "Windows only")
    def test_posix_library_names_return_none_on_windows(self):
        for name in ("c", "m", "ssl", "crypt"):
            self.assertIsNone(ctypes.util.find_library(name), name)

    @unittest.skipUnless(WINDOWS, "Windows only")
    def test_found_dll_is_absolute_path(self):
        name = ctypes.util.find_library("kernel32")
        self.assertTrue(os.path.isabs(name))
        self.assertEqual(os.path.basename(name).lower(), "kernel32.dll")
        self.assertEqual(ctypes.util.find_library("kernel32.dll"), name)

    @unittest.skipUnless(WINDOWS, "Windows only")
    def test_dll_in_path_directory_is_found_and_loads(self):
        directory = str(FIXTURE.parent)
        saved = os.environ["PATH"]
        os.environ["PATH"] = saved + os.pathsep + directory
        try:
            name = ctypes.util.find_library("ctypes_test_fixture")
        finally:
            os.environ["PATH"] = saved
        self.assertEqual(name, os.path.join(directory, "ctypes_test_fixture.dll"))
        lib = c.CDLL(name)
        f = lib.fixture_scalar_i32
        f.argtypes = [c.c_int32]
        f.restype = c.c_int32
        self.assertEqual(f(-7), -7)


class TestLibraryLoading(unittest.TestCase):
    @unittest.skipUnless(WINDOWS, "Windows only")
    def test_none_name_requires_handle_on_windows(self):
        for Loader in (c.CDLL, c.WinDLL, c.OleDLL):
            with self.assertRaisesRegex(TypeError, r"^LoadLibrary\(\) argument 1 must be str, not None$"):
                Loader(None)
        lib = c.CDLL(str(FIXTURE))
        view = c.CDLL(None, handle=lib._handle)
        self.assertEqual(view._handle, lib._handle)
        self.assertIsNone(view._name)


if __name__ == "__main__":
    unittest.main()
