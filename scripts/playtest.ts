// Plays Boombox in an emulator and checks it. Whole screens are compared, pixel by pixel,
// with what model.ts says they should be. Screenshots go to build/shots/. Run with `make test`.
import { loadGame, boot as bootRom, test, check, finish, type GameBoy, type Key } from './emulator.ts';
import * as model from './model.ts';
import type { Title } from './title.ts';
import type { Board, Colour } from './model.ts';
import { COVERED, FLAGGED, HOLE, LOST, NEAR_LEFT, OPENED, PLAY, READY, WON, goneFrom, poseOf, random, shapeOf, turned } from './model.ts';

const game = loadGame('boombox'), DIRS = model.DIRS as ('up' | 'down' | 'left' | 'right')[];
const SHAPES = model.SHAPES.slice(0, model.LEVEL_COUNT), CUBE = 0, HOLES = SHAPES.findIndex((s) => s.holes), LEVELS = SHAPES.map((s, i) => ({ ...s, shape: i, missing: goneFrom(i).length + (s.holes || 0) }));
// Levels that share a shape turn in the same way, so the longest tests use the first one of each shape, and one with holes.
const DIFFERENT = LEVELS.filter(({ shape }) => shape === HOLES || SHAPES.findIndex((_, i) => model.sameShape(i, shape)) === shape);
async function boot(shape = CUBE, wait = 30, debug = false) {
  const gb = await bootRom(game);
  gb.frame(wait);
  if (debug) { gb.hold('select'); gb.frame(3); gb.hold('select', 'start'); gb.frame(4); gb.hold(); settle(gb); check(gb.get('menu') === 1, 'SELECT and START did not open the debug menu'); return gb; }
  press(gb, 'start');
  for (let i = 0; i < shape; i++) press(gb, 'start');
  check(gb.get('shape') === shape, 'START did not change the shape');
  return gb;
}
const list = (gb: GameBoy, name: string, n = gb.get('cells')) => Array.from({ length: n }, (_, i) => gb.get(name, i));
const menuLine = (gb: GameBoy): [string, string] => {
  const row = gb.get('menu_row');
  return [['SHAPE', SHAPES[gb.get('shape')].name], ['BG', model.BACK_NAMES[gb.get('level_back')].toUpperCase()], ['COLOUR', String(gb.get('debug_way') + 1).padStart(2, '0')], ['MINES', ['NORMAL', 'ALL', 'ONE'][gb.get('debug_mines')]]][row] as [string, string];
};
const read = (gb: GameBoy): Board => ({ shape: gb.get('shape'), mines: gb.get('mines'), back: model.BACK_NAMES[gb.get('level_back')], menu: gb.get('menu') ? menuLine(gb) : undefined, pose: gb.get('pose_number'), facing: list(gb, 'facing', 6), state: gb.get('state'), cursor: gb.get('cursor'), seconds: gb.get16('seconds'), nearOnly: !!gb.get('near_only'), exploding: !!gb.get('exploding'), blink: !!gb.get('blink'), burst: gb.get('burst'), glow: gb.get('glow'), blown: gb.get('blown'),
  view: list(gb, 'view'), mark: list(gb, 'mark'), mine: list(gb, 'mine').map(Boolean), count: list(gb, 'count') });
// Lets the game finish drawing, turning included.
const settle = (gb: GameBoy) => { gb.frame(3); for (let i = 0; gb.get('busy'); i++) { check(i < (gb.get('state') === LOST ? 130 : 60), 'the game stopped answering'); gb.frame(); } gb.frame(2); };
const press = (gb: GameBoy, key: Key) => { gb.hold(key); gb.frame(4); gb.hold(); settle(gb); };
const turnBy = (gb: GameBoy, dir: Key) => { gb.hold('B'); gb.frame(3); gb.hold('B', dir); gb.frame(4); gb.hold('B'); settle(gb); gb.hold(); settle(gb); };

// The emulator tints colours the way a real screen does. This is the same sum.
const tint = ([r, g, b]: Colour) => [(r * 13 + g * 2 + b) >> 1, (g * 3 + b) << 1, (r * 3 + g * 2 + b * 11) >> 1].join();
function checkScreen(gb: GameBoy, where: string) {
  for (let i = 0; gb.get('state') === PLAY && i < 3; i++) { // not while the clock is changing
    const before = gb.get16('seconds'); gb.frame(2);
    if (gb.get16('seconds') === before) break;
  }
  comparePixels(gb, model.flatten(model.draw(read(gb))), gb.pixels(), where);
}
function comparePixels(gb: GameBoy, want: Colour[], got: Buffer, where: string) {
  let wrong = 0, first = '';
  want.forEach((c, i) => {
    const have = [got[i * 4], got[i * 4 + 1], got[i * 4 + 2]].join();
    if (have !== tint(c) && !wrong++) first = `${i % 160},${(i / 160) | 0} is ${have}, not ${tint(c)}`;
  });
  if (wrong) { gb.shot('wrong'); throw new Error(`${where}: ${wrong} pixels are wrong, first ${first}`); }
}

// What walking one cell does, turns and all.
type Place = Pick<Board, 'shape' | 'pose' | 'view' | 'facing' | 'cursor'>;
function walked<P extends Place>(board: P, dir: number): P {
  const step = poseOf(board).steps[board.cursor][dir];
  return { ...step.turns.reduce((b, t) => turned(b, t), board), cursor: step.slot };
}
// Walks the cursor to a cell the way a player would, by the shortest way.
function goTo(gb: GameBoy, target: number) {
  const { shape, pose, view, cursor } = read(gb), key = (b: Place) => `${b.pose},${b.view[0]},${b.view[1]},${b.cursor}`;
  const start: Place & { path: Key[] } = { shape, pose, view, cursor, facing: [], path: [] }, queue = [start], seen = new Set([key(start)]);
  for (const at of queue) {
    if (at.view[at.cursor] === target) { at.path.forEach((d) => press(gb, d)); break; }
    DIRS.forEach((dir, d) => {
      const next = walked(at, d);
      if (!seen.has(key(next))) { seen.add(key(next)); queue.push({ ...next, path: [...at.path, dir] }); }
    });
  }
  check(gb.get('view', gb.get('cursor')) === target, `could not walk to cell ${target}`);
}

