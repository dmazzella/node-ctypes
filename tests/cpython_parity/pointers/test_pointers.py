"""
Test suite for POINTER and pointer() functions
Tests Python ctypes pointer API (reference for node-ctypes compatibility)
"""

import unittest
from .._support import LIBC
from ctypes import (
    CFUNCTYPE,
    POINTER,
    pointer,
    c_int16,
    c_int32,
    c_uint32,
    c_double,
    c_float,
    c_char,
    c_char_p,
    c_void_p,
    c_wchar,
    Structure,
    Union,
    alignment,
    cast,
    create_string_buffer,
    create_unicode_buffer,
    sizeof,
    addressof,
    byref,
    string_at,
)


class Pair(Structure):
    _fields_ = [("a", c_int32), ("b", c_int32)]


class TestPOINTERTypeCreation(unittest.TestCase):
    """Test POINTER type creation"""

    def test_pointer_creates_pointer_type_factory(self):
        """POINTER creates a pointer type factory"""
        IntPtr = POINTER(c_int32)
        self.assertIsNotNone(IntPtr)
        # Check that it's a pointer type
        self.assertTrue(hasattr(IntPtr, '_type_'))
        self.assertEqual(IntPtr._type_, c_int32)

    def test_pointer_type_repr(self):
        """POINTER type has meaningful repr"""
        IntPtr = POINTER(c_int32)
        repr_str = repr(IntPtr)
        # c_int32 may be c_long on some platforms
        self.assertIn('LP_c_', repr_str)

    def test_pointer_type_name(self):
        self.assertEqual(POINTER(Pair).__name__, "LP_Pair")
        self.assertEqual(POINTER(POINTER(Pair)).__name__, "LP_LP_Pair")

    def test_pointer_requires_a_type_argument(self):
        with self.assertRaises(TypeError):
            POINTER()
        self.assertIs(POINTER(None), c_void_p)


class TestPOINTERInstanceCreation(unittest.TestCase):
    """Test POINTER instance creation"""

    def test_create_null_pointer(self):
        """Creating pointer without args creates NULL pointer"""
        IntPtr = POINTER(c_int32)
        p = IntPtr()
        # NULL pointer - accessing contents would raise ValueError
        self.assertFalse(bool(p))

    def test_create_pointer_from_value(self):
        """Create pointer from existing c_int32"""
        x = c_int32(42)
        p = pointer(x)
        self.assertTrue(bool(p))
        self.assertEqual(p.contents.value, 42)

    def test_pointer_type_call_wraps_instance(self):
        LP = POINTER(c_int32)
        self.assertFalse(bool(LP()))
        x = c_int32(4)
        p = LP(x)
        self.assertEqual(p.contents.value, 4)
        self.assertEqual(addressof(p.contents), addressof(x))
        self.assertIsInstance(p, LP)
        self.assertIsInstance(pointer(x), LP)
        self.assertNotIsInstance(pointer(c_double(1)), LP)

    def test_pointer_type_accepts_any_ctypes_instance(self):
        LP = POINTER(c_int32)
        small = c_int16(3)
        self.assertEqual(cast(LP(small), c_void_p).value, addressof(small))
        wide = c_double(1)
        self.assertEqual(cast(LP(wide), c_void_p).value, addressof(wide))

    def test_pointer_type_rejects_non_ctypes_values(self):
        LP = POINTER(Pair)
        for value, name in ((None, "NoneType"), (5, "int"), ("text", "str"), (b"ab", "bytes"), ([1], "list")):
            with self.assertRaises(TypeError) as cm:
                LP(value)
            self.assertEqual(str(cm.exception), f"expected Pair instead of {name}")

    def test_pointer_type_from_array_instance(self):
        arr = (c_int32 * 3)(5, 6, 7)
        pa = POINTER(c_int32)(arr)
        self.assertEqual(pa[1], 6)
        self.assertEqual(POINTER(POINTER(c_int32))(pa).contents[2], 7)

    def test_pointer_type_from_pointer_points_to_its_slot(self):
        LP = POINTER(c_int32)
        x = c_int32(7)
        q = pointer(x)
        r = LP(q)
        self.assertEqual(addressof(r.contents), addressof(q))
        self.assertEqual(POINTER(LP)(q).contents.contents.value, 7)


