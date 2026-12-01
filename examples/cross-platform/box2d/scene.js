/**
 * scene.js - OS-agnostic Box2D v3 physics + b2DebugDraw controller.
 *
 * Bridges Box2D's native C callbacks (b2World_Draw + b2World_CastRay) to any
 * platform renderer (macOS AppKit/CoreGraphics, Windows Win32/GDI, Linux X11)
 * using either Y-up (NSView) or Y-down (Win32/X11) coordinates.
 */

import { performance } from "node:perf_hooks";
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

export const TOOLS = ["box", "ball", "capsule", "explode", "raycast"];
export const GRAVITIES = [-10, -1.62, 0];

export function createBox2DScene({ yUp = false } = {}) {
  const b2 = loadBox2D();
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
  let screenW = 1280;
  let screenH = 800;
  let lastStepMs = 0;
  let lastDrawMs = 0;
  let drawCalls = 0;
  let activeRenderer = null;

  const cam = { x: 0, y: 7.5, zoom: 34 };
  const rayState = { active: false, ox: 0, oy: 18, tx: 0, ty: -1, hits: [] };
  const queryFilter = b2.b2DefaultQueryFilter();

  const worldToView = (wx, wy) => [
    screenW * 0.5 + (wx - cam.x) * cam.zoom,
    yUp ? screenH * 0.5 + (wy - cam.y) * cam.zoom : screenH * 0.5 - (wy - cam.y) * cam.zoom,
  ];

  const viewToWorld = (vx, vy) => ({
    x: cam.x + (vx - screenW * 0.5) / cam.zoom,
    y: yUp ? cam.y + (vy - screenH * 0.5) / cam.zoom : cam.y - (vy - screenH * 0.5) / cam.zoom,
  });

  const xformToView = (tf, lx, ly) => {
    const wx = tf.p.x + tf.q.c * lx - tf.q.s * ly;
    const wy = tf.p.y + tf.q.s * lx + tf.q.c * ly;
    return worldToView(wx, wy);
  };

  const debugDraw = b2.b2DefaultDebugDraw();
  debugDraw.drawingBounds = new b2AABB(new b2Vec2(-80, -30), new b2Vec2(80, 80));
  debugDraw.forceScale = 1.0;
  debugDraw.jointScale = 1.0;
  debugDraw.drawShapes = true;

  debugDraw.DrawPolygonFcn = registerCb(b2DrawPolygonFcn, (tf, verts, count, color) => {
    if (!activeRenderer || count < 2) return;
    callbackKinds.add("p");
    const coords = new Array(count * 2);
    for (let i = 0; i < count; i++) {
      const v = verts[i];
      const [vx, vy] = xformToView(tf, v.x, v.y);
      coords[i * 2] = vx;
      coords[i * 2 + 1] = vy;
    }
    activeRenderer.drawPolygon(coords, 0, 0, color >>> 0, 0.94);
    drawCalls++;
  });

  debugDraw.DrawSolidPolygonFcn = registerCb(b2DrawSolidPolygonFcn, (tf, verts, count, _r, color) => {
    if (!activeRenderer || count < 3) return;
    callbackKinds.add("sp");
    const coords = new Array(count * 2);
    for (let i = 0; i < count; i++) {
      const v = verts[i];
      const [vx, vy] = xformToView(tf, v.x, v.y);
      coords[i * 2] = vx;
      coords[i * 2 + 1] = vy;
    }
    const hex = color >>> 0;
    activeRenderer.drawPolygon(coords, hex, 0.36, hex, 0.96);
    drawCalls++;
  });

  debugDraw.DrawCircleFcn = registerCb(b2DrawCircleFcn, (center, radius, color) => {
    if (!activeRenderer) return;
    callbackKinds.add("c");
    const [cx, cy] = worldToView(center.x, center.y);
    const sr = Math.max(1, radius * cam.zoom);
    activeRenderer.drawCircle(cx, cy, sr, 0, 0, color >>> 0, 0.94);
    drawCalls++;
  });

  debugDraw.DrawSolidCircleFcn = registerCb(b2DrawSolidCircleFcn, (tf, center, radius, color) => {
    if (!activeRenderer) return;
    callbackKinds.add("sc");
    const [cx, cy] = xformToView(tf, center.x, center.y);
    const [sx, sy] = xformToView(tf, center.x + radius, center.y);
    const sr = Math.max(1, radius * cam.zoom);
    const hex = color >>> 0;
    activeRenderer.drawCircle(cx, cy, sr, hex, 0.36, hex, 0.96, sx, sy);
    drawCalls++;
  });

  debugDraw.DrawSolidCapsuleFcn = registerCb(b2DrawSolidCapsuleFcn, (p1, p2, radius, color) => {
    if (!activeRenderer) return;
    callbackKinds.add("cap");
    const [x1, y1] = worldToView(p1.x, p1.y);
    const [x2, y2] = worldToView(p2.x, p2.y);
    const sr = Math.max(1, radius * cam.zoom);
    const hex = color >>> 0;
    activeRenderer.drawCapsule(x1, y1, x2, y2, sr, hex, 0.36, hex, 0.96);
    drawCalls++;
  });

  debugDraw.DrawLineFcn = registerCb(b2DrawLineFcn, (p1, p2, color) => {
    if (!activeRenderer) return;
    callbackKinds.add("ln");
    const [x1, y1] = worldToView(p1.x, p1.y);
    const [x2, y2] = worldToView(p2.x, p2.y);
    activeRenderer.drawLine(x1, y1, x2, y2, color >>> 0, 0.94, 1.5);
    drawCalls++;
  });

  debugDraw.DrawTransformFcn = registerCb(b2DrawTransformFcn, (tf) => {
    if (!activeRenderer) return;
    callbackKinds.add("tf");
    const [ox, oy] = worldToView(tf.p.x, tf.p.y);
    const [xx, xy] = xformToView(tf, 0.45, 0);
    const [yx, yy] = xformToView(tf, 0, 0.45);
    activeRenderer.drawLine(ox, oy, xx, xy, 0xf85149, 1.0, 1.8);
    activeRenderer.drawLine(ox, oy, yx, yy, 0x3fb950, 1.0, 1.8);
    drawCalls += 2;
  });

  debugDraw.DrawPointFcn = registerCb(b2DrawPointFcn, (p, size, color) => {
    if (!activeRenderer) return;
    callbackKinds.add("pt");
    const [vx, vy] = worldToView(p.x, p.y);
    const r = Math.max(2, Math.min(6, size * 0.5));
    const hex = color >>> 0;
    activeRenderer.drawCircle(vx, vy, r, hex, 0.96, hex, 0.96);
    drawCalls++;
  });

  debugDraw.DrawStringFcn = registerCb(b2DrawStringFcn, (p, text, color) => {
    if (!activeRenderer || typeof text !== "string" || text.length === 0) return;
    callbackKinds.add("str");
    const [vx, vy] = worldToView(p.x, p.y);
    activeRenderer.drawText(vx + 4, vy + (yUp ? 4 : -14), text, color >>> 0, 0.96, 11);
    drawCalls++;
  });

  debugDraw.DrawBoundsFcn = registerCb(b2DrawBoundsFcn, (aabb, color) => {
    if (!activeRenderer) return;
    callbackKinds.add("bb");
    const [x1, y1] = worldToView(aabb.lowerBound.x, aabb.lowerBound.y);
    const [x2, y2] = worldToView(aabb.upperBound.x, aabb.upperBound.y);
    const rx = Math.min(x1, x2);
    const ry = Math.min(y1, y2);
    const rw = Math.max(1, Math.abs(x2 - x1));
    const rh = Math.max(1, Math.abs(y2 - y1));
    activeRenderer.drawRectOutline(rx, ry, rw, rh, color >>> 0, 0.72);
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

  function setPreset(name = currentPreset) {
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

  function step() {
    if (!paused || stepOnce) {
      stepOnce = false;
      const t0 = performance.now();
      b2.b2World_Step(worldId, 1 / 60, 4);
      lastStepMs = performance.now() - t0;

      const contacts = b2.b2World_GetContactEvents(worldId);
      for (let i = 0; i < contacts.hitCount; i++) {
        const hit = contacts.hitEvents[i];
        sparks.push({ x: hit.point.x, y: hit.point.y, ttl: 1.0 });
      }
      if (sparks.length > 48) sparks = sparks.slice(-48);
    }

    sparks = sparks.map((s) => ({ ...s, ttl: s.ttl - 0.08 })).filter((s) => s.ttl > 0);
    shocks = shocks.map((s) => ({ ...s, ttl: s.ttl - 0.06 })).filter((s) => s.ttl > 0);
  }

  function drawGrid(renderer) {
    const c0 = viewToWorld(0, 0);
    const c1 = viewToWorld(screenW, screenH);
    const minX = Math.floor(Math.min(c0.x, c1.x));
    const maxX = Math.ceil(Math.max(c0.x, c1.x));
    const minY = Math.floor(Math.min(c0.y, c1.y));
    const maxY = Math.ceil(Math.max(c0.y, c1.y));

    for (let x = minX; x <= maxX; x++) {
      const [vx0, vy0] = worldToView(x, minY - 1);
      const [vx1, vy1] = worldToView(x, maxY + 1);
      if (x === 0) renderer.drawLine(vx0, vy0, vx1, vy1, 0xffffff, 0.18, 1);
      else if (x % 5 === 0) renderer.drawLine(vx0, vy0, vx1, vy1, 0xffffff, 0.08, 1);
      else renderer.drawLine(vx0, vy0, vx1, vy1, 0xffffff, 0.03, 1);
    }
    for (let y = minY; y <= maxY; y++) {
      const [vx0, vy0] = worldToView(minX - 1, y);
      const [vx1, vy1] = worldToView(maxX + 1, y);
      if (y === 0) renderer.drawLine(vx0, vy0, vx1, vy1, 0x58a6ff, 0.34, 1);
      else if (y % 5 === 0) renderer.drawLine(vx0, vy0, vx1, vy1, 0xffffff, 0.08, 1);
      else renderer.drawLine(vx0, vy0, vx1, vy1, 0xffffff, 0.03, 1);
    }
  }

  function render(renderer, width, height) {
    screenW = width > 0 ? width : screenW;
    screenH = height > 0 ? height : screenH;
    drawCalls = 0;
    activeRenderer = renderer;

    try {
      renderer.clear(screenW, screenH);
      drawGrid(renderer);

      const d0 = performance.now();
      b2.b2World_Draw(worldId, byref(debugDraw));
      lastDrawMs = performance.now() - d0;

      for (const sh of shocks) {
        const [cx, cy] = worldToView(sh.x, sh.y);
        const sr = sh.radius * (1 - sh.ttl * 0.65) * cam.zoom;
        renderer.drawCircle(cx, cy, sr, 0, 0, 0xffa657, sh.ttl * 0.85);
      }
      for (const sp of sparks) {
        const [cx, cy] = worldToView(sp.x, sp.y);
        renderer.drawCircle(cx, cy, 3 + sp.ttl * 3, 0xffd25a, sp.ttl, 0xffd25a, sp.ttl);
      }

      if (rayState.active) {
        pendingRayHits = [];
        const dx = rayState.tx - rayState.ox;
        const dy = rayState.ty - rayState.oy;
        if (dx * dx + dy * dy > 1e-6) {
          b2.b2World_CastRay(
            worldId,
            new b2Vec2(rayState.ox, rayState.oy),
            new b2Vec2(dx, dy),
            queryFilter,
            rayCb,
            null,
          );
          pendingRayHits.sort((a, b) => a.fraction - b.fraction);
        }
        rayState.hits = pendingRayHits;

        const [rox, roy] = worldToView(rayState.ox, rayState.oy);
        const [rtx, rty] = worldToView(rayState.tx, rayState.ty);
        renderer.drawLine(rox, roy, rtx, rty, 0x79c0ff, 0.8, 1.5);
        for (const h of rayState.hits) {
          const [hx, hy] = worldToView(h.x, h.y);
          const [nx, ny] = worldToView(h.x + h.nx * 0.8, h.y + h.ny * 0.8);
          renderer.drawCircle(hx, hy, 4, 0xff7b72, 1.0, 0xff7b72, 1.0);
          renderer.drawLine(hx, hy, nx, ny, 0x3fb950, 1.0, 1.5);
        }
      }

      const awake = b2.b2World_GetAwakeBodyCount(worldId);
      const topHud = `Box2D v${b2.version.major}.${b2.version.minor}.${b2.version.revision} + OS Native GUI (FFI)   |   Tool [1-5]: ${TOOLS[toolIndex]}   |   Scene [Q/W/E]: ${currentPreset}   |   Gravity [G]: ${GRAVITIES[gravIndex]} m/s^2${paused ? "   [PAUSED]" : ""}`;
      const botHud = `bodies=${dynamicBodies.length} (awake ${awake})  step=${lastStepMs.toFixed(2)}ms  drawFFI=${lastDrawMs.toFixed(2)}ms  drawCalls=${drawCalls}  |  F1:Shapes F2:AABBs F3:Contacts F4:Mass F5:Islands F6:Colors  R:Reset  Space:Pause`;
      renderer.drawHud(topHud, botHud, screenW, screenH);
    } finally {
      activeRenderer = null;
    }
  }

  function setTool(index) {
    toolIndex = Math.max(0, Math.min(TOOLS.length - 1, index));
    if (TOOLS[toolIndex] === "raycast") {
      rayState.active = true;
    } else {
      rayState.active = false;
      rayState.hits = [];
    }
  }

  function cycleGravity() {
    gravIndex = (gravIndex + 1) % GRAVITIES.length;
    b2.b2World_SetGravity(worldId, new b2Vec2(0, GRAVITIES[gravIndex]));
    for (const id of dynamicBodies) {
      if (b2.b2Body_IsValid(id)) b2.b2Body_SetAwake(id, true);
    }
  }

  function toggleDebug(flagName) {
    if (flagName === "drawContacts") {
      const next = !debugDraw.drawContacts;
      debugDraw.drawContacts = next;
      debugDraw.drawContactNormals = next;
    } else if (flagName in debugDraw) {
      debugDraw[flagName] = !debugDraw[flagName];
    }
  }

  function onLeftClick(vx, vy) {
    const w = viewToWorld(vx, vy);
    const tool = TOOLS[toolIndex];
    if (tool === "box") addDynamicBox(w.x, w.y);
    else if (tool === "ball") addDynamicCircle(w.x, w.y);
    else if (tool === "capsule") addDynamicCapsule(w.x, w.y, 0.6, 0.35, 0.25);
    else if (tool === "explode") triggerExplode(w.x, w.y);
    else if (tool === "raycast") {
      rayState.active = true;
      rayState.ox = w.x;
      rayState.oy = w.y;
    }
  }

  function onRightClick(vx, vy) {
    const w = viewToWorld(vx, vy);
    triggerExplode(w.x, w.y);
  }

  function onMouseMove(vx, vy) {
    if (TOOLS[toolIndex] === "raycast" && rayState.active) {
      const w = viewToWorld(vx, vy);
      rayState.tx = w.x;
      rayState.ty = w.y;
    }
  }

  function onPanDelta(dvx, dvy) {
    cam.x -= dvx / cam.zoom;
    cam.y += yUp ? -dvy / cam.zoom : dvy / cam.zoom;
  }

  function onZoom(vx, vy, delta) {
    if (!delta) return;
    const before = viewToWorld(vx, vy);
    const factor = delta > 0 ? 1.12 : 1 / 1.12;
    cam.zoom = Math.max(8, Math.min(120, cam.zoom * factor));
    const after = viewToWorld(vx, vy);
    cam.x += before.x - after.x;
    cam.y += before.y - after.y;
  }

  function configureSelfTest() {
    setPreset("pyramid");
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
  }

  function getMetrics() {
    return {
      version: `${b2.version.major}.${b2.version.minor}.${b2.version.revision}`,
      bodies: dynamicBodies.length,
      awake: worldId !== null ? b2.b2World_GetAwakeBodyCount(worldId) : 0,
      stepMs: lastStepMs,
      drawMs: lastDrawMs,
      drawCalls,
      callbackKinds: new Set(callbackKinds),
      rayHits: rayState.hits.length,
    };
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
  }

  setPreset("pyramid");

  return {
    step,
    render,
    setTool,
    setPreset,
    reset: () => setPreset(currentPreset),
    togglePause: () => { paused = !paused; },
    singleStep: () => {
      paused = true;
      stepOnce = true;
    },
    cycleGravity,
    toggleDebug,
    onLeftClick,
    onRightClick,
    onMouseMove,
    onPanDelta,
    onZoom,
    configureSelfTest,
    getMetrics,
    dispose,
  };
}
