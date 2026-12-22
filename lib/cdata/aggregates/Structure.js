/**
 * @file Structure.js
 * @module cdata/aggregates/Structure
 * @description Structure base class for Python ctypes-compatible structures.
 *
 * This module provides the `Structure` base class that users extend to create
 * custom struct types with automatic field management, memory layout, and
 * field accessors on the class prototype (as Python field descriptors).
 *
 * **Python ctypes Compatibility**:
 * Direct equivalent to Python's `ctypes.Structure` class with `_fields_` attribute.
 *
 * @example Basic Structure subclass
 * ```javascript
 * import { Structure, c_int32, c_float } from 'node-ctypes';
 *
 * class Point extends Structure {
 *   static _fields_ = [
 *     ['x', c_int32],
 *     ['y', c_int32]
 *   ];
 * }
 *
 * const pt = new Point({ x: 10, y: 20 });
 * console.log(pt.x, pt.y); // 10 20
 * pt.x = 42;
 * console.log(pt.x); // 42
 * ```
 *
 * @example Positional arguments
 * ```javascript
 * const pt = new Point(10, 20); // x=10, y=20
 * ```
 *
 * @example Viewing existing memory
 * ```javascript
 * const buffer = Buffer.alloc(8);
 * const pt = Point.from_buffer(buffer); // Python: Point.from_buffer(buf)
 * pt.x = 100;
 * ```
 *
 * @example Array-style _fields_ (Python ctypes compatible)
 * ```javascript
 * class Rect extends Structure {
 *   static _fields_ = [
 *     ['x', c_int32],
 *     ['y', c_int32],
 *     ['width', c_int32],
 *     ['height', c_int32]
 *   ];
 * }
 * ```
 *
 * @example Object-style _fields_ (alternative syntax)
 * ```javascript
 * class Rect extends Structure {
 *   static _fields_ = {
 *     x: c_int32,
 *     y: c_int32,
 *     width: c_int32,
 *     height: c_int32
 *   };
 * }
 * ```
 */
import { createCFieldClass } from "./CField.js";
import { AggregateBytes, SlabBytes } from "./aggregate-bytes.js";
import { writeArrayField, writeNestedField } from "./field-access.js";
import { checkOtherEndian, promotedFields, anonymousFieldsInOrder } from "./fields.js";
import { parameterTypeName, ctypesTypeName, cdataName } from "../../protocol/type-names.js";
import { scalarAccessors, swappedScalarType } from "../scalars/scalar-io.js";
import { AttributeError } from "../../protocol/errors.js";
import { kMirrorBase, mirrorsActive, mirrorBase, mirroredAccessors, flush } from "../../memory/mirror.js";
import { structClass as kCtor, structLayout as kDef, kDefaultFromParam, byrefOwners, isFunctionPointer } from "../../protocol/brands.js";
import { kResizeMemory, offsetArgument, sourceBytes, registerForeignMemory, copyInstance, addressBuffer, inDllBuffer, boundMemory, internalView } from "../../memory/ownership.js";
import { isGccLayout, normalizeAlign, normalizePack } from "./layout.js";

export const kFromBytes = Symbol("fromBytes");
export const kFromCallbackBytes = Symbol("fromCallbackBytes");
export const kFromCallbackSlab = Symbol("fromCallbackSlab");
export const kHasDefaultConstructor = Symbol("hasDefaultConstructor");
// Static method of Structure / Union: builds the layout definition of a class.
export const kBuildLayout = Symbol("buildLayout");
const setBytes = Uint8Array.prototype.set;
const kRawBytes = Symbol("rawBytes");
const fnToString = Function.prototype.toString;
const SIMPLE_EMPTY_CLASS_RE = /^class(?:\s+[A-Za-z_$][\w$]*)?(?:\s+extends\s+[A-Za-z_$][\w$.]*)?\s*\{\s*\}$/;
// Python ValueError for an entry of `_fields_` that is not a pair or a triple.
const MALFORMED_FIELDS = "_fields_ must be a sequence of (name, C type) pairs or (name, C type, bit size) triples";

function isLineTerm(ch) {
  return ch === "\n" || ch === "\r" || ch === "\u2028" || ch === "\u2029";
}

