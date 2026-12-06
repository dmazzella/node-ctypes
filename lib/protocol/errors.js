/**
 * Raised when a foreign function call cannot convert one of the passed
 * arguments (Python ctypes `ctypes.ArgumentError`). Subclass of `TypeError`.
 *
 * @example
 * ```javascript
 * try {
 *   abs("12");
 * } catch (e) {
 *   if (e instanceof ArgumentError) console.log(e.message); // "argument 1: TypeError: ..."
 * }
 * ```
 */
export class ArgumentError extends TypeError {
  constructor(message, options) {
    super(message, options);
    this.name = "ArgumentError";
  }
}

/**
 * Python's AttributeError: a missing library export (`lib.missing`,
 * `lib.__getitem__("missing")`) or an `_anonymous_` name that is not a field.
 * Its `name` is "AttributeError".
 */
export class AttributeError extends Error {}
Object.defineProperty(AttributeError.prototype, "name", { value: "AttributeError", writable: true, configurable: true });
