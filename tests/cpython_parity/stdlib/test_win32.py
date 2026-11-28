import ctypes
import errno
import sys
import unittest
from ctypes import CDLL, POINTER, Structure, byref, c_char, c_int, c_long, c_void_p, pointer, sizeof, wintypes
from .._support import FIXTURE


@unittest.skipUnless(sys.platform == "win32", "Windows-specific test")
class FunctionCallTestCase(unittest.TestCase):
    @unittest.skipUnless("MSC" in sys.version, "SEH only supported by MSC")
    @unittest.skipIf(sys.executable.lower().endswith("_d.exe"), "SEH not enabled in debug builds")
    def test_SEH(self):
        import faulthandler

        was_enabled = faulthandler.is_enabled()
        faulthandler.disable()
        try:
            kernel32 = ctypes.windll.kernel32
            self.assertRaisesRegex(OSError, r"exception: access violation reading 0x0+20", kernel32.GetModuleHandleA, 32)
            self.assertRaisesRegex(OSError, r"exception: access violation reading 0x0+20", ctypes.string_at, 32)
            self.assertRaisesRegex(OSError, r"exception: access violation reading 0x0+20", ctypes.string_at, 32, 4)
            self.assertRaisesRegex(OSError, r"exception: access violation reading 0x0+20", ctypes.wstring_at, 32)
            self.assertRaisesRegex(OSError, r"exception: access violation reading 0x0+20", ctypes.wstring_at, 32, 4)
            self.assertRaisesRegex(OSError, r"exception: access violation writing 0x0+20", ctypes.memmove, 32, b"a", 1)
            self.assertRaisesRegex(OSError, r"exception: access violation writing 0x0+20", ctypes.memset, 32, 0, 1)
        finally:
            if was_enabled:
                faulthandler.enable()

    def test_noargs(self):
        user32 = ctypes.windll.user32
        user32.GetDesktopWindow()


class ReturnStructSizesTestCase(unittest.TestCase):
    def test_sizes(self):
        dll = CDLL(str(FIXTURE))
        for i in range(1, 11):
            fields = [(f"f{k}", c_char) for k in range(1, i + 1)]

            class S(Structure):
                _fields_ = fields

            f = getattr(dll, f"TestSize{i}")
            f.restype = S
            res = f()
            for idx, field in enumerate(fields):
                value = getattr(res, field[0])
                expected = bytes([ord("a") + idx])
                self.assertEqual(value, expected)


class TestWintypes(unittest.TestCase):
    def test_HWND(self):
        self.assertEqual(sizeof(wintypes.HWND), sizeof(c_void_p))

    def test_PARAM(self):
        self.assertEqual(sizeof(wintypes.WPARAM), sizeof(c_void_p))
        self.assertEqual(sizeof(wintypes.LPARAM), sizeof(c_void_p))


@unittest.skipUnless(sys.platform == "win32", "Windows-specific test")
class TestWinError(unittest.TestCase):
    def test_winerror(self):
        ERROR_INVALID_PARAMETER = 87
        msg = ctypes.FormatError(ERROR_INVALID_PARAMETER).strip()
        e = ctypes.WinError(ERROR_INVALID_PARAMETER)
        self.assertEqual(e.winerror, ERROR_INVALID_PARAMETER)
        self.assertEqual(e.errno, errno.EINVAL)
        self.assertIn(msg, str(e))


class Structures(unittest.TestCase):
    def test_struct_by_value(self):
        class POINT(Structure):
            _fields_ = [("x", c_long), ("y", c_long)]

        class RECT(Structure):
            _fields_ = [("left", c_long), ("top", c_long), ("right", c_long), ("bottom", c_long)]

        dll = CDLL(str(FIXTURE))
        pt = POINT(15, 25)
        left = c_long.in_dll(dll, "left")
        top = c_long.in_dll(dll, "top")
        right = c_long.in_dll(dll, "right")
        bottom = c_long.in_dll(dll, "bottom")
        rect = RECT(left.value, top.value, right.value, bottom.value)
        PointInRect = dll.PointInRect
        PointInRect.argtypes = [POINTER(RECT), POINT]
        PointInRect.restype = c_int
        self.assertEqual(1, PointInRect(byref(rect), pt))

        ReturnRect = dll.ReturnRect
        ReturnRect.argtypes = [c_int, RECT, POINTER(RECT), POINT, RECT, POINTER(RECT), POINT, RECT]
        ReturnRect.restype = RECT
        for i in range(4):
            ret = ReturnRect(i, rect, pointer(rect), pt, rect, byref(rect), pt, rect)
            self.assertEqual(ret.left, left.value)
            self.assertEqual(ret.right, right.value)
            self.assertEqual(ret.top, top.value)
            self.assertEqual(ret.bottom, bottom.value)

        self.assertIs(PointInRect.argtypes[0], ReturnRect.argtypes[2])
        self.assertIs(PointInRect.argtypes[0], ReturnRect.argtypes[5])


if __name__ == "__main__":
    unittest.main()
