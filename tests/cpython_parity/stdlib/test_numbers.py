import array
import math
import struct
import sys
import unittest
from ctypes import (
    alignment,
    byref,
    c_bool,
    c_byte,
    c_char,
    c_double,
    c_float,
    c_int,
    c_int8,
    c_int16,
    c_int32,
    c_int64,
    c_long,
    c_longdouble,
    c_longlong,
    c_short,
    c_size_t,
    c_ssize_t,
    c_ubyte,
    c_uint,
    c_uint8,
    c_uint16,
    c_uint32,
    c_uint64,
    c_ulong,
    c_ulonglong,
    c_ushort,
    addressof,
    sizeof,
)
from operator import truth

signed_types = [c_byte, c_short, c_int, c_long, c_longlong]
unsigned_types = [c_ubyte, c_ushort, c_uint, c_ulong, c_ulonglong]
float_types = [c_float, c_double]
bool_values = [True, False, 0, 1, -1, 5000, "test", [], [1]]


class FloatLike:
    def __float__(self):
        return 2.0


class NumberTestCase(unittest.TestCase):
    def test_default_init(self):
        for t in signed_types + unsigned_types + float_types + [c_longdouble]:
            self.assertEqual(t().value, 0)

    def test_unsigned_values(self):
        for t in unsigned_types:
            bits = sizeof(t) * 8
            hi = (1 << bits) - 1
            self.assertEqual(t(0).value, 0)
            self.assertEqual(t(hi).value, hi)
            self.assertEqual(t(-1).value, hi)

    def test_signed_values(self):
        for t in signed_types:
            bits = sizeof(t) * 8
            lo = -(1 << (bits - 1))
            hi = (1 << (bits - 1)) - 1
            self.assertEqual(t(lo).value, lo)
            self.assertEqual(t(hi).value, hi)
            self.assertEqual(t(hi + 1).value, lo)

    def test_bool_values(self):
        for v in bool_values:
            self.assertEqual(c_bool(v).value, truth(v))

    def test_typeerror(self):
        for t in signed_types + unsigned_types + float_types + [c_longdouble]:
            self.assertRaises(TypeError, t, "")
            self.assertRaises(TypeError, t, None)

    def test_from_param(self):
        for t in signed_types + unsigned_types + float_types:
            v = t(42)
            self.assertIs(t.from_param(v), v)
            self.assertRaises(TypeError, t.from_param, "42")

    def test_byref(self):
        arg_type = type(byref(c_int(0)))
        for t in signed_types + unsigned_types + float_types + [c_bool]:
            self.assertEqual(arg_type, type(byref(t())))

    def test_floats(self):
        f = FloatLike()
        for t in float_types + [c_longdouble]:
            self.assertEqual(t(2.0).value, 2.0)
            self.assertEqual(t(2).value, 2.0)
            self.assertEqual(t(2.5).value, 2.5)
            self.assertTrue(math.isnan(t(math.nan).value))
            self.assertRaises(TypeError, t, "1.5")
        for t in float_types:
            self.assertEqual(t(f).value, 2.0)

    def test_integers(self):
        f = FloatLike()
        for t in signed_types + unsigned_types:
            self.assertRaises(TypeError, t, 3.14)
            self.assertRaises(TypeError, t, f)

    def test_sizes(self):
        for t in signed_types + unsigned_types + float_types + [c_bool, c_int8, c_uint8, c_int16, c_uint16, c_int32, c_uint32, c_int64, c_uint64, c_size_t, c_ssize_t]:
            try:
                size = struct.calcsize(t._type_)
            except struct.error:
                continue
            self.assertEqual(sizeof(t), size)
            self.assertEqual(sizeof(t()), size)

    def test_alignments(self):
        for t in signed_types + unsigned_types + float_types:
            code = t._type_
            align = struct.calcsize("c%c" % code) - struct.calcsize(code)
            self.assertEqual((code, alignment(t)), (code, align))
            self.assertEqual((code, alignment(t())), (code, align))

    def test_int_from_address(self):
        for t in signed_types + unsigned_types:
            arr = (t * 1)(100)
            v = t.from_address(addressof(arr))
            self.assertEqual(v.value, arr[0])
            self.assertIs(type(v), t)
            arr[0] = 42
            self.assertEqual(v.value, 42)

    def test_float_from_address(self):
        for t in float_types + [c_longdouble]:
            arr = (t * 1)(3.14)
            v = t.from_address(addressof(arr))
            self.assertEqual(v.value, arr[0])
            self.assertIs(type(v), t)
            arr[0] = 2.3456e17
            self.assertEqual(v.value, arr[0])
            self.assertIs(type(v), t)

    def test_char_from_address(self):
        a = array.array("b", [0])
        a[0] = ord("x")
        v = c_char.from_address(a.buffer_info()[0])
        self.assertEqual(v.value, b"x")
        self.assertIs(type(v), c_char)
        a[0] = ord("?")
        self.assertEqual(v.value, b"?")

    def test_init(self):
        self.assertRaises(TypeError, c_int, c_long(42))

    def test_float_overflow(self):
        big_int = 2**1024
        for t in float_types + [c_longdouble]:
            self.assertRaises(OverflowError, t, big_int)
            if hasattr(t, "__ctype_be__"):
                self.assertRaises(OverflowError, t.__ctype_be__, big_int)
            if hasattr(t, "__ctype_le__"):
                self.assertRaises(OverflowError, t.__ctype_le__, big_int)


if __name__ == "__main__":
    unittest.main()
