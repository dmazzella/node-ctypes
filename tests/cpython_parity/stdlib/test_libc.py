import math
import unittest
from ctypes import CDLL, CFUNCTYPE, POINTER, c_char, c_double, c_int, c_size_t, c_void_p, create_string_buffer, sizeof
from .._support import FIXTURE


class LibTest(unittest.TestCase):
    def test_sqrt(self):
        lib = CDLL(str(FIXTURE))
        lib.my_sqrt.argtypes = (c_double,)
        lib.my_sqrt.restype = c_double
        self.assertEqual(lib.my_sqrt(4.0), 2.0)
        self.assertEqual(lib.my_sqrt(2.0), math.sqrt(2.0))

    def test_qsort(self):
        lib = CDLL(str(FIXTURE))
        comparefunc = CFUNCTYPE(c_int, POINTER(c_char), POINTER(c_char))
        lib.my_qsort.argtypes = (c_void_p, c_size_t, c_size_t, comparefunc)
        lib.my_qsort.restype = None

        def sort(a, b):
            return (a[0] > b[0]) - (a[0] < b[0])

        chars = create_string_buffer(b"spam, spam, and spam")
        lib.my_qsort(chars, len(chars) - 1, sizeof(c_char), comparefunc(sort))
        self.assertEqual(chars.raw, b"   ,,aaaadmmmnpppsss\x00")
