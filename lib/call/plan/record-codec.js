import { LRUCache } from "../../utils/cache.js";
import { Compile, View, Bytes, Int8, Int16, Uint16, Int32, Uint32, Float32, Float64, apply, hasOwn, objectPrototype, isSafeIdent, fieldKey, propReadExpr, byteIndex, zeroWrites, makeNumericMethodTable } from "./codegen-utils.js";

const isArray = Array.isArray;
const isView = ArrayBuffer.isView;

function readerLoad(method, offset, aligned) {
  if (!aligned) {
    if (method === "Bool") return `(view.getUint8(${offset}) !== 0)`;
    if (method === "Int8" || method === "Uint8") return `view.get${method}(${offset})`;
    return `view.get${method}(${offset}, true)`;
  }
  switch (method) {
    case "Bool":
      return `(u8[${offset}] !== 0)`;
    case "Int8":
      return `i8[${offset}]`;
    case "Uint8":
      return `u8[${offset}]`;
    case "Int16":
      return (offset & 1) === 0 ? `i16[${offset >>> 1}]` : `view.getInt16(${offset}, true)`;
    case "Uint16":
      return (offset & 1) === 0 ? `u16[${offset >>> 1}]` : `view.getUint16(${offset}, true)`;
    case "Int32":
      return (offset & 3) === 0 ? `i32[${offset >>> 2}]` : `view.getInt32(${offset}, true)`;
    case "Uint32":
      return (offset & 3) === 0 ? `u32[${offset >>> 2}]` : `view.getUint32(${offset}, true)`;
    case "Float32":
      return (offset & 3) === 0 ? `f32[${offset >>> 2}]` : `view.getFloat32(${offset}, true)`;
    case "Float64":
      return (offset & 7) === 0 ? `f64[${offset >>> 3}]` : `view.getFloat64(${offset}, true)`;
    default:
      throw new TypeError("Invalid native record type");
  }
}

function readerParts(shape, methods, size, aligned) {
  let hasProtoField = false,
    loads = "",
    nan = "",
    next = 0;
  function record(fields) {
    let properties = "";
    for (let i = 0; i < fields.length; i += 2) {
      const name = fields[i],
        key = fieldKey(name),
        prop = name === "__proto__" ? `[${key}]` : isSafeIdent(name) ? name : key,
        slot = fields[i + 1];
      if (name === "__proto__") hasProtoField = true;
      let value;
      if (isArray(slot)) {
        value = record(slot);
      } else {
        const method = methods[slot.type],
          offset = byteIndex(slot.offset, size);
        if (!method) throw new TypeError("Invalid native record type");
        value = readerLoad(method, offset, aligned);
        if (method === "Float32" || method === "Float64") {
          const local = `n${next++}`;
          loads += `const ${local} = ${value};\n`;
          nan += `${nan ? " || " : ""}${local} !== ${local}`;
          value = local;
        }
      }
      properties += `${prop}:${value},`;
    }
    return `{${properties}}`;
  }
  const result = record(shape);
  return { hasProtoField, loads, nan, result };
}

function readerBody(shape, methods, size) {
  const { hasProtoField, loads, nan, result } = readerParts(shape, methods, size, false);
  if (hasProtoField) return "() => undefined";
  return `() => { ${loads}${nan ? `if (${nan}) return;` : ""} return ${result}; }`;
}

