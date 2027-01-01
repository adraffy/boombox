#ifndef SOUND_H
#define SOUND_H
#include <stdint.h>

/* In the same order as in sound.c. scripts/sounds.ts and the playtest read these names. */
enum {
    SOUND_NONE,
    SOUND_MOVE, SOUND_OPEN, SOUND_OPEN_MANY, SOUND_FLAG, SOUND_UNFLAG, SOUND_NO, SOUND_HIDE, SOUND_SHOW, SOUND_TURN,
    SOUND_TICK, SOUND_HURRY, SOUND_HIT, SOUND_BLINK, SOUND_BOOM, SOUND_POP,
    /* Only another of these can cut one of these short. */
    SOUND_START, SOUND_BACK, SOUND_NEXT, SOUND_SOLVED, SOUND_BEST, SOUND_WORLD, SOUND_END,
    SOUNDS
};
#define FIRST_TUNE SOUND_START

extern volatile uint8_t sound_next;     /* the one to start at the next frame */
extern uint8_t sound_now, sound_left;   /* the one that is playing, and for how many frames until its next note */
#define play(n) (sound_next = (n))      /* from any bank */

void sound_init(void);                  /* swap in CODE_BANK before calling these two */
void next_notes(void);
void sound_tick(void);                  /* far.c */
extern uint8_t sound_hold;              /* 0, or one of these. HELD_UP if there is a frame to catch up with */
enum { HOLDING = 1, HELD_UP };
#endif
