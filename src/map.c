/* The map, where you pick a world, and the page of each world, where you pick a level. Between levels the page comes up by itself, lights
 * up what you just opened, and goes on. map.ts and page.ts make the pictures, and this puts in what you have solved, the cursor and the text.
 *
 * Their tiles go where the turning pictures do, so the game's own stay where they are. They are drawn on the hidden screen, like a level.
 *
 * This file is in CODE_BANK, so it uses the far_ functions for anything in another bank. */
#pragma bank 1
#include "game.h"
#include "sound.h"

#define WAIT_FRAMES 30          /* on the world or level you just played, before the cursor goes to the next one */
#define STAY_FRAMES 40          /* on the next level, before it starts */
#define PLACES      7           /* on a page: six levels, and the bonus level */
#define FIRST_LINE  (BOTTOM_LINE - 32)

/* The playtest reads these. */
uint8_t map_on;                     /* 0, MAP_ON or PAGE_ON */
uint8_t map_x, map_y, map_r;        /* where the middle of the cursor is, and how far its corners are from there: it slides */
uint8_t map_wide;                   /* the cursor gets a little wider and back again */
uint8_t map_world;                  /* the one that the cursor is on, or the page is of */
uint8_t page_place;                 /* where the cursor is on a page */
uint8_t page_closed, page_gold;     /* the level you just solved, while what it opens is still dark, and if its time is gold. Or NONE */
enum { MAP_ON = 1, PAGE_ON };

/* A level opens when the one before it is solved. A bonus level holds nothing up, since you may lose it. */
static uint8_t is_open(uint8_t n) {
    uint8_t before = n - 1;
    if (best[n] != NOT_SOLVED || !n) return 1;
    if (!levels[before].number) before--;
    return levels[before].world != levels[n].world || (before != page_closed && best[before] != NOT_SOLVED);
}

static uint8_t level_at(uint8_t place) {
    return page_levels[(uint8_t)(map_world * PLACES) + place];
}

/* Where the cursor goes for a place on this page: the middle, and how far its corners are from there. */
static const uint8_t *spot_of(uint8_t place) {
    return page_spots + (uint8_t)((uint8_t)(map_world * PLACES) + place) * 3;
}

static uint8_t way_from(uint8_t place, uint8_t direction) {
    return page_ways[(uint8_t)((uint8_t)((uint8_t)(map_world * PLACES) + place) << 2) + direction];
}

/* ---- What both have ---- */

/* Gets the pictures ready on the hidden screen. If the map or a page is on show, its tiles are replaced, so the screen is dark for that.
 * MAP_TILES has the colours after this, and they are still to be sent. */
static void start_screen(uint8_t n) {
    static const palette_color_t dark[32];
    const still_t *it = stills + n;
    busy = 1;
    if (map_on) {
        next_frame();
        LCDC_REG &= ~LCDCF_OBJON;
        set_bkg_palette(0, 8, dark);
        play_due();
    }
    send_all(it->tile_bank, 1, MAP_FIRST, it->tiles, it->tile_count);
    far_copy(it->map_bank, MAP_TILES, it->map, ROWS_18);
    screen = hidden_screen();
    next_frame();
    send(VBK_TILES, screen, MAP_TILES, ROWS_18 / 16);
    VBK_REG = 1;
    set_sprite_data(0, 1, map_corner);      /* not send(), which needs data at a multiple of 16 */
    VBK_REG = 0;
    play_due();
    far_copy(it->map_bank, MAP_TILES, it->map + ROWS_18, ROWS_18);
}

static void send_attrs(void) {
    next_frame();
    send(VBK_ATTRIBUTES, screen, MAP_TILES, ROWS_18 / 16);
    play_due();
}

static void place_cursor(void) {
    OAM_item_t *obj = shadow_OAM;
    uint8_t i, far = map_r + map_wide;
    for (i = 0; i < 4; i++, obj++) {
        obj->x = i & 1 ? map_x + far : map_x + 8 - far;
        obj->y = i & 2 ? map_y + 8 + far : map_y + 16 - far;
        obj->tile = 0;
        obj->prop = 8 | (i & 1 ? S_FLIPX : 0) | (i & 2 ? S_FLIPY : 0);          /* 8 is for bank 1 */
    }
}

static void show_screen(uint8_t n, uint8_t palette) {
    const uint16_t *colours = stills[n].colours;
    map_wide = 0;
    DISABLE_OAM_DMA;
    memset((uint8_t *)shadow_OAM, 0, MAX_SPRITES * 4);
    place_cursor();
    release_sprites();
    LCDC_REG = ((LCDC_REG ^ LCDCF_BG9C00) | LCDCF_OBJON) & ~LCDCF_BG8000;
    set_bkg_palette(0, 8, colours);
    set_sprite_palette(0, 1, colours + (palette << 2));
    set_interrupts(VBL_IFLAG);              /* no change_text here */
    read_keys();
    map_on = n == WORLDS ? MAP_ON : PAGE_ON;
}

