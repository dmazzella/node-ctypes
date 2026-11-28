import unittest
from ctypes import Structure, c_char, c_int, pointer


class X(Structure):
    _fields_ = [("foo", c_int)]


class TestCase(unittest.TestCase):
    def test_simple(self):
        with self.assertRaises(TypeError):
            del c_int(42).value

    def test_chararray(self):
        chararray = (c_char * 5)()
        with self.assertRaises(TypeError):
            del chararray.value

    def test_struct(self):
        struct = X()
        with self.assertRaises(TypeError):
            del struct.foo

    def test_array_element(self):
        arr = (c_int * 3)(1, 2, 3)
        with self.assertRaises(TypeError):
            del arr[0]

    def test_pointer(self):
        x = c_int(42)
        p = pointer(x)
        with self.assertRaises(TypeError):
            del p[0]


if __name__ == "__main__":
    unittest.main()
