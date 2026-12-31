// The screen after the last level of a world, and the one at the very end. Each is a picture that stays, with the times written on
// it by the game, and fireworks. drawCheer says what every pixel should be, and cheerData turns it into data for convert.ts.
import * as model from './model.ts';
import type { Colour, Pixel, Sprite } from './model.ts';
import type { Room } from './titledata.ts';
import { D, FONT, H, LEVELS, THEMES, W, WORLDS } from './model.ts';

export const CHEERS = WORLDS + 1, END = WORLDS; // the last one is the end
export const TOTAL_ROW = 15, TOTAL_COL = 11; // where the game writes what the times come to
const ACROSS = 3; // shapes in a row
const LETTERS: Record<string, string> = { ...FONT, '!': '..#.. ..#.. ..#.. ..#.. ..#.. ..... ..#..' };
export const levelsOf = (n: number) => LEVELS.flatMap((l, i) => (l.number && (n === END || l.world === n) ? [i] : [])), bonuses = LEVELS.flatMap((l, i) => (l.number ? [] : [i]));
// Where the game writes the time of each level, under its shape. At the end these are stars for the bonus levels.
export const placesOf = (n: number): [col: number, row: number][] => (n === END ? bonuses : levelsOf(n)).map((_, i, all) => (n === END ? [10 - all.length + i * 2, 12] : [2 + (i % ACROSS) * 6, 7 + Math.floor(i / ACROSS) * 6]));
const themeOf = (n: number) => (n === END ? LEVELS.at(-1)! : LEVELS[levelsOf(n)[0]]).theme;

/* ---- What stays ----
 * Each 8x8 square has one of these palettes. A name like 2l is the left side of a shape in the colours of theme 2. */
const DIM = ['dim', 'mid', 'n1'], BOLD = ['star', 'white', 'n8'];
interface Still { bg: string[][]; palettes: string[][] }
const STILLS: Still[] = [];
// Draws a level's shape with one pixel for every k of it, all in the colour of its side.
export function small(bg: string[][], level: number, cx: number, cy: number, k: number) {
  const { shape, theme } = LEVELS[level], pose = model.shapeOf(shape).poses[0], { mark } = model.play(3, 0, shape);
  for (let y = k >> 1; y < H; y += k) for (let x = k >> 1; x < W; x += k) { const cell = pose.map[y][x]; if (cell) bg[Math.round(cy + (y - 80) / k)][Math.round(cx + (x - 80) / k)] = mark[cell.slot] === model.HOLE ? D : `${theme}${'tlr'[pose.faces[cell.slot].side]}`; }
}
export function stillOf(n: number): Still {
  return (STILLS[n] ??= (() => {
    const bg = Array.from({ length: H }, () => Array<string>(W).fill(D)), used = new Set<number>(), { tiles, at } = model.BACKDROPS.stars;
    const write = (s: string, x: number, row: number, ink: string) => [...s].forEach((ch, k) => LETTERS[ch]?.split(' ').forEach((r, v) => [...r].forEach((c, u) => { if (c === '#') bg[row * 8 + v][x + k * 8 + u + 1] = ink; })));
    const put = (level: number, cx: number, cy: number, k: number) => { used.add(LEVELS[level].theme); small(bg, level, cx, cy, k); };
    if (n === END) {
      write('THE END', 52, 3, 'star');
      for (let w = 0; w < WORLDS; w++) put(levelsOf(w).at(-1)!, 16 + w * 32, 72, 5);
      write('TITLE>', 104, 17, 'n1');
    } else {
      const places = placesOf(n), isLast = !LEVELS.some((l) => !l.number && l.world === n);
      write(`WORLD ${n + 1}`, 20, 1, 'white');
      write('CLEAR!', 84, 1, 'star');
      levelsOf(n).forEach((level, i) => put(level, places[i][0] * 8 + 12, places[i][1] * 8 - 18, 4));
      write(isLast ? 'NEXT>' : 'BONUS>', isLast ? 112 : 104, 17, 'n1');
    }
    write('TOTAL', 40, TOTAL_ROW, 'n1');
    // Stars, in the squares that are empty and will stay so.
    const isFree = (tx: number, ty: number) => bg.slice(ty * 8, ty * 8 + 8).every((r) => r.slice(tx * 8, tx * 8 + 8).every((c) => c === D)) && ty !== TOTAL_ROW && !placesOf(n).some(([col, row]) => ty === row && tx >= col && tx < col + 3);
    for (let ty = 0; ty < H / 8; ty++) for (let tx = 0; tx < W / 8; tx++) { const t = at(tx, ty); if (t && isFree(tx, ty)) tiles[t - 1].split(' ').forEach((r, v) => [...r].forEach((c, u) => { if (c !== '.') bg[ty * 8 + v][tx * 8 + u] = DIM['o+#'.indexOf(c)]; })); }
    return { bg, palettes: [[D, ...DIM], [D, ...BOLD], ...[...used].map((t) => [D, `${t}t`, `${t}l`, `${t}r`])] };
  })());
}
function inkOf(name: string, n: number): Colour {
  const theme = themeOf(n), { back, text } = THEMES[theme], part = (k: number) => back.map((v, i) => Math.round(v * (1 - k) + text[i] * k));
  if (name === 'dim' || name === 'mid') return part(name === 'dim' ? 0.22 : 0.5);
  const side = 'tlr'.indexOf(name[1]);
  return /^\d[tlr]$/.test(name) ? model.faceColour(side, side, false, +name[0]) : model.colourOf(name, [], theme);
}

