import os
import platform
import subprocess
import sys
import tempfile
import unittest
from ctypes import CDLL, c_int
from ctypes.util import find_library


FOO_C = r"""
#include <unistd.h>

asm (".type foo STT_GNU_IFUNC");

void *foo(void)
{
    write($DESCRIPTOR, "OK", 2);
    return NULL;
}
"""


# musl never calls the IFUNC resolver, so the pipe read below would block
# forever (the JS twin skips musl with the same reason).
@unittest.skipUnless(
    sys.platform.startswith("linux") and platform.libc_ver()[0] != "musl",
    "test requires Linux glibc GNU IFUNC support",
)
class TestNullDlsym(unittest.TestCase):
    def test_null_dlsym(self):
        try:
            retcode = subprocess.call(["gcc", "--version"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except OSError:
            self.skipTest("gcc is missing")
        if retcode != 0:
            self.skipTest("gcc --version failed")

        pipe_r, pipe_w = os.pipe()
        self.addCleanup(os.close, pipe_r)
        self.addCleanup(os.close, pipe_w)

        with tempfile.TemporaryDirectory() as d:
            srcname = os.path.join(d, "foo.c")
            dstname = os.path.join(d, "libfoo.so")
            with open(srcname, "w", encoding="utf-8") as f:
                f.write(FOO_C.replace("$DESCRIPTOR", str(pipe_w)))
            p = subprocess.run(["gcc", "-fPIC", "-shared", "-o", dstname, srcname], capture_output=True)
            if p.returncode != 0:
                if platform.machine() == "x86_64":
                    p.check_returncode()
                self.skipTest(f"could not compile indirect function: {p.returncode}")

            L = CDLL(dstname)
            with self.assertRaises(AttributeError):
                _ = L.foo
            self.assertEqual(os.read(pipe_r, 2), b"OK")

            with self.assertRaises(ValueError):
                c_int.in_dll(L, "foo")
            self.assertEqual(os.read(pipe_r, 2), b"OK")


@unittest.skipUnless(os.name != "nt", "test requires dlerror() calls")
class TestLocalization(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.libc_filename = find_library("c")
        if cls.libc_filename is None:
            raise unittest.SkipTest("cannot find libc")

    def test_localized_error_from_dll(self):
        dll = CDLL(self.libc_filename)
        with self.assertRaises(AttributeError):
            _ = dll.this_name_does_not_exist

    def test_localized_error_in_dll(self):
        dll = CDLL(self.libc_filename)
        with self.assertRaises(ValueError):
            c_int.in_dll(dll, "this_name_does_not_exist")


if __name__ == "__main__":
    unittest.main()
