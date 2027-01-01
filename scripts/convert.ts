// Turns model.ts into data for the Game Boy, in build:
// - art.c and art.h: small tables that go with the code
// - art1.c: small tables for the code in the second 16 KB, which is bank 1
// - banks.bin: everything big, in 16 KB parts ("banks") that the cartridge can swap in one at a time.
//   addbanks.ts puts it in the finished game. Compiling this much data would take minutes.
import { writeFileSync, mkdirSync } from 'node:fs';
import * as model from './model.ts';
import type { Colour, Picture, Pose } from './model.ts';
import { BG_PALETTES, CELLS, D, FONT, LEVELS, NEAR, PICTURE_NAMES, SHAPES, SPRITE_PALETTES, THEMES, TURN_STEPS } from './model.ts';
import * as cheer from './cheer.ts';
import { MAP_FIRST, MARK_FIRST, SPOTS, WORLD_SIZE, WORLD_SPOTS, mapData } from './map.ts';
import * as music from './music.ts';
import * as page from './page.ts';
import * as title from './title.ts';
import { titleData } from './titledata.ts';


const outDir = process.argv.at(-1)!;
const rgb = ([r, g, b]: Colour) => r | (g << 5) | (b << 10);
const PIC = (name: Picture) => PICTURE_NAMES.indexOf(name) + 1;
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
const fill = <T>(list: T[], length: number, value: T): T[] => [...list, ...Array(length - list.length).fill(value)];

/* ---- Banks ---- */
const BANK_BYTES = 0x4000, CODE_BANK = 1, banks: Bank[] = []; // these come after the bank with code in it
class Bank {
  number: number;
  bytes: number[] = [];
  known = new Map<string, number>();
  constructor() { this.number = CODE_BANK + banks.push(this); }
  // Adds data and says where it is. Data that is there already is not added again.
  // align is for data that has to start at a multiple of a number: the hardware copy needs 16.
  put(data: number[], align = 1): number {
    const key = data.join();
    if (align > 1) while (this.bytes.length % align) this.bytes.push(0);
    if (align > 1 || !this.known.has(key)) { this.known.set(key, BANK_BYTES + this.bytes.length); for (const v of data) this.bytes.push(v); }
    if (this.bytes.length > BANK_BYTES) throw new Error(`bank ${this.number} is too full`);
    return this.known.get(key)!;
  }
}
const word = (n: number) => [n & 255, n >> 8];
// For the list of what takes the space, which is printed at the end. Each part is the banks that were made since the last one.
const parts: { name: string; banks: Bank[] }[] = [], endPart = (name: string) => { const from = sum(parts.map((p) => p.banks.length)); parts.push({ name, banks: banks.slice(from) }); };

/* ---- Background tiles ---- */
type Tile = { tile: number; attr: number };
const tiles: number[][] = [], known = new Map<string, number>();
const bytes = (rows: number[][]) => rows.flatMap((r) => [r.reduce((n, v) => (n << 1) | (v & 1), 0), r.reduce((n, v) => (n << 1) | (v >> 1), 0)]);
// Finds or adds a tile for an 8x8 square of colour names. Mirrored squares share a tile.
function tileFor(square: string[][], palettes = BG_PALETTES, to = tiles, where = known): Tile {
  const used = [...new Set(square.flat())], palette = palettes.findIndex((p) => used.every((c) => p.includes(c)));
  if (palette < 0) throw new Error(`no palette has all of ${used}`);
  const rows = square.map((r) => r.map((c) => palettes[palette].indexOf(c)));
  const flips: [number, number[][]][] = [[0, rows], [0x20, rows.map((r) => [...r].reverse())], [0x40, [...rows].reverse()], [0x60, [...rows].reverse().map((r) => [...r].reverse())]];
  for (const [flip, r] of flips) { const tile = where.get(r.join()); if (tile !== undefined) return { tile, attr: palette | flip }; }
  where.set(rows.join(), to.length);
  to.push(bytes(rows));
  return { tile: to.length - 1, attr: palette };
}
const rowsOf = (names: string[]) => Array.from({ length: 8 }, (_, y) => names.slice(y * 8, y * 8 + 8));
const letters = (picture: string, x0: number) => Array.from({ length: 8 }, (_, y) => Array.from({ length: 8 }, (_, x) => picture.split(' ')[y]?.[x - x0] || '.'));
tileFor(letters('', 0).map((r) => r.map(() => D))); // tile 0 is blank
const fontIndex = Array(64).fill(0);
for (const { name } of SHAPES) if (name.length > 7 || [...name].some((c) => !FONT[c])) throw new Error(`cannot write ${name}: 7 letters at most, and only those in FONT`);
// What only a lost game shows gets tiles that come with the rays, over ones that a lost game has no use for.
const lostTiles: number[][] = [], lostKnown = new Map<string, number>();
const textTile = (square: string[][], isLost = false) => {
  const { tile, attr } = isLost ? tileFor(square, BG_PALETTES, lostTiles, lostKnown) : tileFor(square);
  if (attr) throw new Error('some text is a mirrored tile, and text has no colours or flips');
  return tile;
};
for (const [ch, picture] of Object.entries(FONT))
  fontIndex[ch.charCodeAt(0) - 32] = textTile(letters(picture, model.letterX(ch)).map((r) => r.map((c) => (c === '#' ? 'n1' : D))), model.LOST_ONLY.includes(ch));
// The digits in the corners are a pixel lower. tileFor finds the ones that are others turned over.
const lower = (rows: string[]) => letters(['', ...rows].join(' '), 1), highDigits = model.HIGH_DIGITS.map((rows) => tileFor(lower(rows).map((r) => r.map((c) => (c === '#' ? 'n1' : D)))));
const iconFlag = tileFor(lower(model.HIGH_FLAG).map((r) => r.map((c) => (c === 'o' ? 'Cl' : c === '#' ? 'n3' : D))));
// The small words, which start part way into a square.
const smallSquares = (word: string[], { x: left, y: top } = model.HIDDEN_AT) =>
  Array.from({ length: Math.ceil((left + word[0].length) / 8) }, (_, t) => Array.from({ length: 8 }, (_, y) => Array.from({ length: 8 }, (_, x) => (word[y - top]?.[t * 8 + x - left] === '#' ? 'n1' : D))));
const hidden = smallSquares(model.HIDDEN).map((square) => textTile(square)), clear = smallSquares(model.CLEAR).map((square) => textTile(square, true));
// WORLD is only there before a game and HIDDEN only during one, so they take turns in the same tiles.
const worldTiles = smallSquares(model.WORLD, model.WORLD_AT).map((square) => bytes(square.map((r) => r.map((c) => BG_PALETTES[0].indexOf(c)))));
if (worldTiles.length !== hidden.length || hidden.some((t, i) => t !== hidden[0] + i)) throw new Error('WORLD does not fit in the tiles of HIDDEN');
const backFirst = tiles.length; // room for the tiles of a level's background, which change with the level
for (let i = 0; i < model.BACK_TILES; i++) tiles.push(Array(16).fill(0));
const textTiles = tiles.length; // these go at 128 and up, where a turning picture leaves them alone

/* ---- Squares: every 8x8 piece of a shape shows one or two slots.
 * A table gives the tile for each way those two can look:
 * look 0 covered, 1 lit up, 2 open, 3 a hole, 4 and up a picture. */
