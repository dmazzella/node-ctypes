import contextlib
import struct
import sys
import unittest
from ctypes import (
    POINTER,
    Structure,
    Union,
    alignment,
    c_byte,
    c_char,
    c_double,
    c_float,
    c_int,
    c_int8,
    c_int16,
    c_int32,
    c_long,
    c_longlong,
    c_short,
    c_ubyte,
    c_uint,
    c_ulong,
    c_ulonglong,
    c_ushort,
    sizeof,
)

FORMATS = {
    "c": c_char,
    "b": c_byte,
    "B": c_ubyte,
    "h": c_short,
    "H": c_ushort,
    "i": c_int,
    "I": c_uint,
    "l": c_long,
    "L": c_ulong,
    "q": c_longlong,
    "Q": c_ulonglong,
    "f": c_float,
    "d": c_double,
}


def make_common(tc, cls, expected_size):
    def test_subclass():
        class X(cls):
            _fields_ = [("a", c_int)]

        class Y(X):
            _fields_ = [("b", c_int)]

        class Z(X):
            pass

        tc.assertEqual(sizeof(X), sizeof(c_int))
        tc.assertEqual(sizeof(Y), expected_size(sizeof(c_int) * 2, sizeof(c_int)))
        tc.assertEqual(sizeof(Z), sizeof(c_int))
        tc.assertEqual(X._fields_, [("a", c_int)])
        tc.assertEqual(Y._fields_, [("b", c_int)])

    def test_subclass_delayed():
        class X(cls):
            pass

        tc.assertEqual(sizeof(X), 0)
        X._fields_ = [("a", c_int)]

        class Y(X):
            pass

        tc.assertEqual(sizeof(Y), sizeof(X))
        Y._fields_ = [("b", c_int)]

        class Z(X):
            pass

        tc.assertEqual(sizeof(X), sizeof(c_int))
        tc.assertEqual(sizeof(Y), expected_size(sizeof(c_int) * 2, sizeof(c_int)))
        tc.assertEqual(sizeof(Z), sizeof(c_int))

    def test_alignment():
        class X(cls):
            _fields_ = [("x", c_char * 3)]

        tc.assertEqual(alignment(X), 1)
        tc.assertEqual(sizeof(X), 3)

        class Y(cls):
            _fields_ = [("x", c_char * 3), ("y", c_int)]

        tc.assertEqual(alignment(Y), alignment(c_int))
        tc.assertEqual(sizeof(Y), expected_size(struct.calcsize("3s i"), max(3, sizeof(c_int))))

        class SI(cls):
            _fields_ = [("a", X), ("b", Y)]

        tc.assertEqual(alignment(SI), max(alignment(Y), alignment(X)))
        tc.assertEqual(sizeof(SI), expected_size(struct.calcsize("3s0i 3si 0i"), max(3, sizeof(c_int))))

    def test_empty():
        class X(cls):
            _fields_ = []

        tc.assertEqual(alignment(X), 1)
        tc.assertEqual(sizeof(X), 0)

        class XX(cls):
            _fields_ = [("a", X), ("b", X)]

        tc.assertEqual(alignment(XX), 1)
        tc.assertEqual(sizeof(XX), 0)

    def test_fields():
        class X(cls):
            _fields_ = [("x", c_int), ("y", c_char)]

        tc.assertEqual(X.x.offset, 0)
        tc.assertEqual(X.x.size, sizeof(c_int))
        tc.assertEqual(X.y.offset, sizeof(c_int) if cls is Structure else 0)
        tc.assertEqual(X.y.size, sizeof(c_char))
        tc.assertRaises((TypeError, AttributeError), setattr, X.x, "offset", 92)
        tc.assertRaises((TypeError, AttributeError), setattr, X.x, "size", 92)

    def test_field_descriptor_attributes():
        class Inner(Structure):
            _fields_ = [("a", c_int16), ("b", c_int8, 1), ("c", c_int8, 2)]

        class X(cls):
            _fields_ = [("x", c_int32), ("y", c_int16, 1), ("_", Inner)]
            _anonymous_ = ["_"]

        field_names = "xy_abc"
        for name in field_names:
            tc.assertEqual(getattr(X, name).name, name)

        expected_types = dict(x=c_int32, y=c_int16, _=Inner, a=c_int16, b=c_int8, c=c_int8)
        for name, tp in expected_types.items():
            tc.assertEqual(getattr(X, name).type, tp)
            tc.assertEqual(getattr(X, name).byte_size, sizeof(tp))

        expected_offsets = dict(x=(0, 0), y=(0, 4), _=(0, 6), a=(0, 6), b=(2, 8), c=(2, 8))
        for name, (union_offset, struct_offset) in expected_offsets.items():
            tc.assertEqual(getattr(X, name).offset, getattr(X, name).byte_offset)
            tc.assertEqual(getattr(X, name).offset, struct_offset if cls is Structure else union_offset)

        little_endian = sys.byteorder == "little"
        expected_bf = dict(b=(1, 0 if little_endian else 7), c=(2, 1 if little_endian else 5), y=(1, 0 if little_endian else 15))
        for name in field_names:
            if name in expected_bf:
                bs, bo = expected_bf[name]
                tc.assertTrue(getattr(X, name).is_bitfield)
                tc.assertEqual(getattr(X, name).bit_size, bs)
                tc.assertEqual(getattr(X, name).bit_offset, bo)
                tc.assertEqual(getattr(X, name).size, (bs << 16) | bo)
            else:
                tc.assertFalse(getattr(X, name).is_bitfield)
                ts = sizeof(expected_types[name])
                tc.assertEqual(getattr(X, name).bit_size, ts * 8)
                tc.assertEqual(getattr(X, name).bit_offset, 0)
                tc.assertEqual(getattr(X, name).size, ts)

        for name in field_names:
            tc.assertEqual(getattr(X, name).is_anonymous, name == "_")

    def test_invalid_field_types():
        class POINT(cls):
            pass

        tc.assertRaises(TypeError, setattr, POINT, "_fields_", [("x", 1), ("y", 2)])

    def test_invalid_name():
        for bad in (b"x", 3, None):
            with tc.assertRaises(TypeError):
                class S(cls):
                    _fields_ = [(bad, c_int)]

    def test_intarray_fields():
        class SomeInts(cls):
            _fields_ = [("a", c_int * 4)]

        tc.assertEqual(SomeInts((1, 2)).a[:], [1, 2, 0, 0])
        tc.assertEqual(SomeInts((1, 2)).a[:2], [1, 2])
        tc.assertEqual(SomeInts((1, 2, 3, 4)).a[:], [1, 2, 3, 4])
        tc.assertRaises(RuntimeError, SomeInts, (1, 2, 3, 4, 5))

    def test_huge_field_name():
        for length in (1, 10, 100, 1000, 10000):
            class S(cls):
                _fields_ = [("x" * length, c_int)]

            tc.assertEqual(sizeof(S), sizeof(c_int))

    def test_abstract_class():
        class X(cls):
            _abstract_ = "something"

        with tc.assertRaisesRegex(TypeError, r"^abstract class$"):
            X()

    def test_methods():
        tc.assertTrue(hasattr(cls, "in_dll"))
        tc.assertTrue(hasattr(cls, "from_address"))
        tc.assertTrue(hasattr(cls, "from_buffer"))

    def test_pack_layout_switch():
        ctx = contextlib.nullcontext() if sys.platform == "win32" else tc.assertWarns(DeprecationWarning)
        with ctx:
            class X(cls):
                _pack_ = 1
                _fields_ = [("a", c_int8, 1), ("b", c_int16, 2)]

        tc.assertEqual(sizeof(X), expected_size(3, 2))

    return locals()


