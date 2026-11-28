import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CDLL,
  POINTER,
  Structure,
  Union,
  addressof,
  alignment,
  byref,
  c_byte,
  c_char_p,
  c_int,
  c_int8,
  c_int16,
  c_int32,
  c_int64,
  c_longlong,
  c_short,
  c_ubyte,
  c_uint,
  c_uint8,
  c_uint16,
  c_uint32,
  c_uint64,
  c_ulonglong,
  c_ushort,
  c_void_p,
  sizeof,
  string_at,
} from "node-ctypes";
import { FIXTURE } from "../_support.js";

const TEST_PATTERN = 0xae7596db;

class SingleInt extends Structure {
  static _fields_ = [["a", c_int]];
}
class SingleInt_Union extends Union {
  static _fields_ = [["a", c_int]];
}
class SingleU32 extends Structure {
  static _fields_ = [["a", c_uint32]];
}
class SimpleStruct extends Structure {
  static _fields_ = [
    ["x", c_int32],
    ["y", c_int8],
    ["z", c_uint16],
  ];
}
class SimpleUnion extends Union {
  static _fields_ = [
    ["x", c_int32],
    ["y", c_int8],
    ["z", c_uint16],
  ];
}
class ManyTypes extends Structure {
  static _fields_ = [
    ["i8", c_int8],
    ["u8", c_uint8],
    ["i16", c_int16],
    ["u16", c_uint16],
    ["i32", c_int32],
    ["u32", c_uint32],
    ["i64", c_int64],
    ["u64", c_uint64],
  ];
}
class ManyTypesU extends Union {
  static _fields_ = [...ManyTypes._fields_];
}
class Nested extends Structure {
  static _anonymous_ = ["anon"];
  static _fields_ = [
    ["a", SimpleStruct],
    ["b", SimpleUnion],
    ["anon", SimpleStruct],
  ];
}
class Packed1 extends Structure {
  static _pack_ = 1;
  static _layout_ = "ms";
  static _fields_ = [
    ["a", c_int8],
    ["b", c_int64],
  ];
}
class Packed2 extends Structure {
  static _pack_ = 2;
  static _layout_ = "ms";
  static _fields_ = [
    ["a", c_int8],
    ["b", c_int64],
  ];
}
class Packed3 extends Structure {
  static _pack_ = 4;
  static _layout_ = "ms";
  static _fields_ = [
    ["a", c_int8],
    ["b", c_int64],
  ];
}
class Packed4 extends Structure {
  static _pack_ = 8;
  static _layout_ = "ms";
  static _fields_ = [
    ["a", c_int8],
    ["b", c_int64],
  ];
}
class X86_32EdgeCase extends Structure {
  static _fields_ = [
    ["a", c_int32],
    ["b", c_int64],
    ["c", c_int32],
  ];
}
class MSBitFieldExample extends Structure {
  static _fields_ = [
    ["a", c_uint, 4],
    ["b", c_uint, 5],
    ["c", c_uint, 7],
  ];
}
class MSStraddlingExample extends Structure {
  static _fields_ = [
    ["first", c_uint, 9],
    ["second", c_uint, 7],
    ["may_straddle", c_uint, 30],
    ["last", c_uint, 18],
  ];
}
class IntBits extends Structure {
  static _fields_ = [
    ["A", c_int, 1],
    ["B", c_int, 2],
    ["C", c_int, 3],
    ["D", c_int, 4],
    ["E", c_int, 5],
    ["F", c_int, 6],
    ["G", c_int, 7],
    ["H", c_int, 8],
    ["I", c_int, 9],
  ];
}
class Bits extends Structure {
  static _fields_ = [...IntBits._fields_, ["M", c_short, 1], ["N", c_short, 2], ["O", c_short, 3], ["P", c_short, 4], ["Q", c_short, 5], ["R", c_short, 6], ["S", c_short, 7]];
}
class IntBits_MSVC extends Structure {
  static _layout_ = "ms";
  static _fields_ = [...IntBits._fields_];
}
class Bits_MSVC extends Structure {
  static _layout_ = "ms";
  static _fields_ = [...Bits._fields_];
}
class I64Bits extends Structure {
  static _fields_ = [
    ["a", c_int64, 1],
    ["b", c_int64, 62],
    ["c", c_int64, 1],
  ];
}
class U64Bits extends Structure {
  static _fields_ = [
    ["a", c_uint64, 1],
    ["b", c_uint64, 62],
    ["c", c_uint64, 1],
  ];
}
class Mixed1 extends Structure {
  static _fields_ = [
    ["a", c_byte, 4],
    ["b", c_int, 4],
  ];
}
class Mixed2 extends Structure {
  static _fields_ = [
    ["a", c_byte, 4],
    ["b", c_int32, 32],
  ];
}
class Mixed3 extends Structure {
  static _fields_ = [
    ["a", c_byte, 4],
    ["b", c_ubyte, 4],
  ];
}
class Mixed4 extends Structure {
  static _fields_ = [
    ["a", c_short, 4],
    ["b", c_short, 4],
    ["c", c_int, 24],
    ["d", c_short, 4],
    ["e", c_short, 4],
    ["f", c_int, 24],
  ];
}
class Mixed5 extends Structure {
  static _fields_ = [
    ["A", c_uint, 1],
    ["B", c_ushort, 16],
  ];
}
class Mixed6 extends Structure {
  static _fields_ = [
    ["A", c_ulonglong, 1],
    ["B", c_uint, 32],
  ];
}
class Mixed7 extends Structure {
  static _fields_ = [
    ["A", c_uint32],
    ["B", c_uint32, 20],
    ["C", c_uint64, 24],
  ];
}
class Mixed8_a extends Structure {
  static _fields_ = [
    ["A", c_uint32],
    ["B", c_uint32, 32],
    ["C", c_ulonglong, 1],
  ];
}
class Mixed8_b extends Structure {
  static _fields_ = [
    ["A", c_uint32],
    ["B", c_uint32],
    ["C", c_ulonglong, 1],
  ];
}
class Mixed9 extends Structure {
  static _fields_ = [
    ["A", c_uint8],
    ["B", c_uint32, 1],
  ];
}
class Mixed10 extends Structure {
  static _fields_ = [
    ["A", c_uint32, 1],
    ["B", c_uint64, 1],
  ];
}
class Example_gh_95496 extends Structure {
  static _fields_ = [
    ["A", c_uint32, 1],
    ["B", c_uint64, 1],
  ];
}
class Example_gh_84039_bad extends Structure {
  static _pack_ = 1;
  static _layout_ = "ms";
  static _fields_ = [
    ["a0", c_uint8, 1],
    ["a1", c_uint8, 1],
    ["a2", c_uint8, 1],
    ["a3", c_uint8, 1],
    ["a4", c_uint8, 1],
    ["a5", c_uint8, 1],
    ["a6", c_uint8, 1],
    ["a7", c_uint8, 1],
    ["b0", c_uint16, 4],
    ["b1", c_uint16, 12],
  ];
}
class Example_gh_84039_good_a extends Structure {
  static _pack_ = 1;
  static _layout_ = "ms";
  static _fields_ = Array.from({ length: 8 }, (_, i) => [`a${i}`, c_uint8, 1]);
}
class Example_gh_84039_good extends Structure {
  static _pack_ = 1;
  static _layout_ = "ms";
  static _fields_ = [
    ["a", Example_gh_84039_good_a],
    ["b0", c_uint16, 4],
    ["b1", c_uint16, 12],
  ];
}
class Example_gh_73939 extends Structure {
  static _pack_ = 1;
  static _layout_ = "ms";
  static _fields_ = [
    ["P", c_uint16],
    ["L", c_uint16, 9],
    ["Pro", c_uint16, 1],
    ["G", c_uint16, 1],
    ["IB", c_uint16, 1],
    ["IR", c_uint16, 1],
    ["R", c_uint16, 3],
    ["T", c_uint32, 10],
    ["C", c_uint32, 20],
    ["R2", c_uint32, 2],
  ];
}
class Example_gh_86098 extends Structure {
  static _fields_ = [
    ["a", c_uint8, 8],
    ["b", c_uint8, 8],
    ["c", c_uint32, 16],
  ];
}
class Example_gh_86098_pack extends Structure {
  static _pack_ = 1;
  static _layout_ = "ms";
  static _fields_ = [
    ["a", c_uint8, 8],
    ["b", c_uint8, 8],
    ["c", c_uint32, 16],
  ];
}
class InnerAnonX extends Structure {
  static _fields_ = [
    ["a", c_byte, 4],
    ["b", c_ubyte, 4],
  ];
}
class AnonBitfields extends Structure {
  static _anonymous_ = ["_"];
  static _fields_ = [
    ["_", InnerAnonX],
    ["y", c_byte],
  ];
}