// Finds a move the numbers prove, using only what a player can see. Falls back to a safe cell, which stands for a lucky guess.
interface Move { cell: number; key: Key; chord?: boolean; guess?: boolean }
function nextMove({ shape, mark, count, mine }: Board): Move {
  const rules: { covered: number[]; left: number }[] = [], { near } = shapeOf(shape);
  for (let i = 0; i < near.length; i++) {
    if (mark[i] !== OPENED) continue;
    const covered = near[i].filter((j) => mark[j] === COVERED), left = count[i] - near[i].filter((j) => mark[j] === FLAGGED).length;
    if (!covered.length) continue;
    if (left === covered.length) return { cell: covered[0], key: 'B' };
    if (!left) return { cell: covered.length > 1 ? i : covered[0], key: 'A', chord: covered.length > 1 };
    rules.push({ covered, left });
  }
  for (const a of rules) for (const b of rules) {
    if (a === b || !a.covered.every((c) => b.covered.includes(c))) continue;
    const rest = b.covered.filter((c) => !a.covered.includes(c));
    if (rest.length && b.left === a.left) return { cell: rest[0], key: 'A' };
    if (rest.length && b.left - a.left === rest.length) return { cell: rest[0], key: 'B' };
  }
  return { cell: mark.findIndex((m, i) => m === COVERED && !mine[i]), key: 'A', guess: true };
}

/* ---- The title ---- */
const loadTitle = () => import('./title.ts'); // this plays the computer's games, so only the tests that need it wait for it
const titleNow = (gb: GameBoy): Title => ({ floor: gb.get('title_floor'), ray: gb.get('title_ray'), tone: gb.get('title_tone'), press: !!gb.get('title_press'), scene: gb.get('title_scene') });
const checkTitle = async (gb: GameBoy, where: string) => { const title = await loadTitle(); if (gb.get('rays_waiting') === 1) gb.frame(); comparePixels(gb, model.flatten(title.drawTitle(titleNow(gb))), gb.pixels(), `${where}, ${JSON.stringify(titleNow(gb))}`); };

/* ---- Tests ---- */
const PARTS = 4;
for (let part = 0; part < PARTS; part++) test(`the title: every scene, colour and step looks right and stays as long as it should (${part + 1})`, async () => {
  const title = await loadTitle(), length = Math.ceil(title.FILM.reduce((n, s) => n + s.frames, 0) / PARTS) + 60;
  const gb = await bootRom(game), seen = new Set<string>();
  let scene = -1, since = 0, whole = false, checked = 0;
  gb.frame(8 + part * (length - 60));
  for (let i = 0; i < length; i++, since++) {
    gb.frame();
    if (i === 50) gb.shot(`title_${part + 1}`);
    const now = titleNow(gb), key = Object.entries(now).filter(([name]) => name !== 'press').map(String), isNew = key.some((k) => !seen.has(k));
    if (now.scene !== scene) {
      if (whole) check(since === title.FILM[scene].frames, `scene ${scene} stayed for ${since} frames, not ${title.FILM[scene].frames}`);
      if (scene >= 0) check(now.scene === (scene + 1) % title.FILM.length, `scene ${now.scene} came after ${scene}`);
      whole = scene >= 0; scene = now.scene; since = 0;
    }
    if (gb.get('rays_waiting') === 1 || (!isNew && i % 7)) continue; // part of the rays has changed already
    comparePixels(gb, model.flatten(title.drawTitle(now)), gb.pixels(), JSON.stringify(now));
    key.forEach((k) => seen.add(k)); checked++;
  }
  const count = (name: string) => [...seen].filter((k) => k.startsWith(`${name},`)).length;
  check(count('floor') === title.FLOOR_STEPS && count('ray') === title.RAY_STEPS, 'the rays or the floor did not go all the way');
  return `${checked} frames compared, ${count('scene')} scenes, ${count('tone')} colours`;
});

test('START leaves the title and nothing else does, and the screen is dark in between', async () => {
  for (const wait of [25, 71, 140]) {
    const gb = await bootRom(game);
    gb.frame(wait);
    for (const key of ['A', 'B', 'select', 'left', 'up'] as const) { gb.hold(key); gb.frame(4); gb.hold(); gb.frame(2); }
    await checkTitle(gb, 'after the other buttons');
    let dark = 0, i = 0;
    gb.hold('start');
    for (; i < 60 && !(dark && gb.get('state') === READY && !gb.get('busy')); i++) {
      if (i === 4) gb.hold();
      gb.frame();
      const px = gb.pixels(), first = px.readUInt32LE(0);
      if (Array.from({ length: 160 * 144 }, (_, k) => px.readUInt32LE(k * 4)).every((v) => v === first)) dark++;
      else if (!dark) await checkTitle(gb, 'on the way out');
      else break;
    }
    check(dark > 0 && dark < 25, `the screen was dark for ${dark} frames`);
    gb.hold();
    settle(gb);
    check(gb.get('shape') === 0 && gb.get('state') === READY && !gb.get('menu') && !gb.get('debug'), 'START did not go to the first level');
    checkScreen(gb, 'the first level');
  }
});

// The debug menu can put backgrounds behind shapes that no level does, so every pose of every pair is checked.
const menuTo = (gb: GameBoy, row: number) => { while (gb.get('menu_row') !== row) press(gb, 'down'); };
const backsFor = (gb: GameBoy) => { const names = new Set<number>(); menuTo(gb, 1); do { names.add(gb.get('level_back')); press(gb, 'right'); } while (!names.has(gb.get('level_back'))); return [...names]; };
for (const { shape, name } of DIFFERENT) test(`debug menu: ${name} with every background that fits, from every side`, async () => {
  const gb = await boot(CUBE, 30, true), rnd = random(shape + 5), { poses } = shapeOf(shape);
  while (gb.get('shape') !== shape) press(gb, 'right');
  checkScreen(gb, 'the menu');
  if (shape === CUBE) gb.shot('debug_menu');
  const backs = backsFor(gb);
  check(backs.includes(model.BACK_NAMES.indexOf(SHAPES[shape].back)), 'the one it usually has is missing');
  for (const back of backs) {
    while (gb.get('level_back') !== back) press(gb, 'left');
    checkScreen(gb, `the menu with ${model.BACK_NAMES[back]}`);
    press(gb, 'A');
    check(!gb.get('menu') && gb.get('state') === READY && gb.get('level_back') === back, 'A did not start the level');
    for (const seen = new Set<number>(); seen.size < poses.length;) {
      const isNew = !seen.has(gb.get('pose_number'));
      seen.add(gb.get('pose_number'));
      if (isNew) checkScreen(gb, `${model.BACK_NAMES[back]}, pose ${gb.get('pose_number')}`);
      if (seen.size < poses.length) turnBy(gb, DIRS[(rnd() * 4) | 0]);
    }
    gb.hold('select'); gb.frame(3); gb.hold('select', 'start'); gb.frame(4); gb.hold(); settle(gb);
    check(gb.get('menu') === 1 && gb.get('menu_row') === 1 && gb.get('level_back') === back, 'SELECT and START did not go back to the menu');
  }
  return `${backs.map((b) => model.BACK_NAMES[b]).join(', ')}`;
});

