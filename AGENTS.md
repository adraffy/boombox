# AGENTS.md

Notes for coding agents working on Boombox. User-facing docs are in [README.md](README.md).

Boombox is minesweeper on the outside of shapes made of blocks, for the Game Boy Color. It is C and a little assembly, built with GBDK. The shapes, pictures and tables are made by TypeScript, run with Bun.

## Commands

```sh
tools/setup.sh                                # once: downloads GBDK 4.6.0 (Mac or Linux)
make                                          # builds build/boombox.gbc
make test                                     # every test, in an emulator (about a minute and a half)
make check                                    # checks the types. Building doesn't
TEST_ONLY=0 bun scripts/playtest.ts           # one test, by its place in the list. TEST_TIMES=1 says how long each takes
bun scripts/still.ts 1046 18 16 0,2 stairs    # draws a board without running the game
bun scripts/sounds.ts                         # makes build/sounds.html, a page to hear every sound
```

Run `make test` and `make check` before calling work done, and look at the screenshots in `build/shots/`.

Keep a copy of every picture and GIF you make for the user in `samples/`, with the date and time first in its name. Git ignores that folder.

GitHub builds and tests every push (`.github/workflows/build.yml`). Pushing a tag like `v0.2` publishes a release with `boombox.gbc`, so only do that when the user asks.

Versions are only in the tags. They are `v0.1`, `v0.2` and so on for dev releases, `v0.2.1` for one that only fixes something, and `v1.0` when the user says the game is finished. The title shows it in the corner, with a + for a build of anything after the tag: the Makefile puts it in `build/version.txt`. The tag's message is the release's notes, for players:

```sh
git tag -a v0.2 --cleanup=whitespace -F notes.md && git push origin v0.2
```

GitHub's file is not the same as one built on a Mac, since the compiler there writes the same code a little differently. The tests run on both.

## The real console

- **`make cart` erases the cartridge, and there is no way to back it up.** Never run it unless the user asked for that write.
- `cartboy build/boombox.gbc --try` writes nothing, but it restarts the console. Someone may be playing, so ask first.

## Layout

```
scripts/model.ts      shapes, levels, colours, pictures, which cells touch, turns, and what the screen should look like
scripts/cheer.ts      the screens after a world and at the end, with their fireworks
scripts/map.ts        the map, where you pick a world
scripts/page.ts       the page of each world, where you pick a level
scripts/music.ts      the tunes, written as notes, and how they become what the game plays
scripts/title.ts      the title screen: its letters, rays, floor and colours, and the games the computer plays on it
scripts/convert.ts    turns model.ts into build/art.c, build/art1.c, build/art.h and build/banks.bin
scripts/titledata.ts  the same for title.ts
scripts/addbanks.ts   puts banks.bin in the finished game. Compiling that much data would take minutes
scripts/playtest.ts   the tests
scripts/still.ts      draws one board to build/shots/
scripts/sounds.ts     records every sound from the game, and makes a page to hear them
scripts/emulator.ts   runs the game for the tests
src/main.c            the controls and drawing a still shape
src/rules.c           the rules, best times, and which level is next
src/words.c           the line of text at the bottom
src/win.c             the banner after a win
src/cheer.c           shows the screens after a world and at the end
src/map.c             shows the map and the pages
src/turn.c            the turn animation, with turn_asm.s
src/draw_asm.s        fills in the tile map
src/burst.c           the shape coming apart when you hit a mine, with burst_asm.s
src/text_asm.s        gives the text its own colour after a loss
src/title.c           shows the title, with title_asm.s
src/debug.c           the debug menu
src/far.c             copies things from other banks for the files in the second bank: rules, words, win, cheer, map, title, debug and sound. Also plays the music and the sounds, once a frame
src/sound.c           the notes of every sound effect
tools/player/         the emulator, and a page to play in a browser. Not ours: see the licenses there
```

## How it works

