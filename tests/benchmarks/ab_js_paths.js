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

function argValue(name, fallback) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

const libA = argValue("--a");
const libB = argValue("--b");
if (!libA || !libB) {
  console.error("Usage: ab_js_paths.js --a <lib/index.js> --b <lib/index.js> [--pairs N] [--filter names]");
  process.exit(2);
}
const pairs = Math.max(5, Number(argValue("--pairs", "5")));
const filter = argValue("--filter");
const bench = path.join(path.dirname(fileURLToPath(import.meta.url)), "benchmark_js_paths.js");

function runOnce(lib) {
  const args = [bench, "--json", "--lib", lib];
  if (filter) args.push("--filter", filter);
  const child = spawnSync(process.execPath, args, { encoding: "utf8", maxBuffer: 1 << 20 });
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

// ratios[order][case] = list of B/A ratios
const ratios = { AB: {}, BA: {} };
for (let i = 0; i < pairs; i++) {
  for (const order of ["AB", "BA"]) {
    const first = runOnce(order === "AB" ? libA : libB);
    const second = runOnce(order === "AB" ? libB : libA);
    const a = order === "AB" ? first : second;
    const b = order === "AB" ? second : first;
    for (const name of Object.keys(a)) {
      (ratios[order][name] ??= []).push(b[name] / a[name]);
    }
  }
  process.stderr.write(`pair ${i + 1}/${pairs} done\n`);
}

console.log(`A: ${libA}\nB: ${libB}\n${pairs} pairs per order, Node ${process.version} ${process.platform}/${process.arch}\n`);
console.log(`${"case".padEnd(28)} ${"B/A (A→B)".padStart(10)} ${"IQR".padStart(7)} ${"B/A (B→A)".padStart(10)} ${"IQR".padStart(7)}  verdict`);
let rejected = false;
for (const name of Object.keys(ratios.AB)) {
  const ab = summarize(ratios.AB[name]);
  const ba = summarize(ratios.BA[name]);
  let verdict = "ok";
  if (ab.iqr > 0.05 || ba.iqr > 0.05) verdict = "noisy: add pairs";
  if (ab.median > 1.05 && ba.median > 1.05) {
    verdict = "REGRESSION (>5% in both orders)";
    rejected = true;
  }
  const fmt = (v) => v.toFixed(3).padStart(10);
  const pct = (v) => `${(v * 100).toFixed(1)}%`.padStart(7);
  console.log(`${name.padEnd(28)} ${fmt(ab.median)} ${pct(ab.iqr)} ${fmt(ba.median)} ${pct(ba.iqr)}  ${verdict}`);
}
console.log(rejected ? "\nVariant B rejected: at least one case regressed in both orders." : "\nNo case regressed by more than 5% in both orders.");
process.exitCode = rejected ? 1 : 0;
