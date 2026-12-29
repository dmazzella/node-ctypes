#include <cerrno>
#include <vector>

#include "callback/callback.h"

namespace ctypes {

namespace {

constexpr uint8_t kAddonImageAnchor = 0;
std::once_flag g_pin_addon_once;

// Un puntatore code_ptr consegnato a una libreria C (es. un thread nativo in
// background) punta a aotffi_cb_table dentro ctypes.node: se l'addon è stato
// caricato solo dentro worker_threads.Worker, alla chiusura dell'ultimo Worker
// Node invoca dlclose/FreeLibrary sul .node mentre la libreria C resta mappata.
// Fissa l'immagine dell'addon nel processo alla prima closure attivata.
void PinAddonImageOnce() noexcept {
  std::call_once(g_pin_addon_once, []() noexcept {
#ifdef _WIN32
    const DWORD saved_error = ::GetLastError();
    HMODULE module = nullptr;
    static_cast<void>(::GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_PIN,
                                           reinterpret_cast<LPCWSTR>(&kAddonImageAnchor), &module));
    ::SetLastError(saved_error);
#else
    const int saved_errno = errno;
    Dl_info info{};
    if (::dladdr(&kAddonImageAnchor, &info) != 0 && info.dli_fname != nullptr && info.dli_fname[0] != '\0') {
      int flags = RTLD_NOW | RTLD_LOCAL;
#ifdef RTLD_NOLOAD
      flags |= RTLD_NOLOAD;
#endif
#ifdef RTLD_NODELETE
      flags |= RTLD_NODELETE;
#endif
      if (::dlopen(info.dli_fname, flags) == nullptr) {
        static_cast<void>(::dlerror());
      }
    }
    errno = saved_errno;
#endif
  });
}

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
  if (!aotffi::ActivateCallbackSlot(slot_,
                                    {.sig = std::move(signature_),
                                     .context = context,
                                     .strong_owner = std::move(strong_owner),
                                     .on_error = is_thread_safe ? OnCallbackErrorThreadSafe : OnCallbackErrorSync},
                                    handler)) {
    return false;
  }
  PinAddonImageOnce();
  return true;
}

bool CallbackBaseData::ActivateClosureSlot(aotffi::SlotHandle& external_slot,
                                           aotffi::NoexceptCallbackHandler handler,
                                           void* context,
                                           std::shared_ptr<void> strong_owner) {
  const bool is_thread_safe = (handler == &ThreadSafeClosureHandler);
  if (!aotffi::ActivateCallbackSlot(external_slot,
                                    {.sig = std::move(signature_),
                                     .context = context,
                                     .strong_owner = std::move(strong_owner),
                                     .on_error = is_thread_safe ? OnCallbackErrorThreadSafe : OnCallbackErrorSync},
                                    handler)) {
    return false;
  }
  PinAddonImageOnce();
  return true;
}

}  // namespace ctypes
