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

bool CallbackBaseData::ActivateClosure(aotffi::CallbackHandler handler,
                                       void* context,
                                       std::shared_ptr<void> strong_owner,
                                       std::weak_ptr<void> weak_owner) {
  const bool is_thread_safe = (handler == &ThreadSafeClosureHandler);
  return aotffi::ActivateCallbackSlot(slot_,
                                      {.sig = std::move(signature_),
                                       .handler = handler,
                                       .context = context,
                                       .strong_owner = std::move(strong_owner),
                                       .weak_owner = std::move(weak_owner),
                                       .require_weak_lock = is_thread_safe,
                                       .on_error = is_thread_safe ? OnCallbackErrorThreadSafe : OnCallbackErrorSync});
}

bool CallbackBaseData::ActivateClosureSlot(aotffi::SlotHandle& external_slot,
                                           aotffi::CallbackHandler handler,
                                           void* context,
                                           std::shared_ptr<void> strong_owner) {
  const bool is_thread_safe = (handler == &ThreadSafeClosureHandler);
  return aotffi::ActivateCallbackSlot(external_slot,
                                      {.sig = std::move(signature_),
                                       .handler = handler,
                                       .context = context,
                                       .strong_owner = std::move(strong_owner),
                                       .weak_owner = {},
                                       .require_weak_lock = false,
                                       .on_error = is_thread_safe ? OnCallbackErrorThreadSafe : OnCallbackErrorSync});
}

void OrdinaryClosureHandler(void* ret, void** args, void* user_data) {
  DispatchCallback(static_cast<CallbackData*>(user_data), ret, args);
}

void ThreadSafeClosureHandler(void* ret, void** args, void* user_data) {
  DispatchThreadSafeNative(static_cast<ThreadSafeCallbackState*>(user_data), ret, args);
}

}  // namespace ctypes
