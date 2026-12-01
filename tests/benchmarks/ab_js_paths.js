/**
 * A/B comparison of two node-ctypes builds on benchmark_js_paths.js, following
 * the method described in tests/benchmarks/README.md:
 * - every measurement runs in a fresh process;
 * - pairs alternate the order (A then B, B then A), at least 5 pairs per order;
 * - for each case, the median B/A ratio is computed separately per order;
 * - a case slower by more than 5% in BOTH orders rejects variant B;
 * - a case whose ratio spread (interquartile range) exceeds 5% needs more pairs.
 *
 * Usage (from the repository root):
 *   npm run bench:js-paths:ab -- --a <A/lib/index.js> --b <B/lib/index.js> [--pairs 5] [--filter pointer,call_]
 *
 * Each side is a lib/index.js whose native addon sits in its own build/ folder,
 * for example a git worktree of the baseline and the working tree. Results under
 * emulation (x64 Node on Windows ARM64) are indicative only: measure with a
 * native runtime and addon before deciding.
 */

import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
const bench = path.join(path.dirname(fileURLToPath(import.meta.url)), "benchmark_js_paths.js");

function runOnce(lib, filter) {
  const args = [bench, "--json", "--lib", lib];
  if (filter) args.push("--filter", filter);
  const child = spawnSync(process.execPath, args, { encoding: "utf8", maxBuffer: 1 << 20 });
  if (child.error) throw child.error;
  if (child.status !== 0) {
    throw new Error(`benchmark failed for ${lib}:\n${child.stderr}`);
  }
  const lines = child.stdout.trim().split("\n");
  return JSON.parse(lines[lines.length - 1]);
}

function quantile(sorted, q) {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function summarize(ratios) {
  const sorted = [...ratios].sort((a, b) => a - b);
  return { median: quantile(sorted, 0.5), iqr: quantile(sorted, 0.75) - quantile(sorted, 0.25) };
}

export function compareBuilds(pairs, measureA, measureB, progress) {
  if (!Number.isSafeInteger(pairs) || pairs < 5) throw new RangeError("--pairs must be an integer >= 5");
  let cases;
  for (let i = 0; i < pairs; i++) {
    for (const order of ["AB", "BA"]) {
      const [a, b] = order === "AB" ? [measureA(), measureB()] : [measureB(), measureA()].reverse();
      for (const sample of [a, b]) {
        if (!sample || typeof sample !== "object" || Array.isArray(sample)) throw new TypeError("Expected an object of benchmark times");
        const names = Object.keys(sample);
        if (names.length === 0) throw new Error("No benchmark cases selected");
        cases ??= new Map(names.map((name) => [name, { AB: [], BA: [] }]));
        if (names.length !== cases.size || names.some((name) => !cases.has(name))) throw new Error("Benchmark cases differ between samples");
        for (const name of names) if (!Number.isFinite(sample[name]) || sample[name] <= 0) throw new RangeError(`Invalid time for ${name}`);
      }
      for (const [name, ratios] of cases) {
        const ratio = b[name] / a[name];
        if (!Number.isFinite(ratio) || ratio <= 0) throw new RangeError(`Invalid ratio for ${name}`);
        ratios[order].push(ratio);
      }
    }
    progress?.(i + 1);
  }
  return Array.from(cases, ([name, ratios]) => {
    const ab = summarize(ratios.AB),
      ba = summarize(ratios.BA);
    const verdict = ab.iqr > 0.05 || ba.iqr > 0.05 ? "noisy: add pairs" : ab.median > 1.05 && ba.median > 1.05 ? "REGRESSION" : "ok";
    return { name, ab, ba, verdict };
  });
}

function main() {
  const { values } = parseArgs({ options: { a: { type: "string" }, b: { type: "string" }, pairs: { type: "string", default: "5" }, filter: { type: "string" } } });
  if (!values.a || !values.b) throw new Error("Usage: ab_js_paths.js --a <lib/index.js> --b <lib/index.js> [--pairs N] [--filter names]");
  if (process.env.NODE_CTYPES_NATIVE_PATH !== undefined) throw new Error("Unset NODE_CTYPES_NATIVE_PATH so each build loads its own addon");
  if (values.filter?.split(",").some((pattern) => !pattern.trim())) throw new Error("--filter requires nonempty case names");
  const pairs = Number(values.pairs);
  const rows = compareBuilds(
    pairs,
    () => runOnce(values.a, values.filter),
    () => runOnce(values.b, values.filter),
    (n) => process.stderr.write(`pair ${n}/${pairs} done\n`),
  );
  console.log(`A: ${values.a}\nB: ${values.b}\n${pairs} pairs per order, Node ${process.version} ${process.platform}/${process.arch}\n`);
  console.log(`${"case".padEnd(28)} ${"B/A (A→B)".padStart(10)} ${"IQR".padStart(7)} ${"B/A (B→A)".padStart(10)} ${"IQR".padStart(7)}  verdict`);
  for (const { name, ab, ba, verdict } of rows) {
    const fmt = (v) => v.toFixed(3).padStart(10);
    const pct = (v) => `${(v * 100).toFixed(1)}%`.padStart(7);
    console.log(`${name.padEnd(28)} ${fmt(ab.median)} ${pct(ab.iqr)} ${fmt(ba.median)} ${pct(ba.iqr)}  ${verdict}`);
  }
  const rejected = rows.some(({ verdict }) => verdict === "REGRESSION");
  const noisy = rows.some(({ verdict }) => verdict === "noisy: add pairs");
  console.log(rejected ? "\nVariant B rejected: at least one case regressed in both orders." : noisy ? "\nInconclusive: collect more pairs." : "\nNo case regressed by more than 5% in both orders.");
  return rejected ? 1 : noisy ? 3 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
