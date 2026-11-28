import unittest
import warnings
from ctypes import (
    CDLL,
    CFUNCTYPE,
    POINTER,
    Structure,
    addressof,
    byref,
    c_byte,
    c_char_p,
    c_double,
    c_float,
    c_int,
    c_long,
    c_longlong,
    c_short,
    c_ubyte,
    c_uint,
    c_ulong,
    c_ulonglong,
    c_ushort,
    c_void_p,
    pointer,
    sizeof,
)
from .._support import FIXTURE

ctype_types = [
    c_byte,
    c_ubyte,
    c_short,
    c_ushort,
    c_int,
    c_uint,
    c_long,
    c_ulong,
    c_longlong,
    c_ulonglong,
    c_double,
    c_float,
]


class PointersTestCase(unittest.TestCase):
    def test_pointer_crash(self):
        class A(POINTER(c_ulong)):
            pass

        p = POINTER(c_ulong)(c_ulong(22))
        self.assertEqual(p.contents.value, 22)
        self.assertRaises(TypeError, A, c_ulong(33))

    def test_pass_pointers(self):
        dll = CDLL(str(FIXTURE))
        func = dll._testfunc_p_p
        func.restype = c_longlong if sizeof(c_longlong) == sizeof(c_void_p) else c_long
        i = c_int(12345678)
        address = func(byref(i))
        self.assertEqual(c_int.from_address(address).value, 12345678)

        func.restype = POINTER(c_int)
        res = func(pointer(i))
        self.assertEqual(res.contents.value, 12345678)
        self.assertEqual(res[0], 12345678)

    def test_change_pointers(self):
        dll = CDLL(str(FIXTURE))
        func = dll._testfunc_p_p
        i = c_int(87654)
        func.restype = POINTER(c_int)
        func.argtypes = (POINTER(c_int),)
        res = func(pointer(i))
        self.assertEqual(res[0], 87654)
        res[0] = 54345
        self.assertEqual(i.value, 54345)

        x = c_int(12321)
        res.contents = x
        self.assertEqual(i.value, 54345)
        x.value = -99
        self.assertEqual(res.contents.value, -99)

    def test_callbacks_with_pointers(self):
        PROTOTYPE = CFUNCTYPE(c_int, POINTER(c_int))
        results = []

        def func(arg):
            for idx in range(10):
                results.append(arg[idx])
            return 0

        cb = PROTOTYPE(func)
        dll = CDLL(str(FIXTURE))
        doit = dll._testfunc_callback_with_pointer
        doit.argtypes = (PROTOTYPE,)
        doit(cb)
        self.assertEqual(results, list(range(1, 11)))

    def test_basics(self):
        for ct in ctype_types:
            i = ct(42)
            p = pointer(i)
            self.assertIs(type(p.contents), ct)
            self.assertEqual(p.contents.value, 42)
            self.assertEqual(p[0], 42)

    def test_from_address(self):
        arr = (c_int * 5)(100, 200, 300, 400, 500)
        ptr_holder = POINTER(c_int)(c_int.from_address(addressof(arr)))
        p = POINTER(c_int).from_address(addressof(ptr_holder))
        self.assertEqual(p.contents.value, 100)

    def test_pointer_from_pointer(self):
        p1 = POINTER(c_int)
        p2 = POINTER(p1)
        self.assertIsNot(p1, p2)
        self.assertIs(p1.__pointer_type__, p2)
        self.assertIs(p2._type_, p1)

    def test_other(self):
        class Table(Structure):
            _fields_ = [("a", c_int), ("b", c_int), ("c", c_int)]

        pt = pointer(Table(1, 2, 3))
        self.assertEqual((pt.contents.a, pt.contents.b, pt.contents.c), (1, 2, 3))
        pt.contents.c = 33
        self.assertEqual(pt.contents.c, 33)

    def test_basic(self):
        p = pointer(c_int(42))
        self.assertRaises(TypeError, len, p)
        self.assertEqual(p[0], 42)
        self.assertEqual(p.contents.value, 42)

    def test_charpp(self):
        dll = CDLL(str(FIXTURE))
        func = dll._testfunc_c_p_p
        func.restype = c_char_p
        func.argtypes = (POINTER(c_int), POINTER(c_char_p))
        argv = (c_char_p * 2)()
        argc = c_int(2)
        argv[0] = b"hello"
        argv[1] = b"world"
        self.assertEqual(func(byref(argc), argv), b"world")

    def test_bug_1467852(self):
        x = c_int(5)
        y = c_int(6)
        p = pointer(x)
        pp = pointer(p)
        q = pointer(y)
        pp[0] = q
        self.assertEqual(p[0], 6)

    def test_c_void_p(self):
        if sizeof(c_void_p) == 4:
            self.assertEqual(c_void_p(0xFFFFFFFF).value, c_void_p(-1).value)
            self.assertEqual(c_void_p(0xFFFFFFFFFFFFFFFF).value, c_void_p(-1).value)
        else:
            self.assertEqual(c_void_p(0xFFFFFFFF).value, 0xFFFFFFFF)
            self.assertEqual(c_void_p(0xFFFFFFFFFFFFFFFF).value, c_void_p(-1).value)
            self.assertEqual(c_void_p(0xFFFFFFFFFFFFFFFFFFFFFFFF).value, c_void_p(-1).value)
        self.assertRaises(TypeError, c_void_p, 3.14)
        self.assertRaises(TypeError, c_void_p, object())

    def test_read_null_pointer(self):
        null_ptr = POINTER(c_int)()
        with self.assertRaisesRegex(ValueError, "NULL pointer access"):
            null_ptr[0]

    def test_write_null_pointer(self):
        null_ptr = POINTER(c_int)()
        with self.assertRaisesRegex(ValueError, "NULL pointer access"):
            null_ptr[0] = 1

    def test_set_pointer_to_null_and_read(self):
        class Bar(Structure):
            _fields_ = [("values", POINTER(c_int))]

        bar = Bar()
        bar.values = (c_int * 3)(1, 2, 3)
        self.assertEqual([bar.values[0], bar.values[1], bar.values[2]], [1, 2, 3])
        bar.values = None
        with self.assertRaisesRegex(ValueError, "NULL pointer access"):
            bar.values[0]

    def test_pointers_bool(self):
        self.assertFalse(bool(POINTER(c_int)()))
        self.assertTrue(bool(pointer(c_int())))

    def test_pointer_type_name(self):
        LargeNamedType = type("T" * 1000, (Structure,), {})
        self.assertTrue(POINTER(LargeNamedType))

    def test_pointer_type_str_name(self):
        large_string = "T" * 1000
        self.assertTrue(POINTER(large_string))

    def test_pointer_types_equal(self):
        t1 = POINTER(c_int)
        t2 = POINTER(c_int)
        self.assertIs(t1, t2)
        p1 = t1(c_int(1))
        p2 = pointer(c_int(1))
        self.assertIsInstance(p1, t1)
        self.assertIsInstance(p2, t1)

    def test_incomplete_pointer_types_still_equal(self):
        t1 = POINTER("LP_C")
        t2 = POINTER("LP_C")
        self.assertIs(t1, t2)

    def test_incomplete_pointer_types_cannot_instantiate(self):
        t1 = POINTER("LP_C")
        with self.assertRaises(TypeError):
            t1()

    def test_pointer_set_type_twice(self):
        t1 = POINTER(c_int)
        self.assertIs(c_int.__pointer_type__, t1)
        self.assertIs(t1._type_, c_int)
        t1.set_type(c_int)
        self.assertIs(c_int.__pointer_type__, t1)
        self.assertIs(t1._type_, c_int)

    def test_pointer_set_wrong_type(self):
        int_ptr = POINTER(c_int)
        float_ptr = POINTER(c_float)
        try:
            class C(c_int):
                pass

            int_ptr.set_type(c_float)
            self.assertEqual(int_ptr(c_float(1.5))[0], 1.5)
            self.assertIs(int_ptr._type_, c_float)
            self.assertIs(c_int.__pointer_type__, int_ptr)
            self.assertIs(c_float.__pointer_type__, float_ptr)

            int_ptr.set_type(C)
            self.assertEqual(int_ptr(C(123))[0].value, 123)
            self.assertIs(c_int.__pointer_type__, int_ptr)
            self.assertIs(c_float.__pointer_type__, float_ptr)
        finally:
            POINTER(c_int).set_type(c_int)
        self.assertIs(POINTER(c_int), int_ptr)
        self.assertIs(POINTER(c_int)._type_, c_int)

    def test_pointer_not_ctypes_type(self):
        self.assertRaises(TypeError, POINTER, int)
        self.assertRaises(TypeError, pointer, int)
        self.assertRaises(TypeError, pointer, int(1))

    def test_pointer_set_python_type(self):
        p1 = POINTER(c_int)
        self.assertRaises(TypeError, p1.set_type, int)

    def test_pointer_type_attribute_is_none(self):
        class Cls(Structure):
            _fields_ = [("a", c_int), ("b", c_float)]

        self.assertFalse(hasattr(Cls, "__pointer_type__"))
        p = POINTER(Cls)
        self.assertIs(Cls.__pointer_type__, p)

    def test_arbitrary_pointer_type_attribute(self):
        class Cls(Structure):
            _fields_ = [("a", c_int), ("b", c_float)]

        garbage = "garbage"
        P = POINTER(Cls)
        self.assertIs(Cls.__pointer_type__, P)
        Cls.__pointer_type__ = garbage
        self.assertIs(Cls.__pointer_type__, garbage)
        self.assertIs(POINTER(Cls), garbage)
        self.assertIs(P._type_, Cls)

        instance = Cls(1, 2.0)
        ptr = P(instance)
        self.assertEqual((ptr[0].a, ptr[0].b), (1, 2))

        del Cls.__pointer_type__
        NewP = POINTER(Cls)
        self.assertIsNot(NewP, P)
        self.assertIs(Cls.__pointer_type__, NewP)
        self.assertIs(P._type_, Cls)

    def test_repeated_set_type(self):
        class C(Structure):
            _fields_ = [("a", c_int)]

        ptr = POINTER(C)
        for _ in range(5):
            self.assertIs(ptr._type_, C)
        ptr.set_type(c_int)
        self.assertIs(ptr._type_, c_int)

    def test_pointer_in_struct(self):
        class Node(Structure):
            _fields_ = [("value", c_int), ("next", POINTER("Node"))]

        POINTER("Node").set_type(Node)
        n1 = Node(10)
        n2 = Node(20)
        n1.next = pointer(n2)
        self.assertEqual(n1.next.contents.value, 20)

    def test_set_type_keeps_incomplete_name(self):
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", DeprecationWarning)
            P = POINTER("KeepName")
        P.set_type(c_int)
        self.assertEqual(P.__name__, "LP_KeepName")
        self.assertIs(P._type_, c_int)

    def test_pointer_null_and_metadata(self):
        self.assertIs(POINTER(None), c_void_p)
        x = c_int(9)
        p = pointer(x)
        self.assertIs(p._type_, c_int)
        self.assertEqual(x._type_, c_int._type_)
        arr = (c_int * 3)(10, 20, 30)
        self.assertIs(arr._type_, c_int)
        self.assertEqual(arr._length_, 3)


if __name__ == "__main__":
    unittest.main()
