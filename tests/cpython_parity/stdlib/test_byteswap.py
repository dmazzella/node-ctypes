import math
import struct
import sys
import unittest
from ctypes import (
    BigEndianStructure,
    BigEndianUnion,
    LittleEndianStructure,
    LittleEndianUnion,
    POINTER,
    Structure,
    Union,
    c_byte,
    c_char,
    c_double,
    c_float,
    c_int,
    c_long,
    c_longlong,
    c_short,
    c_ubyte,
    c_uint,
    c_uint32,
    c_ulong,
    c_ulonglong,
    c_ushort,
    c_void_p,
    c_wchar,
    cast,
    sizeof,
)


def hexbytes(s):
    return bytes(s).hex().upper()


class Test(unittest.TestCase):
    def test_endian_short(self):
        if sys.byteorder == "little":
            self.assertIs(c_short.__ctype_le__, c_short)
            self.assertIs(c_short.__ctype_be__.__ctype_le__, c_short)
        else:
            self.assertIs(c_short.__ctype_be__, c_short)
            self.assertIs(c_short.__ctype_le__.__ctype_be__, c_short)

        s = c_short.__ctype_be__(0x1234)
        self.assertEqual(hexbytes(s), "1234")
        self.assertEqual(s.value, 0x1234)

        s = c_short.__ctype_le__(0x1234)
        self.assertEqual(hexbytes(s), "3412")
        self.assertEqual(s.value, 0x1234)

        u = c_ushort.__ctype_be__(0xABCD)
        self.assertEqual(hexbytes(u), "ABCD")
        self.assertEqual(u.value, 0xABCD)

        u = c_ushort.__ctype_le__(0xABCD)
        self.assertEqual(hexbytes(u), "CDAB")
        self.assertEqual(u.value, 0xABCD)

    def test_endian_int(self):
        if sys.byteorder == "little":
            self.assertIs(c_int.__ctype_le__, c_int)
            self.assertIs(c_int.__ctype_be__.__ctype_le__, c_int)
        else:
            self.assertIs(c_int.__ctype_be__, c_int)
            self.assertIs(c_int.__ctype_le__.__ctype_be__, c_int)

        s = c_int.__ctype_be__(0x12345678)
        self.assertEqual(hexbytes(s), "12345678")
        self.assertEqual(s.value, 0x12345678)

        s = c_int.__ctype_le__(0x12345678)
        self.assertEqual(hexbytes(s), "78563412")
        self.assertEqual(s.value, 0x12345678)

        u = c_uint.__ctype_be__(0x12345678)
        self.assertEqual(hexbytes(u), "12345678")
        self.assertEqual(u.value, 0x12345678)

        u = c_uint.__ctype_le__(0x12345678)
        self.assertEqual(hexbytes(u), "78563412")
        self.assertEqual(u.value, 0x12345678)

    def test_endian_longlong(self):
        if sys.byteorder == "little":
            self.assertIs(c_longlong.__ctype_le__, c_longlong)
            self.assertIs(c_longlong.__ctype_be__.__ctype_le__, c_longlong)
        else:
            self.assertIs(c_longlong.__ctype_be__, c_longlong)
            self.assertIs(c_longlong.__ctype_le__.__ctype_be__, c_longlong)

        s = c_longlong.__ctype_be__(0x1234567890ABCDEF)
        self.assertEqual(hexbytes(s), "1234567890ABCDEF")
        self.assertEqual(s.value, 0x1234567890ABCDEF)

        s = c_longlong.__ctype_le__(0x1234567890ABCDEF)
        self.assertEqual(hexbytes(s), "EFCDAB9078563412")
        self.assertEqual(s.value, 0x1234567890ABCDEF)

        u = c_ulonglong.__ctype_be__(0x1234567890ABCDEF)
        self.assertEqual(hexbytes(u), "1234567890ABCDEF")
        self.assertEqual(u.value, 0x1234567890ABCDEF)

        u = c_ulonglong.__ctype_le__(0x1234567890ABCDEF)
        self.assertEqual(hexbytes(u), "EFCDAB9078563412")
        self.assertEqual(u.value, 0x1234567890ABCDEF)

    def test_endian_float(self):
        if sys.byteorder == "little":
            self.assertIs(c_float.__ctype_le__, c_float)
            self.assertIs(c_float.__ctype_be__.__ctype_le__, c_float)
        else:
            self.assertIs(c_float.__ctype_be__, c_float)
            self.assertIs(c_float.__ctype_le__.__ctype_be__, c_float)

        s = c_float(math.pi)
        self.assertEqual(hexbytes(s), struct.pack("f", math.pi).hex().upper())
        self.assertAlmostEqual(s.value, math.pi, places=6)
        s = c_float.__ctype_le__(math.pi)
        self.assertAlmostEqual(s.value, math.pi, places=6)
        self.assertEqual(hexbytes(s), struct.pack("<f", math.pi).hex().upper())
        s = c_float.__ctype_be__(math.pi)
        self.assertAlmostEqual(s.value, math.pi, places=6)
        self.assertEqual(hexbytes(s), struct.pack(">f", math.pi).hex().upper())

    def test_endian_double(self):
        if sys.byteorder == "little":
            self.assertIs(c_double.__ctype_le__, c_double)
            self.assertIs(c_double.__ctype_be__.__ctype_le__, c_double)
        else:
            self.assertIs(c_double.__ctype_be__, c_double)
            self.assertIs(c_double.__ctype_le__.__ctype_be__, c_double)

        s = c_double(math.pi)
        self.assertEqual(s.value, math.pi)
        self.assertEqual(hexbytes(s), struct.pack("d", math.pi).hex().upper())
        s = c_double.__ctype_le__(math.pi)
        self.assertEqual(s.value, math.pi)
        self.assertEqual(hexbytes(s), struct.pack("<d", math.pi).hex().upper())
        s = c_double.__ctype_be__(math.pi)
        self.assertEqual(s.value, math.pi)
        self.assertEqual(hexbytes(s), struct.pack(">d", math.pi).hex().upper())

    def test_endian_other(self):
        self.assertIs(c_byte.__ctype_le__, c_byte)
        self.assertIs(c_byte.__ctype_be__, c_byte)
        self.assertIs(c_ubyte.__ctype_le__, c_ubyte)
        self.assertIs(c_ubyte.__ctype_be__, c_ubyte)
        self.assertIs(c_char.__ctype_le__, c_char)
        self.assertIs(c_char.__ctype_be__, c_char)

    def test_struct_fields_unsupported_byte_order(self):
        fields = [
            ("a", c_ubyte),
            ("b", c_byte),
            ("c", c_short),
            ("d", c_ushort),
            ("e", c_int),
            ("f", c_uint),
            ("g", c_long),
            ("h", c_ulong),
            ("i", c_longlong),
            ("k", c_ulonglong),
            ("l", c_float),
            ("m", c_double),
            ("n", c_char),
            ("b1", c_byte, 3),
            ("b2", c_byte, 3),
            ("b3", c_byte, 2),
            ("arr", c_int * 3 * 3 * 3),
        ]
        swapped_base = BigEndianStructure if sys.byteorder == "little" else LittleEndianStructure
        for typ in (c_wchar, c_void_p, POINTER(c_int)):
            with self.assertRaises(TypeError):
                class T(swapped_base):
                    _fields_ = fields + [("x", typ)]

    def test_struct_struct(self):
        for nested, data in (
            (BigEndianStructure, b"\0\0\0\1\0\0\0\2"),
            (LittleEndianStructure, b"\1\0\0\0\2\0\0\0"),
        ):
            for parent in (BigEndianStructure, LittleEndianStructure, Structure):
                class NestedStructure(nested):
                    _fields_ = [("x", c_uint32), ("y", c_uint32)]

                class TestStructure(parent):
                    _fields_ = [("point", NestedStructure)]

                self.assertEqual(len(data), sizeof(TestStructure))
                s = TestStructure.from_buffer_copy(data)
                self.assertEqual(s.point.x, 1)
                self.assertEqual(s.point.y, 2)

    def test_struct_field_alignment(self):
        base = BigEndianStructure if sys.byteorder == "little" else LittleEndianStructure
        fmt = ">bxhid" if sys.byteorder == "little" else "<bxhid"

        class S(base):
            _fields_ = [("b", c_byte), ("h", c_short), ("i", c_int), ("d", c_double)]

        s1 = S(0x12, 0x1234, 0x12345678, 3.14)
        s2 = struct.pack(fmt, 0x12, 0x1234, 0x12345678, 3.14)
        self.assertEqual(hexbytes(s1), s2.hex().upper())

    def test_unaligned_nonnative_struct_fields(self):
        base = BigEndianStructure if sys.byteorder == "little" else LittleEndianStructure
        fmt = ">b h xi xd" if sys.byteorder == "little" else "<b h xi xd"

        class S(base):
            _pack_ = 1
            _layout_ = "ms"
            _fields_ = [("b", c_byte), ("h", c_short), ("_1", c_byte), ("i", c_int), ("_2", c_byte), ("d", c_double)]

        s1 = S()
        s1.b = 0x12
        s1.h = 0x1234
        s1.i = 0x12345678
        s1.d = 3.14
        s2 = struct.pack(fmt, 0x12, 0x1234, 0x12345678, 3.14)
        self.assertEqual(hexbytes(s1), s2.hex().upper())

    def test_unaligned_native_struct_fields(self):
        fmt = "<b h xi xd" if sys.byteorder == "little" else ">b h xi xd"

        class S(Structure):
            _pack_ = 1
            _layout_ = "ms"
            _fields_ = [("b", c_byte), ("h", c_short), ("_1", c_byte), ("i", c_int), ("_2", c_byte), ("d", c_double)]

        s1 = S()
        s1.b = 0x12
        s1.h = 0x1234
        s1.i = 0x12345678
        s1.d = 3.14
        s2 = struct.pack(fmt, 0x12, 0x1234, 0x12345678, 3.14)
        self.assertEqual(hexbytes(s1), s2.hex().upper())

    def test_union_fields_unsupported_byte_order(self):
        fields = [
            ("a", c_ubyte),
            ("b", c_byte),
            ("c", c_short),
            ("d", c_ushort),
            ("e", c_int),
            ("f", c_uint),
            ("g", c_long),
            ("h", c_ulong),
            ("i", c_longlong),
            ("k", c_ulonglong),
            ("l", c_float),
            ("m", c_double),
            ("n", c_char),
            ("b1", c_byte, 3),
            ("b2", c_byte, 3),
            ("b3", c_byte, 2),
            ("arr", c_int * 3 * 3 * 3),
        ]
        swapped_base = BigEndianUnion if sys.byteorder == "little" else LittleEndianUnion
        for typ in (c_wchar, c_void_p, POINTER(c_int)):
            with self.assertRaises(TypeError):
                class T(swapped_base):
                    _fields_ = fields + [("x", typ)]

    def test_union_struct(self):
        for nested, data in (
            (BigEndianStructure, b"\0\0\0\1\0\0\0\2"),
            (LittleEndianStructure, b"\1\0\0\0\2\0\0\0"),
        ):
            for parent in (BigEndianUnion, LittleEndianUnion, Union):
                class NestedStructure(nested):
                    _fields_ = [("x", c_uint32), ("y", c_uint32)]

                class TestUnion(parent):
                    _fields_ = [("point", NestedStructure)]

                self.assertEqual(len(data), sizeof(TestUnion))
                s = TestUnion.from_buffer_copy(data)
                self.assertEqual(s.point.x, 1)
                self.assertEqual(s.point.y, 2)

    def test_build_struct_union_opposite_system_byteorder(self):
        if sys.byteorder == "little":
            _Structure = BigEndianStructure
            _Union = BigEndianUnion
        else:
            _Structure = LittleEndianStructure
            _Union = LittleEndianUnion

        class S1(_Structure):
            _fields_ = [("a", c_byte), ("b", c_byte)]

        class U1(_Union):
            _fields_ = [("s1", S1), ("ab", c_short)]

        class S2(_Structure):
            _fields_ = [("u1", U1), ("c", c_byte)]

        self.assertEqual(sizeof(S2), 4)


if __name__ == "__main__":
    unittest.main()
