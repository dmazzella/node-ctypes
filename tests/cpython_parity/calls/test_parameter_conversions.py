"""
Argument conversion: Python type names in conversion errors, from_param of
array, pointer and string pointer types and the call conversions that follow
it, arguments without argtypes, scalar, structure and pointer parameters.
"""

import ctypes as c
import sys
import unittest

from .._support import FIXTURE, SKIP_WINDOWS_ARM64_VARIADIC_FP


class Adapter:
    def __init__(self, value):
        self._as_parameter_ = value


class Point(c.Structure):
    _fields_ = [("x", c.c_int32), ("y", c.c_int32)]


class BitPoint(c.Structure):
    _fields_ = [("x", c.c_int32, 3), ("y", c.c_int32)]


class IntOrDouble(c.Union):
    _fields_ = [("x", c.c_int32), ("d", c.c_double)]


class Doubles5(c.Structure):
    _fields_ = [("values", c.c_double * 5)]


def doubles5():
    value = Doubles5()
    for i in range(5):
        value.values[i] = i + 1
    return value


class TestParameterConversions(unittest.TestCase):
    def setUp(self):
        self.lib = c.CDLL(str(FIXTURE))

    def prototype(self, name, restype, argtype):
        return c.CFUNCTYPE(restype, argtype)((name, self.lib))

    def test_scalar_argument_type_names(self):
        callback = c.CFUNCTYPE(c.c_int32)(lambda: 1)
        i32 = self.prototype("fixture_scalar_i32", c.c_int32, c.c_int32)
        for value, name in (
            ({}, "dict"),
            ([1], "list"),
            (b"ab", "bytes"),
            (lambda: 1, "function"),
            (callback, "CFunctionType"),
            (self.lib.fixture_address, "_FuncPtr"),
            ((c.c_double * 2)(), "c_double_Array_2"),
        ):
            with self.assertRaises(c.ArgumentError) as cm:
                i32(value)
            self.assertEqual(str(cm.exception), f"argument 1: TypeError: '{name}' object cannot be interpreted as an integer")
        double = self.prototype("fixture_scalar_double", c.c_double, c.c_double)
        char = self.prototype("fixture_scalar_char", c.c_char, c.c_char)
        for value, name in (({}, "dict"), ([1], "list")):
            with self.assertRaises(c.ArgumentError) as cm:
                double(value)
            self.assertEqual(str(cm.exception), f"argument 1: TypeError: must be real number, not {name}")
            with self.assertRaises(c.ArgumentError) as cm:
                char(value)
            self.assertEqual(
                str(cm.exception),
                f"argument 1: TypeError: one character bytes, bytearray, or an integer in range(256) expected, not {name}",
            )

    def test_array_argument_type_names(self):
        by_array = self.prototype("fixture_address", c.c_size_t, c.c_double * 3)
        for value, name in (
            ("s", "str"),
            (1.5, "float"),
            (None, "NoneType"),
            ({}, "dict"),
            ([1.0], "list"),
            ((c.c_double * 2)(), "c_double_Array_2"),
            (c.byref(c.c_float(1)), "pointer to c_float"),
        ):
            with self.assertRaises(c.ArgumentError) as cm:
                by_array(value)
            self.assertEqual(str(cm.exception), f"argument 1: TypeError: expected c_double_Array_3 instance instead of {name}")

    def test_array_and_pointer_from_param(self):
        chars = c.c_char * 3
        doubles = c.c_double * 3
        self.assertIsNotNone(chars.from_param(c.create_string_buffer(3)))
        with self.assertRaises(TypeError) as cm:
            chars.from_param(c.create_string_buffer(4))
        self.assertEqual(str(cm.exception), "expected c_char_Array_3 instance instead of c_char_Array_4")
        self.assertIsNotNone(doubles.from_param(c.byref(c.c_double(1))))
        self.assertIsNotNone(doubles.from_param(Adapter(c.byref(c.c_double(1)))))
        with self.assertRaises(TypeError) as cm:
            doubles.from_param(c.byref(c.c_float(1)))
        self.assertEqual(str(cm.exception), "expected c_double_Array_3 instance instead of pointer to c_float")
        self.assertIsNotNone(c.c_void_p.from_param(c.CFUNCTYPE(c.c_int32)(lambda: 1)))
        with self.assertRaises(TypeError) as cm:
            c.CFUNCTYPE(c.c_int32).from_param(lambda: 1)
        self.assertEqual(str(cm.exception), "expected CFunctionType instance instead of function")

        char_pointer = c.POINTER(c.c_char)
        self.assertIsNotNone(char_pointer.from_param(b"ab"))
        self.assertIsNotNone(char_pointer.from_param(c.c_char_p(b"ab")))
        self.assertIsNotNone(char_pointer.from_param(c.byref(c.c_char(b"a"))))
        self.assertIsNotNone(c.c_char_p.from_param(c.byref(c.c_char(b"a"))))
        for value, name in ((5, "int"), (c.c_char(b"a"), "c_char"), ({}, "dict"), ([1], "list")):
            with self.assertRaises(TypeError) as cm:
                char_pointer.from_param(value)
            self.assertEqual(str(cm.exception), f"'{name}' object cannot be interpreted as ctypes.c_char_p")
            if name != "c_char":
                with self.assertRaises(TypeError) as cm:
                    c.c_char_p.from_param(value)
                self.assertEqual(str(cm.exception), f"'{name}' object cannot be interpreted as ctypes.c_char_p")

        double_pointer = c.POINTER(c.c_double)
        self.assertIsNotNone(double_pointer.from_param(Adapter(c.pointer(c.c_double(1)))))
        self.assertIsNotNone(double_pointer.from_param(Adapter(c.byref(c.c_double(1)))))
        for value, message in (
            (Adapter(doubles()), "expected LP_c_double instance instead of c_double_Array_3"),
            (Adapter(5), "expected LP_c_double instance instead of int"),
            (Adapter(None), "expected LP_c_double instance instead of NoneType"),
            (c.byref(c.c_float(1)), "expected LP_c_double instance instead of pointer to c_float"),
        ):
            with self.assertRaises(TypeError) as cm:
                double_pointer.from_param(value)
            self.assertEqual(str(cm.exception), message)

    def test_call_arguments_follow_from_param(self):
        by_chars = self.prototype("fixture_address", c.c_size_t, c.c_char * 3)
        buffer = c.create_string_buffer(3)
        self.assertEqual(by_chars(buffer), c.addressof(buffer))
        with self.assertRaises(c.ArgumentError) as cm:
            by_chars(c.create_string_buffer(4))
        self.assertEqual(str(cm.exception), "argument 1: TypeError: expected c_char_Array_3 instance instead of c_char_Array_4")

        by_doubles = self.prototype("fixture_address", c.c_size_t, c.c_double * 3)
        value = c.c_double(1)
        self.assertEqual(by_doubles(c.byref(value)), c.addressof(value))
        with self.assertRaises(c.ArgumentError) as cm:
            by_doubles(c.byref(c.c_float(1)))
        self.assertEqual(str(cm.exception), "argument 1: TypeError: expected c_double_Array_3 instance instead of pointer to c_float")

        by_char_pointer = self.prototype("fixture_address", c.c_size_t, c.POINTER(c.c_char))
        char = c.c_char(b"a")
        self.assertEqual(by_char_pointer(c.byref(char)), c.addressof(char))
        for value, name in ((c.c_char(b"a"), "c_char"), (5, "int"), (c.c_wchar_p("a"), "c_wchar_p")):
            with self.assertRaises(c.ArgumentError) as cm:
                by_char_pointer(value)
            self.assertEqual(str(cm.exception), f"argument 1: TypeError: '{name}' object cannot be interpreted as ctypes.c_char_p")

        by_string = self.prototype("fixture_address", c.c_size_t, c.c_char_p)
        self.assertEqual(by_string(c.byref(char)), c.addressof(char))

        by_address = self.prototype("fixture_address", c.c_size_t, c.c_void_p)
        callback = c.CFUNCTYPE(c.c_int32)(lambda: 1)
        self.assertEqual(by_address(callback), c.cast(callback, c.c_void_p).value)


