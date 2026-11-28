import unittest
from ctypes import (
    CDLL,
    POINTER,
    Structure,
    Union,
    alignment,
    byref,
    c_byte,
    c_char_p,
    c_int,
    c_int8,
    c_int16,
    c_int32,
    c_int64,
    c_long,
    c_longlong,
    c_short,
    c_ubyte,
    c_uint,
    c_uint8,
    c_uint16,
    c_uint32,
    c_uint64,
    c_ulong,
    c_ulonglong,
    c_ushort,
    c_void_p,
    sizeof,
    string_at,
    addressof,
)
from .._support import FIXTURE

TEST_PATTERN = 0xAE7596DB


class SingleInt(Structure):
    _fields_ = [("a", c_int)]


class SingleInt_Union(Union):
    _fields_ = [("a", c_int)]


class SingleU32(Structure):
    _fields_ = [("a", c_uint32)]


class SimpleStruct(Structure):
    _fields_ = [("x", c_int32), ("y", c_int8), ("z", c_uint16)]


class SimpleUnion(Union):
    _fields_ = [("x", c_int32), ("y", c_int8), ("z", c_uint16)]


class ManyTypes(Structure):
    _fields_ = [
        ("i8", c_int8),
        ("u8", c_uint8),
        ("i16", c_int16),
        ("u16", c_uint16),
        ("i32", c_int32),
        ("u32", c_uint32),
        ("i64", c_int64),
        ("u64", c_uint64),
    ]


class ManyTypesU(Union):
    _fields_ = list(ManyTypes._fields_)


class Nested(Structure):
    _fields_ = [("a", SimpleStruct), ("b", SimpleUnion), ("anon", SimpleStruct)]
    _anonymous_ = ["anon"]


class Packed1(Structure):
    _pack_ = 1
    _layout_ = "ms"
    _fields_ = [("a", c_int8), ("b", c_int64)]


class Packed2(Structure):
    _pack_ = 2
    _layout_ = "ms"
    _fields_ = [("a", c_int8), ("b", c_int64)]


class Packed3(Structure):
    _pack_ = 4
    _layout_ = "ms"
    _fields_ = [("a", c_int8), ("b", c_int64)]


class Packed4(Structure):
    _pack_ = 8
    _layout_ = "ms"
    _fields_ = [("a", c_int8), ("b", c_int64)]


class X86_32EdgeCase(Structure):
    _fields_ = [("a", c_int32), ("b", c_int64), ("c", c_int32)]


class MSBitFieldExample(Structure):
    _fields_ = [("a", c_uint, 4), ("b", c_uint, 5), ("c", c_uint, 7)]


class MSStraddlingExample(Structure):
    _fields_ = [("first", c_uint, 9), ("second", c_uint, 7), ("may_straddle", c_uint, 30), ("last", c_uint, 18)]


class IntBits(Structure):
    _fields_ = [
        ("A", c_int, 1),
        ("B", c_int, 2),
        ("C", c_int, 3),
        ("D", c_int, 4),
        ("E", c_int, 5),
        ("F", c_int, 6),
        ("G", c_int, 7),
        ("H", c_int, 8),
        ("I", c_int, 9),
    ]


class Bits(Structure):
    _fields_ = [*IntBits._fields_, ("M", c_short, 1), ("N", c_short, 2), ("O", c_short, 3), ("P", c_short, 4), ("Q", c_short, 5), ("R", c_short, 6), ("S", c_short, 7)]


class IntBits_MSVC(Structure):
    _layout_ = "ms"
    _fields_ = list(IntBits._fields_)


class Bits_MSVC(Structure):
    _layout_ = "ms"
    _fields_ = list(Bits._fields_)


class I64Bits(Structure):
    _fields_ = [("a", c_int64, 1), ("b", c_int64, 62), ("c", c_int64, 1)]


class U64Bits(Structure):
    _fields_ = [("a", c_uint64, 1), ("b", c_uint64, 62), ("c", c_uint64, 1)]


class Mixed1(Structure):
    _fields_ = [("a", c_byte, 4), ("b", c_int, 4)]


