# aotffi

Zero-JIT, ahead-of-time Foreign Function Interface library written in standard **C++20** and **static platform assembly**.

`aotffi` classifies arbitrary C signatures (scalars, pointers, variadic tails, nested structs, unions, arrays, homogeneous floating-point aggregates, packed/unaligned structs, and over-aligned layouts) at runtime using pure C++20 data structures and dispatches forward calls and C-to-host callbacks through precompiled assembly trampolines in `.text` — **without runtime code generation (`W^X`-compliant, Intel CET `endbr64`, ARM BTI `bti c`, and Windows Control Flow Guard `/guard:cf` ready)**.

## Supported ABIs

| Target | ABI (`aotffi::AbiKind`) | Assembly trampoline |
| --- | --- | --- |
| Windows x64 | Microsoft x64 (`kWin64`) | `src/asm/aot_win64.asm` (MASM `ml64`) |
| Windows ARM64 | Microsoft ARM64 (`kWinArm64`) | `src/asm/aot_win_arm64.asm` (`armasm64`) |
| Linux x64 (glibc / musl) | System V AMD64 (`kSysV`) | `src/asm/aot_sysv_x64.S` (GAS / Clang) |
| macOS x64 | System V AMD64 (`kSysV`) | `src/asm/aot_sysv_x64.S` (Clang Mach-O) |
| Linux ARM64 (glibc / musl) | AAPCS64 (`kLinuxArm64`) | `src/asm/aot_aarch64_posix.S` (GAS / Clang) |
| macOS ARM64 | Apple ARM64 (`kAppleArm64`) | `src/asm/aot_aarch64_posix.S` (Clang Mach-O) |

## Quick start

Embed `aotffi` as a CMake subdirectory:

```cmake
add_subdirectory(deps/aotffi)
target_link_libraries(my_target PRIVATE aotffi::aotffi)
```

Include `<aotffi/aotffi.h>`, classify a signature once, and invoke any matching C function pointer:

```cpp
#include <cassert>
#include <cstdint>
#include <aotffi/aotffi.h>

extern "C" int32_t add_scaled(int32_t base, double factor) {
  return base + static_cast<int32_t>(factor * 10.0);
}

int main() {
  const aotffi::TypeDesc args[] = {
    {.type = aotffi::TypeKind::kInt32},
    {.type = aotffi::TypeKind::kDouble},
  };

  aotffi::CallSignature sig;
  const bool ok = aotffi::ClassifyCall({.type = aotffi::TypeKind::kInt32}, args, 2, false, sig);
  assert(ok);

  int32_t a = 10;
  double b = 2.5;
  void* arg_ptrs[] = {&a, &b};
  aotffi::AbiWord ret = 0;

  aotffi::ExecuteCall(sig, reinterpret_cast<void*>(&add_scaled), &ret, arg_ptrs);
  assert(static_cast<aotffi::SignedAbiWord>(ret) == 35);
}
```

## Guides

See the [guides index](guides/README.md):

- [Getting started](guides/getting-started.md) — CMake integration, build options (`AOTFFI_MAX_CALLBACKS`, `AOTFFI_ARCHITECTURE`), toolchains and `aotffi::GetVersion()`
- [Types and layouts](guides/types-and-layouts.md) — `TypeKind`, data models, `StructLayout`, `ArrayLayout`, packing, alignment and by-value aggregate example
- [Forward calls](guides/calls.md) — `ExecuteCall`, the `DirectCallFrame` fast path, variadic calls and scratch/error preservation
- [Callbacks](guides/callbacks.md) — static `.text` stub pool, `SlotHandle` lifecycle, multithreaded weak-pinned state and exception/OOM isolation
- [ABIs and security](guides/abi-and-security.md) — frame layouts, calling conventions, cross-ABI offline classification and W^X / CFG / CET / BTI hardening
- [Testing and coverage](guides/testing.md) — standalone CTest suite (5 executables, 14 entries), ABI matrix groups and `gcov` coverage

## Standalone test suite

```bash
cmake -S deps/aotffi -B build-aotffi -DCMAKE_BUILD_TYPE=Release
cmake --build build-aotffi --config Release
ctest --test-dir build-aotffi -C Release --output-on-failure
```

## Changelog & License

- Release notes: [CHANGELOG.md](CHANGELOG.md)
- License: MIT