- A **pose** is a way a shape can stand. The cube has one and the stairs have twelve. A **slot** is a place in a pose, and `view[slot]` is the cell there. Turning changes the pose and the view, never the cells.
- `draw()` in `model.ts` says what every pixel should be, and the tests compare the emulator's screen with it. A change to how the game looks has to be made in both `model.ts` and `src/`.
- Turning shows three ready-made pictures. Turning back plays them the other way round.
- Backgrounds are in `BACKDROPS`: up to four tiles and a rule for where they go. They use the colours of the top of the shape, so they change when it turns.
- `LEVELS` puts the shapes in worlds, each with a theme (its colours) and a background. A level with number 0 is a bonus: it comes `after` a level of its world, a different one in each and never the first, it has a `time` to count down from, and you get one go at it. `convert.ts` makes a `theme_t` for each theme, and the game copies the one it needs to `theme`.
- The map has a row for each world, and the cursor picks one. All worlds can be started. A or START opens the page of that world, with its six shapes, your times and a star for the bonus level, and there you pick a level. The star is between the two levels it comes between, and it is grey, with no name, until you solve the one before it. Each level opens the next one, and the bonus level holds nothing up. `isOpen` in `model.ts` and `is_open` in `map.c` say which are open. The debug menu can go to any of them.
- Between levels the page comes up by itself: what you just opened lights up, the cursor goes there, and it starts. A or START skips that, and the D-pad stops it so that you can pick another. After the last level of a world it is the map instead. Trying again after a loss goes straight to the game.
- The map and the pages borrow the video memory of the turning pictures, so the game's tiles stay, and they are drawn on the hidden screen like a level. Going from one to the other takes a few dark frames. `PAGE_SPOTS` and `PAGE_WAYS` in `page.ts` say where each level is and where the D-pad goes from there.
- A sound is a list of notes in `sound.c`, and `play(SOUND_...)` starts one from anywhere. Short tunes (`FIRST_TUNE` and after) use channel 2 as well as 1, and the music leaves out its notes there until they are over. Only another tune can cut a tune short. The tests check that everything you do makes the right sound, and that each one stops.
- The music is in `TUNES` in `music.ts`: one for the title, and then one for each world. `play_music` starts one, or goes on if it is already playing, so it keeps going from the map to the page and into the game. It stops when a game is over, and the next one starts it again. The title's tune has all four channels, and the others only 2 and 3. A tune is a list of registers to write and how many frames to wait, so the game does not know about notes: see `tuneBytes`. The user picked the tune of the title, and is still trying the others.
- The arrows in the bottom-right corner show which way the D-pad moves the cursor, since that depends on the side it is on: see `ARROW_WAYS`. They are five sprites, they stay during a turn, and they go when the game is over. They come last, and are left out if there is no room for all five.
- `WORLD` is above the level's name only until the first press. The user thought it could be noisy during a game. It takes turns in the same tiles with the small `HIDDEN`, which only shows during one.
- The flags left and the clock are in the corners, a pixel lower than other text so that they don't touch the edge. Most of their digits are others turned over, so they need only three tiles more: see `HIGH_DIGITS` in `model.ts` before changing the font.
- Best times (`best`) are only in memory, so they go when the console is turned off. Leaving the debug menu clears them too.
- After a win every cell looks covered again, so the colours come back. A banner comes in from the right, waits, and goes up to the top, where it turns into SOLVED!, and the mines become stars. Gold rays come with them, in place of the level's background. Any button skips it. When nothing is pressed for four seconds, the shape starts to turn by itself, without a sound (`idle` in `main.c`), and the text at the bottom stays there during a turn (`keep_bottom`). The banner is the hardware's window (`win.c`), and its squares are the first rows of the hidden screen. A new best time adds BEST! and makes the text gold.
- SOLVED! uses the last background palette, which a win has no other use for since nothing is red then. `convert.ts` checks that.
- The cursor is yellow on a covered cell, white on an open one, and grey on a hole.
- When the last unsolved level of a world is solved, `show_cheer` shows its times. It uses all of video memory, so `load_tiles` puts the game's back. The fireworks are a film of sprites that `cheer.ts` makes.
- When you hit a mine, the others blink twice and the shape bursts into its blocks. The game works this out as it goes, with no ready-made pictures: blocks move by whole blocks, so every 8x8 square is two halves and each half shows one side of one block. There is a tile for every pair. See the top of `burst.c`.
- After a loss the colours are those of embers, which slowly dim and brighten, and there are rays in place of the level's background. `tinted()` in `model.ts` and `tint()` in `main.c` have to do the same sums. The lines of text go from yellow to red with them. The 1s are drawn with the same colour as the text, so `change_text` (`text_asm.s`) swaps it between the text and the shape as the screen is drawn. The same goes for the gold text after a new best time.
- The title is a film. `title.ts` plays the computer's games when you build, and `title.c` only shows the scenes. The rays and the floor move by changing what is on their tiles. All of it behind the cube has the same three colours, and an interrupt swaps two of them part way down the screen.
- The debug menu: hold SELECT and press START on the title. It is one line at the bottom, with the level it makes above it. Its arrows are sprites, since there is no room for more letters. Up and down pick a setting (LEVEL, SHAPE, BG, COLOUR or MINES), left and right change it, and A or START plays. Changing the shape, background or colours makes it no level at all: it has no name or best time, and START deals it again. MINES can be NORMAL, ALL or ONE, for a quick loss or win. SELECT picks everything but the mines at random, and B goes back to the title. SELECT and START together come back to the menu. Backgrounds that need too many tiles round a shape are left out.
- To add a level, add its shape's name to a world in `WORLD_LIST`. The map and the screen after a world have room for six in each. For a new shape, add one to `SHAPES`, before `MINI`, which is also the title's cube. Shapes have to fit in 4x4x4 blocks and have at most 96 cells, and one that is an odd number of blocks wide needs `odd`. No count can reach 10, because there is no picture for it. A new pattern of holes takes a few bytes. Check that it does not cut cells off from the rest, since those need a guess.

