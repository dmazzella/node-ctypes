"""CFUNCTYPE callbacks, using the same qsort signatures and vectors in JS."""

import ctypes as c
import sys
import unittest

from .._support import FIXTURE, LIBC


class TestCallbacks(unittest.TestCase):
    def setUp(self):
        self.libc = c.CDLL(LIBC)

    def test_bool_result_truth(self):
        # bool_set: the truth value of the result object, without _as_parameter_.
        class AsParameter:
            _as_parameter_ = 0

        def result(value):
            return c.CFUNCTYPE(c.c_bool)(lambda: value)()

        self.assertIs(result([]), False)
        self.assertIs(result(b""), False)
        self.assertIs(result([0]), True)
        self.assertIs(result(AsParameter()), True)
        self.assertIs(result(c.c_int(0)), False)
        self.assertIs(result(c.c_int(2)), True)

    def test_qsort_callback(self):
        values = (c.c_int * 5)(5, 2, 8, 1, 9)
        compare_type = c.CFUNCTYPE(c.c_int, c.c_void_p, c.c_void_p)
        compare = compare_type(
            lambda first, second: c.cast(first, c.POINTER(c.c_int)).contents.value
            - c.cast(second, c.POINTER(c.c_int)).contents.value
        )
        qsort = self.libc.qsort
        qsort.argtypes = [c.c_void_p, c.c_size_t, c.c_size_t, c.c_void_p]
        qsort.restype = None
        qsort(values, 5, c.sizeof(c.c_int), compare)
        self.assertEqual(list(values), [1, 2, 5, 8, 9])

    def test_qsort_reverse_callback(self):
        values = (c.c_int * 4)(3, 1, 4, 2)
        compare_type = c.CFUNCTYPE(c.c_int, c.c_void_p, c.c_void_p)
        compare = compare_type(
            lambda first, second: c.cast(second, c.POINTER(c.c_int)).contents.value
            - c.cast(first, c.POINTER(c.c_int)).contents.value
        )
        qsort = self.libc.qsort
        qsort.argtypes = [c.c_void_p, c.c_size_t, c.c_size_t, c.c_void_p]
        qsort.restype = None
        qsort(values, 4, c.sizeof(c.c_int), compare)
        self.assertEqual(list(values), [4, 3, 2, 1])

    def test_qsort_float_callback(self):
        values = (c.c_float * 3)(3.14, 1.41, 2.71)
        compare_type = c.CFUNCTYPE(c.c_int, c.c_void_p, c.c_void_p)

        def compare(first, second):
            first_value = c.cast(first, c.POINTER(c.c_float)).contents.value
            second_value = c.cast(second, c.POINTER(c.c_float)).contents.value
            return (first_value > second_value) - (first_value < second_value)

        callback = compare_type(compare)
        qsort = self.libc.qsort
        qsort.argtypes = [c.c_void_p, c.c_size_t, c.c_size_t, c.c_void_p]
        qsort.restype = None
        qsort(values, 3, c.sizeof(c.c_float), callback)
        for actual, expected in zip(values, [1.41, 2.71, 3.14]):
            self.assertLess(abs(actual - expected), 0.0005)

    def test_callback_properties(self):
        callback = c.CFUNCTYPE(c.c_int, c.c_void_p, c.c_void_p)(lambda first, second: 0)
        self.assertTrue(callable(callback))
        self.assertEqual(callback(None, None), 0)
        self.assertTrue(c.cast(callback, c.c_void_p).value)

    def test_aggregate_callback_constructs_before_copying_c_fields(self):
        lib = c.CDLL(str(FIXTURE))
        words = c.c_int32 * 2
        for base in (c.Structure, c.Union):
            initialized, received = [], []

            class Record(base):
                _fields_ = (
                    [("x", c.c_int32), ("y", c.c_int32)]
                    if base is c.Structure
                    else [("scalar", c.c_int64), ("values", words)]
                )

                def __init__(self, *args):
                    view = words.from_buffer(self)
                    initialized.append((self, len(args), tuple(view), view))
                    view[0] = 90

            def handle(record):
                received.append(record)
                return (
                    record.x + record.y if base is c.Structure else sum(record.values)
                )

            prototype = c.CFUNCTYPE(c.c_int32, Record)
            callback = prototype(handle)
            if base is c.Structure:
                invoke = lib.fixture_point_callback
                invoke.argtypes = [prototype, c.c_int32, c.c_int32]
                invoke.restype = c.c_int32
                result = invoke(callback, 3, 4)
            else:
                make = lib.fixture_return_union_make
                make.argtypes = [c.c_int32, c.c_int32]
                make.restype = Record
                result = callback(make(3, 4))

            self.assertEqual(result, 7)
            self.assertEqual(len(initialized), 1)
            obj, argc, before, view = initialized[0]
            self.assertEqual((argc, before), (0, (0, 0)))
            self.assertIs(received[0], obj)
            self.assertEqual(tuple(view), (3, 4))
            view[1] = 12
            self.assertEqual(obj.y if base is c.Structure else obj.values[1], 12)

    def test_callback_ignores_instance_call_attribute(self):
        # The callable is invoked through its type (tp_call), not an attribute.
        def add(first, second):
            return first + second

        add.__call__ = lambda *args: 99
        callback = c.CFUNCTYPE(c.c_int, c.c_int, c.c_int)(add)
        self.assertEqual(callback(3, 4), 7)

    def test_function_pointer_ignores_as_parameter_attribute(self):
        callback = c.CFUNCTYPE(c.c_int, c.c_int, c.c_int)(lambda first, second: first + second)
        address = c.cast(callback, c.c_void_p).value
        callback._as_parameter_ = 0x1234
        # memmove(dst, src, 0) copies nothing and returns dst.
        memmove = self.libc.memmove
        memmove.argtypes = [c.c_void_p, c.c_void_p, c.c_size_t]
        memmove.restype = c.c_void_p
        self.assertEqual(memmove(callback, None, 0), address)
        self.assertEqual(callback(3, 4), 7)

    def test_callback_two_by_value_aggregates(self):
        lib = c.CDLL(str(FIXTURE))

        class Bytes33(c.Structure):
            _fields_ = [("values", c.c_uint8 * 33)]

        cb_type = c.CFUNCTYPE(c.c_int32, Bytes33, Bytes33, c.c_void_p)
        seen = []

        def handle(first, second, raw_ptr):
            first.values[0] = 99
            seen.append((first.values[0], second.values[0], second.values[32], raw_ptr != 0))
            return first.values[0] + second.values[0] + second.values[32]

        cb = cb_type(handle)
        invoke = lib.fixture_callback_large_alias
        invoke.argtypes = [cb_type, c.c_uint8]
        invoke.restype = c.c_int32
        self.assertEqual(invoke(cb, 10), 99 + 10 + 42)
        self.assertEqual(seen, [(99, 10, 42, True)])

    def test_pointer_result_types_are_rejected(self):
        for restype in (c.POINTER(c.c_int32), c.CFUNCTYPE(c.c_int32)):
            with self.assertRaisesRegex(TypeError, "^invalid result type for callback function$"):
                c.CFUNCTYPE(restype)(lambda: None)

    def test_char_p_result_rejects_char_array(self):
        lib = c.CDLL(str(FIXTURE))
        f = lib.fixture_callback_string
        f.argtypes = [c.c_void_p, c.c_char_p]
        f.restype = c.c_void_p
        CB = c.CFUNCTYPE(c.c_char_p, c.c_char_p)
        # The conversion error is reported as unraisable and C never receives the
        # array address; the C result itself is unspecified.
        errors = []
        cb = CB(lambda value: c.create_string_buffer(b"A"))
        previous = sys.unraisablehook
        sys.unraisablehook = lambda unraisable: errors.append(str(unraisable.exc_value))
        try:
            f(cb, b"in")
        finally:
            sys.unraisablehook = previous
        self.assertEqual(errors, ["bytes or integer address expected instead of c_char_Array_2 instance"])

    def collect_result_errors(self, calls):
        # Callback result conversion errors are unraisable: collect their messages.
        errors = []
        previous = sys.unraisablehook
        sys.unraisablehook = lambda unraisable: errors.append(str(unraisable.exc_value))
        try:
            results = [call() for call in calls]
        finally:
            sys.unraisablehook = previous
        return results, errors

    def test_simple_results_convert_c_data_as_other_objects(self):
        results, errors = self.collect_result_errors(
            [
                c.CFUNCTYPE(c.c_int32)(lambda: c.c_int32(3)),
                c.CFUNCTYPE(c.c_double)(lambda: c.c_int32(3)),
                c.CFUNCTYPE(c.c_char)(lambda: c.c_char(b"a")),
                c.CFUNCTYPE(c.c_char)(lambda: 300),
                c.CFUNCTYPE(c.c_bool)(lambda: c.c_int32(2)),
                c.CFUNCTYPE(c.c_bool)(lambda: c.c_int32(0)),
                c.CFUNCTYPE(c.c_char)(lambda: 65),
            ]
        )
        self.assertEqual(results[4:], [True, False, b"A"])
        self.assertEqual(len(errors), 4)
        self.assertRegex(errors[0], "^'c_[a-z0-9]+' object cannot be interpreted as an integer$")
        self.assertRegex(errors[1], "^must be real number, not c_[a-z0-9]+$")
        self.assertEqual(errors[2:], ["one character bytes, bytearray, or an integer in range(256) expected, not ctypes.c_char", "integer not in range(256)"])

    def test_wchar_result_rejects_numbers(self):
        # The result of a failed conversion is not set: with a 4-byte wchar_t,
        # reading it may raise ValueError, so only the errors are compared.
        def ignore_result(callback):
            def call():
                try:
                    return callback()
                except ValueError:
                    return None

            return call

        results, errors = self.collect_result_errors(
            [
                ignore_result(c.CFUNCTYPE(c.c_wchar)(lambda: 65)),
                ignore_result(c.CFUNCTYPE(c.c_wchar)(lambda: 1.5)),
                c.CFUNCTYPE(c.c_wchar)(lambda: "Z"),
            ]
        )
        self.assertEqual(results[2], "Z")
        self.assertEqual(errors, ["a unicode character expected, not instance of int", "a unicode character expected, not instance of float"])

    def test_pointer_results_take_integer_addresses(self):
        value = c.c_int32(5)

        def address_of(restype, result):
            callback = c.CFUNCTYPE(restype)(lambda: result)
            return lambda: c.CFUNCTYPE(c.c_void_p)(c.cast(callback, c.c_void_p).value)()

        results, errors = self.collect_result_errors(
            [
                address_of(c.c_char_p, True),
                address_of(c.c_char_p, False),
                address_of(c.c_wchar_p, True),
                address_of(c.c_void_p, True),
                address_of(c.c_char_p, c.byref(value)),
                address_of(c.c_wchar_p, c.byref(value)),
                address_of(c.c_char_p, {}),
                address_of(c.c_void_p, 1.5),
            ]
        )
        self.assertEqual(results[:4], [1, None, 1, 1])
        self.assertEqual(
            errors,
            [
                "bytes or integer address expected instead of _ctypes.CArgObject instance",
                "unicode string or integer address expected instead of _ctypes.CArgObject instance",
                "bytes or integer address expected instead of dict instance",
                "cannot be converted to pointer",
            ],
        )

    def test_function_pointer_arguments_are_prototype_instances(self):
        G = c.CFUNCTYPE(c.c_int)
        g = G(lambda: 9)
        self.assertIsInstance(g, G)
        self.assertIs(type(g), G)
        self.assertEqual(G.__name__, "CFunctionType")
        self.assertEqual((G * 2).__name__, "CFunctionType_Array_2")
        P = c.CFUNCTYPE(c.c_int, G)
        self.assertNotIsInstance(g, P)
        seen = []
        p = P(lambda h: seen.append((isinstance(h, G), type(h) is G, h())) or 1)
        self.assertEqual(p(g), 1)
        self.assertEqual(seen, [(True, True, 9)])

    def test_prototype_from_library(self):
        lib = c.CDLL(str(FIXTURE))
        P = c.CFUNCTYPE(c.c_int32, c.c_int32)
        self.assertEqual(P.in_dll(lib, "fixture_global_function")(7), 8)
        self.assertEqual(P(("fixture_scalar_i32", lib))(7), 7)
        with self.assertRaises(AttributeError) as cm:
            P(("fixture_no_such_export", lib))
        if sys.platform == "win32":
            self.assertEqual(str(cm.exception), "function 'fixture_no_such_export' not found")
        with self.assertRaisesRegex(TypeError, "^item 1 in _argtypes_ has no from_param method$"):
            c.CFUNCTYPE(5, None)
        with self.assertRaisesRegex(TypeError, "^_restype_ must be a type, a callable, or None$"):
            c.CFUNCTYPE("x")
