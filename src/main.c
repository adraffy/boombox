/* Boombox: minesweeper on the outside of a cube, or another shape made of blocks.
 *
 * D-pad moves, and walking off the edge turns the shape to follow.
 * A opens a cell. On an open number with enough flags, it opens the rest round it.
 * B, tapped, puts up or takes down a flag. B, held, with the D-pad turns the shape.
 * SELECT hides the numbers that are not next to the cursor.
 * Once a game is over there is no cursor, and the D-pad turns the shape without B.
 * START deals again when a game is over, and goes to the next level before one begins. With B held, to the last one.
 *
 * Every shape but the plain cube can stand in several ways, or poses. A slot is a place in a pose, and
 * view[slot] is the cell there. Turning changes the pose and the view. The tables come from scripts/model.ts.
 */
#include <rand.h>
#include "game.h"
#include "sound.h"

/* ---- Tuning ---- */
#define REPEAT_FIRST 14   /* frames before a held direction repeats */
#define REPEAT_NEXT  6    /* and between repeats */
#define BLAST_FIRST  14   /* frames to look at the mine you hit before the others go off */
#define BLAST_NEXT   7    /* and between those */
#define BLAST_MOST   6    /* how many others go off */
#define FADE_FRAMES  4    /* for each of the four steps to grey */

#define NONE 255
#define BLAST_TILE FIRST_PART     /* in bank 1, just past the turning shape's tiles */
enum { LOOK_COVERED, LOOK_LIT, LOOK_OPEN, LOOK_HOLE };   /* a picture's look is LOOK_PICTURE plus its number */

/* These are not static so the automated playtest can find them by name. */
enum { STATE_READY, STATE_PLAY, STATE_WON, STATE_LOST };
enum { COVERED, FLAGGED, OPENED, HOLE };
uint8_t state, cursor, flags, safe_left, near_only;
uint8_t blown;                    /* the mine you hit */
uint16_t seconds;
uint8_t view[CELLS], facing[6];
uint8_t mark[CELLS], mine[CELLS], count[CELLS];   /* by cell, not by slot */
uint8_t frames_to_draw, busy;
uint8_t shape, cells, mines;
uint8_t exploding;                /* while the mines go off, after you hit one */
uint8_t near[CELLS * NEAR];       /* the cells that touch each cell, then NONE */
uint8_t pose_number, pose_bank;
const pose_t *pose;

static uint8_t keys, pressed, released, held_for;
static uint8_t pressed_with_b;    /* whether B was down when a direction was pressed */
static uint8_t turned;            /* whether the shape turned since B went down */
static uint16_t second_started;
static uint8_t safe_total;        /* how many cells there are to open */
uint8_t *screen;                  /* the tile map on show: there are two, and changes are drawn on the other */

#define DIRECTIONS (J_UP | J_DOWN | J_LEFT | J_RIGHT)

/* Drawing can take a few frames, so this is called on every one of them and nothing is missed. */
void read_keys(void) {
    uint8_t now = joypad(), fresh = now & ~keys;
    if (fresh & DIRECTIONS) pressed_with_b = now & J_B;
    pressed |= fresh;
    released |= keys & ~now;
    keys = now;
}

uint8_t *hidden_screen(void) {
    return (LCDC_REG & LCDCF_BG9C00) ? (uint8_t *)0x9800 : (uint8_t *)0x9C00;
}

static const uint8_t *near_of(uint8_t id) {
    return near + (((uint16_t)id << 3) + (id << 1));      /* times NEAR */
}

static void set_pose(uint8_t number) {
    const pose_at_t *at = poses + shapes[shape].first_pose + number;
    pose_number = number;
    pose_bank = at->bank;
    pose = at->pose;
    SWITCH_ROM(pose_bank);
}

/* ---- Text ---- */

static void put_tile(uint8_t x, uint8_t y, uint8_t tile) {
    set_tiles(x, y, 1, 1, screen, &tile);
}

/* The bottom line of the screen is sent along with the shape. Text goes over what is there, so it is kept, and put back first. */
#define BOTTOM_LINE (MAP_TILES + 15 * 32)
#define TO_ATTRS 0x200                    /* from a place in MAP_TILES to the one in MAP_ATTRS */
static uint8_t bottom_tiles[20], bottom_attrs[20];

