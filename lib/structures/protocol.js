/** Internal aggregate identity and operations, shared without modifying user declarations. */

export const structArgumentFactories = new WeakMap();
export const structResultReaders = new WeakMap();
export const structGetters = new WeakMap();

// A field may shadow the public constructor property.
export const structClass = Symbol("constructor");

/**
 * The Structure / Union class of an instance: its own marker when the class
 * has fields, else its constructor if that is an aggregate class (an empty
 * Structure), not a field named `constructor`.
 */
export function aggregateClassOf(instance) {
  const cls = instance[structClass];
  if (cls !== undefined) return cls;
  const ctor = instance.constructor;
  return typeof ctor === "function" && typeof ctor._buildStruct === "function" ? ctor : undefined;
}
