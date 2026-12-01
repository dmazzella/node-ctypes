/**
 * sqlite.js - Cross-platform SQLite3 wrapper with UDF, aggregate, and collation
 * support built on node-ctypes.
 *
 * Uses the system's preinstalled SQLite shared library (macOS libsqlite3,
 * Linux libsqlite3.so.0, Windows sqlite3.dll / winsqlite3.dll) with zero
 * native SQLite npm dependencies.
 */

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  CDLL,
  CFUNCTYPE,
  POINTER,
  WinDLL,
  WINFUNCTYPE,
  byref,
  c_char_p,
  c_double,
  c_int,
  c_int64,
  c_void_p,
  memoryview_at,
  sizeof,
  string_at,
  util,
} from "node-ctypes";

// Result codes
export const SQLITE_OK = 0;
export const SQLITE_ROW = 100;
export const SQLITE_DONE = 101;

// Fundamental datatypes
export const SQLITE_INTEGER = 1;
export const SQLITE_FLOAT = 2;
export const SQLITE_TEXT = 3;
export const SQLITE_BLOB = 4;
export const SQLITE_NULL = 5;

// Function & collation flags
export const SQLITE_UTF8 = 1;
export const SQLITE_DETERMINISTIC = 0x00000800;
export const SQLITE_DIRECTONLY = 0x00080000;

// Special destructor telling SQLite to copy the string/blob immediately
export const SQLITE_TRANSIENT = new c_void_p(-1n);

const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE_BIGINT = BigInt(Number.MIN_SAFE_INTEGER);

// Non-NULL placeholder buffer for 0-byte TEXT/BLOB values so SQLite does not
// treat a NULL pointer as SQL NULL.
const EMPTY_BUF = Buffer.alloc(1);

function loadSqlite() {
  const candidates = [];
  if (process.env.SQLITE3_LIB) candidates.push(process.env.SQLITE3_LIB);

  const bundledName = process.platform === "win32" ? "sqlite3.dll" : process.platform === "darwin" ? "libsqlite3.dylib" : "libsqlite3.so";
  const bundledPath = fileURLToPath(new URL(`./vendor/${process.platform}-${process.arch}/${bundledName}`, import.meta.url));
  if (existsSync(bundledPath)) candidates.push(bundledPath);

  const found = util.find_library("sqlite3");
  if (found) candidates.push(found);

  if (process.platform === "darwin") {
    candidates.push("/usr/lib/libsqlite3.dylib");
  } else if (process.platform === "linux") {
    candidates.push("libsqlite3.so.0", "libsqlite3.so");
  } else if (process.platform === "win32") {
    candidates.push("sqlite3.dll", "winsqlite3.dll");
  }

  const seen = new Set();
  const errors = [];

  for (const candidate of candidates) {
    if (!candidate || seen.has(candidate)) continue;
    seen.add(candidate);

    const useWinStdcall =
      process.platform === "win32" &&
      process.arch === "ia32" &&
      candidate.toLowerCase().endsWith("winsqlite3.dll");

    const Loader = useWinStdcall ? WinDLL : CDLL;
    const FUNCTYPE = useWinStdcall ? WINFUNCTYPE : CFUNCTYPE;

    try {
      const lib = new Loader(candidate);
      return { lib, FUNCTYPE };
    } catch (err) {
      errors.push(`${candidate}: ${err.message}`);
    }
  }

  throw new Error(`Could not load SQLite3 shared library (${errors.join("; ")})`);
}

const { lib, FUNCTYPE } = loadSqlite();

const XFUNC = FUNCTYPE(null, c_void_p, c_int, POINTER(c_void_p));
const XFINAL = FUNCTYPE(null, c_void_p);
const XCOMPARE = FUNCTYPE(c_int, c_void_p, c_int, c_void_p, c_int, c_void_p);

// node-ctypes enforces CFunctionType on callback argtypes, so NULL function
// pointers are passed as XFUNC(0) / XFINAL(0), matching CPython ctypes.
const NULL_XFUNC = XFUNC(0);
const NULL_XFINAL = XFINAL(0);