static uint8_t *bottom_tile(uint8_t *to, uint8_t tile) {
    to[TO_ATTRS] = 0;
    *to++ = tile;
    return to;
}

static uint8_t *bottom_tiles_of(uint8_t *to, const uint8_t *tiles, uint8_t n) {
    while (n--) to = bottom_tile(to, *tiles++);
    return to;
}

static void bottom_text(uint8_t x, const char *s) {
    uint8_t *to = BOTTOM_LINE + x;
    for (; *s && *s != ' '; s++) to = bottom_tile(to, font_index[(uint8_t)(*s - ' ')]);
}

/* ---- The background ----
 * Each level has one: a few tiles, and a map that says where they go. The shape's squares are put over it. */
static const backdrop_t *back;
static const backdrop_t *back_shown;      /* the one whose tiles are in video memory */
static const backdrop_t *back_on[2];      /* the one that rows 0 and 1 of each screen have */
static uint8_t back_gap;                  /* its tile where the second digit of the mines left goes */

void fill_back(void) {
    SWITCH_ROM(TILE_BANK);
    memcpy(MAP_TILES, back->map, MAP_SIZE);
}

static void fill_top(void) {
    uint8_t old = CURRENT_BANK;
    SWITCH_ROM(TILE_BANK);
    back_gap = back->top[32 + 3];
    set_tiles(0, 0, 20, 1, screen, back->top);
    set_tiles(0, 1, 1, 1, screen, back->top + 32);
    set_tiles(2, 1, 18, 1, screen, back->top + 34);
    SWITCH_ROM(old);
}

static void draw_seconds(void) {
    uint16_t n = seconds;
    put_tile(18, 1, font_index['0' - ' ' + (uint8_t)(n % 10)]);
    n /= 10;
    put_tile(17, 1, font_index['0' - ' ' + (uint8_t)(n % 10)]);
    put_tile(16, 1, font_index['0' - ' ' + (uint8_t)(n / 10)]);
}

/* The mines left and the clock. */
void draw_top(void) {
    uint8_t left = mines - flags, which = screen == (uint8_t *)0x9C00;
    if (back_on[which] != back) {
        fill_top();
        back_on[which] = back;
    }
    put_tile(2, 1, font_index['0' - ' ' + (left > 9 ? 1 : left)]);
    put_tile(3, 1, left > 9 ? font_index['0' - ' ' + left - 10] : back_gap);
    draw_seconds();
}

static uint8_t behind;            /* how many cells next to the cursor's are out of view */

static void draw_bottom(void) {
    uint8_t *to = BOTTOM_LINE + 1, percent;
    if (state >= STATE_WON) {
        bottom_text(14, "START");
        if (state == STATE_WON) {
            bottom_text(1, "SOLVED");
            return;
        }
        percent = (uint16_t)(uint8_t)(safe_total - safe_left) * 100 / safe_total;
        if (percent > 99) percent = 99;
        if (percent > 9) to = bottom_tile(to, font_index['0' - ' ' + percent / 10]);
        to = bottom_tile(to, font_index['0' - ' ' + percent % 10]);
        to = bottom_tile(to, font_index['%' - ' ']);
        bottom_tiles_of(to, clear_tiles, CLEAR_WIDTH);
        return;
    }
    if (state == STATE_READY) {
        bottom_text(1, shapes[shape].name);
        bottom_text(14, "START");
        return;
    }
    if (behind) {
        to = bottom_tile(to, font_index['+' - ' ']);
        bottom_tile(to, font_index['0' - ' ' + behind]);
        bottom_tiles_of(BOTTOM_LINE + HIDDEN_COL, hidden_tiles, HIDDEN_WIDTH);
    }
}

/* ---- Drawing the shape ---- */

/* How each slot looks, times 8 or 2 to step through a table. The base looks leave out the picture.
 * convert.ts puts these offsets in every square. */
#define LOOK8 LOOKS
#define BASE2 (LOOKS + 64)
#define BASE8 (LOOKS + 128)
static uint8_t close[CELLS];                          /* the cursor's cell and the ones next to it */
static palette_color_t colours[32];

