// The title screen: letters, rays that turn, and a floor that moves. The cube on it is a small level, MINI, that the computer plays.
// drawTitle says what every pixel should be. convert.ts makes the tiles from the same functions.
import { existsSync, readFileSync } from 'node:fs';
import * as model from './model.ts';
import type { Board, Colour, Pixel, Shot } from './model.ts';
import { COVERED, D, FLAGGED, FONT, H, LOST, MINI, OPENED, PLAY, W, WON, poseOf, shapeOf, turned } from './model.ts';

export const HORIZON = 88, TEXT_ROW = 17, PRESS = 'PRESS START';
export const FLOOR_STEPS = 18, FLOOR_FRAMES = 5; // the pictures of the floor, and how long each one stays
export const RAY_STEPS = 4, RAY_FRAMES = 38;
export const TONE_STEPS = 72, TONE_FRAMES = 17; // the colours go from blue to teal to indigo and back
export const PRESS_ON = 38, PRESS_OFF = 19; // frames
const RAYS = 28; // half of them light

// # is white and o is the drop shadow.
const BOOM = { x: 14, y: 3, art: [
    '....................................................####....................####.........................................................',
    '............................................##############................##############.................................................',
    '......................................#####################..............#####################...........................................',
    '.....................................########################..........########################..........................................',
    '....................................#########################o.........#########################.........................................',
    '....................................#########################oo........#########################o........................................',
    '....................................#########################ooo.......#########################oo.......................................',
    '...................................#################o########ooo.......########o#################oo......................................',
    '...................................##########oooooooo########ooo.......########oooooooo##########oo......................................',
    '...................................########oooooooooo########ooo.......########oooooooooo########oo......................................',
    '...................................########oooooooooo########ooo.......########ooo.oooooo########ooo.....................................',
    '...................................########ooooo......########oo......########oooo.......########ooo........###..........................',
    '....................................########oo........########oo......########oooo......########oooo........#####........................',
    '..................##.#..............########oo........########oo......########oooo......########oooo........########.....................',
    '................########............########oo........########ooo.....########ooo.......########oooo.......#########o....................',
    '..............###########...........########ooo.......########ooo.....########ooo.......########ooo........########ooo...................',
    '............##############..........########ooo.......########ooo.....########ooo.......########ooo.......#########oooo..................',
    '.........#################o.........########ooo.......########ooo.....########ooo.......########ooo.......##########ooo..................',
    '.......###################oo........########ooo........########oo....########oooo.......########ooo......##########ooo...................',
    '.....######################oo........########oo........########oo....########oooo......########oooo......###########oo.........##........',
    '...########################oo........########oo........########oo....########oooo......########oooo.....###########oooo.......#####......',
    '##################o########oo........########oo......##########ooo...##########o.......########oooo.....############oo.......#########...',
    '.##############oooooo######ooo.......########o#################ooo...#################.########ooo......############ooo....###########o..',
    '.############oooooooo#####oooo.......#########################oooo....#########################ooo.....#############oo.....###########oo.',
    '..##########ooooooo#######oooo.......#########################oooo....#########################ooo.....#############ooo..############oooo',
    '..#########ooooooo#########ooo.......#########################oooo....#########################ooo....##############ooo..############oooo',
    '...########ooooo##############.......########################oooo......########################ooo....##############ooo#############ooooo',
    '...#############################......o#####################ooooo.......#####################ooooo...###############oo##############oooo.',
    '....############################o......o##############ooooooooooo........ooooo##############oooooo...###############################oooo.',
    '....############################oo......oo####oooooooooooooooooo..........oooooooooooo####oooooooo..#########o#####################oooo..',
    '....#############################oo.......ooooooooooooooooooooo............ooooooooooooooooooooo....#########o#####################oooo..',
    '.....#################ooo########oo........oooooooooooooo........................oooooooooooooo.....########ooo###################ooooo..',
    '.....###############ooooo#########o..........oooo........................................oooo......#########oo####################oooo...',
    '......############oooooo#########ooo...............................................................########oooo########oo########ooooo...',
    '......#########oooooooo###########oo..............................................................#########ooo########oo#########oooo....',
    '.......########oooooo############oooo.............................................................#########oooo######ooo########ooooo....',
    '.......##########o###############ooo..............................................................########oooo######ooo#########oooo.....',
    '........########################ooooo..............................................................oo#####oooo.###ooooo#########oooo.....',
    '........#######################ooooo................................................................ooo##ooooo.###oooo#########oooo......',
    '........#####################ooooooo.................................................................oooooooo.##oooooo#########oooo......',
    '.........##################oooooooo.....................................................................ooooo..oooooo#########ooooo......',
    '.........###############oooooooooo........................................................................oo....ooooo#########oooo.......',
    '..........############oooooooooo.................................................................................oo..########ooooo.......',
    '..........##########oooooooooo......................................................................................#########oooo........',
    '...........#######ooooooooo.........................................................................................########ooooo........',
    '...........####oooooooooo............................................................................................oo#####oooo.........',
    '............#oooooooooo...............................................................................................ooo###oooo.........',
    '.............oooooooo..................................................................................................oooooooo..........',
    '..............oooo........................................................................................................ooooo..........',
    '...............o............................................................................................................ooo..........',
  ] };
