import sys
import unittest
from ctypes import (
    ARRAY,
    Array,
    Structure,
    addressof,
    c_byte,
    c_char,
    c_double,
    c_float,
    c_int,
    c_long,
    c_longdouble,
    c_short,
    c_ubyte,
    c_uint,
    c_ulonglong,
    c_ushort,
    c_wchar,
    create_string_buffer,
    create_unicode_buffer,
    sizeof,
)

formats = [c_byte, c_ubyte, c_short, c_ushort, c_int, c_uint, c_long, c_ulonglong, c_float, c_double, c_longdouble]


class ArrayTestCase(unittest.TestCase):
    def test_simple(self):
        init = list(range(15, 25))
        for fmt in formats:
            alen = len(init)
            int_array = ARRAY(fmt, alen)
            ia = int_array(*init)
            self.assertEqual(len(ia), alen)
            self.assertEqual([ia[i] for i in range(alen)], init)
            with self.assertRaises(IndexError):
                _ = ia[alen]
            with self.assertRaises(IndexError):
                _ = ia[-alen - 1]
            new_values = list(range(42, 42 + alen))
            for n in range(alen):
                ia[n] = new_values[n]
            self.assertEqual([ia[i] for i in range(alen)], new_values)
            ia = int_array()
            self.assertEqual([ia[i] for i in range(alen)], [0] * alen)
            self.assertRaises(IndexError, int_array, *(init * 2))

        CharArray = ARRAY(c_char, 3)
        ca = CharArray(b"a", b"b", b"c")
        self.assertRaises(TypeError, CharArray, "abc")
        self.assertEqual((ca[0], ca[1], ca[2]), (b"a", b"b", b"c"))
        self.assertEqual((ca[-3], ca[-2], ca[-1]), (b"a", b"b", b"c"))
        with self.assertRaises(TypeError):
            del ca[0]

    def test_numeric_arrays(self):
        alen = 5
        numarray = ARRAY(c_int, alen)
        na = numarray()
        self.assertEqual([na[i] for i in range(alen)], [0] * alen)
        na = numarray(*[c_int()] * alen)
        self.assertEqual([na[i] for i in range(alen)], [0] * alen)
        na = numarray(1, 2, 3, 4, 5)
        self.assertEqual([i for i in na], [1, 2, 3, 4, 5])
        na = numarray(*map(c_int, (1, 2, 3, 4, 5)))
        self.assertEqual([i for i in na], [1, 2, 3, 4, 5])

    def test_from_address(self):
        p = create_string_buffer(b"foo")
        sz = (c_char * 3).from_address(addressof(p))
        self.assertEqual(sz[:], b"foo")
        self.assertEqual(sz[1:3], b"oo")
        self.assertEqual(sz.value, b"foo")

    def test_from_addressW(self):
        p = create_unicode_buffer("foo")
        sz = (c_wchar * 3).from_address(addressof(p))
        self.assertEqual(sz[:], "foo")
        self.assertEqual(sz[1:3], "oo")
        self.assertEqual(sz.value, "foo")

    def test_cache(self):
        class my_int(c_int):
            pass

        self.assertIsNot(ARRAY(c_int, 3), ARRAY(c_int, 4))
        self.assertIs(ARRAY(c_int, 3), ARRAY(c_int, 3))
        t1 = my_int * 1
        t2 = my_int * 1
        self.assertIs(t1, t2)

    def test_subclass(self):
        class T(Array):
            _type_ = c_int
            _length_ = 13

        class U(T):
            pass

        class V(U):
            pass

        class W(V):
            pass

        class X(T):
            _type_ = c_short

        class Y(T):
            _length_ = 187

        for c in (T, U, V, W):
            self.assertEqual(c._type_, c_int)
            self.assertEqual(c._length_, 13)
            self.assertEqual(c()._type_, c_int)
            self.assertEqual(c()._length_, 13)

        self.assertEqual(X._type_, c_short)
        self.assertEqual(X._length_, 13)
        self.assertEqual(X()._type_, c_short)
        self.assertEqual(X()._length_, 13)

        self.assertEqual(Y._type_, c_int)
        self.assertEqual(Y._length_, 187)
        self.assertEqual(Y()._type_, c_int)
        self.assertEqual(Y()._length_, 187)

    def test_bad_subclass(self):
        with self.assertRaises(AttributeError):
            class T(Array):
                pass

        with self.assertRaises(AttributeError):
            class T2(Array):
                _type_ = c_int

        with self.assertRaises(AttributeError):
            class T3(Array):
                _length_ = 13

    def test_bad_length(self):
        with self.assertRaises(ValueError):
            class T(Array):
                _type_ = c_int
                _length_ = -sys.maxsize * 2

        with self.assertRaises(ValueError):
            class T2(Array):
                _type_ = c_int
                _length_ = -1

        with self.assertRaises(TypeError):
            class T3(Array):
                _type_ = c_int
                _length_ = 1.87

        with self.assertRaises(OverflowError):
            class T4(Array):
                _type_ = c_int
                _length_ = sys.maxsize * 2

    def test_zero_length(self):
        class T(Array):
            _type_ = c_int
            _length_ = 0

        a = T()
        self.assertEqual(len(a), 0)

    def test_empty_element_struct(self):
        class EmptyStruct(Structure):
            _fields_ = []

        obj = (EmptyStruct * 2)()
        self.assertEqual(sizeof(obj), 0)

    def test_empty_element_array(self):
        class EmptyArray(Array):
            _type_ = c_int
            _length_ = 0

        obj = (EmptyArray * 2)()
        self.assertEqual(sizeof(obj), 0)

    def test_bpo36504_signed_int_overflow(self):
        with self.assertRaises(OverflowError):
            c_char * sys.maxsize * 2


if __name__ == "__main__":
    unittest.main()