const TESTCASES = {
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
};

for (const [n, signedness, ctype] of [
  [8, "", c_int8],
  [8, "u", c_uint8],
  [16, "", c_int16],
  [16, "u", c_uint16],
  [32, "", c_int32],
  [32, "u", c_uint32],
  [64, "", c_int64],
  [64, "u", c_uint64],
]) {
  TESTCASES[`Struct331_${signedness}${n}`] = class extends Structure {
    static _fields_ = [
      ["a", ctype, 3],
      ["b", ctype, 3],
      ["c", ctype, 1],
    ];
  };
  TESTCASES[`Struct1x1_${signedness}${n}`] = class extends Structure {
    static _fields_ = [
      ["a", ctype, 1],
      ["b", ctype, n - 2],
      ["c", ctype, 1],
    ];
  };
  TESTCASES[`Struct1nx1_${signedness}${n}`] = class extends Structure {
    static _fields_ = [
      ["a", ctype, 1],
      ["full", ctype],
      ["b", ctype, n - 2],
      ["c", ctype, 1],
    ];
  };
  TESTCASES[`Struct3xx_${signedness}${n}`] = class extends Structure {
    static _fields_ = [
      ["a", ctype, 3],
      ["b", ctype, n - 2],
      ["c", ctype, n - 2],
    ];
  };
}