test('debug menu: every shape by name, all 24 ways to hold one, and up and down go round', async () => {
  const gb = await boot(CUBE, 30, true);
  for (const { name } of [...SHAPES, SHAPES[0]]) { checkScreen(gb, `the menu at ${name}`); press(gb, 'right'); }
  press(gb, 'left');
  const seen = new Set<string>();
  menuTo(gb, 2);
  for (let i = 0; i < model.WAYS.length; i++) {
    check(read(gb).facing.join() === model.WAYS[i].join(), `colours ${i + 1} are wrong`);
    seen.add(read(gb).facing.join());
    checkScreen(gb, `colours ${i + 1}`);
    if (i === 9) gb.shot('debug_colour');
    press(gb, 'right');
  }
  check(seen.size === 24 && gb.get('debug_way') === 0, `there are ${seen.size} ways to hold the shape`);
  press(gb, 'left');
  check(gb.get('debug_way') === 23, 'left did not go round');
  for (const row of [1, 0, 3, 2]) { press(gb, 'up'); check(gb.get('menu_row') === row, 'up did not go round'); checkScreen(gb, `row ${row}`); }
});

test('debug menu: SELECT picks at random, and leaves the setting and the mines alone', async () => {
  const gb = await boot(CUBE, 30, true), seen = { shape: new Set<number>(), level_back: new Set<number>(), debug_way: new Set<number>() }, names = Object.keys(seen) as (keyof typeof seen)[];
  menuTo(gb, 3); press(gb, 'left');
  for (let i = 0; i < 60; i++) {
    const before = names.map((name) => gb.get(name)).join();
    gb.frame(i % 7); press(gb, 'select');
    check(names.map((name) => gb.get(name)).join() !== before, 'SELECT changed nothing');
    check(gb.get('menu') === 1 && gb.get('menu_row') === 3 && gb.get('debug_mines') === 2 && gb.get('mines') === 1, 'SELECT changed more than it should');
    names.forEach((name) => seen[name].add(gb.get(name)));
    checkScreen(gb, `random level ${i}, ${before}`);
    if (i === 5) gb.shot('debug_random');
  }
  check(seen.shape.size > 12 && seen.level_back.size === model.BACK_NAMES.length && seen.debug_way.size > 16, `only ${names.map((name) => `${seen[name].size} of ${name}`)}`);
  press(gb, 'A');
  checkScreen(gb, 'playing the last one');
  return names.map((name) => `${seen[name].size} of ${name}`).join(', ');
});

test('debug menu: B goes back to the title, with only a dark screen in between, and what you picked stays', async () => {
  const gb = await boot(CUBE, 30, true), isEven = () => { const px = gb.pixels(), first = px.readUInt32LE(0); return Array.from({ length: 160 * 144 }, (_, k) => px.readUInt32LE(k * 4)).every((v) => v === first) && first; };
  // Goes to the title in the middle of whatever is on show, then back by START alone or with SELECT.
  const toTitle = async (where: string) => {
    let dark = 0, i = 0;
    const menu = gb.pixels();
    gb.hold('B');
    for (; i < 60 && (!dark || isEven() !== false); i++) {
      if (i === 4) gb.hold();
      gb.frame();
      const even = isEven();
      if (even !== false) { check((even & 0xffffff) === 0, `${where}: the screen flashed ${even.toString(16)}`); dark++; } else if (!dark) check(gb.pixels().equals(menu), `${where}: the menu changed on the way out`);
    }
    check(dark > 0 && dark < 25, `${where}: the screen was dark for ${dark} frames`);
    for (const wait of [2, 30, 200]) { gb.frame(wait); await checkTitle(gb, where); }
  };
  const open = () => { gb.hold('select'); gb.frame(3); gb.hold('select', 'start'); gb.frame(4); gb.hold(); settle(gb); };
  await toTitle('from the first menu');
  open();
  press(gb, 'left'); press(gb, 'left'); menuTo(gb, 2); press(gb, 'right'); menuTo(gb, 3); press(gb, 'right');
  const picked = read(gb);
  // After a loss, since the rays and the colours of the embers have to go as well.
  press(gb, 'start'); press(gb, 'A');
  for (let i = 0; gb.get('state') !== LOST || gb.get('exploding'); i++) { check(i < 200, 'no mine went off'); gb.frame(); }
  settle(gb); checkScreen(gb, 'after a loss');
  open(); checkScreen(gb, 'the menu after a loss');
  await toTitle('after a loss');
  open();
  const now = read(gb);
  check(gb.get('menu') === 1 && now.shape === picked.shape && now.mines === picked.mines && now.facing.join() === picked.facing.join(), 'the menu forgot what was picked');
  checkScreen(gb, 'the menu again');
  await toTitle('the third time');
  press(gb, 'start');
  check(gb.get('shape') === 0 && !gb.get('debug') && gb.get('mines') === SHAPES[0].mines, 'START did not go to the first level');
  checkScreen(gb, 'the first level');
  press(gb, 'A'); turnBy(gb, 'left');
  checkScreen(gb, 'the first level, turned');
});