class Mixed2(Structure):
    _fields_ = [("a", c_byte, 4), ("b", c_int32, 32)]


class Mixed3(Structure):
    _fields_ = [("a", c_byte, 4), ("b", c_ubyte, 4)]


class Mixed4(Structure):
    _fields_ = [("a", c_short, 4), ("b", c_short, 4), ("c", c_int, 24), ("d", c_short, 4), ("e", c_short, 4), ("f", c_int, 24)]


class Mixed5(Structure):
    _fields_ = [("A", c_uint, 1), ("B", c_ushort, 16)]


class Mixed6(Structure):
    _fields_ = [("A", c_ulonglong, 1), ("B", c_uint, 32)]


class Mixed7(Structure):
    _fields_ = [("A", c_uint32), ("B", c_uint32, 20), ("C", c_uint64, 24)]


class Mixed8_a(Structure):
    _fields_ = [("A", c_uint32), ("B", c_uint32, 32), ("C", c_ulonglong, 1)]


class Mixed8_b(Structure):
    _fields_ = [("A", c_uint32), ("B", c_uint32), ("C", c_ulonglong, 1)]


class Mixed9(Structure):
    _fields_ = [("A", c_uint8), ("B", c_uint32, 1)]


class Mixed10(Structure):
    _fields_ = [("A", c_uint32, 1), ("B", c_uint64, 1)]


class Example_gh_95496(Structure):
    _fields_ = [("A", c_uint32, 1), ("B", c_uint64, 1)]


class Example_gh_84039_bad(Structure):
    _pack_ = 1
    _layout_ = "ms"
    _fields_ = [
        ("a0", c_uint8, 1),
        ("a1", c_uint8, 1),
        ("a2", c_uint8, 1),
        ("a3", c_uint8, 1),
        ("a4", c_uint8, 1),
        ("a5", c_uint8, 1),
        ("a6", c_uint8, 1),
        ("a7", c_uint8, 1),
        ("b0", c_uint16, 4),
        ("b1", c_uint16, 12),
    ]


class Example_gh_84039_good_a(Structure):
    _pack_ = 1
    _layout_ = "ms"
    _fields_ = [(f"a{i}", c_uint8, 1) for i in range(8)]


class Example_gh_84039_good(Structure):
    _pack_ = 1
    _layout_ = "ms"
    _fields_ = [("a", Example_gh_84039_good_a), ("b0", c_uint16, 4), ("b1", c_uint16, 12)]


class Example_gh_73939(Structure):
    _pack_ = 1
    _layout_ = "ms"
    _fields_ = [
        ("P", c_uint16),
        ("L", c_uint16, 9),
        ("Pro", c_uint16, 1),
        ("G", c_uint16, 1),
        ("IB", c_uint16, 1),
        ("IR", c_uint16, 1),
        ("R", c_uint16, 3),
        ("T", c_uint32, 10),
        ("C", c_uint32, 20),
        ("R2", c_uint32, 2),
    ]


class Example_gh_86098(Structure):
    _fields_ = [("a", c_uint8, 8), ("b", c_uint8, 8), ("c", c_uint32, 16)]


class Example_gh_86098_pack(Structure):
    _pack_ = 1
    _layout_ = "ms"
    _fields_ = [("a", c_uint8, 8), ("b", c_uint8, 8), ("c", c_uint32, 16)]


class AnonBitfields(Structure):
    class X(Structure):
        _fields_ = [("a", c_byte, 4), ("b", c_ubyte, 4)]

    _anonymous_ = ["_"]
    _fields_ = [("_", X), ("y", c_byte)]


