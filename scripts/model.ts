// Everything about Boombox that is not the game itself: shapes, colours, pictures, which cells touch,
// how turns move them, and what the screen should look like.
// convert.ts turns this into tables for the Game Boy. playtest.ts checks the game's screen against draw().

export const N = 4, W = 160, H = 144;

export type Vec = number[];               // x, y, z
export type Colour = number[];            // red, green, blue, 0 to 31
export type Look = 'red' | 'embers' | null;
export type Picture = number | string;    // a key of PICTURES
export type Pixel = [x: number, y: number, colour: string];
export interface Sprite { x: number; y: number; pixels: Pixel[] }
export interface CellLook { base: string; picture: Picture | null }
export interface Backdrop { tiles: string[]; at: (tx: number, ty: number) => number }
export interface Form {
  name: string; mines: number; holes?: number;
  odd?: boolean; // 3 blocks wide, so it turns about the middle of a block
  has: (x: number, y: number, z: number) => boolean;
  gone?: (u: number, v: number, side: number, x: number, y: number, z: number) => boolean;
}
export interface Theme { name: string; back: Colour; text: Colour; faces: Colour[]; covered: number[]; open: number[]; mono?: boolean }
export interface Level { shape: number; theme: number; back: string; world: number; number: number; time: number } // number is 0 for a bonus level, and time is 0 when the clock counts up
export interface Face { block: Vec; side: number; middle: Vec; size: number; dark?: boolean; order: number[] }
export interface Step { slot: number; turns: number[] }
export interface Pose {
  blocks: Vec[]; has: Set<string>; faces: Face[]; slotAt: Map<string, number>; full: number; seen: number;
  map: ({ slot: number; p: number; q: number } | null)[][]; glow: (string | null)[][]; close: Uint8Array; rim: number[][];
  next: number[]; from: number[][]; steps: Step[][]; ones?: boolean[]; pictures?: TurnPicture[];
}
export interface Shape { poses: Pose[]; near: number[][]; cells: number }
export interface Board {
  shape: number; pose: number; facing: number[]; view: number[]; mark: number[]; mine: boolean[]; count: number[];
  state: number; cursor: number; seconds: number; nearOnly: boolean; blown: number;
  exploding?: boolean; blink?: boolean; // blink is when the mines are white for a moment, before the burst
  burst?: number; // burst is which picture of the shape coming apart is on show, from 1, or 0 for none
  glow?: number;                       // how far the embers have dimmed: see tinted
  mines?: number; back?: string; theme?: number; // when they are not the shape's usual ones
  level?: number;                      // its place in LEVELS. Without one it is just a shape, picked in the debug menu
  best?: number; isBest?: boolean;     // for a win: the best time so far, and whether this is it
  banner?: { x: number; y: number; landed: boolean }; // just after a win: where the banner is, and whether it has turned into the title
  menu?: [string, string];             // the line of the debug menu that is on show
  noArrows?: boolean;                  // the title has none in the corner
}
export interface Shot { bg: string[][]; sprites: Sprite[]; dropped: number; look: Look; glow?: number; heat?: number; faces?: number[]; names?: Record<string, Colour>; theme?: number }
interface TurnSquare { tx: number; ty: number; slots: number[]; sides: number[]; pixels: number[] }
interface TurnTile { cost: number; palette: number; names: string[] }
export interface TurnPicture { squares: TurnSquare[]; spots: (number[] | null)[]; tables: TurnTile[][] }
interface TurnPlan { order: (number | undefined)[]; light: (theme: number) => number[][] }
type MapCell = { face: Face; p: number; q: number } | null;

/* ---- Colours, 0 to 31 ---- */
export const D = 'D'; // background and the lines between cells
const INK: Record<string, Colour> = {
  in: [18, 4, 5], // the inside of the shape, when it comes apart
  white: [31, 31, 31], yellow: [31, 31, 8], star: [31, 27, 8],
  n2: [13, 28, 10], n3: [31, 9, 9], n4: [26, 17, 31],
  n5: [31, 21, 8], n6: [9, 27, 23], n7: [31, 31, 31], n8: [21, 21, 23], n9: [31, 31, 31], idle: [19, 19, 21], // idle is the cursor on a hole, where there is nothing to do
};
/* Each world has its own colours, and so does each bonus level. There is one for each face of the shape: top, left, right, and the
 * ones behind them (under the top, behind the right, behind the left). Faces next to each other should never look alike.
 * covered and open are how light those cells are on the top, the left and the right. The text is also the colour of the 1s.
 * mono is for when everything is one colour: then so are the numbers, and flags are white. */
const hex = (h: string): Colour => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) >> 3), one = (h: string) => ({ text: hex(h), faces: Array<Colour>(6).fill(hex(h)), covered: [1, 0.78, 0.5], open: [0.28, 0.2, 0.12], mono: true });
const OPEN = [0.3, 0.21, 0.15];
export const THEMES: Theme[] = [
  { name: 'SKY', back: [2, 2, 6], text: [17, 28, 31], faces: [[17, 22, 31], [15, 27, 13], [31, 22, 9], [25, 16, 31], [27, 27, 27], [10, 27, 27]], covered: [1, 0.72, 0.5], open: OPEN }, // the title has these colours too
  { name: 'ICE', back: [1, 3, 8], text: [29, 31, 31], faces: [[28, 31, 31], [12, 23, 31], [18, 24, 31], [7, 19, 29], [15, 30, 30], [21, 21, 31]], covered: [1, 0.85, 0.65], open: OPEN },
  { name: 'SPOOKY', back: [3, 1, 5], text: [31, 20, 6], faces: [[31, 15, 2], [17, 8, 26], [13, 26, 6], [29, 27, 21], [10, 12, 24], [25, 10, 20]], covered: [1, 0.85, 0.62], open: OPEN },
  { name: 'MIAMI', back: [5, 1, 9], text: [12, 31, 31], faces: [[5, 28, 31], [31, 7, 20], [31, 19, 8], [31, 26, 12], [17, 9, 31], [10, 13, 31]], covered: [1, 0.85, 0.72], open: OPEN },
  { name: 'SPACE', back: [0, 0, 1], text: [26, 28, 31], faces: [[15, 17, 24], [9, 11, 22], [18, 12, 24], [20, 19, 18], [8, 17, 21], [21, 14, 17]], covered: [1, 0.85, 0.7], open: [0.2, 0.17, 0.14] },
  { name: 'GREEN', back: hex('0f380f'), ...one('9bbc0f') },
  { name: 'AMBER', back: hex('1c0c00'), ...one('ffb000') },
  { name: 'ARCADE', back: [0, 0, 1], text: [31, 31, 31], faces: [[8, 27, 9], [5, 9, 31], [31, 21, 26], [31, 5, 3], [1, 29, 30], [31, 21, 9]], covered: [1, 0.95, 0.8], open: OPEN },
  { name: 'CGA', back: [0, 0, 0], text: [31, 31, 31], faces: [[31, 31, 31], [10, 31, 31], [31, 10, 31], [21, 21, 21], [0, 21, 21], [21, 0, 21]], covered: [1, 1, 1], open: [0.25, 0.25, 0.25] },
];
const lightOf = (theme: number, face: number, k: number) => THEMES[theme].faces[face].map((v, i) => Math.min(31, Math.round(v * k + THEMES[theme].back[i] * (1 - k) * 0.6)));
export const faceColour = (face: number, side: number, open: boolean, theme = 0) => lightOf(theme, face, THEMES[theme][open ? 'open' : 'covered'][side]);
// The real colour of a name like Ct (covered, top) depends on which faces are showing.
export function colourOf(name: string, faces: number[] = [], theme = 0): Colour {
  const { back, text, mono } = THEMES[theme];
  if (name === D) return back;
  if (name === 'n1' || (mono && (name === 'n2' || name === 'n3'))) return text;
  if (mono && (name === 'yellow' || name === 'star')) return INK.white;
  if (name === 'shade') { const to = colourOf('star', [], theme); return back.map((v, i) => Math.round(v + (to[i] - v) * 0.45)); } // the edge of SOLVED!
  if (name === 'ray') { const to = mono ? text : INK.star; return back.map((v, i) => Math.round(v + (to[i] - v) * 0.36)); } // those of a win, which are gold unless everything is one colour
  if (INK[name]) return INK[name];
  const side = 'tlr'.indexOf(name[1]);
  return faceColour(faces[side], side, name[0] === 'R', theme);
}
// Every 8x8 background square has to use one of these. The hardware allows eight.
export const BG_PALETTES = [
  [D, 'Ct', 'Rt', 'n1'], [D, 'Cl', 'Rl', 'n1'], [D, 'Cr', 'Rr', 'n1'],
  [D, 'Ct', 'Cl', 'Rl'], [D, 'Rt', 'Cl', 'Rl'],   // where the top meets the left
  [D, 'Ct', 'Cr', 'Rr'], [D, 'Rt', 'Cr', 'Rr'],   // where the top meets the right
  [D, 'Cl', 'Rl', 'n3'],                          // red on the left face, and the flag in the corner
];
export const WON_PALETTE = [D, 'shade', 'star', 'white'], RED_PLACE = 7; // a win shows nothing red, so SOLVED! gets the place of the last one
// The first colour of a sprite palette is see-through. 9 shares the palette of 7. The cursor uses the first one.
export const SPRITE_PALETTES = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => (n === 1 ? [D, 'n1', 'yellow', D] : [D, `n${n}`, D, 'white']));

/* ---- After a loss ----
 * The background goes red when you hit a mine. As the shape bursts, everything heats up to the colours of embers, a quarter of the
 * way with each picture, and it stays like that. It is the same in every world. */
export const RED_BACK = [9, 1, 4], EMBER_BACK = [3, 0, 1], EMBER_MINE = [31, 20, 6], EMBER_BLAST = [31, 9, 1];
export const GLOWS = 4; // the embers dim and brighten: 0 is the brightest
export const EMBER_TEXT = [[31, 28, 8], [31, 22, 5], [31, 16, 3], [31, 9, 2]]; // and so does the text, but not the 1s on the shape
export const TEXT_TOP = 16, TEXT_BOTTOM = 136; // the text is above the first line and from the second one down. No number on a shape is
export const HEATS = 4; // how many steps it takes to get there
export const ember = (light: number, glow: number): Colour => [Math.max(0, Math.min(31, light + 6 - glow)), Math.max(0, ((light * 6) >> 4) - 1 - (glow >> 1)), light >> 3];
const STAY = ['white', 'yellow', 'n7', 'n9'];
export function tinted(name: string, colour: Colour, look: Look, glow = 0, heat = HEATS): Colour {
  if (!look) return colour;
  const from = name === D ? RED_BACK : name === 'n8' ? INK.n3 : colour; // the explosion borrows the colour of the 8, so an 8 changes with it
  if (!heat || look === 'red' || STAY.includes(name)) return from;
  const to = name === 'text' ? EMBER_TEXT[glow] : name === D ? EMBER_BACK : name === 'n3' ? EMBER_MINE : name === 'n8' ? EMBER_BLAST : ember((colour[0] * 5 + colour[1] * 9 + colour[2] * 2) >> 4, /^[CR]/.test(name) ? glow : 0);
  return from.map((v, i) => (v * (HEATS - heat) + to[i] * heat) >> 2);
}

/* ---- Pictures, 6 wide and 8 high ----
 * The flag is 7 wide, with a shadow (s) so it stands out on every colour. o is its pole. */
