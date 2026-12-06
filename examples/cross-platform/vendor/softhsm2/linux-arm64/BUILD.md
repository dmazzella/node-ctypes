# SoftHSM2 2.7.0 — Linux ARM64 (`linux-arm64`) portabile

Libreria PKCS#11 e `softhsm2-util` ELF `aarch64` compilati in `manylinux_2_28_aarch64` con OpenSSL 3.6.4, `libstdc++` e `libgcc` linkati staticamente (`MAX_GLIBC=GLIBC_2.28`, full RELRO, `-Wl,--exclude-libs,ALL -Wl,-Bsymbolic` così 0 simboli OpenSSL sono esportati da `libsofthsm2.so` evitando conflitti con l'OpenSSL di Node.js).

| File | SHA-256 | Descrizione |
|---|---|---|
| `libsofthsm2.so` | `10da67fb507d975645bc248ac3c3008e74e64c38e358d9592ef0e1afc679d8f3` | Libreria PKCS#11 (`aarch64`, `GLIBC_2.28`, Cryptoki 3.2, 68 funzioni `C_*`, 0 simboli OpenSSL esportati) |
| `softhsm2-util` | `e2158e2702f5915e1c78eed9c549a1b328ba34cf15b958d7d62bb1be4fabe3be` | Utility di gestione token (`aarch64`, `DEFAULT_PKCS11_LIB=$ORIGIN/libsofthsm2.so`) |
| `LICENSE-SoftHSM2` | `230cab7102816e99f7ce03ef476352fcad09d742fcbc6580d44393db6280b64c` | Licenza BSD-2-Clause di SoftHSM2 |
| `LICENSE-OpenSSL` | `7d5450cb2d142651b8afa315b5f238efc805dad827d91ba367d8516bc9d49e7a` | Licenza Apache 2.0 di OpenSSL 3.6.4 (linkato staticamente) |

## Versioni e toolchain

- **SoftHSM2**: `2.7.0` (`13e6e86b83748fef74046dbf0c91f664b7acc1c3`) + stesse 2 patch di [darwin-arm64/BUILD.md](../darwin-arm64/BUILD.md)
- **OpenSSL**: `3.6.4` statico (`linux-aarch64`, `enable-static-engine enable-ec_nistp_64_gcc_128 no-shared no-module no-apps no-tests no-docs --openssldir=/etc/ssl`)
- **Container**: `quay.io/pypa/manylinux_2_28_aarch64` (`GLIBC_2.28`), `-static-libstdc++ -static-libgcc -Wl,-z,relro,-z,now -Wl,--exclude-libs,ALL -Wl,-Bsymbolic`, `strip --strip-unneeded`

## Verifica (`readelf` / `nm` / `softhsm2-util`)

- `NEEDED` (entrambi): `libpthread.so.0`, `libdl.so.2`, `libm.so.6`, `libc.so.6`, `ld-linux-aarch64.so.1`
- `MAX_GLIBC`: `GLIBC_2.28`
- Simboli OpenSSL esportati in `libsofthsm2.so`: `0`; funzioni `C_*` esportate: `68`
- Verificato in container con `--version` (`2.7.0`), `--init-token --free` e `--show-slots` senza `--module` (`$ORIGIN/libsofthsm2.so`).
