# Box2D 3.2.0 & raylib 6.2 — macOS arm64 portabili

Librerie dinamiche compilate dai sorgenti ufficiali per **macOS 11.0 o successivo su Apple Silicon (`arm64`)**. Dipendono esclusivamente dalle librerie e dai framework di sistema macOS (`libSystem.B.dylib`, `Cocoa`, `OpenGL`, `IOKit`, `QuartzCore`, `CoreFoundation`, `AppKit`, `CoreGraphics`, `CoreServices`, `Foundation`, `libobjc.A.dylib`), senza alcun riferimento a `/opt/homebrew` o `/usr/local`: funzionano subito su qualsiasi Mac Apple Silicon anche senza Homebrew o Xcode.

## Contenuto

| File | Dimensione | SHA-256 | Descrizione |
|---|---:|---|---|
| `libbox2d.dylib` | 452 KB | `d4ad51b67206847d967aa59f626741531de5d6a5e0e7fdabb2fadefe96e5ec65` | Box2D `3.2.0` single-precision (`@rpath/libbox2d.dylib`, solo `libSystem.B.dylib`) |
| `libraylib.dylib` | 1.6 MB | `6fb14cda7e8d4e721aae91b683e325d006b784767a4d7d078b3c5116f0320510` | raylib `6.2.0` (`@rpath/libraylib.dylib`, solo framework di sistema macOS) |
| `LICENSE-Box2D` | 1.0 KB | `68a3e676d7e94093b102d5cba0d4e04af812040d6f230c3db67a6664574e43d2` | Licenza MIT di Box2D (`erincatto/box2d`) |
| `LICENSE-raylib` | 877 B | `882a5a819cf562aa3583aae3af3f2211dda15c63de9fc8cc4b399a2f9e78d799` | Licenza zlib/libpng di raylib (`raysan5/raylib`) |

## Note macOS (Quarantena & Hardened Runtime)

- **Quarantena (`com.apple.quarantine`)**: i binari hanno solo una firma ad-hoc arm64 (`codesign --force --sign -`), non una firma Developer ID notarizzata. Se scaricati via browser o estratti con Utility Archivio, macOS può bloccarne il caricamento tramite `dlopen`. Per rimuovere l'attributo di quarantena dalla cartella:
  ```bash
  xattr -dr com.apple.quarantine examples/cross-platform/box2d/vendor/darwin-arm64
  ```
- **Hardened runtime**: applicazioni firmate con hardened runtime e library validation richiedono `com.apple.security.cs.disable-library-validation` oppure una ri-firma delle `.dylib` con lo stesso Team ID dell'app ospite.
- **Override percorso**: impostare `BOX2D_LIB=/percorso/libbox2d.dylib` o `RAYLIB_LIB=/percorso/libraylib.dylib` per forzare una libreria diversa da quella inclusa.

## Versioni e toolchain usate

| Componente | Versione / Commit |
|---|---|
| Box2D | `v3.2.0`, commit `178495ba35695aefe9c321e569d2277f06db3b90` |
| raylib | `6.2`, commit `02566453880e06bec97f5b8160fa6fe1e98397ca` |
| Compilatore | Apple clang 21.0.0 (`clang-2100.4.1.1`), target `arm64-apple-darwin` |
| macOS SDK | `27.2` (`/Library/Developer/CommandLineTools/SDKs/MacOSX.sdk`) |
| Deployment target | macOS `11.0` (`minos 11.0`) per entrambe le `.dylib` |
| CMake | `4.5.1` + generatore `Ninja` |

## Riproducibilità della build

