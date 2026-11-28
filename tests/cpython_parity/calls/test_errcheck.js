import assert from "node:assert/strict";
import { constants } from "node:os";
import { afterEach, beforeEach, describe, it } from "node:test";
import * as c from "node-ctypes";
import { FIXTURE, LIBC } from "../_support.js";

describe("TestErrcheck", function () {
  let libc;
  beforeEach(() => {
    libc = new c.CDLL(LIBC);
  });

  it("test_basic_errcheck", function () {
    const strlen = libc.strlen;
    strlen.argtypes = [c.c_char_p];
    strlen.restype = c.c_size_t;
    const received = [];
    strlen.errcheck = (result, function_, arguments_) => {
      received.push([result, function_ === strlen, arguments_]);
      return result;
    };
    assert.equal(strlen("hello"), 5n);
    assert.deepEqual(received, [[5n, true, ["hello"]]]);
    assert.ok(Array.isArray(received[0][2]));
  });

  it("test_modify_return_value", function () {
    const strlen = libc.strlen;
    strlen.argtypes = [c.c_char_p];
    strlen.restype = c.c_size_t;
    strlen.errcheck = (result) => result * 2n;
    assert.equal(strlen("hello"), 10n);
  });

  it("test_errcheck_throws", function () {
    const strlen = libc.strlen;
    strlen.argtypes = [c.c_char_p];
    strlen.restype = c.c_size_t;
    strlen.errcheck = (result) => {
      if (result > 10n) throw new Error("String too long!");
      return result;
    };
    assert.equal(strlen("hello"), 5n);
    assert.throws(() => strlen("this is a very long string"), /String too long!/);
  });

  it("test_clear_errcheck", function () {
    const strlen = libc.strlen;
    strlen.argtypes = [c.c_char_p];
    strlen.restype = c.c_size_t;
    strlen.errcheck = (result) => result * 2n;
    assert.equal(strlen("hi"), 4n);
    strlen.errcheck = null;
    assert.equal(strlen("hi"), 2n);
  });

  it("test_returning_the_arguments_keeps_the_result", function () {
    const lib = new c.CDLL(FIXTURE);
    const f = lib.fixture_scalar_i32;
    f.argtypes = [c.c_int32];
    f.restype = c.c_int32;
    f.errcheck = (result, function_, arguments_) => arguments_;
    assert.equal(f(5), 5);
    f.errcheck = (result, function_, arguments_) => [...arguments_];
    assert.deepEqual(f(5), [5]);
    const g = c.CFUNCTYPE(c.c_int32, c.c_int32)(["fixture_scalar_i32", lib]);
    g.errcheck = (result, function_, arguments_) => arguments_;
    assert.equal(g(7), 7);
  });

  it("test_errno_pattern", { skip: process.platform === "win32" && "Unix-specific test" }, function () {
    const library = new c.CDLL(LIBC, { use_errno: true });
    const open_file = library.open;
    open_file.argtypes = [c.c_char_p, c.c_int];
    open_file.restype = c.c_int;
    open_file.errcheck = (result) => {
      if (result === -1) {
        const error = new Error("open failed with errno");
        error.errno = c.get_errno();
        throw error;
      }
      return result;
    };
    assert.throws(
      () => open_file("/path/that/does/not/exist/test.txt", 0),
      (error) => error instanceof Error && error.errno === constants.errno.ENOENT,
    );
  });

  it("test_winerror_pattern", { skip: process.platform !== "win32" && "Windows-specific test" }, function () {
    const kernel32 = new c.WinDLL("kernel32.dll", { use_last_error: true });
    const delete_file = kernel32.DeleteFileW;
    delete_file.argtypes = [c.c_wchar_p];
    delete_file.restype = c.c_bool;
    c.set_last_error(0);
    delete_file.errcheck = (result) => {
      if (!result) {
        const error = c.get_last_error();
        if (error) throw c.WinError(error);
      }
      return result;
    };
    assert.throws(
      () => delete_file("Z:\\file_that_does_not_exist_xyz123.txt"),
      (error) => error instanceof Error && typeof error.winerror === "number" && error.winerror !== 0,
    );
  });

  it("test_pointer_validation", function () {
    const malloc = libc.malloc;
    malloc.argtypes = [c.c_size_t];
    malloc.restype = c.c_void_p;
    malloc.errcheck = (result) => {
      if (!result) throw new Error("malloc returned NULL");
      return result;
    };
    const address = malloc(100);
    assert.ok(address);
    const free = libc.free;
    free.argtypes = [c.c_void_p];
    free.restype = null;
    free(address);
  });

  it("test_errcheck_parameters", function () {
    const absolute = libc.abs;
    absolute.argtypes = [c.c_int];
    absolute.restype = c.c_int;
    const captured = [];
    absolute.errcheck = (result, function_, arguments_) => {
      captured.push([result, function_ === absolute, arguments_]);
      return result;
    };
    assert.equal(absolute(-42), 42);
    assert.deepEqual(captured, [[42, true, [-42]]]);
    assert.ok(Array.isArray(captured[0][2]));
  });

  it("test_multiple_arguments", function () {
    const memcpy = libc.memcpy;
    memcpy.argtypes = [c.c_void_p, c.c_void_p, c.c_size_t];
    memcpy.restype = c.c_void_p;
    const src = c.create_string_buffer(10);
    const dst = c.create_string_buffer(10);
    const captured = [];
    memcpy.errcheck = (result, function_, arguments_) => {
      captured.push(arguments_);
      return result;
    };
    assert.equal(memcpy(dst, src, 10), c.addressof(dst));
    assert.equal(captured.length, 1);
    assert.equal(captured[0].length, 3);
    assert.equal(captured[0][0], dst);
    assert.equal(captured[0][1], src);
    assert.equal(captured[0][2], 10);
  });

  it("test_errcheck_chaining", function () {
    const strlen = libc.strlen;
    strlen.argtypes = [c.c_char_p];
    strlen.restype = c.c_size_t;
    strlen.errcheck = (result) => result + 1n;
    assert.equal(strlen("hi"), 3n);
    strlen.errcheck = (result) => result * 3n;
    assert.equal(strlen("hi"), 6n);
    strlen.errcheck = null;
    assert.equal(strlen("hi"), 2n);
  });

  it("test_errcheck_kept_on_type_change", function () {
    const absolute = libc.abs;
    absolute.argtypes = [c.c_int];
    absolute.restype = c.c_int;
    const twice = (result) => result * 2;
    absolute.errcheck = twice;
    assert.equal(absolute(-3), 6);
    absolute.argtypes = [c.c_int32];
    absolute.restype = c.c_int32;
    assert.equal(absolute.errcheck, twice);
    assert.equal(absolute(-4), 8);
    absolute.errcheck = null;
    assert.equal(absolute(-4), 4);
  });

  it("test_python_ctypes_compatibility", function () {
    const absolute = libc.abs;
    absolute.argtypes = [c.c_int];
    absolute.restype = c.c_int;
    absolute.errcheck = (result) => {
      if (result === 0) {
        const error = new Error("Test error");
        error.errno = 42;
        throw error;
      }
      return result;
    };
    assert.equal(absolute(-5), 5);
    assert.throws(
      () => absolute(0),
      (error) => error.errno === 42,
    );
  });

  it("test_independent_binding_errcheck", function () {
    const attribute = libc.abs;
    attribute.argtypes = [c.c_int];
    attribute.restype = c.c_int;
    const independent = c.CFUNCTYPE(c.c_int, c.c_int)(["abs", libc]);
    attribute.errcheck = (result) => -result;
    assert.equal(attribute(-3), -3);
    assert.equal(independent(-3), 3);
    assert.notEqual(independent.errcheck, attribute.errcheck);
  });

  it("test_variadic_errcheck_unix", { skip: process.platform === "win32" && "Unix-specific test" }, function () {
    const sprintf = libc.sprintf;
    sprintf.argtypes = [c.c_void_p, c.c_char_p];
    sprintf.restype = c.c_int32;
    const calls = [];
    sprintf.errcheck = (result, function_, arguments_) => {
      calls.push([result, function_ === sprintf, arguments_.slice(1)]);
      if (result < 0) throw new Error("sprintf failed");
      return result;
    };
    const buffer = c.create_string_buffer(100);
    assert.equal(sprintf(buffer, "Number: %d", 42), 10);
    assert.equal(buffer.value, "Number: 42");
    assert.deepEqual(calls, [[10, true, ["Number: %d", 42]]]);
  });

  it("test_variadic_errcheck_windows", { skip: process.platform !== "win32" && "Windows-specific test" }, function () {
    const snprintf = libc._snprintf;
    snprintf.argtypes = [c.c_void_p, c.c_size_t, c.c_char_p];
    snprintf.restype = c.c_int32;
    const calls = [];
    snprintf.errcheck = (result, function_, arguments_) => {
      calls.push([result, function_ === snprintf, arguments_.slice(1)]);
      if (result < 0) throw new Error("_snprintf failed");
      return result;
    };
    const buffer = c.create_string_buffer(100);
    assert.equal(snprintf(buffer, 100, "Number: %d", 42), 10);
    assert.equal(buffer.value, "Number: 42");
    assert.deepEqual(calls, [[10, true, [100, "Number: %d", 42]]]);
  });
});

