import unittest
from ctypes import CDLL, POINTER, c_byte, c_char, c_char_p, c_int, c_short, c_wchar, sizeof
from .._support import FIXTURE


class SlicesTestCase(unittest.TestCase):
    def test_getslice_cint(self):
        a = (c_int * 100)(*range(1100, 1200))
        b = list(range(1100, 1200))
        self.assertEqual(a[0:2], b[0:2])
        self.assertEqual(a[0:2:], b[0:2:])
        self.assertEqual(a[-10:-5], b[-10:-5])
        self.assertEqual(a[1:-1:2], b[1:-1:2])

    def test_setslice_cint(self):
        a = (c_int * 100)(*range(1100, 1200))
        b = list(range(1100, 1200))

        a[32:47] = list(range(32, 47))
        self.assertEqual(a[32:47], list(range(32, 47)))
        a[32:47] = range(132, 147)
        self.assertEqual(a[32:47:], list(range(132, 147)))
        a[46:31:-1] = range(232, 247)
        self.assertEqual(a[32:47:1], list(range(246, 231, -1)))

        a[32:47] = range(1132, 1147)
        self.assertEqual(a[:], b)
        a[32:47:7] = range(3)
        b[32:47:7] = range(3)
        self.assertEqual(a[:], b)

        with self.assertRaises(TypeError):
            a[:5] = "abcde"
        with self.assertRaises(TypeError):
            a[:5] = ["a", "b", "c", "d", "e"]
        with self.assertRaises(TypeError):
            a[:5] = [1, 2, 3, 4, 3.14]
        with self.assertRaises(ValueError):
            a[:5] = range(32)

    def test_char_ptr(self):
        s = b"abcdefghijklmnopqrstuvwxyz"
        dll = CDLL(str(FIXTURE))
        dll.my_strdup.restype = POINTER(c_char)
        dll.my_strdup.argtypes = (c_char_p,)
        dll.my_free.restype = None
        res = dll.my_strdup(s)
        self.assertEqual(res[:len(s)], s)
        self.assertEqual(res[:3], s[:3])
        self.assertEqual(res[len(s) - 1 : -1 : -1], s[::-1])
        self.assertEqual(res[len(s) - 1 : 5 : -7], s[:5:-7])
        dll.my_free(res)

        dll.my_strdup.restype = POINTER(c_byte)
        res = dll.my_strdup(s)
        self.assertEqual(res[:len(s)], list(range(ord("a"), ord("z") + 1)))
        dll.my_free(res)

    def test_char_ptr_with_free(self):
        dll = CDLL(str(FIXTURE))
        s = b"abcdefghijklmnopqrstuvwxyz"

        class allocated_c_char_p(c_char_p):
            pass

        dll.my_free.restype = None

        def errcheck(result, func, args):
            retval = result.value
            dll.my_free(result)
            return retval

        dll.my_strdup.restype = allocated_c_char_p
        dll.my_strdup.errcheck = errcheck
        try:
            res = dll.my_strdup(s)
            self.assertEqual(res, s)
        finally:
            del dll.my_strdup.errcheck

    def test_char_array(self):
        s = b"abcdefghijklmnopqrstuvwxyz\0"
        p = (c_char * 27)(*s)
        self.assertEqual(p[:], s)
        self.assertEqual(p[::], s)
        self.assertEqual(p[::-1], s[::-1])

    def test_wchar_ptr(self):
        s = "abcdefghijklmnopqrstuvwxyz\0"
        dll = CDLL(str(FIXTURE))
        dll.my_wcsdup.restype = POINTER(c_wchar)
        dll.my_wcsdup.argtypes = (POINTER(c_wchar),)
        dll.my_free.restype = None
        res = dll.my_wcsdup(s[:-1])
        self.assertEqual(res[:len(s)], s)
        self.assertEqual(res[len(s) - 1 : -1 : -1], s[::-1])
        dll.my_free(res)

        if sizeof(c_wchar) == sizeof(c_short):
            dll.my_wcsdup.restype = POINTER(c_short)
        else:
            dll.my_wcsdup.restype = POINTER(c_int)
        res = dll.my_wcsdup(s[:-1])
        self.assertEqual(res[: len(s) - 1], list(range(ord("a"), ord("z") + 1)))
        dll.my_free(res)


if __name__ == "__main__":
    unittest.main()