static uint8_t step_to(uint8_t from, uint8_t to, uint8_t speed) {
    if (from < to) return to - from > speed ? from + speed : to;
    return from - to > speed ? from - speed : to;
}

/* Waits for the next frame, and moves the cursor for it. Returns whether it still has a way to go. */
static uint8_t slide(const uint8_t *spot, uint8_t r, uint8_t speed) {
    vsync();
    read_keys();
    map_x = step_to(map_x, spot[0], speed);
    map_y = step_to(map_y, spot[1], speed);
    map_r = step_to(map_r, r, 2);
    map_wide = ((uint8_t)sys_time >> 4) & 1;
    place_cursor();
    return map_x != spot[0] || map_y != spot[1] || map_r != r;
}

static void clear_lines(void) {
    memset(FIRST_LINE, font_index[0], 64);
}

static void send_lines(void) {
    set_tiles(0, NAME_ROW, 20, 1, screen, FIRST_LINE);
    set_tiles(0, NAME_ROW + 1, 20, 1, screen, BOTTOM_LINE);
}

/* WORLD 1, and its name at the right. */
static void write_world(void) {
    const char *name = theme_names + (uint8_t)(levels[level_at(0)].theme << 3);
    uint8_t n;
    put_number(put_text(FIRST_LINE + 1, "WORLD "), map_world + 1, 1);
    for (n = 0; n < 8 && name[n] != ' '; n++) ;
    put_name(FIRST_LINE + 19 - n, name);
}

/* ---- The map ---- */

static void write_map(void) {
    uint8_t i, n = 0;
    clear_lines();
    write_world();
    for (i = 0; i < IN_WORLD; i++) if (best[level_at(i)] != NOT_SOLVED) n++;
    put_text(put_number(put_text(put_number(BOTTOM_LINE + 1, n, 1), " OF "), IN_WORLD, 1), " SOLVED");
    send_lines();
}

/* If this world is not that of the level you were at, it is the first one that is still to be solved, or the first one. */
static void choose_first(void) {
    uint8_t i;
    if (levels[level].world == map_world) return;
    for (i = 0; i < IN_WORLD; i++) if (best[level_at(i)] == NOT_SOLVED) break;
    level = level_at(i == IN_WORLD ? 0 : i);
}

/* Starts on the world of a level, and goes to that of the one that is next if it is another. Returns the buttons you pressed to leave. */
static uint8_t pick_world(uint8_t from) {
    const uint8_t *spot;
    uint8_t i, direction, next = levels[level].world, waiting, moving;
    map_world = levels[from].world;
    waiting = map_world == next ? 0 : WAIT_FRAMES;
    page_closed = NONE;
    start_screen(WORLDS);
    send_attrs();
    for (i = 0; i < LEVELS; i++) {
        direction = MARK_FIRST + (levels[i].number ? 0 : 3) + (best[i] != NOT_SOLVED ? 2 : is_open(i));
        set_vram_byte(screen + map_places[i], direction);
    }
    write_map();
    spot = world_spots + (uint8_t)(map_world << 1);
    map_x = spot[0];
    map_y = spot[1];
    map_r = WORLD_SIZE;
    play_music(WORLD_TUNE + map_world);
    show_screen(WORLDS, 0);
    for (;;) {
        moving = slide(world_spots + (uint8_t)(map_world << 1), WORLD_SIZE, 10);
        busy = waiting || moving;
        i = map_world;
        if (waiting) {
            if (--waiting && !pressed) continue;
            waiting = 0;
            map_world = next;
            play(SOUND_NEXT);
        }
        if (pressed & (J_A | J_START | J_B)) return pressed;
        direction = direction_now();
        pressed = released = 0;
        if (direction == 0 && map_world) map_world--;
        else if (direction == 1 && map_world != WORLDS - 1) map_world++;
        if (map_world != i) {
            busy = 1;
            if (direction != NONE) play(SOUND_MOVE);
            play_music(WORLD_TUNE + map_world);
            write_map();
        }
    }
}

/* ---- The page of a world ---- */

/* The times under the shapes, and the star. What is not open has none. */
static void write_times(void) {
    const uint8_t *at = page_times;
    uint8_t i, n;
    for (i = 0; i < IN_WORLD; i++, at += 2) {
        n = level_at(i);
        if (!is_open(n)) continue;
        if (best[n] == NOT_SOLVED) put_text(BOTTOM_LINE, "---");
        else put_number(BOTTOM_LINE, best[n], 3);
        set_tiles(at[0], at[1], 3, 1, screen, BOTTOM_LINE);
    }
    n = level_at(IN_WORLD);
    if (n == NONE) return;
    at = spot_of(IN_WORLD);
    set_vram_byte(screen + ((uint16_t)(at[1] >> 3) << 5) + (at[0] >> 3), MAP_FIRST + 1 + (best[n] != NOT_SOLVED ? 2 : is_open(n)));
}

