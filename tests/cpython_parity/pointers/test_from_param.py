"""from_param() of string, void, array and function pointer types."""

import ctypes as c
import unittest

from .._support import FIXTURE


class TestFromParam(unittest.TestCase):
    def test_string_pointer_from_param_rejects_numbers(self):
        for T, name in ((c.c_char_p, "c_char_p"), (c.c_wchar_p, "c_wchar_p")):
            for value, kind in ((5, "int"), (5, "int"), (True, "bool"), (5.5, "float")):
                with self.assertRaisesRegex(TypeError, f"^'{kind}' object cannot be interpreted as ctypes.{name}$"):
                    T.from_param(value)
        self.assertIsNone(c.c_char_p.from_param(None))

    def test_void_pointer_from_param_accepts_bool(self):
        self.assertTrue(repr(c.c_void_p.from_param(True)).endswith("1)>"))
        self.assertIsNotNone(c.c_void_p.from_param(False))
        with self.assertRaisesRegex(TypeError, "^'float' object cannot be interpreted as ctypes.c_void_p$"):
            c.c_void_p.from_param(5.5)

    def test_pointer_subclass_from_param_rejects_base_instances(self):
        class Handle(c.c_void_p):
            pass

        with self.assertRaisesRegex(TypeError, "^'c_void_p' object cannot be interpreted as ctypes.c_void_p$"):
            Handle.from_param(c.c_void_p(5))
        handle = Handle(5)
        self.assertIs(Handle.from_param(handle), handle)
        self.assertIs(c.c_void_p.from_param(handle), handle)

    def test_void_pointer_from_param_masks_integers(self):
        bits = c.sizeof(c.c_void_p) * 8
        mask = (1 << bits) - 1
        # The address C receives: the repr of from_param() formats it per platform.
        address = c.CDLL(str(FIXTURE)).fixture_address
        address.argtypes = [c.c_void_p]
        address.restype = c.c_size_t
        self.assertEqual(address(-1), mask)
        self.assertEqual(address(1 << (bits + 1)), 0)
        self.assertEqual(address(mask + 6), 5)

    def test_array_from_param_requires_same_array_type(self):
        A = c.c_int32 * 3
        a = A(1, 2, 3)
        self.assertIs(A.from_param(a), a)

        class Wrapper:
            @property
            def _as_parameter_(self):
                return a

        self.assertIs(A.from_param(Wrapper()), a)
        for value, kind in (([1, 2, 3], "list"), (None, "NoneType"), (5, "int")):
            with self.assertRaisesRegex(TypeError, f"^expected c_\\w+_Array_3 instance instead of {kind}$"):
                A.from_param(value)
        with self.assertRaisesRegex(TypeError, "^expected c_\\w+_Array_3 instance instead of c_\\w+_Array_2$"):
            A.from_param((c.c_int32 * 2)())
        with self.assertRaisesRegex(TypeError, "^expected c_\\w+_Array_3 instance instead of LP_c_\\w+_Array_3$"):
            A.from_param(c.pointer(a))

    def test_function_type_from_param_requires_same_prototype(self):
        F = c.CFUNCTYPE(c.c_int32, c.c_int32)
        f = F(lambda x: x)
        self.assertIs(F.from_param(f), f)
        with self.assertRaisesRegex(TypeError, "^expected CFunctionType instance instead of NoneType$"):
            F.from_param(None)
        with self.assertRaisesRegex(TypeError, "^expected CFunctionType instance instead of int$"):
            F.from_param(5)
        other = c.CFUNCTYPE(c.c_int32)(lambda: 1)
        with self.assertRaisesRegex(TypeError, "^expected CFunctionType instance instead of CFunctionType$"):
            F.from_param(other)

    def test_pointer_like_parameters_marshal_from_param_results(self):
        lib = c.CDLL(str(FIXTURE))
        value = c.c_int32(7)
        other = c.c_double(1.5)
        array = (c.c_int32 * 3)(1, 2, 3)
        buffer = c.create_string_buffer(3)

        class Wrapper:
            def __init__(self, value):
                self._as_parameter_ = value

        for Base in (c.POINTER(c.c_int32), c.c_int32 * 3, c.c_void_p):

            def call(result, symbol="fixture_address"):
                class Adapted(Base):
                    @classmethod
                    def from_param(cls, value):
                        return result

                return c.CFUNCTYPE(c.c_size_t, Adapted)((symbol, lib))(0)

            # The result is marshalled as it is, whatever the declared type.
            self.assertEqual(call(0x1234), 0x1234)
            self.assertEqual(call(None), 0)
            self.assertEqual(call(c.pointer(other)), c.addressof(other))
            self.assertEqual(call(c.byref(other)), c.addressof(other))
            self.assertEqual(call(array), c.addressof(array))
            self.assertEqual(call(buffer), c.addressof(buffer))
            self.assertEqual(call(value), 7)
            self.assertEqual(call(c.c_void_p(0x55)), 0x55)
            self.assertEqual(call(Wrapper(0x77)), 0x77)
            self.assertEqual(call(Wrapper(array)), c.addressof(array))
            self.assertEqual(call("abc", "fixture_wstring_length"), 3)
            for bad in (1.5, [1]):
                with self.assertRaisesRegex(c.ArgumentError, "^argument 1: TypeError: Don't know how to convert parameter 1$"):
                    call(bad)


if __name__ == "__main__":
    unittest.main()
