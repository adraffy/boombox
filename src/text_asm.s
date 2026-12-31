; Colours. change_text gives the lines of text one of their own after a loss: main.c explains.
        .module text_asm

        .globl _text_colours, _end_band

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

; void end_band(void)
; Runs on the last line of the banner after a win, and turns the window off at the end of it: see win.c.
_end_band::
        ldh     a, (0xFF41)
        and     a, #3
        jr      nz, _end_band
        ldh     a, (0xFF40)
        and     a, #0xDF
        ldh     (0xFF40), a
        ret

; void send_palettes(uint8_t port, const palette_color_t *from)
; Sends all eight palettes at once: port is 0x68 for the background's, or 0x6A for the sprites'. It never waits, so only call it between
; frames. set_bkg_palette checks before every byte, which takes four times as long, and a loss has no time to spare.
_send_palettes::
        ld      c, a
        ld      a, #0x80
        ldh     (c), a
        inc     c
        ld      l, e
        ld      h, d
        ld      b, #8
3$:     .rept   8
        ld      a, (hl+)
        ldh     (c), a
        .endm
        dec     b
        jr      nz, 3$
        ret
