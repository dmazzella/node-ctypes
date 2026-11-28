import sys
import unittest
from ctypes import CFUNCTYPE, c_char_p, c_double, c_int


def _throwing_cb(arg):
    if arg == 42:
        raise ValueError("42")
    if arg == 0 or arg == 0.0:
        raise ZeroDivisionError("division by zero")
    raise TypeError("bad operand")


class CallbackTracbackTestCase(unittest.TestCase):
    def _expect_unraisable(self, cb, arg, exc_type):
        captured = []
        old_hook = sys.unraisablehook
        sys.unraisablehook = lambda unraisable: captured.append(unraisable.exc_value)
        try:
            cb(arg)
        finally:
            sys.unraisablehook = old_hook
        self.assertEqual(len(captured), 1)
        self.assertIsInstance(captured[0], exc_type)

    def test_ValueError(self):
        cb = CFUNCTYPE(c_int, c_int)(_throwing_cb)
        self._expect_unraisable(cb, 42, ValueError)

    def test_IntegerDivisionError(self):
        cb = CFUNCTYPE(c_int, c_int)(_throwing_cb)
        self._expect_unraisable(cb, 0, ZeroDivisionError)

    def test_FloatDivisionError(self):
        cb = CFUNCTYPE(c_int, c_double)(_throwing_cb)
        self._expect_unraisable(cb, 0.0, ZeroDivisionError)

    def test_TypeErrorDivisionError(self):
        cb = CFUNCTYPE(c_int, c_char_p)(_throwing_cb)
        self._expect_unraisable(cb, b"spam", TypeError)


if __name__ == "__main__":
    unittest.main()
