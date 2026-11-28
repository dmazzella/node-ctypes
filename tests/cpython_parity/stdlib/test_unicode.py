import unittest
from ctypes import ArgumentError, CDLL, Structure, c_char_p, c_wchar_p, create_string_buffer, create_unicode_buffer
from .._support import FIXTURE


class UnicodeTestCase(unittest.TestCase):
    def test_wcslen(self):
        dll = CDLL(str(FIXTURE))
        wcslen = dll.my_wcslen
        wcslen.argtypes = [c_wchar_p]

        self.assertEqual(wcslen("abc"), 3)
        self.assertEqual(wcslen("ab\u2070"), 3)
        self.assertRaises(ArgumentError, wcslen, b"ab\xe4")

    def test_buffers(self):
        buf = create_unicode_buffer("abc")
        self.assertEqual(len(buf), 4)
        buf = create_unicode_buffer("ab\xe4\xf6\xfc")
        self.assertEqual(buf[:], "ab\xe4\xf6\xfc\0")

    def test_embedded_null(self):
        class TestStruct(Structure):
            _fields_ = [("unicode", c_wchar_p)]

        t = TestStruct()
        t.unicode = "foo\0bar\0\0"
        self.assertEqual(t.unicode, "foo")


class StringTestCase(unittest.TestCase):
    def test_func(self):
        dll = CDLL(str(FIXTURE))
        func = dll._testfunc_p_p
        func.argtypes = [c_char_p]
        func.restype = c_char_p
        self.assertEqual(func(b"abc\xe4"), b"abc\xe4")

    def test_buffers(self):
        buf = create_string_buffer(b"abc")
        self.assertEqual(len(buf), 4)
        buf = create_string_buffer(b"ab\xe4\xf6\xfc")
        self.assertEqual(buf[:], b"ab\xe4\xf6\xfc\0")