class TestPOINTERContentsProperty(unittest.TestCase):
    """Test POINTER .contents property"""

    def test_contents_reads_value(self):
        """.contents reads value at pointer address"""
        x = c_int32(42)
        p = pointer(x)
        self.assertEqual(p.contents.value, 42)

    def test_contents_writes_value(self):
        """.contents can be assigned to change pointed value"""
        x = c_int32(42)
        p = pointer(x)
        # Assign new c_int32 instance
        p.contents = c_int32(100)
        # Note: in Python, assigning to p.contents replaces the pointed object
        self.assertEqual(p.contents.value, 100)

    def test_contents_assignment_retargets(self):
        original = c_int32(42)
        replacement = c_int32(100)
        p = pointer(original)
        p.contents = replacement
        self.assertEqual(original.value, 42)
        self.assertEqual(addressof(p.contents), addressof(replacement))

    def test_aggregate_views_do_not_reinitialize_the_pointee(self):
        for base in (Structure, Union):
            calls = 0

            class Item(base):
                _fields_ = [('value', c_int32)]

                def __init__(self, *args):
                    nonlocal calls
                    super().__init__(*args)
                    calls += 1
                    self.value = -1

            original = Item()
            replacement = Item()
            for p in (pointer(original), cast(addressof(original), POINTER(Item))):
                original.value = 17
                view = p.contents
                indexed = p[0]
                self.assertIsInstance(view, Item)
                self.assertIsInstance(indexed, Item)
                self.assertIsNot(view, indexed)
                self.assertEqual(view.value, 17)
                p.contents = replacement
                indexed.value = 23
                self.assertEqual(view.value, 23)
                self.assertEqual(original.value, 23)
                self.assertEqual(p.contents.value, -1)
            self.assertEqual(calls, 2)

    def test_null_pointer_contents_and_index_raise(self):
        p = POINTER(c_int32)()
        self.assertFalse(bool(p))
        with self.assertRaisesRegex(ValueError, r"^NULL pointer access$"):
            p.contents
        with self.assertRaisesRegex(ValueError, r"^NULL pointer access$"):
            p[0]

    def test_nested_contents_assignment_updates_inner_pointer(self):
        a = c_int32(10)
        b = c_int32(20)
        p = pointer(a)
        pp = pointer(p)
        self.assertEqual(pp.contents.contents.value, 10)
        pp.contents.contents = b
        self.assertEqual(p.contents.value, 20)
        self.assertEqual(pp.contents.contents.value, 20)

    def test_pointer_to_pointer_contents_rejects_non_instances(self):
        x = c_int32(7)
        q = pointer(x)
        pp = pointer(q)
        for value in (None, 0x1234):
            with self.assertRaises(TypeError):
                pp.contents = value
        self.assertEqual(addressof(q.contents), addressof(x))
        self.assertEqual(addressof(pp.contents), addressof(q))

    def test_pointer_to_pointer_contents_accepts_other_pointer_types(self):
        q = pointer(c_int32(7))
        pp = pointer(q)
        d = pointer(c_double(1))
        pp.contents = d
        self.assertEqual(addressof(pp.contents), addressof(d))
        self.assertEqual(q.contents.value, 7)

    def test_null_pointer_contents_accepts_pointer_instance(self):
        x = c_int32(7)
        p = pointer(x)
        r = POINTER(c_int32)()
        r.contents = p
        self.assertEqual(addressof(r.contents), addressof(p))

    def test_contents_accepts_smaller_instance(self):
        small = c_int32(5)
        q = POINTER(c_double)()
        q.contents = small
        self.assertEqual(cast(q, c_void_p).value, addressof(small))


