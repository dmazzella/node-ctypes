/**
 * Focused microbenchmarks for the JavaScript layer of node-ctypes:
 * - POINTER(T) instantiation (`fromAddress`, `pointer(x)`), `.address`,
 *   `.contents`, `p[0]` and a POINTER(T) restype
 * - pointer instances passed to POINTER(T) parameters, and `byref()`
 * - `errcheck` synchronous calls, an `HRESULT` restype and a `use_errno` /
 *   `use_last_error` library
 * - `SimpleCData` scalar arguments
 * - ctypes arrays: construction, `from_buffer`, arrays of arrays `[i][j]`
 * - `struct()` / `union()` creation, array-field element reads, `ARRAY(structDef, N)`
 *   element reads, and Structure pointer-field reads
 * - callbacks receiving POINTER(T) arguments
 * - `CFUNCTYPE(...)(address)` prototype instantiation
 *
 * Usage (from the repository root):
 *   npm run bench:js-paths                       # console table
 *   npm run bench:js-paths -- --json             # one JSON object on stdout
 *   npm run bench:js-paths -- --filter pointer   # cases whose name contains a pattern
 *   node tests/benchmarks/benchmark_js_paths.js --lib <path to lib/index.js>
 *
 * Every case runs once per process. To decide whether a change is a regression,
 * compare two builds with ab_js_paths.js (fresh process pairs, both orders).
 */

import { existsSync } from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";