function* leafPaths(cls, prefix = []) {
  const anon = new Set(cls._anonymous_ ?? []);
  for (const fieldDesc of cls._fields_) {
    const [fname, ftp] = fieldDesc;
    const subPrefix = anon.has(fname) ? prefix : [...prefix, fname];
    if (ftp && Array.isArray(ftp._fields_)) {
      yield* leafPaths(ftp, subPrefix);
    } else {
      yield subPrefix;
    }
  }
}

describe("GeneratedTest", function () {
  it("test_generated_data", function () {
    const dll = new CDLL(FIXTURE);
    try {
      const fn = dll.fixture_generated_test_data;
      fn.argtypes = [c_char_p, POINTER(c_int32), POINTER(c_int32), c_void_p, c_int32, POINTER(c_int32)];
      fn.restype = c_int32;

      const snapBuf = Buffer.alloc(16384);
      for (const [name, cls] of Object.entries(TESTCASES)) {
        const cSize = new c_int32();
        const cAlign = new c_int32();
        const cCount = new c_int32();
        const rc = fn(Buffer.from(name, "ascii"), byref(cSize), byref(cAlign), snapBuf, snapBuf.length, byref(cCount));
        if (rc === 0) continue;
        assert.equal(rc, 1, `${name} unexpected rc=${rc}`);
        assert.equal(sizeof(cls), cSize.value, name);
        assert.equal(alignment(cls), cAlign.value, name);

        const obj = new cls();
        let snapIdx = 0;
        const sz = sizeof(cls);
        for (const pathParts of leafPaths(cls)) {
          for (const val of [-1, 1, TEST_PATTERN, 0]) {
            let target = obj;
            for (const part of pathParts.slice(0, -1)) {
              target = target[part];
            }
            target[pathParts[pathParts.length - 1]] = val;
            const jsMem = Buffer.from(string_at(addressof(obj), sz), "latin1");
            const cMem = snapBuf.subarray(snapIdx * sz, (snapIdx + 1) * sz);
            assert.deepEqual(jsMem, cMem, `${name}.${pathParts.join(".")}=${val}`);
            snapIdx++;
          }
        }
        assert.equal(snapIdx, cCount.value, name);
      }
    } finally {
      dll.close();
    }
  });
});
