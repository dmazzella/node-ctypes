#pragma once

#include <algorithm>
#include <bit>
#include <concepts>
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <limits>
#include <memory>
#include <optional>
#include <stdexcept>
#include <type_traits>
#include <utility>
#include <vector>

#if defined(_MSC_VER)
#define AOTFFI_ALWAYS_INLINE __forceinline
#define AOTFFI_NOINLINE __declspec(noinline)
#else
#define AOTFFI_ALWAYS_INLINE inline __attribute__((always_inline))
#define AOTFFI_NOINLINE __attribute__((noinline))
#endif

namespace aotffi {

enum class AbiKind : uint8_t {
  kWin64,
  kSysV,
  kLinuxArm64,
  kAppleArm64,
  kWinArm64,
};

[[nodiscard]] constexpr bool IsValidAbiKind(AbiKind abi) noexcept {
  switch (abi) {
    case AbiKind::kWin64:
    case AbiKind::kSysV:
    case AbiKind::kLinuxArm64:
    case AbiKind::kAppleArm64:
    case AbiKind::kWinArm64:
      return true;
  }
  return false;
}

[[nodiscard]] constexpr bool IsWindowsAbi(AbiKind abi) noexcept {
  return abi == AbiKind::kWin64 || abi == AbiKind::kWinArm64;
}

#if defined(_WIN32) && (defined(_M_ARM64) || defined(__aarch64__))
inline constexpr AbiKind kHostAbi = AbiKind::kWinArm64;
#elif defined(_WIN32) && (defined(_M_X64) || defined(__x86_64__))
inline constexpr AbiKind kHostAbi = AbiKind::kWin64;
#elif defined(__APPLE__) && (defined(__aarch64__) || defined(_M_ARM64))
inline constexpr AbiKind kHostAbi = AbiKind::kAppleArm64;
#elif defined(__aarch64__)
inline constexpr AbiKind kHostAbi = AbiKind::kLinuxArm64;
#elif defined(__x86_64__)
inline constexpr AbiKind kHostAbi = AbiKind::kSysV;
#else
#error "aotffi requires a 64-bit x86-64 or ARM64 target"
#endif

using AbiWord = uint64_t;
using SignedAbiWord = int64_t;
static_assert(sizeof(void*) == sizeof(AbiWord));
static_assert(sizeof(std::ptrdiff_t) == sizeof(void*));
static_assert(sizeof(long double) <= 16 && alignof(long double) <= 16);

inline constexpr size_t kMaxTypeAlignment = size_t{1} << 20;

enum class TypeKind : int32_t {
  kVoid = 0,
  kInt8 = 1,
  kUint8 = 2,
  kInt16 = 3,
  kUint16 = 4,
  kInt32 = 5,
  kUint32 = 6,
  kInt64 = 7,
  kUint64 = 8,
  kFloat = 9,
  kDouble = 10,
  kPointer = 11,
  kString = 12,
  kWString = 13,
  kWChar = 14,
  kBool = 15,
  kSizeT = 16,
  kSSizeT = 17,
  kLong = 18,
  kULong = 19,
  kStruct = 20,
  kUnion = 21,
  kArray = 22,
  kChar = 23,
  kLongDouble = 24,
  kCount = 25,
};

[[nodiscard]] constexpr bool IsValidScalarType(TypeKind type) noexcept {
  switch (type) {
    case TypeKind::kInt8:
    case TypeKind::kUint8:
    case TypeKind::kInt16:
    case TypeKind::kUint16:
    case TypeKind::kInt32:
    case TypeKind::kUint32:
    case TypeKind::kInt64:
    case TypeKind::kUint64:
    case TypeKind::kFloat:
    case TypeKind::kDouble:
    case TypeKind::kPointer:
    case TypeKind::kString:
    case TypeKind::kWString:
    case TypeKind::kWChar:
    case TypeKind::kBool:
    case TypeKind::kSizeT:
    case TypeKind::kSSizeT:
    case TypeKind::kLong:
    case TypeKind::kULong:
    case TypeKind::kChar:
    case TypeKind::kLongDouble:
      return true;
    default:
      return false;
  }
}

template <typename T>
  requires std::is_trivially_copyable_v<T>
[[nodiscard]] AOTFFI_ALWAYS_INLINE T LoadAs(const void* src) noexcept {
  T value;
  std::memcpy(&value, src, sizeof(T));
  return value;
}

[[nodiscard]] constexpr size_t TypeSize(TypeKind type, AbiKind abi = kHostAbi) noexcept {
  switch (type) {
    case TypeKind::kInt8:
    case TypeKind::kUint8:
    case TypeKind::kChar:
    case TypeKind::kBool:
      return 1;
    case TypeKind::kInt16:
    case TypeKind::kUint16:
      return 2;
    case TypeKind::kInt32:
    case TypeKind::kUint32:
    case TypeKind::kFloat:
      return 4;
    case TypeKind::kInt64:
    case TypeKind::kUint64:
    case TypeKind::kDouble:
    case TypeKind::kPointer:
    case TypeKind::kString:
    case TypeKind::kWString:
    case TypeKind::kSizeT:
    case TypeKind::kSSizeT:
      return 8;
    case TypeKind::kWChar:
      return IsWindowsAbi(abi) ? 2 : 4;
    case TypeKind::kLong:
    case TypeKind::kULong:
      return IsWindowsAbi(abi) ? 4 : 8;
    case TypeKind::kLongDouble:
      return (abi == AbiKind::kSysV || abi == AbiKind::kLinuxArm64) ? 16 : 8;
    default:
      return 0;
  }
}

[[nodiscard]] constexpr size_t TypeAlignment(TypeKind type, AbiKind abi = kHostAbi) noexcept {
  switch (type) {
    case TypeKind::kInt8:
    case TypeKind::kUint8:
    case TypeKind::kChar:
    case TypeKind::kBool:
      return 1;
    case TypeKind::kInt16:
    case TypeKind::kUint16:
      return 2;
    case TypeKind::kWChar:
      return IsWindowsAbi(abi) ? 2 : 4;
    case TypeKind::kInt32:
    case TypeKind::kUint32:
    case TypeKind::kFloat:
      return 4;
    case TypeKind::kLong:
    case TypeKind::kULong:
      return IsWindowsAbi(abi) ? 4 : 8;
    case TypeKind::kInt64:
    case TypeKind::kUint64:
    case TypeKind::kDouble:
    case TypeKind::kPointer:
    case TypeKind::kString:
    case TypeKind::kWString:
    case TypeKind::kSizeT:
    case TypeKind::kSSizeT:
      return 8;
    case TypeKind::kLongDouble:
      return (abi == AbiKind::kSysV || abi == AbiKind::kLinuxArm64) ? 16 : 8;
    default:
      return 1;
  }
}

[[nodiscard]] constexpr bool IsWCharSigned(AbiKind abi) noexcept {
  return abi == AbiKind::kSysV || abi == AbiKind::kAppleArm64;
}

[[nodiscard]] constexpr bool IsCharSigned(AbiKind abi) noexcept {
  return abi != AbiKind::kLinuxArm64;
}

static_assert(TypeSize(TypeKind::kLong, kHostAbi) == sizeof(long));
static_assert(TypeAlignment(TypeKind::kLong, kHostAbi) == alignof(long));
static_assert(TypeSize(TypeKind::kWChar, kHostAbi) == sizeof(wchar_t));
static_assert(TypeAlignment(TypeKind::kWChar, kHostAbi) == alignof(wchar_t));
static_assert(IsWCharSigned(kHostAbi) == std::is_signed_v<wchar_t>);
static_assert(TypeSize(TypeKind::kLongDouble, kHostAbi) == sizeof(long double));
static_assert(TypeAlignment(TypeKind::kLongDouble, kHostAbi) == alignof(long double));

[[nodiscard]] constexpr bool IsIntegralType(TypeKind type) noexcept {
  switch (type) {
    case TypeKind::kInt8:
    case TypeKind::kUint8:
    case TypeKind::kInt16:
    case TypeKind::kUint16:
    case TypeKind::kInt32:
    case TypeKind::kUint32:
    case TypeKind::kInt64:
    case TypeKind::kUint64:
    case TypeKind::kChar:
    case TypeKind::kWChar:
    case TypeKind::kBool:
    case TypeKind::kSizeT:
    case TypeKind::kSSizeT:
    case TypeKind::kLong:
    case TypeKind::kULong:
      return true;
    default:
      return false;
  }
}

[[nodiscard]] constexpr size_t ReturnStorageSize(TypeKind type, AbiKind abi = kHostAbi) noexcept {
  const size_t size = TypeSize(type, abi);
  return IsIntegralType(type) ? std::max(size, sizeof(AbiWord)) : size;
}

template <typename T>
  requires std::is_trivially_copyable_v<T>
inline void StoreReturnWord(void* destination, T value) noexcept {
  if constexpr (std::is_integral_v<T> && sizeof(T) < sizeof(AbiWord)) {
    const AbiWord widened =
      std::is_signed_v<T> ? static_cast<AbiWord>(static_cast<SignedAbiWord>(value)) : static_cast<AbiWord>(value);
    std::memcpy(destination, &widened, sizeof(widened));
  } else {
    std::memcpy(destination, &value, sizeof(value));
  }
}

inline void StoreNarrowIntegerValue(TypeKind type,
                                    const void* source,
                                    void* destination,
                                    AbiKind abi = kHostAbi) noexcept {
  switch (type) {
    case TypeKind::kInt8:
      StoreReturnWord(destination, LoadAs<int8_t>(source));
      break;
    case TypeKind::kUint8:
    case TypeKind::kBool:
      StoreReturnWord(destination, LoadAs<uint8_t>(source));
      break;
    case TypeKind::kInt16:
      StoreReturnWord(destination, LoadAs<int16_t>(source));
      break;
    case TypeKind::kUint16:
      StoreReturnWord(destination, LoadAs<uint16_t>(source));
      break;
    case TypeKind::kInt32:
      StoreReturnWord(destination, LoadAs<int32_t>(source));
      break;
    case TypeKind::kUint32:
      StoreReturnWord(destination, LoadAs<uint32_t>(source));
      break;
    case TypeKind::kChar:
      if (IsCharSigned(abi)) {
        StoreReturnWord(destination, LoadAs<int8_t>(source));
      } else {
        StoreReturnWord(destination, LoadAs<uint8_t>(source));
      }
      break;
    case TypeKind::kWChar:
      if (IsWindowsAbi(abi)) {
        StoreReturnWord(destination, LoadAs<uint16_t>(source));
      } else if (IsWCharSigned(abi)) {
        StoreReturnWord(destination, LoadAs<int32_t>(source));
      } else {
        StoreReturnWord(destination, LoadAs<uint32_t>(source));
      }
      break;
    case TypeKind::kLong:
      if (IsWindowsAbi(abi)) {
        StoreReturnWord(destination, LoadAs<int32_t>(source));
      } else {
        StoreReturnWord(destination, LoadAs<int64_t>(source));
      }
      break;
    case TypeKind::kULong:
      if (IsWindowsAbi(abi)) {
        StoreReturnWord(destination, LoadAs<uint32_t>(source));
      } else {
        StoreReturnWord(destination, LoadAs<uint64_t>(source));
      }
      break;
    case TypeKind::kSizeT:
      StoreReturnWord(destination, LoadAs<uint64_t>(source));
      break;
    case TypeKind::kSSizeT:
      StoreReturnWord(destination, LoadAs<int64_t>(source));
      break;
    default:
      break;
  }
}

[[nodiscard]] constexpr bool IsSimpleArgumentType(TypeKind type) noexcept {
  switch (type) {
    case TypeKind::kInt8:
    case TypeKind::kUint8:
    case TypeKind::kInt16:
    case TypeKind::kUint16:
    case TypeKind::kInt32:
    case TypeKind::kUint32:
    case TypeKind::kInt64:
    case TypeKind::kUint64:
    case TypeKind::kSizeT:
    case TypeKind::kSSizeT:
    case TypeKind::kLong:
    case TypeKind::kULong:
    case TypeKind::kFloat:
    case TypeKind::kDouble:
    case TypeKind::kPointer:
    case TypeKind::kString:
    case TypeKind::kWString:
    case TypeKind::kWChar:
    case TypeKind::kBool:
    case TypeKind::kChar:
      return true;
    default:
      return false;
  }
}

// Informazioni componibili sui campi: compatibilità del modello dati e forma
// HFA. I figli sono congelati all'inserimento, anche quando il layout padre
// è ancora mutabile. La classificazione non deve ripercorrere il grafo.
struct AggregateTraits {
  static constexpr uint8_t AbiBit(AbiKind abi) noexcept {
    return static_cast<uint8_t>(1u << static_cast<unsigned>(abi));
  }
  static constexpr uint8_t kAllAbis = 0x1f;
  uint8_t abi_mask = kAllAbis;
  uint8_t fp_size = 0;
  uint8_t fp_count = 0;

