# raylib 6.2 — Linux x64 (`x86_64`) portabile

Libreria dinamica ELF `x86_64` compilata in container `--platform=linux/amd64` (`debian:bookworm`, `glibc 2.36`) dai sorgenti ufficiali. Dipende solo da `libm.so.6`, `libX11.so.6` e `libc.so.6`.

## Contenuto

| File | Dimensione | SHA-256 | Descrizione |
|---|---:|---|---|
| `libraylib.so` | 2.2 MB | `f6a73964f73797c41aee1b0e29b4376d65e2495e83d39c2fa6b3b0173008929f` | raylib `6.2.0` Desktop X11 + OpenGL 3.3 (`strip --strip-unneeded`) |
| `LICENSE-raylib` | 877 B | `882a5a819cf562aa3583aae3af3f2211dda15c63de9fc8cc4b399a2f9e78d799` | Licenza zlib/libpng di raylib (`raysan5/raylib`) |

## Versioni e toolchain usate

| Componente | Versione / Commit |
|---|---|
| raylib | `6.2`, commit `02566453880e06bec97f5b8160fa6fe1e98397ca` |
| Container base | `debian:bookworm` (`12.15`), `glibc 2.36` (`ldd Debian GLIBC 2.36-9+deb12u14`) |
| Compilatore | `gcc (Debian 12.2.0-14+deb12u1) 12.2.0` (`x86_64`) |
| CMake | `3.25.1` + generatore `Ninja` |

## Riproducibilità della build (Docker)

```bash
docker run --rm --platform=linux/amd64 -v /src:/src:ro -v "$PWD:/out" debian:bookworm sh -eu -c '
  apt-get update && apt-get install -y --no-install-recommends \
    build-essential cmake ninja-build pkg-config \
    libx11-dev libxrandr-dev libxinerama-dev libxcursor-dev libxi-dev libgl1-mesa-dev libasound2-dev
  cmake -S /src/raylib -B /tmp/b-raylib -G Ninja -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=ON \
    -DBUILD_EXAMPLES=OFF -DPLATFORM=Desktop
  cmake --build /tmp/b-raylib --config Release
  cp -L /tmp/b-raylib/raylib/libraylib.so /out/libraylib.so
  strip --strip-unneeded /out/libraylib.so
'
```

## Verifiche (`ldd` + smoke test `dlopen`)

```text
libraylib.so:
	libm.so.6 => /lib/x86_64-linux-gnu/libm.so.6
	libX11.so.6 => /lib/x86_64-linux-gnu/libX11.so.6
	libc.so.6 => /lib/x86_64-linux-gnu/libc.so.6
	/lib64/ld-linux-x86-64.so.2
```

Eseguito nel container C smoke test `dlopen` / `dlsym`: `Smoke raylib ColorAlpha=(100,150,200,127)`.
