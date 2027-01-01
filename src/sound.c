/* Sound effects. Each is a list of notes, and sound_tick (far.c) plays them, once a frame. Channel 1 has the beeps and channel 4 the noise.
 * Only tunes use channel 2 too. Channels 2 and 3 are for the music, which music.ts makes. On the title it has all four.
 *
 * To hear them all: bun scripts/sounds.ts
 *
 * This file is in CODE_BANK. */
#pragma bank 1
#include <gb/gb.h>
#include "sound.h"
#include "art.h"

/* The playtest reads these. */
volatile uint8_t sound_next;
uint8_t sound_now, sound_left;
static const uint8_t *note;

/* A note is the address of a channel's registers, what goes in the five of them, and how many frames until the next note. With 0, that
 * one starts at the same time.
 * volume: the first digit is how loud it starts, and the second is how slowly it fades, up to 7, in 64ths of a second for each step.
 * slide: 0, or how the pitch changes. The first digit is how slowly, and the second is 1 to 7 to go up or 9 to 15 to go down. A smaller one
 * changes more.
 * grain: how fine the noise is. A bigger first digit is a deeper sound. */
#define PITCH(hz) (uint16_t)(2048 - 131072L / (hz))
#define SLIDE(slide, shape, volume, hz, wait) 0x10, slide, shape, volume, (uint8_t)PITCH(hz), 0x80 | (uint8_t)(PITCH(hz) >> 8), wait
#define BEEP(shape, volume, hz, wait) SLIDE(0, shape, volume, hz, wait)
#define UNDER(shape, volume, hz, wait) 0x15, 0, shape, volume, (uint8_t)PITCH(hz), 0x80 | (uint8_t)(PITCH(hz) >> 8), wait
#define NOISE(volume, grain, wait) 0x1F, 0, 0, volume, grain, 0x80, wait
#define END 0
enum { THIN = 0x00, BRIGHT = 0x40, ROUND = 0x80 };     /* the shape of the wave */
enum { C3 = 131, F3 = 175, G3 = 196, A3 = 220, C4 = 262, E4 = 330, F4 = 349, G4 = 392, A4 = 440, B4 = 494, C5 = 523, D5 = 587, E5 = 659, F5 = 698, G5 = 784, A5 = 880,
       B5 = 988, C6 = 1047, D6 = 1175, E6 = 1319, G6 = 1568, A6 = 1760, C7 = 2093 };
/* Two notes together, for the tunes. */
#define BOTH(volume, high, low, wait) UNDER(BRIGHT, (uint8_t)(volume - 0x30), low, 0), BEEP(ROUND, volume, high, wait)

static const uint8_t moved[] = { BEEP(ROUND, 0x31, C6, 2), END };
static const uint8_t opened[] = { BEEP(ROUND, 0x61, E5, 2), BEEP(ROUND, 0x71, B5, 4), END };
static const uint8_t opened_many[] = {
    BEEP(BRIGHT, 0x71, C5, 2), BEEP(BRIGHT, 0x71, E5, 2), BEEP(BRIGHT, 0x71, G5, 2), BEEP(BRIGHT, 0x71, C6, 2), BEEP(BRIGHT, 0x72, E6, 6), END
};
static const uint8_t flagged[] = { NOISE(0x41, 0x33, 0), BEEP(BRIGHT, 0x71, D5, 3), BEEP(BRIGHT, 0x72, A5, 5), END };
static const uint8_t unflagged[] = { BEEP(BRIGHT, 0x71, A5, 3), BEEP(BRIGHT, 0x62, D5, 5), END };
static const uint8_t refused[] = { BEEP(ROUND, 0x81, C3, 5), BEEP(ROUND, 0x81, C3, 6), END };
static const uint8_t hidden[] = { BEEP(THIN, 0x61, E6, 3), BEEP(THIN, 0x61, B5, 4), END };
static const uint8_t shown[] = { BEEP(THIN, 0x61, B5, 3), BEEP(THIN, 0x61, E6, 4), END };
/* A note for each picture of the turn. */
static const uint8_t turned[] = { BEEP(ROUND, 0x51, F3, 4), BEEP(ROUND, 0x51, A3, 4), BEEP(ROUND, 0x61, C4, 5), END };
static const uint8_t tick[] = { BEEP(THIN, 0x71, E6, 3), END };
static const uint8_t hurry[] = { BEEP(THIN, 0xA1, A6, 5), BEEP(THIN, 0xA1, A6, 5), END };
static const uint8_t hit[] = { NOISE(0xF2, 0x44, 0), SLIDE(0x1B, ROUND, 0xD2, A5, 14), END };
static const uint8_t blinked[] = { BEEP(THIN, 0xB2, B5, 8), END };
/* A crack, a thud and a long rumble. */
static const uint8_t boom[] = { NOISE(0xF1, 0x35, 3), SLIDE(0x2D, ROUND, 0xD3, 155, 0), NOISE(0xF3, 0x56, 7), NOISE(0xD7, 0x67, 60), END };
static const uint8_t popped[] = { NOISE(0x61, 0x34, 2), NOISE(0x53, 0x56, 12), END };

