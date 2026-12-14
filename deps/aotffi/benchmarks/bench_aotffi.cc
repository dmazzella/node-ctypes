#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <string_view>
#include <vector>

#include "aotffi/aotffi.h"
#include "aotffi/format.h"
#include "c_fixture.h"
#include "matrix_fixture.h"

namespace {

using Clock = std::chrono::steady_clock;

struct BenchStats {
  double median_ns = 0.0;
  double mad_ns = 0.0;
};

double Median(std::vector<double> v) {
  std::sort(v.begin(), v.end());
  const size_t n = v.size();
  return (n & 1u) ? v[n / 2] : 0.5 * (v[n / 2 - 1] + v[n / 2]);
}

BenchStats Summarize(const std::vector<double>& samples) {
  const double med = Median(samples);
  std::vector<double> dev(samples.size());
  for (size_t i = 0; i < samples.size(); ++i) {
    dev[i] = std::fabs(samples[i] - med);
  }
  return {.median_ns = med, .mad_ns = Median(std::move(dev))};
}

template <typename Fn>
BenchStats Measure(Fn&& body, size_t samples, double sample_ms, uint64_t expected_per_op, uint64_t& sink) {
  // Warmup and batch calibration
  for (size_t i = 0; i < 1024; ++i) {
    sink += body(i);
  }
  size_t batch = 256;
  const double target_ns = sample_ms * 1e6;
  for (;;) {
    const auto t0 = Clock::now();
    uint64_t acc = 0;
    for (size_t i = 0; i < batch; ++i) {
      acc += body(i);
    }
    const double elapsed = std::chrono::duration<double, std::nano>(Clock::now() - t0).count();
    sink += acc;
    if (elapsed >= target_ns * 0.25 || batch >= (size_t{1} << 24)) {
      const double scale = elapsed > 1.0 && std::isfinite(target_ns / elapsed) ? (target_ns / elapsed) : 4.0;
      batch = std::max<size_t>(64, static_cast<size_t>(static_cast<double>(batch) * std::clamp(scale, 0.5, 8.0)));
      break;
    }
    batch *= 4;
  }

  std::vector<double> ns_per_op;
  ns_per_op.reserve(samples);
  for (size_t s = 0; s < samples; ++s) {
    const auto t0 = Clock::now();
    uint64_t acc = 0;
    for (size_t i = 0; i < batch; ++i) {
      acc += body(i);
    }
    const double elapsed = std::chrono::duration<double, std::nano>(Clock::now() - t0).count();
    if (expected_per_op != 0 && acc != expected_per_op * batch) {
      std::fprintf(stderr, "Checksum mismatch: got %llu expected %llu\n", static_cast<unsigned long long>(acc),
                   static_cast<unsigned long long>(expected_per_op * batch));
      std::exit(1);
    }
    sink += acc;
    ns_per_op.push_back(elapsed / static_cast<double>(batch));
  }
  return Summarize(ns_per_op);
}

void PrintRow(const char* section, const char* name, BenchStats s) {
  std::printf("%-18s %-38s %8.2f +/- %5.2f ns\n", section, name, s.median_ns, s.mad_ns);
}

int32_t DirectCbAdd(int32_t a, int32_t b) {
  return a + b + 5;
}

void AddCbHandler(void* ret, void** args, void*) {
  const int32_t a = aotffi::LoadAs<int32_t>(args[0]);
  const int32_t b = aotffi::LoadAs<int32_t>(args[1]);
  aotffi::StoreReturnWord(ret, static_cast<int32_t>(a + b + 5));
}

void TwentyArgsCbHandler(void* ret, void** args, void*) {
  int64_t sum = 0;
  for (int i = 0; i < 10; ++i) {
    sum += aotffi::LoadAs<int32_t>(args[i]);
  }
  for (int i = 10; i < 20; ++i) {
    sum += static_cast<int64_t>(aotffi::LoadAs<double>(args[i]));
  }
  aotffi::StoreReturnWord(ret, sum);
}

}  // namespace

