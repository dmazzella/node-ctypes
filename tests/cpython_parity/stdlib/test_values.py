import unittest
from ctypes import CDLL, c_int
from .._support import FIXTURE


class ValuesTestCase(unittest.TestCase):
    def test_an_integer(self):
        ctdll = CDLL(str(FIXTURE))
        an_integer = c_int.in_dll(ctdll, "an_integer")
        x = an_integer.value
        self.assertEqual(x, ctdll.get_an_integer())
        an_integer.value *= 2
        self.assertEqual(x * 2, ctdll.get_an_integer())
        an_integer.value = x
        self.assertEqual(x, ctdll.get_an_integer())

    def test_undefined(self):
        ctdll = CDLL(str(FIXTURE))
        self.assertRaises(ValueError, c_int.in_dll, ctdll, "Undefined_Symbol")
