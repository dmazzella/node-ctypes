---
title: Forward calls
---

# Forward calls

Forward calls split into two phases: **classification** (`ClassifyCall` in [`classify.h`](../include/aotffi/classify.h)) and **execution** (`ExecuteCall` or `InvokeDirectFrame` in [`call.h`](../include/aotffi/call.h)).

## Standard path: `ClassifyCall` + `ExecuteCall`

Classify a C signature once and invoke any matching function pointer via `void**` argument slots. Narrow integer returns (`< 64` bits) write a sign/zero-extended 64-bit `aotffi::AbiWord` into `ret`:

```cpp
#include <cassert>
#include <cstdint>
#include <aotffi/aotffi.h>

extern "C" int32_t add_scaled(int32_t base, double factor) {
  return base + static_cast<int32_t>(factor * 10.0);
}

void example_forward_call() {
  const aotffi::TypeDesc args[] = {
    {.type = aotffi::TypeKind::kInt32},
    {.type = aotffi::TypeKind::kDouble},
  };

  aotffi::CallSignature sig;
  const bool ok = aotffi::ClassifyCall(
    {.type = aotffi::TypeKind::kInt32}, args, /*named_args=*/2, /*is_variadic=*/false, sig);
  assert(ok);

  int32_t a = 10;
  double b = 2.5;
  void* arg_ptrs[] = {&a, &b};
  aotffi::AbiWord ret = 0;  // 8-byte return slot for integral returns

  aotffi::ExecuteCall(sig, reinterpret_cast<void*>(&add_scaled), &ret, arg_ptrs);
  assert(static_cast<aotffi::SignedAbiWord>(ret) == 35);
}
```

### Buffer and error rules

- `CallSignature` is immutable during execution and safe to share concurrently across threads.
- For diagnostic error reporting, use `ClassifyCallStatus(...)` (returns `aotffi::ClassifyStatus` — e.g. `kInvalidAbi`, `kUnpromotedVariadicArg`, `kInvalidVariadicCount`, `kLayoutOverflow`) together with `ClassifyStatusMessage(status)`.
- `args[i]` points to the storage of argument `i`. By-value aggregates requiring indirect caller copies are copied into aligned private scratch space before the call, so callee mutations never alias the caller's object.
- `ret` must point to writable storage of the required size and alignment (`ReturnStorageSize` for scalars, `GetSize()` / `GetAlignment()` for aggregates).
- Passing `ret == nullptr` executes the function and discards its result. If the ABI requires a hidden result pointer (`kSretGp0` or `kSretX8`), `ExecuteCall` supplies aligned temporary storage automatically.
- **Scratch & system errors**: calls whose stack image + indirect copies + discarded `sret` storage fit in `kInlineCallScratchBytes` (`1024`) bytes run on stack scratch with zero heap allocations. Larger or over-aligned calls fall back to `ExecuteCallLargeScratch`, which uses `detail::PreserveSystemErrors` so `errno` and Windows `GetLastError()` are preserved across the temporary heap allocation.
- **Caller-supplied reusable scratch**: callers invoking large or over-aligned signatures repeatedly can query `GetCallScratchRequirement(sig, ret)` and pass a reusable `std::span<uint8_t>` to the 5-argument `ExecuteCall(sig, fn, ret, args, scratch)` overload (supplying at least `req.bytes + req.alignment` bytes when the buffer base is not already `req.alignment`-aligned). **Precondition**: `scratch` must be disjoint from `ret` and every argument buffer referenced by `args`.
- **Signature reuse & aggregate summaries**: `ClassifyCallStatus` and `ClassifyCallbackStatus` reuse existing `args` vector capacity via `ResetKeepingCapacity()` (retaining up to 64 elements by default) while leaving the signature non-executable on any error. Consumers needing standalone aggregate ABI summaries (HFA / SysV eightbytes / Win64 / memory) can call `SummarizeAggregate(TypeDesc, AbiKind)`.

## Fast path: `DirectCallFrame`

For scalar/pointer/string/wide-string signatures (`<= 32` arguments, host ABI, including `TypeKind::kWString`), `CanDirectFrame()` enables writing 64-bit integer words or `float`/`double` values straight into `DirectCallFrame` offsets without building a `void**` array (`ret` must provide at least 8 bytes for non-`void` returns; narrow integral returns are sign/zero-extended into `aotffi::AbiWord` identically to `ExecuteCall`):

