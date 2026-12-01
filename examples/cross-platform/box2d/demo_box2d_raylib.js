/**
 * demo_box2d_raylib — Native 60fps desktop window visualizer for Box2D v3 + raylib.
 *
 * Dual-library FFI showcase: Box2D's C debug-draw callbacks (b2World_Draw) invoke
 * raylib's C 2D drawing functions directly inside the same Node.js process via node-ctypes.
 *
 * Controls:
 *   1..5       Tool: Box / Ball / Capsule / Explode / Live Raycast
 *   Left-click Apply active tool (Shift+drag or middle-drag: pan, Wheel: zoom)
 *   Right-click Explode at cursor
 *   Q / W / E  Preset: Pyramid / Dominoes / Mixed Tower
 *   R / Space / S / G  Reset / Pause / Single Step / Cycle Gravity (-10, -1.62, 0)
 *   F1..F6     Toggle b2DebugDraw flags (Shapes, AABBs, Contacts, Mass, Islands, Colors)
 *
 * Usage:
 *   node examples/cross-platform/box2d/demo_box2d_raylib.js [--hidden] [--frames=N] [--self-test]
 */

import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { sizeof } from "node-ctypes";
import {
  b2AABB,
  b2Capsule,
  b2CastResultCallbackFcn,
  b2Circle,
  b2DrawBoundsFcn,
  b2DrawCircleFcn,
  b2DrawLineFcn,
  b2DrawPointFcn,
  b2DrawPolygonFcn,
  b2DrawSolidCapsuleFcn,
  b2DrawSolidCircleFcn,
  b2DrawSolidPolygonFcn,
  b2DrawStringFcn,
  b2DrawTransformFcn,
  b2Vec2,
  b2_dynamicBody,
  b2_staticBody,
  byref,
  loadBox2D,
} from "./box2d.js";
import {
  Color,
  FLAG_MSAA_4X_HINT,
  FLAG_WINDOW_HIDDEN,
  FLAG_WINDOW_RESIZABLE,
  KEY_E,
  KEY_ESCAPE,
  KEY_F1,
  KEY_F2,
  KEY_F3,
  KEY_F4,
  KEY_F5,
  KEY_F6,
  KEY_FIVE,
  KEY_FOUR,
  KEY_G,
  KEY_LEFT_SHIFT,
  KEY_ONE,
  KEY_Q,
  KEY_R,
  KEY_RIGHT_SHIFT,
  KEY_S,
  KEY_SPACE,
  KEY_THREE,
  KEY_TWO,
  KEY_W,
  LOG_ERROR,
  LOG_WARNING,
  MOUSE_BUTTON_LEFT,
  MOUSE_BUTTON_MIDDLE,
  MOUSE_BUTTON_RIGHT,
  Rectangle,
  Vector2,
  colorFromHex,
  loadRaylib,
} from "./raylib.js";

const WINDOW_W = 1280;
const WINDOW_H = 800;
const TOOLS = ["box", "ball", "capsule", "explode", "raycast"];
const GRAVITIES = [-10, -1.62, 0];

