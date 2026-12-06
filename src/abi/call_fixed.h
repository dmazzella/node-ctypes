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

template <DirectResult R, DirectValue... A, size_t... Is>
inline void InvokeImpl(void* fn, [[maybe_unused]] void** args, [[maybe_unused]] void* ret, std::index_sequence<Is...>) {
  if constexpr (kAbi == Abi::SysV && (kSysvUsesSse<A> || ...)) {
    // SysV x86-64: prototipo con ... così AL riporta il numero di registri XMM usati
    // senza promuovere gli argomenti dichiarati prima di ... (float resta float).
    using Fn = R (*)(A..., ...);
    if constexpr (std::is_void_v<R>) {
      reinterpret_cast<Fn>(fn)(LoadAs<A>(args[Is])...);
    } else {
      StoreReturnValue(ret, reinterpret_cast<Fn>(fn)(LoadAs<A>(args[Is])...));
    }
  } else if constexpr (kAbi == Abi::Win64 && sizeof...(A) >= 2 && (std::is_floating_point_v<A> || ...) &&
                       (Scalar<A> && ...)) {
    // Win64: per >= 2 argomenti scalari con FP il prototipo variadico duplica in XMM e GP.
    using Fn = R (*)(...);
    if constexpr (std::is_void_v<R>) {
      reinterpret_cast<Fn>(fn)(ToWin64DualReg(LoadAs<A>(args[Is]))...);
    } else {
      StoreReturnValue(ret, reinterpret_cast<Fn>(fn)(ToWin64DualReg(LoadAs<A>(args[Is]))...));
    }
  } else {
    using Fn = R (*)(A...);
    if constexpr (std::is_void_v<R>) {
      reinterpret_cast<Fn>(fn)(LoadAs<A>(args[Is])...);
    } else {
      StoreReturnValue(ret, reinterpret_cast<Fn>(fn)(LoadAs<A>(args[Is])...));
    }
  }
}

