import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const [mode] = process.argv.slice(2);
if (process.argv.length !== 3 || !["--write", "--check"].includes(mode)) throw new Error("Usage: format-native.mjs --write|--check");

const files = [];
for (const dir of ["src", "deps/aotffi/include/aotffi", "deps/aotffi/src", "deps/aotffi/tests"]) {
  for (const name of readdirSync(join(root, dir), { recursive: true })) {
    if (/\.(?:cc|h)$/.test(name) || (dir === "deps/aotffi/tests" && name.endsWith(".c"))) files.push(join(dir, name));
  }
}
const args = mode === "--write" ? ["-i"] : ["--dry-run", "-Werror"];
const result = spawnSync("clang-format", [...args, "--style=file", ...files.sort()], { cwd: root, stdio: "inherit" });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