```cpp
#include <cassert>
#include <cstdint>
#include <cstring>
#include <aotffi/aotffi.h>

extern "C" double fma_i32_f64(int32_t count, double unit, double bias) {
  return static_cast<double>(count) * unit + bias;
}

void example_direct_frame() {
  const aotffi::TypeDesc args[] = {
    {.type = aotffi::TypeKind::kInt32},
    {.type = aotffi::TypeKind::kDouble},
    {.type = aotffi::TypeKind::kDouble},
  };

  aotffi::CallSignature sig;
  const bool ok = aotffi::ClassifyCall(
    {.type = aotffi::TypeKind::kDouble}, args, /*named_args=*/3, /*is_variadic=*/false, sig);
  assert(ok && sig.CanDirectFrame());

  aotffi::DirectCallFrame df;
  aotffi::InitDirectFrame(sig, df);

  const int32_t raw_count = -4;
  const uint64_t count_word = aotffi::ExtendScalarToGpWord(aotffi::TypeKind::kInt32, &raw_count);
  const double unit = 1.5;
  const double bias = 10.0;

  std::memcpy(sig.DirectAt(df, 0), &count_word, sizeof(count_word));
  std::memcpy(sig.DirectAt(df, 1), &unit, sizeof(unit));
  std::memcpy(sig.DirectAt(df, 2), &bias, sizeof(bias));

  double ret = 0.0;  // 8-byte return buffer required by InvokeDirectFrame
  aotffi::InvokeDirectFrame(sig, df, reinterpret_cast<void*>(&fma_i32_f64), &ret);
  assert(ret == 4.0);
}
```

- `InvokeDirectFrame` is `noexcept` and never allocates on the heap.
- On Windows x64 variadic calls, `InvokeDirectFrame` mirrors `fp[0..3]` to `gp[0..3]` automatically via `sig.direct.win64_fp_mask`.

## Variadic calls

Pass the full per-call argument list and set `named_args` to the count of fixed parameters preceding `...`, with `is_variadic = true`:

- **Default argument promotions**: only the anonymous tail (`i >= named_args`) must already use C's default argument promotions, both in the descriptors and in the actual storage (`double` for `float`; a promoted integer for `bool`, `char`, and integer types narrower than `int`). `ClassifyCall` rejects unpromoted tail descriptors rather than reading the wrong width. Named parameters and aggregate members keep their original types.
- **Per-ABI variadic behavior**:
  - `kSysV`: sets `kFlagSysVVarargs` and populates `AL` from `sig.sse_count`.
  - `kWin64`: floating-point arguments in slots `0..3` are duplicated into both `XMMn` and the paired GP register (`dual_win64_gp`).
  - `kAppleArm64`: anonymous variadic arguments are placed on the stack in 8-byte slots.
  - `kLinuxArm64`: anonymous variadic arguments continue using GP/FP registers per AAPCS64.
  - `kWinArm64`: a genuine variadic call follows MSVC's contiguous argument slots — an ordinary two-word aggregate may start in `x7` and finish on the stack (`ArgKind::kSplitGpStack`). A fixed signature, or a composite requiring an even register pair, does not split there.

```cpp
#include <cassert>
#include <cstdio>
#include <cstring>
#include <aotffi/aotffi.h>

void example_variadic_call() {
  const aotffi::TypeDesc args[] = {
    {.type = aotffi::TypeKind::kPointer},  // char* buf      (fixed #0)
    {.type = aotffi::TypeKind::kSizeT},    // size_t cap     (fixed #1)
    {.type = aotffi::TypeKind::kString},   // const char* fmt(fixed #2)
    {.type = aotffi::TypeKind::kInt32},    // variadic #0
    {.type = aotffi::TypeKind::kDouble},   // variadic #1
  };

  aotffi::CallSignature sig;
  const bool ok = aotffi::ClassifyCall(
    {.type = aotffi::TypeKind::kInt32}, args, /*named_args=*/3, /*is_variadic=*/true, sig);
  assert(ok);

  char buf[64]{};
  char* buf_ptr = buf;
  size_t cap = sizeof(buf);
  const char* fmt = "%d:%.1f";
  int32_t code = 7;
  double score = 9.5;
  void* arg_ptrs[] = {&buf_ptr, &cap, &fmt, &code, &score};
  aotffi::AbiWord written = 0;

  aotffi::ExecuteCall(sig, reinterpret_cast<void*>(&std::snprintf), &written, arg_ptrs);
  assert(static_cast<aotffi::SignedAbiWord>(written) == 5);
  assert(std::strcmp(buf, "7:9.5") == 0);
}
```