template <DirectResult R, DirectValue... A>
void Invoke(void* fn, void** args, void* ret) {
  InvokeImpl<R, A...>(fn, args, ret, std::index_sequence_for<A...>{});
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

struct AArch64HfaWalk {
  bool valid = true;
  bool all_float = true;
  bool all_double = true;
  size_t leaf_count = 0;

  void AddLeaf(CType type, size_t repeat) noexcept {
    if (type == CType::CTYPES_LONGDOUBLE && sizeof(long double) != 8) {
      valid = false;
      return;
    }
    if (type == CType::CTYPES_FLOAT) {
      all_double = false;
    } else if (type == CType::CTYPES_DOUBLE || type == CType::CTYPES_LONGDOUBLE) {
      all_float = false;
    } else {
      all_float = false;
      all_double = false;
    }
    leaf_count += repeat;
  }

  void Walk(const auto& info) {
    if (info.IsUnion() || info.HasEffectiveMemoryClass()) {
      valid = false;
      return;
    }
    for (const auto& field : info.GetFields()) {
      if (!valid) {
        return;
      }
      if (field.array_type) {
        const auto& array = *field.array_type;
        if (array.GetCount() == 0) {
          valid = false;
          return;
        }
        if (const auto elem = array.GetElementStruct()) {
          for (size_t i = 0; i < array.GetCount() && valid; i++) {
            Walk(*elem);
          }
        } else {
          AddLeaf(static_cast<CType>(array.GetElementType()), array.GetCount());
        }
      } else if (field.struct_type) {
        Walk(*field.struct_type);
      } else {
        AddLeaf(static_cast<CType>(field.type), 1);
      }
    }
  }
};

enum class SysvClass : uint8_t { kNone, kSse, kInteger, kMemory };

constexpr SysvClass MergeSysv(SysvClass a, SysvClass b) noexcept {
  if (a == b || b == SysvClass::kNone) {
    return a;
  }
  if (a == SysvClass::kNone) {
    return b;
  }
  if (a == SysvClass::kMemory || b == SysvClass::kMemory) {
    return SysvClass::kMemory;
  }
  if (a == SysvClass::kInteger || b == SysvClass::kInteger) {
    return SysvClass::kInteger;
  }
  return SysvClass::kSse;
}

struct SysvWalk {
  bool valid = true;
  std::array<SysvClass, 2> slots{SysvClass::kNone, SysvClass::kNone};

  void AddLeaf(CType type, size_t offset, size_t leaf_size) noexcept {
    if (type == CType::CTYPES_LONGDOUBLE || offset % CTypeAlignment(type) != 0) {
      valid = false;
      return;
    }
    const SysvClass cls =
      (type == CType::CTYPES_FLOAT || type == CType::CTYPES_DOUBLE) ? SysvClass::kSse : SysvClass::kInteger;
    for (size_t slot = offset / 8; slot < 2 && slot * 8 < offset + leaf_size; slot++) {
      slots[slot] = MergeSysv(slots[slot], cls);
    }
  }

  void Walk(const auto& info, size_t base) {
    if (info.IsUnion() || info.HasEffectiveMemoryClass() || base % info.GetAlignment() != 0) {
      valid = false;
      return;
    }
    for (const auto& field : info.GetFields()) {
      if (!valid) {
        return;
      }
      const size_t offset = base + field.offset;
      if (field.array_type) {
        const auto& array = *field.array_type;
        if (array.GetCount() == 0) {
          valid = false;
          return;
        }
        const size_t elem_size = array.GetSize() / array.GetCount();
        for (size_t i = 0; i < array.GetCount() && valid; i++) {
          if (const auto elem = array.GetElementStruct()) {
            Walk(*elem, offset + i * elem_size);
          } else {
            AddLeaf(static_cast<CType>(array.GetElementType()), offset + i * elem_size, elem_size);
          }
        }
      } else if (field.struct_type) {
        Walk(*field.struct_type, offset);
      } else {
        AddLeaf(static_cast<CType>(field.type), offset, field.size);
      }
    }
  }
};

[[nodiscard]] inline AggregateShape ClassifyAggregate(const auto* info, [[maybe_unused]] bool for_arg) {
  if constexpr (kAbi == Abi::None) {
    return AggregateShape::kNone;
  }
  if (info == nullptr || !info->IsFinalized() || info->IsUnion() || info->HasEffectiveMemoryClass()) {
    return AggregateShape::kNone;
  }
  const size_t size = info->GetSize();
  const size_t align = info->GetAlignment();
  if (size == 0 || size > kMaxDirectAggregateSize || align > 8) {
    return AggregateShape::kNone;
  }

  if constexpr (kAbi == Abi::Win64) {
    return size <= 16 ? ClassifySmallGp(size) : ClassifyIndirect(size);
  } else if constexpr (kAbi == Abi::AArch64) {
    AArch64HfaWalk walk;
    walk.Walk(*info);
    if (!walk.valid) {
      return AggregateShape::kNone;
    }
    if (walk.all_float && walk.leaf_count >= 1 && walk.leaf_count <= 4) {
      if (size == walk.leaf_count * 4 && align == 4) {
        constexpr std::array<AggregateShape, 4> kHfaF{AggregateShape::kHfaF1, AggregateShape::kHfaF2,
                                                      AggregateShape::kHfaF3, AggregateShape::kHfaF4};
        return kHfaF[walk.leaf_count - 1];
      }
      return AggregateShape::kNone;
    }
    if (walk.all_double && walk.leaf_count >= 1 && walk.leaf_count <= 4) {
      if (size == walk.leaf_count * 8 && align == 8) {
        constexpr std::array<AggregateShape, 4> kHfaD{AggregateShape::kHfaD1, AggregateShape::kHfaD2,
                                                      AggregateShape::kHfaD3, AggregateShape::kHfaD4};
        return kHfaD[walk.leaf_count - 1];
      }
      return AggregateShape::kNone;
    }
    return size <= 16 ? ClassifySmallGp(size) : ClassifyIndirect(size);
  } else if constexpr (kAbi == Abi::SysV) {
    if (size > 16) {
      return ClassifyIndirect(size);
    }
    SysvWalk walk;
    walk.Walk(*info, 0);
    if (!walk.valid) {
      return AggregateShape::kNone;
    }
    const SysvClass s0 = walk.slots[0];
    const SysvClass s1 = walk.slots[1];
    if (size == 4) {
      return s0 == SysvClass::kSse       ? AggregateShape::kHfaF1
             : s0 == SysvClass::kInteger ? AggregateShape::kBytes4
                                         : AggregateShape::kNone;
    }
    if (size == 8) {
      return s0 == SysvClass::kSse       ? AggregateShape::kHfaD1
             : s0 == SysvClass::kInteger ? AggregateShape::kBytes8
                                         : AggregateShape::kNone;
    }
    if (size == 12) {
      if (s0 == SysvClass::kInteger && s1 == SysvClass::kInteger) {
        return AggregateShape::kBytes12;
      }
      if (s0 == SysvClass::kSse && s1 == SysvClass::kSse) {
        return AggregateShape::kSysvSse12;
      }
      if (s0 == SysvClass::kInteger && s1 == SysvClass::kSse) {
        return AggregateShape::kSysvGS12;
      }
      if (s0 == SysvClass::kSse && s1 == SysvClass::kInteger) {
        return AggregateShape::kSysvSG12;
      }
      return AggregateShape::kNone;
    }
    if (size == 16) {
      if (s0 == SysvClass::kInteger && s1 == SysvClass::kInteger) {
        return AggregateShape::kBytes16;
      }
      if (s0 == SysvClass::kInteger && s1 == SysvClass::kSse) {
        return AggregateShape::kSysvGD;
      }
      if (s0 == SysvClass::kSse && s1 == SysvClass::kInteger) {
        return AggregateShape::kSysvDG;
      }
      if (s0 == SysvClass::kSse && s1 == SysvClass::kSse) {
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

// c_bool come uint8_t (stessa ABI): un byte diverso da 0/1 restituito dalla
// funzione C non è un bool C++ valido.
template <typename Factory>
constexpr Invoker VisitScalar(CType type, Factory make) {
  if (type == CType::CTYPES_BOOL) {
    return make.template operator()<uint8_t>();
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

constexpr size_t Pow(size_t base, size_t exponent) {
  return exponent == 0 ? 1 : base * Pow(base, exponent - 1);
}

template <typename R, size_t N, size_t... Codes>
constexpr auto MakeRow(std::index_sequence<Codes...>) {
  return std::array<Invoker, sizeof...(Codes)>{BuildCore<Codes, N, R>()...};
}

template <typename R, size_t N>
inline constexpr auto kRow = MakeRow<R, N>(std::make_index_sequence<Pow(kArgClassCount, N)>{});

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

template <typename Factory>
constexpr Invoker VisitCommonScalar(CType type, Factory make) {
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
