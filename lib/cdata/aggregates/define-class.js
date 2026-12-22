/**
 * @file define-class.js
 * @module cdata/aggregates/define-class
 * @description Class-producing helpers (`defineStruct` / `defineUnion`) backed
 * by functional `struct()` / `union()` definitions.
 */

function applyLayoutOptions(Cls, options) {
  if (!options || typeof options !== "object") return;
  if (options.pack !== undefined) Cls._pack_ = options.pack;
  else if (options.packed === true) Cls._pack_ = 1;
  if (options.align !== undefined) Cls._align_ = options.align;
  if (options.layout !== undefined) Cls._layout_ = options.layout;
  if (options.swapped === true) Cls._swappedbytes_ = true;
  if (options.anonymousOrder !== undefined) Cls._anonymous_ = options.anonymousOrder;
  else if (options.anonymous !== undefined) Cls._anonymous_ = options.anonymous;
}

export function createClassDefiners({ struct, union, Structure, Union }) {
  function defineStruct(fields, options) {
    const def = struct(fields, options);
    class AutoStruct extends Structure {}
    applyLayoutOptions(AutoStruct, options);
    // Set `_fields_` before caching `_structDef`, since `_fields_` setter clears `_structDef`.
    AutoStruct._fields_ = fields;
    AutoStruct._structDef = def;
    return AutoStruct;
  }

  function defineUnion(fields, options) {
    const def = union(fields, options);
    class AutoUnion extends Union {}
    applyLayoutOptions(AutoUnion, options);
    AutoUnion._fields_ = fields;
    AutoUnion._structDef = def;
    return AutoUnion;
  }

  return { defineStruct, defineUnion };
}