for (const { shape, name, missing } of LEVELS) test(`debug menu: ${name} with nothing but mines, and with just one`, async () => {
  const gb = await boot(CUBE, 30, true), { cells } = shapeOf(shape);
  while (gb.get('shape') !== shape) press(gb, shape > SHAPES.length / 2 ? 'left' : 'right');
  menuTo(gb, 3);
  press(gb, 'right');
  checkScreen(gb, 'the menu with ALL');
  check(gb.get('mines') === cells - missing, `there are ${gb.get('mines')} mines`);
  press(gb, 'start');
  for (const turn of [undefined, 'left', 'up'] as const) {
    if (turn) turnBy(gb, turn);
    checkScreen(gb, 'before the first press');
    if (turn) for (let i = 0; i < 9 && read(gb).mark[read(gb).view[gb.get('cursor')]] === HOLE; i++) press(gb, 'right');
    const { pictures, blinks } = hit(gb, `${name}, all mines${turn ? `, turned ${turn}` : ''}`, 999, turn ? undefined : `all_mines_${name.toLowerCase()}`), after = read(gb);
    check(after.state === LOST && after.mine.every((m, i) => m === (after.mark[i] !== HOLE)), 'the first press did not hit a mine, or some cells had none');
    check(pictures.length === 5 && blinks.length === 5, `${pictures.length} pictures and ${blinks.length} blinks`);
    checkScreen(gb, 'after the burst');
    turnBy(gb, 'right');
    checkScreen(gb, 'after the burst and a turn');
    press(gb, 'start');
    check(gb.get('state') === READY && gb.get('mines') === cells - missing && !gb.get('menu'), 'the next game was not the same');
  }
  gb.hold('select'); gb.frame(3); gb.hold('select', 'start'); gb.frame(4); gb.hold(); settle(gb);
  press(gb, 'right');
  check(gb.get('mines') === 1, 'ONE is not one mine');
  checkScreen(gb, 'the menu with ONE');
  press(gb, 'start');
  press(gb, 'A');
  for (let i = 0; gb.get('state') === PLAY; i++) { check(i < 30, 'the bot got stuck'); const move = nextMove(read(gb)); goTo(gb, move.cell); press(gb, move.key); }
  check(gb.get('state') === WON && read(gb).mine.filter(Boolean).length === 1, 'one mine did not end in a win');
  checkScreen(gb, 'solved');
});

test('START goes through the levels, B and START goes back, and neither does anything in the middle of a game', async () => {
  const gb = await boot();
  for (const [i, { name }] of [...SHAPES, SHAPES[0]].entries()) {
    check(gb.get('state') === READY && gb.get('shape') === i % SHAPES.length, `${name} is not ready to play`);
    checkScreen(gb, `${name} at the start`);
    gb.shot(`start_${name.toLowerCase()}`);
    press(gb, 'start');
  }
  const back = () => { gb.hold('B'); gb.frame(4); gb.hold('B', 'start'); gb.frame(4); gb.hold('B'); settle(gb); gb.hold(); settle(gb); };
  for (const want of [0, SHAPES.length - 1, SHAPES.length - 2]) {
    back();
    check(gb.get('shape') === want && gb.get('flags') === 0, `B and START went to level ${gb.get('shape')}, not ${want}, or put up a flag`);
  }
  checkScreen(gb, 'after going back');
  press(gb, 'A');
  const before = read(gb);
  press(gb, 'start');
  back();
  check(read(gb).mark.join() === before.mark.join() && gb.get('shape') === SHAPES.length - 2, 'START spoiled a game');
});