  static constexpr AggregateTraits Scalar(TypeKind type, AbiKind abi) noexcept {
    AggregateTraits t;
    const auto size = TypeSize(type, abi);
    if (type == TypeKind::kLong || type == TypeKind::kULong || type == TypeKind::kWChar ||
        type == TypeKind::kLongDouble) {
      t.abi_mask = 0;
      for (AbiKind other :
           {AbiKind::kWin64, AbiKind::kSysV, AbiKind::kLinuxArm64, AbiKind::kAppleArm64, AbiKind::kWinArm64}) {
        if (TypeSize(type, other) == size && TypeAlignment(type, other) == TypeAlignment(type, abi)) {
          t.abi_mask |= AbiBit(other);
        }
      }
    }
    if (type == TypeKind::kFloat || type == TypeKind::kDouble || type == TypeKind::kLongDouble) {
      t.fp_size = static_cast<uint8_t>(size);
      t.fp_count = 1;
    }
    return t;
  }

  [[nodiscard]] constexpr AggregateTraits ForStorage(size_t size, bool memory_class = false) const noexcept {
    auto t = *this;
    if (size == 0 || size > 0x7fff'ffffu) {
      t.abi_mask = 0;
    }
    if (memory_class || fp_count * static_cast<size_t>(fp_size) != size) {
      t.fp_count = 0;
    }
    return t;
  }

