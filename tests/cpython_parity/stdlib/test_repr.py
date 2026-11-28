import unittest
from ctypes import (
    c_bool,
    c_byte,
    c_char,
    c_double,
    c_float,
    c_int,
    c_long,
    c_longdouble,
    c_longlong,
    c_short,
    c_ubyte,
    c_uint,
    c_ulong,
    c_ulonglong,
    c_ushort,
)

subclasses = []
for base in [
    c_byte,
    c_short,
    c_int,
    c_long,
    c_longlong,
    c_ubyte,
    c_ushort,
    c_uint,
    c_ulong,
    c_ulonglong,
    c_float,
    c_double,
    c_longdouble,
    c_bool,
]:
    class X(base):
        pass

    subclasses.append((base, X))


class CharSub(c_char):
    pass


class ReprTest(unittest.TestCase):
    def test_numbers(self):
        for base, typ in subclasses:
            val = 1 if base is c_bool else 42
            self.assertTrue(repr(base(val)).startswith(base.__name__))
            self.assertTrue(repr(typ(val)).startswith("<X object"))

    def test_char(self):
        self.assertTrue(repr(c_char(b"x")).startswith("c_char("))
        self.assertTrue(repr(CharSub(b"x")).startswith("<CharSub object"))


if __name__ == "__main__":
    unittest.main()
