/**
 * box2d.js - Cross-platform Box2D 3.2 C11 ABI binding for Node.js using node-ctypes.
 *
 * Maps Box2D's C11 types (b2Vec2, b2Rot, b2Transform, b2Polygon, b2WorldDef,
 * b2BodyDef, b2ShapeDef, events, and callbacks) directly using Structure, array,
 * POINTER, CFUNCTYPE, byref, and CDLL.func().
 *
 * Requires Box2D 3.x shared library built in single-precision mode (default).
 */

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  CDLL,
  CFUNCTYPE,
  POINTER,
  Structure,
  array,
  byref,
  c_bool,
  c_char_p,
  c_float,
  c_int,
  c_int16,
  c_int32,
  c_uint16,
  c_uint32,
  c_uint64,
  c_void,
  c_void_p,
  util,
} from "node-ctypes";

export { byref };

// ============================================================================
// Constants & enums (Box2D 3.2.0 headers)
// ============================================================================

export const B2_MAX_POLYGON_VERTICES = 8;
export const B2_DEFAULT_CATEGORY_BITS = 1n;
export const B2_DEFAULT_MASK_BITS = 0xffffffffffffffffn;

// enum b2BodyType
export const b2_staticBody = 0;
export const b2_kinematicBody = 1;
export const b2_dynamicBody = 2;
export const b2_bodyTypeCount = 3;

// enum b2ShapeType
export const b2_circleShape = 0;
export const b2_capsuleShape = 1;
export const b2_segmentShape = 2;
export const b2_polygonShape = 3;
export const b2_chainSegmentShape = 4;
export const b2_shapeTypeCount = 5;

// ============================================================================
// Math & Base Structs (base.h, math_types.h)
// ============================================================================

export class b2Version extends Structure {
  static _fields_ = [
    ["major", c_int],
    ["minor", c_int],
    ["revision", c_int],
  ];
}

export class b2Vec2 extends Structure {
  static _fields_ = [
    ["x", c_float],
    ["y", c_float],
  ];
}

// Single-precision alias (verified at library load via b2IsDoublePrecision()).
export const b2Pos = b2Vec2;

export class b2Rot extends Structure {
  static _fields_ = [
    ["c", c_float],
    ["s", c_float],
  ];
}

export class b2Transform extends Structure {
  static _fields_ = [
    ["p", b2Vec2],
    ["q", b2Rot],
  ];
}

export const b2WorldTransform = b2Transform;

export class b2Mat22 extends Structure {
  static _fields_ = [
    ["cx", b2Vec2],
    ["cy", b2Vec2],
  ];
}

export class b2AABB extends Structure {
  static _fields_ = [
    ["lowerBound", b2Vec2],
    ["upperBound", b2Vec2],
  ];
}

// ============================================================================
// Opaque Value-Type IDs (id.h)
// ============================================================================

export class b2WorldId extends Structure {
  static _fields_ = [
    ["index1", c_uint16],
    ["generation", c_uint16],
  ];
}

export class b2BodyId extends Structure {
  static _fields_ = [
    ["index1", c_int32],
    ["world0", c_uint16],
    ["generation", c_uint16],
  ];
}

export class b2ShapeId extends Structure {
  static _fields_ = [
    ["index1", c_int32],
    ["world0", c_uint16],
    ["generation", c_uint16],
  ];
}

export class b2ChainId extends Structure {
  static _fields_ = [
    ["index1", c_int32],
    ["world0", c_uint16],
    ["generation", c_uint16],
  ];
}

export class b2JointId extends Structure {
  static _fields_ = [
    ["index1", c_int32],
    ["world0", c_uint16],
    ["generation", c_uint16],
  ];
}

export class b2ContactId extends Structure {
  static _fields_ = [
    ["index1", c_int32],
    ["world0", c_uint16],
    ["padding", c_int16],
    ["generation", c_uint32],
  ];
}

// ============================================================================
// Geometry & Dynamic Tree (collision.h)
// ============================================================================

export class b2RayCastInput extends Structure {
  static _fields_ = [
    ["origin", b2Vec2],
    ["translation", b2Vec2],
    ["maxFraction", c_float],
  ];
}