const BASES = ['covered', 'lit', 'open', 'hole'], LOOKS = BASES.length + PIC('boom');
type Square = { at: number; a: number; b: number; table: Tile[]; owned: boolean };
function squaresOf(pose: Pose): Square[] {
  const squares: Square[] = [];
  const drawable = (slot: number) => (slot < pose.full ? PICTURE_NAMES.slice(0, PIC('boom')).filter((p) => model.fitsBackground(pose, slot, p) || model.canOverflow(pose, slot)) : []);
  const owners = new Map<string, number>(); // the slot whose picture is in a square
  for (let s = 0; s < pose.full; s++) for (const name of drawable(s)) {
    const [px, py] = model.pictureAt(pose, s);
    model.artOf(name, pose.faces[s].side).split(' ').forEach((row, v) => [...row].forEach((c, u) => {
      if (c === '.') return;
      const at = `${(px + u) >> 3},${(py + v) >> 3}`;
      if ((owners.get(at) ?? s) !== s) throw new Error('two pictures share a square');
      owners.set(at, s);
    }));
  }
  const lookNumber = (n: number, s: number): model.CellLook => {
    if (n < BASES.length) return { base: BASES[n], picture: null };
    const picture = PICTURE_NAMES[n - BASES.length];
    return { base: picture === 'flag' || picture === 'cross' ? 'covered' : 'open', picture: drawable(s).includes(picture) ? picture : null };
  };
  for (let ty = 2; ty < 18; ty++) for (let tx = 0; tx < 20; tx++) {
    const pixels = Array.from({ length: 64 }, (_, i) => pose.map[ty * 8 + (i >> 3)][tx * 8 + (i & 7)]);
    const slots = [...new Set(pixels.flatMap((c) => (c && c.p && c.q ? [c.slot] : [])))];
    if (!slots.length) continue;
    if (slots.length > 2) throw new Error(`square ${tx},${ty} shows ${slots.length} slots`);
    const owner = owners.get(`${tx},${ty}`), a = owner ?? slots[0], b = slots.find((s) => s !== a) ?? a, table: Tile[] = [];
    for (let la = 0; la < (owner === undefined ? BASES.length : LOOKS); la++) for (let lb = 0; lb < BASES.length; lb++) {
      const looks = { [b]: lookNumber(lb, b), [a]: lookNumber(la, a) };
      table.push(tileFor(Array.from({ length: 8 }, (_, y) => Array.from({ length: 8 }, (_, x) => model.background(pose, tx * 8 + x, ty * 8 + y, (s) => looks[s])))));
    }
    squares.push({ at: (ty - 2) * 32 + tx, a, b, table, owned: owner !== undefined });
  }
  return squares;
}
// The squares round the shape, where the background meets it. They need too many tiles to have them all in video memory,
// so each pose has its own. They are sent when the shape stops there.
function rimOf(pose: Pose, back: string) {
  const own: number[] = [], squares = pose.rim.map(([tx, ty]) => {
    const before = tiles.length, { tile, attr } = tileFor(rowsOf(model.rimSquare(pose, back, tx, ty)));
    if (tile < before && !own.includes(tile)) return { tile, attr, at: (ty - 2) * 32 + tx }; // one that is always there
    if (tile >= before) own.push(tile);
    return { own: own.indexOf(tile), attr, at: (ty - 2) * 32 + tx };
  });
  const first = tiles.length - own.length, art = tiles.splice(first);
  for (const [key, tile] of known) if (tile >= first) known.delete(key);
  return { squares, tiles: art };
}

const shapes = SHAPES.map((_, i) => model.shapeOf(i)), different = [...new Set(shapes)], poses = different.flatMap((s) => s.poses);
const poseSquares = poses.map(squaresOf);
// A lost game never lights up a cell or hides a number, so it has no use for some tiles. Those get numbers next to each other, just
// after the background's, and the rays go over them. They are put back when the next game starts.
const LIT = BASES.indexOf('lit'), DOT = BASES.length + PIC('dot') - 1, needed = new Set(poseSquares.flat().flatMap((q) => q.table.flatMap((t, i) => (((i / BASES.length) | 0) !== LIT && i % BASES.length !== LIT && ((i / BASES.length) | 0) !== DOT ? [t.tile] : []))));
// A won one has only covered cells and holes, so it needs even fewer. Those come first, which leaves the last LOW_ROOM of the first 128 free
// for what a win has no room for with the rays.
const isWonLook = (n: number) => [(n / BASES.length) | 0, n % BASES.length].every((l) => BASES[l] === 'covered' || BASES[l] === 'hole'), LOW_ROOM = 24;
const forWin = new Set(poseSquares.flat().flatMap((q) => q.table.flatMap((t, i) => (isWonLook(i) ? [t.tile] : []))));
const shapeOrder = Array.from({ length: tiles.length - textTiles }, (_, i) => textTiles + i), wanted = [true, false].flatMap((isFirst) => shapeOrder.filter((t) => needed.has(t) && forWin.has(t) === isFirst)), spare = shapeOrder.filter((t) => !needed.has(t));
const spareNow = new Set(spare.map((_, i) => textTiles + Math.min(128, wanted.length) + i)), lowNow = new Set(Array.from({ length: LOW_ROOM }, (_, i) => textTiles + 128 - LOW_ROOM + i));
if (forWin.size > 128 - LOW_ROOM) throw new Error('a won shape needs too many tiles');
const newOrder = [...wanted.slice(0, 128), ...spare, ...wanted.slice(128)], newPlace = new Map(newOrder.map((t, i) => [t, textTiles + i])), oldTiles = [...tiles];
newOrder.forEach((t, i) => { tiles[textTiles + i] = oldTiles[t]; });
for (const [key, t] of known) known.set(key, newPlace.get(t) ?? t);
for (const q of poseSquares.flat()) for (const t of q.table) t.tile = newPlace.get(t.tile) ?? t.tile;
// The rays: a tile and its flips for every square of the screen, and then for each pose, the squares where they meet the shape.
const rayTiles: number[][] = [], rayKnown = new Map<string, number>(), raySquare = (tx: number, ty: number) => rowsOf([...model.backArt(model.RAYS, tx, ty)].map((c) => model.BACK_INK[c]));
const rayMap = Array.from({ length: 18 * 32 }, (_, i): Tile => (i % 32 < 20 ? tileFor(raySquare(i % 32, i >> 5), BG_PALETTES, rayTiles, rayKnown) : { tile: 0, attr: 0 }));
// Some squares of the rays are always behind the shape, even in a turn. They need no tile.
const raysSeen = new Set(poses.flatMap((pose) => {
  const all = Array.from({ length: 18 * 20 }, (_, i) => i), hidden = [new Set([...poseSquares[poses.indexOf(pose)].map((q) => q.at + 64), ...pose.rim.map(([tx, ty]) => ty * 32 + tx)]), ...[0, 1, 2].flatMap((axis) => [1, 2, 3].map((step) => new Set(model.turnPicture(pose, axis, step).squares.map(({ tx, ty }) => ty * 32 + tx))))];
  return all.map((i) => ((i / 20) | 0) * 32 + (i % 20)).filter((at) => hidden.some((h) => !h.has(at)));
}));
const rayNumber = new Map([...new Set([...raysSeen].map((at) => rayMap[at].tile))].sort((a, b) => a - b).map((t, i) => [t, i])), rayArt = [...rayNumber.keys()].map((t) => rayTiles[t]);
interface RaySquare extends Tile { from: 'rays' | 'shape' | 'own'; at: number }
const poseRays = poses.map((pose) => {
  const own: number[][] = [], ownKnown = new Map<string, number>(), all = [...rayKnown].filter(([, t]) => rayNumber.has(t)), seen = new Map(all), kept = new Map([...known].filter(([, t]) => t < backFirst || (t >= textTiles && !spareNow.has(t) && !lowNow.has(t))));
  const squares = pose.rim.map(([tx, ty]): RaySquare => {
    const names = rowsOf(model.rimSquare(pose, model.RAYS, tx, ty)), at = (ty - 2) * 32 + tx, none: number[][] = [];
    for (const [from, where] of [['rays', seen], ['shape', kept]] as const) { const t = tileFor(names, BG_PALETTES, none, new Map(where)); if (!none.length) return { ...t, tile: from === 'rays' ? rayNumber.get(t.tile)! : t.tile, from, at }; none.pop(); }
    return { ...tileFor(names, BG_PALETTES, own, ownKnown), from: 'own', at };
  });
  return { squares, tiles: own };
});
const poseRims = poses.map((pose) => model.BACK_NAMES.map((back): ReturnType<typeof rimOf> | null => rimOf(pose, back)));

