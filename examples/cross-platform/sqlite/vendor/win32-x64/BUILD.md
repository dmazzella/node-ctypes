# SQLite 3.54.1 — Windows x64 (`win32-x64`) portabile

DLL `x64` (`8664`) compilata dall'amalgamation ufficiale `sqlite3.c` con **Visual Studio Professional 2022** e CRT MSVC linkato staticamente (`/MT`): non richiede redistributable Visual C++ (`VCRUNTIME140.dll`, `ucrtbase.dll`), ma importa esclusivamente `KERNEL32.dll`.

## Contenuto

| File | Dimensione | SHA-256 | Descrizione |
|---|---:|---|---|
| `sqlite3.dll` | 1.5 MB (`1,587,200` B) | `d26c75245176c7cfb9515bf26d6162b26e36522cb0c873d289b3da886e75ca65` | SQLite `3.54.1` (`/O2 /MT`, `machine (x64)`, FTS5, R-Tree, Column Metadata, Math, JSON) |
| `LICENSE-SQLite` | 317 B | `f539e9d44194eb019dac0e311726de61373952988de993bae0769749d49558fc` | Public Domain dedication (intestazione `sqlite3.h`) |

## Versioni e opzioni di compilazione

| Componente | Versione / Dettaglio |
|---|---|
| SQLite | `3.54.1` (`2026-10-16 14:45:20 555e07ef33f69a0957d24d8e555b702464a131d6f1607f4c3c1e4551e8e6ca76`) |
| Sorgente | `https://www.sqlite.org/2026/sqlite-amalgamation-3540100.zip` (SHA-256 `0A9C8E34352DAD46006AA82836D5383BFF9DC6BC9CE5A60553C05AA30E6AD1F9`) |
| Compilatore | MSVC `19.44.35230.0`, toolset `14.44.35207` (`Hostarm64\x64\cl.exe`), Visual Studio Professional 2022 `17.14.45` |
| Windows SDK | `10.0.26100.0` |
| Runtime | `/MT` (CRT statico) |
| Macchina di build | Windows 11 (`10.0.26300.10075`) ARM64 in Parallels su Apple Silicon (cross `arm64_x64` e test live x64 via Prism) |

## Riproducibilità della build

```cmd
cl /nologo /O2 /MT /LD ^
  -DSQLITE_API=__declspec(dllexport) ^
  -DSQLITE_ENABLE_FTS5 ^
  -DSQLITE_ENABLE_RTREE ^
  -DSQLITE_ENABLE_COLUMN_METADATA ^
  -DSQLITE_ENABLE_MATH_FUNCTIONS ^
  -DSQLITE_THREADSAFE=1 ^
  -DSQLITE_DQS=0 ^
  sqlite3.c /Fe:sqlite3.dll
```

## Verifiche (`dumpbin` + smoke test live x64 via Prism)

```text
sqlite3.dll (8664 machine (x64)):
    KERNEL32.dll
```

- Export verificati (`GetProcAddress`): `sqlite3_libversion`, `sqlite3_open_v2`, `sqlite3_close`, `sqlite3_prepare_v2`, `sqlite3_step`, `sqlite3_finalize`, `sqlite3_create_function_v2`, `sqlite3_create_collation_v2`, `sqlite3_aggregate_context`, `sqlite3_free`.
- Smoke test `smoke_x64.exe` eseguito in Windows 11 via Prism: `Smoke SQLite 3.54.1 OK: json={"k":42} sqrt=9.0`.