export class b2MassData extends Structure {
  static _fields_ = [
    ["mass", c_float],
    ["center", b2Vec2],
    ["rotationalInertia", c_float],
  ];
}

export class b2Circle extends Structure {
  static _fields_ = [
    ["center", b2Vec2],
    ["radius", c_float],
  ];
}

export class b2Capsule extends Structure {
  static _fields_ = [
    ["center1", b2Vec2],
    ["center2", b2Vec2],
    ["radius", c_float],
  ];
}

export class b2Polygon extends Structure {
  static _fields_ = [
    ["vertices", array(b2Vec2, B2_MAX_POLYGON_VERTICES)],
    ["normals", array(b2Vec2, B2_MAX_POLYGON_VERTICES)],
    ["centroid", b2Vec2],
    ["radius", c_float],
    ["count", c_int],
  ];
}

export class b2Segment extends Structure {
  static _fields_ = [
    ["point1", b2Vec2],
    ["point2", b2Vec2],
  ];
}

export class b2Hull extends Structure {
  static _fields_ = [
    ["points", array(b2Vec2, B2_MAX_POLYGON_VERTICES)],
    ["count", c_int],
  ];
}

export class b2ManifoldPoint extends Structure {
  static _fields_ = [
    ["anchorA", b2Vec2],
    ["anchorB", b2Vec2],
    ["separation", c_float],
    ["normalImpulse", c_float],
    ["tangentImpulse", c_float],
    ["totalNormalImpulse", c_float],
    ["normalVelocity", c_float],
    ["baseSeparation", c_float],
    ["id", c_uint16],
    ["persisted", c_bool],
  ];
}

export class b2Manifold extends Structure {
  static _fields_ = [
    ["normal", b2Vec2],
    ["rollingImpulse", c_float],
    ["points", array(b2ManifoldPoint, 2)],
    ["pointCount", c_int],
  ];
}

export class b2TreeStats extends Structure {
  static _fields_ = [
    ["nodeVisits", c_int],
    ["leafVisits", c_int],
  ];
}

// ============================================================================
// World, Body, Shape & Filter Definitions (types.h)
// ============================================================================

export class b2RayResult extends Structure {
  static _fields_ = [
    ["shapeId", b2ShapeId],
    ["point", b2Pos],
    ["normal", b2Vec2],
    ["fraction", c_float],
    ["nodeVisits", c_int],
    ["leafVisits", c_int],
    ["hit", c_bool],
  ];
}

export class b2Capacity extends Structure {
  static _fields_ = [
    ["staticShapeCount", c_int],
    ["dynamicShapeCount", c_int],
    ["staticBodyCount", c_int],
    ["dynamicBodyCount", c_int],
    ["contactCount", c_int],
    ["arenaByteCount", c_int],
  ];
}

export class b2WorldDef extends Structure {
  static _fields_ = [
    ["gravity", b2Vec2],
    ["restitutionThreshold", c_float],
    ["restitutionIterations", c_int],
    ["enableRestitutionPropagation", c_bool],
    ["hitEventThreshold", c_float],
    ["contactHertz", c_float],
    ["contactDampingRatio", c_float],
    ["contactSpeed", c_float],
    ["maximumLinearSpeed", c_float],
    ["frictionCallback", c_void_p],
    ["restitutionCallback", c_void_p],
    ["enableSleep", c_bool],
    ["enableContinuous", c_bool],
    ["workerCount", c_int],
    ["enqueueTask", c_void_p],
    ["finishTask", c_void_p],
    ["userTaskContext", c_void_p],
    ["userData", c_void_p],
    ["capacity", b2Capacity],
    ["internalValue", c_int],
  ];
}

export class b2MotionLocks extends Structure {
  static _fields_ = [
    ["linearX", c_bool],
    ["linearY", c_bool],
    ["angularZ", c_bool],
  ];
}

export class b2BodyDef extends Structure {
  static _fields_ = [
    ["type", c_int],
    ["position", b2Pos],
    ["rotation", b2Rot],
    ["linearVelocity", b2Vec2],
    ["angularVelocity", c_float],
    ["linearDamping", c_float],
    ["angularDamping", c_float],
    ["gravityScale", c_float],
    ["sleepThreshold", c_float],
    ["safetyFactor", c_float],
    ["name", c_char_p],
    ["userData", c_void_p],
    ["motionLocks", b2MotionLocks],
    ["enableSleep", c_bool],
    ["isAwake", c_bool],
    ["isBullet", c_bool],
    ["isEnabled", c_bool],
    ["allowFastRotation", c_bool],
    ["enableContactRecycling", c_bool],
    ["internalValue", c_int],
  ];
}

