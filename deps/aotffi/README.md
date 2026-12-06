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

## CMake Integration

Embed `aotffi` as a subdirectory:

```cmake
add_subdirectory(deps/aotffi)
target_link_libraries(my_target PRIVATE aotffi::aotffi)
```

`aotffi` is versioned independently of `node-ctypes`. In C++, include `<aotffi/aotffi.h>` and call `aotffi::GetVersion()` for the linked library's `major.minor.patch` string (a `std::string_view` backed by static storage). At configure time, use `get_target_property(version aotffi::aotffi VERSION)`. Both read the version declared by `project(aotffi VERSION ...)` in [CMakeLists.txt](CMakeLists.txt).

For Control Flow Guard on Windows, compile **and link the final consumer** with `/guard:cf`. The static library supplies the callback targets; the final link builds the PE guard table.

Windows ARM64 with MSVC requires **CMake 3.26 or newer** for `ASM_MARMASM`. The project minimum remains 3.15 on other targets.

Execution requires a little-endian target; Windows requires an MSVC-compatible toolchain (not MinGW). Each shared object embedding the static library has its own callback pool. On AArch64 ELF the assembly advertises BTI; it also advertises GCS when the assembly compiler defines `__ARM_FEATURE_GCS_DEFAULT` as `1`. To request both on supporting toolchains, use `-mbranch-protection=bti+gcs` for C++ and preprocessed assembly. Check the final binary: its properties depend on all linked objects.

### Build Options

- `AOTFFI_MAX_CALLBACKS` (default `4096`, range `1..65535`): number of static 16-byte callback trampoline stubs compiled into `.text`.
- `AOTFFI_ARCHITECTURE` (optional: `x86_64`, `amd64`, `aarch64`, `arm64`): explicit cross-compilation target override.
- `AOTFFI_BUILD_TESTS` (`ON` when `aotffi` is the top-level CMake project, `OFF` when added via `add_subdirectory`): builds the standalone CTest suite.

## Minimal Usage Examples

Include `<aotffi/aotffi.h>` to access the full C++20 API.

### 1. Forward Call (`ClassifyCall` + `ExecuteCall`)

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

Passing `nullptr` for `ret` to `ExecuteCall` executes the function and discards its result. If the ABI requires a hidden result pointer, aotffi supplies aligned temporary storage. A non-null `ret` must point to writable storage of the required size and alignment.

### 2. Direct-Frame Fast Path (`InitDirectFrame` + `DirectAt` + `InvokeDirectFrame`)

For scalar/pointer signatures (`<= 32` arguments, host ABI), `CanDirectFrame()` enables writing 64-bit integer words or `float`/`double` values straight into `DirectCallFrame` offsets without building a `void**` array (`ret` must provide at least 8 bytes for non-`void` returns; narrow integral returns are sign/zero-extended into `aotffi::AbiWord` identically to `ExecuteCall`):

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

### 3. Variadic Call (`named_args` + `is_variadic = true`)

Pass the full per-call argument list and set `named_args` to the count of fixed parameters preceding `...`. Only the anonymous tail must already use C's default argument promotions, both in the descriptors and in the actual storage: pass `double` for `float`, and a promoted integer for `bool`, `char`, and integer types narrower than `int` on the target ABI. `ClassifyCall` rejects unpromoted tail descriptors rather than reading the wrong width. Named parameters and aggregate members keep their original types.

On Windows ARM64 a genuine variadic call follows MSVC's contiguous argument slots:
an ordinary two-word aggregate may start in `x7` and finish on the stack. A fixed
signature, or a composite requiring an even register pair, does not split there.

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

### 4. By-Value Structs, Unions & Fixed Arrays (`StructLayout` + `ArrayLayout`)

Build composite layouts dynamically with `StructLayout` (supporting unions via `StructLayout(true)`, over-alignment via `SetMinimumAlignment`, and packed/unaligned memory classification via `SetMemoryClass`). Adding a nested layout freezes it. Move the owning `shared_ptr` if necessary, not the descriptor: layouts have stable identities and cannot be move-constructed or reassigned.