class TestUntypedArguments(unittest.TestCase):
    def setUp(self):
        self.lib = c.CDLL(str(FIXTURE))

    def test_str_is_passed_as_wide_string(self):
        wide = self.lib.fixture_wstring_length
        wide.restype = c.c_size_t
        narrow = self.lib.fixture_string_length
        narrow.restype = c.c_size_t
        self.assertEqual(wide("abc\u6c34"), 4)
        # A char * reads the wchar_t data: the first unit stops at its zero high byte.
        self.assertEqual(narrow("abc"), 1)
        self.assertEqual(narrow(b"abc"), 3)

    def test_int_is_passed_as_c_int(self):
        f = self.lib.fixture_scalar_i32
        f.restype = c.c_int32
        self.assertEqual(f(-7), -7)
        self.assertEqual(f(2**31), -(2**31))
        self.assertEqual(f(-(2**31)), -(2**31))
        self.assertEqual(f(True), 1)

    def test_int_outside_c_long_overflows(self):
        f = self.lib.fixture_scalar_i32
        f.restype = c.c_int32
        long_bits = 8 * c.sizeof(c.c_long)
        for value in (2**long_bits, -(2 ** (long_bits - 1)) - 1, 2**64):
            with self.assertRaisesRegex(c.ArgumentError, r"^argument 1: OverflowError: int too long to convert$"):
                f(value)

    def test_float_is_rejected(self):
        f = self.lib.fixture_scalar_i32
        f.restype = c.c_int32
        for value in (2.5, float("nan"), float("inf")):
            with self.assertRaisesRegex(c.ArgumentError, r"^argument 1: TypeError: Don't know how to convert parameter 1$"):
                f(value)

    @SKIP_WINDOWS_ARM64_VARIADIC_FP
    def test_variadic_float_requires_c_double(self):
        f = self.lib.fixture_variadic_double_sum
        f.argtypes = [c.c_int32]
        f.restype = c.c_double
        self.assertEqual(f(2, c.c_double(1.5), c.c_double(2.25)), 3.75)
        with self.assertRaisesRegex(c.ArgumentError, r"^argument 2: TypeError: Don't know how to convert parameter 2$"):
            f(2, 1.5, 2.25)

    def test_variadic_unconvertible_object_is_rejected(self):
        f = self.lib.fixture_variadic_double_sum
        f.argtypes = [c.c_int32]
        f.restype = c.c_double
        with self.assertRaisesRegex(c.ArgumentError, r"^argument 2: TypeError: Don't know how to convert parameter 2$"):
            f(1, {})

    def test_structure_is_passed_by_value(self):
        f = self.lib.fixture_point_sum
        f.restype = c.c_int32
        self.assertEqual(f(Point(3, 4)), 7)
        self.assertEqual(f(BitPoint(3, 4)), 7)
        # A union passes its own layout: x, then the zero bytes of the double.
        self.assertEqual(f(IntOrDouble(5)), 5)
        self.assertEqual(f(Adapter(Point(3, 4))), 7)

    def test_large_structure_is_passed_by_value(self):
        f = self.lib.fixture_hfa_f64_5_sum
        f.restype = c.c_double
        self.assertEqual(f(doubles5()), 55.0)

    def test_array_and_byref_are_passed_as_pointers(self):
        f = self.lib.fixture_address
        f.restype = c.c_size_t
        array = (c.c_int32 * 2)()
        self.assertEqual(f(array), c.addressof(array))
        point = Point(3, 4)
        self.assertEqual(f(c.byref(point)), c.addressof(point))

    def test_variadic_structures_are_passed_by_value(self):
        f = self.lib.fixture_variadic_point_sum
        f.argtypes = [c.c_int32]
        f.restype = c.c_int32
        self.assertEqual(f(2, Point(1, 2), Point(3, 4)), 12 + 2 * 34)
        self.assertEqual(f(2, BitPoint(1, 2), IntOrDouble(5)), 12 + 2 * 50)

    def test_variadic_large_structure_is_passed_by_value(self):
        f = self.lib.fixture_variadic_large_sum
        f.argtypes = [c.c_int32]
        f.restype = c.c_double
        value = doubles5()
        self.assertEqual(f(2, 1, value, 2, value), 165.0)

    @SKIP_WINDOWS_ARM64_VARIADIC_FP
    def test_variadic_extras_after_pointer_and_integer_parameters(self):
        f = self.lib.fixture_pointer_variadic
        f.argtypes = [c.c_void_p, c.c_int32]
        f.restype = c.c_double
        self.assertEqual(f(None, 1, c.c_double(2.0)), 2.0)
        self.assertEqual(f(None, 0, 7), 7.0)
        self.assertEqual(f(c.create_string_buffer(4), 1, c.c_double(0.5)), 1000.5)
        self.assertEqual(f(None, 2, Point(3, 4)), 34.0)
        self.assertEqual(f(None, 0, 7), 7.0)
        # The extra argument types of a call do not apply to the next one.
        f(None, 2, Point(3, 4))
        f.errcheck = lambda result, func, args: result
        self.assertEqual(f(None, 0, 7), 7.0)
        self.assertEqual(f(None, 1, c.c_double(2.0)), 2.0)
        self.assertEqual(f(None, 0, 7), 7.0)


