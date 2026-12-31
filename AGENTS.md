# AGENTS.md

Notes for coding agents working on Boombox. User-facing docs are in [README.md](README.md).

Boombox is minesweeper on the outside of shapes made of blocks, for the Game Boy Color. It is C and a little assembly, built with GBDK. The shapes, pictures and tables are made by TypeScript, run with Bun.

## Commands

```sh
tools/setup.sh                                # once: downloads GBDK 4.6.0 (Mac or Linux)
make                                          # builds build/boombox.gbc
make test                                     # every test, in an emulator (about 2 minutes)
make check                                    # checks the types. Building doesn't
TEST_ONLY=0 bun scripts/playtest.ts           # one test, by its place in the list
bun scripts/still.ts 1046 18 16 0,2 stairs    # draws a board without running the game
```

Run `make test` and `make check` before calling work done, and look at the screenshots in `build/shots/`.

GitHub builds and tests every push (`.github/workflows/build.yml`). Pushing a tag like `v1.0` publishes a release with `boombox.gbc`, so only do that when the user asks.

## The real console

- **`make cart` erases the cartridge, and there is no way to back it up.** Never run it unless the user asked for that write.
- `cartboy build/boombox.gbc --try` writes nothing, but it restarts the console. Someone may be playing, so ask first.

## Layout

```
scripts/model.ts      levels, colours, pictures, which cells touch, turns, and what the screen should look like
scripts/convert.ts    turns model.ts into build/art.c, build/art.h and build/banks.bin
scripts/addbanks.ts   puts banks.bin in the finished game. Compiling that much data would take minutes
scripts/playtest.ts   the tests
scripts/still.ts      draws one board to build/shots/
scripts/emulator.ts   runs the game for the tests
src/main.c            the rules, the controls and drawing a still shape
src/turn.c            the turn animation, with turn_asm.s
src/draw_asm.s        fills in the tile map
src/burst.c           the shape coming apart when you hit a mine, with burst_asm.s
src/sound.c           sound effects
tools/player/         the emulator, and a page to play in a browser. Not ours: see the licenses there
```

## How it works

- A **pose** is a way a shape can stand. The cube has one and the stairs have twelve. A **slot** is a place in a pose, and `view[slot]` is the cell there. Turning changes the pose and the view, never the cells.
- `draw()` in `model.ts` says what every pixel should be, and the tests compare the emulator's screen with it. A change to how the game looks has to be made in both `model.ts` and `src/`.
- Turning shows three ready-made pictures. Turning back plays them the other way round.
- Backgrounds are in `BACKDROPS`: up to four tiles and a rule for where they go. They use the colours of the top of the shape, so they change when it turns.
- When you hit a mine, the others blink twice and the shape bursts into its blocks. The game works this out as it goes, with no ready-made pictures: blocks move by whole blocks, so every 8x8 square is two halves and each half shows one side of one block. There is a tile for every pair. See the top of `burst.c`.
- After a loss the colours are those of embers, which slowly dim and brighten, and there are rays in place of the level's background. `tinted()` in `model.ts` and `tint()` in `main.c` have to do the same sums.
- To add a level, add a line to `SHAPES`. Shapes have to fit in 4x4x4 blocks and have at most 96 cells. No count can reach 10, because there is no picture for it.

## Limits to watch

- Each 8x8 square has four colours, from one of eight background palettes. All eight are used. `convert.ts` stops if a square doesn't fit one.
- Tiles are full. The squares round a shape, where the background meets it, take turns in the last 20 places: each pose sends its own when the shape stops there. `convert.ts` stops with "too many tiles" and says how many each part needs. Stars and dots need the fewest.
- The tiles of the rays go over some that a lost game never shows: lit cells, and dots for hidden numbers. The next game puts them back, with one dark frame. `convert.ts` finds those tiles and says how much room there is.
- 40 sprites, and only ten on a line. Whatever matters most goes first.
- All code has to be in the first 16 KB, since the rest is swapped in and out. `addbanks.ts` checks.
- A drawing may take two frames at most, and a turn 15. The tests check both.
- Sprites, map and colours have to change in the same frame. Use `release_sprites()`, not `vsync()`, when new sprites are waiting.
- The tests find variables by name, so ones they read can't be `static`.
