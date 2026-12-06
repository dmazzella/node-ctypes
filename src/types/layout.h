#pragma once

// Layout e conversioni JS <-> C dei tipi composti.

#include <aotffi/types.h>

#include "runtime/shared.h"
#include "types/types.h"

namespace ctypes {

[[nodiscard]] constexpr bool IsPointerStorage(CType type) noexcept {
  return type == CType::CTYPES_POINTER || type == CType::CTYPES_STRING || type == CType::CTYPES_WSTRING;
}

// Solo per i buffer persistenti di StructType/ArrayType: trasferisce gli owner insieme ai byte scritti.
void RecordRawWrite(Napi::Buffer<uint8_t> storage, std::span<uint8_t> field, Napi::Value source, bool by_value);

// StructInfo - layout di una struct/union (come CPython StgInfo).
// I campi di una struct possono essere array e gli elementi di un array
// possono essere struct: ArrayInfo e FieldInfo sono definiti dentro
// StructInfo, dove il nome StructInfo è già dichiarato.
class StructInfo {
 public:
  // ArrayInfo - array a dimensione fissa (come c_int * 5 in Python)
  class ArrayInfo {
   public:
    ArrayInfo(CType element_type, size_t count, std::shared_ptr<StructInfo> element_struct = nullptr);
    ~ArrayInfo();

    // Getter
    CType GetElementType() const { return element_type_; }
    size_t GetCount() const { return count_; }
    size_t GetSize() const { return size_; }
    size_t GetAlignment() const { return alignment_; }
    bool HasAddressFields() const noexcept;
    std::shared_ptr<StructInfo> GetElementStruct() const { return element_struct_; }
    const std::shared_ptr<aotffi::ArrayLayout>& GetLayoutPtr() const noexcept { return layout_; }
    const aotffi::ArrayLayout& GetLayout() const noexcept { return *layout_; }

    void Finalize() noexcept;

    // Converte JS array → C array buffer
    [[nodiscard]] bool JSToArray(Napi::Env env,
                                 Napi::Value val,
                                 std::span<uint8_t> buffer,
                                 std::vector<Napi::ObjectReference>* owners = nullptr,
                                 Napi::Buffer<uint8_t> storage = {});

    // Converte C array buffer → JS array
    Napi::Array ArrayToJS(Napi::Env env, const void* buffer);

   private:
    CType element_type_;
    size_t count_;
    size_t element_size_;
    size_t size_;  // count * element_size
    size_t alignment_;
    std::shared_ptr<StructInfo> element_struct_;  // Se element_type == STRUCT
    std::shared_ptr<aotffi::ArrayLayout> layout_;
  };

  // Field descriptor - singolo campo di struct/union
  struct FieldInfo {
    FieldInfo(aotffi::StructLayout& layout,
              const std::string& field_name,
              CType field_type,
              std::shared_ptr<StructInfo> nested,
              std::shared_ptr<ArrayInfo> array,
              bool anonymous,
              size_t storage_align);
    std::string name;
    CType type;
    size_t offset;                            // offset in bytes dall'inizio della struct
    size_t size;                              // dimensione del campo
    std::shared_ptr<StructInfo> struct_type;  // per le strutture annidate
    std::shared_ptr<ArrayInfo> array_type;    // per array fields
    bool is_anonymous;                        // se true, i suoi campi sono accessibili direttamente
  };

  StructInfo(bool is_union = false);
  ~StructInfo();

  static constexpr const char* kFinalizedError = "Type is finalized; create a new StructType to change its layout";
  void Finalize() noexcept;
  bool IsFinalized() const { return finalized_; }

  // Aggiunge un campo e aggiorna il layout in O(1)
  void AddField(const std::string& name,
                CType type,
                std::shared_ptr<StructInfo> nested = nullptr,
                bool is_anonymous = false,
                size_t storage_align = 0);

  // Aggiunge un campo array in O(1)
  void AddArrayField(const std::string& name, std::shared_ptr<ArrayInfo> array_type, size_t storage_align = 0);

  // Allineamento minimo (Python `_align_`, o il tipo base dei bitfield
  // rappresentati come byte): la struct ha almeno questo allineamento.
  void SetMinimumAlignment(size_t alignment) {
    EnsureMutable();
    layout_->SetMinimumAlignment(std::max<size_t>(alignment, 1));
  }

  // Struct con campi non allineati (`_pack_`): l'ABI x86-64 System V la passa
  // e la restituisce in memoria (classe MEMORY), come fanno GCC e clang.
  void SetMemoryClass(bool memory_class) {
    EnsureMutable();
    layout_->SetMemoryClass(memory_class);
  }

  // Flag esplicito da native-aggregate.js quando campi packed/disallineati o
  // bitfield a 64 bit sono stati abbassati a byteRun (UINT8).
  void SetHasAddressFields(bool has_address) {
    EnsureMutable();
    forced_address_fields_ = has_address;
  }

  // Getter (fonte unica: layout_)
  size_t GetSize() const noexcept { return layout_->GetSize(); }
  size_t GetAlignment() const noexcept { return layout_->GetAlignment(); }
  const std::vector<FieldInfo>& GetFields() const { return fields_; }
  bool IsUnion() const noexcept { return layout_->IsUnion(); }
  bool HasMemoryClass() const noexcept { return layout_->HasEffectiveMemoryClass(); }
  bool HasAddressFields() const noexcept { return has_address_fields_; }
  const std::shared_ptr<aotffi::StructLayout>& GetLayoutPtr() const noexcept { return layout_; }
  const aotffi::StructLayout& GetLayout() const noexcept { return *layout_; }

  // Converte JS object -> C struct buffer
  [[nodiscard]] bool JSToStruct(Napi::Env env,
                                Napi::Object obj,
                                std::span<uint8_t> buffer,
                                std::vector<Napi::ObjectReference>* owners = nullptr,
                                Napi::Buffer<uint8_t> storage = {});

  // Converte C struct buffer -> JS object
  [[nodiscard]] Napi::Object StructToJS(Napi::Env env, const void* buffer);

  // Scrive i campi direttamente in un oggetto esistente. Usato dal path
  // _anonymous_ per evitare oggetti intermedi.
  void WriteFieldsTo(Napi::Env env, const void* buffer, Napi::Object target);

 private:
  bool finalized_ = false;
  bool forced_address_fields_ = false;
  bool has_address_fields_ = true;
  std::vector<FieldInfo> fields_;
  std::shared_ptr<aotffi::StructLayout> layout_;

  void EnsureMutable() const;
};

using ArrayInfo = StructInfo::ArrayInfo;
using FieldInfo = StructInfo::FieldInfo;

[[nodiscard]] constexpr aotffi::TypeKind LayoutKind(CType type) noexcept {
  return static_cast<aotffi::TypeKind>(type);
}

[[nodiscard]] inline aotffi::TypeDesc DescribeValue(CType type,
                                                    const StructInfo* record,
                                                    const ArrayInfo* array) noexcept {
  return {LayoutKind(type), record ? &record->GetLayout() : nullptr, array ? &array->GetLayout() : nullptr};
}

}  // namespace ctypes
