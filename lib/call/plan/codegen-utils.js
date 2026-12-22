export const Compile = Function;
export const quote = JSON.stringify;
export const View = DataView;
export const Bytes = Uint8Array;
export const Int8 = Int8Array;
export const Int16 = Int16Array;
export const Uint16 = Uint16Array;
export const Int32 = Int32Array;
export const Uint32 = Uint32Array;
export const Float32 = Float32Array;
export const Float64 = Float64Array;
export const apply = Reflect.apply;
export const hasOwn = Object.hasOwn;
export const objectPrototype = Object.prototype;

const isInteger = Number.isSafeInteger;
const IDENT_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const methodTables = new WeakMap();

export function isSafeIdent(name) {
  return IDENT_RE.test(name) && name !== "__proto__";
}

// Field names are data, including "__proto__", quotes and newlines. Emit only computed string
// literals, bounded numeric offsets and method names from our own table.
export function fieldKey(name) {
  if (typeof name !== "string") throw new TypeError("Invalid native record key");
  return quote(name);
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

export function zeroWrites(offset, size, aligned = true) {
  let code = "",
    pos = offset,
    rem = size;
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