/* ---- What the game writes ----
 * times has the best time of every level, or none if it has not been solved. */
export const MARKS: Record<string, string> = { ...Object.fromEntries([...'0123456789-'].map((c) => [c, FONT[c]])), dull: model.BADGES[2][1], gold: model.BADGES[2][1] }; // in this order in the game
const markInk = (mark: string) => (mark === 'dull' ? 'n8' : mark === 'gold' ? 'star' : 'white'), left = (mark: string) => (mark.length > 1 ? 0 : 1);
function marksOf(n: number, times: (number | null)[]) {
  const out: [mark: string, col: number, row: number][] = [], places = placesOf(n), known = levelsOf(n).map((i) => times[i]);
  if (n === END) bonuses.forEach((i, k) => out.push([times[i] === null ? 'dull' : 'gold', ...places[k]]));
  else known.forEach((t, k) => [...(t === null ? '---' : String(t).padStart(3, '0'))].forEach((c, u) => out.push([c, places[k][0] + u, places[k][1]])));
  [...String(known.reduce((a: number, t) => a + (t ?? 0), 0))].forEach((c, u) => out.push([c, TOTAL_COL + u, TOTAL_ROW]));
  return out;
}

/* ---- Fireworks ----
 * A film of sprites that goes round. They are behind the letters and the shapes. */
export const FIRE_STEPS = 60, FIRE_FRAMES = 3, SPARKS_AT_ONCE = 32;
export const FIRE_EVERY = 12; // steps from one to the next
const LIFE = 21, FIRE: [x: number, y: number, size: number, start: number, ink: number][] = [[24, 34, 21, 0, 0], [134, 30, 24, 1, 1], [22, 112, 18, 2, 2], [140, 104, 20, 3, 3], [84, 48, 25, 4, 0]];
const FIRE_INKS = [[31, 27, 8], [31, 12, 24], [10, 30, 20], [14, 22, 31]];
export const FIRE_PALETTES = FIRE_INKS.map((c) => [[0, 0, 0], c, c.map((v) => v >> 1), [31, 31, 31]]);
export const SPARK_ART = ['.2.2.... 13331... .333.... 13331... .2.2....', '33...... 11......', '1.......', '2.......'].map((s) => s.split(' ')); // numbers are places in a palette
export interface Spark { x: number; y: number; art: number; ink: number }
export function sparksAt(step: number): Spark[] {
  return FIRE.flatMap(([cx, cy, size, start, ink], f) => {
    const age = (step - start * FIRE_EVERY + FIRE_STEPS) % FIRE_STEPS, t = (age + 1) / LIFE;
    if (age >= LIFE) return [];
    return Array.from({ length: SPARKS_AT_ONCE / 2 }, (_, k): Spark => {
      const outer = k < 10, angle = (outer ? k / 10 : (k - 10) / 6 + 0.08) * 2 * Math.PI + f, r = size * (outer ? 1 : 0.5) * (1 - (1 - t) ** 2.4);
      return { x: Math.round(cx + Math.cos(angle) * r), y: Math.round(cy + Math.sin(angle) * r + 10 * t * t), art: t < 0.12 ? 0 : t < 0.62 ? 1 : t < 0.85 || (k + age) % 3 ? 2 : 3, ink };
    });
  });
}

