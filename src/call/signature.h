#pragma once

#include "abi/call_plan.h"
#include "types/layout.h"

namespace ctypes {

struct NativeCallState {
  abi::CallPlan plan;
  bool prepared = false;
};

struct NativeAsyncSignature {
  abi::CallPlan plan;
  std::vector<CType> types;
  std::vector<std::shared_ptr<StructInfo>> structs;
};

struct NativeAsyncCallState {
  const abi::CallPlan* active_plan_ = nullptr;
  std::unique_ptr<NativeAsyncSignature> signature_;

  void Activate(const NativeCallState& parent) {
    active_plan_ = signature_ ? &signature_->plan : parent.prepared ? &parent.plan : nullptr;
    if (!active_plan_) {
      throw std::logic_error("Async call has neither a native invoker nor a prepared FFI interface");
    }
  }
};

}  // namespace ctypes