/* ---- Sprites ---- */
const spriteTile = (pixels: number[][]) => {
  const rows = Array.from({ length: 8 }, () => Array(8).fill(0));
  for (const [x, y, v] of pixels) rows[y][x] = v;
  return bytes(rows);
};
const drawn = (art: string, ink: number, pole = 0, inside = 0) => spriteTile(art.split(' ').flatMap((r, y) => [...r].flatMap((c, x) => (c === '.' ? [] : [[x, y, c === 'o' ? pole : c === 's' ? 2 : c === 'r' ? inside : ink]]))));
const sprites = PICTURE_NAMES.map((p) => drawn(model.PICTURES[p], p === 'boom' || p === 'blast' ? 3 : 1, 2, 1));
const whitePole = sprites.push(drawn(model.PICTURES.flag, 1, 3)) - 1, cursorFirst = sprites.length;
const cube0 = shapes[0].poses[0], EXAMPLES = [0, 16, 32]; // one slot on each side
const cursorAt: number[][] = [], blastTiles: number[][] = [], blastAt: number[][] = [], blastFirst: number[] = [];
for (const s of EXAMPLES) {
  const [px, py] = model.pictureAt(cube0, s);
  for (const piece of model.cursorSprites(cube0, s)) {
    sprites.push(spriteTile(piece.pixels.map(([x, y, c]) => [x, y, c === 'yellow' ? 2 : 3])));
    cursorAt.push([piece.x - px, piece.y - py]);
  }
  blastFirst.push(blastTiles.length);
  for (const piece of model.blastSprites(cube0, s)) {
    blastTiles.push(spriteTile(piece.pixels.map(([x, y, c]) => [x, y, c === 'white' ? 3 : 1])));
    blastAt.push([piece.x - px, piece.y - py]);
  }
}
blastFirst.push(blastTiles.length);
// Leaning digits go wherever there is room left: with the sprites, with the explosion, and the rest after the background tiles.
const FIRST_PART = 96, SECOND_TILE = 32, ICON_TILE = 128 - model.ICONS.length - model.ARROWS.length - cheer.SPARK_ART.length, ARROW_TILE = ICON_TILE + model.ICONS.length, SPARK_TILE = ARROW_TILE + model.ARROWS.length;
const leaning: number[][] = [], leaningAt = [1, 2].flatMap((side) => [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n): { tile: number; bank: number; last?: boolean } => {
  const tile = drawn(model.artOf(n, side), 1);
  if (sprites.length < SECOND_TILE) return { tile: sprites.push(tile) - 1, bank: 0 };
  if (blastTiles.length < 128 - FIRST_PART) return { tile: FIRST_PART + blastTiles.push(tile) - 1, bank: 8 };
  return { tile: leaning.push(tile) - 1, bank: 0, last: true };
}));
for (const at of leaningAt) if (at.last) at.tile += 256 - leaning.length;
// The explosion uses the palette of the 8, which turns red after a loss.
const RED_SPRITE = 7, spritePalettes = (theme: number) => PICTURE_NAMES.map((p) => { const ink = model.spriteInk(p, theme); return p === 'blast' ? RED_SPRITE : ink === 'white' ? 2 : ink === 'n9' ? 6 : +ink[1] - 1; });
// A star has the tile of the last picture after a win. Its colours are 2 and 3 of the first palette, which are the cursor's in a game.
const lastPicture = sprites[PIC('blast') - 1], starTile = drawn(model.PICTURES.star.replaceAll('s', '-').replaceAll('#', 'o').replaceAll('-', '#'), 3, 2);

/* ---- Where tiles go in video memory ----
 * Bank 0, 0x9000: the shape's tiles, 0 to 127. 0x8800: text, more of the shape's tiles, and some leaning digits, 128 to 255.
 * Bank 0, 0x8000: sprites, then the second part of the middle turning picture, and at the end the debug menu's icons, the arrows and the sparks.
 * Bank 1, 0x8000: the first part of the middle turning picture, then the explosion and more leaning digits. 0x8800 and up: the other two,
 * which end before tile MORE_FIRST at 0x9000. After that come any more of the shape's tiles, and then the squares round it. */
const MORE_FIRST = 58, leaningFirst = 256 - leaning.length, shapeTiles = tiles.length - textTiles;
const place = (tile: number) => (tile < textTiles ? 128 + tile : tile - textTiles < 128 ? tile - textTiles : tile < leaningFirst ? tile : MORE_FIRST + tile - leaningFirst);
const isMore = (tile: number) => tile >= leaningFirst, more = tiles.slice(leaningFirst);
console.log(`boombox: ${textTiles} text tiles, ${shapeTiles} for the shapes, ${sprites.length} + ${leaning.length} + ${blastTiles.length} for sprites, ${more.length} in the spare place`);
const RIM_FIRST = MORE_FIRST + more.length;
// The squares round a shape go in the last tiles there. Any more go at the end of the background's own, if it has some to spare.
const rimRoom = (back: string) => 128 - RIM_FIRST + model.BACK_TILES - model.BACKDROPS[back].tiles.length;
// The debug menu can put any background behind any shape, as long as there is room for it. This says which, as a bit for each.
const backsOf = different.map((s) => {
  const rims = s.poses.map((p) => poseRims[poses.indexOf(p)]), fits = model.BACK_NAMES.map((name, b) => LEVELS.some((l) => shapes[l.shape] === s && l.back === name) || rims.every((r) => r[b]!.tiles.length <= rimRoom(name)));
  for (const r of rims) fits.forEach((fit, b) => { if (!fit) r[b] = null; });
  return fits.reduce((n, fit, b) => n | (+fit << b), 0);
});
const RIM_TILES = Math.max(...poseRims.flat().map((r) => r?.tiles.length || 0)), rimsFit = poseRims.every((rims) => rims.every((r, b) => !r || r.tiles.length <= rimRoom(model.BACK_NAMES[b])));
console.log(`boombox: backgrounds that fit each shape: ${backsOf.map((n) => n.toString(2).padStart(model.BACK_NAMES.length, '0')).join(' ')}`);
console.log(`boombox: up to ${RIM_TILES} for the squares round a shape, and room for ${128 - RIM_FIRST} and up to ${model.BACK_TILES - 1} more`);
// The squares where the rays meet the shape go in the usual place for those, and any that do not fit go after the rays.
const RIM_ROOM = 128 - RIM_FIRST, RAY_FIRST = 128 + textTiles, LOST_FIRST = RAY_FIRST + rayArt.length, RIM_MORE_FIRST = LOST_FIRST + lostTiles.length, RAY_RIM_TILES = Math.max(...poseRays.map((r) => r.tiles.length));
const RAY_ROOM = Math.min(spare.length, leaningFirst - RAY_FIRST), RAYS_IN_ALL = rayArt.length + lostTiles.length + Math.max(0, RAY_RIM_TILES - RIM_ROOM);
console.log(`boombox: after a loss, ${rayArt.length} for the rays, ${lostTiles.length} for text and up to ${RAY_RIM_TILES} where they meet the shape: ${RAYS_IN_ALL}, and room for ${RAY_ROOM}`);
if (RAYS_IN_ALL > RAY_ROOM) throw new Error('too many tiles for the rays');
if (!rimsFit || blastTiles.length > 128 - FIRST_PART || sprites.length > SECOND_TILE) throw new Error('too many tiles');

