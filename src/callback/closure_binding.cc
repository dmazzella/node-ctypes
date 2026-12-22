#include <vector>

#include "callback/callback.h"

namespace ctypes {

namespace {

void OnCallbackErrorSync(void* context, const char* message) noexcept {
  if (context == nullptr) {
    return;
  }
  try {
    RecordCallbackError(static_cast<CallbackData*>(context), message);
  } catch (...) {
  }
}

void OnCallbackErrorThreadSafe(void* context, const char* message) noexcept {
  if (context == nullptr) {
    return;
  }
  try {
    RecordCallbackError(static_cast<ThreadSafeCallbackState*>(context), message);
  } catch (...) {
  }
}

}  // namespace

bool CallbackBaseData::PrepareSignature(Napi::Env env) {
  if (return_struct) {
    return_struct->Finalize();
  }
  for (const auto& type : arg_types) {
    if (type.struct_info) {
      type.struct_info->Finalize();
    }
  }
  std::vector<aotffi::TypeDesc> descs;
  descs.reserve(arg_types.size());
  for (const TypeSpec& spec : arg_types) {
    descs.push_back(DescribeValue(spec.type, spec.struct_info.get(), spec.array_info.get()));
  }
  const aotffi::TypeDesc ret_desc = DescribeValue(return_type, return_struct.get(), nullptr);
  const aotffi::ClassifyStatus status = aotffi::ClassifyCallbackStatus(ret_desc, descs, signature_);
  if (status != aotffi::ClassifyStatus::kOk) {
    Napi::Error::New(env, std::format("Failed to prepare callback CIF: {}", aotffi::ClassifyStatusMessage(status)))
      .ThrowAsJavaScriptException();
    return false;
  }
  return true;
}

bool CallbackBaseData::ActivateClosure(aotffi::NoexceptCallbackHandler handler,
                                       void* context,
                                       std::shared_ptr<void> strong_owner) {
  const bool is_thread_safe = (handler == &ThreadSafeClosureHandler);
  return aotffi::ActivateCallbackSlot(slot_,
                                      {.sig = std::move(signature_),
                                       .context = context,
                                       .strong_owner = std::move(strong_owner),
                                       .on_error = is_thread_safe ? OnCallbackErrorThreadSafe : OnCallbackErrorSync},
                                      handler);
}

bool CallbackBaseData::ActivateClosureSlot(aotffi::SlotHandle& external_slot,
                                           aotffi::NoexceptCallbackHandler handler,
                                           void* context,
                                           std::shared_ptr<void> strong_owner) {
  const bool is_thread_safe = (handler == &ThreadSafeClosureHandler);
  return aotffi::ActivateCallbackSlot(external_slot,
                                      {.sig = std::move(signature_),
                                       .context = context,
                                       .strong_owner = std::move(strong_owner),
                                       .on_error = is_thread_safe ? OnCallbackErrorThreadSafe : OnCallbackErrorSync},
                                      handler);
}

}  // namespace ctypes