function leafWrite(method, typeCode, offset, local, aligned) {
  switch (method) {
    case "Float32": {
      const expr = `typeof ${local} === "number" ? ${local} : slow(${local}, ${typeCode})`;
      return aligned && (offset & 3) === 0 ? `f32[${offset >>> 2}] = ${expr};\n` : `view.setFloat32(${offset}, ${expr}, true);\n`;
    }
    case "Float64": {
      const expr = `typeof ${local} === "number" ? ${local} : slow(${local}, ${typeCode})`;
      return aligned && (offset & 7) === 0 ? `f64[${offset >>> 3}] = ${expr};\n` : `view.setFloat64(${offset}, ${expr}, true);\n`;
    }
    case "Bool": {
      const expr = `typeof ${local} === "boolean" ? (${local} ? 1 : 0) : slow(${local}, ${typeCode})`;
      return aligned ? `u8[${offset}] = ${expr};\n` : `view.setUint8(${offset}, ${expr});\n`;
    }
    case "Int8": {
      const expr = `typeof ${local} === "number" && (${local} << 24 >> 24) === ${local} ? ${local} : slow(${local}, ${typeCode})`;
      return aligned ? `i8[${offset}] = ${expr};\n` : `view.setInt8(${offset}, ${expr});\n`;
    }
    case "Uint8": {
      const expr = `typeof ${local} === "number" && (${local} & 255) === ${local} ? ${local} : slow(${local}, ${typeCode})`;
      return aligned ? `u8[${offset}] = ${expr};\n` : `view.setUint8(${offset}, ${expr});\n`;
    }
    case "Int16": {
      const expr = `typeof ${local} === "number" && (${local} << 16 >> 16) === ${local} ? ${local} : slow(${local}, ${typeCode})`;
      return aligned && (offset & 1) === 0 ? `i16[${offset >>> 1}] = ${expr};\n` : `view.setInt16(${offset}, ${expr}, true);\n`;
    }
    case "Uint16": {
      const expr = `typeof ${local} === "number" && (${local} & 65535) === ${local} ? ${local} : slow(${local}, ${typeCode})`;
      return aligned && (offset & 1) === 0 ? `u16[${offset >>> 1}] = ${expr};\n` : `view.setUint16(${offset}, ${expr}, true);\n`;
    }
    case "Int32": {
      const expr = `typeof ${local} === "number" && (${local} | 0) === ${local} ? ${local} : slow(${local}, ${typeCode})`;
      return aligned && (offset & 3) === 0 ? `i32[${offset >>> 2}] = ${expr};\n` : `view.setInt32(${offset}, ${expr}, true);\n`;
    }
    case "Uint32": {
      const expr = `typeof ${local} === "number" && (${local} >>> 0) === ${local} ? ${local} : slow(${local}, ${typeCode})`;
      return aligned && (offset & 3) === 0 ? `u32[${offset >>> 2}] = ${expr};\n` : `view.setUint32(${offset}, ${expr}, true);\n`;
    }
    default:
      throw new TypeError("Invalid native record input type");
  }
}

function recordWrites(shape, methods, size, argument, aligned) {
  let body = "",
    next = 0;
  function record(fields, parent) {
    for (let i = 0; i < fields.length; i += 2) {
      const name = fields[i],
        key = fieldKey(name),
        slot = fields[i + 1],
        local = `n${next++}`;
      body += `const ${local} = ${propReadExpr(parent, name)};\nif (${local} !== undefined) {\n`;
      const offset = byteIndex(slot.offset, size);
      if (isArray(slot)) {
        const inlineRecord = `${local} !== null && (typeof ${local} === "object" || typeof ${local} === "function") && !isView(${local}) && !(${local} instanceof ArrayBuffer)`;
        body += `if (${inlineRecord}) {\n`;
        record(slot, local);
        body += `} else { u8.set(slow(${local}, ${key}, ${byteIndex(slot.size, size)}), ${offset}); }\n`;
      } else {
        const method = methods[slot.type],
          typeCode = byteIndex(slot.type, 255);
        body += leafWrite(method, typeCode, offset, local, aligned);
      }
      body += "}\n";
    }
  }
  record(shape, argument);
  return body;
}

function signatureBody(shapes, methods, size) {
  let args = "",
    body = "";
  for (let i = 0; i < shapes.length; i++) {
    const arg = `a${i}`,
      slot = shapes[i];
    args += `${i ? "," : ""}${arg}`;
    body += `pos = ${i};\n`;
    if (isArray(slot)) {
      // The first _buffer was already read by C++. Stop before observing any later non-plain input.
      if (i) body += `if (${arg} === null || typeof ${arg} !== "object" || Object.getPrototypeOf(${arg}) !== proto || "_buffer" in ${arg}) return ${i};\n`;
      body += `{\n${recordWrites(slot, methods, size, arg, false)}\n}\n`;
    } else {
      const method = methods[slot.type];
      if (method !== "Float32" && method !== "Float64") throw new TypeError("Invalid numeric signature argument");
      body += `if (typeof ${arg} !== "number") return ${i};\nview.set${method}(${byteIndex(slot.offset, size)}, ${arg}, true);\n`;
    }
  }
  return `(${args}) => { u8.fill(0, 0, ${size}); let pos = 0; try { ${body} } catch (error) { u8[${size}] = pos; throw error; } return ${shapes.length}; }`;
}

