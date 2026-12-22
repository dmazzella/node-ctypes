import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { setImmediate } from "node:timers/promises";
import { parseArgs } from "node:util";
import { FLAG_WINDOW_HIDDEN, KEY_SPACE, MOUSE_BUTTON_LEFT } from "../vendor/raylib/raylib-common.js";
import { openTracer } from "./bindings.js";
import { createScene } from "./scene.js";

const widths = [64, 96, 128, 160, 192, 256, 320, 384, 480, 640, 800, 960];
const minWidth = 16;
const maxWidth = 7680;

function selfTest(intersect, width) {
  const center = { x: 1, y: 0, z: 0 };
  const ray = { position: { x: 1, y: 0, z: 3 }, direction: { x: 0, y: 0, z: -1 } };
  const hit = intersect(ray, center, 1);
  assert.ok(hit.hit);
  assert.equal(hit.distance, 2);
  assert.deepEqual(hit.point, { x: 1, y: 0, z: 1 });
  assert.deepEqual(hit.normal, { x: 0, y: 0, z: 1 });
  ray.position.x += 3;
  assert.equal(intersect(ray, center, 1).hit, false);

  const scene = createScene(width);
  let calls = 0;
  const hits = scene.render((...args) => {
    calls++;
    return intersect(...args);
  }, 0);
  assert.equal(calls, scene.width * scene.height);
  assert.ok(hits > 0 && hits < calls);
  const first = Buffer.from(scene.pixels);
  assert.equal(scene.render(intersect, 0), hits);
  assert.deepEqual(scene.pixels, first);
  scene.render(intersect, 1);
  assert.ok(!scene.pixels.equals(first));
  console.log(`PASS: known hit/miss, ${calls} native calls/frame, ${hits} sphere pixels, repeatable image and moving camera`);
}

function benchmark(tracer, width, frames) {
  const scene = createScene(width);
  const hash = createHash("sha256");
  const times = [];
  let hits = 0;
  for (let i = 0; i < 4; i++) scene.render(tracer.intersect, i / 30);
  for (let i = 0; i < frames; i++) {
    const start = performance.now();
    hits += scene.render(tracer.intersect, i / 30);
    times.push(performance.now() - start);
    hash.update(scene.pixels);
  }
  const callsPerFrame = width * scene.height;
  const totalMs = times.reduce((a, b) => a + b, 0);
  times.sort((a, b) => a - b);
  const mid = Math.floor(frames / 2);
  console.log(
    JSON.stringify({
      binding: tracer.binding,
      library: tracer.path,
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      width,
      height: scene.height,
      warmupFrames: 4,
      frames,
      callsPerFrame,
      measuredCalls: callsPerFrame * frames,
      meanFrameMs: totalMs / frames,
      medianFrameMs: frames % 2 ? times[mid] : (times[mid - 1] + times[mid]) / 2,
      p95FrameMs: times[Math.ceil(frames * 0.95) - 1],
      raysPerSecond: (callsPerFrame * frames * 1000) / totalMs,
      hits,
      rgbaSha256: hash.digest("hex"),
    }),
  );
}

// JS owns these RGBA8 bytes. raylib reads them synchronously; do not call UnloadImage on them.
const imageOf = (scene) => ({ data: scene.pixels, width: scene.width, height: scene.height, mipmaps: 1, format: 7 });

function snapshot(tracer, width, file) {
  const scene = createScene(width);
  scene.render(tracer.intersect, 0);
  if (!tracer.exportImage(imageOf(scene), file)) throw new Error(`raylib could not write ${file}`);
  console.log(`Wrote ${scene.width}x${scene.height} PNG: ${file}`);
}

