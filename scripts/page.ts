// The page of a world: its six shapes with your times under them, and a star for its bonus level, between the two levels it comes between. Shapes
// that are not open yet are dark, and so is the star: you only see what the bonus level is when you get there.
// You get there from the map, and between levels. drawPage says what every pixel should be, and pageData turns what stays into data for
// convert.ts. The game puts in the text, the star, and which shapes are dark.
import * as model from './model.ts';
import { levelsOf, small } from './cheer.ts';
import { MARKS, drawCorners } from './map.ts';
import type { Colour } from './model.ts';
import { D, FONT, H, LEVELS, SHAPES, THEMES, W, WORLDS } from './model.ts';

/* ---- Where things are ----
 * In squares: where the time of each level goes. Its shape is in the five by five squares above, which start one to the left. */
export const TIMES: [col: number, row: number][] = [0, 1, 2, 3, 4, 5].map((k) => [1 + (k % 3) * 6, 7 + (k >= 3 ? 6 : 0)]);
export const HEAD = 1, NAME = 16; // and the rows of the text. The one after NAME is for a bonus level
const SHAPE = 20, STAR = 8; // how far the cursor's corners are from the middle
export const idsOf = (world: number) => { const ids = levelsOf(world); return [...ids, LEVELS.findIndex((l) => l.world === world && !l.number)]; }; // the bonus level is last, and -1 if there is none
const afterOf = (world: number) => { const bonus = idsOf(world)[6]; return bonus < 0 ? 0 : LEVELS[bonus - 1].number; }; // the level before the bonus level, or 0
// Where the star is: after the time of that level. null if there is none.
export const starOf = (world: number): [col: number, row: number] | null => { const after = afterOf(world); return after ? [TIMES[after - 1][0] + 4, TIMES[after - 1][1]] : null; };
// The places are for the six levels and then the bonus level: where the middle is, and how big the cursor is.
export const PAGE_SPOTS: [x: number, y: number, r: number][][] = Array.from({ length: WORLDS }, (_, world) => {
  const [col, row] = starOf(world) ?? [0, 0];
  return [...TIMES.map(([c, r]): [number, number, number] => [c * 8 + 12, r * 8 - 18, SHAPE]), [col * 8 + 4, row * 8 + 4, STAR]];
});
// Where up, down, left and right go from each. The star is on the way from the level before it to the one after, if that is in the same row.
// At the end of the first row, you get to it from the second one too.
export const PAGE_WAYS: number[][][] = Array.from({ length: WORLDS }, (_, world) => {
  const ways = [0, 1, 2, 3, 4, 5].map((k) => [k < 3 ? k : k - 3, k < 3 ? k + 3 : k, k % 3 ? k - 1 : k, k % 3 < 2 ? k + 1 : k]), after = afterOf(world), from = after - 1;
  if (!after) return [...ways, [6, 6, 6, 6]];
  ways[from][3] = 6;
  if (after % 3) ways[after][2] = 6;
  if (after === 3) ways[5][3] = 6;
  return [...ways, [from < 3 ? 6 : from - 3, from < 3 ? from + 3 : 6, from, after % 3 ? after : 6]];
});
// It stays put if that level is not open, but it goes past a star that is not. Up and down go to the last one of the row that is, if there is one.
export function nextPlace(world: number, place: number, direction: number, best: (number | null)[]): number {
  const ids = idsOf(world), open = (k: number) => ids[k] >= 0 && model.isOpen(ids[k], best);
  let to = PAGE_WAYS[world][place][direction];
  if (to === 6 && !open(6)) to = PAGE_WAYS[world][6][direction];
  if (direction < 2 && to < 6) while (!open(to) && to % 3) to--;
  return open(to) ? to : place;
}

/* ---- What stays ---- */
const INKS = ['n8', 'star', 'n1'], DIM = ['dim', 'mid', 'n1'], LIT = ['t', 'l', 'r'], DARK = ['T', 'L', 'R'];
export const PALETTES = [INKS, DIM, LIT, DARK, ['white', 'white', 'white'], [], [], ['star', 'star', 'star']].map((p) => [D, ...p]); // for the text, the stars behind, shapes, dark ones, the cursor, and gold text
export const P = { TEXT: 0, LIT: 2, DARK: 3, CURSOR: 4, GOLD: 7 };
const inShape = (tx: number, ty: number) => TIMES.some(([col, row]) => tx >= col - 1 && tx < col + 4 && ty >= row - 5 && ty < row), inText = (tx: number, ty: number) => ty === HEAD || ty >= NAME || TIMES.some(([col, row]) => ty === row && tx >= col && tx < col + 3);
const stills: string[][][] = [];
export function stillPage(world: number): string[][] {
  return (stills[world] ??= (() => {
    const bg = Array.from({ length: H }, () => Array<string>(W).fill(D)), { tiles, at } = model.BACKDROPS.stars, star = starOf(world);
    levelsOf(world).forEach((id, k) => small(bg, id, PAGE_SPOTS[world][k][0], PAGE_SPOTS[world][k][1], 4));
    for (const row of bg) row.forEach((c, x) => { if (c !== D) row[x] = c[1]; }); // all in the world's own colours
    for (let ty = 0; ty < H / 8; ty++) for (let tx = 0; tx < W / 8; tx++) { const t = at(tx, ty); if (t && !inShape(tx, ty) && !inText(tx, ty) && !(tx === star?.[0] && ty === star[1])) tiles[t - 1].split(' ').forEach((r, v) => [...r].forEach((c, u) => { if (c !== '.') bg[ty * 8 + v][tx * 8 + u] = DIM['o+#'.indexOf(c)]; })); }
    return bg;
  })());
}
const themeOf = (world: number) => LEVELS[levelsOf(world)[0]].theme;
function inkOf(name: string, world: number): Colour {
  const theme = themeOf(world), { back, text } = THEMES[theme], part = (k: number) => back.map((v, i) => Math.round(v + (text[i] - v) * k)), lit = LIT.indexOf(name), dark = DARK.indexOf(name);
  if (name === 'dim' || name === 'mid') return part(name === 'dim' ? 0.22 : 0.5);
  return lit >= 0 ? model.faceColour(lit, lit, false, theme) : dark >= 0 ? part([0.26, 0.17, 0.1][dark]) : model.colourOf(name, [], theme);
}