For a packed member, pass its effective alignment as the last argument to
`AddField(type, nested, alignment)` or `AddArrayField(array, alignment)`.
This changes storage alignment without replacing a floating-point member by
bytes. A successful array construction freezes its element even at length zero;
a rejected construction leaves it unchanged.

```cpp
#include <cassert>
#include <cstdint>
#include <memory>
#include <aotffi/aotffi.h>

struct SamplePacket {
  int32_t id;
  float lanes[2];
};

extern "C" SamplePacket scale_packet(SamplePacket pkt, float gain) {
  pkt.id += 1;
  pkt.lanes[0] *= gain;
  pkt.lanes[1] *= gain;
  return pkt;
}

void example_aggregates() {
  auto lanes = std::make_shared<aotffi::ArrayLayout>(aotffi::TypeKind::kFloat, 2);
  auto packet_layout = std::make_shared<aotffi::StructLayout>(/*is_union=*/false);
  packet_layout->AddField(aotffi::TypeKind::kInt32);
  packet_layout->AddArrayField(lanes);
  packet_layout->Finalize();

  const aotffi::TypeDesc pkt_desc{
    .type = aotffi::TypeKind::kStruct,
    .struct_info = packet_layout.get(),
  };
  const aotffi::TypeDesc args[] = {pkt_desc, {.type = aotffi::TypeKind::kFloat}};

  aotffi::CallSignature sig;
  const bool ok = aotffi::ClassifyCall(pkt_desc, args, /*named_args=*/2, /*is_variadic=*/false, sig);
  assert(ok);

  SamplePacket in{.id = 9, .lanes = {1.5f, -2.0f}};
  float gain = 2.0f;
  void* arg_ptrs[] = {&in, &gain};
  SamplePacket out{};

  aotffi::ExecuteCall(sig, reinterpret_cast<void*>(&scale_packet), &out, arg_ptrs);
  assert(out.id == 10 && out.lanes[0] == 3.0f && out.lanes[1] == -4.0f);
}
```

### 5. Static Native Callback (`AllocateCallbackSlot` + `ActivateCallbackSlot`)

Bind a C++ callback to a precompiled `.text` trampoline pointer (`code_ptr`). `SlotHandle` automatically retires and recycles the slot when destroyed; uncaught C++ exceptions inside `handler` are isolated before crossing the C ABI boundary and reported to `on_error`:

```cpp
#include <cassert>
#include <cstdint>
#include <aotffi/aotffi.h>

void multiply_handler(void* ret, void** args, void* context) {
  const auto factor = *static_cast<const int32_t*>(context);
  const auto x = aotffi::LoadAs<int32_t>(args[0]);
  aotffi::StoreReturnWord(ret, x * factor);
}

void on_cb_error(void* /*context*/, const char* /*message*/) noexcept {}

void example_callback() {
  const aotffi::TypeDesc args[] = {{.type = aotffi::TypeKind::kInt32}};
  aotffi::CallbackSignature cb_sig;
  const bool classified = aotffi::ClassifyCallback(aotffi::TypeKind::kInt32, args, cb_sig);
  if (!classified) {
    return;
  }

  aotffi::SlotHandle slot;
  void* code_ptr = nullptr;
  if (!aotffi::AllocateCallbackSlot(slot, code_ptr)) {
    return;
  }

  int32_t factor = 6;
  const bool active = aotffi::ActivateCallbackSlot(slot, {
    .sig = std::move(cb_sig),
    .handler = &multiply_handler,
    .context = &factor,
    .on_error = &on_cb_error,
  });
  if (!active) {
    return;
  }

  auto fn = reinterpret_cast<int32_t (*)(int32_t)>(code_ptr);
  const int32_t result = fn(7);
  assert(result == 42);
}  // ~SlotHandle() retires and recycles the static trampoline slot
```

### 6. Multi-Threaded Callback with Weak-Pinned State (`weak_owner` + `require_weak_lock`)

When native worker threads may invoke `code_ptr` concurrently with teardown, own `SlotHandle` inside a `std::shared_ptr` state and set `require_weak_lock = true`. An **active** slot whose weak owner expired returns zero according to its registered result type. This does not extend the lifetime of a callback address: do not call a reserved slot before activation, or a retired slot after `reset()`. Unregister `code_ptr` on the native side before dropping `state`; the same address can be reused for a different callback once the last in-flight call returns.

