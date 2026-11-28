import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { c_bool, c_byte, c_char, c_double, c_float, c_int, c_long, c_longdouble, c_longlong, c_short, c_ubyte, c_uint, c_ulong, c_ulonglong, c_ushort } from "node-ctypes";

// Built on first use, so a missing base fails only the case that needs it.
const subclasses = () =>
  [c_byte, c_short, c_int, c_long, c_longlong, c_ubyte, c_ushort, c_uint, c_ulong, c_ulonglong, c_float, c_double, c_longdouble, c_bool].map((Base) => {
    class X extends Base {}
    return [Base, X];
  });

class CharSub extends c_char {}

describe("ReprTest", function () {
  it("test_numbers", function () {
    for (const [Base, Typ] of subclasses()) {
      const val = Base === c_bool ? true : 42;
      assert.ok(String(new Base(val)).startsWith(Base.name));
      assert.ok(String(new Typ(val)).startsWith("<X object"));
    }
  });

  it("test_char", function () {
    assert.ok(String(new c_char(Buffer.from("x"))).startsWith("c_char("));
    assert.ok(String(new CharSub(Buffer.from("x"))).startsWith("<CharSub object"));
  });
});
