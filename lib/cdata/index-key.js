/**
 * @file index-key.js
 * @module cdata/index-key
 * @description Fast canonical integer property-key parsers shared by Pointer and Array proxies.
 */

/**
 * Signed integer index for canonical base-10 keys ("0", "12", "-1", "-12");
 * `undefined` for any non-integer property key (avoids regex on hot path).
 *
 * @param {string|symbol} prop
 * @returns {number|undefined}
 */
export function signedIndex(prop) {
  if (typeof prop !== "string") return undefined;
  const len = prop.length;
  if (len === 0) return undefined;
  const c0 = prop.charCodeAt(0);
  if (len === 1) return c0 >= 48 && c0 <= 57 ? c0 - 48 : undefined;
  let start = 0;
  let neg = false;
  if (c0 === 45) {
    const c1 = prop.charCodeAt(1);
    if (c1 <= 48 || c1 > 57) return undefined;
    if (len === 2) return -(c1 - 48);
    neg = true;
    start = 1;
  } else if (c0 <= 48 || c0 > 57) {
    return undefined;
  }
  if (len - start <= 9) {
    let acc = 0;
    for (let i = start; i < len; i++) {
      const d = prop.charCodeAt(i) - 48;
      if (d < 0 || d > 9) return undefined;
      acc = acc * 10 + d;
    }
    return neg ? -acc : acc;
  }
  for (let i = start; i < len; i++) {
    const c = prop.charCodeAt(i);
    if (c < 48 || c > 57) return undefined;
  }
  return Number.parseInt(prop, 10);
}

/**
 * Non-negative canonical base-10 integer index ("0", "1", "42");
 * `NaN` for non-canonical strings ("01", "1.0", "1e2", "1 ", "", "-1") or symbols.
 *
 * @param {string|symbol} prop
 * @returns {number}
 */
export function nonNegativeIndex(prop) {
  if (typeof prop !== "string") return Number.NaN;
  const len = prop.length;
  if (len === 0) return Number.NaN;
  const c0 = prop.charCodeAt(0);
  if (len === 1) return c0 >= 48 && c0 <= 57 ? c0 - 48 : Number.NaN;
  if (c0 <= 48 || c0 > 57) return Number.NaN;
  if (len <= 9) {
    let acc = c0 - 48;
    for (let i = 1; i < len; i++) {
      const d = prop.charCodeAt(i) - 48;
      if (d < 0 || d > 9) return Number.NaN;
      acc = acc * 10 + d;
    }
    return acc;
  }
  for (let i = 1; i < len; i++) {
    const c = prop.charCodeAt(i);
    if (c < 48 || c > 57) return Number.NaN;
  }
  return Number(prop);
}