  constexpr void Append(AggregateTraits child, bool first, bool is_union) noexcept {
    if (first) {
      *this = child;
      return;
    }
    abi_mask &= child.abi_mask;
    if (fp_count == 0 || child.fp_count == 0 || child.fp_size != fp_size) {
      fp_count = 0;
    } else {
      const auto count = is_union ? std::max<unsigned>(fp_count, child.fp_count) : fp_count + child.fp_count;
      fp_count = count <= 4 ? static_cast<uint8_t>(count) : 0;
    }
  }
};

// Pure C++20 aggregate layout descriptor (structs, unions and fixed-length arrays).
// Immutable once Finalize() is called; non-assignable so shared references cannot be overwritten.
class StructLayout {
 public:
  static constexpr const char* kFinalizedError = "StructLayout is finalized and immutable";

  class Array {
   public:
    Array(TypeKind element_type,
          size_t count,
          std::shared_ptr<StructLayout> element_struct = nullptr,
          AbiKind abi = kHostAbi)
      : element_type_(element_type), count_(count), abi_(abi), element_struct_(std::move(element_struct)) {
      if (!IsValidAbiKind(abi_)) {
        throw std::invalid_argument("Invalid AbiKind for ArrayLayout");
      }
      if (element_struct_) {
        if (element_type_ != TypeKind::kStruct && element_type_ != TypeKind::kUnion) {
          throw std::invalid_argument("Struct-backed ArrayLayout requires kStruct or kUnion element type");
        }
        element_size_ = element_struct_->GetSize();
        alignment_ = element_struct_->GetAlignment();
      } else {
        if (!IsValidScalarType(element_type_)) {
          throw std::invalid_argument("Invalid scalar element type for ArrayLayout");
        }
        element_size_ = TypeSize(element_type_, abi_);
        alignment_ = TypeAlignment(element_type_, abi_);
      }
      if (!std::has_single_bit(alignment_) || alignment_ > kMaxTypeAlignment) {
        throw std::invalid_argument("Invalid ArrayLayout alignment");
      }
      if (count_ > 0 && element_size_ > (std::numeric_limits<size_t>::max() / 2) / count_) {
        throw std::overflow_error("Array layout size overflow");
      }
      size_ = count_ * element_size_;
      traits_ = element_struct_ ? element_struct_->GetTraits() : AggregateTraits::Scalar(element_type_, abi_);
      traits_.fp_count =
        count_ <= 4 && count_ * traits_.fp_count <= 4 ? static_cast<uint8_t>(count_ * traits_.fp_count) : 0;
      traits_ = traits_.ForStorage(size_);
      if (element_struct_) {
        element_struct_->Finalize();
      }
    }

