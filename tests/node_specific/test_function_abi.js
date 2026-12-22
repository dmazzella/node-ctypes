import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import * as c from "node-ctypes";
import { SKIP_WINDOWS_ARM64_VARIADIC_FP } from "../cpython_parity/_support.js";

const fixture = path.resolve(import.meta.dirname, "../../build/fixture", `ctypes_test_fixture${process.platform === "win32" ? ".dll" : process.platform === "darwin" ? ".dylib" : ".so"}`);
const largeSizes = [17, 19, 24, 31, 32, 33, 65, 257, 4097];

describe("Native function ABI", { skip: !existsSync(fixture) && "native fixture not built" }, () => {
  let lib;
  beforeEach(() => {
    lib = new c.CDLL(fixture);
  });
  afterEach(() => lib.close());

  it("preserves packed floating leaves through arrays, unions and async calls", async () => {
    class Pair extends c.Structure {
      static _pack_ = 1;
      static _fields_ = [
        ["x", c.c_float],
        ["y", c.c_float],
      ];
    }
    class Lanes extends c.Union {
      static _pack_ = 1;
      static _fields_ = [
        ["pair", Pair],
        ["lanes", c.ARRAY(c.c_float, 2)],
      ];
    }
    class Block extends c.Structure {
      static _fields_ = [["rows", c.ARRAY(Lanes, 2)]];
    }
    const block = new Block();
    block.rows[0].pair = new Pair(1, 2);
    block.rows[1].pair = new Pair(3, 4);
    const fn = lib.func("fixture_packed_float_block", c.c_double, [Block, c.c_int32]);
    assert.equal(await fn.callAsync(block, 12), 42);
    assert.equal(fn(block, 12), 42);
  });

  it("distinguishes an unaligned nested member from its contiguous floating leaves", { skip: process.platform === "win32" && "MSVC keeps the explicitly aligned nested type at offset 8" }, async () => {
    class Pair extends c.Structure {
      static _align_ = 8;
      static _fields_ = [
        ["x", c.c_float],
        ["y", c.c_float],
      ];
    }
    class Three extends c.Structure {
      static _layout_ = "ms";
      static _pack_ = 1;
      static _fields_ = [
        ["head", c.c_float],
        ["pair", Pair],
      ];
    }
    const fn = lib.func("fixture_packed_three_float_tag", c.c_int32, [Three, c.c_int32]);
    const value = new Three(1, new Pair(2, 3));
    assert.equal(c.sizeof(Three), 12);
    assert.equal(fn(value, 37), 37);
    assert.equal(await fn.callAsync(value, 37), 37);
  });

  it("passes arrays of packed records by value like a C caller", async () => {
    class Pair extends c.Structure {
      static _pack_ = 1;
      static _fields_ = [
        ["tag", c.c_uint8],
        ["value", c.c_uint32],
      ];
    }
    class Rows extends c.Structure {
      static _fields_ = [["rows", c.ARRAY(Pair, 2)]];
    }
    class Overlay extends c.Union {
      static _fields_ = [
        ["rows", c.ARRAY(Pair, 2)],
        ["bytes", c.ARRAY(c.c_uint8, 10)],
      ];
    }
    const pair = c.struct({ tag: c.c_uint8, value: c.c_uint32 }, { pack: 1 });
    const rows = c.array(pair, 2);
    const bytes = Buffer.from([3, 0x56, 0x34, 0x12, 0, 17, 0x89, 0x67, 0x45, 0]);
    const reference = lib.func("fixture_packed_rows_reference", c.c_uint32, [c.c_void_p, c.c_bool]);
    for (const [symbol, overlay, types] of [
      ["fixture_packed_rows", false, [Rows, c.struct({ rows })]],
      ["fixture_packed_overlay", true, [Overlay, c.union({ rows, bytes: c.array(c.c_uint8, 10) })]],
    ]) {
      const expected = reference(bytes, overlay);
      assert.equal(expected, 0x123456 + 0x456789 + 2 * 3 + 3 * 17);
      for (const type of types) {
        assert.deepEqual([c.sizeof(type), c.alignment(type)], [10, 1]);
        const value = typeof type === "function" ? new type() : type.create();
        bytes.copy(value._buffer);
        const fn = lib.func(symbol, c.c_uint32, [type]);
        assert.equal(fn(value), expected);
        assert.equal(await fn.callAsync(value), expected);
      }
    }
  });

  it("passes and returns inline record matrices using their leaf ABI class", async () => {
    for (const [name, cell, size] of [
      ["float", c.struct({ value: c.c_float }), 16],
      ["packed", c.struct({ tag: c.c_uint8, value: c.c_uint32 }, { pack: 1 }), 20],
    ]) {
      const type = c.struct({ rows: c.array(c.array(cell, 2), 2) });
      assert.equal(c.sizeof(type), size);
      const expected = type.create();
      const ref = lib.func(`fixture_${name}_matrix_reference`, c.c_double, [c.c_void_p]);
      const score = ref(expected._buffer);
      const read = lib.func(`fixture_${name}_matrix_read`, c.c_double, [type]);
      assert.equal(read(expected), score);
      assert.equal(await read.callAsync(expected), score);
      const make = lib.func(`fixture_${name}_matrix_make`, type, []);
      for (const result of [make(), await make.callAsync()]) assert.deepEqual(result.rows._buffer, expected._buffer);
    }
  });

  it("distinguishes register-sized natural and unaligned packed matrices in both directions", async () => {
    const fields = { tag: c.c_uint8, value: c.c_uint16 };
    const cells = (m) =>
      Array.from({ length: 4 }, (_, i) => {
        const { tag, value } = m.rows[i >> 1][i % 2];
        return [tag, value];
      });
    for (const [name, cell, size, align] of [
      ["short", c.struct(fields), 16, 2],
      ["packed_short", c.struct(fields, { pack: 1 }), 12, 1],
    ]) {
      const type = c.struct({ rows: c.array(c.array(cell, 2), 2) });
      assert.deepEqual([c.sizeof(type), c.alignment(type)], [size, align]);
      const expected = type.create();
      const ref = lib.func(`fixture_${name}_matrix_reference`, c.c_double, [c.c_void_p]);
      const score = ref(expected._buffer);
      const values = [
        [3, 0x1234],
        [17, 0x4567],
        [9, 0xabcd],
        [41, 0xfedc],
      ];
      assert.deepEqual(cells(expected), values);
      assert.equal(
        score,
        values.reduce((sum, [tag, value], i) => sum + (i + 1) * (value + 257 * tag), 0),
      );
      const read = lib.func(`fixture_${name}_matrix_read`, c.c_double, [type]);
      assert.equal(read(expected), score);
      assert.equal(await read.callAsync(expected), score);
      const make = lib.func(`fixture_${name}_matrix_make`, type, []);
      for (const result of [make(), await make.callAsync()]) assert.deepEqual(cells(result), values);
    }
  });

  it("spills signed and unsigned integer arguments without losing high bits", async () => {
    const signed = lib.func("fixture_abi_i32_stack", c.c_int64, Array(10).fill(c.c_int32));
    const values = Array.from({ length: 10 }, (_, i) => (i % 2 ? -2147483648 : 2147483647));
    const expected = values.reduce((sum, value, i) => sum + BigInt(value) * BigInt(i + 1), 0n);
    assert.equal(signed(...values), expected);
    assert.equal(await signed.callAsync(...values), expected);
    const unsigned = lib.func("fixture_abi_u64_stack", c.c_uint64, Array(10).fill(c.c_uint64));
    for (let i = 0; i < 10; i++) {
      const args = Array(10).fill(0n);
      args[i] = 0xffffffffffffffffn;
      assert.equal(unsigned(...args), BigInt.asUintN(64, args[i] << BigInt(i)));
    }
  });

  it("packs narrow scalars after exhausting GP and FP register banks", async () => {
    for (const [symbol, types, values, result] of [
      ["fixture_abi_narrow_stack", Array.from({ length: 4 }, () => [c.c_int8, c.c_uint8, c.c_int16, c.c_uint16]).flat(), [-128, 255, -32768, 65535, 127, 128, 32767, 32768, -128, 255, -32768, 65535, 127, 128, 32767, 32768], c.c_int64],
      [
        "fixture_abi_narrow_mixed_stack",
        [...Array(8).fill(c.c_int32), ...Array(8).fill(c.c_double), c.c_int8, c.c_uint8, c.c_int16, c.c_uint16, c.c_int8, c.c_uint8, c.c_int16, c.c_uint16, c.c_float, c.c_double],
        [...Array.from({ length: 8 }, (_, i) => i - 4), ...Array.from({ length: 8 }, (_, i) => i + 0.25), -128, 255, -32768, 65535, 127, 128, 32767, 32768, -1.5, 2.25],
        c.c_double,
      ],
    ]) {
      const fn = lib.func(symbol, result, types);
      const expected = result === c.c_int64 ? values.reduce((sum, value, i) => sum + BigInt(value) * BigInt(i + 1), 0n) : values.reduce((sum, value, i) => sum + value * (i + 1), 0);
      assert.equal(fn(...values), expected);
      assert.equal(await fn.callAsync(...values), expected);
      const inferred = lib.func(symbol, result, []);
      const boxed = values.map((value, i) => new types[i](value));
      assert.equal(inferred(...boxed), expected);
      assert.equal(await inferred.callAsync(...boxed), expected);
      for (let i = 0; i < types.length; i++) {
        const basis = Array(types.length).fill(0);
        basis[i] = 1;
        assert.equal(fn(...basis), result === c.c_int64 ? BigInt(i + 1) : i + 1);
      }
    }
  });

  it("keeps interleaved integer, float and double argument banks independent", async () => {
    const types = Array.from({ length: 9 }, () => [c.c_int32, c.c_float, c.c_double]).flat();
    const values = Array.from({ length: 9 }, (_, i) => [i - 4, i + 0.5, -i - 0.25]).flat();
    const fn = lib.func("fixture_abi_mixed_stack", c.c_double, types);
    const expected = values.reduce((sum, value, i) => sum + value * (1 + Math.floor(i / 3)), 0);
    assert.equal(fn(...values), expected);
    assert.equal(await fn.callAsync(...values), expected);
  });

  it("preserves Structure result identity and previously returned values", async () => {
    class Point extends c.Structure {
      static _fields_ = [
        ["x", c.c_int32],
        ["y", c.c_int32],
      ];
    }
    const make = lib.func("fixture_point_make", Point, [c.c_int32, c.c_int32]);
    const sum = lib.func("fixture_point_sum", c.c_int32, [Point]);
    const value = make(3, 7);
    assert.ok(value instanceof Point);
    assert.equal(sum(value), 10);
    assert.equal(sum(await make.callAsync(-100, 19)), -81);
    assert.deepEqual(value.toObject(), { x: 3, y: 7 });
    sum.errcheck = (result) => result + 1;
    assert.equal(sum(value), 11);
  });

  for (let size = 1; size <= 16; size++) {
    it(`passes ${size}-byte GP aggregates in whole register groups and stack slots`, async () => {
      const Record = c.struct({ values: c.array(c.c_uint8, size) });
      assert.equal(c.sizeof(Record), size);
      assert.equal(c.alignment(Record), 1);
      const echo = lib.func(`fixture_bytes_${size}_echo`, Record, [Record]);
      const values = Array.from({ length: size }, (_, i) => (17 * i + 129) & 255);
      const record = Record.create({ values });
      assert.deepEqual([...echo(record).values], values);
      assert.deepEqual([...(await echo.callAsync(record)).values], values);
      const prefix = [1n, -2n, 3n, -4n, 5n, -6n, 7n];
      const checksum = BigInt(values.reduce((sum, value, i) => sum + value * (i + 1), 0) - 17 * 128 + 19 * 65535);
      const expected = prefix.reduce((sum, value, i) => sum + value * BigInt(i + 1), checksum);
      for (const [suffix, types, args, result] of [
        ["stack", [...Array(7).fill(c.c_int64), Record, c.c_int8, c.c_uint16], [...prefix, record, -128, 65535], expected],
        ["stack_full", [...Array(8).fill(c.c_int64), Record, c.c_int8, c.c_uint16], [...prefix, -11n, record, -128, 65535], expected - 88n],
        ["stack_leading", [...Array(8).fill(c.c_int64), c.c_int8, Record, c.c_int8, c.c_uint16], [...prefix, -11n, -31, record, -128, 65535], expected - 801n],
      ]) {
        const fn = lib.func(`fixture_bytes_${size}_${suffix}`, c.c_int64, types);
        assert.equal(fn(...args), result);
        assert.equal(await fn.callAsync(...args), result);
      }
      const stack = lib.func(`fixture_bytes_${size}_stack`, c.c_int64, [...Array(7).fill(c.c_int64), Record, c.c_int8, c.c_uint16]);
      for (let i = 0; i < size; i++) {
        const basis = Array(size).fill(0);
        basis[i] = 1;
        assert.equal(stack(...Array(7).fill(0n), { values: basis }, 0, 0), BigInt(i + 1));
      }
      assert.deepEqual([...record.values], values);
    });
  }

  for (const [name, type] of [
    ["f32", c.c_float],
    ["f64", c.c_double],
  ]) {
    for (let count = 1; count <= 5; count++) {
      it(`passes and returns homogeneous ${name}[${count}] aggregates`, async () => {
        const Record = c.struct({ values: c.array(type, count) });
        const symbol = `fixture_hfa_${name}_${count}`;
        const echo = lib.func(`${symbol}_echo`, Record, [Record]);
        const make = lib.func(`${symbol}_make`, Record, [type]);
        const sum = lib.func(`${symbol}_sum`, c.c_double, [Record]);
        const values = Array.from({ length: count }, (_, i) => i + 0.25);
        const checksum = values.reduce((total, value, i) => total + value * (i + 1), 0);
        const created = Array.from({ length: count }, (_, i) => -1.5 + i / 4);
        assert.deepEqual([...echo({ values }).values], values);
        assert.deepEqual([...make(-1.5).values], created);
        assert.equal(sum({ values }), checksum);
        const results = await Promise.all([echo.callAsync({ values }), make.callAsync(-1.5), sum.callAsync({ values })]);
        assert.deepEqual([...results[0].values], values);
        assert.deepEqual([...results[1].values], created);
        assert.equal(results[2], checksum);
        for (const value of [-0, NaN, Infinity, -Infinity]) {
          const special = Array(count).fill(value);
          assert.deepEqual([...echo({ values: special }).values], special);
        }
        const prefix = Array.from({ length: 7 }, (_, i) => i - 3.5);
        const expected = prefix.reduce((total, value, i) => total + value * (i + 1), checksum) - 17 * 2.5 + 19 * 17;
        const stack = lib.func(`${symbol}_stack`, c.c_double, [...Array(7).fill(c.c_double), Record, c.c_float, c.c_int32]);
        assert.equal(stack(...prefix, { values }, -2.5, 17), expected);
        const full = lib.func(`${symbol}_stack_full`, c.c_double, [...Array(8).fill(c.c_double), c.c_float, Record, c.c_float, c.c_int32]);
        assert.equal(full(...prefix, 2.25, -1.5, { values }, -2.5, 17), expected + 18 - 34.5);
        for (let i = 0; i < count; i++) {
          const basis = Array(count).fill(0);
          basis[i] = 1;
          assert.equal(stack(...Array(7).fill(0), { values: basis }, 0, 0), i + 1);
        }
      });
    }
  }

  it("classifies nested homogeneous aggregates without confusing equal-sized mixed layouts", () => {
    const Pair = c.struct({ first: c.c_double, second: c.c_double });
    const Nested = c.struct({ pairs: c.array(Pair, 2) });
    const input = {
      pairs: [
        { first: -1.5, second: 2.25 },
        { first: -3.5, second: 4.25 },
      ],
    };
    const echo = lib.func("fixture_nested_hfa_echo", Nested, [Nested]);
    const pairs = [...echo(input).pairs].map((pair) => [pair.first, pair.second]);
    assert.deepEqual(pairs, [
      [-1.5, 2.25],
      [-3.5, 4.25],
    ]);
    assert.equal(lib.func("fixture_nested_hfa_sum", c.c_double, [Nested])(input), 9.5);
    const Mixed = c.struct({ first: c.c_float, second: c.c_int32, third: c.c_double });
    const value = { first: -1.5, second: -2147483648, third: 2.25 };
    assert.deepEqual(lib.func("fixture_mixed_aggregate_echo", Mixed, [Mixed])(value), value);
  });

  it("packs GP aggregates and narrow scalars independently of spilled homogeneous FP aggregates", async () => {
    const Bytes = c.struct({ values: c.array(c.c_uint8, 15) });
    const HFA = c.struct({ values: c.array(c.c_float, 4) });
    const types = [...Array(7).fill(c.c_int64), ...Array(7).fill(c.c_double), Bytes, c.c_int8, HFA, c.c_uint16, c.c_float];
    const fn = lib.func("fixture_abi_aggregate_stack", c.c_double, types);
    const values = [...Array.from({ length: 7 }, (_, i) => BigInt(i - 3)), ...Array.from({ length: 7 }, (_, i) => i - 3.5), { values: Array.from({ length: 15 }, (_, i) => 129 + i) }, -128, { values: [-1.5, 2.25, -3.5, 4.25] }, 65535, -2.5];
    const expected =
      values.slice(0, 14).reduce((sum, value, i) => sum + Number(value) * (i + 1), 0) +
      values[14].values.reduce((sum, value, i) => sum + value * (i + 1), 0) +
      values[16].values.reduce((sum, value, i) => sum + value * (i + 1), 0) +
      17 * values[15] +
      19 * values[17] +
      23 * values[18];
    assert.equal(fn(...values), expected);
    assert.equal(await fn.callAsync(...values), expected);
  });

  for (const size of largeSizes) {
    it(`passes ${size}-byte aggregates by value with independent argument and result buffers`, async () => {
      const Record = c.struct({ values: c.array(c.c_uint8, size) });
      assert.equal(c.sizeof(Record), size);
      const echo = lib.func(`fixture_bytes_${size}_echo`, Record, [Record]);
      const values = Array.from({ length: size }, (_, i) => (17 * i + 129) & 255);
      const input = Buffer.from(values);
      assert.deepEqual([...echo(input).values], values);
      assert.deepEqual([...(await echo.callAsync(input)).values], values);
      const layouts = [
        ["stack", [...Array(7).fill(c.c_int64), Record, c.c_int8, c.c_uint16], [...Array(7).fill(0n), input, -128, 65535], 0n],
        ["stack_full", [...Array(8).fill(c.c_int64), Record, c.c_int8, c.c_uint16], [...Array(8).fill(0n), input, -128, 65535], 0n],
      ];
      layouts.push(["stack_leading", [...Array(8).fill(c.c_int64), c.c_int8, Record, c.c_int8, c.c_uint16], [...Array(8).fill(0n), -31, input, -128, 65535], -713n]);
      for (const [suffix, types, args, extra] of layouts) {
        const fn = lib.func(`fixture_bytes_${size}_${suffix}`, c.c_int64, types);
        const expected = BigInt(values.reduce((sum, value, i) => sum + value * (i + 1), 0) - 17 * 128 + 19 * 65535) + extra;
        assert.equal(fn(...args), expected);
        assert.equal(await fn.callAsync(...args), expected);
      }
      assert.deepEqual(input, Buffer.from(values));
    });
  }

  it("aligns indirect aggregate pointer slots after a narrow stack argument", async () => {
    const Record = c.struct({ values: c.array(c.c_uint8, 17) });
    const fn = lib.func("fixture_indirect_stack_tags", c.c_uint32, [...Array(8).fill(c.c_int64), c.c_int8, Record, c.c_int8, c.c_uint16]);
    const input = Buffer.alloc(17, 0x41);
    const results = [];
    const expected = [];
    for (const [leading, tail, last] of [
      [-31, -128, 65535],
      [127, -1, 0xa5a5],
      [-128, 1, 1],
    ]) {
      const args = [...Array(8).fill(0n), leading, input, tail, last];
      const value = ((leading & 255) | ((tail & 255) << 8) | (last << 16)) >>> 0;
      results.push([fn(...args), await fn.callAsync(...args)]);
      expected.push([value, value]);
    }
    assert.deepEqual(results, expected);
  });

  it("aligns the indirect pointer of a 16-aligned aggregate after an odd number of stack slots", async () => {
    class Aligned32 extends c.Structure {
      static _align_ = 16;
      static _fields_ = [
        ["a", c.c_int64],
        ["b", c.c_int64],
        ["c", c.c_int64],
        ["d", c.c_int64],
      ];
    }
    assert.equal(c.alignment(Aligned32), 16);
    const fn = lib.func("fixture_aligned_after_registers", c.c_int64, [...Array(9).fill(c.c_int64), Aligned32]);
    const args = [1n, 2n, 3n, 4n, 5n, 6n, 7n, 8n, 7n, new Aligned32(1n, 2n, 3n, 4n)];
    const expected = 36n + 700000n + 4321n;
    assert.equal(fn(...args), expected);
    assert.equal(await fn.callAsync(...args), expected);
  });

  it("keeps several indirect aggregates disjoint from 16-aligned stack arguments", async () => {
    const Bytes24 = c.struct({ values: c.array(c.c_uint8, 24) });
    class Aligned16 extends c.Structure {
      static _align_ = 16;
      static _fields_ = [
        ["a", c.c_uint8],
        ["b", c.c_uint32],
      ];
    }
    class Aligned32 extends c.Structure {
      static _align_ = 16;
      static _fields_ = [
        ["a", c.c_int64],
        ["b", c.c_int64],
        ["c", c.c_int64],
        ["d", c.c_int64],
      ];
    }
    assert.deepEqual([c.sizeof(Bytes24), c.sizeof(Aligned16), c.alignment(Aligned16), c.sizeof(Aligned32), c.alignment(Aligned32)], [24, 16, 16, 32, 16]);
    class AlignedMember extends c.Structure {
      static _fields_ = [["fields", Aligned16]];
    }
    const fn = lib.func("fixture_many_large_aligned", c.c_int64, [...Array(9).fill(Bytes24), AlignedMember, Bytes24, AlignedMember, AlignedMember, Bytes24, Aligned32, AlignedMember, c.c_int64]);
    const bs = Array.from({ length: 11 }, (_, k) => Bytes24.create({ values: Array.from({ length: 24 }, (_, j) => (13 * k + 7 * j + 1) & 255) }));
    const as = Array.from({ length: 4 }, (_, k) => new Aligned16(k + 3, 1000 + k * 17));
    const big = new Aligned32(11n, 22n, 33n, 44n);
    const tail = 987654321n;
    let expected = 0n;
    for (let i = 0; i < 11; i++) {
      let sum = 0n;
      for (let j = 0; j < 24; j++) sum += BigInt(j + 1) * BigInt(bs[i].values[j]);
      expected += BigInt(i + 1) * sum;
    }
    for (let i = 0; i < 4; i++) expected += BigInt(i + 12) * (BigInt(as[i].a) * 1000n + BigInt(as[i].b));
    expected += 16n * (big.a + 10n * big.b + 100n * big.c + 1000n * big.d) + 17n * tail;
    const wrapped = as.map((value) => new AlignedMember(value));
    const args = [...bs.slice(0, 9), wrapped[0], bs[9], wrapped[1], wrapped[2], bs[10], big, wrapped[3], tail];
    assert.equal(fn(...args), expected);
    assert.equal(await fn.callAsync(...args), expected);
  });

  it("passes and returns 32-byte over-aligned aggregates by value", { skip: process.platform === "win32" && "MSVC cannot pass aggregates aligned beyond 16 bytes by value" }, async () => {
    class OverAligned32 extends c.Structure {
      static _align_ = 32;
      static _fields_ = [
        ["a", c.c_int64],
        ["b", c.c_int64],
        ["c", c.c_int64],
        ["d", c.c_int64],
      ];
    }
    const OverAligned32Def = c.struct({ a: c.c_int64, b: c.c_int64, c: c.c_int64, d: c.c_int64 }, { align: 32 });
    const Bytes24 = c.struct({ values: c.array(c.c_uint8, 24) });
    for (const Type of [OverAligned32, OverAligned32Def]) {
      assert.deepEqual([c.sizeof(Type), c.alignment(Type)], [32, 32]);
      const call = lib.func("fixture_overaligned32_call", c.c_int64, [...Array(8).fill(c.c_int64), c.c_int8, Type, Bytes24, c.c_int32]);
      const make = lib.func("fixture_overaligned32_make", Type, [c.c_int64]);
      const trio = Bytes24.create({ values: Array.from({ length: 24 }, (_, i) => (10 + i * 3) & 255) });
      const value = typeof Type === "function" ? new Type(101n, 202n, 303n, 404n) : Type.create({ a: 101n, b: 202n, c: 303n, d: 404n });
      const regs = [1n, -2n, 3n, -4n, 5n, -6n, 7n, -8n];
      let expected = 1n - 4n + 9n - 20n + 35n - 66n + 91n - 136n + -19n * 19n + 101n * 23n + 202n * 29n + 303n * 31n + 404n * 37n + 12345n * 67n;
      for (let i = 0; i < 24; i++) expected += BigInt(trio.values[i]) * BigInt(41 + i);
      assert.equal(call(...regs, -19, value, trio, 12345), expected);
      assert.equal(await call.callAsync(...regs, -19, value, trio, 12345), expected);
      for (const created of [make(500n), await make.callAsync(500n)]) {
        assert.deepEqual([created.a, created.b, created.c, created.d], [501n, 502n, 503n, 504n]);
      }
    }
  });

  it("returns over-aligned aggregates through buffers with their alignment", { skip: process.arch !== "x64" && "the hidden return pointer is the first argument only on x86-64" }, async (t) => {
    const executor = new c.Executor();
    t.after(() => executor.close());
    for (const align of [32, 64, 128]) {
      const fields = Object.fromEntries(Array.from({ length: align / 8 }, (_, i) => [`f${i}`, c.c_uint64]));
      class Aligned extends c.Structure {
        static _align_ = align;
        static _fields_ = Object.entries(fields);
      }
      for (const Type of [Aligned, c.struct(fields, { align })]) {
        const where = lib.func("fixture_store_own_address", Type, []);
        const ptr = c.CFUNCTYPE(Type)(where.address);
        for (const call of [where, ptr]) {
          for (const invoke of [() => call(), () => call.callAsync(), () => call.callOn(executor)]) {
            for (let i = 0; i < 4; i++) {
              const address = (await invoke()).f0;
              assert.equal(address % BigInt(align), 0n, `align ${align}: return buffer at 0x${address.toString(16)}`);
            }
          }
        }
      }
    }
  });

  it("keeps large value arguments private when a C callee modifies or aliases its copies", async () => {
    const Record = c.struct({ values: c.array(c.c_uint8, 33) });
    const mutate = lib.func("fixture_large_mutate", Record, [Record, c.c_uint8]);
    const alias = lib.func("fixture_large_alias", Record, [Record, Record, c.c_uint8]);
    const values = Array.from({ length: 33 }, (_, i) => 129 + i);
    const input = Buffer.from(values);
    const record = Record.create({ values });
    const expected = values.map((value) => value ^ 0xa5);
    assert.deepEqual([...mutate(input, 0xa5).values], expected);
    assert.deepEqual([...mutate(record, 0xa5).values], expected);
    for (const result of await Promise.all(Array.from({ length: 8 }, () => mutate.callAsync(input, 0xa5)))) assert.deepEqual([...result.values], expected);
    assert.deepEqual([...alias(input, input, 0xa5).values], values);
    assert.deepEqual(input, Buffer.from(values));
    assert.deepEqual([...record.values], values);
  });

  it("snapshots aggregate views before the next adapter on libuv and Executor calls", async (t) => {
    const Record = c.struct({ values: c.array(c.c_uint8, 33) });
    const executor = new c.Executor();
    t.after(() => executor.close());
    const backing = new Uint8Array(48);
    const view = new DataView(backing.buffer, 4, 40);
    class Mask extends c.c_uint8 {
      static from_param(value) {
        backing[4] = 99;
        return value;
      }
    }
    const fn = lib.func("fixture_large_mutate", Record, [Record, Mask]);
    const ptr = c.CFUNCTYPE(Record, Record, Mask)(fn.address);
    for (const call of [fn, ptr]) {
      for (const invoke of [() => call.callAsync(view, 0), () => call.callOn(executor, view, 0)]) {
        backing[4] = 7;
        assert.equal((await invoke()).values[0], 7);
        assert.equal(backing[4], 99);
      }
    }
  });

  it("snapshots a functional struct instance above pointer size before later adapters mutate it", () => {
    const Record = c.struct(Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`b${i}`, c.c_uint8])));
    const instance = Record.create({ b0: 7 });
    class Later extends c.c_int8 {
      static from_param(value) {
        instance.b0 = 99;
        return value;
      }
    }
    const call = lib.func("fixture_bytes_16_stack", c.c_int64, [...Array(7).fill(c.c_int64), Record, Later, c.c_uint16]);
    assert.equal(call(...Array(7).fill(0n), instance, 0, 0), 7n);
    assert.equal(instance.b0, 99);
  });

  it("keeps inferred signatures and each variadic named-prefix boundary distinct", { skip: SKIP_WINDOWS_ARM64_VARIADIC_FP }, async () => {
    for (const [symbol, args] of [
      ["fixture_variadic_one", [c.c_int32]],
      ["fixture_variadic_two", [c.c_int32, c.c_double]],
      ["fixture_inferred_mixed", []],
    ]) {
      const fn = lib.func(symbol, c.c_double, args);
      // Beyond argtypes a float needs an explicit c_double, as in CPython.
      const [first, second] = args.length >= 2 ? [1.5, 2.5] : [new c.c_double(1.5), new c.c_double(2.5)];
      assert.equal(fn(7, first, 3), 322);
      assert.equal(await fn.callAsync(-7, second, 4), 418);
    }
  });

  it("preserves inferred float width through adapters and both async schedulers", async (t) => {
    const fn = lib.func("fixture_scalar_float", c.c_float, []);
    const executor = new c.Executor();
    t.after(() => executor.close());
    const boxed = new c.c_float(1.5);
    for (const value of [boxed, { _as_parameter_: boxed }]) {
      assert.equal(fn(value), 1.5);
      assert.equal(await fn.callAsync(value), 1.5);
      assert.equal(await fn.callOn(executor, value), 1.5);
    }
  });

  it("snapshots each inferred value once across reentrant calls and signature changes", () => {
    const mixed = lib.func("fixture_inferred_mixed", c.c_double, []);
    const identity = lib.func("fixture_scalar_i32", c.c_int32, []);
    const first = new c.c_int32(7);
    const second = new c.c_double(1.5);
    const nested = new c.c_int32(11);
    const innerFirst = new c.c_uint32(4),
      innerSecond = new c.c_double(2);
    assert.equal(mixed(first, second, 3), 322);
    assert.equal(identity(nested), 11);
    let reads = 0;
    const secondAdapter = {
      get _as_parameter_() {
        reads++;
        assert.equal(identity(nested), 11);
        assert.equal(mixed(innerFirst, innerSecond, 1), 124);
        return second;
      },
    };
    for (const last of [3, new c.c_uint32(3), { _as_parameter_: 3 }]) {
      reads = 0;
      assert.equal(mixed(first, secondAdapter, last), 322);
      assert.equal(reads, 1);
    }
  });

  it("unboxes native ScalarFastBox instances across variadic, inferred, fixed and detached buffers", () => {
    const inferred = lib.func("fixture_inferred_mixed", c.c_double, []);
    const echoI32 = lib.func("fixture_scalar_i32", c.c_int32, [c.c_int32]);
    const echoF64 = lib.func("fixture_scalar_double", c.c_double, [c.c_double]);
    const mixedFixed = lib.func("fixture_exact_mixed", c.c_double, [c.c_int32, c.c_double, c.c_float, c.c_int32]);
    const ptrI32 = c.CFUNCTYPE(c.c_int32, c.c_int32)(lib.symbol("fixture_scalar_i32"));
    const variadicSum = lib.func("fixture_variadic_sum", c.c_int32, [c.c_void_p, c.c_int32]);

    const i32 = new c.c_int32(7);
    const f64 = new c.c_double(1.5);
    const f32 = new c.c_float(2.25);
    const i32b = new c.c_int32(8);

    // Cold -> hot transitions + live `.value` mutations + `resize()`
    for (let step = 0; step < 4; step++) {
      i32.value = 10 + step;
      f64.value = 1.5 + step;
      assert.equal(echoI32(i32), 10 + step);
      assert.equal(ptrI32(i32), 10 + step);
      assert.equal(echoF64(f64), 1.5 + step);
      assert.equal(inferred(i32, f64, 3), 300 + (10 + step) + 10 * (1.5 + step));
      assert.equal(mixedFixed(i32, f64, f32, i32b), 10 + step + 2 * (1.5 + step) + 3 * 2.25 + 8);
    }
    c.resize(f64, 16);
    f64.value = 4.25;
    assert.equal(echoF64(f64), 4.25);
    assert.equal(inferred(7, f64, 3), 349.5);

    if (!SKIP_WINDOWS_ARM64_VARIADIC_FP) {
      const variadicDouble = lib.func("fixture_variadic_double_sum", c.c_double, [c.c_int32]);
      const ds = Array.from({ length: 10 }, (_, k) => new c.c_double(k + 0.25));
      assert.equal(variadicDouble(10, ...ds), 47.5);
      ds[0].value = 10.25;
      assert.equal(variadicDouble(10, ...ds), 57.5);
      const fs = [new c.c_float(1.5), new c.c_double(2.5)];
      assert.equal(variadicDouble(2, ...fs), 4.0);
      assert.equal(variadicDouble(2, ...fs), 4.0);
    }

    // Narrow promotions across repeated calls (CHAR zero-extension, INT8 sign-extension, BOOL)
    const ch = new c.c_char(0xff);
    const s8 = new c.c_int8(-5);
    const b = new c.c_bool(true);
    for (let k = 0; k < 3; k++) {
      assert.equal(variadicSum(null, 3, ch, s8, b), 255 - 5 + 1);
    }

    // Subclass & HRESULT / VARIANT_BOOL compatibility boundaries
    class SubI32 extends c.c_int32 {}
    const takeSub = lib.func("fixture_scalar_i32", c.c_int32, [SubI32]);
    assert.equal(takeSub(new SubI32(19)), 19);
    assert.throws(() => takeSub(i32), c.ArgumentError);
    const takeHr = lib.func("fixture_scalar_i32", c.c_int32, [c.HRESULT]);
    assert.equal(takeHr(new c.HRESULT(5)), 5);
    assert.throws(() => takeHr(i32), c.ArgumentError);
    assert.equal(echoI32(new c.HRESULT(12)), 12);
    assert.throws(() => lib.func("fixture_scalar_i16", c.c_int16, [c.c_int16])(new c.wintypes.VARIANT_BOOL(true)), c.ArgumentError);

    // Detached backing ArrayBuffer after ScalarFastBox attachment must fail cleanly without UAF
    if (typeof ArrayBuffer.prototype.transfer === "function") {
      const ab = new ArrayBuffer(8);
      const viewScalar = c.c_double.from_buffer(Buffer.from(ab));
      viewScalar.value = 3.5;
      assert.equal(echoF64(viewScalar), 3.5);
      assert.equal(echoF64(viewScalar), 3.5);
      ab.transfer();
      assert.throws(() => echoF64(viewScalar), RangeError);
      assert.throws(() => inferred(1, viewScalar, 2), RangeError);
    }

    // Defining a shadowing own `_buffer` property on a SimpleCData instance cannot desync JS and C++ reads
    const unshadowed = new c.c_int32(77);
    const fakeBuf = Buffer.alloc(4);
    fakeBuf.writeInt32LE(999, 0);
    Object.defineProperty(unshadowed, "_buffer", { value: fakeBuf, configurable: true });
    assert.equal(echoI32(unshadowed), 77);
    assert.equal(echoI32(unshadowed), 77);
    assert.equal(Object.create(unshadowed) instanceof c.c_int32, true);
    assert.throws(() => echoI32(Object.create(unshadowed)), c.ArgumentError);
  });

  it("marshals variadic integer suffixes across inline argument and type-storage boundaries", async () => {
    const fn = lib.func("fixture_variadic_sum", c.c_int32, [c.c_void_p, c.c_int32]);
    for (const count of [6, 7, 8, 14, 15, 16, 17]) {
      const values = Array.from({ length: count }, (_, i) => (i % 2 ? -i : i + 1));
      const expected = values.reduce((sum, value) => sum + value, 0);
      assert.equal(fn(null, count, ...values), expected);
      assert.equal(await fn.callAsync(null, count, ...values), expected);
      const typed = values.map((value) => new c.c_int8(value));
      assert.equal(fn(null, count, ...typed), expected);
      assert.equal(await fn.callAsync(null, count, ...typed), expected);
    }
  });

  it("promotes variadic floating suffixes across inline argument and type-storage boundaries", { skip: SKIP_WINDOWS_ARM64_VARIADIC_FP }, async () => {
    const fn = lib.func("fixture_variadic_double_sum", c.c_double, [c.c_int32]);
    for (const count of [7, 8, 15, 16, 17]) {
      const values = Array.from({ length: count }, (_, i) => i + 0.25);
      const expected = values.reduce((sum, value) => sum + value, 0);
      const doubles = values.map((value) => new c.c_double(value));
      assert.equal(fn(count, ...doubles), expected);
      assert.equal(await fn.callAsync(count, ...doubles), expected);
      const typed = values.map((value) => new c.c_float(value));
      assert.equal(fn(count, ...typed), expected);
      assert.equal(await fn.callAsync(count, ...typed), expected);
    }
  });

  it("keeps numeric prefixes and scalar snapshots independent of later adapters", async () => {
    const fn = lib.func("fixture_variadic_sum", c.c_int32, [c.c_void_p, c.c_int32]);
    const checked = [];
    fn.errcheck = (result, _func, args) => {
      checked.push(args);
      return result;
    };
    for (const async of [false, true]) {
      const first = new c.c_int32(-31);
      Object.defineProperty(first, "value", {
        get() {
          throw new Error("overridden scalar getter must not run");
        },
      });
      let conversions = 0;
      const next = {
        get _as_parameter_() {
          conversions++;
          first._buffer.writeInt32LE(99);
          return 7;
        },
      };
      const values = [1, 2, first, next, ...Array(10).fill(3)];
      assert.equal(async ? await fn.callAsync(null, values.length, ...values) : fn(null, values.length, ...values), 9);
      assert.equal(conversions, 1);
      assert.equal(checked.at(-1).length, values.length + 2);
      assert.equal(checked.at(-1)[4], first);
      assert.equal(first._buffer.readInt32LE(), 99);
    }
  });

  it("retains marshalled numeric arguments while a callback reenters and evicts other signatures", () => {
    const fn = lib.func("fixture_variadic_sum", c.c_int32, [c.c_void_p, c.c_int32]);
    const inner = [];
    const callback = c.callback(
      () => {
        for (let count = 1; count <= 20; count++) inner.push(fn(null, count, ...Array(count).fill(count)));
      },
      c.c_void,
      [],
    );
    try {
      assert.equal(fn(callback, 14, ...Array(14).fill(3)), 42);
      assert.deepEqual(
        inner,
        Array.from({ length: 20 }, (_, i) => (i + 1) ** 2),
      );
    } finally {
      callback.release();
    }
  });

  it("keeps inferred wide numeric stack arguments exact after fused marshalling", async () => {
    const fn = lib.func("fixture_abi_u64_stack", c.c_uint64, []);
    const values = [2 ** 53, -(2 ** 53), -(2 ** 31) - 1, ...Array.from({ length: 7 }, (_, i) => 2 ** (32 + i * 2) + i)];
    const expected = BigInt.asUintN(
      64,
      values.reduce((sum, value, i) => sum ^ (BigInt(value) << BigInt(i)), 0n),
    );
    // As in CPython, an untyped int is a C int and must fit C long or unsigned long: wide values need c_int64.
    assert.throws(() => fn(2n ** 64n, ...values.slice(1)), /argument 1: OverflowError: int too long to convert/);
    if (c.sizeof(c.c_long) === 4) assert.throws(() => fn(...values), /argument 1: OverflowError: int too long to convert/);
    const wide = values.map((value) => new c.c_int64(value));
    assert.equal(fn(...wide), expected);
    assert.equal(await fn.callAsync(...wide), expected);
  });

  it("keeps non-finite variadic doubles out of integer casts in the generic path", { skip: SKIP_WINDOWS_ARM64_VARIADIC_FP }, async () => {
    const fn = lib.func("fixture_variadic_double_sum", c.c_double, [c.c_int32]);
    for (const value of [NaN, Infinity, -Infinity]) {
      const values = [...Array(14).fill(0.25), value].map((v) => new c.c_double(v));
      assert.equal(fn(values.length, ...values), value);
      assert.equal(await fn.callAsync(values.length, ...values), value);
      assert.throws(() => fn(1, value), /argument 2: TypeError: Don't know how to convert parameter 2/);
    }
  });

  it("preserves scalar backing-byte snapshots and conversion order for inferred arguments", async () => {
    const fn = lib.func("fixture_inferred_mixed", c.c_double, []);
    for (const async of [false, true]) {
      const first = new c.c_int32(7);
      Object.defineProperty(first, "value", {
        get() {
          throw new Error("overridden scalar getter must not run");
        },
      });
      const order = [];
      const second = {
        get _as_parameter_() {
          order.push("second");
          first._buffer.writeInt32LE(99);
          return new c.c_double(1.5);
        },
      };
      assert.equal(async ? await fn.callAsync(first, second, 3) : fn(first, second, 3), 322);
      assert.deepEqual(order, ["second"]);
      assert.equal(first._buffer.readInt32LE(), 99);
    }
  });

  it("promotes variadic scalar aliases and preserves wide bits, pointers and strings", { skip: SKIP_WINDOWS_ARM64_VARIADIC_FP }, async () => {
    const fn = lib.func("fixture_variadic_types", c.c_uint64, [c.c_int32]);
    const wide = (1n << 63n) + 0x12345n;
    const buffer = Buffer.alloc(1);
    // As in CPython: a char * needs bytes (c_char_p, Buffer); a JS string is a wchar_t *.
    const args = [7, new c.c_int8(-128), new c.c_char("\xff"), new c.c_wchar("\u6c34"), new c.c_bool(true), new c.c_float(1.5), new c.c_uint64(wide), new c.c_char_p("hello"), "\u6c34ABC", buffer];
    const expected = wide ^ BigInt(7 - 3 * 128 + 5 * 255 + 7 * 0x6c34 + 11 + 16 * 1.5 + 17 * 5 + 19 * 4 + 23);
    assert.equal(fn(...args), expected);
    assert.deepEqual(await Promise.all(Array.from({ length: 8 }, () => fn.callAsync(...args))), Array(8).fill(expected));
  });

  it("passes SimpleCData extras with their own C type through every entry", { skip: SKIP_WINDOWS_ARM64_VARIADIC_FP }, async (t) => {
    const executor = new c.Executor();
    t.after(() => executor.close());
    const sum = lib.func("fixture_variadic_double_sum", c.c_double, [c.c_int32]);
    class Sub extends c.c_double {}
    const source = new c.c_double(4);
    const view = c.c_double.from_address(c.addressof(source));
    const values = [new c.c_double(0.5), new Sub(1.25), new c.c_float(2.5), new c.c_double.__ctype_be__(3), view];
    const check = (expected, ...args) => assert.equal(sum(args.length, ...args), expected);
    check(11.25, ...values);
    // The view reads the current native bytes (a mirror is refreshed first).
    source.value = 5;
    check(12.25, ...values);
    assert.equal(await sum.callAsync(values.length, ...values), 12.25);
    assert.equal(await sum.callOn(executor, values.length, ...values), 12.25);
    sum.errcheck = (result) => result * 2;
    try {
      assert.equal(sum(values.length, ...values), 24.5);
      assert.equal(await sum.callAsync(values.length, ...values), 24.5);
    } finally {
      sum.errcheck = null;
    }
    // Typed positions are limited to ten extras: the others take the generic path.
    const many = Array.from({ length: 13 }, (_, i) => new c.c_double(i + 0.5));
    check(84.5, ...many);
    assert.equal(await sum.callAsync(many.length, ...many), 84.5);
    // Direct 8-byte __ctype_be__ extras without subclasses stay on the entry converter path.
    assert.equal(sum(2, new c.c_double.__ctype_be__(1.5), new c.c_double.__ctype_be__(2.25)), 3.75);
    assert.equal(await sum.callAsync(2, new c.c_double.__ctype_be__(1.5), new c.c_double.__ctype_be__(2.25)), 3.75);
    // A call made while converting a later argument has its own extra types.
    let inner;
    const adapter = {
      get _as_parameter_() {
        inner = sum(1, new c.c_double(10));
        return new c.c_double(2.5);
      },
    };
    check(4, new c.c_double(1.5), adapter);
    assert.equal(inner, 10);
  });

  it("converts SimpleCData extras after the native entry deferred other objects", () => {
    const inferred = lib.func("fixture_inferred_mixed", c.c_double, []);
    // Objects the native entry leaves to the JS wrapper, mixed with direct instances.
    const deferred = (v) => ({ _as_parameter_: new c.c_double(v) });
    for (let round = 0; round < 6; round++) {
      for (let i = 0; i < 2 ** round; i++) assert.equal(inferred(1, deferred(i), 2), 201 + 10 * i);
      for (let i = 0; i < 3; i++) assert.equal(inferred(3, new c.c_double(i + 0.5), 4), 408 + 10 * i);
    }
  });

  it("promotes narrow SimpleCData extras to int from their stored bytes", async () => {
    const sum = lib.func("fixture_variadic_sum", c.c_int32, [c.c_void_p, c.c_int32]);
    const values = [new c.c_int8(-5), new c.c_uint8(250), new c.c_int16(-300), new c.c_uint16(65000), new c.c_bool(true), new c.c_int16.__ctype_be__(-2), new c.c_char("\xe9")];
    const expected = -5 + 250 - 300 + 65000 + 1 - 2 + 0xe9;
    assert.equal(sum(null, values.length, ...values), expected);
    assert.equal(await sum.callAsync(null, values.length, ...values), expected);
    if (process.platform === "win32") {
      // VARIANT_BOOL stores a short: true is -1, as the other 16-bit types promote.
      assert.equal(sum(null, 2, new c.wintypes.VARIANT_BOOL(true), new c.wintypes.VARIANT_BOOL(false)), -1);
    }
  });

  describe("structure extras", () => {
    class Point extends c.Structure {
      static _fields_ = [
        ["x", c.c_int32],
        ["y", c.c_int32],
      ];
    }
    class IntOrDouble extends c.Union {
      static _fields_ = [
        ["x", c.c_int32],
        ["d", c.c_double],
      ];
    }
    class FloatPair extends c.Structure {
      static _fields_ = [
        ["a", c.c_float],
        ["b", c.c_float],
      ];
    }
    class Doubles5 extends c.Structure {
      static _fields_ = [["values", c.ARRAY(c.c_double, 5)]];
    }
    const doubles5 = () => {
      const value = new Doubles5();
      for (let i = 0; i < 5; i++) value.values[i] = i + 1;
      return value;
    };

    it("passes Structure and Union extras by value through every entry", async (t) => {
      const executor = new c.Executor();
      t.after(() => executor.close());
      const attribute = lib.fixture_variadic_point_sum;
      attribute.argtypes = [c.c_int32];
      attribute.restype = c.c_int32;
      const bound = lib.func("fixture_variadic_point_sum", c.c_int32, [c.c_int32]);
      const prototype = c.CFUNCTYPE(c.c_int32, c.c_int32)(["fixture_variadic_point_sum", lib]);
      const Plain = c.struct({ x: c.c_int32, y: c.c_int32 });
      const args = [3, new Point(1, 2), new IntOrDouble(5), Plain.create({ x: 3, y: 4 })];
      const expected = 12 + 2 * 50 + 3 * 34;
      for (const fn of [attribute, bound, prototype]) {
        assert.equal(fn(...args), expected);
        assert.equal(await fn.callAsync(...args), expected);
        assert.equal(await fn.callOn(executor, ...args), expected);
        fn.errcheck = (result) => result * 2;
        try {
          assert.equal(fn(...args), 2 * expected);
          assert.equal(await fn.callAsync(...args), 2 * expected);
          assert.equal(await fn.callOn(executor, ...args), 2 * expected);
        } finally {
          fn.errcheck = null;
        }
      }
      // Without argtypes, an `_as_parameter_` resolving to a structure passes it by value.
      const untyped = lib.fixture_point_sum;
      untyped.restype = c.c_int32;
      assert.equal(await untyped.callAsync({ _as_parameter_: new Point(3, 4) }), 7);
      // A call made while converting a later argument has its own structure layouts.
      let inner;
      const adapter = {
        get _as_parameter_() {
          inner = bound(1, new Point(5, 6));
          return new Point(3, 4);
        },
      };
      assert.equal(bound(2, new Point(1, 2), adapter), 12 + 2 * 34);
      assert.equal(inner, 56);
    });

    it("snapshots structure extras larger than a pointer before later conversions", async (t) => {
      const executor = new c.Executor();
      t.after(() => executor.close());
      const fn = lib.func("fixture_variadic_large_sum", c.c_double, [c.c_int32]);
      for (const invoke of [(...args) => fn(...args), (...args) => fn.callAsync(...args), (...args) => fn.callOn(executor, ...args)]) {
        const value = doubles5();
        const later = {
          get _as_parameter_() {
            value.values[0] = 100;
            return 2;
          },
        };
        // The first copy keeps the bytes it had when it was converted.
        assert.equal(await invoke(2, 1, value, later, value), 55 + 2 * (55 + 99));
        assert.equal(value.values[0], 100);
      }
    });

    it("keys extra signatures on the structure layout, not only on its C type", { skip: SKIP_WINDOWS_ARM64_VARIADIC_FP }, async () => {
      const fn = lib.func("fixture_variadic_tagged", c.c_double, [c.c_int32]);
      for (let round = 0; round < 4; round++) {
        assert.equal(fn(0, new Point(3, 4)), 34);
        assert.equal(fn(1, new FloatPair(1.5, 2.5)), 6.5);
        assert.equal(await fn.callAsync(0, new Point(3, 4)), 34);
        assert.equal(await fn.callAsync(1, new FloatPair(1.5, 2.5)), 6.5);
      }
      // A scalar call of the same arity after them keeps its own signature.
      assert.equal(lib.func("fixture_variadic_double_sum", c.c_double, [c.c_int32])(1, new c.c_double(2.5)), 2.5);
    });

    it(
      "passes floating-point extras to a non-variadic function as fixed arguments",
      {
        skip:
          process.platform === "darwin" && process.arch === "arm64" && "as in CPython, POSIX passes extra arguments using the variadic convention, and Apple ARM64 passes variadic arguments on the stack, not in the registers a non-variadic function reads",
      },
      async (t) => {
        // The extra arguments of a non-variadic function after a declared prefix
        // (an argtypes that omits trailing parameters) reach their parameters
        // where the variadic and fixed conventions agree (x86-64, Linux AArch64),
        // and on Windows, where they are fixed arguments as in CPython.
        const executor = new c.Executor();
        t.after(() => executor.close());
        const mixed = lib.func("fixture_inferred_mixed", c.c_double, [c.c_int32]);
        const pair = lib.func("fixture_fixed_after_prefix", c.c_double, [c.c_int32]);
        const prototype = c.CFUNCTYPE(c.c_double, c.c_int32)(["fixture_fixed_after_prefix", lib]);
        for (let round = 0; round < 3; round++) {
          assert.equal(mixed(7, new c.c_double(1.5), 3), 322);
          assert.equal(await mixed.callAsync(-7, new c.c_double(2.5), 4), 418);
          assert.equal(await mixed.callOn(executor, 1, new c.c_double(0.5), 2), 206);
          for (const fn of [pair, prototype]) {
            assert.equal(fn(2, new c.c_double(1.5), new FloatPair(1.5, 2.5), 3), 309.5);
            assert.equal(await fn.callAsync(4, new c.c_double(0.25), new FloatPair(0.5, 1), 1), 103.5);
            assert.equal(await fn.callOn(executor, 1, new c.c_double(-1), new FloatPair(2, 3), 0), 7);
          }
        }
      },
    );

    it("passes structure extras of more layout sets than a function caches, alternating at the same positions", () => {
      const fn = lib.func("fixture_variadic_point_sum", c.c_int32, [c.c_int32]);
      const classes = Array.from(
        { length: 12 },
        () =>
          class extends c.Structure {
            static _fields_ = [
              ["x", c.c_int32],
              ["y", c.c_int32],
            ];
          },
      );
      for (let round = 0; round < 3; round++) {
        classes.forEach((Cls, i) => {
          assert.equal(fn(1, new Cls(i, 1)), 10 * i + 1);
          assert.equal(fn(2, new Point(1, 2), new Cls(i, 2)), 12 + 2 * (10 * i + 2));
          assert.equal(fn(2, new Cls(i, 3), new IntOrDouble(4)), 10 * i + 3 + 2 * 40);
        });
      }
    });

    it("keeps pointer() of a structure and arrays of structures as addresses", () => {
      const address = lib.fixture_address;
      address.restype = c.c_size_t;
      const point = new Point(3, 4);
      const points = c.ARRAY(Point, 2)();
      assert.equal(address(c.pointer(point)), BigInt(c.addressof(point)));
      assert.equal(address(points), BigInt(c.addressof(points)));
    });
  });

  it("places anonymous variadic values after narrow named stack arguments", { skip: SKIP_WINDOWS_ARM64_VARIADIC_FP }, async () => {
    const fn = lib.func("fixture_variadic_stack", c.c_double, [...Array(8).fill(c.c_int32), c.c_int8, c.c_double]);
    const args = [1, 2, 3, 4, 5, 6, 7, 8, -31, 1.5, -127, new c.c_double(2.25), new c.c_int64(-5000000000n)];
    const expected = 204 - 341 + 19.5 - 2159 + 42.75 - 115000000000;
    assert.equal(lib.func("fixture_variadic_stack_reference", c.c_double, [])(), expected);
    assert.equal(fn(...args), expected);
    assert.deepEqual(await Promise.all(Array.from({ length: 8 }, () => fn.callAsync(...args))), Array(8).fill(expected));
  });

  it("keeps named homogeneous arguments and aggregate results separate from anonymous FP arguments", { skip: SKIP_WINDOWS_ARM64_VARIADIC_FP }, async () => {
    const Record = c.struct({ values: c.array(c.c_double, 4) });
    const fn = lib.func("fixture_variadic_hfa", Record, [Record, c.c_int32]);
    const input = { values: [0.25, 1.25, 2.25, 3.25] };
    const args = [input, 2, new c.c_double(1.5), new c.c_double(2.25)];
    const expected = [4, 8.75, 13.5, 18.25];
    assert.deepEqual([...fn(...args).values], expected);
    for (const result of await Promise.all(Array.from({ length: 8 }, () => fn.callAsync(...args)))) assert.deepEqual([...result.values], expected);
    assert.deepEqual(input.values, [0.25, 1.25, 2.25, 3.25]);
  });

  it("maintains 16-byte stack alignment on zero-stack and spilled-stack calls", async () => {
    const zeroStack = lib.func("fixture_stack_align16_zero_stack", c.c_int32, [c.c_int32]);
    const spilled = lib.func("fixture_stack_align16_spilled", c.c_int64, [...Array(8).fill(c.c_int64), c.c_int32]);
    assert.equal(zeroStack(20), 43);
    assert.equal(await zeroStack.callAsync(20), 43);
    assert.equal(spilled(1n, 2n, 3n, 4n, 5n, 6n, 7n, 8n, 20), 36n + 43n);
    assert.equal(await spilled.callAsync(1n, 2n, 3n, 4n, 5n, 6n, 7n, 8n, 20), 36n + 43n);
  });

  it("preserves GP registers when 16-byte over-aligned single-field structs have NO_CLASS padding", async () => {
    const Aligned16Double = c.struct({ d: c.c_double }, { align: 16 });
    const Aligned16Int = c.struct({ x: c.c_int32 }, { align: 16 });
    assert.deepEqual([c.sizeof(Aligned16Double), c.alignment(Aligned16Double)], [16, 16]);
    assert.deepEqual([c.sizeof(Aligned16Int), c.alignment(Aligned16Int)], [16, 16]);

    const afterIntD = lib.func("fixture_aligned16_double_after_int", c.c_double, [c.c_int32, Aligned16Double]);
    const makeD = lib.func("fixture_aligned16_double_make", Aligned16Double, [c.c_double]);
    assert.equal(afterIntD(37, { d: 2.5 }), 3702.5);
    assert.equal(await afterIntD.callAsync(37, { d: 2.5 }), 3702.5);
    assert.equal(makeD(-12.75).d, -12.75);
    assert.equal((await makeD.callAsync(-12.75)).d, -12.75);

    const afterIntI = lib.func("fixture_aligned16_int_after_int", c.c_int64, [c.c_int32, Aligned16Int]);
    const makeI = lib.func("fixture_aligned16_int_make", Aligned16Int, [c.c_int32]);
    assert.equal(afterIntI(41, { x: 19 }), 41019n);
    assert.equal(await afterIntI.callAsync(41, { x: 19 }), 41019n);
    assert.equal(makeI(-777).x, -777);
    assert.equal((await makeI.callAsync(-777)).x, -777);
  });

  it("classifies 16-byte aligned single-double unions with tail padding identically to C", async () => {
    class AlignedUnionClass extends c.Union {
      static _align_ = 16;
      static _fields_ = [
        ["a", c.c_double],
        ["b", c.c_double],
      ];
    }
    const AlignedUnionDef = c.union({ a: c.c_double, b: c.c_double }, { align: 16 });
    const refFn = lib.func("fixture_aligned16_union_double_abi_ref", c.c_int64, [c.c_double, c.c_int64, c.c_double]);
    const expected = refFn(2.5, 7n, 0.239);
    assert.equal(expected, 964n);

    for (const Type of [AlignedUnionClass, AlignedUnionDef]) {
      assert.deepEqual([c.sizeof(Type), c.alignment(Type)], [16, 16]);
      const call = lib.func("fixture_aligned16_union_double_abi", c.c_int64, [Type, c.c_int64, c.c_double]);
      const make = lib.func("fixture_aligned16_union_double_make", Type, [c.c_double]);
      const val = typeof Type === "function" ? new Type(2.5) : Type.create({ a: 2.5 });
      assert.equal(call(val, 7n, 0.239), expected);
      assert.equal(await call.callAsync(val, 7n, 0.239), expected);
      assert.equal(make(6.25).a, 6.25);
      assert.equal((await make.callAsync(6.25)).a, 6.25);
    }
  });

  it("passes 8-byte byte-swapped integer extras by value on inferred and variadic paths", async () => {
    const echo64 = lib.func("fixture_scalar_i64", c.c_int64);
    const echoU64 = lib.func("fixture_scalar_u64", c.c_uint64);
    for (const [fn, BeType, input] of [
      [echo64, c.c_int64.__ctype_be__, 1n],
      [echo64, c.c_ssize_t.__ctype_be__, -7n],
      [echoU64, c.c_uint64.__ctype_be__, 0x0102030405060708n],
      [echoU64, c.c_size_t.__ctype_be__, 42n],
    ]) {
      const direct = new BeType(input);
      const buf = Buffer.alloc(8);
      direct._buffer.copy(buf);
      const view = BeType.from_buffer(buf);
      for (const arg of [direct, view]) {
        assert.equal(fn(arg), input);
        assert.equal(await fn.callAsync(arg), input);
      }
    }
  });

  it("matches C compiler stack layout for spilled outer-overaligned 16B HFAs", async () => {
    class OuterAlignedHfa extends c.Structure {
      static _align_ = 16;
      static _fields_ = [["v", c.ARRAY(c.c_float, 4)]];
    }
    const OuterAlignedHfaDef = c.struct({ v: c.array(c.c_float, 4) }, { align: 16 });
    const refFn = lib.func("fixture_aligned16_hfa_spilled_ref", c.c_double, []);
    const expected = refFn();
    for (const Type of [OuterAlignedHfa, OuterAlignedHfaDef]) {
      assert.deepEqual([c.sizeof(Type), c.alignment(Type)], [16, 16]);
      const fn = lib.func("fixture_aligned16_hfa_spilled", c.c_double, [...Array(8).fill(c.c_double), c.c_float, Type, c.c_double]);
      const val = typeof Type === "function" ? new Type([1.5, 2.5, 3.5, 4.5]) : Type.create({ v: [1.5, 2.5, 3.5, 4.5] });
      assert.equal(fn(1, 2, 3, 4, 5, 6, 7, 8, 0.5, val, 9), expected);
      assert.equal(await fn.callAsync(1, 2, 3, 4, 5, 6, 7, 8, 0.5, val, 9), expected);
    }
  });

  it("aligns outgoing stack frame to 32 bytes for spilled 32-byte member-aligned HFAs", { skip: process.platform === "win32" && "MSVC cannot pass aggregates aligned beyond 16 bytes by value" }, async () => {
    const AlignedMember32 = c.struct({ v: c.array(c.c_double, 4) }, { align: 32 });
    const OverAligned32Hfa = c.struct({ inner: AlignedMember32 });
    assert.deepEqual([c.sizeof(OverAligned32Hfa), c.alignment(OverAligned32Hfa)], [32, 32]);
    const fn = lib.func("fixture_overaligned32_hfa_spilled", c.c_double, [...Array(8).fill(c.c_double), c.c_float, OverAligned32Hfa]);
    const fpRegs = [1, 2, 3, 4, 5, 6, 7, 8];
    const hfa = { inner: { v: [10, 20, 30, 40] } };
    const expected = 36 + 0.5 + 20 + 60 + 150 + 280;
    assert.equal(fn(...fpRegs, 0.5, hfa), expected);
    assert.equal(await fn.callAsync(...fpRegs, 0.5, hfa), expected);
  });
});