export function drawCheer(n: number, step: number, times: (number | null)[]): Colour[] {
  const { bg } = stillOf(n), px = bg.map((r) => [...r]);
  for (const [mark, col, row] of marksOf(n, times)) MARKS[mark].split(' ').forEach((r, v) => [...r].forEach((c, u) => { if (c === '#') px[row * 8 + v][col * 8 + u + left(mark)] = markInk(mark); }));
  const sprites = sparksAt(step).map(({ x, y, art, ink }): Sprite => ({ x, y, pixels: SPARK_ART[art].flatMap((r, v) => [...r].flatMap((c, u): Pixel[] => (c === '.' ? [] : [[u, v, `fire${ink}${c}`]]))) }));
  const names = px.flat();
  for (const s of [...model.dropCrowded(sprites).sprites].reverse()) for (const [u, v, c] of s.pixels) { const i = (s.y + v) * W + s.x + u; if (s.x + u < W && (names[i] === D || names[i].startsWith('fire'))) names[i] = c; }
  const colours: Record<string, Colour> = {};
  return names.map((c) => (colours[c] ??= c.startsWith('fire') ? FIRE_PALETTES[+c[4]][+c[5]] : inkOf(c, n)));
}

/* ---- Data ---- */
interface Tools { store(data: number[], align?: number): { bank: number; at: number }; bytes(rows: number[][]): number[]; rgb(c: Colour): number; firstSpark: number }
const ROOM = 200;
export function cheerData({ store, bytes, rgb, firstSpark }: Tools) {
  const cheers = Array.from({ length: CHEERS }, (_, n) => {
    const { bg, palettes } = stillOf(n), tiles: number[][] = [Array(64).fill(0)], known = new Map([[tiles[0].join(''), 0]]);
    if (palettes.length > 8) throw new Error('too many palettes after a world');
    for (const [mark, art] of Object.entries(MARKS)) { const rows = Array.from({ length: 8 }, (_, y) => Array.from({ length: 8 }, (_, x) => (art.split(' ')[y]?.[x - left(mark)] === '#' ? BOLD.indexOf(markInk(mark)) + 1 : 0))); tiles.push(rows.flat()); }
    const map = Array.from({ length: 18 * 32 }, (_, i) => {
      const tx = i % 32, ty = i >> 5;
      if (tx > 19) return { tile: 0, attr: 0 };
      const names = bg.slice(ty * 8, ty * 8 + 8).flatMap((r) => r.slice(tx * 8, tx * 8 + 8)), palette = palettes.findIndex((p) => names.every((c) => p.includes(c)));
      if (palette < 0) throw new Error(`square ${tx},${ty} after world ${n + 1} has too many colours: ${[...new Set(names)]}`);
      const art = names.map((c) => palettes[palette].indexOf(c)), key = art.join('');
      if (!known.has(key)) known.set(key, tiles.push(art) - 1);
      return { tile: known.get(key)!, attr: (ty === TOTAL_ROW && tx >= TOTAL_COL) || placesOf(n).some(([col, row]) => ty === row && tx >= col && tx < col + 3) ? 1 : palette };
    });
    if (tiles.length > ROOM) throw new Error('too many tiles after a world');
    const art = tiles.flatMap((t) => bytes(Array.from({ length: 8 }, (_, y) => t.slice(y * 8, y * 8 + 8)))), colours = Array.from({ length: 32 }, (_, i) => rgb(inkOf(palettes[i >> 2]?.[i & 3] ?? D, n)));
    return { count: tiles.length, map: store([...map.map((t) => t.tile), ...map.map((t) => t.attr)]), tiles: store(art, 16), colours };
  });
  const film = store(Array.from({ length: FIRE_STEPS }, (_, step) => { const list = sparksAt(step).flatMap(({ x, y, art, ink }) => [y + 16, x + 8, firstSpark + art, 0x80 | ink]); return [...list, ...Array(SPARKS_AT_ONCE * 4 - list.length).fill(0)]; }).flat());
  console.log(`cheer: ${cheers.map((c) => c.count).join(', ')} tiles`);
  return { cheers, film, sparkTiles: SPARK_ART.flatMap((art) => bytes(Array.from({ length: 8 }, (_, y) => Array.from({ length: 8 }, (_, x) => { const c = art[y]?.[x] ?? '.'; return c === '.' ? 0 : +c; })))), colours: FIRE_PALETTES.flat().map(rgb) };
}
