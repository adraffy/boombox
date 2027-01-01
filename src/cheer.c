/* The screen after the last level of a world, and the one at the end: small shapes, your times, and fireworks. cheer.ts makes the
 * pictures, and the fireworks as a film of sprites. This writes the times on them.
 *
 * This file is in CODE_BANK, so it uses the far_ functions for anything in another bank. */
#pragma bank 1
#include "game.h"
#include "sound.h"

/* The playtest reads these. */
uint8_t cheer;                          /* the world, from 1, or WORLDS + 1 for the end, or 0 when this is not on show */
uint8_t cheer_step;                     /* of the fireworks */

#define MOST_TILES 100                  /* that can be sent in one go */
#define FIRST_MARK 1                    /* the tiles for the digits, then a dash, and a star that is dull or gold */
enum { DASH = FIRST_MARK + 10, STAR };

static uint8_t *put_digits(uint8_t *to, uint16_t n, uint8_t digits) {
    uint16_t unit = 10000;
    uint8_t left = 5, digit, started = 0;
    for (; left; left--, unit /= 10) {
        digit = n / unit;
        n -= digit * unit;
        if (digit || left <= digits) started = 1;
        if (started) *to++ = FIRST_MARK + digit;
    }
    return to;
}

static void write_times(uint8_t n) {
    const uint8_t *id = cheer_levels + n * IN_WORLD;
    const uint16_t *place = cheer_places + n * IN_WORLD;
    uint8_t i, *to;
    uint16_t total = 0;
    for (i = IN_WORLD; i && *id != NONE; i--, id++, place++) {
        to = MAP_TILES + *place;
        if (n == WORLDS) *to = STAR + (best[*id] != NOT_SOLVED);
        else if (best[*id] == NOT_SOLVED) memset(to, DASH, 3);
        else put_digits(to, best[*id], 3);
    }
    for (i = 0; i < LEVELS; i++)
        if (levels[i].number && (n == WORLDS || levels[i].world == n) && best[i] != NOT_SOLVED) total += best[i];
    put_digits(MAP_TILES + TOTAL_ROW * 32 + TOTAL_COL, total, 1);
}

/* Sends tiles from any bank, in as many goes as it takes. tile is the number of the first one, for a background. */
void send_all(uint8_t rom_bank, uint8_t bank, uint8_t tile, const uint8_t *from, uint8_t count) {
    uint8_t n;
    for (; count; count -= n, tile += n, from += (uint16_t)n << 4) {
        n = tile < 128 ? 128 - tile : MOST_TILES;
        if (n > MOST_TILES) n = MOST_TILES;
        if (n > count) n = count;
        next_frame();
        far_send(rom_bank, bank, (uint8_t *)((tile < 128 ? 0x9000 : 0x8000) + ((uint16_t)tile << 4)), from, n);
        play_due();
    }
}

/* Stays until START is pressed, and leaves the screen dark, without the game's tiles. */
void show_cheer(uint8_t n) BANKED {
    static const palette_color_t dark[32];
    const still_t *it = cheers + n;
    uint8_t i;
    busy = 1;
    vsync();
    set_interrupts(VBL_IFLAG);
    LCDC_REG &= ~LCDCF_OBJON;
    set_bkg_palette(0, 8, dark);
    memset((uint8_t *)shadow_OAM, 0, MAX_SPRITES * 4);
    send_all(it->tile_bank, 0, 0, it->tiles, it->tile_count);
    far_copy(it->map_bank, MAP_TILES, it->map, ROWS_18);
    write_times(n);
    next_frame();
    send(VBK_TILES, (uint8_t *)0x9800, MAP_TILES, ROWS_18 / 16);
    play_due();
    far_copy(it->map_bank, MAP_TILES, it->map + ROWS_18, ROWS_18);
    next_frame();
    send(VBK_ATTRIBUTES, (uint8_t *)0x9800, MAP_TILES, ROWS_18 / 16);
    play_due();
    LCDC_REG &= ~(LCDCF_BG9C00 | LCDCF_BG8000);
    set_sprite_palette(0, 4, fire_colours);
    play(n == WORLDS ? SOUND_END : SOUND_WORLD);
    pressed = released = 0;
    for (cheer_step = FIRE_STEPS - 1; !(pressed & J_START); ) {
        i = cheer_step == FIRE_STEPS - 1 ? 0 : cheer_step + 1;
        DISABLE_OAM_DMA;
        far_copy(fire_film[0].bank, (uint8_t *)shadow_OAM, fire_film[0].at + (uint16_t)i * FIRE_BYTES, FIRE_BYTES);
        release_sprites();
        if (cheer != n + 1) {
            set_bkg_palette(0, 8, it->colours);
            LCDC_REG |= LCDCF_OBJON;
            cheer = n + 1;
        }
        cheer_step = i;
        busy = 0;
        if (i && i % FIRE_EVERY == 0) play(SOUND_POP);
        for (i = FIRE_FRAMES; i; i--) {
            read_keys();
            if (i > 1) vsync();
        }
    }
    busy = 1;                           /* until what comes next is ready */
    cheer = 0;
    vsync();
    LCDC_REG &= ~LCDCF_OBJON;
    set_bkg_palette(0, 8, dark);
    memset((uint8_t *)shadow_OAM, 0, MAX_SPRITES * 4);
    pressed = released = 0;
}
