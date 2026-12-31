import { LRUCache } from "../../utils/cache.js";
import { ArgumentError } from "../../protocol/errors.js";
import { activeOwnerStack } from "../../protocol/parameters.js";
import { structClass as kStructClass, structLayout as kStructLayout } from "../../protocol/brands.js";
import { AggregateBytes } from "../../cdata/aggregates/aggregate-bytes.js";
import { mirrorsActive } from "../../memory/mirror.js";
import {
  Compile,
  View,
  Bytes,
  Int8,
  Int16,
  Uint16,
  Int32,
  Uint32,
  BigInt64,
  Float32,
  Float64,
  isView,
  apply,
  hasOwn,
  objectPrototype,
  objectPropKey,
  propReadExpr,
  byteIndex,
  fieldByteSize,
  fieldZeroStore,
  fieldReadExpr,
  ctypesScalarFastCondition,
  scalarSlotStore,
  computeStructZeroPlan,
  makeNumericMethodTable,
} from "./codegen-utils.js";

const bufferFrom = Buffer.from;
const allocBytes = (size) => new AggregateBytes(size);
const programs = new LRUCache(128);
let nativeInitNumericCall;

export function initStructCall(native) {
  if (typeof native.initNumericCall === "function") {
    nativeInitNumericCall = (ffiFunc) => native.initNumericCall(ffiFunc);
  }
}

function fieldFastWrite(method, absOff, local, argIdx, fieldIdx) {
  switch (method) {
    case "Float32": {
      const store = (absOff & 3) === 0 ? `f32[${absOff >>> 2}] = ${local};` : `view.setFloat32(${absOff}, ${local}, true);`;
      return `if (typeof ${local} === "number") { ${store} } else { slowField(${argIdx}, ${fieldIdx}, ${local}); }\n`;
    }
    case "Float64": {
      const store = (absOff & 7) === 0 ? `f64[${absOff >>> 3}] = ${local};` : `view.setFloat64(${absOff}, ${local}, true);`;
      return `if (typeof ${local} === "number") { ${store} } else { slowField(${argIdx}, ${fieldIdx}, ${local}); }\n`;
    }
    case "Bool":
      return `if (typeof ${local} === "boolean") { u8[${absOff}] = ${local} ? 1 : 0; } else { slowField(${argIdx}, ${fieldIdx}, ${local}); }\n`;
    case "Int8":
      return `if (typeof ${local} === "number" && (${local} | 0) === ${local}) { i8[${absOff}] = ${local}; } else { slowField(${argIdx}, ${fieldIdx}, ${local}); }\n`;
    case "Uint8":
      return `if (typeof ${local} === "number" && (${local} | 0) === ${local}) { u8[${absOff}] = ${local}; } else { slowField(${argIdx}, ${fieldIdx}, ${local}); }\n`;
    case "Int16": {
      const store = (absOff & 1) === 0 ? `i16[${absOff >>> 1}] = ${local};` : `view.setInt16(${absOff}, ${local}, true);`;
      return `if (typeof ${local} === "number" && (${local} | 0) === ${local}) { ${store} } else { slowField(${argIdx}, ${fieldIdx}, ${local}); }\n`;
    }
    case "Uint16": {
      const store = (absOff & 1) === 0 ? `u16[${absOff >>> 1}] = ${local};` : `view.setUint16(${absOff}, ${local}, true);`;
      return `if (typeof ${local} === "number" && (${local} | 0) === ${local}) { ${store} } else { slowField(${argIdx}, ${fieldIdx}, ${local}); }\n`;
    }
    case "Int32": {
      const store = (absOff & 3) === 0 ? `i32[${absOff >>> 2}] = ${local};` : `view.setInt32(${absOff}, ${local}, true);`;
      return `if (typeof ${local} === "number" && (${local} | 0) === ${local}) { ${store} } else { slowField(${argIdx}, ${fieldIdx}, ${local}); }\n`;
    }
    case "Uint32": {
      const store = (absOff & 3) === 0 ? `u32[${absOff >>> 2}] = ${local};` : `view.setUint32(${absOff}, ${local}, true);`;
      return `if (typeof ${local} === "number" && (${local} >>> 0) === ${local}) { ${store} } else { slowField(${argIdx}, ${fieldIdx}, ${local}); }\n`;
    }
    default:
      throw new TypeError("Unsupported struct field kind");
  }
}

