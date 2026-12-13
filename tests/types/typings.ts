// Type-level tests for lib/index.d.ts, checked by `tsc -p tsconfig.json`.
// Lines marked @ts-expect-error must fail to compile; the rest must compile.

import {
  CDLL,
  AttributeError,
  c_long,
  Executor,
  Library,
  Version,
  Structure,
  Union,
  POINTER,
  pointer,
  SetPointerType,
  memoryview_at,
  resize,
  cast,
  array,
  ARRAY,
  struct,
  union,
  defineStruct,
  defineUnion,
  bitfield,
  writeValue,
  readValue,
  sizeof,
  create_string_buffer,
  create_unicode_buffer,
  c_buffer,
  CFUNCTYPE,
  threadSafeCallback,
  getCallbackPoolStats,
  StructType,
  ArrayType,
  type FFIType,
  memmove,
  memset,
  addressof,
  byref,
  ArgumentError,
  LibraryLoader,
  cdll,
  RTLD_GLOBAL,
  DEFAULT_MODE,
  SIZEOF_TIME_T,
  get_last_error,
  set_last_error,
  c_int,
  c_int32,
  c_int64,
  c_double,
  c_longdouble,
  c_char,
  c_wchar,
  c_void_p,
  c_voidp,
  c_time_t,
  c_char_p,
  CType,
  callback,
  type ErrcheckCallback,
  type FunctionWrapper,
  type PointerInstance,
  type PointerTypeDef,
  type SimpleCDataInstance,
  type SimpleCDataConstructor,
  type MemoryView,
  type ReadonlyMemoryView,
  wintypes,
  FFIFunction,
  WinDLL,
  OleDLL,
  CDataAggregate,
  CField,
  Array as CTypesArray,
  type CFieldsOf,
  string_at,
  wstring_at,
  alignment,
  GetLastError,
  SetLastError,
  set_errno,
  c_bool,
  c_float,
  c_wchar_p,
  c_ulong,
  type FuncPtrFactory,
  type StructureClass,
  type TypedFFIFunction,
  type CArgObject,
  FormatError,
  WinError,
  util,
} from "../../lib/index.js";

// Exact type equality: unlike a plain assignment, `any` does not satisfy it.
type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2 ? true : false;
declare function expectType<Expected>(): <Actual>(value: Actual) => Equal<Actual, Expected>;
function check(result: true): void {
  void result;
}

check(expectType<"aot">()(Version.backend));
check(expectType<string>()(Version.aotffi));
// @ts-expect-error Only the linked aotffi version is exposed.
Version.libffi;

const libc = new CDLL(null);

class Point extends Structure {
  static _fields_ = [
    ["x", c_int32],
    ["y", c_int32],
  ] as any;
}

// Fields are accessors of the class; toObject() / toJSON() give a plain object.
const point = new Point(1, 2);
const pointFields: object = point.toJSON();
void pointFields;

// Structure classes, POINTER and array types are valid argtypes/restype.
libc.func("byValue", c_int32, [Point]);
libc.func("byPointer", c_int32, [POINTER(c_int32), array(c_int32, 4)]);

// An array parameter takes an array instance or memory, not a JS array (as Python).
const fill = libc.func("fill", null, [array(c_int32, 4)]);
fill(array(c_int32, 4)(1, 2, 3, 4));
fill(Buffer.alloc(16));
// @ts-expect-error a JS array is not an array argument
fill([1, 2, 3, 4]);

// Typed signatures.
const abs = libc.func("abs", c_int32, [c_int32]);
check(expectType<number>()(abs(-1)));
// @ts-expect-error string is not an int32 argument
abs("1");
const strdup = libc.func("strdup", POINTER(c_int32), [c_char_p]);
check(expectType<PointerInstance<typeof c_int32> | null>()(strdup("x")));
check(expectType<ErrcheckCallback | null>()(abs.errcheck));

// Untyped signatures stay permissive.
const untyped = libc.func("abs", c_int32, [c_int32] as any[]);
untyped("anything", 1, 2);

// Library.func returns a handle invoked through call().
const raw = new Library(null).func("abs", c_int32, [c_int32]);
check(expectType<number>()(raw.call(-1)));
check(expectType<string>()(raw.name));
// @ts-expect-error the native handle is not directly callable
raw(-1);

// `null` restype is void (Python: restype = None).
const srand = libc.func("srand", null, [c_int32]);
check(expectType<undefined>()(srand(1)));

// Callbacks can be passed directly where a pointer is expected.
const qsort = libc.func("qsort", null, [c_void_p, c_int64, c_int64, c_void_p]);
const cmp = callback(() => 0, c_int32, [c_void_p, c_void_p]);
qsort(Buffer.alloc(8), 2, 4, cmp);
cmp.release();

