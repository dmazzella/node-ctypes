import struct
import sys
import unittest
from ctypes import BigEndianStructure, BigEndianUnion, LittleEndianStructure, Structure, addressof, c_float, c_int32, c_uint8, c_uint16, sizeof, string_at

BIG = sys.byteorder == "big"


class TestEndianArrays(unittest.TestCase):
    def test_primitive_arrays(self):
        for base in [BigEndianStructure, BigEndianUnion]:
            A = c_uint16 * 2

            class BE(base):
                _fields_ = [("values", A)]

            class LE(Structure):
                _fields_ = [("values", A)]

            value = BE()
            value.values = (0x1122, 0x3344)
            self.assertEqual(string_at(addressof(value), sizeof(value)).hex(), "11223344")
            self.assertEqual(list(value.values), [0x1122, 0x3344])
            value.values[1] = 0x5566
            self.assertEqual(string_at(addressof(value), sizeof(value)).hex(), "11225566")
            little = LE()
            little.values = (0x1122, 0x3344)
            self.assertEqual(string_at(addressof(little), sizeof(little)).hex(), "22114433")
            native = A(0x1122, 0x3344)
            self.assertEqual(string_at(addressof(native), sizeof(native)).hex(), "22114433")
            self.assertIs(c_uint16 * 2, A)

    def test_multidimensional_and_nested_struct_arrays(self):
        for base in [BigEndianStructure, BigEndianUnion]:
            class Item(Structure):
                _fields_ = [("value", c_uint16)]

            class BE(base):
                _fields_ = [("matrix", (c_uint16 * 2) * 2)]

            value = BE()
            value.matrix = ((0x1122, 0x3344), (0x5566, 0x7788))
            self.assertEqual(string_at(addressof(value), sizeof(value)).hex(), "1122334455667788")
            self.assertEqual([list(row) for row in value.matrix], [[0x1122, 0x3344], [0x5566, 0x7788]])
            value.matrix[1][0] = 0x99AA
            self.assertEqual(string_at(addressof(value), sizeof(value)).hex(), "1122334499aa7788")

            class Nested(base):
                _fields_ = [("items", Item * 2)]

            nested = Nested()
            nested.items[0].value = 0x1122
            nested.items[1].value = 0x3344
            self.assertEqual(string_at(addressof(nested), sizeof(nested)).hex(), "22114433")

    def test_float_arrays_on_existing_memory(self):
        for base in [BigEndianStructure, BigEndianUnion]:
            class Floats(base):
                _fields_ = [("values", c_float * 2)]

            source = bytearray(8)
            value = Floats.from_address(addressof(c_uint8.from_buffer(source)))
            value.values = (1.5, -2.25)
            self.assertEqual(source.hex(), "3fc00000c0100000")
            source[4:8] = struct.pack(">f", 3.5)
            self.assertEqual(list(value.values), [1.5, 3.5])

    def test_swapped_array_field_rejects_native_array(self):
        class B(BigEndianStructure):
            _fields_ = [("a", c_int32 * 3)]

        class N(Structure):
            _fields_ = [("a", c_int32 * 3)]

        b = B()
        n = N()
        b.a = (1, 2, 3)
        with self.assertRaises(TypeError):
            b.a = (c_int32 * 3)(4, 5, 6)
        with self.assertRaises(TypeError):
            n.a = b.a
        self.assertEqual(list(b.a), [1, 2, 3])
        self.assertEqual(string_at(addressof(b), sizeof(b)).hex(), "000000010000000200000003")
        b2 = B()
        b2.a = b.a
        self.assertEqual(list(b2.a), [1, 2, 3])

    def test_swapped_array_type_is_named_after_swapped_element(self):
        A3 = c_int32 * 3
        Swapped = LittleEndianStructure if BIG else BigEndianStructure
        suffix = "le" if BIG else "be"

        class B(Swapped):
            _fields_ = [("a", A3)]

        b = B()
        self.assertRegex(type(b.a).__name__, rf"^c_\w+_{suffix}_Array_3$")
        self.assertRegex(A3.__name__, r"^c_\w+_Array_3$")
        with self.assertRaisesRegex(TypeError, rf"^incompatible types, c_\w+_Array_3 instance instead of c_\w+_{suffix}_Array_3 instance$"):
            b.a = A3(1, 2, 3)
        b.a = (1, 2, 3)
        self.assertEqual(list(b.a), [1, 2, 3])

    def test_swapped_array_types_are_interned(self):
        for base, other in [(BigEndianStructure, "__ctype_be__"), (LittleEndianStructure, "__ctype_le__")]:
            class S(base):
                _fields_ = [("a", c_int32 * 2), ("b", c_uint8 * 2)]

            self.assertIs(S.a.type, getattr(c_int32, other) * 2)
            self.assertIs(S.b.type, c_uint8 * 2)
            self.assertIsInstance(S().a, getattr(c_int32, other) * 2)


if __name__ == "__main__":
    unittest.main()
