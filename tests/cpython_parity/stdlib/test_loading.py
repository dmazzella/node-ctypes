import ctypes
import os
import unittest
from ctypes import CDLL, CFUNCTYPE, addressof, c_int, c_void_p, cdll
from ctypes.util import find_library
from .._support import FIXTURE, LIBC


libc_name = find_library("c") or LIBC


class LoaderTest(unittest.TestCase):
    unknowndll = "xxrandomnamexx"

    def test_load(self):
        if libc_name is None:
            self.skipTest("could not find library to load")
        CDLL(libc_name)
        CDLL(os.path.basename(libc_name))
        with self.assertRaises(OSError):
            CDLL(self.unknowndll)

    def test_load_version(self):
        if libc_name is None or os.path.basename(libc_name) != "libc.so.6":
            self.skipTest("wrong libc path for test")
        cdll.LoadLibrary("libc.so.6")
        with self.assertRaises(OSError):
            cdll.LoadLibrary("libc.so.9")
        with self.assertRaises(OSError):
            cdll.LoadLibrary(self.unknowndll)

    def test_find(self):
        found = False
        for name in ("c", "m"):
            lib = find_library(name)
            if lib:
                found = True
                cdll.LoadLibrary(lib)
                CDLL(lib)
        if not found:
            self.skipTest("Could not find c and m libraries")

    @unittest.skipUnless(os.name == "nt", "test specific to Windows")
    def test_load_library(self):
        ctypes.windll.kernel32.GetModuleHandleW
        ctypes.windll["kernel32"].GetModuleHandleW
        ctypes.windll.LoadLibrary("kernel32").GetModuleHandleW
        ctypes.WinDLL("kernel32").GetModuleHandleW
        self.assertRaises(ValueError, ctypes.windll.LoadLibrary, "kernel32\0")

    @unittest.skipUnless(os.name == "nt", "test specific to Windows")
    def test_load_hasattr(self):
        self.assertFalse(hasattr(ctypes.windll, "test"))

    def test_handle_and_name(self):
        if libc_name is None:
            self.skipTest("could not find library to load")
        lib = CDLL(libc_name)
        self.assertEqual(lib._name, libc_name)
        self.assertIsInstance(lib._handle, int)
        self.assertGreater(lib._handle, 0)
        alias = CDLL(libc_name, handle=lib._handle)
        self.assertEqual(alias._handle, lib._handle)
        self.assertEqual(alias._name, libc_name)
        self.assertEqual(alias.abs(-7), 7)

    @unittest.skipUnless(os.name == "nt", "test specific to Windows")
    def test_load_ordinal_functions(self):
        dll = ctypes.WinDLL(str(FIXTURE))
        func_ord = dll[1]
        func_name = dll.fixture_ordinal_1
        a_ord = addressof(func_ord)
        a_name = addressof(func_name)
        f_ord_addr = c_void_p.from_address(a_ord).value
        f_name_addr = c_void_p.from_address(a_name).value
        self.assertEqual(hex(f_ord_addr), hex(f_name_addr))
        self.assertEqual(CFUNCTYPE(c_int, c_int)((1, dll))(41), 42)
        with self.assertRaises(Exception):
            _ = dll[9999]


if __name__ == "__main__":
    unittest.main()