## Limits to watch

- Each 8x8 square has four colours, from one of eight background palettes. All eight are used. `convert.ts` stops if a square doesn't fit one.
- Tiles are full. The squares round a shape, where the background meets it, take turns in the last 17 places, and any of the four for a background's own tiles that it doesn't use: each pose sends its own when the shape stops there. `convert.ts` stops with "too many tiles" and says how many each part needs. Stars and dots need the fewest.
- The tiles of the rays, of text that only a lost game shows (`LOST_ONLY`), and of SOLVED! go over some that a game that is over never shows: lit cells, and dots for hidden numbers. A win needs all 76 places there, and one of the leaning digits' after them. It has no digits, so the rest of its tiles go over those (`LOW_FIRST`). `spare_for` says whose are there. The next game puts them back, with one dark frame. `convert.ts` finds those tiles and says how much room there is.
- The rays have the colour of the open cells on the top (`Rt`), which a win has no other use for but holes.
- 40 sprites, and only ten on a line. Whatever matters most goes first.
- There are two places for code: the first 16 KB, which is always there, and bank 1 (`#pragma bank 1`), which goes away while another bank is swapped in. Code in bank 1 can call the first, but not anything there that swaps banks, except through `far.c`. The first is the fuller of the two, so put new code in bank 1 if you can. `make` says how much room each has.
- The cartridge has 128 banks, and four are left. The user wants room kept for more music. `make` lists what takes the space: nearly all of it is turning pictures, about 40 KB for each way a shape can look. There are about 210 KB more in the gaps at the ends of banks. Only the music goes there so far: `store` in `convert.ts` only looks in the last few banks. `SLIVER` in `model.ts` trades how good the turns look for space.
- A drawing may take two frames at most, and a turn 15. The tests check both.
- Everything that changes the screen has to be sent before its first line is drawn, or a real console may ignore it. `line_done` is where the screen had got to, and the tests check it. The music and the sounds wait for that: use `next_frame()` in place of `vsync()` before you send something, and `read_keys()` or `play_due()` after it. A loss has the most to send, with little time to spare.
- `send()` is the hardware's copy, and it needs data that starts at a multiple of 16. Tables in the C files don't, unless by luck: use `set_sprite_data` for those.
- Sprites, map and colours have to change in the same frame. Use `release_sprites()`, not `vsync()`, when new sprites are waiting.
- The tests find variables by name, so ones they read can't be `static`.
