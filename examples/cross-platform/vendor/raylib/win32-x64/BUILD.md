# raylib 6.2 — Windows x64 (`win32-x64`) portabile

DLL `x64` (`8664`) compilata in Release con **Visual Studio Professional 2022** e CRT MSVC linkato staticamente (`MultiThreaded` / `/MT`): non richiede alcuna redistributable Visual C++ (`VCRUNTIME140.dll`, `ucrtbase.dll`), ma dipende esclusivamente da DLL standard di Windows.

## Contenuto

| File | Dimensione | SHA-256 | Descrizione |
|---|---:|---|---|
| `raylib.dll` | 1.7 MB | `7a2eabdf4e1653423410a7f1f1187401b73ec620d04e610e2477d62fc63b2654` | raylib `6.2.0` Desktop Win32 + OpenGL 3.3 (`/MT`, `machine (x64)`) |
| `LICENSE-raylib` | 877 B | `882a5a819cf562aa3583aae3af3f2211dda15c63de9fc8cc4b399a2f9e78d799` | Licenza zlib/libpng di raylib (`raysan5/raylib`) |

## Versioni e toolchain usate

| Componente | Versione / Commit |
|---|---|
| raylib | `6.2`, commit `02566453880e06bec97f5b8160fa6fe1e98397ca` |
| Compilatore | MSVC `19.44.35230.0`, toolset `14.44.35207` (`Hostarm64\x64\cl.exe`), Visual Studio Professional 2022 `17.14.45` |
| Windows SDK | `10.0.26100.0` (target `10.0.26300`) |
| CMake | `4.0.2`, generatore `Visual Studio 17 2022`, `-A x64` |
| Runtime | `CMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded` (`/MT`) |
| Macchina di build | Windows 11 (`10.0.26300.10075`) ARM64 in Parallels su Apple Silicon (cross `Hostarm64\x64` e test live x64 via Prism) |

## Riproducibilità della build

```powershell
git clone --depth 1 --branch 6.2 https://github.com/raysan5/raylib.git raylib

cmake -S raylib -B build-raylib-x64 -G "Visual Studio 17 2022" -A x64 `
  -DCMAKE_POLICY_DEFAULT_CMP0091=NEW `
  -DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded `
  -DUSE_MSVC_RUNTIME_LIBRARY_DLL=OFF `
  -DBUILD_SHARED_LIBS=ON -DBUILD_EXAMPLES=OFF -DPLATFORM=Desktop
cmake --build build-raylib-x64 --config Release --parallel
```

## Verifiche (`dumpbin` + smoke test live x64 via Prism)

```text
raylib.dll (8664 machine (x64)):
    WINMM.dll
    KERNEL32.dll
    USER32.dll
    GDI32.dll
    SHELL32.dll
```

- Export verificati (`dumpbin /exports`): `ColorAlpha`, `DrawTriangle`, `InitWindow`.
- Eseguibile di test `smoke_x64.exe` (`LoadLibraryA` + `GetProcAddress` in Windows 11 via Prism): `Smoke raylib ColorAlpha=(100,150,200,127) OK`.
