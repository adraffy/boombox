/* Boombox: minesweeper on the outside of a cube, or another shape made of blocks.
 *
 * D-pad moves, and walking off the edge turns the shape to follow.
 * A opens a cell. On an open number with enough flags, it opens the rest round it.
 * B, tapped, puts up or takes down a flag. B, held, with the D-pad turns the shape.
 * SELECT hides the numbers that are not next to the cursor. Once a game is over it goes to the map.
 * Once a game is over the D-pad turns the shape without B.
 * START deals again after a loss, and goes to the next level after a win. Before a level begins it goes to the map, and with SELECT
 * it does so at any time. A bonus level counts down, and you get one go at it.
 * The game starts on the title screen, in title.c. SELECT and START there open a menu for testing, in debug.c.
 * The rules are in rules.c, the map in map.c, and the screen after a world in cheer.c.
 *
 * Every shape but the plain cube can stand in several ways, or poses. A slot is a place in a pose, and
 * view[slot] is the cell there. Turning changes the pose and the view. The tables come from scripts/model.ts.
 */
#include "game.h"
#include "sound.h"

/* ---- Tuning ---- */
#define REPEAT_FIRST 14   /* frames before a held direction repeats */
#define REPEAT_NEXT  6    /* and between repeats */
#define BLAST_FRAMES 10   /* to look at the mine you hit before the others blink */
#define BLINK_FRAMES 5    /* for each red or white, and drawing it takes one or two more */
#define BLINKS       2
#define GLOW_FRAMES  9    /* for each step as the embers dim and brighten */
#define LAST_SECONDS 10   /* when a bonus level starts to tick */

#define BLAST_TILE FIRST_PART     /* in bank 1, just past the turning shape's tiles */
enum { LOOK_COVERED, LOOK_LIT, LOOK_OPEN, LOOK_HOLE };   /* a picture's look is LOOK_PICTURE plus its number */

/* These are not static so the automated playtest can find them by name. */
uint8_t state, cursor, flags, safe_left, near_only;
uint8_t blown;                    /* the mine you hit */
uint16_t seconds;
uint8_t view[CELLS], facing[6];
uint8_t mark[CELLS], mine[CELLS], count[CELLS];   /* by cell, not by slot */
uint8_t frames_to_draw, busy;
uint8_t shape, cells, mines, level_back, theme_number;
theme_t theme;                    /* the colours of the level. This is a copy */
uint8_t debug, menu;              /* whether the debug menu has been opened, and whether it is on show */
uint8_t exploding;                /* when you have just hit a mine, until the burst is over */
uint8_t blink;                    /* when the mines are white for a moment, before the burst */
uint8_t glow, heat = HEATS;       /* see game.h */
uint8_t glow_left = GLOW_FRAMES;  /* until the next step */
static uint8_t glow_step;
static uint8_t picture_for = NONE; /* the state that the tile of the last picture is for: see last_picture in convert.ts */
uint8_t near[CELLS * NEAR];       /* the cells that touch each cell, then NONE */
uint8_t pose_number, pose_bank;
const pose_t *pose;

uint8_t keys, pressed, released;
static uint8_t held_for;
static uint8_t pressed_with_b;    /* whether B was down when a direction was pressed */
static uint8_t turned;            /* whether the shape turned since B went down */
uint16_t second_started;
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

