import unittest
from ctypes import POINTER, cast, c_int16
from ctypes import wintypes


class WinTypesTest(unittest.TestCase):
    def test_variant_bool(self):
        for true_value in (1, 32767, 32768, 65535, 65537):
            true_ptr = POINTER(c_int16)(c_int16(true_value))
            value = cast(true_ptr, POINTER(wintypes.VARIANT_BOOL))
            self.assertIs(value.contents.value, True)

            vb = wintypes.VARIANT_BOOL()
            self.assertIs(vb.value, False)
            vb.value = True
            self.assertIs(vb.value, True)
            vb.value = true_value
            self.assertIs(vb.value, True)

        for false_value in (0, 65536, 262144, 2**33):
            false_ptr = POINTER(c_int16)(c_int16(false_value))
            value = cast(false_ptr, POINTER(wintypes.VARIANT_BOOL))
            self.assertIs(value.contents.value, False)

        for set_value in (65536, 262144, 2**33):
            vb = wintypes.VARIANT_BOOL()
            vb.value = set_value
            self.assertIs(vb.value, True)

    def test_signedness(self):
        for ctype in (
            wintypes.BYTE,
            wintypes.WORD,
            wintypes.DWORD,
            wintypes.BOOLEAN,
            wintypes.UINT,
            wintypes.ULONG,
        ):
            self.assertGreater(ctype(-1).value, 0)

        for ctype in (wintypes.BOOL, wintypes.INT, wintypes.LONG):
            self.assertLess(ctype(-1).value, 0)


if __name__ == "__main__":
    unittest.main()
