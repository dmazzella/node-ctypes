#pragma once

#include <bit>
#include <cstddef>
#include <cstdint>

namespace aotffi {

static_assert(std::endian::native == std::endian::little,
              "aotffi call and callback frames require a little-endian target");

#ifndef AOTFFI_MAX_CALLBACKS
#define AOTFFI_MAX_CALLBACKS 4096
#endif

inline constexpr size_t kMaxCallbacks = AOTFFI_MAX_CALLBACKS;
inline constexpr size_t kCallbackStubStride = 16;

// Forward call frame flags read by the assembly trampoline.
inline constexpr uint32_t kFlagUseFp = 1u << 0;
inline constexpr uint32_t kFlagRetFp = 1u << 1;
inline constexpr uint32_t kFlagRetX87 = 1u << 2;
inline constexpr uint32_t kFlagSysVVarargs = 1u << 3;

// Return register kind loaded by the epilogue of aotffi_cb_entry.
enum class CbReturnKind : uint32_t {
  kVoid = 0,
  kGp64 = 1,
  kFp32 = 2,
  kFp64 = 3,
  kFp128 = 4,
  kX87 = 5,
  kGpPair = 6,      // RAX/RDX or X0/X1 (9..16B struct in 2 GP registers)
  kSysvMixed = 7,   // SysV x64 <= 16B aggregate split across RAX/RDX and XMM0/XMM1
  kAArch64Hfa = 8,  // AArch64 HFA return in Q0..Q3
};

#if defined(_MSC_VER)
#pragma warning(push)
#pragma warning(disable : 4324)
#endif

// Shared C++ <-> Assembly frame for a forward AOT call.
// Every offset is locked by static_assert to match the 4 platform assembly files.
struct alignas(16) CallFrame {
  uint64_t gp[8];                     // offset   0: integer registers (Win64: 4, SysV: 6, AArch64: 8)
  alignas(16) uint8_t fp[8][16];      // offset  64: 8x 128-bit slots (XMM0..7 or Q0..7)
  const uint8_t* stack_data;          // offset 192: outgoing stack arguments image
  uint64_t stack_size;                // offset 200: bytes to allocate on stack (multiple of 16)
  uint64_t indirect_ret;              // offset 208: sret buffer address for x8 on AArch64
  uint32_t flags;                     // offset 216: bitwise OR of kFlag*
  uint32_t sse_count;                 // offset 220: XMM count for AL (SysV varargs)
  uint64_t ret_gp[2];                 // offset 224: RAX/RDX or X0/X1 on return
  alignas(16) uint8_t ret_fp[4][16];  // offset 240: XMM0/XMM1, ST(0) or Q0..Q3 on return
  uint64_t stack_align;               // offset 304: required outgoing stack alignment (power of 2 >= 16)
  uint64_t reserved_pad;              // offset 312: 16-byte alignment padding
};

static_assert(offsetof(CallFrame, gp) == 0);
static_assert(offsetof(CallFrame, fp) == 64);
static_assert(offsetof(CallFrame, stack_data) == 192);
static_assert(offsetof(CallFrame, stack_size) == 200);
static_assert(offsetof(CallFrame, indirect_ret) == 208);
static_assert(offsetof(CallFrame, flags) == 216);
static_assert(offsetof(CallFrame, sse_count) == 220);
static_assert(offsetof(CallFrame, ret_gp) == 224);
static_assert(offsetof(CallFrame, ret_fp) == 240);
static_assert(offsetof(CallFrame, stack_align) == 304);
static_assert(sizeof(CallFrame) == 320);

inline constexpr size_t kMaxDirectFrameArgs = 32;
// 32 x 8-byte slots (256 B) + 16-byte margin for 8-byte writes on packed slots (Apple ARM64).
inline constexpr size_t kDirectFrameStackBytes = kMaxDirectFrameArgs * sizeof(uint64_t) + 16;

// Contiguous CallFrame + stack scratch buffer for direct offset writes on scalar signatures.
struct alignas(16) DirectCallFrame {
  CallFrame frame;
  alignas(16) uint8_t stack[kDirectFrameStackBytes];
};

static_assert(offsetof(DirectCallFrame, frame) == 0);
static_assert(offsetof(DirectCallFrame, stack) == sizeof(CallFrame));

// Stack frame constructed by aotffi_cb_entry and passed to aotffi_cb_dispatch.
struct alignas(16) CallbackFrame {
  uint64_t gp[8];                     // offset   0: incoming GP argument registers
  alignas(16) uint8_t fp[8][16];      // offset  64: incoming FP/SIMD argument registers
  const uint8_t* caller_stack;        // offset 192: caller's first stack argument
  uint64_t indirect_ret;              // offset 200: incoming sret pointer (x8 on AArch64)
  alignas(16) uint8_t ret_bytes[16];  // offset 208: scalar / GP-pair return value written by C++ dispatcher
  alignas(16) uint8_t ret_fp[4][16];  // offset 224: SysV mixed XMM0..1 or AArch64 HFA Q0..3 return values
};

static_assert(offsetof(CallbackFrame, gp) == 0);
static_assert(offsetof(CallbackFrame, fp) == 64);
static_assert(offsetof(CallbackFrame, caller_stack) == 192);
static_assert(offsetof(CallbackFrame, indirect_ret) == 200);
static_assert(offsetof(CallbackFrame, ret_bytes) == 208);
static_assert(offsetof(CallbackFrame, ret_fp) == 224);
static_assert(sizeof(CallbackFrame) == 288);

#if defined(_MSC_VER)
#pragma warning(pop)
#endif

}  // namespace aotffi

extern "C" {

void aotffi_call(aotffi::CallFrame* frame, void* fn) noexcept;
uint32_t aotffi_cb_dispatch(uint32_t slot_index, aotffi::CallbackFrame* frame) noexcept;
extern const uint8_t aotffi_cb_table[];

}  // extern "C"
