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

/* Sparse shot sweep. Each moved ball is tested against aligned columns
   of the same Positions object. Clear the centre bit after packing. The
   first 16 lanes cover an entire eight-ball table. Only snooker needs the
   last cache line per axis. All registers are volatile on both ABIs. */
.macro moving_abi
#ifndef _WIN32
    movapd xmm2,xmm0
    mov r9d,edx
    mov edx,esi
    mov rcx,rdi
#endif
    xor eax,eax
    test r9d,r9d
.endm
.macro motion2 lane
    movapd xmm3,[rcx+8*\lane]
    movapd xmm4,[rcx+256+8*\lane]
    subpd xmm3,xmm0
    subpd xmm4,xmm1
    mulpd xmm3,xmm3
    mulpd xmm4,xmm4
    addpd xmm3,xmm4
    cmpltpd xmm3,xmm2
    movmskpd r8d,xmm3
    .if \lane
      shl r8d,\lane
    .endif
    or eax,r8d
.endm
.p2align 5
.globl NAME(ember_moving_sse2)
NAME(ember_moving_sse2):
    moving_abi
    jz .LmotionEnd2
    unpcklpd xmm2,xmm2
.p2align 4
.Lmotion2:
    bsf r11d,r9d
    movsd xmm0,[rcx+8*r11]
    movsd xmm1,[rcx+256+8*r11]
    unpcklpd xmm0,xmm0
    unpcklpd xmm1,xmm1
    .irp i,0,2,4,6,8,10,12,14
      motion2 \i
    .endr
    cmp edx,16
    jbe .LmotionMask2
    .irp i,16,18,20
      motion2 \i
    .endr
.LmotionMask2:
    btr eax,r11d
    test eax,eax
    jnz .LmotionEnd2
    lea r8d,[r9-1]
    and r9d,r8d
    jnz .Lmotion2
.LmotionEnd2:
    ret

.macro motion4 lane
    vsubpd ymm3,ymm0,[rcx+8*\lane]
    vsubpd ymm4,ymm1,[rcx+256+8*\lane]
    vmulpd ymm3,ymm3,ymm3
    vmulpd ymm4,ymm4,ymm4
    vaddpd ymm3,ymm3,ymm4
    vcmppd ymm3,ymm3,ymm2,17
    vmovmskpd r8d,ymm3
    .if \lane
      shl r8d,\lane
    .endif
    or eax,r8d
.endm
.p2align 5
.globl NAME(ember_moving_avx2)
NAME(ember_moving_avx2):
    moving_abi
    jz .LmotionEnd4
    vbroadcastsd ymm2,xmm2
.p2align 4
.Lmotion4:
    bsf r11d,r9d
    vbroadcastsd ymm0,QWORD PTR [rcx+8*r11]
    vbroadcastsd ymm1,QWORD PTR [rcx+256+8*r11]
    .irp i,0,4,8,12
      motion4 \i
    .endr
    cmp edx,16
    jbe .LmotionMask4
    motion4 16
    motion4 20
.LmotionMask4:
    btr eax,r11d
    test eax,eax
    jnz .LmotionEnd4
    lea r8d,[r9-1]
    and r9d,r8d
    jnz .Lmotion4
.LmotionEnd4:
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

/* Six columns of eight floats per block, one cache line for each axis.
   Plane records select the farthest corner once per camera. No branches
   per object, no gather, and one byte of visibility for eight instances. */
.macro cull_abi
#ifndef _WIN32
    mov r9, rcx
    mov r8, rdx
    mov rdx, rsi
    mov rcx, rdi
#endif
    test r9d,r9d
.endm

/* Work on two adjacent batches so each broadcast feeds 16 instances.
   Six independent planes share the constant term replicated by clip_plane.
   Use the minimum signed distance and one comparison per batch. */
.p2align 5
.globl NAME(ember_cull_avx2)
NAME(ember_cull_avx2):
    cull_abi
    jz .LdoneCull8
    cmp r9d,2
    jb .Ltail8
