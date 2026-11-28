import os
import sys
import unittest
from ctypes import (
    BigEndianStructure,
    CDLL,
    LittleEndianStructure,
    POINTER,
    Structure,
    Union,
    alignment,
    byref,
    c_byte,
    c_char,
    c_char_p,
    c_int,
    c_long,
    c_longlong,
    c_short,
    c_ubyte,
    c_uint,
    c_uint8,
    c_uint16,
    c_uint32,
    c_uint64,
    c_ulong,
    c_ulonglong,
    c_ushort,
    c_void_p,
    c_wchar,
    sizeof,
)
from .._support import FIXTURE

TEST_FIELDS = (
    ("A", c_int, 1),
    ("B", c_int, 2),
    ("C", c_int, 3),
    ("D", c_int, 4),
    ("E", c_int, 5),
    ("F", c_int, 6),
    ("G", c_int, 7),
    ("H", c_int, 8),
    ("I", c_int, 9),
    ("M", c_short, 1),
    ("N", c_short, 2),
    ("O", c_short, 3),
    ("P", c_short, 4),
    ("Q", c_short, 5),
    ("R", c_short, 6),
    ("S", c_short, 7),
)

signed_int_types = (c_byte, c_short, c_int, c_long, c_longlong)
unsigned_int_types = (c_ubyte, c_ushort, c_uint, c_ulong, c_ulonglong)
int_types = unsigned_int_types + signed_int_types


class BITS(Structure):
    _fields_ = TEST_FIELDS


class BITS_msvc(Structure):
    _layout_ = "ms"
    _fields_ = TEST_FIELDS


class BITS_gcc(Structure):
    _layout_ = "gcc-sysv"
    _fields_ = TEST_FIELDS


class C_Test(unittest.TestCase):
    def test_ints(self):
        func = CDLL(str(FIXTURE)).unpack_bitfields
        func.argtypes = (POINTER(BITS), c_char)
        for i in range(64):
            for name in "ABCDEFGHI":
                b = BITS()
                setattr(b, name, i)
                self.assertEqual(getattr(b, name), func(byref(b), name.encode("ascii")))

    def test_shorts(self):
        func = CDLL(str(FIXTURE)).unpack_bitfields
        func.argtypes = (POINTER(BITS), c_char)
        b = BITS()
        if func(byref(b), b"M") == 999:
            self.skipTest("Compiler does not support signed short bitfields")
        for i in range(64):
            for name in "MNOPQRS":
                b = BITS()
                setattr(b, name, i)
                self.assertEqual(getattr(b, name), func(byref(b), name.encode("ascii")))

    def test_shorts_msvc_mode(self):
        dll = CDLL(str(FIXTURE))
        try:
            func_msvc = dll.unpack_bitfields_msvc
        except AttributeError:
            if sys.platform == "win32":
                raise
            self.skipTest("need MSVC or __attribute__((ms_struct))")
        func_msvc.argtypes = (POINTER(BITS_msvc), c_char)
        b = BITS_msvc()
        if func_msvc(byref(b), b"M") == 999:
            self.skipTest("Compiler does not support signed short bitfields")
        for i in range(64):
            for name in "MNOPQRS":
                b = BITS_msvc()
                setattr(b, name, i)
                self.assertEqual(getattr(b, name), func_msvc(byref(b), name.encode("ascii")))


