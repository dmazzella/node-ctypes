# SoftHSM2 2.7.0 — Windows ARM64 (`win32-arm64`) portabile

Libreria PKCS#11 e `softhsm2-util.exe` nativi ARM64 (`AA64`) compilati con OpenSSL 3.6.4 e CRT MSVC (`/MT`) linkati staticamente. Dipendono solo dalle DLL di sistema di Windows e funzionano copiati in qualsiasi cartella.

| File | SHA-256 | Descrizione |
|---|---|---|
| `softhsm2.dll` | `e7ec8cd238bb23122b4753e39429c49a2d0da63aeccf7578dba7ae9d02a82868` | Libreria PKCS#11 (`ARM64`, Cryptoki 3.2, 68 export) |
| `softhsm2-util.exe` | `de4198f2fa0ecaca1137a39a2c1aaa49f677dfbec6d7d28b49ac2d34a6c84ae4` | Utility di gestione token (`ARM64`, `DEFAULT_PKCS11_LIB=softhsm2.dll`) |
| `LICENSE-SoftHSM2` | `af172e236c8f88995b81f125ad77e78bbc7cbff5221e3c8bb5388240cca7f188` | Licenza BSD-2-Clause di SoftHSM2 |
| `LICENSE-OpenSSL` | `ed72ce2b51ee58f117e5a021e2e04af158857f40269fbc03491f0b2a99dbcc96` | Licenza Apache 2.0 di OpenSSL 3.6.4 (linkato staticamente) |

## Versioni e toolchain

- **SoftHSM2**: `2.7.0` (`13e6e86b83748fef74046dbf0c91f664b7acc1c3`) + stesse 2 patch di [win32-x64/BUILD.md](../win32-x64/BUILD.md)
- **OpenSSL**: `3.6.4` statico (`VC-WIN64-ARM`, `/MT`, `enable-static-engine enable-capieng no-tests no-docs no-shared no-module no-apps no-makedepend`)
- **Compilatore**: MSVC `19.44.35230.0` (`Visual Studio 2022 17.14.45`, `Hostarm64\arm64`), Windows SDK `10.0.26100.0`, `Ninja`, `-DDISABLE_NON_PAGED_MEMORY=ON -DDEFAULT_PKCS11_LIB=softhsm2.dll`

## Verifica (`dumpbin` / `softhsm2-util.exe`)

- `Machine`: `AA64 machine (ARM64)`
- `dumpbin /dependents` (entrambi): `KERNEL32.dll`, `ADVAPI32.dll`, `CRYPT32.dll`, `WS2_32.dll` (nessuna dipendenza da `VCRUNTIME140` / `MSVCP140` / OpenSSL DLL)
- Verificato nativamente su Windows 11 ARM64 con `--version` (`2.7.0`), `--init-token --free` e `--show-slots` senza `--module`.
