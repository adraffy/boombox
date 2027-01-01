/* For code in CODE_BANK, which goes away while another bank is swapped in. These get what it needs from there, and come back. */
#include "game.h"
#include "sound.h"

void far_copy(uint8_t bank, void *to, const void *from, uint16_t n) {
    SWITCH_ROM(bank);
    memcpy(to, from, n);
    SWITCH_ROM(CODE_BANK);
}

void far_send(uint8_t rom_bank, uint8_t bank, uint8_t *to, const uint8_t *from, uint8_t blocks) {
    SWITCH_ROM(rom_bank);
    send(bank, to, from, blocks);
    SWITCH_ROM(CODE_BANK);
}

void far_tiles(uint8_t bank, const uint8_t **list, uint8_t n) {
    uint8_t *to = TURN_TILES;
    SWITCH_ROM(bank);
    for (; n; n--, to += 16) memcpy(to, *list++, 16);
    SWITCH_ROM(CODE_BANK);
}

/* The music: see music.ts for what these bytes are. play_music (sound.c) sets all of it. */
volatile uint8_t music_now;
uint8_t music_wait, music_bank;
const uint8_t *music_at, *music_loop;

/* A frame of the music and the sounds, whatever bank is there. */
static void play_frame(void) {
    uint8_t old = CURRENT_BANK, b;
    const uint8_t *from;
    if (music_now && !--music_wait) {
        from = music_at;
        SWITCH_ROM(music_bank);
        while (!((b = *from++) & 0x80)) {
            if (!b) from = music_loop;
            else if (b < 0x1A && sound_now >= FIRST_TUNE) from++;       /* a short tune has channels 1 and 2 until it ends */
            else *(volatile uint8_t *)(0xFF00 | b) = *from++;
        }
        music_wait = b & 0x7F;
        music_at = from;
    }
    if (sound_next || (sound_left && !--sound_left)) {
        SWITCH_ROM(CODE_BANK);
        next_notes();
    }
    SWITCH_ROM(old);
}

/* There is little time between two frames, and drawing needs it. So what there is to play waits until everything is sent: read_keys calls
 * play_due then. next_frame and release_sprites set sound_hold for that. If a drawing takes long and nothing is sent, sound_tick plays it a
 * frame late, which nobody hears. */
volatile uint8_t sound_hold;
static volatile uint8_t sound_due;      /* how many frames there are to play */
void sound_tick(void) {
    if (sound_due && !sound_hold) play_frame();
    else sound_due++;
}

void play_due(void) {
    sound_hold = 1;                     /* so that sound_tick leaves play_frame alone */
    while (sound_due) {
        sound_due--;
        play_frame();
    }
    sound_hold = 0;
}

/* Use this in place of vsync() to send something. */
void next_frame(void) {
    sound_hold = 1;
    vsync();
}