/* How the colours change when a game is over. The same sums are in tinted, in model.ts. */
enum { TINT_NONE, TINT_RED, TINT_GREY, TINT_WON };
static uint8_t tint_now, tint_shown;
static uint8_t to_grey = 4;       /* how far the fade to grey has got, in quarters */
static palette_color_t sprite_now[32];

static uint8_t part_way(uint8_t from, uint8_t to) {
    return (uint8_t)(from * (4 - to_grey) + to * to_grey) >> 2;
}

void tint(palette_color_t *c, uint8_t n) {
    static const uint16_t backs[] = { COLOUR_BACK, BACK_RED, BACK_GREY, BACK_WON };
    uint8_t r, g, b, light;
    uint16_t from;
    if (tint_now == TINT_NONE) return;
    for (; n; n--, c++) {
        from = *c;
        if (from == COLOUR_BACK) {
            from = backs[tint_now];
            if (tint_now != TINT_GREY || to_grey == 4) { *c = from; continue; }
            *c = RGB(part_way(BACK_RED & 31, BACK_GREY & 31), part_way((BACK_RED >> 5) & 31, (BACK_GREY >> 5) & 31), part_way(BACK_RED >> 10, BACK_GREY >> 10));
            continue;
        }
        if (tint_now != TINT_GREY || from == COLOUR_RED || from == COLOUR_WHITE) continue;
        r = (uint8_t)from & 31;
        b = (uint8_t)(from >> 8);
        g = ((b & 3) << 3) | ((uint8_t)from >> 5);
        b >>= 2;
        light = (uint16_t)(r * 5 + g * 9 + b * 2) >> 4;
        if (to_grey != 4) *c = RGB(part_way(r, light), part_way(g, light), part_way(b, light + 1));
        else *c = greys[light];
    }
}

/* The colours are changed before they are shared out, since there are far fewer of them then. */
static void make_colours(void) {
    uint8_t side, face;
    palette_color_t named[8], *covered = named, *open = named + 3, back, one;
    palette_color_t *c = colours;
    for (side = 0; side < 3; side++) {
        face = facing[side];
        covered[side] = covered_colour[face * 3 + side];
        open[side] = open_colour[face * 3 + side];
    }
    named[6] = COLOUR_BACK;
    named[7] = COLOUR_ONE;
    tint(named, 8);
    back = named[6];
    one = named[7];
    for (side = 0; side < 3; side++) {
        *c++ = back; *c++ = covered[side]; *c++ = open[side]; *c++ = one;
    }
    for (side = 1; side < 3; side++) {
        *c++ = back; *c++ = covered[0]; *c++ = covered[side]; *c++ = open[side];
        *c++ = back; *c++ = open[0];    *c++ = covered[side]; *c++ = open[side];
    }
    *c++ = back; *c++ = covered[1]; *c++ = open[1]; *c++ = COLOUR_RED;
}

static void make_sprite_colours(void) {
    memcpy(sprite_now, sprite_colours, sizeof(sprite_now));
    tint(sprite_now, 32);
}

uint8_t open_here;

uint8_t picture_in(uint8_t id, uint8_t is_close) {
    uint8_t m = mark[id], n;
    open_here = 0;
    if (m == OPENED) {
        open_here = 1;
        if (mine[id]) return id == blown ? PIC_BLAST : PIC_BOOM;
        n = count[id];
        return (n && near_only && !is_close && state <= STATE_PLAY) ? PIC_DOT : n;
    }
    if (m == HOLE) {            /* part way through a turn there are only two looks, so a hole looks open */
        open_here = 1;
        return 0;
    }
    if (m == FLAGGED) return (state == STATE_LOST && !mine[id]) ? PIC_CROSS : PIC_FLAG;
    if (state == STATE_LOST && mine[id]) {
        open_here = 1;
        return PIC_MINE;
    }
    return 0;
}

/* 0 top, 1 left, 2 right */
static uint8_t side_of(uint8_t slot) {
    uint8_t kind = pose->kind[slot];
    return kind ? kind - 1 : 0;
}

static OAM_item_t *place_cursor(OAM_item_t *obj) {
    uint8_t i, piece = side_of(cursor) << 2, x = pose->x[cursor], y = pose->y[cursor];
    for (i = 0; i < 4; i++, piece++, obj++) {
        obj->y = y + cursor_y[piece];
        obj->x = x + cursor_x[piece];
        obj->tile = SPRITE_CURSOR + piece;
        obj->prop = 0;
    }
    return obj;
}