// Callbacks and `using`.
const cb = libc.callback(() => 0, c_int32, [c_void_p, c_void_p]);
check(expectType<bigint>()(cb.pointer));
check(expectType<string | null>()(cb.getLastError()));
cb.setErrorHandler((message: string) => void message);
check(expectType<bigint>()(cb.getPointer()));
cb.release();
const pointerCallback = callback(
  (value) => {
    check(expectType<PointerInstance<typeof c_int32> | null>()(value));
    return value === null ? 0 : value[0];
  },
  c_int32,
  [POINTER(c_int32)],
);
pointerCallback.release();
const pointerThreadCallback = threadSafeCallback((value) => (value === null ? 0 : value[0]), c_int32, [POINTER(c_int32)]);
const contextCallback = threadSafeCallback((value) => value, c_int32, [c_int32], { abi: "cdecl", nativeContext: { suspend: 1n, resume: 2n, onError: 3n, notify: 4n } });
const attributeHook: FunctionWrapper = libc.restore_context;
check(expectType<bigint>()(attributeHook.address));
check(expectType<bigint>()(attributeHook._as_parameter_));
const functionContextCallback = threadSafeCallback(() => 0, c_int32, [], {
  nativeContext: {
    suspend: libc.func("save_context", c_void_p, []),
    resume: attributeHook,
    onError: new Library(null).func("install_error", CType.VOID, [CType.POINTER]),
    notify: CFUNCTYPE(null)(1n),
  },
});
functionContextCallback.release();
// @ts-expect-error a plain JavaScript function is not a native hook.
threadSafeCallback(() => 0, c_int32, [], { nativeContext: { suspend: () => 1n, resume: 2n, onError: 3n } });
// @ts-expect-error callback wrappers execute JavaScript and are not native hooks.
threadSafeCallback(() => 0, c_int32, [], { nativeContext: { suspend: pointerThreadCallback, resume: 2n, onError: 3n } });
// @ts-expect-error callable callbacks also execute JavaScript.
threadSafeCallback(() => 0, c_int32, [], { nativeContext: { suspend: CFUNCTYPE(c_void_p)(() => null), resume: 2n, onError: 3n } });
// @ts-expect-error object targets must resolve to a BigInt address.
threadSafeCallback(() => 0, c_int32, [], { nativeContext: { suspend: { address: 1 }, resume: 2n, onError: 3n } });
check(expectType<number>()(contextCallback.drain()));
contextCallback.setNativeError(4n);
// @ts-expect-error native error payloads must be pointer BigInts.
contextCallback.setNativeError(4);
// @ts-expect-error every native runtime hook is required.
threadSafeCallback(() => 0, c_int32, [], { nativeContext: { suspend: 1n, resume: 2n } });
// @ts-expect-error invalid calling convention.
threadSafeCallback(() => 0, c_int32, [], { abi: "invalid" });
check(expectType<bigint>()(pointerThreadCallback._callback.getPointer()));
pointerThreadCallback.release();
const callbackFactory = CFUNCTYPE(c_int32, POINTER(c_int32));
const factoryCallback = callbackFactory((value) => (value === null ? 0 : value[0]));
check(expectType<number>()(factoryCallback(null)));
check(expectType<bigint>()(factoryCallback.pointer));
check(expectType<ErrcheckCallback | null>()(factoryCallback.errcheck));
// @ts-expect-error callable callbacks preserve their declared pointer arguments
factoryCallback("bad");
const castCallback = cast(factoryCallback, callbackFactory);
check(expectType<number>()(castCallback(null)));
check(expectType<bigint | null>()(cast(factoryCallback, c_void_p).value));
factoryCallback.release();
const typedPrototype = callbackFactory(1n);
check(expectType<number>()(typedPrototype(null)));
check(expectType<Promise<number>>()(typedPrototype.callAsync(null)));
// @ts-expect-error typed prototype arguments are not strings
typedPrototype("bad");
const castNative = cast(abs, CFUNCTYPE(c_int32, c_int32));
check(expectType<number>()(castNative(-7)));
check(expectType<Promise<number>>()(castNative.callAsync(-7)));
check(expectType<bigint | null>()(cast(abs, c_void_p).value));
// @ts-expect-error casting preserves the target prototype's declared arguments
castNative("bad");
// @ts-expect-error scalar callbacks cannot return strings
callback(() => "bad", c_int32, []);
// Node-specific callback() accepts by-value aggregate returns, while CFUNCTYPE rejects them (CPython parity).
callback(() => new Point(), Point, []);
// @ts-expect-error unsupported aggregate callback through a factory
CFUNCTYPE(Point)(() => new Point());
// Pointer-like callback results follow CPython's setfunc: no ctypes instances or memory views.
callback(() => "text", c_char_p, []);
callback(() => Buffer.from("text"), c_char_p, []);
callback(() => 5n, c_void_p, []);
// @ts-expect-error a c_char_p instance is not a valid callback result
callback(() => new c_char_p("x"), c_char_p, []);
// @ts-expect-error a c_void_p instance is not a valid callback result
callback(() => new c_void_p(5), c_void_p, []);
// @ts-expect-error POINTER(T) is not a callback restype (CPython has no setfunc for it)
callback(() => null, POINTER(c_int32), []);
// @ts-expect-error CFUNCTYPE is not a callback restype
callback(() => null, CFUNCTYPE(c_int32), []);
check(expectType<undefined>()(wintypes.VARIANT_BOOL.__ctype_be__));
abs({ _as_parameter_: { _as_parameter_: -7 } });
check(expectType<bigint>()(memmove(Buffer.alloc(4), Buffer.alloc(4), 4)));
check(expectType<bigint>()(memset(Buffer.alloc(4), 0, 4)));
check(expectType<bigint>()(addressof(new c_int32())));
check(expectType<bigint>()(addressof(abs)));
// @ts-expect-error a numeric address is not an object with storage
addressof(42);
// @ts-expect-error a BigInt address is not an object with storage
addressof(42n);
check(expectType<CArgObject<"int32">>()(byref(new c_int32())));
const offsetReference = byref(new c_int32(), 4);
void offsetReference;
check(expectType<PointerInstance<typeof c_int32>>()(cast(offsetReference, POINTER(c_int32))));
const typedDoublePointer = pointer(POINTER(c_int32).fromBuffer(Buffer.alloc(4)));
check(expectType<PointerInstance<PointerTypeDef<typeof c_int32>>>()(typedDoublePointer));
check(expectType<PointerInstance<typeof c_int32> | null>()(typedDoublePointer[0]));
check(expectType<PointerTypeDef<typeof c_int32>>()(typedDoublePointer._pointerType._pointerTo));
check(expectType<typeof c_int32>()(typedDoublePointer._pointerType._type_._type_));
const scalarPointerType = POINTER(c_int32);
check(expectType<typeof c_int32>()(scalarPointerType._pointerTo));
check(expectType<typeof c_int32>()(scalarPointerType._type_));
const lazyScalarPointerType = POINTER(() => c_int32);
check(expectType<PointerTypeDef<typeof c_int32>>()(lazyScalarPointerType));
check(expectType<typeof c_int32>()(lazyScalarPointerType._type_));
const lazyStructurePointerType = POINTER(() => Point);
check(expectType<PointerTypeDef<typeof Point>>()(lazyStructurePointerType));
check(expectType<typeof Point>()(lazyStructurePointerType._pointerTo));
check(expectType<typeof Point>()(lazyStructurePointerType._type_));
// @ts-expect-error the resolved pointee alias remains readonly
scalarPointerType._type_ = c_int32;
const incompletePointerType = POINTER("IncompleteNode");
incompletePointerType.set_type(Point);
SetPointerType(incompletePointerType, Point);
const byteView = memoryview_at(Buffer.alloc(4), 4, true);
check(expectType<true>()(byteView.readonly));
check(expectType<number>()(byteView[0]));
check(expectType<undefined>()(byteView.buffer));
check(expectType<ReadonlyMemoryView>()(byteView.subarray(1)));
// @ts-expect-error a read-only view has no index writes
byteView[0] = 1;
// @ts-expect-error nor mutating Buffer methods
byteView.fill(0);
// @ts-expect-error nor write* methods
byteView.writeInt32LE(1);
// @ts-expect-error from_buffer needs writable memory
c_int32.from_buffer(byteView);
check(expectType<number>()(c_int32.from_buffer_copy(byteView).value));
const copiedView: Buffer = Buffer.from(byteView);
void copiedView;
const writableView = memoryview_at(Buffer.alloc(4), 4);
writableView[0] = 7;
check(expectType<false>()(writableView.readonly));
check(expectType<MemoryView>()(memoryview_at(4096n, 4, false)));
check(expectType<MemoryView | ReadonlyMemoryView>()(memoryview_at(4096n, 4, Math.random() > 0.5)));
resize(new c_int32(1), 8);
resize(pointer(new c_int32(1)), 16);
// @ts-expect-error resize takes an instance, not a type
resize(c_int32, 8);
// @ts-expect-error set_type takes a ctypes type
incompletePointerType.set_type(5);
// __pointer_type__ (Python 3.14): the type POINTER(T) returns, writable and deletable.
check(expectType<PointerTypeDef<typeof c_int32> | undefined>()(c_int32.__pointer_type__));
c_int32.__pointer_type__ = POINTER(c_int32);
delete c_int32.__pointer_type__;
check(expectType<PointerTypeDef<any> | undefined>()(Point.__pointer_type__));
// @ts-expect-error __pointer_type__ holds a pointer type
Point.__pointer_type__ = c_int32;
// _type_ / _length_ through instances, as the class attributes in Python.
check(expectType<string>()(new c_int32(1)._type_));
check(expectType<typeof c_int32>()(new scalarPointerType()._type_));
check(expectType<number>()(ARRAY(c_int32, 3)()._length_));
// @ts-expect-error the instance attributes are readonly
new c_int32(1)._type_ = "i";
// c_longdouble: a number; its byte-swapped types exist only where it is c_double.
check(expectType<number>()(new c_longdouble(1.5).value));
check(expectType<SimpleCDataConstructor<"double"> | undefined>()(c_longdouble.__ctype_be__));
// @ts-expect-error __ctype_be__ may be undefined
void c_longdouble.__ctype_be__._size;
check(expectType<number>()(CType.LONGDOUBLE));
check(expectType<number>()(libc.func("tf_D", c_longdouble, [c_longdouble])(1.5)));
// _abstract_ (any value) makes a class abstract.
class AbstractRecord extends Structure {
  static _abstract_ = true;
  static _fields_ = [["a", c_int32]];
}
void AbstractRecord;
const nativeType = new StructType({ union: false, alignment: 4 }).addField("value", CType.INT32, { alignment: 2 });
check(expectType<Buffer>()(nativeType.create({ value: 1 })._buffer));
new ArrayType(nativeType, 2);
// @ts-expect-error native descriptors accept options, not the ignored boolean legacy declaration
new StructType(true);
{
  using lib = new CDLL(null);
  void lib;
}

