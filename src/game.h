/* What main.c and turn.c share. */
#ifndef GAME_H
#define GAME_H
#include <gb/gb.h>
#include <gb/cgb.h>
#include <string.h>
#include <stdint.h>
#include "art.h"

#define MAX_SPRITES 40

/* Fixed memory. The hardware copy needs addresses that are a multiple of 16.
 * Maps are 16 rows of 32, for rows 2 to 17 of the screen: only the first 20 of each row show. */
#define CELL_OPEN   ((uint8_t *)0xD000)  /* turn.c and turn_asm.s */
#define TURN_TILES  ((uint8_t *)0xD100)  /* turn.c and turn_asm.s: 96 tiles */
#define LOOKS       ((uint8_t *)0xD700)  /* draw_asm.s */
#define MAP_TILES   ((uint8_t *)0xD800)  /* turn_asm.s counts on this being 0x400 before TURN_ATTRS */
#define MAP_ATTRS   ((uint8_t *)0xDA00)
#define TURN_ATTRS  ((uint8_t *)0xDC00)
#define MAP_SIZE    512

extern const pose_t *pose;          /* how the shape stands now. Its bank is always swapped in, except part way through a turn */
extern uint8_t pose_bank;
extern uint8_t cells;               /* how many the shape has */
extern uint8_t view[CELLS];
extern uint8_t facing[6];           /* the face of the shape on each side: top, left, right, and the ones behind them */
extern uint8_t *screen;             /* the tile map being drawn on, or on show */
extern uint8_t open_here;           /* set by picture_in: whether that cell is open */

uint8_t picture_in(uint8_t id, uint8_t is_close);  /* the picture a cell shows, or 0 */
uint8_t *hidden_screen(void);
void draw_top(void);
void fill_back(void);               /* fills the map with the level's background. It swaps in another bank */
void tint(palette_color_t *c, uint8_t n);          /* changes colours to suit how the game ended, if it has */
/* Copies blocks of 16 bytes to video memory. It has to start as soon as vsync returns, and there is time for about 110. */
void send(uint8_t bank, uint8_t *to, const uint8_t *from, uint8_t blocks);
void read_keys(void);
void release_sprites(void);         /* lets the new sprites appear, and returns just as they do */

/* Shows the shape part way through a turn, three times. pose, view and facing have to be as before the turn for a
 * forward turn (an even number), and as after it for a backward one. */
void play_turn(uint8_t which);
#endif