/* ---- After a win ----
 * The rays go where those of a loss do, and right after them come SOLVED! and the mark after BEST. All of it has to be at 128 and up, where a
 * turn leaves it alone. There are no numbers then, so the leaning digits at the end can go too. The banner's two lines go over digits as
 * well, and so do the squares where the rays meet the shape, if they need more room.
 * All but the rays are in the palette that only red things use. */
for (const [i, squares] of poseSquares.entries()) for (const q of squares) for (const [n, t] of q.table.entries()) {
  if (isWonLook(n) && (t.attr & 7) === model.RED_PLACE) throw new Error(`pose ${i} needs red after a win`);
}
const winArt = model.bannerOf(''), winTile = (tx: number, ty: number, px = winArt) => bytes(Array.from({ length: 8 }, (_, y) => px[ty * 8 + y].slice(tx * 8, tx * 8 + 8).map((c) => model.WON_PALETTE.indexOf(c))));
const lowTiles = [winTile(0, 0), winTile(0, model.BANNER_ROWS - 1)], solvedTiles = [...[1, 2].flatMap((ty) => Array.from({ length: model.SOLVED_WIDE }, (_, i) => winTile(model.SOLVED_AT + i, ty))), winTile((21 - 1) >> 1, 3, model.bannerOf(model.MARK))];
const LOW_FIRST = 128 - LOW_ROOM, WIN_RIM_FIRST = LOW_FIRST + lowTiles.length, LOW_COUNT = lowTiles.length + Math.max(0, RAY_RIM_TILES - RIM_ROOM), WIN_IN_ALL = rayArt.length + solvedTiles.length, WIN_ROOM = RAY_ROOM + (RAY_FIRST + RAY_ROOM === leaningFirst ? leaning.length : 0);
console.log(`boombox: after a win, ${rayArt.length} for the rays and ${solvedTiles.length} for SOLVED!: ${WIN_IN_ALL}, and room for ${WIN_ROOM}. ${LOW_COUNT} go over digits, and there is room for ${LOW_ROOM}`);
if (WIN_IN_ALL > WIN_ROOM || LOW_COUNT > LOW_ROOM) throw new Error('too many tiles for a win');
// The level's background is still there with the banner, when the tiles of a win are too.
for (const [i, rims] of poseRims.entries()) for (const [b, r] of rims.entries()) for (const { tile } of r?.squares ?? []) if (tile !== undefined && (lowNow.has(tile) || (place(tile) >= RAY_FIRST && place(tile) < RAY_FIRST + RAY_ROOM && !isMore(tile)))) throw new Error(`pose ${i} with ${model.BACK_NAMES[b]} round it needs tile ${tile} after a win`);

const placed = Array.from({ length: 256 }, () => Array(16).fill(0));
tiles.forEach((t, i) => { if (!isMore(i)) placed[place(i)] = t; });
leaning.forEach((t, i) => { placed[leaningFirst + i] = t; });

const blank = Array(16).fill(0), first = new Bank();
const bgTilesAt = first.put(placed.flat()), spriteTilesAt = first.put(sprites.flat()), blastTilesAt = first.put(blastTiles.flat()), moreTilesAt = first.put([...more, blank].flat());

endPart('tiles');

/* ---- Turning pictures ----
 * Each square has a table with its tile for every way its cells can be open or covered. */
type Way = [tile: string, attr: number];
interface Turning { slot: number; count: number; squares: { slots: number[]; key: string; skip: number }[]; tiles: Map<string, number[]>; tables: Map<string, Way[]>; x: number[]; y: number[]; parts: Int32Array }
const turning: Turning[] = [];
poses.forEach((pose, p) => [0, 1, 2].forEach((axis) => Array.from({ length: TURN_STEPS }, (_, i) => i + 1).forEach((step) => {
  const picture = model.turnPicture(pose, axis, step), middle = step === 2, count = picture.squares.length;
  if (count > (middle ? FIRST_PART + ICON_TILE - SECOND_TILE : 128 + MORE_FIRST)) throw new Error(`a turning picture has ${count} squares`);
  const pictureTiles = new Map<string, number[]>(), tables = new Map<string, Way[]>();
  let last = 0;
  const squares = picture.squares.map(({ tx, ty, slots }, i) => {
    const vramBank = middle && i >= FIRST_PART ? 0 : 8, at = (ty - 2) * 32 + tx, skip = at - last;
    last = at;
    const table = picture.tables[i].map(({ palette, names }): Way => {
      const rows = Array.from({ length: 8 }, (_, y) => names.slice(y * 8, y * 8 + 8).map((c) => model.TURN_PALETTES[palette].indexOf(c)));
      const flips = [rows, rows.map((r) => [...r].reverse()), [...rows].reverse(), [...rows].reverse().map((r) => [...r].reverse())].map((r): [string, number[][]] => [r.join(''), r]);
      const best = flips.reduce((a, b) => (b[0] < a[0] ? b : a)); // so mirrored tiles are found in any bank
      if (!pictureTiles.has(best[0])) pictureTiles.set(best[0], bytes(best[1]));
      return [best[0], palette | (flips.indexOf(best) << 5) | vramBank];
    }), key = table.join('|');
    tables.set(key, table);
    return { slots: fill(slots, 3, CELLS).reverse(), key, skip }; // slot 96 is always covered
  });
  const spots = pose.faces.map((_, s) => picture.spots[s]);
  turning.push({ slot: p * 3 * TURN_STEPS + axis * TURN_STEPS + step - 1, count, squares, tiles: pictureTiles, tables, parts: new Int32Array(),
    x: spots.map((at) => (at ? at[0] + 8 : 0)), y: spots.map((at) => (at ? at[1] + 16 : 0)) });
})));
// Pictures that share the most tiles go in the same bank.
const left = new Set(turning), placedPictures: { bank: number; count: number; squares: number; x: number; y: number }[] = [];
// A picture's tiles and tables get numbers, because looking up numbers is much faster than looking up their contents.
const numbers = new Map<string, number>(), sizes: number[] = [], numberOf = (key: string, size: number) => { if (!numbers.has(key)) numbers.set(key, sizes.push(size) - 1); return numbers.get(key)!; };
for (const p of turning) p.parts = Int32Array.from([...[...p.tiles.keys()].map((k) => numberOf(k, 16)), ...[...p.tables].map(([k, t]) => numberOf(k, t.length * 3))]);
const adds = (p: Turning, has: Uint8Array) => {
  let n = p.squares.length * 6 + p.x.length * 2;
  for (const k of p.parts) if (!has[k]) n += sizes[k];
  return n;
};
const shapeOfPose = different.flatMap((s, d) => s.poses.map(() => d)), turnBytes = different.map(() => 0); // what each shape adds
while (left.size) {
  const has = new Uint8Array(sizes.length), list: Turning[] = [];
  let room = BANK_BYTES;
  for (;;) {
    let best: Turning | undefined, cost = Infinity;
    for (const p of left) { const n = adds(p, has); if (n <= room && (list.length ? n < cost : !best || n > cost)) { best = p; cost = n; } }
    if (!best) break;
    left.delete(best); list.push(best); room -= cost;
    turnBytes[shapeOfPose[Math.floor(best.slot / (3 * TURN_STEPS))]] += cost;
    for (const k of best.parts) has[k] = 1;
  }
  const bank = new Bank();
  for (const p of list) {
    const tables = new Map([...p.tables].map(([key, table]) => [key, bank.put(table.flatMap(([tile, attr]) => [...word(bank.put(p.tiles.get(tile)!)), attr]))]));
    placedPictures[p.slot] = { bank: bank.number, count: p.count, squares: bank.put(p.squares.flatMap((q) => [...q.slots, ...word(tables.get(q.key)!), q.skip])), x: bank.put(p.x), y: bank.put(p.y) };
  }
}

