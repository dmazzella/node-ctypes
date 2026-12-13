import sys
import unittest
from ctypes import (
    ArgumentError,
    CDLL,
    CFUNCTYPE,
    POINTER,
    addressof,
    byref,
    c_char,
    c_char_p,
    c_double,
    c_int,
    c_long,
    c_longlong,
    c_short,
    c_void_p,
    c_wchar,
    c_wchar_p,
    create_string_buffer,
    create_unicode_buffer,
    pointer,
    sizeof,
)
from .._support import FIXTURE


class CharPointersTestCase(unittest.TestCase):
    def setUp(self):
        self.dll = CDLL(str(FIXTURE))

    def test_paramflags(self):
        prototype = CFUNCTYPE(c_void_p, c_void_p)
        func = prototype(("_testfunc_p_p", self.dll), ((1, "input"),))
        with self.assertRaises(TypeError):
            func()
        self.assertIsNone(func(None))
        self.assertIsNone(func(input=None))

    def test_invalid_paramflags(self):
        prototype = CFUNCTYPE(c_int, c_char_p)
        with self.assertRaises(ValueError):
            prototype(("_testfunc_p_p", self.dll), ((1, "input"), (1, "arg1")))

    def test_invalid_setattr_argtypes(self):
        prototype = CFUNCTYPE(c_int, c_char_p)
        func = prototype(("_testfunc_p_p", self.dll), ((1, "input"),))
        with self.assertRaisesRegex(TypeError, "_argtypes_ must be a sequence of types"):
            func.argtypes = 123
        self.assertEqual(list(func.argtypes), [c_char_p])
        if sys.version_info < (3, 14, 1):
            func.argtypes = (c_char_p, c_int)
            self.assertEqual(tuple(func.argtypes), (c_char_p, c_int))
            return
        with self.assertRaisesRegex(ValueError, "paramflags must have the same length as argtypes"):
            func.argtypes = (c_char_p, c_int)
        self.assertEqual(list(func.argtypes), [c_char_p])

    def test_paramflags_outarg(self):
        prototype = CFUNCTYPE(c_int, c_char_p, c_int)
        with self.assertRaisesRegex(TypeError, "must be a pointer type"):
            prototype(("_testfunc_p_p", self.dll), ((1, "input"), (2, "out")))
        prototype2 = CFUNCTYPE(c_int, c_char_p, c_void_p)
        func = prototype2(("_testfunc_p_p", self.dll), ((1, "input"), (2, "out")))
        if sys.version_info < (3, 14, 1):
            func.argtypes = (c_char_p, c_int)
            self.assertEqual(tuple(func.argtypes), (c_char_p, c_int))
            return
        with self.assertRaisesRegex(TypeError, "must be a pointer type"):
            func.argtypes = (c_char_p, c_int)

    def test_int_pointer_arg(self):
        func = self.dll._testfunc_p_p
        func.restype = c_longlong if sizeof(c_longlong) == sizeof(c_void_p) else c_long
        ci = c_int(0)
        func.argtypes = (POINTER(c_int),)
        self.assertEqual(addressof(ci), func(byref(ci)))
        func.argtypes = (c_char_p,)
        self.assertRaises(ArgumentError, func, pointer(ci))
        func.argtypes = (POINTER(c_short),)
        self.assertRaises(ArgumentError, func, byref(ci))
        func.argtypes = (POINTER(c_double),)
        self.assertRaises(ArgumentError, func, byref(ci))

    def test_POINTER_c_char_arg(self):
        func = self.dll._testfunc_p_p
        func.restype = c_char_p
        func.argtypes = (POINTER(c_char),)
        self.assertIsNone(func(None))
        self.assertEqual(func(b"123"), b"123")
        self.assertIsNone(func(c_char_p(None)))
        self.assertEqual(func(c_char_p(b"123")), b"123")
        self.assertEqual(func(create_string_buffer(b"123")), b"123")
        # The result is a C string, so the scalar passed by reference needs a trailing NUL.
        ca = c_char.from_buffer(create_string_buffer(b"a"))
        self.assertEqual(ord(b"a"), func(pointer(ca))[0])
        self.assertEqual(ord(b"a"), func(byref(ca))[0])

    def test_c_char_p_arg(self):
        func = self.dll._testfunc_p_p
        func.restype = c_char_p
        func.argtypes = (c_char_p,)
        self.assertIsNone(func(None))
        self.assertEqual(func(b"123"), b"123")
        self.assertIsNone(func(c_char_p(None)))
        self.assertEqual(func(c_char_p(b"123")), b"123")
        self.assertEqual(func(create_string_buffer(b"123")), b"123")
        ca = c_char.from_buffer(create_string_buffer(b"a"))
        self.assertEqual(ord(b"a"), func(pointer(ca))[0])
        self.assertEqual(ord(b"a"), func(byref(ca))[0])

    def test_c_void_p_arg(self):
        func = self.dll._testfunc_p_p
        func.restype = c_char_p
        func.argtypes = (c_void_p,)
        self.assertIsNone(func(None))
        self.assertEqual(func(b"123"), b"123")
        self.assertEqual(func(c_char_p(b"123")), b"123")
        self.assertIsNone(func(c_char_p(None)))
        self.assertEqual(func(create_string_buffer(b"123")), b"123")
        ca = c_char.from_buffer(create_string_buffer(b"a"))
        self.assertEqual(ord(b"a"), func(pointer(ca))[0])
        self.assertEqual(ord(b"a"), func(byref(ca))[0])
        func(byref(c_int()))
        func(pointer(c_int()))
        func((c_int * 3)())

    def test_c_void_p_arg_with_c_wchar_p(self):
        func = self.dll._testfunc_p_p
        func.restype = c_wchar_p
        func.argtypes = (c_void_p,)
        self.assertIsNone(func(c_wchar_p(None)))
        self.assertEqual(func(c_wchar_p("123")), "123")

    def test_instance(self):
        func = self.dll._testfunc_p_p
        func.restype = c_void_p

        class X:
            _as_parameter_ = None

        func.argtypes = (c_void_p,)
        self.assertIsNone(func(X()))
        func.argtypes = None
        self.assertIsNone(func(X()))


