#include "aotffi/callback.h"

#include <array>
#include <atomic>
#include <bit>
#include <cerrno>
#include <cstring>
#include <exception>
#include <mutex>
#include <vector>

#include "aotffi/detail/system_errors.h"

#if defined(_WIN32) && defined(_MSC_VER)
#include "aotffi_cb_stubs_cxx.inc"
#endif

namespace aotffi {

namespace {

constexpr uint64_t kSlotReservedBit = uint64_t{1} << 62;
constexpr uint64_t kSlotActiveBit = uint64_t{1} << 63;
constexpr uint64_t kSlotInFlightMask = kSlotReservedBit - 1;

struct SlotEntry {
  CallbackSignature sig;
  CallbackHandler handler = nullptr;
  NoexceptCallbackHandler noexcept_handler = nullptr;
  void* context = nullptr;
  std::shared_ptr<void> strong_owner;
  std::weak_ptr<void> weak_owner;
  CallbackErrorHook on_error = nullptr;
  uint32_t slot = SlotHandle::kInvalidSlot;
  int8_t fast_gp_argc = -1;
  bool require_weak_lock = false;
};

// Lock-free per-slot state machine:
// - 0: free (in free list or never allocated)
// - kSlotReservedBit: allocated by AllocateCallbackSlot, not yet activated
// - kSlotActiveBit | in_flight: published once by ActivateCallbackSlot; accepting C entries
// - in_flight (> 0, top bits clear): retired by SlotHandle::reset(), waiting for last C caller to exit
#if defined(_MSC_VER)
#pragma warning(push)
#pragma warning(disable : 4324)
#endif
struct alignas(64) SlotRecord {
  std::atomic<uint64_t> state{0};
  std::unique_ptr<SlotEntry> entry;
};
#if defined(_MSC_VER)
#pragma warning(pop)
#endif

std::array<SlotRecord, kMaxCallbacks> g_slots{};
std::mutex g_slot_mutex;
std::array<uint32_t, kMaxCallbacks> g_free_slots{};
size_t g_free_count = 0;
uint32_t g_next_fresh_slot = 0;

[[nodiscard]] uint32_t AcquireRawSlot() noexcept {
  std::scoped_lock lock(g_slot_mutex);
  uint32_t slot = SlotHandle::kInvalidSlot;
  if (g_free_count > 0) {
    slot = g_free_slots[--g_free_count];
  } else if (g_next_fresh_slot < kMaxCallbacks) {
    slot = g_next_fresh_slot++;
  } else {
    return SlotHandle::kInvalidSlot;
  }
  g_slots[slot].state.store(kSlotReservedBit, std::memory_order_release);
  return slot;
}

using detail::PreserveSystemErrors;

void CompleteRetiredSlot(uint32_t slot) noexcept {
  const PreserveSystemErrors saved;
  g_slots[slot].entry.reset();
  std::scoped_lock lock(g_slot_mutex);
  g_free_slots[g_free_count++] = slot;
}

void RetireSlot(uint32_t slot) noexcept {
  if (slot >= kMaxCallbacks) {
    return;
  }
  SlotRecord& rec = g_slots[slot];
  uint64_t cur = rec.state.load(std::memory_order_acquire);
  for (;;) {
    if (cur == kSlotReservedBit) {
      if (rec.state.compare_exchange_weak(cur, 0, std::memory_order_acq_rel, std::memory_order_acquire)) {
        CompleteRetiredSlot(slot);
        return;
      }
      continue;
    }
    if ((cur & kSlotActiveBit) == 0) {
      // Already retired or never owned.
      return;
    }
    const uint64_t next = cur & kSlotInFlightMask;
    if (rec.state.compare_exchange_weak(cur, next, std::memory_order_acq_rel, std::memory_order_acquire)) {
      if (next == 0) {
        CompleteRetiredSlot(slot);
      }
      return;
    }
  }
}

constexpr size_t AlignUp16(size_t n) noexcept {
  return (n + 15) & ~size_t{15};
}

void FillCallbackArgPointers(const CallbackSignature& sig,
                             CallbackFrame* frame,
                             void** arg_ptrs,
                             void* scratch_ptr,
                             size_t scratch_rem,
                             uint64_t& dummy_zero) noexcept {
  const auto alloc_aligned = [&](size_t align, size_t size) noexcept -> uint8_t* {
    const size_t eff_align = std::max<size_t>(align, 16);
    const size_t alloc_size = AlignUp16(std::max<size_t>(size, 1));
    void* p = std::align(eff_align, alloc_size, scratch_ptr, scratch_rem);
    auto* const dst = static_cast<uint8_t*>(p);
    scratch_ptr = dst + alloc_size;
    scratch_rem -= alloc_size;
    return dst;
  };

  const size_t argc = sig.args.size();
  for (size_t i = 0; i < argc; ++i) {
    const ArgPlacement& op = sig.args[i];
    const size_t req_align = std::bit_ceil(std::max<size_t>(op.align, 1));
    switch (op.kind) {
      case ArgKind::kIgnore:
        arg_ptrs[i] = &dummy_zero;
        break;
      case ArgKind::kScalarGp:
        arg_ptrs[i] = &frame->gp[op.reg0];
        break;
      case ArgKind::kSmallStructGp: {
        const void* src = &frame->gp[op.reg0];
        if ((reinterpret_cast<uintptr_t>(src) & (req_align - 1u)) != 0) {
          uint8_t* buf = alloc_aligned(req_align, op.size);
          std::memcpy(buf, src, op.size);
          arg_ptrs[i] = buf;
        } else {
          arg_ptrs[i] = const_cast<void*>(src);
        }
        break;
      }
      case ArgKind::kScalarFp:
        arg_ptrs[i] = frame->fp[op.reg0];
        break;
      case ArgKind::kStackScalarExt:
        arg_ptrs[i] = const_cast<uint8_t*>(frame->caller_stack + op.stack_offset);
        break;
      case ArgKind::kStackBytes: {
        const uint8_t* src = frame->caller_stack + op.stack_offset;
        if (req_align > 8 && (reinterpret_cast<uintptr_t>(src) & (req_align - 1u)) != 0) {
          uint8_t* buf = alloc_aligned(req_align, op.size);
          std::memcpy(buf, src, op.size);
          arg_ptrs[i] = buf;
        } else {
          arg_ptrs[i] = const_cast<uint8_t*>(src);
        }
        break;
      }
      case ArgKind::kIndirectReg: {
        void* ptr = reinterpret_cast<void*>(frame->gp[op.reg0]);
        arg_ptrs[i] = (ptr != nullptr) ? ptr : &dummy_zero;
        break;
      }
      case ArgKind::kIndirectStack: {
        void* ptr = LoadAs<void*>(frame->caller_stack + op.stack_offset);
        arg_ptrs[i] = (ptr != nullptr) ? ptr : &dummy_zero;
        break;
      }
      case ArgKind::kSplitGpStack: {
        uint8_t* buf = alloc_aligned(req_align, op.size);
        std::memcpy(buf, &frame->gp[op.reg0], sizeof(AbiWord));
        std::memcpy(buf + sizeof(AbiWord), frame->caller_stack + op.stack_offset, op.size - sizeof(AbiWord));
        arg_ptrs[i] = buf;
        break;
      }
      case ArgKind::kSysvMixedReg: {
        uint8_t* buf = alloc_aligned(req_align, op.size);
        std::memset(buf, 0, op.size);
        if (op.eb0 != EightbyteMode::kNone) {
          const size_t len0 = std::min<size_t>(op.size, 8);
          const void* src0 = (op.eb0 == EightbyteMode::kSse) ? static_cast<const void*>(frame->fp[op.reg0])
                                                             : static_cast<const void*>(&frame->gp[op.reg0]);
          std::memcpy(buf, src0, len0);
        }
        if (op.size > 8 && op.eb1 != EightbyteMode::kNone) {
          const size_t len1 = op.size - 8;
          const void* src1 = (op.eb1 == EightbyteMode::kSse) ? static_cast<const void*>(frame->fp[op.reg1])
                                                             : static_cast<const void*>(&frame->gp[op.reg1]);
          std::memcpy(buf + 8, src1, len1);
        }
        arg_ptrs[i] = buf;
        break;
      }
      case ArgKind::kHfaReg: {
        uint8_t* buf = alloc_aligned(req_align, op.size);
        for (uint8_t e = 0; e < op.hfa_count; ++e) {
          const void* src = op.hfa_in_gp ? static_cast<const void*>(&frame->gp[op.reg0 + e])
                                         : static_cast<const void*>(frame->fp[op.reg0 + e]);
          std::memcpy(buf + static_cast<size_t>(e) * op.hfa_elem_size, src, op.hfa_elem_size);
        }
        arg_ptrs[i] = buf;
        break;
      }
    }
  }
}

void ZeroReturnStorage(void* ret_ptr, size_t zero_bytes) noexcept {
  if (ret_ptr != nullptr && zero_bytes > 0) {
    std::memset(ret_ptr, 0, zero_bytes);
  }
}

void FinalizeCompositeReturn(const ReturnPlacement& ret, CallbackFrame* frame, const uint8_t* agg_buf) noexcept {
  if (ret.kind == ReturnKind::kSysvMixed) {
    std::memset(frame->ret_bytes, 0, sizeof(frame->ret_bytes));
    std::memset(frame->ret_fp[0], 0, 32);
    const size_t len0 = std::min<size_t>(ret.size, 8);
    if (ret.eb0 == EightbyteMode::kSse) {
      std::memcpy(frame->ret_fp[ret.reg0], agg_buf, len0);
    } else if (ret.eb0 == EightbyteMode::kGp) {
      std::memcpy(frame->ret_bytes + static_cast<size_t>(ret.reg0) * 8, agg_buf, len0);
    }
    if (ret.size > 8 && ret.eb1 != EightbyteMode::kNone) {
      const size_t len1 = ret.size - 8;
      if (ret.eb1 == EightbyteMode::kSse) {
        std::memcpy(frame->ret_fp[ret.reg1], agg_buf + 8, len1);
      } else {
        std::memcpy(frame->ret_bytes + static_cast<size_t>(ret.reg1) * 8, agg_buf + 8, len1);
      }
    }
  } else if (ret.kind == ReturnKind::kAArch64Hfa) {
    std::memset(frame->ret_fp, 0, sizeof(frame->ret_fp));
    for (uint8_t e = 0; e < ret.hfa_count; ++e) {
      std::memcpy(frame->ret_fp[e], agg_buf + static_cast<size_t>(e) * ret.hfa_elem_size, ret.hfa_elem_size);
    }
  }
}

AOTFFI_NOINLINE void InvokeHandlerNoexcept(const SlotEntry* entry,
                                           void* ret_ptr,
                                           size_t zero_bytes,
                                           void** arg_ptrs) noexcept {
  detail::SystemErrorSnapshot saved;
  saved.Capture();
  try {
    entry->handler(ret_ptr, arg_ptrs, entry->context);
  } catch (const std::bad_alloc&) {
    ZeroReturnStorage(ret_ptr, zero_bytes);
    if (entry->on_error != nullptr) {
      entry->on_error(entry->context, "out of memory");
    }
    saved.Restore();
  } catch (const std::exception& e) {
    ZeroReturnStorage(ret_ptr, zero_bytes);
    if (entry->on_error != nullptr) {
      entry->on_error(entry->context, e.what());
    }
    saved.Restore();
  } catch (...) {
    ZeroReturnStorage(ret_ptr, zero_bytes);
    if (entry->on_error != nullptr) {
      entry->on_error(entry->context, "unhandled callback exception");
    }
    saved.Restore();
  }
}

AOTFFI_ALWAYS_INLINE void InvokeSlotHandler(const SlotEntry* entry,
                                            void* ret_ptr,
                                            size_t zero_bytes,
                                            void** arg_ptrs) noexcept {
  if (entry->noexcept_handler != nullptr) [[likely]] {
    entry->noexcept_handler(ret_ptr, arg_ptrs, entry->context);
    return;
  }
  InvokeHandlerNoexcept(entry, ret_ptr, zero_bytes, arg_ptrs);
}

AOTFFI_NOINLINE uint32_t DispatchCallbackHeap(const SlotEntry* entry,
                                              CallbackFrame* frame,
                                              void* ret_ptr,
                                              size_t zero_bytes,
                                              const uint8_t* agg_buf) noexcept {
  const CallbackSignature& sig = entry->sig;
  PreserveSystemErrors errors;
  try {
    std::vector<void*> heap_ptrs(sig.args.size(), nullptr);
    std::vector<uint8_t> heap_scratch;
    void* scratch_cursor = nullptr;
    size_t scratch_rem = 0;
    if (sig.scratch_bytes > 0) {
      const size_t align_req = std::max<size_t>(sig.max_scratch_align, 16);
      heap_scratch.assign(sig.scratch_bytes + align_req, 0);
      void* p = heap_scratch.data();
      size_t space = heap_scratch.size();
      scratch_cursor = std::align(align_req, sig.scratch_bytes, p, space);
      scratch_rem = space;
    }
    alignas(16) uint64_t dummy_zero = 0;
    FillCallbackArgPointers(sig, frame, heap_ptrs.data(), scratch_cursor, scratch_rem, dummy_zero);
    errors.Restore();
    InvokeSlotHandler(entry, ret_ptr, zero_bytes, heap_ptrs.data());
    errors.Capture();
    if (agg_buf != nullptr) [[unlikely]] {
      FinalizeCompositeReturn(sig.ret, frame, agg_buf);
    }
  } catch (...) {
    ZeroReturnStorage(ret_ptr, zero_bytes);
    if (agg_buf != nullptr) [[unlikely]] {
      FinalizeCompositeReturn(sig.ret, frame, agg_buf);
    }
    if (entry->on_error != nullptr) {
      errors.Restore();
      entry->on_error(entry->context, "out of memory");
    }
  }
  return static_cast<uint32_t>(sig.return_kind);
}

AOTFFI_NOINLINE uint32_t DispatchCallbackGeneralArgs(const SlotEntry* entry,
                                                     CallbackFrame* frame,
                                                     void* ret_ptr,
                                                     size_t zero_bytes,
                                                     const uint8_t* agg_ret_src) noexcept {
  const CallbackSignature& sig = entry->sig;
  static constexpr size_t kInlineArgPtrs = 16;
  static constexpr size_t kInlineScratchBytes = 256;
  if (sig.args.size() > kInlineArgPtrs || sig.scratch_bytes > kInlineScratchBytes || sig.max_scratch_align > 16)
    [[unlikely]] {
    return DispatchCallbackHeap(entry, frame, ret_ptr, zero_bytes, agg_ret_src);
  }

  void* inline_ptrs[kInlineArgPtrs];
  alignas(16) uint8_t inline_scratch[kInlineScratchBytes];
  alignas(16) uint64_t dummy_zero = 0;
  FillCallbackArgPointers(sig, frame, inline_ptrs, inline_scratch, kInlineScratchBytes, dummy_zero);
  InvokeSlotHandler(entry, ret_ptr, zero_bytes, inline_ptrs);
  if (agg_ret_src != nullptr) [[unlikely]] {
    FinalizeCompositeReturn(sig.ret, frame, agg_ret_src);
  }
  return static_cast<uint32_t>(sig.return_kind);
}

AOTFFI_NOINLINE uint32_t DispatchCallbackCompositeReturn(const SlotEntry* entry, CallbackFrame* frame) noexcept {
  const CallbackSignature& sig = entry->sig;
  // Un risultato in registri occupa al massimo quattro registri SIMD (<= 64 B, align <= 64 B).
  constexpr size_t kRegisterBytes = sizeof(CallbackFrame::ret_fp);
  alignas(16) uint8_t agg_raw[kRegisterBytes * 2];
  void* align_ptr = agg_raw;
  size_t align_space = sizeof(agg_raw);
  const size_t ret_align = std::max<size_t>(sig.ret.Alignment(), 16);
  auto* const agg_buf =
    static_cast<uint8_t*>(std::align(ret_align, std::max<size_t>(sig.ret.size, 1), align_ptr, align_space));
  std::memset(agg_buf, 0, sig.ret.size);

  if (entry->fast_gp_argc >= 0) {
    void* inline_ptrs[8];
    const auto argc = static_cast<size_t>(entry->fast_gp_argc);
    for (size_t i = 0; i < argc; ++i) {
      inline_ptrs[i] = &frame->gp[i];
    }
    InvokeSlotHandler(entry, agg_buf, sig.ret.size, inline_ptrs);
    FinalizeCompositeReturn(sig.ret, frame, agg_buf);
    return static_cast<uint32_t>(sig.return_kind);
  }
  return DispatchCallbackGeneralArgs(entry, frame, agg_buf, sig.ret.size, agg_buf);
}

[[nodiscard]] bool ActivateCallbackSlotImpl(const SlotHandle& handle,
                                            CallbackSlotConfig config,
                                            NoexceptCallbackHandler noexcept_handler) {
  const uint32_t slot = handle.get();
  const CallbackHandler effective_handler =
    noexcept_handler != nullptr ? static_cast<CallbackHandler>(noexcept_handler) : config.handler;
  if (!handle || slot >= kMaxCallbacks || effective_handler == nullptr || !config.sig.IsHostExecutable()) {
    return false;
  }
  if (noexcept_handler != nullptr && config.handler != nullptr &&
      config.handler != static_cast<CallbackHandler>(noexcept_handler)) {
    return false;
  }
  if (g_slots[slot].state.load(std::memory_order_acquire) != kSlotReservedBit) {
    return false;
  }
  auto entry = std::make_unique<SlotEntry>();
  entry->fast_gp_argc = config.sig.sequential_gp_args ? static_cast<int8_t>(config.sig.args.size()) : int8_t{-1};
  entry->sig = std::move(config.sig);
  entry->handler = effective_handler;
  entry->noexcept_handler = noexcept_handler;
  entry->context = config.context;
  entry->strong_owner = std::move(config.strong_owner);
  entry->weak_owner = std::move(config.weak_owner);
  entry->on_error = config.on_error;
  entry->slot = slot;
  entry->require_weak_lock = config.require_weak_lock;

  std::scoped_lock lock(g_slot_mutex);
  SlotRecord& rec = g_slots[slot];
  if (rec.state.load(std::memory_order_acquire) != kSlotReservedBit) {
    return false;
  }
  rec.entry = std::move(entry);
  uint64_t expected = kSlotReservedBit;
  if (!rec.state.compare_exchange_strong(expected, kSlotActiveBit, std::memory_order_release,
                                         std::memory_order_relaxed)) {
    rec.entry.reset();
    return false;
  }
  return true;
}

}  // namespace

SlotHandle::~SlotHandle() noexcept {
  reset();
}

SlotHandle& SlotHandle::operator=(SlotHandle&& other) noexcept {
  if (this != &other) {
    reset();
    slot_ = std::exchange(other.slot_, kInvalidSlot);
  }
  return *this;
}

void SlotHandle::reset() noexcept {
  adopt(kInvalidSlot);
}

void SlotHandle::adopt(uint32_t next) noexcept {
  const uint32_t prev = std::exchange(slot_, next);
  if (prev != kInvalidSlot) {
    RetireSlot(prev);
  }
}

void* SlotHandle::code_ptr() const noexcept {
  if (slot_ >= kMaxCallbacks) {
    return nullptr;
  }
#if defined(_WIN32) && defined(_MSC_VER)
  const auto call_anchor = &aotffi_call;
  (void)call_anchor;
  return reinterpret_cast<void*>(detail::kWinCfgCallbackStubs[slot_]);
#else
  return const_cast<void*>(
    static_cast<const void*>(aotffi_cb_table + static_cast<size_t>(slot_) * kCallbackStubStride));
#endif
}

bool AllocateCallbackSlot(SlotHandle& out_handle, void*& out_code_ptr) noexcept {
  const uint32_t slot = AcquireRawSlot();
  if (slot == SlotHandle::kInvalidSlot) {
    out_code_ptr = nullptr;
    return false;
  }
  out_handle.adopt(slot);
  out_code_ptr = out_handle.code_ptr();
  return true;
}

bool ActivateCallbackSlot(const SlotHandle& handle, CallbackSlotConfig config) {
  return ActivateCallbackSlotImpl(handle, std::move(config), nullptr);
}

bool ActivateCallbackSlot(const SlotHandle& handle,
                          CallbackSlotConfig config,
                          NoexceptCallbackHandler noexcept_handler) {
  if (noexcept_handler == nullptr) {
    return false;
  }
  return ActivateCallbackSlotImpl(handle, std::move(config), noexcept_handler);
}

CallbackPoolStats GetCallbackPoolStats() noexcept {
  CallbackPoolStats stats;
  stats.capacity = kMaxCallbacks;
  for (const SlotRecord& rec : g_slots) {
    const uint64_t s = rec.state.load(std::memory_order_acquire);
    if (s == 0) {
      ++stats.free;
    } else if (s == kSlotReservedBit) {
      ++stats.reserved;
    } else if ((s & kSlotActiveBit) != 0) {
      ++stats.active;
      stats.in_flight += static_cast<size_t>(s & kSlotInFlightMask);
    } else {
      ++stats.retiring;
      stats.in_flight += static_cast<size_t>(s & kSlotInFlightMask);
    }
  }
  return stats;
}

}  // namespace aotffi