endPart('turning');

/* ---- Poses ---- */
const BASE2 = 64, BASE8 = 128, MAP_TILES = 0xd800; // the same as in game.h
let bank: Bank | null = null;
const poseAt = poses.map((pose, p) => {
  const home = different.find((s) => s.poses.includes(pose))!, squares = poseSquares[p], blocks = model.blocksOf(pose);
  const rayRim = ({ from, tile, attr }: RaySquare) => (from === 'rays' ? [RAY_FIRST + tile, attr] : from === 'shape' ? [place(tile), attr | (isMore(tile) ? 8 : 0)] : tile < RIM_ROOM ? [RIM_FIRST + tile, attr | 8] : [RIM_MORE_FIRST + tile - RIM_ROOM, attr]);
  const write = (to: Bank) => {
    const slots = Array.from({ length: pose.full }, (_, s) => s);
    const kind = pose.faces.slice(0, pose.seen).map(({ side }, s) => (side ? side + 1 : s < pose.full && model.fitsOnes(pose)[s] ? 1 : 0));
    const tableAt = squares.map((q) => to.put(q.table.flatMap((t) => [place(t.tile), t.attr | (isMore(t.tile) ? 8 : 0)])));
    const record = [pose.full, pose.seen, ...pose.next, ...pose.from.flatMap((f) => word(to.put(f))),
      ...word(to.put(pose.steps.flatMap((d) => d.flatMap((step) => [step.slot, step.turns[0] ?? 255, step.turns[1] ?? 255])))),
      ...word(to.put(squares.flatMap((q, i) => [q.owned ? q.a : BASE8 + q.a, BASE2 + q.b, ...word(tableAt[i]), ...word(MAP_TILES + q.at)]))), squares.length,
      ...word(to.put(slots.map((s) => model.pictureAt(pose, s)[0] + 8))), ...word(to.put(slots.map((s) => model.pictureAt(pose, s)[1] + 16))), // sprites count from 8 left of the screen and 16 above it
      ...word(to.put(kind)),
      ...placedPictures.slice(p * 3 * TURN_STEPS, (p + 1) * 3 * TURN_STEPS).flatMap((t) => [t.bank, t.count, ...word(t.squares), ...word(t.x), ...word(t.y)]),
      ...poseRims[p].flatMap((r) => (r ? [r.squares.length, r.tiles.length,
        ...word(to.put(r.squares.flatMap((q) => (q.own !== undefined ? [...(q.own < RIM_ROOM ? [RIM_FIRST + q.own, q.attr | 8] : [place(backFirst) + model.BACK_TILES + q.own - r.tiles.length, q.attr]), ...word(MAP_TILES + q.at)] : [place(q.tile!), q.attr | (isMore(q.tile) ? 8 : 0), ...word(MAP_TILES + q.at)])))),
        ...word(to.put(r.tiles.flat()))] : [0, 0, 0, 0, 0, 0])),
      poseRays[p].squares.length, poseRays[p].tiles.length,
      ...word(to.put(poseRays[p].squares.flatMap((q) => [...rayRim(q), ...word(MAP_TILES + q.at)]))), ...word(to.put(poseRays[p].tiles.flat())),
      blocks.length, ...word(to.put(blocks.flatMap((b) => [...b.map((v) => Math.floor(v + (model.N - 1) / 2)), ...[0, 1, 2].map((side) => pose.slotAt.get(model.add(b, model.NORMALS[side], 0.5).join()) ?? 255)]))),
      ...word(to.put(pose.faces.map((f) => blocks.findIndex((b) => b.join() === f.block.join()))))];
    return { bank: to.number, at: to.put(record), home };
  };
  try { if (!bank) throw 0; const copy = Object.assign(Object.create(Bank.prototype), { number: bank.number, bytes: [...bank.bytes], known: new Map(bank.known) }); write(copy); } catch { bank = new Bank(); }
  return write(bank);
});
endPart('shapes standing still');
// The burst: a tile and its colours for every square there can be. First 4 x 256 bytes of tiles, one lot for each kind of square, and then
// the same for the colours. The place in a lot is 16 times what is in the upper half, plus what is in the lower.
function burstTables() {
  const art: number[][] = [], artKnown = new Map<string, number>(), ways = Array(2048).fill(0);
  tileFor(Array.from({ length: 8 }, () => Array(8).fill(D)), model.BURST_PALETTES, art, artKnown);
  for (let kind = 0; kind < 4; kind++) for (let upper = 0; upper < model.THINGS; upper++) for (let lower = 0; lower < model.THINGS; lower++) {
    const { tile, attr } = tileFor(rowsOf(model.burstSquare(kind, upper, lower)), model.BURST_PALETTES, art, artKnown), at = kind * 256 + upper * 16 + lower;
    ways[at] = 128 + tile; ways[at + 1024] = attr | 8;
  }
  if (art.length > 110) throw new Error('too many tiles for the burst');
  console.log(`boombox: ${art.length} tiles for the burst`);
  if (backBank.put(ways) !== 0x4000) throw new Error('burst_asm.s needs these at the start of the bank');
  return { count: art.length, at: backBank.put(art.flat(), 16) };
}
// Backgrounds: a map for rows 2 to 17 of the screen, laid out like MAP_TILES, and its colours, then the same for rows 0 and 1, then the tiles.
const backBank = new Bank(), burst = burstTables(), none = (rows: number) => Array(rows * 32).fill(0);
const backs = model.BACK_NAMES.map((name) => {
  const { tiles: art, at } = model.BACKDROPS[name], tileAt = (tx: number, ty: number) => (tx < 20 && at(tx, ty) ? place(backFirst + at(tx, ty) - 1) : place(0));
  const rows = (from: number, to: number) => Array.from({ length: (to - from) * 32 }, (_, i) => tileAt(i % 32, from + (i >> 5)));
  const inkNumber = (c: string) => BG_PALETTES[0].indexOf(model.BACK_INK[c]);
  if (art.length > model.BACK_TILES) throw new Error(`the background ${name} has too many tiles`);
  return [rows(2, 18), none(16), rows(0, 2), none(2), fill(art.map((t) => bytes(t.split(' ').map((r) => [...r].map(inkNumber)))), model.BACK_TILES, Array(16).fill(0)).flat()].map((data) => backBank.put(data));
});
const rayPlaces = rayMap.map((t) => RAY_FIRST + (rayNumber.get(t.tile) ?? 0)), rayColours = rayMap.map((t) => t.attr), rayTilesAt = backBank.put([...rayArt, ...lostTiles].flat(), 16), smallTilesAt = backBank.put([...hidden.map((t) => tiles[t]), ...worldTiles].flat(), 16), solvedTilesAt = backBank.put(solvedTiles.flat(), 16), lowTilesAt = backBank.put(lowTiles.flat(), 16);
backs.push([...[rayPlaces.slice(64), rayColours.slice(64), rayPlaces.slice(0, 64), rayColours.slice(0, 64)].map((data) => backBank.put(data)), 0]); // these tiles are sent in another way
const nearAt = different.map((s) => { const data = s.near.flatMap((n) => fill(n, NEAR, 255)); const to = first.bytes.length + data.length > BANK_BYTES ? bank! : first; return { bank: to.number, at: to.put(data) }; });

