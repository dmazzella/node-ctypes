/**
 * raylib.js - Cross-platform raylib (5.x / 6.x) C ABI binding for Node.js using node-ctypes.
 *
 * Maps raylib's core structs (Vector2, Color, Rectangle), config/log/input constants,
 * window lifecycle, input queries, and 2D drawing primitives via Structure and CDLL.func().
 *
 * Requires raylib shared library (macOS: `brew install raylib`, or set RAYLIB_LIB).
 */

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  CDLL,
  Structure,
  c_bool,
  c_char_p,
  c_float,
  c_int,
  c_uint,
  c_uint8,
  c_void,
  util,
} from "node-ctypes";

// ============================================================================
// Constants & Enums (raylib.h)
// ============================================================================

export const LOG_ALL = 0;
export const LOG_TRACE = 1;
export const LOG_DEBUG = 2;
export const LOG_INFO = 3;
export const LOG_WARNING = 4;
export const LOG_ERROR = 5;
export const LOG_FATAL = 6;
export const LOG_NONE = 7;

export const FLAG_VSYNC_HINT = 0x00000040;
export const FLAG_WINDOW_RESIZABLE = 0x00000004;
export const FLAG_WINDOW_HIDDEN = 0x00000080;
export const FLAG_MSAA_4X_HINT = 0x00000020;

export const MOUSE_BUTTON_LEFT = 0;
export const MOUSE_BUTTON_RIGHT = 1;
export const MOUSE_BUTTON_MIDDLE = 2;

export const KEY_SPACE = 32;
export const KEY_ONE = 49;
export const KEY_TWO = 50;
export const KEY_THREE = 51;
export const KEY_FOUR = 52;
export const KEY_FIVE = 53;
export const KEY_E = 69;
export const KEY_G = 71;
export const KEY_Q = 81;
export const KEY_R = 82;
export const KEY_S = 83;
export const KEY_W = 87;
export const KEY_ESCAPE = 256;
export const KEY_F1 = 290;
export const KEY_F2 = 291;
export const KEY_F3 = 292;
export const KEY_F4 = 293;
export const KEY_F5 = 294;
export const KEY_F6 = 295;
export const KEY_LEFT_SHIFT = 340;
export const KEY_RIGHT_SHIFT = 344;

// ============================================================================
// C Struct Definitions (raylib.h)
// ============================================================================

export class Vector2 extends Structure {
  static _fields_ = [
    ["x", c_float],
    ["y", c_float],
  ];
}

export class Color extends Structure {
  static _fields_ = [
    ["r", c_uint8],
    ["g", c_uint8],
    ["b", c_uint8],
    ["a", c_uint8],
  ];
}

export class Rectangle extends Structure {
  static _fields_ = [
    ["x", c_float],
    ["y", c_float],
    ["width", c_float],
    ["height", c_float],
  ];
}

export function colorFromHex(hex24, alpha = 255) {
  return new Color((hex24 >> 16) & 255, (hex24 >> 8) & 255, hex24 & 255, alpha);
}

// ============================================================================
// Shared Library Loader & Function Bindings
// ============================================================================

function findRaylibLibrary(explicitPath) {
  const candidates = [];
  if (explicitPath) candidates.push(explicitPath);
  if (process.env.RAYLIB_LIB) candidates.push(process.env.RAYLIB_LIB);

  const bundledName = process.platform === "win32" ? "raylib.dll" : process.platform === "darwin" ? "libraylib.dylib" : "libraylib.so";
  const bundledPath = fileURLToPath(new URL(`./vendor/${process.platform}-${process.arch}/${bundledName}`, import.meta.url));
  if (existsSync(bundledPath)) candidates.push(bundledPath);

  const discovered = util.find_library("raylib");
  if (discovered) candidates.push(discovered);

  if (process.platform === "darwin") {
    candidates.push(
      "/opt/homebrew/lib/libraylib.dylib",
      "/opt/homebrew/lib/libraylib.5.dylib",
      "/usr/local/lib/libraylib.dylib",
      "libraylib.5.dylib",
      "libraylib.dylib",
    );
  } else if (process.platform === "linux") {
    candidates.push("libraylib.so.5", "libraylib.so");
  } else if (process.platform === "win32") {
    candidates.push("raylib.dll", "libraylib.dll");
  }

  const seen = new Set();
  const errors = [];
  for (const candidate of candidates) {
    if (!candidate || seen.has(candidate)) continue;
    seen.add(candidate);
    try {
      const lib = new CDLL(candidate);
      return { lib, path: candidate };
    } catch (err) {
      errors.push(`${candidate}: ${err.message}`);
    }
  }

  throw new Error(
    `Could not load raylib shared library (install raylib, e.g. \`brew install raylib\`, or set RAYLIB_LIB). Tried: ${errors.join("; ")}`,
  );
}

