import unittest
from ctypes import CField, Structure, Union, c_byte, c_char, c_int, sizeof


def run_fields_tests(tc, cls):
    def test_1_A():
        class X(cls):
            pass

        tc.assertEqual(sizeof(X), 0)
        X._fields_ = []
        tc.assertRaises(AttributeError, setattr, X, "_fields_", [])
        tc.assertEqual(X._fields_, [])

    def test_1_B():
        class X(cls):
            _fields_ = []

        tc.assertRaises(AttributeError, setattr, X, "_fields_", [])
        tc.assertEqual(X._fields_, [])

    def test_2():
        class X(cls):
            pass

        X()
        tc.assertRaises(AttributeError, setattr, X, "_fields_", [])

    def test_3():
        class X(cls):
            pass

        class Y(cls):
            _fields_ = [("x", X)]

        tc.assertRaises(AttributeError, setattr, X, "_fields_", [])

    def test_4():
        class X(cls):
            pass

        class Y(X):
            pass

        tc.assertRaises(AttributeError, setattr, X, "_fields_", [])
        Y._fields_ = []
        tc.assertRaises(AttributeError, setattr, X, "_fields_", [])

    def test_5():
        class X(cls):
            _fields_ = (("char", c_char * 5),)

        x = X(b"#" * 5)
        x.char = b"a\0b\0"
        tc.assertEqual(bytes(x), b"a\x00###")

    def test_6():
        tc.assertRaises(TypeError, CField)

    def test_invalid_byte_size():
        with tc.assertRaises(ValueError):
            CField(name="a", type=c_byte, byte_size=2, byte_offset=2, index=1, _internal_use=True)

    def test_bitfield_overflow_error_message():
        with tc.assertRaisesRegex(ValueError, r"bit field 'x' overflows its type"):
            CField(
                name="x",
                type=c_byte,
                byte_size=1,
                byte_offset=0,
                index=0,
                _internal_use=True,
                bit_size=7,
                bit_offset=2,
            )

    return {
        "test_1_A": test_1_A,
        "test_1_B": test_1_B,
        "test_2": test_2,
        "test_3": test_3,
        "test_4": test_4,
        "test_5": test_5,
        "test_6": test_6,
        "test_invalid_byte_size_raises_gh132470": test_invalid_byte_size,
        "test_bitfield_overflow_error_message": test_bitfield_overflow_error_message,
    }


class StructFieldsTestCase(unittest.TestCase):
    def test_1_A(self):
        run_fields_tests(self, Structure)["test_1_A"]()

    def test_1_B(self):
        run_fields_tests(self, Structure)["test_1_B"]()

    def test_2(self):
        run_fields_tests(self, Structure)["test_2"]()

    def test_3(self):
        run_fields_tests(self, Structure)["test_3"]()

    def test_4(self):
        run_fields_tests(self, Structure)["test_4"]()

    def test_5(self):
        run_fields_tests(self, Structure)["test_5"]()

    def test_6(self):
        run_fields_tests(self, Structure)["test_6"]()

    def test_invalid_byte_size_raises_gh132470(self):
        run_fields_tests(self, Structure)["test_invalid_byte_size_raises_gh132470"]()

    def test_bitfield_overflow_error_message(self):
        run_fields_tests(self, Structure)["test_bitfield_overflow_error_message"]()

    def test_layout_offsets(self):
        class X(Structure):
            _fields_ = [("a", c_byte), ("b", c_int)]

        self.assertEqual(X.a.offset, 0)
        self.assertEqual(X.a.size, 1)
        self.assertGreaterEqual(X.b.offset, 4)
        self.assertEqual(X.b.size, 4)


class UnionFieldsTestCase(unittest.TestCase):
    def test_1_A(self):
        run_fields_tests(self, Union)["test_1_A"]()

    def test_1_B(self):
        run_fields_tests(self, Union)["test_1_B"]()

    def test_2(self):
        run_fields_tests(self, Union)["test_2"]()

    def test_3(self):
        run_fields_tests(self, Union)["test_3"]()

    def test_4(self):
        run_fields_tests(self, Union)["test_4"]()

    def test_5(self):
        run_fields_tests(self, Union)["test_5"]()

    def test_6(self):
        run_fields_tests(self, Union)["test_6"]()

    def test_invalid_byte_size_raises_gh132470(self):
        run_fields_tests(self, Union)["test_invalid_byte_size_raises_gh132470"]()

    def test_bitfield_overflow_error_message(self):
        run_fields_tests(self, Union)["test_bitfield_overflow_error_message"]()

    def test_union_fields(self):
        class U(Union):
            _fields_ = [("a", c_int), ("c", c_char)]

        self.assertEqual(U.a.offset, 0)
        self.assertEqual(U.c.offset, 0)
        self.assertEqual(sizeof(U), sizeof(c_int))


if __name__ == "__main__":
    unittest.main()