endPart('backgrounds, and the burst');
const titles = titleData({ newBank: () => new Bank(), size: BANK_BYTES, bytes, rgb, sprites: sprites.map((t) => (t === lastPicture ? starTile : t)), blastTiles, blastFirst: FIRST_PART });

endPart('the title');

/* ---- The colours of each world, and the screens after them ---- */
const rooms: Bank[] = [], store = (data: number[], align = 1) => {
  const room = rooms.find((r) => r.bytes.length + data.length + align <= BANK_BYTES) || rooms[rooms.push(new Bank()) - 1];
  return { bank: room.number, at: room.put(data, align) };
};
const faces = [0, 1, 2, 3, 4, 5], plans = [0, 1, 2].flatMap((axis) => Array.from({ length: TURN_STEPS }, (_, i) => model.turnPlan(axis, i + 1)));
const colourOf = (theme: number) => (name: string) => rgb(model.colourOf(name, [], theme)), mapOf = <T>(f: (theme: number) => T) => THEMES.map((_, i) => f(i));
// This is a theme_t: see below.
const themesAt = store(mapOf((t) => [...[false, true].flatMap((open) => faces.flatMap((f) => [0, 1, 2].map((side) => rgb(model.faceColour(f, side, open, t))))), ...SPRITE_PALETTES.flat().map(colourOf(t)), ...[D, 'n1', 'n3', 'star', 'shade', 'ray'].map(colourOf(t))].flatMap(word)
  .concat(spritePalettes(t), [0, 1, 2, 3].flatMap((kind) => PICTURE_NAMES.map((p) => {
    const ink = model.inkOf(p), side = Math.max(0, kind - 1); // the same as fitsBackground, by kind
    return +(THEMES[t].mono && (p === 'flag' || (side && +p)) ? p !== 'flag' : (ink === 'n1' && kind > 0) || (ink === 'n3' && side === 1));
  })))).flat());
const turnColoursAt = store(mapOf((t) => plans.flatMap((p) => [0, 1, 2].flatMap((i) => faces.flatMap((f) => [false, true].flatMap((open) => word(rgb(model.turnColour(p, i, f, open, t)))))))).flat());
if (turnColoursAt.bank !== themesAt.bank) throw new Error('the colours have to be in one bank');
// The music goes in the gaps that other things left at the ends of their banks.
const tuneData = music.TUNES.map(music.tuneBytes), tunes = tuneData.map((data) => { const room = banks.find((b) => b.bytes.length + data.length < BANK_BYTES); return room ? { bank: room.number, at: room.put(data) } : store(data); });
const cheers = cheer.cheerData({ store, bytes, rgb, firstSpark: SPARK_TILE }), map = mapData({ store, bytes, rgb }), pages = page.pageData({ store, bytes, rgb, blank: place(0) });

/* ---- Output ---- */
const arrays: [type: string, name: string, data: (number | string)[]][] = [], put = (name: string, data: (number | string)[], type = 'uint8_t') => arrays.push([type, name, data]);
put('font_index', fontIndex.map((t, i) => (model.LOST_ONLY.includes(String.fromCharCode(i + 32)) ? LOST_FIRST + t : place(t))));
put('hidden_tiles', hidden.map(place));
put('high_tiles', highDigits.map((t) => place(t.tile)));
put('arrow_ways', model.ARROW_WAYS.flat()); put('arrow_places', model.ARROW_PLACES.flatMap(([x, y]) => [x + 8, y + 16]));
put('high_colours', highDigits.map((t) => t.attr)); // and which way up they are
put('clear_tiles', clear.map((t) => LOST_FIRST + t));
put('cursor_x', cursorAt.map((p) => p[0]), 'int8_t');
put('cursor_y', cursorAt.map((p) => p[1]), 'int8_t');
put('leaning_tile', leaningAt.map((at) => at.tile)); // 1 to 9 for the left side, then for the right
put('leaning_bank', leaningAt.map((at) => at.bank));
put('blast_first', blastFirst);
put('blast_x', blastAt.map((p) => p[0]), 'int8_t');
put('blast_y', blastAt.map((p) => p[1]), 'int8_t');
put('embers', Array.from({ length: model.GLOWS * 32 }, (_, i) => rgb(model.ember(i & 31, i >> 5))), 'uint16_t');
put('ember_text', model.EMBER_TEXT.map(rgb), 'uint16_t');
put('burst_colours', model.BURST_PALETTES.flat().map((c) => [D, 'n1', 'in', 'Ct', 'Rt', 'Cl', 'Rl', 'Cr', 'Rr'].indexOf(c)));
put('burst_spread', model.BURST_ROWS.flatMap((row) => model.SPREAD[row])); // four for each picture
put('spark_x', model.SPARKS.map((p) => p[0]), 'int8_t');
put('spark_y', model.SPARKS.map((p) => p[1]), 'int8_t');
put('turn_faces', model.TURN_FACES.flat());
put('turn_palettes', model.TURN_PALETTES.flat().map((c) => [D, 'n1', 'C0', 'R0', 'C1', 'R1', 'C2', 'R2'].indexOf(c)));
put('turn_side', plans.flatMap((p) => [0, 1, 2].map((i) => p.order[i] ?? 0)));
put('poses', poseAt.map((p) => `{${p.bank},(const pose_t *)${p.at}}`), 'pose_at_t');
const gone: number[] = [], goneAt = SHAPES.map((_, i) => gone.push(...model.goneFrom(i), 255) - model.goneFrom(i).length - 1);
put('gone', gone); // for each level, the cells that are always missing, then 255
put('backdrops', backs.map((to) => `{${to.map((at) => `(const uint8_t *)${at}`)}}`), 'backdrop_t');
put('shapes', SHAPES.map((s, i) => { const d = different.indexOf(shapes[i]); return `{"${s.name.padEnd(7)}",${s.mines},${s.holes || 0},${model.BACK_NAMES.indexOf(model.usual(i).back)},${backsOf[d]},gone+${goneAt[i]},${shapes[i].cells},${sum(different.slice(0, d).map((g) => g.poses.length))},${nearAt[d].bank},(const uint8_t *)${nearAt[d].at}}`; }), 'shape_t');