// Library metadata & lifecycle
lib.sqlite3_libversion.argtypes = [];
lib.sqlite3_libversion.restype = c_char_p;

lib.sqlite3_open.argtypes = [c_char_p, POINTER(c_void_p)];
lib.sqlite3_open.restype = c_int;

lib.sqlite3_close_v2.argtypes = [c_void_p];
lib.sqlite3_close_v2.restype = c_int;

lib.sqlite3_errmsg.argtypes = [c_void_p];
lib.sqlite3_errmsg.restype = c_char_p;

lib.sqlite3_free.argtypes = [c_void_p];
lib.sqlite3_free.restype = null;

// SQL execution & prepared statements
lib.sqlite3_exec.argtypes = [c_void_p, c_char_p, c_void_p, c_void_p, POINTER(c_void_p)];
lib.sqlite3_exec.restype = c_int;

lib.sqlite3_prepare_v2.argtypes = [c_void_p, c_char_p, c_int, POINTER(c_void_p), POINTER(c_void_p)];
lib.sqlite3_prepare_v2.restype = c_int;

lib.sqlite3_step.argtypes = [c_void_p];
lib.sqlite3_step.restype = c_int;

lib.sqlite3_finalize.argtypes = [c_void_p];
lib.sqlite3_finalize.restype = c_int;

// Columns
lib.sqlite3_column_count.argtypes = [c_void_p];
lib.sqlite3_column_count.restype = c_int;

lib.sqlite3_column_name.argtypes = [c_void_p, c_int];
lib.sqlite3_column_name.restype = c_char_p;

lib.sqlite3_column_type.argtypes = [c_void_p, c_int];
lib.sqlite3_column_type.restype = c_int;

lib.sqlite3_column_int64.argtypes = [c_void_p, c_int];
lib.sqlite3_column_int64.restype = c_int64;

lib.sqlite3_column_double.argtypes = [c_void_p, c_int];
lib.sqlite3_column_double.restype = c_double;

lib.sqlite3_column_text.argtypes = [c_void_p, c_int];
lib.sqlite3_column_text.restype = c_void_p;

lib.sqlite3_column_blob.argtypes = [c_void_p, c_int];
lib.sqlite3_column_blob.restype = c_void_p;

lib.sqlite3_column_bytes.argtypes = [c_void_p, c_int];
lib.sqlite3_column_bytes.restype = c_int;

// Parameter binding
lib.sqlite3_bind_null.argtypes = [c_void_p, c_int];
lib.sqlite3_bind_null.restype = c_int;

lib.sqlite3_bind_int64.argtypes = [c_void_p, c_int, c_int64];
lib.sqlite3_bind_int64.restype = c_int;

lib.sqlite3_bind_double.argtypes = [c_void_p, c_int, c_double];
lib.sqlite3_bind_double.restype = c_int;

lib.sqlite3_bind_text.argtypes = [c_void_p, c_int, c_void_p, c_int, c_void_p];
lib.sqlite3_bind_text.restype = c_int;

lib.sqlite3_bind_blob.argtypes = [c_void_p, c_int, c_void_p, c_int, c_void_p];
lib.sqlite3_bind_blob.restype = c_int;

// User-defined functions & collations
lib.sqlite3_create_function_v2.argtypes = [
  c_void_p,
  c_char_p,
  c_int,
  c_int,
  c_void_p,
  XFUNC,
  XFUNC,
  XFINAL,
  c_void_p,
];
lib.sqlite3_create_function_v2.restype = c_int;

lib.sqlite3_value_type.argtypes = [c_void_p];
lib.sqlite3_value_type.restype = c_int;

lib.sqlite3_value_int64.argtypes = [c_void_p];
lib.sqlite3_value_int64.restype = c_int64;

lib.sqlite3_value_double.argtypes = [c_void_p];
lib.sqlite3_value_double.restype = c_double;

lib.sqlite3_value_text.argtypes = [c_void_p];
lib.sqlite3_value_text.restype = c_void_p;

lib.sqlite3_value_blob.argtypes = [c_void_p];
lib.sqlite3_value_blob.restype = c_void_p;

