# Boombox

Minesweeper on the outside of a box you can turn, for the Game Boy Color.

![Nine screens from the game: cubes and other shapes, holes, a loss, a win and the map](images/screens.png)

## Install

Download `boombox.gbc` from the [latest release](https://github.com/adraffy/boombox/releases/latest). To put it on the rewritable cartridge in a ModRetro Chromatic, use [cartboy](https://github.com/adraffy/cartboy):

```bash
cartboy boombox.gbc
```

That erases what is on the cartridge. Add `--try` to play it without writing anything. The file also runs in Game Boy Color emulators.

## Controls

| Button | What it does |
|:---:|---|
| <img src="images/buttons/dpad.png" alt="D-pad" height="30" align="absmiddle"> | Moves the cursor, the way the arrows in the corner show. Walking off an edge rotates the level |
| <img src="images/buttons/a.png" alt="A" height="24" align="absmiddle"> | Opens a cell. On a number with enough flags round it, opens the rest |
| <img src="images/buttons/b.png" alt="B" height="24" align="absmiddle"> | Puts up a flag, or takes it down |
| <img src="images/buttons/b-dpad.png" alt="B + D-pad" height="30" align="absmiddle"> | Rotates the level |
| <img src="images/buttons/select.png" alt="Select" height="24" align="absmiddle"> | Shows only the numbers next to the cursor, until you press it again or start a new game. After a win or a loss, goes to the list of levels |
| <img src="images/buttons/start.png" alt="Start" height="24" align="absmiddle"> | Goes to the next level after a win, and tries again after a loss. Before the first cell it goes to the list of levels, and with Select it does that at any time. There, B goes to the map |

The first cell is always safe. Numbers count mines round the corner too, and `+2 HIDDEN` means two of the cells touching the cursor's are out of sight. Cells that look like dents are holes, and don't count.

There are 30 levels in five worlds, from a tiny cube to shapes full of holes. Any world can be started from the map, and solving a level opens the next one. The game remembers what you solved and your best times until you turn it off. Somewhere in each world but the last is a bonus level, where the clock counts down and you get one try. It's only a star on the map until you get there.

To try any level, shape, background or colours, hold Select and press Start on the title. That opens a debug menu.

## Build

On a Mac or Linux with [Bun](https://bun.sh), run `tools/setup.sh` once, then `make`. `make play` runs it in a browser, and `make test` plays it automatically.

## License

[MIT](LICENSE). The emulator in `tools/player` is [binjgb](https://github.com/binji/binjgb), with page code from [GB Studio](https://github.com/chrismaltby/gb-studio). Both are MIT, and their licenses are in that folder.
