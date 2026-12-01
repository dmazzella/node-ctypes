# Box2D 3.2.0 & raylib 6.2 — Windows x64 (`win32-x64`) portabili

DLL `x64` (`8664`) compilate in Release con **Visual Studio Professional 2022** e CRT MSVC linkato staticamente (`MultiThreaded` / `/MT`): non richiedono alcuna redistributable Visual C++ (`VCRUNTIME140.dll`, `ucrtbase.dll`), ma dipendono esclusivamente da DLL standard di Windows.

## Contenuto

| File | Dimensione | SHA-256 | Descrizione |
|---|---:|---|---|
| `box2d.dll` | 641 KB | `6b14fae94b896990a6c12a5b2c637759917432cb507a0a7dade3fbad2d8a90b6` | Box2D `3.2.0` single-precision (`/MT`, `machine (x64)`) |
| `raylib.dll` | 1.7 MB | `7a2eabdf4e1653423410a7f1f1187401b73ec620d04e610e2477d62fc63b2654` | raylib `6.2.0` Desktop Win32 + OpenGL 3.3 (`/MT`, `machine (x64)`) |
| `LICENSE-Box2D` | 1.0 KB | `68a3e676d7e94093b102d5cba0d4e04af812040d6f230c3db67a6664574e43d2` | Licenza MIT di Box2D (`erincatto/box2d`) |
| `LICENSE-raylib` | 877 B | `882a5a819cf562aa3583aae3af3f2211dda15c63de9fc8cc4b399a2f9e78d799` | Licenza zlib/libpng di raylib (`raysan5/raylib`) |

## Versioni e toolchain usate

| Componente | Versione / Commit |
|---|---|
| Box2D | `v3.2.0`, commit `178495ba35695aefe9c321e569d2277f06db3b90` |
| raylib | `6.2`, commit `02566453880e06bec97f5b8160fa6fe1e98397ca` |
| Compilatore | MSVC `19.44.35230.0`, toolset `14.44.35207` (`Hostarm64\x64\cl.exe`), Visual Studio Professional 2022 `17.14.45` |
| Windows SDK | `10.0.26100.0` (target `10.0.26300`) |
| CMake | `4.0.2`, generatore `Visual Studio 17 2022`, `-A x64` |
| Runtime | `CMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded` (`/MT`) |
| Macchina di build | Windows 11 (`10.0.26300.10075`) ARM64 in Parallels su Apple Silicon (cross `Hostarm64\x64` e test live x64 via Prism) |

## Riproducibilità della build

```powershell
git clone --depth 1 --branch v3.2.0 https://github.com/erincatto/box2d.git box2d
git clone --depth 1 --branch 6.2 https://github.com/raysan5/raylib.git raylib

cmake -S box2d -B build-box2d-x64 -G "Visual Studio 17 2022" -A x64 `
  -DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded `
  -DBUILD_SHARED_LIBS=ON `
  -DBOX2D_SAMPLES=OFF -DBOX2D_BENCHMARKS=OFF -DBOX2D_DOCS=OFF -DBOX2D_UNIT_TESTS=OFF
cmake --build build-box2d-x64 --config Release --parallel

cmake -S raylib -B build-raylib-x64 -G "Visual Studio 17 2022" -A x64 `
  -DCMAKE_POLICY_DEFAULT_CMP0091=NEW `
  -DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded `
  -DUSE_MSVC_RUNTIME_LIBRARY_DLL=OFF `
  -DBUILD_SHARED_LIBS=ON -DBUILD_EXAMPLES=OFF -DPLATFORM=Desktop
cmake --build build-raylib-x64 --config Release --parallel
```

## Verifiche (`dumpbin` + smoke test live x64 via Prism)

```text
box2d.dll (8664 machine (x64)):
    KERNEL32.dll

raylib.dll (8664 machine (x64)):
    WINMM.dll
    KERNEL32.dll
    USER32.dll
    GDI32.dll
    SHELL32.dll
```

- Export verificati (`dumpbin /exports`): `b2CreateWorld`, `b2DefaultDebugDraw`, `b2GetVersion`, `b2IsDoublePrecision`, `b2World_Draw`, `ColorAlpha`, `DrawTriangle`, `InitWindow`.
- Eseguibile di test `smoke_x64.exe` (`LoadLibraryA` + `GetProcAddress` in Windows 11 via Prism): `Smoke Box2D v3.2.0 OK (10 steps)` e `Smoke raylib ColorAlpha=(100,150,200,127) OK`.
