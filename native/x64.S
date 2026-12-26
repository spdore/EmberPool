/* Ember Pool. Leaf kernels use only volatile registers on Win64 and SysV.
   X/Z are contiguous, 32 doubles apiece. Inactive and padding lanes are
   distinct sentinels. No overread even for the very last snooker ball. */
.intel_syntax noprefix
.text
#ifdef __APPLE__
# define NAME(x) _##x
#else
# define NAME(x) x
#endif
.macro pairs_abi
#ifndef _WIN32
    movapd xmm2, xmm0
    mov rcx, rdi
    mov edx, esi
#endif
    lea r10, [rcx+rdx*8]
    lea r11, [r10-8]
    xor eax, eax
.endm

.p2align 5
.globl NAME(ember_pairs_sse2)
NAME(ember_pairs_sse2):
    pairs_abi
    unpcklpd xmm2, xmm2
    jmp .Lcheck2
.p2align 4
.Lrow2:
    movsd xmm0, [rcx]
    movsd xmm1, [rcx+256]
    unpcklpd xmm0, xmm0
    unpcklpd xmm1, xmm1
    add rcx, 8
    mov r8, rcx
.p2align 4
.Llane2:
    movupd xmm3, [r8]
    movupd xmm4, [r8+256]
    subpd xmm3, xmm0
    subpd xmm4, xmm1
    mulpd xmm3, xmm3
    mulpd xmm4, xmm4
    addpd xmm3, xmm4
    cmpltpd xmm3, xmm2
    movmskpd eax, xmm3
    test eax, eax
    jnz .Lend2
    add r8, 16
    cmp r8, r10
    jb .Llane2
.Lcheck2:
    cmp rcx, r11
    jb .Lrow2
.Lend2:
    ret

.p2align 5
.globl NAME(ember_pairs_avx2)
NAME(ember_pairs_avx2):
    pairs_abi
    vbroadcastsd ymm2, xmm2
    jmp .Lcheck4
.p2align 4
.Lrow4:
    vbroadcastsd ymm0, QWORD PTR [rcx]
    vbroadcastsd ymm1, QWORD PTR [rcx+256]
    add rcx, 8
    mov r8, rcx
.p2align 4
.Llane4:
    vsubpd ymm3, ymm0, [r8]
    vsubpd ymm4, ymm1, [r8+256]
    vmulpd ymm3, ymm3, ymm3
    vmulpd ymm4, ymm4, ymm4
    vaddpd ymm3, ymm3, ymm4
    vcmppd ymm3, ymm3, ymm2, 17
    vmovmskpd eax, ymm3
    test eax, eax
    jnz .Lend4
    add r8, 32
    cmp r8, r10
    jb .Llane4
.Lcheck4:
    cmp rcx, r11
    jb .Lrow4
.Lend4:
    vzeroupper
    ret

/* The AVX state bits must be saved by the OS as well as supported by
   the CPU. Never attempt XGETBV before checking OSXSAVE. */
.p2align 4
.globl NAME(ember_has_avx2)
NAME(ember_has_avx2):
    mov r9, rbx
    xor eax, eax
    cpuid
    cmp eax, 7
    jb .Lno
    mov eax, 1
    cpuid
    and ecx, 0x18000000
    cmp ecx, 0x18000000
    jne .Lno
    xor ecx, ecx
    xgetbv
    and eax, 6
    cmp eax, 6
    jne .Lno
    mov eax, 7
    xor ecx, ecx
    cpuid
    shr ebx, 5
    and ebx, 1
    mov eax, ebx
    mov rbx, r9
    ret
.Lno:
    xor eax, eax
    mov rbx, r9
    ret

/* Test eight world-space bounding spheres at a time. One byte per block,
   one bit per instance. All six planes must pass. No distance cutoffs. */
.macro cull_abi
#ifndef _WIN32
    mov r9, rcx
    mov r8, rdx
    mov rdx, rsi
    mov rcx, rdi
#endif
    test r9d,r9d
.endm
.p2align 5
.globl NAME(ember_cull_avx2)
NAME(ember_cull_avx2):
    cull_abi
    jz .LdoneCull8
.Lbatch8:
    xor eax, eax
    vxorps ymm5,ymm5,ymm5
    vxorps ymm4,ymm4,ymm4
    vsubps ymm4,ymm4,[rcx+96]
.Lplane8:
    vbroadcastss ymm0, DWORD PTR [rdx+rax]
    vbroadcastss ymm1, DWORD PTR [rdx+rax+4]
    vbroadcastss ymm2, DWORD PTR [rdx+rax+8]
    vbroadcastss ymm3, DWORD PTR [rdx+rax+12]
    vmulps ymm0,ymm0,[rcx]
    vmulps ymm1,ymm1,[rcx+32]
    vmulps ymm2,ymm2,[rcx+64]
    vaddps ymm0,ymm0,ymm1
    vaddps ymm2,ymm2,ymm3
    vaddps ymm0,ymm0,ymm2
    vcmpps ymm0,ymm0,ymm4,17
    vorps ymm5,ymm5,ymm0
    add eax,16
    cmp eax,96
    jb .Lplane8
    vmovmskps eax,ymm5
    not eax
    mov [r8],al
    inc r8
    add rcx,128
    dec r9d
    jnz .Lbatch8
.LdoneCull8:
    vzeroupper
    ret

.p2align 5
.globl NAME(ember_cull_sse2)
NAME(ember_cull_sse2):
    cull_abi
    jz .LdoneCull4
.Lbatch4:
    mov r11d,2
    xor r10d,r10d
.Lhalf:
    xor eax,eax
    xorps xmm5,xmm5
    movups xmm4,[rcx+96]
    xorps xmm3,xmm3
    subps xmm3,xmm4
    movaps xmm4,xmm3
.Lplane4:
    movss xmm0,[rdx+rax]
    movss xmm1,[rdx+rax+4]
    movss xmm2,[rdx+rax+8]
    movss xmm3,[rdx+rax+12]
    shufps xmm0,xmm0,0
    shufps xmm1,xmm1,0
    shufps xmm2,xmm2,0
    shufps xmm3,xmm3,0
    mulps xmm0,[rcx]
    mulps xmm1,[rcx+32]
    mulps xmm2,[rcx+64]
    addps xmm0,xmm1
    addps xmm2,xmm3
    addps xmm0,xmm2
    cmpltps xmm0,xmm4
    orps xmm5,xmm0
    add eax,16
    cmp eax,96
    jb .Lplane4
    movmskps eax,xmm5
    shl eax,4
    shr r10d,4
    or r10d,eax
    add rcx,16
    dec r11d
    jnz .Lhalf
    not r10d
    mov [r8],r10b
    inc r8
    add rcx,96
    dec r9d
    jnz .Lbatch4
.LdoneCull4:
    ret
