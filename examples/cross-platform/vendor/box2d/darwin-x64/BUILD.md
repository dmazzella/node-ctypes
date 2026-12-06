# Box2D 3.2.0 — macOS x86-64 (`darwin-x64`) portabile

Libreria dinamica compilata dai sorgenti ufficiali per **macOS 11.0 o successivo su Intel (`x86_64`)**. Dipende esclusivamente da `/usr/lib/libSystem.B.dylib`, senza alcun riferimento a `/opt/homebrew` o `/usr/local`.

## Contenuto

| File | SHA-256 | Descrizione |
|---|---|---|
| `libbox2d.dylib` | `02150e36f81809bf064942d8c4c919959bea282bc366fa26dd92a17ad73e5c75` | Box2D `3.2.0` single-precision (`@rpath/libbox2d.dylib`, `Mach-O 64-bit x86_64`, solo `libSystem.B.dylib`) |
| `LICENSE-Box2D` | `68a3e676d7e94093b102d5cba0d4e04af812040d6f230c3db67a6664574e43d2` | Licenza MIT di Box2D (`erincatto/box2d`) |

## Riproducibilità della build

```bash
git clone --depth 1 --branch v3.2.0 https://github.com/erincatto/box2d.git /tmp/box2d
cmake -S /tmp/box2d -B /tmp/build-box2d-x64 -G Ninja \
  -DCMAKE_BUILD_TYPE=Release \
  -DBUILD_SHARED_LIBS=ON \
  -DBOX2D_SAMPLES=OFF -DBOX2D_BENCHMARKS=OFF -DBOX2D_DOCS=OFF -DBOX2D_UNIT_TESTS=OFF \
  -DCMAKE_OSX_ARCHITECTURES=x86_64 \
  -DCMAKE_OSX_DEPLOYMENT_TARGET=11.0 \
  -DCMAKE_MACOSX_RPATH=ON \
  -DCMAKE_INSTALL_NAME_DIR=@rpath
cmake --build /tmp/build-box2d-x64 --config Release
cp -L /tmp/build-box2d-x64/src/libbox2d.dylib examples/cross-platform/vendor/box2d/darwin-x64/libbox2d.dylib
install_name_tool -id @rpath/libbox2d.dylib examples/cross-platform/vendor/box2d/darwin-x64/libbox2d.dylib
strip -x examples/cross-platform/vendor/box2d/darwin-x64/libbox2d.dylib
codesign --force --sign - examples/cross-platform/vendor/box2d/darwin-x64/libbox2d.dylib
```
