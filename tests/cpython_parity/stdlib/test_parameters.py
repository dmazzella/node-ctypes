import unittest
from ctypes import (
    ArgumentError,
    Array,
    CDLL,
    POINTER,
    Structure,
    Union,
    _SimpleCData,
    byref,
    c_bool,
    c_byte,
    c_char,
    c_char_p,
    c_double,
    c_float,
    c_int,
    c_long,
    c_longdouble,
    c_longlong,
    c_short,
    c_ubyte,
    c_uint,
    c_ulong,
    c_ulonglong,
    c_ushort,
    c_void_p,
    c_wchar,
    c_wchar_p,
    pointer,
)
from .._support import FIXTURE


class SimpleTypesTestCase(unittest.TestCase):
    def test_subclasses(self):
        class CVOIDP(c_void_p):
            @classmethod
            def from_param(cls, value):
                return value * 2

        class CCHARP(c_char_p):
            @classmethod
            def from_param(cls, value):
                return value * 4

        self.assertEqual(CVOIDP.from_param("abc"), "abcabc")
        self.assertEqual(CCHARP.from_param("abc"), "abcabcabcabc")

    def test_subclasses_c_wchar_p(self):
        class CWCHARP(c_wchar_p):
            @classmethod
            def from_param(cls, value):
                return value * 3

        self.assertEqual(CWCHARP.from_param("abc"), "abcabcabc")

    def test_cstrings(self):
        s = b"123"
        self.assertIs(c_char_p.from_param(s)._obj, s)
        self.assertRaises(TypeError, c_char_p.from_param, "123\377")
        self.assertRaises(TypeError, c_char_p.from_param, 42)
        a = c_char_p(b"123")
        self.assertIs(c_char_p.from_param(a), a)

    def test_cw_strings(self):
        c_wchar_p.from_param("123")
        self.assertRaises(TypeError, c_wchar_p.from_param, 42)
        self.assertRaises(TypeError, c_wchar_p.from_param, b"123\377")
        pa = c_wchar_p.from_param(c_wchar_p("123"))
        self.assertEqual(type(pa), c_wchar_p)

    def test_c_char(self):
        self.assertRaises(TypeError, c_char.from_param, b"abc")

    def test_c_wchar(self):
        self.assertRaises(TypeError, c_wchar.from_param, "abc")
        self.assertRaises(TypeError, c_wchar.from_param, "")
        self.assertRaises(TypeError, c_wchar.from_param, 123)

    def test_int_pointers(self):
        func = CDLL(str(FIXTURE))._testfunc_p_p
        func.restype = c_void_p
        func.argtypes = (c_void_p,)
        self.assertIsNone(func(None))
        self.assertRaises(ArgumentError, func, 2.5)
        for t in [c_bool, c_byte, c_ubyte, c_short, c_ushort, c_int, c_uint, c_long, c_ulong, c_longlong, c_ulonglong, c_float, c_double, c_longdouble]:
            self.assertEqual(t.from_param(t(1)).value, 1)

    def test_byref_pointer(self):
        LPINT = POINTER(c_int)
        LPINT.from_param(byref(c_int(42)))
        self.assertRaises(TypeError, LPINT.from_param, byref(c_short(22)))
        self.assertRaises(TypeError, LPINT.from_param, byref(c_uint(22)))

    def test_byref_pointerpointer(self):
        LPLPINT = POINTER(POINTER(c_int))
        LPLPINT.from_param(byref(pointer(c_int(42))))
        self.assertRaises(TypeError, LPLPINT.from_param, byref(pointer(c_short(22))))
        self.assertRaises(TypeError, LPLPINT.from_param, byref(pointer(c_uint(22))))

    def test_array_pointers(self):
        INTARRAY = c_int * 3
        ia = INTARRAY()
        self.assertEqual(len(ia), 3)
        self.assertEqual([ia[i] for i in range(3)], [0, 0, 0])

        LPINT = POINTER(c_int)
        LPINT.from_param((c_int * 3)())
        self.assertRaises(TypeError, LPINT.from_param, c_short * 3)
        self.assertRaises(TypeError, LPINT.from_param, c_long * 3)
        self.assertRaises(TypeError, LPINT.from_param, c_uint * 3)

    def test_noctypes_argtype(self):
        func = CDLL(str(FIXTURE))._testfunc_p_p
        func.restype = c_void_p
        self.assertRaises(TypeError, setattr, func, "argtypes", (object,))

        class NullAdapter:
            def from_param(self, obj):
                return None

        func.argtypes = (NullAdapter(),)
        self.assertIsNone(func(None))
        self.assertIsNone(func(object()))

        class PassthroughAdapter:
            def from_param(self, obj):
                return obj

        func.argtypes = (PassthroughAdapter(),)
        self.assertRaises(ArgumentError, func, object())
        self.assertEqual(func(c_void_p(42)), 42)

        class ErrorAdapter:
            def from_param(self, obj):
                raise ValueError(obj)

        func.argtypes = (ErrorAdapter(),)
        self.assertRaises(ArgumentError, func, 99)

    def test_abstract(self):
        self.assertRaises(TypeError, Array.from_param, 42)
        self.assertRaises(TypeError, Structure.from_param, 42)
        self.assertRaises(TypeError, Union.from_param, 42)
        self.assertRaises(TypeError, _SimpleCData.from_param, 42)


if __name__ == "__main__":
    unittest.main()
