import ctypes
import sys
import unittest
from ctypes import (
    ArgumentError,
    CDLL,
    CFUNCTYPE,
    POINTER,
    Structure,
    byref,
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
    c_void_p,
    c_wchar,
    c_wchar_p,
    pointer,
)
from .._support import FIXTURE


class FunctionTestCase(unittest.TestCase):
    def setUp(self):
        self.dll = CDLL(str(FIXTURE))

    def test_c_char_parm(self):
        proto = CFUNCTYPE(c_int, c_char)
        cb = proto(lambda _c: 0)
        self.assertEqual(cb(b"a"), 0)

    def test_c_char_p_parm(self):
        proto = CFUNCTYPE(c_int, c_char_p)
        cb = proto(lambda _s: 0)
        self.assertEqual(cb(b"123"), 0)
        self.assertRaises(ArgumentError, cb, "123")

    def test_c_wchar_p_parm(self):
        proto = CFUNCTYPE(c_int, c_wchar_p)
        cb = proto(lambda _s: 0)
        self.assertEqual(cb("123"), 0)
        self.assertRaises(ArgumentError, cb, b"123")

    def test_c_void_p_parm(self):
        proto = CFUNCTYPE(c_int, c_void_p)
        cb = proto(lambda _p: 0)
        self.assertEqual(cb(123), 0)
        self.assertRaises(ArgumentError, cb, 2.5)

    def test_wchar_parm(self):
        f = self.dll._testfunc_i_bhilfd
        f.argtypes = [c_byte, c_wchar, c_int, c_long, c_float, c_double]
        self.assertEqual(f(1, "x", 3, 4, 5.0, 6.0), 139)

    def test_wchar_result(self):
        f = self.dll._testfunc_i_bhilfd
        f.argtypes = [c_byte, c_short, c_int, c_long, c_float, c_double]
        f.restype = c_wchar
        self.assertEqual(f(0, 0, 0, 0, 0, 0), "\x00")

    def test_voidresult(self):
        f = self.dll._testfunc_v
        f.restype = None
        f.argtypes = [c_int, c_int, POINTER(c_int)]
        res = c_int()
        self.assertIsNone(f(1, 2, byref(res)))
        self.assertEqual(res.value, 3)

    def test_intresult(self):
        f = self.dll._testfunc_i_bhilfd
        f.argtypes = [c_byte, c_short, c_int, c_long, c_float, c_double]
        f.restype = c_int
        self.assertEqual(f(1, 2, 3, 4, 5.0, 6.0), 21)
        self.assertEqual(f(-1, -2, -3, -4, -5.0, -6.0), -21)
        self.assertRaises(TypeError, setattr, f, "restype", "i")

    def test_floatresult(self):
        f = self.dll._testfunc_f_bhilfd
        f.argtypes = [c_byte, c_short, c_int, c_long, c_float, c_double]
        f.restype = c_float
        self.assertEqual(f(1, 2, 3, 4, 5.0, 6.0), 21.0)

    def test_doubleresult(self):
        f = self.dll._testfunc_d_bhilfd
        f.argtypes = [c_byte, c_short, c_int, c_long, c_float, c_double]
        f.restype = c_double
        self.assertEqual(f(-1, -2, -3, -4, -5.0, -6.0), -21.0)

    def test_longdoubleresult(self):
        f = self.dll._testfunc_D_bhilfD
        f.argtypes = [c_byte, c_short, c_int, c_long, c_float, c_longdouble]
        f.restype = c_longdouble
        self.assertEqual(f(1, 2, 3, 4, 5.0, 6.0), 21.0)

    def test_longlongresult(self):
        f = self.dll._testfunc_q_bhilfdq
        f.restype = c_longlong
        f.argtypes = [c_byte, c_short, c_int, c_long, c_float, c_double, c_longlong]
        self.assertEqual(f(1, 2, 3, 4, 5.0, 6.0, 21), 42)

    def test_stringresult(self):
        f = self.dll._testfunc_p_p
        f.argtypes = [c_char_p]
        f.restype = c_char_p
        self.assertEqual(f(b"123"), b"123")
        self.assertIsNone(f(None))

    def test_pointers(self):
        f = self.dll._testfunc_p_p
        f.restype = POINTER(c_int)
        f.argtypes = [POINTER(c_int)]
        v = c_int(42)
        res = f(pointer(v))
        self.assertEqual(res.contents.value, 42)

    def test_shorts(self):
        f = self.dll._testfunc_callback_i_if
        args = []
        CallBack = CFUNCTYPE(c_int, c_int)
        f.argtypes = [c_int, CallBack]
        cb = CallBack(lambda v: (args.append(v), v)[1])
        f(16, cb)
        self.assertEqual(args, [16, 8, 4, 2, 1])

    def test_callbacks(self):
        f = self.dll._testfunc_callback_i_if
        f.restype = c_int
        MyCallback = CFUNCTYPE(c_int, c_int)
        f.argtypes = [c_int, MyCallback]
        self.assertEqual(f(-10, MyCallback(lambda v: v)), -18)

    def test_longlong_callbacks(self):
        f = self.dll._testfunc_callback_q_qf
        f.restype = c_longlong
        MyCallback = CFUNCTYPE(c_longlong, c_longlong)
        f.argtypes = [c_longlong, MyCallback]
        self.assertEqual(13577625587, f(1000000000000, MyCallback(lambda v: v & 0x7FFFFFFF)))

    def test_byval(self):
        class POINT(Structure):
            _fields_ = [("x", c_int), ("y", c_int)]

        ptin = POINT(101, 102)
        ptout = POINT()
        self.dll._testfunc_byval.argtypes = (POINT, POINTER(POINT))
        self.dll._testfunc_byval.restype = c_int
        result = self.dll._testfunc_byval(ptin, byref(ptout))
        self.assertEqual((result, ptout.x, ptout.y), (203, 101, 102))

    def test_struct_return_2H(self):
        class S2H(Structure):
            _fields_ = [("x", c_short), ("y", c_short)]

        self.dll.ret_2h_func.restype = S2H
        self.dll.ret_2h_func.argtypes = [S2H]
        s2h = self.dll.ret_2h_func(S2H(99, 88))
        self.assertEqual((s2h.x, s2h.y), (99 * 2, 88 * 3))

    def test_struct_return_8H(self):
        class S8I(Structure):
            _fields_ = [
                ("a", c_int),
                ("b", c_int),
                ("c", c_int),
                ("d", c_int),
                ("e", c_int),
                ("f", c_int),
                ("g", c_int),
                ("h", c_int),
            ]

        self.dll.ret_8i_func.restype = S8I
        self.dll.ret_8i_func.argtypes = [S8I]
        s8i = self.dll.ret_8i_func(S8I(9, 8, 7, 6, 5, 4, 3, 2))
        self.assertEqual(
            (s8i.a, s8i.b, s8i.c, s8i.d, s8i.e, s8i.f, s8i.g, s8i.h),
            (9 * 2, 8 * 3, 7 * 4, 6 * 5, 5 * 6, 4 * 7, 3 * 8, 2 * 9),
        )

    def test_callbacks_2(self):
        f = self.dll._testfunc_callback_i_if
        f.restype = c_int
        MyCallback = CFUNCTYPE(c_int, c_int)
        f.argtypes = [c_int, MyCallback]
        self.assertEqual(f(-10, MyCallback(lambda v: v)), -18)

    def test_errors(self):
        self.assertRaises(AttributeError, getattr, self.dll, "_xxx_yyy")
        self.assertRaises(ValueError, c_int.in_dll, self.dll, "_xxx_yyy")

    @unittest.skipUnless(sys.platform == "win32", "Windows-specific test")
    def test_struct_return_2H_stdcall(self):
        class S2H(Structure):
            _fields_ = [("x", c_short), ("y", c_short)]

        windll = ctypes.WinDLL(str(FIXTURE))
        windll.s_ret_2h_func.restype = S2H
        windll.s_ret_2h_func.argtypes = [S2H]
        s2h = windll.s_ret_2h_func(S2H(99, 88))
        self.assertEqual((s2h.x, s2h.y), (99 * 2, 88 * 3))

    @unittest.skipUnless(sys.platform == "win32", "Windows-specific test")
    def test_struct_return_8H_stdcall(self):
        class S8I(Structure):
            _fields_ = [("a", c_int), ("b", c_int), ("c", c_int), ("d", c_int), ("e", c_int), ("f", c_int), ("g", c_int), ("h", c_int)]

        windll = ctypes.WinDLL(str(FIXTURE))
        windll.s_ret_8i_func.restype = S8I
        windll.s_ret_8i_func.argtypes = [S8I]
        s8i = windll.s_ret_8i_func(S8I(9, 8, 7, 6, 5, 4, 3, 2))
        self.assertEqual((s8i.a, s8i.b, s8i.c, s8i.d, s8i.e, s8i.f, s8i.g, s8i.h), (18, 24, 28, 30, 30, 28, 24, 18))

    def test_sf1651235(self):
        class RECT(Structure):
            _fields_ = [("left", c_int), ("top", c_int), ("right", c_int), ("bottom", c_int)]

        class POINT(Structure):
            _fields_ = [("x", c_int), ("y", c_int)]

        cb = CFUNCTYPE(c_int, RECT, POINT)(lambda *args: 0)
        self.assertRaises(ArgumentError, lambda: cb((1, 2, 3, 4), POINT()))
