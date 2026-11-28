"""Native function fields, arrays and explicit function pointer casts."""

import ctypes as c
import sys
import unittest
from .._support import FIXTURE


class TestApiConversions(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.lib = c.CDLL(str(FIXTURE))

    def test_function_pointer_fields_roundtrip(self):
        prototype = c.CFUNCTYPE(c.c_int32, c.c_int32)
        class Record(c.Structure):
            _fields_ = [("function", prototype)]
        source = Record.in_dll(self.lib, "fixture_global_function")
        fn = source.function
        copy = Record()
        copy.function = fn
        self.assertEqual(copy.function(7), 8)
        values = (prototype * 1)()
        values[0] = fn
        self.assertEqual(values[0](7), 8)
        invoke = self.lib.fixture_scalar_callback
        invoke.argtypes = [prototype, c.c_int32]
        invoke.restype = c.c_int32
        self.assertEqual(invoke(fn, 7), 8)
        with self.assertRaises(TypeError):
            copy.function = lambda value: value
        with self.assertRaises(c.ArgumentError):
            invoke(lambda value: value, 7)

    def test_explicit_function_pointer_casts(self):
        prototype = c.CFUNCTYPE(c.c_int32, c.c_int32)
        invoke = self.lib.fixture_scalar_callback
        invoke.argtypes = [prototype, c.c_int32]
        invoke.restype = c.c_int32
        direct = prototype(("fixture_scalar_i32", self.lib))
        attribute = self.lib.fixture_scalar_i32
        attribute.argtypes = [c.c_int32]
        attribute.restype = c.c_int32
        self.assertEqual(invoke(direct, 7), 7)
        self.assertEqual(invoke(c.cast(attribute, prototype), 8), 8)

    def test_null_function_pointers(self):
        prototype = c.CFUNCTYPE(c.c_int32, c.c_int32)
        address = self.lib.fixture_address
        address.argtypes = [prototype]
        address.restype = c.c_size_t
        for null in (prototype(), prototype(0), c.cast(None, prototype), c.cast(0, prototype)):
            self.assertIsNone(c.cast(null, c.c_void_p).value)
            self.assertEqual(address(null), 0)
        with self.assertRaises(TypeError):
            prototype(None)
        # An address beyond the pointer width: PyLong_AsVoidPtr's OverflowError.
        bits = 8 * c.sizeof(c.c_void_p)
        via_long = not (sys.platform == "win32" and bits == 64)
        with self.assertRaisesRegex(OverflowError, "^Python int too large to convert to C unsigned long$" if via_long else "^int too big to convert$"):
            prototype(2**bits)
        with self.assertRaisesRegex(OverflowError, "^Python int too large to convert to C long$" if via_long else "^int too big to convert$"):
            prototype(-(2 ** (bits - 1)) - 1)
        # Calling one: OSError from the SEH on Windows, a crash on POSIX.
        if sys.platform == "win32":
            with self.assertRaisesRegex(OSError, "^exception: access violation writing 0x0+$"):
                prototype()(1)
