/* The debug menu, for looking at any shape, background and colours, and for quick losses and wins. Hold SELECT and press START on
 * the title to open it. It is one line at the bottom, and the level above it shows what you have picked: up and down pick a
 * setting, left and right change it, and A or START plays. SELECT picks everything but the mines at random, and B goes back to the
 * title. What you picked stays, and SELECT and START together come back here.
 *
 * This file is in CODE_BANK, so it cannot use anything in another bank. */
#pragma bank 1
#include <rand.h>
#include "game.h"

enum { ROW_SHAPE, ROW_BACK, ROW_COLOUR, ROW_MINES, ROWS };
enum { MINES_NORMAL, MINES_ALL, MINES_ONE, MINES_WAYS };

/* The playtest reads these. */
uint8_t menu_row, debug_back, debug_way, debug_mines;

void start_debug(void) {
    menu_row = debug_way = debug_mines = 0;
    debug_back = NONE;
    set_sprite_data(ICON_TILE, ICONS, icon_tiles);
}

static uint8_t next_of(uint8_t n, uint8_t count, uint8_t forward) {
    if (forward) return ++n == count ? 0 : n;
    return (n ? n : count) - 1;
}

static uint8_t any_of(uint8_t count) {      /* up to 32 */
    uint8_t n;
    do n = (uint8_t)rand() & 31; while (n >= count);
    return n;
}

/* direction is up 0, down 1, left 2, right 3, or RANDOM */
void change_debug(uint8_t direction) {
    uint8_t forward = direction & 1;
    if (direction == RANDOM) {
        initrand(((uint16_t)DIV_REG << 8) ^ sys_time);
        shape = any_of(SHAPE_COUNT);
        debug_way = any_of(WAYS);
        do debug_back = any_of(BACK_COUNT); while (!(shapes[shape].backs & (1 << debug_back)));
    } else if (direction < 2) {
        menu_row = next_of(menu_row, ROWS, forward);
    } else if (menu_row == ROW_SHAPE) {
        shape = next_of(shape, SHAPE_COUNT, forward);
    } else if (menu_row == ROW_BACK) {
        debug_back = level_back;
        do debug_back = next_of(debug_back, BACK_COUNT, forward); while (!(shapes[shape].backs & (1 << debug_back)));
    } else if (menu_row == ROW_COLOUR) {
        debug_way = next_of(debug_way, WAYS, forward);
    } else {
        debug_mines = next_of(debug_mines, MINES_WAYS, forward);
    }
}

/* Changes the level that new_game just made. */
void debug_level(void) {
    uint8_t all = safe_left + mines;
    if (debug_mines) mines = debug_mines == MINES_ALL ? all : 1;
    safe_left = all - mines;
    if (debug_back != NONE && (shapes[shape].backs & (1 << debug_back))) level_back = debug_back;
    memcpy(facing, ways + debug_way * 6, 6);
}

void draw_menu(void) {
    static const char *const labels[] = { "SHAPE", "BG", "COLOUR", "MINES" }, *const kinds[] = { "NORMAL", "ALL", "ONE" };
    char number[3];
    const char *value = number;
    OAM_item_t *obj = shadow_OAM + MAX_SPRITES - ICONS;
    uint8_t n = debug_way + 1;
    if (menu_row == ROW_SHAPE) value = shapes[shape].name;
    else if (menu_row == ROW_BACK) value = back_names + (uint8_t)(level_back << 3);
    else if (menu_row == ROW_MINES) value = kinds[debug_mines];
    number[0] = '0' + n / 10;
    number[1] = '0' + n % 10;
    number[2] = 0;
    bottom_text(2, labels[menu_row]);
    bottom_text(10, value);
    for (n = 0; n < ICONS; n++, obj++) {        /* no level has started, so these are not in use */
        bottom_text(icon_at[n], "*");           /* not a letter we have, so this is an empty square */
        obj->y = (uint8_t)(17 * 8 + 16);
        obj->x = (uint8_t)(icon_at[n] << 3) + 8;
        obj->tile = ICON_TILE + n;
        obj->prop = 0;
    }
}
