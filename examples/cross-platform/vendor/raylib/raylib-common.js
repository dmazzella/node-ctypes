import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const FLAG_WINDOW_HIDDEN = 0x00000080;
export const MOUSE_BUTTON_LEFT = 0;
export const KEY_SPACE = 32;

export function openRaylibLibrary(explicitPath, open, discover) {
  const candidates = [];
  if (explicitPath) candidates.push(explicitPath);
  if (process.env.RAYLIB_LIB) candidates.push(process.env.RAYLIB_LIB);

  const bundledName = process.platform === "win32" ? "raylib.dll" : process.platform === "darwin" ? "libraylib.dylib" : "libraylib.so";
  const bundledPath = fileURLToPath(new URL(`./${process.platform}-${process.arch}/${bundledName}`, import.meta.url));
  if (existsSync(bundledPath)) candidates.push(bundledPath);

  const discovered = discover?.();
  if (discovered) candidates.push(discovered);

  if (process.platform === "darwin") {
    candidates.push("/opt/homebrew/lib/libraylib.dylib", "/opt/homebrew/lib/libraylib.5.dylib", "/usr/local/lib/libraylib.dylib", "libraylib.5.dylib", "libraylib.dylib");
  } else if (process.platform === "linux") {
    candidates.push("libraylib.so.5", "libraylib.so");
  } else if (process.platform === "win32") {
    candidates.push("raylib.dll", "libraylib.dll");
  }

  const errors = [];
  for (const candidate of new Set(candidates)) {
    try {
      return { lib: open(candidate), path: candidate };
    } catch (err) {
      errors.push(`${candidate}: ${err.message}`);
    }
  }
  throw new Error(`Could not load raylib shared library (install raylib, e.g. \`brew install raylib\`, or set RAYLIB_LIB). Tried: ${errors.join("; ")}`);
}
