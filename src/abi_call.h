#pragma once

#include <aotffi/call.h>

#include <memory>
#include <span>
#include <stdexcept>
#include <vector>

#include "c_types.h"
#include "call_platform.h"
#include "layout.h"
#include "shared.h"

namespace ctypes {

// Compile-time lock between ctypes::CType and aotffi::TypeKind values.
static_assert(static_cast<int32_t>(CType::CTYPES_VOID) == static_cast<int32_t>(aotffi::TypeKind::kVoid));
static_assert(static_cast<int32_t>(CType::CTYPES_INT8) == static_cast<int32_t>(aotffi::TypeKind::kInt8));
static_assert(static_cast<int32_t>(CType::CTYPES_UINT8) == static_cast<int32_t>(aotffi::TypeKind::kUint8));
static_assert(static_cast<int32_t>(CType::CTYPES_INT16) == static_cast<int32_t>(aotffi::TypeKind::kInt16));
static_assert(static_cast<int32_t>(CType::CTYPES_UINT16) == static_cast<int32_t>(aotffi::TypeKind::kUint16));
static_assert(static_cast<int32_t>(CType::CTYPES_INT32) == static_cast<int32_t>(aotffi::TypeKind::kInt32));
static_assert(static_cast<int32_t>(CType::CTYPES_UINT32) == static_cast<int32_t>(aotffi::TypeKind::kUint32));
static_assert(static_cast<int32_t>(CType::CTYPES_INT64) == static_cast<int32_t>(aotffi::TypeKind::kInt64));
static_assert(static_cast<int32_t>(CType::CTYPES_UINT64) == static_cast<int32_t>(aotffi::TypeKind::kUint64));
static_assert(static_cast<int32_t>(CType::CTYPES_FLOAT) == static_cast<int32_t>(aotffi::TypeKind::kFloat));
static_assert(static_cast<int32_t>(CType::CTYPES_DOUBLE) == static_cast<int32_t>(aotffi::TypeKind::kDouble));
static_assert(static_cast<int32_t>(CType::CTYPES_POINTER) == static_cast<int32_t>(aotffi::TypeKind::kPointer));
static_assert(static_cast<int32_t>(CType::CTYPES_STRING) == static_cast<int32_t>(aotffi::TypeKind::kString));
static_assert(static_cast<int32_t>(CType::CTYPES_WSTRING) == static_cast<int32_t>(aotffi::TypeKind::kWString));
static_assert(static_cast<int32_t>(CType::CTYPES_WCHAR) == static_cast<int32_t>(aotffi::TypeKind::kWChar));
static_assert(static_cast<int32_t>(CType::CTYPES_BOOL) == static_cast<int32_t>(aotffi::TypeKind::kBool));
static_assert(static_cast<int32_t>(CType::CTYPES_SIZE_T) == static_cast<int32_t>(aotffi::TypeKind::kSizeT));
static_assert(static_cast<int32_t>(CType::CTYPES_SSIZE_T) == static_cast<int32_t>(aotffi::TypeKind::kSSizeT));
static_assert(static_cast<int32_t>(CType::CTYPES_LONG) == static_cast<int32_t>(aotffi::TypeKind::kLong));
static_assert(static_cast<int32_t>(CType::CTYPES_ULONG) == static_cast<int32_t>(aotffi::TypeKind::kULong));
static_assert(static_cast<int32_t>(CType::CTYPES_STRUCT) == static_cast<int32_t>(aotffi::TypeKind::kStruct));
static_assert(static_cast<int32_t>(CType::CTYPES_UNION) == static_cast<int32_t>(aotffi::TypeKind::kUnion));
static_assert(static_cast<int32_t>(CType::CTYPES_ARRAY) == static_cast<int32_t>(aotffi::TypeKind::kArray));
static_assert(static_cast<int32_t>(CType::CTYPES_CHAR) == static_cast<int32_t>(aotffi::TypeKind::kChar));
static_assert(static_cast<int32_t>(CType::CTYPES_LONGDOUBLE) == static_cast<int32_t>(aotffi::TypeKind::kLongDouble));
static_assert(static_cast<int32_t>(CType::CTYPES_COUNT) == static_cast<int32_t>(aotffi::TypeKind::kCount));

namespace abi::aot {

using aotffi::CallSignature;
using DirectAotFrame = aotffi::DirectCallFrame;
using aotffi::DirectFrameInvoker;
using aotffi::ExecuteCall;
using aotffi::InitDirectFrame;
using aotffi::InvokeDirectFrame;
using aotffi::kMaxDirectFrameArgs;

}  // namespace abi::aot

struct AotCallContext {
  const aotffi::CallSignature* active_sig = nullptr;
};

struct AotCallState {
  aotffi::CallSignature sig_;
  bool cif_prepared_ = false;
  CallConv conv_ = CallConv::CTYPES_DEFAULT;

  void SetCallConv(CallConv conv) noexcept { conv_ = conv; }
  [[nodiscard]] bool UsesDefaultABI() const noexcept { return true; }
  [[nodiscard]] AotCallContext GetAotContext(bool active) const noexcept { return {active ? &sig_ : nullptr}; }
};

struct AotExtraCallState {
  aotffi::CallSignature sig;
  bool cif_prepared = false;

  AotExtraCallState() = default;
  AotExtraCallState(const AotExtraCallState&) = delete;
  AotExtraCallState& operator=(const AotExtraCallState&) = delete;

  [[nodiscard]] AotCallContext GetAotContext() const noexcept { return {&sig}; }
  void ResetPlan() noexcept { sig = {}; }
};

struct AotAsyncSignature {
  aotffi::CallSignature sig{};
  std::vector<CType> types;
  std::vector<std::shared_ptr<StructInfo>> structs;
};

struct AotAsyncCallState {
  const aotffi::CallSignature* active_sig_ = nullptr;
  std::unique_ptr<AotAsyncSignature> signature_;

  void Activate(AotCallState& parent, bool has_invoker) {
    active_sig_ = has_invoker ? nullptr : signature_ ? &signature_->sig : parent.cif_prepared_ ? &parent.sig_ : nullptr;
    if (!has_invoker && active_sig_ == nullptr) {
      throw std::logic_error("Async call has neither a native invoker nor a prepared FFI interface");
    }
  }
};

CTYPES_ALWAYS_INLINE void InvokeAot(const AotCallContext& context, void* fn, void* ret, void** args) {
  aotffi::ExecuteCall(*context.active_sig, fn, ret, args);
}

CTYPES_ALWAYS_INLINE void InvokeAot(AotCallState& state, void* fn, void* ret, void** args) {
  aotffi::ExecuteCall(state.sig_, fn, ret, args);
}

CTYPES_ALWAYS_INLINE void InvokeAot(AotExtraCallState& state, void* fn, void* ret, void** args) {
  aotffi::ExecuteCall(state.sig, fn, ret, args);
}

CTYPES_ALWAYS_INLINE void InvokeAot(AotAsyncCallState& state, void* fn, void* ret, void** args) {
  aotffi::ExecuteCall(*state.active_sig_, fn, ret, args);
}

}  // namespace ctypes