TESTCASES = {
    cls.__name__: cls
    for cls in [
        SingleInt,
        SingleInt_Union,
        SingleU32,
        SimpleStruct,
        SimpleUnion,
        ManyTypes,
        ManyTypesU,
        Nested,
        Packed1,
        Packed2,
        Packed3,
        Packed4,
        X86_32EdgeCase,
        MSBitFieldExample,
        MSStraddlingExample,
        IntBits,
        Bits,
        IntBits_MSVC,
        Bits_MSVC,
        I64Bits,
        U64Bits,
        Mixed1,
        Mixed2,
        Mixed3,
        Mixed4,
        Mixed5,
        Mixed6,
        Mixed7,
        Mixed8_a,
        Mixed8_b,
        Mixed9,
        Mixed10,
        Example_gh_95496,
        Example_gh_84039_bad,
        Example_gh_84039_good_a,
        Example_gh_84039_good,
        Example_gh_73939,
        Example_gh_86098,
        Example_gh_86098_pack,
        AnonBitfields,
    ]
}

for _n, _signedness, _ctype in [
    (8, "", c_int8),
    (8, "u", c_uint8),
    (16, "", c_int16),
    (16, "u", c_uint16),
    (32, "", c_int32),
    (32, "u", c_uint32),
    (64, "", c_int64),
    (64, "u", c_uint64),
]:
    TESTCASES[f"Struct331_{_signedness}{_n}"] = type(
        f"Struct331_{_signedness}{_n}", (Structure,), {"_fields_": [("a", _ctype, 3), ("b", _ctype, 3), ("c", _ctype, 1)]}
    )
    TESTCASES[f"Struct1x1_{_signedness}{_n}"] = type(
        f"Struct1x1_{_signedness}{_n}", (Structure,), {"_fields_": [("a", _ctype, 1), ("b", _ctype, _n - 2), ("c", _ctype, 1)]}
    )
    TESTCASES[f"Struct1nx1_{_signedness}{_n}"] = type(
        f"Struct1nx1_{_signedness}{_n}",
        (Structure,),
        {"_fields_": [("a", _ctype, 1), ("full", _ctype), ("b", _ctype, _n - 2), ("c", _ctype, 1)]},
    )
    TESTCASES[f"Struct3xx_{_signedness}{_n}"] = type(
        f"Struct3xx_{_signedness}{_n}",
        (Structure,),
        {"_fields_": [("a", _ctype, 3), ("b", _ctype, _n - 2), ("c", _ctype, _n - 2)]},
    )


def leaf_paths(cls, prefix=()):
    for field_desc in cls._fields_:
        fname, ftp = field_desc[0], field_desc[1]
        sub_prefix = prefix if fname in getattr(cls, "_anonymous_", ()) else (*prefix, fname)
        if hasattr(ftp, "_fields_"):
            yield from leaf_paths(ftp, sub_prefix)
        else:
            yield sub_prefix


class GeneratedTest(unittest.TestCase):
    def test_generated_data(self):
        dll = CDLL(str(FIXTURE))
        fn = dll.fixture_generated_test_data
        fn.argtypes = [c_char_p, POINTER(c_int32), POINTER(c_int32), c_void_p, c_int32, POINTER(c_int32)]
        fn.restype = c_int32

        snap_buf = bytearray(16384)
        snap_c = (c_uint8 * len(snap_buf)).from_buffer(snap_buf)

        for name, cls in TESTCASES.items():
            c_size = c_int32()
            c_align = c_int32()
            c_count = c_int32()
            rc = fn(name.encode("ascii"), byref(c_size), byref(c_align), snap_c, len(snap_buf), byref(c_count))
            if rc == 0:
                continue
            self.assertEqual(rc, 1, f"{name} unexpected rc={rc}")
            self.assertEqual(sizeof(cls), c_size.value, name)
            self.assertEqual(alignment(cls), c_align.value, name)

            obj = cls()
            snap_idx = 0
            sz = sizeof(cls)
            for path in leaf_paths(cls):
                for val in (-1, 1, TEST_PATTERN, 0):
                    target = obj
                    for part in path[:-1]:
                        target = getattr(target, part)
                    setattr(target, path[-1], val)
                    py_mem = string_at(addressof(obj), sz)
                    c_mem = bytes(snap_buf[snap_idx * sz : (snap_idx + 1) * sz])
                    self.assertEqual(py_mem, c_mem, f"{name}.{'.'.join(path)}={val}")
                    snap_idx += 1
            self.assertEqual(snap_idx, c_count.value, name)


if __name__ == "__main__":
    unittest.main()
