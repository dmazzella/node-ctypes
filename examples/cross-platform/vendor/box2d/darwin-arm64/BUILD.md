# Box2D 3.2.0 — macOS arm64 portabile

Libreria dinamica compilata dai sorgenti ufficiali per **macOS 11.0 o successivo su Apple Silicon (`arm64`)**. Dipende esclusivamente da `/usr/lib/libSystem.B.dylib`, senza alcun riferimento a `/opt/homebrew` o `/usr/local`: funziona subito su qualsiasi Mac Apple Silicon anche senza Homebrew o Xcode.

## Contenuto

| File | Dimensione | SHA-256 | Descrizione |
|---|---:|---|---|
| `libbox2d.dylib` | 452 KB | `d4ad51b67206847d967aa59f626741531de5d6a5e0e7fdabb2fadefe96e5ec65` | Box2D `3.2.0` single-precision (`@rpath/libbox2d.dylib`, solo `libSystem.B.dylib`) |
| `LICENSE-Box2D` | 1.0 KB | `68a3e676d7e94093b102d5cba0d4e04af812040d6f230c3db67a6664574e43d2` | Licenza MIT di Box2D (`erincatto/box2d`) |

## Note macOS (Quarantena & Hardened Runtime)

- **Quarantena (`com.apple.quarantine`)**: il binario ha solo una firma ad-hoc arm64 (`codesign --force --sign -`), non una firma Developer ID notarizzata. Se scaricato via browser o estratto con Utility Archivio, macOS può bloccarne il caricamento tramite `dlopen`. Per rimuovere l'attributo di quarantena dalla cartella:
  ```bash
  xattr -dr com.apple.quarantine examples/cross-platform/vendor/box2d/darwin-arm64
  ```
- **Hardened runtime**: applicazioni firmate con hardened runtime e library validation richiedono `com.apple.security.cs.disable-library-validation` oppure una ri-firma della `.dylib` con lo stesso Team ID dell'app ospite.
- **Override percorso**: impostare `BOX2D_LIB=/percorso/libbox2d.dylib` per forzare una libreria diversa da quella inclusa.

## Versioni e toolchain usate

| Componente | Versione / Commit |
|---|---|
| Box2D | `v3.2.0`, commit `178495ba35695aefe9c321e569d2277f06db3b90` |
| Compilatore | Apple clang 21.0.0 (`clang-2100.4.1.1`), target `arm64-apple-darwin` |
| macOS SDK | `27.2` (`/Library/Developer/CommandLineTools/SDKs/MacOSX.sdk`) |
| Deployment target | macOS `11.0` (`minos 11.0`) |
| CMake | `4.5.1` + generatore `Ninja` |

## Riproducibilità della build

```bash
mkdir -p /tmp/box2d-vendor-build
git clone --depth 1 --branch v3.2.0 https://github.com/erincatto/box2d.git /tmp/box2d-vendor-build/box2d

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

cp -L /tmp/box2d-vendor-build/build-box2d/src/libbox2d.dylib examples/cross-platform/vendor/box2d/darwin-arm64/libbox2d.dylib
cp /tmp/box2d-vendor-build/box2d/LICENSE examples/cross-platform/vendor/box2d/darwin-arm64/LICENSE-Box2D

install_name_tool -id @rpath/libbox2d.dylib examples/cross-platform/vendor/box2d/darwin-arm64/libbox2d.dylib
strip -x examples/cross-platform/vendor/box2d/darwin-arm64/libbox2d.dylib
codesign --force --sign - examples/cross-platform/vendor/box2d/darwin-arm64/libbox2d.dylib
```

## Verifiche binarie (`otool`)

```text
examples/cross-platform/vendor/box2d/darwin-arm64/libbox2d.dylib:
	@rpath/libbox2d.dylib (compatibility version 3.0.0, current version 3.2.0)
	/usr/lib/libSystem.B.dylib (compatibility version 1.0.0, current version 1359.40.3)
```

La libreria risulta compilata con `platform 1`, `minos 11.0`, architettura `Mach-O thin (arm64)` e firma `adhoc`.
