# SQLite 3.54.1 — Linux x64 (`linux-x64`) portabile

Libreria condivisa ELF `x86_64` compilata dall'amalgamation ufficiale `sqlite3.c` in `manylinux_2_28_x86_64` (`MAX_GLIBC=GLIBC_2.28`, full RELRO, solo `libpthread.so.0`, `libdl.so.2`, `libm.so.6`, `libc.so.6`).

## Contenuto

| File | SHA-256 | Descrizione |
|---|---|---|
| `libsqlite3.so` | `f0c74a08570a3d631f3e16b1aaa698d893b0b3d2329be80a12e6ffcd99179db5` | SQLite `3.54.1` (`x86_64`, `GLIBC_2.28`, FTS5, R-Tree, Column Metadata, Math, JSON) |
| `LICENSE-SQLite` | `f539e9d44194eb019dac0e311726de61373952988de993bae0769749d49558fc` | Public Domain dedication (intestazione `sqlite3.h`) |

## Riproducibilità della build

```bash
curl -fsSLO https://www.sqlite.org/2026/sqlite-amalgamation-3540100.zip
echo "0a9c8e34352dad46006aa82836d5383bff9dc6bc9ce5a60553c05aa30e6ad1f9  sqlite-amalgamation-3540100.zip" | sha256sum -c -
python3 -m zipfile -e sqlite-amalgamation-3540100.zip .
cd sqlite-amalgamation-3540100
gcc -O2 -fPIC -shared -Wl,-soname,libsqlite3.so -Wl,-z,relro,-z,now \
  -DSQLITE_ENABLE_FTS5 -DSQLITE_ENABLE_RTREE -DSQLITE_ENABLE_COLUMN_METADATA \
  -DSQLITE_ENABLE_MATH_FUNCTIONS -DSQLITE_THREADSAFE=1 -DSQLITE_DQS=0 \
  sqlite3.c -o libsqlite3.so -lpthread -ldl -lm
strip --strip-unneeded libsqlite3.so
```
