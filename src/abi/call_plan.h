#pragma once

#include <aotffi/call.h>

#include <cstddef>
#include <cstdint>
#include <span>
#include <string_view>
#include <vector>

namespace ctypes::abi {

using FixedInvoker = void (*)(void* fn, void** args, void* ret);
inline constexpr size_t kMaxDirectArgs = 4;
inline constexpr size_t kMaxDirectAggregateSize = 64;

enum class DispatchPath : uint8_t {
  kUnprepared,
  kFixed,
  kDirectFrame,
  kGeneral,
};

struct CallPlan {
  aotffi::CallSignature signature;
  FixedInvoker fixed = nullptr;

  [[nodiscard]] bool Prepare(aotffi::TypeDesc result, std::span<const aotffi::TypeDesc> args, size_t declared);
  void ResetKeepingCapacity() noexcept {
    fixed = nullptr;
    signature.ResetKeepingCapacity();
  }
  [[nodiscard]] constexpr DispatchPath Path() const noexcept {
    if (fixed != nullptr) {
      return DispatchPath::kFixed;
    }
    if (signature.CanDirectFrame()) {
      return DispatchPath::kDirectFrame;
    }
    if (signature.IsHostExecutable()) {
      return DispatchPath::kGeneral;
    }
    return DispatchPath::kUnprepared;
  }
  [[nodiscard]] constexpr std::string_view PathName() const noexcept {
    switch (Path()) {
      case DispatchPath::kFixed:
        return "fixed";
      case DispatchPath::kDirectFrame:
        return "direct_frame";
      case DispatchPath::kGeneral:
        return "general";
      case DispatchPath::kUnprepared:
      default:
        return "unprepared";
    }
  }
  [[nodiscard]] AOTFFI_ALWAYS_INLINE bool NeedsExternalScratch(const void* ret) const noexcept {
    return fixed == nullptr &&
           aotffi::GetCallScratchRequirement(signature, ret).bytes > aotffi::kInlineCallScratchBytes;
  }
  [[nodiscard]] AOTFFI_NOINLINE std::span<uint8_t> PrepareScratchSlow(const void* ret,
                                                                      std::vector<uint8_t>& storage) const {
    const aotffi::CallScratchRequirement req = aotffi::GetCallScratchRequirement(signature, ret);
    const size_t needed = req.bytes + (req.alignment > 1 ? req.alignment - 1 : 0);
    if (storage.size() < needed) {
      storage.resize(needed);
    }
    return storage;
  }
  AOTFFI_ALWAYS_INLINE void Invoke(void* fn, void* ret, void** args) const {
    if (fixed) [[likely]] {
      fixed(fn, args, ret);
    } else {
      aotffi::ExecuteCall(signature, fn, ret, args);
    }
  }
  AOTFFI_NOINLINE void InvokeWithScratch(void* fn, void* ret, void** args, std::span<uint8_t> scratch) const {
    aotffi::ExecuteCall(signature, fn, ret, args, scratch);
  }
};

}  // namespace ctypes::abi