const uint8_t *near_of(uint8_t id) {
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
static uint8_t bottom_tiles[20], bottom_attrs[20];

/* ---- The background ----
 * Each level has one: a few tiles, and a map that says where they go. The shape's squares are put over it.
 * After a loss there are rays instead. They have many more tiles, which go over some that only a game still going needs. */
static uint8_t back;                      /* its number in backdrops */
static backdrop_t backdrop;               /* and what is there */
static uint8_t back_shown = NONE;         /* the level's one whose tiles are in video memory */
static uint8_t rays_ready;                /* whether the tiles of the rays are there too */
static uint8_t top_on[2];                 /* what rows 0 and 1 of each screen have: the background, plus TOP_WON or TOP_READY, or NONE */
enum { TOP_READY = 64, TOP_WON = 128 };
static uint8_t back_gap;                  /* its tile where the second digit of the mines left goes */

static void set_back(uint8_t number) {
    back = number;
    memcpy(&backdrop, backdrops + number, sizeof(backdrop));
}

void fill_back(uint8_t *attrs) {
    SWITCH_ROM(BACK_BANK);
    memcpy(MAP_TILES, backdrop.map, MAP_SIZE);
    memcpy(attrs, backdrop.colours, MAP_SIZE);
}

/* The background, the flag, and the level's name, with WORLD above it until you start. After a win there is room for the badges in
 * place of the name. */
static void fill_top(void) {
    uint8_t old = CURRENT_BANK, attrs[40], tiles[40], i, x;
    const char *s = label;
    SWITCH_ROM(BACK_BANK);
    back_gap = backdrop.top[32 + 3];
    memcpy(tiles, backdrop.top, 20);
    memcpy(tiles + 20, backdrop.top + 32, 20);
    memcpy(attrs, backdrop.top_colours, 20);
    memcpy(attrs + 20, backdrop.top_colours + 32, 20);
    tiles[20 + 1] = ICON_FLAG;
    attrs[20 + 1] = ICON_FLAG_ATTR;
    attrs[20 + 2] = attrs[20 + 16] = attrs[20 + 17] = attrs[20 + 18] = 0;
    if (mines - flags > 9) attrs[20 + 3] = 0;           /* the flags cannot change after a loss, and only the rays have colours */
    x = s[4] ? 20 + 7 : 20 + 8;
    if (*s && state == STATE_WON) {
        s = "        ";
        x = 20 + 6;
    } else if (*s && state == STATE_READY && !limit) {
        for (i = 0; i < 5; i++) {
            tiles[7 + i] = font_index[(uint8_t)("WORLD"[i] - ' ')];
            attrs[7 + i] = 0;
        }
    }
    for (; *s; s++, x++) {
        tiles[x] = font_index[(uint8_t)(*s - ' ')];
        attrs[x] = 0;
    }
    VBK_REG = VBK_ATTRIBUTES;
    set_tiles(0, 0, 20, 2, screen, attrs);
    VBK_REG = VBK_TILES;
    set_tiles(0, 0, 20, 2, screen, tiles);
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
    uint8_t left = mines - flags, tens = left / 10, which = screen == (uint8_t *)0x9C00, top = state == STATE_WON ? back | TOP_WON : state == STATE_READY ? back | TOP_READY : back;
    if (top_on[which] != top) {
        fill_top();
        top_on[which] = top;
    }
    put_tile(2, 1, font_index['0' - ' ' + (tens ? tens : left)]);
    put_tile(3, 1, tens ? font_index['0' - ' ' + left % 10] : back_gap);
    draw_seconds();
}

uint8_t behind;                   /* how many cells next to the cursor's are out of view */

/* ---- Drawing the shape ---- */

/* How each slot looks, times 8 or 2 to step through a table. The base looks leave out the picture.
 * convert.ts puts these offsets in every square. */
#define LOOK8 LOOKS
#define BASE2 (LOOKS + 64)
#define BASE8 (LOOKS + 128)
static uint8_t close[CELLS];                          /* the cursor's cell and the ones next to it */
static palette_color_t colours[32];

/* The text and the 1s on top of the shape are both colour 3 of palette 0. After a loss the text glows and the 1s don't, and the text
 * is gold after a new best time, so change_text (text_asm.s) swaps that colour as the screen is drawn. */
palette_color_t text_colours[2];                     /* the text's, then the 1s' */

/* How the colours change after a loss. The same sums are in tinted, in model.ts. */
static uint8_t look_shown;        /* the state and heat that the sprites on show have */
palette_color_t sprite_now[32];

static uint8_t part_way(uint8_t from, uint8_t to) {
    return (uint8_t)(from * (HEATS - heat) + to * heat) >> 2;
}

static palette_color_t heated(palette_color_t from, palette_color_t to) {
    if (!heat) return from;
    if (heat == HEATS) return to;
    return RGB(part_way((uint8_t)from & 31, (uint8_t)to & 31), part_way((uint8_t)(from >> 5) & 31, (uint8_t)(to >> 5) & 31), part_way((uint8_t)(from >> 10) & 31, (uint8_t)(to >> 10) & 31));
}

static palette_color_t ember_of(palette_color_t c, uint8_t level) {
    uint8_t r = (uint8_t)c & 31, b = (uint8_t)(c >> 8), g = ((b & 3) << 3) | ((uint8_t)c >> 5);
    b = (b >> 2) & 31;
    return heated(c, embers[(uint8_t)(level << 5) + (uint8_t)((uint16_t)(r * 5 + g * 9 + b * 2) >> 4)]);
}

void tint(palette_color_t *c, uint8_t n, uint8_t level) {
    if (state == STATE_WON && new_best) c[1] = theme.star;
    if (state != STATE_LOST) return;
    c[0] = heated(BACK_RED, BACK_EMBER);
    c[1] = heated(c[1], ember_text[level]);
    for (c += 2, n -= 2; n; n--, c++) *c = ember_of(*c, level);
}

/* The colours are changed before they are shared out, since there are far fewer of them then. */
static void make_colours(uint8_t level) {
    uint8_t side, face;
    palette_color_t named[8], *covered = named + 2, *open = named + 5, back, one = theme.text, red = theme.red;
    palette_color_t *c = colours;
    for (side = 0; side < 3; side++) {
        face = facing[side] * 3 + side;
        covered[side] = theme.covered[face];
        open[side] = theme.open[face];
    }
    named[0] = theme.back;
    named[1] = theme.text;
    tint(named, 8, level);
    if (state == STATE_LOST) {
        one = ember_of(one, 0);
        red = heated(red, COLOUR_MINE);
    }
    back = named[0];
    for (side = 0; side < 3; side++) {
        *c++ = back; *c++ = covered[side]; *c++ = open[side]; *c++ = one;
    }
    for (side = 1; side < 3; side++) {
        *c++ = back; *c++ = covered[0]; *c++ = covered[side]; *c++ = open[side];
        *c++ = back; *c++ = open[0];    *c++ = covered[side]; *c++ = open[side];
    }
    *c++ = back; *c++ = covered[1]; *c++ = open[1]; *c = red;
    colours[3] = named[1];
}

static void send_colours(void) {
    set_bkg_palette(0, 8, colours);
    text_colours[0] = colours[3];
    text_colours[1] = colours[7];
}

/* The first colour of each is see-through. The next is the ink of a picture, then come the dark edge and white. In the first palette
 * they are the 1s, the cursor, and its edge. */
void make_sprite_colours(void) {
    uint8_t p;
    palette_color_t *c = sprite_now, edge;
    memcpy(sprite_now, theme.sprites, sizeof(sprite_now));
    if (state == STATE_WON) {
        c[CURSOR_COLOUR] = theme.star;
    } else if (state == STATE_LOST) {
        edge = heated(BACK_RED, BACK_EMBER);
        for (p = 0; p < 8; p++, c += 4) {
            c[p ? 2 : 3] = edge;
            if (p == MINE_SPRITE) c[1] = heated(c[1], COLOUR_MINE);
            else if (p == RED_SPRITE) c[1] = heated(COLOUR_RED, COLOUR_BLAST);
            else if (p != WHITE_SPRITE) c[1] = ember_of(c[1], 0);
        }
    } else if (mark[view[cursor]] == HOLE) {
        c[CURSOR_COLOUR] = COLOUR_IDLE;     /* A and B do nothing there */
    }
}

uint8_t open_here;

uint8_t picture_in(uint8_t id, uint8_t is_close) {
    uint8_t m = mark[id], n;
    open_here = 0;
    if (state == STATE_WON && m != HOLE) return mine[id] ? PIC_STAR : 0;      /* the colours come back, and the flags are stars */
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
        return blink ? PIC_BOOM : PIC_MINE;
    }
    return 0;
}

