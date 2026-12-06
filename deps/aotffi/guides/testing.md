---
title: Testing and coverage
---

# Testing and coverage

The standalone test suite in [`tests/`](../tests/) requires **no Node.js headers or external test framework**. Its five executables share a lightweight runner ([`test_runner.cc`](../tests/test_runner.cc), [`test_runner.h`](../tests/test_runner.h)) and expose **14 CTest entries** (4 whole suites + 10 individually selectable ABI matrix groups).

## Building and running

From the repository root:

```bash
cmake -S deps/aotffi -B build-aotffi -DCMAKE_BUILD_TYPE=Release
cmake --build build-aotffi --config Release
ctest --test-dir build-aotffi -C Release --output-on-failure
```

Filter a specific matrix group with CTest `-R`:

```bash
ctest --test-dir build-aotffi -C Release -R "matrix[.]var-aggregates" --output-on-failure
```

Or invoke any test executable directly (`--list` shows all groups; pass one group name to isolate it; unknown groups and extra arguments fail):

```bash
./build-aotffi/tests/aotffi_test_callbacks --list
./build-aotffi/tests/aotffi_test_callbacks concurrent-retirement
```

## Test suites

1. `aotffi_test_classify` — cross-ABI unit tests verifying `ClassifyCall`, `ClassifyCallback`, `PopulateCallFrame`, `ExtractReturnValue`, target data models, synthetic register/stack images for non-host ABIs, descriptor-only limits, and `StructLayout` immutability across all five 64-bit ABIs.
2. `aotffi_test_calls` — live native forward-call execution against compiled C11 functions ([`c_fixture.c`](../tests/c_fixture.c)): `ExecuteCall` and `InvokeDirectFrame`, scalars, structs `1..4097` bytes, HFAs, over-aligned types, `aliased-value-copies` (33- and 4097-byte values passed twice by value and once by pointer), `variadic-long-double` (`va_arg(long double)` after 0, 6, or 9 integers/doubles), and `errno` / `GetLastError()` preservation.
3. `aotffi_test_callbacks` — live C-to-C++ callback execution, over-aligned register/HFA reconstruction, `> 16`-argument heap dispatch, one-shot slot activation, `noexcept` exception/OOM isolation (including Linux `dispatch-allocation-failure` injection), slot exhaustion/recycling, and latch-synchronized concurrent retirement.
4. `aotffi_test_cfg_consumer` — C++ consumer target verifying `PUBLIC cxx_std_20` propagation, `GetVersion()` against the CMake target `VERSION`, and Windows Control Flow Guard (`/guard:cf`) indirect-call and callback-stub validation.
5. `aotffi_test_matrix` — deterministic ABI contracts comparing FFI calls against ordinary typed C11 calls in [`matrix_fixture.c`](../tests/matrix_fixture.c) (and C drivers invoking the actual callback stubs):

| CTest group | What it checks |
| --- | --- |
| `scalar`, `fixed` | Integer return extension, platform aliases, pointer identity, signed zero, non-finite values and void side effects; zero-argument calls (including hidden return buffers) and 15 mixed prototypes spanning the register banks and the 16/17 and 32/33 boundaries. |
| `bytes`, `hfa` | By-value copies and returns, untouched result guards, seven preceding FP arguments, 1–5 floating lanes, packed arrays, and byte aggregates around 8, 16, 32 and 1024 bytes. |
| `mixed`, `layout` | Opposite GP/SSE field orders after each register bank is exhausted; shared nested union contributions at different offsets. |
| `variadic`, `var-aggregates` | Real C `va_arg` callees, two different named prefixes, both scalar register banks, and 8/9/15/16/17-byte aggregates with 6, 7 or 8 leading GP slots on Windows ARM64. |
| `plans`, `lifetime` | Invalid descriptors and recovery across five ABI models; moved plans, expired weak owners, reentrant callbacks and non-recycling until the **last** concurrent caller exits (using latches, not sleeps, even with a one-slot pool). |

Only the host ABI is executed; cross-ABI checks inspect plans and frames without calling foreign-ABI functions.

## Adding a test group

1. Write a `void Test...()` function using `AOTFFI_CHECK(...)` (active in Release builds and inside callbacks). For parameterized loops, call `test::BeginCase(name)` and `test::SetSample(index)` so failures report the exact case and sample.
2. Register the group in the suite's `groups` table (and in [`tests/CMakeLists.txt`](../tests/CMakeLists.txt) for new matrix groups so CTest runs it in its own process).
3. Keep C ABI reference callees in a separate C11 translation unit (`c_fixture.c` or `matrix_fixture.c`). The CFG consumer must link only `aotffi::aotffi`, inherit C++20, and keep `/guard:cf` on MSVC.

## Native line coverage (Linux GCC)

On Linux, use a **fresh standalone GCC build** and the matching `gcov`. From the repository root:

```bash
cmake -S deps/aotffi -B build-aotffi-cov -DCMAKE_BUILD_TYPE=Debug \
  -DCMAKE_CXX_FLAGS="--coverage -fprofile-update=atomic" \
  -DCMAKE_C_FLAGS="--coverage -fprofile-update=atomic" \
  -DCMAKE_EXE_LINKER_FLAGS=--coverage
cmake --build build-aotffi-cov --parallel
ctest --test-dir build-aotffi-cov --output-on-failure
gcov -n build-aotffi-cov/CMakeFiles/aotffi.dir/src/classify.cc.gcno
```

Atomic counters (`-fprofile-update=atomic`) are required because callbacks execute concurrently. The final command reports coverage for the classifier translation unit and its headers, not for the whole backend or the assembly trampolines.