export const PICTURES: Record<Picture, string> = {
  1: '..##.. .###.. ..##.. ..##.. ..##.. ..##.. ..##.. .####.',
  2: '.####. ##..## ....## ...##. ..##.. .##... ##.... ######',
  3: '.####. ##..## ....## ..###. ....## ....## ##..## .####.',
  4: '...##. ..###. .####. ##.##. ##.##. ###### ...##. ...##.',
  5: '###### ##.... ##.... #####. ....## ....## ##..## .####.',
  6: '.####. ##..## ##.... #####. ##..## ##..## ##..## .####.',
  7: '###### ....## ....## ...##. ..##.. ..##.. ..##.. ..##..',
  8: '.####. ##..## ##..## .####. ##..## ##..## ##..## .####.',
  9: '.####. ##..## ##..## ##..## .##### ....## ##..## .####.',
  flag: 'o##s... o####s. o#####s o####ss o##sss. oss.... os..... oooos..',
  mine: '..##.. #.##.# .####. ###### ###### .####. #.##.# ..##..',
  cross: '...... ##..## .####. ..##.. ..##.. .####. ##..## ......', // a flag that was wrong
  dot: '...... ...... ...... ..##.. ..##.. ...... ...... ......', // a number you are too far from to read
};
// Digits that lean with the left and right sides. Drawn by hand: slanting the ones above closes up the 2.
const LEANING: (Record<Picture, string> | null)[] = [null, {
  1: '..#... .###.. ..##.. ..##.. ..##.. ..##.. .###.. ...##.',
  2: '###... #####. ....## ...##. .###.. ##.... ####.. ..####',
  3: '###... #####. ....## ..###. ...##. ....## ###.## ..###.',
  4: '##.... ##.##. ##.##. #####. ..#### ...##. ...##. ...##.',
  5: '####.. ##.### ##.... ####.. ..###. ....## ###.## ..###.',
  6: '.###.. ##.##. ##.... ####.. ##.##. ##..## .##.## ..###.',
  7: '###... ###### ....## ....## ...##. ...##. ..##.. ..##..',
  8: '.###.. ##.##. ##..## .##### #####. ##..## .##.## ..###.',
  9: '.###.. ##.##. ##..## ##..## .##### ....## ###.## ..###.',
}, {
  1: '...#.. ..##.. .###.. ..##.. ..##.. ..##.. ..###. .##...',
  2: '..###. ###.## ....## ...##. ..##.. .##... ##.### ####..',
  3: '..###. ###.## ....## ..###. ....## ....## ##.##. .###..',
  4: '...##. ##.##. ##.##. ##.### #####. ...##. ...##. ......',
  5: '..#### ####.. ##.... ##.##. ###.## ....## ##.##. .###..',
  6: '..###. .##.## ##.... ##.##. ###.## ##..## ##.##. .###..',
  7: '...### ###### ....## ...##. ...##. ..##.. ..##.. ..#...',
  8: '..###. .##.## ##..## #####. .##### ##..## ##.##. .###..',
  9: '..###. .##.## ##..## ##..## .##### ....## ##.##. .###..',
}];
export const artOf = (picture: Picture, side: number) => LEANING[side]?.[picture] || PICTURES[picture];
PICTURES.boom = PICTURES.mine; // any more mines that went off with the first, in white
PICTURES.blast = 'rrrrrr r#rr#r rr##rr r####r r####r rr##rr r#rr#r rrrrrr'; // the mine you hit, while the cube is turning
// After a win there is a star in place of every flag. It is 8 wide, and s is its dark edge. It borrows the tile of the last picture.
PICTURES.star = '...ss... ..s##s.. sss##sss s######s .s####s. .s####s. s##ss##s .ss..ss.';
// And when it is still: the whole cell goes red, with this on it in white. 11 wide and 11 high.
const BURST = '.....#..... .#...#...#. ..#.###.#.. ...#####... ..#######.. ########### ..#######.. ...#####... ..#.###.#.. .#...#...#. .....#.....'.split(' ');
export const PICTURE_NAMES: Picture[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 'flag', 'mine', 'cross', 'dot', 'boom', 'blast']; // numbered from 1 in the game
const INKS: Record<Picture, string> = { flag: 'n3', mine: 'n3', cross: 'n3', dot: 'n1', boom: 'white', blast: 'white', star: 'star' };
export const inkOf = (picture: Picture) => INKS[picture] || `n${picture}`;
// The colour of a picture when it is a sprite.
export const spriteInk = (picture: Picture, theme: number) => (!THEMES[theme].mono ? inkOf(picture) : picture === 'flag' ? 'n7' : +picture > 3 ? 'n2' : inkOf(picture));

export const FONT: Record<string, string> = { // 5 wide, 7 high
  0: '.###. #...# #..## #.#.# ##..# #...# .###.', 1: '..#.. .##.. ..#.. ..#.. ..#.. ..#.. .###.',
  2: '.###. #...# ....# .###. #.... #.... #####', 3: '.###. #...# ....# ..##. ....# #...# .###.',
  4: '...#. ..##. .#.#. #..#. ##### ...#. ...#.', 5: '##### #.... ####. ....# ....# #...# .###.',
  6: '.###. #.... ####. #...# #...# #...# .###.', 7: '##### ....# ...#. ..#.. ..#.. ..#.. ..#..',
  8: '.###. #...# #...# .###. #...# #...# .###.', 9: '.###. #...# #...# .#### ....# ....# .###.',
  G: '.###. #...# #.... #.### #...# #...# .###.', P: '####. #...# #...# ####. #.... #.... #....', W: '#...# #...# #...# #.#.# #.#.# ##.## #...#',
  H: '#...# #...# #...# ##### #...# #...# #...#', I: '.###. ..#.. ..#.. ..#.. ..#.. ..#.. .###.', J: '..### ...#. ...#. ...#. ...#. #..#. .##..',
  N: '#...# ##..# #.#.# #..## #...# #...# #...#', U: '#...# #...# #...# #...# #...# #...# .###.',
  '%': '##..# ##..# ...#. ..#.. .#... #..## #..##', '+': '..... ..#.. ..#.. ##### ..#.. ..#.. .....', A: '.###. #...# #...# ##### #...# #...# #...#',
  B: '####. #...# #...# ####. #...# #...# ####.', C: '.###. #...# #.... #.... #.... #...# .###.',
  D: '####. #...# #...# #...# #...# #...# ####.', E: '##### #.... #.... ####. #.... #.... #####',
  K: '#...# #..#. #.#.. ##... #.#.. #..#. #...#', L: '#.... #.... #.... #.... #.... #.... #####',
  M: '#...# ##.## #.#.# #.#.# #...# #...# #...#', O: '.###. #...# #...# #...# #...# #...# .###.',
  R: '####. #...# #...# ####. #.#.. #..#. #...#', S: '.#### #.... #.... .###. ....# ....# ####.',
  T: '##### ..#.. ..#.. ..#.. ..#.. ..#.. ..#..', V: '#...# #...# #...# #...# #...# .#.#. ..#..',
  F: '##### #.... #.... ####. #.... #.... #....', X: '#...# #...# .#.#. ..#.. .#.#. #...# #...#', Y: '#...# #...# .#.#. ..#.. ..#.. ..#.. ..#..',
  '-': '..... ..... ..... .###. ..... ..... .....', '>': '.#... .##.. .###. .#### .###. .##.. .#...',
};
export const LOST_ONLY = '%'; // only a lost game shows this, so its tile is one of those that come with the rays: see convert.ts

/* ---- Backgrounds ----
 * What fills the squares round the shape. Each is a few 8x8 tiles, in the colours of the top of the shape: o is an open cell's,
 * + a covered one's and # the colour of text. at(tx, ty) says which tile goes where on the screen, from 1, or 0 for none. */
export const BACK_TILES = 4; // the most that one has
const NIGHT = (() => { // stars: about a third of the squares have one, and the bright ones are never close together
  const rnd = random(11), sky: number[] = [];
  for (let i = 0; i < 360; i++) { const n = rnd(), near = [1, 2, 19, 20, 21, 40].some((k) => sky[i - k] >= 3); sky.push(n < 0.13 ? 1 : n < 0.25 ? 2 : n < 0.32 && !near ? 3 : n < 0.36 && !near ? 4 : 0); }
  return sky;
})();
const slanted = (f: (x: number, y: number) => number) => Array.from({ length: 8 }, (_, y) => Array.from({ length: 8 }, (_, x) => (f(x, y) % 8 < 4 ? 'o' : '.')).join('')).join(' ');
export const BACKDROPS: Record<string, Backdrop> = {
  stars: { tiles: ['........ ........ .....o.. ........ ........ ........ ........ ........', '........ ........ ........ ........ ........ ..+..... ........ ........',
    '........ ........ ........ ........ ....#... ........ ........ ........', '........ ..o..... ..+..... oo+#+oo. ..+..... ..o..... ........ ........'], at: (tx, ty) => NIGHT[ty * 20 + tx] },
  dots: { tiles: ['........ ........ ........ ...oo... ...oo... ........ ........ ........'], at: () => 1 },
  checks: { tiles: [Array(8).fill('oooooooo').join(' ')], at: (tx, ty) => (tx + ty) % 2 },
  stripes: { tiles: [slanted((x, y) => x + y)], at: () => 1 },
  arrows: { tiles: [slanted((x, y) => x + y), slanted((x, y) => 7 - x + y)], at: (tx) => (tx < 10 ? 1 : 2) }, // stripes that point up
};
export const BACK_NAMES = Object.keys(BACKDROPS), BACK_INK: Record<string, string> = { '.': D, '+': 'Ct', o: 'Rt', '#': 'n1' };
// After a loss there are rays from the middle of the screen instead, and after a win too. They need far more tiles, and those of a lost game's background
// go where the ones it has no use for were: see convert.ts.
export const RAYS = 'rays', RAY_COUNT = 12;
const rayAt = (x: number, y: number) => Math.floor((Math.atan2(y + 0.5 - H / 2 - 8, x + 0.5 - W / 2) / Math.PI + 1) * RAY_COUNT + 0.5) % 2 === 1;
// The 64 pixels of a square of a background.
export function backArt(back: string, tx: number, ty: number): string {
  if (back === 'none') return '.'.repeat(64);
  if (back === RAYS) return Array.from({ length: 64 }, (_, i) => (rayAt(tx * 8 + (i & 7), ty * 8 + (i >> 3)) ? 'o' : '.')).join('');
  const { tiles, at } = BACKDROPS[back], n = at(tx, ty);
  return n ? tiles[n - 1].split(' ').join('') : '.'.repeat(64);
}
const BACK_FROM = 8; // how many pixels from the shape it starts

/* Where the background meets the shape: the colours of a square that has none of the shape in it, but is close to it. There
 * is a dark edge of the same width all the way round, with the line of light in it. Dots and stars are whole or not there. */
export function rimSquare(pose: Pose, back: string, tx: number, ty: number): string[] {
  const art = backArt(back, tx, ty), places = art.split('').map((_, i) => (ty * 8 + (i >> 3)) * W + tx * 8 + (i & 7));
  const line = places.map((i) => pose.glow[(i / W) | 0][i % W]), light = line.find(Boolean), whole = back === 'dots' || back === 'stars', cut = whole && places.some((i, k) => art[k] !== '.' && pose.close[i]);
  return places.map((i, k) => {
    if (line[k] || cut || pose.close[i]) return line[k] || D;
    return art[k] !== '.' && light && light !== 'Ct' ? 'Rt' : BACK_INK[art[k]]; // no palette has the brighter ones as well as a side's colour
  });
}

/* ---- Shapes ----
 * A shape has a number of mines, and some have cells that are missing.
 * has(x, y, z) says which blocks of a 4x4x4 space it is made of. x runs down to the right of the screen,
 * y down to the left, z up. Every outside face of a block is a cell. To add a shape, add a line here, and use it in WORLDS.
 * holes is how many cells are missing at random. gone(across, down, side, x, y, z) picks missing ones that are always the same:
 * across and down are 0 to 3 on that side of the cube. Sides are 0 top, 1 left, 2 right, and 3, 4 and 5 behind them. */
