// The map: a path with a row for each world, a square for each level and a star for each bonus level. drawMap says what every pixel
// should be, and mapData turns it into data for convert.ts. The game fills in what you have solved, and the two lines at the bottom.
import * as model from './model.ts';
import { small } from './cheer.ts';
import type { Colour, Pixel, Sprite } from './model.ts';
import { D, FONT, H, LEVELS, SHAPES, THEMES, W, WORLDS } from './model.ts';

const THEME = THEMES.findIndex((t) => t.name === 'SPACE'), ICONS = ['CROSS', 'TEMPLE', 'WINDOW', 'PEAK', 'GATES']; // a shape from each world
export const MAP_LINES = 16; // the row of the first line of text

/* ---- Where levels are ----
 * The first world goes to the right, the next one to the left, and so on. */
export interface Spot { col: number; row: number; to: number[] } // to: the level that up, down, left and right go to, or this one
const spots: Spot[] = LEVELS.map(({ world }, i) => {
  const col = 6 + (i - LEVELS.findIndex((l) => l.world === world)) * 2;
  return { col: world % 2 ? 19 - col : col, row: 2 + world * 3, to: [] };
});
spots.forEach((s, i) => {
  const nearest = (row: number) => spots.reduce((b, o, k) => (o.row === row && (b < 0 || Math.abs(o.col - s.col) < Math.abs(spots[b].col - s.col)) ? k : b), -1);
  const forward = LEVELS[i].world % 2 ? 2 : 3, on = i + 1 < LEVELS.length ? i + 1 : i, back = i ? i - 1 : i; // along the path, and round its bends
  s.to = [nearest(s.row - 3), nearest(s.row + 3), forward === 2 ? on : back, forward === 3 ? on : back].map((k) => (k < 0 ? i : k));
});
export const SPOTS = spots;
// Where the D-pad goes. It stays put if that level is not open yet. In another world, it goes to the last one before it that is.
export function nextSpot(level: number, direction: number, best: (number | null)[]): number {
  let to = spots[level].to[direction];
  if (LEVELS[to].world !== LEVELS[level].world) while (!model.isOpen(to, best)) to--;
  return model.isOpen(to, best) ? to : level;
}

