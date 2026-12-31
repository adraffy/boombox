; Swaps the colours of the title's background part way down the screen. title.c explains.
        .module title_asm

BAND_BYTES = 5                  ; a line and two colours
BAND_COUNT = 3

        .globl _band,_bands

        .area _CODE

; void change_band(void)
; Runs when the screen gets to the line in LYC. The colours can only change while no line is being drawn, so it waits for the end of
; this one. They are colour 3 of palettes 5 and 6, and 1 and 2 of palette 7.
_change_band::
        ld      a, (_band)
        ld      e, a
        ld      d, #0
        add     a, #BAND_BYTES
        cp      a, #BAND_BYTES * BAND_COUNT
        jr      nz, 1$
        xor     a, a
1$:     ld      (_band), a
        ld      hl, #_bands
        add     hl, de
        ld      a, (hl+)
        ldh     (0xFF45), a
        ld      a, (hl+)
        ld      e, a
        ld      a, (hl+)
        ld      d, a
        ld      c, #0x69
        ld      a, #0x80 + 46
        ldh     (0xFF68), a
2$:     ldh     a, (0xFF41)
        and     a, #2
        jr      nz, 2$
        ld      a, e
        ldh     (c), a
        ld      a, d
        ldh     (c), a
        ld      a, #0x80 + 54
        ldh     (0xFF68), a
        ld      a, e
        ldh     (c), a
        ld      a, d
        ldh     (c), a
        ld      a, #0x80 + 58
        ldh     (0xFF68), a
        ld      a, e
        ldh     (c), a
        ld      a, d
        ldh     (c), a
        ld      a, (hl+)
        ldh     (c), a
        ld      a, (hl)
        ldh     (c), a
        ret
