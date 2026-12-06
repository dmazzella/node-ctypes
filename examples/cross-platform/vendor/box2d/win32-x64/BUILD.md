# Box2D 3.2.0 — Windows x64 (`win32-x64`) portabile

DLL `x64` (`8664`) compilata in Release con **Visual Studio Professional 2022** e CRT MSVC linkato staticamente (`MultiThreaded` / `/MT`): non richiede alcuna redistributable Visual C++ (`VCRUNTIME140.dll`, `ucrtbase.dll`), ma dipende esclusivamente da `KERNEL32.dll`.

## Contenuto

| File | Dimensione | SHA-256 | Descrizione |
|---|---:|---|---|
| `box2d.dll` | 641 KB | `6b14fae94b896990a6c12a5b2c637759917432cb507a0a7dade3fbad2d8a90b6` | Box2D `3.2.0` single-precision (`/MT`, `machine (x64)`) |
| `LICENSE-Box2D` | 1.0 KB | `68a3e676d7e94093b102d5cba0d4e04af812040d6f230c3db67a6664574e43d2` | Licenza MIT di Box2D (`erincatto/box2d`) |

## Versioni e toolchain usate

| Componente | Versione / Commit |
|---|---|
| Box2D | `v3.2.0`, commit `178495ba35695aefe9c321e569d2277f06db3b90` |
| Compilatore | MSVC `19.44.35230.0`, toolset `14.44.35207` (`Hostarm64\x64\cl.exe`), Visual Studio Professional 2022 `17.14.45` |
| Windows SDK | `10.0.26100.0` (target `10.0.26300`) |
| CMake | `4.0.2`, generatore `Visual Studio 17 2022`, `-A x64` |
| Runtime | `CMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded` (`/MT`) |
| Macchina di build | Windows 11 (`10.0.26300.10075`) ARM64 in Parallels su Apple Silicon (cross `Hostarm64\x64` e test live x64 via Prism) |

## Riproducibilità della build

```powershell
git clone --depth 1 --branch v3.2.0 https://github.com/erincatto/box2d.git box2d

cmake -S box2d -B build-box2d-x64 -G "Visual Studio 17 2022" -A x64 `
  -DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded `
  -DBUILD_SHARED_LIBS=ON `
  -DBOX2D_SAMPLES=OFF -DBOX2D_BENCHMARKS=OFF -DBOX2D_DOCS=OFF -DBOX2D_UNIT_TESTS=OFF
cmake --build build-box2d-x64 --config Release --parallel
```

## Verifiche (`dumpbin` + smoke test live x64 via Prism)

```text
box2d.dll (8664 machine (x64)):
    KERNEL32.dll
```

- Export verificati (`dumpbin /exports`): `b2CreateWorld`, `b2DefaultDebugDraw`, `b2GetVersion`, `b2IsDoublePrecision`, `b2World_Draw`.
- Eseguibile di test `smoke_x64.exe` (`LoadLibraryA` + `GetProcAddress` in Windows 11 via Prism): `Smoke Box2D v3.2.0 OK (10 steps)`.