/* ---- What changes ---- */
export interface PageNow { world: number; place: number; at: [x: number, y: number, r: number]; wide: boolean; best: (number | null)[]; closed?: number; gold?: number } // closed: a level that was just solved, while what it opens is still dark. gold: one whose time is gold
const three = (n: number) => String(n).padStart(3, '0');
export function drawPage({ world, place, at: [x, y, r], wide, best, closed, gold }: PageNow): Colour[] {
  const px = stillPage(world).map((row) => [...row]), ids = idsOf(world), now = LEVELS[ids[place]], bonus = ids[6], star = starOf(world), b = best[ids[place]];
  const before = best.map((t, i) => (i === closed ? null : t)), open = (id: number) => id === closed || model.isOpen(id, before);
  const write = (s: string, col: number, row: number, ink: string) => [...s].forEach((ch, k) => FONT[ch]?.split(' ').forEach((a, v) => [...a].forEach((c, u) => { if (c === '#') px[row * 8 + v][(col + k) * 8 + u + model.letterX(ch)] = ink; })));
  ids.slice(0, 6).forEach((id, k) => {
    const [col, row] = TIMES[k];
    if (!open(id)) for (let v = (row - 5) * 8; v < row * 8; v++) for (let u = (col - 1) * 8; u < (col + 4) * 8; u++) if (px[v][u] !== D) px[v][u] = px[v][u].toUpperCase();
    if (open(id)) write(best[id] === null ? '---' : three(best[id]!), col, row, id === gold ? 'star' : 'n1');
  });
  if (star) { const [ink, art] = MARKS[3 + (best[bonus] !== null ? 2 : +open(bonus))]; art.split(' ').forEach((a, v) => [...a].forEach((c, u) => { if (c === '#') px[star[1] * 8 + v][star[0] * 8 + u] = ink; })); }
  const name = THEMES[themeOf(world)].name;
  write(`WORLD ${world + 1}`, 1, HEAD, 'n1'); write(name, 19 - name.length, HEAD, 'star');
  write(`${now.number ? model.labelOf(now) : 'BONUS'} ${SHAPES[now.shape].name}`, 1, NAME, 'n1'); write('PLAY>', 14, NAME, 'star');
  if (!now.number) write(b === null ? `${now.time} SECS` : `BEST ${b}`, 1, NAME + 1, 'star');
  drawCorners(px, x, y, r + +wide, 'white');
  const colours: Record<string, Colour> = {};
  return px.flat().map((c) => (colours[c] ??= inkOf(c, world)));
}

/* ---- Data ---- */
interface Tools { store(data: number[], align?: number): { bank: number; at: number }; bytes(rows: number[][]): number[]; rgb(c: Colour): number; blank: number }
export const PAGE_FIRST = 128; // in bank 1, like those of the map: an empty one, then the three stars
export function pageData({ store, bytes, rgb, blank }: Tools) {
  const counts: number[] = [], pages = Array.from({ length: WORLDS }, (_, world) => {
    const bg = stillPage(world), tiles = [Array<number>(64).fill(0), ...MARKS.slice(3).map(([ink, art]) => [...art.split(' ').join('')].map((c) => (c === '#' ? INKS.indexOf(ink) + 1 : 0)))], known = new Map([[tiles[0].join(''), 0]]);
    const map = Array.from({ length: 18 * 32 }, (_, i) => {
      const tx = i % 32, ty = i >> 5, names = tx < 20 ? bg.slice(ty * 8, ty * 8 + 8).flatMap((r) => r.slice(tx * 8, tx * 8 + 8)) : [D];
      if (inText(tx, ty)) return { tile: blank, attr: ty > NAME || (ty === HEAD && tx > 8) || (ty === NAME && tx > 13) ? P.GOLD : P.TEXT }; // the name of the world, PLAY, and the line for a bonus level are gold
      const palette = tx < 20 && inShape(tx, ty) ? P.LIT : names.some((c) => c !== D) ? 1 : 0, art = tx < 20 ? names.map((c) => PALETTES[palette].indexOf(c)) : tiles[0], key = art.join('');
      if (art.some((v) => v < 0)) throw new Error(`square ${tx},${ty} of the page of world ${world + 1} has too many colours`);
      if (!known.has(key)) known.set(key, tiles.push(art) - 1);
      return { tile: PAGE_FIRST + known.get(key)!, attr: 8 | palette };
    });
    counts.push(tiles.length);
    if (tiles.length > 128) throw new Error(`the page of world ${world + 1} needs ${tiles.length} tiles, and there is room for 128`);
    return { count: tiles.length, map: store([...map.map((t) => t.tile), ...map.map((t) => t.attr)]), tiles: store(tiles.flatMap((t) => bytes(Array.from({ length: 8 }, (_, y) => t.slice(y * 8, y * 8 + 8)))), 16),
      colours: PALETTES.flatMap((p) => Array.from({ length: 4 }, (_, i) => rgb(inkOf(p[i] ?? D, world)))) };
  });
  console.log(`pages: ${counts.join(', ')} tiles`);
  return pages;
}
