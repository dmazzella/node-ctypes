#pragma once

#include "call_frame.h"

namespace ctypes::abi {

using FixedInvoker = void (*)(void* fn, void** args, void* ret);
inline constexpr size_t kMaxDirectArgs = 4;
inline constexpr size_t kMaxDirectAggregateSize = 64;

// Firma dichiarata: un invoker fisso oppure un frame per SimpleCall.
// In assenza di invoker fisso resta necessario il fallback libffi.
struct CallPlan {
  FixedInvoker fixed = nullptr;
  frame::Plan frame;
};

}  // namespace ctypes::abi
