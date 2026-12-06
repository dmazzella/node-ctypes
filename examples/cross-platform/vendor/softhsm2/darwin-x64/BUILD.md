# SoftHSM2 2.7.0 — macOS x64 (`darwin-x64`) portabile

Libreria PKCS#11 e `softhsm2-util` compilate con OpenSSL 3.6.4 linkato staticamente, per **macOS 11.0 o successivo su Intel (`x86_64`)**. Dipendono esclusivamente da `/usr/lib/libSystem.B.dylib` e `/usr/lib/libc++.1.dylib` e funzionano copiate in qualsiasi cartella, anche su un Mac senza Homebrew, vcpkg o OpenSSL.

| File | SHA-256 | Descrizione |
|---|---|---|
| `libsofthsm2.dylib` | `2d34834220382aba3a770f5464df486dbd9367b2060b90a4e9e821e51adf9b9a` | Libreria PKCS#11 (`x86_64`, `@rpath/libsofthsm2.dylib`, Cryptoki 3.2, 68 funzioni `C_*`) |
| `softhsm2-util` | `26af3bee0c6532fea83df3963dd585364f4d100eb63509bd30664c72e73b63f1` | Utility di gestione token (`x86_64`, `DEFAULT_PKCS11_LIB=@executable_path/libsofthsm2.dylib`) |
| `LICENSE-SoftHSM2` | `230cab7102816e99f7ce03ef476352fcad09d742fcbc6580d44393db6280b64c` | Licenza BSD-2-Clause di SoftHSM2 |
| `LICENSE-OpenSSL` | `7d5450cb2d142651b8afa315b5f238efc805dad827d91ba367d8516bc9d49e7a` | Licenza Apache 2.0 di OpenSSL 3.6.4 (linkato staticamente) |

## Versioni e toolchain

- **SoftHSM2**: `2.7.0` (`13e6e86b83748fef74046dbf0c91f664b7acc1c3`) + stesse 2 patch di [darwin-arm64/BUILD.md](../darwin-arm64/BUILD.md) (`find_package(OpenSSL)` e disabilitazione engine `rdrand` con OpenSSL ≥ 3.0)
- **OpenSSL**: `3.6.4` statico (`darwin64-x86_64`, `enable-static-engine enable-ec_nistp_64_gcc_128 no-shared no-module no-apps no-tests no-docs --openssldir=/etc/ssl`)
- **Compilatore**: Apple clang 21 (`-arch x86_64`, `minos 11.0`, SDK `27.2`), `strip -x`, firma ad-hoc (`codesign --force --sign -`)

## Verifica (`otool -L` / `softhsm2-util`)

- `libsofthsm2.dylib`: `@rpath/libsofthsm2.dylib`, `/usr/lib/libc++.1.dylib`, `/usr/lib/libSystem.B.dylib` (`Mach-O 64-bit x86_64`, `minos 11.0`)
- `softhsm2-util`: `/usr/lib/libc++.1.dylib`, `/usr/lib/libSystem.B.dylib` (`Mach-O 64-bit x86_64`, `minos 11.0`)
- Verificato con `--version` (`2.7.0`), `--init-token --free` e `--show-slots` senza `--module` (`@executable_path/libsofthsm2.dylib`).
