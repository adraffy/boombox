/* The rules: dealing a game, opening cells, flags, and which level comes next.
 *
 * This file is in CODE_BANK, so nothing here can use a pose, or anything else in another bank. The functions marked BANKED can be
 * called from anywhere: the compiler swaps this bank in, and the old one back. */
#pragma bank 1
#include <rand.h>
#include "game.h"
#include "sound.h"

/* The playtest reads these. */
uint8_t level;                    /* its place in levels, or FREE for a shape picked in the debug menu */
uint8_t limit;                    /* how many seconds a bonus level has, or 0 */
uint16_t best[LEVELS];            /* the best time of each level, or the most seconds left. NOT_SOLVED if there is none */
uint8_t new_best;                 /* after a win, whether it was the best */
char label[6];                    /* the level's name, such as 1-1 */
uint8_t safe_total;               /* how many cells there are to open */
uint8_t first_time;

static uint8_t waiting[CELLS], waiting_count;         /* open cells with no mines round them, still to spread from */

static void uncover(uint8_t id) {
    if (mark[id] != COVERED) return;
    mark[id] = OPENED;
    if (mine[id]) {
        if (state != STATE_LOST) blown = id;
        state = STATE_LOST;
        return;
    }
    safe_left--;
    if (!count[id]) waiting[waiting_count++] = id;
}

static void uncover_round(uint8_t id) {
    const uint8_t *n = near_of(id);
    uint8_t i;
    for (i = NEAR; i && *n != NONE; i--, n++) uncover(*n);
}

static uint8_t is_near(uint8_t a, uint8_t b) {
    const uint8_t *n = near_of(a);
    uint8_t i;
    for (i = NEAR; i; i--) if (*n++ == b) return 1;
    return 0;
}

static uint8_t any_cell(void) {
    uint8_t id;
    do id = (uint8_t)rand() & 127; while (id >= cells);
    return id;
}

/* Mines go down after the first cell is chosen, so it and the cells round it are always safe. */
static void lay_mines(uint8_t first) {
    uint8_t left = mines, id, i;
    const uint8_t *n;
    if (!safe_total) {                      /* the debug menu can ask for nothing but mines */
        for (id = 0; id < cells; id++) mine[id] = mark[id] != HOLE;
        return;
    }
    initrand(((uint16_t)DIV_REG << 8) ^ sys_time);
    while (left) {
        id = any_cell();
        if (mark[id] == HOLE || mine[id] || id == first || is_near(first, id)) continue;
        n = near_of(id);
        for (i = NEAR; i && *n != NONE; i--, n++) if (count[*n] == 9) break;
        if (i && *n != NONE) continue;      /* there is no picture of a 10 */
        mine[id] = 1;
        left--;
        n = near_of(id);
        for (i = NEAR; i && *n != NONE; i--, n++) count[*n]++;
    }
}

static uint8_t touching[CELLS];   /* how many cells that are not missing touch each one */

static void take_away(uint8_t id) {
    const uint8_t *n = near_of(id);
    uint8_t i;
    for (i = NEAR; i && *n != NONE; i--, n++) touching[*n]--;
    mark[id] = HOLE;
    safe_left--;
}

/* Missing cells: the ones the shape always has, and some at random. Every cell that is left keeps at least
 * NEAR_LEFT neighbours, so none is a pure guess and none is cut off. */
static void make_holes(const uint8_t *always, uint8_t left) {
    uint8_t id, i;
    const uint8_t *n;
    for (id = 0; id < cells; id++) {
        n = near_of(id);
        for (i = 0; i < NEAR && *n != NONE; n++) i++;
        touching[id] = i;
    }
    while (*always != NONE) take_away(*always++);
    initrand(((uint16_t)DIV_REG << 8) ^ sys_time);
    while (left) {
        id = any_cell();
        if (mark[id] == HOLE) continue;
        n = near_of(id);
        for (i = NEAR; i && *n != NONE; i--, n++) if (mark[*n] != HOLE && touching[*n] <= NEAR_LEFT) break;
        if (i && *n != NONE) continue;
        take_away(id);
        left--;
    }
}

/* Sets shape, level_back and theme_number, unless the debug menu did. */
void choose_level(void) BANKED {
    const level_t *it = levels + level;
    label[0] = label[4] = limit = 0;
    if (level == FREE) {
        play_music(WORLD_TUNE + (theme_number < WORLDS ? theme_number : 0));       /* the first colours are those of the worlds */
        return;
    }
    play_music(WORLD_TUNE + it->world);
    shape = it->shape;
    theme_number = it->theme;
    level_back = it->back;
    limit = it->time;
    if (limit) {
        memcpy(label, "BONUS", 6);
    } else {
        label[0] = '1' + it->world;
        label[1] = '-';
        label[2] = '0' + it->number;
        label[3] = 0;
    }
}