.p2align 4
.Lbatch8:
    vxorps ymm4,ymm4,ymm4
    vxorps ymm5,ymm5,ymm5
    .irp p,0,64,128,192,256,320
    mov eax,[rdx+\p+16]
    vbroadcastss ymm0,DWORD PTR [rdx+\p]
    mov r11d,[rdx+\p+20]
    vmulps ymm3,ymm0,[rcx+rax+192]
    vmulps ymm0,ymm0,[rcx+rax]
    vbroadcastss ymm1,DWORD PTR [rdx+\p+4]
    mov eax,[rdx+\p+24]
    vmulps ymm2,ymm1,[rcx+r11+192]
    vmulps ymm1,ymm1,[rcx+r11]
    vaddps ymm0,ymm0,ymm1
    vaddps ymm3,ymm3,ymm2
    vbroadcastss ymm1,DWORD PTR [rdx+\p+8]
    vmulps ymm2,ymm1,[rcx+rax+192]
    vmulps ymm1,ymm1,[rcx+rax]
    vaddps ymm2,ymm2,[rdx+\p+32]
    vaddps ymm1,ymm1,[rdx+\p+32]
    vaddps ymm3,ymm3,ymm2
    vaddps ymm0,ymm0,ymm1
    vminps ymm5,ymm5,ymm3
    vminps ymm4,ymm4,ymm0
    .endr
    vxorps ymm0,ymm0,ymm0
    vcmpps ymm4,ymm4,ymm0,17
    vcmpps ymm5,ymm5,ymm0,17
    vmovmskps eax,ymm4
    vmovmskps r10d,ymm5
    not eax
    not r10d
    mov [r8],al
    mov [r8+1],r10b
    add r8,2
    add rcx,384
    sub r9d,2
    cmp r9d,2
    jae .Lbatch8
    test r9d,r9d
    jz .LdoneCull8
.Ltail8:
    xor r10d,r10d
    vxorps ymm4,ymm4,ymm4
.Lplane8:
    mov eax,[rdx+r10+16]
    vbroadcastss ymm0,DWORD PTR [rdx+r10]
    vmulps ymm0,ymm0,[rcx+rax]
    mov eax,[rdx+r10+20]
    vbroadcastss ymm1,DWORD PTR [rdx+r10+4]
    vmulps ymm1,ymm1,[rcx+rax]
    mov eax,[rdx+r10+24]
    vbroadcastss ymm2,DWORD PTR [rdx+r10+8]
    vmulps ymm2,ymm2,[rcx+rax]
    vaddps ymm0,ymm0,ymm1
    vaddps ymm2,ymm2,[rdx+r10+32]
    vaddps ymm0,ymm0,ymm2
    vminps ymm4,ymm4,ymm0
    add r10d,64
    cmp r10d,384
    jb .Lplane8
    vxorps ymm0,ymm0,ymm0
    vcmpps ymm4,ymm4,ymm0,17
    vmovmskps eax,ymm4
    not eax
    mov [r8],al
.LdoneCull8:
    vzeroupper
    ret

/* Two four-wide halves, no AVX state required. */
.p2align 5
.globl NAME(ember_cull_sse2)
NAME(ember_cull_sse2):
    cull_abi
    jz .LdoneCull4
.Lbatch4:
    xorps xmm4,xmm4
    xorps xmm5,xmm5
    xor r10d,r10d
