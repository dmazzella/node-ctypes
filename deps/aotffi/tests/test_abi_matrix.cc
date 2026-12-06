#include <algorithm>
#include <array>
#include <bit>
#include <cmath>
#include <cstring>
#include <latch>
#include <limits>
#include <memory>
#include <span>
#include <stdexcept>
#include <thread>
#include <tuple>
#include <type_traits>
#include <utility>
#include <vector>

#include "aotffi/aotffi.h"
#include "c_fixture.h"
#include "matrix_fixture.h"
#include "test_runner.h"

namespace {
using namespace aotffi;
using test::GuardedWord;
using K = TypeKind;

template <class T>
bool Same(T a, T b) {
  if constexpr (std::is_floating_point_v<T>) {
    if (std::isnan(a)) {
      return std::isnan(b);
    }
    if constexpr (std::is_same_v<T, float>) {
      return std::bit_cast<uint32_t>(a) == std::bit_cast<uint32_t>(b);
    } else if constexpr (std::is_same_v<T, double>) {
      return std::bit_cast<uint64_t>(a) == std::bit_cast<uint64_t>(b);
    } else {
      return a == b && (a != 0 || std::signbit(a) == std::signbit(b));
    }
  } else {
    return a == b;
  }
}

template <class T>
auto ScalarInputs() {
  if constexpr (std::is_same_v<T, void*>) {
    static int objects[2];
    return std::array<T, 3>{nullptr, &objects[0], &objects[1]};
  } else if constexpr (std::is_same_v<T, const char*>) {
    return std::array<T, 3>{nullptr, "matrix", ""};
  } else if constexpr (std::is_same_v<T, const wchar_t*>) {
    return std::array<T, 3>{nullptr, L"wide", L""};
  } else if constexpr (std::is_same_v<T, bool>) {
    return std::array{false, true};
  } else if constexpr (std::is_floating_point_v<T>) {
    using L = std::numeric_limits<T>;
    return std::array<T, 9>{T{0},     -T{0},         T{-2.75},       L::denorm_min(), L::lowest(),
                            L::max(), L::infinity(), -L::infinity(), L::quiet_NaN()};
  } else {
    using L = std::numeric_limits<T>;
    return std::array<T, 4>{L::lowest(), T{1}, static_cast<T>(L::max() / 2 + 1), L::max()};
  }
}

// Il risultato integrale stretto si confronta come parola, non solo nei bit bassi.
template <class T>
void CheckScalar(const void* bytes, T expected) {
  if constexpr (std::is_integral_v<T>) {
    AOTFFI_CHECK(LoadAs<AbiWord>(bytes) == static_cast<AbiWord>(expected));
  } else {
    AOTFFI_CHECK(Same(expected, LoadAs<T>(bytes)));
  }
}

void PackDirect(const CallSignature& sig, DirectCallFrame& frame, std::span<const TypeDesc> types, void** args) {
  InitDirectFrame(sig, frame);
  for (size_t i = 0; i < types.size(); ++i) {
    const K kind = types[i].type;
    if (kind == K::kFloat || kind == K::kDouble) {
      std::memcpy(sig.DirectAt(frame, i), args[i], TypeSize(kind));
    } else {
      const auto word = ExtendScalarToGpWord(kind, args[i]);
      std::memcpy(sig.DirectAt(frame, i), &word, sizeof(word));
    }
  }
}

template <class Fn>
SlotHandle Activate(CallbackSignature sig, CallbackHandler handler, void* context, Fn& fn) {
  SlotHandle handle;
  void* code = nullptr;
  AOTFFI_CHECK(AllocateCallbackSlot(handle, code));
  AOTFFI_CHECK(ActivateCallbackSlot(handle, {.sig = std::move(sig), .handler = handler, .context = context}));
  fn = reinterpret_cast<Fn>(code);
  return handle;
}

template <class T>
void Scalar(const char* name,
            K kind,
            T (*fn)(int32_t, T, double, T),
            T (*driver)(decltype(fn), int32_t, T, double, T)) {
  test::BeginCase(name);
  const TypeDesc types[]{{K::kInt32}, {kind}, {K::kDouble}, {kind}};
  CallSignature call;
  CallbackSignature cb;
  AOTFFI_CHECK(ClassifyCall({kind}, types, 4, false, call));
  if (kind != K::kWString && kind != K::kLongDouble) {
    AOTFFI_CHECK(call.CanDirectFrame());
  }
  AOTFFI_CHECK(ClassifyCallback(kind, types, cb));
  struct State {
    decltype(fn) oracle;
    int32_t select{};
    T left{}, right{};
    double marker{};
    unsigned calls = 0;
  } state{fn};
  decltype(fn) entry;
  auto handle = Activate(
    std::move(cb),
    [](void* ret, void** args, void* context) {
      auto& s = *static_cast<State*>(context);
      const auto select = LoadAs<int32_t>(args[0]);
      const T left = LoadAs<T>(args[1]), right = LoadAs<T>(args[3]);
      const double marker = LoadAs<double>(args[2]);
      AOTFFI_CHECK(select == s.select && marker == s.marker && Same(s.left, left) && Same(s.right, right));
      ++s.calls;
      StoreReturnWord(ret, s.oracle(select, left, marker, right));
    },
    &state, entry);
  const auto values = ScalarInputs<T>();
  for (size_t i = 0; i < values.size(); ++i) {
    state.left = values[i];
    state.right = values[(i + 1) % values.size()];
    for (unsigned side = 0; side < 4; ++side) {
      test::SetSample(4 * i + side);
      state.select = (side & 1) ? -11 : 37;
      state.marker = (side & 2) ? 0.5 : -7.5;
      const T expected = fn(state.select, state.left, state.marker, state.right);
      void* args[]{&state.select, &state.left, &state.marker, &state.right};
      alignas(16) std::array<std::byte, 32> out;
      out.fill(std::byte{0xa5});
      ExecuteCall(call, reinterpret_cast<void*>(fn), out.data(), args);
      CheckScalar(out.data(), expected);
      constexpr size_t used = std::is_integral_v<T> ? sizeof(AbiWord) : sizeof(T);
      AOTFFI_CHECK(std::ranges::all_of(std::span(out).subspan(used), [](auto b) { return b == std::byte{0xa5}; }));
      if (call.CanDirectFrame()) {
        DirectCallFrame frame;
        GuardedWord direct;
        PackDirect(call, frame, types, args);
        InvokeDirectFrame(call, frame, reinterpret_cast<void*>(fn), &direct.result);
        direct.CheckBounds();
        CheckScalar(&direct.result, expected);
      }
      const auto before = state.calls;
      AOTFFI_CHECK(Same(expected, driver(entry, state.select, state.left, state.marker, state.right)));
      AOTFFI_CHECK(state.calls == before + 1);
    }
  }
}

void TestScalars() {
#define CHECK_SCALAR(id, T, kind) Scalar(#id, K::kind, &aot_select_##id, &aot_drive_##id);
  AOT_MATRIX_SCALARS(CHECK_SCALAR)
#undef CHECK_SCALAR
  test::BeginCase("void");
  const TypeDesc types[]{{K::kPointer}, {K::kInt16}, {K::kDouble}};
  CallSignature call;
  AOTFFI_CHECK(ClassifyCall({K::kVoid}, types, 3, false, call) && call.CanDirectFrame());
  int32_t value = 21, expected = value;
  int32_t* pointer = &value;
  int16_t delta = -3;
  double scale = 2;
  void* args[]{&pointer, &delta, &scale};
  aot_matrix_store(&expected, delta, scale);
  ExecuteCall(call, reinterpret_cast<void*>(&aot_matrix_store), nullptr, args);
  AOTFFI_CHECK(value == expected);
  value = 21;
  DirectCallFrame frame;
  PackDirect(call, frame, types, args);
  InvokeDirectFrame(call, frame, reinterpret_cast<void*>(&aot_matrix_store), nullptr);
  AOTFFI_CHECK(value == expected);
  CallbackSignature cb;
  AOTFFI_CHECK(ClassifyCallback(K::kVoid, types, cb));
  decltype(&aot_matrix_store) entry;
  auto handle = Activate(
    std::move(cb),
    [](void*, void** argv, void*) {
      aot_matrix_store(LoadAs<int32_t*>(argv[0]), LoadAs<int16_t>(argv[1]), LoadAs<double>(argv[2]));
    },
    nullptr, entry);
  AOTFFI_CHECK(aot_matrix_drive_store(entry) == expected);
}

template <class T>
constexpr K LaneKind() {
  if constexpr (std::is_same_v<T, int8_t>) {
    return K::kInt8;
  } else if constexpr (std::is_same_v<T, uint16_t>) {
    return K::kUint16;
  } else if constexpr (std::is_same_v<T, int32_t>) {
    return K::kInt32;
  } else if constexpr (std::is_same_v<T, uint64_t>) {
    return K::kUint64;
  } else if constexpr (std::is_same_v<T, float>) {
    return K::kFloat;
  } else {
    static_assert(std::is_same_v<T, double>);
    return K::kDouble;
  }
}

template <class T>
T LaneValue(size_t i, unsigned variant) {
  const int base = static_cast<int>((i * 11 + variant * 7) % 29 + 1);
  if constexpr (std::is_floating_point_v<T>) {
    return static_cast<T>(-base - 0.25);
  } else if constexpr (std::is_signed_v<T>) {
    return static_cast<T>(-base);
  } else {
    return static_cast<T>(3 * base);
  }
}

template <class... Ts, size_t... I>
void Fixed(const char* name, int64_t (*fn)(Ts...), int64_t (*drive)(decltype(fn), Ts...), std::index_sequence<I...>) {
  test::BeginCase(name);
  constexpr size_t n = sizeof...(Ts);
  const std::array<TypeDesc, n> types{{TypeDesc{LaneKind<Ts>()}...}};
  CallSignature call;
  CallbackSignature cb;
  AOTFFI_CHECK(ClassifyCall({K::kInt64}, types, n, false, call));
  AOTFFI_CHECK(call.CanDirectFrame() == (n <= 32));
  AOTFFI_CHECK(ClassifyCallback(K::kInt64, types, cb));
  struct State {
    decltype(fn) oracle;
    std::tuple<Ts...> values;
    unsigned calls = 0;
  } state{fn, {}};
  decltype(fn) entry;
  auto handle = Activate(
    std::move(cb),
    [](void* ret, void** args, void* ctx) {
      auto& s = *static_cast<State*>(ctx);
      AOTFFI_CHECK(((LoadAs<Ts>(args[I]) == std::get<I>(s.values)) && ...));
      ++s.calls;
      StoreReturnWord(ret, s.oracle(LoadAs<Ts>(args[I])...));
    },
    &state, entry);
  for (unsigned v = 0; v < n + 3; ++v) {
    test::SetSample(v);
    state.values = std::tuple<Ts...>{(v < 3 || I == v - 3 ? LaneValue<Ts>(I, v) : Ts{})...};
    std::array<void*, n> args{static_cast<void*>(&std::get<I>(state.values))...};
    const int64_t expected = std::apply(fn, state.values);
    GuardedWord out;
    ExecuteCall(call, reinterpret_cast<void*>(fn), &out.result, args.data());
    out.CheckBounds();
    CheckScalar(&out.result, expected);
    if (call.CanDirectFrame()) {
      DirectCallFrame frame;
      GuardedWord direct;
      PackDirect(call, frame, types, args.data());
      InvokeDirectFrame(call, frame, reinterpret_cast<void*>(fn), &direct.result);
      direct.CheckBounds();
      CheckScalar(&direct.result, expected);
    }
    AOTFFI_CHECK(drive(entry, std::get<I>(state.values)...) == expected);
    AOTFFI_CHECK(state.calls == v + 1);
  }
}

void TestFixedArities() {
  test::BeginCase("nullary-void");
  CallSignature call;
  AOTFFI_CHECK(ClassifyCall({K::kVoid}, {}, 0, false, call) && call.CanDirectFrame());
  const auto before = aot_matrix_ticks();
  ExecuteCall(call, reinterpret_cast<void*>(&aot_matrix_tick), nullptr, nullptr);
  AOTFFI_CHECK(aot_matrix_ticks() == before + 1);
  DirectCallFrame frame;
  InitDirectFrame(call, frame);
  InvokeDirectFrame(call, frame, reinterpret_cast<void*>(&aot_matrix_tick), nullptr);
  AOTFFI_CHECK(aot_matrix_ticks() == before + 2);

  test::BeginCase("nullary-word");
  AOTFFI_CHECK(ClassifyCall({K::kUint64}, {}, 0, false, call) && call.CanDirectFrame());
  GuardedWord general, direct;
  ExecuteCall(call, reinterpret_cast<void*>(&aot_matrix_ticks), &general.result, nullptr);
  InitDirectFrame(call, frame);
  InvokeDirectFrame(call, frame, reinterpret_cast<void*>(&aot_matrix_ticks), &direct.result);
  AOTFFI_CHECK(general.result == aot_matrix_ticks() && direct.result == general.result);
  general.CheckBounds();
  direct.CheckBounds();

  test::BeginCase("nullary-sret");
  StructLayout stamp;
  stamp.AddArrayField(std::make_shared<ArrayLayout>(K::kUint8, sizeof(AotArray_b17)));
  AOTFFI_CHECK(ClassifyCall({K::kStruct, &stamp}, {}, 0, false, call));
  const auto expected = aot_matrix_stamp();
  AotArray_b17 out{};
  ExecuteCall(call, reinterpret_cast<void*>(&aot_matrix_stamp), &out, nullptr);
  AOTFFI_CHECK(std::ranges::equal(expected.lane, out.lane));

#define CHECK_FIXED(n) Fixed(#n, &aot_fixed_##n, &aot_drive_fixed_##n, std::make_index_sequence<n>{});
  AOT_MATRIX_ARITIES(CHECK_FIXED)
#undef CHECK_FIXED
}

template <class A, class T, size_t N>
void Aggregate(const char* name,
               K leaf,
               A (*transform)(AOT_FP_PREFIX, A, int32_t, double),
               int64_t (*drive)(int64_t (*)(AOT_FP_PREFIX, A, int32_t, double), const double*, A, int32_t, double)) {
  test::BeginCase(name);
  StructLayout layout;
  layout.AddArrayField(std::make_shared<ArrayLayout>(leaf, N), alignof(A));
  layout.Finalize();
  AOTFFI_CHECK(layout.GetSize() == sizeof(A) && layout.GetAlignment() == alignof(A));
  const TypeDesc agg{K::kStruct, &layout};
  std::array<TypeDesc, 10> types;
  types.fill({K::kDouble});
  types[7] = agg;
  types[8] = {K::kInt32};
  CallSignature call;
  CallbackSignature cb;
  AOTFFI_CHECK(ClassifyCall(agg, types, types.size(), false, call));
  AOTFFI_CHECK(ClassifyCallback(K::kInt64, types, cb));
  struct State {
    std::array<double, 7> p{-3, 2, -1, 1, -1, 2, -1};
    A in{};
    int32_t tag = 9;
    double tail = 3;
    unsigned calls = 0;
  } s;
  using Inspect = int64_t (*)(AOT_FP_PREFIX, A, int32_t, double);
  Inspect entry;
  auto handle = Activate(
    std::move(cb),
    [](void* ret, void** args, void* ctx) {
      auto& state = *static_cast<State*>(ctx);
      for (size_t i = 0; i < 7; ++i) {
        AOTFFI_CHECK(LoadAs<double>(args[i]) == state.p[i]);
      }
      AOTFFI_CHECK(LoadAs<int32_t>(args[8]) == state.tag && LoadAs<double>(args[9]) == state.tail);
      const A recv = LoadAs<A>(args[7]);
      int64_t sum = state.tag;
      for (size_t i = 0; i < N; ++i) {
        AOTFFI_CHECK(recv.lane[i] == state.in.lane[i]);
        sum += static_cast<int64_t>(recv.lane[i] * 4) * static_cast<int64_t>(i + 1);
      }
      ++state.calls;
      StoreReturnWord(ret, sum);
    },
    &s, entry);
  for (unsigned v = 0; v < 3; ++v) {
    test::SetSample(v);
    for (size_t i = 0; i < N; ++i) {
      const auto lane = (i * 17 + v * 13) % 127;
      if constexpr (std::is_floating_point_v<T>) {
        s.in.lane[i] = static_cast<T>(static_cast<double>(lane) - 50.25);
      } else {
        s.in.lane[i] = static_cast<T>(lane);
      }
    }
    const A original = s.in;
    const auto& p = s.p;
    const A expected = transform(p[0], p[1], p[2], p[3], p[4], p[5], p[6], s.in, s.tag, s.tail);
    struct Output {
      AbiWord before = 0x123456789abcdef0ULL;
      A value{};
      std::array<uint8_t, 8> guard;
    } out;
    out.guard.fill(0x5a);
    void* args[]{&s.p[0], &s.p[1], &s.p[2], &s.p[3], &s.p[4], &s.p[5], &s.p[6], &s.in, &s.tag, &s.tail};
    ExecuteCall(call, reinterpret_cast<void*>(transform), &out.value, args);
    AOTFFI_CHECK(out.before == 0x123456789abcdef0ULL &&
                 std::ranges::all_of(out.guard, [](auto x) { return x == 0x5a; }));
    int64_t digest = s.tag;
    for (size_t i = 0; i < N; ++i) {
      AOTFFI_CHECK(out.value.lane[i] == expected.lane[i] && original.lane[i] == s.in.lane[i]);
      digest += static_cast<int64_t>(original.lane[i] * 4) * static_cast<int64_t>(i + 1);
    }
    AOTFFI_CHECK(drive(entry, p.data(), s.in, s.tag, s.tail) == digest);
    AOTFFI_CHECK(s.calls == v + 1);
  }
}

#define CHECK_AGG(id, T, n, kind) \
  Aggregate<AotArray_##id, T, n>(#id, K::kind, &aot_transform_##id, &aot_drive_array_##id);
void TestByteAggregates() {
  AOT_MATRIX_BLOBS(CHECK_AGG)
}
void TestFloatingAggregates() {
  AOT_MATRIX_FLOAT_ARRAYS(CHECK_AGG) AOT_MATRIX_PACKED(CHECK_AGG)
}
#undef CHECK_AGG

void TestMixedBanks() {
  StructLayout gp_fp, fp_gp;
  gp_fp.AddField(K::kUint64);
  gp_fp.AddField(K::kDouble);
  fp_gp.AddField(K::kDouble);
  fp_gp.AddField(K::kUint64);
  const TypeDesc gi{K::kStruct, &gp_fp}, fi{K::kStruct, &fp_gp};
  test::BeginCase("gp-exhausted");
  std::array<TypeDesc, 8> gp;
  gp.fill({K::kUint64});
  gp[6] = gi;
  gp[7] = {K::kDouble};
  CallSignature call;
  AOTFFI_CHECK(ClassifyCall(fi, gp, 8, false, call));
  uint64_t g[]{1, 3, 7, 17, 31, 53};
  AotIntFloat in{0x8000000000000042ULL, -7.25};
  double tail = 3.5;
  void* args[]{g, g + 1, g + 2, g + 3, g + 4, g + 5, &in, &tail};
  auto oracle = aot_after_six_gp(g[0], g[1], g[2], g[3], g[4], g[5], in, tail);
  AotFloatInt out{};
  ExecuteCall(call, reinterpret_cast<void*>(&aot_after_six_gp), &out, args);
  AOTFFI_CHECK(out.f == oracle.f && out.i == oracle.i);
  test::BeginCase("fp-exhausted");
  std::array<TypeDesc, 10> fp;
  fp.fill({K::kDouble});
  fp[8] = fi;
  fp[9] = {K::kUint64};
  AOTFFI_CHECK(ClassifyCall(gi, fp, 10, false, call));
  double p[]{1, -2, 3.5, 4.25, -5, 6.5, 7, -8};
  uint64_t last = 0xfedcba9876543210ULL;
  void* fargs[]{p, p + 1, p + 2, p + 3, p + 4, p + 5, p + 6, p + 7, &out, &last};
  const auto ref = aot_after_eight_fp(p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7], out, last);
  AotIntFloat got{};
  ExecuteCall(call, reinterpret_cast<void*>(&aot_after_eight_fp), &got, fargs);
  AOTFFI_CHECK(got.i == ref.i && got.f == ref.f);
}

