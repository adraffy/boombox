/* The burst, when you hit a mine: the shape comes apart into its blocks, and goes back together.
 *
 * Blocks only move by whole blocks, so the edges of all of them are always in the same places in the 8x8 squares. One line cuts
 * each square in two, and each half shows part of one side of one block. So for each picture:
 *   1. stamp_block (burst_asm.s) writes down what is in the halves that each block covers, from the back to the front
 *   2. squares_from_halves looks up the tile for each square, from what is in its two halves
 * What can be in a half is a thing: 0 for nothing, then for each side a covered cell, an open one, and the inside of the shape.
 * drawBurst in model.ts does the same. */
#include "game.h"
#include "sound.h"

#define HALVES     TURN_TILES           /* free, since nothing is turning. See burst_asm.s */
#define HALVES_ROW 64
#define SIDE_ROWS  3                    /* squares past the edges of the screen, so that a block can be partly off it */
#define TOP_ROWS   1                    /* and past the top. There are only rows 2 to 17 of the screen here */
#define ROWS       (TOP_ROWS + 18 + 3)
#define INSIDE     3

uint8_t burst;                          /* which picture is on show, from 1, or 0 */
static uint8_t things[BLOCKS * 3];      /* what is on the top, left and right of each block */
#define MOST_MINES 48                   /* every cell you can see, if the debug menu asked for it */
static uint8_t mine_slot[MOST_MINES], mine_block[MOST_MINES], mine_count;     /* the mines you can see */
static uint8_t from[3];                 /* where the block with the mine you hit is */
static uint8_t hit_slot;
static palette_color_t burst_palettes[32];

void stamp_block(uint8_t *to, const uint8_t *things);
void squares_from_halves(void);

void start_burst(void) {
    const block_t *b = pose->blocks;
    uint8_t i, side, slot, picture, *thing = things;
    mine_count = 0;
    for (i = 0; i < pose->block_count; i++, b++) {
        for (side = 0; side < 3; side++) {
            slot = b->slot[side];
            if (slot == 255) {
                *thing++ = side * 3 + INSIDE;
                continue;
            }
            picture = picture_in(view[slot], 0);
            *thing++ = side * 3 + 1 + open_here;
            if (picture == PIC_MINE && slot < pose->full && mine_count < MOST_MINES) {
                mine_slot[mine_count] = slot;
                mine_block[mine_count++] = i;
            }
        }
    }
    for (hit_slot = 0; view[hit_slot] != blown; ) hit_slot++;
    b = pose->blocks + pose->block_of[hit_slot];
    for (i = 0; i < 3; i++) from[i] = b->at[i];
}

/* In the order that convert.ts has the names of the colours. */
static void make_burst_colours(void) {
    palette_color_t named[9];
    uint8_t i, face;
    named[0] = theme.back;
    named[1] = theme.text;
    named[2] = COLOUR_IN;
    for (i = 0; i < 3; i++) {
        face = facing[i] * 3 + i;
        named[3 + i + i] = theme.covered[face];
        named[4 + i + i] = theme.open[face];
    }
    tint(named, 9, 0);
    for (i = 0; i < 32; i++) burst_palettes[i] = named[burst_colours[i]];
}

/* The squares that a block is in start at column 8 + 2(x - y) and row 8 + x + y - 2z of the screen. */
#define COLUMN(x, y)  (uint8_t)(8 + (((x) - (y)) << 1))
#define ROW(x, y, z)  (uint8_t)(8 + (x) + (y) - ((z) << 1))

