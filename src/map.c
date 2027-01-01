/* The map: a row for each world, with a square for each level and a star for its bonus level. Any world can be started, and each opens
 * one level at a time. map.ts makes the picture, and this puts in what you have solved, the cursor, and the two lines at the bottom.
 *
 * Its tiles go where the turning pictures do, so the game's own stay where they are. It is drawn on the hidden screen, like a level.
 *
 * This file is in CODE_BANK, so it uses the far_ functions for anything in another bank. */
#pragma bank 1
#include "game.h"
#include "sound.h"

#define WAIT_FRAMES 30          /* on the level you just played, before the cursor goes to the next one */
#define FIRST_LINE  (BOTTOM_LINE - 32)

/* The playtest reads these. */
uint8_t map_on, map_x, map_y;   /* whether it is on show, and where the cursor is, in pixels: it slides */
uint8_t map_wide;               /* the cursor gets a little wider and back again */
uint8_t map_level;              /* the level that the cursor is on, or is going to */

static void write_lines(void) {
    const level_t *it = levels + map_level, *first = levels;
    const char *name;
    uint8_t *to, n;
    uint16_t time = best[map_level];
    memset(FIRST_LINE, font_index[0], 64);
    while (first->world != it->world) first++;
    name = theme_names + (uint8_t)(first->theme << 3);
    for (n = 0; n < 8 && name[n] != ' '; n++) ;
    put_name(FIRST_LINE + 19 - n, name);
    if (it->number) {
        to = put_number(put_text(FIRST_LINE + 1, "WORLD "), it->world + 1, 1);
        put_number(put_text(to, "-"), it->number, 1);
    } else {
        put_text(FIRST_LINE + 1, "BONUS");
    }
    bottom_name(1, shapes[it->shape].name);
    if (time != NOT_SOLVED) put_number(put_text(BOTTOM_LINE + 11, "BEST "), time, 3);
    else if (it->time) put_text(put_number(BOTTOM_LINE + (it->time > 99 ? 11 : 12), it->time, 1), " SECS");
    else put_text(BOTTOM_LINE + 11, "BEST ---");
}

/* A level opens when the one before it is solved. A bonus level holds nothing up, since you may lose it. */
static uint8_t is_open(uint8_t n) {
    uint8_t before = n - 1;
    if (best[n] != NOT_SOLVED || !n) return 1;
    if (!levels[before].number) before--;
    return levels[before].world != levels[n].world || best[before] != NOT_SOLVED;
}

/* Where the D-pad goes from the level the cursor is on. In another world that may not be open yet, and then it is the last one that is. */
static uint8_t next_spot(uint8_t direction) {
    uint8_t to = map_spots[map_level].to[direction];
    if (levels[to].world != levels[map_level].world) while (!is_open(to)) to--;
    return is_open(to) ? to : map_level;
}

static void send_lines(void) {
    set_tiles(0, 16, 20, 1, screen, FIRST_LINE);
    set_tiles(0, 17, 20, 1, screen, BOTTOM_LINE);
}

static void place_cursor(void) {
    OAM_item_t *obj = shadow_OAM;
    uint8_t i;
    for (i = 0; i < 4; i++, obj++) {
        obj->x = i & 1 ? map_x + 8 + 4 + map_wide : map_x + 8 - 4 - map_wide;
        obj->y = i & 2 ? map_y + 16 + 4 + map_wide : map_y + 16 - 4 - map_wide;
        obj->tile = 0;
        obj->prop = 8 | (i & 1 ? S_FLIPX : 0) | (i & 2 ? S_FLIPY : 0);          /* 8 is for bank 1 */
    }
}

static uint8_t step_to(uint8_t from, uint8_t to, uint8_t speed) {
    if (from < to) return to - from > speed ? from + speed : to;
    return from - to > speed ? from - speed : to;
}

/* Shows the map with the cursor on a level, and slides it to the one that is next if that is another. Returns 1 to play the one in
 * level, or 0 to go back to the title. */
uint8_t show_map(uint8_t from) BANKED {
    const map_spot_t *spot;
    uint8_t i, direction, waiting = from == level ? 0 : WAIT_FRAMES, speed = 4, play_it;
    busy = 1;
    send_all(map_data[1].bank, 1, MAP_FIRST, map_data[1].at, MAP_TILE_COUNT);
    far_copy(map_data[0].bank, MAP_TILES, map_data[0].at, ROWS_18);
    for (i = 0, spot = map_spots; i < LEVELS; i++, spot++)
        MAP_TILES[spot->at] = MARK_FIRST + (levels[i].number ? 0 : 3) + (best[i] != NOT_SOLVED ? 2 : is_open(i));
    screen = hidden_screen();
    vsync();
    send(VBK_TILES, screen, MAP_TILES, ROWS_18 / 16);
    VBK_REG = 1;
    set_sprite_data(0, 1, map_corner);      /* not send(), which needs data at a multiple of 16 */
    VBK_REG = 0;
    far_copy(map_data[0].bank, MAP_TILES, map_data[0].at + ROWS_18, ROWS_18);
    vsync();
    send(VBK_ATTRIBUTES, screen, MAP_TILES, ROWS_18 / 16);

    map_level = from;
    map_x = map_spots[from].x;
    map_y = map_spots[from].y;
    map_wide = 0;
    write_lines();
    send_lines();
    DISABLE_OAM_DMA;
    memset((uint8_t *)shadow_OAM, 0, MAX_SPRITES * 4);
    place_cursor();
    release_sprites();
    LCDC_REG = ((LCDC_REG ^ LCDCF_BG9C00) | LCDCF_OBJON) & ~LCDCF_BG8000;
    set_bkg_palette(0, 8, map_colours);
    set_sprite_palette(0, 1, map_colours);
    set_interrupts(VBL_IFLAG);              /* no change_text here */
    map_on = 1;

    for (;;) {
        spot = map_spots + map_level;
        busy = waiting || map_x != spot->x || map_y != spot->y;
        vsync();
        read_keys();
        if (waiting && (!--waiting || pressed)) {
            waiting = 0;
            speed = 2;
            map_level = level;
            play(SOUND_NEXT);
            write_lines();
            send_lines();
        }
        direction = direction_now();
        if (direction != NONE && !waiting) {
            i = next_spot(direction);
            if (i != map_level) {
                speed = 4;
                level = map_level = i;
                busy = 1;
                write_lines();
                vsync();
                send_lines();
                play(SOUND_MOVE);
            } else if ((pressed & DIRECTIONS) && map_spots[i].to[direction] != i) {
                play(SOUND_NO);         /* that one is not open yet */
            }
        }
        play_it = pressed & (J_A | J_START);
        if (play_it || (pressed & J_B)) break;
        pressed = released = 0;
        spot = map_spots + map_level;
        map_x = step_to(map_x, spot->x, speed);
        map_y = step_to(map_y, spot->y, speed);
        map_wide = ((uint8_t)sys_time >> 4) & 1;
        place_cursor();
    }
    if ((pressed & J_START) && debug && (keys & J_SELECT)) menu = 1;
    play(play_it ? SOUND_START : SOUND_BACK);
    busy = 1;
    pressed = released = map_on = 0;
    return play_it != 0;
}
