/* The line of text at the bottom of the screen. It is sent along with the shape, and goes over what is there.
 *
 * This file is in CODE_BANK, so it cannot use anything in another bank. */
#pragma bank 1
#include "game.h"

static uint8_t *put(uint8_t *to, uint8_t tile) {
    to[TO_ATTRS] = 0;
    *to++ = tile;
    return to;
}

static uint8_t *put_tiles(uint8_t *to, const uint8_t *tiles, uint8_t n) {
    while (n--) to = put(to, *tiles++);
    return to;
}

uint8_t *put_text(uint8_t *to, const char *s) {
    for (; *s; s++) to = put(to, font_index[(uint8_t)(*s - ' ')]);
    return to;
}

uint8_t *put_name(uint8_t *to, const char *s) {
    for (; *s && *s != ' '; s++) to = put(to, font_index[(uint8_t)(*s - ' ')]);
    return to;
}

uint8_t *put_number(uint8_t *to, uint16_t n, uint8_t digits) {
    char s[6];
    uint8_t i = 5;
    s[5] = 0;
    do {
        s[--i] = '0' + (uint8_t)(n % 10);
        n /= 10;
        if (digits) digits--;
    } while (n || digits);
    return put_text(to, s + i);
}

/* The time of a game that you won, and BEST! */
uint8_t *put_time(uint8_t *to) {
    if (limit) return put_text(put_number(to, seconds, 1), " LEFT");
    return put_number(put_text(to, "TIME "), seconds, 3);
}

uint8_t *put_best(uint8_t *to) {
    return put(put_text(to, "BEST"), WIN_MARK);
}

void bottom_text(uint8_t x, const char *s) {
    put_text(BOTTOM_LINE + x, s);
}

void bottom_name(uint8_t x, const char *s) {
    put_name(BOTTOM_LINE + x, s);
}

/* The same while a solved shape turns. Its colours are somewhere else then, and a turn only changes the text's, not those of BEST!. */
#define TURN_LINE (BOTTOM_LINE + TO_TURN_ATTRS)
void keep_bottom(void) BANKED {
    draw_bottom();
    memset(TURN_LINE + 1, 0, 8);
    memset(TURN_LINE + 14, 0, 5);
    if (new_best) memset(TURN_LINE - 32 + 1, RED_PLACE, 5);
}

void draw_bottom(void) BANKED {
    uint8_t *to = BOTTOM_LINE + 1, percent = 0;
    if (menu) {
        draw_menu();
        return;
    }
    if (state == STATE_READY) {
        bottom_name(1, shapes[shape].name);
        if (level == FREE) bottom_text(12, "START");         /* left of the arrows */
        else bottom_text(13, "MAP>");
        return;
    }
    if (state == STATE_PLAY) {
        if (!behind) return;
        to = put(to, font_index['+' - ' ']);
        put(to, font_index['0' - ' ' + behind]);
        put_tiles(BOTTOM_LINE + HIDDEN_COL, hidden_tiles, HIDDEN_WIDTH);
        return;
    }
    if (state == STATE_WON) {
        if (banner) return;
        put_time(to);
        if (new_best) {
            put_best(to - 32);              /* a line higher, in the colours of SOLVED! */
            memset(to - 32 + TO_ATTRS, RED_PLACE, 5);
        }
    } else {
        if (exploding && !heat) return;             /* the tiles for this come later */
        if (limit && !seconds) {
            put_text(to, "TIME UP");
        } else {
            if (safe_total) percent = (uint16_t)(uint8_t)(safe_total - safe_left) * 100 / safe_total;
            if (percent > 99) percent = 99;
            to = put(put_number(to, percent, 1), font_index['%' - ' ']);
            put_tiles(to, clear_tiles, CLEAR_WIDTH);
        }
    }
    bottom_text(14, level == FREE || (state == STATE_LOST && !limit) ? "START" : "NEXT>");
}
