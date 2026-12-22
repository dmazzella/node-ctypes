import { types } from "node:util";
import { LRUCache } from "../../utils/cache.js";
import { ArgumentError } from "../../protocol/errors.js";
import { activeOwnerStack } from "../../protocol/parameters.js";
import { structClass as kStructClass, structLayout as kStructLayout } from "../../protocol/brands.js";
import { mirrorsActive } from "../../memory/mirror.js";

const Compile = Function;
const quote = JSON.stringify;
const isInteger = Number.isSafeInteger;
const View = DataView;
const Bytes = Uint8Array;
const Int8 = Int8Array;
const Int16 = Int16Array;
const Uint16 = Uint16Array;
const Int32 = Int32Array;
const Uint32 = Uint32Array;
const Float32 = Float32Array;
const Float64 = Float64Array;
const apply = Reflect.apply;
const hasOwn = Object.hasOwn;
const setPrototype = Object.setPrototypeOf;
const objectPrototype = Object.prototype;
const allocBytes = Buffer.alloc;
const bufferFrom = Buffer.from;
const typedByteLength = Function.prototype.call.bind(Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Bytes.prototype), "byteLength").get);
const subarray = Function.prototype.call.bind(Bytes.prototype.subarray);
const viewPrototype = Object.create(null, Object.getOwnPropertyDescriptors(View.prototype));
const set = Function.prototype.call.bind(Bytes.prototype.set);
const { isProxy, isUint8Array } = types;
const programs = new LRUCache(128);

function byteIndex(n, size) {
  if (!isInteger(n) || n < 0 || n > size) throw new RangeError("Invalid native struct call offset");
  return n;
}

function fieldKey(name) {
  if (typeof name !== "string") throw new TypeError("Invalid struct field key");
  return quote(name);
}

function zeroWrites(offset, size) {
  let code = "",
    pos = offset,
    rem = size;
  while (rem >= 8) {
    code += (pos & 7) === 0 ? `f64[${pos >>> 3}] = 0;\n` : `view.setFloat64(${pos}, 0, true);\n`;
    pos += 8;
    rem -= 8;
  }
  if (rem >= 4) {
    code += (pos & 3) === 0 ? `u32[${pos >>> 2}] = 0;\n` : `view.setUint32(${pos}, 0, true);\n`;
    pos += 4;
    rem -= 4;
  }
  if (rem >= 2) {
    code += (pos & 1) === 0 ? `u16[${pos >>> 1}] = 0;\n` : `view.setUint16(${pos}, 0, true);\n`;
    pos += 2;
    rem -= 2;
  }
  if (rem === 1) {
    code += `u8[${pos}] = 0;\n`;
  }
  return code;
}

function fieldByteSize(method) {
  switch (method) {
    case "Bool":
    case "Int8":
    case "Uint8":
      return 1;
    case "Int16":
    case "Uint16":
      return 2;
    case "Int32":
    case "Uint32":
    case "Float32":
      return 4;
    case "Float64":
      return 8;
    default:
      throw new TypeError("Unsupported struct field size");
  }
}

function fieldZeroStore(method, absOff) {
  switch (method) {
    case "Bool":
    case "Int8":
    case "Uint8":
      return `u8[${absOff}] = 0;`;
    case "Int16":
    case "Uint16":
      return (absOff & 1) === 0 ? `u16[${absOff >>> 1}] = 0;` : `view.setUint16(${absOff}, 0, true);`;
    case "Int32":
    case "Uint32":
    case "Float32":
      return (absOff & 3) === 0 ? `u32[${absOff >>> 2}] = 0;` : `view.setUint32(${absOff}, 0, true);`;
    case "Float64":
      return (absOff & 7) === 0 ? `f64[${absOff >>> 3}] = 0;` : `view.setFloat64(${absOff}, 0, true);`;
    default:
      throw new TypeError("Unsupported struct field zero store");
  }
}

function computeStructZeroPlan(sc, argOff, argSize, methods) {
  if (sc.def?.isUnion === true) {
    return { upfrontZeros: zeroWrites(argOff, argSize), zeroMissingFields: false };
  }
  const sorted = [...sc.fields].sort((a, b) => a.offset - b.offset);
  let cursor = 0;
  let gapZeros = "";
  for (let i = 0; i < sorted.length; i++) {
    const f = sorted[i];
    const fSize = fieldByteSize(methods[f.kind]);
    if (f.offset < cursor || f.offset + fSize > argSize) {
      return { upfrontZeros: zeroWrites(argOff, argSize), zeroMissingFields: false };
    }
    if (f.offset > cursor) {
      gapZeros += zeroWrites(argOff + cursor, f.offset - cursor);
    }
    cursor = f.offset + fSize;
  }
  if (argSize > cursor) {
    gapZeros += zeroWrites(argOff + cursor, argSize - cursor);
  }
  return { upfrontZeros: gapZeros, zeroMissingFields: true };
}