/* The mine you hit: a red cell with a white explosion, if it is in view. */
static OAM_item_t *place_blast(OAM_item_t *obj) {
    uint8_t s, i, side;
    for (s = 0; s < pose->full; s++) {
        if (view[s] != blown) continue;
        side = side_of(s);
        for (i = blast_first[side]; i < blast_first[side + 1]; i++, obj++) {
            obj->y = pose->y[s] + blast_y[i];
            obj->x = pose->x[s] + blast_x[i];
            obj->tile = BLAST_TILE + i;
            obj->prop = S_BANK | 2;
        }
    }
    return obj;
}

/* Works out how every slot looks. Pictures that cannot go in the background become sprites. */
static void look_at_slots(void) {
    uint8_t s, id, look, picture, under, kind, here = view[cursor], full = pose->full, seen = pose->seen;
    const uint8_t *n = near_of(here), *kinds = pose->kind, *xs = pose->x, *ys = pose->y, *views = view;
    OAM_item_t *obj = shadow_OAM;
    const OAM_item_t *last = shadow_OAM + MAX_SPRITES;

    memset(close, 0, sizeof(close));
    behind = 0;
    for (s = NEAR; s && *n != NONE; s--, n++) {
        close[*n] = 1;
        if (mark[*n] != HOLE) behind++;
    }
    close[here] = 1;

    /* The cursor comes first, so it is in front. There is none once a game is over, and then the explosion
     * comes first: the hardware shows only ten sprites on a line, and it should not be the one to miss a piece. */
    if (state == STATE_LOST) obj = place_blast(obj);
    else if (state != STATE_WON) obj = place_cursor(obj);

    for (s = 0; s < seen; s++) {
        id = *views++;
        kind = *kinds++;
        if (mark[id] == HOLE) {
            look = under = LOOK_HOLE;
        } else {
            picture = picture_in(id, close[id]);
            under = open_here ? LOOK_OPEN : LOOK_COVERED;
            if (close[id] && id != here) {
                if (s < full) behind--;
                if (!picture && !open_here && state <= STATE_PLAY) under = LOOK_LIT;
            }
            look = under;
            if (picture && picture != PIC_BLAST && s < full) {      /* no room on a cell that is partly covered */
                if (!fits_background[(uint8_t)((kind << 4) - kind) + picture - 1] && obj != last) {
                    obj->y = ys[s];
                    obj->x = xs[s];
                    obj->prop = sprite_palette[picture - 1];
                    if (kind >= 2 && picture <= 9) {
                        if (kind == 3) picture += 9;
                        obj->prop |= leaning_bank[picture - 1];
                        obj->tile = leaning_tile[picture - 1];
                    } else {
                        obj->tile = kind == 3 && picture == PIC_FLAG ? SPRITE_WHITE_POLE : picture - 1;
                    }
                    obj++;
                } else {
                    look = LOOK_PICTURE + picture;
                }
            }
        }
        LOOK8[s] = look << 3;
        BASE2[s] = under << 1;
        BASE8[s] = under << 3;
    }
    for (; obj != last; obj++) obj->y = 0;
}

void build_map(const square_t *squares, uint8_t n);      /* draw_asm.s */

/* The tiles for the squares round the shape. They wait here until it is time to show them, since the old ones are still in
 * use. Nothing is turning by then, so there is room. The tiles of a new background wait just before them. */
#define BACK_WAITING TURN_TILES
#define RIM_WAITING (TURN_TILES + BACK_TILES * 16)
static uint8_t rim_waiting;       /* how many */

/* The squares of one pose are not all those of the next, and a turn draws over the map. This puts back what never changes:
 * the background and the squares round the shape. */
