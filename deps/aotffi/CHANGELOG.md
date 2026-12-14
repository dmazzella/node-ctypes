# Changelog

All notable changes to `aotffi` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

Binary ABI layout of `CallFrame`, `CallbackFrame`, `CallSignature`, and `CallbackSignature` is unchanged from `0.2.0`.

### Added

- **Shared aggregate ABI classification** ([`include/aotffi/classify.h`](./include/aotffi/classify.h), [`src/classify.cc`](./src/classify.cc)):
  - Added `AggregateAbiClass`, `AggregateSummary`, and `SummarizeAggregate(TypeDesc, AbiKind)` so consumers can query AArch64 HFA, SysV eightbyte classes, and Win64/memory classification directly without duplicating ABI rules.
- **Reusable caller-supplied call scratch** ([`include/aotffi/call.h`](./include/aotffi/call.h)):
  - Exported `kInlineCallScratchBytes` (`1024`), `CallScratchRequirement`, `GetCallScratchRequirement(sig, ret)`, and the 5-argument `ExecuteCall(sig, fn, ret, args, std::span<uint8_t> scratch)` overload to avoid per-call heap allocations on large (> 1 KiB) or over-aligned aggregate calls.
- **Signature vector capacity reuse** ([`include/aotffi/classify.h`](./include/aotffi/classify.h), [`src/classify.cc`](./src/classify.cc)):
  - Added `CallSignature::ResetKeepingCapacity(max_retained_capacity = 64)` and `CallbackSignature::ResetKeepingCapacity(max_retained_capacity = 64)` and used them inside `ClassifyCallStatus` / `ClassifyCallbackStatus`.
- **Optional native microbenchmarks** ([`CMakeLists.txt`](./CMakeLists.txt), [`benchmarks/bench_aotffi.cc`](./benchmarks/bench_aotffi.cc)):
  - Added `-DAOTFFI_BUILD_BENCHMARKS=ON` (`OFF` by default) building `aotffi_bench`.

### Changed

- **Wide strings on `DirectCallFrame`** ([`include/aotffi/types.h`](./include/aotffi/types.h)):
  - Included `TypeKind::kWString` in `IsSimpleArgumentType()`, enabling `DirectCallFrame` for signatures with `wchar_t*` arguments.
- **`DispatchCallbackHeap` error preservation & scratch skip** ([`src/callback.cc`](./src/callback.cc)):
  - Wrapped heap-dispatched callback allocations/handler/deallocation with `detail::PreserveSystemErrors` (restoring `errno` / `GetLastError()` across normal returns, exceptions, and OOM) and skipped allocating `heap_scratch` when `sig.scratch_bytes == 0`.

## [0.2.0] - 2026-12-06

ABI-breaking pre-1.0 minor bump (`CallbackFrame` expanded from `224 B` to `288 B` and
`CallbackSignature` extended with `ReturnPlacement ret`; CMake package compatibility set to
`SameMinorVersion`).

### Added

- **By-value aggregate returns in callbacks**:
  - `ClassifyCallback(TypeDesc, ...)` and `ClassifyCallbackStatus(TypeDesc, ...)` supporting
    `Struct`, `Union`, `Array`, HFA (with full `sig.ret.Alignment()` alignment honoring, including
    over-aligned `>= 32 B` HFAs), SysV mixed GP/SSE, and hidden `sret` (`gp[0]` on x64, `x8` on
    ARM64) across all five 64-bit ABIs and all four assembly trampolines.
