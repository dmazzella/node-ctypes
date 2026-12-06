#pragma once

#include <aotffi/call.h>

#include <cstddef>
#include <span>

namespace ctypes::abi {

using FixedInvoker = void (*)(void* fn, void** args, void* ret);
inline constexpr size_t kMaxDirectArgs = 4;
inline constexpr size_t kMaxDirectAggregateSize = 64;

struct CallPlan {
  aotffi::CallSignature signature;
  FixedInvoker fixed = nullptr;

  [[nodiscard]] bool Prepare(aotffi::TypeDesc result, std::span<const aotffi::TypeDesc> args, size_t declared);
  AOTFFI_ALWAYS_INLINE void Invoke(void* fn, void* ret, void** args) const {
    if (fixed) [[likely]] {
      fixed(fn, args, ret);
    } else {
      aotffi::ExecuteCall(signature, fn, ret, args);
    }
  }
};

}  // namespace ctypes::abi