class TestPOINTERIndexing(unittest.TestCase):
    """Test POINTER indexing"""

    def test_index_0_reads_value(self):
        """[0] reads value at pointer address"""
        x = c_int32(42)
        p = pointer(x)
        self.assertEqual(p[0], 42)

    def test_index_array(self):
        """[n] reads values with offset (pointer arithmetic)"""
        # Create array of 3 int32s
        arr = (c_int32 * 3)(10, 20, 30)
        p = cast(arr, POINTER(c_int32))
        self.assertEqual(p[0], 10)
        self.assertEqual(p[1], 20)
        self.assertEqual(p[2], 30)

    def test_index_write(self):
        """[n] = value writes with offset"""
        arr = (c_int32 * 3)(0, 0, 0)
        p = cast(arr, POINTER(c_int32))
        p[0] = 100
        p[1] = 200
        p[2] = 300
        self.assertEqual(arr[0], 100)
        self.assertEqual(arr[1], 200)
        self.assertEqual(arr[2], 300)

    def test_negative_index(self):
        arr = (c_int32 * 4)(10, 20, 30, 40)
        mid = cast(addressof(arr) + sizeof(c_int32) * 2, POINTER(c_int32))
        self.assertEqual(mid[-2], 10)
        self.assertEqual(mid[-1], 20)
        self.assertEqual(mid[0], 30)
        mid[-1] = 25
        self.assertEqual(arr[1], 25)

    def test_index_store_requires_compatible_instance(self):
        arr = (c_int32 * 3)(1, 2, 3)
        p = cast(arr, POINTER(c_int32))
        p[1] = c_int32(99)
        self.assertEqual(arr[1], 99)
        with self.assertRaisesRegex(TypeError, r"^incompatible types, c_double instance instead of c_"):
            p[1] = c_double(1.5)
        self.assertEqual(arr[1], 99)

    def test_index_store_of_pointer_instance_aliases_target(self):
        buf = create_string_buffer(b"abc", 8)
        cp = cast(buf, c_char_p)
        p = pointer(c_char_p(b"zzz"))
        p[0] = cp
        buf[0] = b"X"
        self.assertEqual(p[0], b"Xbc")
        self.assertEqual(cast(p, POINTER(c_void_p))[0], addressof(buf))

    def test_index_store_of_void_pointer_keeps_source_alive(self):
        p = pointer(c_void_p(0))

        def assign():
            b = create_string_buffer(b"keep-me-alive", 40)
            p[0] = cast(b, c_void_p)

        assign()
        filler = [create_string_buffer(b"overwrite-overwrite", 40) for _ in range(200)]
        self.assertEqual(string_at(p[0]), b"keep-me-alive")
        self.assertEqual(len(filler), 200)

    def test_pointer_to_array_index_store_copies_compatible_arrays(self):
        A = c_int32 * 3
        a = A(1, 2, 3)
        pa = pointer(a)
        pa[0] = A(7, 8, 9)
        self.assertEqual(list(a), [7, 8, 9])
        pa[0] = (4, 5, 6)
        self.assertEqual(list(a), [4, 5, 6])
        with self.assertRaises(TypeError):
            pa[0] = 5
        with self.assertRaises(TypeError):
            pa[0] = (c_int32 * 2)(1, 2)
        with self.assertRaises(TypeError):
            pa.contents = (1, 2, 3)
        self.assertEqual(list(a), [4, 5, 6])