/* ---- What stays ---- */
const DIM = ['dim', 'mid', 'n1'], MARKED = ['n8', 'star', 'n1']; // the last colour is also the text's, which has the tiles of the game's
const TRAIL = '........ ........ ........ .##..##. .##..##. ........ ........ ........';
// What the game puts at a spot: a level that is not open yet, one that is, and one you have solved. Then the same for a bonus level.
const indent = (art: string) => art.split(' ').map((r) => `.${r.slice(0, 7)}`).join(' '), [EMPTY, FULL, STAR] = model.BADGES.map(([, art]) => art);
const MARKS = [['n8', '........ ........ ........ ..###... ..###... ..###...'], ['n1', indent(EMPTY)], ['star', indent(FULL)], ['n8', STAR], ['n1', STAR], ['star', STAR]];
let still: { bg: string[][]; palettes: string[][] };
function stillMap() {
  return (still ??= (() => {
    const bg = Array.from({ length: H }, () => Array<string>(W).fill(D)), { tiles, at } = model.BACKDROPS.stars, used: number[] = [];
    const square = (art: string, tx: number, ty: number, ink: (c: string) => string) => art.split(' ').forEach((r, v) => [...r].forEach((c, u) => { if (c !== '.') bg[ty * 8 + v][tx * 8 + u] = ink(c); }));
    for (let w = 0; w < WORLDS; w++) {
      const level = LEVELS.findIndex((l) => l.world === w && SHAPES[l.shape].name === ICONS[w]);
      small(bg, level, w % 2 ? 136 : 24, 17 + w * 24, 5);
      used.push(LEVELS[level].theme);
    }
    spots.forEach((s, i) => { const next = spots[i + 1]; if (next?.row === s.row) square(TRAIL, (s.col + next.col) / 2, s.row, () => 'n8'); });
    const isFree = (tx: number, ty: number) => ty < MAP_LINES && !spots.some((s) => s.col === tx && s.row === ty) && bg.slice(ty * 8, ty * 8 + 8).every((r) => r.slice(tx * 8, tx * 8 + 8).every((c) => c === D));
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
 * The cursor is four corners round a spot. at is where it is, in pixels, since it slides. */
export interface MapNow { level: number; at: [x: number, y: number]; wide: boolean; best: (number | null)[] }
export const CORNER = '####.... ####.... ##...... ##...... ........ ........ ........ ........';
export const cornersOf = (wide: boolean) => [0, 1, 2, 3].map((k) => [k & 1 ? 4 + +wide : -4 - +wide, k & 2 ? 4 + +wide : -4 - +wide]); // from the spot, before mirroring
export function linesOf(level: number, best: (number | null)[]): string[] {
  const l = LEVELS[level], b = best[level], line = (a: string, c: string) => a + ' '.repeat(18 - a.length - c.length) + c;
  return [line(l.number ? `WORLD ${model.labelOf(l)}` : 'BONUS', THEMES[LEVELS.find((o) => o.world === l.world)!.theme].name), line(SHAPES[l.shape].name, b === null ? (l.time ? `${l.time} SECS` : 'BEST ---') : `BEST ${String(b).padStart(3, '0')}`)];
}
export function drawMap({ level, at: [x, y], wide, best }: MapNow): Colour[] {
  const px = stillMap().bg.map((r) => [...r]);
  spots.forEach((s, i) => { const [ink, art] = MARKS[(LEVELS[i].number ? 0 : 3) + (best[i] !== null ? 2 : +model.isOpen(i, best))]; art.split(' ').forEach((r, v) => [...r].forEach((c, u) => { if (c === '#') px[s.row * 8 + v][s.col * 8 + u] = ink; })); });
  linesOf(level, best).forEach((line, k) => [...line].forEach((ch, n) => FONT[ch]?.split(' ').forEach((r, v) => [...r].forEach((c, u) => { if (c === '#') px[(MAP_LINES + k) * 8 + v][(1 + n) * 8 + u + model.letterX(ch)] = k ? 'star' : 'n1'; }))));
  const corners: Sprite[] = cornersOf(wide).map(([dx, dy], k) => ({ x: x + dx, y: y + dy, pixels: CORNER.split(' ').flatMap((r, v) => [...r].flatMap((c, u): Pixel[] => (c === '#' ? [[k & 1 ? 7 - u : u, k & 2 ? 7 - v : v, 'n1']] : []))) }));
  for (const s of corners) for (const [u, v, c] of s.pixels) if (px[s.y + v]?.[s.x + u] !== undefined) px[s.y + v][s.x + u] = c;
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
    if (ty >= MAP_LINES) return { tile: 0, attr: ty === MAP_LINES ? 0 : palettes.length };
    const names = tx < 20 ? bg.slice(ty * 8, ty * 8 + 8).flatMap((r) => r.slice(tx * 8, tx * 8 + 8)) : [D], palette = palettes.findIndex((p) => names.every((c) => p.includes(c)));
    if (palette < 0) throw new Error(`square ${tx},${ty} of the map has too many colours: ${[...new Set(names)]}`);
    const art = tx < 20 ? names.map((c) => palettes[palette].indexOf(c)) : tiles[0], key = art.join('');
    if (!known.has(key)) known.set(key, tiles.push(art) - 1);
    return { tile: MAP_FIRST + known.get(key)!, attr: 8 | (spots.some((s) => s.col === tx && s.row === ty) ? 0 : palette) };
  });
  if (tiles.length > 128 || palettes.length > 7) throw new Error('the map has too many tiles or colours');
  console.log(`map: ${tiles.length} tiles`);
  const rows = (t: number[]) => Array.from({ length: 8 }, (_, y) => t.slice(y * 8, y * 8 + 8)), all = [...palettes, [D, 'star', 'star', 'star']]; // the last is for the second line
  return { count: tiles.length, map: store([...map.map((t) => t.tile), ...map.map((t) => t.attr)]), tiles: store(tiles.flatMap((t) => bytes(rows(t))), 16),
    colours: Array.from({ length: 32 }, (_, i) => rgb(inkOf(all[i >> 2]?.[i & 3] ?? D))), corner: bytes(rows(number(CORNER, 3))) };
}
