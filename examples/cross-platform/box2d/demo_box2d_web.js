/**
 * demo_box2d_web — Interactive zero-dependency HTML5 Canvas visualizer for Box2D v3.
 *
 * Uses node-ctypes + Box2D's native b2DebugDraw C callback struct (b2World_Draw)
 * to stream real-time polygons, circles, capsules, AABBs, contact points,
 * raycasts, and explosion shockwaves over Server-Sent Events (SSE) at 60Hz.
 *
 * Usage:
 *   node examples/cross-platform/box2d/demo_box2d_web.js [--port=3456] [--self-test]
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import http from "node:http";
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

const DEFAULT_PORT = 3456;
const TICK_MS = 16;
const MAX_BODY_BYTES = 64 * 1024;

function round3(n) {
  return Math.round(n * 1000) / 1000;
}

function xformPoint(tf, lx, ly) {
  return [
    round3(tf.p.x + tf.q.c * lx - tf.q.s * ly),
    round3(tf.p.y + tf.q.s * lx + tf.q.c * ly),
  ];
}

function createBox2DWebEngine() {
  const b2 = loadBox2D();
  const debugDraw = b2.b2DefaultDebugDraw();
  debugDraw.drawingBounds = new b2AABB(new b2Vec2(-80, -30), new b2Vec2(80, 80));
  debugDraw.forceScale = 1.0;
  debugDraw.jointScale = 1.0;
  debugDraw.drawShapes = true;
  debugDraw.drawBounds = false;
  debugDraw.drawContacts = false;
  debugDraw.drawContactNormals = false;
  debugDraw.drawMass = false;
  debugDraw.drawIslands = false;
  debugDraw.drawGraphColors = false;

  let cmds = [];
  const callbacks = [];
  const registerCb = (proto, fn) => {
    const cb = proto(fn);
    callbacks.push(cb);
    return cb;
  };

  debugDraw.DrawPolygonFcn = registerCb(b2DrawPolygonFcn, (tf, verts, count, color) => {
    const coords = new Array(count * 2);
    for (let i = 0; i < count; i++) {
      const v = verts[i];
      const [wx, wy] = xformPoint(tf, v.x, v.y);
      coords[i * 2] = wx;
      coords[i * 2 + 1] = wy;
    }
    cmds.push(["p", coords, color >>> 0]);
  });

  debugDraw.DrawSolidPolygonFcn = registerCb(b2DrawSolidPolygonFcn, (tf, verts, count, radius, color) => {
    const coords = new Array(count * 2);
    for (let i = 0; i < count; i++) {
      const v = verts[i];
      const [wx, wy] = xformPoint(tf, v.x, v.y);
      coords[i * 2] = wx;
      coords[i * 2 + 1] = wy;
    }
    cmds.push(["sp", coords, round3(radius), color >>> 0]);
  });

  debugDraw.DrawCircleFcn = registerCb(b2DrawCircleFcn, (center, radius, color) => {
    cmds.push(["c", round3(center.x), round3(center.y), round3(radius), color >>> 0]);
  });

  debugDraw.DrawSolidCircleFcn = registerCb(b2DrawSolidCircleFcn, (tf, center, radius, color) => {
    const [wx, wy] = xformPoint(tf, center.x, center.y);
    cmds.push(["sc", wx, wy, round3(radius), round3(tf.q.c), round3(tf.q.s), color >>> 0]);
  });

  debugDraw.DrawSolidCapsuleFcn = registerCb(b2DrawSolidCapsuleFcn, (p1, p2, radius, color) => {
    cmds.push([
      "cap",
      round3(p1.x),
      round3(p1.y),
      round3(p2.x),
      round3(p2.y),
      round3(radius),
      color >>> 0,
    ]);
  });

  debugDraw.DrawLineFcn = registerCb(b2DrawLineFcn, (p1, p2, color) => {
    cmds.push(["ln", round3(p1.x), round3(p1.y), round3(p2.x), round3(p2.y), color >>> 0]);
  });

  debugDraw.DrawTransformFcn = registerCb(b2DrawTransformFcn, (tf) => {
    cmds.push(["tf", round3(tf.p.x), round3(tf.p.y), round3(tf.q.c), round3(tf.q.s)]);
  });

  debugDraw.DrawPointFcn = registerCb(b2DrawPointFcn, (p, size, color) => {
    cmds.push(["pt", round3(p.x), round3(p.y), round3(size), color >>> 0]);
  });

  debugDraw.DrawStringFcn = registerCb(b2DrawStringFcn, (p, text, color) => {
    if (typeof text === "string" && text.length > 0) {
      cmds.push(["str", round3(p.x), round3(p.y), text, color >>> 0]);
    }
  });

  debugDraw.DrawBoundsFcn = registerCb(b2DrawBoundsFcn, (aabb, color) => {
    cmds.push([
      "bb",
      round3(aabb.lowerBound.x),
      round3(aabb.lowerBound.y),
      round3(aabb.upperBound.x),
      round3(aabb.upperBound.y),
      color >>> 0,
    ]);
  });

  let pendingRayHits = [];
  const rayCb = registerCb(b2CastResultCallbackFcn, (_shapeId, point, normal, fraction) => {
    pendingRayHits.push({
      x: round3(point.x),
      y: round3(point.y),
      nx: round3(normal.x),
      ny: round3(normal.y),
      frac: round3(fraction),
    });
    return 1.0;
  });

  const queryFilter = b2.b2DefaultQueryFilter();
  let worldId = null;
  let dynamicBodies = [];
  let sparks = [];
  let shocks = [];
  let currentPreset = "pyramid";
  let gravityY = -10;
  let paused = false;
  let stepOnce = false;
  let lastStepMs = 0;
  let lastDrawMs = 0;
  let latestJson = "{}";

  const rayState = {
    active: false,
    ox: 0,
    oy: 18,
    tx: 0,
    ty: -1,
    hits: [],
  };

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
    wd.gravity.y = gravityY;
    wd.hitEventThreshold = 1.2;
    worldId = b2.b2CreateWorld(byref(wd));

    // Arena floor and walls keep all bodies comfortably in camera range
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
    shocks.push({ x: round3(x), y: round3(y), radius: exp.radius, ttl: 1.0 });
    if (shocks.length > 8) shocks.shift();
  }

  function applyAction(action) {
    if (!action || typeof action !== "object") return { ok: false, error: "Invalid action payload" };

    switch (action.type) {
      case "spawn_box":
        addDynamicBox(Number(action.x) || 0, Number(action.y) || 12);
        break;
      case "spawn_circle":
        addDynamicCircle(Number(action.x) || 0, Number(action.y) || 12);
        break;
      case "spawn_capsule":
        addDynamicCapsule(Number(action.x) || 0, Number(action.y) || 12, 0.6, 0.35, 0.25);
        break;
      case "explode":
        triggerExplode(Number(action.x) || 0, Number(action.y) || 2);
        break;
      case "raycast":
        rayState.active = Boolean(action.active);
        if (Number.isFinite(action.ox)) rayState.ox = Number(action.ox);
        if (Number.isFinite(action.oy)) rayState.oy = Number(action.oy);
        if (Number.isFinite(action.tx)) rayState.tx = Number(action.tx);
        if (Number.isFinite(action.ty)) rayState.ty = Number(action.ty);
        break;
      case "preset":
        buildScene(String(action.name || "pyramid"));
        break;
      case "reset":
        buildScene(currentPreset);
        break;
      case "pause":
        paused = action.paused !== undefined ? Boolean(action.paused) : !paused;
        break;
      case "step":
        paused = true;
        stepOnce = true;
        break;
      case "gravity":
        gravityY = Number.isFinite(Number(action.y)) ? Number(action.y) : -10;
        b2.b2World_SetGravity(worldId, new b2Vec2(0, gravityY));
        for (const bodyId of dynamicBodies) {
          if (b2.b2Body_IsValid(bodyId)) {
            b2.b2Body_SetAwake(bodyId, true);
          }
        }
        break;
      case "debug": {
        const allowed = new Set([
          "drawShapes",
          "drawBounds",
          "drawContacts",
          "drawContactNormals",
          "drawMass",
          "drawIslands",
          "drawGraphColors",
        ]);
        if (allowed.has(action.key)) {
          debugDraw[action.key] = Boolean(action.value);
        }
        break;
      }
      default:
        return { ok: false, error: `Unknown action type: ${action.type}` };
    }

    return { ok: true };
  }

  function stepAndRender(advancePhysics = true) {
    if (advancePhysics && (!paused || stepOnce)) {
      stepOnce = false;
      const t0 = performance.now();
      b2.b2World_Step(worldId, 1 / 60, 4);
      lastStepMs = performance.now() - t0;

      const contacts = b2.b2World_GetContactEvents(worldId);
      for (let i = 0; i < contacts.hitCount; i++) {
        const hit = contacts.hitEvents[i];
        sparks.push({
          x: round3(hit.point.x),
          y: round3(hit.point.y),
          speed: round3(hit.approachSpeed),
          ttl: 1.0,
        });
      }
      if (sparks.length > 48) sparks = sparks.slice(-48);
    }

    if (advancePhysics) {
      sparks = sparks
        .map((s) => ({ ...s, ttl: round3(s.ttl - 0.08) }))
        .filter((s) => s.ttl > 0);
      shocks = shocks
        .map((s) => ({ ...s, ttl: round3(s.ttl - 0.06) }))
        .filter((s) => s.ttl > 0);
    }

    cmds = [];
    const d0 = performance.now();
    b2.b2World_Draw(worldId, byref(debugDraw));
    lastDrawMs = performance.now() - d0;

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
        pendingRayHits.sort((a, b) => a.frac - b.frac);
      }
      rayState.hits = pendingRayHits;
    } else {
      rayState.hits = [];
    }

    const frame = {
      cmds,
      sparks,
      shocks,
      ray: rayState.active ? rayState : null,
      stats: {
        version: `${b2.version.major}.${b2.version.minor}.${b2.version.revision}`,
        bodies: dynamicBodies.length,
        awake: b2.b2World_GetAwakeBodyCount(worldId),
        stepMs: round3(lastStepMs),
        drawMs: round3(lastDrawMs),
        cmdCount: cmds.length,
        paused,
        preset: currentPreset,
        gravity: gravityY,
      },
    };
    latestJson = JSON.stringify(frame);
    return latestJson;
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

  buildScene("pyramid");
  stepAndRender(false);

  return {
    b2,
    applyAction,
    stepAndRender,
    getLatestJson: () => latestJson,
    dispose,
  };
}

const STATIC_ASSETS = new Map([
  ["/", { file: new URL("./web/index.html", import.meta.url), contentType: "text/html; charset=utf-8" }],
  ["/index.html", { file: new URL("./web/index.html", import.meta.url), contentType: "text/html; charset=utf-8" }],
  ["/style.css", { file: new URL("./web/style.css", import.meta.url), contentType: "text/css; charset=utf-8" }],
  ["/app.js", { file: new URL("./web/app.js", import.meta.url), contentType: "text/javascript; charset=utf-8" }],
]);

export function startServer(port = DEFAULT_PORT) {
  const engine = createBox2DWebEngine();
  const sseClients = new Set();

  const broadcastLatest = () => {
    const line = `data: ${engine.getLatestJson()}\n\n`;
    for (const res of sseClients) {
      if (res.destroyed || !res.writable) {
        sseClients.delete(res);
        continue;
      }
      res.write(line);
    }
  };

  const timer = setInterval(() => {
    engine.stepAndRender(true);
    if (sseClients.size > 0) broadcastLatest();
  }, TICK_MS);

  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url || "/", "http://127.0.0.1").pathname;
    const asset = req.method === "GET" ? STATIC_ASSETS.get(pathname) : undefined;
    if (asset) {
      res.writeHead(200, { "Content-Type": asset.contentType });
      res.end(readFileSync(asset.file));
      return;
    }

    if (req.method === "GET" && pathname === "/events") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      res.write(`data: ${engine.getLatestJson()}\n\n`);
      sseClients.add(res);
      req.on("close", () => sseClients.delete(res));
      res.on("error", () => sseClients.delete(res));
      return;
    }

    if (req.method === "POST" && req.url === "/action") {
      const chunks = [];
      let total = 0;
      let tooLarge = false;
      req.on("data", (chunk) => {
        total += chunk.length;
        if (total > MAX_BODY_BYTES) {
          tooLarge = true;
          res.writeHead(413, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: false, error: "Payload too large" }));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on("end", () => {
        if (tooLarge) return;
        try {
          const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          const result = engine.applyAction(parsed);
          engine.stepAndRender(false);
          if (sseClients.size > 0) broadcastLatest();
          res.writeHead(result.ok ? 200 : 400, { "Content-Type": "application/json" });
          res.end(JSON.stringify(result));
        } catch (err) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: false, error: err.message }));
        }
      });
      return;
    }

    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not found");
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      const address = server.address();
      const boundPort = typeof address === "object" && address ? address.port : port;
      const close = () =>
        new Promise((done) => {
          clearInterval(timer);
          for (const res of sseClients) {
            res.end();
          }
          sseClients.clear();
          server.closeAllConnections();
          server.close(() => {
            engine.dispose();
            done();
          });
        });
      resolve({ server, engine, port: boundPort, close });
    });
  });
}

async function runSelfTest() {
  const instance = await startServer(0);
  const baseUrl = `http://127.0.0.1:${instance.port}`;
  const sseAbort = new AbortController();

  try {
    const htmlRes = await fetch(`${baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    assert.match(htmlRes.headers.get("content-type") || "", /text\/html/);
    const html = await htmlRes.text();
    assert.ok(html.includes("<canvas"), "expected <canvas> in HTML response");
    assert.ok(html.includes('src="/app.js"'), "expected external app.js reference");

    const cssRes = await fetch(`${baseUrl}/style.css`);
    assert.equal(cssRes.status, 200);
    assert.match(cssRes.headers.get("content-type") || "", /text\/css/);
    assert.ok((await cssRes.text()).includes(".hud-top"));

    const jsRes = await fetch(`${baseUrl}/app.js`);
    assert.equal(jsRes.status, 200);
    assert.match(jsRes.headers.get("content-type") || "", /text\/javascript/);
    assert.ok((await jsRes.text()).includes("EventSource"));

    const post = async (payload) => {
      const r = await fetch(`${baseUrl}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      assert.equal(r.status, 200, `action ${payload.type} failed`);
      const j = await r.json();
      assert.equal(j.ok, true);
    };

    await post({ type: "spawn_box", x: 1.5, y: 14 });
    await post({ type: "spawn_circle", x: -1.5, y: 15 });
    await post({ type: "spawn_capsule", x: 0, y: 16 });
    await post({ type: "debug", key: "drawBounds", value: true });
    await post({ type: "debug", key: "drawContacts", value: true });
    await post({ type: "debug", key: "drawMass", value: true });
    await post({ type: "raycast", active: true, ox: 0, oy: 20, tx: 0, ty: -2 });
    await post({ type: "explode", x: 0, y: 2 });
    await post({ type: "pause", paused: true });
    await post({ type: "step" });

    const sseRes = await fetch(`${baseUrl}/events`, { signal: sseAbort.signal });
    assert.equal(sseRes.status, 200);
    const reader = sseRes.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let parsedFrame = null;

    while (!parsedFrame) {
      const { value, done } = await reader.read();
      assert.equal(done, false, "SSE stream ended unexpectedly");
      buffer += decoder.decode(value, { stream: true });
      const idx = buffer.indexOf("\n\n");
      if (idx !== -1) {
        const chunk = buffer.slice(0, idx);
        const line = chunk.split("\n").find((l) => l.startsWith("data: "));
        assert.ok(line, "expected SSE data line");
        parsedFrame = JSON.parse(line.slice(6));
      }
    }

    assert.ok(parsedFrame.cmds.length > 0, "expected non-empty b2World_Draw commands");
    const tags = new Set(parsedFrame.cmds.map((c) => c[0]));
    assert.ok(tags.has("sp"), `expected solid polygon 'sp' command, saw ${[...tags]}`);
    assert.ok(tags.has("sc"), `expected solid circle 'sc' command, saw ${[...tags]}`);
    assert.ok(tags.has("cap"), `expected solid capsule 'cap' command, saw ${[...tags]}`);
    assert.ok(tags.has("bb"), `expected AABB 'bb' command, saw ${[...tags]}`);
    assert.ok(parsedFrame.ray && parsedFrame.ray.hits.length > 0, "expected raycast hits");

    await post({ type: "gravity", y: -1.62 });
    await post({ type: "preset", name: "domino" });
    await post({ type: "preset", name: "tower" });
    await post({ type: "preset", name: "pyramid" });

    console.log(
      `Self-test OK: Box2D v${parsedFrame.stats.version}, ${parsedFrame.cmds.length} draw cmds (${[...tags].join(",")}), ${parsedFrame.ray.hits.length} ray hits`,
    );
  } finally {
    sseAbort.abort();
    await instance.close();
  }
}

const isMain = import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("demo_box2d_web.js");
if (isMain) {
  const args = process.argv.slice(2);
  if (args.includes("--self-test")) {
    await runSelfTest();
  } else {
    const portArg = args.find((a) => a.startsWith("--port="));
    const port = portArg ? Number(portArg.slice(7)) : Number(process.env.PORT || DEFAULT_PORT);
    const instance = await startServer(port);
    console.log(`Box2D v${instance.engine.b2.version.major}.${instance.engine.b2.version.minor}.${instance.engine.b2.version.revision} web visualizer listening at http://127.0.0.1:${instance.port}`);

    let shuttingDown = false;
    const shutdown = async () => {
      if (shuttingDown) return;
      shuttingDown = true;
      await instance.close();
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  }
}
