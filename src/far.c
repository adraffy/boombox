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

/* Once a frame, as soon as the screen is drawn, whatever bank is there. Some drawings need all the time there is between frames, so
 * release_sprites holds this up, and read_keys lets it go on as soon as everything is sent. */
uint8_t sound_hold;
void sound_tick(void) {
    uint8_t old;
    if (sound_hold) {
        sound_hold = HELD_UP;
        return;
    }
    if (!sound_next && (!sound_left || --sound_left)) return;
    old = CURRENT_BANK;
    SWITCH_ROM(CODE_BANK);
    next_notes();
    SWITCH_ROM(old);
}
