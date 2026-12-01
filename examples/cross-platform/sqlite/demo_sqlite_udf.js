/**
 * demo_sqlite_udf — Custom SQLite scalar UDFs, aggregates, and collations
 * written in JavaScript via node-ctypes (no native SQLite addon required).
 *
 * Usage:
 *   node examples/cross-platform/sqlite/demo_sqlite_udf.js
 */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { Database, SqliteError, sqliteVersion } from "./sqlite.js";

console.log(`SQLite shared library version: ${sqliteVersion()}\n`);

const db = new Database(":memory:");

try {
  // -------------------------------------------------------------------------
  // 1. Scalar UDFs: REGEXP, sha256, slugify, and binary BLOB round-trip
  // -------------------------------------------------------------------------
  db.createFunction("REGEXP", 2, (pattern, text) => {
    if (pattern == null || text == null) return 0;
    return new RegExp(String(pattern), "u").test(String(text)) ? 1 : 0;
  });

  db.createFunction("sha256", 1, (text) => {
    if (text == null) return null;
    return createHash("sha256").update(String(text), "utf8").digest("hex");
  });

  db.createFunction("slugify", 1, (text) => {
    if (text == null) return null;
    return String(text)
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  });

  db.createFunction("sha256_blob", 1, (blob) => {
    if (blob == null) return null;
    const buf = Buffer.isBuffer(blob) ? blob : Buffer.from(String(blob), "utf8");
    return createHash("sha256").update(buf).digest();
  });

  db.exec(`
    CREATE TABLE users (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL
    );
    INSERT INTO users (name, email) VALUES
      ('Ada Lovelace', 'ada@analytical.org'),
      ('Grace Hopper', 'grace.hopper@navy.mil'),
      ('Alan Turing', 'alan@bletchley.co.uk'),
      ('Évariste Galois', 'evariste@paris.fr');
  `);

  const domainUsers = db.query(`
    SELECT name, email, slugify(name) AS slug, substr(sha256(email), 1, 12) AS email_hash
    FROM users
    WHERE email REGEXP '\\.(org|fr)$'
    ORDER BY id
  `);

  console.log("1) Scalar UDFs (REGEXP + slugify + sha256):");
  console.table(domainUsers);

  assert.equal(domainUsers.length, 2);
  assert.equal(domainUsers[0].slug, "ada-lovelace");
  assert.equal(domainUsers[1].slug, "evariste-galois");
  assert.equal(
    domainUsers[0].email_hash,
    createHash("sha256").update("ada@analytical.org", "utf8").digest("hex").slice(0, 12),
  );

  // Verify raw binary BLOB round-trip (contains NUL bytes)
  const rawPayload = Buffer.from([0x00, 0xde, 0xad, 0x00, 0xbe, 0xef, 0x42]);
  const [blobRow] = db.query("SELECT sha256_blob(?) AS digest", [rawPayload]);
  assert.ok(Buffer.isBuffer(blobRow.digest));
  assert.deepEqual(blobRow.digest, createHash("sha256").update(rawPayload).digest());

  // -------------------------------------------------------------------------
  // 2. Aggregate UDFs: median(x) and multi-arg percentile(x, p)
  // -------------------------------------------------------------------------
  db.createAggregate("median", 1, {
    init: () => [],
    step: (values, x) => {
      if (typeof x === "number") values.push(x);
    },
    finalize: (values) => {
      if (values.length === 0) return null;
      values.sort((a, b) => a - b);
      const mid = Math.floor(values.length / 2);
      return values.length % 2 === 1 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
    },
  });

  db.createAggregate("percentile", 2, {
    init: () => ({ values: [], p: 0.5 }),
    step: (state, x, p) => {
      if (typeof x === "number") state.values.push(x);
      if (typeof p === "number") state.p = p;
    },
    finalize: ({ values, p }) => {
      if (values.length === 0) return null;
      const clamped = Math.min(1, Math.max(0, p));
      values.sort((a, b) => a - b);
      const pos = (values.length - 1) * clamped;
      const lo = Math.floor(pos);
      const hi = Math.ceil(pos);
      if (lo === hi) return values[lo];
      return values[lo] + (values[hi] - values[lo]) * (pos - lo);
    },
  });

  db.exec(`
    CREATE TABLE latencies (service TEXT NOT NULL, ms REAL NOT NULL);
    INSERT INTO latencies (service, ms) VALUES
      ('api', 12), ('api', 15), ('api', 14), ('api', 18), ('api', 240),
      ('db', 2), ('db', 4), ('db', 6), ('db', 8);
  `);

  const stats = db.query(`
    SELECT
      service,
      ROUND(AVG(ms), 2) AS avg_ms,
      median(ms) AS p50_ms,
      ROUND(percentile(ms, 0.9), 2) AS p90_ms
    FROM latencies
    GROUP BY service
    ORDER BY service
  `);

  console.log("\n2) Aggregate UDFs (median & percentile with GROUP BY):");
  console.table(stats);

  assert.equal(stats[0].service, "api");
  assert.equal(stats[0].p50_ms, 15);
  assert.equal(stats[0].p90_ms, 151.2);
  assert.equal(stats[1].service, "db");
  assert.equal(stats[1].p50_ms, 5);
  assert.equal(stats[1].p90_ms, 7.4);

  // Empty-group check: finalize(init()) must return null cleanly when 0 rows match
  const [emptyAgg] = db.query("SELECT median(ms) AS m FROM latencies WHERE 1 = 0");
  assert.equal(emptyAgg.m, null);

  // -------------------------------------------------------------------------
  // 3. Custom Collation: NATURAL_SORT numeric-aware sorting via Intl.Collator
  // -------------------------------------------------------------------------
  const naturalCollator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
  db.createCollation("NATURAL_SORT", (a, b) => naturalCollator.compare(a, b));

  db.exec(`
    CREATE TABLE releases (version TEXT NOT NULL);
    INSERT INTO releases (version) VALUES
      ('v2.10'), ('v2.2'), ('v10.0'), ('v2.1'), ('v2.16');
  `);

  const binaryOrder = db.query("SELECT version FROM releases ORDER BY version COLLATE BINARY").map((r) => r.version);
  const naturalOrder = db.query("SELECT version FROM releases ORDER BY version COLLATE NATURAL_SORT").map((r) => r.version);

  console.log("\n3) Custom Collation:");
  console.log("  COLLATE BINARY      :", binaryOrder.join(", "));
  console.log("  COLLATE NATURAL_SORT:", naturalOrder.join(", "));

  assert.deepEqual(binaryOrder, ["v10.0", "v2.1", "v2.10", "v2.16", "v2.2"]);
  assert.deepEqual(naturalOrder, ["v2.1", "v2.2", "v2.10", "v2.16", "v10.0"]);

  // -------------------------------------------------------------------------
  // 4. JS exception propagation back into SQLite errors
  // -------------------------------------------------------------------------
  db.createFunction("safe_div", 2, (a, b) => {
    if (b === 0) throw new Error("division by zero");
    return a / b;
  });

  assert.throws(
    () => db.query("SELECT safe_div(10, 0)"),
    (err) => err instanceof SqliteError && err.message.includes("division by zero"),
  );
  console.log("\n4) JS Error -> SqliteError propagation verified.");
  console.log("\nAll assertions passed.");
} finally {
  db.close();
}