const mid = (v: number) => v === 1 || v === 2, high = (v: number) => v > 1;
const cube = () => true, corner = (x: number, y: number, z: number) => !(high(x) && high(y) && high(z)), stairs = (x: number, _y: number, z: number) => z <= 3 - x;
const jack = (x: number, y: number, z: number) => [x, y, z].filter(mid).length >= 2, temple = (x: number, y: number, z: number) => z < 2 || (mid(x) && mid(y)), cross = (x: number, y: number) => mid(x) || mid(y);
const twist = (x: number, y: number, z: number) => corner(x, y, z) && (high(x) || high(y) || high(z)), peak = (x: number, y: number, z: number) => x + y + z <= 5, three = (x: number, y: number, z: number) => x < 3 && y < 3 && z < 3;
export const SHAPES: Form[] = [
  { name: 'CUBE', mines: 15, has: cube },
  { name: 'HOLES', mines: 13, holes: 14, has: cube },
  { name: 'DIAMOND', mines: 14, has: cube, gone: (u, v) => u === v && mid(u) },
  { name: 'CHECKS', mines: 13, has: cube, gone: (u, v) => (u + v) % 2 === 1 && mid(u) },
  { name: 'STRIPES', mines: 13, has: cube, gone: (u, v) => (u === 1 && v > 0) || (u === 3 && v === 0) },
  { name: 'WINDOW', mines: 13, has: cube, gone: (u, v) => mid(u) && mid(v) },
  { name: 'GATES', mines: 13, has: cube, gone: (u, v, side, x, y, z) => side % 3 !== 0 && z === 2 && !(side === 1 && mid(x)) && !(side === 4 && mid(y)) }, // a wall round the middle, with two ways through
  { name: 'FANGS', mines: 14, has: cube, gone: (u, v, side) => side % 3 !== 0 && ((u === 1 && v < 2) || (u === 3 && v > 1)) },
  { name: 'WEB', mines: 13, has: cube, gone: (u, v, side) => (side % 3 ? mid(u) && u + v === 3 : u % 3 === 0 && v % 3 === 0) },
  { name: 'POOL', mines: 14, has: cube, gone: (u, v, side) => side % 3 === 0 && mid(u) && mid(v) },
  { name: 'CORNER', mines: 15, has: corner },
  { name: 'CORNER+', mines: 13, holes: 12, has: corner },
  { name: 'CAVE', mines: 14, has: corner, gone: (u, v, side, x, y, z) => (side > 2 ? mid(u) && mid(v) : x + y + z === 5 && [x, y, z][2 - side] === 1) }, // the cells in the corner, and windows at the back
  { name: 'STAIRS', mines: 13, has: stairs },
  { name: 'STAIRS+', mines: 12, holes: 10, has: stairs },
  { name: 'DECK', mines: 11, has: stairs, gone: (u, v, side, x, y) => (side === 0 ? mid(y) && x % 2 === 0 : side > 2 && side < 5 && mid(u) && mid(v)) },
  { name: 'JACK', mines: 8, has: jack },
  { name: 'JACK+', mines: 8, holes: 7, has: jack },
  { name: 'TEMPLE', mines: 13, has: temple },
  { name: 'CASTLE', mines: 11, has: temple, gone: (_u, _v, side, x, y, z) => side === 0 && z === 1 && (x + y) % 2 === 1 },
  { name: 'IGLOO', mines: 11, has: temple, gone: (u, v, side) => side % 3 !== 0 && v === 0 && mid(u) },
  { name: 'CROSS', mines: 14, has: cross },
  { name: 'CROSS+', mines: 12, holes: 12, has: cross },
  { name: 'TWIST', mines: 15, has: twist },
  { name: 'TWIST+', mines: 13, holes: 12, has: twist },
  { name: 'PEAK', mines: 14, has: peak },
  { name: 'PEAK+', mines: 12, holes: 10, has: peak },
  { name: 'THREE', mines: 8, odd: true, has: three },
  { name: 'RING', mines: 7, odd: true, has: three, gone: (u, v) => u === 1 && v === 1 },
  { name: 'MINI', mines: 3, has: (x, y, z) => mid(x) && mid(y) && mid(z) }, // the title screen has this one too
];
export const MINI = SHAPES.length - 1;

/* ---- Levels ----
 * Each world has its own colours and background, and a clock that counts up. Half way through comes a bonus level, with colours that are
 * not used anywhere else, and a clock that counts down from time. You get one go at that. convert.ts stops if a background needs too many tiles round a shape. */
interface World { theme: string; back: string; shapes: string[]; bonus?: { after: number; theme: string; back: string; shape: string; time: number } } // after: the level it follows, a different one in each world
const WORLD_LIST: World[] = [
  { theme: 'SKY', back: 'dots', shapes: ['MINI', 'THREE', 'RING', 'JACK', 'CUBE', 'CROSS'], bonus: { after: 4, theme: 'GREEN', back: 'dots', shape: 'HOLES', time: 180 } },
  { theme: 'ICE', back: 'checks', shapes: ['CORNER', 'CAVE', 'TWIST', 'TEMPLE', 'CASTLE', 'IGLOO'], bonus: { after: 2, theme: 'AMBER', back: 'dots', shape: 'JACK', time: 90 } },
  { theme: 'SPOOKY', back: 'stripes', shapes: ['DIAMOND', 'FANGS', 'WEB', 'CHECKS', 'HOLES', 'WINDOW'], bonus: { after: 5, theme: 'ARCADE', back: 'dots', shape: 'CROSS', time: 150 } },
  { theme: 'MIAMI', back: 'arrows', shapes: ['STAIRS', 'POOL', 'DECK', 'STAIRS+', 'PEAK', 'PEAK+'], bonus: { after: 3, theme: 'CGA', back: 'checks', shape: 'CUBE', time: 180 } },
  { theme: 'SPACE', back: 'stars', shapes: ['CROSS+', 'TWIST+', 'CORNER+', 'JACK+', 'STRIPES', 'GATES'] },
];
export const WORLDS = WORLD_LIST.length;
const placeIn = (list: { name: string }[], name: string) => { const i = list.findIndex((s) => s.name === name); if (i < 0) throw new Error(`there is no ${name}`); return i; };
export const LEVELS = WORLD_LIST.flatMap(({ theme, back, shapes, bonus }, world): Level[] => {
  const list = shapes.map((name, i): Level => ({ shape: placeIn(SHAPES, name), theme: placeIn(THEMES, theme), back, world, number: i + 1, time: 0 }));
  if (bonus) list.splice(bonus.after, 0, { shape: placeIn(SHAPES, bonus.shape), theme: placeIn(THEMES, bonus.theme), back: bonus.back, world, number: 0, time: bonus.time });
  return list;
});
// Each world opens one level at a time, and all of them can be started. A bonus level holds nothing up, since you may lose it: the level
// before it opens both that and the next one.
export function isOpen(level: number, best: (number | null)[]): boolean {
  const before = LEVELS[level - 1]?.number === 0 ? level - 2 : level - 1;
  return LEVELS[before]?.world !== LEVELS[level].world || best[before] !== null || best[level] !== null;
}
export const usual = (shape: number) => LEVELS.find((l) => l.number && l.shape === shape)!; // the level that a shape belongs to
export const labelOf = ({ world, number }: Level) => (number ? `${world + 1}-${number}` : 'BONUS');
export const BONUS_STAR = '...##... ...##... ######## .######. ..####.. .######. .##..##.'; // a bonus level, on the map and at the end
export const CELLS = 96, NEAR = 10; // the most cells a shape has, and the most that touch one cell
export const NORMALS = [[0, 0, 1], [0, 1, 0], [1, 0, 0], [0, 0, -1], [-1, 0, 0], [0, -1, 0]]; // top, left, right, and what is behind them
export const add = (p: Vec, q: Vec, k = 1): Vec => p.map((v, i) => v + q[i] * k + 0), sum = (p: Vec) => p[0] + p[1] + p[2];

/* ---- Turns, by a quarter ---- */
export const TURNS = ['SPIN_LEFT', 'SPIN_RIGHT', 'TIP_UP', 'TIP_DOWN', 'ROLL_UP', 'ROLL_DOWN'];
const TURN: ((p: Vec) => Vec)[] = [
  ([x, y, z]) => [-y, x, z],   // SPIN_LEFT: the right face goes to the left
  ([x, y, z]) => [y, -x, z],   // SPIN_RIGHT: the left face goes to the right
  ([x, y, z]) => [x, -z, y],   // TIP_UP: the left face goes to the top
  ([x, y, z]) => [x, z, -y],   // TIP_DOWN: the top goes to the left face
  ([x, y, z]) => [-z, y, x],   // ROLL_UP: the right face goes to the top
  ([x, y, z]) => [z, y, -x],   // ROLL_DOWN: the top goes to the right face
];
// TURN_FACES[turn][side] is the side whose colour moves to this one.
export const TURN_FACES = TURN.map((turn) => { const to = NORMALS.map((n) => NORMALS.findIndex((m) => add(turn(n), m, -1).every((v) => !v))); return to.map((_, side) => to.indexOf(side)); });

/* ---- Poses ----
 * A pose is a way a shape can look. The cube has one: it looks the same after any turn. The stairs have twelve.
 * A slot is a place in a pose, and view[slot] is the cell that is there now. Cells are numbered by their slots at the start. */
export const DIRS = ['up', 'down', 'left', 'right'];
const HEADING = [[5, 1, 4, 2], [0, 3, 4, 2], [0, 3, 1, 5]].map((h) => h.map((n) => NORMALS[n])); // by side, then by direction
const FOLLOW = [[3, null, 5, null], [null, 2, 1, null], [null, 4, null, 0]]; // the first turn to try when a step goes out of view
const SORT: ((m: Vec) => number[])[] = [(m) => [m[1], m[0]], (m) => [-m[2], m[0]], (m) => [-m[2], -m[1]], (m) => [m[1], m[0]], (m) => [-m[2], m[1]], (m) => [-m[2], m[0]]];

// The pixels of a cell on side 0, 1 or 2, from its middle: [x, y, p, q], where p and q run from 0 to 15 across it.
const CELL_PIXELS = [0, 1, 2].map((side) => {
  const out: number[][] = [];
  for (let y = -16; y < 16; y++) for (let x = -16; x < 16; x++) {
    const p = side === 0 ? y + 9 + (x >> 1) : x + 8, q = side === 0 ? y + 8 - (x >> 1) : side === 1 ? y + 12 - ((x + 8) >> 1) : y + 5 + ((x + 8) >> 1);
    if (p >= 0 && p < 16 && q >= 0 && q < 16) out.push([x, y, p, q]);
  }
  return out;
});
const onScreen = ([x, y, z]: Vec) => [80 + 16 * (x - y), 80 + 8 * (x + y) - 16 * z];

/* A line of light round the shape, two pixels away from it, in the colours of its covered cells. It is what makes the shape
 * stand out from the background. Each 8x8 square can only use one side's colour for it, so that a palette has it. */
