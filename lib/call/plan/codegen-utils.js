export const Compile = Function;
const quote = JSON.stringify;
export const View = DataView;
export const Bytes = Uint8Array;
export const Int8 = Int8Array;
export const Int16 = Int16Array;
export const Uint16 = Uint16Array;
export const Int32 = Int32Array;
export const Uint32 = Uint32Array;
export const BigInt64 = BigInt64Array;
export const Float32 = Float32Array;
export const Float64 = Float64Array;
export const isView = ArrayBuffer.isView;
export const apply = Reflect.apply;
export const hasOwn = Object.hasOwn;
export const objectPrototype = Object.prototype;

const isInteger = Number.isSafeInteger;
const IDENT_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const methodTables = new WeakMap();

function isSafeIdent(name) {
  return IDENT_RE.test(name) && name !== "__proto__";
}

// Field names are data, including "__proto__", quotes and newlines. Emit only computed string
// literals, bounded numeric offsets and method names from our own table.
export function fieldKey(name) {
  if (typeof name !== "string") throw new TypeError("Invalid native record key");
  return quote(name);
}

export function objectPropKey(name) {
  if (isSafeIdent(name)) return name;
  const key = fieldKey(name);
  return name === "__proto__" ? `[${key}]` : key;
}

export function propReadExpr(target, name) {
  const key = fieldKey(name);
  const access = isSafeIdent(name) ? `${target}.${name}` : `${target}[${key}]`;
  return name in objectPrototype ? `(hasOwn(${target}, ${key}) ? ${access} : undefined)` : access;
}

export function byteIndex(n, size) {
  if (!isInteger(n) || n < 0 || n > size) throw new RangeError("Invalid native record offset");
  return n;
}

export function fieldByteSize(method) {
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
      throw new TypeError("Unsupported numeric field size");
  }
}

export function fieldZeroStore(method, absOff, aligned = true) {
  switch (method) {
    case "Bool":
    case "Int8":
    case "Uint8":
      return aligned ? `u8[${absOff}] = 0;` : `view.setUint8(${absOff}, 0);`;
    case "Int16":
    case "Uint16":
      return aligned && (absOff & 1) === 0 ? `u16[${absOff >>> 1}] = 0;` : `view.setUint16(${absOff}, 0, true);`;
    case "Int32":
    case "Uint32":
    case "Float32":
      return aligned && (absOff & 3) === 0 ? `u32[${absOff >>> 2}] = 0;` : `view.setUint32(${absOff}, 0, true);`;
    case "Float64":
      return aligned && (absOff & 7) === 0 ? `f64[${absOff >>> 3}] = 0;` : `view.setFloat64(${absOff}, 0, true);`;
    default:
      throw new TypeError("Unsupported numeric field zero store");
  }
}

export function fieldReadExpr(method, offset, aligned = true) {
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

export function scalarFastCondition(method, expr) {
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

export function ctypesScalarFastCondition(method, expr) {
  switch (method) {
    case "Float32":
    case "Float64":
      return `typeof ${expr} === "number"`;
    case "Bool":
      return `typeof ${expr} === "boolean"`;
    case "Int8":
    case "Uint8":
    case "Int16":
    case "Uint16":
    case "Int32":
      return `typeof ${expr} === "number" && (${expr} | 0) === ${expr}`;
    case "Uint32":
      return `typeof ${expr} === "number" && ((${expr} >>> 0) === ${expr} || (${expr} | 0) === ${expr})`;
    case "Int64":
    case "Uint64":
      return `((typeof ${expr} === "number" && (${expr} | 0) === ${expr}) || typeof ${expr} === "bigint")`;
    default:
      throw new TypeError("Unsupported ctypes scalar kind");
  }
}

export function scalarSlotStore(method, offset, size, expr) {
  const lo = byteIndex(offset, size);
  const hi = byteIndex(offset + 4, size);
  byteIndex(offset + 8, size);
  if ((lo & 7) !== 0) throw new RangeError("Unaligned scalar call slot");
  const w0 = lo >>> 2,
    w1 = hi >>> 2;
  switch (method) {
    case "Float32":
      return `f32[${w0}] = ${expr};`;
    case "Float64":
      return `f64[${lo >>> 3}] = ${expr};`;
    case "Bool":
      return `u32[${w0}] = ${expr} ? 1 : 0;`;
    case "Int8":
    case "Uint8":
    case "Int16":
    case "Uint16":
    case "Int32":
    case "Uint32":
      return `u32[${w0}] = ${expr};`;
    case "Int64":
    case "Uint64":
      return `if (typeof ${expr} === "bigint") { b64[${lo >>> 3}] = ${expr}; } else { u32[${w0}] = ${expr}; u32[${w1}] = ${expr} >> 31; }`;
    default:
      throw new TypeError("Unsupported scalar slot store");
  }
}

export function zeroWrites(offset, size, aligned = true) {
  let code = "",
    pos = offset,
    rem = size;
  if (aligned && (pos & 7) === 4 && rem >= 4) {
    code += `u32[${pos >>> 2}] = 0;\n`;
    pos += 4;
    rem -= 4;
  }
  while (rem >= 8) {
    code += aligned && (pos & 7) === 0 ? `f64[${pos >>> 3}] = 0;\n` : `view.setFloat64(${pos}, 0, true);\n`;
    pos += 8;
    rem -= 8;
  }
  if (rem >= 4) {
    code += aligned && (pos & 3) === 0 ? `u32[${pos >>> 2}] = 0;\n` : `view.setUint32(${pos}, 0, true);\n`;
    pos += 4;
    rem -= 4;
  }
  if (rem >= 2) {
    code += aligned && (pos & 1) === 0 ? `u16[${pos >>> 1}] = 0;\n` : `view.setUint16(${pos}, 0, true);\n`;
    pos += 2;
    rem -= 2;
  }
  if (rem === 1) {
    code += aligned ? `u8[${pos}] = 0;\n` : `view.setUint8(${pos}, 0);\n`;
  }
  return code;
}

export function computeStructZeroPlan(sc, argOff, argSize, methods) {
  if (sc.def?.isUnion === true) {
    return { upfrontZeros: zeroWrites(argOff, argSize, true), zeroMissingFields: false };
  }
  const spans = sc.fields
    .map((f) => {
      const fSize = fieldByteSize(methods[f.kind]);
      return [f.offset, f.offset + fSize];
    })
    .sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < spans.length; i++) {
    if (spans[i][0] < spans[i - 1][1]) {
      return { upfrontZeros: zeroWrites(argOff, argSize, true), zeroMissingFields: false };
    }
  }
  let gapZeros = "",
    cursor = 0;
  for (let i = 0; i < spans.length; i++) {
    const [s, e] = spans[i];
    if (s > cursor) gapZeros += zeroWrites(argOff + cursor, s - cursor, true);
    cursor = e;
  }
  if (argSize > cursor) gapZeros += zeroWrites(argOff + cursor, argSize - cursor, true);
  return { upfrontZeros: gapZeros, zeroMissingFields: true };
}

export function makeNumericMethodTable(CType) {
  if (CType !== null && typeof CType === "object") {
    const cached = methodTables.get(CType);
    if (cached !== undefined) return cached;
    const table = {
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
    methodTables.set(CType, table);
    return table;
  }
  return {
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
}