lib.sqlite3_value_bytes.argtypes = [c_void_p];
lib.sqlite3_value_bytes.restype = c_int;

lib.sqlite3_result_null.argtypes = [c_void_p];
lib.sqlite3_result_null.restype = null;

lib.sqlite3_result_int64.argtypes = [c_void_p, c_int64];
lib.sqlite3_result_int64.restype = null;

lib.sqlite3_result_double.argtypes = [c_void_p, c_double];
lib.sqlite3_result_double.restype = null;

lib.sqlite3_result_text.argtypes = [c_void_p, c_void_p, c_int, c_void_p];
lib.sqlite3_result_text.restype = null;

lib.sqlite3_result_blob.argtypes = [c_void_p, c_void_p, c_int, c_void_p];
lib.sqlite3_result_blob.restype = null;

lib.sqlite3_result_error.argtypes = [c_void_p, c_void_p, c_int];
lib.sqlite3_result_error.restype = null;

lib.sqlite3_aggregate_context.argtypes = [c_void_p, c_int];
lib.sqlite3_aggregate_context.restype = c_void_p;

lib.sqlite3_create_collation_v2.argtypes = [c_void_p, c_char_p, c_int, c_void_p, XCOMPARE, c_void_p];
lib.sqlite3_create_collation_v2.restype = c_int;

function int64ToJs(value) {
  return value >= MIN_SAFE_BIGINT && value <= MAX_SAFE_BIGINT ? Number(value) : value;
}

function readBytes(ptr, nBytes) {
  if (!ptr || nBytes <= 0) return Buffer.alloc(0);
  return Buffer.from(memoryview_at(ptr, nBytes));
}

function readText(ptr, nBytes) {
  if (!ptr || nBytes <= 0) return "";
  return Buffer.from(memoryview_at(ptr, nBytes)).toString("utf8");
}

function readValue(valPtr) {
  const type = lib.sqlite3_value_type(valPtr);
  switch (type) {
    case SQLITE_INTEGER:
      return int64ToJs(lib.sqlite3_value_int64(valPtr));
    case SQLITE_FLOAT:
      return lib.sqlite3_value_double(valPtr);
    case SQLITE_TEXT:
      return readText(lib.sqlite3_value_text(valPtr), lib.sqlite3_value_bytes(valPtr));
    case SQLITE_BLOB:
      return readBytes(lib.sqlite3_value_blob(valPtr), lib.sqlite3_value_bytes(valPtr));
    case SQLITE_NULL:
    default:
      return null;
  }
}

function readColumn(stmt, col) {
  const type = lib.sqlite3_column_type(stmt, col);
  switch (type) {
    case SQLITE_INTEGER:
      return int64ToJs(lib.sqlite3_column_int64(stmt, col));
    case SQLITE_FLOAT:
      return lib.sqlite3_column_double(stmt, col);
    case SQLITE_TEXT:
      return readText(lib.sqlite3_column_text(stmt, col), lib.sqlite3_column_bytes(stmt, col));
    case SQLITE_BLOB:
      return readBytes(lib.sqlite3_column_blob(stmt, col), lib.sqlite3_column_bytes(stmt, col));
    case SQLITE_NULL:
    default:
      return null;
  }
}

function writeResult(ctx, value) {
  if (value === null || value === undefined) {
    lib.sqlite3_result_null(ctx);
    return;
  }
  if (typeof value === "boolean") {
    lib.sqlite3_result_int64(ctx, value ? 1n : 0n);
    return;
  }
  if (typeof value === "bigint") {
    lib.sqlite3_result_int64(ctx, value);
    return;
  }
  if (typeof value === "number") {
    if (Number.isInteger(value) && Number.isSafeInteger(value)) {
      lib.sqlite3_result_int64(ctx, BigInt(value));
    } else {
      lib.sqlite3_result_double(ctx, value);
    }
    return;
  }
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    const buf = Buffer.isBuffer(value) ? value : Buffer.from(value.buffer, value.byteOffset, value.byteLength);
    lib.sqlite3_result_blob(ctx, buf.length > 0 ? buf : EMPTY_BUF, buf.length, SQLITE_TRANSIENT);
    return;
  }
  const buf = Buffer.from(String(value), "utf8");
  lib.sqlite3_result_text(ctx, buf.length > 0 ? buf : EMPTY_BUF, buf.length, SQLITE_TRANSIENT);
}

