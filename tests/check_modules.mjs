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
function checkSyntaxAndPrivateFields(sf, label, diags = sf.parseDiagnostics) {
  assert.equal(diags.length, 0, `${label}: ${ts.flattenDiagnosticMessageText(diags[0]?.messageText, "\n")}`);
  const scopes = [];
  const walk = (node) => {
    if (ts.isClassLike(node)) {
      const declared = new Set();
      for (const m of node.members) if (m.name && ts.isPrivateIdentifier(m.name)) declared.add(m.name.text);
      scopes.push(declared);
      ts.forEachChild(node, walk);
      scopes.pop();
      return;
    }
    if (ts.isPrivateIdentifier(node)) {
      assert.ok(scopes.some((s) => s.has(node.text)), `${label}: undeclared private identifier '${node.text}'`);
    }
    ts.forEachChild(node, walk);
  };
  walk(sf);
}

const checker = implementation.getTypeChecker();
const graph = new Map();
const importedByModule = new Map(files.map((name) => [name, new Set()]));
for (const file of files) {
  const source = implementation.getSourceFile(path.join(lib, file));
  checkSyntaxAndPrivateFields(source, file, implementation.getSyntacticDiagnostics(source));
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

      const used = importedByModule.get(target);
      if (ts.isImportDeclaration(statement)) {
        if (statement.importClause?.name) used?.add("default");
        const bindings = statement.importClause?.namedBindings;
        if (bindings && ts.isNamespaceImport(bindings)) {
          for (const sym of checker.getExportsOfModule(checker.getSymbolAtLocation(implementation.getSourceFile(path.join(lib, target))))) used?.add(sym.name);
        } else if (bindings && ts.isNamedImports(bindings)) {
          const isMirrorModule = target.split(path.sep).join("/") === "memory/mirror.js";
          for (const elem of bindings.elements) {
            const exported = (elem.propertyName ?? elem.name).text;
            used?.add(exported);
            if (isMirrorModule && mutableMirrorExports.has(exported)) importedMirrorNames.add(elem.name.text);
          }
        }
      } else if (ts.isExportDeclaration(statement)) {
        if (!statement.exportClause) {
          for (const sym of checker.getExportsOfModule(checker.getSymbolAtLocation(implementation.getSourceFile(path.join(lib, target))))) used?.add(sym.name);
        } else if (ts.isNamedExports(statement.exportClause)) {
          for (const elem of statement.exportClause.elements) used?.add((elem.propertyName ?? elem.name).text);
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

// Every internal module export (outside index.js) must have at least one importer inside lib/.
const orphanedExports = [];
for (const file of files) {
  if (file === "index.js") continue;
  const used = importedByModule.get(file);
  for (const sym of checker.getExportsOfModule(checker.getSymbolAtLocation(implementation.getSourceFile(path.join(lib, file))))) {
    if (!used.has(sym.name)) orphanedExports.push(`${file.split(path.sep).join("/")}: ${sym.name}`);
  }
}
assert.deepEqual(orphanedExports, [], `Orphaned internal exports in lib/: ${orphanedExports.join(", ")}`);

// Tests must consume the public entrypoint (or lib/index.js for Worker URLs), not internal submodules.
const testsRoot = fileURLToPath(new URL("./", import.meta.url));
const allowedInternalTestImports = new Map([["node_specific/test_native_module_resolution.js", new Set(["native/loader.js"])]]);
for (const suiteDir of ["cpython_parity", "node_specific", "types", "benchmarks"]) {
  for (const rawRel of readdirSync(path.join(testsRoot, suiteDir), { recursive: true })) {
    if (!/\.(?:m?js|ts)$/.test(rawRel)) continue;
    const relTest = `${suiteDir}/${rawRel.split(path.sep).join("/")}`;
    const fullTest = path.join(testsRoot, suiteDir, rawRel);
    const sf = ts.createSourceFile(fullTest, ts.sys.readFile(fullTest) ?? "", ts.ScriptTarget.ESNext, false, fullTest.endsWith(".ts") ? ts.ScriptKind.TS : ts.ScriptKind.JS);
    checkSyntaxAndPrivateFields(sf, `tests/${relTest}`);
    const checkTestSpec = (spec) => {
      const resolved = path.resolve(path.dirname(fullTest), spec);
      if (!resolved.startsWith(lib)) return;
      const relLib = path.relative(lib, resolved).split(path.sep).join("/");
      if (relLib !== "" && relLib !== "index.js") {
        assert.ok(allowedInternalTestImports.get(relTest)?.has(relLib), `tests/${relTest}: forbidden internal lib/ import '${relLib}'`);
      }
    };
    const visitTest = (node) => {
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier) && node.moduleSpecifier.text.startsWith(".")) {
        checkTestSpec(node.moduleSpecifier.text);
      } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0]) && node.arguments[0].text.startsWith(".")) {
        checkTestSpec(node.arguments[0].text);
      } else if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "URL" && node.arguments?.[0] && ts.isStringLiteralLike(node.arguments[0]) && node.arguments[0].text.startsWith(".")) {
        checkTestSpec(node.arguments[0].text);
      }
      ts.forEachChild(node, visitTest);
    };
    visitTest(sf);
  }
}

console.log(`Module graph: ${files.length} modules, no cycles, upward imports, orphaned internal exports, or test encapsulation leaks; ${api.length} public value exports match TypeScript.`);
