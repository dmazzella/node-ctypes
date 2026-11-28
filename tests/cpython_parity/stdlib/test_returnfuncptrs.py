import unittest
from ctypes import ArgumentError, CDLL, CFUNCTYPE, c_char, c_char_p, c_void_p
from .._support import FIXTURE


class ReturnFuncPtrTestCase(unittest.TestCase):
    def test_with_prototype(self):
        dll = CDLL(str(FIXTURE))
        get_strchr = dll.get_strchr
        get_strchr.restype = CFUNCTYPE(c_char_p, c_char_p, c_char)
        strchr = get_strchr()
        self.assertEqual(strchr(b"abcdef", b"b"), b"bcdef")
        self.assertIsNone(strchr(b"abcdef", b"x"))
        self.assertEqual(strchr(b"abcdef", 98), b"bcdef")
        self.assertRaises(ArgumentError, strchr, b"abcdef", 3.5)

    def test_without_prototype(self):
        dll = CDLL(str(FIXTURE))
        get_strchr = dll.get_strchr
        get_strchr.restype = c_void_p
        addr = get_strchr()
        strchr = CFUNCTYPE(c_char_p, c_char_p, c_char)(addr)
        self.assertEqual(strchr(b"abcdef", b"b"), b"bcdef")
        self.assertIsNone(strchr(b"abcdef", b"x"))

    def test_from_dll(self):
        dll = CDLL(str(FIXTURE))
        strchr = CFUNCTYPE(c_char_p, c_char_p, c_char)(("my_strchr", dll))
        self.assertEqual(strchr(b"abcdef", b"b"), b"bcdef")
        self.assertIsNone(strchr(b"abcdef", b"x"))