const BOX = { x: 29, y: 96, art: [
    '........##..................................................................................##...........',
    '........#####............................................................................####oo..........',
    '.......########........................................................................#####oooo.........',
    '.......##########....................................................................########oooo........',
    '......#############..................................................................#######oooo.........',
    '......################..............................................................#########oo..........',
    '......##################......................................................#....#########oooo.........',
    '.....#####################..................................................####.#..#######oooo..........',
    '.....########o#o############..............................................########o########ooooo.........',
    '....#########ooooo##########o..........................................####################oooo..........',
    '....#########oooooooo########o........................................#####################ooo...........',
    '...###########oo.o.ooo########o........................................####################ooo...........',
    '...############o.....oo######oo.........................................o#################oooo...........',
    '..################....########oo.........................................o###################o...........',
    '..###########################oooo.........##################..............oooo###############o#..........',
    '..###########################ooo........######################..............ooo#################.........',
    '.#########oo################ooooo......########################..............oooo##################......',
    '.########ooooo############oooooo.......########################o.................##################o.....',
    '##########oooooo########oooooooo......##########################o................#####################...',
    '###########oo..oooo######oooooo.......#########oooooooo#########oo..............######################o..',
    '.#############...oo#######ooo.........########oooooooooo########oo...............#######oo###########ooo.',
    '..oo############.#.#######o...........########oooooooooo########ooo.............########oo########ooooooo',
    '...ooo####################oo..........########oooo......########ooo............#########ooooo###ooooooooo',
    '....oooo##################ooo.........########ooo.......########ooo............#########ooo.oooooooooooo.',
    '.......ooo################ooo.........########ooo.......########ooo............########oooo..oooooooo....',
    '.........oooo#############ooo.........########ooo.......########ooo............########oooo.....ooo......',
    '...........oooo#########ooooo.........########ooo.......########ooo............########oooo..............',
    '.............oooo#######ooooo.........########ooo.......########ooo...........#######ooooo...............',
    '................ooo#ooooooooo.........########ooo.......########ooo...........#####ooooooo...............',
    '..................ooooooooo...........########ooo.......########ooo...........##oooooooooo...............',
    '....................ooooooo...........#########oo......#########ooo............ooooooooo.................',
    '......................o...............##########################ooo.............oooooo...................',
    '.......................................########################oooo..............oo......................',
    '.......................................########################oooo......................................',
    '........................................######################ooooo......................................',
    '.........................................o##################oooooo.......................................',
    '..........................................oooooooooooooooooooooooo.......................................',
    '...........................................oooooooooooooooooooooo........................................',
    '.............................................oooooooooooooooooo..........................................',
  ] };