function glowRound(map: MapCell[][]) {
  // Pictures here are one number for each pixel, 0 or 1. grown is a picture with a pixel more on every side, corners too.
  const grown = (from: Uint8Array) => {
    const across = from.map((v, i) => v | (i % W ? from[i - 1] : 0) | (i % W < W - 1 ? from[i + 1] : 0));
    return across.map((v, i) => v | (across[i - W] || 0) | (across[i + W] || 0));
  };
  const flipped = (from: Uint8Array) => from.map((v) => 1 - v), cells = Uint8Array.from(map.flat(), (c) => (c && c.p && c.q ? 1 : 0));
  const solid = flipped(grown(flipped(grown(cells)))); // the lines between cells count too
  const one = grown(solid), two = grown(one), line = two.map((v, i) => v & ~one[i]);
  let close = two; // everything the background keeps away from
  for (let i = 3; i < BACK_FROM; i++) close = grown(close);
  // Nothing but text can be drawn above row 16, so where the line would go up there it comes down a pixel instead.
  for (let i = 16 * W; i < 17 * W; i++) if (line[i - W] && !solid[i]) line[i] = 1;
  const glow = map.map((row) => row.map((): string | null => null)), rim: number[][] = []; // rim: the squares that need rimSquare
  for (let ty = 2; ty < H / 8; ty++) for (let tx = 0; tx < W / 8; tx++) {
    const votes = [0, 0, 0], here = new Set<number>(), all = Array.from({ length: 64 }, (_, i) => (ty * 8 + (i >> 3)) * W + tx * 8 + (i & 7)), lit = all.filter((i) => line[i]);
    for (const i of all) if (cells[i]) { const { face } = map[(i / W) | 0][i % W]!; if (!face.dark) here.add(face.side); }
    if (!here.size && all.some((i) => close[i])) rim.push([tx, ty]);
    if (lit.length && !here.size) for (const i of lit) {
      let near = 9, side = 0;
      for (let v = -4; v <= 4; v++) for (let u = -4; u <= 4; u++) { const c = map[((i / W) | 0) + v]?.[(i % W) + u], d = Math.hypot(u, v); if (d < near && c && c.p && c.q) { near = d; side = c.face.side; } }
      votes[side]++;
    }
    const side = here.has(1) ? 1 : here.has(2) ? 2 : here.has(0) ? 0 : votes.indexOf(Math.max(...votes));
    for (const i of lit) glow[(i / W) | 0][i % W] = `C${'tlr'[side]}`;
  }
  return { glow, close, rim };
}

function makePose(blocks: Vec[]): Pose {
  const has = new Set(blocks.map(String)), faces: Face[] = [];
  for (const block of blocks) NORMALS.forEach((n, side) => { if (!has.has(add(block, n).join())) faces.push({ block, side, middle: add(block, n, 0.5), size: 0, order: [] }); });
  // Which cell each pixel shows: the one nearest to you.
  const map: MapCell[][] = Array.from({ length: H }, () => Array(W).fill(null));
  for (const face of faces) {
    if (face.side > 2) continue;
    const [cx, cy] = onScreen(face.middle);
    for (const [x, y, p, q] of CELL_PIXELS[face.side]) { const there = map[cy + y][cx + x]; if (!there || sum(there.face.middle) < sum(face.middle)) map[cy + y][cx + x] = { face, p, q }; }
  }
  for (const cell of map.flat()) if (cell) cell.face.size++;
  // Under an overhang, a left side can be right next to a right side, and no palette has the colours of both.
  // The one behind is always mostly covered there, so it is left dark, like a shadow.
  for (let ty = 0; ty < H; ty += 8) for (let tx = 0; tx < W; tx += 8) {
    const here = new Set(map.slice(ty, ty + 8).flatMap((row) => row.slice(tx, tx + 8)).flatMap((c) => (c && c.p && c.q ? [c.face] : [])));
    if ([1, 2].every((side) => [...here].some((f) => f.side === side))) for (const f of here) if (f.size < CELL_PIXELS[f.side].length) f.dark = true;
  }
  const { glow, close, rim } = glowRound(map);
  for (const row of map) row.forEach((c, x) => { if (c?.face.dark) row[x] = null; });
  for (const f of faces) if (f.dark) f.size = 0;
  // Cells you can see all of come first, then the ones that are partly covered, then the rest.
  const rank = (f: Face) => (f.side > 2 || !f.size ? 2 : f.size < CELL_PIXELS[f.side].length ? 1 : 0);
  faces.forEach((f) => { f.order = [rank(f), f.side, ...SORT[f.side](f.middle), sum(f.middle)]; });
  faces.sort((f, g) => { const i = f.order.findIndex((v, k) => v !== g.order[k]); return f.order[i] - g.order[i]; });
  const slotAt = new Map(faces.map((f, slot) => [f.middle.join(), slot]));
  return {
    blocks, has, faces, slotAt, glow, close, rim, full: faces.filter((f) => rank(f) === 0).length, seen: faces.filter((f) => rank(f) < 2).length,
    map: map.map((row) => row.map((c) => c && { slot: slotAt.get(c.face.middle.join())!, p: c.p, q: c.q })),
    next: [], from: [], steps: [], // shapeOf fills these in
  };
}

const SHAPE_CACHE = new Map<string, Shape>(), BY_NUMBER: Shape[] = [];
export const shapeOf = (number: number): Shape => (BY_NUMBER[number] ??= makeShape(number));
const middleOf = (number: number) => (SHAPES[number].odd ? 1 : (N - 1) / 2);
function madeOf(number: number): Vec[] {
  const { has } = SHAPES[number], blocks: Vec[] = [];
  for (let i = 0; i < N ** 3; i++) { const p = [i % N, ((i / N) | 0) % N, (i / N / N) | 0]; if (has(p[0], p[1], p[2])) blocks.push(p.map((v) => v - middleOf(number))); }
  return blocks;
}
export const sameShape = (a: number, b: number) => madeOf(a).join(';') === madeOf(b).join(';'); // levels can share one
function makeShape(number: number): Shape {
  const start = madeOf(number), id = start.join(';');
  const made = SHAPE_CACHE.get(id);
  if (made) return made;

  const poses: Pose[] = [], known = new Map<string, number>(), nameOf = (blocks: Vec[]) => blocks.map(String).sort().join(';');
  const pose = (blocks: Vec[]) => { const name = nameOf(blocks); if (!known.has(name)) { known.set(name, poses.length); poses.push(makePose(blocks)); } return known.get(name)!; };
  pose(start);
  for (const at of poses) {
    at.next = TURN.map((turn) => pose(at.blocks.map((p) => turn(p).map((v) => v + 0))));
    // from[turn][slot] is the slot, before the turn, of the cell that ends up in this one.
    at.from = TURN.map((turn, t) => { const from: number[] = []; at.faces.forEach((f, slot) => { from[poses[at.next[t]].slotAt.get(turn(f.middle).map((v) => v + 0).join())!] = slot; }); return from; });
  }
  // Walking straight on, over edges and up walls. If that goes out of view, the shape turns to follow.
  for (const at of poses) at.steps = at.faces.slice(0, at.full).map(({ block, side }) => HEADING[side].map((go, d) => {
    const n = NORMALS[side], wall = add(add(block, go), n), flat = add(block, go);
    const slot = at.slotAt.get((at.has.has(wall.join()) ? add(wall, go, -0.5) : at.has.has(flat.join()) ? add(flat, n, 0.5) : add(block, go, 0.5)).join())!;
    if (slot < at.full) return { slot, turns: [] };
    const turnBy = (turns: number[]) => { let pose = at, s = slot; for (const t of turns) { s = pose.from[t].indexOf(s); pose = poses[pose.next[t]]; } return s < pose.full && { slot: s, turns }; };
    const first = [FOLLOW[side][d], 0, 1, 2, 3, 4, 5].filter((t) => t !== null);
    for (const t of first) { const step = turnBy([t]); if (step) return step; }
    for (const t of first) for (let u = 0; u < 6; u++) { const step = turnBy([t, u]); if (step) return step; }
    throw new Error('a step goes somewhere that two turns cannot show');
  }));

  // Cells touch if they share a corner.
  const corners = poses[0].faces.map(({ side, middle }) => { const [i, j] = [0, 1, 2].filter((k) => !NORMALS[side][k]); return [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([u, v]) => middle.map((m, k) => m + (k === i ? u / 2 : k === j ? v / 2 : 0)).join()); });
  const near = corners.map((c, i) => corners.flatMap((o, j) => (j !== i && c.some((p) => o.includes(p)) ? [j] : [])));
  if (near.length > CELLS || near.some((n) => n.length > NEAR)) throw new Error('this shape has too many cells');
  const shape = { poses, near, cells: near.length };
  SHAPE_CACHE.set(id, shape);
  return shape;
}
// The missing cells that are the same every time.
export function goneFrom(number: number): number[] {
  const { gone } = SHAPES[number];
  if (!gone) return [];
  return shapeOf(number).poses[0].faces.flatMap(({ block, side }, i) => { const [x, y, z] = block.map((v) => Math.floor(v + (N - 1) / 2)), [u, v] = [[x, y], [x, z], [y, z]][side % 3]; return gone(u, v, side, x, y, z) ? [i] : []; });
}

/* ---- Where things are on the screen ---- */
// Top left pixel of the picture in a slot.
export function pictureAt(pose: Pose, slot: number) {
  const { side, middle } = pose.faces[slot], [x, y] = onScreen(middle);
  return [x - [3, 2, 2][side], y - 4];
}

// Sprites are scarce, so a picture goes in the background when its squares have a colour to spare.
// Red has one on the left side only. The colour of ones has one, except on a top cell next to a left or right one.
function onesFit(pose: Pose, slot: number) {
  const { side } = pose.faces[slot], [x, y] = pictureAt(pose, slot);
  if (side) return true;
  for (let v = 0; v < 16; v++) for (let u = 0; u < 16; u++) { const cell = pose.map[y - 4 + v][x - 5 + u]; if (cell && cell.p && cell.q && pose.faces[cell.slot].side) return false; }
  return true;
}
export const fitsOnes = (pose: Pose) => (pose.ones ||= pose.faces.slice(0, pose.full).map((_, s) => onesFit(pose, s)));
export function fitsBackground(pose: Pose, slot: number, picture: Picture, mono = false) {
  const ink = inkOf(picture), { side } = pose.faces[slot];
  if (mono && (picture === 'flag' || (side && +picture))) return picture !== 'flag'; // every number is the colour of ones, and flags are white
  return (ink === 'n1' && fitsOnes(pose)[slot]) || (ink === 'n3' && side === 1);
}
export const canOverflow = (pose: Pose, slot: number) => pose.faces[slot].side > 0; // if sprites run out, these go in the background in the colour of ones

/* The background's colour at a pixel. lookOf(slot) says how a slot looks: base is 'covered', 'lit', 'open' or 'hole',
 * and picture, if it is drawn in the background. */
export function background(pose: Pose, x: number, y: number, lookOf: (slot: number) => CellLook): string {
  const light = pose.glow[y][x];
  if (light) return light;
  const cell = pose.map[y][x];
  if (!cell) return D;
  const { p, q, slot } = cell, { side } = pose.faces[slot], { base, picture } = lookOf(slot);
  if (picture) {
    const [px, py] = pictureAt(pose, slot), art = artOf(picture, side), wide = art.indexOf(' ');
    const dot = x >= px && x < px + wide && y >= py && y < py + 8 && art[(y - py) * (wide + 1) + x - px];
    if (dot === 'o' || dot === 's') return D;
    if (dot === '#') return side === 1 && inkOf(picture) === 'n3' ? 'n3' : 'n1';
  }
  if (!p || !q) return D;
  if (base === 'hole') { // a dent, one block deep: you see two of its inside walls, one of them in shadow
    const lit = side === 0 ? p > q : side === 1 ? p + q > 15 : q > p;
    return lit || (x % 2 === 0 && (y + (x >> 1)) % 2 === 0) ? `R${'tlr'[side]}` : D;
  }
  if (base === 'open') return q === 1 || (side !== 2 && p === 1) ? D : `R${'tlr'[side]}`; // shadow, so it looks sunk in
  if (base === 'lit' && ((p === 3 || p === 13) && q >= 3 && q <= 13 || (q === 3 || q === 13) && p >= 3 && p <= 13)) return D;
  return `C${'tlr'[side]}`;
}