function scalarFastCondition(method, expr) {
  switch (method) {
    case "Float32":
    case "Float64":
      return `typeof ${expr} === "number"`;
    case "Bool":
      return `typeof ${expr} === "boolean"`;
    case "Int8":
      return `typeof ${expr} === "number" && (${expr} << 24 >> 24) === ${expr}`;
    case "Int16":
      return `typeof ${expr} === "number" && (${expr} << 16 >> 16) === ${expr}`;
    case "Int32":
      return `typeof ${expr} === "number" && (${expr} | 0) === ${expr}`;
    case "Uint8":
      return `typeof ${expr} === "number" && (${expr} & 255) === ${expr}`;
    case "Uint16":
      return `typeof ${expr} === "number" && (${expr} & 65535) === ${expr}`;
    case "Uint32":
      return `typeof ${expr} === "number" && (${expr} >>> 0) === ${expr}`;
    default:
      throw new TypeError("Unsupported scalar kind");
  }
}

function scalarSlotStore(method, offset, size, expr) {
  const lo = byteIndex(offset, size);
  const hi = byteIndex(offset + 4, size);
  byteIndex(offset + 8, size);
  if ((lo & 7) !== 0) throw new RangeError("Unaligned scalar call slot");
  const w0 = lo >>> 2,
    w1 = hi >>> 2;
  switch (method) {
    case "Float32":
      return `f32[${w0}] = ${expr}; u32[${w1}] = 0;`;
    case "Float64":
      return `f64[${lo >>> 3}] = ${expr};`;
    case "Bool":
      return `u32[${w0}] = ${expr} ? 1 : 0; u32[${w1}] = 0;`;
    case "Int8":
    case "Int16":
    case "Int32":
      return `i32[${w0}] = ${expr}; i32[${w1}] = ${expr} >> 31;`;
    case "Uint8":
    case "Uint16":
    case "Uint32":
      return `u32[${w0}] = ${expr}; u32[${w1}] = 0;`;
    default:
      throw new TypeError("Unsupported scalar slot store");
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

function fieldReadExpr(method, absOff) {
  switch (method) {
    case "Bool":
      return `(u8[${absOff}] !== 0)`;
    case "Int8":
      return `i8[${absOff}]`;
    case "Uint8":
      return `u8[${absOff}]`;
    case "Int16":
      return (absOff & 1) === 0 ? `i16[${absOff >>> 1}]` : `view.getInt16(${absOff}, true)`;
    case "Uint16":
      return (absOff & 1) === 0 ? `u16[${absOff >>> 1}]` : `view.getUint16(${absOff}, true)`;
    case "Int32":
      return (absOff & 3) === 0 ? `i32[${absOff >>> 2}]` : `view.getInt32(${absOff}, true)`;
    case "Uint32":
      return (absOff & 3) === 0 ? `u32[${absOff >>> 2}]` : `view.getUint32(${absOff}, true)`;
    case "Float32":
      return (absOff & 3) === 0 ? `f32[${absOff >>> 2}]` : `view.getFloat32(${absOff}, true)`;
    case "Float64":
      return (absOff & 7) === 0 ? `f64[${absOff >>> 3}]` : `view.getFloat64(${absOff}, true)`;
    default:
      throw new TypeError("Unsupported struct return field kind");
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

export function buildCtypesStructEntry(ffiFunc, converters, retCodec, callState, jsCall) {
  if (mirrorsActive || converters.length > 16 || typeof ffiFunc._initNumericCall !== "function") return undefined;
  let CType = retCodec?.CType;
  let hasStruct = retCodec !== null;
  for (let i = 0; i < converters.length; i++) {
    const c = converters[i];
    if (c.structCodec !== undefined) {
      hasStruct = true;
      CType ??= c.structCodec.CType;
    } else if (c.numericKind !== undefined) {
      CType ??= c.CType;
    } else {
      return undefined;
    }
  }
  if (!hasStruct || CType === undefined) return undefined;

  let setScope;
  const bundle = ffiFunc._initNumericCall((next) => {
    if (setScope !== undefined) setScope(next);
  });
  if (bundle === undefined) return undefined;

  const { storage, invoke, slowArg: nativeSlowArg, retOffset, argOffsets, scope: initialScope } = bundle;
  const totalBytes = storage.byteLength;
  if ((totalBytes & 7) !== 0) return undefined;

  const methods = {
    __proto__: null,
    [CType.BOOL]: "Bool",
    [CType.INT8]: "Int8",
    [CType.UINT8]: "Uint8",
    [CType.INT16]: "Int16",
    [CType.UINT16]: "Uint16",
    [CType.INT32]: "Int32",
    [CType.UINT32]: "Uint32",
    [CType.FLOAT]: "Float32",
    [CType.DOUBLE]: "Float64",
  };

  const arity = byteIndex(converters.length, 16);
  const protoKeys = new Set();
  const defs = [];
  const classes = [];
  const origCreates = [];
  const origSets = [];
  const argSlices = new Array(arity).fill(null);
  const argWriters = new Array(arity).fill(null);
  const overrideConverters = new Array(arity).fill(null);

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
      origCreates.push(sc.origCreate);
      origSets.push(sc.origSet);
      const argOff = byteIndex(argOffsets[i], totalBytes);
      const argSize = byteIndex(sc.size, totalBytes);
      byteIndex(argOff + argSize, totalBytes);
      argSlices[i] = bufferFrom(storage, argOff, argSize);
      argWriters[i] = sc.fields.map((f) => f.writer);
      overrideConverters[i] = c.slowStructOverride ?? null;
      if (sc.declaredClass === undefined) {
        for (const f of sc.fields) protoKeys.add(fieldKey(f.name));
      }
    }
  }
  if (protoKeys.size > 0) {
    preChecks += ` || (${[...protoKeys].map((k) => `${k} in proto`).join(" || ")})`;
  }

  // Scalar args preceding the first struct arg (or all args when 0 struct args)
  // and the instance/plain-object check on the first struct arg are side-effect-free: bail to jsCall directly!
  const scalarLimit = firstStructIdx === -1 ? arity : firstStructIdx;
  for (let i = 0; i < scalarLimit; i++) {
    const method = methods[converters[i].numericKind];
    preChecks += ` || !(${scalarFastCondition(method, `a${i}`)})`;
  }
  if (firstStructIdx !== -1) {
    const fa = `a${firstStructIdx}`;
    const firstSc = converters[firstStructIdx].structCodec;
    if (firstSc.declaredClass !== undefined) {
      preChecks += ` || !(${fa} !== null && typeof ${fa} === "object" && ${fa}[kStructClass] === classes[0])`;
    } else {
      preChecks += ` || !(${fa} !== null && typeof ${fa} === "object" && (${fa}[kStructLayout] === defs[0] || (!isProxy(${fa}) && Object.getPrototypeOf(${fa}) === proto && !("_buffer" in ${fa}) && !("_as_parameter_" in ${fa}))))`;
    }
  }

  const needsTailSlow = firstStructIdx !== -1;
  let deferredDecls = "";
  let deferredCopies = "";
  let body = "";
  let localCounter = 0;

  for (let i = 0; i < scalarLimit; i++) {
    const method = methods[converters[i].numericKind];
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
        let copyInstanceBytes;
        if (i === arity - 1 || argSize > pointerSize) {
          copyInstanceBytes =
            `const ${bVar} = ${arg}._buffer;\n` +
            `if (isUint8Array(${bVar})) {\n` +
            `const ${lVar} = typedByteLength(${bVar});\n` +
            `if (${lVar} === ${argSize}) {\nset(u8, ${bVar}, ${argOff});\n} ` +
            `else if (${lVar} > ${argSize}) {\nset(u8, subarray(${bVar}, 0, ${argSize}), ${argOff});\n} ` +
            `else {\nowners = slowArg(${i}, ${arg}, owners);\n}\n` +
            `} else {\nowners = slowArg(${i}, ${arg}, owners);\n}\n`;
        } else {
          const dVar = `d${i}`;
          const dlVar = `dl${i}`;
          deferredDecls += `let ${dVar} = null; `;
          copyInstanceBytes = `const ${bVar} = ${arg}._buffer;\n` + `if (isUint8Array(${bVar}) && typedByteLength(${bVar}) >= ${argSize}) {\n${dVar} = ${bVar};\n} ` + `else {\nowners = slowArg(${i}, ${arg}, owners);\n}\n`;
          deferredCopies +=
            `if (${dVar} !== null) {\n` +
            `pos = ${i};\n` +
            `const ${dlVar} = typedByteLength(${dVar});\n` +
            `if (${dlVar} === ${argSize}) {\nset(u8, ${dVar}, ${argOff});\n} ` +
            `else if (${dlVar} > ${argSize}) {\nset(u8, subarray(${dVar}, 0, ${argSize}), ${argOff});\n} ` +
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
            const key = fieldKey(f.name);
            const absOff = byteIndex(argOff + f.offset, totalBytes);
            const method = methods[f.kind];
            const v = `v${localCounter++}`;
            const readProp = `(${key} in proto && !hasOwn(${arg}, ${key})) ? undefined : ${arg}[${key}]`;
            const elseZero = zeroMissingFields ? ` else {\n${fieldZeroStore(method, absOff)}\n}` : "";
            structWrite += `const ${v} = ${readProp};\nif (${v} !== undefined) {\n${fieldFastWrite(method, absOff, v, i, fIdx)}}${elseZero}\n`;
          }
          const cc = `cc${sIdx}`;
          const fastOrOverride = `const ${cc} = defs[${sIdx}].create;\nif (${cc} === origCreates[${sIdx}] && defs[${sIdx}].set === origSets[${sIdx}]) {\n${structWrite}} else {\nowners = slowOverride(${i}, ${cc}, ${arg}, owners);\n}\n`;
          if (i === firstStructIdx) {
            body += `if (${arg}[kStructLayout] === defs[0]) {\n${copyInstanceBytes}} else {\n${fastOrOverride}}\n`;
          } else {
            const plainGuard = `!isProxy(${arg}) && Object.getPrototypeOf(${arg}) === proto && !("_buffer" in ${arg}) && !("_as_parameter_" in ${arg})`;
            body += `if (${arg} !== null && typeof ${arg} === "object") {\nif (${arg}[kStructLayout] === defs[${sIdx}]) {\n${copyInstanceBytes}} else if (${plainGuard}) {\n${fastOrOverride}} else {\nowners = slowArg(${i}, ${arg}, owners);\n}\n} else {\nowners = slowArg(${i}, ${arg}, owners);\n}\n`;
          }
        }
      } else {
        const method = methods[c.numericKind];
        body += `if (${scalarFastCondition(method, arg)}) {\n${scalarSlotStore(method, argOff, totalBytes, arg)}\n} else {\nowners = slowArg(${i}, ${arg}, owners);\n}\n`;
      }
    }
  }

  body += deferredCopies;
  body += "pos = -1;\n";
  if (needsTailSlow) {
    body += "if (owners !== null && owners.length > 0) { pushed = true; activeOwnerStack.push(owners); }\n";
  }

  const ownerDecls = `${needsTailSlow ? "let owners = null, pushed = false; " : ""}${deferredDecls}`;
  const popOwners = needsTailSlow ? "if (pushed) { pushed = false; activeOwnerStack.pop(); }\n" : "";
  const leaveScope = "if (scope !== null) scope.active = prev;\n";
  let retSlice = null;
  let retDef = null;
  let origToObject = null;
  let materializeReturn = null;
  let retSize = 0;
  if (retCodec === null) {
    body += `const res = invoke();\n${popOwners}${leaveScope}u32[0] &= ~1;\nreturn res;\n`;
  } else if (retCodec.materialize !== undefined) {
    materializeReturn = retCodec.materialize;
    retSize = byteIndex(retCodec.size, totalBytes);
    const rOff = byteIndex(retOffset, totalBytes);
    byteIndex(rOff + retSize, totalBytes);
    retSlice = new Bytes(storage, rOff, retSize);
    body += `invoke();\n${popOwners}const copy = allocBytes(${retSize});\nset(copy, retSlice, 0);\n${leaveScope}u32[0] &= ~1;\nreturn materializeReturn(copy);\n`;
  } else {
    retDef = retCodec.def;
    origToObject = retCodec.origToObject;
    retSize = byteIndex(retCodec.size, totalBytes);
    const rOff = byteIndex(retOffset, totalBytes);
    byteIndex(rOff + retSize, totalBytes);
    retSlice = new Bytes(storage, rOff, retSize);
    let props = "";
    for (let fIdx = 0; fIdx < retCodec.fields.length; fIdx++) {
      const f = retCodec.fields[fIdx];
      const key = fieldKey(f.name);
      const absOff = byteIndex(rOff + f.offset, totalBytes);
      const expr = fieldReadExpr(methods[f.kind], absOff);
      props += `${key}:${expr},`;
    }
    body += `invoke();\n${popOwners}const curToObj = retDef.toObject;\nif (curToObj !== origToObject) return customReturn(curToObj, scope, prev);\nconst res = {${props}};\n${leaveScope}u32[0] &= ~1;\nreturn res;\n`;
  }

  const enterScope = "u32[0] = 1; let prev = false; if (scope !== null) { prev = scope.active; scope.active = true; }";
  const catchCleanup = `${needsTailSlow ? "if (pushed) activeOwnerStack.pop(); " : ""}if (scope !== null) scope.active = prev; u32[0] &= ~1; `;
  const fnSource =
    `(initialScope) => { let scope = initialScope; return { setScope(next) { scope = next; }, ` +
    `call(${argsList}) { if (${preChecks}) return apply(jsCall, this, arguments); ${enterScope} ${ownerDecls} let pos = 0; ` +
    `try { ${body} } catch (error) { ${catchCleanup}if (pos >= 0) throw wrapError(pos, error); throw error; } } }; }`;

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
        "f32",
        "f64",
        "isUint8Array",
        "typedByteLength",
        "subarray",
        "allocBytes",
        "set",
        "retSlice",
        "materializeReturn",
        "kStructClass",
        "kStructLayout",
        "proto",
        "hasOwn",
        "isProxy",
        "apply",
        "callState",
        "jsCall",
        "defs",
        "classes",
        "origCreates",
        "origSets",
        "retDef",
        "origToObject",
        "invoke",
        "slowField",
        "slowArg",
        "slowOverride",
        "wrapError",
        "customReturn",
        "activeOwnerStack",
        `"use strict"; return ${fnSource};`,
      );
    } catch (error) {
      if (error instanceof EvalError) return undefined;
      throw error;
    }
    programs.set(fnSource, build);
  }

  const view = fnSource.includes("view.") ? setPrototype(new View(storage), viewPrototype) : null;
  const u8 = new Bytes(storage);
  const i8 = fnSource.includes("i8[") ? new Int8(storage) : null;
  const u16 = fnSource.includes("u16[") ? new Uint16(storage) : null;
  const i16 = fnSource.includes("i16[") ? new Int16(storage) : null;
  const u32 = new Uint32(storage);
  const i32 = fnSource.includes("i32[") ? new Int32(storage) : null;
  const f32 = fnSource.includes("f32[") ? new Float32(storage) : null;
  const f64 = fnSource.includes("f64[") ? new Float64(storage) : null;

  const slowField = (argIdx, fieldIdx, val) => {
    argWriters[argIdx][fieldIdx](argSlices[argIdx], val);
  };
  const slowArg = (argIdx, val, owners) => {
    const list = owners ?? [];
    const converted = converters[argIdx](val, list);
    nativeSlowArg(argIdx, converted);
    return list;
  };
  const slowOverride = (argIdx, curCreate, val, owners) => {
    const list = owners ?? [];
    const converted = overrideConverters[argIdx](curCreate, val, list);
    nativeSlowArg(argIdx, converted);
    return list;
  };
  const customReturn = (curToObj, activeScope, prevActive) => {
    const copy = allocBytes(retSize);
    set(copy, retSlice, 0);
    u32[0] &= ~1;
    try {
      return apply(curToObj, retDef, [copy]);
    } finally {
      if (activeScope !== null) activeScope.active = prevActive;
    }
  };

  const inst = build(
    view,
    u8,
    i8,
    u16,
    i16,
    u32,
    i32,
    f32,
    f64,
    isUint8Array,
    typedByteLength,
    subarray,
    allocBytes,
    set,
    retSlice,
    materializeReturn,
    kStructClass,
    kStructLayout,
    objectPrototype,
    hasOwn,
    isProxy,
    apply,
    callState,
    jsCall,
    defs,
    classes,
    origCreates,
    origSets,
    retDef,
    origToObject,
    invoke,
    slowField,
    slowArg,
    slowOverride,
    wrapCtypesArgError,
    customReturn,
    activeOwnerStack,
  )(initialScope);
  setScope = inst.setScope;
  return inst.call;
}