```bash
mkdir -p /tmp/box2d-vendor-build
git clone --depth 1 --branch v3.2.0 https://github.com/erincatto/box2d.git /tmp/box2d-vendor-build/box2d
git clone --depth 1 --branch 6.2 https://github.com/raysan5/raylib.git /tmp/box2d-vendor-build/raylib

cmake -S /tmp/box2d-vendor-build/box2d -B /tmp/box2d-vendor-build/build-box2d -G Ninja \
  -DCMAKE_BUILD_TYPE=Release \
  -DBUILD_SHARED_LIBS=ON \
  -DBOX2D_SAMPLES=OFF \
  -DBOX2D_BENCHMARKS=OFF \
  -DBOX2D_DOCS=OFF \
  -DBOX2D_UNIT_TESTS=OFF \
  -DCMAKE_OSX_ARCHITECTURES=arm64 \
  -DCMAKE_OSX_DEPLOYMENT_TARGET=11.0 \
  -DCMAKE_MACOSX_RPATH=ON \
  -DCMAKE_INSTALL_NAME_DIR=@rpath
cmake --build /tmp/box2d-vendor-build/build-box2d --config Release

cmake -S /tmp/box2d-vendor-build/raylib -B /tmp/box2d-vendor-build/build-raylib -G Ninja \
  -DCMAKE_BUILD_TYPE=Release \
  -DBUILD_SHARED_LIBS=ON \
  -DBUILD_EXAMPLES=OFF \
  -DCMAKE_OSX_ARCHITECTURES=arm64 \
  -DCMAKE_OSX_DEPLOYMENT_TARGET=11.0 \
  -DCMAKE_MACOSX_RPATH=ON \
  -DCMAKE_INSTALL_NAME_DIR=@rpath
cmake --build /tmp/box2d-vendor-build/build-raylib --config Release

cp -L /tmp/box2d-vendor-build/build-box2d/src/libbox2d.dylib examples/cross-platform/box2d/vendor/darwin-arm64/libbox2d.dylib
cp -L /tmp/box2d-vendor-build/build-raylib/raylib/libraylib.dylib examples/cross-platform/box2d/vendor/darwin-arm64/libraylib.dylib
cp /tmp/box2d-vendor-build/box2d/LICENSE examples/cross-platform/box2d/vendor/darwin-arm64/LICENSE-Box2D
cp /tmp/box2d-vendor-build/raylib/LICENSE examples/cross-platform/box2d/vendor/darwin-arm64/LICENSE-raylib

install_name_tool -id @rpath/libbox2d.dylib examples/cross-platform/box2d/vendor/darwin-arm64/libbox2d.dylib
install_name_tool -id @rpath/libraylib.dylib examples/cross-platform/box2d/vendor/darwin-arm64/libraylib.dylib
strip -x examples/cross-platform/box2d/vendor/darwin-arm64/libbox2d.dylib
strip -x examples/cross-platform/box2d/vendor/darwin-arm64/libraylib.dylib
codesign --force --sign - examples/cross-platform/box2d/vendor/darwin-arm64/libbox2d.dylib
codesign --force --sign - examples/cross-platform/box2d/vendor/darwin-arm64/libraylib.dylib
```

## Verifiche binarie (`otool`)

```text
examples/cross-platform/box2d/vendor/darwin-arm64/libbox2d.dylib:
	@rpath/libbox2d.dylib (compatibility version 3.0.0, current version 3.2.0)
	/usr/lib/libSystem.B.dylib (compatibility version 1.0.0, current version 1359.40.3)

examples/cross-platform/box2d/vendor/darwin-arm64/libraylib.dylib:
	@rpath/libraylib.dylib (compatibility version 620.0.0, current version 6.2.0)
	/System/Library/Frameworks/OpenGL.framework/Versions/A/OpenGL (compatibility version 1.0.0, current version 1.0.0)
	/System/Library/Frameworks/Cocoa.framework/Versions/A/Cocoa (compatibility version 1.0.0, current version 24.0.0)
	/System/Library/Frameworks/IOKit.framework/Versions/A/IOKit (compatibility version 1.0.0, current version 275.0.0)
	/System/Library/Frameworks/QuartzCore.framework/Versions/A/QuartzCore (compatibility version 1.2.0, current version 1223.10.17)
	/System/Library/Frameworks/CoreFoundation.framework/Versions/A/CoreFoundation (compatibility version 150.0.0, current version 5027.1.8)
	/usr/lib/libSystem.B.dylib (compatibility version 1.0.0, current version 1359.40.3)
	/System/Library/Frameworks/AppKit.framework/Versions/C/AppKit (compatibility version 45.0.0, current version 2775.20.133)
	/System/Library/Frameworks/CoreGraphics.framework/Versions/A/CoreGraphics (compatibility version 64.0.0, current version 2050.1.6)
	/System/Library/Frameworks/CoreServices.framework/Versions/A/CoreServices (compatibility version 1.0.0, current version 1226.0.0)
	/System/Library/Frameworks/Foundation.framework/Versions/C/Foundation (compatibility version 300.0.0, current version 5027.1.8)
	/usr/lib/libobjc.A.dylib (compatibility version 1.0.0, current version 228.0.0)
```

Entrambe le librerie risultano compilate con `platform 1`, `minos 11.0`, architettura `Mach-O thin (arm64)` e firma `adhoc`.
