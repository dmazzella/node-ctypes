// ============================================================================
// POSIX AArch64 (Linux ARM64 ELF & macOS ARM64 Mach-O) AOT trampolines
// ============================================================================

#ifndef AOTFFI_MAX_CALLBACKS
#define AOTFFI_MAX_CALLBACKS 4096
#endif

#if defined(__APPLE__)
#define SYM(name) _##name
#define HIDDEN(name) .private_extern _##name
#define TYPE_FUNC(name)
#define SIZE_FUNC(name)
#else
#define SYM(name) name
#define HIDDEN(name) .hidden name
#define TYPE_FUNC(name) .type name, %function
#define SIZE_FUNC(name) .size name, .-name
#endif

    .text
    HIDDEN(aotffi_cb_dispatch)

// ----------------------------------------------------------------------------
// void aotffi_call(CallFrame* frame /* x0 */, void* fn /* x1 */)
// ----------------------------------------------------------------------------
    .globl SYM(aotffi_call)
    HIDDEN(aotffi_call)
    TYPE_FUNC(aotffi_call)
    .p2align 4
SYM(aotffi_call):
    .cfi_startproc
    hint    #34                     // bti c
    stp     x29, x30, [sp, #-32]!
    .cfi_def_cfa_offset 32
    .cfi_offset x29, -32
    .cfi_offset x30, -24
    mov     x29, sp
    .cfi_def_cfa_register x29
    stp     x19, x20, [sp, #16]
    .cfi_offset x19, -16
    .cfi_offset x20, -8

    mov     x19, x0                 // x19 = frame
    mov     x20, x1                 // x20 = fn

    // Allocate stack_size (multiple of 16) aligned downward to stack_align (>= 16),
    // probing 4 KiB pages downward.
    ldr     x10, [x19, #200]
    cbz     x10, .Lcall_no_stack
    ldr     x12, [x19, #304]        // x12 = stack_align (power of 2 >= 16)
    mov     x13, sp
    sub     x11, x13, x10           // x11 = sp - stack_size
    neg     x12, x12                // x12 = -stack_align
    and     x11, x11, x12           // x11 = target_sp (aligned to stack_align)
    sub     x11, x13, x11           // x11 = exact bytes to allocate (multiple of 16)
.Lcall_probe_loop:
    cmp     x11, #4096
    b.lo    .Lcall_probe_tail
    sub     sp, sp, #4096
    str     xzr, [sp]
    sub     x11, x11, #4096
    b       .Lcall_probe_loop
.Lcall_probe_tail:
    sub     sp, sp, x11
    str     xzr, [sp]

    // Copy stack_size bytes (16B chunks) from stack_data to sp.
    ldr     x11, [x19, #192]
    mov     x12, sp
.Lcall_copy_loop:
    ldp     x13, x14, [x11], #16
    stp     x13, x14, [x12], #16
    subs    x10, x10, #16
    b.ne    .Lcall_copy_loop

.Lcall_no_stack:
    // Load SIMD/FP registers q0..q7 if kFlagUseFp (bit 0) is set.
    ldr     w9, [x19, #216]
    tbz     w9, #0, .Lcall_load_gp
    ldp     q0, q1, [x19, #64]
    ldp     q2, q3, [x19, #96]
    ldp     q4, q5, [x19, #128]
    ldp     q6, q7, [x19, #160]

.Lcall_load_gp:
    ldr     x8, [x19, #208]         // indirect return buffer (sret)
    ldp     x0, x1, [x19, #0]
    ldp     x2, x3, [x19, #16]
    ldp     x4, x5, [x19, #32]
    ldp     x6, x7, [x19, #48]

    blr     x20

    // Store return registers.
    stp     x0, x1, [x19, #224]
    ldr     w9, [x19, #216]
    tbz     w9, #1, .Lcall_epilog
    stp     q0, q1, [x19, #240]
    stp     q2, q3, [x19, #272]

.Lcall_epilog:
    mov     sp, x29
#if !defined(__APPLE__)
    .cfi_def_cfa sp, 32
#endif
    ldp     x19, x20, [sp, #16]
    ldp     x29, x30, [sp], #32
#if !defined(__APPLE__)
    .cfi_def_cfa_offset 0
#endif
    ret
    .cfi_endproc
    SIZE_FUNC(aotffi_call)

// ----------------------------------------------------------------------------
// Common callback entry jumped to from aotffi_cb_table with x16 = slot.
// ----------------------------------------------------------------------------
    TYPE_FUNC(aotffi_cb_entry)
    .p2align 4
aotffi_cb_entry:
    .cfi_startproc
    hint    #34                     // bti c
    stp     x29, x30, [sp, #-304]!
    .cfi_def_cfa_offset 304
    .cfi_offset x29, -304
    .cfi_offset x30, -296
    mov     x29, sp
    .cfi_def_cfa_register x29

    stp     x0, x1, [sp, #16 + 0]
    stp     x2, x3, [sp, #16 + 16]
    stp     x4, x5, [sp, #16 + 32]
    stp     x6, x7, [sp, #16 + 48]

    stp     q0, q1, [sp, #16 + 64]
    stp     q2, q3, [sp, #16 + 96]
    stp     q4, q5, [sp, #16 + 128]
    stp     q6, q7, [sp, #16 + 160]

    add     x9, sp, #304
    str     x9, [sp, #16 + 192]
    str     x8, [sp, #16 + 200]
    stp     xzr, xzr, [sp, #16 + 208]

    mov     w0, w16
    add     x1, sp, #16
    bl      SYM(aotffi_cb_dispatch)

    cmp     w0, #1
    b.eq    .Lcb_ret_gp64
    cmp     w0, #2
    b.eq    .Lcb_ret_fp32
    cmp     w0, #3
    b.eq    .Lcb_ret_fp64
    cmp     w0, #4
    b.eq    .Lcb_ret_fp128
    cmp     w0, #6
    b.eq    .Lcb_ret_gppair
    cmp     w0, #8
    b.eq    .Lcb_ret_hfa
    mov     x0, xzr
    movi    v0.2d, #0
    b       .Lcb_done

.Lcb_ret_gp64:
    ldr     x0, [sp, #16 + 208]
    b       .Lcb_done

.Lcb_ret_fp32:
    ldr     s0, [sp, #16 + 208]
    b       .Lcb_done

.Lcb_ret_fp64:
    ldr     d0, [sp, #16 + 208]
    b       .Lcb_done

.Lcb_ret_fp128:
    ldr     q0, [sp, #16 + 208]
    b       .Lcb_done

.Lcb_ret_gppair:
    ldp     x0, x1, [sp, #16 + 208]
    b       .Lcb_done

.Lcb_ret_hfa:
    ldp     q0, q1, [sp, #16 + 224]
    ldp     q2, q3, [sp, #16 + 256]

.Lcb_done:
    ldp     x29, x30, [sp], #304
#if !defined(__APPLE__)
    .cfi_def_cfa sp, 0
#endif
    ret
    .cfi_endproc
    SIZE_FUNC(aotffi_cb_entry)

// ----------------------------------------------------------------------------
// Static callback stub table: AOTFFI_MAX_CALLBACKS * 16 bytes in .text
// ----------------------------------------------------------------------------
    .globl SYM(aotffi_cb_table)
    HIDDEN(aotffi_cb_table)
    .p2align 4
SYM(aotffi_cb_table):
    .set slot_idx, 0
    .rept AOTFFI_MAX_CALLBACKS
    hint    #34                     // bti c (4B)
    movz    x16, #slot_idx          // 4B
    b       aotffi_cb_entry         // 4B
    nop                             // 4B -> exact 16B stride
    .set slot_idx, slot_idx + 1
    .endr

#if defined(__ELF__)
    .section .note.GNU-stack,"",%progbits
    .section .note.gnu.property,"a",%note
    .p2align 3
    .word   4
    .word   16
    .word   5
    .asciz  "GNU"
    .word   0xc0000000              // GNU_PROPERTY_AARCH64_FEATURE_1_AND
    .word   4
#if defined(__ARM_FEATURE_GCS_DEFAULT) && __ARM_FEATURE_GCS_DEFAULT == 1
    .word   5                       // BTI | GCS
#else
    .word   1                       // BTI
#endif
    .p2align 3
#endif
