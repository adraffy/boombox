/* The title screen: letters, rays that turn, a floor that moves, and a cube that the computer plays.
 *
 * Nothing is worked out here. title.ts has the computer's games as a film of ready-made scenes, and every step of the rays and
 * the floor as tiles. Only so much fits in the moment between two frames, so each frame has one job at most. A new scene takes three:
 * its tiles go to the half of their room that is not in use, its map is made, and then everything changes at once.
 *
 * All the background is drawn with the same three colours, and change_band (title_asm.s) swaps two of them part way down the screen:
 * the rays end where the floor begins, and PRESS START is white letters in another colour.
 *
 * This file is in CODE_BANK, so it cannot swap banks itself, and uses the far_ functions for anything in another. */
#pragma bank 1
#include <gb/isr.h>
#include "game.h"
#include "sound.h"

/* What is on show. These are not static so the playtest can find them. */
uint8_t title_floor, title_ray, title_tone, title_press, title_scene;
uint8_t rays_waiting;                   /* how many parts of the next step of the rays are still to send */

typedef struct { uint8_t next_line; palette_color_t moving, white; } band_t;     /* title_asm.s counts on this */
band_t bands[3];
uint8_t band;                           /* how far into bands the next one is */
void change_band(void);
void change_text(void);

#define SCENE ((scene_t *)near)         /* no game is being played, so there is room */
#define TITLE_TILES ((uint8_t *)0x8800)
#define RAYS_FIRST_PART 80
enum { IDLE, TILES_READY, TILES_SENT, READY };

static palette_color_t colours[32];

/* The colours that drift, and the ones for each band. */
static void set_colours(void) {
    const uint16_t *tone = title_tones + title_tone * 3;       /* the back, the rays, and the lines of the floor */
    uint8_t i;
    for (i = 0; i < 32; i += 4) colours[i] = tone[0];
    colours[23] = colours[27] = colours[29] = tone[1];
    colours[30] = COLOUR_WHITE;
    colours[31] = COLOUR_SHADOW;
    bands[0].next_line = (uint8_t)(TITLE_TEXT_LINE - 1);
    bands[0].moving = bands[1].moving = tone[2];
    bands[1].next_line = 144;
    bands[1].white = title_press ? COLOUR_ONE : tone[0];
    bands[2].next_line = HORIZON - 1;
    bands[2].moving = tone[1];
    bands[0].white = bands[2].white = COLOUR_WHITE;
}

static void send_floor(void) {
    const far_t *at = title_floors + title_floor;
    far_send(at->bank, 0, TITLE_TILES, at->at, TITLE_FLOOR);
}

static void send_rays(uint8_t step, uint8_t part) {
    const far_t *at = title_rays + step;
    if (part == 2) far_send(at->bank, 1, TITLE_TILES, at->at, RAYS_FIRST_PART);
    else far_send(at->bank, 1, TITLE_TILES + RAYS_FIRST_PART * 16, at->at + RAYS_FIRST_PART * 16, TITLE_RAYS - RAYS_FIRST_PART);
}

static uint8_t half;                    /* which half of the room for the cube's tiles the next scene gets */
#define HALF_FIRST (half ? TITLE_FLOOR + TITLE_CUBE : TITLE_FLOOR)

static void fetch_scene(uint8_t n) {
    const far_t *at = title_scenes + n;
    far_copy(at->bank, near, at->at, SCENE_BYTES);
    far_tiles(at->bank, (const uint8_t **)(near + sizeof(scene_t)), SCENE->tile_count);
}

static void make_map(void) {
    const uint8_t *from = near + sizeof(scene_t) + (uint8_t)(SCENE->tile_count << 1);
    const far_t *map = title_maps + (SCENE->whole ? 2 : 0);
    uint8_t *to = MAP_TILES, *obj = (uint8_t *)shadow_OAM, first = 128 + HALF_FIRST, n;
    far_copy(map[0].bank, MAP_TILES, map[0].at + 64, MAP_SIZE);
    far_copy(map[1].bank, MAP_ATTRS, map[1].at + 64, MAP_SIZE);
    for (n = SCENE->square_count; n; n--) {
        to += *from++;
        *to = first + *from++;
        to[MAP_SIZE] = *from++;
    }
    DISABLE_OAM_DMA;                    /* keep the old sprites until the new ones are all there */
    n = SCENE->sprite_count << 2;
    memcpy(obj, from, n);
    memset(obj + n, 0, MAX_SPRITES * 4 - n);
}

