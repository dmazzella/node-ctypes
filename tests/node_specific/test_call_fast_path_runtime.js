// Retained common/test_call_fast_paths.js CDLL.func() regression entry points.
// Public attribute-call vectors are mirrored in cpython_parity/calls.
import assert from "node:assert";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, before, after } from "node:test";
import v8 from "node:v8";
import vm from "node:vm";
import { Worker } from "node:worker_threads";
import * as ctypes from "node-ctypes";
import { SKIP_WINDOWS_ARM64_VARIADIC_FP } from "../cpython_parity/_support.js";

const platform = os.platform();
const LIBC = platform === "win32" ? "msvcrt.dll" : platform === "darwin" ? "libc.dylib" : "libc.so.6";
const fixturePath = path.join(import.meta.dirname, "../../build/fixture", `ctypes_test_fixture${platform === "win32" ? ".dll" : platform === "darwin" ? ".dylib" : ".so"}`);
const fixtureAvailable = existsSync(fixturePath);

describe("CDLL.func conversion entry-point regressions", function () {
  let libc;
  let fixture;

  before(function () {
    libc = new ctypes.CDLL(LIBC);
    if (fixtureAvailable) fixture = new ctypes.CDLL(fixturePath);
  });

  after(function () {
    if (libc) libc.close();
    if (fixture) fixture.close();
  });

  // On x64 a variadic callee declared with
  // fixed argtypes still needs the variadic register setup for its double arguments
  // (Win64 mirrors them in GPRs, SysV sets AL). Elsewhere this declaration is not
  // ABI-compatible: Apple ARM64 reads variadic arguments from the stack and Windows
  // ARM64 from integer registers, so CPython ctypes fails there as well.
  describe("variadic callee declared with fixed double argtypes", { skip: (!fixtureAvailable && "native fixture not built") || (process.arch !== "x64" && "fixed argtypes match the variadic ABI only on x64") }, function () {
    it("CDLL.func with one to three doubles", function () {
      const sum1 = fixture.func("fixture_variadic_double_sum", ctypes.c_double, [ctypes.c_int32, ctypes.c_double]);
      assert.strictEqual(sum1(1, 2.5), 2.5);
      const sum2 = fixture.func("fixture_variadic_double_sum", ctypes.c_double, [ctypes.c_int32, ctypes.c_double, ctypes.c_double]);
      assert.strictEqual(sum2(2, 1.5, 2.5), 4);
      const sum3 = fixture.func("fixture_variadic_double_sum", ctypes.c_double, [ctypes.c_int32, ctypes.c_double, ctypes.c_double, ctypes.c_double]);
      assert.strictEqual(sum3(3, 0.25, -1.5, 8), 6.75);
    });

    it("attribute call with argtypes and restype", function () {
      const sum = fixture.fixture_variadic_double_sum;
      sum.argtypes = [ctypes.c_int32, ctypes.c_double, ctypes.c_double];
      sum.restype = ctypes.c_double;
      for (let i = 0; i < 3; i++) assert.strictEqual(sum(2, 1.25, i), 1.25 + i);
    });
  });

  // The native call reads first the kind of value last seen at each pointer
  // position; any other kind must still convert as the first time.
  describe("pointer arguments whose kind of value changes between calls", { skip: !fixtureAvailable && "native fixture not built" }, function () {
    it("c_void_p: Buffer, BigInt, Number, null, undefined, string, boolean", function () {
      const address = fixture.func("fixture_address", ctypes.c_size_t, [ctypes.c_void_p]);
      const buffer = Buffer.alloc(8);
      const at = BigInt(ctypes.addressof(buffer));
      const sequence = [
        [buffer, at],
        [buffer, at],
        [0x1234n, 0x1234n],
        [0x1234n, 0x1234n],
        [4096, 4096n],
        [4096, 4096n],
        [null, 0n],
        [null, 0n],
        [undefined, 0n],
        [buffer, at],
        [0x5678n, 0x5678n],
        [null, 0n],
        [8192, 8192n],
        [true, 1n],
        [buffer, at],
      ];
      for (let round = 0; round < 2; round++) {
        for (const [value, expected] of sequence) assert.strictEqual(address(value), expected, String(value));
        const text = address("abc");
        assert.ok(text !== 0n);
      }
      assert.throws(() => address(1.5), /cannot be interpreted as ctypes.c_void_p/);
      assert.strictEqual(address(4096), 4096n);
      assert.throws(() => address({}), /argument 1/);
      assert.strictEqual(address(0x9abcn), 0x9abcn);
    });

    it("c_char_p: string, null, Buffer", function () {
      const address = fixture.func("fixture_address", ctypes.c_size_t, [ctypes.c_char_p]);
      const buffer = ctypes.create_string_buffer("xyz");
      for (let round = 0; round < 3; round++) {
        assert.ok(address("text") !== 0n);
        assert.strictEqual(address(null), 0n);
        assert.strictEqual(address(null), 0n);
        assert.ok(address("text") !== 0n);
        assert.strictEqual(address(buffer), BigInt(ctypes.addressof(buffer)));
        assert.strictEqual(address(undefined), 0n);
      }
      assert.throws(() => address(5), /argument 1/);
      assert.strictEqual(address(null), 0n);
    });

    it("c_char_p: Buffers, strings and null alternate on one binding with Buffers passed in place, also with errcheck and extra arguments", function () {
      const lengths = fixture.func("fixture_string_lengths_nullable", ctypes.c_size_t, [ctypes.c_char_p, ctypes.c_char_p]);
      const ab = Buffer.from("ab\0");
      for (let round = 0; round < 3; round++) {
        assert.strictEqual(lengths("abc", "de"), 6n);
        assert.strictEqual(lengths(ab, "de"), 5n);
        assert.strictEqual(lengths("abc", ab), 6n);
        assert.strictEqual(lengths(ab, null), 2n);
        assert.strictEqual(lengths(ab, ctypes.create_string_buffer("xyz")), 6n);
        assert.strictEqual(lengths(ab, "de", 7), 5n);
        assert.throws(() => lengths("abc", new ctypes.c_int32(1)), /argument 2/);
      }
      lengths.errcheck = (result) => result + 100n;
      assert.strictEqual(lengths(ab, "de"), 105n);
      assert.strictEqual(lengths("abc", "de"), 106n);
      lengths.errcheck = null;
      assert.strictEqual(lengths(ab, "de"), 5n);

      const strtok = fixture.func("my_strtok", ctypes.c_char_p, [ctypes.c_char_p, ctypes.c_char_p]);
      const text = Buffer.from("a,b\0");
      assert.strictEqual(strtok(text, Buffer.from(",\0")), "a");
      assert.deepStrictEqual([...text], [0x61, 0, 0x62, 0]);
      // A converted result (here a pointer) takes the same path.
      const strtokPointer = fixture.func("my_strtok", ctypes.POINTER(ctypes.c_char), [ctypes.c_char_p, ctypes.c_char_p]);
      const other = Buffer.from("c;d\0");
      for (const delim of [";", Buffer.from(";\0"), ";"]) {
        other[1] = 0x3b;
        assert.strictEqual(ctypes.cast(strtokPointer(other, delim), ctypes.c_void_p).value, BigInt(ctypes.addressof(other)));
        assert.deepStrictEqual([...other], [0x63, 0, 0x64, 0]);
      }
    });
  });

  describe("strings that overflow the inline buffer", function () {
    it("multi-byte characters across the inline buffer boundary", function () {
      const strlen = libc.func("strlen", ctypes.c_size_t, [ctypes.c_char_p]);
      for (let n = 250; n <= 260; n++) {
        // "é" is 2 bytes and "€" is 3 bytes in UTF-8
        assert.strictEqual(strlen("é".repeat(n)), BigInt(2 * n), `é x ${n}`);
        assert.strictEqual(strlen("a" + "€".repeat(n)), BigInt(1 + 3 * n), `€ x ${n}`);
      }
    });

    it("repeatedly grows and reuses storage for UTF-8 strings and embedded NULs", function () {
      const strlen = libc.func("strlen", ctypes.c_size_t, [ctypes.c_char_p]);
      const strcmp = libc.func("strcmp", ctypes.c_int32, [ctypes.c_char_p, ctypes.c_char_p]);
      for (const length of [1020, 4096, 90000, 700, 8192, 513]) {
        const text = "\u{1f642}".repeat(length) + "\ud800";
        assert.strictEqual(strlen(text), BigInt(Buffer.byteLength(text)));
        assert.strictEqual(strlen(`${text}\0ignored`), BigInt(Buffer.byteLength(text)));
        assert.strictEqual(strcmp(text, text), 0);
        assert.ok(strcmp(`${text}a`, `${text}b`) < 0);
      }
    });

    it("c_wchar_p strings around the inline buffer capacity, after c_char_p strings in the same call", { skip: !fixtureAvailable && "native fixture not built" }, function () {
      const lengths = fixture.func("fixture_mixed_string_lengths", ctypes.c_size_t, [ctypes.c_char_p, ctypes.c_wchar_p, ctypes.c_char_p]);
      const units = 512 / ctypes.sizeof(ctypes.c_wchar);
      for (const first of ["", "a", "abc"]) {
        for (const n of [0, 1, 2, units - 4, units - 3, units - 2, units - 1, units, units + 1, 2 * units, 3000]) {
          assert.strictEqual(lengths(first, "w".repeat(n), "z"), BigInt(first.length + n + 1), `${first.length} + ${n}`);
        }
      }
      // A non-BMP character is one wchar_t where wchar_t is 4 bytes, a surrogate pair where it is 2.
      const pair = ctypes.sizeof(ctypes.c_wchar) === 2 ? 2 : 1;
      for (const n of [1, units / 2 - 2, units / 2 - 1, units / 2, units - 1, units]) {
        assert.strictEqual(lengths("a", "\u{1f600}".repeat(n) + "x", "b"), BigInt(3 + pair * n), `non-BMP x ${n}`);
      }
      const address = fixture.func("fixture_address", ctypes.c_size_t, [ctypes.c_wchar_p]);
      assert.strictEqual(address(null), 0n);
      assert.strictEqual(address(undefined), 0n);
      assert.notStrictEqual(address("x"), 0n);
      // A result pointing into the argument is read after the call.
      const wcschr = libc.func("wcschr", ctypes.c_wchar_p, [ctypes.c_wchar_p, ctypes.c_wchar]);
      assert.strictEqual(wcschr("hello", "l"), "llo");
      assert.strictEqual(wcschr("x".repeat(600) + "yz", "y"), "yz");
    });

    // The string storage beyond the retention limit (10 MB) is released only
    // before its next use: a result that points into an argument string is
    // converted (and passed to errcheck) while that storage is still alive.
    it("keeps string arguments alive for a result that points into them", function () {
      const strchr = libc.func("strchr", ctypes.c_char_p, [ctypes.c_char_p, ctypes.c_int32]);
      const y = "y".charCodeAt(0);
      for (const size of [1024 * 1024, 11 * 1024 * 1024, 12 * 1024 * 1024, 700, 11 * 1024 * 1024]) {
        const text = "a".repeat(size) + "yz";
        assert.strictEqual(strchr(text, y), "yz", `${size} bytes`);
      }
      const checked = libc.func("strchr", ctypes.c_char_p, [ctypes.c_char_p, ctypes.c_int32]);
      const seen = [];
      checked.errcheck = (result) => {
        seen.push(result);
        return result;
      };
      for (const size of [11 * 1024 * 1024, 12 * 1024 * 1024]) {
        assert.strictEqual(checked("b".repeat(size) + "yq", y), "yq");
      }
      assert.deepStrictEqual(seen, ["yq", "yq"]);

      // errcheck calling the same function again with another long string.
      let nested = 0;
      checked.errcheck = (result) => {
        if (nested++ === 0) assert.strictEqual(checked("c".repeat(12 * 1024 * 1024) + "yn", y), "yn");
        return result;
      };
      assert.strictEqual(checked("d".repeat(11 * 1024 * 1024) + "yo", y), "yo");
      assert.strictEqual(nested, 2);
      checked.errcheck = null;

      // An argument error after the long string was stored, then valid calls.
      assert.throws(() => strchr("e".repeat(12 * 1024 * 1024), "y"), /argument 2/);
      assert.strictEqual(strchr("ayb", y), "yb");
      assert.strictEqual(strchr("f".repeat(11 * 1024 * 1024) + "yr", y), "yr");
    });

    it("preserves wide-string alignment between heap-encoded UTF-8 arguments", { skip: !fixtureAvailable && "native fixture not built" }, async function () {
      const lengths = fixture.func("fixture_mixed_string_lengths", ctypes.c_size_t, [ctypes.c_char_p, ctypes.c_wchar_p, ctypes.c_char_p]);
      for (const count of [1000, 9000, 700]) {
        const first = "é".repeat(count) + "a";
        const middle = "中".repeat(700);
        const last = "\u{1f642}".repeat(count);
        const expected = BigInt(Buffer.byteLength(first) + middle.length + Buffer.byteLength(last));
        assert.strictEqual(lengths(first, middle, last), expected);
        assert.strictEqual(await lengths.callAsync(first, middle, last), expected);
      }
    });

    // 507 bytes leave the last 4 of the inline buffer: too few to read the next
    // argument there, which may then be any value accepted by c_char_p.
    it("converts any c_char_p value after a string that fills the inline buffer", { skip: !fixtureAvailable && "native fixture not built" }, async function () {
      const lengths = fixture.func("fixture_string_lengths_nullable", ctypes.c_size_t, [ctypes.c_char_p, ctypes.c_char_p]);
      const first = "f".repeat(507);
      const buffer = ctypes.create_string_buffer("xyz");
      for (let round = 0; round < 2; round++) {
        assert.strictEqual(lengths(first, null), 507n);
        assert.strictEqual(lengths(first, undefined), 507n);
        assert.strictEqual(lengths(first, "ab"), 510n);
        assert.strictEqual(lengths(first, "s".repeat(3000)), 3508n);
        assert.strictEqual(lengths(first, buffer), 511n);
        assert.strictEqual(lengths("t".repeat(5000), null), 5000n);
        assert.strictEqual(lengths("t".repeat(5000), "u".repeat(700)), 5701n);
        assert.strictEqual(await lengths.callAsync(first, null), 507n);
        assert.strictEqual(await lengths.callAsync(first, "s".repeat(3000)), 3508n);
      }
      assert.throws(() => lengths(first, 5), /argument 2/);
      assert.strictEqual(lengths("ab", null), 2n);
    });
  });

  describe("CDLL.func argument validation", function () {
    it("specialized entries preserve adapter deferral, validation and errcheck", { skip: !fixtureAvailable && "native fixture not built" }, function () {
      const echoBool = fixture.func("fixture_scalar_bool", ctypes.c_bool, [ctypes.c_bool]);
      assert.strictEqual(echoBool(true), true);
      assert.strictEqual(echoBool(false), false);
      assert.strictEqual(echoBool(0), false);
      assert.strictEqual(echoBool("nonempty"), true);
      assert.strictEqual(echoBool(new ctypes.c_bool(false)), false);
      // CPython: c_bool takes the truth value of the object, not its _as_parameter_.
      assert.strictEqual(echoBool({ _as_parameter_: false }), true);

      const mixed = fixture.func("fixture_exact_mixed", ctypes.c_double, [ctypes.c_int32, ctypes.c_double, ctypes.c_float, ctypes.c_int32]);
      assert.strictEqual(mixed(-7, 1.5, 2.25, 8), 10.75);
      assert.strictEqual(mixed({ _as_parameter_: -7 }, 1.5, 2.25, 8n), 10.75);
      assert.throws(() => mixed(1.5, 1.5, 2.25, 8), /argument 1: TypeError: 'float' object cannot be interpreted as an integer/);
      assert.throws(() => mixed(1, "x", 2.25, 8), /argument 2/);

      const stack10 = fixture.func("fixture_abi_i32_stack", ctypes.c_int64, Array(10).fill(ctypes.c_int32));
      const vals = Array.from({ length: 10 }, (_, i) => i + 1);
      assert.strictEqual(stack10(...vals), 385n);
      assert.strictEqual(stack10({ _as_parameter_: 1 }, ...vals.slice(1)), 385n);
      assert.throws(() => stack10(1, 2, 3.5, 4, 5, 6, 7, 8, 9, 10), /argument 3: TypeError: 'float' object cannot be interpreted as an integer/);

      const strLen = fixture.func("fixture_string_length", ctypes.c_size_t, [ctypes.c_char_p]);
      assert.strictEqual(strLen("short"), 5n);
      assert.strictEqual(strLen("x".repeat(4096)), 4096n);
      assert.strictEqual(strLen("tiny"), 4n);
      assert.strictEqual(strLen({ _as_parameter_: "abc" }), 3n);
      assert.throws(() => strLen(123), /argument 1/);
    });

    it("specialized entries handle dynamic errcheck, reentrancy, overflow and fallback transitions", { skip: !fixtureAvailable && "native fixture not built" }, async function () {
      // Dynamic errcheck + reentrancy on CoreDirectEntry and FrameEntry<kInt32, 32>
      const mixed = fixture.func("fixture_exact_mixed", ctypes.c_double, [ctypes.c_int32, ctypes.c_double, ctypes.c_float, ctypes.c_int32]);
      let nestedSeen = 0;
      mixed.errcheck = (result) => {
        if (nestedSeen++ === 0) {
          assert.strictEqual(mixed(1, 2.0, 3.0, 4), 19.0);
        }
        return result + 1;
      };
      try {
        assert.strictEqual(mixed(-7, 1.5, 2.25, 8), 11.75);
        assert.strictEqual(nestedSeen, 2);
      } finally {
        mixed.errcheck = null;
      }
      assert.strictEqual(mixed(-7, 1.5, 2.25, 8), 10.75);
      assert.throws(() => mixed(1, 2n ** 1024n, 1.0, 1), /argument 2/);
      assert.throws(() => mixed(1, 1.0), { name: "TypeError", message: /^this function takes at least 4 arguments \(2 given\)$/ });

      const stack32 = fixture.func("fixture_abi_i32_32", ctypes.c_int32, Array(32).fill(ctypes.c_int32));
      const vals32 = Array.from({ length: 32 }, (_, i) => i + 1);
      const expected32 = vals32.reduce((sum, v) => sum + v * v, 0);
      assert.strictEqual(stack32(...vals32), expected32);
      // BigInt truncation + boolean + _as_parameter_ on 32-arg FrameEntry<kInt32, 32>
      assert.strictEqual(stack32(0x100000001n, ...vals32.slice(1)), expected32);
      assert.strictEqual(stack32(true, ...vals32.slice(1)), expected32);
      assert.strictEqual(stack32({ _as_parameter_: 1 }, ...vals32.slice(1)), expected32);
      assert.throws(() => stack32(1, 2, 3, 4.5, ...vals32.slice(4)), /argument 4: TypeError: 'float' object cannot be interpreted as an integer/);
      stack32.errcheck = (r) => r + 5;
      try {
        assert.strictEqual(stack32(...vals32), expected32 + 5);
      } finally {
        stack32.errcheck = null;
      }
      assert.strictEqual(stack32(...vals32), expected32);

      // UnaryStringEntry transitions after long_string_hints_ is set
      const charPtrAddr = fixture.func("fixture_address", ctypes.c_size_t, [ctypes.c_char_p]);
      assert.ok(charPtrAddr("short") !== 0n);
      assert.ok(charPtrAddr("x".repeat(4096)) !== 0n);
      assert.strictEqual(charPtrAddr(null), 0n);
      assert.strictEqual(charPtrAddr(undefined), 0n);
      const cbuf = ctypes.create_string_buffer("buf");
      assert.strictEqual(charPtrAddr(cbuf), ctypes.addressof(cbuf));
      assert.throws(() => charPtrAddr(42), /argument 1/);
      assert.ok(charPtrAddr("short-again") !== 0n);

      // UnaryPointerCall across view types, BigInt/null/undefined hint transitions,
      // c_char_p (CTYPES_STRING) return, errors and errcheck
      const sum4 = fixture.func("fixture_sum_int4", ctypes.c_int32, [ctypes.c_void_p]);
      const raw = new Int32Array([10, 20, 30, 40]);
      const buf = Buffer.from(raw.buffer);
      const dv = new DataView(raw.buffer);
      assert.strictEqual(sum4(buf), 100);
      assert.strictEqual(sum4(raw), 100);
      assert.strictEqual(sum4(dv), 100);
      assert.strictEqual(sum4(ctypes.addressof(buf)), 100);
      assert.strictEqual(sum4(ctypes.addressof(buf)), 100); // kBigInt hint hit
      assert.strictEqual(sum4(buf), 100); // kBigInt -> Buffer transition
      assert.throws(() => sum4(1.5), /cannot be interpreted as ctypes.c_void_p/);
      sum4.errcheck = (r) => r * 2;
      try {
        assert.strictEqual(sum4(buf), 200);
        assert.strictEqual(sum4(ctypes.addressof(buf)), 200);
      } finally {
        sum4.errcheck = null;
      }
      assert.strictEqual(sum4(buf), 100);

      const echoStr = fixture.func("fixture_echo_pointer", ctypes.c_char_p, [ctypes.c_void_p]);
      const utf8Buf = Buffer.from("ciao mondo\0", "utf8");
      const utf8Addr = BigInt(ctypes.addressof(utf8Buf));
      assert.strictEqual(echoStr(null), null);
      assert.strictEqual(echoStr(undefined), null);
      assert.strictEqual(echoStr(utf8Buf), "ciao mondo");
      assert.strictEqual(echoStr(utf8Addr), "ciao mondo");
      assert.strictEqual(echoStr(utf8Addr), "ciao mondo");
      assert.strictEqual(echoStr(utf8Buf), "ciao mondo");
      assert.strictEqual(echoStr(null), null);

      const addressVoid = fixture.func("fixture_address", ctypes.c_size_t, [ctypes.c_void_p]);
      assert.strictEqual(addressVoid(-1n), (1n << BigInt(ctypes.sizeof(ctypes.c_void_p) * 8)) - 1n);
      assert.strictEqual(addressVoid(1n << 64n), 0n);

      // readValue via nativeReadTypes for c_void_p, c_bool, and c_void_p subclass
      const ptrSlot = Buffer.alloc(ctypes.sizeof(ctypes.c_void_p));
      const ptrSlotAddr = BigInt(ctypes.addressof(ptrSlot));
      assert.strictEqual(ctypes.readValue(ptrSlotAddr, ctypes.c_void_p), null);
      ctypes.writeValue(ptrSlot, ctypes.c_void_p, 0x123456n);
      assert.strictEqual(ctypes.readValue(ptrSlotAddr, ctypes.c_void_p), 0x123456n);
      class CustomVoidP extends ctypes.c_void_p {}
      const customPtr = ctypes.readValue(ptrSlotAddr, CustomVoidP);
      assert.ok(customPtr instanceof CustomVoidP);
      assert.strictEqual(customPtr.value, 0x123456n);
      assert.throws(() => ctypes.readValue(0n, ctypes.c_void_p), TypeError);

      const boolSlot = Buffer.from([0, 7]);
      const boolSlotAddr = BigInt(ctypes.addressof(boolSlot));
      assert.strictEqual(ctypes.readValue(boolSlotAddr, ctypes.c_bool), false);
      assert.strictEqual(ctypes.readValue(boolSlotAddr, ctypes.c_bool, 1), true);

      // DirectPointerCall (2-4 args with pointers + ints): memset & qsort edge cases
      const libc = new ctypes.CDLL(process.platform === "win32" ? "msvcrt.dll" : null);
      try {
        const memsetFn = libc.func("memset", ctypes.c_void_p, [ctypes.c_void_p, ctypes.c_int32, ctypes.c_size_t]);
        const target = Buffer.alloc(32);
        const targetAddr = ctypes.addressof(target);
        assert.strictEqual(memsetFn(target, 0x5a, 32), targetAddr);
        assert.strictEqual(target[0], 0x5a);
        assert.strictEqual(target[31], 0x5a);
        const sub = new Uint8Array(target.buffer, target.byteOffset + 8, 8);
        assert.strictEqual(memsetFn(sub, 0x22, 8), targetAddr + 8n);
        assert.strictEqual(target[7], 0x5a);
        assert.strictEqual(target[8], 0x22);
        assert.strictEqual(target[15], 0x22);
        assert.strictEqual(target[16], 0x5a);
        assert.strictEqual(memsetFn(targetAddr, 0x11, 4n), targetAddr);
        assert.strictEqual(memsetFn(targetAddr, 0x11, 4), targetAddr); // kBigInt hint hit
        assert.strictEqual(target[0], 0x11);
        assert.strictEqual(target[4], 0x5a);
        // Invalid primitive argument on BigInt fast-path must still reject
        assert.throws(() => memsetFn(targetAddr, "bad", 4), /argument 2/);
        assert.throws(() => memsetFn(targetAddr, 0x11, "bad"), /argument 3/);

        // DirectPointerCall with CTYPES_STRING return (c_char_p) and Case 4 c_char_p arg
        const memchrStr = libc.func("memchr", ctypes.c_char_p, [ctypes.c_void_p, ctypes.c_int32, ctypes.c_size_t]);
        const hay = Buffer.from("hello world\0", "utf8");
        const hayAddr = BigInt(ctypes.addressof(hay));
        assert.strictEqual(memchrStr(hayAddr, "w".charCodeAt(0), hay.length), "world");
        assert.strictEqual(memchrStr(hay, "w".charCodeAt(0), hay.length), "world");
        assert.strictEqual(memchrStr(hayAddr, "z".charCodeAt(0), hay.length), null);

        const case4Cb = ctypes.callback((_p, s, n, extra) => (s ? s.length : 0) + n + (extra === null ? 0 : 1), ctypes.c_int32, [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_int32, ctypes.c_void_p]);
        try {
          const case4Fn = ctypes.CFUNCTYPE(ctypes.c_int32, ctypes.c_void_p, ctypes.c_char_p, ctypes.c_int32, ctypes.c_void_p)(case4Cb.pointer);
          assert.strictEqual(case4Fn(hayAddr, "abc", 10, null), 13);
          assert.strictEqual(case4Fn(null, null, 5, hayAddr), 6);
        } finally {
          case4Cb.release();
        }
        // Boolean, zero-length buffer, pre-detached view, and negative/large BigInt fallbacks on DirectPointerCall
        assert.strictEqual(memsetFn(target, true, 2), ctypes.addressof(target));
        assert.strictEqual(target[0], 1);
        assert.strictEqual(target[1], 1);
        assert.strictEqual(memsetFn(target, false, 1n), ctypes.addressof(target));
        assert.strictEqual(target[0], 0);
        const emptyBuf = Buffer.alloc(0);
        const emptyRet = memsetFn(emptyBuf, 0x44, 0);
        assert.ok(emptyRet === null || typeof emptyRet === "bigint");
        const preDetachedAb = new ArrayBuffer(8);
        const preDetachedView = new Uint8Array(preDetachedAb);
        preDetachedAb.transfer();
        // A detached view is not memory: a TypeError, not NULL.
        assert.throws(() => memsetFn(preDetachedView, 0, 0), { name: "ArgumentError", message: /detached or out-of-bounds/ });
        assert.throws(() => memsetFn(target, 1.5, 4), /argument 2/);
        assert.throws(() => memsetFn(target, 1, 4.5), /argument 3/);
        assert.throws(() => memsetFn(1.5, 1, 4), /cannot be interpreted as ctypes.c_void_p/);
        memsetFn.errcheck = (r) => r + 1n;
        try {
          assert.strictEqual(memsetFn(target, 0x33, 4), ctypes.addressof(target) + 1n);
        } finally {
          memsetFn.errcheck = null;
        }

        // Detached ArrayBuffer during a DirectPointerCall callback (qsort)
        const qsortFn = libc.func("qsort", ctypes.c_void, [ctypes.c_void_p, ctypes.c_size_t, ctypes.c_size_t, ctypes.c_void_p]);
        const ab = new ArrayBuffer(16);
        const arr = new Int32Array(ab);
        arr.set([4, 1, 3, 2]);
        let detachedOnce = false;
        const detachCb = ctypes.callback(
          (a, b) => {
            if (!detachedOnce) {
              detachedOnce = true;
              ab.transfer();
            }
            return a < b ? -1 : a > b ? 1 : 0;
          },
          ctypes.c_int32,
          [ctypes.c_void_p, ctypes.c_void_p],
        );
        try {
          assert.throws(() => qsortFn(arr, 4, 4, detachCb.pointer), /argument 1:.*detached/);
        } finally {
          detachCb.release();
        }
      } finally {
        libc.close();
      }

      // specializeCall case 2 variadic path: primitive fast-path vs object extra args,
      // plus >32 extra variadic arguments (overflow path in AcquireExtraCall / MarshalArguments)
      // and TryExtraFrameCall MRU hit, type-change miss, and declared-prefix error handling
      const vsum = fixture.func("fixture_variadic_sum", ctypes.c_int32, [ctypes.c_void_p, ctypes.c_int32]);
      assert.strictEqual(vsum(null, 3, 7, 8, 9), 24);
      assert.strictEqual(vsum(null, 3, 7, 8, 9), 24); // MRU TryExtraFrameCall hit
      assert.throws(() => vsum(null, 1.5, 7, 8, 9), /argument 2/);
      assert.strictEqual(vsum(null, 3, 7, new ctypes.c_int32(8), { _as_parameter_: 9 }), 24);
      const many35 = Array.from({ length: 35 }, (_, i) => i + 1);
      assert.strictEqual(vsum(null, 35, ...many35), 630);
      assert.strictEqual(await vsum.callAsync(null, 35, ...many35), 630);

      // Inferred MRU hit followed by extra-argument type change (int <-> double)
      // As in CPython, a float beyond argtypes needs an explicit c_double.
      const d = (value) => new ctypes.c_double(value);
      const infMixed = fixture.func("fixture_inferred_mixed", ctypes.c_double, []);
      assert.strictEqual(infMixed(7, d(1.5), 3), 322);
      assert.strictEqual(infMixed(7, d(1.5), 3), 322); // MRU TryExtraFrameCall hit
      assert.throws(() => infMixed(7, 1.5, 3), /argument 2: TypeError: Don't know how to convert parameter 2/);
      const vdbl = fixture.func("fixture_variadic_double_sum", ctypes.c_double, [ctypes.c_int32]);
      if (!SKIP_WINDOWS_ARM64_VARIADIC_FP) {
        assert.strictEqual(vdbl(2, d(1.5), d(2.5)), 4);
        assert.strictEqual(vdbl(2, d(1.5), d(2.5)), 4); // MRU hit
        assert.strictEqual(vdbl(2, d(1.5), d(2.25)), 3.75); // MRU hit with different double value
        assert.strictEqual(vdbl(3, d(0.5), d(1.5), d(2.5)), 4.5); // arity change miss -> re-prepares cache
      }
      assert.throws(() => vdbl(1.5, d(0.5), d(1.5)), /argument 1/);

      // FrameEntry<kScalar>: mixed numeric types (BigInt, boolean, _as_parameter_, float error, errcheck)
      const narrow8 = [ctypes.c_int8, ctypes.c_uint8, ctypes.c_int16, ctypes.c_uint16, ctypes.c_int8, ctypes.c_uint8, ctypes.c_int16, ctypes.c_uint16];
      const stackTypes = [...Array(8).fill(ctypes.c_int32), ...Array(8).fill(ctypes.c_double), ...narrow8, ctypes.c_float, ctypes.c_double];
      const stack26 = fixture.func("fixture_abi_narrow_mixed_stack", ctypes.c_double, stackTypes);
      const stackVals = [...Array.from({ length: 8 }, (_, i) => i - 4), ...Array.from({ length: 8 }, (_, i) => i + 0.25), -128, 255, -32768, 65535, 127, 128, 32767, 32768, -1.5, 2.25];
      const expected26 = stackVals.reduce((s, v, i) => s + v * (i + 1), 0);
      assert.strictEqual(stack26(...stackVals), expected26);
      // BigInt + boolean + _as_parameter_ object fallback on FrameEntry<kScalar>
      const mixedSpecial = stackVals.slice();
      mixedSpecial[0] = -4n;
      mixedSpecial[5] = true;
      mixedSpecial[16] = { _as_parameter_: -128 };
      assert.strictEqual(stack26(...mixedSpecial), expected26);
      const badFloat = stackVals.slice();
      badFloat[2] = 1.5;
      assert.throws(() => stack26(...badFloat), /argument 3/);
      stack26.errcheck = (r) => r + 0.5;
      try {
        assert.strictEqual(stack26(...stackVals), expected26 + 0.5);
      } finally {
        stack26.errcheck = null;
      }
      let cbHits = 0;
      const hook = ctypes.callback(
        () => {
          cbHits++;
        },
        ctypes.c_void,
        [],
      );
      try {
        assert.strictEqual(vsum(hook, 3, 7, 8, 9), 24);
        assert.strictEqual(cbHits, 1);
      } finally {
        hook.release();
      }

      // PreparedCall inline SBO boundaries (argc 0, 4, 10, 32; return <=64B and 65B)
      const zero = fixture.func("fixture_benchmark_zero", ctypes.c_int32, []);
      const stack10 = fixture.func("fixture_abi_i32_stack", ctypes.c_int64, Array(10).fill(ctypes.c_int32));
      const Bytes33 = ctypes.struct({ values: ctypes.array(ctypes.c_uint8, 33) });
      const Bytes65 = ctypes.struct({ values: ctypes.array(ctypes.c_uint8, 65) });
      const echo33 = fixture.func("fixture_bytes_33_echo", Bytes33, [Bytes33]);
      const echo65 = fixture.func("fixture_bytes_65_echo", Bytes65, [Bytes65]);
      const in33 = { values: Array.from({ length: 33 }, (_, i) => i + 1) };
      const in65 = { values: Array.from({ length: 65 }, (_, i) => (i * 3) & 0xff) };
      const executor = new ctypes.Executor();
      try {
        assert.strictEqual(await zero.callAsync(), 7);
        assert.strictEqual(await zero.callOn(executor), 7);
        assert.strictEqual(await mixed.callAsync(-7, 1.5, 2.25, 8), 10.75);
        assert.strictEqual(await stack10.callAsync(...Array.from({ length: 10 }, (_, i) => i + 1)), 385n);
        assert.strictEqual(await stack32.callAsync(...vals32), expected32);
        assert.strictEqual(await stack32.callOn(executor, ...vals32), expected32);
        assert.deepStrictEqual([...(await echo33.callAsync(in33)).values], in33.values);
        assert.deepStrictEqual([...(await echo65.callAsync(in65)).values], in65.values);
        assert.deepStrictEqual([...(await echo65.callOn(executor, in65)).values], in65.values);

        // PreparedCall inline large-struct SBO edge cases:
        // 1) struct 32B + errcheck (KeepArguments), 2) two 32B structs in one callAsync (1st inline, 2nd heap),
        // 3) 32B struct + c_char_p string (FixupPointers interaction), 4) 5 args with 32B struct (>4 args fallback)
        const HFA = ctypes.struct({ a: ctypes.c_double, b: ctypes.c_double, c: ctypes.c_double, d: ctypes.c_double });
        const sumHFA = fixture.func("fixture_hfa_f64_4_sum", ctypes.c_double, [HFA]);
        const hfaVal = { a: 0.25, b: 1.25, c: 2.25, d: 3.25 };
        const seenErrcheckArgs = [];
        sumHFA.errcheck = (res, _fn, args) => {
          seenErrcheckArgs.push(args[0]);
          return res + 1;
        };
        try {
          assert.strictEqual(await sumHFA.callAsync(hfaVal), 23.5);
          assert.strictEqual(seenErrcheckArgs[0], hfaVal);
        } finally {
          sumHFA.errcheck = null;
        }

        const tsTwoHfa = ctypes.threadSafeCallback((x, y) => x.a + x.d + y.b + y.c, ctypes.c_double, [HFA, HFA]);
        const tsHfaStr = ctypes.threadSafeCallback((x, s) => x.a + x.d + s.length, ctypes.c_double, [HFA, ctypes.c_char_p]);
        const tsFiveArgs = ctypes.threadSafeCallback((a, b, c, d, x) => a + b + c + d + x.a + x.d, ctypes.c_double, [ctypes.c_int32, ctypes.c_int32, ctypes.c_int32, ctypes.c_int32, HFA]);
        try {
          const callTwoHfa = ctypes.CFUNCTYPE(ctypes.c_double, HFA, HFA)(tsTwoHfa.pointer);
          const callHfaStr = ctypes.CFUNCTYPE(ctypes.c_double, HFA, ctypes.c_char_p)(tsHfaStr.pointer);
          const callFiveArgs = ctypes.CFUNCTYPE(ctypes.c_double, ctypes.c_int32, ctypes.c_int32, ctypes.c_int32, ctypes.c_int32, HFA)(tsFiveArgs.pointer);
          assert.strictEqual(await callTwoHfa.callAsync(hfaVal, { a: 10, b: 20, c: 30, d: 40 }), 0.25 + 3.25 + 20 + 30);
          assert.strictEqual(await callHfaStr.callAsync(hfaVal, "hello world"), 0.25 + 3.25 + 11);
          assert.strictEqual(await callFiveArgs.callAsync(1, 2, 3, 4, hfaVal), 10 + 0.25 + 3.25);
        } finally {
          tsTwoHfa.release();
          tsHfaStr.release();
          tsFiveArgs.release();
        }
      } finally {
        await executor.close();
      }
    });

    it("wraps plain-object struct errors, validates fixed args before entry extras, enforces CTYPES_MAX_ARGCOUNT on _callExtra, and marshals swapped scalar extras", function () {
      // 1) ArgumentError wrapping on arities 1-4 plain-object struct() calls without errcheck
      const Pt = ctypes.struct({ x: ctypes.c_int32, y: ctypes.c_int32 });
      const echoPt = fixture.func("fixture_bytes_8_echo", Pt, [Pt]);
      assert.throws(
        () => echoPt({ x: 1.5, y: 2 }),
        (e) => e instanceof ctypes.ArgumentError && /argument 1: TypeError:/.test(e.message),
      );
      const sumPt2 = fixture.func("fixture_point_sum_extra", ctypes.c_int32, [Pt, ctypes.c_int32]);
      assert.throws(
        () => sumPt2({ x: 1.5, y: 2 }, 0),
        (e) => e instanceof ctypes.ArgumentError && /argument 1: TypeError:/.test(e.message),
      );

      // 2) Left-to-right validation order in SimpleCall<Entry=true> when needs_typed_extras is set
      const variadic = fixture.func("fixture_first_char_variadic", ctypes.c_int32, [ctypes.c_char_p]);
      assert.strictEqual(variadic("a", new ctypes.c_double(2.0)), 97);
      const detached = new ctypes.c_double(3.0);
      detached._buffer.buffer.transfer();
      assert.throws(
        () => variadic(123, detached),
        (e) => e instanceof ctypes.ArgumentError && /argument 1:/.test(e.message),
      );

      // 3) specializeCall case 2 (_callExtra) enforces CTYPES_MAX_ARGCOUNT (1024)
      const varPtr = fixture.func("fixture_variadic_sum", ctypes.c_int32, [ctypes.c_void_p, ctypes.c_int32]);
      const args1025 = [null, 1];
      for (let i = 0; i < 1023; i++) args1025.push(i);
      assert.throws(
        () => varPtr(...args1025),
        (e) => e instanceof ctypes.ArgumentError && /too many arguments \(1025\), maximum is 1024/.test(e.message),
      );

      // 4) big-endian scalar extra arguments keep big-endian value after little-endian variant was cached
      assert.strictEqual(variadic("b", new ctypes.c_int32(42)), 98);
      const beBuf = Buffer.from([0, 0, 0, 1]);
      const beInt = ctypes.c_int32.__ctype_be__.from_buffer(beBuf);
      assert.strictEqual(beInt.value, 1);
      assert.strictEqual(varPtr(null, 1, beInt), 1);
    });

    it("unboxes <=2 distinct SimpleCData extras, excludes custom scalar subclasses from entry slot cache, and rebinds on resize", function () {
      const u64Values = Array.from({ length: 10 }, (_, i) => BigInt(i + 1) * 0x100000001n);
      const expectedXor = (vals) => vals.reduce((acc, v, idx) => BigInt.asUintN(64, acc ^ (v << BigInt(idx))), 0n);

      const u64Prefix8 = fixture.func("fixture_abi_u64_stack", ctypes.c_uint64, Array(8).fill(ctypes.c_uint64));
      const pairA = new ctypes.c_uint64(u64Values[8]);
      const pairB = new ctypes.c_uint64(u64Values[9]);
      const head8 = u64Values.slice(0, 8);
      for (let iter = 0; iter < 4; iter++) {
        assert.strictEqual(u64Prefix8(...head8, pairA, pairB), expectedXor(u64Values));
      }
      pairB.value = 0x123456789abcdef0n;
      assert.strictEqual(u64Prefix8(...head8, pairA, pairB), expectedXor([...u64Values.slice(0, 9), 0x123456789abcdef0n]));
      pairB._buffer.buffer.transfer();
      assert.throws(() => u64Prefix8(...head8, pairA, pairB), RangeError);

      // <= 2 boxed SimpleCData extras promoted to int32 (!mru->needs_typed_extras)
      const vsum = fixture.func("fixture_variadic_sum", ctypes.c_int32, [ctypes.c_void_p, ctypes.c_int32]);
      const b16a = new ctypes.c_int16(11);
      const b16b = new ctypes.c_int16(22);
      assert.strictEqual(vsum(null, 2, 11, 22), 33);
      assert.strictEqual(vsum(null, 2, b16a, b16b), 33);
      assert.strictEqual(vsum(null, 2, b16a, b16b), 33);

      // Custom SimpleCData subclass _reader with >2 extras is excluded from convertEntryExtras
      let readerCalls = 0;
      class SubShort extends ctypes.c_int16 {
        static _reader(buf, off) {
          readerCalls++;
          return buf.readInt16LE(off);
        }
      }
      const s3 = new SubShort(30);
      for (let iter = 0; iter < 2; iter++) {
        readerCalls = 0;
        assert.strictEqual(vsum(null, 3, b16a, b16b, s3), 63);
        assert.strictEqual(readerCalls, 1);
      }

      // ctypes.resize() on an already-boxed scalar rebinds cleanly, and sizeof()/resize() reject non-instances
      const echoI32 = fixture.func("fixture_scalar_i32", ctypes.c_int32, [ctypes.c_int32]);
      const resizable = new ctypes.c_int32(19);
      for (let i = 0; i < 3; i++) assert.strictEqual(echoI32(resizable), 19);
      assert.throws(() => ctypes.resize(resizable, 1), RangeError);
      assert.strictEqual(echoI32(resizable), 19);
      ctypes.resize(resizable, 8);
      resizable.value = 73;
      assert.strictEqual(echoI32(resizable), 73);

      // from_buffer_copy and byref().buffer.transfer() transition unexposed fixed_data box cleanly; CDLL exposes no internal keys
      assert.deepStrictEqual(Object.keys(fixture), []);
      const srcCopy = Buffer.alloc(4);
      srcCopy.writeInt32LE(51, 0);
      const copiedBox = ctypes.c_int32.from_buffer_copy(srcCopy);
      for (let i = 0; i < 3; i++) assert.strictEqual(echoI32(copiedBox), 51);
      copiedBox.value = 88;
      assert.strictEqual(echoI32(copiedBox), 88);
      ctypes.byref(copiedBox).buffer.transfer();
      assert.throws(() => echoI32(copiedBox), RangeError);

      // Shadowing own constructor._reader and HRESULT tampering cannot leak unexposed fixed_data
      const shadowed = new ctypes.c_int32(42);
      for (let i = 0; i < 3; i++) assert.strictEqual(echoI32(shadowed), 42);
      let stolenBuf;
      shadowed.constructor = {
        _reader(buf) {
          stolenBuf = buf;
          return 0;
        },
      };
      void shadowed.value;
      delete shadowed.constructor;
      if (stolenBuf !== undefined) {
        stolenBuf.buffer.transfer();
        assert.throws(() => echoI32(shadowed), RangeError);
      }

      assert.throws(() => {
        ctypes.HRESULT._reader = () => 0;
      }, TypeError);
      const hr = new ctypes.HRESULT(7);
      for (let i = 0; i < 3; i++) assert.strictEqual(echoI32(hr), 7);

      assert.throws(() => ctypes.sizeof(ctypes.SimpleCData), TypeError);
      assert.throws(() => ctypes.sizeof(ctypes.c_int32.prototype), TypeError);
      assert.throws(() => ctypes.sizeof(Object.create(ctypes.c_int32.prototype)), TypeError);
      assert.throws(() => ctypes.resize(Object.create(ctypes.c_int32.prototype), 8), /must be _ctypes\._CData/);
      Object.defineProperty(resizable, "constructor", { value: {}, configurable: true });
      assert.strictEqual(ctypes.sizeof(resizable), 8);
      delete resizable.constructor;
    });

    it("passes callbacks via [callbackPointer] on c_void_p arities 1-4, evaluates Proxy once, and defers AOT slot recycling while retained", async function () {
      const Aligned16Union = ctypes.union({ a: ctypes.c_double, b: ctypes.c_double }, { align: 16 });
      const addr1 = fixture.func("fixture_address", ctypes.c_size_t, [ctypes.c_void_p]);
      const echoPtr = fixture.func("fixture_echo_pointer", ctypes.POINTER(ctypes.c_int32), [ctypes.c_void_p]);
      const invokeScalar = fixture.func("fixture_scalar_callback", ctypes.c_int32, [ctypes.c_void_p, ctypes.c_int32]);
      const loop3 = fixture.func("fixture_callback_result_i32", ctypes.c_int32, [ctypes.c_void_p, ctypes.c_int32, ctypes.c_uint32]);
      const call4 = fixture.func("fixture_aligned16_union_double_callback", ctypes.c_int64, [ctypes.c_void_p, ctypes.c_double, ctypes.c_int64, ctypes.c_double]);
      const varSum = fixture.func("fixture_variadic_sum", ctypes.c_int32, [ctypes.c_void_p, ctypes.c_int32]);

      let voidCalls = 0;
      const cb = ctypes.callback((v) => v + 5, ctypes.c_int32, [ctypes.c_int32]);
      const cbVoid = ctypes.callback(() => {
        voidCalls++;
      }, ctypes.c_void, []);
      const cb4 = ctypes.callback((u, gpAfter, fpAfter) => BigInt(Math.trunc(u.a * 10)) + gpAfter * 100n + BigInt(Math.trunc(fpAfter * 1000)), ctypes.c_int64, [Aligned16Union, ctypes.c_int64, ctypes.c_double]);
      const alias = ctypes.CFUNCTYPE(ctypes.c_int32, ctypes.c_int32)((v) => v + 9);
      try {
        assert.strictEqual(addr1(cb), cb.pointer);
        assert.strictEqual(echoPtr(cb).address, cb.pointer);
        assert.strictEqual(echoPtr(alias).address, alias._as_parameter_);
        assert.strictEqual(invokeScalar(cb, 10), 15);
        assert.strictEqual(invokeScalar(alias, 10), 19);
        assert.strictEqual(loop3(cb, 10, 2), 15);
        assert.strictEqual(loop3(alias, 10, 2), 19);
        assert.strictEqual(call4(cb4, 2.5, 7n, 0.239), 964n);
        assert.strictEqual(varSum(cbVoid, 3, 1, 2, 4), 7);
        assert.strictEqual(voidCalls, 1);
      } finally {
        cb.release();
        cbVoid.release();
        cb4.release();
        alias.release();
      }
      for (const call of [() => addr1(cb), () => echoPtr(cb), () => invokeScalar(cb, 10), () => loop3(cb, 10, 1), () => call4(cb4, 2.5, 7n, 0.239), () => varSum(cbVoid, 2, 1, 2)]) {
        assert.throws(call, (err) => err instanceof ctypes.ArgumentError && /argument 1:.*Callback has been released/.test(err.message));
      }

      let proxyHits = 0;
      const onceThrowingProxy = new Proxy(
        { _as_parameter_: 0x1234n },
        {
          get(target, prop, receiver) {
            if (++proxyHits === 1) throw new TypeError("fail once");
            return Reflect.get(target, prop, receiver);
          },
        },
      );
      assert.throws(() => addr1(onceThrowingProxy), { name: "ArgumentError", message: /argument 1:.*fail once/ });
      assert.strictEqual(proxyHits, 1);

      // Releasing a callback during subsequent argument conversion or view/pointer probing defers AOT slot recycling
      const BigRet = ctypes.struct({ a: ctypes.c_uint64, b: ctypes.c_uint64, c: ctypes.c_uint64, d: ctypes.c_uint64 });
      const cb1 = ctypes.callback((v) => v + 1, ctypes.c_int32, [ctypes.c_int32]);
      const cb1Addr = cb1.pointer;
      let cb2;
      try {
        const res = invokeScalar(cb1, {
          get _as_parameter_() {
            cb1.release();
            cb2 = ctypes.callback(() => ({ a: 1n, b: 2n, c: 3n, d: 4n }), BigRet, []);
            return 10;
          },
        });
        assert.strictEqual(res, 0);
        assert.notStrictEqual(cb2.pointer, cb1Addr);
      } finally {
        cb2?.release();
      }

      const PtrCb = ctypes.CFUNCTYPE(ctypes.c_void_p, ctypes.POINTER(ctypes.c_int32));
      const invokePtrVoid = fixture.func("fixture_callback_pointer", ctypes.c_void_p, [ctypes.c_void_p, ctypes.c_void_p]);
      const invokePtrTyped = fixture.func("fixture_callback_pointer", ctypes.c_void_p, [PtrCb, ctypes.POINTER(ctypes.c_int32)]);
      for (const [caller, makeCb, makeReleasingArg] of [
        [
          invokePtrVoid,
          () => ctypes.callback((p) => p, ctypes.c_void_p, [ctypes.c_void_p]),
          (onProbe) => {
            const view = new Uint8Array(4);
            Object.defineProperty(view, "byteLength", {
              get() {
                onProbe();
                return 4;
              },
            });
            return view;
          },
        ],
        [
          invokePtrTyped,
          () => PtrCb((p) => (p === null ? null : p.address)),
          (onProbe) => {
            const cell = new ctypes.c_int32(7);
            return new Proxy(ctypes.pointer(cell), {
              get(target, prop, receiver) {
                onProbe();
                return Reflect.get(target, prop, receiver);
              },
            });
          },
        ],
      ]) {
        const victim = makeCb();
        const victimAddr = victim._as_parameter_;
        let replacement;
        let probed = false;
        try {
          const out = caller(
            victim,
            makeReleasingArg(() => {
              if (!probed) {
                probed = true;
                victim.release();
                replacement = ctypes.callback(() => ({ a: 1n, b: 2n, c: 3n, d: 4n }), BigRet, []);
              }
            }),
          );
          assert.strictEqual(probed, true);
          assert.strictEqual(out, null);
          assert.notStrictEqual(replacement.pointer, victimAddr);
        } finally {
          replacement?.release();
        }
      }

      const cbAsync1 = ctypes.callback((v) => v + 5, ctypes.c_int32, [ctypes.c_int32]);
      const cbAsync1Addr = cbAsync1.pointer;
      const asyncCall = addr1.callAsync(cbAsync1);
      cbAsync1.release();
      const cbAsync2 = ctypes.callback(() => 1, ctypes.c_int32, []);
      try {
        assert.notStrictEqual(cbAsync2.pointer, cbAsync1Addr);
      } finally {
        cbAsync2.release();
      }
      assert.strictEqual(await asyncCall, cbAsync1Addr);

      // Unrelated pending callAsync does not block immediate AOT slot reuse
      const pendingOther = fixture.func("fixture_string_length", ctypes.c_size_t, [ctypes.c_char_p]).callAsync("pending-owner");
      const slotCb1 = ctypes.callback(() => 1, ctypes.c_int32, []);
      const slotAddr1 = slotCb1.pointer;
      slotCb1.release();
      const slotCb2 = ctypes.callback(() => 2, ctypes.c_int32, []);
      try {
        assert.strictEqual(slotCb2.pointer, slotAddr1);
      } finally {
        slotCb2.release();
      }
      await pendingOther;
    });

    it("closes ScopelessCallbacks before errcheck and safely tears down Workers with unreleased callbacks", async function () {
      let tsHits = 0;
      const tsCb = ctypes.threadSafeCallback(
        (v) => {
          tsHits += v;
          return v;
        },
        ctypes.c_int32,
        [ctypes.c_int32],
      );
      const fireTs = fixture.func("fixture_scalar_callback", ctypes.c_int32, [ctypes.c_void_p, ctypes.c_int32]);
      const invokeLoop = fixture.func("fixture_callback_loop", ctypes.c_int64, [ctypes.c_void_p, ctypes.c_int32]);
      const invokeLoopInner = ctypes.CFUNCTYPE(ctypes.c_int64, ctypes.c_void_p, ctypes.c_int32)(["fixture_callback_loop", fixture]);
      const loopCb = ctypes.callback((i) => i + 1, ctypes.c_int32, [ctypes.c_int32]);
      const innerErrCb = ctypes.callback((i) => i + 2, ctypes.c_int32, [ctypes.c_int32]);
      try {
        await fireTs.callAsync(tsCb.pointer, 3);
        await fireTs.callAsync(tsCb.pointer, 5);
        invokeLoop.errcheck = (res) => {
          assert.strictEqual(invokeLoopInner(innerErrCb, 2), 5n);
          tsCb.drain();
          tsCb.drain();
          return res;
        };
        assert.strictEqual(invokeLoop(loopCb, 2), 3n);
        assert.ok(tsHits >= 8);
      } finally {
        invokeLoop.errcheck = null;
        loopCb.release();
        innerErrCb.release();
        tsCb.release();
      }

      const libUrl = new URL("../../lib/index.js", import.meta.url).href;
      await new Promise((resolve, reject) => {
        const worker = new Worker(
          `import(${JSON.stringify(libUrl)}).then((c) => {
            globalThis._keep = [
              c.callback(() => 1, c.c_int32, []),
              c.threadSafeCallback(() => {}, c.c_void, []).unref(),
            ];
          });`,
          { eval: true },
        );
        worker.on("error", reject);
        worker.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`worker exited with ${code}`))));
      });
    });

    it("marshals c_wchar_p fast entries, rejects non-string primitives on reentrant c_wchar_p/c_char_p calls, and handles >256 KiB by-value aggregates", function () {
      const wlen = fixture.func("fixture_wstring_length", ctypes.c_size_t, [ctypes.c_wchar_p]);
      const mixed = fixture.func("fixture_mixed_string_lengths", ctypes.c_size_t, [ctypes.c_char_p, ctypes.c_wchar_p, ctypes.c_char_p]);
      assert.strictEqual(Number(wlen("hello")), 5);
      const emojiLen = ctypes.sizeof(ctypes.c_wchar) === 2 ? 2 : 1;
      assert.strictEqual(Number(wlen("a😀b")), 2 + emojiLen);
      assert.strictEqual(Number(mixed("abc", "defg", "hi")), 9);
      const longWide = "x".repeat(400);
      assert.strictEqual(Number(wlen(longWide)), 400);
      assert.strictEqual(Number(mixed("p", longWide, "q")), 402);
      assert.strictEqual(Number(wlen(new ctypes.c_wchar_p("from-instance"))), 13);
      assert.strictEqual(Number(wlen(ctypes.create_unicode_buffer("unicode-buf"))), 11);
      assert.throws(() => wlen(Buffer.from("nope")), ctypes.ArgumentError);
      assert.throws(() => wlen(12345), ctypes.ArgumentError);

      for (const [strType, bufferAccepted] of [
        [ctypes.c_wchar_p, false],
        [ctypes.c_char_p, true],
      ]) {
        let calls = 0;
        let reenterOnNext = false;
        let reentrantResults = null;
        let fn;
        const values = [7, 7n, true, Buffer.from("x"), null, undefined, "ok"];
        const sample = () =>
          values.map((v) => {
            try {
              return fn(v);
            } catch (e) {
              if (!(e instanceof ctypes.ArgumentError)) throw e;
              return e.name;
            }
          });
        const target = ctypes.CFUNCTYPE(ctypes.c_int32, ctypes.c_void_p)((ptr) => {
          calls++;
          if (reenterOnNext) {
            reenterOnNext = false;
            reentrantResults = sample();
            return 91;
          }
          return ptr === null ? 72 : 71;
        });
        try {
          fn = ctypes.CFUNCTYPE(ctypes.c_int32, strType)(ctypes.cast(target, ctypes.c_void_p).value);
          const expected = ["ArgumentError", "ArgumentError", "ArgumentError", bufferAccepted ? 71 : "ArgumentError", 72, 72, 71];
          const expectedValidCalls = bufferAccepted ? 4 : 3;

          calls = 0;
          assert.deepStrictEqual(sample(), expected);
          assert.strictEqual(calls, expectedValidCalls);

          calls = 0;
          reenterOnNext = true;
          reentrantResults = null;
          assert.strictEqual(fn("outer"), 91);
          assert.deepStrictEqual(reentrantResults, expected);
          assert.strictEqual(calls, 1 + expectedValidCalls);

          calls = 0;
          reenterOnNext = true;
          reentrantResults = null;
          fn.errcheck = (res) => res;
          assert.strictEqual(fn("outer"), 91);
          assert.deepStrictEqual(reentrantResults, expected);
          assert.strictEqual(calls, 1 + expectedValidCalls);

          calls = 0;
          reentrantResults = null;
          fn.errcheck = (res) => {
            fn.errcheck = null;
            reentrantResults = sample();
            return res;
          };
          assert.strictEqual(fn("outer"), 71);
          assert.deepStrictEqual(reentrantResults, expected);
          assert.strictEqual(calls, 1 + expectedValidCalls);
        } finally {
          target.release();
        }
      }

      class LargeBytes300K extends ctypes.Structure {
        static _fields_ = [["data", ctypes.array(ctypes.c_uint8, 300 * 1024)]];
      }
      const largeTarget = ctypes.CFUNCTYPE(ctypes.c_int32, LargeBytes300K)((s) => s.data[0] + s.data[300 * 1024 - 1]);
      try {
        const fn = ctypes.CFUNCTYPE(ctypes.c_int32, LargeBytes300K)(ctypes.cast(largeTarget, ctypes.c_void_p).value);
        const payload = new LargeBytes300K();
        payload.data[0] = 17;
        payload.data[300 * 1024 - 1] = 25;
        assert.strictEqual(fn(payload), 42);
        assert.strictEqual(fn(payload), 42);
      } finally {
        largeTarget.release();
      }
    });

    it("hardens numeric struct-call storage, tail-padded chunks, spoofed views, and __proto__ returns", { skip: !fixtureAvailable && "native fixture not built" }, function () {
      assert.strictEqual(ctypes.FFIFunction.prototype._initNumericCall, undefined);

      // 1. Monkey-patching ArrayBuffer/SharedArrayBuffer byteLength getters must not leak or detach NumericCall storage.
      const abDesc = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, "byteLength");
      const sabDesc = Object.getOwnPropertyDescriptor(SharedArrayBuffer.prototype, "byteLength");
      const seenBuffers = [];
      Object.defineProperty(ArrayBuffer.prototype, "byteLength", {
        configurable: true,
        get() {
          seenBuffers.push(this);
          return abDesc.get.call(this);
        },
      });
      Object.defineProperty(SharedArrayBuffer.prototype, "byteLength", {
        configurable: true,
        get() {
          seenBuffers.push(this);
          return sabDesc.get.call(this);
        },
      });

      const Pair = ctypes.struct({ x: ctypes.c_int32, y: ctypes.c_int32 });
      const rawLib = new ctypes.Library(fixturePath);
      const rawPair = new ctypes.StructType().addField("x", ctypes.CType.INT32).addField("y", ctypes.CType.INT32);
      try {
        const sumCdll = fixture.func("fixture_point_sum", ctypes.c_int32, [Pair]);
        const sumRaw = rawLib.func("fixture_point_sum", ctypes.CType.INT32, [rawPair]);
        const makeCdll = fixture.func("fixture_point_make", Pair, [ctypes.c_int32, ctypes.c_int32]);
        const makeRaw = rawLib.func("fixture_point_make", rawPair, [ctypes.CType.INT32, ctypes.CType.INT32]);
        const tryDetachAll = () => {
          for (const buf of seenBuffers) {
            if (typeof buf?.transfer === "function") {
              try {
                buf.transfer();
              } catch {}
            }
          }
        };
        const out1 = sumCdll({
          get x() {
            tryDetachAll();
            return 10;
          },
          y: 20,
        });
        assert.strictEqual(out1, 30);
        const made1 = makeCdll(13, 24);
        assert.deepStrictEqual({ x: made1.x, y: made1.y }, { x: 13, y: 24 });

        const out2 = sumRaw.call({
          get x() {
            tryDetachAll();
            return 30;
          },
          y: 40,
        });
        assert.strictEqual(out2, 70);
        assert.deepStrictEqual(makeRaw.call(35, 46), { x: 35, y: 46 });

        // 2. Spoofed Uint8Array prototype objects and TypedArrays with shadowed own byteLength must match C++ semantics.
        const fakeProtoView = Object.create(Uint8Array.prototype, {
          byteLength: { value: 8 },
          length: { value: 8 },
          0: { value: 99 },
        });
        assert.strictEqual(sumRaw.call({ _buffer: fakeProtoView, x: 11, y: 22 }), 33);

        const shortView = new Uint8Array(2);
        Object.defineProperty(shortView, "byteLength", { value: 8 });
        assert.throws(() => sumRaw.call(shortView), /Buffer too small/);

        const detachedBacking = new ArrayBuffer(8);
        const detachedView = new Uint8Array(detachedBacking);
        detachedBacking.transfer();
        Object.defineProperty(detachedView, "byteLength", { value: 8 });
        assert.throws(() => sumRaw.call(detachedView), ctypes.ArgumentError);

        const badInst = Pair.create({ x: 1, y: 2 });
        const spoofedInst = Object.create(Object.getPrototypeOf(badInst));
        for (const sym of Object.getOwnPropertySymbols(badInst)) {
          spoofedInst[sym] = badInst[sym];
        }
        spoofedInst._buffer = shortView;
        assert.throws(() => sumCdll(spoofedInst), ctypes.ArgumentError);
      } finally {
        Object.defineProperty(ArrayBuffer.prototype, "byteLength", abDesc);
        Object.defineProperty(SharedArrayBuffer.prototype, "byteLength", sabDesc);
        rawLib.close();
      }

      // 3. 16-byte over-aligned struct with 12-byte tail padding (SysV x64 NO_CLASS second eightbyte) passed as instance.
      const Aligned16Int = ctypes.struct({ x: ctypes.c_int32 }, { align: 16 });
      const alignedInst = Aligned16Int.create({ x: 19 });
      alignedInst._buffer.fill(0x7f, 4, 16);
      const afterIntI = fixture.func("fixture_aligned16_int_after_int", ctypes.c_int64, [ctypes.c_int32, Aligned16Int]);
      assert.strictEqual(afterIntI(41, alignedInst), 41019n);

      const cbAligned = ctypes.callback((s, a, b) => s.x + a * 100 + b * 10000, ctypes.c_int32, [Aligned16Int, ctypes.c_int32, ctypes.c_int32]);
      try {
        const fnAligned = ctypes.CFUNCTYPE(ctypes.c_int32, Aligned16Int, ctypes.c_int32, ctypes.c_int32)(cbAligned.pointer);
        assert.strictEqual(fnAligned(alignedInst, 23, 45), 452319);
      } finally {
        cbAligned.release();
      }

      // 4. Structs with field named "__proto__" preserve Object.prototype and expose own "__proto__" field data.
      const ProtoStruct = ctypes.struct({ ["__proto__"]: ctypes.c_int32, y: ctypes.c_int32 });
      const makeProto = fixture.func("fixture_point_make", ProtoStruct, [ctypes.c_int32, ctypes.c_int32]);
      const sumProto = fixture.func("fixture_point_sum", ctypes.c_int32, [ProtoStruct]);
      const protoRes = makeProto(17, 37);
      assert.strictEqual(Object.getPrototypeOf(protoRes), Object.prototype);
      assert.strictEqual(Object.hasOwn(protoRes, "__proto__"), true);
      assert.strictEqual(protoRes["__proto__"], 17);
      assert.strictEqual(protoRes.y, 37);
      assert.strictEqual(sumProto({ ["__proto__"]: 17, y: 37 }), 54);
    });

    it("compiles fixed multi-arg scalar signatures (3..26 args) with wrapped ints, 64-bit BigInt/Number, errcheck, use_errno, and throwing callback reentrancy", { skip: !fixtureAvailable && "native fixture not built" }, function () {
      const f3 = fixture.func("fixture_inferred_mixed", ctypes.c_double, [ctypes.c_int32, ctypes.c_double, ctypes.c_int32]);
      const f4 = fixture.func("fixture_exact_mixed", ctypes.c_double, [ctypes.c_int32, ctypes.c_double, ctypes.c_float, ctypes.c_int32]);
      const f10 = fixture.func("fixture_abi_i32_stack", ctypes.c_int64, Array(10).fill(ctypes.c_int32));
      const narrowTypes = Array.from({ length: 4 }, () => [ctypes.c_int8, ctypes.c_uint8, ctypes.c_int16, ctypes.c_uint16]).flat();
      const f16 = fixture.func("fixture_abi_narrow_stack", ctypes.c_int64, narrowTypes);
      const stack26Types = [...Array(8).fill(ctypes.c_int32), ...Array(8).fill(ctypes.c_double), ...narrowTypes.slice(0, 8), ctypes.c_float, ctypes.c_double];
      const f26 = fixture.func("fixture_abi_narrow_mixed_stack", ctypes.c_double, stack26Types);

      assert.strictEqual(f3.name, "fixture_inferred_mixed");
      assert.strictEqual(f4.name, "fixture_exact_mixed");
      assert.strictEqual(f3(7, 1.5, 3), 322);
      assert.strictEqual(f4(-7, 1.5, 2.25, 8), 10.75);
      // Fallback on boxed SimpleCData, boolean, BigInt, and errors
      assert.strictEqual(f4(new ctypes.c_int32(-7), new ctypes.c_double(1.5), 2.25, 8), 10.75);
      assert.strictEqual(f4(true, 1.5, 2.25, 8n), 18.75);
      assert.throws(() => f4(1.25, 1.5, 2.25, 8), ctypes.ArgumentError);

      const args10 = Array.from({ length: 10 }, (_, i) => i + 1);
      assert.strictEqual(f10(...args10), 385n);
      assert.strictEqual(f10(new ctypes.c_int32(1), ...args10.slice(1)), 385n);

      // Dynamic errcheck transitions back and forth cleanly
      f10.errcheck = (res) => res + 15n;
      assert.strictEqual(f10(...args10), 400n);
      f10.errcheck = null;
      assert.strictEqual(f10(...args10), 385n);

      // Narrow integer wrapping (255 -> -1 for int8, -1 -> 255 for uint8, 65535 -> -1 for int16, -1 -> 65535 for uint16)
      const wrapped16 = [255, -1, 65535, -1, 127, 128, 32767, 32768, -128, 255, -32768, 65535, 127, 128, 32767, 32768];
      const expectedWrapped16 = [-1, 255, -1, 65535, 127, 128, 32767, 32768, -128, 255, -32768, 65535, 127, 128, 32767, 32768].reduce((s, v, i) => BigInt(s) + BigInt(v) * BigInt(i + 1), 0n);
      assert.strictEqual(f16(...wrapped16), expectedWrapped16);

      const vals26 = [...Array.from({ length: 8 }, (_, i) => i - 4), ...Array.from({ length: 8 }, (_, i) => i + 0.25), ...[-128, 255, -32768, 65535, 127, 128, 32767, 32768], -1.5, 2.25];
      assert.strictEqual(
        f26(...vals26),
        vals26.reduce((s, v, i) => s + v * (i + 1), 0),
      );

      // 64-bit integer & unsigned 32-bit mixed signature + reentrant & throwing C->JS callback via CFUNCTYPE
      let outerFn;
      let shouldReenter = false;
      let shouldThrow = false;
      const targetCb = ctypes.callback(
        (a, b, c, d) => {
          if (shouldThrow) {
            shouldThrow = false;
            throw new RangeError("boom inside multi-arg callback");
          }
          let inner = 0n;
          if (shouldReenter) {
            shouldReenter = false;
            inner = outerFn(10, -1, 100n, -5);
          }
          return BigInt(a) + BigInt(b) + c + d + inner;
        },
        ctypes.c_int64,
        [ctypes.c_int32, ctypes.c_uint32, ctypes.c_int64, ctypes.c_ssize_t],
      );
      try {
        outerFn = ctypes.CFUNCTYPE(ctypes.c_int64, ctypes.c_int32, ctypes.c_uint32, ctypes.c_int64, ctypes.c_ssize_t)(targetCb.pointer);
        // Fast path with small Number and BigInt on 64-bit slots, and negative wrapped value on uint32 (-1 -> 0xFFFFFFFF)
        assert.strictEqual(outerFn(5, -1, 1000n, -20), 5n + 0xffffffffn + 1000n - 20n);
        assert.strictEqual(outerFn(5, 0xffffffff, 20, -5n), 5n + 0xffffffffn + 20n - 5n);

        // Reentrant call while outer call is active on the C stack
        shouldReenter = true;
        const innerExpected = 10n + 0xffffffffn + 100n - 5n;
        assert.strictEqual(outerFn(1, 2, 3n, 4), 10n + innerExpected);

        // Throwing inside C->JS callback emits CallbackError warning ( returns 0n ) and clears kInUse cleanly
        const warnings = [];
        const onWarn = (w) => warnings.push(w);
        process.on("warning", onWarn);
        try {
          shouldThrow = true;
          assert.strictEqual(outerFn(1, 2, 3n, 4), 0n);
          assert.strictEqual(outerFn(7, 8, 9n, 10), 34n);
        } finally {
          process.off("warning", onWarn);
        }
      } finally {
        targetCb.release();
      }

      // use_errno library with >= 3 scalar arguments
      const errLib = new ctypes.CDLL(fixturePath, { use_errno: true });
      try {
        const f4Err = errLib.func("fixture_exact_mixed", ctypes.c_double, [ctypes.c_int32, ctypes.c_double, ctypes.c_float, ctypes.c_int32]);
        assert.strictEqual(f4Err(-7, 1.5, 2.25, 8), 10.75);
      } finally {
        errLib.close();
      }

      // c_long / c_ulong returns BigInt across all platforms (including LLP64 Windows)
      const longCb = ctypes.callback((a, b, c) => BigInt(a + b + c), ctypes.c_long, [ctypes.c_long, ctypes.c_long, ctypes.c_long]);
      const ulongCb = ctypes.callback((a, b, c) => BigInt(a + b + c), ctypes.c_ulong, [ctypes.c_ulong, ctypes.c_ulong, ctypes.c_ulong]);
      try {
        const fnLong = ctypes.CFUNCTYPE(ctypes.c_long, ctypes.c_long, ctypes.c_long, ctypes.c_long)(longCb.pointer);
        const fnULong = ctypes.CFUNCTYPE(ctypes.c_ulong, ctypes.c_ulong, ctypes.c_ulong, ctypes.c_ulong)(ulongCb.pointer);
        assert.strictEqual(fnLong(-10, 20, 30), 40n);
        assert.strictEqual(fnULong(10, 20, 30), 60n);
      } finally {
        longCb.release();
        ulongCb.release();
      }

      // Mixed [Struct, c_uint64, Struct]: detaching view passed to c_uint64 in later getter or during C->JS callback
      const Pair = ctypes.struct({ x: ctypes.c_int32, y: ctypes.c_int32 });
      let detachInCb = null;
      let calledWithDetachedGetter = false;
      const mixMemCb = ctypes.callback(
        (p0, addr, p2) => {
          calledWithDetachedGetter = true;
          if (detachInCb !== null) {
            const targetAb = detachInCb;
            detachInCb = null;
            targetAb.transfer();
          }
          return BigInt(p0.x + p0.y + p2.x + p2.y) + (addr !== 0n ? 1n : 0n);
        },
        ctypes.c_uint64,
        [Pair, ctypes.c_uint64, Pair],
      );
      try {
        const fnMixMem = ctypes.CFUNCTYPE(ctypes.c_uint64, Pair, ctypes.c_uint64, Pair)(mixMemCb.pointer);
        const ab1 = new ArrayBuffer(16);
        const view1 = new Uint8Array(ab1);
        calledWithDetachedGetter = false;
        assert.throws(
          () =>
            fnMixMem({ x: 1, y: 2 }, view1, {
              get x() {
                ab1.transfer();
                return 3;
              },
              y: 4,
            }),
          (err) => err instanceof ctypes.ArgumentError && /argument 2:.*detached/.test(err.message),
        );
        assert.strictEqual(calledWithDetachedGetter, false);

        const ab2 = new ArrayBuffer(16);
        const view2 = new Uint8Array(ab2);
        detachInCb = ab2;
        assert.throws(
          () => fnMixMem({ x: 1, y: 2 }, view2, { x: 3, y: 4 }),
          (err) => err instanceof Error && !(err instanceof ctypes.ArgumentError) && /argument 2:.*memory was detached/.test(err.message),
        );
      } finally {
        mixMemCb.release();
      }
    });

    it("compiles ExtraPic polymorphic variants for variadic and inferred calls with full promotions, live coherence, and reentrancy safety", { skip: !fixtureAvailable && "native fixture not built" }, function () {
      // 1) 4-way polymorphic PIC (multi-arity + same-arity different extra types) + 5th variant fallback
      const vsum = fixture.func("fixture_variadic_sum", ctypes.c_int32, [ctypes.c_void_p, ctypes.c_int32]);
      const i16Box = new ctypes.c_int16(-15);
      const u8Box = new ctypes.c_uint8(40);
      const boolRaw = ctypes.c_bool.from_buffer(Buffer.from([5]));
      const charBox = new ctypes.c_char("A");
      const wcharBox = new ctypes.c_wchar("B");
      const i8Box = new ctypes.c_int8(-7);
      const u16Box = new ctypes.c_uint16(1000);

      for (let round = 0; round < 4; round++) {
        // Variant 0: arity 4, primitive ints
        assert.strictEqual(vsum(null, 2, 10, 20), 30);
        // Variant 1: arity 4 (same arity as V0!), boxed narrow ints
        assert.strictEqual(vsum(null, 2, i16Box, u8Box), 25);
        // Variant 2: arity 6, primitive booleans + non-0/1 c_bool (CPython passes raw storage byte 5) + c_char
        assert.strictEqual(vsum(undefined, 4, true, false, boolRaw, charBox), 1 + 0 + 5 + 65);
        // Variant 3: arity 5, c_int8 + c_uint16 + c_wchar
        assert.strictEqual(vsum(0n, 3, i8Box, u16Box, wcharBox), -7 + 1000 + 66);
        // 5th distinct variant (> kMaxPicVariants = 4): falls back cleanly to jsCall
        assert.strictEqual(vsum(null, 5, 1, 2, 3, 4, 5), 15);
      }

      // Too-few-arguments TypeError preserved on wrapped arities 0, 1, 2, 3
      assert.throws(() => vsum(null), /takes at least 2 arguments \(1 given\)/);

      // 2) Variadic float->double promotion vs inferred unpromoted float & narrow stack
      if (!(process.platform === "win32" && process.arch === "arm64")) {
        const vdouble = fixture.func("fixture_variadic_double_sum", ctypes.c_double, [ctypes.c_int32]);
        const fBox = new ctypes.c_float(1.25);
        const dBox = new ctypes.c_double(2.75);
        for (let i = 0; i < 4; i++) {
          assert.strictEqual(vdouble(2, fBox, dBox), 4.0);
        }
        // Live mutation via .value and via raw Buffer / byref
        fBox.value = -0.5;
        dBox._buffer.writeDoubleLE(5.5, 0);
        assert.strictEqual(vdouble(2, fBox, dBox), 5.0);

        // Unaligned from_buffer offset (off & 3 !== 0) bypasses PIC cleanly
        const rawUnaligned = Buffer.alloc(16);
        rawUnaligned.writeDoubleLE(7.25, 1);
        const dUnaligned = ctypes.c_double.from_buffer(rawUnaligned, 1);
        assert.strictEqual(vdouble(2, dBox, dUnaligned), 12.75);

        // Poisoned own byteLength getter on _buffer cannot run user JS or spoof PIC
        let getterRan = 0;
        const dPoison = new ctypes.c_double(3.5);
        Object.defineProperty(dPoison._buffer, "byteLength", {
          get() {
            getterRan++;
            throw new Error("poisoned byteLength must not run");
          },
          configurable: true,
        });
        assert.strictEqual(vdouble(2, dBox, dPoison), 9.0);
        assert.strictEqual(getterRan, 0);

        // ctypes.resize() invalidates cached #i32 cleanly
        ctypes.resize(dBox, 16);
        dBox.value = 11.25;
        assert.strictEqual(vdouble(2, fBox, dBox), 10.75);

        // Detaching ArrayBuffer after PIC compiled & cached #i32
        const detAb = new ArrayBuffer(8);
        const dDet = ctypes.c_double.from_buffer(new Uint8Array(detAb));
        dDet.value = 4.5;
        assert.strictEqual(vdouble(1, dDet), 4.5);
        detAb.transfer();
        assert.throws(() => vdouble(1, dDet), RangeError);

        // Shrinking resizable ArrayBuffer after PIC compiled & cached #i32
        const rab = new ArrayBuffer(16, { maxByteLength: 32 });
        const dRab = ctypes.c_double.from_buffer(new Uint8Array(rab), 8);
        dRab.value = 6.25;
        assert.strictEqual(vdouble(1, dRab), 6.25);
        rab.resize(12);
        assert.throws(() => vdouble(1, dRab), RangeError);
      }

      // Inferred (argtypes = []): c_float stays 32-bit float (NOT promoted to double!), narrow ints stay narrow
      const infExactMixed = fixture.func("fixture_exact_mixed", ctypes.c_double, []);
      const fArg = new ctypes.c_float(2.25);
      const dArg = new ctypes.c_double(1.5);
      for (let i = 0; i < 4; i++) {
        assert.strictEqual(infExactMixed(-7, dArg, fArg, 8), 10.75);
      }

      const infNarrow16 = fixture.func("fixture_abi_narrow_stack", ctypes.c_int64, []);
      const narrowSpecs = [
        [ctypes.c_int8, -128],
        [ctypes.c_uint8, 255],
        [ctypes.c_int16, -32768],
        [ctypes.c_uint16, 65535],
        [ctypes.c_int8, 127],
        [ctypes.c_uint8, 128],
        [ctypes.c_int16, 32767],
        [ctypes.c_uint16, 32768],
      ];
      const narrowBoxes = [...narrowSpecs, ...narrowSpecs].map(([T, v]) => new T(v));
      const narrowExpected = BigInt(narrowBoxes.reduce((acc, b, idx) => acc + b.value * (idx + 1), 0));
      for (let i = 0; i < 4; i++) {
        assert.strictEqual(infNarrow16(...narrowBoxes), narrowExpected);
      }

      // 3) 64-bit NaN-shaped bit patterns & all-ones int64 bit-exactness through inferred ExtraPic
      const infEchoU64 = fixture.func("fixture_scalar_u64", ctypes.c_uint64, []);
      const nanBitsU64 = new ctypes.c_uint64(0x7ff8000000001234n);
      const minusOne64 = new ctypes.c_int64(-1n);
      for (let i = 0; i < 4; i++) {
        assert.strictEqual(infEchoU64(nanBitsU64), 0x7ff8000000001234n);
        assert.strictEqual(infEchoU64(minusOne64), 0xffffffffffffffffn);
      }
      const infEchoDouble = fixture.func("fixture_scalar_double", ctypes.c_double, []);
      const nanDouble = new ctypes.c_double(0);
      nanDouble._buffer.writeBigUInt64LE(0x7ff8000000001234n, 0);
      for (let i = 0; i < 4; i++) {
        assert.ok(Number.isNaN(infEchoDouble(nanDouble)));
      }

      // 4) Reentrant C->JS callback calling the SAME variadic function with another signature while ExtraPic kInUse == 1
      let reenteredResult = 0;
      const reentrantCb = ctypes.callback(
        () => {
          reenteredResult = vsum(null, 3, 100, 200, 300);
        },
        ctypes.c_void,
        [],
      );
      try {
        assert.strictEqual(vsum(reentrantCb.pointer, 2, 10, 20), 30);
        assert.strictEqual(reenteredResult, 600);
        // kInUse bit cleared after reentrant call: PIC resumes cleanly
        assert.strictEqual(vsum(null, 2, 10, 20), 30);
      } finally {
        reentrantCb.release();
      }

      // 5) errcheck toggle, use_errno, and lib.close() after ExtraPic compilation
      let errHits = 0;
      vsum.errcheck = (res) => {
        errHits++;
        return res + 1000;
      };
      try {
        assert.strictEqual(vsum(null, 2, 10, 20), 1030);
        assert.strictEqual(errHits, 1);
      } finally {
        vsum.errcheck = null;
      }
      assert.strictEqual(vsum(null, 2, 10, 20), 30);

      const errLib = new ctypes.CDLL(fixturePath, { use_errno: true });
      try {
        const vsumErr = errLib.func("fixture_variadic_sum", ctypes.c_int32, [ctypes.c_void_p, ctypes.c_int32]);
        assert.strictEqual(vsumErr(null, 2, 7, 8), 15);
        assert.strictEqual(vsumErr(null, 2, 7, 8), 15);
        errLib.close();
        assert.throws(() => vsumErr(null, 2, 7, 8), /Library is closed/);
      } finally {
        if (errLib.loaded) errLib.close();
      }
    });

    it("collects library-less CFUNCTYPE and FFIFunction instances after ExtraPic and NumericCall compilation", { skip: !fixtureAvailable && "native fixture not built" }, async function () {
      v8.setFlagsFromString("--expose-gc");
      const gc = vm.runInNewContext("gc");
      const vsumAddr = fixture.symbol("fixture_variadic_sum");
      const mixedAddr = fixture.symbol("fixture_inferred_mixed");
      const pointSumAddr = fixture.symbol("fixture_point_sum");

      const refs = (() => {
        // 1) ExtraPic on library-less CFUNCTYPE(addr) (2 fixed args + extra args)
        const fnPic2 = ctypes.CFUNCTYPE(ctypes.c_int32, ctypes.c_void_p, ctypes.c_int32)(vsumAddr);
        assert.strictEqual(fnPic2(null, 2, 10, 20), 30);

        // 2) NumericCall (struct-call.js) + ExtraPic on library-less CFUNCTYPE(addr) (>= 3 fixed args, plus extra-arg call)
        const fnNum3 = ctypes.CFUNCTYPE(ctypes.c_double, ctypes.c_int32, ctypes.c_double, ctypes.c_int32)(mixedAddr);
        assert.strictEqual(fnNum3(7, 1.5, 3), 322);
        assert.strictEqual(fnNum3(7, 1.5, 3, 99), 322);

        // 3) MakeNumericCall (record-codec.js) on library-less raw FFIFunction(addr)
        const rawPair = new ctypes.StructType().addField("x", ctypes.CType.INT32).addField("y", ctypes.CType.INT32);
        const rawFn = new ctypes.FFIFunction(pointSumAddr, null, ctypes.CType.INT32, [rawPair]);
        assert.strictEqual(rawFn.call({ x: 4, y: 9 }), 13);

        return [new WeakRef(fnPic2), new WeakRef(fnNum3), new WeakRef(rawFn)];
      })();

      for (let i = 0; i < 12; i++) {
        gc();
        await new Promise((resolve) => setImmediate(resolve));
      }
      for (const ref of refs) {
        assert.strictEqual(ref.deref(), undefined);
      }
    });

    it("preserves ABI bit-exactness, reentrancy, and closure safety across Phase 4 aggregate and callback fast paths", { skip: !fixtureAvailable && "native fixture not built" }, function () {
      const maxCb = ctypes.getCallbackPoolStats().capacity;
      // 1) Bytes8, Bytes16, and Bytes40 (indirect) with plain objects and struct instances
      const Point = ctypes.struct({ x: ctypes.c_int32, y: ctypes.c_int32 });
      const MixedAgg = ctypes.struct({ first: ctypes.c_float, second: ctypes.c_int32, third: ctypes.c_double });
      const Double5 = ctypes.struct({ a: ctypes.c_double, b: ctypes.c_double, c: ctypes.c_double, d: ctypes.c_double, e: ctypes.c_double });

      const pointSum = fixture.func("fixture_point_sum", ctypes.c_int32, [Point]);
      const pointMake = fixture.func("fixture_point_make", Point, [ctypes.c_int32, ctypes.c_int32]);
      const echoMixed = fixture.func("fixture_mixed_aggregate_echo", MixedAgg, [MixedAgg]);
      const makeD5 = fixture.func("fixture_hfa_f64_5_make", Double5, [ctypes.c_double]);
      const sumD5 = fixture.func("fixture_hfa_f64_5_sum", ctypes.c_double, [Double5]);

      assert.strictEqual(pointSum({ x: -2147483640, y: 2147483647 }), 7);
      assert.strictEqual(pointSum(Point.create({ x: -123456, y: 654321 })), 530865);
      assert.deepStrictEqual(pointMake(-99, 107), { x: -99, y: 107 });

      const mixedPlain = { first: -1.5, second: -7, third: 2.25 };
      assert.deepStrictEqual(echoMixed(mixedPlain), mixedPlain);
      assert.deepStrictEqual(echoMixed(MixedAgg.create(mixedPlain)), mixedPlain);

      const d5Plain = { a: 0.25, b: 1.25, c: 2.25, d: 3.25, e: 4.25 };
      assert.strictEqual(sumD5(d5Plain), 43.75);
      assert.strictEqual(sumD5(Double5.create(d5Plain)), 43.75);
      assert.deepStrictEqual(makeD5(1.5), { a: 1.5, b: 1.75, c: 2.0, d: 2.25, e: 2.5 });

      // 2) Reentrant scalar-arg plain-struct-return call (try/catch-free path: RawNumericInUseGuard)
      let reenterPointFn;
      let reenteredPoint = null;
      let didReenter = false;
      const pointRetCb = ctypes.callback(
        (a, b) => {
          if (!didReenter) {
            didReenter = true;
            reenteredPoint = reenterPointFn(300, 400);
          }
          return { x: a * 2, y: b * 3 };
        },
        Point,
        [ctypes.c_int32, ctypes.c_int32],
      );
      try {
        reenterPointFn = ctypes.CFUNCTYPE(Point, ctypes.c_int32, ctypes.c_int32)(pointRetCb.pointer);
        assert.deepStrictEqual(reenterPointFn(5, 7), { x: 10, y: 21 });
        assert.deepStrictEqual(reenteredPoint, { x: 600, y: 1200 });
        assert.deepStrictEqual(reenterPointFn(8, 9), { x: 16, y: 27 });
      } finally {
        pointRetCb.release();
      }

      // 3) Fast callback carrier on arity 1/2/3 with reentrant release() and >2048 ScopelessCallbacks budget exhaustion
      const run3 = fixture.func("fixture_callback_result_i32", ctypes.c_int32, [ctypes.c_void_p, ctypes.c_int32, ctypes.c_uint32]);
      const BigRet = ctypes.struct({ a: ctypes.c_uint64, b: ctypes.c_uint64, c: ctypes.c_uint64, d: ctypes.c_uint64 });
      let hits3 = 0;
      let replacementCb = null;
      let exhaustedOnSingleSlot = false;
      const selfReleasingCb = ctypes.callback(
        (v) => {
          hits3++;
          selfReleasingCb.release();
          if (maxCb >= 2) {
            replacementCb = ctypes.callback(() => ({ a: 1n, b: 2n, c: 3n, d: 4n }), BigRet, []);
          } else {
            assert.throws(() => ctypes.callback(() => 1, ctypes.c_int32, []), /Failed to allocate FFI closure/);
            exhaustedOnSingleSlot = true;
          }
          return v + 1;
        },
        ctypes.c_int32,
        [ctypes.c_int32],
      );
      const originalPtr = selfReleasingCb.pointer;
      try {
        // Iteration 1 runs and releases; iterations 2..4 see released flag and return 0 without slot corruption
        assert.strictEqual(run3(selfReleasingCb, 41, 4), 0);
        assert.strictEqual(hits3, 1);
        if (maxCb >= 2) {
          assert.notStrictEqual(replacementCb.pointer, originalPtr);
        } else {
          assert.strictEqual(exhaustedOnSingleSlot, true);
        }
        assert.throws(() => run3(selfReleasingCb, 41, 1), {
          name: "ArgumentError",
          message: /Callback has been released/,
        });
      } finally {
        replacementCb?.release();
      }

      // Exhaust ScopelessCallbacks::kBudget (2048) inside a 2100-iteration C loop and release another callback at iter 2090
      if (maxCb >= 3) {
        const invokeLoop = fixture.func("fixture_callback_loop", ctypes.c_int64, [ctypes.c_void_p, ctypes.c_int32]);
        const bystanderCb = ctypes.callback(() => 77, ctypes.c_int32, []);
        const bystanderAddr = bystanderCb.pointer;
        let afterExhaustReplacement = null;
        const loopCb = ctypes.callback(
          (i) => {
            if (i === 2090) {
              bystanderCb.release();
              afterExhaustReplacement = ctypes.callback(() => 88, ctypes.c_int32, []);
            }
            return 1;
          },
          ctypes.c_int32,
          [ctypes.c_int32],
        );
        try {
          assert.strictEqual(invokeLoop(loopCb, 2100), 2100n);
          assert.notStrictEqual(afterExhaustReplacement.pointer, bystanderAddr);
        } finally {
          loopCb.release();
          afterExhaustReplacement?.release();
        }
      }
    });
  });
});