export function letterAt(x: number, y: number): string {
  for (const { x: left, y: top, art } of [BOOM, BOX]) { const c = art[y - top]?.[x - left]; if (c && c !== '.') return c; }
  return '.';
}
// The floor: lines that come towards you, and lines that stay.
function isLine(x: number, y: number, step: number) {
  const row = y - HORIZON + 1, far = (r: number) => Math.floor((420 / (r + 5) + step / 2) / 9);
  if (row === 1 || far(row - 1) !== far(row)) return true;
  const across = ((x + 0.5 - 80) * 1.2) / (row + 9);
  return row > 3 && (Math.abs(across - Math.round(across)) * (row + 9)) / 1.2 < 0.6;
}
const isRay = (x: number, y: number, step: number) => Math.floor((Math.atan2(y - 74, x - 79.5) / Math.PI + 1) * (RAYS / 2) + step / 2) % 2 === 0;
export const SHADOW: Colour = [28, 3, 4], POP_INSIDE: Colour = [9, 10, 15]; // the inside of the cube's blocks, when they come apart
const TONES: Colour[][] = [[[1, 1, 6], [3, 4, 13], [7, 11, 26]], [[0, 3, 6], [1, 7, 11], [2, 16, 18]], [[2, 1, 7], [6, 4, 15], [12, 9, 28]]];
// The back, the rays and the floor's lines at one step.
export function tonesAt(step: number): Colour[] {
  const k = (step * TONES.length) / TONE_STEPS, i = Math.floor(k), to = TONES[(i + 1) % TONES.length];
  return TONES[i].map((c, n) => c.map((v, z) => Math.round(v + (to[n][z] - v) * (k - i))));
}

/* ---- The computer's games ----
 * They never change, so they are worked out here and the game just shows them, like a film. A scene is the cube at one moment. */
export const LIFT = 8; // the cube is this much higher than it would be in a game
export interface Scene { shot: Shot; covers: Set<string>; whole: boolean; frames: number } // covers: the squares of the screen that the cube is in
export interface Title { floor: number; ray: number; tone: number; press: boolean; scene: number }

const keyOf = (tx: number, ty: number) => `${tx},${ty}`, withLetters = new Set<string>();
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (letterAt(x, y) !== '.') withLetters.add(keyOf(x >> 3, y >> 3));
const hasLetter = (tx: number, ty: number) => withLetters.has(keyOf(tx, ty));
function sceneOf(shot: Shot, frames: number, whole: boolean, isCube: (tx: number, ty: number) => boolean): Scene {
  const covers = new Set<string>();
  for (let ty = 0; ty < TEXT_ROW; ty++) for (let tx = 0; tx < 20; tx++) if (isCube(tx, ty + LIFT / 8) && !hasLetter(tx, ty)) covers.add(keyOf(tx, ty));
  const inks = shot.names, names = { ...inks, yellow: model.colourOf('yellow'), in: POP_INSIDE, dark: model.colourOf(D), n8: model.colourOf('n3') };
  const sprites = shot.sprites.map((s) => ({ x: s.x, y: s.y - LIFT, pixels: s.pixels.map(([x, y, c]): Pixel => [x, y, c === D ? 'dark' : c === 'star' ? 'yellow' : c]) })); // the cursor's yellow, since both use the same palette
  return { shot: { ...shot, sprites, names, look: null, glow: 0 }, covers, whole, frames };
}
const still = (board: Board, frames: number) => sceneOf(model.draw(board), frames, true, (tx, ty) => model.hasCells(poseOf(board), tx, ty));
const turning = (board: Board, turn: number) => [0, 1, 2].map((step) => {
  const back = turn & 1, at = back ? turned(board, turn) : board, { squares } = model.turnPicture(poseOf(at), turn >> 1, back ? model.TURN_STEPS - step : step + 1), all = new Set(squares.map((q) => keyOf(q.tx, q.ty)));
  return sceneOf(model.drawTurn(board, turn, step), 5, false, (tx, ty) => all.has(keyOf(tx, ty)));
});
// When the computer hits a mine, the blocks move away from the middle of the cube, all by the same amount.
function apart(board: Board, frames: number) {
  const pose = poseOf(board), blocks = model.blocksOf(pose).map((block) => ({ block, to: block.map((v) => (v > 0 ? v + 1 : v)) }));
  const { grid } = model.inHalves(pose, blocks, board.view.map((id) => model.contents(board, id, false))), bg: string[][] = Array.from({ length: H }, () => Array(W).fill(D));
  const halves = (tx: number, ty: number) => [true, false].map((upper) => grid.get(model.halfAt(tx, ty, upper)) || 0);
  for (let ty = 0; ty < H / 8; ty++) for (let tx = 0; tx < 20; tx++) model.writeSquare(bg, tx, ty, model.burstSquare(model.kindOf(tx, ty), ...(halves(tx, ty) as [number, number])));
  return sceneOf({ bg, sprites: [], dropped: 0, look: null, faces: board.facing.slice(0, 3) }, frames, false, (tx, ty) => halves(tx, ty).some(Boolean));
}

