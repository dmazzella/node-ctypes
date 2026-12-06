# raylib 6.2 — macOS x86-64 (`darwin-x64`) portabile

Libreria dinamica compilata dai sorgenti ufficiali per **macOS 11.0 o successivo su Intel (`x86_64`)**. Dipende esclusivamente dalle librerie e dai framework di sistema macOS (`libSystem.B.dylib`, `Cocoa`, `OpenGL`, `IOKit`, `QuartzCore`, `CoreFoundation`, `AppKit`, `CoreGraphics`, `CoreServices`, `Foundation`, `libobjc.A.dylib`).

## Contenuto

| File | SHA-256 | Descrizione |
|---|---|---|
| `libraylib.dylib` | `63dc12d7ed332c5e99cb374512f192a2e508536805a00a18084ef14f6eb2bf54` | raylib `6.2.0` (`@rpath/libraylib.dylib`, `Mach-O 64-bit x86_64`, solo framework di sistema macOS) |
| `LICENSE-raylib` | `882a5a819cf562aa3583aae3af3f2211dda15c63de9fc8cc4b399a2f9e78d799` | Licenza zlib/libpng di raylib (`raysan5/raylib`) |

## Riproducibilità della build

```bash
git clone --depth 1 --branch 6.2 https://github.com/raysan5/raylib.git /tmp/raylib
cmake -S /tmp/raylib -B /tmp/build-raylib-x64 -G Ninja \
  -DCMAKE_BUILD_TYPE=Release \
  -DBUILD_SHARED_LIBS=ON \
  -DBUILD_EXAMPLES=OFF \
  -DCMAKE_OSX_ARCHITECTURES=x86_64 \
  -DCMAKE_OSX_DEPLOYMENT_TARGET=11.0 \
  -DCMAKE_MACOSX_RPATH=ON \
  -DCMAKE_INSTALL_NAME_DIR=@rpath
cmake --build /tmp/build-raylib-x64 --config Release
cp -L /tmp/build-raylib-x64/raylib/libraylib.dylib examples/cross-platform/vendor/raylib/darwin-x64/libraylib.dylib
install_name_tool -id @rpath/libraylib.dylib examples/cross-platform/vendor/raylib/darwin-x64/libraylib.dylib
strip -x examples/cross-platform/vendor/raylib/darwin-x64/libraylib.dylib
codesign --force --sign - examples/cross-platform/vendor/raylib/darwin-x64/libraylib.dylib
```