```cpp
#include <atomic>
#include <cassert>
#include <cstdint>
#include <memory>
#include <thread>
#include <aotffi/aotffi.h>

struct SharedCallbackState {
  aotffi::SlotHandle slot;
  std::atomic<int32_t> bias{100};
};

void mt_handler(void* ret, void** args, void* context) {
  auto* state = static_cast<SharedCallbackState*>(context);
  const auto v = aotffi::LoadAs<int32_t>(args[0]);
  aotffi::StoreReturnWord(ret, v + state->bias.load(std::memory_order_relaxed));
}

void example_threadsafe_callback() {
  const aotffi::TypeDesc args[] = {{.type = aotffi::TypeKind::kInt32}};
  aotffi::CallbackSignature cb_sig;
  if (!aotffi::ClassifyCallback(aotffi::TypeKind::kInt32, args, cb_sig)) {
    return;
  }

  auto state = std::make_shared<SharedCallbackState>();
  void* code_ptr = nullptr;
  if (!aotffi::AllocateCallbackSlot(state->slot, code_ptr)) {
    return;
  }
  const bool active = aotffi::ActivateCallbackSlot(state->slot, {
    .sig = std::move(cb_sig),
    .handler = &mt_handler,
    .context = state.get(),
    .weak_owner = state,
    .require_weak_lock = true,
  });
  if (!active) {
    return;
  }

  auto fn = reinterpret_cast<int32_t (*)(int32_t)>(code_ptr);
  int32_t worker_result = 0;
  std::thread worker([&] { worker_result = fn(23); });
  worker.join();
  assert(worker_result == 123);

  // After the native side unregisters `code_ptr`, release `state` to retire and recycle the slot.
  state.reset();
}
```

### 7. Cross-ABI Offline Classification (`AbiKind`)

`kSysV` represents the x86-64 System V family. For the special case of an
orphan `X87UP` in a `long double` union, Apple builds use the Darwin rule;
other builds use the ELF rule.

Pass an explicit `aotffi::AbiKind` to `ClassifyCall`, `ClassifyCallback`, or `StructLayout` to inspect register/stack placements and target data models (`LLP64` vs `LP64`) on any host machine. Signatures classified for a non-host ABI report `IsHostExecutable() == false`:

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

## Building & Running the Standalone Test Suite

From the repository root:

```bash
cmake -S deps/aotffi -B build-aotffi -DCMAKE_BUILD_TYPE=Release
cmake --build build-aotffi --config Release
ctest --test-dir build-aotffi -C Release --output-on-failure
```

The standalone test suite requires **no Node.js headers or external test framework**. Its five executables share a [runner](tests/test_runner.cc) and a [group and assertion interface](tests/test_runner.h). Run any executable without arguments to run all its groups, with `--list` to list them, or with one group name to run just that group. Unknown groups and extra arguments fail.

CTest keeps the existing 14 entries: four whole suites and ten independently selectable ABI matrix groups.

1. `aotffi_test_classify` — cross-ABI unit tests verifying `ClassifyCall`, `ClassifyCallback`, `PopulateCallFrame`, `ExtractReturnValue`, target data models, and `StructLayout` immutability across all five 64-bit ABIs (`kWin64`, `kSysV`, `kLinuxArm64`, `kAppleArm64`, `kWinArm64`).
2. `aotffi_test_calls` — live native forward-call execution against compiled C11 functions (`ExecuteCall` and `InvokeDirectFrame`, scalars, structs `1..4097` bytes, HFAs, over-aligned types, variadics, `errno` / `GetLastError()` preservation).
3. `aotffi_test_callbacks` — live C-to-C++ callback execution, over-aligned register/HFA reconstruction, `> 16`-argument heap dispatch, one-shot slot activation, `noexcept` exception/OOM isolation, slot exhaustion/recycling, and multi-threaded concurrent slot retirement stress tests.
4. `aotffi_test_cfg_consumer` — C++ consumer target verifying `PUBLIC cxx_std_20` propagation, the linked library version against the CMake target, and Windows Control Flow Guard (`/guard:cf`) indirect-call and callback-stub validation.
5. `aotffi_test_matrix` — deterministic ABI contracts. The [C11 fixture](tests/matrix_fixture.c) is compiled separately from the [C++ driver](tests/test_abi_matrix.cc). Fixed calls are compared to ordinary typed calls, and C drivers invoke the actual callback stubs; a round trip through two FFI paths is not the reference.

