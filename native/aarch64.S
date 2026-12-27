/* Darwin/AAPCS64: x0=X, w1=count, d0=diameter squared. No use of x18. */
.text
.p2align 4
#ifdef __APPLE__
.globl _ember_pairs_neon
_ember_pairs_neon:
#else
.globl ember_pairs_neon
ember_pairs_neon:
#endif
    dup v0.2d, v0.d[0]
    add x2, x0, w1, uxtw #3
    sub x3, x2, #8
    mov w6, wzr
    b 3f
1:  add x4, x0, #256
    ld1r {v1.2d}, [x0], #8
    ld1r {v2.2d}, [x4]
    mov x5, x0
2:  ldr q3, [x5]
    ldr q4, [x5, #256]
    add x5, x5, #16
    fsub v3.2d, v3.2d, v1.2d
    fsub v4.2d, v4.2d, v2.2d
    fmul v3.2d, v3.2d, v3.2d
    fmul v4.2d, v4.2d, v4.2d
    fadd v3.2d, v3.2d, v4.2d
    fcmgt v3.2d, v0.2d, v3.2d
    umaxv s3, v3.4s
    fmov w6, s3
    cbnz w6, 4f
    cmp x5, x2
    b.lo 2b
3:  cmp x0, x3
    b.lo 1b
4:  mov w0, w6
    ret

.p2align 4
#ifdef __APPLE__
.globl _ember_cull_neon
_ember_cull_neon:
#else
.globl ember_cull_neon
ember_cull_neon:
#endif
    cbz w3, 5f
    mov w7, #0x0201
    movk w7, #0x0804, lsl #16
    fmov s16, w7
    uxtl v16.8h, v16.8b
    uxtl v16.4s, v16.4h
1:  mov w4, #2
    mov w5, wzr
2:  movi v3.4s, #0
    movi v4.4s, #0
    mov x6, x1
    mov w7, #6
3:  ldp w9, w10, [x6, #16]
    ldr w11, [x6, #24]
    ld4r {v20.4s-v23.4s}, [x6]
    add x6, x6, #64
    ldr q0, [x0, x9]
    ldr q1, [x0, x10]
    ldr q2, [x0, x11]
    fmul v20.4s, v20.4s, v0.4s
    fmul v21.4s, v21.4s, v1.4s
    fmul v22.4s, v22.4s, v2.4s
    fadd v20.4s, v20.4s, v21.4s
    fadd v22.4s, v22.4s, v23.4s
    fadd v20.4s, v20.4s, v22.4s
    fcmgt v20.4s, v3.4s, v20.4s
    orr v4.16b, v4.16b, v20.16b
    subs w7, w7, #1
    b.ne 3b
    bic v4.16b, v16.16b, v4.16b
    addv s4, v4.4s
    fmov w8, s4
    lsr w5, w5, #4
    orr w5, w5, w8, lsl #4
    add x0, x0, #16
    subs w4, w4, #1
    b.ne 2b
    strb w5, [x2], #1
    add x0, x0, #160
    subs w3, w3, #1
    b.ne 1b
5:  ret

/* 4-wide conservative neighbour masks for the light and tile kernels. */
.p2align 4
#ifdef __APPLE__
.globl _ember_nearby_neon
_ember_nearby_neon:
#else
.globl ember_nearby_neon
ember_nearby_neon:
#endif
    cbz w1, 4f
    ldr s2, [x0,#288]
    dup v2.4s, v2.s[0]
    ldr w6, [x0,#292]
    mov w7, #0x0201
    movk w7, #0x0804, lsl #16
    fmov s16, w7
    uxtl v16.8h, v16.8b
    uxtl v16.4s, v16.4h
    mov x2, x0
1:  add x3, x2, #96
    ld1r {v0.4s}, [x2]
    ld1r {v1.4s}, [x3]
    add x3, x0, #80
    mov w5, wzr
    mov w7, #6
2:  ldr q3, [x3]
    ldr q4, [x3,#96]
    sub x3, x3, #16
    fsub v3.4s, v3.4s, v0.4s
    fsub v4.4s, v4.4s, v1.4s
    fmul v3.4s, v3.4s, v3.4s
    fmul v4.4s, v4.4s, v4.4s
    fadd v3.4s, v3.4s, v4.4s
    fcmgt v3.4s, v2.4s, v3.4s
    and v3.16b, v3.16b, v16.16b
    addv s3, v3.4s
    fmov w8, s3
    orr w5, w8, w5, lsl #4
    subs w7, w7, #1
    b.ne 2b
    and w5, w5, w6
    str w5, [x2,#192]
    add x2, x2, #4
    subs w1, w1, #1
    b.ne 1b
4:  ret
