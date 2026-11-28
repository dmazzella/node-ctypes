"""COM method prototypes (vtable index and name): dispatch, `this` validation, errcheck and constructor arguments."""

import ctypes as c
import sys
import unittest

from .._support import FIXTURE


class IObject(c.Structure):
    _fields_ = [("lpVtbl", c.c_void_p)]


@unittest.skipUnless(sys.platform == "win32", "COM methods are Windows-only")
class TestComMethods(unittest.TestCase):
    def setUp(self):
        self.lib = c.CDLL(str(FIXTURE))
        address = c.cast(self.lib.fixture_address, c.c_void_p).value
        # Slot 1 returns its first argument: the interface pointer.
        self.vtable = (c.c_void_p * 2)(None, address)
        self.obj = IObject(c.addressof(self.vtable))

    def test_method_receives_interface_pointer(self):
        m = c.CFUNCTYPE(c.c_size_t)(1, "M")
        self.assertEqual(m(c.pointer(self.obj)), c.addressof(self.obj))
        self.assertEqual(m(c.c_void_p(c.addressof(self.obj))), c.addressof(self.obj))
        m1 = c.CFUNCTYPE(c.c_size_t, c.c_int)(1, "M1")
        self.assertEqual(m1(c.pointer(self.obj), 5), c.addressof(self.obj))

    def test_this_must_be_a_ctypes_instance(self):
        m = c.CFUNCTYPE(c.c_size_t)(1, "M")
        for value in (16, None, c.byref(self.obj)):
            with self.assertRaisesRegex(TypeError, r"^Expected a COM this pointer as first argument$"):
                m(value)
        with self.assertRaisesRegex(ValueError, r"^native com method call without 'this' parameter$"):
            m()

    def test_null_interface_or_vtable_is_rejected(self):
        m = c.CFUNCTYPE(c.c_size_t)(1, "M")
        with self.assertRaisesRegex(ValueError, r"^NULL COM pointer access$"):
            m(c.c_void_p())
        with self.assertRaisesRegex(ValueError, r"^COM method call without VTable$"):
            m(c.pointer(c.c_void_p()))
        # A Structure `this` holds the interface pointer in its first field.
        with self.assertRaisesRegex(ValueError, r"^COM method call without VTable$"):
            m(IObject(c.addressof(c.c_void_p())))

    def test_errcheck_receives_arguments_without_this(self):
        seen = []
        m = c.CFUNCTYPE(c.c_size_t)(1, "M")
        m.errcheck = lambda result, func, args: (seen.append((func is m, tuple(args))), result)[1]
        m(c.pointer(self.obj))
        m1 = c.CFUNCTYPE(c.c_size_t, c.c_int)(1, "M1")
        m1.errcheck = lambda result, func, args: (seen.append((func is m1, tuple(args))), result)[1]
        m1(c.pointer(self.obj), 5)
        m2 = c.CFUNCTYPE(c.c_size_t, c.c_int)(1, "M2", ((1, "x"),))
        m2.errcheck = lambda result, func, args: (seen.append((func is m2, tuple(args))), result)[1]
        self.assertEqual(m2(c.pointer(self.obj), 7), c.addressof(self.obj))
        self.assertEqual(seen, [(True, ()), (True, (5,)), (True, (7,))])

    def test_errcheck_returning_arguments_and_arity(self):
        m1 = c.CFUNCTYPE(c.c_size_t, c.c_int)(1, "M1")
        # An errcheck returning the arguments it received leaves the result.
        m1.errcheck = lambda result, func, args: args
        self.assertEqual(m1(c.pointer(self.obj), 5), c.addressof(self.obj))
        with self.assertRaisesRegex(TypeError, r"^this function takes at least 1 argument \(0 given\)$"):
            m1(c.pointer(self.obj))

    def test_com_prototype_constructor_validates_arguments(self):
        P = c.CFUNCTYPE(c.c_long, c.c_int)
        with self.assertRaisesRegex(TypeError, r"^argument 2 must be str, not list$"):
            P(3, [(1, "x")])
        with self.assertRaisesRegex(TypeError, r"^paramflags must be a tuple or None$"):
            P(3, "M", 3)
        with self.assertRaisesRegex(TypeError, r"^argument must be callable or integer function address$"):
            P("x")
        self.assertTrue(callable(P(-1, "M")))


if __name__ == "__main__":
    unittest.main()