// struct() / union() field typing.
const PointDef = struct({ x: c_int32, big: c_int64, d: c_double });
const buf = PointDef.create({ x: 1, big: 2n });
check(expectType<number>()(PointDef.get(buf, "x")));
check(expectType<bigint>()(PointDef.get(buf, "big")));
PointDef.set(buf, "d", 1.5);
// @ts-expect-error unknown field
PointDef.get(buf, "missing");
// @ts-expect-error wrong value type for an int32 field
PointDef.set(buf, "x", "1");
check(expectType<{ x: number; big: bigint; d: number }>()(PointDef.toObject(buf)));
check(expectType<number>()(union({ i: c_int32, f: c_double }).get(buf, "f")));

// Nested definitions keep their field types.
const Rect = defineStruct({ topLeft: PointDef, w: c_int32 });
check(expectType<number>()(new Rect().topLeft.x));

// Untyped definitions stay `any`.
const anyDef = struct({} as Record<string, any>);
check(expectType<any>()(anyDef.get(buf, "whatever")));

// Arrays: numeric elements are typed, the rest stays `any` (arrays are Buffers).
const ints = array(c_int32, 3).create([1, 2, 3]);
check(expectType<number>()(ints[0]));
// @ts-expect-error int32 elements are numbers
array(c_int32, 3).create(["a"]);
const longs = array(c_int64, 2).create([1n, 2]);
check(expectType<any>()(longs[0]));

// Pointers.
const ip = POINTER(c_int32).fromAddress(0n);
check(expectType<SimpleCDataInstance<number, "int32">>()(ip.contents));
ip.contents = 5;
ip.contents = new c_int32(5);
check(expectType<number>()(ip[3]));
check(expectType<number[]>()(ip.slice(0, 2)));
class Node extends Structure {
  static _fields_ = [["next", POINTER(() => Node)]] as any;
}
void Node;
check(expectType<number>()(readValue(buf, c_int32)));

// ---------------------------------------------------------------------------
// Python ctypes parity (2.0)
// ---------------------------------------------------------------------------

// `_fields_` written as in Python, without `as const` / `as any`.
class POINT extends Structure {
  static _fields_ = [
    ["x", c_int],
    ["y", c_int],
  ];
}
class RECT extends Structure {
  static _fields_ = [
    ["upperleft", POINT],
    ["lowerright", POINT],
  ];
  static _pack_ = 1;
}
class Bits extends Structure {
  static _fields_ = [
    ["first", c_int, 16],
    ["second", c_int, 16],
  ];
}
void Bits;
const rc = new RECT(new POINT(1, 2), new POINT(3, 4));
check(expectType<number>()(sizeof(rc)));

// pointer(instance).contents is an instance of the class.
check(expectType<POINT>()(pointer(new POINT()).contents));
check(expectType<POINT>()(POINTER(POINT).fromAddress(0n)[1]));

// c_char / c_wchar values are 1-character strings.
check(expectType<string>()(new c_char("a").value));
check(expectType<string>()(new c_wchar("é").value));
// @ts-expect-error a c_wchar field takes a 1-character string, not a code point
void defineStruct({ w: c_wchar }).create({ w: 0x4e2d });
const strchr = libc.func("strchr", c_char_p, [c_char_p, c_char]);
strchr("abc", "b");
strchr("abc", 98);
check(expectType<number>()(CType.CHAR));

// Array types are callable like Python's (c_int * 3)(1, 2, 3).
const Int3 = array(c_int, 3);
const i3 = Int3(1, 2, 3);
check(expectType<number>()(i3[0]));
void new Int3(1);
void ARRAY(c_int, 2);
const chars = array(c_char, 8)("a", "b");
check(expectType<string>()(chars.value));
check(expectType<Buffer>()(chars.raw));
check(expectType<string>()(array(c_wchar, 4)().value));
void array(array(c_int, 2), 3)()[0];
void array(POINTER(POINT), 2)(pointer(new POINT()), null);
void array(CFUNCTYPE(c_int), 2);
// Arrays on existing memory (Python: from_address / from_buffer / from_buffer_copy).
check(expectType<Buffer>()(array(c_int, 4).from_address(0x1000n)._buffer));
check(expectType<number>()(Int3.from_buffer(Buffer.alloc(12))[0]));
check(expectType<number>()(Int3.from_buffer_copy(i3, 0)[2]));

// char array fields read as strings.
class Named extends Structure {
  static _fields_ = [["name", array(c_char, 16)]];
}
void Named;
const NamedDef = struct({ name: array(c_char, 16), p: POINTER(c_int) });
check(expectType<string>()(NamedDef.get(buf, "name")));
check(expectType<PointerInstance<typeof c_int> | null>()(NamedDef.get(buf, "p")));

// create_string_buffer(init, size) / create_unicode_buffer with .value/.raw.
const sb = create_string_buffer("hi", 10);
check(expectType<string>()(sb.value));
check(expectType<Buffer>()(sb.raw));
sb.value = "hello";
check(expectType<string>()(create_unicode_buffer(8).value));
check(expectType<string>()(c_buffer(4).value));

// CFUNCTYPE: argtype, restype, struct field, sizeof.
const CMP = CFUNCTYPE(c_int, c_void_p, c_void_p);
const qsort2 = libc.func("qsort", null, [c_void_p, c_int64, c_int64, CMP]);
const cmp2 = CMP(() => 0);
qsort2(Buffer.alloc(8), 2, 4, cmp2);
const getFn = libc.func("getfn", CMP, []);
check(expectType<((...args: any[]) => any) | null>()(getFn()));
class Ops extends Structure {
  static _fields_ = [["compare", CMP]];
}
void Ops;
class IntOrFn extends Union {
  static _fields_ = [
    ["i", c_int],
    ["fn", CMP],
  ];
}
void IntOrFn;
check(expectType<number>()(sizeof(CMP)));

// Library loading names.
const libm = new CDLL(null, RTLD_GLOBAL);
const libm2 = new CDLL(null, { mode: DEFAULT_MODE, use_errno: true });
void libm;
void libm2;
check(expectType<CDLL>()(cdll.LoadLibrary(null)));
check(expectType<CDLL>()(new LibraryLoader(CDLL).LoadLibrary("libc")));
check(expectType<number>()(SIZEOF_TIME_T));
check(expectType<number>()(set_last_error(get_last_error())));
void c_voidp;
void c_time_t;
try {
  abs(1);
} catch (e) {
  if (e instanceof ArgumentError) check(expectType<string>()(e.message));
}