class TestPointerFunction(unittest.TestCase):
    """Test pointer() function"""

    def test_pointer_to_aggregate_instance_class(self):
        class Empty(Structure):
            pass

        class WithConstructor(Structure):
            _fields_ = [("constructor", c_int32)]

        pe = pointer(Empty())
        self.assertIsInstance(pe, POINTER(Empty))
        self.assertIsInstance(pe.contents, Empty)
        pc = pointer(WithConstructor(7))
        self.assertIsInstance(pc, POINTER(WithConstructor))
        self.assertEqual(pc.contents.constructor, 7)

    def test_pointer_subclass_accessors(self):
        class IntPointer(POINTER(c_int32)):
            _type_ = c_int32

            @property
            def first(self):
                return self[0]

        self.assertEqual(IntPointer(c_int32(99)).first, 99)

    def test_pointer_creates_pointer_to_instance(self):
        """pointer(SimpleCData) creates pointer to instance"""
        x = c_int32(42)
        p = pointer(x)
        self.assertIsNotNone(p)
        self.assertTrue(bool(p))
        self.assertEqual(p[0], 42)

    def test_pointer_modifying_changes_original(self):
        """pointer() modifying [0] modifies original"""
        x = c_int32(42)
        p = pointer(x)
        p[0] = 100
        self.assertEqual(x.value, 100)

    def test_pointer_to_structure(self):
        """pointer(Structure) creates pointer to struct"""
        class Point(Structure):
            _fields_ = [
                ("x", c_int32),
                ("y", c_int32),
            ]

        pt = Point(10, 20)
        p = pointer(pt)
        self.assertIsNotNone(p)
        self.assertTrue(bool(p))
        self.assertEqual(p.contents.x, 10)
        self.assertEqual(p.contents.y, 20)

    def test_pointer_to_string_buffers(self):
        psb = pointer(create_string_buffer(b"hi"))
        self.assertEqual(sizeof(psb.contents), 3)
        self.assertEqual(psb.contents.value, b"hi")
        pwb = pointer(create_unicode_buffer("hi"))
        self.assertEqual(sizeof(pwb.contents), 3 * sizeof(c_wchar))
        self.assertEqual(pwb.contents.value, "hi")


class TestPOINTERDifferentTypes(unittest.TestCase):
    """Test POINTER with different types"""

    def test_pointer_to_double(self):
        """POINTER(c_double)"""
        x = c_double(3.14159)
        p = pointer(x)
        self.assertAlmostEqual(p[0], 3.14159, places=5)

    def test_pointer_to_char(self):
        """POINTER(c_char)"""
        arr = (c_char * 3)(b'A', b'B', b'C')
        p = cast(arr, POINTER(c_char))
        self.assertEqual(p[0], b'A')
        self.assertEqual(p[1], b'B')
        self.assertEqual(p[2], b'C')


class TestPOINTERAddressOf(unittest.TestCase):
    """Test addressof with pointers"""

    def test_addressof_returns_address(self):
        """addressof() returns memory address"""
        x = c_int32(42)
        addr = addressof(x)
        self.assertIsInstance(addr, int)
        self.assertGreater(addr, 0)

    def test_pointer_and_addressof(self):
        """pointer address matches addressof"""
        x = c_int32(42)
        p = pointer(x)
        # The pointer points to x
        self.assertEqual(addressof(x), addressof(p.contents))


