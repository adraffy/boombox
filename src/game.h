/* What main.c and turn.c share. */
#ifndef GAME_H
#define GAME_H
#include <gb/gb.h>
#include <gb/cgb.h>
#include <string.h>
#include <stdint.h>
#include "art.h"

#define MAX_SPRITES 40
#define NONE 255

/* Fixed memory. The hardware copy needs addresses that are a multiple of 16.
 * Maps are 16 rows of 32, for rows 2 to 17 of the screen: only the first 20 of each row show. */
#define CELL_OPEN   ((uint8_t *)0xD000)  /* turn.c and turn_asm.s */
#define TURN_TILES  ((uint8_t *)0xD100)  /* turn.c and turn_asm.s: 96 tiles. burst.c too */
#define LOOKS       ((uint8_t *)0xD700)  /* draw_asm.s */
#define MAP_TILES   ((uint8_t *)0xD800)  /* turn_asm.s counts on this being 0x400 before TURN_ATTRS */
#define MAP_ATTRS   ((uint8_t *)0xDA00)
#define TURN_ATTRS  ((uint8_t *)0xDC00)
#define MAP_SIZE    512

#define BOTTOM_LINE (MAP_TILES + 15 * 32)
#define TO_ATTRS    0x200                /* from a place in MAP_TILES to the one in MAP_ATTRS */
#define TO_TURN_ATTRS 0x400              /* and to the one in TURN_ATTRS */

enum { STATE_READY, STATE_PLAY, STATE_WON, STATE_LOST };
enum { COVERED, FLAGGED, OPENED, HOLE };
#define PIC_STAR PIC_BLAST              /* a win has no use for that one, so they share a number and a tile */

extern const pose_t *pose;          /* how the shape stands now. Its bank is always swapped in, except part way through a turn */
extern uint8_t pose_bank;
extern uint8_t cells;               /* how many the shape has */
extern uint8_t view[CELLS];
extern uint8_t facing[6];           /* the face of the shape on each side: top, left, right, and the ones behind them */
extern uint8_t *screen;             /* the tile map being drawn on, or on show */
extern uint8_t open_here;           /* set by picture_in: whether that cell is open */
extern uint8_t blown;               /* the mine you hit */
extern uint8_t glow;                /* after a loss, how far the embers have dimmed */
extern uint8_t heat;                /* and how far the colours have got from red to embers, out of HEATS */
extern uint8_t burst;               /* burst.c */
extern palette_color_t sprite_now[32];
extern uint8_t near[CELLS * NEAR];  /* the cells that touch each cell */
extern uint8_t keys, pressed, released, busy;
extern uint8_t state, cursor, flags, near_only, exploding;
extern uint8_t shape, mines, safe_left;
extern uint8_t mark[CELLS], mine[CELLS], count[CELLS];
extern uint8_t level_back, theme_number;                    /* the level's background and colours */
extern theme_t theme;
extern uint8_t debug, menu;
extern uint8_t behind;              /* how many cells next to the cursor's are out of view */
extern uint16_t seconds, second_started;

uint8_t picture_in(uint8_t id, uint8_t is_close);  /* the picture a cell shows, or 0 */
uint8_t *hidden_screen(void);
void draw_top(void);
const uint8_t *near_of(uint8_t id);
extern uint8_t arrow_side;
OAM_item_t *place_arrows(OAM_item_t *obj);
uint8_t side_of(uint8_t slot);      /* 0 top, 1 left, 2 right */
OAM_item_t *place_blast(OAM_item_t *obj);          /* the mine you hit, with the cursor on it, if it is in view */
void fill_back(uint8_t *attrs);     /* fills MAP_TILES with the background, and attrs with its colours. It swaps in another bank */
/* Changes colours to suit how the game ended, if it has. The first is the back, the second is the text. level is for the glow. */
void tint(palette_color_t *c, uint8_t n, uint8_t level);
void make_sprite_colours(void);
/* Copies blocks of 16 bytes to video memory. It has to start as soon as vsync returns, and there is time for about 110. */
void send(uint8_t bank, uint8_t *to, const uint8_t *from, uint8_t blocks);
void read_keys(void);
void send_palettes(uint8_t port, const palette_color_t *from);     /* text_asm.s. All eight. Only between frames */
enum { BACKGROUND_COLOURS = 0x68, SPRITE_COLOURS = 0x6A };
#define DIRECTIONS (J_UP | J_DOWN | J_LEFT | J_RIGHT)
uint8_t direction_now(void);        /* up 0, down 1, left 2, right 3, or NONE. It repeats while one is held */
void release_sprites(void);         /* lets the new sprites appear, and returns just as they do */

/* Shows the shape part way through a turn, three times. pose, view and facing have to be as before the turn for a
 * forward turn (an even number), and as after it for a backward one. */
void play_turn(uint8_t which);

/* Shows the shape coming apart after you hit a mine, one picture at a time: 1 to BURST_PICTURES. */
void start_burst(void);
void draw_burst(uint8_t n);

/* rules.c. See there. */
#define FREE       255
#define NOT_SOLVED 0xFFFF
extern uint8_t level, limit, new_best, safe_total;
extern uint8_t first_time;          /* after a win, whether the level had not been solved before */
extern uint16_t best[LEVELS];
extern char label[6];
void choose_level(void) BANKED;
void deal(void) BANKED;
void open_cell(void) BANKED;
void toggle_flag(void) BANKED;
void time_up(void) BANKED;
void forget_times(void) BANKED;
uint8_t next_level(void) BANKED;

extern uint8_t banner;              /* win.c. BANNER_ON while it is there, BANNER_UP once SOLVED! is in its place, and 0 once the stars show too */
enum { BANNER_ON = 1, BANNER_UP };
void show_banner(void) BANKED;
uint8_t show_map(uint8_t from, uint8_t page) BANKED;                /* map.c */
void show_cheer(uint8_t n) BANKED;                  /* cheer.c. The next one can only be called from CODE_BANK */
void send_all(uint8_t rom_bank, uint8_t bank, uint8_t tile, const uint8_t *from, uint8_t count);
#define ROWS_18 (18 * 32)                           /* a whole screen of a tile map */
void keep_bottom(void) BANKED;                      /* words.c, and so is the next one */
void draw_bottom(void) BANKED;                      /* The next seven can only be called from CODE_BANK */
void bottom_text(uint8_t x, const char *s);
void bottom_name(uint8_t x, const char *s);         /* up to a space */
uint8_t *put_text(uint8_t *to, const char *s);      /* to is in MAP_TILES. These return the place after it */
uint8_t *put_name(uint8_t *to, const char *s);
uint8_t *put_time(uint8_t *to);
uint8_t *put_best(uint8_t *to);
uint8_t *put_number(uint8_t *to, uint16_t n, uint8_t digits);       /* with zeros in front, if it takes them */

/* Swap in CODE_BANK before calling these. show_title says whether SELECT was down when START was pressed. The rest are in debug.c. */
uint8_t show_title(void);
void start_debug(void);
void change_debug(uint8_t direction);
#define RANDOM 4                    /* in place of a direction, to change everything but the mines */
void debug_level(void);
void draw_menu(void);

/* far.c, for the code in CODE_BANK: copies to memory, sends to video memory, and copies tiles from all over a bank to TURN_TILES. */
void far_copy(uint8_t bank, void *to, const void *from, uint16_t n);
void far_send(uint8_t rom_bank, uint8_t bank, uint8_t *to, const uint8_t *from, uint8_t blocks);
void far_tiles(uint8_t bank, const uint8_t **list, uint8_t n);
#endif
