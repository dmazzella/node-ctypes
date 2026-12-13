"""Pointer compatibility, buffer bounds and memory return contracts."""

import ctypes as c
import sys
import unittest
from .._support import FIXTURE


class TestApiCompatibility(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.lib = c.CDLL(str(FIXTURE))

    def test_typed_pointer_compatibility(self):
        class Derived(c.c_int32):
            pass
        value, derived = c.c_int32(7), Derived(7)
        array = (c.c_int32 * 2)()
        fn = self.lib.fixture_address
        fn.argtypes = [c.POINTER(c.c_int32)]
        fn.restype = c.c_size_t
        for source, expected in [
            (None, 0), (value, c.addressof(value)), (derived, c.addressof(derived)),
            (c.pointer(value), c.addressof(value)), (array, c.addressof(array)),
            (c.byref(value), c.addressof(value)),
        ]:
            self.assertEqual(fn(source), expected)
        for incompatible in [c.c_double(2), c.pointer(c.c_double(2)), c.byref(c.c_double(2)), c.c_void_p()]:
            with self.assertRaises(c.ArgumentError):
                fn(incompatible)

    def test_typed_pointer_rejects_integer_address(self):
        value = c.c_int32(7)
        fn = self.lib.fixture_address
        fn.argtypes = [c.POINTER(c.c_int32)]
        fn.restype = c.c_size_t
        message = r"^argument 1: TypeError: expected LP_c_\w+ instance instead of int$"
        for address in [c.addressof(value), 0, 12345]:
            with self.assertRaisesRegex(c.ArgumentError, message):
                fn(address)
        proto = c.CFUNCTYPE(c.c_size_t, c.POINTER(c.c_int32))(c.cast(fn, c.c_void_p).value)
        with self.assertRaisesRegex(c.ArgumentError, message):
            proto(12345)
        typed = c.cast(c.addressof(value), c.POINTER(c.c_int32))
        self.assertEqual(fn(typed), c.addressof(value))

    def test_scalar_buffer_bounds(self):
        for kind in [c.c_int32, c.c_uint64, c.c_double, c.c_void_p]:
            for method in ["from_buffer", "from_buffer_copy"]:
                factory = getattr(kind, method)
                with self.assertRaises(ValueError):
                    factory(bytearray(c.sizeof(kind) - 1))
                with self.assertRaises(ValueError):
                    factory(bytearray(16), -1)
                with self.assertRaises(ValueError):
                    factory(bytearray(16), 17)

    def test_signed_byref_offset(self):
        value = c.c_int32()
        base = c.addressof(value)
        for offset in [-4, 0, 1, 4, 8]:
            self.assertEqual(c.cast(c.byref(value, offset), c.c_void_p).value, base + offset)

    def test_memory_returns(self):
        destination, source = c.create_string_buffer(8), c.create_string_buffer(b"abc")
        self.assertEqual(c.memmove(destination, source, 4), c.addressof(destination))
        self.assertEqual(c.memset(destination, 0, 4), c.addressof(destination))

    def test_memory_helpers_follow_retargeted_pointer_slot(self):
        a = c.create_string_buffer(b"A")
        b = c.create_string_buffer(b"B")
        slot = c.c_void_p()
        alias = c.c_void_p.from_address(c.addressof(slot))

        def retarget():
            slot.value = c.addressof(a)
            self.assertEqual(alias.value, c.addressof(a))
            slot.value = c.addressof(b)
            return alias

        self.assertEqual(c.cast(retarget(), c.c_void_p).value, c.addressof(b))
        self.assertEqual(c.string_at(retarget(), 1), b"B")
        self.assertEqual(c.memoryview_at(retarget(), 1)[0], 66)
        self.assertEqual(c.memset(retarget(), 90, 1), c.addressof(b))
        self.assertEqual(b.value, b"Z")
        self.assertEqual(c.memmove(retarget(), c.create_string_buffer(b"Y"), 1), c.addressof(b))
        self.assertEqual((a.value, b.value), (b"A", b"Y"))

    def test_memoryview_at_resolves_adapter_once(self):
        first = c.create_string_buffer(b"A")
        second = c.create_string_buffer(b"B")

        class Adapter:
            reads = 0

            @property
            def _as_parameter_(self):
                self.reads += 1
                return first if self.reads == 1 else second

        adapter = Adapter()
        view = c.memoryview_at(adapter, 1)
        self.assertEqual(adapter.reads, 1)
        view[0] = 90
        self.assertEqual((first.value, second.value), (b"Z", b"B"))

    def test_buffer_and_array_instance_alignment(self):
        self.assertEqual(c.alignment(c.create_string_buffer(5)), 1)
        self.assertEqual(c.alignment(c.create_unicode_buffer(5)), c.sizeof(c.c_wchar))
        self.assertEqual(c.alignment((c.c_int32 * 3)()), c.alignment(c.c_int32))

    def test_structure_pointer_covariance(self):
        class Base(c.Structure):
            _fields_ = [("x", c.c_int32)]
        class Derived(Base):
            _fields_ = [("y", c.c_int32)]
        fn = self.lib.fixture_address
        fn.argtypes = [c.POINTER(Base)]
        fn.restype = c.c_size_t
        value = Derived(1, 2)
        self.assertEqual(fn(value), c.addressof(value))
        self.assertEqual(fn(c.pointer(value)), c.addressof(value))

    def test_char_array_pointer_items_take_same_size_string_buffers(self):
        array = (c.c_char * 4)()
        p = c.pointer(array)
        p[0] = c.create_string_buffer(b"ab", 4)
        self.assertEqual(list(array.raw), [0x61, 0x62, 0, 0])
        with self.assertRaisesRegex(TypeError, r"^incompatible types, c_char_Array_5 instance instead of c_char_Array_4 instance$"):
            p[0] = c.create_string_buffer(b"ab", 5)
        wide = (c.c_wchar * 2)()
        q = c.pointer(wide)
        q[0] = c.create_unicode_buffer("a", 2)
        self.assertEqual(wide.value, "a")
        with self.assertRaisesRegex(TypeError, r"^incompatible types, c_wchar_Array_3 instance instead of c_wchar_Array_2 instance$"):
            q[0] = c.create_unicode_buffer("a", 3)

    def test_scalar_pointer_items_reject_other_c_data(self):
        class S(c.Structure):
            _fields_ = [("a", c.c_int)]

        p = c.pointer(c.c_bool())
        with self.assertRaisesRegex(TypeError, r"^incompatible types, c_\w+_Array_3 instance instead of c_bool instance$"):
            p[0] = (c.c_int * 3)()
        with self.assertRaisesRegex(TypeError, r"^incompatible types, S instance instead of c_\w+ instance$"):
            c.pointer(c.c_int())[0] = S()
        with self.assertRaisesRegex(TypeError, r"^incompatible types, LP_c_\w+ instance instead of c_void_p instance$"):
            c.pointer(c.c_void_p())[0] = c.pointer(c.c_int())

    def test_char_pointer_slices_are_strings(self):
        chars = (c.c_char * 3)()
        chars.value = b"abc"
        self.assertEqual(c.cast(chars, c.POINTER(c.c_char))[0:3], b"abc")
        self.assertEqual(c.cast(c.create_unicode_buffer("abc"), c.POINTER(c.c_wchar))[0:2], "ab")

    def test_string_buffer_sizes(self):
        self.assertEqual(len(c.create_string_buffer(b"abc", None)), 4)
        self.assertEqual(len(c.create_string_buffer(5, 10)), 5)
        self.assertEqual(len(c.create_string_buffer(True)), 1)
        self.assertEqual(c.create_unicode_buffer("ab", None).value, "ab")
        self.assertEqual(c.sizeof(c.create_unicode_buffer("ab")), 3 * c.sizeof(c.c_wchar))
        self.assertEqual(c.sizeof(c.create_unicode_buffer(5)), 5 * c.sizeof(c.c_wchar))
        for call, length in [
            (lambda: c.create_string_buffer(-1), -1),
            (lambda: c.create_string_buffer(b"abc", -1), -1),
            (lambda: c.create_unicode_buffer(-2), -2),
        ]:
            with self.assertRaisesRegex(ValueError, rf"^Array length must be >= 0, not {length}$"):
                call()
        with self.assertRaisesRegex(TypeError, r"^0\.5$"):
            c.create_string_buffer(0.5)
        with self.assertRaisesRegex(TypeError, r"^0\.5$"):
            c.create_unicode_buffer(0.5)
        with self.assertRaisesRegex(TypeError, r"^None$"):
            c.create_string_buffer(None)
        with self.assertRaisesRegex(TypeError, r"^can't multiply sequence by non-int of type 'float'$"):
            c.create_string_buffer(b"abc", 0.5)
        with self.assertRaisesRegex(TypeError, r"^can't multiply sequence by non-int of type 'str'$"):
            c.create_unicode_buffer("ab", "3")
        with self.assertRaisesRegex(ValueError, r"^byte string too long$"):
            c.create_string_buffer(b"abc", True)
        with self.assertRaisesRegex(OverflowError, r"^cannot fit 'int' into an index-sized integer$"):
            c.create_string_buffer(2**70)

    def test_string_buffer_value_and_raw_assignment(self):
        buffer = c.create_string_buffer(4)
        for value, name in [(5, "int"), (None, "NoneType"), (True, "bool"), ([1], "list"), ((c.c_char * 2)(), "c_char_Array_2")]:
            with self.assertRaisesRegex(TypeError, rf"^bytes expected instead of {name} instance$"):
                buffer.value = value
        for value, name in [(5, "int"), (None, "NoneType"), (True, "bool"), ("s", "str")]:
            with self.assertRaisesRegex(TypeError, rf"^a bytes-like object is required, not '{name}'$"):
                buffer.raw = value
        buffer.raw = (c.c_char * 2)(b"a", b"b")
        self.assertEqual(list(buffer.raw), [0x61, 0x62, 0, 0])
        buffer.raw = (c.c_uint16 * 1)(0x6463)
        self.assertEqual(list(buffer.raw), [0x63, 0x64, 0, 0])
        wide = c.create_unicode_buffer(4)
        for value, name in [(5, "int"), (b"x", "bytes"), (None, "NoneType")]:
            with self.assertRaisesRegex(TypeError, rf"^unicode string expected instead of {name} instance$"):
                wide.value = value

    def test_memset_fill_and_memmove_string_source(self):
        buffer = c.create_string_buffer(4)
        c.memset(buffer, 2**64 + 65, 1)
        self.assertEqual(buffer.raw[0], 0x41)
        c.memset(buffer, -1, 1)
        self.assertEqual(buffer.raw[0], 0xFF)
        c.memset(buffer, True, 1)
        self.assertEqual(buffer.raw[0], 1)
        for value, name in [(0.5, "float"), ("a", "str"), (None, "NoneType")]:
            with self.assertRaisesRegex(c.ArgumentError, rf"^argument 2: TypeError: '{name}' object cannot be interpreted as an integer$"):
                c.memset(buffer, value, 1)
        wide = c.create_unicode_buffer(4)
        c.memmove(wide, "ab", 2 * c.sizeof(c.c_wchar))
        self.assertEqual(wide.value, "ab")

    def test_memory_functions_take_instances_of_their_argtypes(self):
        # memset(c_void_p, c_int, c_size_t), memmove(..., c_size_t), string_at(c_void_p, c_int).
        class Parameter:
            def __init__(self, value):
                self._as_parameter_ = value
        buffer = c.create_string_buffer(8)
        c.memset(buffer, c.c_int(65), 4)
        self.assertEqual(buffer.raw[:5], b"AAAA\0")
        c.memset(buffer, Parameter(c.c_int(66)), c.c_size_t(2))
        c.memset(buffer, Parameter(67), Parameter(1))
        self.assertEqual(buffer.raw[:4], b"CBAA")
        c.memmove(buffer, b"xyz", c.c_size_t(3))
        self.assertEqual(c.string_at(buffer, c.c_int(4)), b"xyzA")
        def integer(position, name):
            return rf"^argument {position}: TypeError: '{name}' object cannot be interpreted as an integer$"
        with self.assertRaisesRegex(c.ArgumentError, integer(2, r"c_\w+")):
            c.memset(buffer, c.c_short(1), 1)
        with self.assertRaisesRegex(c.ArgumentError, integer(2, r"c_\w+")):
            c.memset(buffer, Parameter(c.c_uint(1)), 1)
        with self.assertRaisesRegex(c.ArgumentError, integer(3, r"c_\w+")):
            c.memset(buffer, 0, c.c_int(1))
        with self.assertRaisesRegex(c.ArgumentError, integer(3, "float")):
            c.memmove(buffer, b"x", 1.5)
        with self.assertRaisesRegex(c.ArgumentError, integer(2, r"c_\w+")):
            c.string_at(buffer, c.c_size_t(1))

    @unittest.skipUnless(sys.platform == "win32", "Windows SEH only")
    def test_memory_functions_raise_on_access_violation(self):
        # string_at, wstring_at, memmove and memset are foreign function calls.
        buffer = c.create_string_buffer(8)
        cases = [
            (lambda: c.string_at(16), "reading"),
            (lambda: c.string_at(16, 4), "reading"),
            (lambda: c.wstring_at(16), "reading"),
            (lambda: c.wstring_at(16, 2), "reading"),
            (lambda: c.memmove(16, buffer, 4), "writing"),
            (lambda: c.memmove(buffer, 16, 4), "reading"),
            (lambda: c.memset(16, 0, 4), "writing"),
            (lambda: c.memset(c.c_void_p(16), 0, 4), "writing"),
        ]
        for call, access in cases:
            with self.assertRaises(OSError) as cm:
                call()
            self.assertRegex(str(cm.exception), rf"^exception: access violation {access} 0x0*10$")
        self.assertEqual(buffer.raw, b"\0" * 8)

    def test_from_address_argument(self):
        class S(c.Structure):
            _fields_ = [("x", c.c_int)]
        bits = 8 * c.sizeof(c.c_void_p)
        # PyLong_AsVoidPtr goes through C long where a pointer fits one.
        via_long = not (sys.platform == "win32" and bits == 64)
        for kind in [c.c_int, S, c.c_int * 2, c.POINTER(c.c_int)]:
            for address, message in [
                (2**bits, "Python int too large to convert to C unsigned long" if via_long else "int too big to convert"),
                (-(2 ** (bits - 1)) - 1, "Python int too large to convert to C long" if via_long else "int too big to convert"),
            ]:
                with self.assertRaisesRegex(OverflowError, rf"^{message}$"):
                    kind.from_address(address)
            for address in [1.5, "16", None]:
                with self.assertRaisesRegex(TypeError, r"^integer expected$"):
                    kind.from_address(address)

    def test_in_dll_name_must_be_str(self):
        class S(c.Structure):
            _fields_ = [("x", c.c_int)]
        for kind in [c.c_int, S, c.c_int * 1, c.POINTER(c.c_int)]:
            for name, type_name in [(5, "int"), (None, "None"), (b"fixture_global_value", "bytes")]:
                with self.assertRaisesRegex(TypeError, rf"^in_dll\(\) argument 2 must be str, not {type_name}$"):
                    kind.in_dll(self.lib, name)
            with self.assertRaisesRegex(ValueError, r"^embedded null character$"):
                kind.in_dll(self.lib, "fixture_global_value\0")

    def test_offset_arguments_are_python_integers(self):
        value = c.c_int(5)
        data = bytearray([1, 2, 0, 0, 0, 0, 0, 0])
        self.assertEqual(c.c_int.from_buffer(data, True).value, 2)
        self.assertEqual(c.cast(c.byref(value, True), c.POINTER(c.c_byte))[-1], 5)
        for call in [lambda: c.byref(value, 0.5), lambda: c.c_int.from_buffer(data, 0.5)]:
            with self.assertRaisesRegex(TypeError, r"^'float' object cannot be interpreted as an integer$"):
                call()
        for call in [lambda: c.byref(value, 2**70), lambda: c.c_int.from_buffer(data, 2**70)]:
            with self.assertRaisesRegex(OverflowError, r"^Python int too large to convert to C ssize_t$"):
                call()

    def test_pointer_classes_from_buffer_address_and_dll(self):
        value = c.c_int(9)
        slot = c.create_string_buffer(c.sizeof(c.c_void_p))
        c.memmove(slot, c.byref(c.pointer(value)), c.sizeof(c.c_void_p))
        shared = c.POINTER(c.c_int).from_buffer(slot)
        self.assertEqual(shared.contents.value, 9)
        copy = c.POINTER(c.c_int).from_buffer_copy(slot)
        self.assertEqual(copy[0], 9)
        other = c.c_int(3)
        shared.contents = other
        self.assertEqual(c.POINTER(c.c_int).from_buffer(slot)[0], 3)
        self.assertEqual(copy[0], 9)
        # The offset is a Python int: a BigInt (or boolean) is accepted.
        pair = c.create_string_buffer(2 * c.sizeof(c.c_void_p))
        c.memmove(c.byref(pair, c.sizeof(c.c_void_p)), c.byref(c.pointer(value)), c.sizeof(c.c_void_p))
        self.assertEqual(c.POINTER(c.c_int).from_buffer(pair, c.sizeof(c.c_void_p))[0], 9)
        self.assertEqual(c.POINTER(c.c_int).from_buffer_copy(pair, c.sizeof(c.c_void_p))[0], 9)
        p = c.pointer(value)
        self.assertEqual(c.POINTER(c.c_int).from_address(c.addressof(p))[0], 9)
        with self.assertRaisesRegex(TypeError, r"^integer expected$"):
            c.POINTER(c.c_int).from_address(None)
        self.assertEqual(c.POINTER(c.c_int32).in_dll(self.lib, "fixture_global_pointer")[0], c.c_int32.in_dll(self.lib, "fixture_global_value").value)

    def test_array_in_dll(self):
        values = (c.c_int32 * 1).in_dll(self.lib, "fixture_global_value")
        self.assertEqual(values[0], c.c_int32.in_dll(self.lib, "fixture_global_value").value)
        self.assertEqual(c.addressof(values), c.addressof(c.c_int32.in_dll(self.lib, "fixture_global_value")))

    def test_pointer_to_pointer_from_param_takes_a_pointer_by_reference(self):
        value = c.c_int(3)
        fn = self.lib.fixture_address
        fn.argtypes = [c.POINTER(c.POINTER(c.c_int))]
        fn.restype = c.c_size_t
        p = c.pointer(value)
        self.assertEqual(c.cast(c.POINTER(c.POINTER(c.c_int)).from_param(p), c.POINTER(c.POINTER(c.c_int)))[0][0], 3)
        self.assertEqual(fn(p), c.addressof(p))

    def test_cast_source_conversions(self):
        self.assertEqual(c.cast(-1, c.c_void_p).value, 2**64 - 1)
        self.assertEqual(c.cast(2**64 + 5, c.c_void_p).value, 5)
        self.assertIsNone(c.cast(2**64, c.c_void_p).value)
        self.assertEqual(c.cast(c.cast(-1, c.POINTER(c.c_int)), c.c_void_p).value, 2**64 - 1)
        self.assertEqual(c.cast(True, c.c_void_p).value, 1)
        for value, name in [(0.5, "float"), (float("nan"), "float"), ([1], "list")]:
            with self.assertRaisesRegex(c.ArgumentError, rf"^argument 1: TypeError: '{name}' object cannot be interpreted as ctypes\.c_void_p$"):
                c.cast(value, c.c_void_p)

    def test_cast_rejects_simple_data_sources(self):
        class Parameter:
            def __init__(self, value):
                self._as_parameter_ = value
        message = r"^argument 1: TypeError: 'c_\w+' object cannot be interpreted as ctypes\.c_void_p$"
        for source in [c.c_int(5), c.c_double(1), c.c_char(b"a"), c.c_bool(True), Parameter(c.c_int(5))]:
            for target in [c.POINTER(c.c_int), c.c_void_p]:
                with self.assertRaisesRegex(c.ArgumentError, message):
                    c.cast(source, target)
        value = c.c_int(5)
        for source in [c.c_void_p(c.addressof(value)), c.pointer(value), c.byref(value), Parameter(c.addressof(value))]:
            self.assertEqual(c.cast(source, c.POINTER(c.c_int))[0], 5)

    def test_pointer_helpers_reject_non_c_data(self):
        with self.assertRaisesRegex(TypeError, r"^addressof\(\) argument must be _ctypes\._CData, not int$"):
            c.addressof(5)
        with self.assertRaisesRegex(TypeError, r"^addressof\(\) argument must be _ctypes\._CData, not None$"):
            c.addressof(None)
        with self.assertRaisesRegex(TypeError, r"^<class 'int'> must have storage info$"):
            c.pointer(5)
        with self.assertRaisesRegex(TypeError, r"^<class '_ctypes\.CArgObject'> must have storage info$"):
            c.pointer(c.byref(c.c_int()))
        # CPython: AttributeError (no __name__); a TypeError in node-ctypes.
        with self.assertRaisesRegex(AttributeError, r"^'dict' object has no attribute '__name__'$"):
            c.POINTER({})
        with self.assertRaisesRegex(AttributeError, r"^'int' object has no attribute '__name__'$"):
            c.POINTER(5)
        with self.assertRaisesRegex(AttributeError, r"^'c_\w+' object has no attribute '__name__'$"):
            c.POINTER(c.c_int(1))

    def test_function_pointers_are_c_data(self):
        F = c.CFUNCTYPE(c.c_int)
        f = F(lambda: 7)
        self.assertIsInstance(c.addressof(f), int)
        self.assertEqual(c.cast(c.addressof(f), c.POINTER(F))[0](), 7)
        self.assertIsInstance(c.POINTER(c.c_int)(f), c.POINTER(c.c_int))
        fn = self.lib.fixture_address
        fn.argtypes = [c.c_void_p]
        fn.restype = c.c_size_t
        self.assertEqual(fn(c.byref(f)), c.addressof(f))
