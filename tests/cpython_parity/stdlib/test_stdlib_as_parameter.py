import ctypes
import unittest
from ctypes import (
    ArgumentError,
    CDLL,
    CFUNCTYPE,
    POINTER,
    Structure,
    byref,
    c_byte,
    c_char_p,
    c_double,
    c_float,
    c_int,
    c_long,
    c_longlong,
    c_short,
    c_void_p,
    c_wchar,
    c_wchar_p,
    pointer,
)
from .._support import FIXTURE

dll = CDLL(str(FIXTURE))

try:
    CALLBACK_FUNCTYPE = ctypes.WINFUNCTYPE
except AttributeError:
    CALLBACK_FUNCTYPE = CFUNCTYPE


class POINT(Structure):
    _fields_ = [("x", c_int), ("y", c_int)]


class AsParamWrapper:
    def __init__(self, param):
        self._as_parameter_ = param


class AsParamPropertyWrapper:
    def __init__(self, param):
        self._param = param

    @property
    def _as_parameter_(self):
        return self._param


def as_param_nested_wrap(param):
    return AsParamWrapper(AsParamWrapper(AsParamWrapper(param)))


def make_suite_methods(wrap_fn):
    def test_wchar_parm(self):
        f = dll._testfunc_i_bhilfd
        f.restype = c_int
        f.argtypes = [c_byte, c_wchar, c_int, c_long, c_float, c_double]
        result = f(wrap_fn(1), wrap_fn("x"), wrap_fn(3), wrap_fn(4), wrap_fn(5.0), wrap_fn(6.0))
        self.assertEqual(result, 139)

    def test_pointers(self):
        f = dll._testfunc_p_p
        f.restype = POINTER(c_int)
        f.argtypes = [POINTER(c_int)]
        v = c_int(42)
        result = f(wrap_fn(pointer(v)))
        self.assertEqual(result.contents.value, 42)
        p = pointer(c_int(99))
        result = f(wrap_fn(p))
        self.assertEqual(result.contents.value, 99)

    def test_shorts(self):
        f = dll._testfunc_callback_i_if
        f.restype = c_int
        f.argtypes = None
        args = []
        expected = [262144, 131072, 65536, 32768, 16384, 8192, 4096, 2048, 1024, 512, 256, 128, 64, 32, 16, 8, 4, 2, 1]
        CallBack = CFUNCTYPE(c_int, c_int)

        def callback(v):
            args.append(v)
            return v

        f(wrap_fn(2**18), wrap_fn(CallBack(callback)))
        self.assertEqual(args, expected)

    def test_callbacks(self):
        f = dll._testfunc_callback_i_if
        f.restype = c_int
        f.argtypes = None
        MyCallback = CFUNCTYPE(c_int, c_int)
        cb = MyCallback(lambda value: value)
        self.assertEqual(f(wrap_fn(-10), wrap_fn(cb)), -18)
        f.argtypes = [c_int, MyCallback]
        self.assertEqual(f(wrap_fn(-10), wrap_fn(cb)), -18)
        AnotherCallback = CALLBACK_FUNCTYPE(c_int, c_int, c_int, c_int, c_int)
        cb2 = AnotherCallback(lambda a, b, c, d: a)
        self.assertRaises(ArgumentError, f, wrap_fn(-10), wrap_fn(cb2))

    def test_callbacks_2(self):
        f = dll._testfunc_callback_i_if
        f.restype = c_int
        MyCallback = CFUNCTYPE(c_int, c_int)
        f.argtypes = [c_int, MyCallback]
        cb = MyCallback(lambda v: v)
        self.assertEqual(f(wrap_fn(-10), wrap_fn(cb)), -18)

    def test_longlong_callbacks(self):
        f = dll._testfunc_callback_q_qf
        f.restype = c_longlong
        MyCallback = CFUNCTYPE(c_longlong, c_longlong)
        f.argtypes = [c_longlong, MyCallback]
        cb = MyCallback(lambda v: v & 0x7FFFFFFF)
        self.assertEqual(13577625587, int(f(wrap_fn(1000000000000), wrap_fn(cb))))

    def test_byval(self):
        ptin = POINT(1, 2)
        ptout = POINT()
        dll._testfunc_byval.argtypes = None
        dll._testfunc_byval.restype = c_int
        self.assertEqual((dll._testfunc_byval(ptin, byref(ptout)), ptout.x, ptout.y), (3, 1, 2))
        ptin = POINT(101, 102)
        ptout = POINT()
        dll._testfunc_byval.argtypes = (POINT, POINTER(POINT))
        self.assertEqual((dll._testfunc_byval(wrap_fn(ptin), byref(ptout)), ptout.x, ptout.y), (203, 101, 102))

    def test_struct_return_2H(self):
        class S2H(Structure):
            _fields_ = [("x", c_short), ("y", c_short)]

        dll.ret_2h_func.restype = S2H
        dll.ret_2h_func.argtypes = [S2H]
        inp = S2H(99, 88)
        s2h = dll.ret_2h_func(wrap_fn(inp))
        self.assertEqual((s2h.x, s2h.y), (99 * 2, 88 * 3))
        self.assertEqual((inp.x, inp.y), (99, 88))

    def test_struct_return_8H(self):
        class S8I(Structure):
            _fields_ = [("a", c_int), ("b", c_int), ("c", c_int), ("d", c_int), ("e", c_int), ("f", c_int), ("g", c_int), ("h", c_int)]

        dll.ret_8i_func.restype = S8I
        dll.ret_8i_func.argtypes = [S8I]
        inp = S8I(9, 8, 7, 6, 5, 4, 3, 2)
        s8i = dll.ret_8i_func(wrap_fn(inp))
        self.assertEqual((s8i.a, s8i.b, s8i.c, s8i.d, s8i.e, s8i.f, s8i.g, s8i.h), (18, 24, 28, 30, 30, 28, 24, 18))

    def test_recursive_as_param(self):
        class A:
            pass

        a = A()
        a._as_parameter_ = a
        for c_type in (c_wchar_p, c_char_p, c_void_p, c_int, POINT):
            with self.assertRaises(RecursionError):
                c_type.from_param(a)

    return locals()


