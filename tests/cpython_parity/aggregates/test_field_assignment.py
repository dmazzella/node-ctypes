"""Assignment and positional initialization of structure fields and array elements."""

import ctypes as c
import array
import unittest


class P(c.Structure):
    _fields_ = [("x", c.c_int32), ("y", c.c_int32)]


class Q(c.Structure):
    _fields_ = [("a", c.c_int64), ("b", c.c_int64)]


class Point(c.Structure):
    _fields_ = [("x", c.c_int32), ("y", c.c_int32)]


class TestStructFieldAssignment(unittest.TestCase):
    def test_rejects_bytes_arrays_integers_and_none(self):
        class R(c.Structure):
            _fields_ = [("p", P)]
        r = R()
        r.p = P(7, 9)
        for value in [b"\x01\x02", bytes([1, 0, 0, 0, 2, 0, 0, 0]), (c.c_int32 * 2)(1, 2), 5, None]:
            with self.assertRaises(TypeError):
                r.p = value
        self.assertEqual((r.p.x, r.p.y), (7, 9))

    def test_tuple_assignment_is_atomic(self):
        class R(c.Structure):
            _fields_ = [("q", Q)]
        r = R()
        r.q = (1, 2)
        with self.assertRaises(RuntimeError):
            r.q = (5, "x")
        self.assertEqual((r.q.a, r.q.b), (1, 2))
        with self.assertRaises(RuntimeError):
            r.q = (1, 2, 3)


class TestArrayFieldAssignment(unittest.TestCase):
    def test_rejects_other_types(self):
        class R(c.Structure):
            _fields_ = [("a", c.c_int32 * 3)]
        r = R()
        r.a = (c.c_int32 * 3)(7, 8, 9)
        for value in [P(1, 2), b"\x01\x00\x00\x00", (c.c_int16 * 3)(1, 2, 3), (c.c_int32 * 2)(1, 2), 5, c.c_double(1.5)]:
            with self.assertRaises(TypeError):
                r.a = value
        self.assertEqual(list(r.a), [7, 8, 9])

    def test_tuple_assignment_zero_fills_and_is_atomic(self):
        class R(c.Structure):
            _fields_ = [("a", c.c_int32 * 3), ("d", c.c_double * 2)]
        r = R()
        r.a = (5,)
        self.assertEqual(list(r.a), [5, 0, 0])
        r.d = (3.0, 4.0)
        with self.assertRaises(RuntimeError):
            r.d = (5.0, "x")
        self.assertEqual(list(r.d), [3.0, 4.0])
        with self.assertRaises(RuntimeError):
            r.a = (1, 2, 3, 4)
        self.assertEqual(list(r.a), [5, 0, 0])

    def test_char_array_takes_only_bytes(self):
        class R(c.Structure):
            _fields_ = [("c", c.c_char * 4)]
        r = R()
        r.c = b"ab"
        self.assertEqual(r.c, b"ab")
        for value in [c.create_string_buffer(b"ab", 4), (c.c_char * 4)(b"a", b"b")]:
            with self.assertRaises(TypeError):
                r.c = value
        self.assertEqual(r.c, b"ab")

    def test_char_array_rejects_other_buffers_and_raw_takes_bytes_like(self):
        class R(c.Structure):
            _fields_ = [("c", c.c_char * 4)]
        r = R()
        r.c = bytes([1, 2])
        self.assertEqual(r.c, b"\x01\x02")
        a = (c.c_char * 4)()
        a.value = bytes([3, 4])
        self.assertEqual(a.raw, b"\x03\x04\x00\x00")
        for value in [bytearray(b"ab"), memoryview(b"ab"), array.array("h", [1, 2]), [1, 2], 12, None]:
            with self.assertRaises(TypeError):
                r.c = value
            with self.assertRaises(TypeError):
                a.value = value
        self.assertEqual(r.c, b"\x01\x02")
        self.assertEqual(a.raw, b"\x03\x04\x00\x00")
        a.raw = array.array("h", [0x0605, 0x0807])
        self.assertEqual(a.raw, b"\x05\x06\x07\x08")
        a.raw = bytearray(b"xy")
        self.assertEqual(a.raw, b"xy\x07\x08")
        for value in [[1, 2], 12, None]:
            with self.assertRaises(TypeError):
                a.raw = value
        self.assertEqual(a.raw, b"xy\x07\x08")
        w = (c.c_wchar * 4)()
        for value in [b"ab", 12, None, [1]]:
            with self.assertRaises(TypeError):
                w.value = value
        self.assertEqual(w.value, "")

    def test_wchar_array_takes_only_str(self):
        class R(c.Structure):
            _fields_ = [("w", c.c_wchar * 4)]
        r = R()
        r.w = "ab"
        self.assertEqual(r.w, "ab")
        for value in [b"ab", c.create_unicode_buffer("ab", 4), c.create_string_buffer(b"ab")]:
            with self.assertRaises(TypeError):
                r.w = value
        self.assertEqual(r.w, "ab")


