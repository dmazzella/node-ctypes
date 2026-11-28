"""Integer type aliases and pointer parameters under the LP64/LLP64 data models."""

import ctypes as c
import unittest

from .._support import FIXTURE


class TestDataModel(unittest.TestCase):
    def test_size_and_long_type_aliases(self):
        if c.sizeof(c.c_void_p) == 8:
            self.assertIs(c.c_size_t, c.c_uint64)
            self.assertIs(c.c_ssize_t, c.c_int64)
        else:
            self.assertIs(c.c_size_t, c.c_uint32)
            self.assertIs(c.c_ssize_t, c.c_int32)
        if c.sizeof(c.c_long) == 8:
            self.assertIs(c.c_long, c.c_int64)
            self.assertIs(c.c_ulong, c.c_uint64)

    def test_unsigned_long_pointer_parameter_follows_data_model(self):
        f = c.CDLL(str(FIXTURE)).fixture_address
        f.argtypes = [c.POINTER(c.c_ulong)]
        f.restype = c.c_size_t
        if c.sizeof(c.c_long) == 4:
            # LLP64: c_uint32 (UINT) and c_ulong (DWORD) are the same type.
            u = c.c_uint32(7)
            self.assertEqual(f(c.byref(u)), c.addressof(u))
            self.assertEqual(f(c.pointer(u)), c.addressof(u))
            with self.assertRaises(c.ArgumentError):
                f(c.byref(c.c_int32(7)))
        else:
            # LP64: c_ulong is c_uint64.
            u64 = c.c_uint64(7)
            self.assertEqual(f(c.byref(u64)), c.addressof(u64))
            with self.assertRaises(c.ArgumentError):
                f(c.byref(c.c_uint32(7)))


if __name__ == "__main__":
    unittest.main()