    Array(const Array&) = default;
    Array(Array&&) = delete;
    Array& operator=(const Array&) = delete;
    Array& operator=(Array&&) = delete;

    [[nodiscard]] TypeKind GetElementType() const noexcept { return element_type_; }
    [[nodiscard]] size_t GetCount() const noexcept { return count_; }
    [[nodiscard]] size_t GetSize() const noexcept { return size_; }
    [[nodiscard]] size_t GetAlignment() const noexcept { return alignment_; }
    [[nodiscard]] AbiKind GetAbi() const noexcept { return abi_; }
    [[nodiscard]] AggregateTraits GetTraits() const noexcept { return traits_; }
    [[nodiscard]] const std::shared_ptr<StructLayout>& GetElementStruct() const noexcept { return element_struct_; }

   private:
    TypeKind element_type_;
    size_t count_;
    AbiKind abi_ = kHostAbi;
    size_t element_size_ = 0;
    size_t size_ = 0;
    size_t alignment_ = 1;
    AggregateTraits traits_;
    std::shared_ptr<StructLayout> element_struct_;
  };

  struct Field {
    TypeKind type = TypeKind::kVoid;
    size_t offset = 0;
    size_t size = 0;
    std::shared_ptr<StructLayout> struct_type;
    std::shared_ptr<Array> array_type;
  };