class TestScalarParameters(unittest.TestCase):
    def setUp(self):
        self.lib = c.CDLL(str(FIXTURE))

    def test_c_bool_treats_nan_as_true(self):
        f = self.lib.fixture_scalar_bool
        f.argtypes = [c.c_bool]
        f.restype = c.c_bool
        self.assertIs(f(float("nan")), True)
        self.assertIs(f(0.5), True)
        self.assertIs(f(0.0), False)
        self.assertIs(f(-0.0), False)

    def test_c_bool_reads_instance_bytes(self):
        f = self.lib.fixture_scalar_bool
        f.argtypes = [c.c_bool]
        f.restype = c.c_bool
        self.assertIs(f(c.c_double(-0.0)), True)
        self.assertIs(f(c.c_char(0)), False)

    def test_c_void_p_passes_str_as_wide_string(self):
        wide = self.lib.fixture_wstring_length
        wide.argtypes = [c.c_void_p]
        wide.restype = c.c_size_t
        self.assertEqual(wide("h\u00e9llo"), 5)
        narrow = self.lib.fixture_string_length
        narrow.argtypes = [c.c_void_p]
        narrow.restype = c.c_size_t
        self.assertEqual(narrow(b"abc"), 3)

    def test_c_void_p_masks_negative_int(self):
        f = self.lib.fixture_address
        f.argtypes = [c.c_void_p]
        f.restype = c.c_size_t
        self.assertEqual(f(-1), 2 ** (8 * c.sizeof(c.c_void_p)) - 1)

    def test_bytes_are_nul_terminated_and_never_null(self):
        length = self.lib.fixture_string_length
        length.argtypes = [c.c_char_p]
        length.restype = c.c_size_t
        self.assertEqual(length(b"ab"), 2)
        self.assertEqual(length(b""), 0)
        echo = self.lib.fixture_echo_pointer
        echo.argtypes = [c.c_char_p]
        echo.restype = c.c_char_p
        self.assertEqual(echo(b""), b"")
        address = self.lib.fixture_address
        address.argtypes = [c.c_void_p]
        address.restype = c.c_size_t
        self.assertNotEqual(address(b""), 0)
        untyped = c.CDLL(str(FIXTURE)).fixture_address
        untyped.restype = c.c_size_t
        self.assertNotEqual(untyped(b""), 0)

    def test_from_param_bytes_are_nul_terminated(self):
        class Text(c.c_char_p):
            @classmethod
            def from_param(cls, value):
                return value
        length = self.lib.fixture_string_length
        length.argtypes = [Text]
        length.restype = c.c_size_t
        # Python bytes always end with a NUL after their data.
        self.assertEqual(length(b"abc"), 3)
        self.assertEqual(length(b""), 0)
        echo = self.lib.fixture_echo_pointer
        echo.argtypes = [Text]
        echo.restype = c.c_char_p
        self.assertEqual(echo(b"abc"), b"abc")

    @unittest.skipUnless(sys.platform == "win32", "c_long is c_int32 only where long is 32-bit")
    def test_c_long_parameters_accept_32_bit_instances(self):
        f = self.lib.fixture_scalar_i32
        f.argtypes = [c.c_long]
        f.restype = c.c_int32
        self.assertEqual(f(c.c_int32(19)), 19)
        g = self.lib.fixture_address
        g.argtypes = [c.POINTER(c.c_ulong)]
        g.restype = c.c_size_t
        u = c.c_uint32(1)
        self.assertEqual(g(u), c.addressof(u))

    def test_other_c_data_is_rejected_by_the_declared_scalar_type(self):
        f = self.lib.fixture_scalar_i32
        f.argtypes = [c.c_int32]
        f.restype = c.c_int32
        for value in (c.c_int16(5), c.c_uint64(5), Point(1, 2), c.pointer(c.c_int32()), c.POINTER(c.c_int32)()):
            with self.assertRaisesRegex(c.ArgumentError, r"^argument 1: TypeError: '\w+' object cannot be interpreted as an integer$"):
                f(value)
        g = self.lib.fixture_scalar_i64
        g.argtypes = [c.c_int64]
        g.restype = c.c_int64
        with self.assertRaisesRegex(c.ArgumentError, r"^argument 1: TypeError: 'Point' object cannot be interpreted as an integer$"):
            g(Point(1, 2))
        d = self.lib.fixture_scalar_double
        d.argtypes = [c.c_double]
        d.restype = c.c_double
        with self.assertRaisesRegex(c.ArgumentError, r"^argument 1: TypeError: must be real number, not c_\w+$"):
            d(c.c_int32(5))
        ch = self.lib.fixture_scalar_char
        ch.argtypes = [c.c_char]
        ch.restype = c.c_char
        with self.assertRaisesRegex(c.ArgumentError, r"^argument 1: TypeError: one character bytes, bytearray, or an integer in range\(256\) expected, not ctypes\.c_double$"):
            ch(c.c_double(1))
        with self.assertRaisesRegex(c.ArgumentError, r"^argument 1: TypeError: one character bytes, bytearray, or an integer in range\(256\) expected, not (\w+\.)*Point$"):
            ch(Point(1, 2))

    def test_c_void_p_subclass_takes_only_its_own_c_void_p_instances(self):
        class Handle(c.c_void_p):
            pass

        f = self.lib.fixture_address
        f.argtypes = [Handle]
        f.restype = c.c_size_t
        self.assertEqual(f(Handle(16)), 16)
        self.assertNotEqual(f(c.c_char_p(b"x")), 0)
        with self.assertRaisesRegex(c.ArgumentError, r"^argument 1: TypeError: 'c_void_p' object cannot be interpreted as ctypes\.c_void_p$"):
            f(c.c_void_p(16))

    def test_c_bool_takes_the_truth_of_the_object_not_its_as_parameter(self):
        f = self.lib.fixture_scalar_bool
        f.argtypes = [c.c_bool]
        f.restype = c.c_bool
        self.assertIs(f(Adapter(None)), True)
        self.assertIs(f(Adapter(0)), True)

    def test_c_char_takes_an_integer_in_range_256(self):
        f = self.lib.fixture_scalar_char
        f.argtypes = [c.c_char]
        f.restype = c.c_char
        self.assertEqual(f(65), b"A")
        for value in (256, -1, 2**100):
            with self.assertRaisesRegex(c.ArgumentError, r"^argument 1: TypeError: integer not in range\(256\)$"):
                f(value)

    def test_too_few_arguments(self):
        f = self.lib.fixture_scalar_i32
        f.argtypes = [c.c_int32]
        with self.assertRaisesRegex(TypeError, r"^this function takes at least 1 argument \(0 given\)$"):
            f()
        g = self.lib.fixture_divmod_pair
        g.argtypes = [c.c_int32, c.c_int32, c.c_void_p, c.c_void_p]
        with self.assertRaisesRegex(TypeError, r"^this function takes at least 4 arguments \(1 given\)$"):
            g(1)

    def test_function_pointer_without_argtypes_is_passed_as_its_address(self):
        callback = c.CFUNCTYPE(c.c_int32)(lambda: 0)
        f = c.CDLL(str(FIXTURE)).fixture_address
        f.restype = c.c_size_t
        self.assertEqual(f(callback), c.cast(callback, c.c_void_p).value)
        target = self.lib.fixture_scalar_i32
        self.assertEqual(f(target), c.cast(target, c.c_void_p).value)

    def test_str_without_argtypes_cannot_hold_a_nul(self):
        f = c.CDLL(str(FIXTURE)).fixture_wstring_length
        f.restype = c.c_size_t
        self.assertEqual(f("ab"), 2)
        with self.assertRaisesRegex(c.ArgumentError, r"^argument 1: ValueError: embedded null character$"):
            f("a\0b")

    @unittest.skipUnless(sys.platform == "win32", "c_long is c_int32 only where long is 32-bit")
    def test_c_long_array_parameter_accepts_the_c_int_array(self):
        f = self.lib.fixture_address
        f.argtypes = [c.c_long * 3]
        f.restype = c.c_size_t
        a = (c.c_int32 * 3)()
        self.assertEqual(f(a), c.addressof(a))
        with self.assertRaisesRegex(c.ArgumentError, r"^argument 1: TypeError: expected c_\w+_Array_3 instance instead of c_\w+_Array_2$"):
            f((c.c_int32 * 2)())