function argValue(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const libArg = argValue("--lib");
const ctypes = libArg ? await import(pathToFileURL(path.resolve(libArg)).href) : await import("node-ctypes");

const { CDLL, CFUNCTYPE, POINTER, ARRAY, Structure, c_int32, c_void_p, HRESULT, struct, union, pointer, byref } = ctypes;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ext = process.platform === "win32" ? "dll" : process.platform === "darwin" ? "dylib" : "so";
const fixtureCandidates = [path.join(root, "build", "fixture", `ctypes_test_fixture.${ext}`), path.join(root, "build", "fixture", "Release", `ctypes_test_fixture.${ext}`)];
const fixturePath = fixtureCandidates.find((p) => existsSync(p));
if (!fixturePath) {
  console.error("Fixture binary not found. Run `npm run build:test-fixture` first.");
  process.exit(1);
}

const lib = new CDLL(fixturePath);
const rawLib = new ctypes.Library(fixturePath);
const nativePair = new ctypes.StructType().addField("first", ctypes.CType.DOUBLE).addField("second", ctypes.CType.DOUBLE);
const nativeRecord = new ctypes.StructType().addField("weight", ctypes.CType.FLOAT).addField("position", nativePair);
const echoRecord = rawLib.func("fixture_numeric_record_echo", nativeRecord, [nativeRecord]);
const blendRecords = rawLib.func("fixture_record_blend", ctypes.CType.DOUBLE, [ctypes.CType.DOUBLE, nativeRecord, ctypes.CType.DOUBLE, nativePair]);
const recordInput = { weight: 2, position: { first: 9, second: 13 } };
const recordBytes = nativeRecord.create(recordInput)._buffer;
const libErr = new CDLL(fixturePath, { use_errno: true, use_last_error: true });

const PInt = POINTER(c_int32);

const fScalarPrim = lib.func("fixture_scalar_i32", c_int32, [c_int32]);
const fScalarCdata = CFUNCTYPE(c_int32, c_int32)(lib.symbol("fixture_scalar_i32"));
const fErrcheck = CFUNCTYPE(c_int32, c_int32)(lib.symbol("fixture_scalar_i32"));
fErrcheck.errcheck = (res) => res;
const fHresult = lib.func("fixture_scalar_i32", HRESULT, [c_int32]);
const fPtrRet = lib.func("fixture_echo_pointer", PInt, [c_void_p]);
const fUseErrno = libErr.func("fixture_scalar_i32", c_int32, [c_int32]);
const fByref = lib.func("fixture_address", c_void_p, [PInt]);
const fPtrArg = lib.func("fixture_address", c_void_p, [PInt]);
const fVoidNullary = lib.func("fixture_notify_context", null, []);
const fStringLength = lib.func("fixture_string_length", ctypes.c_size_t, [ctypes.c_char_p]);
const fIntFrame = lib.func("fixture_abi_i32_stack", ctypes.c_int64, Array(10).fill(c_int32));
const narrowTypes = [ctypes.c_int8, ctypes.c_uint8, ctypes.c_int16, ctypes.c_uint16];
const fMixedFrame = lib.func(
  "fixture_abi_narrow_stack",
  ctypes.c_int64,
  Array.from({ length: 16 }, (_, i) => narrowTypes[i % 4]),
);
const text16 = "x".repeat(16);

// void *fixture_callback_pointer(void *(*callback)(void *), void *value):
// the callback receives a POINTER(c_int32) instance and returns its address.
const PtrCallback = CFUNCTYPE(c_void_p, PInt);
const fCallbackPtr = lib.func("fixture_callback_pointer", c_void_p, [PtrCallback, c_void_p]);
const ptrCallback = PtrCallback((p) => (p === null ? null : p.address));

const protoScalar = CFUNCTYPE(c_int32, c_int32);
const scalarAddr = lib.symbol("fixture_scalar_i32");

const x = new c_int32(42);
const xAddr = ctypes.addressof(x);
const pX = pointer(x);
const pBuf = Buffer.alloc(16);
const IntArr4 = ARRAY(c_int32, 4);
const intBuf = Buffer.alloc(16);
const Matrix4 = ARRAY(IntArr4, 4);
const matrix = Matrix4([1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16]);

const PointDef = struct({ x: c_int32, y: c_int32 });
const makePoint = lib.func("fixture_point_make", PointDef, [c_int32, c_int32]);
const sumPoint = lib.func("fixture_point_sum", c_int32, [PointDef]);
const fourDoubles = struct({ a: ctypes.c_double, b: ctypes.c_double, c: ctypes.c_double, d: ctypes.c_double });
const sumHfa = lib.func("fixture_hfa_f64_4_sum", ctypes.c_double, [fourDoubles]);
const pointInput = { x: 12, y: 30 };
const hfaInput = { a: 1.5, b: 1.75, c: 2, d: 2.25 };
const PointArr = ARRAY(PointDef, 4);
const pts = PointArr({ x: 1, y: 2 }, { x: 3, y: 4 }, { x: 5, y: 6 }, { x: 7, y: 8 });
const ArrStructDef = struct({ tag: c_int32, values: IntArr4 });
const arrStruct = ArrStructDef.create({ tag: 1, values: [1, 2, 3, 4] });
const ArrUnionDef = union({ whole: ctypes.c_int64, values: ARRAY(c_int32, 2) });
const arrUnion = ArrUnionDef.create({ values: [5, 6] });

class PtrBox extends Structure {
  static _fields_ = [
    ["p", PInt],
    ["n", c_int32],
  ];
}
const ptrBox = new PtrBox(pX, 1);

class ArrBox extends Structure {
  static _fields_ = [["values", IntArr4]];
}
const arrBox = new ArrBox([1, 2, 3, 4]);

function measure(name, iters, fn) {
  for (let i = 0; i < Math.min(iters, 10000); i++) fn(i);
  const t0 = performance.now();
  let sink = 0;
  for (let i = 0; i < iters; i++) {
    const r = fn(i);
    if (r === 999999999) sink++;
  }
  const elapsedMs = performance.now() - t0;
  if (sink < 0) console.error(sink);
  return { name, nsPerOp: (elapsedMs * 1e6) / iters };
}

const cases = [
  ["call_native_record_object", 120000, () => echoRecord.call(recordInput).position.second],
  ["call_native_record_bytes", 120000, () => echoRecord.call(recordBytes).position.second],
  ["call_native_record_group", 120000, () => blendRecords.call(1, recordInput, 2, recordInput.position)],
  ["call_aggregate_point_arg", 800000, () => sumPoint(pointInput)],
  ["call_aggregate_point_result", 800000, (i) => makePoint(i, 2).x],
  ["call_aggregate_hfa_arg", 600000, () => sumHfa(hfaInput)],
  ["call_aggregate_point_async", 5000, (i) => makePoint.callAsync(i, 2), true],
  ["pointer_fromAddress", 200000, (i) => PInt.fromAddress(0x1000n + BigInt(i & 0xff))],
  ["pointer_of_instance", 200000, () => pointer(x)],
  ["pointer_address_read", 400000, () => pX.address],
  ["pointer_contents_read", 200000, () => pX.contents.value],
  ["pointer_index_read", 400000, () => pX[0]],
  ["pointer_field_read", 200000, () => ptrBox.p],
  ["array_create", 200000, () => IntArr4(1, 2, 3, 4)],
  ["array_from_buffer", 200000, () => IntArr4.from_buffer(intBuf)],
  ["array_of_arrays_read", 400000, (i) => matrix[i & 3][(i >> 2) & 3]],
  ["struct_create", 200000, (i) => PointDef.create({ x: i, y: i + 1 })],
  ["struct_array_field_read", 400000, (i) => arrStruct.values[i & 3]],
  ["union_array_field_read", 400000, (i) => arrUnion.values[i & 1]],
  ["structure_array_field_read", 400000, (i) => arrBox.values[i & 3]],
  ["array_structdef_read", 200000, (i) => pts[i & 3].x],
  ["call_scalar_i32_prim", 2000000, (i) => fScalarPrim(i)],
  ["call_scalar_i32_cdata", 200000, () => fScalarCdata(x)],
  ["call_byref_outparam", 200000, () => fByref(byref(x))],
  ["call_pointer_instance_arg", 200000, () => fPtrArg(pX)],
  ["call_errcheck_sync", 200000, (i) => fErrcheck(i)],
  ["call_hresult_restype", 200000, () => fHresult(0)],
  ["call_ptr_restype", 200000, () => fPtrRet(pBuf)],
  ["call_use_errno", 200000, (i) => fUseErrno(i)],
  ["call_void_nullary", 400000, () => fVoidNullary()],
  ["call_string_length", 400000, () => fStringLength(text16)],
  ["call_frame_i32", 200000, (i) => fIntFrame(i, 2, 3, 4, 5, 6, 7, 8, 9, 10)],
  ["call_frame_mixed", 200000, () => fMixedFrame(-7, 8, -9, 10, -7, 8, -9, 10, -7, 8, -9, 10, -7, 8, -9, 10)],
  ["callback_pointer_arg", 100000, () => fCallbackPtr(ptrCallback, xAddr)],
  ["funcptr_instantiate", 10000, () => protoScalar(scalarAddr)],
];

// Self-check: every case must compute what it claims before it is timed.
if (fStringLength(text16) !== 16n || fIntFrame(1, 2, 3, 4, 5, 6, 7, 8, 9, 10) !== 385n || fMixedFrame(-7, 8, -9, 10, -7, 8, -9, 10, -7, 8, -9, 10, -7, 8, -9, 10) !== 136n) throw new Error("native entry signature: wrong result");
if (blendRecords.call(1, recordInput, 2, recordInput.position) !== 130) throw new Error("multiple numeric record inputs: wrong result");
for (const input of [recordInput, recordBytes]) {
  const out = echoRecord.call(input);
  if (out.weight !== 2 || out.position.first !== 9 || out.position.second !== 13) throw new Error("native record echo: wrong values");
}
if (sumPoint(pointInput) !== 42 || sumHfa(hfaInput) !== 20 || makePoint(7, 9).y !== 9 || (await makePoint.callAsync(7, 9)).x !== 7) throw new Error("aggregate calls: wrong values");
if (fCallbackPtr(ptrCallback, xAddr) !== xAddr) throw new Error("callback_pointer_arg: wrong address");
if (fPtrArg(pX) !== xAddr) throw new Error("call_pointer_instance_arg: wrong address");
if (matrix[2][3] !== 12 || arrStruct.values[3] !== 4 || arrUnion.values[1] !== 6 || arrBox.values[2] !== 3) {
  throw new Error("array element reads: wrong values");
}
if (ptrBox.p.contents.value !== 42 || pX[0] !== 42) throw new Error("pointer reads: wrong values");

const filter = argValue("--filter");
const patterns = filter ? filter.split(",").map((s) => s.trim()) : null;
const selected = patterns ? cases.filter(([name]) => patterns.some((p) => name.includes(p))) : cases;

const jsonMode = process.argv.includes("--json");
const out = {};
if (!jsonMode) {
  console.log(`node-ctypes JS hot-path benchmarks (Node ${process.version}, ${process.platform}/${process.arch})`);
}
for (const [name, iters, fn, asyncCase] of selected) {
  let nsPerOp;
  if (asyncCase) {
    for (let i = 0; i < 1000; i++) await fn(i);
    let sum = 0;
    const start = performance.now();
    for (let i = 0; i < iters; i++) sum += (await fn(i)).x;
    nsPerOp = ((performance.now() - start) * 1e6) / iters;
    if (sum !== (iters * (iters - 1)) / 2) throw new Error(`${name}: unexpected results`);
  } else {
    ({ nsPerOp } = measure(name, iters, fn));
  }
  out[name] = nsPerOp;
  if (!jsonMode) {
    console.log(`  ${name.padEnd(28)} ${nsPerOp.toFixed(1).padStart(9)} ns/op`);
  }
}
if (jsonMode) {
  console.log(JSON.stringify(out));
}

ptrCallback.release();
lib.close();
libErr.close();
rawLib.close();