/* Shows the title until START is pressed, and leaves the screen dark. When it starts, the screen is off or shows the debug menu. */
uint8_t show_title(void) {
    static const palette_color_t dark[32];
    uint8_t map, next = 0, stage = READY, scene_left = 0, floor_left = FLOOR_FRAMES, ray_left = RAY_FRAMES, tone_left = TONE_FRAMES, press_left = PRESS_ON, showing, step;

    title_floor = title_ray = title_tone = title_scene = rays_waiting = band = half = 0;
    title_press = 1;
    play_music(TITLE_TUNE);
    set_sprite_data(PIC_STAR - 1, 1, last_picture + 16);
    vsync();                            /* none of these wait if the screen is off */
    LCDC_REG &= ~LCDCF_OBJON;
    set_bkg_palette(0, 8, dark);
    memset((uint8_t *)shadow_OAM, 0, MAX_SPRITES * 4);
    ENABLE_OAM_DMA;
    for (map = 0; map < 4; map++) {     /* the tiles and colours of both maps */
        far_copy(title_maps[map & 1].bank, MAP_TILES, title_maps[map & 1].at, 18 * 32);
        vsync();
        send(map & 1, map & 2 ? (uint8_t *)0x9C00 : (uint8_t *)0x9800, MAP_TILES, 18 * 32 / 16);
    }
    screen = (uint8_t *)0x9C00;
    vsync();
    send_rays(0, 2);
    vsync();
    send_rays(0, 1);
    vsync();
    send_floor();
    vsync();
    far_send(title_fixed[0].bank, 1, TITLE_TILES + TITLE_RAYS * 16, title_fixed[0].at, TITLE_FIXED);
    fetch_scene(0);
    vsync();
    send(0, TITLE_TILES + TITLE_FLOOR * 16, TURN_TILES, TITLE_CUBE);
    make_map();
    memset(colours, 0, sizeof(colours));
    set_colours();
    vsync();
    set_bkg_palette(0, 8, colours);
    memcpy(sprite_now, theme.sprites, sizeof(sprite_now));
    sprite_now[RED_SPRITE * 4 + 1] = COLOUR_RED;
    set_sprite_palette(0, 8, sprite_now);
    disable_interrupts();
    remove_LCD(change_text);
    add_LCD(change_band);
    STAT_REG = STATF_LYC;
    LYC_REG = HORIZON - 1;
    enable_interrupts();
    set_interrupts(VBL_IFLAG | LCD_IFLAG);
    SPRITES_8x8;
    SHOW_BKG;
    SHOW_SPRITES;
    DISPLAY_ON;

    do {
        busy = 0;
        showing = stage == READY && !scene_left;
        if (showing) {
            screen = hidden_screen();
            memcpy(colours, SCENE->colours, sizeof(SCENE->colours));
            set_colours();
            release_sprites();
            send(VBK_TILES, screen + 64, MAP_TILES, MAP_SIZE / 16);
            send(VBK_ATTRIBUTES, screen + 64, MAP_ATTRS, MAP_SIZE / 16);
            LCDC_REG ^= LCDCF_BG9C00;
            set_bkg_palette(0, 8, colours);
            title_scene = next;
            scene_left = SCENE->frames;
            if (++next == SCENES) next = 0;
            half = !half;
            stage = IDLE;
        } else {
            next_frame();
            if (!floor_left) {
                if (++title_floor == FLOOR_STEPS) title_floor = 0;
                send_floor();
                floor_left = FLOOR_FRAMES;
            } else if (stage == TILES_READY) {
                send(0, TITLE_TILES + (uint16_t)HALF_FIRST * 16, TURN_TILES, SCENE->tile_count);
                stage = TILES_SENT;
            } else if (rays_waiting) {
                step = title_ray == RAY_STEPS - 1 ? 0 : title_ray + 1;
                send_rays(step, rays_waiting);
                if (!--rays_waiting) title_ray = step;
            } else if (!tone_left) {
                if (++title_tone == TONE_STEPS) title_tone = 0;
                set_colours();
                set_bkg_palette(0, 8, colours);
                tone_left = TONE_FRAMES;
            }
        }
        if (!--press_left) {
            title_press = !title_press;
            press_left = title_press ? PRESS_ON : PRESS_OFF;
            set_colours();
        }
        if (!--ray_left) {
            rays_waiting = 2;
            ray_left = RAY_FRAMES;
        }
        read_keys();
        if (scene_left) scene_left--;
        if (floor_left) floor_left--;
        if (tone_left) tone_left--;
        if (stage == IDLE && scene_left < 5) {
            fetch_scene(next);
            stage = TILES_READY;
        } else if (stage == TILES_SENT) {
            make_map();
            stage = READY;
        }
    } while (!(pressed & J_START));

    play_music(0);
    play(SOUND_START);
    busy = 1;                           /* until the game is ready */
    vsync();
    set_interrupts(VBL_IFLAG);
    remove_LCD(change_band);
    add_LCD(change_text);               /* for later: see main.c */
    LCDC_REG &= ~LCDCF_OBJON;
    set_bkg_palette(0, 8, dark);
    pressed = released = 0;
    return keys & J_SELECT;
}
