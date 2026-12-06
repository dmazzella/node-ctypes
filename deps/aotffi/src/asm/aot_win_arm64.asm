; ============================================================================
; Windows ARM64 AOT forward trampoline and static callback table
; Assembler: Microsoft ARM64 Assembler (armasm64.exe)
; ============================================================================

    IMPORT __chkstk
    IMPORT __guard_check_icall_fptr
    IMPORT aotffi_cb_dispatch

    EXPORT aotffi_call
    EXPORT aotffi_cb_table

    MACRO
    CB_STUB $idx
    hint    #0x22
    movz    x16, #($idx)
    b       aotffi_cb_entry
    nop
    MEND

    AREA |.text|, CODE, READONLY, ALIGN=4

; ----------------------------------------------------------------------------
; void aotffi_call(CallFrame* frame /* x0 */, void* fn /* x1 */)
; ----------------------------------------------------------------------------
    ALIGN 16
aotffi_call PROC
    stp     x29, x30, [sp, #-32]!
    stp     x19, x20, [sp, #16]
    mov     x29, sp

    mov     x19, x0                 ; x19 = frame (callee-saved)
    mov     x20, x1                 ; x20 = fn (callee-saved)

    ; Allocate stack_size (multiple of 16) aligned downward to stack_align (>= 16);
    ; call __chkstk if >= 4096 bytes.
    ldr     x10, [x19, #200]
    cbz     x10, call_no_stack
    ldr     x12, [x19, #304]
    mov     x13, sp
    sub     x11, x13, x10
    neg     x12, x12
    and     x11, x11, x12
    sub     x11, x13, x11
    cmp     x11, #1, lsl #12
    b.lo    call_sub_sp
    lsr     x15, x11, #4            ; Windows ARM64 __chkstk expects size / 16 in x15
    bl      __chkstk
    ldr     x10, [x19, #200]
    lsl     x11, x15, #4
call_sub_sp
    sub     sp, sp, x11

    ; Copy stack_size bytes (16-byte chunks) from stack_data to sp.
    ldr     x11, [x19, #192]
    mov     x12, sp
call_copy_loop
    ldp     x13, x14, [x11], #16
    stp     x13, x14, [x12], #16
    subs    x10, x10, #16
    b.ne    call_copy_loop

call_no_stack
    ; Load SIMD/FP registers q0..q7 if kFlagUseFp (bit 0) is set.
    ldr     w9, [x19, #216]
    tbz     w9, #0, call_load_gp
    ldp     q0, q1, [x19, #64]
    ldp     q2, q3, [x19, #96]
    ldp     q4, q5, [x19, #128]
    ldp     q6, q7, [x19, #160]

call_load_gp
    ldr     x8, [x19, #208]         ; indirect return address (sret)
    ldp     x0, x1, [x19, #0]
    ldp     x2, x3, [x19, #16]
    ldp     x4, x5, [x19, #32]
    ldp     x6, x7, [x19, #48]

    mov     x15, x20
    adrp    x16, __guard_check_icall_fptr
    ldr     x16, [x16, __guard_check_icall_fptr]
    blr     x16
    blr     x15

    ; Store return registers.
    stp     x0, x1, [x19, #224]
    ldr     w9, [x19, #216]
    tbz     w9, #1, call_epilog
    stp     q0, q1, [x19, #240]
    stp     q2, q3, [x19, #272]

call_epilog
    mov     sp, x29
    ldp     x19, x20, [sp, #16]
    ldp     x29, x30, [sp], #32
    ret
aotffi_call_end
    ENDP

; ----------------------------------------------------------------------------
; Common callback entry jumped to from aotffi_cb_table with x16 = slot.
; ----------------------------------------------------------------------------
    ALIGN 16
aotffi_cb_entry PROC
    stp     x29, x30, [sp, #-304]!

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
    bl      aotffi_cb_dispatch

    cmp     w0, #1
    b.eq    cb_ret_gp64
    cmp     w0, #2
    b.eq    cb_ret_fp32
    cmp     w0, #3
    b.eq    cb_ret_fp64
    cmp     w0, #4
    b.eq    cb_ret_fp128
    cmp     w0, #6
    b.eq    cb_ret_gppair
    cmp     w0, #8
    b.eq    cb_ret_hfa
    mov     x0, xzr
    movi    v0.2d, #0
    b       cb_done

cb_ret_gp64
    ldr     x0, [sp, #16 + 208]
    b       cb_done

cb_ret_fp32
    ldr     s0, [sp, #16 + 208]
    b       cb_done

cb_ret_fp64
    ldr     d0, [sp, #16 + 208]
    b       cb_done

cb_ret_fp128
    ldr     q0, [sp, #16 + 208]
    b       cb_done

cb_ret_gppair
    ldp     x0, x1, [sp, #16 + 208]
    b       cb_done

cb_ret_hfa
    ldp     q0, q1, [sp, #16 + 224]
    ldp     q2, q3, [sp, #16 + 256]

cb_done
    ldp     x29, x30, [sp], #304
    ret
aotffi_cb_entry_end
    ENDP

; ----------------------------------------------------------------------------
; Static callback stub table: AOTFFI_MAX_CALLBACKS * 16 bytes in .text
; Each stub is exported as its own PROC so MSVC /guard:cf populates .gfids$y.
; ----------------------------------------------------------------------------
#ifdef _MSC_VER
#include "aotffi_cb_stubs_arm64.inc"
#else
    INCLUDE aotffi_cb_stubs_arm64.inc
#endif

; ----------------------------------------------------------------------------
; Windows ARM64 SEH unwind tables (.xdata and .pdata)
; ----------------------------------------------------------------------------
    AREA |.xdata|, ALIGN=2, READONLY
    ALIGN 4
aotffi_call_xdata
    DCD     (2 :SHL: 27) :OR: (1 :SHL: 22) :OR: ((aotffi_call_end - aotffi_call) / 4)
    DCD     ((call_epilog - aotffi_call) / 4)
    DCB     0xE1, 0xC8, 0x02, 0x83, 0xE4, 0xE3, 0xE3, 0xE3

    ALIGN 4
aotffi_cb_entry_xdata
    DCD     (1 :SHL: 27) :OR: (1 :SHL: 22) :OR: ((aotffi_cb_entry_end - aotffi_cb_entry) / 4)
    DCD     ((cb_done - aotffi_cb_entry) / 4)
    DCB     0xA5, 0xE4, 0xE3, 0xE3

    AREA |.pdata|, ALIGN=2, READONLY
    ALIGN 4
    DCD     aotffi_call
    RELOC   2
    DCD     aotffi_call_xdata
    RELOC   2

    DCD     aotffi_cb_entry
    RELOC   2
    DCD     aotffi_cb_entry_xdata
    RELOC   2

    END