class TestPOINTERInFunctionDefinitions(unittest.TestCase):
    """Test POINTER types in function definitions"""

    @classmethod
    def setUpClass(cls):
        """Load the C library in a cross-platform way"""
        from ctypes import CDLL
        cls.libc = CDLL(LIBC)

    def test_pointer_as_argument_type(self):
        """POINTER type can be used as function argument type"""
        from ctypes import c_void_p, c_size_t
        
        IntPtr = POINTER(c_int32)
        
        # Define memset with pointer argument
        memset = self.libc.memset
        memset.argtypes = [IntPtr, c_int32, c_size_t]
        memset.restype = c_void_p
        
        # Create buffer and call memset
        buf = (c_char * 10)()
        memset(cast(buf, IntPtr), 0x42, 10)
        
        # Verify buffer was filled
        self.assertEqual(buf[0], b'\x42')
        self.assertEqual(buf[9], b'\x42')

    def test_pointer_as_return_type(self):
        """POINTER type can be used as return type"""
        from ctypes import c_void_p, c_size_t
        
        CharPtr = POINTER(c_char)
        
        # memchr returns a pointer
        memchr = self.libc.memchr
        memchr.argtypes = [c_void_p, c_int32, c_size_t]
        memchr.restype = CharPtr
        
        buf = b"Hello World"
        result = memchr(buf, ord('W'), len(buf))
        
        # memchr should return a pointer (non-null since 'W' exists)
        self.assertTrue(bool(result))
        self.assertEqual(result[0], b'W')

    def test_incomplete_pointer_as_argument_type(self):
        """An incomplete POINTER('Name') argtype uses the type completed later"""
        import warnings
        from ctypes import c_void_p, c_size_t

        with warnings.catch_warnings():
            warnings.simplefilter("ignore", DeprecationWarning)
            LPNode = POINTER("IncompleteArgNode")
        memset = self.libc.memset
        memset.argtypes = [LPNode, c_int32, c_size_t]
        memset.restype = c_void_p

        class IncompleteArgNode(Structure):
            _fields_ = [("value", c_int32), ("next", LPNode)]

        # Completed after argtypes were set: the call uses the completed type.
        LPNode.set_type(IncompleteArgNode)
        node = IncompleteArgNode()
        self.assertEqual(memset(pointer(node), 1, 4), addressof(node))
        self.assertEqual(node.value, 0x01010101)
        memset(byref(node), 2, 4)
        self.assertEqual(node.value, 0x02020202)



# ─── cast() with POINTER target ───

class TestCastWithPOINTER(unittest.TestCase):
    """Test cast() with POINTER target"""

    def test_cast_array_to_pointer(self):
        """Python: cast(arr, POINTER(c_int32))"""
        arr = (c_int32 * 3)(100, 200, 300)
        p = cast(arr, POINTER(c_int32))
        self.assertEqual(p[0], 100)
        self.assertEqual(p[1], 200)
        self.assertEqual(p[2], 300)

    def test_cast_c_void_p_to_pointer(self):
        """Python: cast(c_void_p(addr), POINTER(c_int32))"""
        val = c_int32(12345)
        addr = addressof(val)
        voidP = c_void_p(addr)
        p = cast(voidP, POINTER(c_int32))
        self.assertEqual(p[0], 12345)

    def test_cast_preserves_type(self):
        """cast returns correctly typed pointer"""
        val = c_double(3.14)
        p = pointer(val)
        p2 = cast(p, POINTER(c_double))
        self.assertAlmostEqual(p2[0], 3.14, places=2)

    def test_cast_pointer_to_different_type(self):
        """cast reinterprets memory as different type"""
        val = c_float(1.0)
        p = pointer(val)
        p2 = cast(p, POINTER(c_uint32))
        # IEEE 754: float 1.0 = 0x3F800000
        self.assertEqual(p2[0], 0x3F800000)

    def test_cast_write_through(self):
        """cast pointer allows write-through"""
        arr = (c_int32 * 2)(0, 0)
        p = cast(arr, POINTER(c_int32))
        p[0] = 111
        p[1] = 222
        self.assertEqual(arr[0], 111)
        self.assertEqual(arr[1], 222)

    def test_cast_requires_pointer_target_type(self):
        class Plain(Structure):
            _fields_ = [("x", c_int32)]

        with self.assertRaisesRegex(TypeError, r"^cast\(\) argument 2 must be a pointer type, not c_"):
            cast(0x1234, c_int32)
        with self.assertRaisesRegex(TypeError, r"^cast\(\) argument 2 must be a pointer type, not Plain$"):
            cast(0x1234, Plain)
        for source in (0, None):
            with self.assertRaises(TypeError):
                cast(source, c_int32)

    def test_cast_none_gives_null_pointer(self):
        self.assertFalse(bool(cast(None, POINTER(c_int32))))
        self.assertIsNone(cast(None, c_void_p).value)


# ─── Additional addressof() tests ───

