; The parts of drawing the burst that have to be fast. See burst.c.
        .module burst_asm

HALVES     = 0xD100             ; HALVES in burst.c: 64 bytes a row, 2 for each square, the upper half and then the lower
FIRST      = HALVES + 3 * 64 + 3 * 2    ; the first one that is on the screen
MAP_TILES  = 0xD800             ; in game.h. The colours are 0x200 further on
WAYS       = 0x40               ; the page where the tables for the squares start: four of tiles, then four of colours
row        = 0xFFA2             ; rows still to do

        .area _CODE

        .macro  on n
        ld      a, #n
        add     a, l
        ld      l, a
        adc     a, h
        sub     l
        ld      h, a
        .endm

        .macro  two first, second
        ld      (hl), first
        inc     hl
        ld      (hl), second
        inc     hl
        .endm

; void stamp_block(uint8_t *to, const uint8_t *things)
; Puts a block in HALVES: the things on its top, its left and its right. An upper half holds 16 times the thing.
_stamp_block::
        ld      h, d
        ld      l, e
        ld      a, (bc)
        ld      d, a            ; d = top
        inc     bc
        ld      a, (bc)
        ld      e, a            ; e = left
        inc     bc
        ld      a, (bc)
        ld      c, a            ; c = right
        ld      a, d
        inc     hl
        ld      (hl+), a
        inc     hl
        ld      (hl+), a
        inc     hl
        ld      (hl+), a
        inc     hl
        ld      (hl+), a
        on      56
        swap    d
        two     d, e
        two     d, e
        two     d, c
        two     d, c
        on      56
        ld      b, e
        swap    b               ; b and d are left and right, for upper halves
        ld      d, c
        swap    d
        two     b, e
        two     b, e
        two     d, c
        two     d, c
        on      56
        ld      a, b
        ld      (hl+), a
        inc     hl
        ld      (hl+), a
        inc     hl
        ld      a, d
        ld      (hl+), a
        inc     hl
        ld      (hl), a
        ret

; One square: finds the tile and the colours for what is in its halves. hl is where in HALVES, de is where in MAP_TILES.
        .macro  square kind
        ld      a, (hl+)
        or      a, (hl)
        inc     hl
        ld      c, a
        ld      b, #(WAYS + kind)
        ld      a, (bc)
        ld      (de), a
        set     2, b
        inc     d
        inc     d
        ld      a, (bc)
        ld      (de), a
        dec     d
        dec     d
        inc     e
        .endm

        .macro  next_row
        ld      a, #12
        add     a, e
        ld      e, a
        adc     a, d
        sub     e
        ld      d, a
        on      24
        .endm

; void squares_from_halves(void)
; Fills in the map. The bank with the tables has to be swapped in. The kinds of square take turns, and every other row starts half way.
_squares_from_halves::
        ld      hl, #FIRST
        ld      de, #MAP_TILES
        ld      a, #8
        ldh     (row), a
rows:
        .rept   5
        square  0
        square  1
        square  2
        square  3
        .endm
        next_row
        .rept   5
        square  2
        square  3
        square  0
        square  1
        .endm
        next_row
        ldh     a, (row)
        dec     a
        ldh     (row), a
        jp      nz, rows
        ret