function writeResultError(ctx, err) {
  const msg = err?.message ?? String(err);
  const buf = Buffer.from(msg, "utf8");
  lib.sqlite3_result_error(ctx, buf.length > 0 ? buf : EMPTY_BUF, buf.length);
}

function bindParam(stmt, index, value) {
  if (value === null || value === undefined) {
    return lib.sqlite3_bind_null(stmt, index);
  }
  if (typeof value === "boolean") {
    return lib.sqlite3_bind_int64(stmt, index, value ? 1n : 0n);
  }
  if (typeof value === "bigint") {
    return lib.sqlite3_bind_int64(stmt, index, value);
  }
  if (typeof value === "number") {
    if (Number.isInteger(value) && Number.isSafeInteger(value)) {
      return lib.sqlite3_bind_int64(stmt, index, BigInt(value));
    }
    return lib.sqlite3_bind_double(stmt, index, value);
  }
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    const buf = Buffer.isBuffer(value) ? value : Buffer.from(value.buffer, value.byteOffset, value.byteLength);
    return lib.sqlite3_bind_blob(stmt, index, buf.length > 0 ? buf : EMPTY_BUF, buf.length, SQLITE_TRANSIENT);
  }
  const buf = Buffer.from(String(value), "utf8");
  return lib.sqlite3_bind_text(stmt, index, buf.length > 0 ? buf : EMPTY_BUF, buf.length, SQLITE_TRANSIENT);
}

function readArgs(argc, argv) {
  const args = new Array(argc);
  for (let i = 0; i < argc; i++) {
    args[i] = readValue(argv[i]);
  }
  return args;
}

export class SqliteError extends Error {
  constructor(message, code) {
    super(message);
    this.name = "SqliteError";
    this.code = code;
  }
}

export function sqliteVersion() {
  return lib.sqlite3_libversion();
}

export class Database {
  #db = null;
  #callbacks = new Map();
  #aggStates = new Map();
  #nextAggId = 1n;

  constructor(filename = ":memory:") {
    const dbPtr = new c_void_p();
    const rc = lib.sqlite3_open(filename, byref(dbPtr));
    if (rc !== SQLITE_OK) {
      const msg = dbPtr.value ? lib.sqlite3_errmsg(dbPtr.value) : `sqlite3_open failed (${rc})`;
      if (dbPtr.value) lib.sqlite3_close_v2(dbPtr.value);
      throw new SqliteError(msg, rc);
    }
    this.#db = dbPtr.value;
  }

