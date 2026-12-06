import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const lib = fileURLToPath(new URL("../lib/", import.meta.url));
const files = readdirSync(lib, { recursive: true }).filter((name) => name.endsWith(".js"));
const layers = [["native", "utils"], ["protocol"], ["memory"], ["cdata"], ["platform"], ["call"], ["bootstrap.js"], ["index.js"]];
const rank = (name) => {
  const layer = layers.findIndex((items) => items.includes(name.split(path.sep)[0]));
  assert.notEqual(layer, -1, `Unknown module layer: ${name}`);
  return layer;
};
const options = { module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext, target: ts.ScriptTarget.ESNext, allowJs: true, noEmit: true, skipLibCheck: true };
const implementation = ts.createProgram(
  files.map((name) => path.join(lib, name)),
  options,
);
const graph = new Map();
for (const file of files) {
  const source = implementation.getSourceFile(path.join(lib, file));
  const targets = [];
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) continue;
    const specifier = statement.moduleSpecifier?.text;
    if (!specifier?.startsWith(".")) continue;
    const target = path.normalize(path.join(path.dirname(file), specifier));
    assert.ok(files.includes(target), `${file}: missing ${specifier}`);
    assert.ok(rank(target) <= rank(file), `Upward import: ${file} -> ${target}`);
    targets.push(target);
  }
  graph.set(file, targets);
}
const done = new Set();
function visit(file, stack) {
  if (done.has(file)) return;
  assert.ok(!stack.includes(file), `Import cycle: ${[...stack, file].join(" -> ")}`);
  for (const target of graph.get(file)) visit(target, [...stack, file]);
  done.add(file);
}
for (const file of files) visit(file, []);

function valueExports(program, filename) {
  const checker = program.getTypeChecker();
  const entry = checker.getSymbolAtLocation(program.getSourceFile(filename));
  return checker
    .getExportsOfModule(entry)
    .filter((s) => ((s.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(s) : s).flags & ts.SymbolFlags.Value) !== 0)
    .map((s) => s.name)
    .sort();
}
// The type-check CI job has no native addon. Read the value namespace of the
// implementation, not Object.keys() of declarations (interfaces have no value).
const declaration = path.join(lib, "index.d.ts");
const api = valueExports(implementation, path.join(lib, "index.js"));
assert.deepEqual(valueExports(ts.createProgram([declaration], options), declaration), api, "JS and TypeScript value exports differ");
console.log(`Module graph: ${files.length} modules, no cycles or upward imports; ${api.length} public value exports match TypeScript.`);