describe("TestOleDLL", { skip: process.platform !== "win32" && "Windows only" }, function () {
  it("test_failing_hresult", function () {
    const ole32 = new c.OleDLL("ole32.dll");
    const parse = ole32.CLSIDFromString;
    parse.argtypes = [c.c_wchar_p, c.c_void_p];
    parse.restype = c.HRESULT;
    assert.throws(
      () => parse("NOT A GUID", c.create_string_buffer(16)),
      (error) => error instanceof Error && typeof error.winerror === "number",
    );
  });

  it("test_successful_hresult", function () {
    const ole32 = new c.OleDLL("ole32.dll");
    const parse = ole32.CLSIDFromString;
    parse.argtypes = [c.c_wchar_p, c.c_void_p];
    parse.restype = c.HRESULT;
    assert.equal(parse("{00000000-0000-0000-0000-000000000000}", c.create_string_buffer(16)), 0);
  });

  it("test_non_hresult_restype", function () {
    const ole32 = new c.OleDLL("ole32.dll");
    const current = ole32.CoGetCurrentProcess;
    current.argtypes = [];
    current.restype = c.c_int32;
    assert.ok(current() > 0);
  });

  it("test_any_integer_restype_is_checked_as_hresult", function () {
    const f = new c.OleDLL(FIXTURE).fixture_scalar_i32;
    f.argtypes = [c.c_int32];
    f.restype = c.c_int32;
    assert.throws(
      () => f(-1),
      (error) => error.winerror === -1,
    );
    assert.equal(f(5), 5);
    f.restype = null;
    assert.equal(f(-1), undefined);
  });

  it("test_callable_restype_is_not_checked", function () {
    const f = new c.OleDLL(FIXTURE).fixture_scalar_i32;
    f.argtypes = [c.c_int32];
    f.restype = (value) => ["called", value];
    assert.deepEqual(f(5), ["called", 5]);
    assert.deepEqual(f(-1), ["called", -1]);
    f.restype = c.c_double;
    assert.throws(() => f(5), { name: "TypeError", message: "'float' object cannot be interpreted as an integer" });
  });

  it("test_result_is_converted_to_a_c_long", function () {
    class Record extends c.Structure {
      static _fields_ = [["x", c.c_int32]];
    }
    class Derived extends c.c_int32 {}
    const f = new c.OleDLL(FIXTURE).fixture_scalar_i32;
    f.argtypes = [c.c_int32];
    f.restype = c.c_bool;
    assert.equal(f(7), 1);
    assert.equal(typeof f(7), "number");
    for (const [restype, name] of [
      [c.c_char, "bytes"],
      [c.c_wchar, "str"],
      [Record, "Record"],
      [Derived, "Derived"],
      [c.ARRAY(c.c_int32, 1), "c_\\w+_Array_1"],
    ]) {
      f.restype = restype;
      assert.throws(() => f(7), { name: "TypeError", message: new RegExp(`^'${name}' object cannot be interpreted as an integer$`) });
    }
    // A NULL pointer or function pointer result is still an instance of the restype.
    for (const [restype, name] of [
      [c.POINTER(c.c_int32), "LP_c_\\w+"],
      [c.CFUNCTYPE(c.c_int32), "CFunctionType"],
    ]) {
      f.restype = restype;
      assert.throws(() => f(0), { name: "TypeError", message: new RegExp(`^'${name}' object cannot be interpreted as an integer$`) });
    }
  });

  it("test_restype_check_retval_replaces_the_hresult_check", function () {
    class Checked extends c.c_int32 {
      static _check_retval_(value) {
        return ["checked", value.value];
      }
    }
    class CheckedHResult extends c.HRESULT {
      static _check_retval_(value) {
        return ["hresult", value.value];
      }
    }
    class DerivedHResult extends c.HRESULT {}
    const f = new c.OleDLL(FIXTURE).fixture_scalar_i32;
    f.argtypes = [c.c_int32];
    f.restype = Checked;
    assert.deepEqual(f(-5), ["checked", -5]);
    f.restype = CheckedHResult;
    assert.deepEqual(f(-5), ["hresult", -5]);
    f.restype = DerivedHResult;
    assert.throws(() => f(5), { name: "TypeError", message: "'DerivedHResult' object cannot be interpreted as an integer" });
  });
});