template <class... T>
void VarCase(const char* fmt, T... tail) {
  [[maybe_unused]] auto kind = []<class V>(V) {
    if constexpr (std::is_same_v<V, double>) {
      return K::kDouble;
    } else if constexpr (std::is_same_v<V, uint64_t>) {
      return K::kUint64;
    } else {
      static_assert(std::is_same_v<V, int>);
      return K::kInt32;
    }
  };
  int tag = -3;
  double scale = 2;
  std::array<TypeDesc, 3 + sizeof...(T)> types{{{K::kInt32}, {K::kDouble}, {K::kString}, {kind(tail)}...}};
  std::array<void*, 3 + sizeof...(T)> ptrs{{&tag, &scale, &fmt, static_cast<void*>(&tail)...}};
  for (bool prefix : {false, true}) {
    test::BeginCase(fmt[0] ? fmt : "empty-suffix");
    const size_t named = prefix ? 3 : 1;
    test::SetSample(named);
    AOTFFI_CHECK(std::strlen(fmt) == sizeof...(T));
    const auto t = std::span(types).subspan(prefix ? 0 : 2);
    const auto args = std::span(ptrs).subspan(prefix ? 0 : 2);
    const auto expected = prefix ? aot_matrix_var_prefix(tag, scale, fmt, tail...) : aot_matrix_var(fmt, tail...);
    void* fn = prefix ? reinterpret_cast<void*>(&aot_matrix_var_prefix) : reinterpret_cast<void*>(&aot_matrix_var);
    CallSignature call;
    AOTFFI_CHECK(ClassifyCall({K::kUint64}, t, named, true, call) && call.CanDirectFrame());
    GuardedWord general, direct;
    ExecuteCall(call, fn, &general.result, args.data());
    DirectCallFrame frame;
    PackDirect(call, frame, t, args.data());
    InvokeDirectFrame(call, frame, fn, &direct.result);
    AOTFFI_CHECK(general.result == expected && direct.result == expected);
    general.CheckBounds();
    direct.CheckBounds();
  }
}

