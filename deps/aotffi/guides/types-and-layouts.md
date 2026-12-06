---
title: Types and layouts
---

# Types and layouts

All type and layout primitives live in [`include/aotffi/types.h`](../include/aotffi/types.h).

## Scalar types (`TypeKind`)

`aotffi::TypeKind` covers fixed-width integers (`kInt8`..`kUint64`), floating-point types (`kFloat`, `kDouble`, `kLongDouble`), pointers (`kPointer`, `kString`, `kWString`), `kBool`, `kVoid`, and platform-dependent C types (`kChar`, `kWChar`, `kLong`, `kULong`, `kSizeT`, `kSSizeT`).

Query target-specific layout properties with `TypeSize(type, abi)`, `TypeAlignment(type, abi)`, `IsCharSigned(abi)`, and `IsWCharSigned(abi)`:

| `TypeKind` | `kWin64` / `kWinArm64` (LLP64) | `kSysV` (LP64) | `kLinuxArm64` (LP64) | `kAppleArm64` (LP64) |
| --- | --- | --- | --- | --- |
| `kChar` | 1 B, signed | 1 B, signed | 1 B, **unsigned** | 1 B, signed |
| `kWChar` | **2 B**, unsigned | 4 B, signed | 4 B, **unsigned** | 4 B, signed |
| `kLong` / `kULong` | **4 B** | 8 B | 8 B | 8 B |
| `kLongDouble` | 8 B (IEEE double) | **16 B** (x87 80-bit) | **16 B** (IEEE binary128) | 8 B (IEEE double) |
| `kSizeT` / `kSSizeT` / pointers | 8 B | 8 B | 8 B | 8 B |

### Return storage widening

`ReturnStorageSize(type, abi)` returns the minimum writable buffer size for a return value. Integral types narrower than 64 bits are always widened into a full 8-byte `aotffi::AbiWord` (sign-extended for signed types, zero-extended for unsigned types), matching `StoreReturnWord` and `StoreNarrowIntegerValue`.

### Typed `TypeDesc` factories

For cleaner C++20 call sites, `TypeDesc` provides `constexpr` helpers in addition to aggregate initialization:

- `TypeDesc::From<T>()` — maps C++ scalar, pointer, and `void` types (`int32_t`, `double`, `const char*`, `void`, etc.) to the corresponding `TypeDesc` at compile time.
- `TypeDesc::Scalar(TypeKind)` — wraps a scalar `TypeKind`.
- `TypeDesc::Struct(layout)` / `TypeDesc::Union(layout)` / `TypeDesc::Array(layout)` — binds a finalized `StructLayout` or `ArrayLayout` by reference or pointer.

## Composite layouts (`StructLayout` and `ArrayLayout`)

Build composite layouts dynamically with `StructLayout` (unions via `StructLayout(true)`, over-alignment via `SetMinimumAlignment`, and packed/unaligned memory classification via `SetMemoryClass`).

### Immutability and identity

- `StructLayout` is non-copyable and non-movable so `TypeDesc::struct_info` pointers stay stable. Move the owning `std::shared_ptr<StructLayout>` instead.
- Adding a nested `StructLayout` to a parent field, or constructing an `ArrayLayout` from a `StructLayout`, automatically calls `Finalize()` on the child (even when array length is zero; a failed construction that throws leaves the child unchanged).
- Calling `AddField`, `AddArrayField`, `SetMinimumAlignment`, or `SetMemoryClass` after `Finalize()` throws `std::logic_error(StructLayout::kFinalizedError)`.

### Packing, over-alignment and memory class

- **Over-alignment (`_Alignas` / `alignas`)**: call `SetMinimumAlignment(align)` with a power of two in `1..kMaxTypeAlignment` (`1 MiB`).
- **Packed members**: pass the member's effective alignment as the last argument to `AddField(type, nested, storage_align)` or `AddArrayField(array, storage_align)` (power of two `<=` natural alignment). This adjusts the field offset **without** erasing floating-point ABI classes:
  - on `kSysV`, a genuinely unaligned leaf forces memory passing;
  - on AArch64 (`kLinuxArm64`, `kAppleArm64`, `kWinArm64`), a packed contiguous float array/struct without internal padding can still classify as a Homogeneous Floating-Point Aggregate (HFA).
- **Explicit memory class**: `SetMemoryClass(true)` forces memory passing/returning on ABIs that distinguish register vs memory aggregates.

### O(1) `AggregateTraits`

Every `StructLayout` and `ArrayLayout` maintains precomputed `AggregateTraits` (`abi_mask`, `fp_size`, `fp_count`) updated incrementally as fields are appended. The classifier reads these traits in O(1) time without re-walking deeply nested structures.

## Example: by-value struct with fixed array

```cpp
#include <cassert>
#include <cstdint>
#include <memory>
#include <aotffi/aotffi.h>

struct SamplePacket {
  int32_t id;
  float lanes[2];
};

extern "C" SamplePacket scale_packet(SamplePacket pkt, float gain) {
  pkt.id += 1;
  pkt.lanes[0] *= gain;
  pkt.lanes[1] *= gain;
  return pkt;
}

void example_aggregates() {
  auto lanes = std::make_shared<aotffi::ArrayLayout>(aotffi::TypeKind::kFloat, 2);
  auto packet_layout = std::make_shared<aotffi::StructLayout>(/*is_union=*/false);
  packet_layout->AddField(aotffi::TypeKind::kInt32);
  packet_layout->AddArrayField(lanes);
  packet_layout->Finalize();

  const aotffi::TypeDesc pkt_desc{
    .type = aotffi::TypeKind::kStruct,
    .struct_info = packet_layout.get(),
  };
  const aotffi::TypeDesc args[] = {pkt_desc, {.type = aotffi::TypeKind::kFloat}};

  aotffi::CallSignature sig;
  const bool ok = aotffi::ClassifyCall(pkt_desc, args, /*named_args=*/2, /*is_variadic=*/false, sig);
  assert(ok);

  SamplePacket in{.id = 9, .lanes = {1.5f, -2.0f}};
  float gain = 2.0f;
  void* arg_ptrs[] = {&in, &gain};
  SamplePacket out{};

  aotffi::ExecuteCall(sig, reinterpret_cast<void*>(&scale_packet), &out, arg_ptrs);
  assert(out.id == 10 && out.lanes[0] == 3.0f && out.lanes[1] == -4.0f);
}
```