class TestArrayElementAssignment(unittest.TestCase):
    def test_nested_array_element_takes_tuple_or_same_array_type(self):
        m = ((c.c_int32 * 3) * 2)()
        for value in [42, c.c_double(1.5), (c.c_double * 2)(1.0, 2.0), b"\x01\x00\x00\x00", P(1, 2)]:
            with self.assertRaises(TypeError):
                m[0] = value
        m[0] = (1, 2)
        self.assertEqual(list(m[0]), [1, 2, 0])
        cm = ((c.c_char * 4) * 2)()
        with self.assertRaises(TypeError):
            cm[0] = b"ab"
        cm[0] = (c.c_char * 4)(b"a", b"b")
        self.assertEqual(cm[0].value, b"ab")

    def test_struct_element_tuple_assignment_is_atomic(self):
        qa = (Q * 2)()
        qa[0] = (1, 2)
        with self.assertRaises(RuntimeError):
            qa[0] = (5, "x")
        self.assertEqual((qa[0].a, qa[0].b), (1, 2))
        with self.assertRaises(TypeError):
            qa[1] = bytes(16)

    def test_struct_element_rejects_other_structure_type(self):
        class Other(c.Structure):
            _fields_ = [("x", c.c_int32), ("y", c.c_int32)]
        ps = (P * 2)((1, 2), (3, 4))
        self.assertEqual([ps[0].x, ps[0].y, ps[1].x, ps[1].y], [1, 2, 3, 4])
        with self.assertRaises(TypeError):
            ps[0] = Other(5, 6)
        self.assertEqual([ps[0].x, ps[0].y], [1, 2])


class TestPointerFieldAssignment(unittest.TestCase):
    def test_rejects_integers_and_bytes(self):
        class S(c.Structure):
            _fields_ = [("p", c.POINTER(c.c_int64))]
        s = S()
        for value in [5, 2**70, b"x" * 16]:
            with self.assertRaises(TypeError):
                s.p = value
        pa = (c.POINTER(c.c_int32) * 1)()
        with self.assertRaises(TypeError):
            pa[0] = 5
        pp = c.pointer(c.pointer(c.c_int32(1)))
        with self.assertRaises(TypeError):
            pp[0] = 5

    def test_accepts_compatible_arrays(self):
        class S(c.Structure):
            _fields_ = [("p", c.POINTER(c.c_int64)), ("c", c.POINTER(c.c_char))]
        s = S()
        s.p = (c.c_int64 * 2)(7, 8)
        self.assertEqual(s.p[1], 8)
        s.c = c.create_string_buffer(b"hi")
        self.assertEqual(s.c[0], b"h")
        self.assertEqual(S(p=(c.c_int64 * 2)(7, 9)).p[1], 9)
        pa = (c.POINTER(c.c_int32) * 1)()
        pa[0] = (c.c_int32 * 2)(7, 8)
        self.assertEqual(pa[0][1], 8)
        pp = c.pointer(c.pointer(c.c_int32(1)))
        pp[0] = (c.c_int32 * 2)(7, 8)
        self.assertEqual(pp[0][1], 8)

    def test_rejects_incompatible_pointers_and_arrays(self):
        class S(c.Structure):
            _fields_ = [("p", c.POINTER(c.c_int64))]
        s = S()
        for value in [c.pointer(c.c_int8(1)), (c.c_int32 * 2)(7, 8), c.create_string_buffer(b"hi"), c.c_int64(3)]:
            with self.assertRaises(TypeError):
                s.p = value
        s.p = c.pointer(c.c_int64(9))
        self.assertEqual(s.p[0], 9)

    def test_function_pointer_field_accepts_only_callbacks(self):
        F = c.CFUNCTYPE(c.c_int32)

        class S(c.Structure):
            _fields_ = [("f", F)]
        s = S()
        for value in [c.pointer(c.c_int8(1)), 5, None]:
            with self.assertRaises(TypeError):
                s.f = value
        callback = F(lambda: 42)
        s.f = callback
        self.assertEqual(s.f(), 42)