int main(int argc, char** argv) {
  size_t samples = 7;
  double sample_ms = 120.0;
  for (int i = 1; i < argc; ++i) {
    const std::string_view arg(argv[i]);
    if (arg == "--samples" && i + 1 < argc) {
      samples = static_cast<size_t>(std::strtoull(argv[++i], nullptr, 10));
    } else if (arg == "--ms" && i + 1 < argc) {
      sample_ms = std::strtod(argv[++i], nullptr);
    }
  }
  samples = std::max<size_t>(samples, 1);
  if (!std::isfinite(sample_ms) || sample_ms <= 0.0) {
    std::fprintf(stderr, "Invalid --ms value: expected a positive finite number\n");
    return 1;
  }

  std::printf("aotffi %.*s native microbenchmarks (%zu samples x %.0f ms, ABI=%.*s)\n",
              static_cast<int>(aotffi::GetVersion().size()), aotffi::GetVersion().data(), samples, sample_ms,
              static_cast<int>(aotffi::AbiKindName(aotffi::kHostAbi).size()),
              aotffi::AbiKindName(aotffi::kHostAbi).data());

  uint64_t sink = 0;

  // 1. Plan creation (ClassifyCallStatus)
  {
    const std::array<aotffi::TypeDesc, 4> scalar4 = {
      aotffi::TypeDesc{aotffi::TypeKind::kInt32},
      aotffi::TypeDesc{aotffi::TypeKind::kWString},
      aotffi::TypeDesc{aotffi::TypeKind::kDouble},
      aotffi::TypeDesc{aotffi::TypeKind::kWString},
    };
    aotffi::CallSignature sig;
    PrintRow("plan-create", "ClassifyCallStatus (4 args incl. wcstr)",
             Measure(
               [&](size_t) -> uint64_t {
                 const auto st = aotffi::ClassifyCallStatus({aotffi::TypeKind::kWString}, scalar4, 4, false, sig);
                 return st == aotffi::ClassifyStatus::kOk && sig.CanDirectFrame() ? 1u : 0u;
               },
               samples, sample_ms, 1u, sink));
  }

  // 2. Call execution: Point -> int32 (C direct vs ExecuteCall)
  {
    aotffi::StructLayout point;
    point.AddField(aotffi::TypeKind::kInt32);
    point.AddField(aotffi::TypeKind::kInt32);
    point.Finalize();
    const std::array<aotffi::TypeDesc, 1> args = {aotffi::TypeDesc::Struct(point)};
    aotffi::CallSignature sig;
    if (!aotffi::ClassifyCall({aotffi::TypeKind::kInt32}, args, 1, false, sig)) {
      return 2;
    }
    AotTestPoint p{.x = 17, .y = 25};
    auto* volatile c_fn = &aot_c_point_sum;
    void* fn = reinterpret_cast<void*>(&aot_c_point_sum);
    void* argv_p[1] = {&p};
    PrintRow(
      "call-exec", "Point -> int32 (C direct)",
      Measure([&](size_t) -> uint64_t { return static_cast<uint64_t>(c_fn(p)); }, samples, sample_ms, 42u, sink));
    PrintRow("call-exec", "Point -> int32 (ExecuteCall general)",
             Measure(
               [&](size_t) -> uint64_t {
                 int64_t ret = 0;
                 aotffi::ExecuteCall(sig, fn, &ret, argv_p);
                 return static_cast<uint64_t>(static_cast<int32_t>(ret));
               },
               samples, sample_ms, 42u, sink));
  }

  // 3. Call execution: wide string 4-arg (C direct vs ExecuteCall vs DirectCallFrame)
  {
    const std::array<aotffi::TypeDesc, 4> args = {
      aotffi::TypeDesc{aotffi::TypeKind::kInt32},
      aotffi::TypeDesc{aotffi::TypeKind::kWString},
      aotffi::TypeDesc{aotffi::TypeKind::kDouble},
      aotffi::TypeDesc{aotffi::TypeKind::kWString},
    };
    aotffi::CallSignature sig;
    if (!aotffi::ClassifyCall({aotffi::TypeKind::kWString}, args, 4, false, sig) || !sig.CanDirectFrame()) {
      return 3;
    }
    int32_t sel = 1;
    const wchar_t* left = L"alpha";
    double marker = 2.5;
    const wchar_t* right = L"beta";
    auto* volatile c_fn = &aot_select_wide_text;
    void* fn = reinterpret_cast<void*>(&aot_select_wide_text);
    void* argv_p[4] = {&sel, &left, &marker, &right};
    const uint64_t expect = static_cast<uint64_t>(left[0]);

    PrintRow("call-exec", "wcstr 4-arg (C direct)",
             Measure([&](size_t) -> uint64_t { return static_cast<uint64_t>(c_fn(sel, left, marker, right)[0]); },
                     samples, sample_ms, expect, sink));
    PrintRow("call-exec", "wcstr 4-arg (ExecuteCall general)",
             Measure(
               [&](size_t) -> uint64_t {
                 const wchar_t* ret = nullptr;
                 aotffi::ExecuteCall(sig, fn, &ret, argv_p);
                 return static_cast<uint64_t>(ret[0]);
               },
               samples, sample_ms, expect, sink));
    PrintRow("call-exec", "wcstr 4-arg (InvokeDirectFrame)",
             Measure(
               [&](size_t) -> uint64_t {
                 aotffi::DirectCallFrame df;
                 aotffi::InitDirectFrame(sig, df);
                 std::memcpy(sig.DirectAt(df, 0), &sel, sizeof(sel));
                 std::memcpy(sig.DirectAt(df, 1), &left, sizeof(left));
                 std::memcpy(sig.DirectAt(df, 2), &marker, sizeof(marker));
                 std::memcpy(sig.DirectAt(df, 3), &right, sizeof(right));
                 const wchar_t* ret = nullptr;
                 aotffi::InvokeDirectFrame(sig, df, fn, &ret);
                 return static_cast<uint64_t>(ret[0]);
               },
               samples, sample_ms, expect, sink));
  }

  // 4. Call execution: large 4097B by-value struct (C direct vs ExecuteCall)
  {
    aotffi::StructLayout large;
    large.AddArrayField(std::make_shared<aotffi::ArrayLayout>(aotffi::TypeKind::kUint8, 4097));
    large.Finalize();
    const std::array<aotffi::TypeDesc, 2> args = {
      aotffi::TypeDesc::Struct(large),
      aotffi::TypeDesc{aotffi::TypeKind::kInt32},
    };
    aotffi::CallSignature sig;
    if (!aotffi::ClassifyCall({aotffi::TypeKind::kUint32}, args, 2, false, sig)) {
      return 4;
    }
    AotTestBytes4097 payload{};
    payload.b[0] = 0x12;
    payload.b[4096] = 0x34;
    int32_t set_err = 0;
    auto* volatile c_fn = &aot_c_bytes4097_ends;
    void* fn = reinterpret_cast<void*>(&aot_c_bytes4097_ends);
    void* argv_p[2] = {&payload, &set_err};
    const uint64_t expect = static_cast<uint64_t>(aot_c_bytes4097_ends(payload, set_err));

    PrintRow("call-exec", "4097B struct by-val (C direct)",
             Measure([&](size_t) -> uint64_t { return static_cast<uint64_t>(c_fn(payload, set_err)); }, samples,
                     sample_ms, expect, sink));
    PrintRow("call-exec", "4097B struct by-val (ExecuteCall)",
             Measure(
               [&](size_t) -> uint64_t {
                 uint64_t ret = 0;
                 aotffi::ExecuteCall(sig, fn, &ret, argv_p);
                 return static_cast<uint32_t>(ret);
               },
               samples, sample_ms, expect, sink));
    const auto req = aotffi::GetCallScratchRequirement(sig, &expect);
    std::vector<uint8_t> ext_scratch(req.bytes + req.alignment);
    PrintRow("call-exec", "4097B struct by-val (ExecuteCall+span)",
             Measure(
               [&](size_t) -> uint64_t {
                 uint64_t ret = 0;
                 aotffi::ExecuteCall(sig, fn, &ret, argv_p, ext_scratch);
                 return static_cast<uint32_t>(ret);
               },
               samples, sample_ms, expect, sink));
  }

  // 5. Callback slot creation + retirement
  {
    const std::array<aotffi::TypeDesc, 2> args = {
      aotffi::TypeDesc{aotffi::TypeKind::kInt32},
      aotffi::TypeDesc{aotffi::TypeKind::kInt32},
    };
    aotffi::CallbackSignature cb_sig;
    if (!aotffi::ClassifyCallback(aotffi::TypeKind::kInt32, args, cb_sig)) {
      return 5;
    }
    PrintRow("cb-create", "CreateCallbackSlot + reset (2x i32)",
             Measure(
               [&](size_t) -> uint64_t {
                 aotffi::SlotHandle slot;
                 void* code = nullptr;
                 const bool ok = aotffi::CreateCallbackSlot({.sig = cb_sig, .handler = &AddCbHandler}, slot, code);
                 return ok && code != nullptr ? 1u : 0u;
               },
               samples, sample_ms, 1u, sink));

    // 6. Callback dispatch: C direct vs ordinary GP slot vs weak-owner slot vs 20-arg heap slot.
    // Keep at most one callback slot live at a time so the benchmark runs with AOTFFI_MAX_CALLBACKS=1.
    PrintRow(
      "cb-dispatch", "2x i32 (C direct)",
      Measure([&](size_t) -> uint64_t { return static_cast<uint64_t>(aot_c_invoke_cb_i32(&DirectCbAdd, 10, 27)); },
              samples, sample_ms, 42u, sink));
    {
      aotffi::SlotHandle plain_slot;
      void* plain_code = nullptr;
      if (!aotffi::CreateCallbackSlot({.sig = cb_sig, .handler = &AddCbHandler}, plain_slot, plain_code)) {
        return 6;
      }
      auto* plain_fn = reinterpret_cast<int32_t (*)(int32_t, int32_t)>(plain_code);
      PrintRow("cb-dispatch", "2x i32 (aotffi sequential GP slot)",
               Measure([&](size_t) -> uint64_t { return static_cast<uint64_t>(aot_c_invoke_cb_i32(plain_fn, 10, 27)); },
                       samples, sample_ms, 42u, sink));
    }
    {
      auto owner = std::make_shared<int>(1);
      aotffi::SlotHandle weak_slot;
      void* weak_code = nullptr;
      if (!aotffi::CreateCallbackSlot(
            {.sig = cb_sig, .handler = &AddCbHandler, .weak_owner = owner, .require_weak_lock = true}, weak_slot,
            weak_code)) {
        return 7;
      }
      auto* weak_fn = reinterpret_cast<int32_t (*)(int32_t, int32_t)>(weak_code);
      PrintRow("cb-dispatch", "2x i32 (aotffi weak-owner slot)",
               Measure([&](size_t) -> uint64_t { return static_cast<uint64_t>(aot_c_invoke_cb_i32(weak_fn, 10, 27)); },
                       samples, sample_ms, 42u, sink));
    }
    {
      std::array<aotffi::TypeDesc, 20> args20;
      std::fill_n(args20.begin(), 10, aotffi::TypeDesc{aotffi::TypeKind::kInt32});
      std::fill_n(args20.begin() + 10, 10, aotffi::TypeDesc{aotffi::TypeKind::kDouble});
      aotffi::CallbackSignature cb20_sig;
      if (!aotffi::ClassifyCallback(aotffi::TypeKind::kInt64, args20, cb20_sig)) {
        return 8;
      }
      aotffi::SlotHandle heap_slot;
      void* heap_code = nullptr;
      if (!aotffi::CreateCallbackSlot({.sig = cb20_sig, .handler = &TwentyArgsCbHandler}, heap_slot, heap_code)) {
        return 9;
      }
      auto* heap_fn = reinterpret_cast<AotTwentyArgsFn*>(heap_code);
      const uint64_t expect20 = static_cast<uint64_t>(aot_c_invoke_cb_20_args(heap_fn, 3));
      PrintRow("cb-dispatch", "20 mixed args (aotffi heap dispatch)",
               Measure([&](size_t) -> uint64_t { return static_cast<uint64_t>(aot_c_invoke_cb_20_args(heap_fn, 3)); },
                       samples, sample_ms, expect20, sink));
    }
  }

  if (sink == 0) {
    std::fprintf(stderr, "Unexpected zero checksum\n");
    return 10;
  }
  return 0;
}