/* A new game of the shape. cells, mines and near are ready. */
void deal(void) BANKED {
    const shape_t *it = shapes + shape;
    uint8_t i;
    memset(mark, COVERED, CELLS);
    memset(mine, 0, CELLS);
    memset(count, 0, CELLS);
    state = STATE_READY;
    flags = near_only = new_best = 0;
    blown = NONE;
    seconds = limit;
    safe_left = cells - mines;
    for (i = 0; i < CELLS; i++) view[i] = i;
    for (i = 0; i < 6; i++) facing[i] = i;
    make_holes(it->gone, it->holes);
    if (debug) debug_level();
    safe_total = safe_left;
}

static void win(void) {
    uint8_t i;
    state = STATE_WON;
    flags = mines;
    for (i = 0; i < cells; i++) if (mine[i]) mark[i] = FLAGGED;
    play_music(0);
    play(SOUND_SOLVED);
    if (level == FREE) return;
    first_time = best[level] == NOT_SOLVED;
    new_best = first_time || (limit ? seconds > best[level] : seconds < best[level]);
    if (new_best) {
        best[level] = seconds;
        play(SOUND_BEST);
    }
}

static void lose(void) {
    play_music(0);
    play(SOUND_HIT);
}

void open_cell(void) BANKED {
    uint8_t id = view[cursor], i, found = 0, before = safe_left;
    const uint8_t *n;
    if (mark[id] == FLAGGED) play(SOUND_NO);
    if (mark[id] == FLAGGED || mark[id] == HOLE) return;
    if (mark[id] == COVERED) {
        if (state == STATE_READY) {
            lay_mines(id);
            state = STATE_PLAY;
            second_started = sys_time;
        }
        uncover(id);
    } else {
        n = near_of(id);
        for (i = NEAR; i && *n != NONE; i--, n++) if (mark[*n] == FLAGGED) found++;
        if (!count[id]) return;
        if (found != count[id]) {
            play(SOUND_NO);
            return;
        }
        uncover_round(id);
    }
    while (waiting_count) uncover_round(waiting[--waiting_count]);

    if (state == STATE_LOST) lose();
    else if (!safe_left) win();
    else if (safe_left != before) play(before - safe_left > 4 ? SOUND_OPEN_MANY : SOUND_OPEN);
}

/* When a bonus level runs out of time, a mine goes off by itself: one without a flag if there is one, and one you can see if there
 * is one of those. */
void time_up(void) BANKED {
    uint8_t s, it, id = NONE;
    for (s = 0; s < cells; s++) {           /* the slots in view come first */
        it = view[s];
        if (!mine[it]) continue;
        if (id == NONE || mark[it] == COVERED) id = it;
        if (mark[it] == COVERED) break;
    }
    if (mark[id] == FLAGGED) flags--;
    mark[id] = OPENED;
    blown = id;
    state = STATE_LOST;
    lose();
}

void toggle_flag(void) BANKED {
    uint8_t id = view[cursor];
    if (mark[id] == FLAGGED) {
        mark[id] = COVERED;
        flags--;
        play(SOUND_UNFLAG);
    } else if (mark[id] == COVERED) {
        if (flags == mines) {
            play(SOUND_NO);
            return;
        }
        mark[id] = FLAGGED;
        flags++;
        play(SOUND_FLAG);
    }
}

/* ---- Levels ---- */

void forget_times(void) BANKED {
    uint8_t i;
    for (i = 0; i < LEVELS; i++) best[i] = NOT_SOLVED;
}

/* Goes to the next level. Returns the number of the world, from 1, if this was the last level of it to solve, or the last one and
 * the others are solved too. If not, it returns NONE if the next level is in another world, or 0. */
uint8_t next_level(void) BANKED {
    uint8_t i, old = levels[level].world, world = old, end = 0;
    if (level == FREE) return 0;
    if (state == STATE_WON && !limit) {
        for (i = 0; i < LEVELS; i++) {
            if (levels[i].world != world || !levels[i].number) continue;
            end = i;
            if (best[i] == NOT_SOLVED) break;
        }
        if (i != LEVELS || (!first_time && end != level)) world = NONE;
        else level = end;
    } else {
        world = NONE;
    }
    if (++level == LEVELS) level = 0;
    if (world != NONE) return world + 1;
    return levels[level].world == old ? 0 : NONE;
}
