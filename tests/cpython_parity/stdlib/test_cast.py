import sys
import unittest
from ctypes import POINTER, Structure, Union, addressof, c_byte, c_char_p, c_int, c_short, c_void_p, c_wchar_p, cast, sizeof


class Test(unittest.TestCase):
    def test_array2pointer(self):
        array = (c_int * 3)(42, 17, 2)
        ptr = cast(array, POINTER(c_int))
        self.assertEqual([ptr[i] for i in range(3)], [42, 17, 2])
        if 2 * sizeof(c_short) == sizeof(c_int):
            ptr = cast(array, POINTER(c_short))
            expected = [42, 0, 17, 0, 2, 0] if sys.byteorder == "little" else [0, 42, 0, 17, 0, 2]
            self.assertEqual([ptr[i] for i in range(6)], expected)

    def test_address2pointer(self):
        array = (c_int * 3)(42, 17, 2)
        address = addressof(array)
        self.assertEqual([cast(c_void_p(address), POINTER(c_int))[i] for i in range(3)], [42, 17, 2])
        self.assertEqual([cast(address, POINTER(c_int))[i] for i in range(3)], [42, 17, 2])
        self.assertIsNone(cast(None, c_void_p).value)

    def test_other(self):
        p = cast((c_int * 4)(1, 2, 3, 4), POINTER(c_int))
        self.assertEqual(p[:4], [1, 2, 3, 4])
        p[2] = 96
        self.assertEqual(p[:4], [1, 2, 96, 4])
        q = cast(p, c_void_p)
        self.assertEqual(cast(q, POINTER(c_int))[1], 2)

    def test_char_p(self):
        s = c_char_p(b"hiho")
        self.assertEqual(cast(cast(s, c_void_p), c_char_p).value, b"hiho")

    def test_wchar_p(self):
        s = c_wchar_p("hiho")
        self.assertEqual(cast(cast(s, c_void_p), c_wchar_p).value, "hiho")

    def test_bad_type_arg(self):
        array_type = c_byte * sizeof(c_int)
        array = array_type()
        self.assertRaises(TypeError, cast, array, None)
        self.assertRaises(TypeError, cast, array, array_type)

        class Struct(Structure):
            _fields_ = [("a", c_int)]

        self.assertRaises(TypeError, cast, array, Struct)

        class MyUnion(Union):
            _fields_ = [("a", c_int)]

        self.assertRaises(TypeError, cast, array, MyUnion)


if __name__ == "__main__":
    unittest.main()