void TestVariadics() {
  const uint64_t wide = 0xfedcba9876543210ULL;
  VarCase("");
  VarCase("i", -17);
  VarCase("d", -3.25);
  VarCase("u", wide);
  VarCase("iduid", -7, 2.25, wide, 19, -4.5);
  VarCase("ddddddddd", 1.25, 2.5, -3.75, 4., 5.25, -6.5, 7.75, 8., 9.25);
  VarCase("iiiiiiiii", 1, -2, 3, -4, 5, -6, 7, -8, 9);
  VarCase("udiudiudiudiudiudi", wide, 1.25, -2, wide - 1, -3.5, 4, wide - 2, 5.75, -6, wide - 3, 7., 8, wide - 4, -9.25,
          10, wide - 5, 11.5, -12);
}

template <class A>
void VarAggregate(const char* name, uint64_t (*fn)(unsigned, ...)) {
  StructLayout layout;
  A value{};
  for (size_t i = 0; i < sizeof(value.lane); ++i) {
    value.lane[i] = static_cast<uint8_t>(0xe1u - i);
  }
  layout.AddArrayField(std::make_shared<ArrayLayout>(K::kUint8, sizeof(value.lane)));
  std::array<uint64_t, 7> gp{3, 5, 11, 17, 29, 43, 61};
  uint64_t tail = 0xeeddbbcc12345678ULL;
  for (unsigned lead : {5u, 6u, 7u}) {
    test::BeginCase(name);
    test::SetSample(lead + 1);
    std::array<TypeDesc, 10> types;
    std::array<void*, 10> args;
    types[0] = {K::kUint32};
    args[0] = &lead;
    uint64_t expected = lead;
    for (size_t i = 0; i < lead; ++i) {
      types[i + 1] = {K::kUint64};
      args[i + 1] = &gp[i];
      expected = 131 * expected + gp[i];
    }
    for (auto byte : value.lane) {
      expected = 131 * expected + byte;
    }
    expected ^= tail;
    types[lead + 1] = {K::kStruct, &layout};
    args[lead + 1] = &value;
    types[lead + 2] = {K::kUint64};
    args[lead + 2] = &tail;
    CallSignature call;
    AOTFFI_CHECK(ClassifyCall({K::kUint64}, std::span(types).first(lead + 3), 1, true, call));
    GuardedWord got;
    ExecuteCall(call, reinterpret_cast<void*>(fn), &got.result, args.data());
    AOTFFI_CHECK(got.result == expected);
    got.CheckBounds();
  }
}

