#pragma once

// Firme scalari esatte e aggregati ABI comuni (piccoli GP/SSE, HFA AArch64,
// indiretti fino a 64 B) su AArch64, x86-64 System V e Win64.
#include <algorithm>
#include <array>
#include <bit>
#include <concepts>
#include <memory>
#include <ranges>
#include <span>
#include <type_traits>
#include <utility>

#include "abi/call_plan.h"
#include "types/c_types.h"

// Gli invoker condividono una definizione fra le unità C++, ma non sono
// simboli pubblici della libreria caricata da Node.
#if defined(__GNUC__) && !defined(_WIN32)
#pragma GCC visibility push(hidden)
#endif

namespace ctypes::abi::direct {

enum class Abi { None, AArch64, SysV, Win64 };

#if (defined(__aarch64__) || defined(_M_ARM64)) && !defined(__ILP32__)
#define CTYPES_DIRECT_ABI_64 1
inline constexpr Abi kAbi = Abi::AArch64;
#elif (defined(__x86_64__) || defined(_M_X64)) && defined(_WIN32)
#define CTYPES_DIRECT_ABI_64 1
inline constexpr Abi kAbi = Abi::Win64;
#elif defined(__x86_64__) && !defined(__ILP32__)
#define CTYPES_DIRECT_ABI_64 1
inline constexpr Abi kAbi = Abi::SysV;
#else
#define CTYPES_DIRECT_ABI_64 0
inline constexpr Abi kAbi = Abi::None;
#endif

using Invoker = FixedInvoker;
inline constexpr size_t kMaxHomogeneousInt32Args = 12;

#if CTYPES_DIRECT_ABI_64
static_assert(sizeof(void*) == 8);

extern "C" {
using CFunctionType = int32_t(int32_t);
}
inline constexpr bool kCFunctionTypesCompatible = std::same_as<CFunctionType, int32_t(int32_t)>;
inline constexpr size_t kArgClassCount = 3;

template <typename T>
concept Scalar = std::integral<T> || std::same_as<T, float> || std::same_as<T, double>;

template <typename R>
concept ScalarResult = std::is_void_v<R> || Scalar<R>;

template <typename T>
concept Aggregate = std::is_class_v<T> && std::is_trivially_copyable_v<T>;

template <typename T>
concept DirectValue = Scalar<T> || Aggregate<T>;

template <typename R>
concept DirectResult = std::is_void_v<R> || DirectValue<R>;

// Forme POD ABI-equivalenti per struct e HFA fino a 64 byte.
struct Bytes4 {
  uint32_t w0;
};
struct Bytes8 {
  uint64_t w0;
};
struct Bytes12 {
  uint32_t w0, w1, w2;
};
struct Bytes16 {
  uint64_t w0, w1;
};
struct Bytes24 {
  uint64_t w[3];
};
struct Bytes32 {
  uint64_t w[4];
};
struct Bytes40 {
  uint64_t w[5];
};
struct Bytes48 {
  uint64_t w[6];
};
struct Bytes56 {
  uint64_t w[7];
};
struct Bytes64 {
  uint64_t w[8];
};

struct HfaF1 {
  float v[1];
};
struct HfaF2 {
  float v[2];
};
struct HfaF3 {
  float v[3];
};
struct HfaF4 {
  float v[4];
};
struct HfaD1 {
  double v[1];
};
struct HfaD2 {
  double v[2];
};
struct HfaD3 {
  double v[3];
};
struct HfaD4 {
  double v[4];
};

struct SysvGD {
  uint64_t a;
  double b;
};
struct SysvDG {
  double a;
  uint64_t b;
};
struct SysvSse12 {
  float a, b, c;
};
struct SysvGS12 {
  uint32_t a, b;
  float c;
};
struct SysvSG12 {
  float a, b;
  uint32_t c;
};

static_assert(sizeof(Bytes4) == 4 && alignof(Bytes4) == 4);
static_assert(sizeof(Bytes8) == 8 && alignof(Bytes8) == 8);
static_assert(sizeof(Bytes12) == 12 && alignof(Bytes12) == 4);
static_assert(sizeof(Bytes16) == 16 && alignof(Bytes16) == 8);
static_assert(sizeof(Bytes24) == 24 && alignof(Bytes24) == 8);
static_assert(sizeof(Bytes32) == 32 && alignof(Bytes32) == 8);
static_assert(sizeof(Bytes40) == 40 && alignof(Bytes40) == 8);
static_assert(sizeof(Bytes48) == 48 && alignof(Bytes48) == 8);
static_assert(sizeof(Bytes56) == 56 && alignof(Bytes56) == 8);
static_assert(sizeof(Bytes64) == 64 && alignof(Bytes64) == 8);
static_assert(sizeof(HfaF1) == 4 && alignof(HfaF1) == 4);
static_assert(sizeof(HfaF2) == 8 && alignof(HfaF2) == 4);
static_assert(sizeof(HfaF3) == 12 && alignof(HfaF3) == 4);
static_assert(sizeof(HfaF4) == 16 && alignof(HfaF4) == 4);
static_assert(sizeof(HfaD1) == 8 && alignof(HfaD1) == 8);
static_assert(sizeof(HfaD2) == 16 && alignof(HfaD2) == 8);
static_assert(sizeof(HfaD3) == 24 && alignof(HfaD3) == 8);
static_assert(sizeof(HfaD4) == 32 && alignof(HfaD4) == 8);
static_assert(sizeof(SysvGD) == 16 && alignof(SysvGD) == 8);
static_assert(sizeof(SysvDG) == 16 && alignof(SysvDG) == 8);
static_assert(sizeof(SysvSse12) == 12 && alignof(SysvSse12) == 4);
static_assert(sizeof(SysvGS12) == 12 && alignof(SysvGS12) == 4);
static_assert(sizeof(SysvSG12) == 12 && alignof(SysvSG12) == 4);

template <typename T>
inline constexpr bool kSysvUsesSse =
  std::same_as<T, float> || std::same_as<T, double> || std::same_as<T, HfaF1> || std::same_as<T, HfaD1> ||
  std::same_as<T, HfaD2> || std::same_as<T, SysvGD> || std::same_as<T, SysvDG> || std::same_as<T, SysvSse12> ||
  std::same_as<T, SysvGS12> || std::same_as<T, SysvSG12>;

// Win64 variadico: passa ciascun argomento come double in modo che il compilatore
// lo copi sia in XMM sia nel registro intero, preservando i bit esatti nei 32 bit bassi.
template <Scalar T>
[[nodiscard]] constexpr double ToWin64DualReg(T value) noexcept {
  if constexpr (std::same_as<T, double>) {
    return value;
  } else if constexpr (std::same_as<T, float>) {
    return std::bit_cast<double>(static_cast<uint64_t>(std::bit_cast<uint32_t>(value)));
  } else if constexpr (std::signed_integral<T>) {
    return std::bit_cast<double>(static_cast<uint64_t>(static_cast<int64_t>(value)));
  } else {
    return std::bit_cast<double>(static_cast<uint64_t>(value));
  }
}

template <DirectResult R, DirectValue... A>
inline R CallDirectValue(void* fn, A... a) {
  if constexpr (kAbi == Abi::SysV && (kSysvUsesSse<A> || ...)) {
    // SysV x86-64: prototipo con ... così AL riporta il numero di registri XMM usati
    // senza promuovere gli argomenti dichiarati prima di ... (float resta float).
    using Fn = R (*)(A..., ...);
    return reinterpret_cast<Fn>(fn)(a...);
  } else if constexpr (kAbi == Abi::Win64 && sizeof...(A) >= 2 && (std::is_floating_point_v<A> || ...) &&
                       (Scalar<A> && ...)) {
    // Win64: per >= 2 argomenti scalari con FP il prototipo variadico duplica in XMM e GP.
    using Fn = R (*)(...);
    return reinterpret_cast<Fn>(fn)(ToWin64DualReg(a)...);
  } else {
    using Fn = R (*)(A...);
    return reinterpret_cast<Fn>(fn)(a...);
  }
}

template <DirectResult R, DirectValue... A, size_t... Is>
inline void InvokeImpl(void* fn, [[maybe_unused]] void** args, [[maybe_unused]] void* ret, std::index_sequence<Is...>) {
  if constexpr (std::is_void_v<R>) {
    CallDirectValue<void, A...>(fn, LoadAs<A>(args[Is])...);
  } else {
    StoreReturnValue(ret, CallDirectValue<R, A...>(fn, LoadAs<A>(args[Is])...));
  }
}

template <DirectResult R, DirectValue... A>
void Invoke(void* fn, void** args, void* ret) {
  InvokeImpl<R, A...>(fn, args, ret, std::index_sequence_for<A...>{});
}

template <ScalarResult R, Scalar A0, Scalar A1>
[[nodiscard]] inline R InvokeBinaryScalar(void* fn, A0 a0, A1 a1) {
  if constexpr (kAbi == Abi::SysV && (kSysvUsesSse<A0> || kSysvUsesSse<A1>)) {
    using Fn = R (*)(A0, A1, ...);
    return reinterpret_cast<Fn>(fn)(a0, a1);
  } else if constexpr (kAbi == Abi::Win64 && (std::is_floating_point_v<A0> || std::is_floating_point_v<A1>)) {
    using Fn = R (*)(...);
    return reinterpret_cast<Fn>(fn)(ToWin64DualReg(a0), ToWin64DualReg(a1));
  } else {
    using Fn = R (*)(A0, A1);
    return reinterpret_cast<Fn>(fn)(a0, a1);
  }
}

enum class AggregateShape : uint8_t {
  kNone,
  kBytes4,
  kBytes8,
  kBytes12,
  kBytes16,
  kBytes24,
  kBytes32,
  kBytes40,
  kBytes48,
  kBytes56,
  kBytes64,
  kHfaF1,
  kHfaF2,
  kHfaF3,
  kHfaF4,
  kHfaD1,
  kHfaD2,
  kHfaD3,
  kHfaD4,
  kSysvGD,
  kSysvDG,
  kSysvSse12,
  kSysvGS12,
  kSysvSG12,
};

[[nodiscard]] constexpr AggregateShape ClassifySmallGp(size_t size) noexcept {
  switch (size) {
    case 4:
      return AggregateShape::kBytes4;
    case 8:
      return AggregateShape::kBytes8;
    case 12:
      return AggregateShape::kBytes12;
    case 16:
      return AggregateShape::kBytes16;
    default:
      return AggregateShape::kNone;
  }
}

[[nodiscard]] constexpr AggregateShape ClassifyIndirect(size_t size) noexcept {
  switch (size) {
    case 24:
      return AggregateShape::kBytes24;
    case 32:
      return AggregateShape::kBytes32;
    case 40:
      return AggregateShape::kBytes40;
    case 48:
      return AggregateShape::kBytes48;
    case 56:
      return AggregateShape::kBytes56;
    case 64:
      return AggregateShape::kBytes64;
    default:
      return AggregateShape::kNone;
  }
}

[[nodiscard]] inline bool ContainsUnion(const aotffi::StructLayout& layout) noexcept {
  if (layout.IsUnion()) {
    return true;
  }
  for (const auto& field : layout.GetFields()) {
    if (field.struct_type && ContainsUnion(*field.struct_type)) {
      return true;
    }
    if (field.array_type) {
      if (const auto elem = field.array_type->GetElementStruct(); elem && ContainsUnion(*elem)) {
        return true;
      }
    }
  }
  return false;
}

[[nodiscard]] inline AggregateShape ClassifyAggregate(const aotffi::StructLayout* info, [[maybe_unused]] bool for_arg) {
  if constexpr (kAbi == Abi::None) {
    return AggregateShape::kNone;
  }
  if (info == nullptr || !info->IsFinalized() || info->HasEffectiveMemoryClass() || ContainsUnion(*info)) {
    return AggregateShape::kNone;
  }
  const aotffi::AggregateSummary s = aotffi::SummarizeAggregate(aotffi::TypeDesc::Struct(*info));
  if (s.abi_class == aotffi::AggregateAbiClass::kInvalid || s.memory_class || s.size == 0 ||
      s.size > kMaxDirectAggregateSize || s.align > 8) {
    return AggregateShape::kNone;
  }

  if constexpr (kAbi == Abi::Win64) {
    return s.size <= 16 ? ClassifySmallGp(s.size) : ClassifyIndirect(s.size);
  } else if constexpr (kAbi == Abi::AArch64) {
    if (s.abi_class == aotffi::AggregateAbiClass::kAArch64Hfa) {
      if (s.hfa_elem_size == 4 && s.hfa_count >= 1 && s.hfa_count <= 4 && s.size == s.hfa_count * 4 && s.align == 4) {
        constexpr std::array<AggregateShape, 4> kHfaF{AggregateShape::kHfaF1, AggregateShape::kHfaF2,
                                                      AggregateShape::kHfaF3, AggregateShape::kHfaF4};
        return kHfaF[s.hfa_count - 1];
      }
      if (s.hfa_elem_size == 8 && s.hfa_count >= 1 && s.hfa_count <= 4 && s.size == s.hfa_count * 8 && s.align == 8) {
        constexpr std::array<AggregateShape, 4> kHfaD{AggregateShape::kHfaD1, AggregateShape::kHfaD2,
                                                      AggregateShape::kHfaD3, AggregateShape::kHfaD4};
        return kHfaD[s.hfa_count - 1];
      }
      return AggregateShape::kNone;
    }
    if (s.abi_class == aotffi::AggregateAbiClass::kSmallGp) {
      return ClassifySmallGp(s.size);
    }
    if (s.abi_class == aotffi::AggregateAbiClass::kMemory) {
      return ClassifyIndirect(s.size);
    }
    return AggregateShape::kNone;
  } else if constexpr (kAbi == Abi::SysV) {
    if (s.abi_class == aotffi::AggregateAbiClass::kMemory) {
      return s.size > 16 ? ClassifyIndirect(s.size) : AggregateShape::kNone;
    }
    const auto e0 = s.eb0;
    const auto e1 = s.eb1;
    if (s.size == 4) {
      return e0 == aotffi::EightbyteMode::kSse  ? AggregateShape::kHfaF1
             : e0 == aotffi::EightbyteMode::kGp ? AggregateShape::kBytes4
                                                : AggregateShape::kNone;
    }
    if (s.size == 8) {
      return e0 == aotffi::EightbyteMode::kSse  ? AggregateShape::kHfaD1
             : e0 == aotffi::EightbyteMode::kGp ? AggregateShape::kBytes8
                                                : AggregateShape::kNone;
    }
    if (s.size == 12) {
      if (e0 == aotffi::EightbyteMode::kGp && e1 == aotffi::EightbyteMode::kGp) {
        return AggregateShape::kBytes12;
      }
      if (e0 == aotffi::EightbyteMode::kSse && e1 == aotffi::EightbyteMode::kSse) {
        return AggregateShape::kSysvSse12;
      }
      if (e0 == aotffi::EightbyteMode::kGp && e1 == aotffi::EightbyteMode::kSse) {
        return AggregateShape::kSysvGS12;
      }
      if (e0 == aotffi::EightbyteMode::kSse && e1 == aotffi::EightbyteMode::kGp) {
        return AggregateShape::kSysvSG12;
      }
      return AggregateShape::kNone;
    }
    if (s.size == 16) {
      if (e0 == aotffi::EightbyteMode::kGp && e1 == aotffi::EightbyteMode::kGp) {
        return AggregateShape::kBytes16;
      }
      if (e0 == aotffi::EightbyteMode::kGp && e1 == aotffi::EightbyteMode::kSse) {
        return AggregateShape::kSysvGD;
      }
      if (e0 == aotffi::EightbyteMode::kSse && e1 == aotffi::EightbyteMode::kGp) {
        return AggregateShape::kSysvDG;
      }
      if (e0 == aotffi::EightbyteMode::kSse && e1 == aotffi::EightbyteMode::kSse) {
        return AggregateShape::kHfaD2;
      }
    }
    return AggregateShape::kNone;
  } else {
    return AggregateShape::kNone;
  }
}

template <typename Factory>
constexpr Invoker VisitAggregate(AggregateShape shape, Factory make) {
  switch (shape) {
    case AggregateShape::kBytes4:
      return make.template operator()<Bytes4>();
    case AggregateShape::kBytes8:
      return make.template operator()<Bytes8>();
    case AggregateShape::kBytes12:
      return make.template operator()<Bytes12>();
    case AggregateShape::kBytes16:
      return make.template operator()<Bytes16>();
    case AggregateShape::kBytes24:
      return make.template operator()<Bytes24>();
    case AggregateShape::kBytes32:
      return make.template operator()<Bytes32>();
    case AggregateShape::kBytes40:
      return make.template operator()<Bytes40>();
    case AggregateShape::kBytes48:
      return make.template operator()<Bytes48>();
    case AggregateShape::kBytes56:
      return make.template operator()<Bytes56>();
    case AggregateShape::kBytes64:
      return make.template operator()<Bytes64>();
    case AggregateShape::kHfaF1:
      if constexpr (kAbi == Abi::AArch64 || kAbi == Abi::SysV) {
        return make.template operator()<HfaF1>();
      } else {
        return nullptr;
      }
    case AggregateShape::kHfaF2:
      if constexpr (kAbi == Abi::AArch64) {
        return make.template operator()<HfaF2>();
      } else {
        return nullptr;
      }
    case AggregateShape::kHfaF3:
      if constexpr (kAbi == Abi::AArch64) {
        return make.template operator()<HfaF3>();
      } else {
        return nullptr;
      }
    case AggregateShape::kHfaF4:
      if constexpr (kAbi == Abi::AArch64) {
        return make.template operator()<HfaF4>();
      } else {
        return nullptr;
      }
    case AggregateShape::kHfaD1:
      if constexpr (kAbi == Abi::AArch64 || kAbi == Abi::SysV) {
        return make.template operator()<HfaD1>();
      } else {
        return nullptr;
      }
    case AggregateShape::kHfaD2:
      if constexpr (kAbi == Abi::AArch64 || kAbi == Abi::SysV) {
        return make.template operator()<HfaD2>();
      } else {
        return nullptr;
      }
    case AggregateShape::kHfaD3:
      if constexpr (kAbi == Abi::AArch64) {
        return make.template operator()<HfaD3>();
      } else {
        return nullptr;
      }
    case AggregateShape::kHfaD4:
      if constexpr (kAbi == Abi::AArch64) {
        return make.template operator()<HfaD4>();
      } else {
        return nullptr;
      }
    case AggregateShape::kSysvGD:
      if constexpr (kAbi == Abi::SysV) {
        return make.template operator()<SysvGD>();
      } else {
        return nullptr;
      }
    case AggregateShape::kSysvDG:
      if constexpr (kAbi == Abi::SysV) {
        return make.template operator()<SysvDG>();
      } else {
        return nullptr;
      }
    case AggregateShape::kSysvSse12:
      if constexpr (kAbi == Abi::SysV) {
        return make.template operator()<SysvSse12>();
      } else {
        return nullptr;
      }
    case AggregateShape::kSysvGS12:
      if constexpr (kAbi == Abi::SysV) {
        return make.template operator()<SysvGS12>();
      } else {
        return nullptr;
      }
    case AggregateShape::kSysvSG12:
      if constexpr (kAbi == Abi::SysV) {
        return make.template operator()<SysvSG12>();
      } else {
        return nullptr;
      }
    case AggregateShape::kNone:
    default:
      return nullptr;
  }
}

[[nodiscard]] constexpr bool MatchesI32(CType type) noexcept {
  return type == CType::CTYPES_INT32 || (sizeof(long) == 4 && type == CType::CTYPES_LONG) ||
         (sizeof(wchar_t) == 4 && std::is_signed_v<wchar_t> && type == CType::CTYPES_WCHAR);
}

[[nodiscard]] constexpr bool MatchesU32(CType type) noexcept {
  return type == CType::CTYPES_UINT32 || (sizeof(unsigned long) == 4 && type == CType::CTYPES_ULONG) ||
         (sizeof(wchar_t) == 4 && std::is_unsigned_v<wchar_t> && type == CType::CTYPES_WCHAR);
}

[[nodiscard]] constexpr bool MatchesI64(CType type) noexcept {
  return type == CType::CTYPES_INT64 || type == CType::CTYPES_SSIZE_T ||
         (sizeof(long) == 8 && type == CType::CTYPES_LONG);
}

[[nodiscard]] constexpr bool MatchesU64(CType type) noexcept {
  return type == CType::CTYPES_UINT64 || type == CType::CTYPES_SIZE_T ||
         (sizeof(unsigned long) == 8 && type == CType::CTYPES_ULONG);
}

// c_bool come uint8_t (stessa ABI): un byte diverso da 0/1 restituito dalla
// funzione C non è un bool C++ valido.
template <typename Factory>
constexpr Invoker VisitScalar(CType type, Factory make) {
  if (type == CType::CTYPES_BOOL) {
    return make.template operator()<uint8_t>();
  }
  if (type == CType::CTYPES_POINTER) {
    return make.template operator()<uintptr_t>();
  }
  if (MatchesI32(type)) {
    return make.template operator()<int32_t>();
  }
  if (MatchesU32(type)) {
    return make.template operator()<uint32_t>();
  }
  if (MatchesI64(type)) {
    return make.template operator()<int64_t>();
  }
  if (MatchesU64(type)) {
    return make.template operator()<uint64_t>();
  }
  return VisitScalarCType(type, make, []() -> Invoker { return nullptr; });
}

template <typename T>
[[nodiscard]] constexpr bool Matches(CType type) {
  bool matches = false;
  VisitScalar(type, [&matches]<typename U>() -> Invoker {
    matches = std::same_as<T, U>;
    return nullptr;
  });
  return matches;
}

inline constexpr size_t kPtrCoreCount = 6;

template <size_t Code>
using PtrCoreArg = std::conditional_t<
  Code == 0,
  int32_t,
  std::conditional_t<
    Code == 1,
    uint32_t,
    std::conditional_t<Code == 2,
                       int64_t,
                       std::conditional_t<Code == 3, uint64_t, std::conditional_t<Code == 4, double, float>>>>>;

[[nodiscard]] constexpr int PtrCoreCode(CType type) noexcept {
  if (MatchesI32(type)) {
    return 0;
  }
  if (MatchesU32(type)) {
    return 1;
  }
  if (MatchesI64(type)) {
    return 2;
  }
  if (MatchesU64(type)) {
    return 3;
  }
  if (type == CType::CTYPES_DOUBLE) {
    return 4;
  }
  if (type == CType::CTYPES_FLOAT) {
    return 5;
  }
  return -1;
}

template <size_t Code>
using CoreArg = std::conditional_t<Code == 0, int32_t, std::conditional_t<Code == 1, double, float>>;

template <size_t Code, size_t N, typename R, typename... Acc>
constexpr Invoker BuildCore() {
  if constexpr (N == 0) {
    return &Invoke<R, Acc...>;
  } else {
    return BuildCore<Code / kArgClassCount, N - 1, R, Acc..., CoreArg<Code % kArgClassCount>>();
  }
}

template <size_t Code, size_t N, typename R, typename... Acc>
constexpr Invoker BuildPtrPrefix() {
  if constexpr (N == 0) {
    return &Invoke<R, uintptr_t, Acc...>;
  } else {
    return BuildPtrPrefix<Code / kPtrCoreCount, N - 1, R, Acc..., PtrCoreArg<Code % kPtrCoreCount>>();
  }
}

constexpr size_t Pow(size_t base, size_t exponent) {
  return exponent == 0 ? 1 : base * Pow(base, exponent - 1);
}

template <typename R, size_t N, size_t... Codes>
constexpr auto MakeRow(std::index_sequence<Codes...>) {
  return std::array<Invoker, sizeof...(Codes)>{BuildCore<Codes, N, R>()...};
}

template <typename R, size_t N>
inline constexpr auto kRow = MakeRow<R, N>(std::make_index_sequence<Pow(kArgClassCount, N)>{});

template <typename R, size_t TailN, size_t... Codes>
constexpr auto MakePtrRow(std::index_sequence<Codes...>) {
  return std::array<Invoker, sizeof...(Codes)>{BuildPtrPrefix<Codes, TailN, R>()...};
}

template <typename R, size_t TailN>
inline constexpr auto kPtrRow = MakePtrRow<R, TailN>(std::make_index_sequence<Pow(kPtrCoreCount, TailN)>{});

template <typename R>
Invoker SelectCore(size_t count, size_t code) {
  switch (count) {
    case 2:
      return kRow<R, 2>[code];
    case 3:
      return kRow<R, 3>[code];
    case 4:
      return kRow<R, 4>[code];
    default:
      return nullptr;
  }
}

template <typename R>
Invoker SelectPtrCore(size_t tail_count, size_t code) {
  switch (tail_count) {
    case 2:
      return kPtrRow<R, 2>[code];
    case 3:
      return kPtrRow<R, 3>[code];
    default:
      return nullptr;
  }
}

template <typename T, size_t>
using Repeated = T;

template <typename R, typename A, size_t... Is>
constexpr Invoker Repeat(std::index_sequence<Is...>) {
  return &Invoke<R, Repeated<A, Is>...>;
}

template <typename R, typename A>
Invoker SelectHomogeneous(size_t count) {
  switch (count) {
    case 2:
      return Repeat<R, A>(std::make_index_sequence<2>{});
    case 3:
      return Repeat<R, A>(std::make_index_sequence<3>{});
    case 4:
      return Repeat<R, A>(std::make_index_sequence<4>{});
    default:
      return nullptr;
  }
}

template <ScalarResult R>
Invoker SelectForResult(std::span<const CType> args) {
  if (args.empty()) {
    return &Invoke<R>;
  }
  if (args.size() == 1) {
    return VisitScalar(args[0], []<Scalar A>() -> Invoker { return &Invoke<R, A>; });
  }
  if constexpr (std::is_void_v<R> || std::same_as<R, int32_t> || std::same_as<R, double> || std::same_as<R, float>) {
    size_t code = 0, weight = 1;
    bool core = true;
    for (const auto type : args) {
      if (Matches<int32_t>(type)) {
      } else if (Matches<double>(type)) {
        code += weight;
      } else if (Matches<float>(type)) {
        code += 2 * weight;
      } else {
        core = false;
        break;
      }
      weight *= kArgClassCount;
    }
    if (core) {
      return SelectCore<R>(args.size(), code);
    }
  }
  if (args[0] == CType::CTYPES_POINTER) {
    if (std::ranges::all_of(args, [](CType type) { return type == CType::CTYPES_POINTER; })) {
      return SelectHomogeneous<R, uintptr_t>(args.size());
    }
    if (args.size() == 2) {
      if (args[1] == CType::CTYPES_POINTER) {
        return nullptr;
      }
      return VisitScalar(args[1], []<Scalar A1>() -> Invoker { return &Invoke<R, uintptr_t, A1>; });
    }
    if constexpr (std::is_void_v<R> || std::same_as<R, int32_t> || std::same_as<R, uint32_t> ||
                  std::same_as<R, int64_t> || std::same_as<R, uint64_t> || std::same_as<R, uintptr_t> ||
                  std::same_as<R, double> || std::same_as<R, float>) {
      size_t code = 0;
      size_t weight = 1;
      for (const CType type : args.subspan(1)) {
        const int c = PtrCoreCode(type);
        if (c < 0) {
          return nullptr;
        }
        code += static_cast<size_t>(c) * weight;
        weight *= kPtrCoreCount;
      }
      return SelectPtrCore<R>(args.size() - 1, code);
    } else {
      return nullptr;
    }
  }
  return VisitScalar(args[0], [args]<Scalar A>() -> Invoker {
    if constexpr (!std::is_void_v<R> && !std::same_as<R, A>) {
      return nullptr;
    } else {
      if (!std::ranges::all_of(args, [](CType type) { return Matches<A>(type); })) {
        return nullptr;
      }
      return SelectHomogeneous<R, A>(args.size());
    }
  });
}

template <typename R>
Invoker SelectHomogeneousInt32ForResult(size_t count) noexcept {
  switch (count) {
    case 5:
      return Repeat<R, int32_t>(std::make_index_sequence<5>{});
    case 6:
      return Repeat<R, int32_t>(std::make_index_sequence<6>{});
    case 7:
      return Repeat<R, int32_t>(std::make_index_sequence<7>{});
    case 8:
      return Repeat<R, int32_t>(std::make_index_sequence<8>{});
    case 9:
      return Repeat<R, int32_t>(std::make_index_sequence<9>{});
    case 10:
      return Repeat<R, int32_t>(std::make_index_sequence<10>{});
    case 11:
      return Repeat<R, int32_t>(std::make_index_sequence<11>{});
    case 12:
      return Repeat<R, int32_t>(std::make_index_sequence<12>{});
    default:
      return nullptr;
  }
}

[[nodiscard]] inline Invoker SelectHomogeneousInt32(CType result, std::span<const CType> args) noexcept {
  if (!kCFunctionTypesCompatible || args.size() < 5 || args.size() > kMaxHomogeneousInt32Args ||
      !std::ranges::all_of(args, MatchesI32)) {
    return nullptr;
  }
  if (result == CType::CTYPES_VOID) {
    return SelectHomogeneousInt32ForResult<void>(args.size());
  }
  if (MatchesI32(result)) {
    return SelectHomogeneousInt32ForResult<int32_t>(args.size());
  }
  if (MatchesI64(result)) {
    return SelectHomogeneousInt32ForResult<int64_t>(args.size());
  }
  return nullptr;
}

[[nodiscard]] constexpr bool CanInvokeHomogeneousInt32(CType result, size_t count) noexcept {
  return kCFunctionTypesCompatible && count >= 1 && count <= kMaxHomogeneousInt32Args &&
         (result == CType::CTYPES_VOID || MatchesI32(result) || MatchesI64(result));
}

template <typename R, size_t... Is>
AOTFFI_ALWAYS_INLINE void CallHomogeneousInt32At(void* fn,
                                                 const int32_t* v,
                                                 [[maybe_unused]] void* ret,
                                                 std::index_sequence<Is...>) {
  using Fn = R (*)(Repeated<int32_t, Is>...);
  if constexpr (std::is_void_v<R>) {
    reinterpret_cast<Fn>(fn)(v[Is]...);
  } else {
    StoreReturnValue(ret, reinterpret_cast<Fn>(fn)(v[Is]...));
  }
}

template <typename R>
inline void InvokeHomogeneousInt32Typed(void* fn, const int32_t* v, size_t count, void* ret) {
  switch (count) {
    case 1:
      CallHomogeneousInt32At<R>(fn, v, ret, std::make_index_sequence<1>{});
      return;
    case 2:
      CallHomogeneousInt32At<R>(fn, v, ret, std::make_index_sequence<2>{});
      return;
    case 3:
      CallHomogeneousInt32At<R>(fn, v, ret, std::make_index_sequence<3>{});
      return;
    case 4:
      CallHomogeneousInt32At<R>(fn, v, ret, std::make_index_sequence<4>{});
      return;
    case 5:
      CallHomogeneousInt32At<R>(fn, v, ret, std::make_index_sequence<5>{});
      return;
    case 6:
      CallHomogeneousInt32At<R>(fn, v, ret, std::make_index_sequence<6>{});
      return;
    case 7:
      CallHomogeneousInt32At<R>(fn, v, ret, std::make_index_sequence<7>{});
      return;
    case 8:
      CallHomogeneousInt32At<R>(fn, v, ret, std::make_index_sequence<8>{});
      return;
    case 9:
      CallHomogeneousInt32At<R>(fn, v, ret, std::make_index_sequence<9>{});
      return;
    case 10:
      CallHomogeneousInt32At<R>(fn, v, ret, std::make_index_sequence<10>{});
      return;
    case 11:
      CallHomogeneousInt32At<R>(fn, v, ret, std::make_index_sequence<11>{});
      return;
    case 12:
      CallHomogeneousInt32At<R>(fn, v, ret, std::make_index_sequence<12>{});
      return;
    default:
      return;
  }
}

inline void InvokeHomogeneousInt32(void* fn, CType result, const int32_t* v, size_t count, void* ret) {
  if (MatchesI64(result)) {
    InvokeHomogeneousInt32Typed<int64_t>(fn, v, count, ret);
  } else if (MatchesI32(result)) {
    InvokeHomogeneousInt32Typed<int32_t>(fn, v, count, ret);
  } else if (result == CType::CTYPES_VOID) {
    InvokeHomogeneousInt32Typed<void>(fn, v, count, ret);
  }
}

template <typename Factory>
constexpr Invoker VisitCommonScalar(CType type, Factory make) {
  if (type == CType::CTYPES_POINTER) {
    return make.template operator()<uintptr_t>();
  }
  if (Matches<int32_t>(type)) {
    return make.template operator()<int32_t>();
  }
  if (Matches<uint32_t>(type)) {
    return make.template operator()<uint32_t>();
  }
  if (Matches<int64_t>(type)) {
    return make.template operator()<int64_t>();
  }
  if (Matches<uint64_t>(type)) {
    return make.template operator()<uint64_t>();
  }
  if (Matches<float>(type)) {
    return make.template operator()<float>();
  }
  if (Matches<double>(type)) {
    return make.template operator()<double>();
  }
  return nullptr;
}

template <typename Layout, typename LayoutPtr>
[[nodiscard]] inline Invoker SelectAggregate(CType result,
                                             std::span<const CType> args,
                                             const Layout* return_struct,
                                             std::span<const LayoutPtr> arg_structs) {
  if (result == CType::CTYPES_STRUCT) {
    const AggregateShape ret_shape = ClassifyAggregate(return_struct, false);
    if (ret_shape == AggregateShape::kNone) {
      return nullptr;
    }
    return VisitAggregate(ret_shape, [&]<Aggregate R>() -> Invoker {
      if (args.empty()) {
        return &Invoke<R>;
      }
      if (args.size() == 1) {
        if (args[0] == CType::CTYPES_STRUCT) {
          const AggregateShape arg_shape =
            arg_structs.empty() ? AggregateShape::kNone : ClassifyAggregate(std::to_address(arg_structs[0]), true);
          return arg_shape == ret_shape ? &Invoke<R, R> : nullptr;
        }
        return VisitCommonScalar(args[0], []<Scalar A>() -> Invoker { return &Invoke<R, A>; });
      }
      if (args.size() == 2 && args[0] == args[1]) {
        if (args[0] == CType::CTYPES_STRUCT) {
          const AggregateShape s0 =
            arg_structs.size() < 2 ? AggregateShape::kNone : ClassifyAggregate(std::to_address(arg_structs[0]), true);
          const AggregateShape s1 =
            arg_structs.size() < 2 ? AggregateShape::kNone : ClassifyAggregate(std::to_address(arg_structs[1]), true);
          return s0 == ret_shape && s1 == ret_shape ? &Invoke<R, R, R> : nullptr;
        }
        if (Matches<int32_t>(args[0])) {
          return &Invoke<R, int32_t, int32_t>;
        }
        if (Matches<float>(args[0])) {
          return &Invoke<R, float, float>;
        }
        if (Matches<double>(args[0])) {
          return &Invoke<R, double, double>;
        }
      }
      return nullptr;
    });
  }

  if (args.size() == 2 && args[0] == CType::CTYPES_STRUCT && args[1] == CType::CTYPES_STRUCT &&
      arg_structs.size() >= 2) {
    const AggregateShape s0 = ClassifyAggregate(std::to_address(arg_structs[0]), true);
    const AggregateShape s1 = ClassifyAggregate(std::to_address(arg_structs[1]), true);
    if (s0 != AggregateShape::kNone && s0 == s1) {
      return VisitAggregate(s0, [result]<Aggregate A>() -> Invoker {
        if (result == CType::CTYPES_VOID) {
          return &Invoke<void, A, A>;
        }
        return VisitCommonScalar(result, []<Scalar R>() -> Invoker { return &Invoke<R, A, A>; });
      });
    }
  }

  if (args.size() == 2 && args[0] == CType::CTYPES_STRUCT && args[1] != CType::CTYPES_STRUCT && !arg_structs.empty()) {
    const AggregateShape s0 = ClassifyAggregate(std::to_address(arg_structs[0]), true);
    if (s0 != AggregateShape::kNone && Matches<int32_t>(args[1]) && Matches<int32_t>(result)) {
      return VisitAggregate(s0, []<Aggregate A>() -> Invoker { return &Invoke<int32_t, A, int32_t>; });
    }
  }

  if (args.size() == 1 && args[0] == CType::CTYPES_STRUCT) {
    const AggregateShape arg_shape =
      arg_structs.empty() ? AggregateShape::kNone : ClassifyAggregate(std::to_address(arg_structs[0]), true);
    if (arg_shape == AggregateShape::kNone) {
      return nullptr;
    }
    return VisitAggregate(arg_shape, [result]<Aggregate A>() -> Invoker {
      if (result == CType::CTYPES_VOID) {
        return &Invoke<void, A>;
      }
      return VisitCommonScalar(result, []<Scalar R>() -> Invoker { return &Invoke<R, A>; });
    });
  }

  return nullptr;
}

template <typename Layout, typename LayoutPtr>
[[nodiscard]] inline Invoker Select(CType result,
                                    std::span<const CType> args,
                                    const Layout* return_struct,
                                    std::span<const LayoutPtr> arg_structs) {
  if (!kCFunctionTypesCompatible || args.size() > kMaxDirectArgs) {
    return nullptr;
  }
  if (result == CType::CTYPES_STRUCT || std::ranges::any_of(args, [](CType t) { return t == CType::CTYPES_STRUCT; })) {
    return SelectAggregate(result, args, return_struct, arg_structs);
  }
  if (result == CType::CTYPES_VOID) {
    return SelectForResult<void>(args);
  }
  return VisitScalar(result, [args]<Scalar R>() { return SelectForResult<R>(args); });
}

#else

template <typename R, typename A0, typename A1>
[[nodiscard]] inline R InvokeBinaryScalar(void* fn, A0 a0, A1 a1) {
  using Fn = R (*)(A0, A1);
  return reinterpret_cast<Fn>(fn)(a0, a1);
}

[[nodiscard]] inline Invoker SelectHomogeneousInt32(CType, std::span<const CType>) noexcept {
  return nullptr;
}

[[nodiscard]] constexpr bool CanInvokeHomogeneousInt32(CType, size_t) noexcept {
  return false;
}

inline void InvokeHomogeneousInt32(void*, CType, const int32_t*, size_t, void*) noexcept {}

template <typename Layout, typename LayoutPtr>
[[nodiscard]] inline Invoker Select(CType, std::span<const CType>, const Layout*, std::span<const LayoutPtr>) noexcept {
  return nullptr;
}

#endif

#undef CTYPES_DIRECT_ABI_64

}  // namespace ctypes::abi::direct

#if defined(__GNUC__) && !defined(_WIN32)
#pragma GCC visibility pop
#endif
