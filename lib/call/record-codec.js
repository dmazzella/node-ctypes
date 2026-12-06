import { types } from "node:util";
import { LRUCache } from "../utils/cache.js";

const Compile = Function;
const quote = JSON.stringify;
const isArray = Array.isArray;
const isInteger = Number.isSafeInteger;
const View = DataView;
const Bytes = Uint8Array;
const setPrototype = Object.setPrototypeOf;
const objectPrototype = Object.prototype;
const byteLength = Function.prototype.call.bind(Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, "byteLength").get);
// Generated code only calls intrinsics on a private view, never user-replaced prototype methods.
const viewPrototype = Object.create(null, Object.getOwnPropertyDescriptors(View.prototype));
const fill = Function.prototype.call.bind(Bytes.prototype.fill);
const set = Function.prototype.call.bind(Bytes.prototype.set);
const { isArrayBuffer, isExternal, isProxy } = types;
const isView = ArrayBuffer.isView;
const isRecord = (value) => value !== null && (typeof value === "object" || typeof value === "function") && !isView(value) && !isArrayBuffer(value) && !isExternal(value);
const getPrototype = Object.getPrototypeOf;
// This guard must not invoke proxy traps or read _buffer: the ordinary path may still need it.
const unwrapped = (value) => value !== null && typeof value === "object" && !isProxy(value) && !isView(value) && !isExternal(value) && getPrototype(value) === objectPrototype && !("_buffer" in value);

// Field names are data, including "__proto__", quotes and newlines. Emit only computed string
// literals, bounded numeric offsets and method names from our own table.
function fieldKey(name) {
  if (typeof name !== "string") throw new TypeError("Invalid native record key");
  return quote(name);
}

function byteIndex(n, size) {
  if (!isInteger(n) || n < 0 || n > size) throw new RangeError("Invalid native record offset");
  return n;
}

function readerBody(shape, methods, size) {
  let inherited = "",
    loads = "",
    nan = "",
    next = 0;
  function record(fields) {
    let properties = "";
    for (let i = 0; i < fields.length; i += 2) {
      const key = fieldKey(fields[i]),
        slot = fields[i + 1];
      inherited += `${inherited ? " || " : ""}${key} in proto`;
      let value;
      if (isArray(slot)) {
        value = record(slot);
      } else {
        const method = methods[slot.type],
          offset = byteIndex(slot.offset, size);
        if (!method) throw new TypeError("Invalid native record type");
        value = method === "Bool" ? `(view.getUint8(${offset}) !== 0)` : `view.get${method}(${offset}, true)`;
        if (method === "Float32" || method === "Float64") {
          const local = `n${next++}`;
          loads += `const ${local} = ${value};\n`;
          nan += `${nan ? " || " : ""}${local} !== ${local}`;
          value = local;
        }
      }
      properties += `[${key}]:${value},`;
    }
    return `{${properties}}`;
  }
  const result = record(shape);
  // Let native Set handle inherited setters, and Node-API materialize noncanonical NaNs.
  return `() => { if (${inherited}) return; ${loads}${nan ? `if (${nan}) return;` : ""} return ${result}; }`;
}

function recordWrites(shape, methods, size, argument) {
  let body = "",
    next = 0;
  function record(fields, parent) {
    for (let i = 0; i < fields.length; i += 2) {
      const key = fieldKey(fields[i]),
        slot = fields[i + 1],
        local = `n${next++}`;
      body += `const ${local} = ${parent}[${key}];\nif (${local} !== undefined) {\n`;
      const offset = byteIndex(slot.offset, size);
      if (isArray(slot)) {
        body += `if (isRecord(${local})) {\n`;
        record(slot, local);
        body += `} else { copy(slow(${local}, ${key}, ${byteIndex(slot.size, size)}), ${offset}); }\n`;
      } else {
        const method = methods[slot.type];
        if (method !== "Float32" && method !== "Float64") throw new TypeError("Invalid native record input type");
        body += `view.set${method}(${offset}, typeof ${local} === "number" ? ${local} : slow(${local}), true);\n`;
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
      if (i) body += `if (!unwrapped(${arg})) return ${i};\n`;
      body += `{\n${recordWrites(slot, methods, size, arg)}\n}\n`;
    } else {
      const method = methods[slot.type];
      if (method !== "Float32" && method !== "Float64") throw new TypeError("Invalid numeric signature argument");
      body += `if (typeof ${arg} !== "number") return ${i};\nview.set${method}(${byteIndex(slot.offset, size)}, ${arg}, true);\n`;
    }
  }
  return `(${args}) => { clear(); let pos = 0; try { ${body} } catch (error) { mark(pos); throw error; } return ${shapes.length}; }`;
}

export function makeRecordCompiler(CType) {
  // Only the layout program is shared. Each binding keeps its own storage and converter.
  const programs = new LRUCache(64);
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
  const compile = (shape, storage, slow, group) => {
    const size = byteLength(storage);
    const body = group ? signatureBody(shape, methods, size - 1) : slow ? `(obj) => { clear(); ${recordWrites(shape, methods, size, "obj")} }` : readerBody(shape, methods, size);
    let build = programs.get(body);
    if (!build) {
      try {
        build = Compile("view", "proto", "isRecord", "clear", "copy", "slow", "unwrapped", "mark", `"use strict"; return ${body};`);
      } catch (error) {
        // Respect hosts which disable string compilation (CSP, --disallow-code-generation-from-strings).
        if (error instanceof EvalError) return undefined;
        throw error;
      }
      programs.set(body, build);
    }
    const view = setPrototype(new View(storage), viewPrototype);
    if (!slow) return build(view, objectPrototype);
    const bytes = new Bytes(storage);
    return build(
      view,
      objectPrototype,
      isRecord,
      () => fill(bytes, 0),
      (src, offset) => set(bytes, src, offset),
      slow,
      unwrapped,
      (pos) => {
        bytes[size - 1] = pos;
      },
    );
  };
  const factory = (shape, storage, slow) => compile(shape, storage, slow, false);
  Object.defineProperty(factory, "signature", { value: (shapes, storage, slow) => compile(shapes, storage, slow, true) });
  return factory;
}