void TestVariadicAggregates() {
#define CHECK_VAR_BLOB(id) VarAggregate<AotArray_##id>(#id, &aot_var_##id);
  AOT_VAR_BLOBS(CHECK_VAR_BLOB)
#undef CHECK_VAR_BLOB
}

void TestSharedLayouts() {
  auto child = std::make_shared<StructLayout>(true);
  child->AddField(K::kFloat);
  child->AddField(K::kFloat);
  for (unsigned level = 0; level < 2; ++level) {
    auto outer = std::make_shared<StructLayout>(true);
    outer->AddField(K::kUnion, child);
    outer->AddField(K::kUnion, child);
    child = std::move(outer);
  }
  auto lanes = std::make_shared<ArrayLayout>(K::kUnion, 3, child);
  StructLayout first, last;
  first.AddField(K::kUint32);
  first.AddArrayField(lanes);
  last.AddArrayField(lanes);
  last.AddField(K::kUint32);
  const TypeDesc first_type{K::kStruct, &first}, last_type{K::kStruct, &last};
  const auto check = [&]<class In, class Out>(const char* name, TypeDesc input, TypeDesc output, In in,
                                              Out (*fn)(In, uint32_t, double)) {
    test::BeginCase(name);
    AOTFFI_CHECK(input.struct_info->GetSize() == sizeof(In) && output.struct_info->GetSize() == sizeof(Out));
    const TypeDesc types[]{input, {K::kUint32}, {K::kDouble}};
    uint32_t tag = 0xf15eU;
    double delta = -2.25;
    CallSignature call;
    AOTFFI_CHECK(ClassifyCall(output, types, 3, false, call));
    for (unsigned i = 0; i < 4; ++i) {
      test::SetSample(i);
      in.tag = 17 + i;
      for (unsigned j = 0; j < 3; ++j) {
        in.lanes[j].a.a.x = i == 3 || i == j ? (static_cast<float>(j) + 0.5f) : 0.0f;
      }
      const auto expected = fn(in, tag, delta);
      void* args[]{&in, &tag, &delta};
      Out got{};
      ExecuteCall(call, reinterpret_cast<void*>(fn), &got, args);
      AOTFFI_CHECK(got.tag == expected.tag);
      for (size_t j = 0; j < 3; ++j) {
        AOTFFI_CHECK(got.lanes[j].a.a.x == expected.lanes[j].a.a.x);
      }
    }
  };
  check("shared-at-4-8-12", first_type, last_type, AotTagFirst{}, &aot_flip_tag);
  check("shared-at-0-4-8", last_type, first_type, AotTagLast{}, &aot_flip_lanes);
}

