import { LRUCache } from "../../utils/cache.js";
import { mirrorsActive } from "../../memory/mirror.js";
import { POINTER_SIZE } from "../../native/abi-constants.js";
import { isScalarSubclass, scalarInstanceInfo, scalarPicUnboxers, typedExtraCode } from "../../cdata/scalars/scalar-protocol.js";
import { BigInt64, Compile, Float32, Float64, Int32, Uint32, apply, byteIndex, ctypesScalarFastCondition, scalarSlotStore } from "./codegen-utils.js";

const kMaxPicVariants = 4;
const programs = new LRUCache(128);
let nativeCompileExtraPic;
let nativeCType;

export function initExtraPic(native) {
  if (typeof native.compileExtraPic === "function" && native.CType !== undefined) {
    nativeCompileExtraPic = (ffiFunc, extraTypes, wordPairMask) => native.compileExtraPic(ffiFunc, extraTypes, wordPairMask);
    nativeCType = native.CType;
  }
}

function matchesFixedScalar(method, val) {
  switch (method) {
    case "Float32":
    case "Float64":
      return typeof val === "number";
    case "Bool":
      return typeof val === "boolean";
    case "Int8":
    case "Uint8":
    case "Int16":
    case "Uint16":
    case "Int32":
      return typeof val === "number" && (val | 0) === val;
    case "Uint32":
      return typeof val === "number" && ((val >>> 0) === val || (val | 0) === val);
    case "Int64":
    case "Uint64":
      return (typeof val === "number" && (val | 0) === val) || typeof val === "bigint";
    default:
      return false;
  }
}

function buildPicSource(arity, fixedSpecs, variants, totalBytes, baseOffset) {
  let maxArgc = arity;
  for (let v = 0; v < variants.length; v++) {
    if (variants[v].argc > maxArgc) maxArgc = variants[v].argc;
  }
  let argsList = "";
  for (let i = 0; i < maxArgc; i++) {
    argsList += `${i ? "," : ""}a${i}`;
  }

  let fixedGuard = "";
  let fixedStores = "";
  for (let i = 0; i < arity; i++) {
    const spec = fixedSpecs[i];
    const off = byteIndex(baseOffset + 16 + i * 16, totalBytes);
    byteIndex(off + 8, totalBytes);
    if (spec.voidPtr) {
      fixedGuard += ` && (a${i} === null || a${i} === undefined || typeof a${i} === "bigint")`;
      fixedStores += `b64[${off >>> 3}] = typeof a${i} === "bigint" ? a${i} : 0n;\n`;
    } else {
      fixedGuard += ` && (${ctypesScalarFastCondition(spec.method, `a${i}`)})`;
      fixedStores += `${scalarSlotStore(spec.method, off, totalBytes, `a${i}`)}\n`;
    }
  }

  let blocks = "";
  for (let v = 0; v < variants.length; v++) {
    const variant = variants[v];
    let primGuard = `len === ${variant.argc}${fixedGuard}`;
    let boxChecks = "";
    let boxStmts = "";
    let primStores = fixedStores;
    for (let j = 0; j < variant.extras.length; j++) {
      const i = arity + j;
      const e = variant.extras[j];
      const off = byteIndex(baseOffset + 16 + i * 16, totalBytes);
      byteIndex(off + 8, totalBytes);
      const w0 = off >>> 2;
      const infExpr = e.infoIdx >= 0 && e.infoIdx < 4 ? `inf${e.infoIdx}` : `infos[${e.infoIdx}]`;
      switch (e.tag) {
        case "i32":
          primGuard += ` && (typeof a${i} === "number" && (a${i} | 0) === a${i})`;
          primStores += `u32[${w0}] = a${i};\n`;
          break;
        case "bool":
          primGuard += ` && typeof a${i} === "boolean"`;
          primStores += `u32[${w0}] = a${i} ? 1 : 0;\n`;
          break;
        case "nullp":
          primGuard += ` && (a${i} === null || a${i} === undefined)`;
          primStores += `b64[${off >>> 3}] = 0n;\n`;
          break;
        case "box8":
          boxChecks += `${boxChecks ? " || " : ""}!unbox8(a${i}, ${infExpr}, i32, ${w0})`;
          break;
        case "box4":
          boxChecks += `${boxChecks ? " || " : ""}!unbox4(a${i}, ${infExpr}, i32, ${w0})`;
          break;
        case "box4f2d":
          boxStmts += `if (!unbox4(a${i}, ${infExpr}, i32, ${w0})) break v${v};\nf64[${off >>> 3}] = f32[${w0}];\n`;
          break;
        case "box2s":
          boxStmts += `const t${v}_${j} = unbox2(a${i}, ${infExpr}); if (t${v}_${j} < 0) break v${v};\ni32[${w0}] = (t${v}_${j} << 16) >> 16;\n`;
          break;
        case "box2u":
          boxStmts += `const t${v}_${j} = unbox2(a${i}, ${infExpr}); if (t${v}_${j} < 0) break v${v};\nu32[${w0}] = t${v}_${j};\n`;
          break;
        case "box1s":
          boxStmts += `const t${v}_${j} = unbox1(a${i}, ${infExpr}); if (t${v}_${j} < 0) break v${v};\ni32[${w0}] = (t${v}_${j} << 24) >> 24;\n`;
          break;
        case "box1u":
          boxStmts += `const t${v}_${j} = unbox1(a${i}, ${infExpr}); if (t${v}_${j} < 0) break v${v};\nu32[${w0}] = t${v}_${j};\n`;
          break;
        default:
          throw new TypeError("Unsupported extra PIC operand");
      }
    }
    const boxGuard = boxChecks ? `if (${boxChecks}) break v${v};\n` : "";
    blocks += `v${v}: { if (${primGuard}) {\n${boxGuard}${boxStmts}${primStores}return inv${v}();\n} }\n`;
  }

  return (
    `function (${argsList}) { const len = arguments.length; ` +
    `if (callState.errcheck !== null || u32[0] !== 0 || (scope !== null && scope.closed)) return apply(jsCall, this, arguments); ` +
    `${blocks}return apply(miss, this, arguments); }`
  );
}

