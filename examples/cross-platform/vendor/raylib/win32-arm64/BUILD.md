# raylib 6.2 — Windows ARM64 (`win32-arm64`) portabile

DLL nativa `ARM64` (`AA64`) compilata in Release con **Visual Studio Professional 2022** e CRT MSVC linkato staticamente (`MultiThreaded` / `/MT`): non richiede alcuna redistributable Visual C++ (`VCRUNTIME140.dll`, `ucrtbase.dll`), ma dipende esclusivamente da DLL standard di Windows.

## Contenuto

| File | Dimensione | SHA-256 | Descrizione |
|---|---:|---|---|
| `raylib.dll` | 1.5 MB | `29bd9e9704fc68e363b582d73a58e02c64a5f6948afa46a22617d367117068e4` | raylib `6.2.0` Desktop Win32 + OpenGL 3.3 (`/MT`, `machine (ARM64)`) |
| `LICENSE-raylib` | 877 B | `882a5a819cf562aa3583aae3af3f2211dda15c63de9fc8cc4b399a2f9e78d799` | Licenza zlib/libpng di raylib (`raysan5/raylib`) |

## Versioni e toolchain usate

| Componente | Versione / Commit |
|---|---|
| raylib | `6.2`, commit `02566453880e06bec97f5b8160fa6fe1e98397ca` |
| Compilatore | MSVC `19.44.35230.0`, toolset `14.44.35207` (`Hostarm64\arm64\cl.exe`), Visual Studio Professional 2022 `17.14.45` |
| Windows SDK | `10.0.26100.0` (target `10.0.26300`) |
| CMake | `4.0.2`, generatore `Visual Studio 17 2022`, `-A ARM64` |
| Runtime | `CMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded` (`/MT`) |
| Macchina di build | Windows 11 (`10.0.26300.10075`) ARM64 in Parallels su Apple Silicon |

## Riproducibilità della build

```powershell
git clone --depth 1 --branch 6.2 https://github.com/raysan5/raylib.git raylib

cmake -S raylib -B build-raylib-ARM64 -G "Visual Studio 17 2022" -A ARM64 `
  -DCMAKE_POLICY_DEFAULT_CMP0091=NEW `
  -DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded `
  -DUSE_MSVC_RUNTIME_LIBRARY_DLL=OFF `
  -DBUILD_SHARED_LIBS=ON -DBUILD_EXAMPLES=OFF -DPLATFORM=Desktop
cmake --build build-raylib-ARM64 --config Release --parallel
```

## Verifiche (`dumpbin` + smoke test nativo ARM64)

```text
raylib.dll (AA64 machine (ARM64)):
    WINMM.dll
    KERNEL32.dll
    USER32.dll
    GDI32.dll
    SHELL32.dll
```

- Export verificati (`dumpbin /exports`): `ColorAlpha`, `DrawTriangle`, `InitWindow`.
- Eseguibile nativo `smoke_arm64.exe` (`LoadLibraryA` + `GetProcAddress` su Windows 11 ARM64): `Smoke raylib ColorAlpha=(100,150,200,127) OK`.
