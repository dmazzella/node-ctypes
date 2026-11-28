"""
Test Arrays - Cross Platform
Tests array creation, indexing, iteration, in structs, in functions
"""

import unittest
from ctypes import addressof, alignment, c_int8, c_int32, c_uint8, c_double, c_float, c_char, sizeof, Structure, Union
from ctypes import Array, POINTER, byref, c_int, c_long, c_uint, c_ulong, c_wchar, create_string_buffer, create_unicode_buffer, pointer

class TestArrays(unittest.TestCase):
    def test_array_creation(self):
        """Test create fixed-size arrays"""
        IntArray5 = c_int32 * 5
        
        self.assertEqual(sizeof(IntArray5), 20)  # 5 * 4 bytes
    
    def test_array_initialization(self):
        """Test initialize arrays with values"""
        IntArray5 = c_int32 * 5
        arr = IntArray5(1, 2, 3, 4, 5)
        
        self.assertEqual(arr[0], 1)
        self.assertEqual(arr[4], 5)
    
    def test_partial_initialization(self):
        """Test partial initialization"""
        IntArray5 = c_int32 * 5
        arr = IntArray5(1, 2, 3)  # Rest filled with 0
        
        self.assertEqual(arr[0], 1)
        self.assertEqual(arr[2], 3)
        self.assertEqual(arr[3], 0)
        self.assertEqual(arr[4], 0)
    
    def test_array_indexing_read(self):
        """Test array indexing for reading"""
        IntArray5 = c_int32 * 5
        arr = IntArray5(10, 20, 30, 40, 50)
        
        self.assertEqual(arr[0], 10)
        self.assertEqual(arr[1], 20)
        self.assertEqual(arr[2], 30)
        self.assertEqual(arr[3], 40)
        self.assertEqual(arr[4], 50)
    
    def test_array_indexing_write(self):
        """Test array indexing for writing"""
        IntArray5 = c_int32 * 5
        arr = IntArray5(1, 2, 3, 4, 5)
        
        arr[0] = 100
        arr[4] = 500
        
        self.assertEqual(arr[0], 100)
        self.assertEqual(arr[4], 500)
    
    def test_float_arrays(self):
        """Test float arrays"""
        FloatArray3 = c_float * 3
        arr = FloatArray3(1.5, 2.5, 3.5)
        
        self.assertAlmostEqual(arr[0], 1.5, places=4)
        self.assertAlmostEqual(arr[1], 2.5, places=4)
        self.assertAlmostEqual(arr[2], 3.5, places=4)
        
        arr[1] = 99.9
        self.assertAlmostEqual(arr[1], 99.9, places=4)
    
    def test_array_iteration(self):
        """Test array iteration"""
        IntArray5 = c_int32 * 5
        arr = IntArray5(1, 2, 3, 4, 5)
        
        values = list(arr)
        self.assertEqual(values, [1, 2, 3, 4, 5])
    
    def test_arrays_in_structs(self):
        """Test array fields in structs"""
        class Data(Structure):
            _fields_ = [
                ("count", c_int32),
                ("values", c_int32 * 10)
            ]
        
        data = Data()
        data.count = 5
        for i in range(10):
            data.values[i] = i + 1
        
        self.assertEqual(data.count, 5)
        self.assertEqual(data.values[0], 1)
        self.assertEqual(data.values[9], 10)
    
    def test_modify_array_in_struct(self):
        """Test modifying array elements in structs"""
        class Data(Structure):
            _fields_ = [
                ("values", c_int32 * 5)
            ]
        
        data = Data()
        data.values[0] = 1
        data.values[1] = 2
        data.values[2] = 3
        data.values[3] = 4
        data.values[4] = 5
        
        data.values[2] = 999
        
        self.assertEqual(data.values[2], 999)
    
    def test_uint8_arrays(self):
        """Test uint8 arrays"""
        ByteArray = c_uint8 * 4
        arr = ByteArray(0xFF, 0xAB, 0xCD, 0xEF)
        
        self.assertEqual(arr[0], 0xFF)
        self.assertEqual(arr[1], 0xAB)
        self.assertEqual(arr[2], 0xCD)
        self.assertEqual(arr[3], 0xEF)
    
    def test_double_arrays(self):
        """Test double arrays"""
        DoubleArray = c_double * 3
        arr = DoubleArray(3.14159, 2.71828, 1.61803)
        
        self.assertAlmostEqual(arr[0], 3.14159, places=5)
        self.assertAlmostEqual(arr[1], 2.71828, places=5)
        self.assertAlmostEqual(arr[2], 1.61803, places=5)
    
    def test_empty_array_creation(self):
        """Test empty array creation"""
        IntArray5 = c_int32 * 5
        arr = IntArray5()  # All zeros
        
        self.assertEqual(arr[0], 0)
        self.assertEqual(arr[4], 0)
    
    def test_from_buffer_shares_memory(self):
        """(c_int32 * 3).from_buffer shares the memory"""
        IntArray3 = c_int32 * 3
        buf = bytearray(16)
        arr = IntArray3.from_buffer(buf, 4)
        arr[1] = 7
        self.assertEqual(int.from_bytes(buf[8:12], "little", signed=True), 7)
        buf[4:8] = (-3).to_bytes(4, "little", signed=True)
        self.assertEqual(arr[0], -3)
        self.assertEqual(addressof(arr), addressof(c_uint8.from_buffer(buf)) + 4)
        with self.assertRaises(ValueError):
            IntArray3.from_buffer(buf, 8)

    def test_from_buffer_copy(self):
        """(c_int32 * 3).from_buffer_copy copies the bytes"""
        IntArray3 = c_int32 * 3
        source = IntArray3(1, 2, 3)
        arr = IntArray3.from_buffer_copy(source)
        arr[0] = 100
        self.assertEqual(list(arr), [100, 2, 3])
        self.assertEqual(source[0], 1)
        with self.assertRaises(ValueError):
            IntArray3.from_buffer_copy(bytes(8))

    def test_from_address(self):
        """(c_int32 * 3).from_address is the memory at the address"""
        IntArray3 = c_int32 * 3
        source = IntArray3(1, 2, 3)
        arr = IntArray3.from_address(addressof(source))
        self.assertEqual(list(arr), [1, 2, 3])
        arr[2] = 30
        self.assertEqual(source[2], 30)
        source[0] = 10
        self.assertEqual(arr[0], 10)

    def test_string_as_byte_array(self):
        """Test create arrays from strings"""
        CharArray = c_char * 100
        arr = CharArray()
        s = b'Hello, World!'
        for i, c in enumerate(s):
            arr[i] = c
        
        # Should contain ASCII values
        self.assertEqual(arr[0], b'H')
        self.assertEqual(arr[1], b'e')
        self.assertEqual(arr[7], b'W')

    def test_array_length(self):
        IntArray5 = c_int32 * 5
        arr = IntArray5(10, 20, 30, 40, 50)
        self.assertEqual(len(arr), 5)
        self.assertEqual(sizeof(arr), 20)
        total = 0
        for i in range(len(arr)):
            total += arr[i]
        self.assertEqual(total, 150)

    def test_too_many_initializers_and_out_of_range_index(self):
        Int3 = c_int32 * 3
        with self.assertRaisesRegex(IndexError, r"^invalid index$"):
            Int3(1, 2, 3, 4)
        a = Int3(1, 2, 3)
        with self.assertRaisesRegex(IndexError, r"^invalid index$"):
            a[5] = 99
        self.assertEqual(list(a), [1, 2, 3])

    def test_arrays_of_aggregates(self):
        class P(Structure):
            _fields_ = [("x", c_int32), ("y", c_int8)]

        A = P * 3
        self.assertEqual(sizeof(A), 24)
        self.assertEqual(alignment(A), 4)
        a = A()
        a[1].x = 5
        a[2] = P(7, 1)
        self.assertEqual([a[1].x, a[2].x, a[2].y], [5, 7, 1])

        class S(Structure):
            _fields_ = [("n", c_int32), ("pts", A)]

        s = S()
        s.pts[2].y = 9
        self.assertEqual(s.pts[2].y, 9)
        self.assertEqual(sizeof(S), 28)

        class U(Union):
            _fields_ = [("i", c_int32), ("f", c_float)]

        b = (U * 2)()
        b[1].i = 3
        self.assertEqual(b[1].i, 3)

    def test_initializer_values_checked_before_count(self):
        with self.assertRaisesRegex(TypeError, r"^'float' object cannot be interpreted as an integer$"):
            (c_uint8 * 2)(float("-inf"), 1, 2)
        with self.assertRaisesRegex(IndexError, r"^invalid index$"):
            (c_uint8 * 2)(1, 2, 3)

    def test_zero_size_element_slices(self):
        class E(Structure):
            _fields_ = []

        part = (E * 3)()[0:2]
        self.assertEqual(len(part), 2)
        self.assertTrue(all(isinstance(e, E) for e in part))

    def test_char_array_value_and_raw_reject_c_data(self):
        a = (c_char * 4)()
        for value, name in (((c_int32 * 2)(1, 2), r"c_\w+_Array_2"), (create_string_buffer(2), "c_char_Array_2"), (byref(c_int32(1)), "_ctypes.CArgObject")):
            with self.assertRaisesRegex(TypeError, r"^bytes expected instead of %s instance$" % name):
                a.value = value
        with self.assertRaisesRegex(TypeError, r"^a bytes-like object is required, not 'str'$"):
            a.raw = "ab"
        with self.assertRaisesRegex(TypeError, r"^a bytes-like object is required, not '_ctypes.CArgObject'$"):
            a.raw = byref(c_int32(1))
        a.raw = (c_uint8 * 2)(0x61, 0x62)
        self.assertEqual(a.raw, b"ab\x00\x00")

    def test_char_array_elements_accept_string_buffers(self):
        A = (c_char * 4) * 2
        a = A(create_string_buffer(b"zz", 4))
        a[1] = create_string_buffer(b"yy", 4)
        self.assertEqual([a[0].value, a[1].value], [b"zz", b"yy"])
        with self.assertRaisesRegex(TypeError, r"^incompatible types, c_char_Array_5 instance instead of c_char_Array_4 instance$"):
            a[0] = create_string_buffer(b"zz", 5)
        w = ((c_wchar * 3) * 2)()
        w[1] = create_unicode_buffer("ab", 3)
        self.assertEqual(w[1].value, "ab")

        class S(Structure):
            _fields_ = [("g", (c_char * 4) * 2)]

        s = S()
        s.g = (create_string_buffer(b"pq", 4),)
        self.assertEqual([s.g[0].value, s.g[1].value], [b"pq", b""])

    def test_platform_alias_array_and_pointer_types(self):
        if c_long is not c_int:
            self.skipTest("c_long is not c_int on this platform")

        class S(Structure):
            _fields_ = [("pp", POINTER(POINTER(c_long))), ("pa", POINTER(c_long) * 2), ("parr", POINTER(c_ulong * 4))]

        s = S()
        s.pp = pointer(pointer(c_int(1)))
        s.pa = (POINTER(c_int) * 2)(pointer(c_int(2)))
        s.parr = pointer((c_uint * 4)(3))
        self.assertEqual([s.pp.contents.contents.value, s.pa[0].contents.value, s.parr.contents[0]], [1, 2, 3])
        arr = (c_int * 3)(4)
        self.assertIs((c_long * 3).from_param(arr), arr)

    def test_array_subclass_is_its_own_type(self):
        class T(Array):
            _type_ = c_int
            _length_ = 3

        class U(T):
            pass

        class V(Array):
            _type_ = c_int
            _length_ = 3

        A3 = c_int * 3

        class S(Structure):
            _fields_ = [("t", T), ("a", A3)]

        s = S()
        s.t = T(1, 2, 3)
        s.t = U(4, 5, 6)
        self.assertEqual(list(s.t), [4, 5, 6])
        with self.assertRaisesRegex(TypeError, r"incompatible types, c_(int|int32|long)_Array_3 instance instead of T instance"):
            s.t = A3(1, 2, 3)
        with self.assertRaisesRegex(TypeError, r"incompatible types, V instance instead of T instance"):
            s.t = V(1, 2, 3)
        with self.assertRaisesRegex(TypeError, r"incompatible types, T instance instead of c_(int|int32|long)_Array_3 instance"):
            s.a = T(1, 2, 3)

        u = U(1, 2, 3)
        self.assertIs(T.from_param(u), u)
        with self.assertRaisesRegex(TypeError, r"expected T instance instead of c_(int|int32|long)_Array_3"):
            T.from_param(A3(1, 2, 3))
        with self.assertRaisesRegex(TypeError, r"expected U instance instead of T"):
            U.from_param(T(1, 2, 3))
        with self.assertRaisesRegex(TypeError, r"expected c_(int|int32|long)_Array_3 instance instead of T"):
            A3.from_param(T(1, 2, 3))

        p = pointer(T(1, 2, 3))
        p[0] = U(7, 8, 9)
        self.assertEqual(p[0][0], 7)
        with self.assertRaises(TypeError):
            p[0] = A3(1, 2, 3)
        items = (T * 2)()
        items[1] = U(1, 2, 3)
        self.assertEqual(items[1][2], 3)
        with self.assertRaises(TypeError):
            items[0] = A3(1, 2, 3)
        with self.assertRaises(TypeError):
            (A3 * 2)()[0] = T(1, 2, 3)

    def test_from_buffer_checks(self):
        with self.assertRaisesRegex(ValueError, r"Buffer size too small \(4 instead of at least 8 bytes\)"):
            (c_int32 * 2).from_buffer(bytearray(4))
        with self.assertRaisesRegex(ValueError, "offset cannot be negative"):
            (c_int32 * 2).from_buffer_copy(bytes(8), -1)
        with self.assertRaisesRegex(ValueError, r"Buffer size too small \(2 instead of at least 7 bytes\)"):
            (c_int32 * 1).from_buffer(bytearray(2), 3)
        self.assertEqual(list((c_uint8 * 2).from_buffer_copy(bytes([1, 2, 3]), True)), [2, 3])
        self.assertEqual(list((c_uint8 * 2).from_buffer(bytearray([1, 2, 3]), True)), [2, 3])

if __name__ == '__main__':
    unittest.main()
