import ctypes
import errno
import os
import unittest
from ctypes import CDLL, c_char_p, c_int, c_wchar_p, get_errno, set_errno
from .._support import LIBC


class Test(unittest.TestCase):
    @unittest.skipIf(os.name == "nt", "errno belongs to each C runtime on Windows")
    def test_open(self):
        libc = CDLL(LIBC, use_errno=True)
        libc_open = libc._open if os.name == "nt" else libc.open
        libc_open.argtypes = c_char_p, c_int
        libc_open.restype = c_int

        self.assertEqual(libc_open(b"", 0), -1)
        self.assertEqual(get_errno(), errno.ENOENT)

        self.assertEqual(set_errno(32), errno.ENOENT)
        self.assertEqual(get_errno(), 32)
        libc_no_errno = CDLL(LIBC, use_errno=False)
        fn2 = libc_no_errno._open if os.name == "nt" else libc_no_errno.open
        fn2.argtypes = c_char_p, c_int
        self.assertEqual(fn2(b"", 0), -1)
        self.assertEqual(get_errno(), 32)
        self.assertEqual(set_errno(0), 32)
        self.assertEqual(get_errno(), 0)

    @unittest.skipUnless(os.name == "nt", "Test specific to Windows")
    def test_GetLastError(self):
        dll = ctypes.WinDLL("kernel32", use_last_error=True)
        GetModuleHandle = dll.GetModuleHandleW
        GetModuleHandle.argtypes = [c_wchar_p]
        self.assertEqual(0, GetModuleHandle("foo"))
        self.assertEqual(ctypes.get_last_error(), 126)
        self.assertEqual(ctypes.set_last_error(0), 126)


if __name__ == "__main__":
    unittest.main()