export class b2Filter extends Structure {
  static _fields_ = [
    ["categoryBits", c_uint64],
    ["maskBits", c_uint64],
    ["groupIndex", c_int],
  ];
}

export class b2QueryFilter extends Structure {
  static _fields_ = [
    ["categoryBits", c_uint64],
    ["maskBits", c_uint64],
  ];
}

export class b2SurfaceMaterial extends Structure {
  static _fields_ = [
    ["friction", c_float],
    ["restitution", c_float],
    ["rollingResistance", c_float],
    ["tangentSpeed", c_float],
    ["userMaterialId", c_uint64],
    ["customColor", c_uint32],
  ];
}

export class b2ShapeDef extends Structure {
  static _fields_ = [
    ["userData", c_void_p],
    ["material", b2SurfaceMaterial],
    ["density", c_float],
    ["filter", b2Filter],
    ["enableCustomFiltering", c_bool],
    ["isSensor", c_bool],
    ["enableSensorEvents", c_bool],
    ["enableContactEvents", c_bool],
    ["enableHitEvents", c_bool],
    ["enablePreSolveEvents", c_bool],
    ["invokeContactCreation", c_bool],
    ["updateBodyMass", c_bool],
    ["internalValue", c_int],
  ];
}

export class b2ExplosionDef extends Structure {
  static _fields_ = [
    ["maskBits", c_uint64],
    ["position", b2Pos],
    ["radius", c_float],
    ["falloff", c_float],
    ["impulsePerLength", c_float],
  ];
}

// ============================================================================
// Events (types.h)
// ============================================================================

export class b2SensorBeginTouchEvent extends Structure {
  static _fields_ = [
    ["sensorShapeId", b2ShapeId],
    ["visitorShapeId", b2ShapeId],
  ];
}

export class b2SensorEndTouchEvent extends Structure {
  static _fields_ = [
    ["sensorShapeId", b2ShapeId],
    ["visitorShapeId", b2ShapeId],
  ];
}

export class b2SensorEvents extends Structure {
  static _fields_ = [
    ["beginEvents", POINTER(b2SensorBeginTouchEvent)],
    ["endEvents", POINTER(b2SensorEndTouchEvent)],
    ["beginCount", c_int],
    ["endCount", c_int],
  ];
}

export class b2ContactBeginTouchEvent extends Structure {
  static _fields_ = [
    ["shapeIdA", b2ShapeId],
    ["shapeIdB", b2ShapeId],
    ["contactId", b2ContactId],
  ];
}

export class b2ContactEndTouchEvent extends Structure {
  static _fields_ = [
    ["shapeIdA", b2ShapeId],
    ["shapeIdB", b2ShapeId],
    ["contactId", b2ContactId],
  ];
}

export class b2ContactHitEvent extends Structure {
  static _fields_ = [
    ["shapeIdA", b2ShapeId],
    ["shapeIdB", b2ShapeId],
    ["contactId", b2ContactId],
    ["point", b2Pos],
    ["normal", b2Vec2],
    ["approachSpeed", c_float],
  ];
}

export class b2ContactEvents extends Structure {
  static _fields_ = [
    ["beginEvents", POINTER(b2ContactBeginTouchEvent)],
    ["endEvents", POINTER(b2ContactEndTouchEvent)],
    ["hitEvents", POINTER(b2ContactHitEvent)],
    ["beginCount", c_int],
    ["endCount", c_int],
    ["hitCount", c_int],
  ];
}

export class b2BodyMoveEvent extends Structure {
  static _fields_ = [
    ["userData", c_void_p],
    ["transform", b2WorldTransform],
    ["bodyId", b2BodyId],
    ["fellAsleep", c_bool],
  ];
}

export class b2BodyEvents extends Structure {
  static _fields_ = [
    ["moveEvents", POINTER(b2BodyMoveEvent)],
    ["moveCount", c_int],
  ];
}