- **Diagnostic status, C++20 ergonomics, pool observability & standalone packaging**
  ([`include/aotffi/aotffi.h`](./include/aotffi/aotffi.h),
  [`include/aotffi/types.h`](./include/aotffi/types.h),
  [`include/aotffi/classify.h`](./include/aotffi/classify.h),
  [`include/aotffi/callback.h`](./include/aotffi/callback.h),
  [`include/aotffi/format.h`](./include/aotffi/format.h),
  [`cmake/aotffiConfig.cmake.in`](./cmake/aotffiConfig.cmake.in),
  [`cmake/aotffi.pc.in`](./cmake/aotffi.pc.in),
  [`CMakeLists.txt`](./CMakeLists.txt)):
  - Added `AOTFFI_VERSION_MAJOR` / `MINOR` / `PATCH` compile-time macros.
  - Added the `constexpr` scalar factories `TypeDesc::From<T>()` and `TypeDesc::Scalar()`, and the
    borrowing `TypeDesc::Struct()`, `TypeDesc::Union()` and `TypeDesc::Array()` factories (deleting rvalue overloads to prevent dangling
    borrows and mapping null `shared_ptr` to invalid descriptors instead of `kVoid`).
  - Added host-ABI compile-time typed overloads `ClassifyCall<R(Args...)>()`,
    `ClassifyCallStatus<R(Args...)>()`, `ClassifyCallback<R(Args...)>()`, and
    `ClassifyCallbackStatus<R(Args...)>()`.
  - Added one-shot `CreateCallbackSlot(config, out_handle, out_code_ptr)` with strong failure
    guarantee (preserves any existing handle in `out_handle` on allocation/activation failure).
  - Added `ClassifyStatus`, `ClassifyStatusMessage()`, `ClassifyCallStatus()`, and
    `ClassifyCallbackStatus()`.
  - Added optional `<aotffi/format.h>` header with `FormatSignature()`.
  - Added `CallbackPoolStats`, `GetCallbackPoolStats()`, cache-line-aligned `SlotRecord`, and
    `std::unique_ptr<SlotEntry>` ownership.
  - Added optional `AOTFFI_INSTALL` CMake rules exporting `aotffi::aotffi` (using
    `${CMAKE_INSTALL_INCLUDEDIR}` and `SameMinorVersion`) and relocatable `aotffi.pc`.

## [0.1.0] - 2026-12-06

Initial standalone C++20 + static assembly release of `aotffi` (`project(aotffi VERSION 0.1.0)`),
shipped as an embeddable CMake static library (`aotffi::aotffi`) with zero runtime code generation.

### Added

- **Core C++20 ABI classifier & runtime**
  ([`include/aotffi/types.h`](./include/aotffi/types.h),
  [`include/aotffi/classify.h`](./include/aotffi/classify.h),
  [`include/aotffi/frame.h`](./include/aotffi/frame.h),
  [`include/aotffi/call.h`](./include/aotffi/call.h),
  [`src/classify.cc`](./src/classify.cc)):
  - Full 64-bit classification and execution across five ABIs: Microsoft x64 (`kWin64`),
    System V AMD64 (`kSysV` on ELF and Darwin), Linux AAPCS64 (`kLinuxArm64`),
    Apple ARM64 (`kAppleArm64`), and Microsoft ARM64 (`kWinArm64`).
  - Support for all C scalars, pointers, platform-dependent types (`long`, `unsigned long`,
    `wchar_t`, `char` signedness, `long double`), fixed arrays (`ArrayLayout`), nested structs
    and unions (`StructLayout`), packed fields (`storage_align`), over-aligned aggregates
    (`SetMinimumAlignment`), memory-class overrides (`SetMemoryClass`), and O(1) composable
    `AggregateTraits` (HFA detection and data-model compatibility masks).
  - Forward call execution via `ExecuteCall` (1 KiB inline scratch with aligned heap fallback
    for large/over-aligned calls) and the zero-indirection `DirectCallFrame` fast path
    (`InitDirectFrame`, `DirectAt`, `InvokeDirectFrame`, up to 32 scalar/pointer arguments).
  - Cross-ABI offline classification: any host can classify signatures and inspect synthetic
    frames for all five 64-bit ABIs (`IsHostExecutable()` guards execution to the host ABI).