class BitFieldTest(unittest.TestCase):
    def test_bitfield_by_reference(self):
        class Test6(Structure):
            _fields_ = [("A", c_int, 1), ("B", c_int, 2), ("C", c_int, 3), ("D", c_int, 2)]

        class Test7(Structure):
            _fields_ = [("A", c_uint, 1), ("B", c_uint, 2), ("C", c_uint, 3), ("D", c_uint, 2)]

        dll = CDLL(str(FIXTURE))
        t6 = Test6()
        t6.A, t6.B, t6.C, t6.D = 1, 3, 7, 3
        f1 = dll._testfunc_bitfield_by_reference1
        f1.restype = c_long
        f1.argtypes = (POINTER(Test6),)
        self.assertEqual(f1(byref(t6)), -4)
        self.assertEqual((t6.A, t6.B, t6.C, t6.D), (0, 0, 0, 0))

        t7 = Test7()
        t7.A, t7.B, t7.C, t7.D = 1, 3, 7, 3
        f2 = dll._testfunc_bitfield_by_reference2
        f2.restype = c_long
        f2.argtypes = (POINTER(Test7),)
        self.assertEqual(f2(byref(t7)), 14)
        self.assertEqual((t7.A, t7.B, t7.C, t7.D), (0, 0, 0, 0))

    def test_generic_checks(self):
        self.assertGreater(sizeof(BITS), 0)
        self.assertGreater(sizeof(BITS_msvc), 0)
        self.assertGreater(sizeof(BITS_gcc), 0)

    def test_longlong(self):
        class X(Structure):
            _fields_ = [("a", c_longlong, 1), ("b", c_longlong, 62), ("c", c_longlong, 1)]

        self.assertEqual(sizeof(X), sizeof(c_longlong))
        x = X()
        x.a, x.b, x.c = -1, 7, -1
        self.assertEqual((x.a, x.b, x.c), (-1, 7, -1))

    def test_ulonglong(self):
        class X(Structure):
            _fields_ = [("a", c_ulonglong, 1), ("b", c_ulonglong, 62), ("c", c_ulonglong, 1)]

        self.assertEqual(sizeof(X), sizeof(c_longlong))
        x = X()
        self.assertEqual((x.a, x.b, x.c), (0, 0, 0))
        x.a, x.b, x.c = 7, 7, 7
        self.assertEqual((x.a, x.b, x.c), (1, 7, 1))

    def test_signed(self):
        for c_typ in signed_int_types:
            if sizeof(c_typ) != alignment(c_typ):
                continue

            class X(Structure):
                _fields_ = [("dummy", c_typ), ("a", c_typ, 3), ("b", c_typ, 3), ("c", c_typ, 1)]

            self.assertEqual(sizeof(X), sizeof(c_typ) * 2)
            x = X()
            self.assertEqual((x.a, x.b, x.c), (0, 0, 0))
            x.a = -1
            self.assertEqual((x.a, x.b, x.c), (-1, 0, 0))
            x.a, x.b = 0, -1
            self.assertEqual((x.a, x.b, x.c), (0, -1, 0))

    def test_unsigned(self):
        for c_typ in unsigned_int_types:
            if sizeof(c_typ) != alignment(c_typ):
                continue

            class X(Structure):
                _fields_ = [("a", c_typ, 3), ("b", c_typ, 3), ("c", c_typ, 1)]

            self.assertEqual(sizeof(X), sizeof(c_typ))
            x = X()
            self.assertEqual((x.a, x.b, x.c), (0, 0, 0))
            x.a = -1
            self.assertEqual((x.a, x.b, x.c), (7, 0, 0))
            x.a, x.b = 0, -1
            self.assertEqual((x.a, x.b, x.c), (0, 7, 0))

    def test_nonint_types(self):
        with self.assertRaises(TypeError):
            class X1(Structure):
                _fields_ = [("a", c_char_p, 1)]
        with self.assertRaises(TypeError):
            class X2(Structure):
                _fields_ = [("a", c_void_p, 1)]
        with self.assertRaises(TypeError):
            class X3(Structure):
                _fields_ = [("a", POINTER(c_int), 1)]
        with self.assertRaises(TypeError):
            class X4(Structure):
                _fields_ = [("a", c_char, 1)]

        class Empty(Structure):
            _fields_ = []

        with self.assertRaises(ValueError):
            class X5(Structure):
                _fields_ = [("a", Empty, 1)]

        class Dummy(Structure):
            _fields_ = [("x", c_int)]

        with self.assertRaises(TypeError):
            class X6(Structure):
                _fields_ = [("a", Dummy, 1)]

    def test_c_wchar(self):
        with self.assertRaises(TypeError):
            class X(Structure):
                _fields_ = [("a", c_wchar, 1)]

    def test_single_bitfield_size(self):
        for c_typ in int_types:
            if sizeof(c_typ) != alignment(c_typ):
                continue
            with self.assertRaises(ValueError):
                class Bad1(Structure):
                    _fields_ = [("a", c_typ, -1)]
            with self.assertRaises(ValueError):
                class Bad2(Structure):
                    _fields_ = [("a", c_typ, 0)]

            class X1(Structure):
                _fields_ = [("a", c_typ, 1)]

            self.assertEqual(sizeof(X1), sizeof(c_typ))

            class X2(Structure):
                _fields_ = [("a", c_typ, sizeof(c_typ) * 8)]

            self.assertEqual(sizeof(X2), sizeof(c_typ))

            with self.assertRaises(ValueError):
                class Bad3(Structure):
                    _fields_ = [("a", c_typ, sizeof(c_typ) * 8 + 1)]

    def test_multi_bitfields_size(self):
        class X(Structure):
            _fields_ = [("a", c_short, 1), ("b", c_short, 14), ("c", c_short, 1)]

        self.assertEqual(sizeof(X), sizeof(c_short))

        class Y(Structure):
            _fields_ = [("a", c_short, 1), ("a1", c_short), ("b", c_short, 14), ("c", c_short, 1)]

        self.assertEqual(sizeof(Y), sizeof(c_short) * 3)
        self.assertEqual(Y.a.offset, 0)
        self.assertEqual(Y.a1.offset, sizeof(c_short))
        self.assertEqual(Y.b.offset, sizeof(c_short) * 2)
        self.assertEqual(Y.c.offset, sizeof(c_short) * 2)

        class Z(Structure):
            _fields_ = [("a", c_short, 3), ("b", c_short, 14), ("c", c_short, 14)]

        self.assertEqual(sizeof(Z), sizeof(c_short) * 3)
        self.assertEqual(Z.a.offset, 0)
        self.assertEqual(Z.b.offset, sizeof(c_short))
        self.assertEqual(Z.c.offset, sizeof(c_short) * 2)

    def test_mixed_1(self):
        class X(Structure):
            _fields_ = [("a", c_byte, 4), ("b", c_int, 4)]

        self.assertEqual(sizeof(X), sizeof(c_int) * 2 if os.name == "nt" else sizeof(c_int))

    def test_mixed_2(self):
        class X(Structure):
            _fields_ = [("a", c_byte, 4), ("b", c_int, 32)]

        self.assertEqual(sizeof(X), alignment(c_int) + sizeof(c_int))

    def test_mixed_3(self):
        class X(Structure):
            _fields_ = [("a", c_byte, 4), ("b", c_ubyte, 4)]

        self.assertEqual(sizeof(X), sizeof(c_byte))

    def test_mixed_4(self):
        class X(Structure):
            _fields_ = [
                ("a", c_short, 4),
                ("b", c_short, 4),
                ("c", c_int, 24),
                ("d", c_short, 4),
                ("e", c_short, 4),
                ("f", c_int, 24),
            ]

        self.assertEqual(sizeof(X), sizeof(c_int) * 4 if os.name == "nt" else sizeof(c_int) * 2)

    def test_mixed_5(self):
        class X(Structure):
            _fields_ = [("A", c_uint, 1), ("B", c_ushort, 16)]

        a = X()
        a.A = 0
        a.B = 1
        self.assertEqual(1, a.B)

    def test_mixed_6(self):
        class X(Structure):
            _fields_ = [("A", c_ulonglong, 1), ("B", c_uint, 32)]

        a = X()
        a.A = 0
        a.B = 1
        self.assertEqual(1, a.B)

    @unittest.skipIf(sizeof(c_uint64) != alignment(c_uint64), "assumes size=alignment")
    def test_mixed_7(self):
        class X(Structure):
            _fields_ = [("A", c_uint32), ("B", c_uint32, 20), ("C", c_uint64, 24)]

        self.assertEqual(16, sizeof(X))

    def test_mixed_8(self):
        class Foo(Structure):
            _fields_ = [("A", c_uint32), ("B", c_uint32, 32), ("C", c_ulonglong, 1)]

        class Bar(Structure):
            _fields_ = [("A", c_uint32), ("B", c_uint32), ("C", c_ulonglong, 1)]

        self.assertEqual(sizeof(Foo), sizeof(Bar))

    def test_mixed_9(self):
        class X(Structure):
            _fields_ = [("A", c_uint8), ("B", c_uint32, 1)]

        self.assertEqual(8 if sys.platform == "win32" else 4, sizeof(X))

    @unittest.skipIf(sizeof(c_uint64) != alignment(c_uint64), "assumes size=alignment")
    def test_mixed_10(self):
        class X(Structure):
            _fields_ = [("A", c_uint32, 1), ("B", c_uint64, 1)]

        self.assertEqual(8, alignment(X))
        self.assertEqual(16 if sys.platform == "win32" else 8, sizeof(X))

    def test_gh_95496(self):
        for field_width in range(1, 33):
            class TestStruct(Structure):
                _fields_ = [("Field1", c_uint32, field_width), ("Field2", c_uint8, 8)]

            cmd = TestStruct()
            cmd.Field2 = 1
            self.assertEqual(1, cmd.Field2)

    def test_gh_84039(self):
        class Bad(Structure):
            _pack_ = 1
            _layout_ = "ms"
            _fields_ = [
                ("a0", c_uint8, 1),
                ("a1", c_uint8, 1),
                ("a2", c_uint8, 1),
                ("a3", c_uint8, 1),
                ("a4", c_uint8, 1),
                ("a5", c_uint8, 1),
                ("a6", c_uint8, 1),
                ("a7", c_uint8, 1),
                ("b0", c_uint16, 4),
                ("b1", c_uint16, 12),
            ]

        class GoodA(Structure):
            _pack_ = 1
            _layout_ = "ms"
            _fields_ = [
                ("a0", c_uint8, 1),
                ("a1", c_uint8, 1),
                ("a2", c_uint8, 1),
                ("a3", c_uint8, 1),
                ("a4", c_uint8, 1),
                ("a5", c_uint8, 1),
                ("a6", c_uint8, 1),
                ("a7", c_uint8, 1),
            ]

        class Good(Structure):
            _pack_ = 1
            _layout_ = "ms"
            _fields_ = [("a", GoodA), ("b0", c_uint16, 4), ("b1", c_uint16, 12)]

        self.assertEqual(3, sizeof(Bad))
        self.assertEqual(3, sizeof(Good))

    def test_gh_73939(self):
        class MyStructure(Structure):
            _pack_ = 1
            _layout_ = "ms"
            _fields_ = [
                ("P", c_uint16),
                ("L", c_uint16, 9),
                ("Pro", c_uint16, 1),
                ("G", c_uint16, 1),
                ("IB", c_uint16, 1),
                ("IR", c_uint16, 1),
                ("R", c_uint16, 3),
                ("T", c_uint32, 10),
                ("C", c_uint32, 20),
                ("R2", c_uint32, 2),
            ]

        self.assertEqual(8, sizeof(MyStructure))

    def test_gh_86098(self):
        class X(Structure):
            _fields_ = [("a", c_uint8, 8), ("b", c_uint8, 8), ("c", c_uint32, 16)]

        self.assertEqual(8 if sys.platform == "win32" else 4, sizeof(X))

    def test_anon_bitfields(self):
        class X(Structure):
            _fields_ = [("a", c_byte, 4), ("b", c_ubyte, 4)]

        class Y(Structure):
            _anonymous_ = ["_"]
            _fields_ = [("_", X)]

        self.assertEqual(sizeof(X), 1)
        self.assertEqual(sizeof(Y), 1)

    def test_uint32(self):
        class X(Structure):
            _fields_ = [("a", c_uint32, 32)]

        x = X()
        x.a = 10
        self.assertEqual(x.a, 10)
        x.a = 0xFDCBA987
        self.assertEqual(x.a, 0xFDCBA987)

    def test_uint64(self):
        class X(Structure):
            _fields_ = [("a", c_uint64, 64)]

        x = X()
        x.a = 10
        self.assertEqual(x.a, 10)
        x.a = 0xFEDCBA9876543211
        self.assertEqual(x.a, 0xFEDCBA9876543211)

    def test_uint32_swap_little_endian(self):
        class Little(LittleEndianStructure):
            _fields_ = [("a", c_uint32, 24), ("b", c_uint32, 4), ("c", c_uint32, 4)]

        b = bytearray(4)
        x = Little.from_buffer(b)
        x.a = 0xABCDEF
        x.b = 1
        x.c = 2
        self.assertEqual(b, b"\xef\xcd\xab\x21")

    def test_uint32_swap_big_endian(self):
        class Big(BigEndianStructure):
            _fields_ = [("a", c_uint32, 24), ("b", c_uint32, 4), ("c", c_uint32, 4)]

        b = bytearray(4)
        x = Big.from_buffer(b)
        x.a = 0xABCDEF
        x.b = 1
        x.c = 2
        self.assertEqual(b, b"\xab\xcd\xef\x12")

    def test_union_bitfield(self):
        class BitfieldUnion(Union):
            _fields_ = [("a", c_uint32, 1), ("b", c_uint32, 2), ("c", c_uint32, 3)]

        self.assertEqual(sizeof(BitfieldUnion), 4)
        b = bytearray(4)
        x = BitfieldUnion.from_buffer(b)
        x.a = 1
        self.assertEqual(int.from_bytes(b).bit_count(), 1)
        x.b = 3
        self.assertEqual(int.from_bytes(b).bit_count(), 2)
        x.c = 7
        self.assertEqual(int.from_bytes(b).bit_count(), 3)


if __name__ == "__main__":
    unittest.main()