test('shapes: every step goes to a cell that touches, and every cell can be reached', async () => {
  SHAPES.forEach(({ name }, shape) => {
    const { near, poses } = shapeOf(shape), whole = new Set();
    near.forEach((n, i) => check(n.every((j) => near[j].includes(i)), `${name}: touching only goes one way`));
    const start = { ...model.play(1, 0, shape), cursor: 0 }, todo = [start], seen = new Set();
    for (const board of todo) {
      const key = `${board.pose},${board.view}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const pose = poseOf(board);
      check(new Set(board.view).size === near.length, `${name}: a turn lost a cell`);
      for (let s = 0; s < pose.full; s++) {
        whole.add(board.view[s]);
        const inView = new Set(board.view.slice(0, pose.full));
        check(near[board.view[s]].filter((c) => !inView.has(c)).length <= 9, `${name}: too many cells round the back to write`);
        for (let d = 0; d < 4; d++) { const to = walked({ ...board, cursor: s }, d); check(near[board.view[s]].includes(to.view[to.cursor]), `${name}: ${DIRS[d]} from slot ${s} goes to a cell that does not touch`); }
      }
      for (let t = 0; t < 6; t++) {
        const there = turned(board, t), back = turned(there, t ^ 1);
        check(back.view.join() === board.view.join() && back.facing.join() === board.facing.join() && back.pose === board.pose, `${name}: turning there and back`);
        todo.push(there);
      }
    }
    check(seen.size === 24, `${name} can only be held ${seen.size} ways`);
    check(whole.size === near.length, `${name}: some cells are never in full view`);
    check(poses.length <= 24, name);
  });
});

for (const { shape, name, mines, holes, missing } of LEVELS) test(`${name}: the first cell is always safe, with ${mines} mines, ${missing} holes and the right numbers`, async () => {
  const layouts = new Set(), gaps = new Set(), { near } = shapeOf(shape);
  for (let i = 0; i < 6; i++) {
    const gb = await boot(shape, 30 + i * 7);
    for (let k = 0; k < i; k++) press(gb, DIRS[(i + k) % 4]);
    if (gb.get('mark', gb.get('view', gb.get('cursor'))) === HOLE) goTo(gb, read(gb).mark.indexOf(COVERED));
    press(gb, 'A');
    const { state, view, cursor, mark, mine, count } = read(gb), first = view[cursor], there = (j: number) => mark[j] !== HOLE;
    check(state === PLAY || (state === WON && !gb.get('safe_left')), 'the game did not start'); // a small shape can open up all at once
    check(mine.filter(Boolean).length === mines, 'the number of mines is wrong');
    check(mark.filter((m) => m === HOLE).length === missing && goneFrom(shape).every((c) => mark[c] === HOLE) && !mine.some((m, c) => m && !there(c)), 'the holes are wrong');
    check(near.every((n, c) => !there(c) || n.filter(there).length >= NEAR_LEFT), 'a cell has too few neighbours');
    check(!mine[first] && !count[first] && near[first].every((j) => mark[j] === OPENED || !there(j)), 'the first cell did not clear its neighbours');
    count.forEach((n, c) => check(n === near[c].filter((j) => mine[j]).length, `cell ${c} has the wrong number`));
    // Open cells spread exactly as far as they should.
    const want = new Set([first]);
    for (const c of want) if (!count[c]) near[c].filter(there).forEach((j) => want.add(j));
    check(mark.every((m, c) => (m === OPENED) === want.has(c)), 'the wrong cells opened');
    checkScreen(gb, 'after the first cell');
    layouts.add(mine.map(Number).join('')); gaps.add(mark.map((m) => +(m === HOLE)).join(''));
  }
  check(layouts.size === 6, 'some games had the same mines');
  check(!holes || gaps.size === 6, 'some games had the same holes');
});

test('walking 16 cells in any direction goes round the cube and back', async () => {
  const gb = await boot(), { near, poses: [pose] } = shapeOf(CUBE);
  for (const dir of DIRS) for (const slot of [0, 6, 15, 17, 30, 33, 44]) {
    gb.set('cursor', slot);
    const home = gb.get('view', slot), visited = new Set();
    let last = home;
    for (let i = 0; i < 16; i++) {
      press(gb, dir);
      const here = gb.get('view', gb.get('cursor'));
      check(near[last].includes(here), `walked from cell ${last} to ${here}, which do not touch`);
      visited.add(last = here);
    }
    // On the top face, up and right lead round different corners, so not every walk is a straight ring.
    if (pose.faces[slot].side === 1 && (dir === 'left' || dir === 'right')) check(last === home && visited.size === 16, `${dir} from slot ${slot} did not come back`);
  }
  checkScreen(gb, 'after walking');
});

for (const { shape, name } of DIFFERENT) test(`${name}: walking anywhere is right`, async () => {
  const gb = await boot(shape), rnd = random(shape + 70);
  let turns = 0;
  for (let i = 0; i < 70; i++) {
    const before = read(gb), d = (i >> 3) % 3 ? (i >> 3) % 4 : (rnd() * 4) | 0, want = walked(before, d);
    press(gb, DIRS[d]);
    const after = read(gb);
    check(after.view.join() === want.view.join() && after.pose === want.pose && after.facing.join() === want.facing.join() && after.cursor === want.cursor, `${DIRS[d]} from slot ${before.cursor} of pose ${before.pose} went wrong`);
    if (after.view.join() !== before.view.join()) turns++;
    if (i % 5 === 0) checkScreen(gb, `step ${i}`);
  }
  check(turns > 3, 'it hardly turned');
});

for (const { shape, name } of DIFFERENT) test(`${name}: turning four times gets back, opposite turns cancel, and the cursor stays on its cell`, async () => {
  const gb = await boot(shape);
  press(gb, 'A');
  for (const dir of DIRS) {
    const start = read(gb);
    for (let i = 0; i < 4; i++) {
      const before = read(gb);
      turnBy(gb, dir);
      const after = read(gb), cell = before.view[before.cursor], { full } = poseOf(after);
      check(after.view.join() !== before.view.join(), `${dir} did not turn it`);
      check(after.cursor < full, 'the cursor is out of view');
      if (after.view.indexOf(cell) < full) check(after.view[after.cursor] === cell, `${dir} moved the cursor off its cell`);
      checkScreen(gb, `turned ${dir} ${i + 1}`);
    }
    check(read(gb).view.join() === start.view.join(), `four turns ${dir} did not get back`);
    turnBy(gb, dir);
    turnBy(gb, ({ up: 'down', down: 'up', left: 'right', right: 'left' } as const)[dir]);
    check(read(gb).view.join() === start.view.join(), `turning ${dir} and back did not get back`);
  }
  check(!read(gb).mark.includes(FLAGGED), 'holding B to turn also put up a flag');
});

// Puts a part-played board in the game. Some are ones nobody would reach, to run out of sprites:
// every number showing, and wrong flags.
function setBoard(gb: GameBoy, seed: number, i: number, pick: (n: number) => number) {
  const shape = gb.get('shape'), { mines } = SHAPES[shape], { mine, mark, count } = model.play(seed, pick(60), shape), state = [PLAY, PLAY, LOST, WON][pick(4)];
  let blown = 255;
  if (state === LOST) { const m = mine.flatMap((x, c) => (x ? [c] : [])); blown = m[pick(m.length)]; mark[blown] = OPENED; if (i % 4 === 0) mark[m[0]] = OPENED; }
  if (i % 6 === 0) mark.forEach((m, c) => { if (m !== HOLE) mark[c] = OPENED; });
  if (i % 6 === 1) for (let k = 0; k < 6; k++) { const c = pick(mark.length); if (mark[c] !== HOLE && mark.filter((m) => m === FLAGGED).length < mines) mark[c] = FLAGGED; }
  if (i % 12 === 0) count.forEach((_, c) => { count[c] = 1 + pick(9); mine[c] = false; });
  putBoard(gb, { mine, mark, count, state, blown, nearOnly: i % 5 === 4 });
}
function putBoard(gb: GameBoy, { mine, mark, count, state, blown, nearOnly }: Pick<Board, 'mine' | 'mark' | 'count' | 'state' | 'blown' | 'nearOnly'>) {
  const { mines } = SHAPES[gb.get('shape')];
  mark.forEach((m, c) => { gb.set('mark', m, c); gb.set('mine', +mine[c], c); gb.set('count', count[c], c); });
  gb.set('flags', mark.filter((m) => m === FLAGGED).length);
  gb.set('state', state);
  gb.set('safe_left', Math.max(0, mark.filter((m) => m !== HOLE).length - mines - mark.filter((m, c) => m === OPENED && !mine[c]).length));
  gb.set('blown', blown);
  gb.set('near_only', +nearOnly);
}

for (const level of LEVELS) for (let part = 0, { shape, name } = level; part < (DIFFERENT.includes(level) ? 2 : 1); part++) test(`${name}: any board is drawn right (${part + 1})`, async () => {
  const gb = await boot(shape), rnd = random(part + shape * 2 + 1), pick = (n: number) => (rnd() * n) | 0, seen = new Set();
  let most = 0, slowest = 0, wasLost = false;
  for (let i = 0; i < 60 || (seen.size < shapeOf(shape).poses.length && i < 200); i++) {
    setBoard(gb, shape * 10000 + part * 1000 + i, i, pick);
    turnBy(gb, DIRS[pick(4)]);
    // A lost game has other tiles. Going there and back takes longer, and nothing is moving then, so those are not timed.
    if (gb.get('state') !== LOST && !wasLost) slowest = Math.max(slowest, gb.get('frames_to_draw'));
    if (i % 2) turnBy(gb, DIRS[pick(4)]);
    if (i % 2) slowest = Math.max(slowest, gb.get('frames_to_draw'));
    wasLost = gb.get('state') === LOST;
    press(gb, DIRS[pick(4)]);
    slowest = Math.max(slowest, gb.get('frames_to_draw'));
    const board = read(gb);
    seen.add(board.pose);
    most = Math.max(most, model.draw(board).sprites.length);
    checkScreen(gb, `board ${i}, pose ${board.pose}`);
  }
  check(shape !== CUBE || most === 40, 'never ran out of sprites, so that was not tested');
  check(seen.size === shapeOf(shape).poses.length, `only saw poses ${[...seen]}`);
  check(slowest <= 2, `drawing took ${slowest} frames`);
  return `up to ${most} sprites, ${slowest} frames to draw`;
});

// Every turn from every pose, frame by frame. Holding B gives the first four. Rolls only come from walking off an edge.
for (const { shape, name } of DIFFERENT) for (const axis of [0, 1, 2]) test(`${name}: every frame of a turn is right (${['spin', 'tip', 'roll'][axis]})`, async () => {
  const gb = await boot(shape), rnd = random(shape * 3 + axis + 50), pick = (n: number) => (rnd() * n) | 0, { poses } = shapeOf(shape), ways: [Key, number][] = [['left', 0], ['right', 1], ['up', 2], ['down', 3]];
  type Turn = { p: number; turn: number; dir?: Key; edges: [slot: number, dir: Key][] };
  const todo = new Map<string, Turn>();
  let last: Turn;
  poses.forEach((pose, p) => [axis * 2, axis * 2 + 1].forEach((turn) => {
    const way = ways.find((w) => w[1] === turn);
    const edges = pose.steps.flatMap((d, slot) => d.flatMap((step, k): [number, Key][] => (step.turns.length === 1 && step.turns[0] === turn ? [[slot, DIRS[k]]] : [])));
    if (way || edges.length) todo.set(`${p},${turn}`, { p, turn, dir: way?.[0], edges });
  }));
  let count = 0, longest = 0, shortest = 99, started = 0, total = 0;
  for (let i = 0; todo.size || i < 12; i++) {
    // Go to the nearest pose with a turn that is still to be tried.
    const from = gb.get('pose_number'), paths: { p: number; path: Key[] }[] = [{ p: from, path: [] }], been = new Set([from]);
    const wanted = (p: number) => [axis * 2, axis * 2 + 1].map((t) => `${p},${t}`).find((k) => todo.has(k));
    let at = paths[0];
    if (todo.size) for (const q of paths) { if (wanted(q.p)) { at = q; break; } for (const [dir, t] of ways) { const n = poses[q.p].next[t]; if (!been.has(n)) { been.add(n); paths.push({ p: n, path: [...q.path, dir] }); } } }
    for (const dir of at.path) turnBy(gb, dir);
    const key = wanted(at.p) ?? '', it = todo.get(key) || last!; // once every pose is done, the last one is tried again with more boards
    todo.delete(key);
    last = it;
    if (gb.get('pose_number') !== it.p) continue;
    setBoard(gb, 9000 + shape * 1000 + axis * 100 + i, i, pick);
    if (gb.get('state') === PLAY) gb.set('state', READY); // so the clock does not change half way
    const edge = it.edges[pick(it.edges.length)], byB = it.dir && (i % 3 || !edge);
    if (!byB) gb.set('cursor', edge[0]);
    if (!byB && gb.get('state') >= WON) gb.set('state', READY); // once a game is over there is no cursor to walk off an edge
    press(gb, 'select');
    press(gb, 'select');
    if (byB) { gb.hold('B'); gb.frame(5); }
    gb.set('glow_left', 255); // so the embers hold still
    const before = read(gb), wantedFrames = [0, 1, 2].map((step) => model.flatten(model.drawTurn(before, it.turn, step)));
    const frames: { at: number; pixels: Buffer }[] = [];
    let now = gb.pixels();
    gb.hold(...(byB ? ['B', it.dir!] as Key[] : [edge[1]]));
    for (let f = 0; f < 30; f++) {
      if (f === 4) gb.hold(...(byB ? ['B'] as Key[] : []));
      gb.frame();
      const next = gb.pixels();
      if (!next.equals(now)) { frames.push({ at: f, pixels: next }); now = next; }
    }
    gb.hold();
    settle(gb);
    const where = `pose ${it.p}, turn ${it.turn}, board ${i}`;
    check(read(gb).view.join() === turned(before, it.turn).view.join(), `${where}: it turned the wrong way`);
    check(frames.length === 4, `${where}: the screen changed ${frames.length} times, not 4`);
    wantedFrames.forEach((want, step) => comparePixels(gb, want, frames[step].pixels, `${where}, picture ${step + 1}`));
    checkScreen(gb, `${where}, after the turn`);
    started = Math.max(started, frames[0].at);
    for (let k = 1; k < 4; k++) { longest = Math.max(longest, frames[k].at - frames[k - 1].at); shortest = Math.min(shortest, frames[k].at - frames[k - 1].at); }
    total = Math.max(total, frames[3].at);
    check(shortest >= 2, `${where}: a picture only stayed for ${shortest} frame`);
    check(frames[3].at <= 15, `the turn took ${frames[3].at} frames`);
    count++;
  }
  return `${count} turns, at most ${total} frames, each picture stays ${shortest} to ${longest}`;
});

test('buttons pressed during a turn are not lost', async () => {
  const gb = await boot();
  gb.set('cursor', 5);
  const before = read(gb);
  gb.hold('B'); gb.frame(5);
  for (let i = 0; i < 2; i++) { gb.hold('B', 'left'); gb.frame(3); gb.hold('B'); gb.frame(3); }
  gb.hold();
  settle(gb); settle(gb); settle(gb);
  check(read(gb).view.join() === turned(turned(before, 0), 0).view.join(), 'two quick turns did not turn it twice');
  check(gb.get('flags') === 0, 'letting go of B put up a flag');
});

test('flags: up, down, no more than there are mines, and A leaves them alone', async () => {
  const gb = await boot(), { mines } = SHAPES[CUBE];
  press(gb, 'B');
  check(gb.get('flags') === 1 && gb.get('mark', gb.get('view', gb.get('cursor'))) === FLAGGED, 'B did not put up a flag');
  press(gb, 'A');
  check(gb.get('state') === READY, 'A opened a flagged cell');
  press(gb, 'B');
  check(gb.get('flags') === 0, 'B did not take the flag down');
  for (let i = 0; i < 18; i++) { press(gb, 'B'); press(gb, i % 4 === 3 ? 'down' : 'right'); }
  check(gb.get('flags') === mines && read(gb).mark.filter((m) => m === FLAGGED).length === mines, 'the flag limit does not work');
  checkScreen(gb, 'with every flag');
});

test('a hole does nothing: no opening, no flag', async () => {
  const gb = await boot(HOLES);
  goTo(gb, read(gb).mark.indexOf(HOLE));
  checkScreen(gb, 'on a hole');
  for (const key of ['A', 'B'] as const) press(gb, key);
  check(gb.get('state') === READY && gb.get('flags') === 0 && read(gb).mark.filter((m) => m === HOLE).length === LEVELS[HOLES].missing, 'the hole changed');
  goTo(gb, read(gb).mark.indexOf(COVERED));
  press(gb, 'A');
  goTo(gb, read(gb).mark.indexOf(HOLE));
  press(gb, 'A');
  check(gb.get('state') === PLAY, 'the hole ended the game');
});

for (const level of LEVELS) for (let part = 0, { shape, name } = level; part < (DIFFERENT.includes(level) ? 2 : 1); part++) test(`${name}: a bot wins with only the buttons (${part + 1})`, async () => {
  const gb = await boot(shape, 40 + part * 13), start = gb.frames;
  press(gb, 'A');
  let moves = 0, guesses = 0, chords = 0;
  while (gb.get('state') === PLAY) {
    check(++moves < 200, 'the bot got stuck');
    const move = nextMove(read(gb));
    if (move.guess) guesses++;
    if (move.chord) chords++;
    goTo(gb, move.cell);
    press(gb, move.key);
    if (moves % 8 === 0) checkScreen(gb, `move ${moves}`);
    if (moves === 12) gb.shot(`playing_${name.toLowerCase()}${part + 1}`);
  }
  check(gb.get('state') === WON, 'the bot lost');
  const { mark, mine } = read(gb);
  check(mark.every((m, i) => m === HOLE || m === (mine[i] ? FLAGGED : OPENED)), 'the solved board is wrong');
  checkScreen(gb, 'solved');
  gb.shot(`solved_${name.toLowerCase()}${part + 1}`);
  const seconds = gb.get16('seconds'), real = (gb.frames - start) / 60;
  check(Math.abs(seconds - real) < 3, `the clock says ${seconds} after ${real.toFixed(0)} seconds`);
  gb.frame(130);
  check(gb.get16('seconds') === seconds, 'the clock kept going');
  press(gb, 'start');
  check(gb.get('state') === READY && gb.get('shape') === shape, 'START did not deal the same shape again');
  checkScreen(gb, 'the next game');
  return `${moves} moves, ${chords} on numbers, ${guesses} guesses`;
});

for (const { shape, name } of LEVELS) test(`${name}: opening a mine loses and shows the rest`, async () => {
  const gb = await boot(shape);
  press(gb, 'A');
  const { mine, mark } = read(gb), wrong = mark.findIndex((m, i) => m === COVERED && !mine[i]);
  if (wrong >= 0) { goTo(gb, wrong); press(gb, 'B'); }
  goTo(gb, mine.indexOf(true));
  press(gb, 'A');
  check(gb.get('state') === LOST, 'still playing');
  check(gb.get('blown') === mine.indexOf(true), 'the wrong mine blew up');
  checkScreen(gb, 'lost');
  gb.shot(`lost_${name.toLowerCase()}`);
  const after = read(gb);
  check(after.mark.filter((m, i) => m === OPENED && mine[i]).length === 1, 'more than one mine is open');
  turnBy(gb, 'left');
  check(gb.get('state') === LOST, 'turning ended the lost screen');
  checkScreen(gb, 'lost, turned');
  const at = read(gb);
  DIRS.forEach((dir, d) => {
    const was = read(gb);
    press(gb, dir);
    check(read(gb).view.join() === turned(was, [2, 3, 0, 1][d]).view.join(), `${dir} without B did not turn the shape`);
    checkScreen(gb, `lost, then ${dir}`);
  });
  check(at.view.join() === read(gb).view.join(), 'up, down, left and right did not get back');
  press(gb, 'start');
  check(gb.get('state') === READY, 'START did not deal again');
  checkScreen(gb, 'the game after a loss');
});

// Opens a mine, and compares every picture until the embers. skip is the frame to press a button on.
function hit(gb: GameBoy, where: string, skip = 999, shots?: string) {
  const pictures: number[] = [], blinks: boolean[] = [];
  let still = 0, blink = false, sprites = 0, frames = 0;
  gb.hold('A');
  for (; frames < 200; frames++) {
    if (frames === 4) gb.hold();
    if (frames === skip) gb.hold('B');
    if (frames === skip + 3) gb.hold();
    gb.frame();
    const burst = gb.get('burst'), board = read(gb);
    still = gb.get('exploding') && !burst && board.blink === blink ? still + 1 : 0; // the game decides to blink a little before the screen does
    blink = board.blink!;
    if (still === 4) { blinks.push(blink); comparePixels(gb, model.flatten(model.draw(board)), gb.pixels(), `${where}, just hit, ${blinks.length}`); }
    if (burst && burst !== pictures.at(-1)) {
      pictures.push(burst);
      const want = model.draw(board);
      comparePixels(gb, model.flatten(want), gb.pixels(), `${where}, picture ${burst} of the burst`);
      sprites = Math.max(sprites, want.sprites.length);
      if (shots) gb.shot(`${shots}_${burst}`);
    }
    if (frames > 10 && !gb.get('busy')) break;
  }
  gb.hold();
  settle(gb);
  return { pictures, blinks, sprites, frames };
}

// Every picture of the burst, from every pose, with the mine anywhere, even round the back. Then the end, a turn, and the next game.
for (const { shape, name } of DIFFERENT) for (const part of [1, 2]) test(`${name}: it bursts from the mine you hit, and any button skips the rest (${part})`, async () => {
  const gb = await boot(shape), rnd = random(shape * 2 + part + 70), pick = (n: number) => (rnd() * n) | 0, { near, poses } = shapeOf(shape), seen = new Set<number>();
  let longest = 0, behind = 0, most = 0, lit = 0;
  for (let i = 0; i < 12 || (seen.size < poses.length && i < 30); i++) {
    for (let k = 0; !k || (k < 30 && seen.size < poses.length && seen.has(gb.get('pose_number'))); k++) turnBy(gb, DIRS[pick(4)]);
    const { view } = read(gb), { full } = poseOf(read(gb)), inView = view.slice(0, full);
    // From a number at the edge, with a wrong flag next to it, you can hit a mine that is out of view.
    const edgeOf = ({ mine, mark }: Board) => inView.find((c) => mark[c] !== HOLE && !mine[c] && near[c].some((n) => mine[n] && mark[n] === COVERED && !inView.includes(n)) && !near[c].some((n) => mine[n] && inView.includes(n)) && near[c].some((n) => !mine[n] && mark[n] === COVERED));
    const hitsOf = ({ mine, mark }: Board) => inView.filter((c) => mine[c] && mark[c] === COVERED), roundBack = i % 3 === 0;
    let dealt = model.play(shape * 700 + part * 100 + i, pick(40), shape);
    for (let k = 1; k < 200 && (roundBack ? edgeOf(dealt) === undefined : !hitsOf(dealt).length); k++) dealt = model.play(shape * 700 + part * 100 + i + k * 1000, pick(40), shape);
    const { mine, mark, count } = dealt, hits = hitsOf(dealt), edge = roundBack ? edgeOf(dealt) : undefined;
    if (edge !== undefined) { mark[near[edge].find((n) => !mine[n] && mark[n] === COVERED)!] = FLAGGED; mark[edge] = OPENED; count[edge] = near[edge].filter((n) => mark[n] === FLAGGED).length; }
    const at = edge ?? hits[pick(hits.length)], skip = i % 4 === 3 ? 5 + pick(90) : 999, where = `game ${i}, pose ${gb.get('pose_number')}`;
    check(at !== undefined, `${where}: no mine to hit`);
    gb.set('cursor', view.indexOf(at));
    putBoard(gb, { mine, mark, count, state: PLAY, blown: 255, nearOnly: i % 2 === 1 });
    const { pictures, blinks, sprites, frames } = hit(gb, where, skip, i === 1 ? `burst_${name.toLowerCase()}${part}` : undefined);
    most = Math.max(most, sprites);
    longest = Math.max(longest, frames);
    const after = read(gb);
    check(after.state === LOST && mine[after.blown], `${where}: no mine blew up`);
    check(pictures.join() === [1, 2, 3, 4, 5].slice(0, skip > 200 ? 5 : pictures.length).join(), `${where}: it showed pictures ${pictures}`);
    check(blinks.join() === [false, true, false, true, false].slice(0, skip > 200 ? 5 : blinks.length).join(), `${where}: the mines blinked ${blinks}`);
    if (after.view.indexOf(after.blown) >= full) behind++;
    seen.add(after.pose);
    checkScreen(gb, `${where}, after the burst`);
    for (let k = 0; k < 60; k++) { gb.frame(); lit |= 1 << gb.get('glow'); if (k % 6 === 0) checkScreen(gb, `${where}, glowing`); }
    turnBy(gb, DIRS[pick(4)]);
    checkScreen(gb, `${where}, after a turn`);
    press(gb, 'start');
    check(gb.get('state') === READY && !gb.get('near_only'), `${where}: the next game did not start with its numbers shown`);
    checkScreen(gb, `${where}, the next game`);
  }
  check(lit === (1 << model.GLOWS) - 1, 'the embers did not glow');
  check(behind > 0, 'never hit a mine that was out of view');
  check(seen.size === poses.length, `only saw poses ${[...seen]}`);
  check(longest <= 100, `it took ${longest} frames`);
  return `${seen.size} poses, up to ${most} sprites, ${behind} out of view, over in ${longest} frames`;
});

test('whatever is in memory at the start, the title shows and then the first level is ready, with its numbers shown', async () => {
  for (const junk of [0, 0xff, 0x5a]) {
    const gb = await bootRom(game);
    for (let at = 0xc000; at < 0xe000; at++) gb.poke(at, junk);
    gb.frame(40);
    await checkTitle(gb, `memory full of ${junk}`);
    press(gb, 'start');
    check(gb.get('state') === READY && gb.get('shape') === 0 && !gb.get('near_only'), `memory full of ${junk} spoiled the start`);
    checkScreen(gb, `memory full of ${junk}`);
  }
});

test('SELECT hides numbers away from the cursor', async () => {
  const gb = await boot();
  press(gb, 'A');
  press(gb, 'select');
  check(gb.get('near_only') === 1, 'SELECT did nothing');
  for (const dir of ['down', 'down', 'right', 'up'] as const) { press(gb, dir); checkScreen(gb, `moved ${dir}`); }
  gb.shot('near_only');
  press(gb, 'select');
  check(gb.get('near_only') === 0, 'SELECT did not bring them back');
  checkScreen(gb, 'after SELECT again');
});

test('it answers quickly, and holding a direction repeats', async () => {
  const gb = await boot();
  press(gb, 'A');
  let worst = 0;
  for (const dir of [...DIRS, ...DIRS]) { turnBy(gb, dir); worst = Math.max(worst, gb.get('frames_to_draw')); press(gb, dir); worst = Math.max(worst, gb.get('frames_to_draw')); }
  check(worst <= 2, `drawing takes ${worst} frames`);
  gb.set('cursor', 16);
  const visited = new Set();
  gb.hold('right');
  for (let i = 0; i < 90; i++) { gb.frame(); visited.add(gb.get('view', gb.get('cursor'))); }
  gb.hold();
  settle(gb);
  check(visited.size >= 7, `only reached ${visited.size} cells`);
  check(gb.loudest > 0, 'no sound at all');
  return `at most ${worst} frames to draw`;
});

await finish();