function topScalarWrite(method, index, offset, size, arg) {
  const lo = byteIndex(offset, size);
  const hi = byteIndex(offset + 4, size);
  byteIndex(offset + 8, size);
  if ((lo & 7) !== 0) throw new RangeError("Unaligned numeric call slot");
  const w0 = lo >>> 2,
    w1 = hi >>> 2;
  switch (method) {
    case "Float32":
      return `if (typeof ${arg} === "number") { f32[${w0}] = ${arg}; u32[${w1}] = 0; } else { slowArg(${index}, ${arg}); }\n`;
    case "Float64":
      return `if (typeof ${arg} === "number") { f64[${lo >>> 3}] = ${arg}; } else { slowArg(${index}, ${arg}); }\n`;
    case "Bool":
      return `if (typeof ${arg} === "boolean") { u32[${w0}] = ${arg} ? 1 : 0; u32[${w1}] = 0; } else { slowArg(${index}, ${arg}); }\n`;
    case "Int8":
      return `if (typeof ${arg} === "number" && (${arg} << 24 >> 24) === ${arg}) { i32[${w0}] = ${arg}; i32[${w1}] = ${arg} >> 31; } else { slowArg(${index}, ${arg}); }\n`;
    case "Int16":
      return `if (typeof ${arg} === "number" && (${arg} << 16 >> 16) === ${arg}) { i32[${w0}] = ${arg}; i32[${w1}] = ${arg} >> 31; } else { slowArg(${index}, ${arg}); }\n`;
    case "Int32":
      return `if (typeof ${arg} === "number" && (${arg} | 0) === ${arg}) { i32[${w0}] = ${arg}; i32[${w1}] = ${arg} >> 31; } else { slowArg(${index}, ${arg}); }\n`;
    case "Uint8":
      return `if (typeof ${arg} === "number" && (${arg} & 255) === ${arg}) { u32[${w0}] = ${arg}; u32[${w1}] = 0; } else { slowArg(${index}, ${arg}); }\n`;
    case "Uint16":
      return `if (typeof ${arg} === "number" && (${arg} & 65535) === ${arg}) { u32[${w0}] = ${arg}; u32[${w1}] = 0; } else { slowArg(${index}, ${arg}); }\n`;
    case "Uint32":
      return `if (typeof ${arg} === "number" && (${arg} >>> 0) === ${arg}) { u32[${w0}] = ${arg}; u32[${w1}] = 0; } else { slowArg(${index}, ${arg}); }\n`;
    default:
      throw new TypeError("Invalid numeric call argument");
  }
}

function callBody(argsSpec, retSpec, methods, size) {
  const arity = byteIndex(argsSpec.length, 16);
  let args = "",
    body = "";
  for (let i = 0; i < arity; i++) {
    const arg = `a${i}`,
      slot = argsSpec[i];
    args += `${i ? "," : ""}${arg}`;
    body += `pos = ${i};\n`;
    if (isArray(slot)) {
      const argOffset = byteIndex(slot.offset, size),
        argSize = byteIndex(slot.size, size),
        bufVar = `b${i}`,
        plainGuard = `${arg} !== null && typeof ${arg} === "object" && !isView(${arg}) && !(${arg} instanceof ArrayBuffer) && (${bufVar} = ${arg}._buffer) === undefined`,
        fastOwnBuf = argSize > 0 ? `${bufVar} instanceof Bytes && ${bufVar}.byteLength === ${argSize}` : "false",
        fastBytes = argSize > 0 ? `${arg} instanceof Bytes && ${arg}.byteLength === ${argSize}` : "false";
      byteIndex(argOffset + argSize, size);
      const plainBody = `${zeroWrites(argOffset, argSize, true)}${recordWrites(slot, methods, size, arg, true)}`;
      const ownBranch = `if (${fastOwnBuf}) { u8.set(${bufVar}, ${argOffset}); } else { slowArg(${i}, ${arg}, ${bufVar}); }`;
      const bytesBranch = `else if (${fastBytes}) {\nu8.set(${arg}, ${argOffset});\n} else {\nslowArg(${i}, ${arg});\n}`;
      body += `let ${bufVar};\nif (${plainGuard}) {\n${plainBody}} else if (${bufVar} !== undefined) {\n${ownBranch}\n} ${bytesBranch}\n`;
    } else {
      body += topScalarWrite(methods[slot.type], i, slot.offset, size, arg);
    }
  }
  body += "pos = -1;\n";
  if (retSpec === null) {
    body += "return invoke();\n";
  } else {
    const { hasProtoField, loads, nan, result } = readerParts(retSpec, methods, size, true);
    if (hasProtoField) {
      body += "invoke();\nreturn readReturn();\n";
    } else {
      body += `invoke();\n${loads}${nan ? `if (${nan}) return readReturn();\n` : ""}return ${result};\n`;
    }
  }
  const guard = `if (arguments.length !== ${arity} || u32[0] !== 0 || (scope !== null && scope.closed)) return apply(rawCall, this, arguments);`;
  const enter = "u32[0] = 1; let prev = false; if (scope !== null) { prev = scope.active; scope.active = true; } let pos = 0;";
  const exit = "catch (error) { if (pos >= 0) throw wrapError(pos, error); throw error; } finally { if (scope !== null) scope.active = prev; u32[0] &= ~1; }";
  return `(initialScope) => { let scope = initialScope; return { bindScope(next) { scope = next; }, call(${args}) { ${guard} ${enter} try { ${body} } ${exit} } }; }`;
}