const places = (list: { bank: number; at: number }[]) => list.map(({ bank, at }) => `{${bank},(const uint8_t *)${at}}`);
const stillOf = (c: { map: { bank: number; at: number }; tiles: { bank: number; at: number }; count: number; colours: number[] }) => `{${c.map.bank},(const uint8_t *)${c.map.at},${c.tiles.bank},(const uint8_t *)${c.tiles.at},${c.count},{${c.colours}}}`;
const IN_WORLD = Math.max(...Array.from({ length: model.WORLDS }, (_, n) => cheer.levelsOf(n).length));
const farArrays: typeof arrays = [['far_t', 'title_scenes', places(titles.film)], ['far_t', 'title_rays', places(titles.rays)], ['far_t', 'title_floors', places(titles.floor)], ['far_t', 'title_fixed', places(titles.fixed)],
  ['far_t', 'title_maps', places(titles.maps)], ['uint16_t', 'title_tones', titles.tones],
  // maps: tiles then colours, without the line round the cube and then with it. The rest are for debug.c
  ['char', 'back_names', model.BACK_NAMES.flatMap((n) => [...n.toUpperCase().padEnd(8)].map((c) => `'${c}'`))], ['char', 'theme_names', THEMES.flatMap((t) => [...t.name.padEnd(8)].map((c) => `'${c}'`))],
  ['uint8_t', 'icon_at', model.ICONS.map(([col]) => col)],
  ['uint8_t', 'icon_tiles', [...model.ICONS.flatMap((icon) => spriteTile(model.iconSprite(icon).pixels.map(([x, y]) => [x, y, 1]))), ...model.ARROWS.flatMap((art, i) => spriteTile(art.flatMap((r, y) => [...r].flatMap((c, x): [number, number, number][] => (c === '.' ? [] : [[x, y, c === '#' ? 1 : i === 2 ? 3 : 2]]))))), ...cheers.sparkTiles]],
  ['uint8_t', 'last_picture', [...lastPicture, ...starTile]], // for a loss, then for a win
  ['level_t', 'levels', LEVELS.map((l) => `{${l.shape},${l.theme},${model.BACK_NAMES.indexOf(l.back)},${l.world},${l.number},${l.time}}`)],
  ['still_t', 'cheers', cheers.cheers.map(stillOf)], ['far_t', 'fire_film', places([cheers.film])], ['uint16_t', 'fire_colours', cheers.colours],
  ['uint8_t', 'cheer_levels', Array.from({ length: cheer.CHEERS }, (_, n) => fill(n === cheer.END ? cheer.bonuses : cheer.levelsOf(n), IN_WORLD, 255)).flat()], ['uint16_t', 'cheer_places', Array.from({ length: cheer.CHEERS }, (_, n) => fill(cheer.placesOf(n).map(([col, row]) => row * 32 + col), IN_WORLD, 0)).flat()],
  ['still_t', 'stills', [...pages, map].map(stillOf)], ['uint8_t', 'map_corner', map.corner], ['uint8_t', 'world_spots', WORLD_SPOTS.flat()], ['uint16_t', 'map_places', SPOTS.map((s) => s.row * 32 + s.col)],
  ['uint8_t', 'page_spots', page.PAGE_SPOTS.flat(2)], ['uint8_t', 'page_ways', page.PAGE_WAYS.flat(2)], ['uint8_t', 'page_times', page.TIMES.flat()], ['uint8_t', 'page_levels', WORLD_SPOTS.flatMap((_, w) => page.idsOf(w).map((id) => id & 255))],
  ['far_t', 'tunes', places(tunes)],
  ['uint8_t', 'banner_in', model.BANNER_IN], ['uint8_t', 'banner_up', model.BANNER_UP]];

const defines = { TILE_BLANK: place(0), SPRITE_TILE_COUNT: sprites.length, BLAST_TILE_COUNT: blastTiles.length, MORE_FIRST, MORE_TILE_COUNT: more.length + 1, TILE_BANK: first.number,
  CELLS, NEAR, NEAR_LEFT: model.NEAR_LEFT, SHAPE_COUNT: SHAPES.length, PICTURE_COUNT: PICTURE_NAMES.length, LOOK_PICTURE: BASES.length - 1,
  PIC_FLAG: PIC('flag'), PIC_MINE: PIC('mine'), PIC_CROSS: PIC('cross'), PIC_DOT: PIC('dot'), PIC_BOOM: PIC('boom'), PIC_BLAST: PIC('blast'),
  HIDDEN_COL: model.HIDDEN_AT.col, HIDDEN_WIDTH: hidden.length, HIDDEN_FIRST: place(hidden[0]), WORLD_COL: model.WORLD_AT.col, CLEAR_WIDTH: clear.length, SPRITE_WHITE_POLE: whitePole, SPRITE_CURSOR: cursorFirst, BACK_FIRST: place(backFirst), BACK_TILES: model.BACK_TILES, BACK_COUNT: model.BACK_NAMES.length, RIM_FIRST, ICON_FLAG: place(iconFlag.tile), ICON_FLAG_ATTR: iconFlag.attr,
  TURN_STEPS, TURN_COLOURS: model.TURN_PALETTES.length * 4, FIRST_PART, SECOND_TILE, ICON_TILE, ICONS: model.ICONS.length, ARROW_TILE, ARROWS: model.ARROW_PLACES.length, ARROW_INK: model.ARROW_INK, OTHER_TILES: 128 - ICON_TILE, LEVELS: LEVELS.length, WORLDS: model.WORLDS, THEMES: THEMES.length, IN_WORLD, MAP_FIRST, MARK_FIRST, WORLD_SIZE, HEAD_ROW: page.HEAD, NAME_ROW: page.NAME, LIT_ATTR: 8 | page.P.LIT, DARK_ATTR: 8 | page.P.DARK, GOLD_ATTR: page.P.GOLD, CURSOR_PALETTE: page.P.CURSOR,
  TITLE_TUNE: music.TITLE_TUNE, TUNE_START: music.TUNE_START,
  THEME_BANK: themesAt.bank, THEME_TURNS: plans.length * 3 * 6 * 2, FIRE_STEPS: cheer.FIRE_STEPS, FIRE_FRAMES: cheer.FIRE_FRAMES, FIRE_EVERY: cheer.FIRE_EVERY, FIRE_BYTES: cheer.SPARKS_AT_ONCE * 4, TOTAL_ROW: cheer.TOTAL_ROW, TOTAL_COL: cheer.TOTAL_COL,
  COLOUR_ONE: rgb(model.colourOf('n1')), COLOUR_RED: rgb(model.colourOf('n3')), COLOUR_WHITE: rgb(model.colourOf('white')),
  BACK_RED: rgb(model.RED_BACK), BACK_EMBER: rgb(model.EMBER_BACK), COLOUR_MINE: rgb(model.EMBER_MINE), COLOUR_BLAST: rgb(model.EMBER_BLAST), TEXT_TOP: model.TEXT_TOP,
  HEATS: model.HEATS, COLOUR_IDLE: rgb(model.colourOf('idle')), CURSOR_COLOUR: SPRITE_PALETTES[0].indexOf('yellow'), COLOUR_IN: rgb(model.colourOf('in')),
  GLOWS: model.GLOWS, RED_SPRITE, MINE_SPRITE: 2, WHITE_SPRITE: 6, // palettes
  BURST_PICTURES: model.BURST_ROWS.length, BURST_OUT: model.BURST_OUT, SPARKS: model.SPARKS.length, BURST_TILE_COUNT: burst.count, BLOCKS: Math.max(...poses.map((p) => p.blocks.length)),
  WIN_TOP: LOW_FIRST, WIN_BOTTOM: LOW_FIRST + 1, WIN_MARK: RAY_FIRST + WIN_IN_ALL - 1, WIN_TITLE: RAY_FIRST + rayArt.length, SOLVED_TILE_COUNT: solvedTiles.length, LOW_FIRST, LOW_TILE_COUNT: lowTiles.length, LOW_COUNT, WIN_RIM_FIRST, TILES_BACK: Math.max(WIN_IN_ALL, RAYS_IN_ALL), SOLVED_AT: model.SOLVED_AT, SOLVED_WIDE: model.SOLVED_WIDE, RED_PLACE: model.RED_PLACE,
  BANNER_ROWS: model.BANNER_ROWS, BANNER_TALL: model.BANNER_TALL, BANNER_Y: model.BANNER_Y, BANNER_FRAMES: model.BANNER_FRAMES, BANNER_STEPS: model.BANNER_IN.length,
  BACK_BANK: backBank.number, BACK_RAYS: model.BACK_NAMES.length, RAY_FIRST, RAY_ART_COUNT: rayArt.length, RAY_TILE_COUNT: rayArt.length + lostTiles.length, RIM_ROOM, RIM_MORE_FIRST,
  CODE_BANK, ...titles.defines, FLOOR_STEPS: title.FLOOR_STEPS, FLOOR_FRAMES: title.FLOOR_FRAMES, RAY_STEPS: title.RAY_STEPS, RAY_FRAMES: title.RAY_FRAMES, TONE_STEPS: title.TONE_STEPS, TONE_FRAMES: title.TONE_FRAMES,
  PRESS_ON: title.PRESS_ON, PRESS_OFF: title.PRESS_OFF, COLOUR_SHADOW: rgb(title.SHADOW),
  ...Object.fromEntries(model.TURNS.map((t, i) => [t, i])) };
