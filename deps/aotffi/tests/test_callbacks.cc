#include <atomic>
#include <cerrno>
#include <chrono>
#include <cstring>
#include <latch>
#include <memory>
#include <mutex>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>

#include "aotffi/aotffi.h"
#include "c_fixture.h"
#include "test_runner.h"

#ifdef AOTFFI_TEST_WRAP_NEW
namespace {
thread_local unsigned allocations_until_failure = 0;
}

// Solo in questo eseguibile ELF: il contatore seleziona un'allocazione del thread senza esaurire la memoria.
extern "C" void* __real__Znwm(size_t size);
extern "C" void* __wrap__Znwm(size_t size) {
  if (allocations_until_failure != 0 && --allocations_until_failure == 0) {
    throw std::bad_alloc{};
  }
  return __real__Znwm(size);
}
#endif

namespace {

using namespace aotffi;

void AddHandler(void* ret, void** args, void* context) {
  const int32_t a = LoadAs<int32_t>(args[0]);
  const int32_t b = LoadAs<int32_t>(args[1]);
  const int32_t bias = *static_cast<const int32_t*>(context);
  StoreReturnWord(ret, static_cast<int32_t>(a + b + bias));
}

void MixedCbHandler(void* ret, void** args, void*) {
  const int32_t a = LoadAs<int32_t>(args[0]);
  const double b = LoadAs<double>(args[1]);
  const auto* pt = static_cast<const AotTestPoint*>(args[2]);
  const auto* hfa = static_cast<const AotTestHfaF32x4*>(args[3]);
  const double res = a + b + pt->x + pt->y + hfa->v[0] + hfa->v[3];
  std::memcpy(ret, &res, sizeof(res));
}

void Aligned16DoubleCbHandler(void* ret, void** args, void*) {
  const int32_t tag = LoadAs<int32_t>(args[0]);
  AOTFFI_CHECK((reinterpret_cast<uintptr_t>(args[1]) & 15u) == 0);
  const auto* v = static_cast<const AotTestAligned16Double*>(args[1]);
  const double out = tag * 100.0 + v->d;
  std::memcpy(ret, &out, sizeof(out));
}

#ifndef _MSC_VER
void OverAligned32HfaCbHandler(void* ret, void** args, void*) {
  const int32_t tag = LoadAs<int32_t>(args[0]);
  AOTFFI_CHECK((reinterpret_cast<uintptr_t>(args[1]) & 31u) == 0);
  const auto* h = static_cast<const AotTestOverAligned32Hfa*>(args[1]);
  const double out = tag + h->v[0] * 2.0 + h->v[1] * 3.0 + h->v[2] * 5.0 + h->v[3] * 7.0;
  std::memcpy(ret, &out, sizeof(out));
}
#endif

void Aligned16UnionCbHandler(void* ret, void** args, void*) {
  const auto* u = static_cast<const AotTestAligned16Union*>(args[0]);
  const int64_t gp_after = LoadAs<int64_t>(args[1]);
  const double fp_after = LoadAs<double>(args[2]);
  const int64_t out = static_cast<int64_t>(u->a * 10.0) + gp_after * 100 + static_cast<int64_t>(fp_after * 1000.0);
  std::memcpy(ret, &out, sizeof(out));
}

void TwentyArgsCbHandler(void* ret, void** args, void*) {
  double sum = 0.0;
  for (int i = 0; i < 10; ++i) {
    sum += LoadAs<int32_t>(args[i]);
  }
  for (int i = 10; i < 20; ++i) {
    sum += LoadAs<double>(args[i]);
  }
  const int64_t out = static_cast<int64_t>(sum * 10.0);
  std::memcpy(ret, &out, sizeof(out));
}

void Bytes33CbHandler(void* ret, void** args, void*) {
  const auto* v = static_cast<const AotTestBytes33*>(args[0]);
  const int32_t bonus = LoadAs<int32_t>(args[1]);
  int64_t sum = bonus;
  for (int i = 0; i < 33; ++i) {
    sum += v->b[i];
  }
  std::memcpy(ret, &sum, sizeof(sum));
}

struct ErrorRecorder {
  std::mutex mtx;
  std::string last_error;
};

void RecordErrorHook(void* context, const char* msg) noexcept {
  auto* rec = static_cast<ErrorRecorder*>(context);
  try {
    std::scoped_lock lock(rec->mtx);
    rec->last_error = msg;
  } catch (...) {
  }
}

void ThrowingOomHandler(void*, void**, void*) {
  throw std::bad_alloc{};
}

void ThrowingRuntimeHandler(void*, void**, void*) {
  throw std::runtime_error("boom from callback");
}

void TestCallbackAbiAndDispatch() {
  // 1. Simple sequential GP callback
  {
    TypeDesc args[2] = {{.type = TypeKind::kInt32}, {.type = TypeKind::kInt32}};
    CallbackSignature sig;
    AOTFFI_CHECK(ClassifyCallback(TypeKind::kInt32, args, sig));
    AOTFFI_CHECK(sig.sequential_gp_args);

    int32_t bias = 100;
    SlotHandle handle;
    void* code = nullptr;
    AOTFFI_CHECK(AllocateCallbackSlot(handle, code));
    AOTFFI_CHECK(ActivateCallbackSlot(handle, {.sig = std::move(sig), .handler = &AddHandler, .context = &bias}));

    auto fn = reinterpret_cast<int32_t (*)(int32_t, int32_t)>(code);
    AOTFFI_CHECK(aot_c_invoke_cb_i32(fn, 12, 30) == 142);
  }

  // 2. Mixed scalar + struct + HFA callback
  {
    auto st_pt = std::make_shared<StructLayout>();
    st_pt->AddField(TypeKind::kInt32);
    st_pt->AddField(TypeKind::kInt32);
    st_pt->Finalize();
    auto st_hfa = std::make_shared<StructLayout>();
    st_hfa->AddArrayField(std::make_shared<ArrayLayout>(TypeKind::kFloat, 4));
    st_hfa->Finalize();

    TypeDesc args[4] = {
      {.type = TypeKind::kInt32},
      {.type = TypeKind::kDouble},
      {.type = TypeKind::kStruct, .struct_info = st_pt.get()},
      {.type = TypeKind::kStruct, .struct_info = st_hfa.get()},
    };
    CallbackSignature sig;
    AOTFFI_CHECK(ClassifyCallback(TypeKind::kDouble, args, sig));
    SlotHandle handle;
    void* code = nullptr;
    AOTFFI_CHECK(AllocateCallbackSlot(handle, code));
    AOTFFI_CHECK(ActivateCallbackSlot(handle, {.sig = std::move(sig), .handler = &MixedCbHandler}));

    auto fn = reinterpret_cast<double (*)(int32_t, double, AotTestPoint, AotTestHfaF32x4)>(code);
    AOTFFI_CHECK(aot_c_invoke_cb_mixed(fn, 5, 2.5) == 5.0 + 2.5 + 15.0 + 25.0 + 1.5 + 4.5);
  }

  // 3. NO_CLASS 16B over-aligned struct & 16B over-aligned union callbacks
  {
    auto st_d16 = std::make_shared<StructLayout>();
    st_d16->SetMinimumAlignment(16);
    st_d16->AddField(TypeKind::kDouble);
    st_d16->Finalize();
    TypeDesc args_d[2] = {{.type = TypeKind::kInt32}, {.type = TypeKind::kStruct, .struct_info = st_d16.get()}};
    CallbackSignature sig_d;
    AOTFFI_CHECK(ClassifyCallback(TypeKind::kDouble, args_d, sig_d));
    SlotHandle hd;
    void* cd = nullptr;
    AOTFFI_CHECK(AllocateCallbackSlot(hd, cd));
    AOTFFI_CHECK(ActivateCallbackSlot(hd, {.sig = std::move(sig_d), .handler = &Aligned16DoubleCbHandler}));
    AOTFFI_CHECK(aot_c_invoke_cb_aligned16_double(reinterpret_cast<double (*)(int32_t, AotTestAligned16Double)>(cd), 37,
                                                  2.5) == 3702.5);
  }
#ifndef _MSC_VER
  {
    auto st_hfa32 = std::make_shared<StructLayout>();
    st_hfa32->SetMinimumAlignment(32);
    st_hfa32->AddArrayField(std::make_shared<ArrayLayout>(TypeKind::kDouble, 4));
    st_hfa32->Finalize();
    TypeDesc args_h32[2] = {{.type = TypeKind::kInt32}, {.type = TypeKind::kStruct, .struct_info = st_hfa32.get()}};
    CallbackSignature sig_h32;
    AOTFFI_CHECK(ClassifyCallback(TypeKind::kDouble, args_h32, sig_h32));
    AOTFFI_CHECK(sig_h32.max_scratch_align == 32);
    SlotHandle hh32;
    void* ch32 = nullptr;
    AOTFFI_CHECK(AllocateCallbackSlot(hh32, ch32));
    AOTFFI_CHECK(ActivateCallbackSlot(hh32, {.sig = std::move(sig_h32), .handler = &OverAligned32HfaCbHandler}));
    AOTFFI_CHECK(aot_c_invoke_cb_overaligned32_hfa(reinterpret_cast<double (*)(int32_t, AotTestOverAligned32Hfa)>(ch32),
                                                   10, 2.0) == 10.0 + 4.0 + 9.0 + 20.0 + 35.0);
  }
#endif
  {
    auto un_d16 = std::make_shared<StructLayout>(true);
    un_d16->SetMinimumAlignment(16);
    un_d16->AddField(TypeKind::kDouble);
    un_d16->AddField(TypeKind::kDouble);
    un_d16->Finalize();
    TypeDesc args_u[3] = {
      {.type = TypeKind::kUnion, .struct_info = un_d16.get()},
      {.type = TypeKind::kInt64},
      {.type = TypeKind::kDouble},
    };
    CallbackSignature sig_u;
    AOTFFI_CHECK(ClassifyCallback(TypeKind::kInt64, args_u, sig_u));
    SlotHandle hu;
    void* cu = nullptr;
    AOTFFI_CHECK(AllocateCallbackSlot(hu, cu));
    AOTFFI_CHECK(ActivateCallbackSlot(hu, {.sig = std::move(sig_u), .handler = &Aligned16UnionCbHandler}));
    AOTFFI_CHECK(aot_c_invoke_cb_aligned16_union(
                   reinterpret_cast<int64_t (*)(AotTestAligned16Union, int64_t, double)>(cu), 2.5, 7, 0.239) == 964);
  }

  // 4. > 16 arguments (DispatchCallbackHeap) & 33B indirect aggregate callback
  {
    std::vector<TypeDesc> args20(10, TypeDesc{.type = TypeKind::kInt32});
    args20.insert(args20.end(), 10, TypeDesc{.type = TypeKind::kDouble});
    CallbackSignature sig20;
    AOTFFI_CHECK(ClassifyCallback(TypeKind::kInt64, args20, sig20));
    SlotHandle h20;
    void* c20 = nullptr;
    AOTFFI_CHECK(AllocateCallbackSlot(h20, c20));
    AOTFFI_CHECK(ActivateCallbackSlot(h20, {.sig = std::move(sig20), .handler = &TwentyArgsCbHandler}));
    AOTFFI_CHECK(aot_c_invoke_cb_20_args(reinterpret_cast<AotTwentyArgsFn*>(c20), 10) == 2050);
  }
  {
    auto st33 = std::make_shared<StructLayout>();
    st33->AddArrayField(std::make_shared<ArrayLayout>(TypeKind::kUint8, 33));
    st33->Finalize();
    TypeDesc args33[2] = {{.type = TypeKind::kStruct, .struct_info = st33.get()}, {.type = TypeKind::kInt32}};
    CallbackSignature sig33;
    AOTFFI_CHECK(ClassifyCallback(TypeKind::kInt64, args33, sig33));
    SlotHandle h33;
    void* c33 = nullptr;
    AOTFFI_CHECK(AllocateCallbackSlot(h33, c33));
    AOTFFI_CHECK(ActivateCallbackSlot(h33, {.sig = std::move(sig33), .handler = &Bytes33CbHandler}));
    // sum of (5 + 0)..(5 + 32) = 33*5 + 32*33/2 = 165 + 528 = 693, + 100 = 793
    AOTFFI_CHECK(aot_c_invoke_cb_bytes33(reinterpret_cast<int64_t (*)(AotTestBytes33, int32_t)>(c33), 5, 100) == 793);
  }
}

void TestSlotExhaustionRecycleAndNoexcept() {
  static_assert(!std::is_constructible_v<SlotHandle, uint32_t>);

  // 0. One-shot activation guard: re-activating an already-active slot must fail without mutating live handler/state
  {
    TypeDesc args[2] = {{.type = TypeKind::kInt32}, {.type = TypeKind::kInt32}};
    CallbackSignature sig1;
    CallbackSignature sig2;
    AOTFFI_CHECK(ClassifyCallback(TypeKind::kInt32, args, sig1));
    AOTFFI_CHECK(ClassifyCallback(TypeKind::kInt32, args, sig2));
    int32_t bias1 = 10;
    int32_t bias2 = 999;
    SlotHandle h;
    void* code = nullptr;
    AOTFFI_CHECK(AllocateCallbackSlot(h, code));
    AOTFFI_CHECK(ActivateCallbackSlot(h, {.sig = std::move(sig1), .handler = &AddHandler, .context = &bias1}));
    AOTFFI_CHECK(!ActivateCallbackSlot(h, {.sig = std::move(sig2), .handler = &AddHandler, .context = &bias2}));
    AOTFFI_CHECK(aot_c_invoke_cb_i32(reinterpret_cast<int32_t (*)(int32_t, int32_t)>(code), 3, 4) == 17);
  }
  {
    // Unactivated reserved slot recycles cleanly on reset()
    SlotHandle reserved_only;
    void* reserved_code = nullptr;
    AOTFFI_CHECK(AllocateCallbackSlot(reserved_only, reserved_code));
    reserved_only.reset();
  }

  // 1. Allocate all kMaxCallbacks slots, invoke first & last, verify exhaustion, then recycle 5,000 times
  {
    std::vector<SlotHandle> handles(kMaxCallbacks);
    std::vector<int32_t> biases(kMaxCallbacks);
    void* first_code = nullptr;
    void* last_code = nullptr;
    TypeDesc args[2] = {{.type = TypeKind::kInt32}, {.type = TypeKind::kInt32}};

    for (size_t i = 0; i < kMaxCallbacks; ++i) {
      biases[i] = static_cast<int32_t>(i);
      CallbackSignature sig;
      AOTFFI_CHECK(ClassifyCallback(TypeKind::kInt32, args, sig));
      void* code = nullptr;
      AOTFFI_CHECK(AllocateCallbackSlot(handles[i], code));
      AOTFFI_CHECK(
        ActivateCallbackSlot(handles[i], {.sig = std::move(sig), .handler = &AddHandler, .context = &biases[i]}));
      if (i == 0) {
        first_code = code;
      }
      if (i + 1 == kMaxCallbacks) {
        last_code = code;
      }
    }

    SlotHandle extra;
    void* extra_code = nullptr;
    AOTFFI_CHECK(!AllocateCallbackSlot(extra, extra_code));
    AOTFFI_CHECK(extra_code == nullptr);

    AOTFFI_CHECK(aot_c_invoke_cb_i32(reinterpret_cast<int32_t (*)(int32_t, int32_t)>(first_code), 3, 4) == 7);
    AOTFFI_CHECK(aot_c_invoke_cb_i32(reinterpret_cast<int32_t (*)(int32_t, int32_t)>(last_code), 3, 4) ==
                 7 + static_cast<int32_t>(kMaxCallbacks - 1));

    handles.clear();  // Releases all kMaxCallbacks slots

    for (int i = 0; i < 5000; ++i) {
      CallbackSignature sig;
      AOTFFI_CHECK(ClassifyCallback(TypeKind::kInt32, args, sig));
      SlotHandle h;
      void* code = nullptr;
      int32_t bias = i & 15;
      AOTFFI_CHECK(AllocateCallbackSlot(h, code));
      AOTFFI_CHECK(ActivateCallbackSlot(h, {.sig = std::move(sig), .handler = &AddHandler, .context = &bias}));
      if ((i & 511) == 0) {
        AOTFFI_CHECK(aot_c_invoke_cb_i32(reinterpret_cast<int32_t (*)(int32_t, int32_t)>(code), 10, 20) == 30 + bias);
      }
    }
  }

  // 2. noexcept exception & bad_alloc isolation on both inline and >16-arg heap dispatch
  {
    ErrorRecorder rec;
    TypeDesc args[2] = {{.type = TypeKind::kInt32}, {.type = TypeKind::kInt32}};
    CallbackSignature sig;
    AOTFFI_CHECK(ClassifyCallback(TypeKind::kInt32, args, sig));
    SlotHandle h;
    void* code = nullptr;
    AOTFFI_CHECK(AllocateCallbackSlot(h, code));
    AOTFFI_CHECK(ActivateCallbackSlot(
      h, {.sig = std::move(sig), .handler = &ThrowingOomHandler, .context = &rec, .on_error = &RecordErrorHook}));
    errno = 77;
    AOTFFI_CHECK(aot_c_invoke_cb_i32(reinterpret_cast<int32_t (*)(int32_t, int32_t)>(code), 5, 6) == 0);
    AOTFFI_CHECK(errno == 77);
    AOTFFI_CHECK(rec.last_error == "out of memory");
  }
  {
    ErrorRecorder rec;
    std::vector<TypeDesc> args20(10, TypeDesc{.type = TypeKind::kInt32});
    args20.insert(args20.end(), 10, TypeDesc{.type = TypeKind::kDouble});
    CallbackSignature sig20;
    AOTFFI_CHECK(ClassifyCallback(TypeKind::kInt64, args20, sig20));
    SlotHandle h20;
    void* c20 = nullptr;
    AOTFFI_CHECK(AllocateCallbackSlot(h20, c20));
    AOTFFI_CHECK(ActivateCallbackSlot(
      h20,
      {.sig = std::move(sig20), .handler = &ThrowingRuntimeHandler, .context = &rec, .on_error = &RecordErrorHook}));
    AOTFFI_CHECK(aot_c_invoke_cb_20_args(reinterpret_cast<AotTwentyArgsFn*>(c20), 1) == 0);
    AOTFFI_CHECK(rec.last_error == "boom from callback");
  }
}

void TestRetirementErrorState() {
  struct Owner {
    ~Owner() {
      errno = EDOM;
#ifdef _WIN32
      SetLastError(23);
#endif
    }
  };
  struct State {
    SlotHandle handle;
    std::shared_ptr<Owner> owner;
  };
  for (bool weak : {false, true}) {
    State state{{}, std::make_shared<Owner>()};
    CallbackSlotConfig config;
    AOTFFI_CHECK(ClassifyCallback(TypeKind::kInt32, {}, config.sig));
    config.context = &state;
    config.handler = [](void* ret, void**, void* context) {
      auto& active = *static_cast<State*>(context);
      active.handle.reset();
      active.owner.reset();
      StoreReturnWord(ret, int32_t{42});
      errno = ERANGE;
#ifdef _WIN32
      SetLastError(71);
#endif
    };
    config.require_weak_lock = weak;
    if (weak) {
      config.weak_owner = state.owner;
    } else {
      config.strong_owner = std::move(state.owner);
    }
    void* code = nullptr;
    AOTFFI_CHECK(AllocateCallbackSlot(state.handle, code));
    AOTFFI_CHECK(ActivateCallbackSlot(state.handle, std::move(config)));
    const int value = reinterpret_cast<int (*)()>(code)();
#ifdef _WIN32
    const auto last = GetLastError();
    AOTFFI_CHECK(last == 71);
#endif
    AOTFFI_CHECK(value == 42 && errno == ERANGE);
  }
}

void TestConcurrentWeakOwnerRetirement() {
  struct SharedState {
    SlotHandle handle;
    std::atomic<bool> released{false};
    std::atomic<int32_t> factor{3};
  };

  TypeDesc args[2] = {{.type = TypeKind::kInt32}, {.type = TypeKind::kInt32}};

  for (int round = 0; round < 16; ++round) {
    auto state = std::make_shared<SharedState>();
    CallbackSignature sig;
    AOTFFI_CHECK(ClassifyCallback(TypeKind::kInt32, args, sig));

    void* code = nullptr;
    AOTFFI_CHECK(AllocateCallbackSlot(state->handle, code));
    AOTFFI_CHECK(ActivateCallbackSlot(state->handle, {
                                                       .sig = std::move(sig),
                                                       .handler =
                                                         [](void* ret, void** cb_args, void* ctx) {
                                                           auto* st = static_cast<SharedState*>(ctx);
                                                           if (st->released.load(std::memory_order_acquire)) {
                                                             StoreReturnWord(ret, int32_t{0});
                                                             return;
                                                           }
                                                           const int32_t a = LoadAs<int32_t>(cb_args[0]);
                                                           const int32_t b = LoadAs<int32_t>(cb_args[1]);
                                                           StoreReturnWord(
                                                             ret, static_cast<int32_t>((a + b) * st->factor.load()));
                                                         },
                                                       .context = state.get(),
                                                       .weak_owner = state,
                                                       .require_weak_lock = true,
                                                     }));

    std::atomic<bool> stop{false};
    auto fn = reinterpret_cast<int32_t (*)(int32_t, int32_t)>(code);
    std::vector<std::thread> workers;
    for (int t = 0; t < 4; ++t) {
      workers.emplace_back([&stop, fn] {
        for (int iter = 0; iter < 400 && !stop.load(std::memory_order_relaxed); ++iter) {
          const int32_t res = aot_c_invoke_cb_i32(fn, 4, 6);
          AOTFFI_CHECK(res == 30 || res == 0);
        }
      });
    }

    std::this_thread::sleep_for(std::chrono::milliseconds(1));
    state->released.store(true, std::memory_order_release);

    // Replacement callbacks must never receive the active slot while `state->handle` is alive.
    int32_t wrong_bias = 9999;
    const size_t replacement_count = std::min<size_t>(8, kMaxCallbacks - 1);
    std::vector<SlotHandle> replacements(replacement_count);
    for (size_t r = 0; r < replacement_count; ++r) {
      CallbackSignature rsig;
      AOTFFI_CHECK(ClassifyCallback(TypeKind::kInt32, args, rsig));
      void* rcode = nullptr;
      AOTFFI_CHECK(AllocateCallbackSlot(replacements[r], rcode));
      AOTFFI_CHECK(rcode != code);
      AOTFFI_CHECK(ActivateCallbackSlot(replacements[r],
                                        {.sig = std::move(rsig), .handler = &AddHandler, .context = &wrong_bias}));
    }

    stop.store(true, std::memory_order_relaxed);
    state.reset();
    for (auto& w : workers) {
      w.join();
    }
  }
}

void TestReservedSlotAndErrors() {
  using K = TypeKind;
  CallbackFrame frame{};
  SlotHandle slot;
  AOTFFI_CHECK(!slot && slot.code_ptr() == nullptr);
  AOTFFI_CHECK(aotffi_cb_dispatch(SlotHandle::kInvalidSlot, &frame) == static_cast<uint32_t>(CbReturnKind::kVoid));
  void* code = nullptr;
  AOTFFI_CHECK(AllocateCallbackSlot(slot, code));
  AOTFFI_CHECK(aotffi_cb_dispatch(slot.get(), nullptr) == static_cast<uint32_t>(CbReturnKind::kVoid));
  AOTFFI_CHECK(aotffi_cb_dispatch(slot.get(), &frame) == static_cast<uint32_t>(CbReturnKind::kVoid));
  CallbackSignature sig;
  const TypeDesc args[]{{K::kInt32}, {K::kInt32}};
  AOTFFI_CHECK(ClassifyCallback(K::kInt32, args, sig));
  AOTFFI_CHECK(!ActivateCallbackSlot(slot, {.sig = sig}));
  AOTFFI_CHECK(!ActivateCallbackSlot(slot, {.handler = &AddHandler}));
  ErrorRecorder rec;
  const auto handler = [](void* ret, void**, void*) {
    StoreReturnWord(ret, int32_t{123});
    errno = EDOM;
#ifdef _WIN32
    SetLastError(72);
#endif
    throw 17;
  };
  AOTFFI_CHECK(ActivateCallbackSlot(
    slot, {.sig = std::move(sig), .handler = handler, .context = &rec, .on_error = &RecordErrorHook}));
  errno = ERANGE;
#ifdef _WIN32
  SetLastError(31);
#endif
  const auto value = aot_c_invoke_cb_i32(reinterpret_cast<int32_t (*)(int32_t, int32_t)>(code), 2, 5);
#ifdef _WIN32
  const auto last = GetLastError();
  AOTFFI_CHECK(last == 31);
#endif
  AOTFFI_CHECK(errno == ERANGE && value == 0 && rec.last_error == "unhandled callback exception");
  slot.reset();
  AOTFFI_CHECK(slot.code_ptr() == nullptr);
}

void TestContestedActivation() {
  using K = TypeKind;
  const TypeDesc args[]{{K::kInt32}, {K::kInt32}};
  CallbackSignature sig;
  AOTFFI_CHECK(ClassifyCallback(K::kInt32, args, sig));
  SlotHandle slot;
  void* code = nullptr;
  AOTFFI_CHECK(AllocateCallbackSlot(slot, code));
  int32_t bonus[]{13, -31};
  bool won[2]{};
  std::latch start{2};
  const auto contender = [&](size_t i) {
    CallbackSlotConfig config{.sig = sig, .handler = &AddHandler, .context = &bonus[i]};
    start.arrive_and_wait();
    won[i] = ActivateCallbackSlot(slot, std::move(config));
  };
  std::thread a(contender, 0), b(contender, 1);
  a.join();
  b.join();
  AOTFFI_CHECK(won[0] != won[1]);
  AOTFFI_CHECK(aot_c_invoke_cb_i32(reinterpret_cast<int32_t (*)(int32_t, int32_t)>(code), 17, 4) ==
               21 + bonus[won[0] ? 0 : 1]);
}

void TestSpilledIndirectArgument() {
  using K = TypeKind;
  ArrayLayout bytes(K::kUint8, sizeof(AotTestBytes33));
  std::array<TypeDesc, 10> args;
  args.fill({K::kInt32});
  args[8] = {K::kArray, nullptr, &bytes};
  CallbackSignature sig;
  AOTFFI_CHECK(ClassifyCallback(K::kInt64, args, sig));
  SlotHandle slot;
  void* code = nullptr;
  AOTFFI_CHECK(AllocateCallbackSlot(slot, code));
  AOTFFI_CHECK(ActivateCallbackSlot(slot, {.sig = std::move(sig), .handler = [](void* ret, void** argv, void*) {
                                             for (int i = 0; i < 8; ++i) {
                                               AOTFFI_CHECK(LoadAs<int32_t>(argv[i]) == i + 1);
                                             }
                                             const auto value = LoadAs<AotTestBytes33>(argv[8]);
                                             int64_t sum = LoadAs<int32_t>(argv[9]);
                                             for (size_t i = 0; i < sizeof(value.b); ++i) {
                                               AOTFFI_CHECK(value.b[i] == 5 + 3 * i);
                                               sum += value.b[i];
                                             }
                                             StoreReturnWord(ret, sum);
                                           }}));
  AOTFFI_CHECK(aot_c_drive_spilled_bytes(reinterpret_cast<AotSpilledBytesFn*>(code)) == 33 * (5 + 101) / 2 - 19);
}

#ifdef AOTFFI_TEST_WRAP_NEW
void TestDispatchAllocationFailure() {
  std::array<TypeDesc, 20> args;
  std::fill_n(args.begin(), 10, TypeDesc{TypeKind::kInt32});
  std::fill_n(args.begin() + 10, 10, TypeDesc{TypeKind::kDouble});
  CallbackSignature sig;
  AOTFFI_CHECK(ClassifyCallback(TypeKind::kInt64, args, sig));
  struct State {
    unsigned calls = 0, errors = 0;
  };
  const CallbackErrorHook hook = [](void* ctx, const char* message) noexcept {
    AOTFFI_CHECK(std::strcmp(message, "out of memory") == 0);
    ++static_cast<State*>(ctx)->errors;
    errno = EDOM;
  };
  for (bool with_hook : {true, false}) {
    test::BeginCase(with_hook ? "with-error-hook" : "without-error-hook");
    State state;
    SlotHandle slot;
    void* code = nullptr;
    AOTFFI_CHECK(AllocateCallbackSlot(slot, code));
    AOTFFI_CHECK(ActivateCallbackSlot(slot, {.sig = sig,
                                             .handler =
                                               [](void* ret, void**, void* ctx) {
                                                 ++static_cast<State*>(ctx)->calls;
                                                 StoreReturnWord(ret, int64_t{47});
                                               },
                                             .context = &state,
                                             .on_error = with_hook ? hook : nullptr}));
    auto* fn = reinterpret_cast<AotTwentyArgsFn*>(code);
    for (unsigned ordinal : {1u, 2u}) {
      test::SetSample(ordinal);
      errno = ERANGE;
      allocations_until_failure = ordinal;
      const auto failed = aot_c_invoke_cb_20_args(fn, 3);
      AOTFFI_CHECK(allocations_until_failure == 0 && errno == ERANGE && failed == 0);
      AOTFFI_CHECK(state.calls == ordinal - 1 && state.errors == (with_hook ? ordinal : 0));
      AOTFFI_CHECK(aot_c_invoke_cb_20_args(fn, 3) == 47 && state.calls == ordinal);
    }
  }
}
#endif

constexpr test::Group groups[] = {
  {"retirement-error-state", TestRetirementErrorState},
  {"abi-dispatch", TestCallbackAbiAndDispatch},
  {"slot-lifecycle", TestSlotExhaustionRecycleAndNoexcept},
  {"concurrent-retirement", TestConcurrentWeakOwnerRetirement},
  {"reserved-slot-and-errors", TestReservedSlotAndErrors},
  {"contested-activation", TestContestedActivation},
  {"spilled-indirect-argument", TestSpilledIndirectArgument},
#ifdef AOTFFI_TEST_WRAP_NEW
  {"dispatch-allocation-failure", TestDispatchAllocationFailure},
#endif
};

}  // namespace

const aotffi::test::Suite aotffi::test::suite{"callbacks", groups};