// wintypes as Python's ctypes.wintypes.
const { LPRECT, DWORD, HWND, MSG } = wintypes;
const rect = new wintypes.RECT(1, 2, 3, 4);
check(expectType<bigint>()(rect.left));
check(expectType<bigint | null>()(new MSG().hWnd));
const getRect = libc.func("GetClientRect", wintypes.BOOL, [HWND, LPRECT]);
getRect(null, rect);
check(expectType<bigint>()(new DWORD(1).value));
check(expectType<boolean>()(new wintypes.VARIANT_BOOL(false).value));
const variantEcho = libc.func("variant_echo", wintypes.VARIANT_BOOL, [wintypes.VARIANT_BOOL] as const);
check(expectType<boolean>()(variantEcho(false)));
check(expectType<Promise<boolean>>()(variantEcho.callAsync(true)));
class ScalarResult extends c_int32 {
  label() {
    return "result";
  }
}
check(expectType<ScalarResult>()(ScalarResult.from_buffer(Buffer.alloc(4))));
const scalarResult = libc.func("scalar_result", ScalarResult, [c_int32] as const);
check(expectType<ScalarResult>()(scalarResult(7)));
check(expectType<Promise<ScalarResult>>()(scalarResult.callAsync(7)));
class CheckedScalar extends c_int32 {
  static _check_retval_(value: CheckedScalar) {
    return value.value + 100;
  }
}
const checkedScalar = libc.func("checked_scalar", CheckedScalar, [c_int32] as const);
check(expectType<number>()(checkedScalar(7)));
const scalarFields = struct({ value: ScalarResult });
check(expectType<ScalarResult>()(scalarFields.get(scalarFields.create(), "value")));
check(expectType<ScalarResult>()(array(ScalarResult, 2)()[0]));
check(expectType<ScalarResult>()(POINTER(ScalarResult).fromAddress(1n).contents));
const scalarInout = CFUNCTYPE(c_int32, POINTER(ScalarResult)).bind(libc, "scalar_inout", [{ dir: "inout", name: "value" }]);
void scalarInout;
// @ts-expect-error invalid direction
const invalidDirection: import("../../lib/index.js").ParamFlag = { dir: "both", name: "value" };
void invalidDirection;
check(expectType<number>()(wintypes.RGB(1, 2, 3)));
class Derived extends wintypes.POINT {}
void new Derived(1, 2).x;

// prototype((name, dll), paramflags)
const strlenProto = CFUNCTYPE(c_int64, c_char_p)(["strlen", libc]);
strlenProto("x");
check(expectType<Promise<bigint>>()(strlenProto.callAsync("x")));

// Executor / callOn: same result type as callAsync.
const executor = new Executor({ name: "types" });
new Executor({ name: "types", spin: 0 });
new Executor({ spin: 50, spinLimit: 500 });
// @ts-expect-error spinLimit is a number of microseconds
new Executor({ spinLimit: "500" });
// @ts-expect-error spin is a number of microseconds
new Executor({ spin: "50" });
check(expectType<Promise<bigint>>()(strlenProto.callOn(executor, "x")));
check(expectType<Promise<bigint>>()(strlenProto.callOn({ executor, signal: AbortSignal.timeout(10) }, "x")));
check(expectType<Promise<number>>()(castNative.callOn(executor, -7)));
check(expectType<number>()(executor.pending));
check(expectType<boolean>()(executor.running));
check(expectType<Promise<void>>()(executor.close()));
// @ts-expect-error callOn takes the declared argument types
strlenProto.callOn(executor, {});
// @ts-expect-error a c_char_p parameter takes no number (callOn)
strlenProto.callOn(executor, 1);
// @ts-expect-error a c_char_p parameter takes no number (direct call)
strlenProto(1);
// @ts-expect-error nor a plain object (direct call)
strlenProto({});
// @ts-expect-error a c_char_p parameter takes no number (callAsync)
void strlenProto.callAsync(1);
// @ts-expect-error nor a plain object (callAsync)
void strlenProto.callAsync({});
// @ts-expect-error the target is an Executor
strlenProto.callOn({}, "x");
check(expectType<ErrcheckCallback | null>()(strlenProto.errcheck));
check(expectType<bigint>()(strlenProto.address));
// @ts-expect-error errcheck must be callable or null
strlenProto.errcheck = 123;
const outputProto = CFUNCTYPE(c_int, c_int, POINTER(c_int)).bind(libc, "output", [
  [1, "value"],
  [2, "out"],
]);
check(expectType<Promise<any>>()(outputProto.callAsync(1)));
check(expectType<ErrcheckCallback | null>()(outputProto.errcheck));
raw.setErrcheck((result, func, args) => {
  check(expectType<typeof raw>()(func));
  void func.call(-1);
  void args;
  // @ts-expect-error the native function handle is not directly callable
  func(-1);
  return result;
});
void CFUNCTYPE(
  c_double,
  c_double,
  POINTER(c_double),
)(
  ["modf", libc],
  [
    [1, "x"],
    [2, "iptr"],
  ],
);

// Statics of Structure classes (size, alignment, fields).
class Pt extends Structure {
  static _fields_ = [
    ["x", c_int32],
    ["y", c_int32],
  ];
}
check(expectType<number>()(Pt.size));
check(expectType<number>()(Pt.alignment));
check(expectType<string>()(Pt.fields[0].name));
void Pt.from_buffer(new Int32Array(2));

// Options of struct() / union() / defineUnion().
void struct({ a: c_int32 }, { pack: 2, layout: "ms", align: 8 });
void union({ a: c_int32, d: c_double }, { pack: 1 });
const DS = defineStruct({ x: c_int32, y: c_int32 });
check(expectType<number>()(DS.size));
check(expectType<number>()(new DS(1, 2).x));
void DS.from_address(0x1000n);
const DU = defineUnion({ i: c_int32, d: c_double }, { align: 8 });
check(expectType<number>()(DU.alignment));

// Arrays: element-wise Array methods, Buffer methods on bytes, struct() elements.
const elems = array(c_int32, 3)(1, 2, 3);
check(expectType<number[]>()(elems.slice(0, 2)));
check(expectType<number | undefined>()(elems.at(-1)));
check(expectType<boolean>()(elems.includes(2)));
check(expectType<string[]>()(elems.map((v) => String(v))));
check(expectType<number>()(elems.readInt32LE(0)));
check(expectType<string>()(array(c_char, 4)().slice(0, 2)));
void array(struct({ x: c_int32 }), 3);
// @ts-expect-error a CType number is not an element type
void array(5, 3);
// @ts-expect-error bit fields need a C integer type, not a structure definition
void bitfield(struct({ x: c_int32 }), 3);

// readValue / writeValue / sizeof on typed arrays and addresses.
void readValue(new Uint8Array(4), c_int32);
void writeValue(0x1000n, c_int32, 1);
check(expectType<number>()(sizeof(new Float64Array(2))));