static void clear_map(void) {
    const rim_t *rim;
    const rim_square_t *r;
    uint8_t n;
    uint8_t *to;
    fill_back();
    SWITCH_ROM(pose_bank);
    memset(MAP_ATTRS, 0, MAP_SIZE);
    rim = pose->rims + shapes[shape].back;
    for (r = rim->squares, n = rim->count; n; n--, r++) {
        to = r->to;
        *to = r->tile;
        to[TO_ATTRS] = r->colours;
    }
    rim_waiting = rim->tile_count;
    memcpy(RIM_WAITING, rim->tiles, (uint16_t)rim_waiting << 4);
    memcpy(bottom_tiles, BOTTOM_LINE, sizeof(bottom_tiles));
    memcpy(bottom_attrs, BOTTOM_LINE + TO_ATTRS, sizeof(bottom_attrs));
}

void send(uint8_t bank, uint8_t *to, const uint8_t *from, uint8_t blocks) {
    VBK_REG = bank;
    HDMA1_REG = (uint16_t)from >> 8;
    HDMA2_REG = (uint8_t)(uint16_t)from;
    HDMA3_REG = (uint16_t)to >> 8;
    HDMA4_REG = (uint8_t)(uint16_t)to;
    HDMA5_REG = blocks - 1;             /* the processor stops until this is done */
    VBK_REG = VBK_TILES;
}

/* vsync will not do here. If a frame ended just before it was called, it would wait for the next one, and the
 * sprites would be a frame ahead of everything else. */
void release_sprites(void) {
    uint8_t now;
    disable_interrupts();
    now = (uint8_t)sys_time;
    ENABLE_OAM_DMA;
    enable_interrupts();
    while ((uint8_t)sys_time == now) ;
}

/* Draws everything on the hidden map, then swaps maps, sprites and colours together. */
static void show(void) {
    uint8_t began = (uint8_t)sys_time;
    DISABLE_OAM_DMA;              /* keep the old sprites on show until the new picture is ready */
    look_at_slots();
    memcpy(BOTTOM_LINE, bottom_tiles, sizeof(bottom_tiles));
    memcpy(BOTTOM_LINE + TO_ATTRS, bottom_attrs, sizeof(bottom_attrs));
    build_map(pose->squares, pose->square_count);
    tint_now = state == STATE_WON ? TINT_WON : state != STATE_LOST ? TINT_NONE : exploding ? TINT_RED : TINT_GREY;
    make_colours();
    if (tint_now != tint_shown) make_sprite_colours();
    screen = hidden_screen();
    draw_top();
    draw_bottom();
    if (back != back_shown) {
        SWITCH_ROM(TILE_BANK);
        memcpy(BACK_WAITING, back->tiles, BACK_TILES * 16);
        SWITCH_ROM(pose_bank);
    }
    release_sprites();
    send(VBK_TILES, screen + 64, MAP_TILES, MAP_SIZE / 16);
    send(VBK_ATTRIBUTES, screen + 64, MAP_ATTRS, MAP_SIZE / 16);
    if (back != back_shown) send(VBK_TILES, (uint8_t *)(0x8000 + BACK_FIRST * 16), BACK_WAITING, BACK_TILES);
    if (rim_waiting) send(1, (uint8_t *)(0x9000 + RIM_FIRST * 16), RIM_WAITING, rim_waiting);
    rim_waiting = 0;
    LCDC_REG ^= LCDCF_BG9C00;
    set_bkg_palette(0, 8, colours);
    if (tint_now != tint_shown) set_sprite_palette(0, 8, sprite_now);
    tint_shown = tint_now;
    back_shown = back;
    read_keys();
    frames_to_draw = (uint8_t)sys_time - began;
}

/* ---- When you hit a mine ---- */

/* Waits, unless a button is pressed. Returns whether one was. The press is kept for the main loop. */
static uint8_t wait(uint8_t frames) {
    for (; frames && !pressed; frames--) {
        vsync();
        read_keys();
    }
    return pressed;
}

static uint8_t between(uint8_t a, uint8_t b) {
    return a > b ? a - b : b - a;
}

/* The slot of the mine nearest to a place on the screen that has not gone off, or NONE. Flagged ones are safe. */
static uint8_t next_mine(uint8_t x, uint8_t y) {
    uint8_t s, id, far, nearest = 255, found = NONE;
    for (s = 0; s < pose->full; s++) {
        id = view[s];
        if (!mine[id] || mark[id] != COVERED) continue;
        far = between(pose->x[s], x) + between(pose->y[s], y);
        if (far < nearest) {
            nearest = far;
            found = s;
        }
    }
    return found;
}