export function spritePicture(pose: Pose, slot: number, picture: Picture, theme = 0): Sprite {
  const { side } = pose.faces[slot], pole = side === 2 ? 'white' : D, [x, y] = pictureAt(pose, slot);
  return { x: x - +(picture === 'star'), y, pixels: artOf(picture, side).split(' ').flatMap((row, v) => [...row].flatMap((c, u): Pixel[] => (c === '.' ? [] : [[u, v, c === 'o' ? pole : c === 's' ? D : spriteInk(picture, theme)]]))) };
}
// The mine you hit. These cover the cell, so they work on any side.
export function blastSprites(pose: Pose, slot: number): Sprite[] {
  const { side, middle } = pose.faces[slot], [cx, cy] = onScreen(middle), pieces: Sprite[] = [], [left, top, wide, high] = [[16, 8, 4, 2], [8, 12, 2, 3], [8, 12, 2, 3]][side];
  for (let r = 0; r < high; r++) for (let c = 0; c < wide; c++) {
    const x = c * 8 - left, y = r * 8 - top, [middleX, middleY] = [[-1, -1], [0, 0], [0, -1]][side]; // the middle of the red part
    const pixels = CELL_PIXELS[side].filter(([u, v, p, q]) => p && q && u >= x && u < x + 8 && v >= y && v < y + 8)
      .map(([u, v]): Pixel => [u - x, v - y, BURST[v - middleY + 5]?.[u - middleX + 5] === '#' ? 'white' : 'n8']);
    pieces.push({ x: cx + x, y: cy + y, pixels });
  }
  return pieces;
}
// The cursor: two pixels of yellow with a dark edge inside, so it shows on light cells too.
const CURSOR = [0, 1, 2].map((side): Sprite[] => {
  const cell = new Set(CELL_PIXELS[side].map(([x, y]) => `${x},${y}`)), run = <T>(n: number, f: (k: number) => T) => Array.from({ length: n }, (_, k) => f(k));
  // Each piece: its top left pixel, and the pixels of the outline it starts from.
  const pieces: [x: number, y: number, line: number[][]][] = side === 0 ? [
    [-16, -4, [...run(8, (k) => [k - 16, (3 - (k >> 1)) - 4]), ...run(8, (k) => [k - 16, (4 + (k >> 1)) - 4])]],
    [8, -4, [...run(8, (k) => [k + 8, (k >> 1) - 4]), ...run(8, (k) => [k + 8, 3 - (k >> 1)])]],
    [-4, -8, [...run(4, (k) => [k - 4, -7 - (k >> 1)]), ...run(4, (k) => [k, (k >> 1) - 8])]],
    [-4, 0, [...run(4, (k) => [k - 4, 6 + (k >> 1)]), ...run(4, (k) => [k, 7 - (k >> 1)])]],
  ] : [[0, 0], [1, 0], [0, 1], [1, 1]].map(([right, bottom]) => {
    const slope = side === 1 ? (k: number) => k >> 1 : (k: number) => (15 - k) >> 1, end = right ? 15 : 0;
    const line = [...run(6, (k) => (right ? 15 - k : k)).map((k) => [k - 8, slope(k) + bottom * 15 - 12]), ...run(5, (k) => [end - 8, slope(end) + (bottom ? 15 - k : k) - 12])];
    const ys = line.map((p) => p[1]);
    return [right ? 0 : -8, bottom ? Math.max(...ys) - 7 : Math.min(...ys), line];
  });
  return pieces.map(([x, y, line]) => {
    const colour = new Map(line.map((p) => [p.join(), 'yellow']));
    for (const next of ['yellow', D]) for (const at of [...colour.keys()]) {
      const [u, v] = at.split(',').map(Number);
      for (const [du, dv] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const to = `${u + du},${v + dv}`; if (cell.has(to) && !colour.has(to)) colour.set(to, next); }
    }
    const pixels = [...colour].map(([at, c]): Pixel => { const [u, v] = at.split(',').map(Number); return [u - x, v - y, c]; });
    return { x, y, pixels: pixels.filter(([u, v]) => u >= 0 && u < 8 && v >= 0 && v < 8) };
  });
});
export function cursorSprites(pose: Pose, slot: number): Sprite[] {
  const { side, middle } = pose.faces[slot], [cx, cy] = onScreen(middle);
  return CURSOR[side].map(({ x, y, pixels }) => ({ x: cx + x, y: cy + y, pixels }));
}

// The word after the number of cells you cannot see. Small, because in the big letters it would cover the shape.
export const HIDDEN = ['#..#.#.###..###..####.#..#', '#..#.#.#..#.#..#.#....##.#', '####.#.#..#.#..#.###..#.##', '#..#.#.#..#.#..#.#....#..#', '#..#.#.###..###..####.#..#'];
// And the word after how much you had cleared when you hit a mine. Its tiles come with the rays.
export const CLEAR = ['.###.#....####..##..###.', '#....#....#....#..#.#..#', '#....#....###..####.###.', '#....#....#....#..#.#.#.', '.###.####.####.#..#.#..#'];
export const HIDDEN_AT = { col: 3, x: 2, y: 2 }; // its column on the bottom line, and where it starts in that square. CLEAR is a column on, or not

/* ---- What the whole screen should look like ----
 * board: { shape, pose, facing[6], view[], mark[], mine[], count[], blown, cursor, seconds, nearOnly }
 * facing[side] is the face of the shape, by where it was at the start, that is on that side now. It decides the colours.
 * blown is the mine you hit. cursor is a slot. */
export const [READY, PLAY, WON, LOST] = [0, 1, 2, 3];
export const [COVERED, FLAGGED, OPENED, HOLE] = [0, 1, 2, 3];
const lookOf = ({ state, exploding }: Board): Look => (state !== LOST ? null : exploding ? 'red' : 'embers'); // see tinted
const hasWinRays = ({ state, back, banner }: Board) => state === WON && !banner && back !== 'none'; // they come with the stars
const backOf = (board: Board) => (board.back === 'none' ? 'none' : lookOf(board) === 'embers' || hasWinRays(board) ? RAYS : board.back || usual(board.shape).back);
const levelOf = ({ level }: Board) => (level === undefined ? undefined : LEVELS[level]);
const minesOf = ({ shape, mines }: Board) => mines ?? SHAPES[shape].mines;
export const poseOf = (board: Pick<Board, 'shape' | 'pose'>) => shapeOf(board.shape).poses[board.pose];

// What a cell shows. isClose means it is next to the cursor, or under it.
export function contents({ state, mark, mine, count, nearOnly, blown, blink, banner }: Board, id: number, isClose: boolean): CellLook {
  if (mark[id] === HOLE) return { base: 'hole', picture: null };
  if (state === WON) return { base: 'covered', picture: mine[id] && !banner ? 'star' : null }; // the colours come back, and the flags are stars
  if (mark[id] === OPENED) return { base: 'open', picture: mine[id] ? (id === blown ? 'blast' : 'boom') : count[id] && nearOnly && state <= PLAY && !isClose ? 'dot' : count[id] || null };
  if (mark[id] === FLAGGED) return { base: 'covered', picture: state === LOST && !mine[id] ? 'cross' : 'flag' };
  return state === LOST && mine[id] ? { base: 'open', picture: blink ? 'boom' : 'mine' } : { base: 'covered', picture: null };
}
// How much of the shape was cleared, out of 100. Never quite all of it, since this is for a game that was lost.
export function cleared(board: Board) {
  const { mark, mine } = board, all = mark.filter((m) => m !== HOLE).length - minesOf(board), open = mark.filter((m, i) => m === OPENED && !mine[i]).length;
  return all ? Math.min(99, Math.floor((open * 100) / all)) : 0;
}
const clearSquare = (bg: string[][], tx: number, ty: number) => { for (let i = 0; i < 64; i++) bg[ty * 8 + (i >> 3)][tx * 8 + (i & 7)] = D; };
// The background, in every square that isFree. inks has the names of its colours.
function writeBack(bg: string[][], back: string, isFree: (tx: number, ty: number) => boolean, inks = BACK_INK) {
  for (let ty = 0; ty < H / 8; ty++) for (let tx = 0; tx < W / 8; tx++) if (isFree(tx, ty)) [...backArt(back, tx, ty)].forEach((c, i) => { bg[ty * 8 + (i >> 3)][tx * 8 + (i & 7)] = inks[c]; });
}
export const hasCells = (pose: Pose, tx: number, ty: number) => pose.map.slice(ty * 8, ty * 8 + 8).some((row) => row.slice(tx * 8, tx * 8 + 8).some((c) => c && c.p && c.q));
function writeSmall(bg: string[][], word: string[], col: number, { x, y, row = 17 }: { x: number; y: number; row?: number } = HIDDEN_AT) {
  for (let t = 0; t * 8 < x + word[0].length; t++) clearSquare(bg, col + t, row);
  word.forEach((line, v) => [...line].forEach((c, u) => { if (c === '#') bg[row * 8 + y + v][col * 8 + x + u] = 'n1'; }));
}
// Where a letter starts in its square. 6 and 9 are a pixel further right, so that each is the other one turned over: see HIGH_DIGITS.
export const letterX = (ch: string) => (ch === '6' || ch === '9' ? 2 : 1);
function writeText(bg: string[][], s: string | number, col: number, row: number, ink = 'n1') {
  [...String(s)].forEach((ch, k) => {
    clearSquare(bg, col + k, row);
    FONT[ch]?.split(' ').forEach((r, y) => [...r].forEach((c, x) => { if (c === '#') bg[row * 8 + y][(col + k) * 8 + x + letterX(ch)] = ink; }));
  });
}
/* The flags left and the clock are in the corners, a pixel lower than other text so that they don't touch the edge of the screen.
 * There is hardly any room for more tiles, so most of these digits are others turned over, which moves them down as well: 2 and 5
 * are each other upside down, and so are 6 and 9 if they are also mirrored. Only 1, 4 and 7 need tiles of their own. */
const over = (ch: string) => FONT[ch].split(' ').reverse(), mirrored = (rows: string[]) => rows.map((r) => [...r].reverse().join(''));
export const HIGH_DIGITS: string[][] = [over('0'), FONT[1].split(' '), over('5'), over('3'), FONT[4].split(' '), over('2'), mirrored(over('9')), FONT[7].split(' '), over('8'), mirrored(over('6'))];
export const HIGH_FLAG = 'o##s... o####s. o#####s o####ss o##sss. oss.... oooos..'.split(' ');
// WORLD is in small letters, above the level's name.
export const WORLD = ['#...#..##..###..#....###.', '#...#.#..#.#..#.#....#..#', '#.#.#.#..#.###..#....#..#', '#.#.#.#..#.#.#..#....#..#', '.#.#...##..#..#.####.###.'], WORLD_AT = { col: 8, row: 0, x: 1, y: 1 };
function writeHigh(bg: string[][], s: string | number, col: number) {
  [...String(s)].forEach((ch, k) => { clearSquare(bg, col + k, 0); HIGH_DIGITS[+ch].forEach((r, y) => [...r].forEach((c, x) => { if (c === '#') bg[1 + y][(col + k) * 8 + x + 1] = 'n1'; })); });
}
function writeTop(bg: string[][], board: Board, flag = 'n3') {
  const { mark, seconds, banner } = board;
  if (board.state === WON) { if (!banner || banner.landed) writeSolved(bg, 0); return; }
  clearSquare(bg, 0, 0);
  HIGH_FLAG.forEach((r, y) => [...r].forEach((c, x) => { if (c === 'o' || c === '#') bg[1 + y][1 + x] = c === 'o' ? 'Cl' : flag; }));
  writeHigh(bg, minesOf(board) - mark.filter((m) => m === FLAGGED).length, 1);
  writeHigh(bg, pad(seconds), 17);
  const level = levelOf(board), label = level && labelOf(level);
  if (label) writeText(bg, label, label.length < 5 ? 8 : 7, 1);
  if (level?.number && board.state === READY) writeSmall(bg, WORLD, WORLD_AT.col, WORLD_AT); // only until you start, since it is a lot to have above the shape
}
const pad = (n: number) => String(n).padStart(3, '0');
/* ---- After a win ----
 * A banner comes in from the right, stays a while, and goes up to the top. There it turns into the title, and the stars show. It is a
 * window: a part of the screen that the hardware draws over the rest. Each y and x here is for one frame. */