// Regression cases for corrected signatures (integration round).
// FFIFunction takes a BigInt address.
void new FFIFunction(0x1000n, null, CType.INT32, [CType.INT32]);
// @ts-expect-error a Number address is rejected by the native constructor
void new FFIFunction(0x1000, null, CType.INT32, [CType.INT32]);
// WinDLL / OleDLL accept null and a mode number.
void ((path: string | null) => [new WinDLL(path), new OleDLL(path, 0)]);
// __ctype_be__ is undefined for c_void_p, c_char_p, c_wchar_p and c_wchar
// only: numeric types keep a non-optional constructor.
check(expectType<undefined>()(c_char_p.__ctype_be__));
// @ts-expect-error undefined for c_void_p
void new c_void_p.__ctype_be__();
void new c_int32.__ctype_be__(1);
void defineStruct({ x: c_int32.__ctype_be__ });
class SwappedFields extends Structure {
  static _fields_ = [["x", c_int32.__ctype_be__]] as const;
}
void SwappedFields;
void sizeof(c_int32.__ctype_be__);
void POINTER(c_int32.__ctype_le__);
// Array and CFUNCTYPE types have from_param; AttributeError is exported.
void ARRAY(c_int32, 3).from_param(null);
void CFUNCTYPE(c_int32).from_param(null);
check(expectType<boolean>()(new Error() instanceof AttributeError));
// c_long.__ctype_be__ is c_int32_be (Number) on Windows, c_int64_be (BigInt) on LP64.
check(expectType<number | bigint>()(new c_long.__ctype_be__(1).value));
// cast() targets are pointer types only.
// @ts-expect-error a scalar type is not a cast target
void cast(Buffer.alloc(4), c_float);
check(expectType<PointerInstance<typeof c_int32>>()(cast(null, POINTER(c_int32))));
// POINTER types are classes; the constructor takes ctypes instances, create() also addresses (Node extension).
const IntP = POINTER(c_int32);
check(expectType<PointerInstance<typeof c_int32>>()(new IntP(new c_int32(1))));
check(expectType<string>()(IntP.name));
void IntP.create(new c_int32(2));
void IntP.create(Buffer.alloc(4));
void IntP.create(0x1000n);
void IntP.create(0x1000);
// @ts-expect-error the constructor takes ctypes instances, not a raw Buffer
void new IntP(Buffer.alloc(4));
// @ts-expect-error the constructor takes no address
void new IntP(0x1000n);
// @ts-expect-error create() takes no string
void IntP.create("0x1000");
check(expectType<boolean>()(IntP.create() instanceof IntP));
// sizeof / alignment accept pointers, function pointers and char buffers.
void sizeof(IntP.create());
void alignment(create_string_buffer(4));
void sizeof(strlenProto);
// string_at takes a BigInt size.
void string_at(0x1000n, 4n);
// Union no longer extends Structure: both extend CDataAggregate.
class U extends Union {
  static _fields_ = [["i", c_int32]];
}
const uAsBase: CDataAggregate = new U();
void uAsBase;
// Statics use the class's own field types, not Structure's (N67 TS2302).
class Typed extends Structure<{ x: typeof c_int32 }> {
  static _fields_ = [["x", c_int32]] as const;
}
check(expectType<Typed>()(Typed.create({ x: 1 })));
// @ts-expect-error unknown field
void Typed.create({ zzz: 1 });
// CField descriptors: typed on defineStruct classes, through CFieldsOf on classes.
check(expectType<CField>()(DS.x));
check(expectType<number>()((Typed as typeof Typed & CFieldsOf<"x">).x.offset));
// CField is a class (Python ctypes.CField); Array is the abstract base of the array types.
check(expectType<boolean>()(DS.x instanceof CField));
class IntArray3 extends CTypesArray {
  static _type_ = c_int;
  static _length_ = 3;
}
check(expectType<number>()(new IntArray3(1, 2, 3)._length_));
check(expectType<boolean>()(new IntArray3() instanceof CTypesArray));
// @ts-expect-error _length_ is readonly on instances
new IntArray3()._length_ = 4;
const fieldDescriptor = new CField({ name: "x", type: c_int32, byte_size: 4, byte_offset: 0, index: 0, _internal_use: true });
check(expectType<number>()(fieldDescriptor.byte_size));
check(expectType<boolean>()(fieldDescriptor.is_bitfield));
// @ts-expect-error the constructor takes the keyword arguments as one object
new CField();
// Callback error handler can be reset; options object.
cb.setErrorHandler(null);
const errnoCallback = callback(() => 0, c_int32, [], { use_errno: true });
check(expectType<string | null>()(errnoCallback.getLastError()));
errnoCallback.release();
// GetLastError / SetLastError are the system value; set_errno returns the previous value.
check(expectType<number>()(GetLastError()));
check(expectType<void>()(SetLastError(0)));
check(expectType<number>()(set_errno(0)));
// CDLL: _name may be null, lib[name]; func() bindings have read-only types.
check(expectType<string | null>()(libc._name));
void libc.__getitem__("strlen");
const fixedStrlen = libc.func("strlen", c_int64, [c_char_p]);
// @ts-expect-error restype of a func() binding is read-only
fixedStrlen.restype = c_double;
// c_void_p parameters take a JS string (passed as wchar_t*) and memory.
const takesVoidP = libc.func("strlen", c_int64, [c_void_p]);
void takesVoidP("text");
void takesVoidP(Buffer.alloc(1));
// c_char_p / c_wchar_p parameters reject integer addresses and booleans, as at runtime.
const takesCharP = libc.func("strlen", c_int64, [c_char_p]);
const takesWcharP = libc.func("wcslen", c_int64, [c_wchar_p]);
void takesCharP("text");
void takesCharP(Buffer.from("text\0"));
void takesWcharP("text");
void takesWcharP(null);
// @ts-expect-error a c_char_p parameter takes no number
void takesCharP(123);
// @ts-expect-error a c_char_p parameter takes no bigint
void takesCharP(123n);
// @ts-expect-error a c_char_p parameter takes no boolean
void takesCharP(true);
// @ts-expect-error a c_wchar_p parameter takes no number
void takesWcharP(42);
// A structure whose function-pointer field takes a pointer to a pointer to the
// structure itself (PKCS#11 CK_FUNCTION_LIST) does not make its own type circular.
interface FunctionListType {
  new (...args: [fn?: FieldInput<SelfTypes["FN"]>]): Structure<{}>;
}
interface SelfTypes {
  PP: PointerTypeDef<PointerTypeDef<FunctionListType>>;
  FN: FuncPtrFactory<typeof c_ulong, readonly [SelfTypes["PP"]]>;
}
type FieldInput<T> = T extends StructureClass ? 1 : T extends FuncPtrFactory<infer R, infer A> ? TypedFFIFunction<A, R> : 2;
declare const FunctionList: FunctionListType;
void new FunctionList();
void c_bool;

