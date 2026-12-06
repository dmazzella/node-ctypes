// ============================================================================
// System V AMD64 (Linux x64 ELF & macOS x64 Mach-O) AOT trampolines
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
#define TYPE_FUNC(name) .type name, @function
#define SIZE_FUNC(name) .size name, .-name
#endif

    .text
    HIDDEN(aotffi_cb_dispatch)

// ----------------------------------------------------------------------------
// void aotffi_call(CallFrame* frame /* rdi */, void* fn /* rsi */)
// ----------------------------------------------------------------------------
    .globl SYM(aotffi_call)
    HIDDEN(aotffi_call)
    TYPE_FUNC(aotffi_call)
    .p2align 4
SYM(aotffi_call):
    .cfi_startproc
    .byte   0xf3, 0x0f, 0x1e, 0xfa  // endbr64
    pushq   %rbp
    .cfi_def_cfa_offset 16
    .cfi_offset %rbp, -16
    movq    %rsp, %rbp
    .cfi_def_cfa_register %rbp
    pushq   %rbx
    pushq   %r12
    .cfi_offset %rbx, -24
    .cfi_offset %r12, -32

    // Entry rsp % 16 == 8; after 3 pushes (rbp, rbx, r12 = 24 bytes), rsp % 16 == 0.
    movq    %rdi, %rbx              // rbx = frame
    movq    %rsi, %r12              // r12 = fn

    // Allocate stack_size (multiple of 16) aligned downward to stack_align (>= 16),
    // probing 4 KiB pages downward (stack-clash safe).
    movq    200(%rbx), %rcx
    testq   %rcx, %rcx
    jz      .Lcall_no_stack
    movq    304(%rbx), %rdx         // rdx = stack_align (power of 2 >= 16)
    movq    %rsp, %rax
    subq    %rcx, %rax              // rax = rsp - stack_size
    negq    %rdx                    // rdx = -stack_align
    andq    %rdx, %rax              // rax = target_rsp (aligned to stack_align)
    movq    %rsp, %rdx
    subq    %rax, %rdx              // rdx = exact bytes to allocate (multiple of 16)
.Lcall_probe_loop:
    cmpq    $4096, %rdx
    jb      .Lcall_probe_tail
    subq    $4096, %rsp
    orq     $0, (%rsp)
    subq    $4096, %rdx
    jmp     .Lcall_probe_loop
.Lcall_probe_tail:
    subq    %rdx, %rsp
    orq     $0, (%rsp)

    // Copy stack_size bytes (16-byte chunks) from stack_data to rsp.
    movq    192(%rbx), %rsi
    movq    %rsp, %rdi
.Lcall_copy_loop:
    movups  (%rsi), %xmm0
    movaps  %xmm0, (%rdi)
    addq    $16, %rsi
    addq    $16, %rdi
    subq    $16, %rcx
    jnz     .Lcall_copy_loop

.Lcall_no_stack:
    // Load XMM0..XMM7 if kFlagUseFp (bit 0) is set.
    testb   $1, 216(%rbx)
    jz      .Lcall_load_gp
    movaps  64(%rbx),  %xmm0
    movaps  80(%rbx),  %xmm1
    movaps  96(%rbx),  %xmm2
    movaps  112(%rbx), %xmm3
    movaps  128(%rbx), %xmm4
    movaps  144(%rbx), %xmm5
    movaps  160(%rbx), %xmm6
    movaps  176(%rbx), %xmm7

.Lcall_load_gp:
    movq    0(%rbx),  %rdi
    movq    8(%rbx),  %rsi
    movq    16(%rbx), %rdx
    movq    24(%rbx), %rcx
    movq    32(%rbx), %r8
    movq    40(%rbx), %r9
    movl    220(%rbx), %eax         // AL = number of SSE registers for SysV varargs (0 otherwise)

    call    *%r12

    // Store GP return registers (rax, rdx).
    movq    %rax, 224(%rbx)
    movq    %rdx, 232(%rbx)

    movl    216(%rbx), %ecx
    testb   $2, %cl                 // kFlagRetFp
    jz      .Lcall_check_x87
    movaps  %xmm0, 240(%rbx)
    movaps  %xmm1, 256(%rbx)

