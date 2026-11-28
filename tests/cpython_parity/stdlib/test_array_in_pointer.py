import unittest
from ctypes import c_byte, Structure, POINTER, cast, string_at, sizeof


class Value(Structure):
    _fields_ = [("val", c_byte)]


class Container(Structure):
    _fields_ = [("pvalues", POINTER(Value))]


class Test(unittest.TestCase):
    def test_struct_pointer(self):
        val_array = (Value * 4)()
        c = Container()
        c.pvalues = val_array

        self.assertEqual(string_at(val_array, sizeof(val_array)), b"\x00\x00\x00\x00")
        for i in range(4):
            c.pvalues[i].val = i + 1

        values = [c.pvalues[i].val for i in range(4)]
        self.assertEqual(values, [1, 2, 3, 4])
        self.assertEqual(string_at(val_array, sizeof(val_array)), b"\x01\x02\x03\x04")

    def test_2(self):
        val_array = (Value * 4)()
        self.assertEqual(string_at(val_array, sizeof(val_array)), b"\x00\x00\x00\x00")

        ptr = cast(val_array, POINTER(Value))
        for i in range(4):
            ptr[i].val = i + 1

        values = [ptr[i].val for i in range(4)]
        self.assertEqual(values, [1, 2, 3, 4])
        self.assertEqual(string_at(val_array, sizeof(val_array)), b"\x01\x02\x03\x04")


if __name__ == "__main__":
    unittest.main()