void draw_burst(uint8_t n) {
    static uint8_t column[BLOCKS], row[BLOCKS];     /* of the screen, plus SIDE_ROWS and TOP_ROWS */
    uint8_t to[3][4];                               /* where each place on each axis has moved to */
    const uint8_t *spread = burst_spread + (uint8_t)((n - 1) << 2);
    const block_t *b;
    uint8_t i, axis, v, x, y, slot, thing, half, went_off = 0;
    int16_t across, down, times = n;                /* signed, or the sparks could only go one way */
    OAM_item_t *obj = shadow_OAM;
    const OAM_item_t *last = shadow_OAM + MAX_SPRITES;

    DISABLE_OAM_DMA;
    for (axis = 0; axis < 3; axis++) for (v = 0; v < 4; v++) {
        i = from[axis];
        to[axis][v] = v < i ? v - spread[i - v] : v + spread[v - i];
    }
    memset(HALVES, 0, ROWS * HALVES_ROW);
    for (i = 0, b = pose->blocks; i < pose->block_count; i++, b++) {
        x = to[0][b->at[0]];
        y = to[1][b->at[1]];
        column[i] = COLUMN(x, y) + SIDE_ROWS;
        row[i] = ROW(x, y, to[2][b->at[2]]) + TOP_ROWS;
        if (column[i] < SIDE_ROWS + 20 && row[i] < TOP_ROWS + 18)
            stamp_block(HALVES + ((uint16_t)row[i] << 6) + (uint8_t)(column[i] << 1), things + (uint8_t)((i << 1) + i));
    }
    SWITCH_ROM(BACK_BANK);
    squares_from_halves();
    SWITCH_ROM(pose_bank);

    /* The mines go off as the blocks they are on start to move. One that is behind another block does not show. */
    obj = place_blast(obj);
    for (i = 0; i < mine_count && obj != last; i++) {
        static const uint8_t half_column[] = { 1, 0, 3 }, half_row[] = { 0, 2, 2 };      /* one that is next to the mine */
        uint8_t block = mine_block[i], side;
        slot = mine_slot[i];
        side = side_of(slot);
        b = pose->blocks + block;
        thing = things[(uint8_t)((block << 1) + block) + side];
        x = column[block] + half_column[side];
        y = row[block] + half_row[side];
        if (column[block] >= SIDE_ROWS + 20 || row[block] >= TOP_ROWS + 18 || x < SIDE_ROWS || x > SIDE_ROWS + 19 || y < TOP_ROWS + 2 || y > TOP_ROWS + 16) continue;
        half = HALVES[((uint16_t)y << 6) + (uint8_t)(x << 1) + (side != 1)];
        if (half != (side == 1 ? thing << 4 : thing)) continue;
        x = column[block] - SIDE_ROWS - COLUMN(b->at[0], b->at[1]);
        y = row[block] - TOP_ROWS - ROW(b->at[0], b->at[1], b->at[2]);
        obj->x = pose->x[slot] + (uint8_t)(x << 3);
        obj->y = pose->y[slot] + (uint8_t)(y << 3);
        for (thing = PIC_MINE, axis = 0; axis < 3 && n <= BURST_OUT; axis++) {
            v = b->at[axis] > from[axis] ? b->at[axis] - from[axis] : from[axis] - b->at[axis];
            if (v > n) break;
            if (v == n) thing = PIC_BOOM;
        }
        if (axis != 3) thing = PIC_MINE;
        if (thing == PIC_BOOM) went_off = 1;
        obj->tile = thing - 1;
        obj->prop = theme.sprite_palette[thing - 1];
        obj++;
    }
    for (i = 0; i < SPARKS && obj != last; i++) {
        across = ((int16_t)COLUMN(from[0], from[1]) << 3) + 13 + (int16_t)spark_x[i] * times;
        down = ((int16_t)ROW(from[0], from[1], from[2]) << 3) + 12 + (int16_t)spark_y[i] * times;
        if (across < 0 || across > 152 || down < 16 || down > 128) continue;
        obj->x = across + 8;
        obj->y = down + 16;
        obj->tile = PIC_DOT - 1;
        obj->prop = i & 1 ? WHITE_SPRITE : 4;       /* or orange */
        obj++;
    }
    for (; obj != last; obj++) obj->y = 0;

    heat = n < HEATS ? n : HEATS;
    make_burst_colours();
    make_sprite_colours();
    screen = hidden_screen();
    draw_top();
    draw_bottom();
    release_sprites();
    send(VBK_TILES, screen + 64, MAP_TILES, MAP_SIZE / 16);
    send(VBK_ATTRIBUTES, screen + 64, MAP_ATTRS, MAP_SIZE / 16);
    LCDC_REG ^= LCDCF_BG9C00;
    send_palettes(BACKGROUND_COLOURS, burst_palettes);
    send_palettes(SPRITE_COLOURS, sprite_now);
    burst = n;
    read_keys();
    if (n == 1 || went_off) play(SOUND_BOOM);
}