function createSimulation(options = {}) {
  const b2 = loadBox2D();
  const rl = loadRaylib();
  const callbacks = [];
  const callbackKinds = new Set();

  const registerCb = (proto, fn) => {
    const cb = proto(fn);
    callbacks.push(cb);
    return cb;
  };

  let worldId = null;
  let dynamicBodies = [];
  let sparks = [];
  let shocks = [];
  let currentPreset = "pyramid";
  let gravIndex = 0;
  let paused = false;
  let stepOnce = false;
  let toolIndex = 0;
  let drawCalls = 0;
  let panning = false;
  let prevMouse = { x: 0, y: 0 };

  const cam = { x: 0, y: 7.5, zoom: 34 };
  const rayState = { active: false, ox: 0, oy: 18, tx: 0, ty: -1, hits: [] };
  const queryFilter = b2.b2DefaultQueryFilter();

  let screenW = WINDOW_W;
  let screenH = WINDOW_H;

  const worldToScreen = (wx, wy) =>
    new Vector2(
      screenW * 0.5 + (wx - cam.x) * cam.zoom,
      screenH * 0.5 - (wy - cam.y) * cam.zoom,
    );

  const screenToWorld = (sx, sy) => ({
    x: cam.x + (sx - screenW * 0.5) / cam.zoom,
    y: cam.y - (sy - screenH * 0.5) / cam.zoom,
  });

  const xformToScreen = (tf, lx, ly) => {
    const wx = tf.p.x + tf.q.c * lx - tf.q.s * ly;
    const wy = tf.p.y + tf.q.s * lx + tf.q.c * ly;
    return worldToScreen(wx, wy);
  };

  const debugDraw = b2.b2DefaultDebugDraw();
  debugDraw.drawingBounds = new b2AABB(new b2Vec2(-80, -30), new b2Vec2(80, 80));
  debugDraw.forceScale = 1.0;
  debugDraw.jointScale = 1.0;
  debugDraw.drawShapes = true;

  debugDraw.DrawPolygonFcn = registerCb(b2DrawPolygonFcn, (tf, verts, count, color) => {
    if (count < 2) return;
    callbackKinds.add("p");
    const stroke = colorFromHex(color >>> 0, 240);
    const pts = [];
    for (let i = 0; i < count; i++) {
      const v = verts[i];
      pts.push(xformToScreen(tf, v.x, v.y));
    }
    for (let i = 0; i < count; i++) {
      rl.DrawLineEx(pts[i], pts[(i + 1) % count], 1.5, stroke);
      drawCalls++;
    }
  });

  debugDraw.DrawSolidPolygonFcn = registerCb(b2DrawSolidPolygonFcn, (tf, verts, count, _r, color) => {
    if (count < 3) return;
    callbackKinds.add("sp");
    const fill = colorFromHex(color >>> 0, 92);
    const stroke = colorFromHex(color >>> 0, 245);
    const pts = [];
    for (let i = 0; i < count; i++) {
      const v = verts[i];
      pts.push(xformToScreen(tf, v.x, v.y));
    }
    const v0 = pts[0];
    for (let i = 1; i + 1 < count; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const cross = (a.x - v0.x) * (b.y - v0.y) - (a.y - v0.y) * (b.x - v0.x);
      // Visual CCW in Y-down screen coordinates has negative 2D cross product
      if (cross <= 0) {
        rl.DrawTriangle(v0, a, b, fill);
      } else {
        rl.DrawTriangle(v0, b, a, fill);
      }
      drawCalls++;
    }
    for (let i = 0; i < count; i++) {
      rl.DrawLineEx(pts[i], pts[(i + 1) % count], 1.5, stroke);
      drawCalls++;
    }
  });

  debugDraw.DrawCircleFcn = registerCb(b2DrawCircleFcn, (center, radius, color) => {
    callbackKinds.add("c");
    const sc = worldToScreen(center.x, center.y);
    const sr = Math.max(1, radius * cam.zoom);
    rl.DrawCircleLinesV(sc, sr, colorFromHex(color >>> 0, 240));
    drawCalls++;
  });

  debugDraw.DrawSolidCircleFcn = registerCb(b2DrawSolidCircleFcn, (tf, center, radius, color) => {
    callbackKinds.add("sc");
    const sc = xformToScreen(tf, center.x, center.y);
    const sr = Math.max(1, radius * cam.zoom);
    const fill = colorFromHex(color >>> 0, 92);
    const stroke = colorFromHex(color >>> 0, 245);
    rl.DrawCircleV(sc, sr, fill);
    rl.DrawCircleLinesV(sc, sr, stroke);
    const spoke = xformToScreen(tf, center.x + radius, center.y);
    rl.DrawLineEx(sc, spoke, 1.5, stroke);
    drawCalls += 3;
  });

  debugDraw.DrawSolidCapsuleFcn = registerCb(b2DrawSolidCapsuleFcn, (p1, p2, radius, color) => {
    callbackKinds.add("cap");
    const s1 = worldToScreen(p1.x, p1.y);
    const s2 = worldToScreen(p2.x, p2.y);
    const sr = Math.max(1, radius * cam.zoom);
    const fill = colorFromHex(color >>> 0, 92);
    const stroke = colorFromHex(color >>> 0, 245);
    rl.DrawCircleV(s1, sr, fill);
    rl.DrawCircleV(s2, sr, fill);
    rl.DrawLineEx(s1, s2, sr * 2, fill);

    const dx = s2.x - s1.x;
    const dy = s2.y - s1.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * sr;
    const ny = (dx / len) * sr;
    rl.DrawLineEx(new Vector2(s1.x + nx, s1.y + ny), new Vector2(s2.x + nx, s2.y + ny), 1.5, stroke);
    rl.DrawLineEx(new Vector2(s1.x - nx, s1.y - ny), new Vector2(s2.x - nx, s2.y - ny), 1.5, stroke);
    rl.DrawCircleLinesV(s1, sr, stroke);
    rl.DrawCircleLinesV(s2, sr, stroke);
    drawCalls += 7;
  });

  debugDraw.DrawLineFcn = registerCb(b2DrawLineFcn, (p1, p2, color) => {
    callbackKinds.add("ln");
    rl.DrawLineEx(worldToScreen(p1.x, p1.y), worldToScreen(p2.x, p2.y), 1.5, colorFromHex(color >>> 0, 240));
    drawCalls++;
  });

  debugDraw.DrawTransformFcn = registerCb(b2DrawTransformFcn, (tf) => {
    callbackKinds.add("tf");
    const origin = worldToScreen(tf.p.x, tf.p.y);
    const xEnd = xformToScreen(tf, 0.45, 0);
    const yEnd = xformToScreen(tf, 0, 0.45);
    rl.DrawLineEx(origin, xEnd, 1.8, new Color(248, 81, 73, 255));
    rl.DrawLineEx(origin, yEnd, 1.8, new Color(63, 185, 80, 255));
    drawCalls += 2;
  });

  debugDraw.DrawPointFcn = registerCb(b2DrawPointFcn, (p, size, color) => {
    callbackKinds.add("pt");
    const sp = worldToScreen(p.x, p.y);
    const r = Math.max(2, Math.min(6, size * 0.5));
    rl.DrawCircleV(sp, r, colorFromHex(color >>> 0, 245));
    drawCalls++;
  });

  debugDraw.DrawStringFcn = registerCb(b2DrawStringFcn, (p, text, color) => {
    if (typeof text === "string" && text.length > 0) {
      callbackKinds.add("str");
      const sp = worldToScreen(p.x, p.y);
      rl.DrawText(text, Math.round(sp.x + 4), Math.round(sp.y - 12), 12, colorFromHex(color >>> 0, 245));
      drawCalls++;
    }
  });

  debugDraw.DrawBoundsFcn = registerCb(b2DrawBoundsFcn, (aabb, color) => {
    callbackKinds.add("bb");
    const tl = worldToScreen(aabb.lowerBound.x, aabb.upperBound.y);
    const br = worldToScreen(aabb.upperBound.x, aabb.lowerBound.y);
    rl.DrawRectangleLinesEx(
      new Rectangle(tl.x, tl.y, Math.max(1, br.x - tl.x), Math.max(1, br.y - tl.y)),
      1.0,
      colorFromHex(color >>> 0, 180),
    );
    drawCalls++;
  });

  let pendingRayHits = [];
  const rayCb = registerCb(b2CastResultCallbackFcn, (_shapeId, point, normal, fraction) => {
    pendingRayHits.push({ x: point.x, y: point.y, nx: normal.x, ny: normal.y, fraction });
    return 1.0;
  });

  function addStaticBox(cx, cy, hx, hy, angle = 0) {
    const bd = b2.b2DefaultBodyDef();
    bd.type = b2_staticBody;
    bd.position.x = cx;
    bd.position.y = cy;
    bd.rotation.c = Math.cos(angle);
    bd.rotation.s = Math.sin(angle);
    const bodyId = b2.b2CreateBody(worldId, byref(bd));
    const sd = b2.b2DefaultShapeDef();
    sd.material.friction = 0.6;
    sd.material.restitution = 0.25;
    const geom = b2.b2MakeBox(hx, hy);
    b2.b2CreatePolygonShape(bodyId, byref(sd), byref(geom));
    return bodyId;
  }

  function addDynamicBox(x, y, hx = 0.65, hy = 0.65, density = 1.0, restitution = 0.08) {
    const bd = b2.b2DefaultBodyDef();
    bd.type = b2_dynamicBody;
    bd.position.x = x;
    bd.position.y = y;
    const bodyId = b2.b2CreateBody(worldId, byref(bd));
    const sd = b2.b2DefaultShapeDef();
    sd.density = density;
    sd.material.friction = 0.5;
    sd.material.restitution = restitution;
    sd.enableHitEvents = true;
    const geom = b2.b2MakeBox(hx, hy);
    b2.b2CreatePolygonShape(bodyId, byref(sd), byref(geom));
    dynamicBodies.push(bodyId);
    return bodyId;
  }

  function addDynamicCircle(x, y, radius = 0.68, density = 1.2, restitution = 0.72) {
    const bd = b2.b2DefaultBodyDef();
    bd.type = b2_dynamicBody;
    bd.position.x = x;
    bd.position.y = y;
    const bodyId = b2.b2CreateBody(worldId, byref(bd));
    const sd = b2.b2DefaultShapeDef();
    sd.density = density;
    sd.material.friction = 0.35;
    sd.material.restitution = restitution;
    sd.enableHitEvents = true;
    const geom = new b2Circle(new b2Vec2(0, 0), radius);
    b2.b2CreateCircleShape(bodyId, byref(sd), byref(geom));
    dynamicBodies.push(bodyId);
    return bodyId;
  }

  function addDynamicCapsule(x, y, halfLen = 0.55, radius = 0.34, angle = 0) {
    const bd = b2.b2DefaultBodyDef();
    bd.type = b2_dynamicBody;
    bd.position.x = x;
    bd.position.y = y;
    bd.rotation.c = Math.cos(angle);
    bd.rotation.s = Math.sin(angle);
    const bodyId = b2.b2CreateBody(worldId, byref(bd));
    const sd = b2.b2DefaultShapeDef();
    sd.density = 1.0;
    sd.material.friction = 0.45;
    sd.material.restitution = 0.25;
    sd.enableHitEvents = true;
    const geom = new b2Capsule(new b2Vec2(0, -halfLen), new b2Vec2(0, halfLen), radius);
    b2.b2CreateCapsuleShape(bodyId, byref(sd), byref(geom));
    dynamicBodies.push(bodyId);
    return bodyId;
  }

  function buildScene(name = currentPreset) {
    if (worldId !== null) {
      b2.b2DestroyWorld(worldId);
      worldId = null;
    }

    currentPreset = name;
    dynamicBodies = [];
    sparks = [];
    shocks = [];

    const wd = b2.b2DefaultWorldDef();
    wd.gravity.x = 0;
    wd.gravity.y = GRAVITIES[gravIndex];
    wd.hitEventThreshold = 1.2;
    worldId = b2.b2CreateWorld(byref(wd));

    addStaticBox(0, -1, 40, 1);
    addStaticBox(-24, 14, 1, 16);
    addStaticBox(24, 14, 1, 16);

    if (name === "domino") {
      addStaticBox(-12, 7.5, 4.5, 0.3, -0.32);
      const ball = addDynamicCircle(-15.5, 11.2, 0.85, 3.0, 0.45);
      b2.b2Body_SetLinearVelocity(ball, new b2Vec2(3.5, 0));

      for (let i = 0; i < 14; i++) {
        addDynamicBox(-6.5 + i * 1.28, 1.45, 0.14, 1.42, 0.9, 0.05);
      }

      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 3 - row; col++) {
          addDynamicBox(13.2 + (col + row * 0.5) * 1.15, 0.58 + row * 1.16, 0.54, 0.54);
        }
      }
    } else if (name === "tower") {
      addStaticBox(-8.5, 9.5, 4.2, 0.28, -0.26);
      addStaticBox(8.5, 6.2, 4.2, 0.28, 0.26);

      for (let i = 0; i < 8; i++) {
        const y = 0.85 + i * 1.68;
        if (i % 3 === 0) {
          addDynamicBox(0, y, 1.35, 0.65);
        } else if (i % 3 === 1) {
          addDynamicCapsule(-0.45, y + 0.1, 0.55, 0.34, Math.PI * 0.5);
          addDynamicCapsule(0.45, y + 0.1, 0.55, 0.34, Math.PI * 0.5);
        } else {
          addDynamicCircle(-0.7, y, 0.58, 1.3, 0.72);
          addDynamicCircle(0.7, y, 0.58, 1.3, 0.72);
        }
      }
      addDynamicCircle(-11.2, 13.5, 0.82, 2.2, 0.7);
      addDynamicCapsule(11.2, 11.5, 0.65, 0.38, 0.4);
    } else {
      currentPreset = "pyramid";
      const rows = 7;
      const half = 0.62;
      const stepX = half * 2 + 0.06;
      const stepY = half * 2 + 0.02;
      for (let row = 0; row < rows; row++) {
        const count = rows - row;
        const startX = -((count - 1) * stepX) / 2;
        const y = half + 0.02 + row * stepY;
        for (let col = 0; col < count; col++) {
          addDynamicBox(startX + col * stepX, y, half, half);
        }
      }
      const striker = addDynamicCircle(-14, 11, 0.92, 3.2, 0.65);
      b2.b2Body_SetLinearVelocity(striker, new b2Vec2(11.5, 1.5));
      addDynamicCapsule(12, 10, 0.65, 0.36, 0.35);
    }
  }

  function triggerExplode(x, y) {
    const exp = b2.b2DefaultExplosionDef();
    exp.position.x = x;
    exp.position.y = y;
    exp.radius = 7.5;
    exp.falloff = 2.0;
    exp.impulsePerLength = 18.0;
    b2.b2World_Explode(worldId, byref(exp));
    shocks.push({ x, y, radius: exp.radius, ttl: 1.0 });
    if (shocks.length > 8) shocks.shift();
  }

  function drawGrid() {
    const tl = screenToWorld(0, 0);
    const br = screenToWorld(screenW, screenH);
    const minX = Math.floor(tl.x);
    const maxX = Math.ceil(br.x);
    const minY = Math.floor(br.y);
    const maxY = Math.ceil(tl.y);

    const colMinor = new Color(255, 255, 255, 10);
    const colMajor = new Color(255, 255, 255, 24);
    const colAxis = new Color(255, 255, 255, 50);
    const colGround = new Color(88, 166, 255, 90);

    for (let x = minX; x <= maxX; x++) {
      const top = worldToScreen(x, maxY + 1);
      const bot = worldToScreen(x, minY - 1);
      const col = x === 0 ? colAxis : x % 5 === 0 ? colMajor : colMinor;
      rl.DrawLineV(top, bot, col);
    }
    for (let y = minY; y <= maxY; y++) {
      const left = worldToScreen(minX - 1, y);
      const right = worldToScreen(maxX + 1, y);
      const col = y === 0 ? colGround : y % 5 === 0 ? colMajor : colMinor;
      rl.DrawLineV(left, right, col);
    }
  }

  function handleInput() {
    if (rl.IsKeyPressed(KEY_ONE)) {
      toolIndex = 0;
      rayState.active = false;
    }
    if (rl.IsKeyPressed(KEY_TWO)) {
      toolIndex = 1;
      rayState.active = false;
    }
    if (rl.IsKeyPressed(KEY_THREE)) {
      toolIndex = 2;
      rayState.active = false;
    }
    if (rl.IsKeyPressed(KEY_FOUR)) {
      toolIndex = 3;
      rayState.active = false;
    }
    if (rl.IsKeyPressed(KEY_FIVE)) {
      toolIndex = 4;
      rayState.active = true;
    }

    if (rl.IsKeyPressed(KEY_Q)) buildScene("pyramid");
    if (rl.IsKeyPressed(KEY_W)) buildScene("domino");
    if (rl.IsKeyPressed(KEY_E)) buildScene("tower");
    if (rl.IsKeyPressed(KEY_R)) buildScene(currentPreset);
    if (rl.IsKeyPressed(KEY_SPACE)) paused = !paused;
    if (rl.IsKeyPressed(KEY_S)) {
      paused = true;
      stepOnce = true;
    }
    if (rl.IsKeyPressed(KEY_G)) {
      gravIndex = (gravIndex + 1) % GRAVITIES.length;
      b2.b2World_SetGravity(worldId, new b2Vec2(0, GRAVITIES[gravIndex]));
      for (const id of dynamicBodies) {
        if (b2.b2Body_IsValid(id)) b2.b2Body_SetAwake(id, true);
      }
    }

    if (rl.IsKeyPressed(KEY_F1)) debugDraw.drawShapes = !debugDraw.drawShapes;
    if (rl.IsKeyPressed(KEY_F2)) debugDraw.drawBounds = !debugDraw.drawBounds;
    if (rl.IsKeyPressed(KEY_F3)) {
      const next = !debugDraw.drawContacts;
      debugDraw.drawContacts = next;
      debugDraw.drawContactNormals = next;
    }
    if (rl.IsKeyPressed(KEY_F4)) debugDraw.drawMass = !debugDraw.drawMass;
    if (rl.IsKeyPressed(KEY_F5)) debugDraw.drawIslands = !debugDraw.drawIslands;
    if (rl.IsKeyPressed(KEY_F6)) debugDraw.drawGraphColors = !debugDraw.drawGraphColors;

    const mouse = rl.GetMousePosition();
    const wheel = rl.GetMouseWheelMove();
    if (wheel !== 0) {
      const before = screenToWorld(mouse.x, mouse.y);
      const factor = wheel > 0 ? 1.12 : 1 / 1.12;
      cam.zoom = Math.max(8, Math.min(120, cam.zoom * factor));
      const after = screenToWorld(mouse.x, mouse.y);
      cam.x += before.x - after.x;
      cam.y += before.y - after.y;
    }

    const shiftDown = rl.IsKeyDown(KEY_LEFT_SHIFT) || rl.IsKeyDown(KEY_RIGHT_SHIFT);
    if (rl.IsMouseButtonDown(MOUSE_BUTTON_MIDDLE) || (shiftDown && rl.IsMouseButtonDown(MOUSE_BUTTON_LEFT))) {
      if (panning) {
        cam.x -= (mouse.x - prevMouse.x) / cam.zoom;
        cam.y += (mouse.y - prevMouse.y) / cam.zoom;
      }
      panning = true;
    } else {
      panning = false;
    }
    prevMouse = { x: mouse.x, y: mouse.y };

    const worldMouse = screenToWorld(mouse.x, mouse.y);
    if (rl.IsMouseButtonPressed(MOUSE_BUTTON_RIGHT)) {
      triggerExplode(worldMouse.x, worldMouse.y);
    }

    if (!shiftDown && rl.IsMouseButtonPressed(MOUSE_BUTTON_LEFT)) {
      const activeTool = TOOLS[toolIndex];
      if (activeTool === "box") addDynamicBox(worldMouse.x, worldMouse.y);
      else if (activeTool === "ball") addDynamicCircle(worldMouse.x, worldMouse.y);
      else if (activeTool === "capsule") addDynamicCapsule(worldMouse.x, worldMouse.y, 0.6, 0.35, 0.25);
      else if (activeTool === "explode") triggerExplode(worldMouse.x, worldMouse.y);
      else if (activeTool === "raycast") {
        rayState.active = true;
        rayState.ox = worldMouse.x;
        rayState.oy = worldMouse.y;
      }
    }

    if (TOOLS[toolIndex] === "raycast" && rayState.active) {
      rayState.tx = worldMouse.x;
      rayState.ty = worldMouse.y;
    }
  }

  function renderFrame() {
    screenW = rl.GetScreenWidth() || WINDOW_W;
    screenH = rl.GetScreenHeight() || WINDOW_H;

    let stepMs = 0;
    if (!paused || stepOnce) {
      stepOnce = false;
      const t0 = performance.now();
      b2.b2World_Step(worldId, 1 / 60, 4);
      stepMs = performance.now() - t0;

      const contacts = b2.b2World_GetContactEvents(worldId);
      for (let i = 0; i < contacts.hitCount; i++) {
        const hit = contacts.hitEvents[i];
        sparks.push({ x: hit.point.x, y: hit.point.y, ttl: 1.0 });
      }
      if (sparks.length > 48) sparks = sparks.slice(-48);
    }

    sparks = sparks.map((s) => ({ ...s, ttl: s.ttl - 0.08 })).filter((s) => s.ttl > 0);
    shocks = shocks.map((s) => ({ ...s, ttl: s.ttl - 0.06 })).filter((s) => s.ttl > 0);

    drawCalls = 0;
    rl.BeginDrawing();
    rl.ClearBackground(new Color(13, 17, 23, 255));
    drawGrid();

    const d0 = performance.now();
    b2.b2World_Draw(worldId, byref(debugDraw));
    const drawMs = performance.now() - d0;

    for (const sh of shocks) {
      const sc = worldToScreen(sh.x, sh.y);
      const sr = sh.radius * (1 - sh.ttl * 0.65) * cam.zoom;
      rl.DrawCircleLinesV(sc, sr, new Color(255, 166, 87, Math.round(sh.ttl * 220)));
    }
    for (const sp of sparks) {
      rl.DrawCircleV(worldToScreen(sp.x, sp.y), 3 + sp.ttl * 3, new Color(255, 210, 90, Math.round(sp.ttl * 255)));
    }

    if (rayState.active) {
      pendingRayHits = [];
      const dx = rayState.tx - rayState.ox;
      const dy = rayState.ty - rayState.oy;
      if (dx * dx + dy * dy > 1e-6) {
        b2.b2World_CastRay(worldId, new b2Vec2(rayState.ox, rayState.oy), new b2Vec2(dx, dy), queryFilter, rayCb, null);
        pendingRayHits.sort((a, b) => a.fraction - b.fraction);
      }
      rayState.hits = pendingRayHits;
      rl.DrawLineEx(
        worldToScreen(rayState.ox, rayState.oy),
        worldToScreen(rayState.tx, rayState.ty),
        1.5,
        new Color(121, 192, 255, 200),
      );
      for (const h of rayState.hits) {
        const hp = worldToScreen(h.x, h.y);
        const np = worldToScreen(h.x + h.nx * 0.8, h.y + h.ny * 0.8);
        rl.DrawCircleV(hp, 4, new Color(255, 123, 114, 255));
        rl.DrawLineEx(hp, np, 1.5, new Color(63, 185, 80, 255));
      }
    }

    const awake = b2.b2World_GetAwakeBodyCount(worldId);
    const topHud = `Box2D v${b2.version.major}.${b2.version.minor}.${b2.version.revision} + raylib (FFI)   |   Tool [1-5]: ${TOOLS[toolIndex]}   |   Scene [Q/W/E]: ${currentPreset}   |   Gravity [G]: ${GRAVITIES[gravIndex]} m/s^2${paused ? "   [PAUSED]" : ""}`;
    const botHud = `bodies=${dynamicBodies.length} (awake ${awake})  step=${stepMs.toFixed(2)}ms  drawFFI=${drawMs.toFixed(2)}ms  drawCalls=${drawCalls}  |  F1:Shapes F2:AABBs F3:Contacts F4:Mass F5:Islands F6:Colors  R:Reset  Space:Pause`;

    rl.DrawRectangle(0, 0, screenW, 34, new Color(16, 20, 26, 210));
    rl.DrawText(topHud, 12, 9, 15, new Color(230, 237, 243, 255));
    rl.DrawFPS(screenW - 92, 9);

    rl.DrawRectangle(0, screenH - 30, screenW, 30, new Color(16, 20, 26, 210));
    rl.DrawText(botHud, 12, screenH - 22, 13, new Color(139, 148, 158, 255));

    rl.EndDrawing();
    return { drawCalls, stepMs, drawMs };
  }

  function runSelfTest() {
    assert.equal(sizeof(Vector2), 8);
    assert.equal(sizeof(Color), 4);
    assert.equal(sizeof(Rectangle), 16);

    const faded = rl.ColorAlpha(new Color(100, 150, 200, 255), 0.5);
    assert.equal(faded.r, 100);
    assert.equal(faded.g, 150);
    assert.equal(faded.b, 200);
    assert.ok(faded.a >= 126 && faded.a <= 128, `expected ~127 alpha, got ${faded.a}`);

    rl.SetTraceLogLevel(LOG_ERROR);
    rl.SetConfigFlags(FLAG_WINDOW_HIDDEN);
    rl.InitWindow(640, 480, "Box2D v3 + raylib self-test");
    try {
      assert.ok(rl.IsWindowReady(), "expected raylib hidden window to initialize");
      rl.SetTargetFPS(60);

      buildScene("pyramid");
      addDynamicBox(1.5, 13);
      addDynamicCircle(-1.5, 14);
      addDynamicCapsule(0, 15, 0.55, 0.34, 0.3);
      triggerExplode(0, 2);

      debugDraw.drawShapes = true;
      debugDraw.drawBounds = true;
      debugDraw.drawContacts = true;
      debugDraw.drawMass = true;

      rayState.active = true;
      rayState.ox = 0;
      rayState.oy = 20;
      rayState.tx = 0;
      rayState.ty = -2;

      let lastDrawCalls = 0;
      for (let i = 0; i < 5; i++) {
        lastDrawCalls = renderFrame().drawCalls;
      }

      assert.ok(lastDrawCalls > 0, `expected non-zero drawCalls, got ${lastDrawCalls}`);
      assert.ok(rayState.hits.length > 0, "expected raycast hits in raylib self-test");
      assert.ok(callbackKinds.has("sp"), "expected solid polygon debug draw callback");
      assert.ok(callbackKinds.has("sc"), "expected solid circle debug draw callback");
      assert.ok(callbackKinds.has("cap"), "expected solid capsule debug draw callback");
      assert.ok(callbackKinds.has("bb"), "expected AABB debug draw callback");

      console.log(
        `Self-test OK: Box2D v${b2.version.major}.${b2.version.minor}.${b2.version.revision} + raylib (${rl.path}), ${lastDrawCalls} drawCalls (${[...callbackKinds].join(",")}), ${rayState.hits.length} ray hits`,
      );
    } finally {
      rl.CloseWindow();
    }
  }

  function runInteractive() {
    rl.SetTraceLogLevel(LOG_WARNING);
    rl.SetConfigFlags(
      FLAG_WINDOW_RESIZABLE | FLAG_MSAA_4X_HINT | (options.hidden ? FLAG_WINDOW_HIDDEN : 0),
    );
    rl.InitWindow(WINDOW_W, WINDOW_H, "Box2D v3 + raylib via node-ctypes");
    try {
      rl.SetTargetFPS(60);
      buildScene("pyramid");
      let frame = 0;
      const maxFrames = options.frames ?? Infinity;
      while (!rl.WindowShouldClose() && frame < maxFrames) {
        if (rl.IsKeyPressed(KEY_ESCAPE)) break;
        handleInput();
        renderFrame();
        frame++;
      }
    } finally {
      rl.CloseWindow();
    }
  }

  function dispose() {
    if (worldId !== null) {
      b2.b2DestroyWorld(worldId);
      worldId = null;
    }
    for (const cb of callbacks) {
      cb.release();
    }
    callbacks.length = 0;
    b2.close();
    rl.close();
  }

  return { runSelfTest, runInteractive, dispose };
}

const isMain =
  import.meta.url === `file://${process.argv[1]}` ||
  process.argv[1]?.endsWith("demo_box2d_raylib.js");

if (isMain) {
  const args = process.argv.slice(2);
  const framesArg = args.find((a) => a.startsWith("--frames="));
  const frames = framesArg ? Number(framesArg.slice(9)) : undefined;
  const sim = createSimulation({
    hidden: args.includes("--hidden"),
    frames: Number.isFinite(frames) ? frames : undefined,
  });

  try {
    if (args.includes("--self-test")) {
      sim.runSelfTest();
    } else {
      sim.runInteractive();
    }
  } finally {
    sim.dispose();
  }
}