export const SOLVED = 'SOLVED!', SOLVED_AT = 3, SOLVED_WIDE = SOLVED.length * 2; // letters twice as big as others, two squares each way
const BIG_MARK = '..#.. ..#.. ..#.. ..#.. ..#.. ..... ..#..';
function writeSolved(bg: string[][], row: number) {
  for (let i = 0; i < SOLVED_WIDE * 2; i++) clearSquare(bg, SOLVED_AT + (i >> 1), row + (i & 1));
  for (const [by, ink] of [[1, 'shade'], [0, 'star']] as const) [...SOLVED].forEach((ch, k) => (ch === '!' ? BIG_MARK : FONT[ch]).split(' ').forEach((r, y) => [...r].forEach((c, x) => {
    if (c === '#') for (let i = 0; i < 4; i++) bg[row * 8 + y * 2 + (i >> 1) + by][(SOLVED_AT + k * 2) * 8 + 3 + x * 2 + (i & 1) + by] = ink;
  })));
}
export const MARK = '!', BANNER_ROWS = 5, BANNER_TALL = 39, BANNER_Y = 56, BANNER_FRAMES = 76;
const EDGE = 3, IN = 14, UP = 14, part = (n: number, of: number) => Array.from({ length: n }, (_, i) => 1 - (i + 1) / of);
export const BANNER_IN = part(IN, IN).map((k) => Math.round(W * k * k)), BANNER_UP = part(UP, UP).map((k) => Math.round(BANNER_Y * (1 - (1 - k) ** 2)));
// The time, and whether it is the best one, or what that is.
export function bannerText(board: Board): string {
  const level = levelOf(board), time = level?.time ? `${board.seconds} LEFT` : `TIME ${pad(board.seconds)}`;
  return time + (!level ? '' : board.isBest ? '  BEST!' : `  BEST ${level.time ? board.best : pad(board.best!)}`);
}
function writeMark(bg: string[][], col: number, row: number) { writeText(bg, ' ', col, row); BIG_MARK.split(' ').forEach((r, y) => [...r].forEach((c, x) => { if (c === '#') bg[row * 8 + y][col * 8 + x + 1] = 'white'; })); }
export function bannerOf(text: string): string[][] {
  const px = Array.from({ length: BANNER_ROWS * 8 }, () => Array<string>(W).fill(D)), col = (21 - text.length) >> 1;
  px[EDGE].fill('star'); px[BANNER_TALL - 1 - EDGE].fill('star');
  writeSolved(px, 1);
  writeText(px, text.replace(MARK, ' '), col, 3, 'white');
  if (text.includes(MARK)) writeMark(px, col + text.indexOf(MARK), 3);
  return px;
}
// What START does, at the end of the bottom line.
function writeNext(bg: string[][], board: Board) {
  const level = levelOf(board), s = !level || (board.state === LOST && level.number) ? '' : 'NEXT>';
  if (s) writeText(bg, s, 19 - s.length, 17); else writeText(bg, 'START', 14, 17);
}
function writeWon(bg: string[][], board: Board) {
  const level = levelOf(board);
  if (board.banner) return; // they come with the stars
  writeText(bg, level?.time ? `${board.seconds} LEFT` : `TIME ${pad(board.seconds)}`, 1, 17);
  if (board.isBest) { writeText(bg, 'BEST', 1, 16, 'white'); writeMark(bg, 5, 16); }
  writeNext(bg, board);
}
function writeLost(bg: string[][], board: Board) {
  if (board.exploding && !board.burst) return; // not until the shape bursts
  const percent = `${cleared(board)}%`;
  if (levelOf(board)?.time && !board.seconds) writeText(bg, 'TIME UP', 1, 17);
  else { writeText(bg, percent, 1, 17); writeSmall(bg, CLEAR, 1 + percent.length); }
  writeNext(bg, board);
}
// The hardware shows only the first ten sprites on a line.
export function dropCrowded(sprites: Sprite[]) {
  const line = Array(H + 16).fill(0);
  let dropped = 0;
  for (const s of sprites) for (let v = 0; v < 8; v++) if (++line[s.y + v] > 10) { const left = s.pixels.filter((p) => p[1] !== v); dropped += s.pixels.length - left.length; s.pixels = left; }
  return { sprites, dropped };
}

// The part of a picture that is the same whatever is on the cells: the background and where it meets the shape. The rest is ''.
const BEHIND = new Map<Pose, Record<string, string[][]>>();
function behindOf(pose: Pose, back: string): string[][] {
  if (!BEHIND.has(pose)) BEHIND.set(pose, {});
  return (BEHIND.get(pose)![back] ??= (() => {
    const bg = Array.from({ length: H }, () => Array<string>(W).fill('')), isRim = new Set(pose.rim.map(String));
    writeBack(bg, back, (tx, ty) => !isRim.has(`${tx},${ty}`) && !hasCells(pose, tx, ty));
    for (const [tx, ty] of pose.rim) rimSquare(pose, back, tx, ty).forEach((c, i) => { bg[ty * 8 + (i >> 3)][tx * 8 + (i & 7)] = c; });
    return bg;
  })());
}

// Which way to press in the debug menu: up and down, left, and right. There is no room for these with the letters, so they are sprites.
export const ICONS: [col: number, art: string][] = [[1, '..#.. .###. ##### ..... ##### .###. ..#..'], [9, '...#. ..##. .###. ####. .###. ..##. ...#.'], [17, '.#... .##.. .###. .#### .###. .##.. .#...']];
export const iconSprite = ([col, art]: [number, string]): Sprite => ({ x: col * 8, y: 17 * 8, pixels: art.split(' ').flatMap((r, y) => [...r].flatMap((c, x): Pixel[] => (c === '#' ? [[x + 1, y, 'n1']] : []))) });

/* Which way the D-pad moves the cursor, tight in the bottom-right corner until the game is over. It depends on the side that the cursor is on: up goes up and
 * to the right on the top, but straight up on the others. Two arrows are enough, since sprites can be mirrored. Their edge is dark, so that
 * they show on any background. */
const edged = (art: string) => { const rows = ['.'.repeat(8), ...art.split(' ').map((r) => `.${r}.`), '.'.repeat(8)]; return rows.map((r, y) => [...r].map((c, x) => (c === '#' ? '#' : [-1, 0, 1].some((v) => [-1, 0, 1].some((u) => rows[y + v]?.[x + u] === '#')) ? 'o' : '.')).join('')); };
export const ARROWS = ['..##.. .####. ##..## ..##.. ..##.. ..##..', '..#### ....## ...#.# ..#..# .#.... #.....', '..##.. ..##.. ###### ###### ..##.. ..##..'].map(edged); // straight, slanted, and the D-pad
const FLIP_X = 0x20, FLIP_Y = 0x40; // these and the slanted one, for up, down, left and right on the top, the left and the right
export const ARROW_WAYS = [[1, 1 | FLIP_X | FLIP_Y, 1 | FLIP_X, 1 | FLIP_Y], [0, FLIP_Y, 1 | FLIP_X, 1 | FLIP_Y], [0, FLIP_Y, 1 | FLIP_X | FLIP_Y, 1]];
export const ARROW_PLACES: [x: number, y: number][] = [[144, 120], [144, 136], [136, 128], [152, 128], [144, 128]]; // the D-pad is last
export const ARROW_INK = 5; // the colour of this number
function arrowSprites(side: number, theme: number): Sprite[] {
  return ARROW_PLACES.map(([x, y], i) => {
    const way = ARROW_WAYS[side][i] ?? 2;
    return { x, y, pixels: ARROWS[way & 3].flatMap((r, v) => [...r].flatMap((c, u): Pixel[] => (c === '.' ? [] : [[way & FLIP_X ? 7 - u : u, way & FLIP_Y ? 7 - v : v, c === 'o' ? D : i > 3 ? 'n1' : spriteInk(ARROW_INK, theme)]]))) };
  });
}

const themeOf = (board: Board) => board.theme ?? usual(board.shape).theme;
// After a win the rays are gold, and so are holes on the top, which have the same colour. The text is gold when the time is a new best.
const wonNames = (board: Board): Record<string, Colour> => ({
  ...(board.state === WON && board.isBest && !board.banner ? { text: colourOf('star', [], themeOf(board)) } : {}),
  ...(hasWinRays(board) ? { Rt: colourOf('ray', [], themeOf(board)) } : {}),
});

export function draw(board: Board): Shot {
  if (board.burst) return drawBurst(board);
  const { state, view, mark, cursor, blown, facing } = board, pose = poseOf(board), { near } = shapeOf(board.shape), theme = themeOf(board), { mono } = THEMES[theme];
  const here = view[cursor], close = new Set([here, ...near[here]]), over = state === WON || state === LOST;
  // The cursor comes first, so it is in front. After a loss it stays on the mine you hit, and the explosion is next.
  const hit = state === LOST ? view.indexOf(blown) : -1, looks: CellLook[] = [];
  const yellow = over ? undefined : mark[here] === HOLE ? INK.idle : mark[here] === OPENED ? INK.white : undefined; // the cursor's colour, if it is another
  const sprites = !over ? cursorSprites(pose, cursor) : hit >= 0 && hit < pose.full ? [...cursorSprites(pose, hit), ...blastSprites(pose, hit)] : [];
  for (let s = 0; s < pose.seen; s++) {
    let { base, picture } = contents(board, view[s], close.has(view[s]));
    if (base === 'covered' && !picture && !over && s !== cursor && close.has(view[s])) base = 'lit';
    if (picture === 'blast' || s >= pose.full) picture = null; // no room for a picture on a cell that is partly covered
    const fits = picture && fitsBackground(pose, s, picture, mono);
    if (picture && !fits && sprites.length < 40) { sprites.push(spritePicture(pose, s, picture, theme)); picture = null; }
    else if (picture && !fits && !canOverflow(pose, s)) throw new Error(`ran out of sprites at slot ${s}`);
    looks.push({ base, picture });
  }
  const lookAt = (s: number) => looks[s], bg = behindOf(pose, backOf(board)).map((row, y) => row.map((c, x) => c || background(pose, x, y, lookAt)));
  writeTop(bg, board);
  const inView = new Set(view.slice(0, pose.full)), behind = near[here].filter((c) => mark[c] !== HOLE && !inView.has(c)).length;
  if (board.menu) { writeText(bg, ` ${board.menu[0]}`, 1, 17); writeText(bg, ` ${board.menu[1]}`, 9, 17); writeText(bg, ' ', 17, 17); sprites.push(...ICONS.map(iconSprite)); }
  else if (state === WON) writeWon(bg, board);
  else if (state === LOST) writeLost(bg, board);
  else if (state === READY) writeText(bg, SHAPES[board.shape].name, 1, 17);
  else if (behind) {
    writeText(bg, `+${behind}`, 1, 17);
    writeSmall(bg, HIDDEN, HIDDEN_AT.col);
  }
  if (!board.menu && state === READY) if (levelOf(board)) writeText(bg, 'MAP>', 13, 17); else writeText(bg, 'START', 12, 17); // left of the arrows
  if (board.banner) { const { x, y } = board.banner; bannerOf(bannerText(board)).slice(0, BANNER_TALL).forEach((row, v) => { for (let u = 0; u + x < W; u++) bg[y + v][x + u] = row[u]; }); }
  if (!over && !board.menu && !board.noArrows && sprites.length <= 40 - ARROW_PLACES.length) sprites.push(...arrowSprites(pose.faces[cursor].side, theme));
  return { bg, ...dropCrowded(sprites), faces: facing.slice(0, 3), look: lookOf(board), glow: board.glow, theme, names: yellow ? { yellow } : wonNames(board) };
}

