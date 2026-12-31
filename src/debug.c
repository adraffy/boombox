/* The debug menu, for looking at any level, shape, background and colours, and for quick losses and wins. Hold SELECT and press START
 * on the title to open it. It is one line at the bottom, and the level above it shows what you have picked: up and down pick a
 * setting, left and right change it, and A or START plays. SELECT picks everything but the mines at random, and B goes back to the
 * title. What you picked stays, and SELECT and START together come back here.
 *
 * A level goes on to the next one as usual. Once you change its shape, background or colours, it is not a level any more.
 *
 * This file is in CODE_BANK, so it cannot use anything in another bank. */
#pragma bank 1
#include <rand.h>
#include "game.h"

enum { ROW_LEVEL, ROW_SHAPE, ROW_BACK, ROW_COLOUR, ROW_MINES, ROWS };
enum { MINES_NORMAL, MINES_ALL, MINES_ONE, MINES_WAYS };

/* The playtest reads these. */
uint8_t menu_row, debug_mines;

void start_debug(void) {
    menu_row = debug_mines = 0;
    set_sprite_data(ICON_TILE, OTHER_TILES, icon_tiles);
}

static uint8_t next_of(uint8_t n, uint8_t count, uint8_t forward) {
    if (forward) return ++n >= count ? 0 : n;
    return (n && n < count ? n : count) - 1;
}

static uint8_t any_of(uint8_t count) {      /* up to 32 */
    uint8_t n;
    do n = (uint8_t)rand() & 31; while (n >= count);
    return n;
}

#define FITS (shapes[shape].backs & (1 << level_back))

/* direction is up 0, down 1, left 2, right 3, or RANDOM */
void change_debug(uint8_t direction) {
    uint8_t forward = direction & 1, old = shape;
    if (direction == RANDOM) {
        initrand(((uint16_t)DIV_REG << 8) ^ sys_time);
        level = FREE;
        do shape = any_of(SHAPE_COUNT); while (shape == old);       /* so that something always changes */
        theme_number = any_of(THEMES);
        do level_back = any_of(BACK_COUNT); while (!FITS);
    } else if (direction < 2) {
        menu_row = next_of(menu_row, ROWS, forward);
    } else if (menu_row == ROW_LEVEL) {
        level = next_of(level, LEVELS, forward);
    } else if (menu_row == ROW_MINES) {
        debug_mines = next_of(debug_mines, MINES_WAYS, forward);
    } else {
        level = FREE;
        if (menu_row == ROW_SHAPE) {
            shape = next_of(shape, SHAPE_COUNT, forward);
            if (!FITS) level_back = shapes[shape].back;
        } else if (menu_row == ROW_BACK) {
            do level_back = next_of(level_back, BACK_COUNT, forward); while (!FITS);
        } else {
            theme_number = next_of(theme_number, THEMES, forward);
        }
    }
}

/* Changes the game that deal just made. */
void debug_level(void) {
    uint8_t all = safe_left + mines;
    if (debug_mines) mines = debug_mines == MINES_ALL ? all : 1;
    safe_left = all - mines;
}

void draw_menu(void) {
    static const char *const names[] = { "LEVEL", "SHAPE", "BG", "COLOUR", "MINES" }, *const kinds[] = { "NORMAL", "ALL", "ONE" };
    OAM_item_t *obj = shadow_OAM + MAX_SPRITES - ICONS;
    uint8_t n;
    char number[2];
    bottom_text(2, names[menu_row]);
    if (menu_row == ROW_SHAPE) {
        bottom_name(10, shapes[shape].name);
    } else if (menu_row == ROW_BACK) {
        bottom_name(10, back_names + (uint8_t)(level_back << 3));
    } else if (menu_row == ROW_COLOUR) {
        bottom_name(10, theme_names + (uint8_t)(theme_number << 3));
    } else if (menu_row == ROW_MINES) {
        bottom_text(10, kinds[debug_mines]);
    } else {
        bottom_text(10, level == FREE ? "-" : label);
        if (limit) {
            number[0] = '1' + levels[level].world;
            number[1] = 0;
            bottom_text(15, " ");
            bottom_text(16, number);
        }
    }
    for (n = 0; n < ICONS; n++, obj++) {        /* no level has started, so these are not in use */
        bottom_text(icon_at[n], " ");
        obj->y = (uint8_t)(17 * 8 + 16);
        obj->x = (uint8_t)(icon_at[n] << 3) + 8;
        obj->tile = ICON_TILE + n;
        obj->prop = 0;
    }
}
