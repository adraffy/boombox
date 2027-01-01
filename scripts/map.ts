// The map, where you pick a world: a row for each, with a square for each level and a star for the bonus level. drawMap says what every pixel
// should be, and mapData turns it into data for convert.ts. The game fills in what you have solved, and the two lines at the bottom.
import * as model from './model.ts';
import { levelsOf, small } from './cheer.ts';
import type { Colour } from './model.ts';
import { D, FONT, H, LEVELS, SHAPES, THEMES, W, WORLDS } from './model.ts';

const THEME = THEMES.findIndex((t) => t.name === 'SPACE'), ICONS = ['CROSS', 'TEMPLE', 'WINDOW', 'PEAK', 'GATES']; // a shape from each world
export const MAP_LINES = 16; // the row of the first line of text

/* ---- Where things are ----
 * The levels of the first world go to the right, those of the next one to the left, and so on. */
export const SPOTS: { col: number; row: number }[] = LEVELS.map(({ world }, i) => {
  const col = 6 + (i - LEVELS.findIndex((l) => l.world === world)) * 2;
  return { col: world % 2 ? 19 - col : col, row: 2 + world * 3 };
});
// The middle of the shape of each world, which the cursor goes round, and how far its corners are from there.
export const WORLD_SPOTS: [x: number, y: number][] = Array.from({ length: WORLDS }, (_, w) => [w % 2 ? 136 : 24, 17 + w * 24]), WORLD_SIZE = 15;

/* ---- What stays ---- */
const DIM = ['dim', 'mid', 'n1'], MARKED = ['n8', 'star', 'n1']; // the last colour is also the text's, which has the tiles of the game's
const TRAIL = '........ ........ ........ .##..##. .##..##. ........ ........ ........';
// What the game puts at a spot: a level that is not open yet, one that is, and one you have solved. Then the same for a bonus level.
const STAR = model.BONUS_STAR;
export const MARKS = [['n8', '........ ........ ........ ..###... ..###... ..###...'], ['n1', '........ ........ .#####.. .#...#.. .#...#.. .#...#.. .#####..'], ['star', '........ ........ .#####.. .#####.. .#####.. .#####.. .#####..'], ['n8', STAR], ['n1', STAR], ['star', STAR]];
let still: { bg: string[][]; palettes: string[][] };
function stillMap() {
  return (still ??= (() => {
    const bg = Array.from({ length: H }, () => Array<string>(W).fill(D)), { tiles, at } = model.BACKDROPS.stars, used: number[] = [];
    const square = (art: string, tx: number, ty: number, ink: (c: string) => string) => art.split(' ').forEach((r, v) => [...r].forEach((c, u) => { if (c !== '.') bg[ty * 8 + v][tx * 8 + u] = ink(c); }));
    for (let w = 0; w < WORLDS; w++) {
      const level = LEVELS.findIndex((l) => l.world === w && SHAPES[l.shape].name === ICONS[w]);
      small(bg, level, ...WORLD_SPOTS[w], 5);
      used.push(LEVELS[level].theme);
    }
    SPOTS.forEach((s, i) => { const next = SPOTS[i + 1]; if (next?.row === s.row) square(TRAIL, (s.col + next.col) / 2, s.row, () => 'n8'); });
    const isFree = (tx: number, ty: number) => ty < MAP_LINES && !SPOTS.some((s) => s.col === tx && s.row === ty) && bg.slice(ty * 8, ty * 8 + 8).every((r) => r.slice(tx * 8, tx * 8 + 8).every((c) => c === D));
    for (let ty = 0; ty < H / 8; ty++) for (let tx = 0; tx < W / 8; tx++) { const t = at(tx, ty); if (t && isFree(tx, ty)) square(tiles[t - 1], tx, ty, (c) => DIM['o+#'.indexOf(c)]); }
    return { bg, palettes: [[D, ...MARKED], [D, ...DIM], ...used.map((t) => [D, `${t}t`, `${t}l`, `${t}r`])] };
  })());
}
function inkOf(name: string): Colour {
  const { back, text } = THEMES[THEME], side = 'tlr'.indexOf(name[1]);
  if (name === 'dim' || name === 'mid') return back.map((v, i) => Math.round(v + (text[i] - v) * (name === 'dim' ? 0.22 : 0.5)));
  return /^\d[tlr]$/.test(name) ? model.faceColour(side, side, false, +name[0]) : model.colourOf(name, [], THEME);
}

/* ---- What changes ----
 * The cursor is four corners round a shape. at is where its middle is, since it slides. */