/* ---- The burst ----
 * When you hit a mine, the shape comes apart into its blocks and goes back together. The block with the mine stays where it is,
 * and the others move away from it by whole blocks. So the edges of every block are always in the same places in the 8x8 squares:
 * one line cuts each square in two, and each half shows part of just one side of one block. There are four kinds of square, for
 * the ways the line can go. The game works out what is in each half as it goes along, and has a tile for every pair. */
export const SPREAD = [[0, 0, 0, 0], [0, 1, 1, 1], [0, 1, 2, 2], [0, 1, 2, 3]]; // how far a block goes, by how many it is from the mine's
export const BURST_ROWS = [1, 2, 3, 2, 1]; // which row of SPREAD each picture uses
export const BURST_OUT = 3; // the first few pictures, when it is still flying apart
export const SPARKS = [[9, -4], [-9, -5], [4, -9], [-5, -8], [11, 3], [-10, 2], [6, 8], [-6, 9], [1, -12], [-2, 11]]; // how far each goes in a picture
// What can be in half a square: 0 nothing, then for each side a covered cell, an open one, and the inside of the shape.
export const THINGS = 10;
export const thingOf = (side: number, look: number) => 1 + side * 3 + look;
const thingColour = (thing: number) => ['C', 'R'][(thing - 1) % 3]?.concat('tlr'[((thing - 1) / 3) | 0]) || 'in';
// Any two of the seven colours are together in one of these. The first writes the text. The last colours the flag at the top.
export const BURST_PALETTES = [[D, D, D, 'n1'], [D, 'Ct', 'Rt', 'Cl'], [D, 'Ct', 'Cr', 'Rl'], [D, 'Ct', 'Rr', 'in'], [D, 'Rt', 'Rl', 'Rr'], [D, 'Rt', 'Cr', 'in'], [D, 'Cl', 'Cr', 'Rr'], [D, 'Cl', 'Rl', 'in']];
export const kindOf = (tx: number, ty: number) => ((((tx >> 1) + ty) & 1) << 1) | (tx & 1);
// A block is in 4x4 squares. For each side, the halves it covers: column, row, and whether it is the upper one.
interface Half { c: number; r: number; upper: boolean; pixels: number[][] }
const HALVES: Half[][] = (() => {
  const squares = [[0, -8], [-8, 4], [8, 4]].map(([left, top], side) => {
    const found = new Map<number, number[][]>();
    for (const [x, y, p, q] of CELL_PIXELS[side]) { const u = x + left + 16, v = y + top + 16, at = (v >> 3) * 4 + (u >> 3); if (!found.has(at)) found.set(at, []); found.get(at)!.push([u & 7, v & 7, p, q]); }
    return [...found].sort((a, b) => a[0] - b[0]);
  });
  const above: Set<number>[] = []; // the upper half of each kind of square, from the lower edges of a top
  for (const [at, pixels] of squares[0]) if (at >> 2) above[kindOf(at & 3, at >> 2)] = new Set(pixels.map(([x, y]) => y * 8 + x));
  return squares.map((list) => list.flatMap(([at, pixels]) => [true, false].flatMap((upper) => {
    const c = at & 3, r = at >> 2, part = pixels.filter(([x, y]) => above[kindOf(c, r)].has(y * 8 + x) === upper);
    return part.length ? [{ c, r, upper, pixels: part }] : [];
  })));
})();
// The colours of a square with these things in its halves.
export function burstSquare(kind: number, upper: number, lower: number): string[] {
  const out: string[] = Array(64).fill(D);
  for (const [thing, isUpper] of [[upper, true], [lower, false]] as const) if (thing) {
    const { pixels } = HALVES[((thing - 1) / 3) | 0].find((h) => h.upper === isUpper && kindOf(h.c, h.r) === kind)!;
    for (const [x, y, p, q] of pixels) if (p && q) out[y * 8 + x] = thingColour(thing);
  }
  return out;
}
export const halfAt = (tx: number, ty: number, upper: boolean) => `${tx},${ty},${upper}`;
// What is in the halves of every square, once the blocks have moved.
export function inHalves(pose: Pose, blocks: { block: Vec; to: Vec }[], looks: CellLook[]) {
  const slots = (block: Vec) => [0, 1, 2].map((side) => pose.slotAt.get(add(block, NORMALS[side], 0.5).join())), grid = new Map<string, number>();
  const thing = (slot: number | undefined, side: number) => thingOf(side, slot === undefined ? 2 : +(looks[slot].base !== 'covered'));
  for (const { block, to } of blocks) {
    const [x, y] = onScreen(to);
    slots(block).forEach((slot, side) => { for (const { c, r, upper } of HALVES[side]) grid.set(halfAt(x / 8 - 2 + c, y / 8 - 2 + r, upper), thing(slot, side)); });
  }
  return { grid, slots, thing };
}
export const writeSquare = (bg: string[][], tx: number, ty: number, names: string[]) => names.forEach((c, i) => { bg[ty * 8 + (i >> 3)][tx * 8 + (i & 7)] = c; });
// The blocks from back to front. Moving apart never changes which of two is in front.
export const blocksOf = (pose: Pose) => [...pose.blocks].sort((a, b) => sum(a) - sum(b));
function drawBurst(board: Board): Shot {
  const { view, blown, facing, burst } = board, pose = poseOf(board), step = burst! - 1, spread = SPREAD[BURST_ROWS[step]], hit = view.indexOf(blown), from = pose.faces[hit].block;
  const blocks = blocksOf(pose).map((block) => { const d = add(block, from, -1), to = block.map((v, i) => v + Math.sign(d[i]) * spread[Math.abs(d[i])]); return { block, to, ring: Math.max(...d.map(Math.abs)) }; });
  const looks = view.map((id) => contents(board, id, false)), { grid, slots, thing } = inHalves(pose, blocks, looks);
  const bg: string[][] = Array.from({ length: H }, () => Array(W).fill(D));
  writeBack(bg, board.back || usual(board.shape).back, (_, ty) => ty < 2, { ...BACK_INK, '+': D, o: D }); // the top keeps its background, but only the stars show
  for (let ty = 2; ty < H / 8; ty++) for (let tx = 0; tx < W / 8; tx++) writeSquare(bg, tx, ty, burstSquare(kindOf(tx, ty), grid.get(halfAt(tx, ty, true)) || 0, grid.get(halfAt(tx, ty, false)) || 0));
  writeTop(bg, board, 'in');
  writeLost(bg, board);
  const sprites = hit < pose.full ? [...cursorSprites(pose, hit), ...blastSprites(pose, hit)] : [];
  // The mines go off as the blocks they are on start to move. One that is behind another block does not show.
  for (const { block, to, ring } of blocks) slots(block).forEach((slot, side) => {
    if (slot === undefined || slot >= pose.full || looks[slot].picture !== 'mine') return;
    const [x, y] = onScreen(to), [was, wasY] = onScreen(block), [c, r, upper] = [[1, 0, false], [0, 2, true], [3, 2, false]][side] as [number, number, boolean], tx = x / 8 - 2 + c, ty = y / 8 - 2 + r;
    if (tx < 0 || tx > 19 || ty < 2 || ty > 16 || grid.get(halfAt(tx, ty, upper)) !== thing(slot, side)) return;
    const picture = spritePicture(pose, slot, step < BURST_OUT && ring === burst ? 'boom' : 'mine', themeOf(board));
    sprites.push({ ...picture, x: picture.x + x - was, y: picture.y + y - wasY });
  });
  const [mx, my] = onScreen(from), dot = PICTURES.dot.split(' ').flatMap((row, v) => [...row].flatMap((c, u) => (c === '#' ? [[u, v]] : [])));
  SPARKS.forEach(([dx, dy], i) => {
    const x = mx - 3 + dx * burst!, y = my - 4 + dy * burst!;
    if (x >= 0 && x <= W - 8 && y >= 16 && y <= 128) sprites.push({ x, y, pixels: dot.map(([u, v]) => [u, v, i & 1 ? 'n7' : 'n5']) });
  });
  return { bg, ...dropCrowded(sprites.slice(0, 40)), faces: facing.slice(0, 3), look: 'embers', heat: Math.min(HEATS, burst!), theme: themeOf(board) };
}

/* ---- Part way through a turn ----
 * There are three pictures in between, and they show which cells are open. A hole looks open. Turning back is the same
 * three backwards, so only SPIN_LEFT, TIP_UP and ROLL_UP are drawn. The slots are those from before the turn. */
export const TURN_STEPS = 3;
const SLIVER = 9; // pixels. Fewer would look a little better, and take much more of the cartridge: 7 adds 7 banks
const TURN_SIZE = 0.94; // it shrinks a little, so the corners stay on the screen and there are fewer squares to send
const FORWARD: ((c: number, s: number) => (p: Vec) => Vec)[] = [
  (c, s) => ([x, y, z]) => [x * c - y * s, x * s + y * c, z], // SPIN_LEFT
  (c, s) => ([x, y, z]) => [x, y * c - z * s, y * s + z * c], // TIP_UP
  (c, s) => ([x, y, z]) => [x * c - z * s, y, x * s + z * c], // ROLL_UP
];
// The palettes, for the sides A, B and C of a picture. Cn is covered, Rn is open. The first also writes the text.
export const TURN_PALETTES = [[D, 'C0', 'R0', 'n1'], [D, 'C1', 'R1', 'C2'], [D, 'C2', 'R2', 'C1'],
  [D, 'C0', 'C1', 'R1'], [D, 'R0', 'C1', 'R1'], [D, 'C0', 'C2', 'R2'], [D, 'R0', 'C2', 'R2']];

