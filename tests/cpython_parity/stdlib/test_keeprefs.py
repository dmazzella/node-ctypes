import unittest
from ctypes import POINTER, Structure, c_char_p, c_int, pointer


class SimpleTestCase(unittest.TestCase):
    def test_cint(self):
        x = c_int()
        self.assertEqual(x.value, 0)
        x.value = 42
        self.assertEqual(x.value, 42)
        x = c_int(99)
        self.assertEqual(x.value, 99)

    def test_ccharp(self):
        x = c_char_p()
        self.assertIsNone(x.value)
        x.value = b"abc"
        self.assertEqual(x.value, b"abc")
        x = c_char_p(b"spam")
        self.assertEqual(x.value, b"spam")
        x.value = None
        self.assertIsNone(x.value)


class StructureTestCase(unittest.TestCase):
    def test_cint_struct(self):
        class X(Structure):
            _fields_ = [("a", c_int), ("b", c_int)]

        x = X()
        x.a = 42
        x.b = 99
        self.assertEqual((x.a, x.b), (42, 99))

    def test_ccharp_struct(self):
        class X(Structure):
            _fields_ = [("a", c_char_p), ("b", c_char_p)]

        x = X()
        x.a = b"spam"
        x.b = b"foo"
        self.assertEqual(x.a, b"spam")
        self.assertEqual(x.b, b"foo")
        x.a = None
        self.assertIsNone(x.a)
        self.assertEqual(x.b, b"foo")

    def test_struct_struct(self):
        class POINT(Structure):
            _fields_ = [("x", c_int), ("y", c_int)]

        class RECT(Structure):
            _fields_ = [("ul", POINT), ("lr", POINT)]

        r = RECT()
        r.ul.x = 0
        r.ul.y = 1
        r.lr.x = 2
        r.lr.y = 3
        self.assertEqual((r.ul.x, r.ul.y, r.lr.x, r.lr.y), (0, 1, 2, 3))

        r = RECT()
        pt = POINT(1, 2)
        r.ul = pt
        r.ul.x = 22
        r.ul.y = 44
        self.assertEqual((r.ul.x, r.ul.y), (22, 44))
        self.assertEqual((pt.x, pt.y), (1, 2))
        r.lr = POINT()
        self.assertEqual((r.lr.x, r.lr.y), (0, 0))


class ArrayTestCase(unittest.TestCase):
    def test_cint_array(self):
        INTARR = c_int * 3

        ia = INTARR()
        ia[0] = 1
        ia[1] = 2
        ia[2] = 3
        self.assertEqual(ia[:], [1, 2, 3])

        class X(Structure):
            _fields_ = [("x", c_int), ("a", INTARR)]

        x = X()
        x.x = 1000
        x.a[0] = 42
        x.a[1] = 96
        self.assertEqual(x.a[:], [42, 96, 0])
        x.a = ia
        self.assertEqual(x.a[:], [1, 2, 3])


class PointerTestCase(unittest.TestCase):
    def test_p_cint(self):
        i = c_int(42)
        x = pointer(i)
        self.assertEqual(x.contents.value, 42)
        x.contents.value = 99
        self.assertEqual(i.value, 99)


class PointerToStructure(unittest.TestCase):
    def test_pointer_to_struct(self):
        class POINT(Structure):
            _fields_ = [("x", c_int), ("y", c_int)]

        class RECT(Structure):
            _fields_ = [("a", POINTER(POINT)), ("b", POINTER(POINT))]

        r = RECT()
        p1 = POINT(1, 2)

        r.a = pointer(p1)
        r.b = pointer(p1)

        r.a[0].x = 42
        r.a[0].y = 99
        self.assertEqual((p1.x, p1.y, r.b[0].x, r.b[0].y), (42, 99, 42, 99))


if __name__ == "__main__":
    unittest.main()
