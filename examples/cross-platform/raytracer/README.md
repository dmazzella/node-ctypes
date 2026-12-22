---
title: CHROME / 01 — software ray tracer
---

# CHROME / 01 — software ray tracer

![A chrome sphere reflecting the neon checkerboard and sunset](preview.png)

A camera orbits a chrome sphere over a checkerboard. **Every pixel makes one real, synchronous JavaScript → C call**, even when the ray misses. Geometry, shading and reflections run on the CPU; the GPU only displays the finished RGBA buffer and HUD. The demo needs no Box2D, shaders, external scene assets, or extra npm packages.

## Files

- [bindings.js](bindings.js): direct `node-ctypes` FFI bindings for raylib's ray-sphere intersection, PNG export, and 2D window/texture HUD.
- [scene.js](scene.js): CPU camera, sky/checkerboard environment shader, and per-pixel rendering loop.
- [demo_raytracer.js](demo_raytracer.js): interactive window and headless CLI (`--self-test`, `--snapshot`, `--bench`, `--hidden`).

## Run

From the repository root, after building `node-ctypes`:

```sh
node examples/cross-platform/raytracer/demo_raytracer.js
```

Drag the **DETAIL** slider or press **Left / Right** to change the internal resolution without resizing the window. **Space** freezes the orbit; **Esc** exits. The HUD shows actual window FPS, native queries per frame and CPU render time. At 320×180 the scene makes exactly **57,600 queries/frame**; 60 FPS would require 3,456,000 queries/s. That is a workload, not a claimed result.

The demo uses the shared bundled raylib libraries under `../vendor/raylib/` for Windows x64/ARM64, glibc Linux x64/ARM64, and macOS ARM64/Intel (`darwin-x64`). For other targets, including musl Linux, provide a compatible library with `RAYLIB_LIB` (absolute path). The window needs a working desktop/OpenGL context; headless modes still load a real raylib but never initialize a window, graphics or audio device. When copying the demo outside the checkout, keep the shared [raylib loader](../vendor/raylib/raylib-common.js) (required by `bindings.js` and `demo_raytracer.js` even when `RAYLIB_LIB` is set), and either copy its matching vendor binary or provide `RAYLIB_LIB`.

## What crosses the boundary

The [raylib binding](bindings.js) declares nested structs passed and returned **by value**, not pointers:

```c
RayCollision GetRayCollisionSphere(Ray ray, Vector3 center, float radius);
```

`Ray` contains a position and a direction. The result contains `bool hit`, `float distance`, and two `Vector3` values: point and normal. The [renderer](scene.js) shades the hit using that result. The reflected sky and floor are evaluated analytically in JavaScript, so a reflection does **not** add a second native call. Camera-space directions are precomputed on a resolution change; one JS ray object and one RGBA buffer are reused for the frame.

## Try it without a display

```sh
node examples/cross-platform/raytracer/demo_raytracer.js --self-test
node examples/cross-platform/raytracer/demo_raytracer.js --width 320 --snapshot chrome.png
node examples/cross-platform/raytracer/demo_raytracer.js --width 160 --frames 24 --bench
```

- `--self-test` checks a known hit (distance, point and normal), a miss, the actual number of native calls, repeatability and camera movement.
- `--snapshot` writes the first frame to the specified PNG file (overwrites it).
- `--bench` outputs JSON with median, mean and p95 CPU frame time, rays/s, hit count and a SHA-256 over all measured RGBA frames. Four warm-up frames, setup, hashing, texture upload, presentation and VSync are excluded. **Timing includes** JS ray rotation and shading plus the FFI call, marshalling and native intersection; it is not raw FFI overhead.
- Supported widths: any multiple of 16 from `16` to `7680` (16:9 aspect ratio); default is `128`. Interactive **DETAIL** slider presets: `64`, `96`, `128`, `160`, `192`, `256`, `320`, `384`, `480`, `640`, `800`, `960` (a custom `--width` is included in the slider steps). `--frames` defaults to 12 in benchmark mode. Use `--hidden --frames 2` to smoke-test the actual window/texture path on a machine with a display.