// The squares of one picture: which cells are in each, and where. Slivers copy the biggest cell on their side of the
// shape, which keeps the number of tiles down.
function turnSquares(pose: Pose, axis: number, step: number) {
  const angle = (Math.PI / 2) * step / (TURN_STEPS + 1), spin = FORWARD[axis](Math.cos(angle), Math.sin(angle));
  const project = (p: Vec) => onScreen(spin(p.map((v) => v * TURN_SIZE)));
  const map: (number | null)[][] = Array.from({ length: H }, () => Array(W).fill(null)), depth: number[][] = Array.from({ length: H }, () => Array(W).fill(-99));
  const spots: (number[] | null)[] = pose.faces.map(() => null), showing = NORMALS.map((n) => sum(spin(n)) > 0.05);
  pose.faces.forEach(({ side, middle }, slot) => {
    if (!showing[side]) return; // facing away
    const [i, j] = [0, 1, 2].filter((k) => !NORMALS[side][k]), edge = (k: number) => [0, 1, 2].map((m) => +(m === k));
    const corner = add(add(middle, edge(i), -0.5), edge(j), -0.5), o = project(corner);
    const [ax, ay] = add(project(add(corner, edge(i))), o, -1), [bx, by] = add(project(add(corner, edge(j))), o, -1);
    const det = ax * by - ay * bx, wideA = Math.max(Math.abs(bx), Math.abs(by)) / Math.abs(det) / 2, wideB = Math.max(Math.abs(ax), Math.abs(ay)) / Math.abs(det) / 2;
    const near0 = sum(spin(corner)), nearA = sum(spin(edge(i))), nearB = sum(spin(edge(j)));
    const xs = [0, ax, bx, ax + bx].map((v) => v + o[0]), ys = [0, ay, by, ay + by].map((v) => v + o[1]);
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(H - 1, Math.max(...ys)); y++) for (let x = Math.max(0, Math.floor(Math.min(...xs))); x <= Math.min(W - 1, Math.max(...xs)); x++) {
      const dx = x + 0.5 - o[0], dy = y + 0.5 - o[1], a = (dx * by - dy * bx) / det, b = (dy * ax - dx * ay) / det;
      if (a < 0 || b < 0 || a >= 1 || b >= 1) continue;
      const d = near0 + a * nearA + b * nearB;
      if (d <= depth[y][x] + 0.001) continue;
      depth[y][x] = d;
      map[y][x] = Math.min(a, 1 - a) < wideA || Math.min(b, 1 - b) < wideB ? null : slot; // null on the lines
    }
    const across = Math.abs(det) / Math.max(Math.abs(by), Math.abs(ay)), down = Math.abs(det) / Math.max(Math.abs(bx), Math.abs(ax));
    if (across >= 7 && down >= 7) spots[slot] = [Math.round(o[0] + (ax + bx) / 2) - 3, Math.round(o[1] + (ay + by) / 2) - 4]; // else too thin for a number
  });
  // No number on a cell with something in front of its middle.
  spots.forEach((spot, slot) => { if (spot && ![[1, 2], [4, 2], [1, 5], [4, 5]].every(([u, v]) => { const at = map[spot[1] + v]?.[spot[0] + u]; return at === slot || at === null; })) spots[slot] = null; });

  const squares: TurnSquare[] = [];
  for (let ty = 0; ty < H / 8; ty++) for (let tx = 0; tx < W / 8; tx++) {
    const pixels = Array.from({ length: 64 }, (_, i) => map[ty * 8 + (i >> 3)][tx * 8 + (i & 7)]), size: Record<number, number> = {};
    for (const s of pixels) if (s !== null) size[s] = (size[s] || 0) + 1;
    const all = Object.keys(size).map(Number).sort((p, q) => size[q] - size[p] || p - q);
    if (!all.length || (all.length === 1 && size[all[0]] < 3)) continue;
    const slots = all.filter((s, i) => !i || size[s] >= SLIVER).slice(0, 3), sideOf = (s: number) => pose.faces[s].side;
    const standIn = (s: number) => (slots.includes(s) ? s : slots.find((k) => sideOf(k) === sideOf(s)) ?? slots[0]);
    squares.push({ tx, ty, slots, sides: slots.map(sideOf), pixels: pixels.map((s) => (s === null ? -1 : slots.indexOf(standIn(s)))) });
  }
  return { squares, spots, showing };
}

// The tile for a square when some of its cells are open: a palette, and a colour name for each pixel. Not every mix of
// colours has a palette, so this picks the one that is wrong least.
function squareTile({ slots, sides, pixels }: TurnSquare, states: number, order: (number | undefined)[]): TurnTile {
  const names = slots.map((_, k) => `${(states >> k) & 1 ? 'R' : 'C'}${order.indexOf(sides[k])}`), size = slots.map((_, k) => pixels.filter((p) => p === k).length);
  let best: { cost: number; palette: number; swapped: string[] } | undefined;
  for (const [i, palette] of TURN_PALETTES.entries()) {
    let cost = 0;
    const swapped = names.map((n, k) => {
      if (palette.includes(n)) return n;
      const swap = palette.filter((c) => c !== D && c !== 'n1').sort((p, q) => +(p[0] !== n[0]) - +(q[0] !== n[0]))[0];
      cost += size[k] * (swap[0] !== n[0] ? 20 : n[0] === 'R' ? 1 : 5);
      return swap;
    });
    if (!best || cost < best.cost) best = { cost, palette: i, swapped };
  }
  const { cost, palette, swapped } = best!;
  return { cost, palette, names: pixels.map((p) => (p < 0 ? D : swapped[p])) };
}

// What is the same for every shape: which sides are A, B and C, and how light they are part way round.
const PLANS: TurnPlan[] = [];
export function turnPlan(axis: number, step: number): TurnPlan {
  return PLANS[axis * TURN_STEPS + step - 1] ||= (() => {
    const { squares, showing } = turnSquares(shapeOf(0).poses[0], axis, step), sides = showing.flatMap((s, i) => (s ? [i] : []));
    const orders: (number | undefined)[][] = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]].map((o) => o.map((i) => sides[i]));
    // The background is in the colours of side A. The top stays where it is in a spin, so there it should not change.
    const steady = axis ? orders : orders.filter((o) => o[0] === 0);
    const wrong = (order: (number | undefined)[]) => squares.reduce((t, sq) => { for (let n = 0; n < 1 << sq.slots.length; n++) t += squareTile(sq, n, order).cost; return t; }, 0);
    const order = steady.map((o) => ({ o, w: wrong(o) })).sort((p, q) => p.w - q.w)[0].o;
    // The light slides from where a side was to where it is going.
    const light = (theme: number) => order.map((side) => {
      if (side === undefined) return [0, 0];
      const inView = (i: number) => (i < 3 ? i : null), from = inView(side), to = inView(TURN_FACES[axis * 2].indexOf(side)), t = step / (TURN_STEPS + 1);
      return [THEMES[theme].covered, THEMES[theme].open].map((l) => l[(from ?? to)!] * (1 - t) + l[(to ?? from)!] * t);
    });
    return { order, light };
  })();
}
export const turnColour = ({ light }: TurnPlan, i: number, face: number, open: boolean, theme = 0) => lightOf(theme, face, light(theme)[i][open ? 1 : 0]);

export function turnPicture(pose: Pose, axis: number, step: number): TurnPicture {
  pose.pictures ||= [];
  return pose.pictures[axis * TURN_STEPS + step - 1] ||= (() => {
    const { squares, spots } = turnSquares(pose, axis, step), { order } = turnPlan(axis, step);
    return { squares, spots, tables: squares.map((sq) => Array.from({ length: 1 << sq.slots.length }, (_, states) => squareTile(sq, states, order))) };
  })();
}

// The board after a turn. The cursor is left for the game to place.
export function turned<B extends Pick<Board, 'shape' | 'pose' | 'view' | 'facing'>>(board: B, turn: number): B {
  const pose = poseOf(board);
  return { ...board, pose: pose.next[turn], view: pose.from[turn].map((s) => board.view[s]), facing: TURN_FACES[turn].map((side) => board.facing[side]) };
}

/* The screen at step 0, 1 or 2 of a turn. board is as it was before the turn. */
export function drawTurn(board: Board, turn: number, step: number): Shot {
  const back = turn & 1, axis = turn >> 1, at = back ? turned(board, turn) : board, number = back ? TURN_STEPS - step : step + 1;
  const picture = turnPicture(poseOf(at), axis, number), plan = turnPlan(axis, number), theme = themeOf(board), looks = at.view.map((id) => contents(at, id, false));
  const bg: string[][] = Array.from({ length: H }, () => Array(W).fill(D)), sprites: Sprite[] = [], hasArrows = board.state <= PLAY && !board.noArrows;
  writeBack(bg, backOf(board), (tx, ty) => !picture.squares.some((q) => q.tx === tx && q.ty === ty), { '.': D, '+': 'C0', o: 'R0', '#': 'n1' });
  writeTop(bg, board);
  picture.squares.forEach(({ tx, ty, slots }, i) => {
    const states = slots.reduce((n, s, k) => n | +(looks[s].base === 'open' || looks[s].base === 'hole') << k, 0);
    picture.tables[i][states].names.forEach((n, p) => { bg[ty * 8 + (p >> 3)][tx * 8 + (p & 7)] = n; });
  });
  if (board.state === WON) writeWon(bg, board); // it may be turning by itself, and then this should not blink
  looks.forEach(({ picture: name }, s) => {
    const spot = picture.spots[s];
    if (!name || !spot || sprites.length === (hasArrows ? 40 - ARROW_PLACES.length : 40)) return;
    const [x, y] = spot;
    sprites.push({ x: x - +(name === 'star'), y, pixels: PICTURES[name].split(' ').flatMap((row, v) => [...row].flatMap((c, u): Pixel[] => (c === '.' ? [] : [[u, v, c === 'o' || c === 's' ? D : c === 'r' ? 'n8' : spriteInk(name, theme)]]))) });
  });
  if (hasArrows) sprites.push(...arrowSprites(poseOf(board).faces[board.cursor].side, theme)); // the same ones until it stops
  const names: Record<string, Colour> = { Cl: faceColour(board.facing[1], 1, false, theme), ...wonNames(board) };
  plan.order.forEach((side, i) => { if (side !== undefined) for (const open of [false, true]) names[`${open ? 'R' : 'C'}${i}`] = turnColour(plan, i, at.facing[side], open, theme); });
  if (hasWinRays(board)) names.R0 = colourOf('ray', [], theme);
  return { bg, ...dropCrowded(sprites), names, look: lookOf(board), glow: board.glow, theme };
}

// The colour of every pixel, as [r, g, b] from 0 to 31.
export function flatten({ bg, sprites, faces, names, look, glow, heat, theme }: Omit<Shot, 'dropped'>): Colour[] {
  const px = bg.map((r, y) => r.map((c) => (c === 'n1' && (y < TEXT_TOP || y >= TEXT_BOTTOM) ? 'text' : c)));
  for (const s of [...sprites].reverse()) for (const [x, y, c] of s.pixels) if (px[s.y + y] && s.x + x >= 0 && s.x + x < W) px[s.y + y][s.x + x] = c;
  const colours: Record<string, Colour> = {};
  return px.flat().map((c) => (colours[c] ||= tinted(c, names?.[c] || colourOf(c === 'text' ? 'n1' : c, faces, theme), look, glow, heat)));
}

/* ---- A part-played board, for pictures and tests ----
 * Opens a first cell, then plays only moves that a number proves, for up to `moves` moves. */
export function random(seed: number) { return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export function play(seed: number, moves: number, shape = 0): Board {
  const rnd = random(seed), { near, cells, poses } = shapeOf(shape), mine = Array(cells).fill(false), mark = Array(cells).fill(COVERED);
  for (const i of goneFrom(shape)) mark[i] = HOLE;
  for (let left = SHAPES[shape].holes || 0; left;) { const i = (rnd() * cells) | 0; if (canBeHole(near, mark, i)) { mark[i] = HOLE; left--; } }
  const count = Array(cells).fill(0);
  let first: number;
  do first = (rnd() * poses[0].full) | 0; while (mark[first] === HOLE);
  for (let left = SHAPES[shape].mines; left;) {
    const i = (rnd() * cells) | 0;
    if (mine[i] || mark[i] === HOLE || i === first || near[first].includes(i) || near[i].some((j) => count[j] === 9)) continue; // there is no picture of a 10
    mine[i] = true;
    for (const j of near[i]) count[j]++;
    left--;
  }
  const open = (i: number) => { if (mark[i] !== COVERED) return; mark[i] = OPENED; if (!count[i]) near[i].forEach(open); };
  open(first);
  for (let m = 0; m < moves; m++) {
    const choices: (() => void)[] = [];
    near.forEach((n, i) => {
      if (mark[i] !== OPENED || !count[i]) return;
      const covered = n.filter((j) => mark[j] === COVERED), flags = n.filter((j) => mark[j] === FLAGGED).length;
      if (covered.length && covered.length + flags === count[i]) choices.push(() => covered.forEach((j) => { mark[j] = FLAGGED; }));
      else if (covered.length && flags === count[i]) choices.push(() => covered.forEach(open));
    });
    if (!choices.length) break;
    choices[(rnd() * choices.length) | 0]();
  }
  return { shape, pose: 0, facing: [0, 1, 2, 3, 4, 5], state: PLAY, view: near.map((_, i) => i), mine, mark, count, cursor: first, seconds: 47, nearOnly: false, blown: -1 };
}
// Every cell keeps at least this many neighbours, so none is a pure guess and none is cut off.
export const NEAR_LEFT = 4;
export const canBeHole = (near: number[][], mark: number[], i: number) => mark[i] !== HOLE && near[i].every((j) => mark[j] === HOLE || near[j].filter((k) => mark[k] !== HOLE).length > NEAR_LEFT);