class TestAddressofExtras(unittest.TestCase):
    """Additional addressof() tests"""

    def test_struct_addressof(self):
        class Point(Structure):
            _fields_ = [("x", c_int32), ("y", c_int32)]
        pt = Point(10, 20)
        addr = addressof(pt)
        self.assertIsInstance(addr, int)
        self.assertGreater(addr, 0)

    def test_addressof_roundtrip(self):
        """addressof -> cast -> read back"""
        x = c_int32(42)
        addr = addressof(x)
        p = cast(c_void_p(addr), POINTER(c_int32))
        self.assertEqual(p[0], 42)


# ─── Double array walk ───

class TestPointerDoubleArrayWalk(unittest.TestCase):
    """Test pointer walk on double arrays"""

    def test_double_array_walk(self):
        arr = (c_double * 3)(1.1, 2.2, 3.3)
        p = cast(arr, POINTER(c_double))
        self.assertAlmostEqual(p[0], 1.1, places=1)
        self.assertAlmostEqual(p[1], 2.2, places=1)
        self.assertAlmostEqual(p[2], 3.3, places=1)


# ─── byref() ───

class TestByref(unittest.TestCase):
    """Test byref() function"""

    def test_byref_returns_reference(self):
        """byref is lightweight alternative to pointer"""
        x = c_int32(42)
        ref = byref(x)
        self.assertIsNotNone(ref)

    def test_byref_struct(self):
        class Point(Structure):
            _fields_ = [("x", c_int32), ("y", c_int32)]
        pt = Point(10, 20)
        ref = byref(pt)
        self.assertIsNotNone(ref)


class TestCastBufferToPointer(unittest.TestCase):
    """Python: `cast(buf, POINTER(T))` produce un pointer alla memoria di buf.
    Regressione di parity con node-ctypes (dove un vecchio bug faceva SIGSEGV
    interpretando i byte del buffer come valore pointer)."""

    def test_cast_points_to_buffer_memory(self):
        # In Python ctypes la prassi è usare un array come storage e
        # castare alla POINTER(T) desiderata.
        buf = (c_int32 * 1)(0x12345678)
        p = cast(buf, POINTER(c_int32))
        self.assertEqual(p.contents.value, 0x12345678)


class TestPointerArithmetic(unittest.TestCase):
    """Python: `cast(arr, POINTER(T))` + `p[i]` per index walk."""

    def test_indexing_via_cast(self):
        IntArr5 = c_int32 * 5
        arr = IntArr5(10, 20, 30, 40, 50)
        p = cast(arr, POINTER(c_int32))
        for i in range(5):
            self.assertEqual(p[i], (i + 1) * 10)

    def test_write_via_indexing(self):
        IntArr3 = c_int32 * 3
        arr = IntArr3(0, 0, 0)
        p = cast(arr, POINTER(c_int32))
        p[0] = 11
        p[1] = 22
        p[2] = 33
        self.assertEqual(list(arr), [11, 22, 33])


class TestSelfRefPointer(unittest.TestCase):
    """Self-referential POINTER (linked list, tree)."""

    def test_pointer_does_not_finalize_incomplete_type(self):
        class Node(Structure):
            pass
        NodePointer = POINTER(Node)
        p = NodePointer()
        Node._fields_ = [("val", c_int32)]
        value = Node(7)
        p.contents = value
        self.assertEqual(p.contents.val, 7)
        self.assertEqual(addressof(p.contents), addressof(value))

    def test_linked_list_class_body(self):
        class Node(Structure):
            pass
        Node._fields_ = [("val", c_int32), ("next", POINTER(Node))]
        import ctypes as _c
        is_64 = _c.sizeof(_c.c_void_p) == 8
        self.assertEqual(sizeof(Node), 16 if is_64 else 8)

    def test_walk_two_element_chain(self):
        class Node(Structure):
            pass
        Node._fields_ = [("val", c_int32), ("next", POINTER(Node))]
        a = Node()
        a.val = 1
        b = Node()
        b.val = 2
        a.next = pointer(b)
        self.assertTrue(bool(a.next))
        self.assertEqual(a.next.contents.val, 2)