/**
 * Loads the raylib shared library and returns bound core, input, and 2D drawing APIs.
 *
 * @param {string} [libraryPath] - Optional explicit path to libraylib / raylib.dll
 */
export function loadRaylib(libraryPath) {
  const { lib, path } = findRaylibLibrary(libraryPath);

  return {
    path,
    lib,
    close: () => lib.close(),

    // Window & timing
    SetTraceLogLevel: lib.func("SetTraceLogLevel", c_void, [c_int]),
    SetConfigFlags: lib.func("SetConfigFlags", c_void, [c_uint]),
    InitWindow: lib.func("InitWindow", c_void, [c_int, c_int, c_char_p]),
    CloseWindow: lib.func("CloseWindow", c_void, []),
    WindowShouldClose: lib.func("WindowShouldClose", c_bool, []),
    IsWindowReady: lib.func("IsWindowReady", c_bool, []),
    SetTargetFPS: lib.func("SetTargetFPS", c_void, [c_int]),
    GetScreenWidth: lib.func("GetScreenWidth", c_int, []),
    GetScreenHeight: lib.func("GetScreenHeight", c_int, []),
    GetFPS: lib.func("GetFPS", c_int, []),

    // Drawing frame & shapes
    BeginDrawing: lib.func("BeginDrawing", c_void, []),
    EndDrawing: lib.func("EndDrawing", c_void, []),
    ClearBackground: lib.func("ClearBackground", c_void, [Color]),
    DrawLineV: lib.func("DrawLineV", c_void, [Vector2, Vector2, Color]),
    DrawLineEx: lib.func("DrawLineEx", c_void, [Vector2, Vector2, c_float, Color]),
    DrawTriangle: lib.func("DrawTriangle", c_void, [Vector2, Vector2, Vector2, Color]),
    DrawRectangle: lib.func("DrawRectangle", c_void, [c_int, c_int, c_int, c_int, Color]),
    DrawRectangleLinesEx: lib.func("DrawRectangleLinesEx", c_void, [Rectangle, c_float, Color]),
    DrawCircleV: lib.func("DrawCircleV", c_void, [Vector2, c_float, Color]),
    DrawCircleLinesV: lib.func("DrawCircleLinesV", c_void, [Vector2, c_float, Color]),
    DrawText: lib.func("DrawText", c_void, [c_char_p, c_int, c_int, c_int, Color]),
    DrawFPS: lib.func("DrawFPS", c_void, [c_int, c_int]),

    // Color
    ColorAlpha: lib.func("ColorAlpha", Color, [Color, c_float]),
    Fade: lib.func("Fade", Color, [Color, c_float]),

    // Input
    GetMousePosition: lib.func("GetMousePosition", Vector2, []),
    GetMouseWheelMove: lib.func("GetMouseWheelMove", c_float, []),
    IsMouseButtonPressed: lib.func("IsMouseButtonPressed", c_bool, [c_int]),
    IsMouseButtonDown: lib.func("IsMouseButtonDown", c_bool, [c_int]),
    IsKeyPressed: lib.func("IsKeyPressed", c_bool, [c_int]),
    IsKeyDown: lib.func("IsKeyDown", c_bool, [c_int]),
  };
}
