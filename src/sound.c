/* Sound effects only. Beeps use channel 1, noise uses channel 4. */
#include <gb/gb.h>
#include "sound.h"

void sound_init(void) {
    NR52_REG = 0x80;
    NR51_REG = 0xFF;
    NR50_REG = 0x55;
}

/* Pitch is 2048 - 131072 / frequency. */
static void beep(uint16_t pitch, uint8_t envelope, uint8_t sweep) {
    NR10_REG = sweep;
    NR11_REG = 0x80;
    NR12_REG = envelope;
    NR13_REG = (uint8_t)pitch;
    NR14_REG = 0x80 | (uint8_t)(pitch >> 8);
}

static void noise(uint8_t envelope, uint8_t tone) {
    NR41_REG = 0x00;
    NR42_REG = envelope;
    NR43_REG = tone;
    NR44_REG = 0x80;
}

void sfx_open(void) { beep(1798, 0x71, 0x00); }
void sfx_flag(void) { beep(1899, 0x81, 0x15); }
void sfx_turn(void) { noise(0x51, 0x42); }
void sfx_boom(void) { noise(0xF5, 0x64); beep(1200, 0xC3, 0x2D); }
void sfx_blast(void) { noise(0xC3, 0x55); }
void sfx_won(void)  { beep(1849, 0xA4, 0x24); }
void sfx_tick(void) { beep(1923, 0x41, 0x00); }
void sfx_pop(void)  { noise(0x62, 0x46); }