  explicit StructLayout(bool is_union = false, AbiKind abi = kHostAbi) : is_union_(is_union), abi_(abi) {
    if (!IsValidAbiKind(abi_)) {
      throw std::invalid_argument("Invalid AbiKind for StructLayout");
    }
  }

  StructLayout(const StructLayout&) = delete;
  StructLayout& operator=(const StructLayout&) = delete;
  StructLayout(StructLayout&&) = delete;
  StructLayout& operator=(StructLayout&&) = delete;

  void SetMinimumAlignment(size_t alignment) {
    EnsureMutable();
    if (alignment == 0 || alignment > kMaxTypeAlignment || !std::has_single_bit(alignment)) {
      throw std::invalid_argument("Alignment must be a power of two between 1 and 1048576");
    }
    const size_t new_align = std::max(alignment, max_field_align_);
    const size_t new_size = fields_.empty() ? 0 : AlignChecked(raw_size_, new_align);
    min_alignment_ = alignment;
    alignment_ = new_align;
    size_ = new_size;
  }

  void SetMemoryClass(bool memory_class) {
    EnsureMutable();
    memory_class_ = memory_class;
  }

  void AddField(TypeKind type, std::shared_ptr<StructLayout> nested = nullptr, size_t storage_align = 0) {
    EnsureMutable();
    Field field;
    field.type = type;
    if (nested) {
      if (type != TypeKind::kStruct && type != TypeKind::kUnion) {
        throw std::invalid_argument("Nested StructLayout requires kStruct or kUnion field type");
      }
      // Ogni discendente proprio è già congelato; solo la radice può essere this.
      if (nested.get() == this) {
        throw std::invalid_argument("A structure cannot contain itself by value");
      }
      field.size = nested->GetSize();
      field.struct_type = nested;
      AppendField(std::move(field), nested->GetAlignment(), storage_align, nested->GetTraits(),
                  nested->HasEffectiveMemoryClass());
      nested->Finalize();
    } else {
      if (!IsValidScalarType(type)) {
        throw std::invalid_argument("Invalid scalar field type for StructLayout");
      }
      field.size = TypeSize(type, abi_);
      AppendField(std::move(field), TypeAlignment(type, abi_), storage_align, AggregateTraits::Scalar(type, abi_),
                  false);
    }
  }

