import assert from "node:assert/strict";
import { test } from "node:test";
import { compareBuilds } from "../benchmarks/ab_js_paths.js";

test("the A/B gate cannot pass invalid pairs, empty rows or mismatched samples", () => {
  const valid = () => ({ point: 1 });
  for (const pairs of [NaN, 4, 5.5]) assert.throws(() => compareBuilds(pairs, valid, valid), /pairs/);
  for (const sample of [{}, { other: 1 }, { point: 0 }, { point: NaN }, { point: Infinity }]) assert.throws(() => compareBuilds(5, valid, () => sample), /cases|time/);
});

test("a noisy case is inconclusive even when both median ratios exceed the threshold", () => {
  let i = 0;
  const rows = compareBuilds(
    5,
    () => ({ noisy: 100, stable: 100, atThreshold: 100 }),
    () => ({ noisy: [90, 110, 130, 150, 170][Math.floor(i++ / 2)], stable: 106, atThreshold: 105 }),
  );
  assert.deepEqual(
    rows.map(({ verdict }) => verdict),
    ["noisy: add pairs", "REGRESSION", "ok"],
  );
});