// ============================================================================
// Callback Prototypes (types.h)
// ============================================================================

export const b2CastResultCallbackFcn = CFUNCTYPE(c_float, b2ShapeId, b2Pos, b2Vec2, c_float, c_void_p);
export const b2OverlapResultCallbackFcn = CFUNCTYPE(c_bool, b2ShapeId, c_void_p);

export const b2DrawPolygonFcn = CFUNCTYPE(null, b2WorldTransform, POINTER(b2Vec2), c_int, c_uint32, c_void_p);
export const b2DrawSolidPolygonFcn = CFUNCTYPE(null, b2WorldTransform, POINTER(b2Vec2), c_int, c_float, c_uint32, c_void_p);
export const b2DrawCircleFcn = CFUNCTYPE(null, b2Pos, c_float, c_uint32, c_void_p);
export const b2DrawSolidCircleFcn = CFUNCTYPE(null, b2WorldTransform, b2Vec2, c_float, c_uint32, c_void_p);
export const b2DrawSolidCapsuleFcn = CFUNCTYPE(null, b2Pos, b2Pos, c_float, c_uint32, c_void_p);
export const b2DrawLineFcn = CFUNCTYPE(null, b2Pos, b2Pos, c_uint32, c_void_p);
export const b2DrawTransformFcn = CFUNCTYPE(null, b2WorldTransform, c_void_p);
export const b2DrawPointFcn = CFUNCTYPE(null, b2Pos, c_float, c_uint32, c_void_p);
export const b2DrawStringFcn = CFUNCTYPE(null, b2Pos, c_char_p, c_uint32, c_void_p);
export const b2DrawBoundsFcn = CFUNCTYPE(null, b2AABB, c_uint32, c_void_p);

export class b2DebugDraw extends Structure {
  static _fields_ = [
    ["DrawPolygonFcn", b2DrawPolygonFcn],
    ["DrawSolidPolygonFcn", b2DrawSolidPolygonFcn],
    ["DrawCircleFcn", b2DrawCircleFcn],
    ["DrawSolidCircleFcn", b2DrawSolidCircleFcn],
    ["DrawSolidCapsuleFcn", b2DrawSolidCapsuleFcn],
    ["DrawLineFcn", b2DrawLineFcn],
    ["DrawTransformFcn", b2DrawTransformFcn],
    ["DrawPointFcn", b2DrawPointFcn],
    ["DrawStringFcn", b2DrawStringFcn],
    ["DrawBoundsFcn", b2DrawBoundsFcn],
    ["drawingBounds", b2AABB],
    ["forceScale", c_float],
    ["jointScale", c_float],
    ["drawContacts", c_bool],
    ["drawAnchorA", c_bool],
    ["drawShapes", c_bool],
    ["drawChainNormals", c_bool],
    ["drawJoints", c_bool],
    ["drawJointExtras", c_bool],
    ["drawBounds", c_bool],
    ["drawMass", c_bool],
    ["drawBodyNames", c_bool],
    ["drawGraphColors", c_bool],
    ["drawContactFeatures", c_bool],
    ["drawContactNormals", c_bool],
    ["drawContactForces", c_bool],
    ["drawFrictionForces", c_bool],
    ["drawIslands", c_bool],
    ["context", c_void_p],
  ];
}

// ============================================================================
// Inline C Helpers Mirrors
// ============================================================================

export const b2Vec2_zero = new b2Vec2(0, 0);
export const b2Pos_zero = b2Vec2_zero;
export const b2Rot_identity = new b2Rot(1, 0);
export const b2Transform_identity = new b2Transform(b2Vec2_zero, b2Rot_identity);

export function b2MakeRot(angleRadians) {
  return new b2Rot(Math.cos(angleRadians), Math.sin(angleRadians));
}

export function B2_IS_NULL(id) {
  return id.index1 === 0;
}

export function B2_ID_EQUALS(a, b) {
  return a.index1 === b.index1 && a.world0 === b.world0 && a.generation === b.generation;
}

// ============================================================================
// Shared Library Loader & Function Bindings
// ============================================================================

