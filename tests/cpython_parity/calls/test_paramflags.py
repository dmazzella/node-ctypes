"""Prototypes bound with paramflags: argument binding errors, default values, inout and _as_parameter_ inputs."""

import ctypes as c
import unittest

from .._support import FIXTURE


class Point(c.Structure):
    _fields_ = [("x", c.c_int32), ("y", c.c_int32)]


class IntAdapter:
    _as_parameter_ = 77


class TestParamflags(unittest.TestCase):
    def setUp(self):
        self.lib = c.CDLL(str(FIXTURE))

    def divmod(self):
        proto = c.CFUNCTYPE(c.c_int32, c.c_int32, c.c_int32, c.POINTER(c.c_int32))
        return proto(("fixture_divmod", self.lib), ((1, "a"), (1, "b"), (2, "rem")))

    def test_unknown_keyword_is_rejected(self):
        proto = c.CFUNCTYPE(c.c_size_t, c.c_size_t)
        echo = proto(("fixture_echo_size_t", self.lib), ((1, "v", 9),))
        with self.assertRaises(TypeError) as caught:
            echo(vv=5)
        self.assertEqual(str(caught.exception), "call takes exactly 0 arguments (1 given)")
        self.assertEqual(echo(), 9)
        self.assertEqual(echo(v=3), 3)

    def test_extra_positional_argument_is_rejected(self):
        with self.assertRaises(TypeError) as caught:
            self.divmod()(17, 5, 1)
        self.assertEqual(str(caught.exception), "call takes exactly 2 arguments (3 given)")

    def test_keyword_for_output_parameter_is_rejected(self):
        with self.assertRaises(TypeError) as caught:
            self.divmod()(a=17, b=5, rem=c.c_int32(0))
        self.assertEqual(str(caught.exception), "call takes exactly 2 arguments (3 given)")

    def test_extra_keyword_is_rejected(self):
        with self.assertRaises(TypeError) as caught:
            self.divmod()(a=17, b=5, zzz=1)
        self.assertEqual(str(caught.exception), "call takes exactly 2 arguments (3 given)")

    def test_missing_required_argument_is_named(self):
        with self.assertRaises(TypeError) as caught:
            self.divmod()(17)
        self.assertEqual(str(caught.exception), "required argument 'b' missing")
        self.assertEqual(self.divmod()(a=17, b=5), 2)

    def test_structure_default_value(self):
        proto = c.CFUNCTYPE(c.c_int32, Point)
        point_sum = proto(("fixture_point_sum", self.lib), ((1, "pt", Point(10, 20)),))
        self.assertEqual(point_sum(Point(3, 4)), 7)
        self.assertEqual(point_sum(pt=Point(3, 4)), 7)
        self.assertEqual(point_sum(), 30)

    def test_inout_parameter_requires_pointer_argument(self):
        proto = c.CFUNCTYPE(c.c_int32, c.c_int32, c.c_int32, c.POINTER(c.c_int32))
        inout = proto(("fixture_divmod", self.lib), ((1, "a"), (1, "b"), (3, "rem")))
        with self.assertRaises(c.ArgumentError):
            inout(10, 3, 0)
        # The argtype converts the argument, with its own message.
        for value, name in ((0, "int"), ("s", "str"), (True, "bool"), (1.5, "float")):
            with self.assertRaisesRegex(c.ArgumentError, f"^argument 3: TypeError: expected LP_c_\\w+ instance instead of {name}$"):
                inout(10, 3, value)
        rem = c.c_int32(0)
        inout(10, 3, c.byref(rem))
        self.assertEqual(rem.value, 1)

    def test_inout_parameter_accepts_any_argtype(self):
        echo = c.CFUNCTYPE(c.c_int32, c.c_int32)(("fixture_scalar_i32", self.lib), ((3, "x"),))
        self.assertEqual(echo(9), 9)
        address = c.CFUNCTYPE(c.c_size_t, c.c_void_p)(("fixture_address", self.lib), ((3, "p"),))
        self.assertEqual(address(5), 5)

    def test_output_parameter_requires_pointer_or_array_type(self):
        for T in (c.c_int32, c.c_double):
            with self.assertRaisesRegex(TypeError, "^'out' parameter 1 must be a pointer type, not c_\\w+$"):
                c.CFUNCTYPE(c.c_size_t, T)(("fixture_address", self.lib), ((2, "p"),))
        A = c.c_int32 * 2
        out = c.CFUNCTYPE(c.c_size_t, A)(("fixture_address", self.lib), ((2, "p"),))
        result = out()
        self.assertIsInstance(result, A)
        self.assertEqual(len(result), 2)

    def test_output_parameter_default_is_the_argument(self):
        proto = c.CFUNCTYPE(c.c_int32, c.c_int32, c.c_int32, c.POINTER(c.c_int32))

        def flags(rem):
            return ((1, "a"), (1, "b"), (2, "rem", rem))

        rem = c.c_int32(0)
        by_instance = proto(("fixture_divmod", self.lib), flags(rem))
        self.assertEqual(by_instance(17, 5), 2)
        self.assertEqual(rem.value, 2)
        by_instance.errcheck = lambda result, func, args: [result, args[2] is rem]
        self.assertEqual(by_instance(23, 5), [4, True])
        self.assertEqual(rem.value, 3)
        pointer = c.pointer(c.c_int32(0))
        by_pointer = proto(("fixture_divmod", self.lib), flags(pointer))
        self.assertIs(by_pointer(17, 5), pointer)
        self.assertEqual(pointer.contents.value, 2)
        with self.assertRaisesRegex(TypeError, r"^call takes exactly 2 arguments \(3 given\)$"):
            by_pointer(17, 5, pointer)
        with self.assertRaisesRegex(c.ArgumentError, r"^argument 3: TypeError: expected LP_c_\w+ instance instead of int$"):
            proto(("fixture_divmod", self.lib), flags(7))(17, 5)
        # A default without __ctypes_from_outparam__ fails after the call.
        address = c.CFUNCTYPE(c.c_size_t, c.POINTER(c.c_int32))(("fixture_address", self.lib), ((2, "p", None),))
        with self.assertRaisesRegex(AttributeError, "^'NoneType' object has no attribute '__ctypes_from_outparam__'$"):
            address()
        # The arguments are converted first: their ArgumentError comes before it.
        with_null = proto(("fixture_divmod", self.lib), flags(None))
        with self.assertRaisesRegex(c.ArgumentError, r"^argument 2: TypeError: 'str' object cannot be interpreted as an integer$"):
            with_null(7, "x")
        with self.assertRaisesRegex(c.ArgumentError, r"^argument 1: TypeError: 'str' object cannot be interpreted as an integer$"):
            with_null("x", 2)

    def test_pointer_valued_output_requires_default(self):
        for T in (c.c_void_p, c.c_char_p, c.c_wchar_p):
            out = c.CFUNCTYPE(c.c_size_t, T)(("fixture_address", self.lib), ((2, "p"),))
            for args in ((), (1,)):
                with self.assertRaisesRegex(TypeError, f"^{T.__name__} 'out' parameter must be passed as default value$"):
                    out(*args)
        address = c.CFUNCTYPE(c.c_size_t, c.c_void_p)(("fixture_address", self.lib), ((2, "p", c.c_void_p(0x1234)),))
        self.assertEqual(address(), 0x1234)
        second = c.CFUNCTYPE(c.c_size_t, c.c_void_p, c.c_void_p)(("fixture_address", self.lib), ((1, "a"), (2, "p")))
        # Slots are bound in order: a missing input before it is reported first.
        with self.assertRaisesRegex(TypeError, "^required argument 'a' missing$"):
            second()
        with self.assertRaisesRegex(TypeError, "^c_void_p 'out' parameter must be passed as default value$"):
            second(1, 2)

    def test_input_parameter_accepts_as_parameter(self):
        echo = c.CFUNCTYPE(c.c_int32, c.c_int32)(("fixture_scalar_i32", self.lib), ((1, "x"),))
        self.assertEqual(echo(IntAdapter()), 77)

    def test_unsupported_flag_combinations_are_rejected(self):
        proto = c.CFUNCTYPE(c.c_size_t, c.c_size_t)
        for flag in (4, 6, 7, 12, -1):
            with self.assertRaisesRegex(TypeError, f"^paramflag value {flag} not supported$"):
                proto(("fixture_echo_size_t", self.lib), ((flag, "v"),))
        for flag in (0, 8, 9):
            self.assertEqual(proto(("fixture_echo_size_t", self.lib), ((flag, "v"),))(3), 3)

    def test_lcid_parameter_takes_its_default(self):
        proto = c.CFUNCTYPE(c.c_size_t, c.c_size_t)
        with_default = proto(("fixture_echo_size_t", self.lib), ((5, "v", 7),))
        self.assertEqual(with_default(), 7)
        with self.assertRaisesRegex(TypeError, r"^call takes exactly 0 arguments \(1 given\)$"):
            with_default(3)
        self.assertEqual(proto(("fixture_echo_size_t", self.lib), ((5, "v"),))(), 0)

    def test_malformed_paramflags_are_rejected(self):
        proto = c.CFUNCTYPE(c.c_size_t, c.c_size_t)
        for item in ((), ("1", "v"), (1, 5), (1, "v", 1, 2), (1.5, "v"), 1):
            with self.assertRaisesRegex(TypeError, r"^paramflags must be a sequence of \(int \[,string \[,value\]\]\) tuples$"):
                proto(("fixture_echo_size_t", self.lib), (item,))
        with self.assertRaisesRegex(ValueError, "^paramflags must have the same length as argtypes$"):
            proto(("fixture_echo_size_t", self.lib), ((1, "v"), (1, "w")))
        self.assertEqual(proto(("fixture_echo_size_t", self.lib), ((1, None),))(4), 4)


if __name__ == "__main__":
    unittest.main()
