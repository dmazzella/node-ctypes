/**
 * @file aggregate-factory.js
 * @module cdata/aggregates/aggregate-factory
 * @description Shared layout compilation, `_anonymous_` field promotion,
 * buffer initialization, and nested-view helpers for `struct()` and `union()`.
 */
import { normalizePack } from "./layout.js";
import { declareFields, promotedFields } from "./fields.js";
import { compileFieldAccessors } from "./field-access.js";
import { AggregateBytes, aggregateView } from "./aggregate-bytes.js";
import { buildWrapper } from "./wrap.js";
import { registerForeignMemory } from "../../memory/ownership.js";
import { isMirror } from "../../memory/mirror.js";
import { kFromBytes } from "./Structure.js";

/**
 * Declares fields, compiles scalar/pointer accessors, and computes recursive
 * `_anonymous_` promotion and clash sets shared by `struct()` and `union()`.
 */
export function prepareAggregateFields(fields, options, { isStruct, sizeof, _isStruct, _isArrayType, _isBitField, native }) {
  const swapped = options.swapped === true;
  const packValue = normalizePack(options.pack ?? (options.packed ? 1 : 0));
  const { base, fieldDefs, fieldMap, size, alignment } = declareFields(fields, options, {
    isStruct,
    pack: packValue,
    swapped,
    sizeof,
    _isStruct,
    _isArrayType,
    _isBitField,
    native,
  });

  const clearKeepAlivesOnScalarWrite = !isStruct && fieldDefs.some((field) => field.isPointer || field.type?._isPointerValued || field.isNested || field.isArray);
  const { fieldReaders, fieldWriters } = compileFieldAccessors(fieldDefs, native, clearKeepAlivesOnScalarWrite ? { clearKeepAlivesOnScalarWrite: true } : undefined);

  const anonymousOwner = promotedFields(fieldDefs, options.anonymousOrder);
  const anonymousFieldNames = Object.create(null);
  for (const name of anonymousOwner.keys()) anonymousFieldNames[name] = true;

  // Python: a field promoted by `_anonymous_` replaces an outer field of the
  // same name, the anonymous field itself included.
  let anonymousClash;
  for (const field of fieldDefs) {
    if (anonymousFieldNames[field.name] === true) {
      (anonymousClash ??= new Set()).add(field.name);
      delete fieldReaders[field.name];
      delete fieldWriters[field.name];
    }
  }
  const lookupField = anonymousClash === undefined ? (name) => fieldMap.get(name) : (name) => (anonymousClash.has(name) ? undefined : fieldMap.get(name));

  return {
    base,
    packValue,
    swapped,
    fieldDefs,
    fieldMap,
    size,
    alignment,
    fieldReaders,
    fieldWriters,
    anonymousOwner,
    anonymousFieldNames,
    anonymousClash,
    lookupField,
  };
}

/**
 * Populates an aggregate buffer from an initializer object using precompiled
 * writers (falling back to `def.set` when `set` was overridden or for promoted
 * `_anonymous_` fields).
 */
export function populateAggregateBuffer(def, defaultSet, anonymousOwner, values, buf = new AggregateBytes(def.size)) {
  const { fields: fieldDefs, fieldWriters, anonymousClash } = def;
  const writers = def.set === defaultSet ? fieldWriters : undefined;
  for (const field of fieldDefs) {
    const name = field.name;
    if (anonymousClash?.has(name)) continue;
    if (!Object.hasOwn(values, name)) continue;
    if (writers === undefined) {
      if (values[name] !== undefined) def.set(buf, name, values[name]);
      continue;
    }
    const value = values[name];
    if (value === undefined) continue;
    const write = writers[name];
    if (write !== undefined) write(buf, value);
    else def.set(buf, name, value);
  }

  if (anonymousOwner.size > 0) {
    for (const name of anonymousOwner.keys()) {
      if (Object.hasOwn(values, name) && values[name] !== undefined) {
        def.set(buf, name, values[name]);
      }
    }
  }
  return buf;
}

/**
 * Returns a live view over a nested struct/union field (`Structure`/`Union`
 * class or functional `struct()`/`union()` definition).
 */
export function readNestedAggregateField(buf, field, owner, instanceTag) {
  if (owner === undefined) registerForeignMemory(buf);
  if (field.cls !== undefined) return field.cls[kFromBytes](buf.subarray(field.offset, field.offset + field.size), owner);
  const nestedBuf = aggregateView(buf, field.offset, field.size);
  if (field.type.create) {
    const handler = isMirror(nestedBuf)
      ? (field._mirroredHandler ??= buildWrapper(field.type, { instanceTag, exposeAnonymous: true, mirrored: true }))
      : (field._nestedHandler ??= buildWrapper(field.type, { instanceTag, exposeAnonymous: true, mirrored: false }));
    return new Proxy(nestedBuf, handler);
  }
  return field.type.toObject(nestedBuf);
}