mkdirSync(outDir, { recursive: true });
writeFileSync(`${outDir}/art.h`, `/* Generated from scripts/model.ts. Do not edit. */
#ifndef ART_H
#define ART_H
#include <stdint.h>
${Object.entries(defines).map(([k, v]) => `#define ${k} ${v}`).join('\n')}
#define bg_tiles ((const uint8_t *)${bgTilesAt})          /* in TILE_BANK, and so are the next three */
#define sprite_tiles ((const uint8_t *)${spriteTilesAt})
#define blast_tiles ((const uint8_t *)${blastTilesAt})
#define more_tiles ((const uint8_t *)${moreTilesAt})
#define burst_tiles ((const uint8_t *)${burst.at})      /* in BACK_BANK, and so are the next one and the backdrops */
#define ray_tiles ((const uint8_t *)${rayTilesAt})
#define solved_tiles ((const uint8_t *)${solvedTilesAt})
#define low_tiles ((const uint8_t *)${lowTilesAt})
#define small_tiles ((const uint8_t *)${smallTilesAt})         /* those of HIDDEN, and then of WORLD */
#define themes ((const theme_t *)${themesAt.at})         /* in THEME_BANK, and so is the next one */
#define turn_shades ((const uint16_t *)${turnColoursAt.at})
/* convert.ts writes these byte by byte, so change it too. */
typedef struct { uint8_t a, b; const uint8_t *table; uint8_t *to; } square_t;   /* see draw_asm.s */
typedef struct { uint8_t tile, colours; uint8_t *to; } rim_square_t;
typedef struct { uint8_t count, tile_count; const rim_square_t *squares; const uint8_t *tiles; } rim_t;
typedef struct { uint8_t slots[3]; const uint8_t *ways; uint8_t skip; } turn_square_t;
typedef struct { uint8_t bank, count; const turn_square_t *squares; const uint8_t *x, *y; } turn_picture_t;
typedef struct { uint8_t slot, turn[2]; } step_t;
typedef struct { uint8_t at[3], slot[3]; } block_t;   /* where it is, 0 to 3 each way, and the slots on its top, left and right, or 255 */
typedef struct {
    uint8_t full, seen;            /* slots you can see all of come first, then those you can see part of */
    uint8_t next[6];               /* the pose after each turn */
    const uint8_t *from[6];        /* and the slot that each slot's cell comes from */
    const step_t *steps;           /* four for each slot */
    const square_t *squares;
    uint8_t square_count;
    const uint8_t *x, *y, *kind;   /* kind: 0 top, 1 top with room for a 1 in the background, 2 left, 3 right */
    turn_picture_t pictures[${3 * TURN_STEPS}];
    rim_t rims[${model.BACK_NAMES.length + 1}];                 /* the squares round the shape, for each background. The rays are last */
    uint8_t block_count;
    const block_t *blocks;         /* from back to front */
    const uint8_t *block_of;       /* the block that each slot is on */
} pose_t;
typedef struct { uint8_t bank; const pose_t *pose; } pose_at_t;
typedef struct { const uint8_t *map, *colours, *top, *top_colours, *tiles; } backdrop_t;
typedef struct { char name[8]; uint8_t mines, holes, back, backs; const uint8_t *gone; uint8_t cells, first_pose, near_bank; const uint8_t *near; } shape_t;
typedef struct { uint8_t bank; const uint8_t *at; } far_t;     /* something in another bank */
/* The colours of a world. covered and open have the top, left and right of each face. sprite_palette has a palette for each picture,
 * and fits_background says for each kind of cell which pictures can go in the background. */
typedef struct { uint16_t covered[18], open[18], sprites[32], back, text, red, star, shade, ray; uint8_t sprite_palette[${PICTURE_NAMES.length}], fits_background[${4 * PICTURE_NAMES.length}]; } theme_t;
typedef struct { uint8_t shape, theme, back, world, number, time; } level_t;     /* number is 0 for a bonus level. time is 0 if the clock counts up */
typedef struct { uint8_t map_bank; const uint8_t *map; uint8_t tile_bank; const uint8_t *tiles; uint8_t tile_count; uint16_t colours[32]; } still_t;     /* a whole screen that is not a level */
/* One moment of the computer's game on the title. After this come the addresses of its tiles, then the squares, each with how far it
 * is past the last one, its tile and its colours, and then the sprites. */
typedef struct { uint8_t frames, whole, tile_count, square_count, sprite_count; uint16_t colours[28]; } scene_t;
${arrays.map(([type, name]) => `extern const ${type} ${name}[];`).join('\n')}
/* These are in CODE_BANK. */
${farArrays.map(([type, name]) => `extern const ${type} ${name}[];`).join('\n')}
#endif
`);
const written = (list: typeof arrays) => list.map(([type, name, data]) =>
  `const ${type} ${name}[] = {\n${data.map((v, i) => `${v},${i % 24 === 23 ? '\n' : ''}`).join('')}};\n`).join('');
writeFileSync(`${outDir}/art.c`, `/* Generated from scripts/model.ts. Do not edit. */\n#include "art.h"\n${written(arrays)}`);
writeFileSync(`${outDir}/art1.c`, `/* Generated from scripts/title.ts. Do not edit. */\n#pragma bank ${CODE_BANK}\n#include "art.h"\n${written(farArrays)}`);
writeFileSync(`${outDir}/banks.bin`, Buffer.concat(banks.map((b) => Buffer.from(fill(b.bytes, BANK_BYTES, 0)))));
endPart('colours, the map, and the screens after a world');
// What takes the space. A shape's share of the turning pictures is what it added, since shapes share what they can.
const KB = (n: number) => (n / 1024).toFixed(n < 10240 ? 1 : 0).padStart(5), musicIn = (list: Bank[]) => sum(tuneData.filter((_, i) => list.some((b) => b.number === tunes[i].bank)).map((d) => d.length)), sizeOf = (list: Bank[]) => sum(list.map((b) => b.bytes.length)) - musicIn(list), freeBanks = 128 - 2 - banks.length;
const line = (n: number, name: string) => `${KB(n)} KB ${String(Math.round((n * 100) / (128 * BANK_BYTES))).padStart(3)}%  ${name}`;
console.log(`boombox: ${poses.length} poses, ${turning.length} turning pictures, and ${banks.length} banks of data. The space, out of 2048 KB:`);
for (const { name, banks: list } of parts.sort((a, b) => sizeOf(b.banks) - sizeOf(a.banks))) {
  console.log(`  ${line(sizeOf(list), name === 'turning' ? 'turning pictures. For each shape, with how many ways it can look:' : name)}`);
  if (name !== 'turning') continue;
  const shares = different.map((s, d) => ({ n: turnBytes[d], ways: s.poses.length, names: [...new Set(SHAPES.flatMap((o, i) => (shapes[i] === s ? [o.name] : [])))].join(', ') })).sort((a, b) => b.n - a.n);
  for (const { n, ways, names } of shares) console.log(`       ${KB(n)} KB  ${String(ways).padStart(2)}  ${names}`);
}
console.log(`  ${line(musicIn(banks), 'music, in gaps at the ends of banks')}\n  ${line(2 * BANK_BYTES, 'code. The last line says how much of it is free')}\n  ${line(sum(banks.map((b) => BANK_BYTES - b.bytes.length)), 'gaps at the ends of banks that nothing uses')}\n  ${line(freeBanks * BANK_BYTES, `free: ${freeBanks} banks`)}`);