export function makeRecordCompiler(CType) {
  // Only the layout program is shared. Each binding keeps its own storage and converter.
  const programs = new LRUCache(128);
  const methods = makeNumericMethodTable(CType);
  const compile = (shape, storage, slow, group) => {
    const size = storage.byteLength;
    const body = group ? signatureBody(shape, methods, size - 1) : slow ? `(obj) => { u8.fill(0); ${recordWrites(shape, methods, size, "obj", false)} }` : readerBody(shape, methods, size);
    let build = programs.get(body);
    if (!build) {
      try {
        build = Compile("view", "u8", "proto", "isView", "hasOwn", "slow", `"use strict"; return ${body};`);
      } catch (error) {
        // Respect hosts which disable string compilation (CSP, --disallow-code-generation-from-strings).
        if (error instanceof EvalError) return undefined;
        throw error;
      }
      programs.set(body, build);
    }
    const view = new View(storage);
    if (!slow) return build(view);
    const u8 = new Bytes(storage);
    return build(view, u8, objectPrototype, isView, hasOwn, slow);
  };
  const compileCall = (spec, storage, invoke, rawCall, slowArg, slow, wrapError, readReturn, initialScope) => {
    const size = storage.byteLength;
    if ((size & 7) !== 0) return undefined;
    const body = callBody(spec.args, spec.ret, methods, size);
    let build = programs.get(body);
    if (!build) {
      try {
        build = Compile("view", "u8", "i8", "u16", "i16", "u32", "i32", "f32", "f64", "Bytes", "isView", "hasOwn", "apply", "invoke", "rawCall", "slowArg", "slow", "wrapError", "readReturn", `"use strict"; return ${body};`);
      } catch (error) {
        if (error instanceof EvalError) return undefined;
        throw error;
      }
      programs.set(body, build);
    }
    const view = body.includes("view.") ? new View(storage) : null;
    const u8 = new Bytes(storage);
    const i8 = body.includes("i8[") ? new Int8(storage) : null;
    const u16 = body.includes("u16[") ? new Uint16(storage) : null;
    const i16 = body.includes("i16[") ? new Int16(storage) : null;
    const u32 = new Uint32(storage);
    const i32 = body.includes("i32[") ? new Int32(storage) : null;
    const f32 = body.includes("f32[") ? new Float32(storage) : null;
    const f64 = body.includes("f64[") ? new Float64(storage) : null;
    const bind = build(view, u8, i8, u16, i16, u32, i32, f32, f64, Bytes, isView, hasOwn, apply, invoke, rawCall, slowArg, slow, wrapError, readReturn);
    return bind(initialScope);
  };
  const factory = (shape, storage, slow) => compile(shape, storage, slow, false);
  Object.defineProperty(factory, "signature", { value: (shapes, storage, slow) => compile(shapes, storage, slow, true) });
  Object.defineProperty(factory, "call", { value: compileCall });
  return factory;
}