async function showWindow(tracer, width, frames, hidden) {
  if (process.platform === "linux" && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
    throw new Error("No display available; try --snapshot frame.png or --bench");
  }
  const rl = tracer.graphics();
  const color = (r, g, b) => ({ r, g, b, a: 255 });
  const panel = color(18, 21, 36);
  const white = color(243, 246, 255);
  const cyan = color(83, 232, 223);
  const muted = color(157, 169, 197);
  const tint = color(255, 255, 255);
  const screen = { x: 0, y: 40, width: 960, height: 540 };
  const footer = screen.y + screen.height;
  const zero = { x: 0, y: 0 };
  const trackX = 570;
  const trackW = 350;
  let texture;
  let scene;
  let windowReady = false;
  try {
    if (hidden) rl.SetConfigFlags(FLAG_WINDOW_HIDDEN);
    rl.InitWindow(960, footer + 40, `CHROME / 01  -  ${tracer.binding}`);
    windowReady = rl.IsWindowReady();
    if (!windowReady) throw new Error("No usable raylib window; use --snapshot or --bench without a display");
    rl.SetTargetFPS(60);
    const steps = widths.includes(width) ? widths : [...widths, width].sort((a, b) => a - b);
    let index = steps.indexOf(width);
    let seconds = 0;
    let paused = false;
    let previous = performance.now();
    let presented = 0;
    while (presented < frames && !rl.WindowShouldClose()) {
      const mouse = rl.GetMousePosition();
      if (rl.IsMouseButtonDown(MOUSE_BUTTON_LEFT) && mouse.y >= footer && mouse.x >= trackX - 10 && mouse.x <= trackX + trackW + 10) {
        index = Math.round(Math.max(0, Math.min(1, (mouse.x - trackX) / trackW)) * (steps.length - 1));
      }
      if (rl.IsKeyPressed(263)) index = Math.max(0, index - 1);
      if (rl.IsKeyPressed(262)) index = Math.min(steps.length - 1, index + 1);
      if (rl.IsKeyPressed(KEY_SPACE)) paused = !paused;
      if (scene?.width !== steps[index]) {
        scene = createScene(steps[index]);
        const next = rl.LoadTextureFromImage(imageOf(scene));
        if (!next.id) throw new Error(`Could not allocate ${scene.width}x${scene.height} display texture`);
        if (texture) rl.UnloadTexture(texture);
        texture = next;
      }
      const now = performance.now();
      if (!paused) seconds += (now - previous) / 1000;
      previous = now;
      const start = performance.now();
      scene.render(tracer.intersect, seconds);
      const ms = performance.now() - start;
      rl.UpdateTexture(texture, scene.pixels);
      const { width: w, height: h } = scene;
      const calls = w * h;
      const source = { x: 0, y: 0, width: w, height: h };
      rl.BeginDrawing();
      rl.ClearBackground(panel);
      rl.DrawTexturePro(texture, source, screen, zero, 0, tint);
      rl.DrawText(tracer.binding, 16, 9, 20, cyan);
      rl.DrawText(`CPU ${ms.toFixed(2)} ms   |   ${(calls / ms / 1000).toFixed(2)} Mrays/s   |   ${calls} rays`, 235, 13, 16, white);
      rl.DrawFPS(864, 11);
      rl.DrawText(`${paused ? "PAUSED" : "ORBIT"}   [SPACE]     ${w} x ${h}   [< >]`, 20, footer + 13, 17, muted);
      rl.DrawText("DETAIL", 483, footer + 13, 17, white);
      rl.DrawRectangle(trackX, footer + 18, trackW, 4, muted);
      rl.DrawCircleV({ x: trackX + (trackW * index) / (steps.length - 1), y: footer + 20 }, 8, cyan);
      rl.EndDrawing();
      presented++;
      await setImmediate();
    }
    if (Number.isFinite(frames)) console.log(`Presented ${presented} frame(s)`);
  } finally {
    if (windowReady) {
      try {
        if (texture) rl.UnloadTexture(texture);
      } finally {
        rl.CloseWindow();
      }
    }
  }
}

const { values } = parseArgs({
  options: {
    width: { type: "string", default: "128" },
    frames: { type: "string" },
    bench: { type: "boolean" },
    "self-test": { type: "boolean" },
    snapshot: { type: "string" },
    hidden: { type: "boolean" },
  },
});

const width = Number(values.width);
const frames = values.frames === undefined ? (values.bench ? 12 : Infinity) : Number(values.frames);
if (!Number.isSafeInteger(width) || width < minWidth || width > maxWidth || width % 16 !== 0) {
  throw new RangeError(`--width must be a multiple of 16 between ${minWidth} and ${maxWidth}`);
}
if (values.frames !== undefined && (!Number.isSafeInteger(frames) || frames < 1)) throw new RangeError("--frames must be a positive integer");
if ([values.bench, values["self-test"], values.snapshot !== undefined].filter(Boolean).length > 1) {
  throw new Error("Choose only one of --bench, --self-test or --snapshot");
}
if (values.snapshot !== undefined && !values.snapshot.toLowerCase().endsWith(".png")) {
  throw new Error("--snapshot requires an output .png filename");
}
if (values.frames !== undefined && (values["self-test"] || values.snapshot !== undefined)) {
  throw new Error("--frames applies only to the window or --bench");
}
if (values.hidden && (!Number.isFinite(frames) || values.bench || values["self-test"] || values.snapshot !== undefined)) {
  throw new Error("--hidden requires a window with a finite --frames count");
}

const tracer = openTracer();
try {
  if (values["self-test"]) selfTest(tracer.intersect, width);
  else if (values.bench) benchmark(tracer, width, frames);
  else if (values.snapshot !== undefined) snapshot(tracer, width, values.snapshot);
  else await showWindow(tracer, width, frames, values.hidden);
} finally {
  tracer.close();
}
