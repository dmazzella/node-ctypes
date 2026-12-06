; ============================================================================
; Windows x64 (Win64 ABI) AOT forward trampoline and static callback table
; Assembler: Microsoft MASM (ml64.exe)
; ============================================================================

OPTION CASEMAP:NONE

EXTERN __chkstk:PROC
EXTERN __guard_dispatch_icall_fptr:QWORD
EXTERN aotffi_cb_dispatch:PROC

PUBLIC aotffi_call
PUBLIC aotffi_cb_table

_TEXT SEGMENT

; ----------------------------------------------------------------------------
; void aotffi_call(CallFrame* frame /* rcx */, void* fn /* rdx */)
; ----------------------------------------------------------------------------
ALIGN 16
aotffi_call PROC FRAME
    push    rbp
    .pushreg rbp
    push    rbx
    .pushreg rbx
    push    r12
    .pushreg r12
    mov     rbp, rsp
    .setframe rbp, 0
    .endprolog

    ; Entry rsp % 16 == 8; after 3 pushes (24 B), rsp % 16 == 0 and rbp % 16 == 0.
    mov     rbx, rcx                ; rbx = frame (nonvolatile)
    mov     r12, rdx                ; r12 = fn (nonvolatile, preserved across __chkstk)

    ; Total outgoing frame = 32B Win64 shadow space + frame->stack_size (multiple of 16).
    mov     rcx, qword ptr [rbx + 200]
    lea     rax, [rcx + 32]
    cmp     rax, 4096
    jb      short call_alloc_done
    call    __chkstk
    mov     rcx, qword ptr [rbx + 200]
call_alloc_done:
    sub     rsp, rax

    ; Copy stack arguments (16-byte chunks) above the 32-byte shadow space if stack_size != 0.
    test    rcx, rcx
    jz      short call_stack_done
    mov     r10, qword ptr [rbx + 192]
    lea     r11, [rsp + 32]
call_copy_loop:
    movups  xmm0, xmmword ptr [r10]
    movaps  xmmword ptr [r11], xmm0
    add     r10, 16
    add     r11, 16
    sub     rcx, 16
    jnz     short call_copy_loop
call_stack_done:

    ; Load XMM0..XMM3 if kFlagUseFp (1) is set.
    test    byte ptr [rbx + 216], 1
    jz      short call_load_gp
    movaps  xmm0, xmmword ptr [rbx + 64]
    movaps  xmm1, xmmword ptr [rbx + 80]
    movaps  xmm2, xmmword ptr [rbx + 96]
    movaps  xmm3, xmmword ptr [rbx + 112]

call_load_gp:
    mov     rcx, qword ptr [rbx + 0]
    mov     rdx, qword ptr [rbx + 8]
    mov     r8,  qword ptr [rbx + 16]
    mov     r9,  qword ptr [rbx + 24]

    mov     rax, r12
    call    qword ptr [__guard_dispatch_icall_fptr]

    ; Save return registers.
    mov     qword ptr [rbx + 224], rax
    test    byte ptr [rbx + 216], 2
    jz      short call_epilog
    movaps  xmmword ptr [rbx + 240], xmm0

call_epilog:
    mov     rsp, rbp
    pop     r12
    pop     rbx
    pop     rbp
    ret
aotffi_call ENDP

; ----------------------------------------------------------------------------
; Common callback entry jumped to from aotffi_cb_table stubs with r10d = slot.
; ----------------------------------------------------------------------------
ALIGN 16
aotffi_cb_entry PROC FRAME
    push    rbp
    .pushreg rbp
    sub     rsp, 320
    .allocstack 320
    .endprolog

    mov     qword ptr [rsp + 32 + 0],  rcx
    mov     qword ptr [rsp + 32 + 8],  rdx
    mov     qword ptr [rsp + 32 + 16], r8
    mov     qword ptr [rsp + 32 + 24], r9

    movaps  xmmword ptr [rsp + 32 + 64],  xmm0
    movaps  xmmword ptr [rsp + 32 + 80],  xmm1
    movaps  xmmword ptr [rsp + 32 + 96],  xmm2
    movaps  xmmword ptr [rsp + 32 + 112], xmm3

    lea     rax, [rsp + 368]
    mov     qword ptr [rsp + 32 + 192], rax

    xorps   xmm0, xmm0
    movaps  xmmword ptr [rsp + 32 + 208], xmm0

    mov     ecx, r10d
    lea     rdx, [rsp + 32]
    call    aotffi_cb_dispatch

    cmp     eax, 1
    je      short cb_ret_gp64
    cmp     eax, 2
    je      short cb_ret_fp32
    cmp     eax, 3
    je      short cb_ret_fp64
    xor     eax, eax
    xorps   xmm0, xmm0
    jmp     short cb_done

cb_ret_gp64:
    mov     rax, qword ptr [rsp + 32 + 208]
    jmp     short cb_done

cb_ret_fp32:
    movss   xmm0, dword ptr [rsp + 32 + 208]
    jmp     short cb_done

cb_ret_fp64:
    movsd   xmm0, qword ptr [rsp + 32 + 208]

cb_done:
    add     rsp, 320
    pop     rbp
    ret
aotffi_cb_entry ENDP

; ----------------------------------------------------------------------------
; Static callback stub table: AOTFFI_MAX_CALLBACKS * 16 bytes in .text
; Each stub is exported as its own PROC so MSVC /guard:cf populates .gfids$y.
; ----------------------------------------------------------------------------
EmitCbStub MACRO idx
    ALIGN 16
    PUBLIC aotffi_cb_stub_&idx
aotffi_cb_stub_&idx PROC
    DB      0F3h, 00Fh, 01Eh, 0FAh
    mov     r10d, idx
    jmp     aotffi_cb_entry
aotffi_cb_stub_&idx ENDP
ENDM

ALIGN 16
aotffi_cb_table LABEL BYTE
INCLUDE aotffi_cb_stubs_win64.inc
ALIGN 16

_TEXT ENDS
END
