import ctypes
import unittest
from ctypes import CDLL, c_int
from .._support import FIXTURE


class CHECKED(c_int):
    @staticmethod
    def _check_retval_(value):
        return str(value.value)


class Test(unittest.TestCase):
    def test_checkretval(self):
        dll = CDLL(str(FIXTURE))
        self.assertEqual(42, dll._testfunc_p_p(42))

        dll._testfunc_p_p.restype = CHECKED
        self.assertEqual("42", dll._testfunc_p_p(42))

        dll._testfunc_p_p.restype = None
        self.assertIsNone(dll._testfunc_p_p(42))

        del dll._testfunc_p_p.restype
        self.assertEqual(42, dll._testfunc_p_p(42))

    @unittest.skipUnless(hasattr(ctypes, "oledll"), "ctypes.oledll is required")
    def test_oledll(self):
        oleaut32 = ctypes.oledll.oleaut32
        self.assertRaises(OSError, oleaut32.CreateTypeLib2, 0, None, None)
