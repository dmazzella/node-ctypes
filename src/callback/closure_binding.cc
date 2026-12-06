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
  if (!aotffi::ClassifyCallback(LayoutKind(return_type), descs, signature_)) {
    Napi::Error::New(env, "Failed to prepare callback CIF").ThrowAsJavaScriptException();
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

void OrdinaryClosureHandler(void* ret, void** args, void* user_data) {
  DispatchCallback(static_cast<CallbackData*>(user_data), ret, args);
}

void ThreadSafeClosureHandler(void* ret, void** args, void* user_data) {
  DispatchThreadSafeNative(static_cast<ThreadSafeCallbackState*>(user_data), ret, args);
}

}  // namespace ctypes