| CTest group | What it checks |
|---|---|
| `scalar`, `fixed` | Integer return extension, platform aliases, pointer identity, signed zero, non-finite values and void side effects; zero-argument calls (including hidden return buffers) and 15 mixed prototypes spanning the register banks and the 16/17 and 32/33 boundaries. |
| `bytes`, `hfa` | By-value copies and returns, untouched result guards, seven preceding FP arguments, 1–5 floating lanes, packed arrays, and byte aggregates around 8, 16, 32 and 1024 bytes. |
| `mixed`, `layout` | Opposite GP/SSE field orders after each register bank is exhausted; shared nested union contributions at different offsets. |
| `variadic`, `var-aggregates` | Real C `va_arg` callees, two different named prefixes, both scalar register banks, and 8/9/15/16/17-byte aggregates with 6, 7 or 8 leading GP slots on Windows ARM64. |
| `plans`, `lifetime` | Invalid descriptors and recovery across five ABI models; moved plans, expired weak owners, reentrant callbacks and non-recycling until the **last** concurrent caller exits. The lifetime test uses latches, not sleeps, and works with a one-slot pool. |

For example, `ctest --test-dir build-aotffi -C Release -R "matrix[.]var-aggregates" --output-on-failure` selects the variadic aggregate boundary tests. To isolate a callback test directly, run `aotffi_test_callbacks --list`, then `aotffi_test_callbacks concurrent-retirement` from the directory containing the executables. Only the host ABI is executed; cross-ABI checks inspect plans and frames without calling foreign-ABI functions.

To add a group, write a `void Test...()` function and add its name and function to the suite's `groups` table. For a matrix group, also register its name in [CTest](tests/CMakeLists.txt) so it runs in its own process. Use `AOTFFI_CHECK` (active in Release, including inside callbacks). Parameterized tests can call `test::BeginCase(name)` and `test::SetSample(index)` to include the case and input in failures alongside the suite, group, file, line and expression. Keep C ABI reference functions in a separate C11 translation unit. The CFG consumer must link only `aotffi::aotffi`, inherit C++20 and keep `/guard:cf` on MSVC.

The classification suite also checks synthetic register and stack **images** for other ABIs, data-model conversions, and descriptor-only limits without allocating the represented payload. Calls and callbacks use real host-ABI callees.

Two forward-call groups use typed C calls as their reference. `aliased-value-copies` passes the same 33- or 4097-byte instance twice by value and once by pointer: the two parameters must be distinct copies, and only the explicit pointer may change the original. `variadic-long-double` checks two `va_arg(long double)` reads and the return value after 0, 6 or 9 integers and as many doubles, using the target's actual precision rather than comparing padding bytes.

On Linux with GCC or Clang, `dispatch-allocation-failure` fails the first and second callback-dispatch allocations separately, with and without an error hook. It checks `errno`, the return value, hook and handler counts, and a successful retry on the same slot. The allocation wrapper is linked only into that test executable.

### Measuring native line coverage

On Linux, use a **fresh standalone GCC build** and the matching `gcov`. From the repository root:

```bash
cmake -S deps/aotffi -B build-aotffi-cov -DCMAKE_BUILD_TYPE=Debug \
  -DCMAKE_CXX_FLAGS="--coverage -fprofile-update=atomic" \
  -DCMAKE_C_FLAGS="--coverage -fprofile-update=atomic" -DCMAKE_EXE_LINKER_FLAGS=--coverage
cmake --build build-aotffi-cov --parallel
ctest --test-dir build-aotffi-cov --output-on-failure
gcov -n build-aotffi-cov/CMakeFiles/aotffi.dir/src/classify.cc.gcno
```

Atomic counters are needed because callbacks execute concurrently. The final command reports coverage for the classifier translation unit and its headers, not for the whole backend or the assembly trampolines.

## License

MIT
