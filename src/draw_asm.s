; The part of drawing the still shape that has to be fast.
        .module draw_asm

LOOKS_PAGE = 0xD7               ; LOOKS in game.h
count      = 0xFFA2             ; squares still to do

        .area _CODE

; void build_map(const square_t *squares, uint8_t n)
; Fills in the map: a tile for each square, and its colours 0x200 further on (MAP_ATTRS).
; A square is 6 bytes: where in LOOKS to find how slots a and b look, its table, and its place in the map.
; Its table has two bytes, tile and colours, for each way that b can look, for each way that a can.
_build_map::
        ldh     (count), a
        ld      h, d
        ld      l, e
next:
        ld      b, #LOOKS_PAGE
        ld      a, (hl+)
        ld      c, a
        ld      a, (bc)
        ld      e, a
        ld      a, (hl+)
        ld      c, a
        ld      a, (bc)
        add     a, e
        add     a, (hl)         ; de = that place in the table
        inc     hl
        ld      e, a
        ld      a, (hl+)
        adc     a, #0
        ld      d, a
        ld      a, (hl+)        ; bc = the place in the map
        ld      c, a
        ld      a, (hl+)
        ld      b, a
        ld      a, (de)
        ld      (bc), a
        inc     de
        inc     b
        inc     b
        ld      a, (de)
        ld      (bc), a
        ldh     a, (count)
        dec     a
        ldh     (count), a
        jr      nz, next
        ret