function findBox2DLibrary(explicitPath) {
  const candidates = [];
  if (explicitPath) candidates.push(explicitPath);
  if (process.env.BOX2D_LIB) candidates.push(process.env.BOX2D_LIB);

  const bundledName = process.platform === "win32" ? "box2d.dll" : process.platform === "darwin" ? "libbox2d.dylib" : "libbox2d.so";
  const bundledPath = fileURLToPath(new URL(`../vendor/box2d/${process.platform}-${process.arch}/${bundledName}`, import.meta.url));
  if (existsSync(bundledPath)) candidates.push(bundledPath);

  const discovered = util.find_library("box2d");
  if (discovered) candidates.push(discovered);

  if (process.platform === "darwin") {
    candidates.push(
      "/opt/homebrew/lib/libbox2d.dylib",
      "/opt/homebrew/lib/libbox2d.3.dylib",
      "/usr/local/lib/libbox2d.dylib",
      "libbox2d.3.dylib",
      "libbox2d.dylib",
    );
  } else if (process.platform === "linux") {
    candidates.push("libbox2d.so.3", "libbox2d.so");
  } else if (process.platform === "win32") {
    candidates.push("box2d.dll", "libbox2d.dll");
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
    `Could not load Box2D v3 shared library (install Box2D 3.x or set BOX2D_LIB). Tried: ${errors.join("; ")}`,
  );
}

/**
 * Loads the Box2D 3.x shared library and returns the bound C11 API functions.
 *
 * @param {string} [libraryPath] - Optional explicit path to libbox2d
 */
