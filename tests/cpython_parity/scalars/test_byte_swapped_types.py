"""Byte-swapped scalar types (__ctype_be__ / __ctype_le__): identity, storage,
fields, pointers, callbacks and restypes."""

import ctypes as c
import unittest

from .._support import FIXTURE

# The class c_long shares on this platform (CPython: c_int is c_long where
# long is 32-bit, c_longlong is c_long where it is 64-bit).
LONG_ALIAS = c.c_int if c.sizeof(c.c_long) == c.sizeof(c.c_int) else c.c_longlong


class TestByteSwappedTypes(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.library = c.CDLL(str(FIXTURE))

    def test_ctype_be_and_ctype_le_attributes(self):
        self.assertIs(c.c_long.__ctype_be__, LONG_ALIAS.__ctype_be__)
        self.assertIs(c.c_int8.__ctype_be__, c.c_int8)
        self.assertIs(c.c_uint8.__ctype_be__, c.c_uint8)
        self.assertIs(c.c_char.__ctype_be__, c.c_char)
        self.assertIsNot(c.c_bool.__ctype_be__, c.c_bool)
        self.assertIs(c.c_bool.__ctype_be__.__ctype_le__, c.c_bool)
        # CPython's swapped c_bool stores and reads the byte as an integer.
        self.assertEqual(c.c_bool.__ctype_be__(5).value, 5)
        self.assertEqual(c.c_bool.__ctype_be__(True).value, 1)
        self.assertIs(c.c_int16.__ctype_be__.__ctype_be__, c.c_int16.__ctype_be__)
        self.assertIs(c.c_int16.__ctype_be__.__ctype_le__, c.c_int16)
        self.assertFalse(issubclass(c.c_int16.__ctype_be__, c.c_int16))
        for T in (c.c_void_p, c.c_char_p, c.c_wchar_p, c.c_wchar):
            self.assertFalse(hasattr(T, "__ctype_be__"))
        self.assertEqual(c.c_int32.__ctype_be__(0x01020304).value, 0x01020304)
        self.assertEqual(bytes(c.c_int32.__ctype_be__(0x01020304)), b"\x01\x02\x03\x04")

    def test_swapped_fields_and_elements_read_as_int(self):
        BE = c.c_int32.__ctype_be__
        v = BE(0x12345678)
        self.assertEqual(v.value, 0x12345678)
        self.assertEqual(bytes(v), bytes([0x12, 0x34, 0x56, 0x78]))
        self.assertIs(BE.__ctype_le__, c.c_int32)
        self.assertIs(c.c_int32.__ctype_le__, c.c_int32)
        self.assertFalse(isinstance(v, c.c_int32))

        class Holder(c.Structure):
            _fields_ = [("v", BE)]

        h = Holder(0x01020304)
        self.assertIsInstance(h.v, int)
        self.assertEqual(h.v, 0x01020304)

        arr = (BE * 2)(1, 2)
        self.assertIsInstance(arr[0], int)
        self.assertEqual(arr[0], 1)
        self.assertEqual(arr[1], 2)

    def test_native_field_and_element_reject_swapped_instances(self):
        class Fields(c.Structure):
            _fields_ = [("l", c.c_long)]

        s = Fields()
        with self.assertRaises(TypeError):
            s.l = c.c_long.__ctype_be__(1)
        arr = (c.c_long * 2)()
        with self.assertRaises(TypeError):
            arr[0] = c.c_long.__ctype_be__(1)

    def test_pointer_to_swapped_type_is_distinct(self):
        BE = c.c_int32.__ctype_be__
        address = self.library.fixture_address
        address.restype = c.c_size_t
        address.argtypes = [c.POINTER(c.c_int32)]
        for argument in (BE(1), c.byref(BE(1)), c.pointer(BE(1))):
            with self.assertRaises(c.ArgumentError):
                address(argument)
        address.argtypes = [c.POINTER(c.c_long.__ctype_be__)]
        value = LONG_ALIAS.__ctype_be__(1)
        self.assertEqual(address(c.byref(value)), c.addressof(value))

    def test_callback_with_swapped_types(self):
        BE = c.c_int32.__ctype_be__
        seen = []

        def handler(value):
            seen.append(value)
            return value

        callback = c.CFUNCTYPE(BE, BE)(handler)
        fn = self.library.fixture_scalar_callback
        fn.restype = c.c_int32
        fn.argtypes = [type(callback), c.c_int32]
        self.assertEqual(fn(callback, 1), 1)
        self.assertEqual(seen, [0x01000000])

    def test_swapped_restype(self):
        fn = self.library.fixture_scalar_i32
        fn.argtypes = [c.c_int32]
        fn.restype = c.c_int32.__ctype_be__
        self.assertEqual(fn(1), 16777216)

    def test_swapped_bool_converts_as_unsigned_byte(self):
        B = c.c_bool.__ctype_be__
        self.assertEqual([B(v).value for v in (300, -1, True, 2**100)], [44, 255, 1, 0])
        for value in ("x", [], 1.5, None):
            with self.assertRaisesRegex(TypeError, "object cannot be interpreted as an integer$"):
                B(value)

        class Record(c.BigEndianStructure):
            _fields_ = [("flag", c.c_bool), ("flags", c.c_bool * 2)]

        record = Record()
        record.flag = 300
        record.flags[0] = -1
        self.assertEqual((record.flag, record.flags[0]), (44, 255))
        self.assertEqual(Record.flags.type.__name__, "c_bool_be_Array_2")
        with self.assertRaisesRegex(TypeError, "^'str' object cannot be interpreted as an integer$"):
            record.flag = "x"
        with self.assertRaisesRegex(TypeError, "^incompatible types, c_bool instance instead of c_bool_be instance$"):
            record.flag = c.c_bool(True)
        # As an argument it converts with the truth value, as c_bool.
        fn = self.library.fixture_scalar_u8
        fn.argtypes = [B]
        fn.restype = c.c_uint8
        self.assertEqual([fn([]), fn(2**100), fn("x"), fn(5)], [0, 1, 1, 1])

    def test_subclass_of_swapped_type_is_native(self):
        class Native(c.c_int32.__ctype_be__):
            pass

        self.assertEqual(bytes(Native(1)), b"\x01\x00\x00\x00")
        self.assertIs(Native.__ctype_le__, Native)
        swapped = Native.__ctype_be__
        self.assertEqual(swapped.__name__, "Native_be")
        self.assertIs(swapped.__ctype_le__, Native)
        self.assertFalse(issubclass(swapped, Native))
        self.assertEqual(bytes(swapped(1)), b"\x00\x00\x00\x01")

        class NativeBool(c.c_bool.__ctype_be__):
            pass

        self.assertIs(NativeBool(5).value, True)


if __name__ == "__main__":
    unittest.main()