class TestStructureParameters(unittest.TestCase):
    def test_by_value_structure_rejects_other_objects(self):
        f = c.CDLL(str(FIXTURE)).fixture_point_sum
        f.argtypes = [Point]
        f.restype = c.c_int32
        self.assertEqual(f(Point(3, 4)), 7)
        for value, kind in (
            (bytes([3, 0, 0, 0, 4, 0, 0, 0]), "bytes"),
            ("s", "str"),
            ([3, 4], "list"),
            (lambda x: x, "function"),
            (5, "int"),
            (None, "NoneType"),
            (c.c_int32(3), r"c_\w+"),
            ((c.c_int32 * 2)(), r"c_\w+_Array_2"),
        ):
            with self.assertRaisesRegex(c.ArgumentError, f"^argument 1: TypeError: expected Point instance instead of {kind}$"):
                f(value)


class TestPointerParameters(unittest.TestCase):
    def setUp(self):
        self.lib = c.CDLL(str(FIXTURE))

    def test_pointer_to_pointer_parameter_passes_pointer_by_reference(self):
        f = self.lib.fixture_point_to_static
        f.argtypes = [c.POINTER(c.POINTER(c.c_int32))]
        f.restype = None
        x = c.c_int32(5)
        q = c.pointer(x)
        f(q)
        self.assertEqual(q.contents.value, 42)
        self.assertEqual(x.value, 5)
        slot = c.pointer(x)
        alias = c.POINTER(c.c_int32).from_address(c.addressof(slot))
        f(alias)
        self.assertEqual(slot.contents.value, 42)
        self.assertEqual(alias.contents.value, 42)
        self.assertEqual(x.value, 5)

    def test_pointer_to_pointer_parameter_names_rejected_type(self):
        f = self.lib.fixture_point_to_static
        f.argtypes = [c.POINTER(c.POINTER(c.c_int32))]
        f.restype = None
        with self.assertRaisesRegex(c.ArgumentError, r"^argument 1: TypeError: expected LP_LP_c_\w+ instance instead of c_double$"):
            f(c.c_double(1))

    def test_pointer_from_param_accepts_pointers_arrays_and_instances(self):
        P = c.POINTER(c.c_int32)
        self.assertIsNone(P.from_param(None))
        p = c.pointer(c.c_int32(1))
        self.assertIs(P.from_param(p), p)
        a = (c.c_int32 * 2)()
        self.assertIs(P.from_param(a), a)
        self.assertIsNotNone(P.from_param(c.c_int32(3)))
        for value in (c.c_double(1), 5, c.create_string_buffer(4)):
            with self.assertRaisesRegex(TypeError, r"expected LP_c_\w+ instance instead of"):
                P.from_param(value)
        self.assertIsNotNone(c.POINTER(c.c_char).from_param(c.create_string_buffer(4)))

    def test_pointer_parameter_rejects_byte_swapped_target(self):
        f = self.lib.fixture_address
        f.argtypes = [c.POINTER(c.c_int32)]
        f.restype = c.c_size_t
        with self.assertRaises(c.ArgumentError):
            f(c.byref(c.c_int32.__ctype_be__(5)))

    def test_function_pointer_parameter_requires_a_prototype_instance(self):
        proto = c.CFUNCTYPE(c.c_int32)
        f = self.lib.fixture_address
        f.argtypes = [proto]
        f.restype = c.c_size_t
        callback = proto(lambda: 0)
        self.assertEqual(f(callback), c.cast(callback, c.c_void_p).value)
        rejected = (
            (None, "NoneType"),
            (5, "int"),
            (c.c_int32(5), r"c_\w+"),
            ((c.c_int32 * 2)(), r"c_\w+_Array_2"),
            (c.pointer(c.c_int32()), r"LP_c_\w+"),
            (c.c_void_p(5), "c_void_p"),
            (c.CFUNCTYPE(c.c_int32, c.c_int32)(lambda x: 0), "CFunctionType"),
        )
        for value, name in rejected:
            with self.assertRaisesRegex(c.ArgumentError, f"^argument 1: TypeError: expected CFunctionType instance instead of {name}$"):
                f(value)

    def test_none_as_parameter_is_null_only_for_character_pointers(self):
        class NullAdapter:
            _as_parameter_ = None

        f = self.lib.fixture_address
        f.restype = c.c_size_t
        for T in (c.POINTER(c.c_char), c.POINTER(c.c_wchar)):
            f.argtypes = [T]
            self.assertEqual(f(NullAdapter()), 0)
        f.argtypes = [c.POINTER(c.c_int32)]
        with self.assertRaisesRegex(c.ArgumentError, r"^argument 1: TypeError: expected LP_c_\w+ instance instead of NoneType$"):
            f(NullAdapter())

    def test_function_pointer_is_not_a_data_pointer(self):
        callback = c.CFUNCTYPE(c.c_int32)(lambda: 0)
        f = self.lib.fixture_address
        f.restype = c.c_size_t
        f.argtypes = [c.POINTER(c.c_int32)]
        with self.assertRaisesRegex(c.ArgumentError, r"^argument 1: TypeError: expected LP_c_\w+ instance instead of CFunctionType$"):
            f(callback)
        for T, name in ((c.c_char_p, "c_char_p"), (c.c_wchar_p, "c_wchar_p"), (c.POINTER(c.c_char), "c_char_p")):
            f.argtypes = [T]
            with self.assertRaisesRegex(c.ArgumentError, rf"^argument 1: TypeError: 'CFunctionType' object cannot be interpreted as ctypes\.{name}$"):
                f(callback)


if __name__ == "__main__":
    unittest.main()