class StructureTestCase(unittest.TestCase):
    def test_subclass(self):
        make_common(self, Structure, lambda s, u: s)["test_subclass"]()

    def test_subclass_delayed(self):
        make_common(self, Structure, lambda s, u: s)["test_subclass_delayed"]()

    def test_alignment(self):
        make_common(self, Structure, lambda s, u: s)["test_alignment"]()

    def test_empty(self):
        make_common(self, Structure, lambda s, u: s)["test_empty"]()

    def test_fields(self):
        make_common(self, Structure, lambda s, u: s)["test_fields"]()

    def test_field_descriptor_attributes(self):
        make_common(self, Structure, lambda s, u: s)["test_field_descriptor_attributes"]()

    def test_invalid_field_types(self):
        make_common(self, Structure, lambda s, u: s)["test_invalid_field_types"]()

    def test_invalid_name(self):
        make_common(self, Structure, lambda s, u: s)["test_invalid_name"]()

    def test_intarray_fields(self):
        make_common(self, Structure, lambda s, u: s)["test_intarray_fields"]()

    def test_huge_field_name(self):
        make_common(self, Structure, lambda s, u: s)["test_huge_field_name"]()

    def test_abstract_class(self):
        make_common(self, Structure, lambda s, u: s)["test_abstract_class"]()

    def test_methods(self):
        make_common(self, Structure, lambda s, u: s)["test_methods"]()

    def test_pack_layout_switch(self):
        make_common(self, Structure, lambda s, u: s)["test_pack_layout_switch"]()

    def test_simple_structs(self):
        for code, tp in FORMATS.items():
            class X(Structure):
                _fields_ = [("x", c_char), ("y", tp)]

            self.assertEqual(sizeof(X), struct.calcsize("c%c0%c" % (code, code)))


