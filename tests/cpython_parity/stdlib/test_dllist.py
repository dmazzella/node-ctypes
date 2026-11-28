import os
import sys
import unittest
from ctypes import CDLL
import ctypes.util
from .._support import FIXTURE


if os.name == "nt":
    KNOWN_LIBRARIES = ["KERNEL32.DLL"]
elif sys.platform in {"darwin", "ios", "tvos", "watchos"}:
    KNOWN_LIBRARIES = ["libSystem.B.dylib"]
else:
    KNOWN_LIBRARIES = ["libc.so", "libffi.so"]


class ListSharedLibraries(unittest.TestCase):
    def test_lists_system(self):
        dlls = ctypes.util.dllist()
        self.assertGreater(len(dlls), 0)
        self.assertTrue(any(lib in dll for dll in dlls for lib in KNOWN_LIBRARIES))

    def test_lists_updates(self):
        dlls = ctypes.util.dllist()
        if any("ctypes_test_fixture" in dll for dll in dlls):
            self.skipTest("Test library is already loaded")

        _loaded = CDLL(FIXTURE)
        dlls2 = ctypes.util.dllist()
        self.assertIsNotNone(dlls2)
        self.assertGreater(set(dlls2), set(dlls))
        self.assertTrue(any("ctypes_test_fixture" in dll for dll in dlls2))


if __name__ == "__main__":
    unittest.main()