.Lplane4:
    mov eax,[rdx+r10+16]
    movss xmm0,[rdx+r10]
    mov r11d,[rdx+r10+20]
    shufps xmm0,xmm0,0
    movaps xmm3,xmm0
    mulps xmm0,[rcx+rax]
    mulps xmm3,[rcx+rax+16]
    movss xmm1,[rdx+r10+4]
    mov eax,[rdx+r10+24]
    shufps xmm1,xmm1,0
    movaps xmm2,xmm1
    mulps xmm1,[rcx+r11]
    mulps xmm2,[rcx+r11+16]
    addps xmm0,xmm1
    addps xmm3,xmm2
    movss xmm1,[rdx+r10+8]
    shufps xmm1,xmm1,0
    movaps xmm2,xmm1
    mulps xmm1,[rcx+rax]
    mulps xmm2,[rcx+rax+16]
    addps xmm1,[rdx+r10+32]
    addps xmm2,[rdx+r10+32]
    addps xmm0,xmm1
    addps xmm3,xmm2
    minps xmm4,xmm0
    minps xmm5,xmm3
    add r10d,64
    cmp r10d,384
    jb .Lplane4
    xorps xmm0,xmm0
    cmpltps xmm4,xmm0
    cmpltps xmm5,xmm0
    movmskps eax,xmm4
    movmskps r10d,xmm5
    shl r10d,4
    or eax,r10d
    not eax
    mov [r8],al
    inc r8
    add rcx,192
    dec r9d
    jnz .Lbatch4
.LdoneCull4:
    ret

/* 24 X coordinates, 24 Z coordinates, 24 output masks. The last
   non-playing lanes are always zeroed by live. For a pool rack the
   third AVX vector and the last two SSE vectors are unnecessary. */
.macro nearby_abi
#ifndef _WIN32
    mov rcx,rdi
    mov edx,esi
#endif
    xor r10d,r10d
    mov r11d,[rcx+292]
    test edx,edx
.endm

.macro zone8 offset,dst
    vsubps ymm3,ymm0,[rcx+\offset]
    vsubps ymm4,ymm1,[rcx+96+\offset]
    vmulps ymm3,ymm3,ymm3
    vmulps ymm4,ymm4,ymm4
    vaddps ymm3,ymm3,ymm4
    vcmpps ymm3,ymm3,ymm2,17
    vmovmskps \dst,ymm3
.endm
.p2align 5
.globl NAME(ember_nearby_avx2)
NAME(ember_nearby_avx2):
    nearby_abi
    jz .Lnear8end
    vbroadcastss ymm2,DWORD PTR [rcx+288]
.p2align 4
.Lnear8:
    vbroadcastss ymm0,DWORD PTR [rcx+r10*4]
    vbroadcastss ymm1,DWORD PTR [rcx+r10*4+96]
    zone8 0,eax
    zone8 32,r8d
    shl r8d,8
    or eax,r8d
    cmp edx,16
    jbe .Lnear8store
    zone8 64,r9d
    shl r9d,16
    or eax,r9d
.Lnear8store:
    and eax,r11d
    mov [rcx+r10*4+192],eax
    inc r10d
    cmp r10d,edx
    jb .Lnear8
    vzeroupper
.Lnear8end:
    ret

.macro zone4 offset,shift
    movaps xmm3,[rcx+\offset]
    movaps xmm4,[rcx+96+\offset]
    subps xmm3,xmm0
    subps xmm4,xmm1
    mulps xmm3,xmm3
    mulps xmm4,xmm4
    addps xmm3,xmm4
    cmpltps xmm3,xmm2
    movmskps r8d,xmm3
    shl r8d,\shift
    or eax,r8d
.endm
.p2align 5
.globl NAME(ember_nearby_sse2)
NAME(ember_nearby_sse2):
    nearby_abi
    jz .Lnear4end
    movss xmm2,[rcx+288]
    shufps xmm2,xmm2,0
.p2align 4
.Lnear4:
    movss xmm0,[rcx+r10*4]
    movss xmm1,[rcx+r10*4+96]
    shufps xmm0,xmm0,0
    shufps xmm1,xmm1,0
    xor eax,eax
    zone4 0,0
    zone4 16,4
    zone4 32,8
    zone4 48,12
    cmp edx,16
    jbe .Lnear4store
    zone4 64,16
    zone4 80,20
.Lnear4store:
    and eax,r11d
    mov [rcx+r10*4+192],eax
    inc r10d
    cmp r10d,edx
    jb .Lnear4
.Lnear4end:
    ret
