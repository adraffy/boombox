/* The banner after a win. It comes in from the right, stays a while, and goes up to the top, where it turns into SOLVED!. Any button
 * takes it straight there.
 *
 * It is the hardware's window, which goes over the rest of the screen from one line down, so end_band (text_asm.s) turns it off where the
 * banner ends, and it has to be turned on again for every frame. Its squares are the first rows of the hidden screen. bannerOf in model.ts
 * says what it looks like.
 *
 * This file is in CODE_BANK, so it cannot use anything in another bank. */
#pragma bank 1
#include "game.h"
#include "sound.h"

void change_text(void);             /* both in text_asm.s */
void end_band(void);

#define BAND    TURN_TILES          /* nothing is turning. Its colours are at TO_ATTRS from there, as in MAP_TILES */
#define ROW(n)  (BAND + (n) * 32)

/* The playtest reads these. */
uint8_t banner, banner_x = 160, banner_y;    /* 160 is out of sight */

static void make_band(void) {
    uint8_t *to, i;
    memset(BAND, font_index[0], BANNER_ROWS * 32);
    memset(ROW(0), WIN_TOP, 20);
    memset(ROW(BANNER_ROWS - 1), WIN_BOTTOM, 20);
    for (i = 0; i < SOLVED_WIDE; i++) {
        ROW(1)[SOLVED_AT + i] = WIN_TITLE + i;
        ROW(2)[SOLVED_AT + i] = WIN_TITLE + SOLVED_WIDE + i;
    }
    to = put_time(ROW(BANNER_ROWS));        /* once to see how long it is */
    if (level != FREE) {
        to = put_text(to, "  ");
        if (new_best) to = put_best(to);
        else to = put_number(put_text(to, "BEST "), best[level], limit ? 1 : 3);
    }
    i = (uint8_t)(to - ROW(BANNER_ROWS));
    memcpy(ROW(3) + ((uint8_t)(21 - i) >> 1), ROW(BANNER_ROWS), i);
    memset(BAND + TO_ATTRS, RED_PLACE, BANNER_ROWS * 32);
}

/* For one frame. */
static void put_banner(uint8_t x, uint8_t y) {
    next_frame();
    WX_REG = x + 7;
    WY_REG = y;
    LYC_REG = y + BANNER_TALL - 1;
    LCDC_REG |= LCDCF_WINON;
    banner_x = x;
    banner_y = y;
    read_keys();
}

void show_banner(void) BANKED {
    uint8_t *to = hidden_screen(), n;
    make_band();
    next_frame();
    far_send(BACK_BANK, VBK_TILES, (uint8_t *)(0x8000 + WIN_TITLE * 16), solved_tiles, SOLVED_TILE_COUNT);
    far_send(BACK_BANK, VBK_TILES, (uint8_t *)(0x9000 + LOW_FIRST * 16), low_tiles, LOW_TILE_COUNT);
    send(VBK_TILES, to, BAND, BANNER_ROWS * 2);
    send(VBK_ATTRIBUTES, to, BAND + TO_ATTRS, BANNER_ROWS * 2);
    if (to == (uint8_t *)0x9C00) LCDC_REG |= LCDCF_WIN9C00;
    else LCDC_REG &= ~LCDCF_WIN9C00;
    read_keys();
    next_frame();                           /* the rays come after the banner, but there is time for their tiles now */
    far_send(BACK_BANK, VBK_TILES, (uint8_t *)(0x8000 + RAY_FIRST * 16), ray_tiles, RAY_ART_COUNT);
    read_keys();
    remove_LCD(change_text);
    add_LCD(end_band);
    set_interrupts(VBL_IFLAG | LCD_IFLAG);
    for (n = 0; n < BANNER_STEPS && !pressed; n++) put_banner(banner_in[n], BANNER_Y);
    for (n = BANNER_FRAMES; n && !pressed; n--) put_banner(0, BANNER_Y);
    for (n = 0; n < BANNER_STEPS - 1 && !pressed; n++) put_banner(0, banner_up[n]);
    put_banner(0, 0);
    banner = BANNER_UP;
    draw_top();                             /* under the banner */
    next_frame();
    LCDC_REG &= ~LCDCF_WINON;
    banner_x = 160;
    set_interrupts(VBL_IFLAG);
    remove_LCD(end_band);
    add_LCD(change_text);
    read_keys();
}