void TestPlans() {
  StructLayout record;
  record.AddField(K::kInt32);
  ArrayLayout array(K::kDouble, 2);
  auto winlong = std::make_shared<StructLayout>(false, AbiKind::kWin64);
  winlong->AddField(K::kLong);
  const TypeDesc good{K::kInt32};
  struct Invalid {
    const char* name;
    TypeDesc desc;
  };
  const Invalid invalid[]{{"missing-layout", {K::kStruct}},
                          {"wrong-scalar-kind", {K::kDouble, &record}},
                          {"two-layouts", {K::kStruct, &record, &array}},
                          {"wrong-array-tag", {K::kStruct, nullptr, &array}},
                          {"invalid-kind", {static_cast<K>(-1)}}};
  for (auto abi : {AbiKind::kWin64, AbiKind::kSysV, AbiKind::kLinuxArm64, AbiKind::kWinArm64, AbiKind::kAppleArm64}) {
    for (const auto& item : invalid) {
      test::BeginCase(item.name);
      test::SetSample(static_cast<unsigned>(abi));
      CallSignature call;
      CallbackSignature cb;
      AOTFFI_CHECK(ClassifyCall(good, {&good, 1}, 1, false, call, abi));
      AOTFFI_CHECK(ClassifyCallback(K::kInt32, {&good, 1}, cb, abi));
      AOTFFI_CHECK(!ClassifyCall(item.desc, {&good, 1}, 1, false, call, abi));
      AOTFFI_CHECK(!call.prepared && !call.CanDirectFrame());
      AOTFFI_CHECK(!ClassifyCallback(K::kInt32, {&item.desc, 1}, cb, abi) && !cb.prepared);
      AOTFFI_CHECK(!ClassifyCall(good, {&item.desc, 1}, 1, false, call, abi));
      AOTFFI_CHECK(ClassifyCall(good, {}, 0, false, call, abi) && call.args.empty());
      AOTFFI_CHECK(ClassifyCallback(K::kDouble, {}, cb, abi) && cb.args.empty());
    }
    test::BeginCase("nested-data-model");
    test::SetSample(static_cast<unsigned>(abi));
    ArrayLayout longs(K::kStruct, 2, winlong);
    TypeDesc agg{K::kArray, nullptr, &longs};
    CallSignature c;
    CallbackSignature cb;
    const bool compatible = abi == AbiKind::kWin64 || abi == AbiKind::kWinArm64;
    AOTFFI_CHECK(ClassifyCall(agg, {&agg, 1}, 1, false, c, abi) == compatible);
    AOTFFI_CHECK(ClassifyCallback(K::kVoid, {&agg, 1}, cb, abi) == compatible);
  }
  test::BeginCase("reprepare-and-move-assign");
  CallSignature call, assigned;
  const TypeDesc byte{K::kInt8};
  AOTFFI_CHECK(ClassifyCall(byte, {&byte, 1}, 1, false, call));
  AOTFFI_CHECK(ClassifyCall({K::kDouble}, {}, 0, false, assigned));
  assigned = std::move(call);
  AOTFFI_CHECK(!call.IsHostExecutable() && !call.CanDirectFrame() && assigned.IsHostExecutable());
  AOTFFI_CHECK(ClassifyCall({K::kFloat}, {}, 0, false, call) && call.args.empty());
  int8_t n = -7;
  void* argv[]{&n};
  AbiWord word = 0;
  ExecuteCall(assigned, reinterpret_cast<void*>(&aot_c_neg_i8), &word, argv);
  AOTFFI_CHECK(word == 7);
  AOTFFI_CHECK(!ClassifyCall(byte, {&byte, 1}, 2, true, assigned) && !assigned.IsHostExecutable());
  bool rejected = false;
  try {
    ExecuteCall(assigned, reinterpret_cast<void*>(&aot_c_neg_i8), &word, argv);
  } catch (const std::logic_error&) {
    rejected = true;
  }
  AOTFFI_CHECK(rejected && ClassifyCall(byte, {&byte, 1}, 1, false, assigned));
  n = 19;
  ExecuteCall(assigned, reinterpret_cast<void*>(&aot_c_neg_i8), &word, argv);
  AOTFFI_CHECK(word == static_cast<AbiWord>(-19));
}

