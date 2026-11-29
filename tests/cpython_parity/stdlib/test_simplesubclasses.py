import unittest
from ctypes import POINTER, BigEndianStructure, CFUNCTYPE, Structure, c_char, c_double, c_int, create_string_buffer


class MyInt(c_int):
    def __eq__(self, other):
        if type(other) is not MyInt:
            return NotImplemented
        return self.value == other.value


class Test(unittest.TestCase):
    def test_int_subclass(self):
        x = MyInt(42)
        self.assertIsInstance(x, MyInt)
        self.assertIsInstance(x, c_int)
        self.assertEqual(x.value, 42)

    def test_subclass_in_struct(self):
        class MyDouble(c_double):
            pass

        class S(Structure):
            _fields_ = [("d", MyDouble)]

        s = S()
        self.assertIsInstance(s.d, MyDouble)
        s.d = 3.5
        self.assertEqual(s.d.value, 3.5)

    def test_compare(self):
        self.assertEqual(MyInt(3), MyInt(3))
        self.assertNotEqual(MyInt(42), MyInt(43))

    def test_ignore_retval(self):
        proto = CFUNCTYPE(None)

        def func():
            return (1, "abc", None)

        cb = proto(func)
        self.assertIsNone(cb())

    def test_int_callback(self):
        args = []

        def func(arg):
            args.append(arg)
            return arg

        cb = CFUNCTYPE(None, MyInt)(func)
        self.assertIsNone(cb(42))
        self.assertIs(type(args[-1]), MyInt)

        cb = CFUNCTYPE(c_int, c_int)(func)
        self.assertEqual(42, cb(42))
        self.assertIs(type(args[-1]), int)

    def test_int_struct(self):
        class X(Structure):
            _fields_ = [("x", MyInt)]

        self.assertEqual(X().x, MyInt())
        s = X()
        s.x = MyInt(42)
        self.assertEqual(s.x, MyInt(42))

    def test_swapped_type_creation(self):
        self.assertIs(MyInt.__ctype_le__, MyInt)
        self.assertIs(MyInt.__ctype_be__.__ctype_le__, MyInt)
        self.assertIs(MyInt.__ctype_be__.__ctype_be__, MyInt.__ctype_be__)
        be_val = MyInt.__ctype_be__(0x12345678)
        self.assertEqual(bytes(be_val), b"\x12\x34\x56\x78")
        class S(BigEndianStructure):
            _fields_ = [("x", MyInt)]
        self.assertEqual(bytes(S(0x01020304)), b"\x01\x02\x03\x04")

    def test_swapped_subclass_field_instances(self):
        class S(BigEndianStructure):
            _fields_ = [("x", MyInt)]

        s1, s2 = S(), S()
        s1.x = 5
        self.assertIs(type(s1.x), MyInt.__ctype_be__)
        self.assertNotIsInstance(s1.x, MyInt)
        self.assertIsInstance(s1.x, c_int)
        s2.x = s1.x
        self.assertEqual(s2.x.value, 5)

    def test_bitfield_subclass_instances(self):
        class S(Structure):
            _fields_ = [("x", MyInt, 4), ("y", MyInt, 4)]

        s = S()
        s.x = 3
        s.y = 1
        self.assertIs(type(s.x), MyInt)
        # The instance views the whole storage unit (PyCData_FromBaseObj).
        self.assertEqual(s.x.value, 0x13)

    def test_char_subclass_arrays(self):
        class MyChar(c_char):
            pass

        arr = (MyChar * 2)(b"A", b"B")
        self.assertIs(type(arr[0]), MyChar)
        self.assertEqual(arr[0:2], b"AB")

        class S(Structure):
            _fields_ = [("pm", POINTER(MyChar)), ("pc", POINTER(c_char))]

        s = S()
        with self.assertRaisesRegex(TypeError, r"^incompatible types, c_char_Array_4 instance instead of LP_MyChar instance$"):
            s.pm = create_string_buffer(4)
        s.pc = create_string_buffer(4)


if __name__ == "__main__":
    unittest.main()
