# raylib 6.2 — macOS arm64 portabile

Libreria dinamica compilata dai sorgenti ufficiali per **macOS 11.0 o successivo su Apple Silicon (`arm64`)**. Dipende esclusivamente dalle librerie e dai framework di sistema macOS (`libSystem.B.dylib`, `Cocoa`, `OpenGL`, `IOKit`, `QuartzCore`, `CoreFoundation`, `AppKit`, `CoreGraphics`, `CoreServices`, `Foundation`, `libobjc.A.dylib`), senza alcun riferimento a `/opt/homebrew` o `/usr/local`: funziona subito su qualsiasi Mac Apple Silicon anche senza Homebrew o Xcode.

## Contenuto

| File | Dimensione | SHA-256 | Descrizione |
|---|---:|---|---|
| `libraylib.dylib` | 1.6 MB | `6fb14cda7e8d4e721aae91b683e325d006b784767a4d7d078b3c5116f0320510` | raylib `6.2.0` (`@rpath/libraylib.dylib`, solo framework di sistema macOS) |
| `LICENSE-raylib` | 877 B | `882a5a819cf562aa3583aae3af3f2211dda15c63de9fc8cc4b399a2f9e78d799` | Licenza zlib/libpng di raylib (`raysan5/raylib`) |

## Note macOS (Quarantena & Hardened Runtime)

- **Quarantena (`com.apple.quarantine`)**: il binario ha solo una firma ad-hoc arm64 (`codesign --force --sign -`), non una firma Developer ID notarizzata. Se scaricato via browser o estratto con Utility Archivio, macOS può bloccarne il caricamento tramite `dlopen`. Per rimuovere l'attributo di quarantena dalla cartella:
  ```bash
  xattr -dr com.apple.quarantine examples/cross-platform/vendor/raylib/darwin-arm64
  ```
- **Hardened runtime**: applicazioni firmate con hardened runtime e library validation richiedono `com.apple.security.cs.disable-library-validation` oppure una ri-firma della `.dylib` con lo stesso Team ID dell'app ospite.
- **Override percorso**: impostare `RAYLIB_LIB=/percorso/libraylib.dylib` per forzare una libreria diversa da quella inclusa.

## Versioni e toolchain usate

| Componente | Versione / Commit |
|---|---|
| raylib | `6.2`, commit `02566453880e06bec97f5b8160fa6fe1e98397ca` |
| Compilatore | Apple clang 21.0.0 (`clang-2100.4.1.1`), target `arm64-apple-darwin` |
| macOS SDK | `27.2` (`/Library/Developer/CommandLineTools/SDKs/MacOSX.sdk`) |
| Deployment target | macOS `11.0` (`minos 11.0`) |
| CMake | `4.5.1` + generatore `Ninja` |

## Riproducibilità della build

```bash
mkdir -p /tmp/raylib-vendor-build
git clone --depth 1 --branch 6.2 https://github.com/raysan5/raylib.git /tmp/raylib-vendor-build/raylib

cmake -S /tmp/raylib-vendor-build/raylib -B /tmp/raylib-vendor-build/build-raylib -G Ninja \
  -DCMAKE_BUILD_TYPE=Release \
  -DBUILD_SHARED_LIBS=ON \
  -DBUILD_EXAMPLES=OFF \
  -DCMAKE_OSX_ARCHITECTURES=arm64 \
  -DCMAKE_OSX_DEPLOYMENT_TARGET=11.0 \
  -DCMAKE_MACOSX_RPATH=ON \
  -DCMAKE_INSTALL_NAME_DIR=@rpath
cmake --build /tmp/raylib-vendor-build/build-raylib --config Release

cp -L /tmp/raylib-vendor-build/build-raylib/raylib/libraylib.dylib examples/cross-platform/vendor/raylib/darwin-arm64/libraylib.dylib
cp /tmp/raylib-vendor-build/raylib/LICENSE examples/cross-platform/vendor/raylib/darwin-arm64/LICENSE-raylib

install_name_tool -id @rpath/libraylib.dylib examples/cross-platform/vendor/raylib/darwin-arm64/libraylib.dylib
strip -x examples/cross-platform/vendor/raylib/darwin-arm64/libraylib.dylib
codesign --force --sign - examples/cross-platform/vendor/raylib/darwin-arm64/libraylib.dylib
```

## Verifiche binarie (`otool`)

```text
examples/cross-platform/vendor/raylib/darwin-arm64/libraylib.dylib:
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

La libreria risulta compilata con `platform 1`, `minos 11.0`, architettura `Mach-O thin (arm64)` e firma `adhoc`.
