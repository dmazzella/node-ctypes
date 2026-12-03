// Consumer test compiled WITHOUT explicit CXX_STANDARD override (verifying PUBLIC cxx_std_20
// propagation from aotffi::aotffi) and WITH /guard:cf on MSVC (verifying Control Flow Guard
// registration of callback stubs and indirect forward-call dispatch).

#include <aotffi/aotffi.h>

#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>

#define AOTFFI_CFG_CHECK(expr)                                                        \
  do {                                                                                \
    if (!(expr)) {                                                                    \
      std::fprintf(stderr, "CHECK FAILED at %s:%d: %s\n", __FILE__, __LINE__, #expr); \
      std::abort();                                                                   \
    }                                                                                 \
  } while (false)

namespace {

extern "C" int32_t cfg_target_fn(int32_t a, int32_t b) {
  return a * 10 + b;
}

void cfg_cb_handler(void* ret, void** args, void* ctx) {
  const int32_t x = aotffi::LoadAs<int32_t>(args[0]);
  const int32_t bonus = *static_cast<const int32_t*>(ctx);
  aotffi::StoreReturnWord(ret, x + bonus);
}

}  // namespace

int main() {
  const aotffi::TypeDesc two_i32[2] = {{.type = aotffi::TypeKind::kInt32}, {.type = aotffi::TypeKind::kInt32}};
  aotffi::CallSignature call_sig;
  AOTFFI_CFG_CHECK(aotffi::ClassifyCall({.type = aotffi::TypeKind::kInt32}, two_i32, 2, false, call_sig));

  int32_t a = 4;
  int32_t b = 7;
  void* call_args[2] = {&a, &b};
  aotffi::AbiWord ret = 0;
  aotffi::ExecuteCall(call_sig, reinterpret_cast<void*>(&cfg_target_fn), &ret, call_args);
  AOTFFI_CFG_CHECK(static_cast<aotffi::SignedAbiWord>(ret) == 47);

  // Exercise first, middle, and last static callback stubs through CFG-instrumented indirect calls
  const aotffi::TypeDesc one_i32[1] = {{.type = aotffi::TypeKind::kInt32}};
  std::vector<aotffi::SlotHandle> handles(aotffi::kMaxCallbacks);
  std::vector<int32_t> bonuses(aotffi::kMaxCallbacks);
  std::vector<int32_t (*)(int32_t)> ptrs(aotffi::kMaxCallbacks, nullptr);

  for (size_t i = 0; i < aotffi::kMaxCallbacks; ++i) {
    bonuses[i] = static_cast<int32_t>(i + 1);
    aotffi::CallbackSignature cb_sig;
    AOTFFI_CFG_CHECK(aotffi::ClassifyCallback(aotffi::TypeKind::kInt32, one_i32, cb_sig));
    void* code = nullptr;
    AOTFFI_CFG_CHECK(aotffi::AllocateCallbackSlot(handles[i], code));
    AOTFFI_CFG_CHECK(aotffi::ActivateCallbackSlot(handles[i], {
                                                                .sig = std::move(cb_sig),
                                                                .handler = &cfg_cb_handler,
                                                                .context = &bonuses[i],
                                                              }));
    ptrs[i] = reinterpret_cast<int32_t (*)(int32_t)>(code);
  }

  // Call through CFG-checked function pointers AND through aotffi_call -> callback trampoline!
  const size_t indices[] = {0, aotffi::kMaxCallbacks / 2, aotffi::kMaxCallbacks - 1};
  for (const size_t idx : indices) {
    AOTFFI_CFG_CHECK(ptrs[idx](100) == static_cast<int32_t>(100 + idx + 1));

    aotffi::CallSignature cb_call_sig;
    AOTFFI_CFG_CHECK(aotffi::ClassifyCall({.type = aotffi::TypeKind::kInt32}, one_i32, 1, false, cb_call_sig));
    int32_t in_val = 200;
    void* in_args[1] = {&in_val};
    aotffi::AbiWord cb_ret = 0;
    aotffi::ExecuteCall(cb_call_sig, reinterpret_cast<void*>(ptrs[idx]), &cb_ret, in_args);
    AOTFFI_CFG_CHECK(static_cast<aotffi::SignedAbiWord>(cb_ret) == static_cast<int64_t>(200 + idx + 1));
  }

  std::puts("aotffi_test_cfg_consumer: ALL TESTS PASSED");
  return 0;
}
