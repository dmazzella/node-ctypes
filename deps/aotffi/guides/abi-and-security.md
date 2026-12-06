---
title: ABIs and security
---

# ABIs and security

## Fixed C++ ↔ Assembly frame contract

All four assembly trampolines (`src/asm/aot_*.{S,asm}`) read and write fixed byte offsets locked by `static_assert` in [`include/aotffi/frame.h`](../include/aotffi/frame.h):

| Struct | Size | Alignment | Key offsets |
| --- | --- | --- | --- |
| `CallFrame` | 320 B | 16 B | `gp[8]` @ `0`, `fp[8][16]` @ `64`, `stack_data` @ `192`, `stack_size` @ `200`, `indirect_ret` @ `208`, `flags` @ `216`, `sse_count` @ `220`, `ret_gp[2]` @ `224`, `ret_fp[4][16]` @ `240`, `stack_align` @ `304` |
| `DirectCallFrame` | 592 B | 16 B | `frame` @ `0`, `stack[272]` @ `320` |
| `CallbackFrame` | 288 B | 16 B | `gp[8]` @ `0`, `fp[8][16]` @ `64`, `caller_stack` @ `192`, `indirect_ret` @ `200`, `ret_bytes[16]` @ `208`, `ret_fp[4][16]` @ `224` |

## Platform calling convention summary

| Property | `kWin64` | `kSysV` | `kLinuxArm64` | `kAppleArm64` | `kWinArm64` |
| --- | --- | --- | --- | --- | --- |
| GP arg regs | 4 (`rcx,rdx,r8,r9`) | 6 (`rdi,rsi,rdx,rcx,r8,r9`) | 8 (`x0..x7`) | 8 (`x0..x7`) | 8 (`x0..x7`) |
| FP arg regs | 4 (`xmm0..xmm3`, shared slots) | 8 (`xmm0..xmm7`) | 8 (`v0..v7`) | 8 (`v0..v7`) | 8 (`v0..v7`) |
| Register aggregates | `1, 2, 4, 8 B` in GP | `<= 16 B` per eightbyte (`GP`/`SSE`/`NO_CLASS`) | `<= 16 B` in GP, or HFA (`1..4` floats/doubles/quads) in FP | Same as AAPCS64 (packed stack args `< 8 B`) | `<= 16 B` in GP, HFA in FP (`kSplitGpStack` for variadics) |
| Indirect return (`sret`) | Hidden `gp[0]` (`rcx`) | Hidden `gp[0]` (`rdi`) | `x8` (`indirect_ret`) | `x8` (`indirect_ret`) | `x8` (`indirect_ret`) |
| Shadow space | 32 B | None | None | None | None |

## Cross-ABI offline classification

Every classification and layout entry point (`StructLayout`, `ArrayLayout`, `ClassifyCall`, `ClassifyCallback`, `PopulateCallFrame`, `ExtractReturnValue`) accepts an optional `AbiKind` parameter defaulting to `kHostAbi`:

- Any host can classify signatures and inspect register/stack placements and target data models (`LLP64` vs `LP64`).
- Signatures classified for a non-host ABI report `IsHostExecutable() == false`, and `ExecuteCall` throws `std::logic_error` if invoked with one.
- `kSysV` represents the x86-64 System V family. For the special case of an orphan `X87UP` in a `long double` union, Apple builds use the Darwin rule and other builds use the ELF rule.
- For human-readable diagnostics, include the optional header [`<aotffi/format.h>`](../include/aotffi/format.h) and call `aotffi::FormatSignature(sig)` (works on both `CallSignature` and `CallbackSignature`, printing the ABI, return placement, register/stack assignments, and stack size).

### Example: inspecting Win64 vs SysV on any host

```cpp
#include <cassert>
#include <aotffi/aotffi.h>

void example_cross_abi() {
  const aotffi::TypeDesc args[] = {
    {.type = aotffi::TypeKind::kLong},
    {.type = aotffi::TypeKind::kDouble},
  };

  aotffi::CallSignature win64_sig;
  const bool ok_win = aotffi::ClassifyCall(
    {.type = aotffi::TypeKind::kVoid}, args, 2, false, win64_sig, aotffi::AbiKind::kWin64);
  assert(ok_win);
  // Win64 (LLP64): long is 4 bytes in RCX (gp[0]), double in XMM1 (fp[1])
  assert(win64_sig.args[0].size == 4 && win64_sig.args[0].reg0 == 0);
  assert(win64_sig.args[1].kind == aotffi::ArgKind::kScalarFp && win64_sig.args[1].reg0 == 1);

  aotffi::CallSignature sysv_sig;
  const bool ok_sysv = aotffi::ClassifyCall(
    {.type = aotffi::TypeKind::kVoid}, args, 2, false, sysv_sig, aotffi::AbiKind::kSysV);
  assert(ok_sysv);
  // SysV AMD64 (LP64): long is 8 bytes in RDI (gp[0]), double in XMM0 (fp[0])
  assert(sysv_sig.args[0].size == 8 && sysv_sig.args[0].reg0 == 0);
  assert(sysv_sig.args[1].kind == aotffi::ArgKind::kScalarFp && sysv_sig.args[1].reg0 == 0);
}
```

## Control-flow & symbol hardening

- **No JIT (`W^X`)**: `aotffi` never allocates writable+executable memory.
- **Windows Control Flow Guard (`/guard:cf`)**: CMake generates `aotffi_cb_stubs_cxx.inc` and `aotffi_cb_stubs_{win64,arm64}.inc` at configure time and compiles `aotffi`'s C++ sources with `/guard:cf` so every callback stub address is recorded in `.gfids$y`. Link the final consumer binary with `/guard:cf` to emit the PE Load Config guard table.
- **Intel CET (Linux x86-64)**: `aot_sysv_x64.S` emits `endbr64` on `aotffi_call` and every callback stub, plus `.note.gnu.property` (`GNU_PROPERTY_X86_FEATURE_1_IBT`), and CMake adds `-fcf-protection=branch`.
- **ARM64 BTI / GCS (Linux AArch64)**: `aot_aarch64_posix.S` emits `bti c` on indirect targets and advertises BTI (plus GCS when `__ARM_FEATURE_GCS_DEFAULT == 1`). Pass `-mbranch-protection=bti+gcs` to both C++ and ASM compilers when targeting GCS.
- **Hidden ELF visibility**: `CMakeLists.txt` sets `CXX_VISIBILITY_PRESET hidden` and `VISIBILITY_INLINES_HIDDEN ON`, public inline headers wrap definitions in `#pragma GCC visibility push(hidden)`, and assembly trampolines mark `aotffi_call`, `aotffi_cb_table`, and `aotffi_cb_dispatch` hidden. Check the final binary: its properties depend on all linked objects.
