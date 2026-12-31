; The part of the turn animation that has to be fast. turn.c explains how it all fits together.
        .module turn_asm

; Fixed memory, the same as in game.h
CELL_OPEN_PAGE = 0xD0
TURN_TILES     = 0xD100
left           = 0xFFA0         ; squares still to do
tile_number    = 0xFFA1

        .globl _next_square,_next_attr,_next_tile

        .area _CODE

; void build_squares(uint8_t n)
; Copies the tiles for the next n squares to TURN_TILES, puts their colours in the map at next_attr,
; and their numbers in the one 0x400 before it (MAP_TILES), counting up from next_tile.
; A square is 6 bytes: three slots, the address of its table, and how far it is past the last one.
; A table has 3 bytes for each way the cells can be open: the tile's address, and its colours.
_build_squares::
        ldh     (left), a
        ld      a, (_next_tile)
        ldh     (tile_number), a
        ld      hl, #_next_square
        ld      a, (hl+)
        ld      h, (hl)
        ld      l, a
        ld      de, #TURN_TILES
        ld      b, #CELL_OPEN_PAGE
next:
        push    de
        ld      a, (hl+)        ; a = 4 if the third cell is open, plus 2 for the second, plus 1 for the first
        ld      c, a
        ld      a, (bc)
        add     a, a
        ld      e, a
        ld      a, (hl+)
        ld      c, a
        ld      a, (bc)
        add     a, e
        add     a, a
        ld      e, a
        ld      a, (hl+)
        ld      c, a
        ld      a, (bc)
        add     a, e
        ld      e, a            ; de = that place in the table
        add     a, a
        add     a, e
        add     a, (hl)
        inc     hl
        ld      e, a
        ld      a, (hl+)
        adc     a, #0
        ld      d, a
        ld      a, (hl+)        ; bc = next_attr += skip
        push    hl
        ld      hl, #_next_attr
        add     a, (hl)
        ld      (hl+), a
        ld      c, a
        ld      a, (hl)
        adc     a, #0
        ld      (hl), a
        ld      b, a
        ld      a, (de)         ; hl = the tile
        inc     de
        ld      l, a
        ld      a, (de)
        inc     de
        ld      h, a
        ld      a, (de)
        ld      (bc), a
        res     2, b
        ldh     a, (tile_number)
        ld      (bc), a
        inc     a
        ldh     (tile_number), a
        pop     bc
        pop     de
        .rept   15
        ld      a, (hl+)
        ld      (de), a
        inc     e
        .endm
        ld      a, (hl)
        ld      (de), a
        inc     de
        ld      h, b
        ld      l, c
        ld      b, #CELL_OPEN_PAGE
        ldh     a, (left)
        dec     a
        ldh     (left), a
        jr      nz, next

        ld      a, l
        ld      (_next_square), a
        ld      a, h
        ld      (_next_square + 1), a
        ldh     a, (tile_number)
        ld      (_next_tile), a
        ret