function tokenizeClassSource(src) {
  const tokens = [];
  const len = src.length;
  let i = 0;
  let line = 0;

  const advanceNewline = (ch) => {
    if (ch === "\r" && src[i] === "\n") i++;
    line++;
  };

  const scanTemplate = () => {
    while (i < len) {
      const ch = src[i++];
      if (ch === "\\") {
        if (i < len) {
          const esc = src[i++];
          if (isLineTerm(esc)) advanceNewline(esc);
        }
        continue;
      }
      if (isLineTerm(ch)) {
        advanceNewline(ch);
        continue;
      }
      if (ch === "`") return true;
      if (ch === "$" && src[i] === "{") {
        i++;
        let depth = 1;
        while (i < len && depth > 0) {
          const t = nextOne();
          if (t === null) return false;
          if (t.value === "{") depth++;
          else if (t.value === "}") depth--;
        }
        if (depth !== 0) return false;
      }
    }
    return false;
  };

  function nextOne() {
    while (i < len) {
      const ch = src[i];
      if (ch === " " || ch === "\t" || ch === "\v" || ch === "\f" || ch === "\ufeff") {
        i++;
        continue;
      }
      if (isLineTerm(ch)) {
        i++;
        advanceNewline(ch);
        continue;
      }
      if (ch === "/" && src[i + 1] === "/") {
        i += 2;
        while (i < len && !isLineTerm(src[i])) i++;
        continue;
      }
      if (ch === "/" && src[i + 1] === "*") {
        i += 2;
        while (i + 1 < len && !(src[i] === "*" && src[i + 1] === "/")) {
          const c = src[i++];
          if (isLineTerm(c)) advanceNewline(c);
        }
        if (i + 1 >= len) return null;
        i += 2;
        continue;
      }
      // Conservatively bail out on `/` (division vs regex literal ambiguity).
      if (ch === "/") return null;
      const tokLine = line;
      if (ch === '"' || ch === "'") {
        const quote = ch;
        i++;
        while (i < len && src[i] !== quote) {
          if (src[i] === "\\") {
            i++;
            if (i < len) {
              const esc = src[i++];
              if (isLineTerm(esc)) advanceNewline(esc);
            }
          } else {
            if (src[i] === "\n" || src[i] === "\r") return null;
            i++;
          }
        }
        if (i >= len) return null;
        i++;
        return { kind: "lit", value: quote, line: tokLine };
      }
      if (ch === "`") {
        i++;
        if (!scanTemplate()) return null;
        return { kind: "lit", value: "`", line: tokLine };
      }
      if ((ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_" || ch === "$") {
        const start = i++;
        while (i < len) {
          const c = src[i];
          if ((c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || (c >= "0" && c <= "9") || c === "_" || c === "$") i++;
          else break;
        }
        return { kind: "id", value: src.slice(start, i), line: tokLine };
      }
      if (ch >= "0" && ch <= "9") {
        const start = i++;
        while (i < len && /[0-9a-zA-Z_.]/.test(src[i])) i++;
        return { kind: "lit", value: src.slice(start, i), line: tokLine };
      }
      if ((ch === "+" || ch === "-") && src[i + 1] === ch) {
        i += 2;
        return { kind: "op", value: ch + ch, line: tokLine };
      }
      i++;
      return { kind: "punc", value: ch, line: tokLine };
    }
    return { kind: "eof", value: "", line };
  }

  while (true) {
    const t = nextOne();
    if (t === null) return null;
    if (t.kind === "eof") break;
    tokens.push(t);
  }
  return tokens;
}

// Conservative check: returns true only when `c` is an ES class with no
// explicit `constructor` and no non-static instance field initializers, so
// `new Ctor(kRawBytes, ...)` cannot trigger user initialization side effects.
function isDefaultConstructorClass(c) {
  const src = fnToString.call(c);
  if (SIMPLE_EMPTY_CLASS_RE.test(src)) return true;
  if (!/^class(?:\s|\{)/.test(src)) return false;
  const tokens = tokenizeClassSource(src);
  if (tokens === null || tokens.length < 3 || tokens[0].value !== "class") return false;
  let idx = 1;
  let pDepth = 0;
  let bDepth = 0;
  while (idx < tokens.length) {
    const v = tokens[idx].value;
    if (v === "(") pDepth++;
    else if (v === ")") pDepth--;
    else if (v === "[") bDepth++;
    else if (v === "]") bDepth--;
    else if (v === "{" && pDepth === 0 && bDepth === 0) {
      idx++;
      break;
    }
    idx++;
  }
  if (idx >= tokens.length) return false;

  const skipBalanced = (open, close) => {
    if (tokens[idx]?.value !== open) return false;
    let d = 1;
    idx++;
    while (idx < tokens.length && d > 0) {
      const v = tokens[idx++].value;
      if (v === open) d++;
      else if (v === close) d--;
    }
    return d === 0;
  };

  while (idx < tokens.length) {
    const t = tokens[idx];
    if (t.value === "}") return idx === tokens.length - 1;
    if (t.value === ";") {
      idx++;
      continue;
    }

    let isStatic = false;
    if (t.kind === "id" && t.value === "static") {
      const next = tokens[idx + 1];
      if (!next || next.value === "=" || next.value === ";" || next.value === "}") return false;
      if (next.value === "(") {
        idx++;
        if (!skipBalanced("(", ")") || !skipBalanced("{", "}")) return false;
        continue;
      }
      if (next.value === "{") {
        idx++;
        if (!skipBalanced("{", "}")) return false;
        continue;
      }
      isStatic = true;
      idx++;
    }

    let cur = tokens[idx];
    if (!cur) return false;
    let hasModifier = false;
    if (cur.kind === "id" && cur.value === "async" && tokens[idx + 1]?.line === cur.line && (tokens[idx + 1]?.value === "*" || tokens[idx + 1]?.kind === "id")) {
      hasModifier = true;
      cur = tokens[++idx];
    }
    if (cur?.value === "*") {
      hasModifier = true;
      cur = tokens[++idx];
    } else if (!hasModifier && cur?.kind === "id" && (cur.value === "get" || cur.value === "set") && tokens[idx + 1]?.kind === "id") {
      hasModifier = true;
      cur = tokens[++idx];
    }

    if (cur?.kind !== "id") return false;
    if (!isStatic) {
      idx++;
      if (cur.value === "constructor" || tokens[idx]?.value !== "(") return false;
      if (!skipBalanced("(", ")") || !skipBalanced("{", "}")) return false;
      continue;
    }

    idx++;
    if (tokens[idx]?.value === "(") {
      if (!skipBalanced("(", ")") || !skipBalanced("{", "}")) return false;
      continue;
    }
    if (hasModifier) return false;
    if (tokens[idx]?.value === ";" || tokens[idx]?.value === "}") continue;
    if (tokens[idx]?.value !== "=") return false;
    idx++;
    const val = tokens[idx];
    if (!val) return false;
    let endLine;
    if (val.value === "[") {
      if (!skipBalanced("[", "]")) return false;
      endLine = tokens[idx - 1].line;
    } else if (val.value === "{") {
      if (!skipBalanced("{", "}")) return false;
      endLine = tokens[idx - 1].line;
    } else {
      if (val.value === "-" || val.value === "+") idx++;
      const atom = tokens[idx];
      if (!atom || (atom.kind !== "lit" && atom.kind !== "id")) return false;
      endLine = atom.line;
      idx++;
    }
    const after = tokens[idx];
    if (!after) return false;
    if (after.value === ";") {
      idx++;
      continue;
    }
    if (after.value === "}" || (after.line > endLine && (after.kind === "id" || after.value === "*"))) continue;
    return false;
  }
  return false;
}

function isPlainObject(value) {
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

// Names of `_fields_` entries without validating them (pairs, triples or an object).
function rawFieldEntries(fields) {
  if (Array.isArray(fields)) return fields.filter((entry) => Array.isArray(entry) && typeof entry[0] === "string");
  if (typeof fields === "object" && fields !== null) return Object.entries(fields);
  return [];
}

// Own `_anonymous_` of a class as an array of names, undefined without one.
// Python: any sequence (a string is its characters), else TypeError.
function anonymousNames(Ctor) {
  if (!Object.hasOwn(Ctor, "_anonymous_")) return undefined;
  const names = Ctor._anonymous_;
  if (Array.isArray(names)) return names;
  if (typeof names === "string" || (names !== null && typeof names === "object" && typeof names[Symbol.iterator] === "function")) return [...names];
  throw new TypeError("_anonymous_ must be a sequence");
}

/**
 * Creates the Structure base class with required dependencies injected.
 *
 * @param {Function} alloc - Memory allocation function
 * @param {Function} struct - Struct definition function
 * @param {Function} bitfield - Bitfield helper function for Python-style [name, type, bits] syntax
 * @param {Function} ptrToBuffer - View of native memory
 * @param {Function} sizeof - sizeof function (CField validation)
 * @returns {{Structure: Function, BigEndianStructure: Function, LittleEndianStructure: Function, CDataAggregate: Function, CField: Function, libraryBases: WeakSet}}
 *   Structure classes, their base shared with Union, the field descriptor
 *   class and the set of library base classes (Union adds its own)
 * @private
 */
export function createStructureClass(alloc, struct, bitfield, ptrToBuffer, sizeof) {
  const { CField, makeCFieldObject } = createCFieldClass(sizeof, bitfield);
  // Buffer of the instance, read by the prototype field accessors.
  const kBuffer = Symbol("buffer");
  // Definition (layout) owned by each class, see `static get _structDef`.
  const kStructDef = Symbol("structDef");

  // A field view keeps its containing instance alive, never the other way round.
  const kBase = Symbol("base");
  // kBase of an instance that owns its memory (constructor, from_buffer_copy, resize).
  const kOwned = Symbol("owned");
  // Names of the fields with an accessor installed by us, per prototype and per class.
  const installedNames = new WeakMap();
  const installedClassNames = new WeakMap();
  const defaultCtorCache = new WeakMap();
  // Names that stay library properties even when used as fields.
  const reservedNames = new Set(["_buffer", "_structDef"]);
  const reservedClassNames = new Set([
    "name",
    "length",
    "prototype",
    "_fields_",
    "_anonymous_",
    "_pack_",
    "_align_",
    "_layout_",
    "_swapped_",
    "_swappedbytes_",
    "_structDef",
    "size",
    "alignment",
    "fields",
    "create",
    "from_buffer",
    "from_buffer_copy",
    "from_address",
    "in_dll",
    "from_param",
    "toObject",
    "fromObject",
    "_buildStruct",
    "_finalizeFields",
    "_baseLayoutClass",
    "_fieldMap",
    "_layoutOptions",
    "_isUnion",
  ]);
  // Properties the library reads on any type object to classify it (and
  // `then`, read by `await`): a field with one of these names cannot be a
  // class attribute without making the class look like another kind of type.
  const typeMarkerNames = new Set([
    "then",
    "_type",
    "_type_",
    "_size",
    "_length_",
    "_pointerTo",
    "_pointerType",
    "_isSimpleCData",
    "_isSimpleCDataInstance",
    "_isPointerValued",
    "_isFuncPtr",
    "_isFuncPtrField",
    "_isArrayType",
    "_isStructType",
    "_isBitField",
    "_isBoolean",
    "_isHResult",
    "_charKind",
    "_cEquivalent",
    "_acceptsPointerValues",
    "_signed",
    "_reader",
    "_writer",
    "_readerBE",
    "_writerBE",
    "_fromSlot",
    "_native",
    "_buffer",
    "_objects",
    "_arrayType",
    "_swappedType",
    "_as_parameter_",
    "_check_retval_",
    "__ctype_be__",
    "__ctype_le__",
    "elementType",
    "getSize",
    "getLength",
    "getAlignment",
  ]);
  const isClassFieldName = (name) => !reservedClassNames.has(name) && !typeMarkerNames.has(name) && !(name in Function.prototype);
  const finalizedClasses = new WeakSet();
  // Library base classes (Structure, Union, their byte-order variants): never finalized.
  const libraryBases = new WeakSet();
  // Classes whose layout is being built (a class that contains itself).
  const building = new WeakSet();
  const kLayoutOf = Symbol("layoutOf");

  // Bit field `[name, type, width]` of `_fields_`, with CPython's checks in
  // its order: byte order of the type (byte-swapped layouts), width compared
  // with the type size, a type that allows bit fields, an integral width.
  function bitFieldEntry(name, type, width, swapped) {
    if (swapped) checkOtherEndian(type);
    // Python bool and int are integers.
    const bits = typeof width === "boolean" || typeof width === "bigint" ? Number(width) : width;
    if (typeof bits !== "number") throw new TypeError(`'<=' not supported between instances of '${parameterTypeName(width)}' and 'int'`);
    const size = type._size ?? (typeof type.getSize === "function" ? type.getSize() : type.size);
    if (!(bits > 0 && bits <= (typeof size === "number" ? size * 8 : Infinity))) throw new RangeError(`number of bits invalid for bit field '${name}'`);
    let declaration;
    try {
      declaration = bitfield(type, Number.isInteger(bits) ? bits : 1);
    } catch (error) {
      // Python names the swapped type (c_float_be).
      if (swapped && error instanceof TypeError && type._isSimpleCData === true) throw new TypeError(`bit fields not allowed for type ${ctypesTypeName(swappedScalarType(type))}`);
      throw error;
    }
    if (!Number.isInteger(bits)) throw new TypeError("an integer is required");
    return declaration;
  }

  // Python (_swapped_meta.__setattr__): the `_fields_` of a byte-swapped
  // layout are converted to their other-endian types, `desc[1]` of each
  // entry, before the layout attributes and the fields are checked.
  function checkSwappedFields(fields) {
    if (fields === null || (typeof fields !== "object" && typeof fields !== "string")) throw new TypeError(`'${parameterTypeName(fields)}' object is not iterable`);
    const list = typeof fields === "string" ? [...fields] : Array.isArray(fields) ? fields : Object.entries(fields);
    for (const entry of list) {
      const desc = typeof entry === "string" ? [...entry] : entry;
      if (!Array.isArray(desc)) throw new TypeError(`'${parameterTypeName(entry)}' object is not subscriptable`);
      if (desc.length < 2) throw new RangeError(`${typeof entry === "string" ? "string" : "tuple"} index out of range`);
      const type = desc[1];
      if (type === null || (typeof type !== "object" && typeof type !== "function")) throw new TypeError("issubclass() arg 1 must be a class");
      // CPython reads `__ctype_be__` of an instance too: the field check reports it.
      if (typeof type === "object" && cdataName(type) !== undefined && type._pointerTo === undefined && type._isStructType !== true) continue;
      checkOtherEndian(type);
    }
  }

  function makeCField(field, offsetOverride, swapped = false) {
    const byteOffset = offsetOverride ?? field.offset;
    const isBitfield = field.isBitField === true;
    const byteSize = isBitfield ? (field.baseSize ?? field.type?._size ?? field.size) : field.size;
    const bitOffset = isBitfield ? (field.bitOffset ?? 0) : 0;
    const bitSize = isBitfield ? (field.bitSize ?? field.bits ?? 0) : byteSize * 8;
    const size = isBitfield ? (bitSize << 16) + bitOffset : byteSize;
    const isAnonymous = field.isAnonymous === true;
    const declaredType = field.cls ?? field.baseType ?? field.type;
    // A function pointer field stores its prototype's instances: its type is the prototype (CPython).
    const ownType = declaredType?._isFuncPtrField === true ? declaredType._pointerTo : declaredType;
    // Python: a scalar field of a byte-swapped layout has the swapped type
    // (c_int in a BigEndianStructure is c_int.__ctype_be__), as its arrays do.
    const fieldType = swapped && typeof ownType === "function" && ownType._isSimpleCData === true ? swappedScalarType(ownType) : ownType;
    return makeCFieldObject({
      name: field.name,
      type: fieldType,
      offset: byteOffset,
      size,
      byte_offset: byteOffset,
      byte_size: byteSize,
      is_bitfield: isBitfield,
      bit_offset: bitOffset,
      bit_size: bitSize,
      is_anonymous: isAnonymous,
    });
  }

  // Python (`_fields_ is final`): a class is final once it has a layout in
  // use: `_fields_` assigned, an instance, a field of another class, the
  // base of a materialized class.
  function assignClassFields(Ctor, fields) {
    if (finalizedClasses.has(Ctor)) throw new AttributeError("_fields_ is final");
    Object.defineProperty(Ctor, "_fields_", { value: fields, writable: true, enumerable: true, configurable: true });
    Ctor._structDef = null;
    finalizeFields(Ctor);
  }

  // Python: a class with its own `_abstract_` (any value) and the library
  // bases (`_CData`, Structure, Union) have no instances; Structure.size
  // stays 0 (Node API).
  const isAbstract = (Ctor) => Object.hasOwn(Ctor, "_abstract_") || Object.hasOwn(Ctor, kBuildLayout) || Ctor === CDataAggregate;

  function finalizeFields(Ctor) {
    if (finalizedClasses.has(Ctor)) return;
    if (Object.hasOwn(Ctor, "_fields_")) {
      const fields = Ctor._fields_;
      Object.defineProperty(Ctor, "_fields_", {
        get() {
          return fields;
        },
        set(value) {
          assignClassFields(this, value);
        },
        enumerable: true,
        configurable: false,
      });
    }
    finalizedClasses.add(Ctor);
    const own = Ctor[kStructDef];
    if (own?.owner === Ctor) own.finalized = !isAbstract(Ctor);
  }

  // Layout entry of the instances of a class; `finalized` (the fast path) is
  // false for an abstract class, which takes the slow path and its TypeError.
  function instanceLayoutEntry(Ctor) {
    const own = Ctor[kStructDef];
    if (own !== undefined && own.owner === Ctor && own.finalized) return own;
    if (isAbstract(Ctor)) throw new TypeError("abstract class");
    if (own === undefined || own.owner !== Ctor) Ctor._buildStruct();
    finalizeFields(Ctor);
    return Ctor[kStructDef];
  }

  function hasDefaultConstructorChain(Ctor) {
    for (let c = Ctor; typeof c === "function" && c !== CDataAggregate; c = Object.getPrototypeOf(c)) {
      if (libraryBases.has(c)) continue;
      let ok = defaultCtorCache.get(c);
      if (ok === undefined) {
        ok = isDefaultConstructorClass(c);
        defaultCtorCache.set(c, ok);
      }
      if (!ok) return false;
    }
    return true;
  }

  function buildInitializers(def) {
    const orderedWriters = new Array(def.fields.length);
    const namedWriters = Object.create(null);
    const fieldWriters = def.fieldWriters;
    const clash = def.anonymousClash;
    for (let i = 0; i < def.fields.length; i++) {
      const field = def.fields[i];
      const name = field.name;
      if (clash?.has(name) === true) {
        orderedWriters[i] = (buf, val) => def.set(buf, name, val);
        continue;
      }
      const slowWrite = fieldWriters?.[name];
      if (slowWrite !== undefined) {
        if (field.type?._isSimpleCData === true && !field.isBitField && !field.isPointer) {
          const offset = field.offset;
          const rawWrite = scalarAccessors(field.type, field.swapped === true).writer;
          if (rawWrite !== undefined) {
            const fast = (buf, val) => {
              if (typeof val !== "object" || val === null) rawWrite(buf, offset, val);
              else slowWrite(buf, val);
            };
            orderedWriters[i] = fast;
            namedWriters[name] = fast;
            continue;
          }
        }
        orderedWriters[i] = slowWrite;
        namedWriters[name] = slowWrite;
      } else if (field.isNested) {
        const writeNested = (buf, val) => writeNestedField(buf, field, val);
        orderedWriters[i] = writeNested;
        if (!field.isAnonymous) namedWriters[name] = writeNested;
      } else if (field.isArray) {
        const writeArr = (buf, val) => writeArrayField(buf, field, val);
        orderedWriters[i] = writeArr;
        namedWriters[name] = writeArr;
      } else {
        orderedWriters[i] = (buf, val) => def.set(buf, name, val);
      }
    }
    return { orderedWriters, namedWriters };
  }

  function makeFromBytesFactory(Ctor, def) {
    const size = def.size;
    const mirrored = mirrorsActive;
    if (hasDefaultConstructorChain(Ctor)) {
      return mirrored
        ? (buf, owner) => {
            if (buf.length < size) throw new RangeError(`Buffer size (${buf.length}) is smaller than struct size (${size})`);
            return new Ctor(kRawBytes, buf, def, owner, mirrorBase(buf));
          }
        : (buf, owner) => {
            if (buf.length < size) throw new RangeError(`Buffer size (${buf.length}) is smaller than struct size (${size})`);
            return new Ctor(kRawBytes, buf, def, owner);
          };
    }
    function RawAggregateView(buf, owner) {
      this[kBuffer] = buf;
      this[kDef] = def;
      this[kBase] = owner;
      if (mirrored) this[kMirrorBase] = mirrorBase(buf);
    }
    RawAggregateView.prototype = Ctor.prototype;
    return (buf, owner) => {
      if (buf.length < size) throw new RangeError(`Buffer size (${buf.length}) is smaller than struct size (${size})`);
      return new RawAggregateView(buf, owner);
    };
  }

  // Own property `name` of the class or of a class it extends, up to the
  // shared base, other than a CField installed here (a user static or a
  // library member such as `size` keeps its meaning).
  function classMember(Ctor, name) {
    for (let c = Ctor; typeof c === "function"; c = Object.getPrototypeOf(c)) {
      if (Object.hasOwn(c, name) && !installedClassNames.get(c)?.includes(name)) return true;
      if (c === CDataAggregate) return false;
    }
    return false;
  }

  // Python: fields are descriptors of the class (CField), not attributes of
  // the instance. Here accessors on the class prototype, shared by all
  // instances: a Proxy per instance cost ~20 ns per access. The fast path
  // uses the precompiled reader/writer of the class definition.
  function installFieldAccessors(Ctor, def) {
    const proto = Ctor.prototype;
    Object.defineProperty(proto, kCtor, { value: Ctor, configurable: true });
    for (const name of installedNames.get(proto) ?? []) {
      delete proto[name];
    }
    for (const name of installedClassNames.get(Ctor) ?? []) {
      delete Ctor[name];
    }
    installedClassNames.delete(Ctor);
    const names = [];
    const classFieldDescriptors = new Map();
    // Python (MakeAnonFields): the fields promoted by `_anonymous_` are set on
    // the class after its own fields, so a promoted name replaces an outer one;
    // a nested anonymous field is not set, its fields are (recursively).
    // CPython (MakeFields) reads each name from the anonymous type: a name
    // that type replaces with a field it promotes itself is that field.
    const effectiveField = (owner, name, offset) => {
      const field = owner.anonymousClash?.has(name) === true ? undefined : owner.fields.find((f) => f.name === name);
      if (field !== undefined) return { field, offset: offset + field.offset, swapped: owner.swapped === true };
      const via = promotedFields(owner.fields, owner.anonymousOrder).get(name);
      return via === undefined ? undefined : effectiveField(via.type, name, offset + via.offset);
    };
    const promote = (owner, baseOffset) => {
      for (const sub of owner.fields) {
        if (sub.isAnonymous === true && Array.isArray(sub.type?.fields)) {
          promote(sub.type, baseOffset + sub.offset);
          continue;
        }
        const resolved = effectiveField(owner, sub.name, baseOffset) ?? { field: sub, offset: baseOffset + sub.offset, swapped: owner.swapped === true };
        names.push(sub.name);
        classFieldDescriptors.set(sub.name, makeCField(resolved.field, resolved.offset, resolved.swapped));
      }
    };
    for (const field of def.fields) {
      names.push(field.name);
      classFieldDescriptors.set(field.name, makeCField(field, field.offset, def.swapped === true));
    }
    for (const field of anonymousFieldsInOrder(def.fields, def.anonymousOrder)) promote(field.type, field.offset);
    const installedClass = [];
    for (const [name, descriptor] of classFieldDescriptors) {
      if (!isClassFieldName(name) || classMember(Ctor, name)) continue;
      Object.defineProperty(Ctor, name, {
        value: descriptor,
        enumerable: false,
        configurable: true,
        writable: false,
      });
      installedClass.push(name);
    }
    installedClassNames.set(Ctor, installedClass);
    const installed = [];
    const nestedClasses = new Map();
    const arrayFields = new Map();
    for (const field of def.fields) {
      if (def.anonymousClash?.has(field.name) === true) continue;
      if (field.isNested && !field.isAnonymous && field.cls !== undefined) nestedClasses.set(field.name, field);
      else if (field.isArray && !field.isAnonymous) arrayFields.set(field.name, field);
    }
    const mirrored = mirrorsActive;
    const mirrorAcc = mirrored ? mirroredAccessors(def) : undefined;
    for (const name of new Set(names)) {
      if (reservedNames.has(name)) continue;
      const nested = nestedClasses.get(name);
      if (nested !== undefined) {
        const { cls, offset, size } = nested;
        const end = offset + size;
        const nestedOwn = cls[kStructDef];
        const nestedFromBytes = nestedOwn?.owner === cls && nestedOwn.finalized ? nestedOwn.fromBytes : null;
        Object.defineProperty(proto, name, {
          get:
            nestedFromBytes !== null
              ? function () {
                  return nestedFromBytes(this[kBuffer].subarray(offset, end), this);
                }
              : function () {
                  return cls[kFromBytes](this[kBuffer].subarray(offset, end), this);
                },
          set(value) {
            writeNestedField(this[kBuffer], nested, value);
          },
          enumerable: false,
          configurable: true,
        });
        installed.push(name);
        continue;
      }
      const arrField = arrayFields.get(name);
      if (arrField !== undefined) {
        const { offset, size, type: arrType } = arrField;
        const end = offset + size;
        const charKind = arrType._charKind;
        const wrapSlice = arrType._wrapSlice;
        let getter;
        if (!mirrored) {
          if (charKind !== undefined) {
            getter = function () {
              const buf = this[kBuffer];
              return arrType.getValue(offset === 0 && size === buf.length ? buf : buf.subarray(offset, end));
            };
          } else if (wrapSlice !== undefined) {
            getter = function () {
              return wrapSlice(this[kBuffer], offset, size, this);
            };
          } else {
            getter = function () {
              return def.get(this[kBuffer], name, this);
            };
          }
        } else if (charKind !== undefined) {
          getter = function () {
            if (this[kMirrorBase] === undefined) {
              const buf = this[kBuffer];
              return arrType.getValue(offset === 0 && size === buf.length ? buf : buf.subarray(offset, end));
            }
            return def.get(this[kBuffer], name, this);
          };
        } else {
          getter = function () {
            return def.get(this[kBuffer], name, this);
          };
        }
        Object.defineProperty(proto, name, {
          get: getter,
          set(value) {
            writeArrayField(this[kBuffer], arrField, value);
          },
          enumerable: false,
          configurable: true,
        });
        installed.push(name);
        continue;
      }
      const read = def.fieldReaders?.[name];
      const write = def.fieldWriters?.[name];
      if (!mirrored) {
        Object.defineProperty(proto, name, {
          get:
            read !== undefined
              ? function () {
                  return read(this[kBuffer]);
                }
              : function () {
                  return def.get(this[kBuffer], name, this);
                },
          set:
            write !== undefined
              ? function (value) {
                  write(this[kBuffer], value);
                }
              : function (value) {
                  def.set(this[kBuffer], name, value);
                },
          enumerable: false,
          configurable: true,
        });
      } else {
        const mirrorRead = mirrorAcc.fieldReaders[name];
        const mirrorWrite = mirrorAcc.fieldWriters[name];
        Object.defineProperty(proto, name, {
          get:
            read !== undefined
              ? function () {
                  const base = this[kMirrorBase];
                  return base === undefined ? read(this[kBuffer]) : mirrorRead(this[kBuffer], base);
                }
              : function () {
                  return def.get(this[kBuffer], name, this);
                },
          set:
            write !== undefined
              ? function (value) {
                  const base = this[kMirrorBase];
                  if (base === undefined) write(this[kBuffer], value);
                  else mirrorWrite(this[kBuffer], value, base);
                }
              : function (value) {
                  def.set(this[kBuffer], name, value);
                },
          enumerable: false,
          configurable: true,
        });
      }
      installed.push(name);
    }
    installedNames.set(proto, installed);
  }

  // Field names declared by a class (its `_fields_`, those of its bases and
  // the names promoted by `_anonymous_`), read without building the layout.
  const declaredNamesCache = new WeakMap();
  function declaredFieldNames(Ctor) {
    const fields = Ctor._fields_;
    if (fields === undefined || fields === null) return undefined;
    const cached = declaredNamesCache.get(Ctor);
    if (cached !== undefined && cached.fields === fields) return cached.names;
    const names = new Set();
    collectDeclaredNames(Ctor, names, new Set());
    declaredNamesCache.set(Ctor, { fields, names });
    return names;
  }

  function collectDeclaredNames(type, names, seen) {
    if (seen.has(type)) return;
    seen.add(type);
    if (typeof type === "object" && type !== null && Array.isArray(type.fields)) {
      for (const field of type.fields) names.add(field.name);
      for (const name of Object.keys(type.anonymousFieldNames ?? {})) names.add(name);
      return;
    }
    const types = new Map();
    const anonymous = [];
    for (let c = type; typeof c === "function" && c.prototype instanceof CDataAggregate; c = Object.getPrototypeOf(c)) {
      if (Object.hasOwn(c, "_fields_")) {
        for (const [name, fieldType] of rawFieldEntries(c._fields_)) {
          names.add(name);
          if (!types.has(name)) types.set(name, fieldType);
        }
      }
      if (Object.hasOwn(c, "_anonymous_") && Array.isArray(c._anonymous_)) anonymous.push(...c._anonymous_);
    }
    for (const name of anonymous) {
      const fieldType = types.get(name);
      if ((typeof fieldType === "function" && fieldType.prototype instanceof CDataAggregate) || (typeof fieldType === "object" && fieldType !== null)) {
        collectDeclaredNames(fieldType, names, seen);
      }
    }
  }

  // Python: a field is a class attribute (CField) as soon as the class
  // exists. A static `_fields_` runs no code when the class is defined, so
  // the shared base has this Proxy as prototype: a name not found on the
  // class reaches it, and a declared field name builds the layout (which
  // installs the descriptors as own properties of the class).
  // The Proxy itself is a receiver too (e.g. `CDataAggregate`'s parent probed
  // by _baseLayoutClass or util.inspect): it declares no fields. Its target
  // inherits from Function.prototype, so the prototype chain of the classes
  // still reaches Function.prototype (`S instanceof Function`).
  const classAttributes = new Proxy(Object.create(Function.prototype), {
    get(target, prop, receiver) {
      if (typeof prop === "string" && typeof receiver === "function" && receiver !== classAttributes && declaredFieldNames(receiver)?.has(prop) === true && isClassFieldName(prop)) {
        receiver._finalizeFields();
        if (Object.hasOwn(receiver, prop)) return receiver[prop];
      }
      return Reflect.get(target, prop, receiver);
    },
  });

  /**
   * Base class shared by Structure and Union (Python: `_ctypes._CData`): the
   * two are separate classes, as in Python, with the same instance protocol.
   *
   * @class CDataAggregate
   * @private
   */
  class CDataAggregate {
    constructor(a0, a1, a2, a3, a4) {
      if (a0 === kRawBytes && arguments.length >= 4) {
        this[kBuffer] = a1;
        this[kDef] = a2;
        this[kBase] = a3;
        if (mirrorsActive) this[kMirrorBase] = a4;
        return;
      }
      const entry = instanceLayoutEntry(new.target);
      const def = entry.def;
      const buf = new AggregateBytes(def.size);
      // Only a plain object is an initialization by name. Everything else is
      // positional (Python): ctypes instances (RECT(point), P(c_int(5))),
      // arrays and bytes (S(b"abcd") initializes the first field). To view
      // existing memory as a structure: from_buffer / from_address.
      const argc = arguments.length;
      if (argc > 0) {
        if (argc === 1 && typeof a0 === "object" && a0 !== null && isPlainObject(a0)) {
          const named = entry.namedWriters;
          for (const k in a0) {
            if (Object.hasOwn(a0, k)) {
              const write = named[k];
              if (write !== undefined) write(buf, a0[k]);
              else def.set(buf, k, a0[k]);
            }
          }
        } else {
          // CPython includes `_anonymous_` fields in positional order, e.g. `Outer(Inner(1), 2)`,
          // and sets each value before checking the count.
          const ordered = entry.orderedWriters;
          const fieldCount = ordered.length;
          if (argc <= fieldCount) {
            if (argc === 1) {
              ordered[0](buf, a0);
            } else if (argc === 2) {
              ordered[0](buf, a0);
              ordered[1](buf, a1);
            } else if (argc === 3) {
              ordered[0](buf, a0);
              ordered[1](buf, a1);
              ordered[2](buf, a2);
            } else if (argc === 4) {
              ordered[0](buf, a0);
              ordered[1](buf, a1);
              ordered[2](buf, a2);
              ordered[3](buf, a3);
            } else {
              for (let i = 0; i < argc; i++) {
                ordered[i](buf, arguments[i]);
              }
            }
          } else {
            for (let i = 0; i < fieldCount; i++) {
              ordered[i](buf, arguments[i]);
            }
            throw new TypeError("too many initializers");
          }
        }
      }
      this[kBuffer] = buf;
      this[kDef] = def;
      this[kBase] = kOwned;
      if (mirrorsActive) this[kMirrorBase] = undefined;
    }

    static [kFromBytes](buf, owner) {
      const own = this[kStructDef];
      if (own !== undefined && own.owner === this && own.finalized) {
        return own.fromBytes(buf, owner);
      }
      return instanceLayoutEntry(this).fromBytes(buf, owner);
    }

    static [kHasDefaultConstructor]() {
      return instanceLayoutEntry(this).defaultConstructor;
    }

    static [kFromCallbackBytes](bytes) {
      const entry = instanceLayoutEntry(this);
      if (entry.defaultConstructor) {
        const pooled = bytes.byteLength < bytes.buffer.byteLength;
        const buf = pooled ? new SlabBytes(bytes.buffer, bytes.byteOffset, bytes.byteLength) : Buffer.isBuffer(bytes) ? bytes : new AggregateBytes(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        return entry.fromBytes(buf, kOwned);
      }
      const value = new this();
      const target = value[kBuffer];
      // Copy into the constructor's storage: it may already have published a field view.
      setBytes.call(target, bytes);
      if (mirrorsActive) flush(target, 0, bytes.length);
      return value;
    }

    static [kFromCallbackSlab](ab, offset, size) {
      return this[kFromBytes](new SlabBytes(ab, offset, size), kOwned);
    }

    // Memory and definition of the instance.
    get _buffer() {
      return this[kBuffer];
    }

    // resize() (memory/ownership.js): the memory the instance owns, or a
    // new (larger, already filled) buffer for it.
    [kResizeMemory](buffer) {
      if (buffer === undefined) return this[kBase] === kOwned && this[kMirrorBase] === undefined ? this[kBuffer] : undefined;
      const def = this[kDef];
      if (buffer.length < def.size) throw new RangeError(`Buffer size (${buffer.length}) is smaller than struct size (${def.size})`);
      this[kBuffer] = buffer;
      this[kBase] = kOwned;
      if (mirrorsActive) this[kMirrorBase] = mirrorBase(buffer);
    }

    get _structDef() {
      return this[kDef];
    }

    get [Symbol.toStringTag]() {
      return this[kCtor]?.name || "Structure";
    }

    // Fields are not own properties (as in Python): JSON.stringify and
    // util.inspect show them through toObject().
    toJSON() {
      return this.toObject();
    }

    [Symbol.for("nodejs.util.inspect.custom")](depth, options, inspect) {
      return `${this[kCtor]?.name || "Structure"} ${inspect(this.toObject(), options)}`;
    }

    static get _fields_() {
      return undefined;
    }

    static set _fields_(fields) {
      assignClassFields(this, fields);
    }

    static _finalizeFields() {
      const def = this._structDef || this._buildStruct();
      finalizeFields(this);
      return def;
    }

    // Static getters for size, alignment, and fields (enables use as nested type)
    static get size() {
      const def = this._structDef || this._buildStruct();
      return def.size;
    }

    static get alignment() {
      const def = this._structDef || this._buildStruct();
      return def.alignment;
    }

    static get fields() {
      const def = this._structDef || this._buildStruct();
      return def.fields;
    }

    /**
     * Create an instance that shares memory with an existing Buffer.
     * Writes through the instance propagate to the source buffer.
     *
     * Python ctypes parity: `Structure.from_buffer(source, offset=0)`.
     *
     * @param {Buffer} source - Existing Buffer to alias.
     * @param {number} [offset=0] - Byte offset into source.
     * @returns {Structure} A new instance sharing memory with source.
     */
    static from_buffer(source, offset = 0) {
      offset = offsetArgument(offset);
      const def = this._structDef || this._buildStruct();
      const bytes = sourceBytes(source, offset, def.size, "from_buffer");
      registerForeignMemory(source, bytes);
      // Buffer: subarray (keeps the synchronization of native copies).
      return this[kFromBytes](Buffer.isBuffer(bytes) ? bytes.subarray(offset, offset + def.size) : Buffer.from(bytes.buffer, bytes.byteOffset + offset, def.size));
    }

    /**
     * Create an instance whose buffer is a copy of the source bytes.
     * Writes to the instance do NOT affect the source.
     *
     * Python ctypes parity: `Structure.from_buffer_copy(source, offset=0)`.
     *
     * @param {Buffer|Uint8Array} source - Bytes to copy from.
     * @param {number} [offset=0] - Byte offset into source.
     * @returns {Structure} A new instance with its own buffer.
     */
    static from_buffer_copy(source, offset = 0) {
      offset = offsetArgument(offset);
      const def = this._structDef || this._buildStruct();
      const bytes = sourceBytes(source, offset, def.size, "from_buffer_copy");
      const copy = new AggregateBytes(def.size);
      copyInstance(copy, 0, def.size, bytes, offset, def);
      return this[kFromBytes](copy, kOwned);
    }

    /**
     * Create an instance that maps an existing memory address.
     * Caller is responsible for ensuring the memory at `address` stays valid
     * and is at least `sizeof(this)` bytes.
     *
     * Python ctypes parity: `Structure.from_address(address)`.
     *
     * @param {bigint|number} address - Raw memory address.
     * @returns {Structure} A new instance viewing the memory at address.
     */
    static from_address(address) {
      if (!ptrToBuffer) {
        throw new Error("from_address requires the native module (not loaded)");
      }
      const def = this._structDef || this._buildStruct();
      const buf = addressBuffer(address, def.size, ptrToBuffer);
      return this[kFromBytes](buf);
    }

    /**
     * Bind the class to an exported global variable in a shared library.
     * Python ctypes parity: `S.in_dll(library, name)`.
     */
    static in_dll(library, name) {
      const def = this._structDef || this._buildStruct();
      return this[kFromBytes](inDllBuffer(library, name, def.size, ptrToBuffer));
    }

    /**
     * Default CPython `from_param` hook so subclasses can delegate via `super.from_param(value)`.
     */
    static from_param(value) {
      if (value instanceof this) return value;
      if (value !== null && (typeof value === "object" || typeof value === "function") && !isFunctionPointer(value)) {
        const parameter = value._as_parameter_;
        if (parameter !== undefined) return this.from_param(parameter);
      }
      throw new TypeError(`expected ${this.name} instance instead of ${parameterTypeName(value)}`);
    }

    static {
      CDataAggregate.from_param[kDefaultFromParam] = true;
    }

    // Build the underlying struct definition and cache it on the constructor
    // Definition of the class itself: a subclass does not inherit the one of
    // its base (it has its own layout, see _buildStruct).
    static get _structDef() {
      const own = this[kStructDef];
      return own !== undefined && own.owner === this ? own.def : undefined;
    }

    static set _structDef(def) {
      // null/undefined invalidates the cache (the layout is rebuilt).
      if (def === null || def === undefined) {
        delete this[kStructDef];
        return;
      }
      // { owner, def }: a subclass inherits the property but is not `owner`.
      const { orderedWriters, namedWriters } = buildInitializers(def);
      const defaultConstructor = hasDefaultConstructorChain(this);
      Object.defineProperty(this, kStructDef, {
        value: {
          owner: this,
          def,
          orderedWriters,
          namedWriters,
          defaultConstructor,
          fromBytes: makeFromBytesFactory(this, def),
          finalized: finalizedClasses.has(this) && !isAbstract(this),
        },
        configurable: true,
        writable: true,
      });
      installFieldAccessors(this, def);
      if (Object.hasOwn(this, "_fields_")) finalizeFields(this);
    }

    // Base class with a layout (Python: the subclass extends its fields),
    // null for the library bases (Structure, Union, BigEndianStructure...).
    static _baseLayoutClass() {
      const parent = Object.getPrototypeOf(this);
      if (this === CDataAggregate) return null;
      for (let c = parent; typeof c === "function" && c.prototype instanceof CDataAggregate; c = Object.getPrototypeOf(c)) {
        if (Object.hasOwn(c, "_fields_") || c._structDef !== undefined) return parent;
      }
      return null;
    }

    // `_fields_` of the class as [name, type] pairs in declaration order
    // (an object would put names such as "1" first), with bit fields as
    // `[name, type, bits]` and (if `withAnonymous`) the fields of `_anonymous_`
    // as { anonymous: true, type, cls }. `base` is the layout of the base
    // class: `_anonymous_` may also name one of its fields (Python).
    static _fieldMap(withAnonymous = true, base = null) {
      const fields = Object.hasOwn(this, "_fields_") ? this._fields_ : {};
      let entries;
      if (Array.isArray(fields)) {
        const swapped = this._swappedbytes_ === true || this._swapped_ === true;
        entries = fields.map((entry) => {
          // Python: a non-iterable entry is a TypeError, a wrong length a
          // ValueError; a string is the sequence of its characters.
          if (typeof entry === "string") entry = [...entry];
          if (!Array.isArray(entry)) throw new TypeError(`'${parameterTypeName(entry)}' object is not iterable`);
          if (entry.length !== 2 && entry.length !== 3) throw new RangeError(MALFORMED_FIELDS);
          const [name, type] = entry;
          if (typeof name !== "string") throw new TypeError(`CField() argument 'name' must be str, not ${name === null || name === undefined ? "None" : parameterTypeName(name)}`);
          // Python sizeof() of a value that is not a ctypes type.
          if (type === null || (typeof type !== "object" && typeof type !== "function")) throw new TypeError("this type has no size");
          if (typeof type === "object" && (byrefOwners.has(type) || (type._isBitField !== true && cdataName(type) !== undefined && type._pointerTo === undefined && type._isStructType !== true))) {
            throw new TypeError(`type of field '${name}' must be a C type`);
          }
          if (entry.length === 2) return [name, type];
          return [name, bitFieldEntry(name, type, entry[2], swapped)];
        });
      } else if (typeof fields === "string") {
        throw new RangeError(MALFORMED_FIELDS);
      } else if (typeof fields === "object" && fields !== null) {
        entries = Object.entries(fields);
      } else if (fields === undefined) {
        entries = [];
      } else {
        throw new TypeError(`'${parameterTypeName(fields)}' object is not iterable`);
      }

      const anonymousList = withAnonymous ? anonymousNames(this) : undefined;
      if (anonymousList !== undefined) {
        const anonymous = new Set(anonymousList);
        const declaredNames = new Set(entries.map(([name]) => name));
        for (const anonName of anonymous) {
          if (!declaredNames.has(anonName) && !base?.fields.some((field) => field.name === anonName)) {
            throw new AttributeError(`type object '${this.name}' has no attribute '${anonName}'`);
          }
        }
        let anonymousError;
        const swappedLayout = this._swappedbytes_ === true || this._swapped_ === true;
        entries = entries.map(([name, type]) => {
          if (!anonymous.has(name)) return [name, type];
          // Structure/Union class: its definition, and the class for the instances.
          if (typeof type === "function" && typeof type._buildStruct === "function") {
            return [name, { anonymous: true, type: type._finalizeFields(), cls: type }];
          }
          // Python: an anonymous field must be a structure or union
          // (MakeAnonFields reads its _fields_ after the fields are checked).
          if (typeof type !== "object" || type === null || !Array.isArray(type.fields)) {
            // Python names the other-endian type of a byte-swapped layout (c_long_be).
            let named = type?._isBitField === true ? type.baseType : type;
            if (swappedLayout) named = named?._isSimpleCData === true ? swappedScalarType(named) : (named?._swappedType ?? named);
            anonymousError ??= new AttributeError(`type object '${ctypesTypeName(named)}' has no attribute '_fields_'`);
            return [name, type];
          }
          return [name, { anonymous: true, type }];
        });
        if (anonymousError !== undefined) entries.anonymousError = anonymousError;
      }
      return entries;
    }

    // Layout options of the class (inherited, as getattr in Python):
    // `_pack_`, `_layout_`, `_align_` and byte order.
    static _layoutOptions() {
      const options = {};
      // Python checks `_layout_`, then `_align_`, then `_pack_`.
      if (this._layout_ !== undefined && this._layout_ !== "ms" && this._layout_ !== "gcc-sysv") isGccLayout(this._layout_, 0);
      const align = this._align_ !== undefined ? normalizeAlign(this._align_) : undefined;
      if (this._pack_ !== undefined && this._pack_ !== null) {
        options.pack = normalizePack(this._pack_);
        options.packed = options.pack !== 0;
      }
      // Python ctypes: "ms" (Windows, or with _pack_) or "gcc-sysv" bitfield layout.
      if (this._layout_ !== undefined) {
        options.layout = this._layout_;
        // Python: `_pack_` with the gcc-sysv layout, before the fields.
        isGccLayout(this._layout_, options.pack ?? 0, options.pack !== undefined);
      }
      // Python ctypes: `_align_` raises the minimum alignment of the type.
      if (align !== undefined) options.align = align;
      // Python ctypes: `_swappedbytes_` (or the BigEndianStructure /
      // LittleEndianStructure base class) requests byte-swapped fields.
      // We only officially support LE hosts, so `swapped: true` ⇒ BE layout.
      if (this._swappedbytes_ === true || this._swapped_ === true) {
        options.swapped = true;
      }
      return options;
    }

    // Build the underlying definition (struct() or union(), see kBuildLayout)
    // and cache it on the constructor.
    static _buildStruct() {
      const own = this._structDef;
      if (own !== undefined) return own;
      // Python: `_CData` has no layout kind (neither Structure nor Union).
      if (typeof this[kBuildLayout] !== "function") throw new TypeError("abstract class");
      // Python: a class cannot be a field of itself, directly or through other classes.
      if (building.has(this)) throw new AttributeError("Structure or union cannot contain itself");
      building.add(this);
      try {
        return this[kLayoutOf]();
      } finally {
        building.delete(this);
      }
    }

    static [kLayoutOf]() {
      // Python: materializing a class finalizes the `_fields_` of its bases.
      for (let c = Object.getPrototypeOf(this); typeof c === "function" && c.prototype instanceof CDataAggregate && !libraryBases.has(c); c = Object.getPrototypeOf(c)) finalizeFields(c);
      const Base = this._baseLayoutClass();
      const base = Base === null ? null : Base._structDef || Base._buildStruct();
      // Python: a subclass without its own _fields_ has the layout of its base.
      if (base !== null && !Object.hasOwn(this, "_fields_")) {
        this._structDef = base;
        return base;
      }
      // Python: the layout attributes are checked before the fields.
      if (this._swappedbytes_ === true || this._swapped_ === true) checkSwappedFields(this._fields_);
      const layoutOptions = this._layoutOptions();
      const entries = this._fieldMap(true, base);
      // `_anonymous_` names of base fields mark them anonymous in this layout.
      const anonymousOrder = anonymousNames(this)?.slice();
      const anonymousBase = base !== null && anonymousOrder !== undefined ? anonymousOrder.filter((name) => !entries.some(([own]) => own === name)) : undefined;
      const def = this[kBuildLayout](entries, { ...layoutOptions, base, anonymousBase, anonymousOrder });
      if (entries.anonymousError !== undefined) throw entries.anonymousError;
      this._structDef = def;
      return def;
    }

    // Node.js API: `create(buffer)` views the bytes (as from_buffer), other
    // values construct a new instance.
    static create(values) {
      if (values === undefined) return new this();
      const def = this._structDef || this._buildStruct();
      if (Buffer.isBuffer(values)) {
        // Caller memory: pointer arithmetic from the instance stays inside it.
        // A ctypes buffer (create_string_buffer, an array) is viewed as is.
        if (cdataName(values) === undefined) return this[kFromBytes](boundMemory(values));
        return this[kFromBytes](values._buffer ?? values);
      }
      // If values is instance of this class, return it
      if (values && values._buffer && values[kDef] === def) {
        return values;
      }
      return new this(values);
    }

    // toObject: accept Buffer, instance or plain buffer
    static toObject(bufOrInst) {
      const def = this._structDef || this._buildStruct();
      if (bufOrInst && bufOrInst._buffer) {
        return internalView(() => def.toObject(bufOrInst._buffer));
      }
      return def.toObject(bufOrInst);
    }

    // fromObject: write plain object into buffer
    static fromObject(bufOrInst, obj) {
      const def = this._structDef || this._buildStruct();
      const buf = bufOrInst && bufOrInst._buffer ? bufOrInst._buffer : bufOrInst;
      return def.fromObject(buf, obj);
    }

    // Instance convenience
    get(fieldName) {
      return this[kDef].get(this[kBuffer], fieldName, this);
    }

    set(fieldName, value) {
      return this[kDef].set(this[kBuffer], fieldName, value);
    }

    getFields(fieldNames) {
      const def = this[kDef];
      const buf = this[kBuffer];
      const result = {};
      for (const name of fieldNames) {
        result[name] = def.get(buf, name, this);
      }
      return result;
    }

    toObject() {
      // The instance's own memory: nothing to register as caller memory.
      return internalView(() => this[kDef].toObject(this[kBuffer]));
    }
  }
  Object.defineProperty(CDataAggregate, "length", { value: 0, configurable: true });
  // `x instanceof S` and the library's type probes (`S._isSimpleCData`, ...)
  // find their answer here, before the Proxy prototype.
  Object.defineProperty(CDataAggregate, Symbol.hasInstance, { value: Function.prototype[Symbol.hasInstance] });
  for (const name of typeMarkerNames) {
    // `"_native" in type` marks a lazily bound ABI descriptor (core/types.js).
    if (name !== "_native") Object.defineProperty(CDataAggregate, name, { value: undefined, writable: true, configurable: true });
  }
  Object.setPrototypeOf(CDataAggregate, classAttributes);

  /**
   * Structure base class for creating C-style structures.
   *
   * Users extend this class and define static `_fields_` to specify the struct layout.
   * The constructor handles memory allocation and field initialization; the
   * fields are accessors of the class prototype (Python: field descriptors)
   * and CField descriptors of the class (`Point.x.offset`).
   *
   * **Python ctypes Compatibility**:
   * Similar to Python's `ctypes.Structure` with:
   * - `_fields_` attribute (array or object)
   * - `_anonymous_` attribute for anonymous fields
   * - `_pack_` attribute for packed structures
   *
   * @class Structure
   *
   * @example Extending Structure
   * ```javascript
   * class Vec3 extends Structure {
   *   static _fields_ = [
   *     ['x', c_float],
   *     ['y', c_float],
   *     ['z', c_float]
   *   ];
   *
   *   // Add custom methods
   *   length() {
   *     return Math.sqrt(this.x**2 + this.y**2 + this.z**2);
   *   }
   * }
   *
   * const v = new Vec3(1.0, 2.0, 3.0);
   * console.log(v.length()); // 3.7416573867739413
   * ```
   *
   * @example Anonymous fields
   * ```javascript
   * class Point extends Structure {
   *   static _fields_ = [['x', c_int32], ['y', c_int32]];
   * }
   *
   * class Circle extends Structure {
   *   static _fields_ = [
   *     ['center', Point],
   *     ['radius', c_int32]
   *   ];
   *   static _anonymous_ = ['center'];
   * }
   *
   * const c = new Circle();
   * c.x = 10; // Access Point.x directly
   * c.y = 20; // Access Point.y directly
   * c.radius = 5;
   * ```
   */
  class Structure extends CDataAggregate {
    static [kBuildLayout](fields, options) {
      return struct(fields, options);
    }
  }

  /**
   * Structure subclass that stores fields in big-endian byte order.
   * Python ctypes parity: `ctypes.BigEndianStructure`.
   *
   * Scalar primitive fields (integers, float, double, bool, char) are
   * byte-swapped transparently on read/write. As in CPython, types without a
   * big-endian form (pointers, function pointers, c_void_p, c_char_p,
   * c_wchar_p, c_wchar) are rejected with "This type does not support other
   * endian".
   */
  class BigEndianStructure extends Structure {
    static _swapped_ = true;
  }

  /**
   * Structure subclass with explicit little-endian layout. On the LE hosts we
   * officially support this is identical to plain Structure; it exists for
   * API symmetry and to document intent.
   * Python ctypes parity: `ctypes.LittleEndianStructure`.
   */
  class LittleEndianStructure extends Structure {
    static _swapped_ = false;
  }

  for (const base of [CDataAggregate, Structure, BigEndianStructure, LittleEndianStructure]) libraryBases.add(base);
  return { Structure, BigEndianStructure, LittleEndianStructure, CDataAggregate, CField, libraryBases };
}
