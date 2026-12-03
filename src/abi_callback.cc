#include "abi_callback.h"

#include <vector>

#include "callback.h"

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

bool AotCallbackState::PrepareCIF(Napi::Env env,
                                  CType result,
                                  std::span<const TypeSpec> args,
                                  [[maybe_unused]] CallConv conv) {
  std::vector<aotffi::TypeDesc> descs;
  descs.reserve(args.size());
  for (const TypeSpec& spec : args) {
    descs.push_back({
      .type = static_cast<aotffi::TypeKind>(spec.type),
      .struct_info = spec.struct_info ? &spec.struct_info->GetAotLayout() : nullptr,
      .array_info = spec.array_info ? &spec.array_info->GetAotLayout() : nullptr,
    });
  }
  if (!aotffi::ClassifyCallback(static_cast<aotffi::TypeKind>(result), descs, sig_)) {
    Napi::Error::New(env, "Failed to prepare callback CIF").ThrowAsJavaScriptException();
    return false;
  }
  return true;
}

bool AotCallbackState::AllocateClosure(void*& code_ptr) {
  return aotffi::AllocateCallbackSlot(closure, code_ptr);
}

bool AotCallbackState::PrepareClosure(AotClosureHandler handler,
                                      void* context,
                                      [[maybe_unused]] void* code_ptr,
                                      std::shared_ptr<void> strong_owner,
                                      std::weak_ptr<void> weak_owner) {
  const bool is_thread_safe = (handler == &AotThreadSafeCallbackHandler);
  return aotffi::ActivateCallbackSlot(closure,
                                      {
                                        .sig = std::move(sig_),
                                        .handler = handler,
                                        .context = context,
                                        .strong_owner = std::move(strong_owner),
                                        .weak_owner = std::move(weak_owner),
                                        .require_weak_lock = is_thread_safe,
                                        .on_error = is_thread_safe ? &OnCallbackErrorThreadSafe : &OnCallbackErrorSync,
                                      });
}

void AotCallbackHandler(void* ret, void** args, void* user_data) {
  DispatchCallback(static_cast<CallbackData*>(user_data), ret, args);
}

void AotThreadSafeCallbackHandler(void* ret, void** args, void* user_data) {
  DispatchThreadSafeNative(static_cast<ThreadSafeCallbackState*>(user_data), ret, args);
}

}  // namespace ctypes