// What to do next: only what a number proves, unless there is nothing like that. If it is to lose, then it gets one wrong in the end.
function choose({ mark, count, mine }: Board, near: number[][], lose: boolean) {
  for (const [i, all] of near.entries()) {
    if (mark[i] !== OPENED) continue;
    const covered = all.filter((j) => mark[j] === COVERED), left = count[i] - all.filter((j) => mark[j] === FLAGGED).length;
    if (covered.length && left === covered.length && !lose) return { cell: covered[0], flag: true };
    if (covered.length && !left) return { cell: covered[0], flag: false };
  }
  return { cell: mark.findIndex((v, i) => v === COVERED && mine[i] === lose), flag: false };
}
function game(seed: number, lose: boolean) {
  const { near } = shapeOf(MINI), start: Board = { ...model.play(seed, 0, MINI), back: 'none', cursor: 0, state: PLAY, nearOnly: false, blown: 255, noArrows: true };
  const scenes = [still({ ...start, mark: start.mark.map(() => COVERED) }, 42), still(start, 42)];
  let board = start, moves = 0, turns = 0;
  for (; board.state === PLAY && moves < 40; moves++) {
    const { cell, flag } = choose(board, near, lose && moves >= 5), tries: { at: Board; path: number[] }[] = [{ at: board, path: [] }];
    let path: number[] = [];
    for (const t of tries) { // the shortest way to turn the cube so that the cell is in view
      if (t.at.view.indexOf(cell) < poseOf(t.at).full) { path = t.path; break; }
      if (t.path.length < 3) for (const turn of [0, 1, 2, 3]) tries.push({ at: turned(t.at, turn), path: [...t.path, turn] });
    }
    for (const turn of path) { scenes.push(...turning(board, turn)); board = { ...turned(board, turn) }; board.cursor = Math.min(board.cursor, poseOf(board).full - 1); scenes.push(still(board, 21)); turns++; }
    board = { ...board, cursor: board.view.indexOf(cell), mark: [...board.mark] };
    scenes.push(still(board, 20));
    const open = (i: number) => { if (board.mark[i] !== COVERED) return; board.mark[i] = OPENED; if (!board.mine[i] && !board.count[i]) near[i].forEach(open); };
    board = { ...board, mark: [...board.mark] };
    if (flag) board.mark[cell] = FLAGGED; else open(cell);
    if (!flag && board.mine[cell]) {
      board = { ...board, state: LOST, blown: cell };
      scenes.push(still(board, 19), apart(board, 38), still(board, 72));
    } else if (board.mark.every((v, i) => board.mine[i] || v === OPENED)) {
      board = { ...board, state: WON, mark: board.mark.map((v, i) => (board.mine[i] ? FLAGGED : v)) };
      scenes.push(still(board, 120));
    } else scenes.push(still(board, 27));
  }
  return { scenes, moves, turns, state: board.state };
}
// The first games that are worth watching: not too long, and with some turns.
function find(lose: boolean, skip: number) {
  for (let seed = 1; ; seed++) {
    const { scenes, moves, turns, state } = game(seed, lose), good = lose ? state === LOST && moves >= 5 && moves <= 8 && turns >= 3 && turns <= 5 : state === WON && moves >= 7 && moves <= 11 && turns >= 3 && turns <= 5;
    if (good && !skip--) return scenes;
  }
}
export const FILM: Scene[] = [...find(false, 0), ...find(true, 0), ...find(false, 1), ...find(true, 1)];

