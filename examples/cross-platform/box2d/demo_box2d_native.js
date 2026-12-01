/**
 * demo_box2d_native — Cross-platform native OS window for Box2D v3 physics.
 *
 * Uses ZERO third-party graphics libraries (no raylib, SDL, or Electron):
 *   - macOS:   AppKit (NSApplication, NSWindow, runtime NSView subclass) + CoreGraphics
 *   - Windows: Win32 + double-buffered GDI (user32.dll + gdi32.dll)
 *   - Linux:   X11 + double-buffered Pixmap (libX11.so.6)
 *
 * Usage:
 *   node examples/cross-platform/box2d/demo_box2d_native.js [--hidden] [--frames=N] [--self-test]
 */

const args = process.argv.slice(2);
const framesArg = args.find((a) => a.startsWith("--frames="));
const parsedFrames = framesArg ? Number(framesArg.slice(9)) : undefined;
const options = {
  hidden: args.includes("--hidden"),
  selfTest: args.includes("--self-test"),
  frames: Number.isFinite(parsedFrames) ? parsedFrames : undefined,
};

let backendPath;
if (process.platform === "darwin") {
  backendPath = "./native/macos.js";
} else if (process.platform === "win32") {
  backendPath = "./native/windows.js";
} else if (process.platform === "linux") {
  backendPath = "./native/linux.js";
} else {
  throw new Error(`Unsupported platform for native Box2D window: ${process.platform}`);
}

const { runNativeBox2D } = await import(backendPath);
await runNativeBox2D(options);
