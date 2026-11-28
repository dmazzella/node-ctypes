import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { CDLL, c_byte, c_char, c_double, c_float, c_int, c_long, c_longdouble, c_longlong, c_short, c_ubyte, c_uint, c_ulong, c_ulonglong, c_ushort } from "node-ctypes";
import { FIXTURE } from "../_support.js";

describe("CFunctions", function () {
  let dll;
  let s;
  let u;

  beforeEach(() => {
    dll = new CDLL(FIXTURE);
    s = dll.get_last_tf_arg_s;
    s.restype = c_longlong;
    u = dll.get_last_tf_arg_u;
    u.restype = c_ulonglong;
  });

  it("test_byte", function () {
    dll.tf_b.restype = c_byte;
    dll.tf_b.argtypes = [c_byte];
    assert.equal(dll.tf_b(-126), -42);
    assert.equal(s(), -126n);
  });

  it("test_byte_plus", function () {
    dll.tf_bb.restype = c_byte;
    dll.tf_bb.argtypes = [c_byte, c_byte];
    assert.equal(dll.tf_bb(0, -126), -42);
    assert.equal(s(), -126n);
  });

  it("test_ubyte", function () {
    dll.tf_B.restype = c_ubyte;
    dll.tf_B.argtypes = [c_ubyte];
    assert.equal(dll.tf_B(255), 85);
    assert.equal(u(), 255n);
  });

  it("test_ubyte_plus", function () {
    dll.tf_bB.restype = c_ubyte;
    dll.tf_bB.argtypes = [c_byte, c_ubyte];
    assert.equal(dll.tf_bB(0, 255), 85);
    assert.equal(u(), 255n);
  });

  it("test_short", function () {
    dll.tf_h.restype = c_short;
    dll.tf_h.argtypes = [c_short];
    assert.equal(dll.tf_h(-32766), -10922);
    assert.equal(s(), -32766n);
  });

  it("test_short_plus", function () {
    dll.tf_bh.restype = c_short;
    dll.tf_bh.argtypes = [c_byte, c_short];
    assert.equal(dll.tf_bh(0, -32766), -10922);
    assert.equal(s(), -32766n);
  });

  it("test_ushort", function () {
    dll.tf_H.restype = c_ushort;
    dll.tf_H.argtypes = [c_ushort];
    assert.equal(dll.tf_H(65535), 21845);
    assert.equal(u(), 65535n);
  });

  it("test_ushort_plus", function () {
    dll.tf_bH.restype = c_ushort;
    dll.tf_bH.argtypes = [c_byte, c_ushort];
    assert.equal(dll.tf_bH(0, 65535), 21845);
    assert.equal(u(), 65535n);
  });

  it("test_int", function () {
    dll.tf_i.restype = c_int;
    dll.tf_i.argtypes = [c_int];
    assert.equal(dll.tf_i(-2147483646), -715827882);
    assert.equal(s(), -2147483646n);
  });

  it("test_int_plus", function () {
    dll.tf_bi.restype = c_int;
    dll.tf_bi.argtypes = [c_byte, c_int];
    assert.equal(dll.tf_bi(0, -2147483646), -715827882);
    assert.equal(s(), -2147483646n);
  });

  it("test_uint", function () {
    dll.tf_I.restype = c_uint;
    dll.tf_I.argtypes = [c_uint];
    assert.equal(dll.tf_I(4294967295), 1431655765);
    assert.equal(u(), 4294967295n);
  });

  it("test_uint_plus", function () {
    dll.tf_bI.restype = c_uint;
    dll.tf_bI.argtypes = [c_byte, c_uint];
    assert.equal(dll.tf_bI(0, 4294967295), 1431655765);
    assert.equal(u(), 4294967295n);
  });

  it("test_long", function () {
    dll.tf_l.restype = c_long;
    dll.tf_l.argtypes = [c_long];
    assert.equal(dll.tf_l(-2147483646), -715827882n);
    assert.equal(s(), -2147483646n);
  });

  it("test_long_plus", function () {
    dll.tf_bl.restype = c_long;
    dll.tf_bl.argtypes = [c_byte, c_long];
    assert.equal(dll.tf_bl(0, -2147483646), -715827882n);
    assert.equal(s(), -2147483646n);
  });

  it("test_ulong", function () {
    dll.tf_L.restype = c_ulong;
    dll.tf_L.argtypes = [c_ulong];
    assert.equal(dll.tf_L(4294967295), 1431655765n);
    assert.equal(u(), 4294967295n);
  });

  it("test_ulong_plus", function () {
    dll.tf_bL.restype = c_ulong;
    dll.tf_bL.argtypes = [c_char, c_ulong];
    assert.equal(dll.tf_bL(Buffer.from(" "), 4294967295), 1431655765n);
    assert.equal(u(), 4294967295n);
  });

  it("test_longlong", function () {
    dll.tf_q.restype = c_longlong;
    dll.tf_q.argtypes = [c_longlong];
    assert.equal(dll.tf_q(-9223372036854775806n), -3074457345618258602n);
    assert.equal(s(), -9223372036854775806n);
  });

  it("test_longlong_plus", function () {
    dll.tf_bq.restype = c_longlong;
    dll.tf_bq.argtypes = [c_byte, c_longlong];
    assert.equal(dll.tf_bq(0, -9223372036854775806n), -3074457345618258602n);
    assert.equal(s(), -9223372036854775806n);
  });

  it("test_ulonglong", function () {
    dll.tf_Q.restype = c_ulonglong;
    dll.tf_Q.argtypes = [c_ulonglong];
    assert.equal(dll.tf_Q(18446744073709551615n), 6148914691236517205n);
    assert.equal(u(), 18446744073709551615n);
  });

  it("test_ulonglong_plus", function () {
    dll.tf_bQ.restype = c_ulonglong;
    dll.tf_bQ.argtypes = [c_byte, c_ulonglong];
    assert.equal(dll.tf_bQ(0, 18446744073709551615n), 6148914691236517205n);
    assert.equal(u(), 18446744073709551615n);
  });

  it("test_float", function () {
    dll.tf_f.restype = c_float;
    dll.tf_f.argtypes = [c_float];
    assert.equal(dll.tf_f(-42.0), -14.0);
    assert.equal(s(), -42n);
  });

  it("test_float_plus", function () {
    dll.tf_bf.restype = c_float;
    dll.tf_bf.argtypes = [c_byte, c_float];
    assert.equal(dll.tf_bf(0, -42.0), -14.0);
    assert.equal(s(), -42n);
  });

  it("test_double", function () {
    dll.tf_d.restype = c_double;
    dll.tf_d.argtypes = [c_double];
    assert.equal(dll.tf_d(42.0), 14.0);
    assert.equal(s(), 42n);
  });

  it("test_double_plus", function () {
    dll.tf_bd.restype = c_double;
    dll.tf_bd.argtypes = [c_byte, c_double];
    assert.equal(dll.tf_bd(0, 42.0), 14.0);
    assert.equal(s(), 42n);
  });

  it("test_longdouble", function () {
    dll.tf_D.restype = c_longdouble;
    dll.tf_D.argtypes = [c_longdouble];
    assert.equal(dll.tf_D(42.0), 14.0);
    assert.equal(s(), 42n);
  });

  it("test_longdouble_plus", function () {
    dll.tf_bD.restype = c_longdouble;
    dll.tf_bD.argtypes = [c_byte, c_longdouble];
    assert.equal(dll.tf_bD(0, 42.0), 14.0);
    assert.equal(s(), 42n);
  });

  it("test_callwithresult", function () {
    function processResult(result) {
      return result * 2;
    }
    dll.tf_i.restype = processResult;
    dll.tf_i.argtypes = [c_int];
    assert.equal(dll.tf_i(42), 28);
    assert.equal(s(), 42n);
  });

  it("test_void", function () {
    dll.tv_i.restype = null;
    dll.tv_i.argtypes = [c_int];
    assert.equal(dll.tv_i(42), undefined);
    assert.equal(s(), 42n);
  });
});
