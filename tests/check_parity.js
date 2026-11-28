import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

const root = path.join(import.meta.dirname, "cpython_parity");
const mode = process.argv[2];
assert.ok(mode === undefined || mode === "--python" || mode === "--python-parity", "Expected no argument, --python, or --python-parity");
const pythonExecutable = process.env.PYTHON ?? "python";
const files = [];
function collect(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory() && entry.name !== "__pycache__") collect(fullPath);
    else if (entry.isFile() && /^test_.*\.(js|py)$/.test(entry.name)) files.push(fullPath);
  }
}
collect(root);
const pythonFiles = files.filter((file) => file.endsWith(".py")).sort();
const javascriptFiles = files.filter((file) => file.endsWith(".js")).sort();
assert.ok(pythonFiles.length > 0, "No CPython parity suites found");
assert.deepEqual(
  javascriptFiles.map((file) => file.slice(0, -3)),
  pythonFiles.map((file) => file.slice(0, -3)),
  "Every parity suite needs neighboring .py and .js files",
);

const python = spawnSync(
  pythonExecutable,
  [
    "-B",
    "-c",
    String.raw`
import ast, json, pathlib, sys
if sys.implementation.name != "cpython" or sys.version_info < (3, 14):
    raise SystemExit(
        f"CPython ctypes references require CPython 3.14+; selected "
        f"{sys.implementation.name} {sys.version.split()[0]} at {sys.executable}. "
        "Set PYTHON to a supported interpreter."
    )
root = pathlib.Path(sys.argv[1])
result = {}
skipped = {}
FUNCTIONS = (ast.FunctionDef, ast.AsyncFunctionDef)
def is_test_method(node):
    return isinstance(node, FUNCTIONS) and node.name.startswith("test_")
def callee_name(node):
    if isinstance(node, ast.Call):
        node = node.func
    if isinstance(node, ast.Attribute):
        return node.attr
    if isinstance(node, ast.Name):
        return node.id
    return None
def is_test_case_base(base):
    return (isinstance(base, ast.Attribute) and base.attr == "TestCase" and isinstance(base.value, ast.Name) and base.value.id == "unittest") or (isinstance(base, ast.Name) and base.id == "TestCase")
for path in sorted(root.rglob("test_*.py")):
    for parent in [path.parent, *path.parent.parents]:
        if not (parent / "__init__.py").is_file():
            raise RuntimeError(f"{path}: missing package marker in {parent}")
        if parent == root:
            break
    tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    # Module-level aliases of unittest.skip(...) are unconditional skip decorators too.
    skip_aliases = {"skip"}
    for node in tree.body:
        if isinstance(node, ast.Assign) and isinstance(node.value, ast.Call) and callee_name(node.value) == "skip":
            skip_aliases.update(target.id for target in node.targets if isinstance(target, ast.Name))
    def skips_unconditionally(decorators):
        return any((callee_name(d) == "skip" if isinstance(d, (ast.Call, ast.Attribute)) else callee_name(d) in skip_aliases) for d in decorators)
    def body_skips(method):
        for statement in method.body:
            if isinstance(statement, ast.Expr) and isinstance(statement.value, ast.Call) and callee_name(statement.value) == "skipTest":
                return True
            if isinstance(statement, ast.Raise) and statement.exc is not None and callee_name(statement.exc) == "SkipTest":
                return True
        return False
    cases = []
    module_skipped = []
    def visit(statements):
        for node in statements:
            if isinstance(node, ast.ClassDef):
                methods = [method for method in node.body if is_test_method(method)]
                for statement in node.body:
                    if isinstance(statement, (*FUNCTIONS, ast.ClassDef)):
                        continue
                    for inner in ast.walk(statement):
                        if is_test_method(inner):
                            raise RuntimeError(f"{path}:{inner.lineno}: {node.name}.{inner.name} is defined conditionally; use a skip decorator")
                if methods and not any(is_test_case_base(base) for base in node.bases):
                    raise RuntimeError(f"{path}:{node.lineno}: {node.name} defines test methods but does not inherit unittest.TestCase")
                class_skipped = skips_unconditionally(node.decorator_list)
                for method in methods:
                    case = f"{node.name}.{method.name}"
                    cases.append(case)
                    if class_skipped or skips_unconditionally(method.decorator_list) or body_skips(method):
                        module_skipped.append(case)
            elif isinstance(node, ast.If):
                visit(node.body)
                visit(node.orelse)
    visit(tree.body)
    if not cases or len(cases) != len(set(cases)):
        raise RuntimeError(f"{path}: missing or duplicate case IDs")
    module = path.relative_to(root).with_suffix("").as_posix()
    result[module] = sorted(cases)
    skipped[module] = sorted(module_skipped)
print(json.dumps({"cases": result, "skipped": skipped, "version": sys.version.split()[0], "executable": sys.executable}))
`,
    root,
  ],
  { encoding: "utf8" },
);
if (python.error) throw python.error;
assert.equal(python.status, 0, python.stderr || "Python parity inventory failed");
const reference = JSON.parse(python.stdout);
const expected = reference.cases;
let count = 0;
const trackedGapReason = /^[MD]-[A-Z0-9]+(?:-[A-Z0-9]+)*: \S/;
const trackedGaps = new Map();
for (const file of javascriptFiles) {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  assert.equal(source.parseDiagnostics.length, 0, `${file}: invalid JavaScript syntax`);
  const testBindings = new Map();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || statement.moduleSpecifier.text !== "node:test") continue;
    const imports = statement.importClause;
    if (imports?.name) testBindings.set(imports.name.text, "test");
    if (imports?.namedBindings && ts.isNamedImports(imports.namedBindings)) {
      for (const specifier of imports.namedBindings.elements) {
        const name = (specifier.propertyName ?? specifier.name).text;
        if (["describe", "it", "test"].includes(name)) testBindings.set(specifier.name.text, name);
      }
    }
  }
  const cases = [];
  const skippedCases = [];
  function fail(node, message) {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
    throw new Error(`${path.relative(root, file)}:${line + 1}: ${message}`);
  }
  // A `todo` reason that starts with a worklist ID ("M-NAME: " missing API,
  // "D-NAME: " known divergence) is a tracked gap: the case still runs against
  // both runtimes, so it is reported, not compared as a skip.
  function trackedGap(options) {
    if (!options || !ts.isObjectLiteralExpression(options)) return undefined;
    for (const property of options.properties) {
      if (!ts.isPropertyAssignment(property) || property.name.getText(source) !== "todo") continue;
      const value = property.initializer;
      if ((ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value)) && trackedGapReason.test(value.text)) return value.text.slice(0, value.text.indexOf(":"));
    }
    return undefined;
  }
  // A literal `skip`/`todo` option (`true` or a reason string) skips on every platform.
  function optionsSkip(options) {
    if (!options || !ts.isObjectLiteralExpression(options) || trackedGap(options)) return false;
    return options.properties.some((property) => {
      if (!ts.isPropertyAssignment(property) || !["skip", "todo"].includes(property.name.getText(source))) return false;
      const value = property.initializer;
      return value.kind === ts.SyntaxKind.TrueKeyword || ((ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value)) && value.text !== "");
    });
  }
  // `context.skip()` / `context.todo()` as a top-level statement of the case body.
  function bodySkips(body) {
    const context = body.parameters[0]?.name;
    if (!context || !ts.isIdentifier(context) || !body.body || !ts.isBlock(body.body)) return false;
    return body.body.statements.some((statement) => {
      const expression = ts.isExpressionStatement(statement) ? statement.expression : ts.isReturnStatement(statement) ? statement.expression : undefined;
      return (
        expression &&
        ts.isCallExpression(expression) &&
        ts.isPropertyAccessExpression(expression.expression) &&
        ["skip", "todo"].includes(expression.expression.name.text) &&
        ts.isIdentifier(expression.expression.expression) &&
        expression.expression.expression.text === context.text
      );
    });
  }
  const nodeOnlyMembers = ["callAsync", "callOn", "create", "fromBuffer", "fromAddress"];
  function visit(node, suites = [], skipped = false) {
    if (ts.isImportSpecifier(node) && ["array", "struct", "union"].includes((node.propertyName ?? node.name).text)) {
      fail(node, "Use ARRAY or Structure/Union classes in parity; functional APIs belong in node_specific");
    }
    if (ts.isCallExpression(node)) {
      const call = node.expression;
      let binding;
      let modifier;
      if (ts.isIdentifier(call) && testBindings.has(call.text)) binding = testBindings.get(call.text);
      else if (ts.isPropertyAccessExpression(call) && ts.isIdentifier(call.expression) && testBindings.has(call.expression.text) && ["skip", "todo", "only"].includes(call.name.text)) {
        binding = testBindings.get(call.expression.text);
        modifier = call.name.text;
      }
      if (binding) {
        if (modifier === "only") fail(node, "Remove .only from parity suites");
        const [label] = node.arguments;
        const body = node.arguments.at(-1);
        if (!label || !ts.isStringLiteral(label) || !body || (!ts.isFunctionExpression(body) && !ts.isArrowFunction(body))) fail(node, "Suite and case IDs must be literal strings with inline test bodies");
        const skips = skipped || modifier !== undefined || optionsSkip(node.arguments.length > 2 ? node.arguments[1] : undefined);
        if (binding === "describe") {
          ts.forEachChild(body, (child) => visit(child, [...suites, label.text], skips));
        } else {
          if (suites.length !== 1 || !label.text.startsWith("test_")) fail(node, "Use describe(PythonClassName) and it(PythonMethodName)");
          cases.push(`${suites[0]}.${label.text}`);
          if (skips || bodySkips(body)) skippedCases.push(`${suites[0]}.${label.text}`);
          const gap = trackedGap(node.arguments.length > 2 ? node.arguments[1] : undefined);
          if (gap) trackedGaps.set(gap, (trackedGaps.get(gap) ?? 0) + 1);
          ts.forEachChild(body, (child) => visit(child, suites, skipped));
        }
        return;
      }
      if (ts.isIdentifier(call) && ["array", "struct", "union"].includes(call.text)) fail(node, "Use Python-shaped type definitions in parity");
      if (ts.isPropertyAccessExpression(call)) {
        if (call.name.text === "callAsync") fail(node, "Async schedules belong in node_specific");
        if (nodeOnlyMembers.includes(call.name.text) && call.expression.getText(source) !== "Object") fail(node, `${call.name.text}() is a Node extension; use the Python-shaped API (see tests/README.md)`);
        if (["c", "ctypes"].includes(call.expression.getText(source)) && ["array", "struct", "union"].includes(call.name.text)) fail(node, "Use ARRAY or Structure/Union classes");
        if (call.name.text === "func" && node.arguments.length >= 2 && ts.isStringLiteral(node.arguments[0])) fail(node, "Bind library attributes with argtypes/restype or use CFUNCTYPE");
      }
    }
    if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression) && nodeOnlyMembers.includes(node.argumentExpression.text)) {
      fail(node, `${node.argumentExpression.text} is a Node extension; keep it out of parity`);
    }
    if (ts.isPropertyAccessExpression(node) && ["_buffer", "_structDef"].includes(node.name.text)) fail(node, "Use public ctypes memory and layout APIs in parity");
    ts.forEachChild(node, (child) => visit(child, suites, skipped));
  }
  visit(source);
  const module = path.relative(root, file).slice(0, -3).split(path.sep).join("/");
  assert.equal(cases.length, new Set(cases).size, `${module}: duplicate JS case IDs`);
  assert.deepEqual(cases.sort(), expected[module], `${module}: Python and JavaScript class/method IDs differ`);
  assert.deepEqual(skippedCases.sort(), reference.skipped[module], `${module}: unconditional skips differ between Python and JavaScript (skip on one side only)`);
  count += cases.length;
}
console.log(`Parity structure: ${pythonFiles.length} paired suites, ${count} matching class/method IDs; Python-shaped JS APIs checked.`);
if (trackedGaps.size) {
  const total = [...trackedGaps.values()].reduce((sum, n) => sum + n, 0);
  const ids = [...trackedGaps].sort(([a], [b]) => a.localeCompare(b)).map(([id, n]) => `${id} ${n}`);
  console.log(`Tracked gaps: ${total} JS cases marked todo (${ids.join(", ")}).`);
}
console.log(`Reference: CPython ${reference.version} (${reference.executable}).`);
if (mode !== undefined) {
  const result = spawnSync(pythonExecutable, ["-B", "-m", "unittest", "discover", "-s", mode === "--python-parity" ? "cpython_parity" : ".", "-t", ".", "-p", "test_*.py"], { cwd: import.meta.dirname, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.signal) throw new Error(`Python reference process terminated by ${result.signal}`);
  process.exitCode = result.status ?? 1;
}
