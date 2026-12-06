# Box2D 3.2.0 — Linux x64 (`x86_64`) portabile

Libreria dinamica ELF `x86_64` compilata in container `--platform=linux/amd64` (`debian:bookworm`, `glibc 2.36`) dai sorgenti ufficiali. Dipende solo da `libm.so.6` e `libc.so.6`.

## Contenuto

| File | Dimensione | SHA-256 | Descrizione |
|---|---:|---|---|
| `libbox2d.so` | 596 KB | `eee6ed7cb9b08cd77446a45e1a34b9420d968afa33208dbc6a54668a3ebcd7fc` | Box2D `3.2.0` single-precision (`strip --strip-unneeded`) |
| `LICENSE-Box2D` | 1.0 KB | `68a3e676d7e94093b102d5cba0d4e04af812040d6f230c3db67a6664574e43d2` | Licenza MIT di Box2D (`erincatto/box2d`) |

## Versioni e toolchain usate

| Componente | Versione / Commit |
|---|---|
| Box2D | `v3.2.0`, commit `178495ba35695aefe9c321e569d2277f06db3b90` |
| Container base | `debian:bookworm` (`12.15`), `glibc 2.36` (`ldd Debian GLIBC 2.36-9+deb12u14`) |
| Compilatore | `gcc (Debian 12.2.0-14+deb12u1) 12.2.0` (`x86_64`) |
| CMake | `3.25.1` + generatore `Ninja` |

## Riproducibilità della build (Docker)

```bash
docker run --rm --platform=linux/amd64 -v /src:/src:ro -v "$PWD:/out" debian:bookworm sh -eu -c '
  apt-get update && apt-get install -y --no-install-recommends build-essential cmake ninja-build
  cmake -S /src/box2d -B /tmp/b-box2d -G Ninja -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=ON \
    -DBOX2D_SAMPLES=OFF -DBOX2D_BENCHMARKS=OFF -DBOX2D_DOCS=OFF -DBOX2D_UNIT_TESTS=OFF
  cmake --build /tmp/b-box2d --config Release
  cp -L /tmp/b-box2d/src/libbox2d.so /out/libbox2d.so
  strip --strip-unneeded /out/libbox2d.so
'
```

## Verifiche (`ldd` + smoke test `dlopen`)

```text
libbox2d.so:
	libm.so.6 => /lib/x86_64-linux-gnu/libm.so.6
	libc.so.6 => /lib/x86_64-linux-gnu/libc.so.6
	/lib64/ld-linux-x86-64.so.2
```

Eseguito nel container C smoke test `dlopen` / `dlsym`: `Smoke Box2D v3.2.0 double=0`.
