; After a loss, gives the lines of text a colour of their own. main.c explains.
        .module text_asm

        .globl _text_colours

TEXT_TOP    = 16                ; as in model.ts
TEXT_BOTTOM = 136

        .area _CODE

; void change_text(void)
; Runs when the screen gets to the line in LYC, which is the last one before the shape or the last one before the text at the bottom.
; The colours can only change while no line is being drawn, so it waits for the end of this one. This is colour 3 of palette 0.
_change_text::
        ld      hl, #_text_colours
        ldh     a, (0xFF45)
        cp      a, #TEXT_TOP - 1
        ld      a, #TEXT_TOP - 1
        jr      nz, 1$
        ld      a, #TEXT_BOTTOM - 1
        inc     hl
        inc     hl
1$:     ldh     (0xFF45), a
        ld      a, (hl+)
        ld      e, a
        ld      d, (hl)
        ld      c, #0x69
        ld      a, #0x80 + 6
        ldh     (0xFF68), a
2$:     ldh     a, (0xFF41)
        and     a, #2
        jr      nz, 2$
        ld      a, e
        ldh     (c), a
        ld      a, d
        ldh     (c), a
        ret
