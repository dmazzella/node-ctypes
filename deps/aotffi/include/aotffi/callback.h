#pragma once

#include <cstdint>
#include <memory>
#include <utility>

#include "aotffi/classify.h"

namespace aotffi {

using CallbackHandler = void (*)(void* ret, void** args, void* context);
using NoexceptCallbackHandler = void (*)(void* ret, void** args, void* context) noexcept;
using CallbackErrorHook = void (*)(void* context, const char* message) noexcept;

class SlotHandle {
 public:
  static constexpr uint32_t kInvalidSlot = UINT32_MAX;

  SlotHandle() noexcept = default;
  ~SlotHandle() noexcept;

  SlotHandle(const SlotHandle&) = delete;
  SlotHandle& operator=(const SlotHandle&) = delete;
  SlotHandle(SlotHandle&& other) noexcept : slot_(std::exchange(other.slot_, kInvalidSlot)) {}
  SlotHandle& operator=(SlotHandle&& other) noexcept;

  void reset() noexcept;
  [[nodiscard]] uint32_t get() const noexcept { return slot_; }
  [[nodiscard]] explicit operator bool() const noexcept { return slot_ != kInvalidSlot; }
  [[nodiscard]] void* code_ptr() const noexcept;

 private:
  friend bool AllocateCallbackSlot(SlotHandle& out_handle, void*& out_code_ptr) noexcept;

  explicit SlotHandle(uint32_t slot) noexcept : slot_(slot) {}
  void adopt(uint32_t next) noexcept;

  uint32_t slot_ = kInvalidSlot;
};

struct CallbackSlotConfig {
  CallbackSignature sig{};
  CallbackHandler handler = nullptr;
  void* context = nullptr;
  std::shared_ptr<void> strong_owner{};
  std::weak_ptr<void> weak_owner{};
  bool require_weak_lock = false;
  CallbackErrorHook on_error = nullptr;
};

struct CallbackPoolStats {
  size_t capacity = 0;
  size_t active = 0;
  size_t reserved = 0;
  size_t retiring = 0;
  size_t in_flight = 0;
  size_t free = 0;
};

[[nodiscard]] bool AllocateCallbackSlot(SlotHandle& out_handle, void*& out_code_ptr) noexcept;
[[nodiscard]] bool ActivateCallbackSlot(const SlotHandle& handle, CallbackSlotConfig config);
[[nodiscard]] bool ActivateCallbackSlot(const SlotHandle& handle,
                                        CallbackSlotConfig config,
                                        NoexceptCallbackHandler noexcept_handler);
[[nodiscard]] CallbackPoolStats GetCallbackPoolStats() noexcept;

[[nodiscard]] inline bool CreateCallbackSlot(CallbackSlotConfig config, SlotHandle& out_handle, void*& out_code_ptr) {
  SlotHandle slot;
  void* code = nullptr;
  if (!AllocateCallbackSlot(slot, code)) {
    return false;
  }
  if (!ActivateCallbackSlot(slot, std::move(config))) {
    return false;
  }
  out_handle = std::move(slot);
  out_code_ptr = code;
  return true;
}

[[nodiscard]] inline bool CreateCallbackSlot(CallbackSlotConfig config,
                                             NoexceptCallbackHandler noexcept_handler,
                                             SlotHandle& out_handle,
                                             void*& out_code_ptr) {
  SlotHandle slot;
  void* code = nullptr;
  if (!AllocateCallbackSlot(slot, code)) {
    return false;
  }
  if (!ActivateCallbackSlot(slot, std::move(config), noexcept_handler)) {
    return false;
  }
  out_handle = std::move(slot);
  out_code_ptr = code;
  return true;
}

}  // namespace aotffi
