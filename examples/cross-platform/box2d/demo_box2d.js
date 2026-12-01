/**
 * demo_box2d — Cross-platform Box2D v3 rigid-body physics, contact events,
 * raycast/AABB callbacks, and 60fps HFA transform throughput via node-ctypes.
 *
 * Requires Box2D 3.x shared library (macOS: `brew install box2d`,
 * or set BOX2D_LIB=/path/to/libbox2d).
 *
 * Usage:
 *   node examples/cross-platform/box2d/demo_box2d.js
 */

import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import {
  b2AABB,
  b2CastResultCallbackFcn,
  b2Circle,
  b2OverlapResultCallbackFcn,
  b2Pos_zero,
  b2Vec2,
  b2_dynamicBody,
  b2_staticBody,
  byref,
  loadBox2D,
} from "./box2d.js";

const b2 = loadBox2D();

try {
  console.log(`Loaded Box2D v${b2.version.major}.${b2.version.minor}.${b2.version.revision} (${b2.path})\n`);
  assert.equal(b2.version.major, 3);

  // =========================================================================
  // 1. Falling stack of 5 crates + bouncing circle + contact/hit events
  // =========================================================================
  const worldDef = b2.b2DefaultWorldDef();
  worldDef.gravity.x = 0;
  worldDef.gravity.y = -10;
  worldDef.hitEventThreshold = 0.5;
  const worldId = b2.b2CreateWorld(byref(worldDef));

  const crateIds = [];
  const crateShapeIds = [];
  let totalBeginTouches = 0;
  let totalHitEvents = 0;
  let maxImpactSpeed = 0;

  try {
    assert.ok(b2.b2World_IsValid(worldId));

    // Static ground box spanning [-50, 50] with top surface at y = 0 (center at y = -1, halfHeight = 1)
    const groundDef = b2.b2DefaultBodyDef();
    groundDef.type = b2_staticBody;
    groundDef.position.x = 0;
    groundDef.position.y = -1;
    const groundBody = b2.b2CreateBody(worldId, byref(groundDef));
    const groundShapeDef = b2.b2DefaultShapeDef();
    groundShapeDef.material.friction = 0.6;
    groundShapeDef.material.restitution = 0.2;
    const groundBox = b2.b2MakeBox(50, 1);
    const groundShapeId = b2.b2CreatePolygonShape(groundBody, byref(groundShapeDef), byref(groundBox));

    // Drop 5 unit-radius boxes (2m x 2m) centered vertically above one another
    const boxGeom = b2.b2MakeBox(1, 1);
    const crateShapeDef = b2.b2DefaultShapeDef();
    crateShapeDef.density = 1.0;
    crateShapeDef.material.friction = 0.5;
    crateShapeDef.material.restitution = 0.05;
    crateShapeDef.enableContactEvents = true;
    crateShapeDef.enableHitEvents = true;

    for (let i = 0; i < 5; i++) {
      const bd = b2.b2DefaultBodyDef();
      bd.type = b2_dynamicBody;
      bd.position.x = 0;
      bd.position.y = 2.0 + i * 2.5;
      const bodyId = b2.b2CreateBody(worldId, byref(bd));
      const shapeId = b2.b2CreatePolygonShape(bodyId, byref(crateShapeDef), byref(boxGeom));
      crateIds.push(bodyId);
      crateShapeIds.push(shapeId);
    }

    // Add a bouncy ball off to the side
    const ballDef = b2.b2DefaultBodyDef();
    ballDef.type = b2_dynamicBody;
    ballDef.position.x = 6.0;
    ballDef.position.y = 12.0;
    const ballId = b2.b2CreateBody(worldId, byref(ballDef));
    const ballShapeDef = b2.b2DefaultShapeDef();
    ballShapeDef.density = 1.0;
    ballShapeDef.material.restitution = 0.75;
    ballShapeDef.enableContactEvents = true;
    ballShapeDef.enableHitEvents = true;
    const ballGeom = new b2Circle(new b2Vec2(0, 0), 0.75);
    const ballShapeId = b2.b2CreateCircleShape(ballId, byref(ballShapeDef), byref(ballGeom));

    // Step 180 frames at 60 Hz (4 sub-steps per frame)
    const timeStep = 1 / 60;
    const subStepCount = 4;
    for (let frame = 0; frame < 180; frame++) {
      b2.b2World_Step(worldId, timeStep, subStepCount);
      const events = b2.b2World_GetContactEvents(worldId);
      totalBeginTouches += events.beginCount;
      totalHitEvents += events.hitCount;
      for (let h = 0; h < events.hitCount; h++) {
        const hit = events.hitEvents[h];
        if (hit.approachSpeed > maxImpactSpeed) maxImpactSpeed = hit.approachSpeed;
      }
    }

    const crateReport = crateIds.map((id, i) => {
      const xf = b2.b2Body_GetTransform(id); // b2Transform (HFA float4) by value
      const angleDeg = (Math.atan2(xf.q.s, xf.q.c) * 180) / Math.PI;
      return {
        crate: `#${i + 1}`,
        x: Number(xf.p.x.toFixed(3)),
        y: Number(xf.p.y.toFixed(3)),
        angleDeg: Number(angleDeg.toFixed(2)),
        mass: Number(b2.b2Body_GetMass(id).toFixed(2)),
      };
    });

    console.log("1) 5-crate stack after 3.0s simulation (180 frames @ 60Hz):");
    console.table(crateReport);
    console.log(
      `   Contact begin events: ${totalBeginTouches}, high-speed hit events: ${totalHitEvents}, max impact speed: ${maxImpactSpeed.toFixed(2)} m/s`,
    );

    assert.ok(totalBeginTouches >= 5, `expected at least 5 begin touches, got ${totalBeginTouches}`);
    assert.ok(totalHitEvents >= 1, `expected at least 1 hit event, got ${totalHitEvents}`);
    assert.ok(maxImpactSpeed > 1.0);

    // Crates are 2m tall settled on y = 0 -> expected centers near 1, 3, 5, 7, 9
    for (let i = 0; i < crateReport.length; i++) {
      const expectedY = 1 + i * 2;
      assert.ok(
        Math.abs(crateReport[i].y - expectedY) < 0.15,
        `crate #${i + 1} settled at y=${crateReport[i].y}, expected ~${expectedY}`,
      );
      assert.ok(
        Math.abs(crateReport[i].x) < 0.25,
        `crate #${i + 1} drifted to x=${crateReport[i].x}`,
      );
    }

    // =========================================================================
    // 2. Raycast with by-value struct callback (b2CastResultCallbackFcn)
    // =========================================================================
    const filter = b2.b2DefaultQueryFilter();
    const rayOrigin = new b2Vec2(0, 20);
    const rayTranslation = new b2Vec2(0, -25); // spans y = 20 down to y = -5

    const rayHits = [];
    const castCb = b2CastResultCallbackFcn((shapeId, point, normal, fraction, _context) => {
      const bodyId = b2.b2Shape_GetBody(shapeId);
      rayHits.push({
        shapeIdx: shapeId.index1,
        bodyIdx: bodyId.index1,
        y: Number(point.y.toFixed(3)),
        ny: Number(normal.y.toFixed(3)),
        fraction: Number(fraction.toFixed(4)),
      });
      return 1.0; // collect all intersected shapes along the ray
    });

    try {
      const stats = b2.b2World_CastRay(worldId, rayOrigin, rayTranslation, filter, castCb, null);
      rayHits.sort((a, b) => b.y - a.y);

      console.log(`\n2) Vertical raycast (0,20) -> (0,-5): ${rayHits.length} shapes hit (BVH nodes=${stats.nodeVisits}, leaves=${stats.leafVisits})`);
      console.table(rayHits);

      assert.equal(rayHits.length, 6); // 5 crates + ground
      for (const h of rayHits) {
        assert.ok(h.ny > 0.99, `expected upward normal (ny ~ 1), got ${h.ny}`);
      }
      assert.ok(Math.abs(rayHits[0].y - 10.0) < 0.15); // top of crate #5
      assert.ok(Math.abs(rayHits[5].y - 0.0) < 0.05); // ground surface
    } finally {
      castCb.release();
    }

    const closest = b2.b2World_CastRayClosest(worldId, rayOrigin, rayTranslation, filter);
    assert.ok(closest.hit);
    assert.equal(closest.shapeId.index1, crateShapeIds[4].index1);
    assert.ok(Math.abs(closest.point.y - 10.0) < 0.15);
    assert.ok(closest.normal.y > 0.99);
    console.log(
      `   b2World_CastRayClosest: top crate shape#${closest.shapeId.index1} at y=${closest.point.y.toFixed(3)}m`,
    );

    // =========================================================================
    // 3. Spatial AABB overlap query (b2World_OverlapAABB)
    // =========================================================================
    const queryBox = new b2AABB(new b2Vec2(-1.5, 1.5), new b2Vec2(1.5, 5.5));
    const overlapping = [];
    const overlapCb = b2OverlapResultCallbackFcn((shapeId, _context) => {
      overlapping.push(shapeId.index1);
      return true;
    });

    try {
      b2.b2World_OverlapAABB(worldId, b2Pos_zero, queryBox, filter, overlapCb, null);
      overlapping.sort((a, b) => a - b);
      console.log(`\n3) b2World_OverlapAABB [-1.5..1.5, 1.5..5.5]: matched shapes ${overlapping.join(", ")}`);
      // Should overlap crates #1 (y in [0,2]), #2 ([2,4]), #3 ([4,6]) and NOT ground or bouncy ball
      assert.deepEqual(
        overlapping,
        [crateShapeIds[0].index1, crateShapeIds[1].index1, crateShapeIds[2].index1].sort((a, b) => a - b),
      );
      assert.ok(!overlapping.includes(groundShapeId.index1));
      assert.ok(!overlapping.includes(ballShapeId.index1));
    } finally {
      overlapCb.release();
    }
  } finally {
    b2.b2DestroyWorld(worldId);
  }

  // =========================================================================
  // 4. 60Hz throughput benchmark: 200 dynamic bodies x 120 frames (24k HFA reads)
  // =========================================================================
  const perfWorldDef = b2.b2DefaultWorldDef();
  perfWorldDef.gravity.x = 0;
  perfWorldDef.gravity.y = -10;
  const perfWorldId = b2.b2CreateWorld(byref(perfWorldDef));

  try {
    const gDef = b2.b2DefaultBodyDef();
    gDef.type = b2_staticBody;
    gDef.position.y = -1;
    const gBody = b2.b2CreateBody(perfWorldId, byref(gDef));
    const gShapeDef = b2.b2DefaultShapeDef();
    const gBox = b2.b2MakeBox(100, 1);
    b2.b2CreatePolygonShape(gBody, byref(gShapeDef), byref(gBox));

    const bodyIds = [];
    const dynBox = b2.b2MakeBox(0.45, 0.45);
    const dynShapeDef = b2.b2DefaultShapeDef();
    dynShapeDef.density = 1.0;

    for (let i = 0; i < 200; i++) {
      const col = i % 20;
      const row = Math.floor(i / 20);
      const bd = b2.b2DefaultBodyDef();
      bd.type = b2_dynamicBody;
      bd.position.x = (col - 9.5) * 1.1;
      bd.position.y = 1.0 + row * 1.2;
      const bid = b2.b2CreateBody(perfWorldId, byref(bd));
      b2.b2CreatePolygonShape(bid, byref(dynShapeDef), byref(dynBox));
      bodyIds.push(bid);
    }

    const FRAMES = 120;
    const t0 = performance.now();
    let checksum = 0;
    for (let f = 0; f < FRAMES; f++) {
      b2.b2World_Step(perfWorldId, 1 / 60, 4);
      for (let i = 0; i < bodyIds.length; i++) {
        const xf = b2.b2Body_GetTransform(bodyIds[i]);
        checksum += xf.p.y;
      }
    }
    const elapsedMs = performance.now() - t0;
    const perFrameMs = elapsedMs / FRAMES;

    assert.ok(Number.isFinite(checksum) && checksum > 0);
    console.log(
      `\n4) 60Hz throughput (200 dynamic boxes x ${FRAMES} frames, ${(bodyIds.length * FRAMES).toLocaleString()} HFA transform reads):`,
    );
    console.log(`   Total: ${elapsedMs.toFixed(2)} ms | Avg frame: ${perFrameMs.toFixed(3)} ms (budget: 16.667 ms)`);
  } finally {
    b2.b2DestroyWorld(perfWorldId);
  }

  console.log("\nAll Box2D assertions passed.");
} finally {
  b2.close();
}
