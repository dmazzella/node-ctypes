---
title: Getting started
---

# Getting started

`aotffi` is a standalone **C++20** and static-assembly static library (`aotffi::aotffi`) with zero external runtime dependencies. It classifies C signatures at runtime and dispatches calls and callbacks through precompiled `.text` trampolines — without JIT or writable-executable memory.

## CMake integration

Embed `deps/aotffi` with `add_subdirectory` and link against `aotffi::aotffi`:

```cmake
add_subdirectory(deps/aotffi)
target_link_libraries(my_runtime PRIVATE aotffi::aotffi)
```

Include the umbrella header in C++20:

```cpp
#include <aotffi/aotffi.h>
```

`aotffi::aotffi` propagates `cxx_std_20` as a `PUBLIC` compile feature and exposes its public headers from `include/`.

## Supported platforms and toolchains

| Operating system | Architecture | `aotffi::AbiKind` | Toolchain / Assembler |
| --- | --- | --- | --- |
| Windows | x64 | `kWin64` | MSVC + MASM (`ml64`) |
| Windows | ARM64 | `kWinArm64` | MSVC + `armasm64` (**CMake ≥ 3.26**) |
| Linux (glibc / musl) | x64 | `kSysV` | GCC or Clang (GAS) |
| Linux (glibc / musl) | ARM64 | `kLinuxArm64` | GCC or Clang (GAS) |
| macOS | x64 | `kSysV` | Apple Clang |
| macOS | ARM64 | `kAppleArm64` | Apple Clang |

Constraints enforced at CMake configure time:
- **Little-endian 64-bit targets only**: big-endian targets are rejected.
- **MSVC on Windows**: MinGW toolchains are not supported.
- **CMake minimum**: 3.15 on POSIX and Windows x64; **3.26+** on Windows ARM64 for `ASM_MARMASM`.
- **Windows Control Flow Guard**: compile **and link the final consumer** with `/guard:cf` so the PE guard table includes the stub targets provided by `aotffi`.

## Build options

| Option | Default | Description |
| --- | --- | --- |
| `AOTFFI_MAX_CALLBACKS` | `4096` | Number of static 16-byte callback stubs compiled into `.text` (`1..65535`). |
| `AOTFFI_ARCHITECTURE` | auto-detected | Explicit cross-compilation override: `x86_64`, `amd64`, `aarch64`, or `arm64`. |
| `AOTFFI_BUILD_TESTS` | `ON` (top-level) / `OFF` (subdir) | Builds the standalone CTest suite (no external test framework required). |
| `AOTFFI_INSTALL` | `ON` (top-level) / `OFF` (subdir) | Generates `install()` rules and `aotffiConfig.cmake` / `aotffiConfigVersion.cmake` for `find_package(aotffi CONFIG)`. |

## Versioning

`aotffi` is versioned independently of its embedding project (`project(aotffi VERSION ...)` in [CMakeLists.txt](../CMakeLists.txt)):

- **Runtime (C++)**: `aotffi::GetVersion()` returns a static `std::string_view` (`"0.2.0"`). Recompile consumers built with 0.1.x: the callback ABI changed in 0.2.0.
- **Configure time (CMake)**: `get_target_property(ver aotffi::aotffi VERSION)`.

Each shared library that embeds `aotffi` statically gets its own private callback pool and hidden trampoline symbols, so multiple consumers in one process do not collide.

With `AOTFFI_INSTALL=ON`, consumers can use `find_package(aotffi 0.2 CONFIG REQUIRED)` or `pkg-config --cflags --libs aotffi`. Relative GNU install directories remain relocatable, including multiarch library directories; explicitly absolute install destinations stay fixed.
