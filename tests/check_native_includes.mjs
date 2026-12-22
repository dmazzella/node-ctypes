import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const srcDir = path.join(root, "src");
const allFiles = readdirSync(srcDir, { recursive: true })
  .map((name) => name.split(path.sep).join("/"))
  .filter((name) => /\.(?:h|cc)$/.test(name))
  .sort();
const fileSet = new Set(allFiles);

// Allowed Node-API C type, status, valuetype, typedarray, and property-attribute
// identifiers outside src/runtime/napi_fast.h (plus our own `napi_fast` namespace).
// Any C Node-API function identifier (even as a bare function pointer) is rejected.
const allowedNapiTokens = new Set([
  "napi_fast",
  // Core C types
  "napi_env",
  "napi_value",
  "napi_callback_info",
  "napi_callback",
  "napi_status",
  "napi_valuetype",
  "napi_typedarray_type",
  "napi_property_attributes",
  "napi_property_descriptor",
  "napi_type_tag",
  "napi_node_version",
  "napi_threadsafe_function",
  // Property attributes
  "napi_default",
  "napi_writable",
  "napi_enumerable",
  "napi_configurable",
  // Status codes
  "napi_ok",
  "napi_invalid_arg",
  "napi_string_expected",
  "napi_generic_failure",
  "napi_pending_exception",
  "napi_cancelled",
  "napi_closing",
  "napi_cannot_run_js",
  // Value types
  "napi_undefined",
  "napi_null",
  "napi_boolean",
  "napi_number",
  "napi_string",
  "napi_symbol",
  "napi_object",
  "napi_function",
  "napi_external",
  "napi_bigint",
  // TypedArray types
  "napi_int8_array",
  "napi_uint8_array",
  "napi_uint8_clamped_array",
  "napi_int16_array",
  "napi_uint16_array",
  "napi_int32_array",
  "napi_uint32_array",
  "napi_float16_array",
  "napi_float32_array",
  "napi_float64_array",
  "napi_bigint64_array",
  "napi_biguint64_array",
]);

// Strip C/C++ comments and string/character literals while preserving newlines
// and ignoring C++14 digit separators (`1'000'000` / `0xFF'FF`).
function stripCommentsAndStrings(code) {
  return code.replace(
    /\/\/[^\n]*|\/\*[\s\S]*?\*\/|R"([^\s()\\]{0,16})\([\s\S]*?\)\1"|"(?:\\.|[^"\\])*"|(?:u8|u|U|L)?'(?:\\.|[^'\\\n])*'|(?<![A-Za-z_])[0-9A-Fa-f]'(?=[0-9A-Fa-f])/g,
    (match) => (/^[0-9A-Fa-f]'$/.test(match) ? `${match[0]}_` : match.replace(/[^\n]/g, " ")),
  );
}

function headerRank(file) {
  if (file === "version.h" || file === "abi/call_platform.h") return 0;
  if (file.startsWith("runtime/")) return 1;
  if (file.startsWith("types/") || file.startsWith("abi/")) return 2;
  if (file.startsWith("marshal/")) return 3;
  if (file.startsWith("call/fast/")) return 5;
  if (file.startsWith("call/") || file.startsWith("callback/")) return 4;
  assert.fail(`Unknown C++ header layer: ${file}`);
}

const includeGraph = new Map();

