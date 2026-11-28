import unittest
from ctypes import CDLL, POINTER, Structure, c_char, c_char_p, create_string_buffer
from .._support import FIXTURE


class StringPtrTestCase(unittest.TestCase):
    def test__POINTER_c_char(self):
        class X(Structure):
            _fields_ = [("str", POINTER(c_char))]

        x = X()
        self.assertRaises(ValueError, getattr, x.str, "contents")
        b = create_string_buffer(b"Hello, World")
        x.str = b
        for i in range(len(b)):
            self.assertEqual(b[i], x.str[i])
        self.assertRaises(TypeError, setattr, x, "str", "Hello, World")

    def test__c_char_p(self):
        class X(Structure):
            _fields_ = [("str", c_char_p)]

        x = X()
        self.assertIsNone(x.str)
        x.str = b"Hello, World"
        self.assertEqual(x.str, b"Hello, World")
        b = create_string_buffer(b"Hello, World")
        self.assertRaises(TypeError, setattr, x, "str", b)

    def test_functions(self):
        lib = CDLL(str(FIXTURE))
        strchr = lib.my_strchr
        strchr.restype = c_char_p
        strchr.argtypes = (c_char_p, c_char)
        self.assertEqual(strchr(b"abcdef", b"c"), b"cdef")
        self.assertEqual(strchr(create_string_buffer(b"abcdef"), b"c"), b"cdef")

        strchr.argtypes = (POINTER(c_char), c_char)
        buf = create_string_buffer(b"abcdef")
        self.assertEqual(strchr(buf, b"c"), b"cdef")
        self.assertEqual(strchr(b"abcdef", b"c"), b"cdef")

        strchr.restype = POINTER(c_char)
        buf = create_string_buffer(b"abcdef")
        r = strchr(buf, b"c")
        self.assertEqual((r[0], r[1], r[2], r[3], r[4]), (b"c", b"d", b"e", b"f", b"\x00"))