/* ---- The whole screen ---- */
// The rays and the floor stop a little way from the cube, and they stay like that when it turns. When it is whole, it has a line round it.
const { close, glow } = shapeOf(MINI).poses[0];
export const outlineAt = (x: number, y: number) => (y + LIFT < H && !hasLetter(x >> 3, y >> 3) ? glow[y + LIFT][x] : null);
// Where the letters of PRESS START have ink.
export const pressAt = (x: number, y: number) => { const at = x - (W - PRESS.length * 8) / 2, picture = FONT[PRESS[at >> 3]]; return !!picture && picture.split(' ')[y - TEXT_ROW * 8]?.[(at & 7) - 1] === '#'; };
// The version is in the bottom-right corner, in the colour of the floor's lines so that it does not blink. The Makefile gets it from the tag.
export const VERSION = existsSync('build/version.txt') ? readFileSync('build/version.txt', 'utf8').trim() : 'dev';
const TINY: Record<string, string> = {
  0: '### #.# #.# #.# ###', 1: '.#. ##. .#. .#. ###', 2: '### ..# ### #.. ###', 3: '### ..# ### ..# ###', 4: '#.# #.# ### ..# ..#', 5: '### #.. ### ..# ###', 6: '### #.. ### #.# ###', 7: '### ..# ..# ..# ..#',
  8: '### #.# ### #.# ###', 9: '### #.# ### ..# ###', '.': '. . . . #', '+': '... .#. ### .#. ...', v: '... #.# #.# #.# .#.', d: '..# ..# ### #.# ###', e: '... ### #.# ##. ###',
};
const versionRows = [0, 1, 2, 3, 4].map((row) => [...VERSION].map((c) => { if (!TINY[c]) throw new Error(`the title has no ${c} for the version ${VERSION}`); return TINY[c].split(' ')[row]; }).join('.'));
const VERSION_X = W - 2 - versionRows[0].length, VERSION_Y = H - 6;
if (VERSION_X < 129) throw new Error(`the version ${VERSION} is too long for the title`);
const versionAt = (x: number, y: number) => versionRows[y - VERSION_Y]?.[x - VERSION_X] === '#';
// One pixel without the cube: # and o for a letter and its shadow, + for a ray or a line of the floor, or . for the back.
export function titleAt(x: number, y: number, floor: number, ray: number): string {
  if (y >= TEXT_ROW * 8) return pressAt(x, y) ? '#' : versionAt(x, y) ? '+' : Math.abs(x - 80) < 48 || x > VERSION_X - 4 || !isLine(x, y, floor) ? '.' : '+';
  const c = letterAt(x, y);
  return c !== '.' ? c : !close[(y + LIFT) * W + x] && (y < HORIZON ? isRay(x, y, ray) : isLine(x, y, floor)) ? '+' : '.';
}
const drawn = new Map<string, string[]>(); // lines that are worked out already
const lineOf = (y: number, floor: number, ray: number) => {
  const key = `${y},${y < HORIZON ? ray : floor}`;
  if (!drawn.has(key)) drawn.set(key, Array.from({ length: W }, (_, x) => titleAt(x, y, floor, ray)));
  return drawn.get(key)!;
};
export function drawTitle({ floor, ray, tone, press, scene }: Title): Shot {
  const { shot, covers, whole } = FILM[scene], [back, rays, lines] = tonesAt(tone);
  const bg = Array.from({ length: H }, (_, y) => {
    const inks: Record<string, string> = { '.': D, '#': y < TEXT_ROW * 8 ? 'white' : press ? 'n1' : D, o: 'shadow', '+': y < HORIZON ? 'rays' : 'lines' }, isCube = Array.from({ length: W / 8 }, (_, tx) => covers.has(keyOf(tx, y >> 3)));
    return lineOf(y, floor, ray).map((c, x) => (isCube[x >> 3] ? shot.bg[y + LIFT][x] : (whole && outlineAt(x, y)) || inks[c]));
  });
  const names: Record<string, Colour> = { ...shot.names, [D]: back, rays, lines, shadow: SHADOW }, sprites = shot.sprites.map((s) => ({ ...s, pixels: [...s.pixels] }));
  return { ...shot, bg, names, ...model.dropCrowded(sprites) };
}