extern "C" uint32_t aotffi_cb_dispatch(uint32_t slot_index, aotffi::CallbackFrame* frame) noexcept {
  using namespace aotffi;

  if (slot_index >= kMaxCallbacks || frame == nullptr) [[unlikely]] {
    return static_cast<uint32_t>(CbReturnKind::kVoid);
  }

  SlotRecord& rec = g_slots[slot_index];
  uint64_t cur = rec.state.load(std::memory_order_relaxed);
  for (;;) {
    if ((cur & kSlotActiveBit) == 0) [[unlikely]] {
      return static_cast<uint32_t>(CbReturnKind::kVoid);
    }
    if (rec.state.compare_exchange_weak(cur, cur + 1, std::memory_order_acquire, std::memory_order_relaxed))
      [[likely]] {
      break;
    }
  }

  struct SlotFlightGuard {
    SlotRecord& rec;
    uint32_t slot;
    std::shared_ptr<void> pinned;
    SlotFlightGuard(SlotRecord& r, uint32_t s) noexcept : rec(r), slot(s) {}
    ~SlotFlightGuard() noexcept {
      if (pinned) [[unlikely]] {
        // Il distruttore dell'ultimo owner può eseguire codice applicativo.
        const PreserveSystemErrors saved;
        pinned.reset();
      }
      const uint64_t prev = rec.state.fetch_sub(1, std::memory_order_acq_rel);
      if (prev == 1) [[unlikely]] {
        CompleteRetiredSlot(slot);
      }
    }
    SlotFlightGuard(const SlotFlightGuard&) = delete;
    SlotFlightGuard& operator=(const SlotFlightGuard&) = delete;
  } flight_guard{rec, slot_index};

  const SlotEntry* const entry = rec.entry.get();
  if (entry == nullptr || entry->handler == nullptr) [[unlikely]] {
    return static_cast<uint32_t>(CbReturnKind::kVoid);
  }

  const CallbackSignature& sig = entry->sig;
  const CbReturnKind ret_kind = sig.return_kind;

  if (entry->require_weak_lock) [[unlikely]] {
    flight_guard.pinned = entry->weak_owner.lock();
    if (!flight_guard.pinned) [[unlikely]] {
      if (sig.ret.IsIndirect()) {
        void* sret = (sig.ret.kind == ReturnKind::kSretGp0) ? reinterpret_cast<void*>(frame->gp[0])
                                                            : reinterpret_cast<void*>(frame->indirect_ret);
        if (sig.ret.kind == ReturnKind::kSretGp0) {
          std::memcpy(frame->ret_bytes, &sret, sizeof(sret));
        }
        ZeroReturnStorage(sret, sig.ret.size);
      } else {
        std::memset(frame->ret_bytes, 0, sizeof(frame->ret_bytes));
        if (sig.ret.kind == ReturnKind::kSysvMixed || sig.ret.kind == ReturnKind::kAArch64Hfa) {
          std::memset(frame->ret_fp, 0, sizeof(frame->ret_fp));
        }
      }
      return static_cast<uint32_t>(ret_kind);
    }
  }

  if (sig.ret.kind == ReturnKind::kSysvMixed || sig.ret.kind == ReturnKind::kAArch64Hfa) [[unlikely]] {
    return DispatchCallbackCompositeReturn(entry, frame);
  }

  void* ret_ptr = frame->ret_bytes;
  size_t zero_bytes = sizeof(frame->ret_bytes);
  if (sig.ret.IsIndirect()) [[unlikely]] {
    void* sret = (sig.ret.kind == ReturnKind::kSretGp0) ? reinterpret_cast<void*>(frame->gp[0])
                                                        : reinterpret_cast<void*>(frame->indirect_ret);
    if (sig.ret.kind == ReturnKind::kSretGp0) {
      std::memcpy(frame->ret_bytes, &sret, sizeof(sret));
    }
    ret_ptr = sret;
    zero_bytes = sig.ret.size;
  }

  if (entry->fast_gp_argc >= 0) [[likely]] {
    void* inline_ptrs[8];
    const auto argc = static_cast<size_t>(entry->fast_gp_argc);
#if defined(__clang__)
#pragma clang loop vectorize(disable)
#endif
    for (size_t i = 0; i < argc; ++i) {
      inline_ptrs[i] = &frame->gp[i];
    }
    InvokeSlotHandler(entry, ret_ptr, zero_bytes, inline_ptrs);
    return static_cast<uint32_t>(ret_kind);
  }

  return DispatchCallbackGeneralArgs(entry, frame, ret_ptr, zero_bytes, nullptr);
}