/* The background goes red and the mines you can see go off, nearest first. Then the colours drain away,
 * and it is all put back so that only the mine you hit shows as blown up. Any button skips to the end. */
static void explode(void) {
    uint8_t went[BLAST_MOST], count, s, hit = blown, x = pose->x[cursor], y = pose->y[cursor];
    exploding = 1;
    show();
    wait(BLAST_FIRST);
    for (count = 0; count < BLAST_MOST && !pressed; count++) {
        s = next_mine(x, y);
        if (s == NONE) break;
        blown = went[count] = view[s];
        mark[blown] = OPENED;
        sfx_blast();
        show();
        wait(BLAST_NEXT);
    }
    while (count) mark[went[--count]] = COVERED;
    blown = hit;
    show();
    exploding = 0;
    tint_now = tint_shown = TINT_GREY;
    for (to_grey = pressed ? 4 : 1; ; to_grey++) {
        make_colours();
        make_sprite_colours();
        vsync();
        set_bkg_palette(0, 8, colours);
        set_sprite_palette(0, 8, sprite_now);
        read_keys();
        if (to_grey == 4) break;
        if (wait(FADE_FRAMES - 1)) to_grey = 3;
    }
}

/* ---- The rules ---- */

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

/* Missing cells: the ones the level always has, and some at random. Every cell that is left keeps at least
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

static void new_game(void) {
    const shape_t *it = shapes + shape;
    uint8_t i;
    cells = it->cells;
    mines = it->mines;
    back = backdrops + it->back;
    SWITCH_ROM(it->near_bank);
    memcpy(near, it->near, (uint16_t)cells * NEAR);
    set_pose(0);
    clear_map();
    memset(mark, COVERED, CELLS);
    memset(mine, 0, CELLS);
    memset(count, 0, CELLS);
    state = STATE_READY;
    flags = 0;
    blown = NONE;
    seconds = 0;
    safe_left = cells - mines;
    for (i = 0; i < CELLS; i++) view[i] = i;
    for (i = 0; i < 6; i++) facing[i] = i;
    make_holes(it->gone, it->holes);
    safe_total = safe_left;
    for (cursor = 10; mark[cursor] == HOLE; ) cursor++;
}

static void open_cell(void) {
    uint8_t id = view[cursor], i, found = 0, before = safe_left;
    const uint8_t *n;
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
        if (!count[id] || found != count[id]) return;
        uncover_round(id);
    }
    while (waiting_count) uncover_round(waiting[--waiting_count]);

    if (state == STATE_LOST) {
        sfx_boom();
    } else if (!safe_left) {
        state = STATE_WON;
        flags = mines;
        for (i = 0; i < cells; i++) if (mine[i]) mark[i] = FLAGGED;
        sfx_won();
    } else if (safe_left != before) {
        sfx_open();
    }
}

static void toggle_flag(void) {
    uint8_t id = view[cursor];
    if (mark[id] == FLAGGED) {
        mark[id] = COVERED;
        flags--;
    } else if (mark[id] == COVERED && flags < mines) {
        mark[id] = FLAGGED;
        flags++;
    } else {
        return;
    }
    sfx_flag();
}

/* ---- Moving ---- */

/* The cursor stays on its cell, unless that goes out of sight. */
static void change_view(uint8_t which) {
    static uint8_t old[CELLS], old_facing[6];
    const uint8_t *from = pose->from[which], *side = turn_faces + which * 6;
    uint8_t s, was = cursor, found = NONE;
    memcpy(old, view, CELLS);
    for (s = 0; s < cells; s++) {
        view[s] = old[from[s]];
        if (from[s] == was) found = s;
    }
    memcpy(old_facing, facing, 6);
    for (s = 0; s < 6; s++) facing[s] = old_facing[side[s]];
    set_pose(pose->next[which]);
    if (found < pose->full) cursor = found;
    else if (cursor >= pose->full) cursor = pose->full - 1;
}

static void turn(uint8_t which) {
    sfx_turn();
    if (which & 1) {            /* a backward turn is a forward one from the far end */
        change_view(which);
        play_turn(which);
    } else {
        play_turn(which);
        change_view(which);
    }
    clear_map();
    /* Start drawing on a new frame, so there is time for it. This also keeps the last picture of the turn on show for
     * long enough: small shapes are drawn so quickly that it would only flash by. */
    vsync();
    read_keys();
}

