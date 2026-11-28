"""Pointer-valued scalars: c_void_p, c_char_p and c_wchar_p construction,
fields, arguments and from_param."""

import ctypes as c
import unittest

from .._support import FIXTURE


def address_of_value(value):
    return c.c_void_p.from_buffer(value).value


class TestVoidPointer(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.library = c.CDLL(str(FIXTURE))

    def test_accepts_only_integer_addresses(self):
        mask = (1 << (8 * c.sizeof(c.c_void_p))) - 1
        self.assertEqual(c.c_void_p(-1).value, mask)
        self.assertEqual(c.c_void_p(True).value, 1)
        self.assertIsNone(c.c_void_p(False).value)
        for value in (c.c_char_p(b"a"), c.c_void_p(5), b"ab", c.pointer(c.c_int32(1)), "12", 1.5):
            with self.assertRaises(TypeError):
                c.c_void_p(value)
        p = c.c_void_p()
        with self.assertRaises(TypeError):
            p.value = c.c_double(1)

        class Record(c.Structure):
            _fields_ = [("p", c.c_void_p)]

        record = Record()
        record.p = c.c_void_p(5)
        self.assertEqual(record.p, 5)
        record.p = -1
        self.assertEqual(record.p, mask)
        for value in (c.c_char_p(b"a"), b"ab"):
            with self.assertRaises(TypeError):
                record.p = value

    def test_conversion_error_message(self):
        for value in ("123", 1.5, c.c_double(1), c.c_int32(1)):
            with self.assertRaisesRegex(TypeError, r"^cannot be converted to pointer$"):
                c.c_void_p(value)
        p = c.c_void_p()
        for value in (c.c_double(1), "hello"):
            with self.assertRaisesRegex(TypeError, r"^cannot be converted to pointer$"):
                p.value = value

    def test_field_rejects_pointers_and_arrays(self):
        class Record(c.Structure):
            _fields_ = [("vp", c.c_void_p)]

        s = Record()
        for value in (c.pointer(c.c_int32(1)), (c.c_int32 * 2)()):
            with self.assertRaises(TypeError):
                s.vp = value

    def test_argument_accepts_addresses_and_rejects_values(self):
        class Record(c.Structure):
            _fields_ = [("a", c.c_int32)]

        fn = self.library.fixture_address
        fn.restype = c.c_size_t
        fn.argtypes = [c.c_void_p]
        for value in (c.c_int32(5), c.c_double(1), Record(), 1.5):
            with self.assertRaises(c.ArgumentError):
                fn(value)
        buffer = c.create_string_buffer(b"x")
        self.assertEqual(fn(buffer), c.addressof(buffer))
        self.assertEqual(fn(c.byref(buffer)), c.addressof(buffer))
        target = c.c_int32(1)
        self.assertEqual(fn(c.pointer(target)), c.addressof(target))
        self.assertEqual(fn(-1), (1 << (8 * c.sizeof(c.c_void_p))) - 1)
        length = self.library.fixture_wstring_length
        length.restype = c.c_size_t
        length.argtypes = [c.c_void_p]
        self.assertEqual(length("abcd"), 4)

    def test_from_param(self):
        self.assertIsNone(c.c_void_p.from_param(None))
        self.assertIsNotNone(c.c_void_p.from_param(c.c_char_p(b"a")))
        target = c.pointer(c.c_int32(1))
        self.assertIs(c.c_void_p.from_param(target), target)
        array = (c.c_int32 * 2)()
        self.assertIs(c.c_void_p.from_param(array), array)

        class Record(c.Structure):
            _fields_ = [("a", c.c_int32)]

        for value in (c.c_int32(5), Record(), 1.5):
            with self.assertRaises(TypeError):
                c.c_void_p.from_param(value)


class TestStringPointers(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.library = c.CDLL(str(FIXTURE))

    def test_integer_addresses(self):
        mask = (1 << (8 * c.sizeof(c.c_void_p))) - 1
        for T in (c.c_char_p, c.c_wchar_p):
            self.assertEqual(address_of_value(T(-1)), mask)
            self.assertIsNone(address_of_value(T(1 << 64)))
            self.assertEqual(address_of_value(T(True)), 1)
            for value in ({}, 1.5):
                with self.assertRaises(TypeError):
                    T(value)

        class Record(c.Structure):
            _fields_ = [("s", c.c_char_p), ("w", c.c_wchar_p)]

        record = Record()
        record.s = -1
        record.w = True
        self.assertEqual(c.c_void_p.from_buffer(record, 0).value, mask)
        self.assertEqual(c.c_void_p.from_buffer(record, c.sizeof(c.c_void_p)).value, 1)

    def test_rejects_foreign_buffers(self):
        self.assertEqual(c.c_char_p(b"ab\x00cd").value, b"ab")
        with self.assertRaises(TypeError):
            c.c_wchar_p(b"ab")
        with self.assertRaises(TypeError):
            c.c_char_p(c.create_string_buffer(b"ab"))
        with self.assertRaises(TypeError):
            c.c_wchar_p(c.create_unicode_buffer("ab"))

        class Record(c.Structure):
            _fields_ = [("s", c.c_char_p), ("w", c.c_wchar_p)]

        record = Record()
        record.s = b"xy"
        self.assertEqual(record.s, b"xy")
        with self.assertRaises(TypeError):
            record.w = b"ab"
        with self.assertRaises(TypeError):
            record.s = c.create_string_buffer(b"ab")

    def test_arguments_check_buffer_width(self):
        narrow = self.library.fixture_string_length
        narrow.restype = c.c_size_t
        narrow.argtypes = [c.c_char_p]
        wide = self.library.fixture_wstring_length
        wide.restype = c.c_size_t
        wide.argtypes = [c.c_wchar_p]
        strbuf = c.create_string_buffer(b"abcdef")
        unibuf = c.create_unicode_buffer("abc")
        self.assertEqual(narrow(strbuf), 6)
        self.assertEqual(wide(unibuf), 3)
        for fn, value in ((narrow, unibuf), (narrow, c.byref(strbuf)), (wide, strbuf), (wide, c.byref(unibuf)), (wide, b"ab")):
            with self.assertRaises(c.ArgumentError):
                fn(value)
        pointer_wide = self.library.fixture_wstring_length
        pointer_wide.argtypes = [c.POINTER(c.c_wchar)]
        with self.assertRaises(c.ArgumentError):
            pointer_wide(strbuf)
        self.assertEqual(pointer_wide(unibuf), 3)
        pointer_narrow = self.library.fixture_string_length
        pointer_narrow.argtypes = [c.POINTER(c.c_char)]
        self.assertEqual(pointer_narrow(strbuf), 6)
        for value in (unibuf, c.byref(strbuf)):
            with self.assertRaises(c.ArgumentError):
                pointer_narrow(value)
        address = self.library.fixture_address
        address.restype = c.c_size_t
        address.argtypes = [c.POINTER(c.c_ubyte)]
        with self.assertRaises(c.ArgumentError):
            address(strbuf)


if __name__ == "__main__":
    unittest.main()