export interface MapNow { world: number; at: [x: number, y: number]; wide: boolean; best: (number | null)[] }
export const CORNER = '####.... ####.... ##...... ##...... ........ ........ ........ ........';
// Draws the corners that far from a point.
export function drawCorners(px: string[][], x: number, y: number, far: number, ink: string) {
  for (const k of [0, 1, 2, 3]) CORNER.split(' ').forEach((r, v) => [...r].forEach((c, u) => { const at = [k & 1 ? x + far - 1 - u : x - far + u, k & 2 ? y + far - 1 - v : y - far + v]; if (c === '#' && px[at[1]]?.[at[0]] !== undefined) px[at[1]][at[0]] = ink; }));
}
export function linesOf(world: number, best: (number | null)[]): string[] {
  const ids = levelsOf(world), name = THEMES[LEVELS[ids[0]].theme].name;
  return [`WORLD ${world + 1}`.padEnd(18 - name.length) + name, `${ids.filter((i) => best[i] !== null).length} OF ${ids.length} SOLVED`];
}
export function drawMap({ world, at: [x, y], wide, best }: MapNow): Colour[] {
  const px = stillMap().bg.map((r) => [...r]);
  SPOTS.forEach((s, i) => { const [ink, art] = MARKS[(LEVELS[i].number ? 0 : 3) + (best[i] !== null ? 2 : +model.isOpen(i, best))]; art.split(' ').forEach((r, v) => [...r].forEach((c, u) => { if (c === '#') px[s.row * 8 + v][s.col * 8 + u] = ink; })); });
  linesOf(world, best).forEach((line, k) => [...line].forEach((ch, n) => FONT[ch]?.split(' ').forEach((r, v) => [...r].forEach((c, u) => { if (c === '#') px[(MAP_LINES + k) * 8 + v][(1 + n) * 8 + u + model.letterX(ch)] = k ? 'star' : 'n1'; }))));
  drawCorners(px, x, y, WORLD_SIZE + +wide, 'n1');
  const colours: Record<string, Colour> = {};
  return px.flat().map((c) => (colours[c] ??= inkOf(c)));
}

/* ---- Data ----
 * The tiles go where the turning pictures do, so the game's own stay, letters and all. */
interface Tools { store(data: number[], align?: number): { bank: number; at: number }; bytes(rows: number[][]): number[]; rgb(c: Colour): number }
export const MAP_FIRST = 128, MARK_FIRST = MAP_FIRST + 1; // in bank 1: an empty one, and then the marks
export function mapData({ store, bytes, rgb }: Tools) {
  const { bg, palettes } = stillMap(), number = (art: string, k: number) => [...art.split(' ').join('')].map((c) => (c === '#' ? k : 0));
  const tiles = [Array<number>(64).fill(0), ...MARKS.map(([ink, art]) => number(art, MARKED.indexOf(ink) + 1))], known = new Map([[tiles[0].join(''), 0]]);
  const map = Array.from({ length: 18 * 32 }, (_, i) => {
    const tx = i % 32, ty = i >> 5;
    if (ty >= MAP_LINES) return { tile: 0, attr: ty === MAP_LINES ? 0 : 7 };
    const names = tx < 20 ? bg.slice(ty * 8, ty * 8 + 8).flatMap((r) => r.slice(tx * 8, tx * 8 + 8)) : [D], palette = palettes.findIndex((p) => names.every((c) => p.includes(c)));
    if (palette < 0) throw new Error(`square ${tx},${ty} of the map has too many colours: ${[...new Set(names)]}`);
    const art = tx < 20 ? names.map((c) => palettes[palette].indexOf(c)) : tiles[0], key = art.join('');
    if (!known.has(key)) known.set(key, tiles.push(art) - 1);
    return { tile: MAP_FIRST + known.get(key)!, attr: 8 | (SPOTS.some((s) => s.col === tx && s.row === ty) ? 0 : palette) };
  });
  if (tiles.length > 128 || palettes.length > 7) throw new Error('the map has too many tiles or colours');
  console.log(`map: ${tiles.length} tiles`);
  const rows = (t: number[]) => Array.from({ length: 8 }, (_, y) => t.slice(y * 8, y * 8 + 8)), all: string[][] = [...palettes, ...Array(7 - palettes.length).fill([D]), [D, 'star', 'star', 'star']]; // the last is for the second line
  return { count: tiles.length, map: store([...map.map((t) => t.tile), ...map.map((t) => t.attr)]), tiles: store(tiles.flatMap((t) => bytes(rows(t))), 16),
    colours: Array.from({ length: 32 }, (_, i) => rgb(inkOf(all[i >> 2]?.[i & 3] ?? D))), corner: bytes(rows(number(CORNER, 3))) };
}
