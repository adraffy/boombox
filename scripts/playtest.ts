// Plays Boombox in an emulator and checks it. Whole screens are compared, pixel by pixel,
// with what model.ts says they should be. Screenshots go to build/shots/. Run with `make test`.
import { loadGame, boot as bootRom, test, check, finish, type GameBoy, type Key } from './emulator.ts';
import * as model from './model.ts';
import type { Board, Colour } from './model.ts';
import { COVERED, FLAGGED, HOLE, LOST, NEAR_LEFT, OPENED, PLAY, READY, SHAPES, WON, goneFrom, poseOf, random, shapeOf, turned } from './model.ts';

const game = loadGame('boombox'), DIRS = model.DIRS as ('up' | 'down' | 'left' | 'right')[];
const CUBE = 0, HOLES = SHAPES.findIndex((s) => s.holes), LEVELS = SHAPES.map((s, i) => ({ ...s, shape: i, missing: goneFrom(i).length + (s.holes || 0) }));
// Levels that share a shape turn in the same way, so the longest tests use the first one of each shape, and one with holes.
const DIFFERENT = LEVELS.filter(({ shape }) => shape === HOLES || SHAPES.findIndex((_, i) => shapeOf(i) === shapeOf(shape)) === shape);
async function boot(shape = CUBE, wait = 30) {
  const gb = await bootRom(game);
  gb.frame(wait);
  for (let i = 0; i < shape; i++) press(gb, 'start');
  check(gb.get('shape') === shape, 'START did not change the shape');
  return gb;
}
const list = (gb: GameBoy, name: string, n = gb.get('cells')) => Array.from({ length: n }, (_, i) => gb.get(name, i));
const read = (gb: GameBoy): Board => ({ shape: gb.get('shape'), pose: gb.get('pose_number'), facing: list(gb, 'facing', 6), state: gb.get('state'), cursor: gb.get('cursor'), seconds: gb.get16('seconds'), nearOnly: !!gb.get('near_only'), exploding: !!gb.get('exploding'), blown: gb.get('blown'),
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

/* ---- Tests ---- */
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
  mark.forEach((m, c) => { gb.set('mark', m, c); gb.set('mine', +mine[c], c); gb.set('count', count[c], c); });
  gb.set('flags', mark.filter((m) => m === FLAGGED).length);
  gb.set('state', state);
  gb.set('safe_left', Math.max(0, mark.filter((m) => m !== HOLE).length - mines - mark.filter((m, c) => m === OPENED && !mine[c]).length));
  gb.set('blown', blown);
  gb.set('near_only', i % 5 === 4 ? 1 : 0);
}

for (const level of LEVELS) for (let part = 0, { shape, name } = level; part < (DIFFERENT.includes(level) ? 2 : 1); part++) test(`${name}: any board is drawn right (${part + 1})`, async () => {
  const gb = await boot(shape), rnd = random(part + shape * 2 + 1), pick = (n: number) => (rnd() * n) | 0, seen = new Set();
  let most = 0, slowest = 0;
  for (let i = 0; i < 60 || (seen.size < shapeOf(shape).poses.length && i < 200); i++) {
    setBoard(gb, shape * 10000 + part * 1000 + i, i, pick);
    turnBy(gb, DIRS[pick(4)]);
    // The game itself fades to grey a step at a time. Only this test goes there in one drawing, so that one is not timed.
    if (gb.get('state') !== LOST) slowest = Math.max(slowest, gb.get('frames_to_draw'));
    if (i % 2) turnBy(gb, DIRS[pick(4)]);
    if (i % 2 || gb.get('state') !== LOST) slowest = Math.max(slowest, gb.get('frames_to_draw'));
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
  check(after.mark.filter((m, i) => m === OPENED && mine[i]).length === 1, 'the mines that went off were not put back');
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

// Every picture while the mines go off, from the hit to the last one, and then the end of the fade.
for (const { shape, name } of DIFFERENT) test(`${name}: the mines go off nearest first, and any button skips the rest`, async () => {
  const gb = await boot(shape);
  let most = 0, longest = 0;
  for (const skip of [false, true, false]) {
    press(gb, 'A');
    const { mine } = read(gb), other = mine.lastIndexOf(true);
    goTo(gb, mine.indexOf(true));
    if (mine[other] && other !== mine.indexOf(true)) gb.set('mark', FLAGGED, other), gb.set('flags', 1);
    const before = read(gb), pose = poseOf(before);
    const seen: number[] = [];
    gb.hold('A');
    let last = gb.pixels(), blown = 255, still = 0;
    for (let f = 0; f < 170; f++) {
      if (f === 4) gb.hold();
      if (skip && f === 30) gb.hold('B');
      if (skip && f === 33) gb.hold();
      gb.frame();
      const now = gb.pixels();
      still = now.equals(last) && gb.get('blown') === blown ? still + 1 : 0; // the mine changes a little before the screen does
      last = now;
      blown = gb.get('blown');
      if (gb.get('exploding') && still === 4 && blown !== seen.at(-1)) {
        const board = read(gb);
        seen.push(board.blown);
        comparePixels(gb, model.flatten(model.draw(board)), now, `mine ${seen.length} going off`);
        if (seen.length === 3) gb.shot(`exploding_${name.toLowerCase()}`);
      }
      if (f > 10 && !gb.get('busy')) { longest = Math.max(longest, f); break; }
    }
    settle(gb);
    const visible = before.view.slice(0, pose.full).filter((c) => mine[c] && before.mark[c] === COVERED);
    check(new Set(seen).size === seen.length && seen.every((c) => visible.includes(c)), `went off: ${seen}, and in view were ${visible}`);
    check(skip ? seen.length < 4 : seen.length === Math.min(7, visible.length), `${seen.length} went off, with ${visible.length} in view`);
    most = Math.max(most, seen.length);
    check(read(gb).mark.join() === before.mark.map((m, c) => (c === seen[0] ? OPENED : m)).join(), 'the board was not put back');
    checkScreen(gb, 'after the mines went off');
    press(gb, 'start');
  }
  return `up to ${most} went off, over in ${longest} frames`;
});

test('SELECT hides numbers away from the cursor', async () => {
  const gb = await boot();
  press(gb, 'A');
  press(gb, 'select');
  check(gb.get('near_only') === 1, 'SELECT did nothing');
  for (const dir of ['down', 'down', 'right', 'up'] as const) { press(gb, dir); checkScreen(gb, `moved ${dir}`); }
  gb.shot('near_only');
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
