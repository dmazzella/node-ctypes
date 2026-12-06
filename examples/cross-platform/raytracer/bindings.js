import assert from "node:assert/strict";
import { CType, Library, StructType, Version, util } from "node-ctypes";
import { openRaylibLibrary } from "../vendor/raylib/raylib-common.js";

function struct(fields) {
  const type = new StructType();
  for (const [name, field] of Object.entries(fields)) type.addField(name, field);
  return type;
}

export function openTracer() {
  const Vec3 = struct({ x: CType.FLOAT, y: CType.FLOAT, z: CType.FLOAT });
  const Ray = struct({ position: Vec3, direction: Vec3 });
  const Collision = struct({ hit: CType.BOOL, distance: CType.FLOAT, point: Vec3, normal: Vec3 });
  assert.deepEqual(
    [Vec3, Ray, Collision].map((type) => type.getSize()),
    [12, 24, 32],
    "Unexpected raylib aggregate sizes",
  );

  const override = process.env.RAYLIB_LIB;
  const { lib, path } = override
    ? { lib: new Library(override), path: override }
    : openRaylibLibrary(
        undefined,
        (file) => new Library(file),
        () => util.find_library("raylib"),
      );

  const bind = (name, result, ...args) => {
    const fn = lib.func(name, result, args);
    return fn.call.bind(fn);
  };
  const Image = struct({ data: CType.POINTER, width: CType.INT32, height: CType.INT32, mipmaps: CType.INT32, format: CType.INT32 });

  try {
    return {
      path,
      binding: `node-ctypes ${Version}`,
      close: () => lib.close(),
      intersect: bind("GetRayCollisionSphere", Collision, Ray, Vec3, CType.FLOAT),
      exportImage: (image, file) => bind("ExportImage", CType.BOOL, Image, CType.STRING)(image, file),
      graphics() {
        const Vec2 = struct({ x: CType.FLOAT, y: CType.FLOAT });
        const Rect = struct({ x: CType.FLOAT, y: CType.FLOAT, width: CType.FLOAT, height: CType.FLOAT });
        const Color = struct({ r: CType.UINT8, g: CType.UINT8, b: CType.UINT8, a: CType.UINT8 });
        const Texture = struct({ id: CType.UINT32, width: CType.INT32, height: CType.INT32, mipmaps: CType.INT32, format: CType.INT32 });
        return {
          SetConfigFlags: bind("SetConfigFlags", CType.VOID, CType.UINT32),
          InitWindow: bind("InitWindow", CType.VOID, CType.INT32, CType.INT32, CType.STRING),
          IsWindowReady: bind("IsWindowReady", CType.BOOL),
          WindowShouldClose: bind("WindowShouldClose", CType.BOOL),
          CloseWindow: bind("CloseWindow", CType.VOID),
          SetTargetFPS: bind("SetTargetFPS", CType.VOID, CType.INT32),
          GetMousePosition: bind("GetMousePosition", Vec2),
          IsMouseButtonDown: bind("IsMouseButtonDown", CType.BOOL, CType.INT32),
          IsKeyPressed: bind("IsKeyPressed", CType.BOOL, CType.INT32),
          LoadTextureFromImage: bind("LoadTextureFromImage", Texture, Image),
          UpdateTexture: bind("UpdateTexture", CType.VOID, Texture, CType.POINTER),
          UnloadTexture: bind("UnloadTexture", CType.VOID, Texture),
          BeginDrawing: bind("BeginDrawing", CType.VOID),
          EndDrawing: bind("EndDrawing", CType.VOID),
          ClearBackground: bind("ClearBackground", CType.VOID, Color),
          DrawTexturePro: bind("DrawTexturePro", CType.VOID, Texture, Rect, Rect, Vec2, CType.FLOAT, Color),
          DrawText: bind("DrawText", CType.VOID, CType.STRING, CType.INT32, CType.INT32, CType.INT32, Color),
          DrawFPS: bind("DrawFPS", CType.VOID, CType.INT32, CType.INT32),
          DrawRectangle: bind("DrawRectangle", CType.VOID, CType.INT32, CType.INT32, CType.INT32, CType.INT32, Color),
          DrawCircleV: bind("DrawCircleV", CType.VOID, Vec2, CType.FLOAT, Color),
        };
      },
    };
  } catch (error) {
    lib.close();
    throw error;
  }
}