  #ensureOpen() {
    if (!this.#db) {
      throw new Error("Database is closed");
    }
    return this.#db;
  }

  #check(rc) {
    if (rc !== SQLITE_OK) {
      const msg = this.#db ? lib.sqlite3_errmsg(this.#db) : `SQLite error (${rc})`;
      throw new SqliteError(msg, rc);
    }
  }

  exec(sql) {
    const db = this.#ensureOpen();
    const errPtr = new c_void_p();
    try {
      const rc = lib.sqlite3_exec(db, sql, null, null, byref(errPtr));
      if (rc !== SQLITE_OK) {
        const msg = errPtr.value ? string_at(errPtr.value) : lib.sqlite3_errmsg(db);
        throw new SqliteError(msg, rc);
      }
    } finally {
      if (errPtr.value) {
        lib.sqlite3_free(errPtr.value);
      }
    }
  }

  query(sql, params = []) {
    const db = this.#ensureOpen();
    const stmtPtr = new c_void_p();
    this.#check(lib.sqlite3_prepare_v2(db, sql, -1, byref(stmtPtr), null));
    const stmt = stmtPtr.value;

    try {
      for (let i = 0; i < params.length; i++) {
        this.#check(bindParam(stmt, i + 1, params[i]));
      }

      const colCount = lib.sqlite3_column_count(stmt);
      const colNames = new Array(colCount);
      for (let c = 0; c < colCount; c++) {
        colNames[c] = lib.sqlite3_column_name(stmt, c);
      }

      const rows = [];
      while (true) {
        const rc = lib.sqlite3_step(stmt);
        if (rc === SQLITE_ROW) {
          const row = {};
          for (let c = 0; c < colCount; c++) {
            row[colNames[c]] = readColumn(stmt, c);
          }
          rows.push(row);
        } else if (rc === SQLITE_DONE) {
          break;
        } else {
          this.#check(rc);
        }
      }
      return rows;
    } finally {
      lib.sqlite3_finalize(stmt);
    }
  }

  createFunction(name, nargs, fn, { deterministic = true } = {}) {
    const db = this.#ensureOpen();
    const flags = SQLITE_UTF8 | (deterministic ? SQLITE_DETERMINISTIC : 0);

    const xFunc = XFUNC((ctx, argc, argv) => {
      try {
        const result = fn(...readArgs(argc, argv));
        writeResult(ctx, result);
      } catch (err) {
        writeResultError(ctx, err);
      }
    });

    const rc = lib.sqlite3_create_function_v2(db, name, nargs, flags, null, xFunc, NULL_XFUNC, NULL_XFINAL, null);
    this.#check(rc);
    // Retain the callback wrapper so V8 does not collect the libffi closure while registered.
    this.#callbacks.set(`fn:${name}:${nargs}`, xFunc);
  }

  createAggregate(name, nargs, { init, step, finalize }, { deterministic = true } = {}) {
    const db = this.#ensureOpen();
    const flags = SQLITE_UTF8 | (deterministic ? SQLITE_DETERMINISTIC : 0);
    const ctxSize = sizeof(c_int64);

    const xStep = XFUNC((ctx, argc, argv) => {
      try {
        const aggPtr = lib.sqlite3_aggregate_context(ctx, ctxSize);
        if (!aggPtr) {
          throw new Error("sqlite3_aggregate_context returned NULL");
        }
        const slot = c_int64.from_address(aggPtr);
        let id = slot.value;
        let state;
        if (id === 0n) {
          id = this.#nextAggId++;
          state = init();
          this.#aggStates.set(id, state);
          slot.value = id;
        } else {
          state = this.#aggStates.get(id);
        }
        step(state, ...readArgs(argc, argv));
      } catch (err) {
        writeResultError(ctx, err);
      }
    });

    const xFinal = XFINAL((ctx) => {
      let state;
      const aggPtr = lib.sqlite3_aggregate_context(ctx, 0);
      if (aggPtr) {
        const slot = c_int64.from_address(aggPtr);
        const id = slot.value;
        if (id !== 0n) {
          state = this.#aggStates.get(id);
          this.#aggStates.delete(id);
        } else {
          state = init();
        }
      } else {
        state = init();
      }

      try {
        writeResult(ctx, finalize(state));
      } catch (err) {
        writeResultError(ctx, err);
      }
    });

    const rc = lib.sqlite3_create_function_v2(db, name, nargs, flags, null, NULL_XFUNC, xStep, xFinal, null);
    this.#check(rc);
    this.#callbacks.set(`agg:${name}:${nargs}`, { xStep, xFinal });
  }

  createCollation(name, compareFn) {
    const db = this.#ensureOpen();

    const xCompare = XCOMPARE((_userData, lenA, ptrA, lenB, ptrB) => {
      const a = readText(ptrA, lenA);
      const b = readText(ptrB, lenB);
      const cmp = compareFn(a, b);
      return cmp < 0 ? -1 : cmp > 0 ? 1 : 0;
    });

    const rc = lib.sqlite3_create_collation_v2(db, name, SQLITE_UTF8, null, xCompare, null);
    this.#check(rc);
    this.#callbacks.set(`coll:${name}`, xCompare);
  }

  close() {
    if (this.#db) {
      const db = this.#db;
      this.#db = null;
      this.#callbacks.clear();
      this.#aggStates.clear();
      lib.sqlite3_close_v2(db);
    }
  }

  [Symbol.dispose]() {
    this.close();
  }
}
