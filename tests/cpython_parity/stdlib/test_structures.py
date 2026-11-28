import struct
import sys
import unittest
from ctypes import (
    CDLL,
    POINTER,
    Structure,
    Union,
    byref,
    c_byte,
    c_char,
    c_double,
    c_float,
    c_int,
    c_long,
    c_longlong,
    c_ubyte,
    c_uint,
    c_uint8,
    c_uint16,
    c_uint32,
    c_ulong,
    c_void_p,
    c_wchar,
    sizeof,
)
from ctypes.util import find_library
from .._support import FIXTURE, LIBC


class StructureTestCase(unittest.TestCase):
    def test_pass_by_value(self):
        class Test(Structure):
            _fields_ = [("first", c_ulong), ("second", c_ulong), ("third", c_ulong)]

        s = Test()
        s.first = 0xDEADBEEF
        s.second = 0xCAFEBABE
        s.third = 0x0BAD1DEA
        dll = CDLL(str(FIXTURE))
        func = dll._testfunc_large_struct_update_value
        func.argtypes = (Test,)
        func.restype = None
        func(s)
        self.assertEqual(s.first, 0xDEADBEEF)
        self.assertEqual(s.second, 0xCAFEBABE)
        self.assertEqual(s.third, 0x0BAD1DEA)

    def test_pass_by_value_in_register(self):
        class X(Structure):
            _fields_ = [("first", c_uint), ("second", c_uint)]

        s = X()
        s.first = 0xDEADBEEF
        s.second = 0xCAFEBABE
        dll = CDLL(str(FIXTURE))
        func = dll._testfunc_reg_struct_update_value
        func.argtypes = (X,)
        func.restype = None
        func(s)
        self.assertEqual(s.first, 0xDEADBEEF)
        self.assertEqual(s.second, 0xCAFEBABE)
        dll.get_last_tfrsuv_arg.argtypes = ()
        dll.get_last_tfrsuv_arg.restype = X
        got = dll.get_last_tfrsuv_arg()
        self.assertEqual(s.first, got.first)
        self.assertEqual(s.second, got.second)

    def test_packed(self):
        class X1(Structure):
            _fields_ = [("a", c_byte), ("b", c_longlong)]
            _pack_ = 1
            _layout_ = "ms"

        self.assertEqual(sizeof(X1), 9)
        self.assertEqual(X1.b.offset, 1)

        class X2(Structure):
            _fields_ = [("a", c_byte), ("b", c_longlong)]
            _pack_ = 2
            _layout_ = "ms"

        self.assertEqual(sizeof(X2), 10)
        self.assertEqual(X2.b.offset, 2)

        longlong_size = struct.calcsize("q")
        longlong_align = struct.calcsize("bq") - longlong_size

        class X4(Structure):
            _fields_ = [("a", c_byte), ("b", c_longlong)]
            _pack_ = 4
            _layout_ = "ms"

        self.assertEqual(sizeof(X4), min(4, longlong_align) + longlong_size)
        self.assertEqual(X4.b.offset, min(4, longlong_align))

        class X8(Structure):
            _fields_ = [("a", c_byte), ("b", c_longlong)]
            _pack_ = 8
            _layout_ = "ms"

        self.assertEqual(sizeof(X8), min(8, longlong_align) + longlong_size)
        self.assertEqual(X8.b.offset, min(8, longlong_align))

        with self.assertRaises(ValueError):
            class XNeg(Structure):
                _fields_ = [("a", c_byte), ("b", c_longlong)]
                _pack_ = -1
                _layout_ = "ms"

    def test_initializers(self):
        class Person(Structure):
            _fields_ = [("name", c_char * 6), ("age", c_int)]

        self.assertRaises(TypeError, Person, 42)
        self.assertRaises(ValueError, Person, b"asldkjaslkdjaslkdj")
        self.assertRaises(TypeError, Person, "Name", "HI")
        self.assertEqual(Person(b"12345", 5).name, b"12345")
        self.assertEqual(Person(b"123456", 5).name, b"123456")
        self.assertRaises(ValueError, Person, b"1234567", 5)

    def test_keyword_initializers(self):
        class POINT(Structure):
            _fields_ = [("x", c_int), ("y", c_int)]

        pt = POINT(1, 2)
        self.assertEqual((pt.x, pt.y), (1, 2))
        pt = POINT(y=2, x=1)
        self.assertEqual((pt.x, pt.y), (1, 2))

    def test_nested_initializers(self):
        class Phone(Structure):
            _fields_ = [("areacode", c_char * 6), ("number", c_char * 12)]

        class Person(Structure):
            _fields_ = [("name", c_char * 12), ("phone", Phone), ("age", c_int)]

        p = Person(b"Someone", (b"1234", b"5678"), 5)
        self.assertEqual(p.name, b"Someone")
        self.assertEqual(p.phone.areacode, b"1234")
        self.assertEqual(p.phone.number, b"5678")
        self.assertEqual(p.age, 5)

    def test_structures_with_wchar(self):
        class PersonW(Structure):
            _fields_ = [("name", c_wchar * 12), ("age", c_int)]

        p = PersonW("Someone \xe9")
        self.assertEqual(p.name, "Someone \xe9")
        self.assertEqual(PersonW("1234567890").name, "1234567890")
        self.assertEqual(PersonW("123456789012").name, "123456789012")
        self.assertRaises(ValueError, PersonW, "1234567890123")

    def test_positional_args(self):
        class W(Structure):
            _fields_ = [("a", c_int), ("b", c_int)]

        class X(W):
            _fields_ = [("c", c_int)]

        class Y(X):
            pass

        class Z(Y):
            _fields_ = [("d", c_int), ("e", c_int), ("f", c_int)]

        z = Z(1, 2, 3, 4, 5, 6)
        self.assertEqual((z.a, z.b, z.c, z.d, z.e, z.f), (1, 2, 3, 4, 5, 6))
        z = Z(1)
        self.assertEqual((z.a, z.b, z.c, z.d, z.e, z.f), (1, 0, 0, 0, 0, 0))
        self.assertRaises(TypeError, lambda: Z(1, 2, 3, 4, 5, 6, 7))

    def _run_issue18060(self, Vector):
        libm = CDLL(find_library("m") or LIBC)
        libm.atan2.argtypes = [Vector]
        libm.atan2.restype = c_double
        self.assertAlmostEqual(libm.atan2(Vector(y=0.0, x=-1.0)), 3.141592653589793)

    @unittest.skipUnless(sys.byteorder == "little" and sys.platform != "win32", "non-Windows little-endian")
    def test_issue18060_a(self):
        class Base(Structure):
            _fields_ = [("y", c_double), ("x", c_double)]

        class Mid(Base):
            pass

        Mid._fields_ = []

        class Vector(Mid):
            pass

        self._run_issue18060(Vector)

    @unittest.skipUnless(sys.byteorder == "little" and sys.platform != "win32", "non-Windows little-endian")
    def test_issue18060_b(self):
        class Base(Structure):
            _fields_ = [("y", c_double), ("x", c_double)]

        class Mid(Base):
            _fields_ = []

        class Vector(Mid):
            _fields_ = []

        self._run_issue18060(Vector)

    @unittest.skipUnless(sys.byteorder == "little" and sys.platform != "win32", "non-Windows little-endian")
    def test_issue18060_c(self):
        class Base(Structure):
            _fields_ = [("y", c_double)]

        class Mid(Base):
            _fields_ = []

        class Vector(Mid):
            _fields_ = [("x", c_double)]

        self._run_issue18060(Vector)

    @unittest.skip("Test disabled in CPython - see gh-60779/gh-60780")
    def test_union_by_value(self):
        pass

    def test_array_in_struct(self):
        class Test2(Structure):
            _fields_ = [("data", c_ubyte * 16)]

        class Test3AParent(Structure):
            _fields_ = [("data", c_float * 2)]

        class Test3A(Test3AParent):
            _fields_ = [("more_data", c_float * 2)]

        class Test3B(Structure):
            _fields_ = [("data", c_double * 2)]

        class Test3C(Structure):
            _fields_ = [("data", c_double * 4)]

        dll = CDLL(str(FIXTURE))
        s2 = Test2()
        for i in range(16):
            s2.data[i] = i
        f2 = dll._testfunc_array_in_struct2
        f2.restype = c_int
        f2.argtypes = (Test2,)
        self.assertEqual(f2(s2), sum(range(16)))

        s3a = Test3A()
        s3a.data[0], s3a.data[1] = 1.5, 2.5
        s3a.more_data[0], s3a.more_data[1] = -3.0, -2.0
        f3a = dll._testfunc_array_in_struct3A
        f3a.restype = c_double
        f3a.argtypes = (Test3A,)
        self.assertAlmostEqual(f3a(s3a), -1.0, places=6)

        for cls, fn1, fn2, n in [
            (Test3B, dll._testfunc_array_in_struct3B, dll._testfunc_array_in_struct3B_set_defaults, 2),
            (Test3C, dll._testfunc_array_in_struct3C, dll._testfunc_array_in_struct3C_set_defaults, 4),
        ]:
            inst = cls()
            for i in range(n):
                inst.data[i] = float(i)
            fn1.restype = c_double
            fn1.argtypes = (cls,)
            self.assertEqual(fn1(inst), sum(float(i) for i in range(n)))
            fn2.restype = cls
            fn2.argtypes = ()
            res = fn2()
            self.assertEqual([res.data[i] for i in range(n)], [float(i + 1) for i in range(n)])

    def test_38368(self):
        class U(Union):
            _fields_ = [
                ("f1", c_uint8 * 16),
                ("f2", c_uint16 * 8),
                ("f3", c_uint32 * 4),
            ]

        u = U()
        u.f3[0] = 0x01234567
        u.f3[1] = 0x89ABCDEF
        u.f3[2] = 0x76543210
        u.f3[3] = 0xFEDCBA98
        self.assertEqual(list(u.f1), [0x67, 0x45, 0x23, 0x01, 0xEF, 0xCD, 0xAB, 0x89, 0x10, 0x32, 0x54, 0x76, 0x98, 0xBA, 0xDC, 0xFE])
        self.assertEqual(list(u.f2), [0x4567, 0x0123, 0xCDEF, 0x89AB, 0x3210, 0x7654, 0xBA98, 0xFEDC])

    def test_union_by_reference(self):
        class Nested1(Structure):
            _fields_ = [("an_int", c_int), ("another_int", c_int)]

        class Test4(Union):
            _fields_ = [("a_long", c_long), ("a_struct", Nested1)]

        class Nested2(Structure):
            _fields_ = [("an_int", c_int), ("a_union", Test4)]

        class Test5(Structure):
            _fields_ = [("an_int", c_int), ("nested", Nested2), ("another_int", c_int)]

        dll = CDLL(str(FIXTURE))
        t4 = Test4()
        t4.a_long = 12345
        f1 = dll._testfunc_union_by_reference1
        f1.restype = c_long
        f1.argtypes = (POINTER(Test4),)
        self.assertEqual(f1(byref(t4)), 12345)
        self.assertEqual(t4.a_long, 0)

        t4.a_struct.an_int = 0x12340000
        t4.a_struct.another_int = 0x5678
        f2 = dll._testfunc_union_by_reference2
        f2.restype = c_long
        f2.argtypes = (POINTER(Test4),)
        self.assertEqual(f2(byref(t4)), 0x12345678)
        self.assertEqual(t4.a_long, 0)

        t5 = Test5()
        t5.an_int = 0x12000000
        t5.nested.an_int = 0x345600
        t5.another_int = 0x78
        f3 = dll._testfunc_union_by_reference3
        f3.restype = c_long
        f3.argtypes = (POINTER(Test5),)
        self.assertEqual(f3(byref(t5)), 0x12345678)
        self.assertEqual(t5.an_int, 0)

    def test_do_not_share_pointer_type_cache_via_stginfo_clone(self):
        class Base(Structure):
            _fields_ = [("y", c_double), ("x", c_double)]

        base_ptr = POINTER(Base)

        class Mid(Base):
            _fields_ = []

        mid_ptr = POINTER(Mid)

        class Vector(Mid):
            pass

        vector_ptr = POINTER(Vector)
        self.assertIsNot(base_ptr, mid_ptr)
        self.assertIsNot(base_ptr, vector_ptr)
        self.assertIsNot(mid_ptr, vector_ptr)

    def test_conflicting_initializers(self):
        class POINT(Structure):
            _fields_ = [("phi", c_float), ("rho", c_float)]

        self.assertRaisesRegex(TypeError, "phi", POINT, 2, 3, phi=4)
        self.assertRaisesRegex(TypeError, "rho", POINT, 2, 3, rho=4)
        self.assertRaisesRegex(TypeError, "phi", POINT, 2, phi=4)
        self.assertRaises(TypeError, POINT, 2, 3, 4)

    def test_init_errors(self):
        class Phone(Structure):
            _fields_ = [("areacode", c_char * 6), ("number", c_char * 12)]

        class Person(Structure):
            _fields_ = [("name", c_char * 12), ("phone", Phone), ("age", c_int)]

        with self.assertRaisesRegex(RuntimeError, r"^\(Phone\) TypeError: expected bytes"):
            Person(b"Someone", (1, 2))
        with self.assertRaisesRegex(RuntimeError, r"^\(Phone\) TypeError: too many initializers"):
            Person(b"Someone", (b"a", b"b", b"c"))
        with self.assertRaises(TypeError):
            Person(b"Someone", 123)