.Lcall_check_x87:
    testb   $4, %cl                 // kFlagRetX87
    jz      .Lcall_epilog
    fstpt   240(%rbx)

.Lcall_epilog:
    leaq    -16(%rbp), %rsp
    popq    %r12
    popq    %rbx
    popq    %rbp
#if !defined(__APPLE__)
    .cfi_def_cfa %rsp, 8
#endif
    ret
    .cfi_endproc
    SIZE_FUNC(aotffi_call)

// ----------------------------------------------------------------------------
// Common callback entry jumped to from aotffi_cb_table with r10d = slot.
// ----------------------------------------------------------------------------
    TYPE_FUNC(aotffi_cb_entry)
    .p2align 4
aotffi_cb_entry:
    .cfi_startproc
    .byte   0xf3, 0x0f, 0x1e, 0xfa  // endbr64
    pushq   %rbp
    .cfi_def_cfa_offset 16
    .cfi_offset %rbp, -16
    movq    %rsp, %rbp
    .cfi_def_cfa_register %rbp

    subq    $288, %rsp

    movq    %rdi, 0(%rsp)
    movq    %rsi, 8(%rsp)
    movq    %rdx, 16(%rsp)
    movq    %rcx, 24(%rsp)
    movq    %r8,  32(%rsp)
    movq    %r9,  40(%rsp)

    movaps  %xmm0, 64(%rsp)
    movaps  %xmm1, 80(%rsp)
    movaps  %xmm2, 96(%rsp)
    movaps  %xmm3, 112(%rsp)
    movaps  %xmm4, 128(%rsp)
    movaps  %xmm5, 144(%rsp)
    movaps  %xmm6, 160(%rsp)
    movaps  %xmm7, 176(%rsp)

    leaq    16(%rbp), %rax
    movq    %rax, 192(%rsp)

    xorps   %xmm0, %xmm0
    movaps  %xmm0, 208(%rsp)

    movl    %r10d, %edi
    movq    %rsp, %rsi
    call    SYM(aotffi_cb_dispatch)

    cmpl    $1, %eax
    je      .Lcb_ret_gp64
    cmpl    $2, %eax
    je      .Lcb_ret_fp32
    cmpl    $3, %eax
    je      .Lcb_ret_fp64
    cmpl    $5, %eax
    je      .Lcb_ret_x87
    cmpl    $6, %eax
    je      .Lcb_ret_gppair
    cmpl    $7, %eax
    je      .Lcb_ret_sysv_mixed
    xorl    %eax, %eax
    xorps   %xmm0, %xmm0
    jmp     .Lcb_done

.Lcb_ret_gp64:
    movq    208(%rsp), %rax
    jmp     .Lcb_done

.Lcb_ret_fp32:
    movss   208(%rsp), %xmm0
    jmp     .Lcb_done

.Lcb_ret_fp64:
    movsd   208(%rsp), %xmm0
    jmp     .Lcb_done

.Lcb_ret_x87:
    fldt    208(%rsp)
    jmp     .Lcb_done

.Lcb_ret_gppair:
    movq    208(%rsp), %rax
    movq    216(%rsp), %rdx
    jmp     .Lcb_done

.Lcb_ret_sysv_mixed:
    movq    208(%rsp), %rax
    movq    216(%rsp), %rdx
    movaps  224(%rsp), %xmm0
    movaps  240(%rsp), %xmm1

.Lcb_done:
    movq    %rbp, %rsp
    popq    %rbp
#if !defined(__APPLE__)
    .cfi_def_cfa %rsp, 8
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
    .p2align 4, 0x90
    .byte 0xf3, 0x0f, 0x1e, 0xfa    // endbr64 (4B)
    movl    $slot_idx, %r10d        // 6B
    jmp     aotffi_cb_entry         // 2B or 5B
    .set slot_idx, slot_idx + 1
    .endr
    .p2align 4, 0x90

#if defined(__ELF__)
    .section .note.GNU-stack,"",@progbits
    .section .note.gnu.property,"a",@note
    .p2align 3
    .long   4
    .long   16
    .long   5
    .asciz  "GNU"
    .long   0xc0000002              // GNU_PROPERTY_X86_FEATURE_1_AND
    .long   4
    .long   3                       // IBT | SHSTK
    .p2align 3
#endif