export function loadBox2D(libraryPath) {
  const { lib, path } = findBox2DLibrary(libraryPath);

  const b2GetVersion = lib.func("b2GetVersion", b2Version, []);
  const b2IsDoublePrecision = lib.func("b2IsDoublePrecision", c_bool, []);

  const version = b2GetVersion();
  if (version.major !== 3) {
    throw new Error(`Expected Box2D v3.x shared library, found v${version.major}.${version.minor}.${version.revision} at ${path}`);
  }
  if (b2IsDoublePrecision()) {
    throw new Error(`Box2D library at ${path} was compiled with BOX2D_DOUBLE_PRECISION; this binding requires single precision`);
  }

  return {
    path,
    lib,
    version,
    close: () => lib.close(),

    // Version & Base
    b2GetVersion,
    b2IsDoublePrecision,

    // World
    b2DefaultWorldDef: lib.func("b2DefaultWorldDef", b2WorldDef, []),
    b2CreateWorld: lib.func("b2CreateWorld", b2WorldId, [POINTER(b2WorldDef)]),
    b2DestroyWorld: lib.func("b2DestroyWorld", c_void, [b2WorldId]),
    b2World_IsValid: lib.func("b2World_IsValid", c_bool, [b2WorldId]),
    b2World_Step: lib.func("b2World_Step", c_void, [b2WorldId, c_float, c_int]),
    b2World_GetAwakeBodyCount: lib.func("b2World_GetAwakeBodyCount", c_int, [b2WorldId]),
    b2World_GetBodyEvents: lib.func("b2World_GetBodyEvents", b2BodyEvents, [b2WorldId]),
    b2World_GetContactEvents: lib.func("b2World_GetContactEvents", b2ContactEvents, [b2WorldId]),
    b2World_GetSensorEvents: lib.func("b2World_GetSensorEvents", b2SensorEvents, [b2WorldId]),
    b2World_CastRay: lib.func("b2World_CastRay", b2TreeStats, [
      b2WorldId,
      b2Pos,
      b2Vec2,
      b2QueryFilter,
      b2CastResultCallbackFcn,
      c_void_p,
    ]),
    b2World_CastRayClosest: lib.func("b2World_CastRayClosest", b2RayResult, [
      b2WorldId,
      b2Pos,
      b2Vec2,
      b2QueryFilter,
    ]),
    b2World_OverlapAABB: lib.func("b2World_OverlapAABB", b2TreeStats, [
      b2WorldId,
      b2Pos,
      b2AABB,
      b2QueryFilter,
      b2OverlapResultCallbackFcn,
      c_void_p,
    ]),
    b2World_Explode: lib.func("b2World_Explode", c_void, [b2WorldId, POINTER(b2ExplosionDef)]),
    b2World_SetGravity: lib.func("b2World_SetGravity", c_void, [b2WorldId, b2Vec2]),
    b2DefaultDebugDraw: lib.func("b2DefaultDebugDraw", b2DebugDraw, []),
    b2World_Draw: lib.func("b2World_Draw", c_void, [b2WorldId, POINTER(b2DebugDraw)]),

    // Body
    b2DefaultBodyDef: lib.func("b2DefaultBodyDef", b2BodyDef, []),
    b2CreateBody: lib.func("b2CreateBody", b2BodyId, [b2WorldId, POINTER(b2BodyDef)]),
    b2DestroyBody: lib.func("b2DestroyBody", c_void, [b2BodyId]),
    b2Body_IsValid: lib.func("b2Body_IsValid", c_bool, [b2BodyId]),
    b2Body_GetPosition: lib.func("b2Body_GetPosition", b2Pos, [b2BodyId]),
    b2Body_GetRotation: lib.func("b2Body_GetRotation", b2Rot, [b2BodyId]),
    b2Body_GetTransform: lib.func("b2Body_GetTransform", b2WorldTransform, [b2BodyId]),
    b2Body_SetTransform: lib.func("b2Body_SetTransform", c_void, [b2BodyId, b2Pos, b2Rot]),
    b2Body_GetLinearVelocity: lib.func("b2Body_GetLinearVelocity", b2Vec2, [b2BodyId]),
    b2Body_SetLinearVelocity: lib.func("b2Body_SetLinearVelocity", c_void, [b2BodyId, b2Vec2]),
    b2Body_ApplyLinearImpulse: lib.func("b2Body_ApplyLinearImpulse", c_void, [
      b2BodyId,
      b2Vec2,
      b2Pos,
      c_bool,
    ]),
    b2Body_ApplyLinearImpulseToCenter: lib.func("b2Body_ApplyLinearImpulseToCenter", c_void, [
      b2BodyId,
      b2Vec2,
      c_bool,
    ]),
    b2Body_IsAwake: lib.func("b2Body_IsAwake", c_bool, [b2BodyId]),
    b2Body_SetAwake: lib.func("b2Body_SetAwake", c_void, [b2BodyId, c_bool]),
    b2Body_GetMass: lib.func("b2Body_GetMass", c_float, [b2BodyId]),

    // Shapes & Geometry
    b2DefaultFilter: lib.func("b2DefaultFilter", b2Filter, []),
    b2DefaultQueryFilter: lib.func("b2DefaultQueryFilter", b2QueryFilter, []),
    b2DefaultSurfaceMaterial: lib.func("b2DefaultSurfaceMaterial", b2SurfaceMaterial, []),
    b2DefaultShapeDef: lib.func("b2DefaultShapeDef", b2ShapeDef, []),
    b2DefaultExplosionDef: lib.func("b2DefaultExplosionDef", b2ExplosionDef, []),
    b2MakeBox: lib.func("b2MakeBox", b2Polygon, [c_float, c_float]),
    b2MakeOffsetBox: lib.func("b2MakeOffsetBox", b2Polygon, [c_float, c_float, b2Vec2, b2Rot]),
    b2MakePolygon: lib.func("b2MakePolygon", b2Polygon, [POINTER(b2Hull), c_float]),
    b2ComputeHull: lib.func("b2ComputeHull", b2Hull, [POINTER(b2Vec2), c_int]),
    b2CreatePolygonShape: lib.func("b2CreatePolygonShape", b2ShapeId, [
      b2BodyId,
      POINTER(b2ShapeDef),
      POINTER(b2Polygon),
    ]),
    b2CreateCircleShape: lib.func("b2CreateCircleShape", b2ShapeId, [
      b2BodyId,
      POINTER(b2ShapeDef),
      POINTER(b2Circle),
    ]),
    b2CreateSegmentShape: lib.func("b2CreateSegmentShape", b2ShapeId, [
      b2BodyId,
      POINTER(b2ShapeDef),
      POINTER(b2Segment),
    ]),
    b2CreateCapsuleShape: lib.func("b2CreateCapsuleShape", b2ShapeId, [
      b2BodyId,
      POINTER(b2ShapeDef),
      POINTER(b2Capsule),
    ]),
    b2Shape_GetBody: lib.func("b2Shape_GetBody", b2BodyId, [b2ShapeId]),

    // Re-export helpers & byref convenience
    byref,
  };
}
