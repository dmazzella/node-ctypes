"""Promotion, inheritance and initialization of _anonymous_ fields."""

import ctypes as c
import unittest


class TestAnonymousFields(unittest.TestCase):
    def test_positional_and_tuple_initialization(self):
        class Inner(c.Structure):
            _fields_ = [("a", c.c_int32), ("b", c.c_int32)]

        class Wrong(c.Structure):
            _fields_ = [("x", c.c_int32), ("y", c.c_int32)]

        class Outer(c.Structure):
            _anonymous_ = ["u"]
            _fields_ = [("u", Inner), ("c", c.c_int32)]

        o1 = Outer(Inner(10, 20), 30)
        self.assertEqual([o1.a, o1.b, o1.c], [10, 20, 30])
        o2 = Outer((11, 22), 33)
        self.assertEqual([o2.a, o2.b, o2.c], [11, 22, 33])
        with self.assertRaisesRegex(TypeError, r"^incompatible types, Wrong instance instead of Inner instance$"):
            o2.u = Wrong(1, 2)
        self.assertEqual([o2.a, o2.b], [11, 22])

    def test_subclass_promotes_inherited_field(self):
        class U(c.Union):
            _fields_ = [("a", c.c_int32), ("b", c.c_int32)]

        class Base(c.Structure):
            _fields_ = [("u", U), ("y", c.c_int32)]

        class Sub(Base):
            _anonymous_ = ["u"]
            _fields_ = [("z", c.c_int32)]
        self.assertEqual(c.sizeof(Sub), 12)
        s = Sub()
        s.a = 3
        self.assertEqual((s.u.a, s.b), (3, 3))
        self.assertEqual(Sub.a.offset, 0)

    def test_subclass_keeps_base_promotions(self):
        class In(c.Structure):
            _fields_ = [("a", c.c_int32)]

        class Outer(c.Structure):
            _fields_ = [("inner", In), ("b", c.c_int32)]
            _anonymous_ = ["inner"]

        class Derived(Outer):
            _fields_ = [("extra", c.c_int32)]

        d = Derived()
        d.a = 7
        d.extra = 9
        self.assertEqual(d.a, 7)
        self.assertEqual(d.inner.a, 7)
        self.assertEqual(d.extra, 9)

    def test_missing_anonymous_field(self):
        with self.assertRaises(AttributeError):
            class X(c.Structure):
                _anonymous_ = ["nope"]
                _fields_ = [("z", c.c_int32)]
            c.sizeof(X)

    def test_promoted_name_replaces_outer_field(self):
        class Inner(c.Structure):
            _fields_ = [("x", c.c_int32)]

        class S(c.Structure):
            _anonymous_ = ["i"]
            _fields_ = [("x", c.c_int32), ("i", Inner)]
        self.assertEqual(c.sizeof(S), 8)
        s = S()
        s.x = 5
        self.assertEqual((s.x, s.i.x), (5, 5))
        self.assertEqual(S.x.offset, 4)
        t = S(7)
        self.assertEqual((t.x, t.i.x), (7, 7))

    def test_later_promotion_replaces_earlier_name(self):
        class U(c.Union):
            _fields_ = [("a", c.c_int)]

        class S(c.Structure):
            _anonymous_ = ["p", "q"]
            _fields_ = [("p", U), ("q", U)]

        self.assertEqual(S.a.offset, 4)
        s = S()
        s.a = 7
        self.assertEqual((s.p.a, s.q.a), (0, 7))

        class I(c.Structure):
            _fields_ = [("a", c.c_int), ("b", c.c_int)]

        class O(c.Structure):
            _anonymous_ = ["i"]
            _fields_ = [("a", c.c_short), ("i", I)]

        self.assertEqual(O.a.offset, 4)
        o = O()
        o.a = 9
        self.assertEqual(o.i.a, 9)

        class E(c.Structure):
            _fields_ = [("e", c.c_longlong)]

        class F(c.Structure):
            _anonymous_ = ["e"]
            _fields_ = [("e", E)]

        f = F()
        f.e = 5
        self.assertEqual(f.e, 5)
        self.assertIs(F.e.type, c.c_longlong)

    def test_promotion_follows_anonymous_order(self):
        class In(c.Structure):
            _fields_ = [("x", c.c_int)]

        class S(c.Structure):
            _anonymous_ = ["b", "a"]
            _fields_ = [("a", In), ("b", In)]

        self.assertEqual(S.x.offset, 0)
        s = S()
        s.x = 7
        self.assertEqual([s.a.x, s.b.x, s.x], [7, 0, 7])

        class V(c.Union):
            _fields_ = [("x", c.c_short)]

        class T(c.Union):
            _anonymous_ = ["q", "p"]
            _fields_ = [("p", In), ("q", V)]

        self.assertEqual(T.x.size, 4)
        t = T()
        t.x = 0x10002
        self.assertEqual([t.p.x, t.q.x], [0x10002, 2])

    def test_promoted_name_shadowing_a_later_anonymous_field(self):
        class U(c.Union):
            _fields_ = [("f8", c.c_int), ("p", c.c_short)]

        # "t" promotes U.f8 over the field f8, which is then not a structure.
        with self.assertRaisesRegex(AttributeError, r"^type object 'c_\w+' has no attribute '_fields_'$"):
            class S(c.Structure):
                _anonymous_ = ["t", "f8"]
                _fields_ = [("f8", U), ("t", U)]

            c.sizeof(S)

        class S2(c.Structure):
            _anonymous_ = ["f8", "t"]
            _fields_ = [("f8", U), ("t", U)]

        self.assertEqual(S2.f8.offset, 4)

    def test_nested_promotion_uses_the_inner_promoted_field(self):
        class U(c.Union):
            _fields_ = [("d", c.c_longlong), ("a", c.c_uint8)]

        class Mid(c.Structure):
            _anonymous_ = ["_u"]
            _fields_ = [("m0", c.c_int), ("_u", U), ("a", c.c_double)]

        class Out(c.Union):
            _anonymous_ = ["_m"]
            _fields_ = [("x", c.c_char), ("_m", Mid)]

        self.assertEqual((Mid.a.offset, Mid.a.size, Out.a.offset, Out.a.size), (8, 1, 8, 1))
        o = Out()
        o.a = 5
        self.assertEqual((o._m._u.a, o._m.a), (5, 5))

    def test_nested_anonymous_field_is_not_promoted(self):
        class In(c.Structure):
            _fields_ = [("x", c.c_int)]

        class Mid(c.Structure):
            _anonymous_ = ["u"]
            _fields_ = [("u", In), ("y", c.c_int)]

        class Out(c.Structure):
            _anonymous_ = ["m"]
            _fields_ = [("m", Mid)]

        self.assertIsNone(getattr(Out, "u", None))
        self.assertEqual((Out.x.offset, Out.y.offset), (0, 4))
        o = Out()
        o.x = 3
        self.assertEqual(o.m.u.x, 3)


if __name__ == "__main__":
    unittest.main()
