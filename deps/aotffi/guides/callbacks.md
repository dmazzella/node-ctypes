---
title: Callbacks
---

# Callbacks

Callbacks expose a C++ handler as a plain C function pointer (`code_ptr`) backed by a precompiled `.text` stub in `aotffi_cb_table`. All callback APIs live in [`include/aotffi/callback.h`](../include/aotffi/callback.h).

## Static trampoline pool

At build time, `aotffi` compiles `AOTFFI_MAX_CALLBACKS` (default `4096`, range `1..65535`) 16-byte stubs into `.text`. When C invokes a stub, it loads its constant slot index and jumps to `aotffi_cb_entry`, which spills incoming argument registers (including `x8` on AArch64) into a 288-byte `CallbackFrame` on the stack and calls `aotffi_cb_dispatch(slot_index, &frame)`.

Because every stub lives in read-only `.text`, callbacks require no JIT pages and work under `W^X`, Windows CFG, Intel CET, and ARM64 BTI.

## Slot lifecycle (`SlotHandle`)

1. **Classify**: `ClassifyCallback(ret_desc, arg_descs, cb_sig)` (or `ClassifyCallbackStatus(...)` for diagnostic `ClassifyStatus`). Supports `kVoid`, all scalar types, and by-value aggregates (`Struct`, `Union`, `Array`, HFA, SysV mixed GP/SSE, and hidden `sret` pointers in `gp[0]` on x64 or `x8` on ARM64). The legacy `ClassifyCallback(TypeKind, ...)` overload remains available for scalar returns.
2. **Allocate**: `AllocateCallbackSlot(slot, code_ptr)` reserves a free slot and returns its function pointer. Returns `false` if the pool is exhausted.
3. **Activate (one-shot)**: `ActivateCallbackSlot(slot, config)` publishes `CallbackSlotConfig`. A reserved slot can only be activated once; activating an invalid or already-active slot returns `false`.
4. **Retire**: `slot.reset()` or `~SlotHandle()` retires the slot. If no native thread is currently executing inside that slot (`in_flight == 0`), it is recycled immediately; otherwise the **last** exiting thread destroys `config` and returns the slot to the free list.

### Example: static native callback

Uncaught C++ exceptions inside `handler` are isolated before crossing the C ABI boundary and reported to `on_error`:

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
  if (!aotffi::ClassifyCallback(aotffi::TypeKind::kInt32, args, cb_sig)) {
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

## Multithreaded ownership (`strong_owner` and `weak_owner`)

`CallbackSlotConfig` provides two ownership mechanisms for host state accessed from `handler`:

- **`strong_owner`**: retains a `std::shared_ptr<void>` while the slot is active or has in-flight calls. Avoid reference cycles by not storing `SlotHandle` inside `strong_owner` unless an explicit teardown calls `slot.reset()`.
- **`weak_owner` + `require_weak_lock = true`**: designed for hosts where `SlotHandle` lives inside a `std::shared_ptr<State>`. An **active** slot whose weak owner expired returns zero according to its registered result type without touching `context`.

**Important**: `weak_owner` does **not** extend the lifetime of a callback address: do not call a reserved slot before activation, or a retired slot after `reset()`. Always unregister `code_ptr` on the native side before dropping `state`; the same address can be reused for a different callback once the last in-flight call returns.

### Example: multithreaded callback with weak-pinned state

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

## Exception, OOM and system-error isolation

Register-returned aggregates use aligned local storage (up to four 16-byte SIMD registers), not a per-invocation heap allocation. Indirect results are written to the caller's return buffer.

C++ exceptions must never unwind across a C ABI frame:
- `handler` executes inside a `try { ... } catch (...)` barrier inside `aotffi_cb_dispatch`.
- Uncaught exceptions or internal scratch allocation failures (`std::bad_alloc` for callbacks with `> 16` arguments) zero the return buffer, invoke `config.on_error(context, message)` (`noexcept`), and return cleanly to C.
- `detail::PreserveSystemErrors` preserves `errno` and Windows `GetLastError()` across teardown and error-handling paths.
- Call `aotffi::GetCallbackPoolStats()` (`capacity`, `active`, `reserved`, `retiring`, `in_flight`, `free`) to inspect slot pool utilization at runtime without affecting dispatch latency.