static void write_name(void) {
    const level_t *it = levels + level;
    uint8_t *to;
    clear_lines();
    if (it->number) {
        to = put_number(FIRST_LINE + 1, it->world + 1, 1);
        to = put_number(put_text(to, "-"), it->number, 1);
    } else {
        to = put_text(FIRST_LINE + 1, "BONUS");
        if (best[level] != NOT_SOLVED) put_number(put_text(BOTTOM_LINE + 1, "BEST "), best[level], 1);
        else put_text(put_number(BOTTOM_LINE + 1, it->time, 1), " SECS");
    }
    put_name(to + 1, shapes[it->shape].name);
    put_text(FIRST_LINE + 14, "PLAY>");
    send_lines();
}

/* What you just solved opened these. */
static void light_up(void) {
    static uint8_t lit[25];
    const uint8_t *at = page_times;
    uint8_t i;
    page_closed = NONE;
    memset(lit, LIT_ATTR, sizeof(lit));
    VBK_REG = VBK_ATTRIBUTES;
    for (i = 0; i < IN_WORLD; i++, at += 2) if (is_open(level_at(i))) set_tiles(at[0] - 1, at[1] - 5, 5, 5, screen, lit);
    VBK_REG = VBK_TILES;
    write_times();
}

static uint8_t place_of(uint8_t n) {
    uint8_t i;
    for (i = 0; i < PLACES - 1 && level_at(i) != n; i++) ;
    return i;
}

/* It stays put if that level is not open, but it goes past a star that is not. Up and down go to the last one of the row that is, if there
 * is one. */
static uint8_t next_place(uint8_t direction) {
    uint8_t to = way_from(page_place, direction), n = level_at(IN_WORLD);
    if (to == IN_WORLD && (n == NONE || !is_open(n))) to = way_from(IN_WORLD, direction);
    if (direction < 2 && to < IN_WORLD) while (!is_open(level_at(to)) && to % 3) to--;
    n = level_at(to);
    return n != NONE && is_open(n) ? to : page_place;
}

/* Starts on a level, and if another is next, goes there and starts it by itself, unless you press a direction. Returns the buttons. */
static uint8_t pick_level(uint8_t from) {
    const uint8_t *spot, *at = page_times;
    uint8_t i, n, direction, waiting = 0, staying = 0, moving;
    map_world = levels[level].world;
    play_music(WORLD_TUNE + map_world);
    page_closed = page_gold = NONE;
    if (from != level) {
        waiting = WAIT_FRAMES;
        staying = STAY_FRAMES;
        if (state == STATE_WON && first_time && levels[from].number) page_closed = from;      /* a bonus level opens nothing */
        if (state == STATE_WON && new_best) page_gold = from;
    }
    start_screen(map_world);
    for (i = 0; i < IN_WORLD; i++, at += 2) {
        uint8_t *to = MAP_TILES + ((uint16_t)at[1] << 5) + at[0], row;
        n = level_at(i);
        if (n == page_gold) memset(to, GOLD_ATTR, 3);
        if (!is_open(n)) for (row = 0; row < 5; row++) memset(to -= 32, DARK_ATTR, 4), to[-1] = DARK_ATTR;
    }
    send_attrs();
    clear_lines();
    write_world();
    set_tiles(0, HEAD_ROW, 20, 1, screen, FIRST_LINE);
    write_times();
    n = level;
    level = from;
    write_name();
    level = n;
    page_place = place_of(from);
    spot = spot_of(page_place);
    map_x = spot[0];
    map_y = spot[1];
    map_r = spot[2];
    show_screen(map_world, CURSOR_PALETTE);
    for (;;) {
        spot = spot_of(page_place);
        moving = slide(spot, spot[2], 5);
        busy = waiting || staying || moving;
        if (waiting) {
            if (--waiting && !pressed) continue;
            waiting = 0;
            moving = 1;
            if (page_closed != NONE) light_up();
            page_place = place_of(level);
            write_name();
            play(SOUND_NEXT);
        }
        if (pressed & (J_A | J_START | J_B)) return pressed;
        direction = direction_now();
        if (direction != NONE) {
            staying = 0;
            i = next_place(direction);
            if (i != page_place) {
                busy = 1;
                page_place = i;
                level = level_at(i);
                write_name();
                play(SOUND_MOVE);
            } else if ((pressed & DIRECTIONS) && way_from(i, direction) != i) {
                play(SOUND_NO);             /* that one is not open yet */
            }
        }
        pressed = released = 0;
        if (staying && !moving && !--staying) return J_A;
    }
}

/* Shows the map, or the page of the world that level is in. from is the level you were at. If that is another, the cursor goes on from
 * there. Returns 1 to play the one in level, or 0 to go back to the title. */
uint8_t show_map(uint8_t from, uint8_t page) BANKED {
    uint8_t key;
    for (;;) {
        key = page ? pick_level(from) : pick_world(from);
        if ((key & J_START) && debug && (keys & J_SELECT)) {
            menu = 1;
            break;
        }
        if (key & J_B) {
            play(SOUND_BACK);
            if (!page) break;
        } else {
            play(SOUND_START);
            if (page) break;
            choose_first();
        }
        page = !page;
        from = level;
        pressed = released = 0;
    }
    busy = 1;
    pressed = released = map_on = 0;
    return !(key & J_B);
}