export function createExtraPicDispatcher(ffiFunc, converters, convertResult, callState, jsCall) {
  if (mirrorsActive || nativeCompileExtraPic === undefined || nativeCType === undefined || POINTER_SIZE !== 8) return undefined;
  if (convertResult !== undefined) return undefined;
  const unboxers = scalarPicUnboxers();
  if (unboxers === undefined) return undefined;
  const arity = converters.length;
  if (arity >= 32) return undefined;

  const fixedSpecs = new Array(arity);
  for (let i = 0; i < arity; i++) {
    const c = converters[i];
    if (c.numericMethod !== undefined) {
      fixedSpecs[i] = { voidPtr: false, method: c.numericMethod };
    } else if (c.passesPlainView === true) {
      fixedSpecs[i] = { voidPtr: true, method: "" };
    } else {
      return undefined;
    }
  }

  const C = nativeCType;
  const { canUnbox, unbox1, unbox2, unbox4, unbox8 } = unboxers;
  const variants = [];
  const variantKeys = new Set();
  const infos = [];
  const invokers = [null, null, null, null];
  let storage = null;
  let totalBytes = 0;
  let baseOffset = 0;
  let u32 = null;
  let i32 = null;
  let b64 = null;
  let f32 = null;
  let f64 = null;
  let scope = null;
  let permanentlyDisabled = false;

  function internInfo(info) {
    let idx = infos.indexOf(info);
    if (idx === -1) {
      idx = infos.length;
      infos.push(info);
    }
    return idx;
  }

  function classifyCall(args) {
    const argc = args.length;
    if (argc <= arity || argc > 32) return null;
    for (let i = 0; i < arity; i++) {
      const spec = fixedSpecs[i];
      const a = args[i];
      if (spec.voidPtr) {
        if (a !== null && a !== undefined && typeof a !== "bigint") return null;
      } else if (!matchesFixedScalar(spec.method, a)) {
        return null;
      }
    }

    const numExtra = argc - arity;
    const extras = new Array(numExtra);
    const extraCTypes = new Array(numExtra);
    let wordPairMask = 0;
    let key = `${argc}:`;

    for (let j = 0; j < numExtra; j++) {
      const i = arity + j;
      const a = args[i];
      if (typeof a === "number") {
        if ((a | 0) !== a) return null;
        extras[j] = { tag: "i32", infoIdx: -1 };
        extraCTypes[j] = C.INT32;
        key += "i,";
      } else if (typeof a === "boolean") {
        extras[j] = { tag: "bool", infoIdx: -1 };
        extraCTypes[j] = C.INT32;
        key += "b,";
      } else if (a === null || a === undefined) {
        extras[j] = { tag: "nullp", infoIdx: -1 };
        extraCTypes[j] = C.POINTER;
        key += "p,";
      } else if (typeof a === "object") {
        const info = scalarInstanceInfo(a);
        if (info === undefined || info.swapped || info.pointer || isScalarSubclass(info.type) || info.type._isVariantBool === true) {
          return null;
        }
        const boxKind = typedExtraCode(info);
        if (boxKind === 0 || !canUnbox(a, info)) return null;
        const boxSize = info.size;
        let ctype = boxKind;
        if (arity > 0) {
          if (boxKind === C.FLOAT) {
            ctype = C.DOUBLE;
          } else if (boxKind === C.BOOL || boxKind === C.INT8 || boxKind === C.UINT8 || boxKind === C.CHAR || boxKind === C.INT16 || boxKind === C.UINT16 || boxKind === C.WCHAR) {
            ctype = C.INT32;
          }
        }
        let tag;
        if (boxSize === 8) {
          tag = "box8";
          wordPairMask |= 1 << i;
        } else if (boxSize === 4) {
          tag = boxKind === C.FLOAT && arity > 0 ? "box4f2d" : "box4";
        } else if (boxSize === 2) {
          tag = boxKind === C.INT16 ? "box2s" : "box2u";
        } else if (boxSize === 1) {
          tag = boxKind === C.INT8 ? "box1s" : "box1u";
        } else {
          return null;
        }
        const infoIdx = internInfo(info);
        extras[j] = { tag, infoIdx };
        extraCTypes[j] = ctype;
        key += `${tag}@${infoIdx},`;
      } else {
        return null;
      }
    }

    if (variantKeys.has(key)) return null;
    return { argc, extras, extraCTypes, wordPairMask: wordPairMask >>> 0, key };
  }

  let activePic = null;

  function miss() {
    if (
      permanentlyDisabled ||
      variants.length >= kMaxPicVariants ||
      arguments.length <= arity ||
      callState.errcheck !== null ||
      (u32 !== null && u32[0] !== 0) ||
      (scope !== null && scope.closed)
    ) {
      return apply(jsCall, this, arguments);
    }

    const candidate = classifyCall(arguments);
    if (candidate === null) {
      return apply(jsCall, this, arguments);
    }

    const bundle = nativeCompileExtraPic(ffiFunc, candidate.extraCTypes, candidate.wordPairMask);
    if (bundle === undefined) {
      if (variants.length === 0) permanentlyDisabled = true;
      return apply(jsCall, this, arguments);
    }

    if (storage === null) {
      storage = bundle.storage;
      totalBytes = byteIndex(bundle.totalBytes, 65536);
      baseOffset = byteIndex(bundle.baseOffset, totalBytes);
      if ((totalBytes & 7) !== 0 || (baseOffset & 15) !== 0) {
        permanentlyDisabled = true;
        return apply(jsCall, this, arguments);
      }
      u32 = new Uint32(storage);
      i32 = new Int32(storage);
      scope = bundle.scope;
    }

    const slot = variants.length;
    invokers[slot] = bundle.invoke;
    variants.push({ argc: candidate.argc, extras: candidate.extras });
    variantKeys.add(candidate.key);

    const fnSource = buildPicSource(arity, fixedSpecs, variants, totalBytes, baseOffset);
    let build = programs.get(fnSource);
    if (!build) {
      try {
        build = Compile(
          "u32",
          "i32",
          "b64",
          "f32",
          "f64",
          "apply",
          "callState",
          "scope",
          "jsCall",
          "miss",
          "infos",
          "inf0",
          "inf1",
          "inf2",
          "inf3",
          "unbox1",
          "unbox2",
          "unbox4",
          "unbox8",
          "inv0",
          "inv1",
          "inv2",
          "inv3",
          `"use strict"; return ${fnSource};`,
        );
      } catch (error) {
        if (error instanceof EvalError) {
          permanentlyDisabled = true;
          return apply(jsCall, this, arguments);
        }
        throw error;
      }
      programs.set(fnSource, build);
    }

    if (b64 === null && fnSource.includes("b64[")) b64 = new BigInt64(storage);
    if (f32 === null && fnSource.includes("f32[")) f32 = new Float32(storage);
    if (f64 === null && fnSource.includes("f64[")) f64 = new Float64(storage);

    const nextMiss = variants.length >= kMaxPicVariants ? jsCall : miss;
    activePic = build(
      u32,
      i32,
      b64,
      f32,
      f64,
      apply,
      callState,
      scope,
      jsCall,
      nextMiss,
      infos,
      infos[0],
      infos[1],
      infos[2],
      infos[3],
      unbox1,
      unbox2,
      unbox4,
      unbox8,
      invokers[0],
      invokers[1],
      invokers[2],
      invokers[3],
    );
    box.target = activePic;
    if (box.onUpdate !== null) box.onUpdate(activePic);
    return apply(activePic, this, arguments);
  }

  const box = {
    target: miss,
    onUpdate: null,
  };
  return box;
}

export function wrapEntryWithExtraPic(baseFn, arity, picBox, entryName) {
  let target = picBox.target;
  picBox.onUpdate = (next) => {
    target = next;
  };
  let wrapped;
  switch (arity) {
    case 0:
      wrapped = function () {
        return arguments.length === 0 ? baseFn() : apply(target, this, arguments);
      };
      break;
    case 1:
      wrapped = function (a0) {
        return arguments.length === 1 ? baseFn(a0) : apply(arguments.length > 1 ? target : baseFn, this, arguments);
      };
      break;
    case 2:
      wrapped = function (a0, a1) {
        return arguments.length === 2 ? baseFn(a0, a1) : apply(arguments.length > 2 ? target : baseFn, this, arguments);
      };
      break;
    default:
      wrapped = function () {
        return apply(arguments.length > arity ? target : baseFn, this, arguments);
      };
      break;
  }
  if (typeof entryName === "string" && wrapped.name !== entryName) {
    Object.defineProperty(wrapped, "name", { value: entryName, configurable: true });
  }
  return wrapped;
}
