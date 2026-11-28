"""c_long / c_ulong share their class with a same-sized C type: type codes,
from_param, argtypes and field assignment follow that platform alias."""

import ctypes as c
import unittest

from .._support import FIXTURE

# The class c_long shares on this platform (CPython: c_int is c_long where
# long is 32-bit, c_longlong is c_long where it is 64-bit).
LONG_ALIAS = c.c_int if c.sizeof(c.c_long) == c.sizeof(c.c_int) else c.c_longlong
ULONG_ALIAS = c.c_uint if c.sizeof(c.c_ulong) == c.sizeof(c.c_uint) else c.c_ulonglong


class TestPlatformAliases(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.library = c.CDLL(str(FIXTURE))

    def test_type_codes_follow_platform_c_types(self):
        long_code = "l"
        int32_code = "l" if c.sizeof(c.c_long) == 4 else "i"
        int64_code = "l" if c.sizeof(c.c_long) == 8 else "q"
        self.assertEqual(c.c_long._type_, long_code)
        self.assertEqual(c.c_int._type_, int32_code)
        self.assertEqual(c.c_int32._type_, int32_code)
        self.assertEqual(c.c_uint32._type_, int32_code.upper())
        self.assertEqual(c.c_int64._type_, int64_code)
        self.assertEqual(c.c_longlong._type_, int64_code)
        self.assertEqual(c.c_uint64._type_, int64_code.upper())
        self.assertEqual(c.c_size_t._type_, c.c_uint64._type_ if c.sizeof(c.c_void_p) == 8 else c.c_uint32._type_)

    def test_from_param_accepts_alias_instances(self):
        self.assertEqual(c.c_long.from_param(LONG_ALIAS(5)).value, 5)
        self.assertEqual(LONG_ALIAS.from_param(c.c_long(6)).value, 6)
        self.assertEqual(c.c_ulong.from_param(ULONG_ALIAS(7)).value, 7)

        class MyLong(c.c_long):
            pass

        self.assertEqual(c.c_long.from_param(MyLong(8)).value, 8)
        with self.assertRaises(TypeError):
            MyLong.from_param(LONG_ALIAS(9))
        with self.assertRaises(TypeError):
            c.c_int32.from_param(c.c_int16(1))
        with self.assertRaises(TypeError):
            c.c_int32.from_param(c.c_int32.__ctype_be__(1))

    def test_subclass_of_alias_is_a_distinct_argument_type(self):
        class MyLong(c.c_long):
            pass

        fn = self.library.fixture_scalar_i32
        fn.restype = c.c_int32
        fn.argtypes = [MyLong]
        self.assertEqual(fn(MyLong(-3)), -3)
        with self.assertRaises(c.ArgumentError):
            fn(LONG_ALIAS(-3))
        with self.assertRaises(c.ArgumentError):
            fn(c.c_long(-3))
        fn.argtypes = [c.c_long]
        self.assertEqual(fn(LONG_ALIAS(-4)), -4)
        self.assertEqual(fn(MyLong(-5)), -5)
        address = self.library.fixture_address
        address.restype = c.c_size_t
        address.argtypes = [c.POINTER(MyLong)]
        with self.assertRaises(c.ArgumentError):
            address(c.byref(LONG_ALIAS()))
        with self.assertRaises(c.ArgumentError):
            address(c.pointer(c.c_long()))

    def test_alias_instances_assign_to_fields_and_elements(self):
        class Fields(c.Structure):
            _fields_ = [("l", c.c_long), ("u", c.c_ulong)]

        s = Fields()
        s.l = LONG_ALIAS(3)
        self.assertEqual(s.l, 3)
        s.u = ULONG_ALIAS(4)
        self.assertEqual(s.u, 4)
        arr = (c.c_long * 2)()
        arr[0] = LONG_ALIAS(5)
        self.assertEqual(arr[0], 5)


if __name__ == "__main__":
    unittest.main()