// Field writes follow the runtime setters (Python's field setfuncs).
class Inner extends Structure<{ a: typeof c_int32; b: typeof c_int32 }> {
  static _fields_ = [
    ["a", c_int32],
    ["b", c_int32],
  ] as const;
}
const IntCmp = CFUNCTYPE(c_int32, c_int32);
const InnerDef = struct({ a: c_int32, b: c_int32 });
const FieldDefs = struct({
  p: POINTER(c_int32),
  sp: POINTER(Inner),
  pp: POINTER(POINTER(c_int32)),
  fn: IntCmp,
  inner: InnerDef,
  innerClass: Inner,
  ints: array(c_int32, 3),
  chars: array(c_char, 8),
  wide: array(c_wchar, 4),
  inners: array(Inner, 2),
  bits: bitfield(c_int32, 4),
});
const fieldBuf = FieldDefs.create();
FieldDefs.set(fieldBuf, "p", pointer(new c_int32(1)));
FieldDefs.set(fieldBuf, "p", array(c_int32, 2)());
FieldDefs.set(fieldBuf, "p", null);
FieldDefs.set(fieldBuf, "sp", pointer(new Inner()));
FieldDefs.set(fieldBuf, "sp", new (POINTER(Inner))(new Inner()));
// @ts-expect-error a POINTER field takes no address
FieldDefs.set(fieldBuf, "p", 0x1000n);
// @ts-expect-error a POINTER field takes no raw memory
FieldDefs.set(fieldBuf, "p", Buffer.alloc(4));
// @ts-expect-error a POINTER field takes a pointer of its own type
FieldDefs.set(fieldBuf, "p", pointer(new Inner()));
FieldDefs.set(
  fieldBuf,
  "fn",
  IntCmp(() => 0),
);
FieldDefs.set(fieldBuf, "fn", IntCmp(0x1000n));
// @ts-expect-error a CFUNCTYPE field cannot be cleared with null (Python: TypeError)
FieldDefs.set(fieldBuf, "fn", null);
// @ts-expect-error a CFUNCTYPE field takes no address
FieldDefs.set(fieldBuf, "fn", 0x1000n);
FieldDefs.set(fieldBuf, "inner", { a: 1 });
FieldDefs.set(fieldBuf, "inner", [1, 2]);
FieldDefs.set(fieldBuf, "inner", InnerDef.create({ a: 1 }));
// @ts-expect-error unknown field of a nested definition
FieldDefs.set(fieldBuf, "inner", { zzz: 1 });
// @ts-expect-error a nested definition takes no number
FieldDefs.set(fieldBuf, "inner", 5);
FieldDefs.set(fieldBuf, "innerClass", new Inner(1, 2));
FieldDefs.set(fieldBuf, "innerClass", { a: 1 });
FieldDefs.set(fieldBuf, "innerClass", [1, 2]);
// @ts-expect-error a Structure field takes no raw memory (Python: expected Inner instance, got bytes)
FieldDefs.set(fieldBuf, "innerClass", Buffer.alloc(8));
// @ts-expect-error wrong value type for a field of a nested class
FieldDefs.set(fieldBuf, "innerClass", { a: "1" });
FieldDefs.set(fieldBuf, "ints", [1, 2, 3]);
FieldDefs.set(fieldBuf, "ints", array(c_int32, 3)(1, 2, 3));
// @ts-expect-error a numeric array field takes no raw memory
FieldDefs.set(fieldBuf, "ints", Buffer.alloc(12));
// @ts-expect-error numeric array elements are numbers
FieldDefs.set(fieldBuf, "ints", ["a"]);
FieldDefs.set(fieldBuf, "chars", "abc");
FieldDefs.set(fieldBuf, "chars", Buffer.from("abc"));
FieldDefs.set(fieldBuf, "chars", new Uint8Array([65, 66]));
// @ts-expect-error a c_char array field takes bytes, not a list (Python: expected bytes, list found)
FieldDefs.set(fieldBuf, "chars", ["a", "b"]);
// @ts-expect-error a c_char array field takes bytes, not other typed arrays
FieldDefs.set(fieldBuf, "chars", new Int16Array(2));
FieldDefs.set(fieldBuf, "wide", "ab");
// @ts-expect-error a c_wchar array field takes a string only
FieldDefs.set(fieldBuf, "wide", Buffer.from("ab"));
FieldDefs.set(fieldBuf, "inners", [new Inner(1, 2), { a: 3 }]);
FieldDefs.set(fieldBuf, "bits", 3);
FieldDefs.set(fieldBuf, "bits", 3n);
// @ts-expect-error bit fields take integers
FieldDefs.set(fieldBuf, "bits", "3");
// Array elements of structure type: instances, field values or positional values, not raw memory.
void array(Inner, 2)(new Inner(1, 2), { a: 3 }, [4, 5]);
// @ts-expect-error a structure element takes no raw memory
void array(Inner, 2)(Buffer.alloc(8));
// @ts-expect-error a pointer element takes no address
void array(POINTER(c_int32), 2)(0x1000n);
// @ts-expect-error a function-pointer element cannot be null
void array(IntCmp, 2)(null);
// writeValue with a struct() definition takes field values.
writeValue(Buffer.alloc(8), InnerDef, { a: 1 });
// p.contents: a pointer to a pointer takes a pointer of the pointee type, not null.
const pointerToPointer = new (POINTER(POINTER(c_int32)))();
pointerToPointer.contents = pointer(new c_int32(1));
// @ts-expect-error assigning null to the contents of a pointer to a pointer is a TypeError
pointerToPointer.contents = null;
// @ts-expect-error nor an address
pointerToPointer.contents = 0x1000n;
const pointerToInner = pointer(new Inner());
const innerPointer = new (POINTER(Inner))(new Inner());
innerPointer.contents = { a: 1 };
innerPointer.contents = new Inner(1, 2);
// @ts-expect-error a structure pointee takes no number
innerPointer.contents = 5;
// @ts-expect-error a structure pointee takes no raw memory
innerPointer.contents = Buffer.alloc(8);
void pointerToInner;
// Function parameters: POINTER(T) takes pointers, memory and instances, not addresses.
const takesIntP = libc.func("memset", c_void_p, [POINTER(c_int32), c_int32, c_int64]);
void takesIntP(pointer(new c_int32(1)), 0, 0);
void takesIntP(Buffer.alloc(4), 0, 0);
void takesIntP(new c_int32(1), 0, 0);
void takesIntP(byref(new c_int32(1)), 0, 0);
void takesIntP(array(c_int32, 2)(), 0, 0);
void takesIntP(null, 0, 0);
// @ts-expect-error a POINTER parameter takes no BigInt address (Python: expected LP_c_int32 instance instead of int)
void takesIntP(0x1000n, 0, 0);
// @ts-expect-error nor a pointer of another type
void takesIntP(pointer(new Inner()), 0, 0);
// CFUNCTYPE parameters take an instance of the prototype, not an address or null; struct() parameters field values or memory.
const takesFn = libc.func("memset", c_void_p, [IntCmp, c_int32, c_int64]);
void takesFn(
  IntCmp(() => 0),
  0,
  0,
);
void takesFn(cast(libc.abs, IntCmp), 0, 0);
// @ts-expect-error an address is not a function pointer argument (Python: expected CFunctionType instance instead of int)
void takesFn(0x1000n, 0, 0);
// @ts-expect-error nor null (Python: expected CFunctionType instance instead of NoneType)
void takesFn(null, 0, 0);
// @ts-expect-error a plain JavaScript function is not a function pointer argument
void takesFn(() => 0, 0, 0);
const takesInnerDef = libc.func("memset", c_void_p, [InnerDef, c_int32, c_int64]);
void takesInnerDef({ a: 1 }, 0, 0);
void takesInnerDef(InnerDef.create(), 0, 0);
// @ts-expect-error unknown field of a struct() parameter
void takesInnerDef({ zzz: 1 }, 0, 0);
// NULL function pointers (Python: P(), cast(None, P)).
check(expectType<bigint>()(IntCmp().address));
check(expectType<bigint>()(new IntCmp(0).address));
check(expectType<bigint>()(cast(null, IntCmp).address));
// @ts-expect-error P(null) is a TypeError, as in Python
void IntCmp(null);
// get_last_error / set_last_error: signed C int; set_* accept BigInt too.
check(expectType<number>()(set_last_error(0x80070005 | 0)));
check(expectType<number>()(set_errno(5n)));
check(expectType<number>()(new CDLL(null, { use_last_error: true }).get_last_error()));
void new CDLL(null, { handle: -1 });
// FunctionWrapper argtypes accept null (Python: None).
const wrapper: FunctionWrapper = libc.abs;
wrapper.argtypes = null;
wrapper.argtypes = [c_int32];