function wrapCtypesArgError(index, error) {
  if (error instanceof ArgumentError) return error;
  let name = "Error";
  let msg = "unknown error";
  if (error !== null && (typeof error === "object" || typeof error === "function")) {
    try {
      name = error.name ?? "Error";
    } catch {}
    try {
      msg = error.message ?? String(error);
    } catch {}
  } else if (typeof error === "symbol") {
    try {
      msg = Symbol.prototype.toString.call(error);
    } catch {
      msg = "Symbol";
    }
  } else {
    try {
      msg = String(error);
    } catch {}
  }
  return new ArgumentError(`argument ${index + 1}: ${name}: ${msg}`, { cause: error });
}

export function buildCtypesStructEntry(ffiFunc, converters, retCodec, callState, jsCall, extraPic = null) {
  if (mirrorsActive || nativeInitNumericCall === undefined || converters.length > 32) return undefined;
  let CType = retCodec?.CType;
  let hasStruct = retCodec !== null;
  for (let i = 0; i < converters.length; i++) {
    const c = converters[i];
    if (c.structCodec !== undefined) {
      hasStruct = true;
      CType ??= c.structCodec.CType;
    } else if (c.numericMethod !== undefined) {
      CType ??= c.CType;
    } else {
      return undefined;
    }
  }
  if ((!hasStruct && converters.length < 3) || CType === undefined) return undefined;

  const bundle = nativeInitNumericCall(ffiFunc);
  if (bundle === undefined) return undefined;

  const { storage, totalBytes: rawTotalBytes, invoke, slowArg: nativeSlowArg, retOffset, argOffsets, scope } = bundle;
  const totalBytes = byteIndex(rawTotalBytes, 65536);
  if ((totalBytes & 7) !== 0) return undefined;

  const methods = hasStruct ? makeNumericMethodTable(CType) : null;

  const arity = byteIndex(converters.length, 32);
  const defs = [];
  const classes = [];
  const argSlices = new Array(arity).fill(null);
  const argWriters = new Array(arity).fill(null);

  let argsList = "";
  let preChecks = `arguments.length !== ${arity} || callState.errcheck !== null || u32[0] !== 0 || (scope !== null && scope.closed)`;
  let firstStructIdx = -1;

  for (let i = 0; i < arity; i++) {
    argsList += `${i ? "," : ""}a${i}`;
    const c = converters[i];
    if (c.structCodec !== undefined) {
      if (firstStructIdx === -1) firstStructIdx = i;
      const sc = c.structCodec;
      defs.push(sc.def);
      classes.push(sc.declaredClass ?? null);
      const argOff = byteIndex(argOffsets[i], totalBytes);
      const argSize = byteIndex(sc.size, totalBytes);
      byteIndex(argOff + argSize, totalBytes);
      argSlices[i] = bufferFrom(storage, argOff, argSize);
      argWriters[i] = sc.fields.map((f) => f.writer);
    }
  }

  // Scalar args preceding the first struct arg (or all args when 0 struct args)
  // and the instance/plain-object check on the first struct arg are side-effect-free: bail to jsCall directly!
  const scalarLimit = firstStructIdx === -1 ? arity : firstStructIdx;
  for (let i = 0; i < scalarLimit; i++) {
    const method = converters[i].numericMethod;
    preChecks += ` || !(${ctypesScalarFastCondition(method, `a${i}`)})`;
  }
  if (firstStructIdx !== -1) {
    const fa = `a${firstStructIdx}`;
    const firstSc = converters[firstStructIdx].structCodec;
    if (firstSc.declaredClass !== undefined) {
      preChecks += ` || !(${fa} !== null && typeof ${fa} === "object" && ${fa}[kStructClass] === classes[0])`;
    } else {
      preChecks += ` || !(${fa} !== null && typeof ${fa} === "object" && (${fa}[kStructLayout] === defs[0] || (Object.getPrototypeOf(${fa}) === proto && !("_buffer" in ${fa}) && !("_as_parameter_" in ${fa}))))`;
    }
  }

  const needsTailSlow = firstStructIdx !== -1;
  let deferredDecls = "";
  let deferredCopies = "";
  let body = "";
  let localCounter = 0;

  for (let i = 0; i < scalarLimit; i++) {
    const method = converters[i].numericMethod;
    body += `${scalarSlotStore(method, argOffsets[i], totalBytes, `a${i}`)}\n`;
  }

  if (firstStructIdx !== -1) {
    let structIdxCounter = 0;
    for (let i = firstStructIdx; i < arity; i++) {
      const c = converters[i];
      const arg = `a${i}`;
      const argOff = byteIndex(argOffsets[i], totalBytes);
      body += `pos = ${i};\n`;
      if (c.structCodec !== undefined) {
        const sc = c.structCodec;
        const sIdx = structIdxCounter++;
        const argSize = byteIndex(sc.size, totalBytes);
        const pointerSize = sc.pointerSize ?? 8;
        const bVar = `b${localCounter++}`;
        const lVar = `l${localCounter++}`;
        const probeBound = argSize > 0 ? ` && ${bVar}[${argSize - 1}] !== undefined` : "";
        let copyInstanceBytes;
        if (i === arity - 1 || argSize > pointerSize) {
          copyInstanceBytes =
            `const ${bVar} = ${arg}._buffer;\n` +
            `if (isView(${bVar}) && ${bVar} instanceof Bytes${probeBound}) {\n` +
            `const ${lVar} = ${bVar}.byteLength;\n` +
            `if (${lVar} === ${argSize}) {\nu8.set(${bVar}, ${argOff});\n} ` +
            `else if (${lVar} > ${argSize}) {\nu8.set(${bVar}.subarray(0, ${argSize}), ${argOff});\n} ` +
            `else {\nowners = slowArg(${i}, ${arg}, owners);\n}\n` +
            `} else {\nowners = slowArg(${i}, ${arg}, owners);\n}\n`;
        } else {
          const dVar = `d${i}`;
          const dlVar = `dl${i}`;
          const deferredProbe = argSize > 0 ? ` && ${dVar}[${argSize - 1}] !== undefined` : "";
          deferredDecls += `let ${dVar} = null; `;
          copyInstanceBytes =
            `const ${bVar} = ${arg}._buffer;\n` +
            `if (isView(${bVar}) && ${bVar} instanceof Bytes && ${bVar}.byteLength >= ${argSize}${probeBound}) {\n${dVar} = ${bVar};\n} ` +
            `else {\nowners = slowArg(${i}, ${arg}, owners);\n}\n`;
          deferredCopies +=
            `if (${dVar} !== null) {\n` +
            `pos = ${i};\n` +
            `const ${dlVar} = ${dVar}.byteLength;\n` +
            `if (${dlVar} === ${argSize}${deferredProbe}) {\nu8.set(${dVar}, ${argOff});\n} ` +
            `else if (${dlVar} > ${argSize}${deferredProbe}) {\nu8.set(${dVar}.subarray(0, ${argSize}), ${argOff});\n} ` +
            `else {\nowners = slowArg(${i}, ${arg}, owners);\n}\n` +
            `}\n`;
        }
        if (sc.declaredClass !== undefined) {
          if (i === firstStructIdx) {
            body += copyInstanceBytes;
          } else {
            body += `if (${arg} !== null && typeof ${arg} === "object" && ${arg}[kStructClass] === classes[${sIdx}]) {\n${copyInstanceBytes}} else {\nowners = slowArg(${i}, ${arg}, owners);\n}\n`;
          }
        } else {
          const { upfrontZeros, zeroMissingFields } = computeStructZeroPlan(sc, argOff, argSize, methods);
          let structWrite = upfrontZeros;
          for (let fIdx = 0; fIdx < sc.fields.length; fIdx++) {
            const f = sc.fields[fIdx];
            const absOff = byteIndex(argOff + f.offset, totalBytes);
            const method = methods[f.kind];
            const v = `v${localCounter++}`;
            const readProp = propReadExpr(arg, f.name);
            const elseZero = zeroMissingFields ? ` else {\n${fieldZeroStore(method, absOff, true)}\n}` : "";
            structWrite += `const ${v} = ${readProp};\nif (${v} !== undefined) {\n${fieldFastWrite(method, absOff, v, i, fIdx)}}${elseZero}\n`;
          }
          if (i === firstStructIdx) {
            body += `if (${arg}[kStructLayout] === defs[0]) {\n${copyInstanceBytes}} else {\n${structWrite}}\n`;
          } else {
            const plainGuard = `Object.getPrototypeOf(${arg}) === proto && !("_buffer" in ${arg}) && !("_as_parameter_" in ${arg})`;
            body +=
              `if (${arg} !== null && typeof ${arg} === "object") {\n` +
              `if (${arg}[kStructLayout] === defs[${sIdx}]) {\n${copyInstanceBytes}} ` +
              `else if (${plainGuard}) {\n${structWrite}} ` +
              `else {\nowners = slowArg(${i}, ${arg}, owners);\n}\n` +
              `} else {\nowners = slowArg(${i}, ${arg}, owners);\n}\n`;
          }
        }
      } else {
        const method = converters[i].numericMethod;
        body += `if (${ctypesScalarFastCondition(method, arg)}) {\n${scalarSlotStore(method, argOffsets[i], totalBytes, arg)}\n} else {\nowners = slowArg(${i}, ${arg}, owners);\n}\n`;
      }
    }
  }

  const bailStmt =
    extraPic !== null
      ? `{ if (arguments.length > ${arity}) return apply(extraPic.target, this, arguments); return apply(jsCall, this, arguments); }`
      : `return apply(jsCall, this, arguments);`;
  let materializeReturn = null;
  let fastStructReturn = false;
  let fnSource;
  if (!hasStruct) {
    fnSource = `function (${argsList}) { if (${preChecks}) ${bailStmt} ${body}return invoke(); }`;
  } else {
    let directProps = null;
    if (!needsTailSlow && retCodec !== null && retCodec.materialize === undefined) {
      const retOff = byteIndex(retOffset, totalBytes);
      const retSize = byteIndex(retCodec.size, totalBytes);
      byteIndex(retOff + retSize, totalBytes);
      let props = "";
      for (let fIdx = 0; fIdx < retCodec.fields.length; fIdx++) {
        const f = retCodec.fields[fIdx];
        const prop = objectPropKey(f.name);
        const method = methods[f.kind];
        const absOff = byteIndex(retOff + f.offset, totalBytes);
        const expr = fieldReadExpr(method, absOff, true);
        props += `${prop}:${expr},`;
      }
      if (!props.includes("view.")) {
        directProps = props;
      }
    }

    if (directProps !== null) {
      fastStructReturn = true;
      fnSource = `function (${argsList}) { if (${preChecks}) ${bailStmt} ${body}invoke(); return {${directProps}}; }`;
    } else {
      body += deferredCopies;
      body += "pos = -1;\n";
      if (needsTailSlow) {
        body += "if (owners !== null) { if (owners.length > 0) { pushed = true; activeOwnerStack.push(owners); } checkMem(owners, false); }\n";
      }

      const ownerDecls = `${needsTailSlow ? "let owners = null, pushed = false; " : ""}${deferredDecls}`;
      const popOwners = needsTailSlow ? "if (pushed) { pushed = false; activeOwnerStack.pop(); }\nif (owners !== null) checkMem(owners, true);\n" : "";
      const leaveScope = "if (scope !== null) scope.active = prev;\n";
      let retDecl = "";
      let afterTry = "";
      if (retCodec === null) {
        retDecl = "let res; ";
        body += "res = invoke();\n";
        afterTry = `${popOwners}${leaveScope}u32[0] &= ~1; return res;`;
      } else {
        const retOff = byteIndex(retOffset, totalBytes);
        const retSize = byteIndex(retCodec.size, totalBytes);
        byteIndex(retOff + retSize, totalBytes);
        if (retCodec.materialize !== undefined) {
          materializeReturn = retCodec.materialize;
          let copyBytes = "";
          for (let b = 0; b < retSize; b++) copyBytes += `copy[${b}] = u8[${retOff + b}];`;
          retDecl = "let res; ";
          body += `invoke();\n${popOwners}const copy = allocBytes(${retSize});\n${copyBytes}\nres = materializeReturn(copy);\n`;
          afterTry = `${leaveScope}u32[0] &= ~1; return res;`;
        } else {
          let props = "";
          for (let fIdx = 0; fIdx < retCodec.fields.length; fIdx++) {
            const f = retCodec.fields[fIdx];
            const prop = objectPropKey(f.name);
            const method = methods[f.kind];
            const absOff = byteIndex(retOff + f.offset, totalBytes);
            const expr = fieldReadExpr(method, absOff, true);
            props += `${prop}:${expr},`;
          }
          body += "invoke();\n";
          afterTry = `${popOwners}${leaveScope}u32[0] &= ~1; return {${props}};`;
        }
      }

      const enterScope = "u32[0] = 1; let prev = false; if (scope !== null) { prev = scope.active; scope.active = true; }";
      const catchCleanup = `${needsTailSlow ? "if (pushed) activeOwnerStack.pop(); " : ""}if (scope !== null) scope.active = prev; u32[0] &= ~1; `;
      fnSource =
        `function (${argsList}) { if (${preChecks}) ${bailStmt} ${enterScope} ${ownerDecls}${retDecl}let pos = 0; ` +
        `try { ${body} } catch (error) { ${catchCleanup}if (pos >= 0) throw wrapError(pos, error); throw error; } ${afterTry} }`;
    }
  }

  let build = programs.get(fnSource);
  if (!build) {
    try {
      build = Compile(
        "view",
        "u8",
        "i8",
        "u16",
        "i16",
        "u32",
        "i32",
        "b64",
        "f32",
        "f64",
        "Bytes",
        "isView",
        "allocBytes",
        "materializeReturn",
        "kStructClass",
        "kStructLayout",
        "proto",
        "hasOwn",
        "apply",
        "callState",
        "jsCall",
        "extraPic",
        "scope",
        "defs",
        "classes",
        "invoke",
        "slowField",
        "slowArg",
        "checkMem",
        "wrapError",
        "activeOwnerStack",
        `"use strict"; return ${fnSource};`,
      );
    } catch (error) {
      if (error instanceof EvalError) return undefined;
      throw error;
    }
    programs.set(fnSource, build);
  }

  const view = fnSource.includes("view.") ? new View(storage) : null;
  const u8 = fnSource.includes("u8") ? new Bytes(storage) : null;
  const i8 = fnSource.includes("i8[") ? new Int8(storage) : null;
  const u16 = fnSource.includes("u16[") ? new Uint16(storage) : null;
  const i16 = fnSource.includes("i16[") ? new Int16(storage) : null;
  const u32 = new Uint32(storage);
  const i32 = fnSource.includes("i32[") ? new Int32(storage) : null;
  const b64 = fnSource.includes("b64[") ? new BigInt64(storage) : null;
  const f32 = fnSource.includes("f32[") ? new Float32(storage) : null;
  const f64 = fnSource.includes("f64[") ? new Float64(storage) : null;

  const needsSlowHelpers = hasStruct && !fastStructReturn;
  const slowField = needsSlowHelpers
    ? (argIdx, fieldIdx, val) => {
        argWriters[argIdx][fieldIdx](argSlices[argIdx], val);
      }
    : null;
  const slowArg = needsSlowHelpers
    ? (argIdx, val, owners) => {
        const list = owners ?? [];
        const converted = converters[argIdx](val, list);
        if (nativeSlowArg(argIdx, converted) === true) {
          (list._mem ??= []).push(argIdx, converted);
        }
        return list;
      }
    : null;
  const checkMem = needsSlowHelpers
    ? (owners, afterCall) => {
        const mem = owners._mem;
        if (mem === undefined) return;
        for (let i = 0; i < mem.length; i += 2) {
          const idx = mem[i];
          if (afterCall) {
            nativeSlowArg(idx, mem[i + 1], true);
          } else {
            try {
              nativeSlowArg(idx, mem[i + 1]);
            } catch (err) {
              throw wrapCtypesArgError(idx, err);
            }
          }
        }
      }
    : null;

  return build(
    view,
    u8,
    i8,
    u16,
    i16,
    u32,
    i32,
    b64,
    f32,
    f64,
    Bytes,
    isView,
    allocBytes,
    materializeReturn,
    kStructClass,
    kStructLayout,
    objectPrototype,
    hasOwn,
    apply,
    callState,
    jsCall,
    extraPic,
    scope,
    defs,
    classes,
    invoke,
    slowField,
    slowArg,
    checkMem,
    wrapCtypesArgError,
    activeOwnerStack,
  );
}