  void AddArrayField(std::shared_ptr<Array> array_type, size_t storage_align = 0) {
    EnsureMutable();
    if (!array_type) {
      throw std::invalid_argument("Array field requires a non-null ArrayLayout");
    }
    const auto& elem = array_type->GetElementStruct();
    Field field;
    field.type = TypeKind::kArray;
    field.size = array_type->GetSize();
    field.array_type = array_type;
    AppendField(std::move(field), array_type->GetAlignment(), storage_align, array_type->GetTraits(),
                elem && elem->HasEffectiveMemoryClass());
  }

  void Finalize() noexcept { finalized_ = true; }

  [[nodiscard]] size_t GetSize() const noexcept { return size_; }
  [[nodiscard]] size_t GetAlignment() const noexcept { return alignment_; }
  [[nodiscard]] size_t GetNaturalAlignment() const noexcept { return max_field_align_; }
  [[nodiscard]] AbiKind GetAbi() const noexcept { return abi_; }
  [[nodiscard]] const std::vector<Field>& GetFields() const noexcept { return fields_; }
  [[nodiscard]] bool IsUnion() const noexcept { return is_union_; }
  [[nodiscard]] bool HasMemoryClass() const noexcept { return memory_class_; }
  [[nodiscard]] bool HasEffectiveMemoryClass() const noexcept { return memory_class_ || nested_memory_class_; }
  [[nodiscard]] AggregateTraits GetTraits() const noexcept {
    // I tratti dei figli includono già gli override espliciti. Un membro
    // disallineato per SysV non esclude un HFA AArch64 senza padding.
    return traits_.ForStorage(size_, memory_class_);
  }
  [[nodiscard]] bool IsFinalized() const noexcept { return finalized_; }

 private:
  static constexpr size_t kMaxLayoutSize = std::numeric_limits<size_t>::max() / 2;

  void AppendField(Field field, size_t natural_align, size_t storage_align, AggregateTraits traits, bool child_memory) {
    // Il packing cambia la posizione del campo, non il suo tipo ABI.
    const size_t align = storage_align == 0 ? natural_align : storage_align;
    if (!std::has_single_bit(align) || align > natural_align) {
      throw std::invalid_argument("Field alignment must be a power of two no larger than its natural alignment");
    }
    field.offset = is_union_ ? 0 : AlignChecked(raw_size_, align);
    const bool unaligned = field.offset % natural_align != 0;
    const size_t raw = is_union_ ? std::max(raw_size_, field.size) : CheckedAdd(field.offset, field.size);
    const size_t max_field = std::max(max_field_align_, align);
    const size_t aggregate_align = std::max(min_alignment_, max_field);
    const size_t size = AlignChecked(raw, aggregate_align);
    fields_.push_back(std::move(field));
    traits_.Append(traits, fields_.size() == 1, is_union_);
    raw_size_ = raw;
    max_field_align_ = max_field;
    alignment_ = aggregate_align;
    size_ = size;
    nested_memory_class_ = nested_memory_class_ || child_memory || unaligned;
  }

  static size_t CheckedAdd(size_t a, size_t b) {
    if (b > kMaxLayoutSize - a) {
      throw std::overflow_error("Struct layout size overflow");
    }
    return a + b;
  }

  static size_t AlignChecked(size_t value, size_t alignment) {
    const size_t pad = (alignment - (value & (alignment - 1))) & (alignment - 1);
    return CheckedAdd(value, pad);
  }

  void EnsureMutable() const {
    if (finalized_) {
      throw std::logic_error(kFinalizedError);
    }
  }

  bool is_union_ = false;
  AbiKind abi_ = kHostAbi;
  size_t raw_size_ = 0;
  size_t size_ = 0;
  size_t max_field_align_ = 1;
  size_t alignment_ = 1;
  size_t min_alignment_ = 1;
  bool memory_class_ = false;
  bool nested_memory_class_ = false;
  bool finalized_ = false;
  AggregateTraits traits_;
  std::vector<Field> fields_;
};

using ArrayLayout = StructLayout::Array;
using FieldLayout = StructLayout::Field;

struct TypeDesc {
  TypeKind type = TypeKind::kVoid;
  const StructLayout* struct_info = nullptr;
  const ArrayLayout* array_info = nullptr;

  [[nodiscard]] static constexpr TypeDesc Scalar(TypeKind kind) noexcept { return {.type = kind}; }