uint8_t side_of(uint8_t slot) {
    uint8_t kind = pose->kind[slot];
    return kind ? kind - 1 : 0;
}

static OAM_item_t *place_cursor(OAM_item_t *obj, uint8_t slot) {
    uint8_t i, piece = side_of(slot) << 2, x = pose->x[slot], y = pose->y[slot];
    for (i = 0; i < 4; i++, piece++, obj++) {
        obj->y = y + cursor_y[piece];
        obj->x = x + cursor_x[piece];
        obj->tile = SPRITE_CURSOR + piece;
        obj->prop = 0;
    }
    return obj;
}

/* After a win: a square for each level of the world, and a star for its bonus level. */
OAM_item_t *place_badges(OAM_item_t *obj) {
    uint8_t i, x = 80 + 8 - (badge_count << 2);
    for (i = 0; i < badge_count; i++, x += 8, obj++) {
        obj->y = 8 + 16;
        obj->x = x;
        obj->tile = BADGE_TILE + badges[i];
        obj->prop = badges[i] & 1 ? 0 : RED_SPRITE;     /* gold, or grey */
    }
    return obj;
}

/* The mine you hit: a red cell with a white explosion, and the cursor round it. */
OAM_item_t *place_blast(OAM_item_t *obj) {
    uint8_t s, i, side;
    for (s = 0; s < pose->full; s++) {
        if (view[s] != blown) continue;
        obj = place_cursor(obj, s);
        side = side_of(s);
        for (i = blast_first[side]; i < blast_first[side + 1]; i++, obj++) {
            obj->y = pose->y[s] + blast_y[i];
            obj->x = pose->x[s] + blast_x[i];
            obj->tile = BLAST_TILE + i;
            obj->prop = S_BANK | RED_SPRITE;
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

    /* The cursor comes first, so it is in front. After a loss it stays on the mine you hit, and the explosion is next:
     * the hardware shows only ten sprites on a line, and it should not be the one to miss a piece. */
    if (state == STATE_LOST) obj = place_blast(obj);
    else if (state != STATE_WON) obj = place_cursor(obj, cursor);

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
            if (state == STATE_WON) {
                if (picture && s < full) {
                    obj->y = ys[s];
                    obj->x = xs[s] - 1;
                    obj->prop = 0;
                    obj->tile = PIC_STAR - 1;
                    obj++;
                }
            } else if (picture && picture != PIC_BLAST && s < full) {       /* no room on a cell that is partly covered */
                if (!theme.fits_background[(uint8_t)((kind << 4) - kind) + picture - 1] && obj != last) {
                    obj->y = ys[s];
                    obj->x = xs[s];
                    obj->prop = theme.sprite_palette[picture - 1];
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
    if (state == STATE_WON) obj = place_badges(obj);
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
    fill_back(MAP_ATTRS);
    SWITCH_ROM(pose_bank);
    rim = pose->rims + back;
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

#define TILE_AT(n) (uint8_t *)(0x8000 + (n) * 16)

/* Puts the tiles of the rays in, or the ones that were there before. That is too much to do along with everything else, and
 * the squares on show may be using them, so the screen is dark for a frame. */
static void swap_tiles(void) {
    static const palette_color_t dark[32];
    vsync();
    set_interrupts(VBL_IFLAG);
    LCDC_REG &= ~LCDCF_OBJON;
    rays_ready = !rays_ready;
    SWITCH_ROM(rays_ready ? BACK_BANK : TILE_BANK);
    if (rays_ready) send(VBK_TILES, TILE_AT(RAY_FIRST), ray_tiles, RAY_TILE_COUNT);
    else send(VBK_TILES, TILE_AT(RAY_FIRST), bg_tiles + RAY_FIRST * 16, RAYS_IN_ALL);
    set_bkg_palette(0, 8, dark);
    SWITCH_ROM(pose_bank);
    read_keys();
}

/* Draws everything on the hidden map, then swaps maps, sprites and colours together. */
static void show(void) {
    uint8_t began = (uint8_t)sys_time, wanted = state == STATE_LOST && !exploding ? BACK_RAYS : level_back, new_tiles, look;
    DISABLE_OAM_DMA;              /* keep the old sprites on show until the new picture is ready */
    if (back != wanted) {
        set_back(wanted);
        clear_map();
    }
    look_at_slots();
    memcpy(BOTTOM_LINE, bottom_tiles, sizeof(bottom_tiles));
    memcpy(BOTTOM_LINE + TO_ATTRS, bottom_attrs, sizeof(bottom_attrs));
    build_map(pose->squares, pose->square_count);
    heat = exploding ? 0 : HEATS;
    look = heat;
    if (state >= STATE_WON) {
        look |= state << 4;
        if (picture_for != state) {
            picture_for = state;
            SWITCH_ROM(CODE_BANK);
            set_sprite_data(PIC_STAR - 1, 1, last_picture + (state == STATE_WON ? 16 : 0));
            SWITCH_ROM(pose_bank);
        }
    }
    if (state <= STATE_PLAY && mark[view[cursor]] == HOLE) look |= 128;
    if (burst) look_shown = NONE;           /* it changes them too */
    make_colours(glow);
    if (look != look_shown) make_sprite_colours();
    screen = hidden_screen();
    draw_top();
    draw_bottom();
    new_tiles = back != back_shown && back != BACK_RAYS;
    if (new_tiles) {
        SWITCH_ROM(BACK_BANK);
        memcpy(BACK_WAITING, backdrop.tiles, BACK_TILES * 16);
        SWITCH_ROM(pose_bank);
        back_shown = back;
    }
    if (rays_ready ? state != STATE_LOST : back == BACK_RAYS) swap_tiles();
    release_sprites();
    send(VBK_TILES, screen + 64, MAP_TILES, MAP_SIZE / 16);
    send(VBK_ATTRIBUTES, screen + 64, MAP_ATTRS, MAP_SIZE / 16);
    if (new_tiles) send(VBK_TILES, TILE_AT(BACK_FIRST), BACK_WAITING, BACK_TILES);
    if (rim_waiting > RIM_ROOM) {           /* only the rays have this many */
        send(VBK_TILES, TILE_AT(RIM_MORE_FIRST), RIM_WAITING + RIM_ROOM * 16, rim_waiting - RIM_ROOM);
        rim_waiting = RIM_ROOM;
    }
    if (rim_waiting) send(1, (uint8_t *)(0x9000 + RIM_FIRST * 16), RIM_WAITING, rim_waiting);
    rim_waiting = 0;
    LCDC_REG = (LCDC_REG ^ LCDCF_BG9C00) | LCDCF_OBJON;
    send_colours();
    if (back == BACK_RAYS || new_best) {
        LYC_REG = TEXT_TOP - 1;
        set_interrupts(VBL_IFLAG | LCD_IFLAG);
    } else {
        set_interrupts(VBL_IFLAG);
    }
    if (look != look_shown) set_sprite_palette(0, 8, sprite_now);
    look_shown = look;
    burst = 0;
    read_keys();
    frames_to_draw = (uint8_t)sys_time - began;
}

/* After a loss, the shape, the rays and the text slowly dim and brighten. */
static void next_glow(void) {
    uint8_t level;
    if (--glow_left) return;
    glow_left = GLOW_FRAMES;
    if (++glow_step == GLOWS * 2 - 2) glow_step = 0;
    level = glow_step < GLOWS ? glow_step : GLOWS * 2 - 2 - glow_step;
    make_colours(level);
    vsync();
    send_colours();
    glow = level;
    read_keys();
}

/* ---- When you hit a mine ---- */

/* Waits, unless a button is pressed. The press is kept for the main loop. */
static void wait(uint8_t frames) {
    for (; frames && !pressed; frames--) {
        vsync();
        read_keys();
    }
}

/* The background goes red, and the mines blink white. Then the shape bursts, and heats up as it does. It ends as embers, with rays behind it.
 * Any button skips to the end. */
static void explode(void) {
    static const uint8_t hold[BURST_PICTURES] = { 3, 3, 10, 3, 2 };
    uint8_t n;
    exploding = 1;
    show();
    /* A lost game has no use for the tiles that these replace. */
    vsync();
    SWITCH_ROM(BACK_BANK);
    send(1, (uint8_t *)0x8800, burst_tiles, BURST_TILE_COUNT);
    read_keys();
    vsync();
    send(VBK_TILES, TILE_AT(RAY_FIRST), ray_tiles, RAY_TILE_COUNT);
    SWITCH_ROM(pose_bank);
    read_keys();
    rays_ready = 1;
    start_burst();
    wait(BLAST_FRAMES);
    for (n = 0; n < BLINKS * 2 && !pressed; n++) {
        blink = !blink;
        show();
        wait(BLINK_FRAMES);
    }
    blink = 0;
    for (n = 1; n <= BURST_PICTURES && !pressed; n++) {
        draw_burst(n);
        wait(hold[n - 1]);
    }
    exploding = 0;
    show();
}

/* ---- A new game ---- */

static void use_theme(uint8_t number) {
    SWITCH_ROM(THEME_BANK);
    memcpy(&theme, themes + number, sizeof(theme));
}

static void new_game(void) {
    const shape_t *it;
    choose_level();
    it = shapes + shape;
    cells = it->cells;
    mines = it->mines;
    SWITCH_ROM(it->near_bank);
    memcpy(near, it->near, (uint16_t)cells * NEAR);
    use_theme(theme_number);
    deal();
    glow = glow_step = 0;                   /* so that the next loss starts at its brightest */
    glow_left = GLOW_FRAMES;
    top_on[0] = top_on[1] = look_shown = NONE;
    set_pose(0);
    set_back(level_back);
    clear_map();
    cursor = pose->full > 30 ? 10 : (uint8_t)(pose->full + 9) >> 3;       /* near the middle of the top */
    while (mark[cursor] == HOLE) cursor++;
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
uint8_t direction_now(void) {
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

/* The title and the screen after a world use all of video memory. The screen is dark while this puts the game's tiles back. */
static void load_tiles(void) {
    back_shown = NONE;
    SWITCH_ROM(TILE_BANK);
    set_bkg_data(0, 128, bg_tiles);
    set_bkg_data(128, 128, bg_tiles + 128 * 16);
    VBK_REG = 1;
    set_bkg_data(MORE_FIRST, MORE_TILE_COUNT, more_tiles);
    vmemset((uint8_t *)0x9800, 0, 2048);
    VBK_REG = 0;
    vmemset((uint8_t *)0x9800, TILE_BLANK, 2048);
}

/* Shows the title, then the map or the debug menu, and then a level. */
static void start(void) {
    uint8_t was = debug;
    if (was) forget_times();                /* they may be from games that were too easy */
    do {
        use_theme(0);
        picture_for = STATE_WON;
        SWITCH_ROM(CODE_BANK);
        debug = menu = show_title() != 0;
        if (was && !menu) level = 0;        /* what you picked in the menu stays only there */
        was = 0;
        load_tiles();
    } while (!menu && !show_map(level));
    new_game();
    show();
}

void main(void) {
    static const uint8_t turn_for[] = { TIP_UP, TIP_DOWN, SPIN_LEFT, SPIN_RIGHT };
    uint8_t direction, changed, fresh, gone, world, from;       /* from: the level to go to the map from, or NONE */

    cpu_fast();
    DISPLAY_OFF;
    sound_init();
    SWITCH_ROM(TILE_BANK);
    set_sprite_data(0, SPRITE_TILE_COUNT, sprite_tiles);
    VBK_REG = 1;
    set_sprite_data(BLAST_TILE, BLAST_TILE_COUNT, blast_tiles);
    VBK_REG = 0;
    SWITCH_ROM(CODE_BANK);
    start_debug();
    debug = 1;                              /* so that start clears the times */
    start();

    for (;;) {
        busy = 0;
        vsync();
        read_keys();
        busy = 1;
        changed = 0;
        from = NONE;

        if (state == STATE_PLAY && (uint16_t)(sys_time - second_started) >= 60) {
            second_started += 60;
            if (limit) {
                if (--seconds <= LAST_SECONDS && seconds) sfx_tick();
            } else if (seconds < 999) {
                seconds++;
            }
            draw_seconds();
        }

        /* Drawing below can take a while. Presses during it are kept for next time. */
        fresh = pressed;
        gone = released;
        direction = direction_now();
        pressed = released = 0;
        if (menu) {
            if (fresh & J_B) {
                start();
            } else if (direction != NONE || (fresh & J_SELECT)) {
                SWITCH_ROM(CODE_BANK);
                change_debug(direction == NONE ? RANDOM : direction);
                new_game();
                show();
            } else if (fresh & (J_A | J_START)) {
                menu = 0;
                show();
            }
            continue;
        }
        if (limit && !seconds && state == STATE_PLAY) {
            time_up();
            explode();
            continue;
        }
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
            if (state >= STATE_WON && level != FREE) {
                from = level;
            } else {
                near_only = !near_only;
                changed = 1;
            }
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
        if (fresh & J_START) {
            if (debug && (keys & J_SELECT)) {
                menu = changed = 1;
                from = NONE;
                new_game();
            } else if (level != FREE && (state == STATE_READY || (keys & J_SELECT))) {
                from = level;
            } else if (state != STATE_PLAY) {
                if (state == STATE_WON || limit) {
                    from = level;
                    world = next_level();
                    if (!world) {
                        from = NONE;
                    } else if (world != NONE) {
                        show_cheer(world - 1);
                        if (world == WORLDS) {
                            show_cheer(WORLDS);
                            start();
                            continue;
                        }
                        load_tiles();
                    }
                }
                if (from == NONE) {
                    new_game();
                    changed = 1;
                }
            }
        }
        if (from != NONE) {
            if (show_map(from)) {
                new_game();
                show();
            } else {
                start();
            }
            continue;
        }
        if (changed) show();
        else if (state == STATE_LOST) next_glow();
    }
}
