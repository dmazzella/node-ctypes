import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const lib = fileURLToPath(new URL("../lib/", import.meta.url));
const files = readdirSync(lib, { recursive: true }).filter((name) => name.endsWith(".js"));
const layers = [["native", "utils"], ["protocol"], ["memory"], ["cdata"], ["platform"], ["call"], ["bootstrap.js"], ["index.js"]];

const callBaseFiles = new Set(["native-aggregate.js", "native-types.js", "lazy-loader.js", "executor.js"]);
const callTopFiles = new Set(["funcptr.js", "library.js"]);
const mutableMirrorExports = new Set(["mirrorsActive", "isMirror", "mirrorAddress", "refresh", "flush", "syncDefinition"]);

const rank = (name) => {
  const posix = name.split(path.sep).join("/");
  const parts = posix.split("/");
  const layer = layers.findIndex((items) => items.includes(parts[0]));
  assert.notEqual(layer, -1, `Unknown module layer: ${posix}`);
  if (parts[0] === "cdata") {
    if (parts[1] === "scalars" || posix === "cdata/index-key.js") return 3.1;
    if (parts[1] === "pointers") return 3.2;
    if (parts[1] === "aggregates") return 3.3;
    if (parts.length === 2) return 3.4;
    assert.fail(`Unknown cdata sub-layer: ${posix}`);
  }
  if (parts[0] === "call") {
    if (parts.length === 2 && callBaseFiles.has(parts[1])) return 5.1;
    if (parts[1] === "arguments") return 5.2;
    if (posix === "call/results.js") return 5.3;
    if (parts[1] === "callback") return 5.4;
    if (parts[1] === "plan") return 5.5;
    if (posix === "call/invocation.js") return 5.6;
    if (posix === "call/paramflags.js") return 5.7;
    if (parts.length === 2 && callTopFiles.has(parts[1])) return 5.8;
    assert.fail(`Unknown call sub-layer: ${posix}`);
  }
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
  const importedMirrorNames = new Set();

  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) {
      const specifier = statement.moduleSpecifier?.text;
      if (!specifier?.startsWith(".")) continue;
      const target = path.normalize(path.join(path.dirname(file), specifier));
      assert.ok(files.includes(target), `${file}: missing ${specifier}`);
      assert.ok(rank(target) <= rank(file), `Upward import: ${file} (${rank(file)}) -> ${target} (${rank(target)})`);
      targets.push(target);

      if (target.split(path.sep).join("/") === "memory/mirror.js" && ts.isImportDeclaration(statement) && statement.importClause?.namedBindings && ts.isNamedImports(statement.importClause.namedBindings)) {
        for (const elem of statement.importClause.namedBindings.elements) {
          const exported = (elem.propertyName ?? elem.name).text;
          if (mutableMirrorExports.has(exported)) importedMirrorNames.add(elem.name.text);
        }
      }
      continue;
    }

    // Forbid top-level value capture of mutable live exports from memory/mirror.js
    // before enableMirrors(rawNative) executes in bootstrap.js.
    if (importedMirrorNames.size > 0 && ts.isVariableStatement(statement)) {
      for (const decl of statement.declarationList.declarations) {
        if (decl.initializer && ts.isIdentifier(decl.initializer) && importedMirrorNames.has(decl.initializer.text)) {
          assert.fail(`${file}: top-level capture '${decl.name.getText(source)} = ${decl.initializer.text}' freezes mutable mirror live-binding before enableMirrors()`);
        }
      }
    }
  }

  // Walk AST to catch dynamic import(...) expressions that could bypass static DAG checks.
  function scanDynamicImports(node) {
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const arg = node.arguments[0];
      assert.ok(arg && ts.isStringLiteralLike(arg), `${file}: dynamic import() must use a static string literal`);
      if (arg.text.startsWith(".")) {
        const target = path.normalize(path.join(path.dirname(file), arg.text));
        assert.ok(files.includes(target), `${file}: missing dynamic import ${arg.text}`);
        assert.ok(rank(target) <= rank(file), `Upward dynamic import: ${file} (${rank(file)}) -> ${target} (${rank(target)})`);
        targets.push(target);
      }
    }
    ts.forEachChild(node, scanDynamicImports);
  }
  scanDynamicImports(source);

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
console.log(`Module graph: ${files.length} modules, no cycles or upward imports (sub-layers & live-bindings verified); ${api.length} public value exports match TypeScript.`);