void TestLifetime() {
  test::BeginCase("weak-owner-expires");
  CallbackSignature sig;
  const TypeDesc fp_input{K::kDouble};
  AOTFFI_CHECK(ClassifyCallback(K::kDouble, {&fp_input, 1}, sig));
  SlotHandle h;
  void* code = nullptr;
  AOTFFI_CHECK(AllocateCallbackSlot(h, code));
  int calls = 0;
  auto owner = std::make_shared<int>(7);
  AOTFFI_CHECK(ActivateCallbackSlot(h, {.sig = std::move(sig),
                                        .handler =
                                          [](void* ret, void**, void* ctx) {
                                            ++*static_cast<int*>(ctx);
                                            StoreReturnWord(ret, 3.25);
                                          },
                                        .context = &calls,
                                        .weak_owner = owner,
                                        .require_weak_lock = true}));
  auto fp = reinterpret_cast<double (*)(double)>(code);
  AOTFFI_CHECK(fp(19.75) == 3.25 && calls == 1);
  owner.reset();
  AOTFFI_CHECK(fp(19.75) == 0.0 && calls == 1);
  h.reset();

  test::BeginCase("reentrant-caller");
  struct Recursive {
    int32_t (*self)(int32_t, int32_t);
    unsigned calls;
  } recursion{};
  const TypeDesc ints[]{{K::kInt32}, {K::kInt32}};
  AOTFFI_CHECK(ClassifyCallback(K::kInt32, ints, sig));
  auto nested = Activate(
    std::move(sig),
    [](void* ret, void** args, void* context) {
      auto& r = *static_cast<Recursive*>(context);
      const int32_t depth = LoadAs<int32_t>(args[0]), tag = LoadAs<int32_t>(args[1]);
      ++r.calls;
      const int32_t inner = depth ? aot_c_invoke_cb_i32(r.self, depth - 1, tag + 5) : 0;
      AOTFFI_CHECK(LoadAs<int32_t>(args[0]) == depth && LoadAs<int32_t>(args[1]) == tag);
      StoreReturnWord(ret, inner + tag);
    },
    &recursion, recursion.self);
  AOTFFI_CHECK(aot_c_invoke_cb_i32(recursion.self, 3, 7) == 58 && recursion.calls == 4);
  nested.reset();

  test::BeginCase("retire-two-active-callers");
  struct State {
    std::latch entered{2}, first{1}, last{1};
  } gate;
  const TypeDesc i32{K::kInt32};
  AOTFFI_CHECK(ClassifyCallback(K::kInt32, {&i32, 1}, sig));
  owner = std::make_shared<int>(9);
  const std::weak_ptr<int> observed = owner;
  AOTFFI_CHECK(AllocateCallbackSlot(h, code));
  const auto index = h.get();
  AOTFFI_CHECK(ActivateCallbackSlot(h, {.sig = std::move(sig),
                                        .handler =
                                          [](void* ret, void** args, void* ctx) {
                                            auto& state = *static_cast<State*>(ctx);
                                            state.entered.count_down();
                                            const auto v = LoadAs<int32_t>(args[0]);
                                            (v == 11 ? state.first : state.last).wait();
                                            StoreReturnWord(ret, v + 10);
                                          },
                                        .context = &gate,
                                        .strong_owner = std::move(owner)}));
  auto fn = reinterpret_cast<int32_t (*)(int32_t)>(code);
  std::array<int32_t, 2> result{};
  std::thread a([&] { result[0] = fn(11); }), b([&] { result[1] = fn(-3); });
  gate.entered.wait();
  SlotHandle moved = std::move(h);
  AOTFFI_CHECK(!h && moved.code_ptr() == code);
  moved.reset();
  AOTFFI_CHECK(!observed.expired());
  SlotHandle replacement;
  void* next = nullptr;
  std::vector<SlotHandle> others(kMaxCallbacks - 1);
  for (auto& spare : others) {
    AOTFFI_CHECK(AllocateCallbackSlot(spare, next) && spare.get() != index);
  }
  AOTFFI_CHECK(!AllocateCallbackSlot(replacement, next) && !observed.expired());
  gate.first.count_down();
  a.join();
  AOTFFI_CHECK(!AllocateCallbackSlot(replacement, next) && !observed.expired());
  gate.last.count_down();
  b.join();
  AOTFFI_CHECK(result[0] == 21 && result[1] == 7 && observed.expired());
  AOTFFI_CHECK(AllocateCallbackSlot(replacement, next));
  AOTFFI_CHECK(replacement.get() == index);
}

constexpr test::Group groups[] = {
  {"scalar", TestScalars},       {"fixed", TestFixedArities},
  {"bytes", TestByteAggregates}, {"hfa", TestFloatingAggregates},
  {"mixed", TestMixedBanks},     {"layout", TestSharedLayouts},
  {"variadic", TestVariadics},   {"var-aggregates", TestVariadicAggregates},
  {"plans", TestPlans},          {"lifetime", TestLifetime},
};

}  // namespace

const aotffi::test::Suite aotffi::test::suite{"matrix", groups};
