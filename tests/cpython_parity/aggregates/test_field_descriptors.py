"""CField descriptor attributes of structure and union classes."""

import ctypes as c
import sys
import unittest


class TestFieldDescriptors(unittest.TestCase):
    def test_structure_descriptor_before_layout(self):
        class O(c.Structure):
            _fields_ = [("x", c.c_int32), ("z", c.c_double), ("b", c.c_uint32, 3), ("w", c.c_uint32, 5)]
        self.assertEqual(O.z.offset, 8)
        self.assertEqual(str(O.z), "<ctypes.CField 'z' type=c_double, ofs=8, size=8>")
        self.assertEqual((O.z.size, O.z.bit_size, O.z.bit_offset, O.z.is_bitfield, O.z.byte_size, O.z.byte_offset, O.z.name), (8, 64, 0, False, 8, 8, "z"))
        self.assertIs(O.z.type, c.c_double)
        self.assertEqual((O.w.offset, O.w.size, O.w.bit_size, O.w.bit_offset, O.w.byte_size, O.w.is_bitfield), (16, 327683, 5, 3, 4, True))

    def test_union_descriptor_before_layout(self):
        class U(c.Union):
            _fields_ = [("a", c.c_int32), ("d", c.c_double)]
        self.assertEqual((U.d.offset, U.d.size), (0, 8))

    def test_anonymous_and_bitfield_descriptors(self):
        class In(c.Structure):
            _fields_ = [("a", c.c_int32)]

        class Outer(c.Structure):
            _fields_ = [
                ("inner", In),
                ("b", c.c_int32),
                ("flag", c.c_uint32, 3),
                ("flag2", c.c_uint32, 5),
            ]
            _anonymous_ = ["inner"]

        self.assertEqual(c.sizeof(Outer), 12)
        self.assertIs(Outer.inner.is_anonymous, True)
        self.assertIs(Outer.a.is_anonymous, False)
        self.assertEqual(Outer.a.offset, 0)
        self.assertEqual(Outer.b.offset, 4)
        self.assertEqual(Outer.b.byte_offset, 4)
        self.assertEqual(Outer.b.size, 4)
        self.assertEqual(Outer.b.bit_size, 32)
        self.assertIs(Outer.b.is_bitfield, False)
        self.assertIs(Outer.flag.is_bitfield, True)
        self.assertEqual(Outer.flag.byte_size, 4)
        self.assertEqual(Outer.flag.bit_size, 3)
        self.assertEqual(Outer.flag.bit_offset, 0)
        self.assertEqual(Outer.flag.size, 3 << 16)
        self.assertEqual(Outer.flag2.bit_offset, 3)
        self.assertEqual(Outer.flag2.size, (5 << 16) + 3)
        self.assertRegex(repr(Outer.b), r"^<ctypes\.CField 'b' ")

    def test_byte_swapped_layout_descriptor_types(self):
        class P(c.Structure):
            _fields_ = [("x", c.c_int32)]

        class B(c.BigEndianStructure):
            _fields_ = [("a", c.c_int32), ("d", c.c_double), ("bf", c.c_uint32, 3), ("u8", c.c_uint8), ("p", P)]

        class L(c.LittleEndianStructure):
            _fields_ = [("a", c.c_int32)]

        class BU(c.BigEndianUnion):
            _fields_ = [("d", c.c_double)]

        class In(c.BigEndianStructure):
            _fields_ = [("q", c.c_int16)]

        class A(c.Structure):
            _anonymous_ = ["i"]
            _fields_ = [("i", In), ("n", c.c_int16)]

        self.assertIs(B.a.type, c.c_int32.__ctype_be__)
        self.assertIs(B.d.type, c.c_double.__ctype_be__)
        self.assertIs(B.bf.type, c.c_uint32.__ctype_be__)
        self.assertIs(B.u8.type, c.c_uint8)
        self.assertIs(B.p.type, P)
        self.assertIs(L.a.type, c.c_int32.__ctype_le__)
        self.assertIs(BU.d.type, c.c_double.__ctype_be__)
        self.assertIs(A.q.type, c.c_int16.__ctype_be__)
        self.assertIs(A.n.type, c.c_int16)
        self.assertEqual(str(B.d), f"<ctypes.CField 'd' type={c.c_double.__ctype_be__.__name__}, ofs=8, size=8>")

    def test_function_pointer_field_type(self):
        F = c.CFUNCTYPE(c.c_int, c.c_int)

        class S(c.Structure):
            _fields_ = [("f", F), ("fa", F * 2)]

        self.assertIs(S.f.type, F)
        self.assertEqual(str(S.f), f"<ctypes.CField 'f' type=CFunctionType, ofs=0, size={c.sizeof(c.c_void_p)}>")
        self.assertEqual(S.fa.type.__name__, "CFunctionType_Array_2")
        self.assertIs(S.fa.type._type_, F)

    def test_field_entry_diagnostics(self):
        cases = [
            (None, TypeError, r"^'NoneType' object is not iterable$"),
            (5, TypeError, r"^'int' object is not iterable$"),
            ([5], TypeError, r"^'int' object is not iterable$"),
            (["ab"], TypeError, r"^this type has no size$"),
            ([("x", 5)], TypeError, r"^this type has no size$"),
            ([(5, c.c_int)], TypeError, r"^CField\(\) argument 'name' must be str, not int$"),
            ([("x", c.c_int, 1.5)], TypeError, r"^an integer is required$"),
            ([("x", c.c_int, "3")], TypeError, r"^'<=' not supported between instances of 'str' and 'int'$"),
            ([("x", c.c_int, 0)], ValueError, r"^number of bits invalid for bit field 'x'$"),
            ([("x", c.c_float, 3)], TypeError, r"^bit fields not allowed for type c_float$"),
        ]
        for fields, error, message in cases:
            with self.subTest(fields=fields), self.assertRaisesRegex(error, message):
                c.sizeof(type("X", (c.Structure,), {"_fields_": fields}))

    def test_definition_check_order(self):
        cases = [
            ({"_layout_": "5", "_align_": -1, "_pack_": -1, "_fields_": [("x",)]}, ValueError, r"^unknown _layout_: '5'$"),
            ({"_align_": -1, "_pack_": -1, "_fields_": [("x",)]}, ValueError, r"^_align_ must be a non-negative integer$"),
            ({"_pack_": 2**40, "_fields_": [("x",)]}, ValueError, r"^_pack_ too big$"),
            ({"_anonymous_": ["x"], "_fields_": [("x", c.c_int), ("y", 5)]}, TypeError, r"^this type has no size$"),
            ({"_anonymous_": ["x"], "_fields_": [("x", c.c_int)]}, AttributeError, r"has no attribute '_fields_'$"),
            ({"_fields_": [("x", c.c_int())]}, TypeError, r"^type of field 'x' must be a C type$"),
            ({"_layout_": "gcc-sysv", "_pack_": 2, "_fields_": [("x", c.c_int, 99)]}, ValueError, r"^_pack_ is not compatible with gcc-sysv layout$"),
            ({"_align_": "4", "_fields_": [("x", c.c_int)]}, TypeError, r"^'<' not supported between instances of 'str' and 'int'$"),
        ]
        for attributes, error, message in cases:
            with self.subTest(attributes=attributes), self.assertRaisesRegex(error, message):
                c.sizeof(type("X", (c.Structure,), attributes))
        swapped = [
            ({"_layout_": "5", "_fields_": None}, TypeError, r"^'NoneType' object is not iterable$"),
            ({"_layout_": "5", "_fields_": [("x",)]}, IndexError, r"^tuple index out of range$"),
            ({"_layout_": "5", "_fields_": [("x", c.c_int), ("p", c.c_void_p)]}, TypeError, r"^This type does not support other endian: <class 'ctypes\.c_void_p'>$"),
            ({"_anonymous_": ["x"], "_fields_": [("x", c.c_double * 1)]}, AttributeError, r"^type object 'c_double_be_Array_1' has no attribute '_fields_'$"),
        ]
        for attributes, error, message in swapped if sys.byteorder == "little" else []:
            with self.subTest(attributes=attributes), self.assertRaisesRegex(error, message):
                c.sizeof(type("B", (c.BigEndianStructure,), attributes))

    def test_bit_widths_are_integers(self):
        class P(c.Structure):
            _fields_ = [("x", c.c_int, 3), ("y", c.c_int, True)]

        self.assertEqual((P.x.bit_size, P.y.bit_size, P.y.bit_offset), (3, 1, 3))

    def test_byte_swapped_field_diagnostics(self):
        if sys.byteorder != "little":
            self.skipTest("little-endian host")
        cases = [
            ([("p", c.c_void_p), ("b", c.c_int, 99)], r"^This type does not support other endian: <class 'ctypes\.c_void_p'>$"),
            ([(5, c.c_int), ("p", c.POINTER(c.c_int))], r"^This type does not support other endian: <class 'ctypes\.LP_c_\w+'>$"),
            ([("w", c.c_wchar * 2)], r"^This type does not support other endian: <class 'ctypes\.c_wchar'>$"),
            ([("f", c.c_float, 3)], r"^bit fields not allowed for type c_float_be$"),
        ]
        for fields, message in cases:
            with self.subTest(fields=fields), self.assertRaisesRegex(TypeError, message):
                c.sizeof(type("B", (c.BigEndianStructure,), {"_fields_": fields}))

    def test_byte_swapped_field_types(self):
        if sys.byteorder != "little":
            self.skipTest("little-endian host")

        class B(c.BigEndianStructure):
            _fields_ = [("f", c.c_bool), ("a", c.c_int16 * 2)]

        self.assertIs(B.f.type, c.c_bool.__ctype_be__)
        self.assertIs(B.a.type._type_, c.c_int16.__ctype_be__)
        b = B()
        b.f = 5
        self.assertEqual(b.f, 5)
        self.assertEqual(c.string_at(c.addressof(b), 1), b"\x05")

    def test_byte_swapped_array_fields_take_swapped_arrays(self):
        if sys.byteorder != "little":
            self.skipTest("little-endian host")

        class B(c.BigEndianStructure):
            _fields_ = [("x", c.c_bool * 3), ("y", c.c_int * 2), ("z", (c.c_uint8 * 3) * 2)]

        b = B()
        b.x = (c.c_bool.__ctype_be__ * 3)(False, True)
        b.y = (c.c_int.__ctype_be__ * 2)(1, 2)
        b.z[1] = (c.c_uint8 * 3)(7, 8, 9)
        self.assertEqual([list(b.x), list(b.y), list(b.z[1])], [[0, 1, 0], [1, 2], [7, 8, 9]])
        with self.assertRaisesRegex(TypeError, r"^incompatible types, c_\w+_Array_2 instance instead of c_\w+_be_Array_2 instance$"):
            b.y = (c.c_int * 2)(1, 2)

    def test_bit_field_of_swapped_type_keeps_its_byte_order(self):
        if sys.byteorder != "little":
            self.skipTest("little-endian host")

        class S(c.Structure):
            _fields_ = [("z", c.c_int.__ctype_be__, 4)]

        s = S()
        s.z = 5
        self.assertEqual(s.z, 5)
        self.assertEqual(c.string_at(c.addressof(s), 4), b"\x00\x00\x00\x05")


if __name__ == "__main__":
    unittest.main()