class TestPositionalInitialization(unittest.TestCase):
    def test_bytes_initialize_char_array_first_field(self):
        class S(c.Structure):
            _fields_ = [("data", c.c_char * 4)]
        source = bytes(b"abcd")
        s = S(source)
        s.data = b"zz"
        self.assertEqual(s.data, b"zz")
        self.assertEqual(source, b"abcd")

        class T(c.Structure):
            _fields_ = [("data", c.c_char * 8), ("n", c.c_int32)]
        t = T(b"hi")
        self.assertEqual((t.data, t.n), (b"hi", 0))

    def test_array_initializes_array_first_field(self):
        class S(c.Structure):
            _fields_ = [("a", c.c_int32 * 3), ("n", c.c_int32)]
        s = S((c.c_int32 * 3)(1, 2, 3))
        self.assertEqual((list(s.a), s.n), ([1, 2, 3], 0))

    def test_bytes_rejected_for_structure_first_field(self):
        class S(c.Structure):
            _fields_ = [("p", P)]
        with self.assertRaises(TypeError):
            S(bytes([1, 0, 0, 0, 2, 0, 0, 0]))


class TestFieldAssignment(unittest.TestCase):
    def test_rejected_value_type_names(self):
        class Record(c.Structure):
            _fields_ = [("point", Point), ("pointer", c.POINTER(c.c_double))]

        points = Point * 2
        for value, name in (
            (None, "NoneType"),
            (5, "int"),
            ("x", "str"),
            (b"abcdefgh", "bytes"),
            (True, "bool"),
            (1.5, "float"),
            (lambda: 1, "function"),
        ):
            with self.assertRaises(TypeError) as cm:
                Record().point = value
            self.assertEqual(str(cm.exception), f"expected Point instance, got {name}")
            with self.assertRaises(TypeError) as cm:
                points()[0] = value
            self.assertEqual(str(cm.exception), f"expected Point instance, got {name}")
        for value, name in (
            (5, "int"),
            ("x", "str"),
            (b"ab", "bytes"),
            (True, "bool"),
            (1.5, "float"),
            ({}, "dict"),
            ([1], "list"),
            (lambda: 1, "function"),
        ):
            with self.assertRaises(TypeError) as cm:
                Record().pointer = value
            self.assertEqual(str(cm.exception), f"expected LP_c_double instance, got {name}")

    def test_function_pointer_field_requires_same_prototype(self):
        P = c.CFUNCTYPE(c.c_int, c.c_int)
        Q = c.CFUNCTYPE(c.c_int, c.c_double)

        class S(c.Structure):
            _fields_ = [("cb", P)]

        s = S()
        other = Q(lambda x: 0)
        for value, message in (
            (None, "^expected CFunctionType instance, got NoneType$"),
            (5, "^expected CFunctionType instance, got int$"),
            (other, "^incompatible types, CFunctionType instance instead of CFunctionType instance$"),
        ):
            with self.assertRaisesRegex(TypeError, message):
                s.cb = value
        with self.assertRaisesRegex(TypeError, r"^incompatible types, LP_c_\w+ instance instead of CFunctionType instance$"):
            s.cb = c.pointer(c.c_int32(1))
        own = P(lambda x: x + 1)
        s.cb = own
        self.assertEqual(s.cb(4), 5)

    def test_scalar_field_requires_matching_ctypes_instance(self):
        class MyInt(c.c_int32):
            pass

        class S(c.Structure):
            _fields_ = [("i", c.c_int32), ("b", c.c_bool), ("vp", c.c_void_p)]

        s = S()
        s.i = MyInt(9)
        self.assertEqual(s.i, 9)
        for name, value in (
            ("i", c.c_int32.__ctype_be__(2)),
            ("i", c.c_uint32(3)),
            ("b", c.pointer(c.c_int32(1))),
            ("b", S()),
            ("vp", c.c_char_p(b"x")),
            ("vp", (c.c_int32 * 2)()),
        ):
            with self.assertRaisesRegex(TypeError, "incompatible types"):
                setattr(s, name, value)
        array = (c.c_int32 * 2)()
        with self.assertRaisesRegex(TypeError, "incompatible types"):
            array[0] = c.c_int32.__ctype_be__(2)

    def test_pointer_field_value_shares_owner_memory(self):
        class S(c.Structure):
            _fields_ = [("p", c.POINTER(c.c_int32))]

        a = c.c_int32(9)
        b = c.c_int32(11)
        s = S()
        s.p = c.pointer(a)
        field = s.p
        s.p = c.pointer(b)
        self.assertEqual(field.contents.value, 11)
        pa = (c.POINTER(c.c_int32) * 2)(c.pointer(a), c.pointer(b))
        element = pa[0]
        pa[0] = c.pointer(b)
        self.assertEqual(element.contents.value, 11)

    def test_pointer_item_assignment_requires_structure_instance(self):
        p = c.pointer(Point())
        with self.assertRaises(TypeError):
            p[0] = bytes(8)
        with self.assertRaisesRegex(TypeError, "incompatible types"):
            p[0] = c.c_int32(1)
        p[0] = Point(1, 2)
        self.assertEqual((p[0].x, p[0].y), (1, 2))

    def test_too_long_array_initializer(self):
        doubles = c.c_double * 3

        class Record(c.Structure):
            _fields_ = [("values", doubles)]

        with self.assertRaises(IndexError) as cm:
            doubles(1, 2, 3, 4)
        self.assertEqual(str(cm.exception), "invalid index")

        def assign():
            Record().values = (1, 2, 3, 4)

        for build in (lambda: Record((1, 2, 3, 4)), lambda: Record(values=(1, 2, 3, 4)), assign, lambda: (doubles * 2)((1, 2, 3, 4))):
            with self.assertRaises(RuntimeError) as cm:
                build()
            self.assertEqual(str(cm.exception), "(c_double_Array_3) IndexError: invalid index")

    def test_char_array_field_stops_at_nul(self):
        class T(c.Structure):
            _fields_ = [("c", c.c_char * 3)]

        t = T.from_buffer_copy(b"xyz")
        t.c = b"a\x00bc"
        self.assertEqual(c.string_at(c.addressof(t), 3), b"a\x00z")
        with self.assertRaisesRegex(ValueError, r"^bytes too long \(4, maximum length 3\)$"):
            t.c = b"abcd"

    def test_bit_field_value_errors(self):
        class P(c.Structure):
            _fields_ = [("x", c.c_int, 3)]

        p = P()
        for value, name in (("1", "str"), (None, "NoneType"), ({}, "dict")):
            with self.assertRaisesRegex(TypeError, r"^'%s' object cannot be interpreted as an integer$" % name):
                p.x = value

    def test_char_field_accepts_integer(self):
        class P(c.Structure):
            _fields_ = [("x", c.c_char)]

        p = P()
        p.x = 66
        self.assertEqual(p.x, b"B")


if __name__ == "__main__":
    unittest.main()