static void move(uint8_t direction) {
    step_t step;
    memcpy(&step, pose->steps + (uint8_t)((cursor << 2) + direction), sizeof(step));   /* turning swaps its bank out */
    if (step.turn[0] != NONE) turn(step.turn[0]);
    if (step.turn[1] != NONE) turn(step.turn[1]);
    cursor = step.slot;
}

/* The direction to act on now: up 0, down 1, left 2, right 3. Held directions repeat. */
static uint8_t direction_now(void) {
    uint8_t dirs = pressed & DIRECTIONS;
    if (dirs) {
        held_for = 0;
    } else {
        dirs = keys & DIRECTIONS;
        if (!dirs || ++held_for < REPEAT_FIRST) return NONE;
        held_for = REPEAT_FIRST - REPEAT_NEXT;
        pressed_with_b = keys & J_B;
    }
    return (dirs & J_UP) ? 0 : (dirs & J_DOWN) ? 1 : (dirs & J_LEFT) ? 2 : 3;
}

void main(void) {
    static const uint8_t turn_for[] = { TIP_UP, TIP_DOWN, SPIN_LEFT, SPIN_RIGHT };
    uint8_t direction, changed, map, tile, fresh, gone;

    cpu_fast();
    DISPLAY_OFF;
    sound_init();
    SWITCH_ROM(TILE_BANK);
    set_bkg_data(0, 128, bg_tiles);
    set_bkg_data(128, 128, bg_tiles + 128 * 16);
    set_sprite_data(0, SPRITE_TILE_COUNT, sprite_tiles);
    VBK_REG = 1;
    set_sprite_data(BLAST_TILE, BLAST_TILE_COUNT, blast_tiles);
    set_bkg_data(MORE_FIRST, MORE_TILE_COUNT, more_tiles);
    VBK_REG = 0;
    set_sprite_palette(0, 8, sprite_colours);
    for (map = 0; map < 2; map++) {
        screen = map ? (uint8_t *)0x9C00 : (uint8_t *)0x9800;
        VBK_REG = VBK_ATTRIBUTES;
        vmemset(screen, 0, 1024);
        tile = ICON_FLAG_ATTR;
        put_tile(1, 1, tile);
        VBK_REG = VBK_TILES;
        vmemset(screen, TILE_BLANK, 1024);
        put_tile(1, 1, ICON_FLAG);
    }
    new_game();
    SPRITES_8x8;
    SHOW_BKG;
    SHOW_SPRITES;
    make_colours();
    set_bkg_palette(0, 8, colours);
    DISPLAY_ON;
    show();

    for (;;) {
        busy = 0;
        vsync();
        read_keys();
        busy = 1;
        changed = 0;

        if (state == STATE_PLAY && (uint16_t)(sys_time - second_started) >= 60) {
            second_started += 60;
            if (seconds < 999) seconds++;
            draw_seconds();
        }

        /* Drawing below can take a while. Presses during it are kept for next time. */
        fresh = pressed;
        gone = released;
        direction = direction_now();
        pressed = released = 0;
        if (fresh & J_B) turned = 0;
        if (direction != NONE) {
            if (pressed_with_b || state >= STATE_WON) {
                turned = 1;
                turn(turn_for[direction]);
            } else {
                move(direction);
            }
            changed = 1;
        }
        if (fresh & J_SELECT) {
            near_only = !near_only;
            changed = 1;
        }
        if (state <= STATE_PLAY) {
            if (fresh & J_A) {
                open_cell();
                if (state == STATE_LOST) explode();
                else changed = 1;
            }
            if ((gone & J_B) && !turned) {
                toggle_flag();
                changed = 1;
            }
        }
        if ((fresh & J_START) && state != STATE_PLAY) {
            if (state == STATE_READY) {
                if (keys & J_B) {
                    shape = (shape ? shape : SHAPE_COUNT) - 1;
                    turned = 1;             /* so that letting go of B does not put up a flag */
                } else if (++shape == SHAPE_COUNT) {
                    shape = 0;
                }
            }
            new_game();
            changed = 1;
        }
        if (changed) show();
    }
}
