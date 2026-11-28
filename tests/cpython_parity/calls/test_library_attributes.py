"""CDLL attribute and item lookup of exports, library name and handle, in_dll lookup errors."""

import ctypes as c
import sys
import unittest

from .._support import FIXTURE

WINDOWS = sys.platform == "win32"


class TestLibraryAttributes(unittest.TestCase):
    def test_missing_export_raises_attribute_error(self):
        lib = c.CDLL(str(FIXTURE))
        with self.assertRaises(AttributeError) as caught:
            lib.fixture_no_such_export
        # POSIX: the dlerror() text, which names the symbol.
        if WINDOWS:
            self.assertEqual(str(caught.exception), "function 'fixture_no_such_export' not found")
        else:
            self.assertIn("fixture_no_such_export", str(caught.exception))
        self.assertFalse(hasattr(lib, "fixture_no_such_export"))
        self.assertTrue(hasattr(lib, "fixture_scalar_i32"))

    def test_attribute_functions_have_pointer_size(self):
        lib = c.CDLL(str(FIXTURE))
        self.assertEqual(c.sizeof(lib.fixture_scalar_i32), c.sizeof(c.c_void_p))
        self.assertEqual(c.alignment(lib.fixture_scalar_i32), c.alignment(c.c_void_p))
    def test_dunder_names_are_not_looked_up_as_exports(self):
        lib = c.CDLL(str(FIXTURE))
        self.assertFalse(hasattr(lib, "__fixture_scalar_i32__"))
        self.assertFalse(hasattr(lib, "__then__"))

    def test_attribute_access_is_cached_and_item_access_is_not(self):
        lib = c.CDLL(str(FIXTURE))
        self.assertIs(lib.fixture_scalar_i32, lib.fixture_scalar_i32)
        first = lib["fixture_scalar_i32"]
        self.assertIsNot(first, lib["fixture_scalar_i32"])
        self.assertIsNot(first, lib.fixture_scalar_i32)
        first.argtypes = [c.c_int32]
        self.assertEqual(first(-9), -9)

    def test_item_access_to_missing_export_raises_attribute_error(self):
        lib = c.CDLL(str(FIXTURE))
        with self.assertRaises(AttributeError):
            lib["fixture_no_such_export"]

    def test_item_access_reaches_export_named_like_a_member(self):
        lib = c.CDLL(str(FIXTURE))
        func = lib["func"]
        func.argtypes = [c.c_int32]
        func.restype = c.c_int32
        self.assertEqual(func(5), 15)

    def test_functions_looked_up_by_name_have_a_name(self):
        lib = c.CDLL(str(FIXTURE))
        self.assertEqual(lib.fixture_scalar_i32.__name__, "fixture_scalar_i32")
        self.assertEqual(lib["fixture_scalar_i32"].__name__, "fixture_scalar_i32")
        with self.assertRaisesRegex(TypeError, "^function name must be string, bytes object or integer$"):
            lib[1.5]
        with self.assertRaisesRegex(TypeError, "^function name must be string, bytes object or integer$"):
            lib[None]

    def test_signature_attributes_are_validated(self):
        f = c.CDLL(str(FIXTURE)).fixture_scalar_i32
        f.argtypes = [c.c_int32]
        f.restype = c.c_int32
        with self.assertRaisesRegex(TypeError, r"^item 1 in _argtypes_ has no from_param method$"):
            f.argtypes = [None]
        with self.assertRaisesRegex(TypeError, r"^item 2 in _argtypes_ has no from_param method$"):
            f.argtypes = [c.c_int32, "x"]
        with self.assertRaisesRegex(TypeError, r"^_argtypes_ must be a sequence of types$"):
            f.argtypes = 5
        with self.assertRaisesRegex(TypeError, r"^restype must be a type, a callable, or None$"):
            f.restype = "x"
        with self.assertRaisesRegex(TypeError, r"^the errcheck attribute must be callable$"):
            f.errcheck = 5
        self.assertEqual(f(-3), -3)

    @unittest.skipUnless(WINDOWS, "Windows only")
    def test_library_load_errors(self):
        with self.assertRaisesRegex(OSError, r"^\[WinError 87\] "):
            c.CDLL("")
        with self.assertRaisesRegex(OSError, r"^Could not find module 'nope_does_not_exist\.dll' \(or one of its dependencies\)\. Try using the full path with constructor syntax\.$"):
            c.CDLL("nope_does_not_exist.dll")

    @unittest.skipUnless(WINDOWS, "Windows only")
    def test_item_access_by_ordinal(self):
        lib = c.CDLL(str(FIXTURE))
        first = lib[1]
        self.assertFalse(hasattr(first, "__name__"))
        self.assertEqual(c.cast(first, c.c_void_p).value, c.cast(lib[True], c.c_void_p).value)
        with self.assertRaisesRegex(AttributeError, "^function ordinal 65535 not found$"):
            lib[-1]
        with self.assertRaisesRegex(AttributeError, "^function ordinal 4464 not found$"):
            lib[70000]

    def test_library_from_handle_has_no_name(self):
        lib = c.CDLL(str(FIXTURE))
        self.assertEqual(lib._name, str(FIXTURE))
        alias = c.CDLL(None, handle=lib._handle)
        self.assertIsNone(alias._name)
        self.assertEqual(alias._handle, lib._handle)

    def test_zero_handle_is_kept(self):
        self.assertEqual(c.CDLL(None, handle=0)._handle, 0)

    def test_negative_handle_is_accepted(self):
        self.assertIsNone(c.CDLL(None, handle=-1)._name)
        self.assertEqual(c.CDLL(None, handle=-1)._handle, -1)
        for handle in (2**64, -(2**63) - 1):
            with self.assertRaisesRegex(ValueError, "^could not convert the _handle attribute to a pointer$"):
                c.CDLL(None, handle=handle).fixture_scalar_i32

    def test_embedded_null_in_name_raises_value_error(self):
        # A name without separators: Windows makes a path absolute first.
        expected = "^embedded null character$" if WINDOWS else "^embedded null byte$"
        with self.assertRaisesRegex(ValueError, expected):
            c.CDLL("ctypes_test_fixture\0")

    def test_in_dll_missing_symbol_raises_value_error(self):
        lib = c.CDLL(str(FIXTURE))
        # POSIX: the dlerror() text, which names the symbol.
        expected = "^symbol 'fixture_no_such_symbol' not found$" if WINDOWS else "fixture_no_such_symbol"
        with self.assertRaisesRegex(ValueError, expected):
            c.c_int32.in_dll(lib, "fixture_no_such_symbol")


if __name__ == "__main__":
    unittest.main()