// A POINTER(POINTER(Structure)) takes pointer(pointer(s)): parameter, field, element.
class Leaf extends Structure<{ x: typeof c_int32 }> {
  static _fields_ = [["x", c_int32]] as const;
}
const LeafPP = POINTER(POINTER(Leaf));
const takesLeafPP = libc.func("echo", c_void_p, [LeafPP]);
void takesLeafPP(pointer(pointer(new Leaf(1))));
void takesLeafPP(pointer(new (POINTER(Leaf))(new Leaf(1))));
// A pointer to Leaf is an item of the parameter type, passed by reference (Python from_param).
void takesLeafPP(pointer(new Leaf(1)));
const LeafPPDef = struct({ pp: LeafPP });
LeafPPDef.set(LeafPPDef.create(), "pp", pointer(pointer(new Leaf(2))));
// @ts-expect-error a field takes no pointer of the item type (incompatible types, LP_Leaf instance instead of LP_LP_Leaf instance)
LeafPPDef.set(LeafPPDef.create(), "pp", pointer(new Leaf(2)));
void array(LeafPP, 1)(pointer(pointer(new Leaf(3))));
// @ts-expect-error nor an element
void array(LeafPP, 1)(pointer(new Leaf(3)));
const DefinedLeaf = defineStruct({ a: c_int32 });
void libc.func("echo", c_void_p, [POINTER(POINTER(DefinedLeaf))])(pointer(pointer(new DefinedLeaf())));
// Nested plain-object initializers use the input types of the nested fields.
const NestedInner = defineStruct({ a: c_int32, big: c_int64, b: array(c_double, 2) });
const NestedOuter = defineStruct({ inner: NestedInner, grid: array(array(c_int32, 2), 2) });
const NestedRec = struct({ x: c_int32, outer: NestedOuter });
const nestedRec = NestedRec.create({ x: 1, outer: { inner: { a: 1, big: 5 }, grid: [[1, 2]] } });
NestedRec.set(nestedRec, "outer", { inner: { big: 9n }, grid: [[4, 5]] });
void NestedOuter.create({ inner: { a: 3, big: 4 } });
void array(NestedOuter, 1)({ inner: { a: 2, big: 1 } });
// @ts-expect-error nested field values keep their types
NestedRec.create({ outer: { inner: { a: "1" } } });
// c_char_p takes c_char memory; c_wchar_p c_wchar memory and byref(c_wchar), but no bytes.
void takesCharP(pointer(new c_char("a")));
void takesCharP(byref(new c_char("a")));
void takesCharP(array(c_char, 3)("a"));
void takesCharP(new c_char_p("a"));
void takesWcharP(byref(new c_wchar("a")));
// @ts-expect-error a c_wchar_p parameter takes no reference to another type (Python: 'CArgObject' object cannot be interpreted as ctypes.c_wchar_p)
void takesWcharP(byref(new c_int32(1)));
// @ts-expect-error nor a reference to c_char
void takesWcharP(byref(new c_char("a")));
void takesVoidP(byref(new c_int32(1)));
void takesWcharP(array(c_wchar, 3)("a"));
void takesWcharP(pointer(new c_wchar("a")));
void takesWcharP(create_unicode_buffer(3));
void takesWcharP(new c_wchar_p("a"));
// @ts-expect-error a c_wchar_p parameter takes no bytes
void takesWcharP(Buffer.from("a"));
// @ts-expect-error a c_char_p parameter takes no c_void_p instance
void takesCharP(new c_void_p(5n));
// @ts-expect-error a c_wchar_p parameter takes no c_int32 instance
void takesWcharP(new c_int32(5));
// @ts-expect-error a c_char_p parameter takes no c_char instance (Python: 'c_char' object cannot be interpreted as ctypes.c_char_p)
void takesCharP(new c_char("a"));
// @ts-expect-error a c_wchar_p parameter takes no c_wchar instance
void takesWcharP(new c_wchar("a"));
// @ts-expect-error a c_wchar_p parameter takes no c_char_p instance
void takesWcharP(new c_char_p("a"));
// @ts-expect-error a c_char_p parameter takes no c_wchar_p instance
void takesCharP(new c_wchar_p("a"));
// @ts-expect-error a c_void_p parameter takes no numeric instance
void takesVoidP(new c_double(1));
// @ts-expect-error a c_void_p parameter takes no c_int64 instance
void takesVoidP(new c_int64(5n));
// @ts-expect-error a c_void_p parameter takes no c_char instance
void takesVoidP(new c_char("a"));
void takesVoidP(new c_char_p("a"));
void takesVoidP(new c_wchar_p("a"));
void takesVoidP(new c_void_p(5n));
class SubVoidP extends c_void_p {}
void takesVoidP(new SubVoidP(5n));
// @ts-expect-error the contents of a pointer to c_char is a c_char instance
void takesCharP(pointer(new c_char("a")).contents);
// @ts-expect-error a c_char_p parameter takes no pointer to c_int32
void takesCharP(pointer(new c_int32(1)));
// @ts-expect-error a c_wchar_p parameter takes no pointer to c_char
void takesWcharP(pointer(new c_char("a")));
void libc.func("echo", c_void_p, [POINTER(c_int32)])(pointer(new c_int32(1)));
check(expectType<number>()(pointer(new c_int32(1)).contents.value));
class TaggedInt extends c_int32 {
  twice(): number {
    return this.value * 2;
  }
}
check(expectType<number>()(pointer(new TaggedInt(1)).contents.twice()));
// alignment() takes C types and instances, not plain memory; sizeof() also takes memory.
void alignment(array(c_int32, 2)());
// @ts-expect-error alignment() of a Buffer is a TypeError
void alignment(Buffer.alloc(2));
// @ts-expect-error alignment() of a typed array is a TypeError
void alignment(new Int32Array(2));
void sizeof(Buffer.alloc(2));
// Library functions (attribute or __getitem__) are function pointers: sizeof(c_void_p).
void sizeof(libc.abs);
void alignment(libc.__getitem__("abs"));
// Field names the runtime reserves get no class-level descriptor.
const Reserved = defineStruct({ call: c_int32, then: c_int32, elementType: c_int32, bind: c_int32, valueOf: c_int32, plain: c_int32 });
check(expectType<CField>()(Reserved.plain));
check(expectType<number>()(new Reserved().then));
// @ts-expect-error `then` is not installed as a class attribute (await reads it)
void Reserved.then.offset;
// @ts-expect-error `elementType` is not installed as a class attribute
void Reserved.elementType.offset;
// struct() fields and elements of a struct() type take a create() result, not arbitrary memory.
const PlainDef = struct({ a: c_int32 });
const HolderDef = struct({ inner: PlainDef });
HolderDef.set(HolderDef.create(), "inner", PlainDef.create({ a: 1 }));
void array(PlainDef, 1)(PlainDef.create());
// @ts-expect-error a struct() field takes no arbitrary Buffer (Python: expected struct instance, got bytes)
HolderDef.set(HolderDef.create(), "inner", Buffer.alloc(4));
// @ts-expect-error nor an element
void array(PlainDef, 1)(Buffer.alloc(4));
// A structure passed by value takes an instance or field values, not memory or a positional array.
const takesPointByValue = libc.func("byValue", c_int32, [Point]);
void takesPointByValue(new Point(1, 2));
void takesPointByValue({ x: 1 });
// @ts-expect-error raw memory (Python: expected Point instance instead of bytes)
void takesPointByValue(Buffer.alloc(8));
// @ts-expect-error a positional array (Python: expected Point instance instead of list)
void takesPointByValue([1, 2]);
const takesLeafByValue = libc.func("byValue", c_int32, [Leaf]);
void takesLeafByValue({ x: 1 });
// @ts-expect-error raw memory
void takesLeafByValue(Buffer.alloc(4));
// Prototypes with a POINTER, CFUNCTYPE or aggregate restype make no callbacks (TypeError at runtime).
// @ts-expect-error invalid result type for callback function
void CFUNCTYPE(POINTER(c_int32))(() => null);
// @ts-expect-error invalid result type for callback function
void CFUNCTYPE(CFUNCTYPE(c_int32))(() => null as any);
// @ts-expect-error invalid result type for callback function
void CFUNCTYPE(Point)(() => new Point());
void CFUNCTYPE(POINTER(c_int32))(0x1000n);
// set_errno / set_last_error take booleans, as Python's (bool is an int).
check(expectType<number>()(set_errno(true)));
check(expectType<number>()(set_last_error(false)));
// Library item access: names and ordinals (Python lib[1]); __name__ of library attributes.
check(expectType<FunctionWrapper>()(libc.__getitem__(1)));
void libc.__getitem__(1n);
void libc.__getitem__(true);
// @ts-expect-error function name must be string, bytes object or integer
void libc.__getitem__({});
check(expectType<string | undefined>()(wrapper.__name__));
// create_unicode_buffer is a Buffer (like create_string_buffer): length counts bytes.
const wide = create_unicode_buffer("abc");
check(expectType<number>()(wide.length));
check(expectType<Buffer>()(wide.subarray(0, 2)));
check(expectType<string>()(wide.value));
void create_unicode_buffer("abc", null);
void create_string_buffer("abc", null);
// @ts-expect-error .value of a c_wchar array takes only a string
wide.value = Buffer.from("a");
// in_dll on prototypes, array and pointer types.
check(expectType<number>()(IntCmp.in_dll(libc, "global_cmp")(1)));
check(expectType<number>()(array(c_int32, 2).in_dll(libc, "global_pair")[1]));
check(expectType<PointerInstance<typeof c_int32>>()(POINTER(c_int32).in_dll(libc, "global_pointer")));
// POINTER(T).from_buffer / from_buffer_copy / from_address: the memory is the pointer slot.
check(expectType<PointerInstance<typeof c_int32>>()(POINTER(c_int32).from_buffer(Buffer.alloc(8))));
check(expectType<PointerInstance<typeof c_int32>>()(POINTER(c_int32).from_buffer_copy(Buffer.alloc(16), 8)));
check(expectType<PointerInstance<typeof c_int32>>()(POINTER(c_int32).from_address(0x1000n)));
// @ts-expect-error a POINTER(T).from_buffer offset is a Number or boolean
void POINTER(c_int32).from_buffer(Buffer.alloc(16), 8n);
// from_buffer offsets of scalars, arrays and structures accept BigInt and booleans (Python int).
void c_int32.from_buffer(Buffer.alloc(8), 4n);
void c_int32.from_buffer_copy(Buffer.alloc(8), true);
void array(c_int32, 1).from_buffer(Buffer.alloc(8), 4n);
void Point.from_buffer_copy(Buffer.alloc(16), 8n);
// @ts-expect-error an offset is an integer, not a string
void c_int32.from_buffer(Buffer.alloc(8), "4");
// string_at / wstring_at sizes and sources; memset values; memmove and cast take JS strings.
void string_at(Buffer.alloc(4), true);
void wstring_at("text", 2);
void memset(Buffer.alloc(4), 0x41n, 4);
void memset(Buffer.alloc(4), true, 1);
// @ts-expect-error memset takes an integer value (Python: 'str' object cannot be interpreted as an integer)
void memset(Buffer.alloc(4), "A", 1);
void memmove(create_unicode_buffer(4), "hi", 4);
// FormatError / WinError codes are C longs: Number, BigInt or boolean (Python int).
check(expectType<string>()(FormatError(5n)));
check(expectType<string>()(FormatError(true)));
check(expectType<number>()(WinError(5n).winerror));
check(expectType<number>()(WinError(null, "descr").winerror));
check(expectType<boolean>()(WinError(true).winerror));
// @ts-expect-error a Windows error code is an integer, not a string
void FormatError("5");
// @ts-expect-error nor a string for WinError
void WinError("5");
check(expectType<bigint | null>()(cast(-1, c_void_p).value));
void cast("text", c_wchar_p);
// Python ctypes.util: find_library and dllist().
check(expectType<string[]>()(util.dllist()));
check(expectType<string | null>()(util.find_library("c")));

