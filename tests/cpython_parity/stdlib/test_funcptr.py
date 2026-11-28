import ctypes
import unittest
from ctypes import CDLL, CFUNCTYPE, Structure, c_byte, c_char_p, c_int, c_long, c_uint, c_void_p, sizeof
from .._support import FIXTURE


class CFuncPtrTestCase(unittest.TestCase):
    def test_basic(self):
        X = CFUNCTYPE(c_int, c_int, c_int)
        x = X(lambda *args: len(args))
        self.assertEqual(x.restype, c_int)
        self.assertEqual(x.argtypes, (c_int, c_int))
        self.assertEqual(sizeof(x), sizeof(c_void_p))

    def test_first(self):
        CdeclCallback = CFUNCTYPE(c_int, c_int, c_int)
        c = CdeclCallback(lambda a, b: a + b)
        self.assertEqual(c(1, 2), 3)

    def test_structures(self):
        WNDPROC = CFUNCTYPE(c_long, c_int, c_int, c_int, c_int)

        class WNDCLASS(Structure):
            _fields_ = [
                ("style", c_uint),
                ("lpfnWndProc", WNDPROC),
                ("lpszMenuName", c_char_p),
            ]

        wc = WNDCLASS()
        cb = WNDPROC(lambda a, b, c, d: a + b + c + d)
        wc.lpfnWndProc = cb
        self.assertEqual(wc.lpfnWndProc(1, 2, 3, 4), 10)

    def test_dllfunctions(self):
        lib = CDLL(str(FIXTURE))
        strchr = lib.my_strchr
        strchr.restype = c_char_p
        strchr.argtypes = (c_char_p, c_byte)
        self.assertEqual(strchr(b"abcdefghi", ord("b")), b"bcdefghi")
        self.assertIsNone(strchr(b"abcdefghi", ord("x")))

        strtok = lib.my_strtok
        strtok.restype = c_char_p
        strtok.argtypes = (c_char_p, c_char_p)
        from ctypes import create_string_buffer

        buf = create_string_buffer(b"a\nb\nc")
        self.assertEqual(strtok(buf, b"\n"), b"a")
        self.assertEqual(strtok(None, b"\n"), b"b")
        self.assertEqual(strtok(None, b"\n"), b"c")
        self.assertIsNone(strtok(None, b"\n"))

    def test_abstract(self):
        self.assertRaises(TypeError, ctypes._CFuncPtr, 13, "name", 42, "iid")
