import { readFileSync, statSync } from "node:fs";
import path from "node:path";

function isMusl() {
  if (process.platform !== "linux") return false;
  try {
    return readFileSync("/usr/bin/ldd", "utf8").includes("musl");
  } catch (error) {
    if (error?.code !== "ENOENT" && error?.code !== "EACCES" && error?.code !== "EPERM" && error?.code !== "ENOTDIR" && error?.code !== "ERR_ACCESS_DENIED") throw error;
    return !process.report?.getReport?.()?.header?.glibcVersionRuntime;
  }
}

const isFile = (file) => statSync(file, { throwIfNoEntry: false })?.isFile() === true;

export function findNativeModule(packageRoot, resourcesPath, explicitPath) {
  if (explicitPath !== undefined) {
    if (!path.isAbsolute(explicitPath) || (process.platform === "win32" && path.parse(explicitPath).root === path.sep) || path.extname(explicitPath) !== ".node") throw new TypeError("NODE_CTYPES_NATIVE_PATH must be an absolute path to a .node file");
    if (!isFile(explicitPath)) throw new Error(`node-ctypes: native module not found at NODE_CTYPES_NATIVE_PATH: ${explicitPath}`);
    return explicitPath;
  }

  const asar = `${path.sep}app.asar${path.sep}`;
  const roots = [packageRoot.endsWith(`${path.sep}app.asar`) ? `${packageRoot}.unpacked` : packageRoot.replace(asar, `${path.sep}app.asar.unpacked${path.sep}`)];
  if (resourcesPath) {
    if (!path.isAbsolute(resourcesPath)) throw new TypeError("Electron resourcesPath must be absolute");
    roots.push(path.join(resourcesPath, "app.asar.unpacked", "node_modules", "node-ctypes"));
  }
  const searched = [];
  let prebuilt;
  for (const root of new Set(roots)) {
    for (const config of ["Release", "Debug"]) {
      const local = path.join(root, "build", config, "ctypes.node");
      if (isFile(local)) return local;
      prebuilt ??= `ctypes-${process.platform}-${process.arch}${isMusl() ? "-musl" : ""}.node`;
      const candidate = path.join(root, "build", config, prebuilt);
      if (isFile(candidate)) return candidate;
      searched.push(local, candidate);
    }
  }
  throw new Error(`node-ctypes: native module not found. Searched:\n  ${searched.join("\n  ")}`);
}