describe("TestUseLastError", { skip: process.platform !== "win32" && "Windows only" }, function () {
  afterEach(function () {
    c.set_last_error(0);
  });

  it("test_failure_snapshot", function () {
    const kernel32 = new c.WinDLL("kernel32.dll", { use_last_error: true });
    const load = kernel32.LoadLibraryW;
    load.argtypes = [c.c_wchar_p];
    load.restype = c.c_void_p;
    c.set_last_error(0);
    assert.equal(load("C:/NoSuchFile_ABCXYZ_test.dll"), null);
    assert.ok([126, 3].includes(c.get_last_error()));
  });

  it("test_first_call_preserves_get_last_error", function () {
    const close = new c.WinDLL("kernel32.dll").CloseHandle;
    close.argtypes = [c.c_void_p];
    close.restype = c.c_int;
    assert.equal(close(0x1234), 0);
    assert.equal(c.GetLastError(), 6);
  });

  it("test_prototype_bound_by_name_uses_only_prototype_flags", function () {
    const kernel32 = new c.WinDLL("kernel32", { use_last_error: true });
    const direct = kernel32.SetLastError;
    direct.argtypes = [c.c_uint32];
    direct.restype = null;
    const P = c.WINFUNCTYPE(null, c.c_uint32);
    c.set_last_error(111);
    P(["SetLastError", kernel32])(222);
    assert.equal(c.get_last_error(), 111);
    P(["SetLastError", kernel32], [[1, "code"]])(333);
    assert.equal(c.get_last_error(), 111);
    direct(444);
    assert.equal(c.get_last_error(), 444);
    c.WINFUNCTYPE(null, c.c_uint32, { use_last_error: true })(["SetLastError", kernel32])(555);
    assert.equal(c.get_last_error(), 555);
  });

  it("test_callback_swaps_private_last_error", function () {
    const P = c.WINFUNCTYPE(c.c_int, c.c_int, { use_last_error: true });
    const seen = [];
    const cb = P((x) => {
      seen.push(c.get_last_error());
      c.set_last_error(1234);
      return x + 1;
    });
    const caller = P(c.cast(cb, c.c_void_p).value);
    c.set_last_error(55);
    assert.equal(caller(1), 2);
    assert.deepEqual(seen, [55]);
    assert.equal(c.get_last_error(), 1234);
  });
});

describe("TestUseErrno", function () {
  afterEach(function () {
    c.set_errno(0);
  });

  // The callback trampoline swaps errno with the private copy (native side).
  it("test_callback_swaps_private_errno", function () {
    const P = c.CFUNCTYPE(c.c_int, c.c_int, { use_errno: true });
    const seen = [];
    const cb = P((x) => {
      seen.push(c.get_errno());
      c.set_errno(42);
      return x + 1;
    });
    const caller = P(c.cast(cb, c.c_void_p).value);
    c.set_errno(7);
    assert.equal(caller(1), 2);
    assert.deepEqual(seen, [7]);
    assert.equal(c.get_errno(), 42);
  });

  it("test_ucrt_errno_is_captured", { skip: process.platform !== "win32" && "ucrtbase.dll is the Windows Universal CRT" }, function () {
    const strtoul = new c.CDLL("ucrtbase.dll", { use_errno: true }).strtoul;
    strtoul.argtypes = [c.c_char_p, c.c_void_p, c.c_int32];
    strtoul.restype = c.c_ulong;
    c.set_errno(0);
    assert.equal(strtoul("99999999999999999999", null, 10), 2n ** 32n - 1n);
    assert.equal(c.get_errno(), 34);
  });
});