class TestPointerSlotViews(unittest.TestCase):
    """Pointers read from array elements and fields stay views of their slot."""

    def test_array_element_pointer_tracks_slot_updates(self):
        a = c_int32(5)
        b = c_int32(11)
        pa = (POINTER(c_int32) * 2)(pointer(a))
        el = pa[0]
        pa[0] = pointer(b)
        self.assertEqual(el.contents.value, 11)

    def test_structure_field_pointer_tracks_slot_updates(self):
        class Holder(Structure):
            _fields_ = [("p", POINTER(c_int32))]

        a = c_int32(5)
        b = c_int32(11)
        s = Holder(pointer(a))
        f = s.p
        s.p = pointer(b)
        self.assertEqual(f.contents.value, 11)

    def test_pointer_to_field_pointer_targets_the_slot(self):
        class Holder(Structure):
            _fields_ = [("p", POINTER(c_int32))]

        s = Holder(pointer(c_int32(5)))
        self.assertEqual(addressof(pointer(s.p).contents), addressof(s))


class TestPointerFields(unittest.TestCase):
    def test_pointer_field_rejects_incompatible_values(self):
        class S(Structure):
            _fields_ = [("p", POINTER(c_int32))]

        x = c_int32(3)

        class A:
            @property
            def _as_parameter_(self):
                return pointer(x)

        s = S()
        with self.assertRaises(TypeError):
            s.p = pointer(c_double(1.5))
        with self.assertRaisesRegex(TypeError, "^expected LP_c_\\w+ instance, got A$"):
            s.p = A()
        with self.assertRaisesRegex(TypeError, "^expected LP_c_\\w+ instance, got (_ctypes\\.)?CArgObject$"):
            s.p = byref(x)
        with self.assertRaisesRegex(TypeError, "^expected LP_c_\\w+ instance, got bool$"):
            s.p = True
        s.p = pointer(x)
        self.assertEqual(s.p.contents.value, 3)


class TestFunctionPointerPointers(unittest.TestCase):
    def test_pointer_to_function_pointer_instance(self):
        CB = CFUNCTYPE(c_int32)
        cb = CB(lambda: 3)
        pf = pointer(cb)
        self.assertEqual(POINTER(CB).__name__, "LP_CFunctionType")
        self.assertEqual(pf[0](), 3)
        self.assertEqual(pf.contents(), 3)
        other = CFUNCTYPE(c_int32, c_int32)(lambda x: x)
        with self.assertRaisesRegex(TypeError, "^incompatible types"):
            pf[0] = other

    def test_function_pointer_slot_rejects_data_pointers(self):
        CB = CFUNCTYPE(c_int32)
        slots = (CB * 1)()
        pf = cast(slots, POINTER(CB))
        for value in (pointer(c_int32(1)), 1234, None):
            with self.assertRaises(TypeError):
                pf[0] = value
        four = CB(lambda: 4)
        pf[0] = four
        self.assertEqual(pf[0](), 4)
        five = CB(lambda: 5)
        pf.contents = five
        self.assertEqual(pf[0](), 5)
        self.assertEqual(slots[0](), 4)


class TestPointerSizeofAlignment(unittest.TestCase):
    def test_pointer_sizeof_alignment(self):
        p = pointer(c_int32(5))
        self.assertEqual(sizeof(p), sizeof(c_void_p))
        self.assertEqual(alignment(p), alignment(c_void_p))
        self.assertEqual(sizeof(POINTER(c_int32)), sizeof(c_void_p))

    def test_function_pointer_sizeof_alignment(self):
        F = CFUNCTYPE(c_int32, c_int32)
        for f in (F(lambda x: x), F(1234)):
            self.assertEqual(sizeof(f), sizeof(c_void_p))
            self.assertEqual(alignment(f), alignment(c_void_p))


if __name__ == '__main__':
    unittest.main()