static const uint8_t started[] = { BEEP(BRIGHT, 0x81, C5, 3), BEEP(BRIGHT, 0x81, G5, 3), BEEP(BRIGHT, 0x92, C6, 4), END };
static const uint8_t went_back[] = { BEEP(BRIGHT, 0x81, G5, 3), BEEP(BRIGHT, 0x82, C5, 4), END };
static const uint8_t next_one[] = { BEEP(BRIGHT, 0x71, G5, 4), BEEP(BRIGHT, 0x83, D6, 6), END };
#define FANFARE BOTH(0xA2, C5, G4, 6), BOTH(0xA2, E5, C5, 6), BOTH(0xA2, G5, E5, 6), BOTH(0xA3, C6, G5, 12), BOTH(0xA2, G5, E5, 6)
static const uint8_t solved[] = { FANFARE, BOTH(0xB6, C6, G5, 40), END };
static const uint8_t solved_best[] = {
    FANFARE, BOTH(0xB4, C6, G5, 18),
    BEEP(BRIGHT, 0x91, E6, 4), BEEP(BRIGHT, 0x91, G6, 4), BEEP(BRIGHT, 0x91, C7, 4), BEEP(BRIGHT, 0x91, G6, 4), BEEP(BRIGHT, 0x94, C7, 24), END
};
static const uint8_t world_done[] = {
    BOTH(0xA2, G4, E4, 9), BOTH(0xA2, C5, G4, 9), BOTH(0xA2, E5, C5, 9), BOTH(0xA4, G5, E5, 18), BOTH(0xA2, E5, C5, 9), BOTH(0xA6, G5, E5, 36),
    BOTH(0xA2, A5, F5, 9), BOTH(0xA2, A5, F5, 9), BOTH(0xA2, B5, G5, 9), BOTH(0xA2, B5, G5, 9), BOTH(0xB7, C6, E5, 60), END
};
static const uint8_t the_end[] = {
    BOTH(0xA2, E5, C5, 10), BOTH(0xA2, G5, E5, 10), BOTH(0xA4, C6, G5, 20), BOTH(0xA2, B5, G5, 10), BOTH(0xA2, A5, F5, 10), BOTH(0xA5, G5, E5, 30),
    BOTH(0xA2, F5, D5, 10), BOTH(0xA2, A5, F5, 10), BOTH(0xA4, D6, A5, 20), BOTH(0xA2, C6, A5, 10), BOTH(0xA2, B5, G5, 10), BOTH(0xB6, C6, E5, 36),
    BEEP(BRIGHT, 0x91, C6, 5), BEEP(BRIGHT, 0x91, E6, 5), BEEP(BRIGHT, 0x91, G6, 5), BEEP(BRIGHT, 0x97, C7, 60), END
};
static const uint8_t * const sounds[SOUNDS] = {
    0, moved, opened, opened_many, flagged, unflagged, refused, hidden, shown, turned, tick, hurry, hit, blinked, boom, popped,
    started, went_back, next_one, solved, solved_best, world_done, the_end
};

void sound_init(void) {
    NR52_REG = 0x80;
    NR51_REG = 0xFF;
    NR50_REG = 0x55;
    add_VBL(sound_tick);
}

#define MUSIC_DELAY 30      /* frames, so that the sound that came with it is over */
void play_music(uint8_t n) BANKED {
    const far_t *it = tunes + n - 1;
    if (n == music_now) return;
    NR32_REG = 0;                                   /* the bass does not stop by itself */
    if (music_now == TITLE_TUNE) NR12_REG = 0x08, NR14_REG = 0x80;
    if (music_now && sound_now < FIRST_TUNE) NR22_REG = 0x08, NR24_REG = 0x80;
    music_now = 0;
    if (!n) return;
    music_bank = it->bank;
    music_at = it->at;
    music_loop = it->at + TUNE_START;
    music_wait = MUSIC_DELAY;
    music_now = n;
}

/* Starts a new sound, or goes on with the last one. This is between frames, when there is the least time, so it has to be quick. */
void next_notes(void) {
    uint8_t *to, n = sound_next;
    const uint8_t *from = note;
    if (n) {
        sound_next = 0;
        if (n >= FIRST_TUNE || sound_now < FIRST_TUNE) {
            sound_now = n;
            from = sounds[n];
        } else if (--sound_left) {
            return;
        }
    }
    do {
        n = *from++;
        if (!n) {
            sound_now = sound_left = 0;
            return;
        }
        to = (uint8_t *)(0xFF00 | n);
        *to++ = *from++;
        *to++ = *from++;
        *to++ = *from++;
        *to++ = *from++;
        *to = *from++;
        sound_left = *from++;
    } while (!sound_left);
    note = from;
}
