import sys
import unittest
from ctypes import (
    ArgumentError,
    POINTER,
    Structure,
    Union,
    addressof,
    byref,
    c_byte,
    c_char_p,
    c_int,
    c_ubyte,
    c_void_p,
    c_wchar,
    cast,
    create_string_buffer,
    create_unicode_buffer,
    memmove,
    memoryview_at,
    memset,
    sizeof,
    string_at,
    wstring_at,
)


class MemFunctionsTest(unittest.TestCase):
    def test_overflow(self):
        self.assertRaises((OverflowError, MemoryError, SystemError, ValueError), lambda: wstring_at("foo", sys.maxsize - 1))
        self.assertRaises((OverflowError, MemoryError, SystemError, ValueError), lambda: string_at(b"foo", sys.maxsize - 1))
        # The size is a C int (modulo 2**32): only -1 reads up to the terminator.
        for size in (-2, 2**31, -(2**31)):
            self.assertRaises((OverflowError, MemoryError, SystemError, ValueError), lambda: string_at(b"foo", size))
            self.assertRaises((OverflowError, MemoryError, SystemError, ValueError), lambda: wstring_at("foo", size))
        self.assertEqual(string_at(b"foo", 2**53 - 1), b"foo")
        self.assertEqual(wstring_at("foo", 2**53 - 1), "foo")
        self.assertEqual(string_at(b"foo", 2**32 + 2), b"fo")

    def test_memmove(self):
        a = create_string_buffer(64)
        p = b"Hello, World"
        result = memmove(a, p, len(p))
        self.assertEqual(a.value, b"Hello, World")
        self.assertEqual(string_at(result), b"Hello, World")
        self.assertEqual(string_at(result, 5), b"Hello")
        self.assertEqual(string_at(result, 16), b"Hello, World\0\0\0\0")
        self.assertEqual(string_at(result, 0), b"")

    def test_memset(self):
        a = create_string_buffer(64)
        result = memset(a, ord("x"), 16)
        self.assertEqual(a.value, b"xxxxxxxxxxxxxxxx")
        self.assertEqual(string_at(result), b"xxxxxxxxxxxxxxxx")
        self.assertEqual(string_at(a, 20), b"xxxxxxxxxxxxxxxx\0\0\0\0")

    def test_cast(self):
        a = (c_ubyte * 32)(*map(ord, "abcdef"))
        self.assertEqual(cast(a, c_char_p).value, b"abcdef")
        self.assertEqual(cast(a, POINTER(c_byte))[:7], [97, 98, 99, 100, 101, 102, 0])
        self.assertEqual(cast(a, POINTER(c_byte))[6:-1:-1], [0, 102, 101, 100, 99, 98, 97])

    def test_string_at(self):
        s = string_at(b"foo bar")
        self.assertEqual(s, b"foo bar")
        self.assertEqual(string_at(b"foo bar", 7), b"foo bar")
        self.assertEqual(string_at(b"foo bar", 3), b"foo")

    def test_wstring_at(self):
        p = create_unicode_buffer("Hello, World")
        a = create_unicode_buffer(64)
        memmove(a, p, len(p) * sizeof(c_wchar))
        self.assertEqual(a.value, "Hello, World")
        self.assertEqual(wstring_at(a), "Hello, World")
        self.assertEqual(wstring_at(a, 5), "Hello")
        self.assertEqual(wstring_at(a, 16), "Hello, World\0\0\0\0")
        self.assertEqual(wstring_at(a, 0), "")

    def test_memoryview_at(self):
        b = (c_byte * 10)()
        for foreign_ptr in (b, cast(b, c_void_p), byref(b), addressof(b)):
            b[:] = b"initialval"
            v = memoryview_at(foreign_ptr, len(b))
            self.assertEqual(bytes(v), b"initialval")
            b[0] = ord("X")
            self.assertEqual(v[0], ord("X"))
            v[1] = ord("Y")
            self.assertEqual(b[1], ord("Y"))

            with self.assertRaises(ValueError):
                memoryview_at(foreign_ptr, -1)
            with self.assertRaises(ValueError):
                memoryview_at(foreign_ptr, sys.maxsize + 1)
            self.assertEqual(bytes(memoryview_at(foreign_ptr, 0)), b"")

    def test_memoryview_at_readonly(self):
        b = (c_byte * 10)()
        for foreign_ptr in (b, cast(b, c_void_p), byref(b), addressof(b)):
            b[:] = b"initialval"
            ro = memoryview_at(foreign_ptr, len(b), readonly=True)
            self.assertTrue(ro.readonly)
            self.assertEqual(bytes(ro), b"initialval")
            b[0] = ord("0")
            self.assertEqual(ro[0], ord("0"))
            with self.assertRaises(TypeError):
                ro[0] = 0
            with self.assertRaises(TypeError):
                c_byte.from_buffer(ro)
            self.assertEqual(c_byte.from_buffer_copy(ro).value, b[0])
            rw = memoryview_at(foreign_ptr, len(b), readonly=False)
            self.assertEqual(c_byte.from_buffer(rw).value, b[0])


    def test_memoryview_at_argument_types(self):
        class S(Structure):
            _fields_ = [("a", c_int)]

        class U(Union):
            _fields_ = [("a", c_int)]

        class Param:
            _as_parameter_ = S()

        for bad in (S(), U(), c_int(1), Param(), 1.5):
            with self.assertRaises(ArgumentError):
                memoryview_at(bad, 4)
        b = (c_byte * 4)(1, 2, 3, 4)
        for good in (b, byref(b), cast(b, c_void_p), POINTER(c_byte)(c_byte.from_buffer(b)), addressof(b)):
            self.assertEqual(bytes(memoryview_at(good, 4)), b"\x01\x02\x03\x04")


if __name__ == "__main__":
    unittest.main()