for (const file of allFiles) {
  if (!file.includes("/")) {
    assert.equal(file, "version.h", `Orphan file in src/ root (move to a module folder): src/${file}`);
  }

  const raw = readFileSync(path.join(srcDir, file), "utf8");
  const clean = stripCommentsAndStrings(raw);

  if (file.endsWith(".h")) {
    assert.match(clean, /^\s*#pragma\s+once\b/m, `Missing #pragma once in src/${file}`);
  }

  assert.doesNotMatch(clean, /\busing\s+namespace\s+std\s*;/, `Forbidden 'using namespace std;' in src/${file}`);
  assert.doesNotMatch(clean, /#\s*include\s*[<"]uv(?:\.h|\/)/, `Forbidden libuv include in src/${file}`);
  assert.doesNotMatch(clean, /\buv_[a-z0-9_]+\b/, `Forbidden direct libuv symbol in src/${file}`);

  // Skill rule: zero forward declarations (`class X;`, `struct X;`, `union X;`, including templates/attributes/specifiers).
  const forwardDecl = clean.match(
    /(?:^|[;\n{}>])\s*(?:class|struct|union)\s+(?:\[\[[^\]]*\]\]\s*|alignas\s*\([^)]*\)\s*|__declspec\s*\([^)]*\)\s*|[A-Za-z_][A-Za-z0-9_]*\s+)*([A-Za-z_][A-Za-z0-9_]*)\s*;/,
  );
  assert.equal(forwardDecl, null, `Forbidden forward declaration '${forwardDecl?.[0]?.trim()}' in src/${file}`);

  // Skill rule: raw C Node-API functions are confined to src/runtime/napi_fast.h.
  if (file !== "runtime/napi_fast.h") {
    for (const match of clean.matchAll(/\b(?:napi|node_api)_[a-z0-9_]+\b/g)) {
      const token = match[0];
      assert.ok(allowedNapiTokens.has(token), `Direct C Node-API identifier '${token}' outside src/runtime/napi_fast.h in src/${file}`);
    }
  }

  const includes = [];
  for (const match of clean.matchAll(/^\s*#\s*include\s*"([^"]+)"/gm)) {
    const target = match[1];
    assert.ok(fileSet.has(target), `src/${file}: missing internal include "${target}"`);
    assert.ok(target.endsWith(".h"), `src/${file}: non-header include "${target}"`);
    includes.push(target);

    const targetRank = headerRank(target);
    if (file.endsWith(".h")) {
      const selfRank = headerRank(file);
      assert.ok(targetRank <= selfRank, `Upward C++ header include: src/${file} (rank ${selfRank}) -> src/${target} (rank ${targetRank})`);
    } else if (file.startsWith("abi/") || file.startsWith("types/") || file === "runtime/memory_ops.cc") {
      assert.ok(targetRank <= 2, `Layer violation in src/${file}: cannot include higher-level header src/${target}`);
    } else if (file.startsWith("call/") && !file.startsWith("call/fast/")) {
      assert.ok(targetRank <= 4, `Layer violation in src/${file}: cannot include fast-layer header src/${target}`);
    }

    // Sibling isolation between call/ and callback/.
    if (file.startsWith("call/")) {
      assert.ok(!target.startsWith("callback/"), `Cross-module include: src/${file} -> src/${target}`);
    } else if (file.startsWith("callback/")) {
      assert.ok(!target.startsWith("call/"), `Cross-module include: src/${file} -> src/${target}`);
    }
  }
  includeGraph.set(file, includes);
}

const visited = new Set();
function checkCycles(file, stack) {
  if (visited.has(file)) return;
  assert.ok(!stack.includes(file), `C++ include cycle: ${[...stack, file].join(" -> ")}`);
  for (const target of includeGraph.get(file) ?? []) {
    checkCycles(target, [...stack, file]);
  }
  visited.add(file);
}
for (const file of allFiles) checkCycles(file, []);

// Keep src/version.h and package.json version in lockstep.
const manifest = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
const versionHeader = readFileSync(path.join(srcDir, "version.h"), "utf8");
const major = versionHeader.match(/#define\s+CTYPES_MAJOR_VERSION\s+(\d+)/)?.[1];
const minor = versionHeader.match(/#define\s+CTYPES_MINOR_VERSION\s+(\d+)/)?.[1];
const patch = versionHeader.match(/#define\s+CTYPES_PATCH_VERSION\s+(\d+)/)?.[1];
assert.equal(`${major}.${minor}.${patch}`, manifest.version.split("-")[0], "src/version.h and package.json versions differ");

console.log(`Native C++20 graph: ${allFiles.length} files, no include cycles, forward declarations, or layer/Node-API violations; version ${manifest.version} synced.`);