class WCharPointersTestCase(unittest.TestCase):
    def setUp(self):
        self.dll = CDLL(str(FIXTURE))

    def test_POINTER_c_wchar_arg(self):
        func = self.dll._testfunc_p_p
        func.restype = c_wchar_p
        func.argtypes = (POINTER(c_wchar),)
        self.assertIsNone(func(None))
        self.assertEqual(func("123"), "123")
        self.assertIsNone(func(c_wchar_p(None)))
        self.assertEqual(func(c_wchar_p("123")), "123")
        self.assertEqual(func(create_unicode_buffer("123")), "123")
        ca = c_wchar.from_buffer(create_unicode_buffer("a"))
        self.assertEqual("a", func(pointer(ca))[0])
        self.assertEqual("a", func(byref(ca))[0])

    def test_c_wchar_p_arg(self):
        func = self.dll._testfunc_p_p
        func.restype = c_wchar_p
        func.argtypes = (c_wchar_p,)
        self.assertIsNone(func(None))
        self.assertEqual(func("123"), "123")
        self.assertIsNone(func(c_wchar_p(None)))
        self.assertEqual(func(c_wchar_p("123")), "123")
        self.assertEqual(func(create_unicode_buffer("123")), "123")
        ca = c_wchar.from_buffer(create_unicode_buffer("a"))
        self.assertEqual("a", func(pointer(ca))[0])
        self.assertEqual("a", func(byref(ca))[0])


class ArrayTest(unittest.TestCase):
    def test_array(self):
        func = CDLL(str(FIXTURE))._testfunc_ai8
        func.restype = POINTER(c_int)
        func.argtypes = (c_int * 8,)
        arr = (c_int * 8)(1, 2, 3, 4, 5, 6, 7, 8)
        res = func(arr)
        self.assertEqual([res[i] for i in range(8)], [1, 2, 3, 4, 5, 6, 7, 8])


if __name__ == "__main__":
    unittest.main()
