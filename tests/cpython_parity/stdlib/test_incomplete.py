import ctypes
import unittest
import warnings
from ctypes import POINTER, Structure, c_char_p, pointer


# Python 3.15 removed SetPointerType (deprecated since 3.13); node-ctypes
# follows 3.14, which still has it.
@unittest.skipUnless(hasattr(ctypes, "SetPointerType"), "ctypes.SetPointerType was removed in Python 3.15")
class TestSetPointerType(unittest.TestCase):
    def test_incomplete_example(self):
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", DeprecationWarning)
            lpcell = POINTER("cell")

        class cell(Structure):
            _fields_ = [("name", c_char_p), ("next", lpcell)]

        with warnings.catch_warnings():
            warnings.simplefilter("ignore", DeprecationWarning)
            ctypes.SetPointerType(lpcell, cell)

        c1 = cell()
        c1.name = b"foo"
        c2 = cell()
        c2.name = b"bar"

        c1.next = pointer(c2)
        c2.next = pointer(c1)

        p = c1
        result = []
        for _ in range(8):
            result.append(p.name)
            p = p.next[0]
        self.assertEqual(result, [b"foo", b"bar"] * 4)

    def test_deprecation(self):
        with self.assertWarns(DeprecationWarning):
            lpcell2 = POINTER("cell2")

        class cell2(Structure):
            _fields_ = [("name", c_char_p), ("next", lpcell2)]

        with self.assertWarns(DeprecationWarning):
            ctypes.SetPointerType(lpcell2, cell2)