class UnionTestCase(unittest.TestCase):
    def test_subclass(self):
        make_common(self, Union, lambda s, u: u)["test_subclass"]()

    def test_subclass_delayed(self):
        make_common(self, Union, lambda s, u: u)["test_subclass_delayed"]()

    def test_alignment(self):
        make_common(self, Union, lambda s, u: u)["test_alignment"]()

    def test_empty(self):
        make_common(self, Union, lambda s, u: u)["test_empty"]()

    def test_fields(self):
        make_common(self, Union, lambda s, u: u)["test_fields"]()

    def test_field_descriptor_attributes(self):
        make_common(self, Union, lambda s, u: u)["test_field_descriptor_attributes"]()

    def test_invalid_field_types(self):
        make_common(self, Union, lambda s, u: u)["test_invalid_field_types"]()

    def test_invalid_name(self):
        make_common(self, Union, lambda s, u: u)["test_invalid_name"]()

    def test_intarray_fields(self):
        make_common(self, Union, lambda s, u: u)["test_intarray_fields"]()

    def test_huge_field_name(self):
        make_common(self, Union, lambda s, u: u)["test_huge_field_name"]()

    def test_abstract_class(self):
        make_common(self, Union, lambda s, u: u)["test_abstract_class"]()

    def test_methods(self):
        make_common(self, Union, lambda s, u: u)["test_methods"]()

    def test_pack_layout_switch(self):
        make_common(self, Union, lambda s, u: u)["test_pack_layout_switch"]()

    def test_simple_unions(self):
        for code, tp in FORMATS.items():
            class X(Union):
                _fields_ = [("x", c_char), ("y", tp)]

            self.assertEqual(sizeof(X), struct.calcsize("%c" % code))

    def test_union_overlay(self):
        class U(Union):
            _fields_ = [("a", c_int), ("b", c_int)]

        u = U(42)
        self.assertEqual((u.a, u.b), (42, 42))
        u.b = -7
        self.assertEqual((u.a, u.b), (-7, -7))


class PointerMemberTestCase_Struct(unittest.TestCase):
    def test_pointer_member(self):
        class S(Structure):
            _fields_ = [("array", POINTER(c_int))]

        s = S()
        s.array = (c_int * 3)(1, 2, 3)
        self.assertEqual([s.array[i] for i in range(3)], [1, 2, 3])
        s.array[0] = 42
        self.assertEqual([s.array[i] for i in range(3)], [42, 2, 3])

    def test_none_to_pointer_fields(self):
        class S(Structure):
            _fields_ = [("x", c_int), ("p", POINTER(c_int))]

        s = S()
        s.x = 12345678
        s.p = None
        self.assertEqual(s.x, 12345678)


class PointerMemberTestCase_Union(unittest.TestCase):
    def test_pointer_member(self):
        class S(Union):
            _fields_ = [("array", POINTER(c_int))]

        s = S()
        s.array = (c_int * 3)(1, 2, 3)
        self.assertEqual([s.array[i] for i in range(3)], [1, 2, 3])
        s.array[0] = 42
        self.assertEqual([s.array[i] for i in range(3)], [42, 2, 3])

    def test_none_to_pointer_fields(self):
        class S(Union):
            _fields_ = [("x", c_int), ("p", POINTER(c_int))]

        s = S()
        s.x = 12345678
        s.p = None
        self.assertFalse(s.p)


class TestRecursiveStructure(unittest.TestCase):
    def test_contains_itself(self):
        class Recursive(Structure):
            pass

        with self.assertRaisesRegex(AttributeError, "Structure or union cannot contain itself"):
            Recursive._fields_ = [("next", Recursive)]

    def test_vice_versa(self):
        class First(Structure):
            pass

        class Second(Structure):
            pass

        First._fields_ = [("second", Second)]
        sizeof(First)
        with self.assertRaisesRegex(AttributeError, "_fields_ is final"):
            Second._fields_ = [("first", First)]


class TestRecursiveUnion(unittest.TestCase):
    def test_contains_itself(self):
        class Recursive(Union):
            pass

        with self.assertRaisesRegex(AttributeError, "Structure or union cannot contain itself"):
            Recursive._fields_ = [("next", Recursive)]

    def test_vice_versa(self):
        class First(Union):
            pass

        class Second(Union):
            pass

        First._fields_ = [("second", Second)]
        sizeof(First)
        with self.assertRaisesRegex(AttributeError, "_fields_ is final"):
            Second._fields_ = [("first", First)]


if __name__ == "__main__":
    unittest.main()
