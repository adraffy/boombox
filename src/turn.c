/* The turn animation: three pictures of the shape part way round.
 *
 * Each picture is up to 186 squares of 8x8 pixels. How a square looks depends on which of the one to
 * three cells in it are open, so there is a ready-made tile for every combination. For each picture:
 *   1. build_squares (turn_asm.s) copies the right tiles to TURN_TILES, in two parts, and fills in the map
 *   2. each part is sent to video memory while the screen is between frames
 *   3. the picture appears all at once: map, tiles, sprites and colours together
 * The tiles for the picture on show are never touched: the first and third pictures use
 * one part of video memory, and the second uses another.
 *
 * Each picture is in some bank of the cartridge, so this file has to be in the first 16 KB. addbanks.ts checks that. */
#include "game.h"
#include "sound.h"

const turn_square_t *next_square;       /* where build_squares has got to */
uint8_t *next_attr;
uint8_t next_tile;                      /* the number of the next square's tile in video memory */
void build_squares(uint8_t n);

static uint8_t shown[CELLS], shown_slot[CELLS], shown_count;   /* the pictures on the cells, and where */
static palette_color_t turn_colours[TURN_COLOURS];

static void look_at_cells(void) {
    uint8_t s, picture;
    shown_count = 0;
    for (s = 0; s < cells; s++) {
        picture = picture_in(view[s], 0);
        CELL_OPEN[s] = open_here;
        if (picture) {
            shown[shown_count] = picture - 1;
            shown_slot[shown_count++] = s;
        }
    }
    CELL_OPEN[CELLS] = 0;
}

static void place_sprites(const turn_picture_t *p) {
    OAM_item_t *obj = shadow_OAM, *last = shadow_OAM + MAX_SPRITES;
    uint8_t i, s, y;
    if (arrow_side != NONE) last -= ARROWS;         /* they stay the same until it stops */
    for (i = 0; i < shown_count && obj != last; i++) {
        s = shown_slot[i];
        y = p->y[s];
        if (!y) continue;               /* facing away, or too thin */
        obj->y = y;
        obj->x = p->x[s];
        s = shown[i];
        obj->tile = s;
        obj->prop = theme.sprite_palette[s];
        if (state == STATE_WON) {       /* a star, which is wider */
            obj->x--;
            obj->prop = 0;
        }
        obj++;
    }
    if (arrow_side != NONE) obj = place_arrows(obj);
    for (last = shadow_OAM + MAX_SPRITES; obj != last; obj++) obj->y = 0;
}

/* plan is which of the nine kinds of picture this is. The colours only depend on that. */
static void make_turn_colours(uint8_t plan) {
    palette_color_t named[8];
    uint8_t i;
    const uint16_t *from = turn_shades + theme_number * THEME_TURNS + plan * 36;
    SWITCH_ROM(THEME_BANK);
    const uint8_t *side = turn_side + plan * 3;
    for (i = 0; i < 3; i++, from += 12) {
        uint8_t face = facing[side[i]] << 1;
        named[2 + i + i] = from[face];
        named[3 + i + i] = from[face + 1];
    }
    if (state == STATE_WON) named[3] = theme.ray;
    named[0] = theme.back;
    named[1] = theme.text;
    tint(named, 8, glow);
    for (i = 0; i < TURN_COLOURS; i++) turn_colours[i] = named[turn_palettes[i]];
}

void play_turn(uint8_t which) {
    static turn_picture_t p;
    uint8_t step, middle, plan, n;

    look_at_cells();
    for (step = 0; step < TURN_STEPS; step++) {
        middle = step == 1;
        plan = (which >> 1) * TURN_STEPS + ((which & 1) ? TURN_STEPS - 1 - step : step);
        SWITCH_ROM(pose_bank);
        memcpy(&p, &pose->pictures[plan], sizeof(p));
        fill_back(TURN_ATTRS);
        SWITCH_ROM(p.bank);
        next_square = p.squares;
        next_attr = TURN_ATTRS;
        next_tile = middle ? 0 : 128;
        n = p.count < FIRST_PART ? p.count : FIRST_PART;
        build_squares(n);
        next_frame();
        send(1, middle ? (uint8_t *)0x8000 : (uint8_t *)0x8800, TURN_TILES, n);
        read_keys();

        if (middle) next_tile = SECOND_TILE;
        n = p.count - n;
        if (n) build_squares(n);        /* a small shape has none left */
        next_frame();                   /* but it should not turn any faster */
        if (n) send(!middle, middle ? (uint8_t *)(0x8000 + SECOND_TILE * 16) : (uint8_t *)(0x8800 + FIRST_PART * 16), TURN_TILES, n);
        read_keys();

        if (state == STATE_WON) keep_bottom();
        screen = hidden_screen();
        DISABLE_OAM_DMA;                /* keep the old sprites until the new ones are all there */
        place_sprites(&p);
        make_turn_colours(plan);
        draw_top();
        release_sprites();
        send(VBK_TILES, screen + 64, MAP_TILES, MAP_SIZE / 16);
        send(VBK_ATTRIBUTES, screen + 64, TURN_ATTRS, MAP_SIZE / 16);
        LCDC_REG = ((LCDC_REG ^ LCDCF_BG9C00) & ~LCDCF_BG8000) | (middle ? LCDCF_BG8000 : 0);
        set_bkg_palette(0, TURN_COLOURS / 4, turn_colours);
        read_keys();
    }
    SWITCH_ROM(pose_bank);
}
