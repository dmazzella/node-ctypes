import unittest
from ctypes import POINTER, Array, Structure, addressof, c_char, c_int, c_void_p, cast, pointer, resize, sizeof, string_at


class VarSizeTest(unittest.TestCase):
    def test_resize(self):
        class X(Structure):
            _fields_ = [("item", c_int), ("array", c_int * 1)]

        self.assertEqual(sizeof(X), sizeof(c_int) * 2)
        x = X()
        x.item = 42
        x.array[0] = 100
        self.assertEqual(sizeof(x), sizeof(c_int) * 2)

        new_size = sizeof(X) + sizeof(c_int) * 1
        resize(x, new_size)
        self.assertEqual(sizeof(x), new_size)
        self.assertEqual((x.item, x.array[0]), (42, 100))

        new_size = sizeof(X) + sizeof(c_int) * 9
        resize(x, new_size)
        self.assertEqual(sizeof(x), new_size)
        self.assertEqual((x.item, x.array[0]), (42, 100))

        new_size = sizeof(X) + sizeof(c_int) * 1
        resize(x, new_size)
        self.assertEqual(sizeof(x), new_size)
        self.assertEqual((x.item, x.array[0]), (42, 100))

        a = (c_int * 2)(1, 2)
        self.assertEqual(sizeof(a), 2 * sizeof(c_int))
        resize(a, 4 * sizeof(c_int))
        self.assertEqual(sizeof(a), 4 * sizeof(c_int))
        self.assertEqual((a[0], a[1]), (1, 2))
        with self.assertRaises(ValueError):
            resize(a, sizeof(c_int))

    def test_resize_pointer(self):
        x = c_int(7)
        p = pointer(x)
        resize(p, 16)
        self.assertEqual(sizeof(p), 16)
        self.assertEqual((p.contents.value, p[0]), (7, 7))
        p.contents = c_int(9)
        self.assertEqual(p[0], 9)
        with self.assertRaisesRegex(ValueError, f"^minimum size is {sizeof(c_void_p)}$"):
            resize(pointer(x), sizeof(c_void_p) - 1)

        q = POINTER(c_int)(x)
        resize(q, 32)
        self.assertEqual(sizeof(q), 32)
        self.assertEqual(q.contents.value, 7)
        # The new bytes are zero.
        self.assertTrue(all(b == 0 for b in string_at(addressof(q) + sizeof(c_void_p), 32 - sizeof(c_void_p))))

        empty = POINTER(c_int)()
        resize(empty, 16)
        self.assertEqual(sizeof(empty), 16)
        copied = POINTER(c_int).from_buffer_copy(bytes(sizeof(c_void_p)))
        resize(copied, 16)
        self.assertEqual(sizeof(copied), 16)
        casted = cast(pointer(x), POINTER(c_int))
        resize(casted, 16)
        self.assertEqual(sizeof(casted), 16)

        # Pointers over memory they do not own.
        class S(Structure):
            _fields_ = [("p", POINTER(c_int))]

        s = S(pointer(x))
        storage = (c_char * 16)()
        for borrowed in [POINTER(c_int).from_buffer(storage), POINTER(c_int).from_address(addressof(storage)), s.p, pointer(pointer(x)).contents]:
            with self.assertRaisesRegex(ValueError, "^Memory cannot be resized because this object doesn't own it$"):
                resize(borrowed, 16)

    def test_array_invalid_length(self):
        self.assertRaises(ValueError, lambda: c_int * -1)
        self.assertRaises(ValueError, lambda: c_int * -3)

    def test_zerosized_array(self):
        arr = (c_int * 0)()
        self.assertEqual(len(arr), 0)
        with self.assertRaises(IndexError):
            arr[0] = 1
        with self.assertRaises(IndexError):
            _ = arr[0]
        with self.assertRaises(IndexError):
            arr[1] = 1
        with self.assertRaises(IndexError):
            _ = arr[-1]


if __name__ == "__main__":
    unittest.main()