  [[nodiscard]] static TypeDesc Struct(const StructLayout& layout) noexcept {
    return {.type = layout.IsUnion() ? TypeKind::kUnion : TypeKind::kStruct, .struct_info = &layout};
  }
  static TypeDesc Struct(const StructLayout&&) = delete;

  [[nodiscard]] static TypeDesc Struct(const std::shared_ptr<StructLayout>& layout) noexcept {
    return layout ? Struct(*layout) : TypeDesc{.type = TypeKind::kStruct, .struct_info = nullptr};
  }
  static TypeDesc Struct(const std::shared_ptr<StructLayout>&&) = delete;

  [[nodiscard]] static TypeDesc Union(const StructLayout& layout) noexcept {
    return {.type = TypeKind::kUnion, .struct_info = &layout};
  }
  static TypeDesc Union(const StructLayout&&) = delete;

  [[nodiscard]] static TypeDesc Array(const ArrayLayout& layout) noexcept {
    return {.type = TypeKind::kArray, .array_info = &layout};
  }
  static TypeDesc Array(const ArrayLayout&&) = delete;

  [[nodiscard]] static TypeDesc Array(const std::shared_ptr<ArrayLayout>& layout) noexcept {
    return layout ? Array(*layout) : TypeDesc{.type = TypeKind::kArray, .array_info = nullptr};
  }
  static TypeDesc Array(const std::shared_ptr<ArrayLayout>&&) = delete;

  template <typename T>
  [[nodiscard]] static constexpr TypeDesc From() noexcept {
    using U = std::remove_cv_t<T>;
    if constexpr (std::same_as<U, void>) {
      return Scalar(TypeKind::kVoid);
    } else if constexpr (std::same_as<U, bool>) {
      return Scalar(TypeKind::kBool);
    } else if constexpr (std::same_as<U, char>) {
      return Scalar(TypeKind::kChar);
    } else if constexpr (std::same_as<U, wchar_t>) {
      return Scalar(TypeKind::kWChar);
    } else if constexpr (std::same_as<U, int8_t>) {
      return Scalar(TypeKind::kInt8);
    } else if constexpr (std::same_as<U, uint8_t>) {
      return Scalar(TypeKind::kUint8);
    } else if constexpr (std::same_as<U, int16_t>) {
      return Scalar(TypeKind::kInt16);
    } else if constexpr (std::same_as<U, uint16_t>) {
      return Scalar(TypeKind::kUint16);
    } else if constexpr (std::same_as<U, int32_t>) {
      return Scalar(TypeKind::kInt32);
    } else if constexpr (std::same_as<U, uint32_t>) {
      return Scalar(TypeKind::kUint32);
    } else if constexpr (std::same_as<U, int64_t>) {
      return Scalar(TypeKind::kInt64);
    } else if constexpr (std::same_as<U, uint64_t>) {
      return Scalar(TypeKind::kUint64);
    } else if constexpr (std::same_as<U, long>) {
      return Scalar(TypeKind::kLong);
    } else if constexpr (std::same_as<U, unsigned long>) {
      return Scalar(TypeKind::kULong);
    } else if constexpr (std::same_as<U, long long>) {
      return Scalar(TypeKind::kInt64);
    } else if constexpr (std::same_as<U, unsigned long long>) {
      return Scalar(TypeKind::kUint64);
    } else if constexpr (std::same_as<U, float>) {
      return Scalar(TypeKind::kFloat);
    } else if constexpr (std::same_as<U, double>) {
      return Scalar(TypeKind::kDouble);
    } else if constexpr (std::same_as<U, long double>) {
      return Scalar(TypeKind::kLongDouble);
    } else if constexpr (std::same_as<U, const char*> || std::same_as<U, char*>) {
      return Scalar(TypeKind::kString);
    } else if constexpr (std::same_as<U, const wchar_t*> || std::same_as<U, wchar_t*>) {
      return Scalar(TypeKind::kWString);
    } else if constexpr (std::is_pointer_v<U>) {
      return Scalar(TypeKind::kPointer);
    } else {
      static_assert(std::is_void_v<U>,
                    "Unsupported type for TypeDesc::From<T>(); use Struct/Union/Array for composites");
    }
  }
};

}  // namespace aotffi
