# Boombox

Minesweeper on the outside of a box you can turn, for the Game Boy Color.

![Nine screens from the game: cubes, stairs and other shapes, holes, a loss and a win](images/screens.png)

## Install

Download `boombox.gbc` from the [latest release](https://github.com/adraffy/boombox/releases/latest). To put it on the rewritable cartridge in a ModRetro Chromatic, use [cartboy](https://github.com/adraffy/cartboy):

```bash
cartboy boombox.gbc
```

That erases what is on the cartridge. Add `--try` to play it without writing anything. The file also runs in Game Boy Color emulators.

## Controls

| Button | What it does |
|---|---|
| D-pad | Moves the cursor. Walking off an edge turns the box |
| A | Opens a cell. On a number with enough flags round it, opens the rest |
| B | Puts up a flag, or takes it down |
| B + D-pad | Turns the box |
| Select | Shows only the numbers next to the cursor |
| Start | Next level, before the first cell. With B, the one before. After a win or a loss, deals again |

The first cell is always safe. Numbers count mines round the corner too, and `+2 HIDDEN` means two of the cells touching the cursor's are out of sight. Cells that look like dents are holes, and don't count.

There are 17 levels: cubes, stairs, a jack, a temple and more.

## Build

On a Mac or Linux with Node 22 or later, run `tools/setup.sh` once, then `make`. `make play` runs it in a browser, and `make test` plays it automatically.

## License

[MIT](LICENSE). The emulator in `tools/player` is [binjgb](https://github.com/binji/binjgb), with page code from [GB Studio](https://github.com/chrismaltby/gb-studio). Both are MIT, and their licenses are in that folder.