// POINTER over array and function pointer types; LP() is typed with `new` (see PointerTypeDef).
const nullIntPointer = new (POINTER(c_int32))();
check(expectType<boolean>()(nullIntPointer.isNull));
check(expectType<number[]>()(nullIntPointer.slice(0, 2)));
void [POINTER(ARRAY(c_int32, 3)), POINTER(CFUNCTYPE(c_int32, c_int32))];
// LibraryLoader is callable without `new`, as Python's class.
void LibraryLoader(CDLL).LoadLibrary;
// A slice of POINTER(c_char) / POINTER(c_wchar) is a string (Python: bytes / str).
check(expectType<string>()(new (POINTER(c_char))().slice(0, 2)));
check(expectType<string>()(new (POINTER(c_wchar))().slice(0, 2)));
// sizeof / alignment of an Array subclass.
class IntTriple extends CTypesArray {
  static _type_ = c_int32;
  static _length_ = 3;
}
check(expectType<number>()(sizeof(IntTriple)));
check(expectType<number>()(alignment(IntTriple)));

// Node-specific callback() / threadSafeCallback() accept by-value Structure / StructDef returns,
// while CFUNCTYPE(Point) keeps rejecting them for CPython parity (tested above).
void callback(() => new Point(1, 2), Point, []);
void callback(() => ({ x: 1, y: 2 }), Point, []);
void threadSafeCallback(() => new Point(1, 2), Point, []);
const nativeCallbackResult = new StructType().addField("x", CType.INT32);
void callback(() => nativeCallbackResult.create({ x: 7 }), nativeCallbackResult);
void threadSafeCallback(() => new DataView(new ArrayBuffer(4)), nativeCallbackResult);
void CFUNCTYPE(nativeCallbackResult)(0n);
// @ts-expect-error raw descriptors are not Python-compatible JS callback results either
CFUNCTYPE(nativeCallbackResult)(() => Buffer.alloc(4));
check(expectType<number>()(getCallbackPoolStats().capacity));

// FFIType (including StructType) is assignable to FieldSpec, so generic Structure
// subclasses typed with FFIType _fields_ entries extend Structure cleanly.
class DynamicFieldsStructure extends Structure<{}> {
  static _fields_: readonly [string, FFIType][] = [["nested", nativeCallbackResult]];
}
void DynamicFieldsStructure;
