import gc
import math
import sys
import unittest
from ctypes import (
    ArgumentError,
    CDLL,
    CFUNCTYPE,
    POINTER,
    Structure,
    c_byte,
    c_char,
    c_double,
    c_float,
    c_int,
    c_long,
    c_longdouble,
    c_longlong,
    c_short,
    c_size_t,
    c_ubyte,
    c_uint,
    c_ulong,
    c_ulonglong,
    c_ushort,
    c_void_p,
    sizeof,
)
from ctypes.util import find_library
from .._support import FIXTURE, LIBC


class Callbacks(unittest.TestCase):
    def callback(self, *args):
        self.got_args = args
        return args[-1]

    def check_type(self, typ, arg):
        PROTO = CFUNCTYPE(typ, typ)
        result = PROTO(self.callback)(arg)
        if typ == c_float:
            self.assertAlmostEqual(result, arg, places=5)
        else:
            self.assertEqual(self.got_args, (arg,))
            self.assertEqual(result, arg)

        PROTO = CFUNCTYPE(typ, c_byte, typ)
        result = PROTO(self.callback)(-3, arg)
        if typ == c_float:
            self.assertAlmostEqual(result, arg, places=5)
        else:
            self.assertEqual(self.got_args, (-3, arg))
            self.assertEqual(result, arg)

    def test_byte(self):
        self.check_type(c_byte, 42)
        self.check_type(c_byte, -42)

    def test_ubyte(self):
        self.check_type(c_ubyte, 42)

    def test_short(self):
        self.check_type(c_short, -42)

    def test_ushort(self):
        self.check_type(c_ushort, 42)

    def test_int(self):
        self.check_type(c_int, -42)

    def test_uint(self):
        self.check_type(c_uint, 42)

    def test_long(self):
        self.check_type(c_long, -42)

    def test_ulong(self):
        self.check_type(c_ulong, 42)

    def test_longlong(self):
        self.check_type(c_longlong, -42)

    def test_ulonglong(self):
        self.check_type(c_ulonglong, 42)

    def test_float(self):
        self.check_type(c_float, math.e)

    def test_double(self):
        self.check_type(c_double, -3.14)

    def test_longdouble(self):
        self.check_type(c_longdouble, 3.14)

    def test_char(self):
        self.check_type(c_char, b"x")
        self.check_type(c_char, b"a")

    def test_unsupported_restype_2(self):
        prototype = CFUNCTYPE(object)
        self.assertRaises(TypeError, prototype, lambda: None)

    def test_issue_7959(self):
        proto = CFUNCTYPE(None)

        class X:
            def func(self):
                pass

            def __init__(self):
                self.v = proto(self.func)

        for _ in range(32):
            X()
        gc.collect()
        self.assertEqual(sum(1 for o in gc.get_objects() if isinstance(o, X)), 0)

    def test_issue12483(self):
        class Nasty:
            def __del__(self):
                gc.collect()

        CFUNCTYPE(None)(lambda x=Nasty(): None)


class SampleCallbacksTestCase(unittest.TestCase):
    def test_integrate(self):
        dll = CDLL(str(FIXTURE))
        CALLBACK = CFUNCTYPE(c_double, c_double)
        integrate = dll.integrate
        integrate.argtypes = (c_double, c_double, CALLBACK, c_long)
        integrate.restype = c_double
        result = integrate(0.0, 1.0, CALLBACK(lambda x: x**2), 10)
        self.assertLess(abs(result - 1.0 / 3.0), 0.01)

    def test_callback_register_int(self):
        dll = CDLL(str(FIXTURE))
        CALLBACK = CFUNCTYPE(c_int, c_int, c_int, c_int, c_int, c_int)
        func = dll._testfunc_cbk_reg_int
        func.argtypes = (c_int, c_int, c_int, c_int, c_int, CALLBACK)
        func.restype = c_int
        result = func(2, 3, 4, 5, 6, CALLBACK(lambda a, b, c, d, e: a + b + c + d + e))
        self.assertEqual(result, 4 + 9 + 16 + 25 + 36)

    def test_callback_register_double(self):
        dll = CDLL(str(FIXTURE))
        CALLBACK = CFUNCTYPE(c_double, c_double, c_double, c_double, c_double, c_double)
        func = dll._testfunc_cbk_reg_double
        func.argtypes = (c_double, c_double, c_double, c_double, c_double, CALLBACK)
        func.restype = c_double
        result = func(1.1, 2.2, 3.3, 4.4, 5.5, CALLBACK(lambda a, b, c, d, e: a + b + c + d + e))
        self.assertAlmostEqual(result, 1.1**2 + 2.2**2 + 3.3**2 + 4.4**2 + 5.5**2, places=10)

    def test_callback_large_struct(self):
        class X(Structure):
            _fields_ = [("first", c_ulong), ("second", c_ulong), ("third", c_ulong)]

        seen = []

        def callback(s):
            seen.append((s.first, s.second, s.third))
            s.first = s.second = s.third = 0x0BADF00D

        s = X(0xDEADBEEF, 0xCAFEBABE, 0x0BAD1DEA)
        CALLBACK = CFUNCTYPE(None, X)
        dll = CDLL(str(FIXTURE))
        func = dll._testfunc_cbk_large_struct
        func.argtypes = (X, CALLBACK)
        func.restype = None
        func(s, CALLBACK(callback))
        self.assertEqual(seen, [(0xDEADBEEF, 0xCAFEBABE, 0x0BAD1DEA)])
        self.assertEqual((s.first, s.second, s.third), (0xDEADBEEF, 0xCAFEBABE, 0x0BAD1DEA))

    def test_issue_8959_a(self):
        libc = CDLL(find_library("c") or LIBC)
        CMPFUNC = CFUNCTYPE(c_int, POINTER(c_int), POINTER(c_int))
        cmp_func = CMPFUNC(lambda a, b: a[0] - b[0])
        array = (c_int * 5)(5, 1, 99, 7, 33)
        libc.qsort(array, len(array), sizeof(c_int), cmp_func)
        self.assertEqual(array[:], [1, 5, 7, 33, 99])

    def test_convert_result_error(self):
        captured = []
        old = sys.unraisablehook
        sys.unraisablehook = lambda u: captured.append(u.exc_value)
        try:
            proto = CFUNCTYPE(c_int)
            cb = proto(lambda: ("tuple",))
            cb()
        finally:
            sys.unraisablehook = old
        self.assertEqual(len(captured), 1)
        self.assertIsInstance(captured[0], TypeError)

    def test_callback_too_many_args(self):
        proto = CFUNCTYPE(c_int, *(c_int,) * 1024)
        cb = proto(lambda *args: len(args))
        self.assertEqual(cb(*((1,) * 1024)), 1024)
        with self.assertRaises(ArgumentError):
            cb(*((1,) * 1025))
        with self.assertRaises(ArgumentError):
            CFUNCTYPE(c_int, *(c_int,) * 1025)