- **Static AOT assembly trampolines & callback pool**
  ([`include/aotffi/callback.h`](./include/aotffi/callback.h),
  [`src/callback.cc`](./src/callback.cc),
  [`src/asm/aot_win64.asm`](./src/asm/aot_win64.asm),
  [`src/asm/aot_win_arm64.asm`](./src/asm/aot_win_arm64.asm),
  [`src/asm/aot_sysv_x64.S`](./src/asm/aot_sysv_x64.S),
  [`src/asm/aot_aarch64_posix.S`](./src/asm/aot_aarch64_posix.S)):
  - Precompiled `.text` forward-call trampolines (`aotffi_call`) and static 16-byte callback
    stub tables (`aotffi_cb_table`, configurable via `AOTFFI_MAX_CALLBACKS` in `1..65535`,
    default `4096`) with per-DSO private pools.
  - RAII `SlotHandle`, one-shot `ActivateCallbackSlot`, lock-free `in_flight` reference
    counting for safe concurrent retirement and slot recycling, `strong_owner` / `weak_owner` +
    `require_weak_lock` lifetime pinning, and `noexcept` C-boundary exception/OOM isolation
    with `CallbackErrorHook`.
- **Control-flow & ELF/PE security hardening**
  ([`CMakeLists.txt`](./CMakeLists.txt), [`src/asm/`](./src/asm/)):
  - Strictly `W^X`-compliant (no `mmap(PROT_EXEC)` / `VirtualAlloc(PAGE_EXECUTE_READWRITE)`).
  - Windows Control Flow Guard (`/guard:cf`) with configure-time generated stub tables so all
    callback entry points are registered in `.gfids$y`.
  - Linux x86-64 Intel CET (`endbr64`, `-fcf-protection=branch`, `.note.gnu.property`).
  - Linux AArch64 BTI (`bti c`, `-mbranch-protection=bti`) and optional GCS advertisement when
    `__ARM_FEATURE_GCS_DEFAULT == 1`.
  - Hidden ELF symbol visibility (`CXX_VISIBILITY_PRESET hidden`, `VISIBILITY_INLINES_HIDDEN ON`,
    `#pragma GCC visibility push(hidden)`, and hidden assembly symbols) so multiple consumers
    embedding `aotffi` in one process never collide on `aotffi_call` or `aotffi_cb_dispatch`.
- **Versioning API**
  ([`include/aotffi/aotffi.h`](./include/aotffi/aotffi.h), [`src/version.cc`](./src/version.cc)):
  - Added `aotffi::GetVersion()` returning a static `std::string_view` synchronized with the CMake target `VERSION` property.
- **Standalone CTest ABI verification suite**
  ([`tests/`](./tests/)):
  - Five self-contained test executables (`aotffi_test_classify`, `aotffi_test_calls`,
    `aotffi_test_callbacks`, `aotffi_test_cfg_consumer`, `aotffi_test_matrix`) exposing 14
    CTest entries against separately compiled C11 reference fixtures (`c_fixture.c`,
    `matrix_fixture.c`), with zero external test framework dependencies.

### Fixed

- **ABI classification & variadic edge cases**:
  - Preserved floating-point leaf ABI classes in packed structs/arrays without degrading them
    to opaque byte arrays, while still forcing SysV memory class when a leaf is genuinely
    unaligned.
  - Merged nested union eightbyte classes into parent SysV x86-64 aggregates only after
    classifying the child, matching GCC/Clang (including Darwin vs ELF orphan `X87UP` rules).
  - Supported Windows ARM64 variadic contiguous argument splits (`kSplitGpStack`) where a
    two-word aggregate starts in `x7` and finishes on the stack.
  - Rejected unpromoted scalar descriptors (`float`, `bool`, `char`, sub-`int` integers) in
    the anonymous tail of variadic `ClassifyCall` requests.
- **Call & callback runtime safety**:
  - Supplied aligned scratch return storage when `ExecuteCall` is invoked with `ret == nullptr`
    on indirect (`sret`) aggregate returns.
  - Added `detail::PreserveSystemErrors` ([`include/aotffi/detail/system_errors.h`](./include/aotffi/detail/system_errors.h))
    so `errno` and Windows `GetLastError()` are preserved across large-scratch heap allocations
    and callback teardown/OOM paths.
  - Added explicit CMake build errors for unsupported big-endian targets, MinGW on Windows,
    and CMake `< 3.26` on Windows ARM64 (`ASM_MARMASM`).