class BasicWrapTestCase(unittest.TestCase):
    _impl = make_suite_methods(lambda x: x)

    def test_wchar_parm(self):
        self._impl["test_wchar_parm"](self)

    def test_pointers(self):
        self._impl["test_pointers"](self)

    def test_shorts(self):
        self._impl["test_shorts"](self)

    def test_callbacks(self):
        self._impl["test_callbacks"](self)

    def test_callbacks_2(self):
        self._impl["test_callbacks_2"](self)

    def test_longlong_callbacks(self):
        self._impl["test_longlong_callbacks"](self)

    def test_byval(self):
        self._impl["test_byval"](self)

    def test_struct_return_2H(self):
        self._impl["test_struct_return_2H"](self)

    def test_struct_return_8H(self):
        self._impl["test_struct_return_8H"](self)

    def test_recursive_as_param(self):
        self._impl["test_recursive_as_param"](self)


class AsParamWrapperTestCase(unittest.TestCase):
    _impl = make_suite_methods(AsParamWrapper)

    def test_wchar_parm(self):
        self._impl["test_wchar_parm"](self)

    def test_pointers(self):
        self._impl["test_pointers"](self)

    def test_shorts(self):
        self._impl["test_shorts"](self)

    def test_callbacks(self):
        self._impl["test_callbacks"](self)

    def test_callbacks_2(self):
        self._impl["test_callbacks_2"](self)

    def test_longlong_callbacks(self):
        self._impl["test_longlong_callbacks"](self)

    def test_byval(self):
        self._impl["test_byval"](self)

    def test_struct_return_2H(self):
        self._impl["test_struct_return_2H"](self)

    def test_struct_return_8H(self):
        self._impl["test_struct_return_8H"](self)

    def test_recursive_as_param(self):
        self._impl["test_recursive_as_param"](self)


class AsParamPropertyWrapperTestCase(unittest.TestCase):
    _impl = make_suite_methods(AsParamPropertyWrapper)

    def test_wchar_parm(self):
        self._impl["test_wchar_parm"](self)

    def test_pointers(self):
        self._impl["test_pointers"](self)

    def test_shorts(self):
        self._impl["test_shorts"](self)

    def test_callbacks(self):
        self._impl["test_callbacks"](self)

    def test_callbacks_2(self):
        self._impl["test_callbacks_2"](self)

    def test_longlong_callbacks(self):
        self._impl["test_longlong_callbacks"](self)

    def test_byval(self):
        self._impl["test_byval"](self)

    def test_struct_return_2H(self):
        self._impl["test_struct_return_2H"](self)

    def test_struct_return_8H(self):
        self._impl["test_struct_return_8H"](self)

    def test_recursive_as_param(self):
        self._impl["test_recursive_as_param"](self)


class AsParamNestedWrapperTestCase(unittest.TestCase):
    _impl = make_suite_methods(as_param_nested_wrap)

    def test_wchar_parm(self):
        self._impl["test_wchar_parm"](self)

    def test_pointers(self):
        self._impl["test_pointers"](self)

    def test_shorts(self):
        self._impl["test_shorts"](self)

    def test_callbacks(self):
        self._impl["test_callbacks"](self)

    def test_callbacks_2(self):
        self._impl["test_callbacks_2"](self)

    def test_longlong_callbacks(self):
        self._impl["test_longlong_callbacks"](self)

    def test_byval(self):
        self._impl["test_byval"](self)

    def test_struct_return_2H(self):
        self._impl["test_struct_return_2H"](self)

    def test_struct_return_8H(self):
        self._impl["test_struct_return_8H"](self)

    def test_recursive_as_param(self):
        self._impl["test_recursive_as_param"](self)


if __name__ == "__main__":
    unittest.main()
