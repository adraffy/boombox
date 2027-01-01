// Plays Boombox in an emulator and checks it. Whole screens are compared, pixel by pixel,
// with what model.ts says they should be. Screenshots go to build/shots/. Run with `make test`.
import { loadGame, boot as bootRom, test, check, finish, type GameBoy, type Key } from './emulator.ts';
import * as model from './model.ts';
import type { Title } from './title.ts';
import type { Board, Colour } from './model.ts';
import { COVERED, FLAGGED, HOLE, LEVELS, LOST, NEAR_LEFT, OPENED, PLAY, READY, SHAPES, THEMES, WON, WORLDS, goneFrom, labelOf, poseOf, random, shapeOf, turned, usual } from './model.ts';
import * as cheer from './cheer.ts';
import { SOUND_NAMES, withoutMusic } from './sounds.ts';
import { TITLE_TUNE, TUNES, TUNE_START, framesOf, tuneBytes, writesOf } from './music.ts';
import { WORLD_SPOTS, drawMap } from './map.ts';
import { PAGE_SPOTS, drawPage, idsOf, nextPlace, type PageNow } from './page.ts';

const game = loadGame('boombox'), DIRS = model.DIRS as ('up' | 'down' | 'left' | 'right')[];
const nameOf = (shape: number) => SHAPES[shape].name, shapeCalled = (name: string) => SHAPES.findIndex((s) => s.name === name), FREE = 255, NOT_SOLVED = 0xffff;
// A shape in the colours of a level. FORMS has every shape, in the level it belongs to.
interface Form { shape: number; level: number; name: string; mines: number; holes: number; missing: number }
const formOf = (level: number, name?: string): Form => { const { shape } = LEVELS[level], { mines, holes = 0 } = SHAPES[shape]; return { shape, level, name: name || nameOf(shape), mines, holes, missing: goneFrom(shape).length + holes }; };
const FORMS = SHAPES.map((_, i) => formOf(LEVELS.indexOf(usual(i)))), HOLES = shapeCalled('HOLES');
const CUBE = FORMS[shapeCalled('CUBE')].level, JACK_PLUS = FORMS[shapeCalled('JACK+')].level;
// Levels that share a shape turn in the same way, so the longest tests use the first one of each shape, and one with holes. Then come
// the levels with colours that none of those have.
const DIFFERENT = FORMS.filter(({ shape }) => shape === HOLES || SHAPES.findIndex((_, i) => model.sameShape(i, shape)) === shape);
const COLOURFUL = [...DIFFERENT, ...LEVELS.flatMap((l, i) => (l.number ? [] : [formOf(i, `${nameOf(l.shape)} in ${THEMES[l.theme].name}`)])), { ...formOf(JACK_PLUS), name: 'JACK+ in SPACE' }];
const fileOf = (name: string) => name.toLowerCase().replaceAll(' ', '_');
async function boot(level = CUBE, wait = 30, debug = false) {
  const gb = await bootRom(game);
  gb.frame(wait);
  if (debug) { menuAgain(gb); check(gb.get('menu') === 1, 'SELECT and START did not open the debug menu'); return gb; }
  press(gb, 'start');
  playFromMap(gb, 'the first map');
  goToLevel(gb, level);
  return gb;
}
const menuAgain = (gb: GameBoy) => { gb.hold('select'); gb.frame(3); gb.hold('select', 'start'); gb.frame(4); gb.hold(); settle(gb); };
// Starts a level by pretending it was lost, since START then deals it again.
function goToLevel(gb: GameBoy, level: number) {
  if (level === gb.get('level') && gb.get('state') === READY) return;
  gb.set('level', level);
  gb.set('limit', 0);
  gb.set('state', LOST);
  press(gb, 'start');
  check(gb.get('level') === level && gb.get('shape') === LEVELS[level].shape && gb.get('state') === READY, `START did not go to level ${level}`);
}
const MAP_ON = 1, PAGE_ON = 2, NONE = 255;
const mapNow = (gb: GameBoy) => ({ world: gb.get('map_world'), at: [gb.get('map_x'), gb.get('map_y')] as [number, number], wide: !!gb.get('map_wide'), best: timesOf(gb) });
const pageNow = (gb: GameBoy): PageNow => { const some = (name: string) => (gb.get(name) === NONE ? undefined : gb.get(name)); return { ...mapNow(gb), place: gb.get('page_place'), at: [gb.get('map_x'), gb.get('map_y'), gb.get('map_r')], closed: some('page_closed'), gold: some('page_gold') }; };
// Compares the map or the page of a world, whichever is there, once the cursor stays the same for two frames.
function checkMap(gb: GameBoy, where: string, on = gb.get('map_on')) {
  check(on && gb.get('map_on') === on, `${where}: the ${on === PAGE_ON ? 'page' : 'map'} is not there`);
  for (let i = 0; i < 9; i++) { const before = pageNow(gb); gb.frame(2); if (JSON.stringify(before) === JSON.stringify(pageNow(gb))) break; }
  comparePixels(gb, on === MAP_ON ? drawMap(mapNow(gb)) : drawPage(pageNow(gb)), gb.pixels(), `${where}: the ${on === MAP_ON ? 'map at' : 'page of'} world ${gb.get('map_world') + 1}`);
}
function playFromMap(gb: GameBoy, where: string, key: Key = 'A') {
  settle(gb);
  checkMap(gb, where);
  const level = gb.get('level'), { world } = LEVELS[level], place = idsOf(world).indexOf(level);
  check(gb.get('map_world') === world, `${where}: that is not the world of level ${level}`);
  if (gb.get('map_on') === MAP_ON) {
    check([gb.get('map_x'), gb.get('map_y')].join() === WORLD_SPOTS[world].join(), `${where}: the cursor is not on the world`);
    press(gb, key);
    checkMap(gb, `${where}, after the map`, PAGE_ON);
  }
  check(gb.get('level') === level && gb.get('page_place') === place && [gb.get('map_x'), gb.get('map_y'), gb.get('map_r')].join() === PAGE_SPOTS[gb.get('map_world')][place].join(), `${where}: the cursor is not on the level`);
  press(gb, key);
  check(!gb.get('map_on') && gb.get('level') === level && gb.get('state') === READY, `${where}: the level did not start`);
}
const setBest = (gb: GameBoy, level: number, time: number) => { gb.set('best', time & 255, level * 2); gb.set('best', time >> 8, level * 2 + 1); };
const bestOf = (gb: GameBoy, level: number) => gb.get('best', level * 2) | (gb.get('best', level * 2 + 1) << 8), timesOf = (gb: GameBoy) => LEVELS.map((_, i) => (bestOf(gb, i) === NOT_SOLVED ? null : bestOf(gb, i)));
const list = (gb: GameBoy, name: string, n = gb.get('cells')) => Array.from({ length: n }, (_, i) => gb.get(name, i));
const ROW = { LEVEL: 0, SHAPE: 1, BG: 2, COLOUR: 3, MINES: 4 };
const menuLine = (gb: GameBoy): [string, string] => {
  const row = gb.get('menu_row'), level = LEVELS[gb.get('level')];
  return [['LEVEL', !level ? '-' : level.number ? labelOf(level) : `BONUS ${level.world + 1}`], ['SHAPE', nameOf(gb.get('shape'))], ['BG', model.BACK_NAMES[gb.get('level_back')].toUpperCase()], ['COLOUR', THEMES[gb.get('theme_number')].name], ['MINES', ['NORMAL', 'ALL', 'ONE'][gb.get('debug_mines')]]][row] as [string, string];
};
const read = (gb: GameBoy): Board => ({ shape: gb.get('shape'), level: gb.get('level') === FREE ? undefined : gb.get('level'), theme: gb.get('theme_number'), mines: gb.get('mines'), back: model.BACK_NAMES[gb.get('level_back')], menu: gb.get('menu') ? menuLine(gb) : undefined,
  pose: gb.get('pose_number'), facing: list(gb, 'facing', 6), state: gb.get('state'), cursor: gb.get('cursor'), seconds: gb.get16('seconds'), nearOnly: !!gb.get('near_only'), exploding: !!gb.get('exploding'), blink: !!gb.get('blink'), burst: gb.get('burst'), blown: gb.get('blown'), glow: gb.get('glow'),
  best: gb.get('level') === FREE ? undefined : bestOf(gb, gb.get('level')), isBest: !!gb.get('new_best'), banner: gb.get('banner') ? { x: gb.get('banner_x'), y: gb.get('banner_y'), landed: gb.get('banner') === 2 } : undefined,
  view: list(gb, 'view'), mark: list(gb, 'mark'), mine: list(gb, 'mine').map(Boolean), count: list(gb, 'count') });
// Lets the game finish drawing, turning included.
function settle(gb: GameBoy) {
  let most = 60; // frames. The banner, the burst, and the page between levels take longer
  gb.frame(3);
  for (let i = 0; gb.get('busy'); i++) { if (gb.get('state') >= WON || gb.get('map_on')) most = 180; check(i < most, 'the game stopped answering'); gb.frame(); }
  gb.frame(2);
}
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
  check(gb.get('line_done') >= model.H, `${where}: the screen had got to line ${gb.get('line_done')} before everything was sent`);
  check(gb.get('swap_done') >= model.H, `${where}: the screen had got to line ${gb.get('swap_done')} before the tiles of the rays were swapped`);
}
function comparePixels(gb: GameBoy, want: Colour[], got: Buffer, where: string) {
  let wrong = 0, first = '';
  const tints = new Map<Colour, number>(); // most pixels share a few colours, so each is only worked out once
  for (let i = 0; i < want.length; i++) {
    const c = want[i];
    let as = tints.get(c);
    if (as === undefined) { const [r, g, b] = tint(c).split(',').map(Number); tints.set(c, (as = (r & 255) | ((g & 255) << 8) | ((b & 255) << 16))); }
    if (as !== (got[i * 4] | (got[i * 4 + 1] << 8) | (got[i * 4 + 2] << 16)) && !wrong++) first = `${i % 160},${(i / 160) | 0} is ${[...got.subarray(i * 4, i * 4 + 3)]}, not ${tint(c)}`;
  }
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

function solve(gb: GameBoy) {
  for (let i = 0; gb.get('state') === PLAY; i++) { check(i < 200, 'the bot got stuck'); const move = nextMove(read(gb)); goTo(gb, move.cell); press(gb, move.key); }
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
    for (; i < 60 && !(dark && gb.get('map_on') && !gb.get('busy')); i++) {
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
    check(gb.get('level') === 0 && !gb.get('menu') && !gb.get('debug'), 'START did not go to the first level');
    playFromMap(gb, 'after the title');
    checkScreen(gb, 'the first level');
  }
});

// The debug menu can put backgrounds behind shapes that no level does, so every pose of every pair is checked, each pair in other colours.
const menuTo = (gb: GameBoy, row: number) => { while (gb.get('menu_row') !== row) press(gb, 'down'); };
const pickShape = (gb: GameBoy, shape: number) => { menuTo(gb, ROW.SHAPE); if (gb.get('level') !== FREE) { press(gb, 'right'); press(gb, 'left'); } while (gb.get('shape') !== shape) press(gb, (shape - gb.get('shape') + SHAPES.length) % SHAPES.length > SHAPES.length / 2 ? 'left' : 'right'); };
const backsFor = (gb: GameBoy) => { const names = new Set<number>(); menuTo(gb, ROW.BG); do { names.add(gb.get('level_back')); press(gb, 'right'); } while (!names.has(gb.get('level_back'))); return [...names]; };
for (const { shape, name } of DIFFERENT) test(`debug menu: ${name} with every background that fits, from every side`, async () => {
  const gb = await boot(CUBE, 30, true), rnd = random(shape + 5), { poses } = shapeOf(shape);
  pickShape(gb, shape);
  checkScreen(gb, 'the menu');
  const backs = backsFor(gb);
  check(backs.includes(model.BACK_NAMES.indexOf(usual(shape).back)), 'the one it usually has is missing');
  for (const [i, back] of backs.entries()) {
    while (gb.get('level_back') !== back) press(gb, 'left');
    const theme = (shape * 2 + i) % THEMES.length;
    menuTo(gb, ROW.COLOUR);
    while (gb.get('theme_number') !== theme) press(gb, 'right');
    checkScreen(gb, `the menu with ${model.BACK_NAMES[back]}`);
    press(gb, 'A');
    check(!gb.get('menu') && gb.get('state') === READY && gb.get('level_back') === back && gb.get('level') === FREE, 'A did not start the shape');
    for (const seen = new Set<number>(); seen.size < poses.length;) {
      const isNew = !seen.has(gb.get('pose_number'));
      seen.add(gb.get('pose_number'));
      if (isNew) checkScreen(gb, `${model.BACK_NAMES[back]} in ${THEMES[theme].name}, pose ${gb.get('pose_number')}`);
      if (seen.size < poses.length) turnBy(gb, DIRS[(rnd() * 4) | 0]);
    }
    menuAgain(gb);
    check(gb.get('menu') === 1 && gb.get('menu_row') === ROW.COLOUR && gb.get('level_back') === back && gb.get('theme_number') === theme, 'SELECT and START did not go back to the menu');
    menuTo(gb, ROW.BG);
  }
  return `${backs.map((b) => model.BACK_NAMES[b]).join(', ')}`;
});

test('debug menu: every level, shape and colour by name, and everything goes round', async () => {
  const gb = await boot(CUBE, 30, true);
  gb.shot('debug_menu');
  for (let i = 0; i <= LEVELS.length; i++) { check(gb.get('level') === i % LEVELS.length, 'a level is missing'); checkScreen(gb, `the menu at level ${i}`); press(gb, 'right'); }
  press(gb, 'left'); press(gb, 'left');
  check(gb.get('level') === LEVELS.length - 1, 'left did not go round');
  menuTo(gb, ROW.SHAPE);
  check(gb.get('level') === LEVELS.length - 1, 'going down changed the level');
  for (const seen = new Set<number>(); !seen.has(gb.get('shape')); press(gb, 'right')) { seen.add(gb.get('shape')); checkScreen(gb, `the menu at ${nameOf(gb.get('shape'))}`); if (seen.size > 1) check(gb.get('level') === FREE, 'another shape is still the same level'); }
  menuTo(gb, ROW.COLOUR);
  const colours = new Set<number>();
  for (; !colours.has(gb.get('theme_number')); press(gb, 'left')) { colours.add(gb.get('theme_number')); checkScreen(gb, `the menu in ${THEMES[gb.get('theme_number')].name}`); }
  check(colours.size === THEMES.length, `only ${colours.size} colours`);
  gb.shot('debug_colour');
  menuTo(gb, ROW.LEVEL);
  checkScreen(gb, 'the menu without a level');
  press(gb, 'right');
  check(gb.get('level') === 0 && gb.get('shape') === LEVELS[0].shape && gb.get('theme_number') === LEVELS[0].theme, 'right did not go back to the levels');
  for (const row of [4, 3, 2, 1, 0]) { press(gb, 'up'); check(gb.get('menu_row') === row, 'up did not go round'); checkScreen(gb, `row ${row}`); }
});

test('debug menu: SELECT picks at random, and leaves the setting and the mines alone', async () => {
  const gb = await boot(CUBE, 30, true), seen = { shape: new Set<number>(), level_back: new Set<number>(), theme_number: new Set<number>() }, names = Object.keys(seen) as (keyof typeof seen)[];
  menuTo(gb, ROW.MINES); press(gb, 'left');
  for (let i = 0; i < 60; i++) {
    const before = names.map((name) => gb.get(name)).join();
    gb.frame(i % 7); press(gb, 'select');
    check(names.map((name) => gb.get(name)).join() !== before, 'SELECT changed nothing');
    check(gb.get('menu') === 1 && gb.get('menu_row') === ROW.MINES && gb.get('debug_mines') === 2 && gb.get('mines') === 1 && gb.get('level') === FREE, 'SELECT changed more than it should');
    names.forEach((name) => seen[name].add(gb.get(name)));
    checkScreen(gb, `random level ${i}, ${before}`);
    if (i === 5) gb.shot('debug_random');
  }
  check(seen.shape.size > 13 && seen.level_back.size === model.BACK_NAMES.length && seen.theme_number.size > 7, `only ${names.map((name) => `${seen[name].size} of ${name}`)}`);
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
  const open = () => menuAgain(gb);
  await toTitle('from the first menu');
  open();
  pickShape(gb, shapeCalled('PEAK')); menuTo(gb, ROW.COLOUR); press(gb, 'left'); menuTo(gb, ROW.MINES); press(gb, 'right');
  const picked = read(gb);
  // After a loss, since the rays and the colours of the embers have to go as well.
  press(gb, 'start'); press(gb, 'A');
  for (let i = 0; gb.get('state') !== LOST || gb.get('exploding'); i++) { check(i < 200, 'no mine went off'); gb.frame(); }
  settle(gb); checkScreen(gb, 'after a loss');
  open(); checkScreen(gb, 'the menu after a loss');
  await toTitle('after a loss');
  open();
  const now = read(gb);
  check(gb.get('menu') === 1 && now.shape === picked.shape && now.mines === picked.mines && now.theme === picked.theme && now.level === undefined, 'the menu forgot what was picked');
  checkScreen(gb, 'the menu again');
  await toTitle('the third time');
  press(gb, 'start');
  playFromMap(gb, 'after the menu');
  check(gb.get('level') === 0 && !gb.get('debug') && gb.get('mines') === FORMS[LEVELS[0].shape].mines, 'START did not go to the first level');
  checkScreen(gb, 'the first level');
  press(gb, 'A'); turnBy(gb, 'left');
  checkScreen(gb, 'the first level, turned');
});

for (const { shape, name, missing } of FORMS) test(`debug menu: ${name} with nothing but mines, and with just one`, async () => {
  const gb = await boot(CUBE, 30, true), { cells } = shapeOf(shape);
  pickShape(gb, shape);
  menuTo(gb, ROW.MINES);
  press(gb, 'right');
  checkScreen(gb, 'the menu with ALL');
  check(gb.get('mines') === cells - missing, `there are ${gb.get('mines')} mines`);
  press(gb, 'start');
  for (const turn of [undefined, 'left', 'up'] as const) {
    if (turn) turnBy(gb, turn);
    checkScreen(gb, 'before the first press');
    if (turn) for (let i = 0; i < 9 && read(gb).mark[read(gb).view[gb.get('cursor')]] === HOLE; i++) press(gb, 'right');
    const { pictures, blinks } = hit(gb, `${name}, all mines${turn ? `, turned ${turn}` : ''}`, 999, turn ? undefined : `all_mines_${fileOf(name)}`), after = read(gb);
    check(after.state === LOST && after.mine.every((m, i) => m === (after.mark[i] !== HOLE)), 'the first press did not hit a mine, or some cells had none');
    check(pictures.length === 5 && blinks.length === 5, `${pictures.length} pictures and ${blinks.length} blinks`);
    checkScreen(gb, 'after the burst');
    turnBy(gb, 'right');
    checkScreen(gb, 'after the burst and a turn');
    press(gb, 'start');
    check(gb.get('state') === READY && gb.get('mines') === cells - missing && !gb.get('menu'), 'the next game was not the same');
  }
  menuAgain(gb);
  press(gb, 'right');
  check(gb.get('mines') === 1, 'ONE is not one mine');
  checkScreen(gb, 'the menu with ONE');
  press(gb, 'start');
  press(gb, 'A');
  solve(gb);
  check(gb.get('state') === WON && read(gb).mine.filter(Boolean).length === 1, 'one mine did not end in a win');
  checkScreen(gb, 'solved');
  press(gb, 'start');
  check(gb.get('state') === READY && gb.get('shape') === shape, 'START did not deal the same shape again');
});

test('map: every level can be picked once the one before is solved, and START goes back to its page', async () => {
  const gb = await boot(0);
  for (const [i, level] of LEVELS.entries()) {
    const where = `${labelOf(level)} of world ${level.world + 1}`, now = read(gb), ids = idsOf(level.world);
    check(now.state === READY && now.level === i && now.shape === level.shape && now.theme === level.theme && now.back === level.back && now.seconds === level.time, `${where} is not ready to play`);
    checkScreen(gb, `${where} at the start`);
    gb.shot(`start_${String(i).padStart(2, '0')}_${fileOf(nameOf(level.shape))}`);
    if (level.number) setBest(gb, i, 40 + i); // a bonus level holds nothing up
    press(gb, 'start');
    checkMap(gb, `${where}, after START`, PAGE_ON);
    check(gb.get('level') === i, `${where}: the page is not at the level`);
    if (i === LEVELS.length - 1) break;
    if (LEVELS[i + 1].world !== level.world) { press(gb, 'B'); checkMap(gb, `${where}, after B`, MAP_ON); press(gb, 'down'); }
    else {
      // The quickest way there.
      const best = timesOf(gb), ways = [{ at: ids.indexOf(i), path: [] as Key[] }], been = new Set([ways[0].at]), to = ids.indexOf(i + 1);
      for (const way of ways) DIRS.forEach((dir, d) => { const at = nextPlace(level.world, way.at, d, best); if (!been.has(at)) { been.add(at); ways.push({ at, path: [...way.path, dir] }); } });
      const way = ways.find((w) => w.at === to);
      check(way, `${where}: there is no way to the next level`);
      for (const dir of way.path) press(gb, dir);
      check(gb.get('level') === i + 1, `${where}: the next level is not where it should be`);
    }
    if (LEVELS[i + 1].world !== level.world) { press(gb, 'A'); check(gb.get('level') === i + 1, `${where}: the next world does not start at its first level`); }
    playFromMap(gb, where, i % 2 ? 'start' : 'A');
  }
});

for (let world = 0; world < WORLDS; world++) test(`map: on the page of world ${world + 1}, the D-pad goes to the right place from everywhere, with every time and mark`, async () => {
  const gb = await boot(0), rnd = random(world + 5), ids = idsOf(world);
  let longest = 0;
  for (let round = 0; round < 4; round++) {
    LEVELS.forEach((l, i) => { const none = round === 1 || (round < 3 && rnd() < 0.4), t = none ? NOT_SOLVED : (rnd() * (l.time || 1000)) | 0; setBest(gb, i, t); });
    const best = timesOf(gb);
    press(gb, 'start'); press(gb, 'B'); // to the map
    for (const dir of ['down', 'down', 'up', 'down', 'down', 'down', 'up', 'up', 'up', 'up', 'up'] as const) { const from = gb.get('map_world'); press(gb, dir); check(gb.get('map_world') === Math.max(0, Math.min(WORLDS - 1, from + (dir === 'up' ? -1 : 1))), `${dir} from world ${from + 1} is wrong`); if (!world) checkMap(gb, `${dir} from world ${from + 1}`, MAP_ON); }
    if (!world && !round) gb.shot('map');
    while (gb.get('map_world') !== world) press(gb, 'down');
    const was = gb.get('level'); // it stays there if that is in this world
    press(gb, 'A');
    checkMap(gb, `round ${round}`, PAGE_ON);
    gb.shot(`page_${world + 1}_${round}`);
    check(gb.get('level') === (ids.includes(was) ? was : ids.slice(0, 6).find((id) => best[id] === null) ?? ids[0]), `round ${round}: it starts at level ${gb.get('level')}`);
    const isOpen = (k: number) => ids[k] >= 0 && model.isOpen(ids[k], best);
    ids.forEach((id, k) => DIRS.forEach((dir, d) => {
      if (!isOpen(k)) return;
      gb.set('level', id); gb.set('page_place', k); ['map_x', 'map_y', 'map_r'].forEach((name, i) => gb.set(name, PAGE_SPOTS[world][k][i]));
      gb.frame(2);
      gb.hold(dir);
      let frames = 0;
      for (; frames < 60 && (frames < 3 || gb.get('busy')); frames++) gb.frame();
      gb.hold();
      settle(gb);
      longest = Math.max(longest, frames);
      const to = nextPlace(world, k, d, best);
      check(gb.get('page_place') === to && gb.get('level') === ids[to], `round ${round}: ${dir} from place ${k} went to ${gb.get('page_place')}, not ${to}`);
      if (to !== k) checkMap(gb, `round ${round}, ${dir} from place ${k}`, PAGE_ON); // the text only changes with a real move
    }));
    gb.set('level', ids[0]); gb.set('page_place', 1); press(gb, 'left');
    if (gb.get('page_place')) { gb.set('page_place', 0); gb.set('level', ids[0]); settle(gb); }
    gb.set('map_x', PAGE_SPOTS[world][0][0]); gb.frame(40);
    press(gb, 'A');
    check(!gb.get('map_on') && gb.get('state') === READY && gb.get('level') === ids[0], `round ${round}: A did not start the level`);
    checkScreen(gb, `round ${round}, after the page`);
  }
  check(longest < 30, `the cursor took ${longest} frames`);
});

// Wins a level and presses START, and compares every frame of the page that comes up with the model. Gives back what it did, as it changed.
function watchPage(gb: GameBoy, where: string, act?: (frame: number) => void) {
  const steps: string[] = [];
  let before: PageNow | undefined, still = 0, frames = 0;
  gb.hold('start');
  for (let i = 0; i < 260 && gb.get('state') !== READY; i++) {
    gb.frame();
    if (i === 3) gb.hold();
    if (gb.get('map_on') !== PAGE_ON) { before = undefined; continue; }
    act?.(frames);
    frames++;
    const now = pageNow(gb), step = `${now.place}${now.closed === undefined ? '' : ' dark'}`;
    still = steps.at(-1) === step ? still + 1 : 0;
    if (!still) steps.push(step);
    // The cursor shows a frame after it moved. The text and the shapes that light up take a few.
    if (before && still > 6) comparePixels(gb, drawPage({ ...now, at: before.at, wide: before.wide }), gb.pixels(), `${where}, the page's frame ${frames}`);
    before = now;
  }
  return { steps, frames };
}
for (const world of [0, 1, 2, 3]) test(`between levels: the page of world ${world + 1} shows what opened, and goes on by itself, and every frame is right`, async () => {
  const gb = await boot(CUBE, 30, true), ids = idsOf(world), bonus = ids[6], path = [...ids].sort((a, b) => a - b); // the bonus level comes at another place in each
  menuTo(gb, ROW.MINES); press(gb, 'left'); press(gb, 'A');
  goToLevel(gb, ids[0]);
  for (const again of [false, true]) for (const [k, level] of path.slice(0, -1).entries()) {
    const where = `${labelOf(LEVELS[level])} of world ${world + 1}${again ? ', again' : ''}`, place = ids.indexOf(level), to = ids.indexOf(path[k + 1]);
    if (again) goToLevel(gb, level);
    win(gb, where, again ? (k % 2 ? 20 : 90) : 30 + k);
    const { steps, frames } = watchPage(gb, where);
    check(steps.join() === `${place}${again || level === bonus ? '' : ' dark'},${to}`, `${where}: the page went ${steps.join()}`);
    check(frames > 60 && frames < 130, `${where}: the page stayed for ${frames} frames`);
    settle(gb);
    check(gb.get('level') === path[k + 1] && gb.get('state') === READY, `${where}: then came level ${gb.get('level')}`);
    checkScreen(gb, `${where}, the next level`);
  }
});

test('between levels: A starts at once, the D-pad stops it, and B goes to the map', async () => {
  const gb = await boot(CUBE, 30, true), ids = idsOf(0);
  menuTo(gb, ROW.MINES); press(gb, 'left'); press(gb, 'A');
  const begin = () => { goToLevel(gb, ids[1]); goToLevel(gb, ids[0]); win(gb, 'the first level', 20); };
  for (const [key, at] of [['A', 5], ['start', 20], ['A', 45], ['A', 60]] as [Key, number][]) {
    begin();
    const { frames } = watchPage(gb, `${key} at ${at}`, (f) => { if (f === at) gb.hold(key); if (f === at + 4) gb.hold(); });
    gb.hold(); settle(gb);
    check(frames < at + 6, `${key} after ${at} frames: the page stayed for ${frames}`);
    check(gb.get('level') === ids[1] && gb.get('state') === READY, `${key} after ${at} frames: the next level did not start`);
    checkScreen(gb, `${key} after ${at} frames`);
  }
  for (const at of [10, 50]) {
    begin();
    watchPage(gb, `left at ${at}`, (f) => { if (f === at) gb.hold('left'); if (f === at + 4) gb.hold(); });
    settle(gb);
    checkMap(gb, `the D-pad after ${at} frames`, PAGE_ON);
    check(gb.get('state') === WON && gb.get('level') === ids[0], `the D-pad after ${at} frames did not stop it`);
    playFromMap(gb, `the D-pad after ${at} frames`);
  }
  begin();
  gb.hold('start'); gb.frame(4); gb.hold(); gb.frame(20); press(gb, 'B');
  checkMap(gb, 'B on the page', MAP_ON);
  playFromMap(gb, 'B on the page');
  // A bonus level that you lose goes on too.
  goToLevel(gb, ids[6]);
  nearlyWon(gb, 1); gb.frame(62); settle(gb);
  check(gb.get('state') === LOST, 'the time did not run out');
  const { steps } = watchPage(gb, 'a lost bonus level');
  check(steps.join() === `6,${ids.indexOf(ids[6] + 1)}`, `a lost bonus level: the page went ${steps.join()}`);
  settle(gb);
  check(gb.get('level') === ids[6] + 1 && gb.get('state') === READY, 'a lost bonus level does not go on');
});

test('map: SELECT goes there after a win or a loss, SELECT and START at any time, and B goes on to the title', async () => {
  const gb = await boot(CUBE);
  // Watches every frame on the way: it is the game's screen until it is the map.
  const open = (keys: Key[], where: string) => {
    const before = gb.pixels();
    gb.hold(...keys);
    for (let i = 0; !gb.get('map_on'); i++) { check(i < 30, `${where}: the map did not show`); if (i === 4) gb.hold(); gb.frame(); if (!gb.get('map_on') && gb.get('state') === READY) check(gb.pixels().equals(before), `${where}: the screen changed on the way`); }
    gb.hold();
    settle(gb);
    checkMap(gb, where);
    check(gb.get('level') === CUBE, `${where}: the map is not at the level`);
  };
  open(['start'], 'before the first press');
  playFromMap(gb, 'before the first press');
  win(gb, 'the cube', 77);
  open(['select'], 'after a win');
  gb.shot('map_after_win');
  playFromMap(gb, 'after a win');
  check(bestOf(gb, CUBE) === 77, 'the best time was lost');
  press(gb, 'A');
  const during = read(gb);
  check(during.state === PLAY, 'the first press won');
  for (const key of ['start', 'select', 'select'] as const) press(gb, key);
  check(!gb.get('map_on') && read(gb).mark.join() === during.mark.join() && gb.get('state') === PLAY, 'START spoiled a game');
  press(gb, 'select');
  gb.hold('select'); gb.frame(3); open(['select', 'start'], 'in the middle of a game');
  playFromMap(gb, 'in the middle of a game');
  check(!gb.get('near_only'), 'the numbers are still hidden');
  checkScreen(gb, 'the next game');
  putBoard(gb, { ...model.play(3, 8, LEVELS[CUBE].shape), state: PLAY, blown: 255, nearOnly: false });
  { const { view, mine, mark } = read(gb); gb.set('cursor', view.findIndex((c) => mine[c] && mark[c] === COVERED)); }
  hit(gb, 'a mine', 999);
  open(['select'], 'after a loss');
  playFromMap(gb, 'after a loss');
  checkScreen(gb, 'the game after a loss and the map');
  open(['start'], 'the last time');
  press(gb, 'B'); checkMap(gb, 'B on the page', MAP_ON);
  gb.hold('B'); gb.frame(4); gb.hold(); gb.frame(40);
  await checkTitle(gb, 'B on the map');
  press(gb, 'start');
  check(bestOf(gb, CUBE) === 77 && gb.get('level') === CUBE, 'the title made it forget');
  playFromMap(gb, 'after the title');
  checkScreen(gb, 'after the title and the map');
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

for (const { shape, level, name, mines, holes, missing } of FORMS) test(`${name}: the first cell is always safe, with ${mines} mines, ${missing} holes and the right numbers`, async () => {
  const layouts = new Set(), gaps = new Set(), { near } = shapeOf(shape);
  for (let i = 0; i < 6; i++) {
    const gb = await boot(level, 30 + i * 7);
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
  check(layouts.size >= (mines < 4 ? 5 : 6), 'some games had the same mines'); // the smallest cube has 560 ways, so two of six match by chance once in a while
  check(!holes || gaps.size === 6, 'some games had the same holes');
});

test('walking 16 cells in any direction goes round the cube and back', async () => {
  const gb = await boot(), { near, poses: [pose] } = shapeOf(gb.get('shape'));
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

for (const { shape, level, name } of DIFFERENT) test(`${name}: walking anywhere is right`, async () => {
  const gb = await boot(level), rnd = random(shape + 70);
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

for (const { level, name } of DIFFERENT) test(`${name}: turning four times gets back, opposite turns cancel, and the cursor stays on its cell`, async () => {
  const gb = await boot(level);
  press(gb, 'A');
  while (gb.get('state') === WON) { goToLevel(gb, (level + 1) % LEVELS.length); goToLevel(gb, level); press(gb, 'A'); } // a small shape can open up all at once, and a win puts up flags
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
  // A win never turns into a loss, or the other way round: there is always a new game between them, which puts the tiles back.
  if (gb.get('state') >= WON && state >= WON && gb.get('state') !== state) { gb.set('state', PLAY); press(gb, 'select'); press(gb, 'select'); }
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
  if (gb.get('limit')) gb.set('seconds', 100); // so it does not run out
}

for (const form of [...FORMS, ...COLOURFUL.slice(DIFFERENT.length)]) for (let part = 0, { shape, level, name } = form; part < (DIFFERENT.includes(form) ? 2 : 1); part++) test(`${name}: any board is drawn right (${part + 1})`, async () => {
  const gb = await boot(level), rnd = random(part + shape * 2 + 1), pick = (n: number) => (rnd() * n) | 0, seen = new Set();
  let most = 0, slowest = 0, last = 0;
  for (let i = 0; i < 60 || (seen.size < shapeOf(shape).poses.length && i < 200); i++) {
    setBoard(gb, shape * 10000 + part * 1000 + i, i, pick);
    turnBy(gb, DIRS[pick(4)]);
    // Games that are over have other tiles. Going there and back takes longer, and nothing is moving then, so those are not timed.
    const now = gb.get('state') <= PLAY ? 0 : gb.get('state');
    if (now === last) slowest = Math.max(slowest, gb.get('frames_to_draw'));
    if (i % 2) turnBy(gb, DIRS[pick(4)]);
    if (i % 2) slowest = Math.max(slowest, gb.get('frames_to_draw'));
    last = now;
    press(gb, DIRS[pick(4)]);
    slowest = Math.max(slowest, gb.get('frames_to_draw'));
    const board = read(gb);
    seen.add(board.pose);
    most = Math.max(most, model.draw(board).sprites.length);
    checkScreen(gb, `board ${i}, pose ${board.pose}`);
  }
  check(level !== CUBE || most === 40, 'never ran out of sprites, so that was not tested');
  check(seen.size === shapeOf(shape).poses.length, `only saw poses ${[...seen]}`);
  check(slowest <= 2, `drawing took ${slowest} frames`);
  return `up to ${most} sprites, ${slowest} frames to draw`;
});

for (const { shape, level, name, missing } of DIFFERENT) test(`${name}: after a win there are rays round every pose, and the next game has its own tiles back`, async () => {
  const gb = await boot(level), { poses } = shapeOf(shape), seen = new Set<number>(), ways: [Key, number][] = [['left', 0], ['right', 1], ['up', 2], ['down', 3]];
  const board = model.play(shape + 77, 0, shape);
  putBoard(gb, { ...board, mark: board.mark.map((m, c) => (m === HOLE ? m : board.mine[c] ? FLAGGED : OPENED)), state: WON, blown: 255, nearOnly: false });
  for (;;) {
    press(gb, 'left'); press(gb, 'right'); // to draw it
    for (const way of ['left', 'right', 'up', 'down'] as const) { press(gb, way); checkScreen(gb, `pose ${gb.get('pose_number')}`); seen.add(gb.get('pose_number')); }
    const paths: { p: number; path: Key[] }[] = [{ p: gb.get('pose_number'), path: [] }], been = new Set([paths[0].p]);
    for (const q of paths) for (const [dir, t] of ways) { const n = poses[q.p].next[t]; if (!been.has(n)) { been.add(n); paths.push({ p: n, path: [...q.path, dir] }); } }
    const next = paths.find((q) => !seen.has(q.p));
    if (!next) break;
    for (const dir of next.path) { press(gb, dir); seen.add(gb.get('pose_number')); checkScreen(gb, `pose ${gb.get('pose_number')}`); }
  }
  check(seen.size === poses.length, `only saw poses ${[...seen]}`);
  // Every digit in the next game, since some of their tiles were replaced.
  goToLevel(gb, level); press(gb, 'A');
  for (let i = 0; i < 3; i++) { putBoard(gb, { ...board, mine: board.mine.map(() => false), mark: board.mark.map((m) => (m === HOLE ? m : OPENED)), count: board.count.map((_, c) => 1 + ((c + i * 3) % 9)), state: PLAY, blown: 255, nearOnly: i === 2 }); turnBy(gb, DIRS[i]); checkScreen(gb, `digits ${i}`); }
  return `${poses.length} poses, ${missing} holes`;
});

// Every turn from every pose, frame by frame. Holding B gives the first four. Rolls only come from walking off an edge.
for (const { shape, level, name } of COLOURFUL) for (const axis of [0, 1, 2]) test(`${name}: every frame of a turn is right (${['spin', 'tip', 'roll'][axis]})`, async () => {
  const gb = await boot(level), rnd = random(shape * 3 + axis + 50), pick = (n: number) => (rnd() * n) | 0, { poses } = shapeOf(shape), ways: [Key, number][] = [['left', 0], ['right', 1], ['up', 2], ['down', 3]];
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
    if (!byB && gb.get('state') >= WON) { // once a game is over there is no cursor to walk off an edge
      gb.set('state', READY);
      gb.set('blown', 255);
      read(gb).mine.forEach((m, c) => { if (m && gb.get('mark', c) === OPENED) gb.set('mark', COVERED, c); });
    }
    for (const key of gb.get('state') >= WON ? ['left', 'right'] as const : ['select', 'select'] as const) press(gb, key); // to draw it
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
  const gb = await boot(), { mines } = SHAPES[gb.get('shape')];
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
  const gb = await boot(FORMS[HOLES].level);
  goTo(gb, read(gb).mark.indexOf(HOLE));
  checkScreen(gb, 'on a hole');
  for (const key of ['A', 'B'] as const) press(gb, key);
  check(gb.get('state') === READY && gb.get('flags') === 0 && read(gb).mark.filter((m) => m === HOLE).length === FORMS[HOLES].missing, 'the hole changed');
  goTo(gb, read(gb).mark.indexOf(COVERED));
  press(gb, 'A');
  goTo(gb, read(gb).mark.indexOf(HOLE));
  press(gb, 'A');
  check(gb.get('state') === PLAY, 'the hole ended the game');
});

for (const form of FORMS) for (let part = 0, { level, name } = form; part < (DIFFERENT.includes(form) ? 2 : 1); part++) test(`${name}: a bot wins with only the buttons (${part + 1})`, async () => {
  const gb = await boot(level, 40 + part * 13), start = gb.frames;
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
    if (moves === 12) gb.shot(`playing_${fileOf(name)}${part + 1}`);
  }
  check(gb.get('state') === WON, 'the bot lost');
  const { mark, mine } = read(gb);
  check(mark.every((m, i) => m === HOLE || m === (mine[i] ? FLAGGED : OPENED)), 'the solved board is wrong');
  checkScreen(gb, 'solved');
  gb.shot(`solved_${fileOf(name)}${part + 1}`);
  const seconds = gb.get16('seconds'), real = (gb.frames - start) / 60;
  check(Math.abs(seconds - real) < 3, `the clock says ${seconds} after ${real.toFixed(0)} seconds`);
  gb.frame(130);
  check(gb.get16('seconds') === seconds, 'the clock kept going');
  check(bestOf(gb, level) === seconds && gb.get('new_best') === 1, 'the time was not kept');
  if (LEVELS[level + 1]?.world !== LEVELS[level].world) { startNow(gb); watchSlide(gb, level, 'after the last level of a world'); } else press(gb, 'start');
  check(gb.get('state') === READY && gb.get('level') === (level + 1) % LEVELS.length, 'START did not go to the next level');
  checkScreen(gb, 'the next level');
  return `${moves} moves, ${chords} on numbers, ${guesses} guesses`;
});

for (const { level, name } of FORMS) test(`${name}: opening a mine loses and shows the rest`, async () => {
  const gb = await boot(level);
  press(gb, 'A');
  while (gb.get('state') === WON) { goToLevel(gb, (level + 1) % LEVELS.length); goToLevel(gb, level); press(gb, 'A'); } // a small shape can open up all at once
  const { mine, mark } = read(gb), wrong = mark.findIndex((m, i) => m === COVERED && !mine[i]);
  if (wrong >= 0) { goTo(gb, wrong); press(gb, 'B'); }
  goTo(gb, mine.indexOf(true));
  press(gb, 'A');
  check(gb.get('state') === LOST, 'still playing');
  check(gb.get('blown') === mine.indexOf(true), 'the wrong mine blew up');
  checkScreen(gb, 'lost');
  gb.shot(`lost_${fileOf(name)}`);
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
  check(gb.get('state') === READY && gb.get('level') === level, 'START did not deal the same level again');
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
for (const { shape, level, name } of COLOURFUL) for (const part of [1, 2]) test(`${name}: it bursts from the mine you hit, and any button skips the rest (${part})`, async () => {
  const gb = await boot(level), rnd = random(shape * 2 + part + 70), pick = (n: number) => (rnd() * n) | 0, { near, poses } = shapeOf(shape), seen = new Set<number>();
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
    const { pictures, blinks, sprites, frames } = hit(gb, where, skip, i === 1 ? `burst_${fileOf(name)}${part}` : undefined);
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
    goToLevel(gb, level); // a bonus level goes on to the next world
  }
  check(lit === (1 << model.GLOWS) - 1, 'the embers did not glow');
  check(behind > 0, 'never hit a mine that was out of view');
  check(seen.size === poses.length, `only saw poses ${[...seen]}`);
  check(longest <= 100, `it took ${longest} frames`);
  return `${seen.size} poses, up to ${most} sprites, ${behind} out of view, over in ${longest} frames`;
});

/* ---- Worlds ---- */
// Solves the level on show, by going straight to the last cell and that many seconds.
function nearlyWon(gb: GameBoy, seconds: number) {
  const { mark, view, cursor, pose } = read(gb), last = view[cursor], cells = mark.flatMap((m, i) => (m === HOLE || i === last ? [] : [i])), mines = new Set(cells.filter((_, i) => i % 3 === pose % 3).slice(0, gb.get('mines')));
  putBoard(gb, { mark: mark.map((m, i) => (m === HOLE ? HOLE : mines.has(i) || i === last ? COVERED : OPENED)), mine: mark.map((_, i) => mines.has(i)), count: mark.map(() => 1), state: PLAY, blown: 255, nearOnly: false });
  gb.set('safe_left', 1);
  gb.set('seconds', seconds); gb.set('seconds', seconds >> 8, 1);
  gb.set('second_started', gb.get('sys_time')); gb.set('second_started', gb.get('sys_time', 1), 1);
}
function win(gb: GameBoy, where: string, seconds: number) {
  nearlyWon(gb, seconds);
  press(gb, 'A');
  check(gb.get('state') === WON && gb.get16('seconds') === seconds, `${where} was not solved in ${seconds} seconds`);
  checkScreen(gb, `${where}, solved`);
}
// Compares the screen after a world for as long as the fireworks take to go round, and goes on.
function watchCheer(gb: GameBoy, n: number, shot: string) {
  for (let i = 0; gb.get('cheer') !== n + 1; i++) { check(i < 60, `the screen after world ${n + 1} did not show`); gb.frame(); }
  const seen = new Set<number>(), times = timesOf(gb);
  gb.frame(2);
  for (let i = 0; i < cheer.FIRE_STEPS * cheer.FIRE_FRAMES + 6; i++) {
    const step = gb.get('cheer_step');
    if (!seen.has(step)) { gb.frame(); if (gb.get('cheer_step') === step) { seen.add(step); comparePixels(gb, cheer.drawCheer(n, step, times), gb.pixels(), `after world ${n + 1}, step ${step}`); } }
    if (step === 20 && seen.size > 15) gb.shot(shot);
    gb.frame();
  }
  check(seen.size === cheer.FIRE_STEPS, `only ${seen.size} steps of the fireworks`);
  for (const key of ['A', 'B', 'select', 'left'] as const) { gb.hold(key); gb.frame(4); gb.hold(); gb.frame(2); }
  check(gb.get('cheer') === n + 1, 'something other than START went on');
}
// On the way to another world, the map shows with the cursor on the last one, and then it goes to the next one.
function watchSlide(gb: GameBoy, from: number, where: string) {
  const at = new Set<string>(), { world } = LEVELS[from];
  for (let i = 0; !gb.get('map_on'); i++) { check(i < 60, `${where}: the map did not show`); gb.frame(); }
  for (let i = 0; gb.get('busy') || i < 3; i++) { check(i < 140, `${where}: the cursor did not get there`); at.add(`${gb.get('map_x')},${gb.get('map_y')}`); if (i === 6 && gb.get('map_world') === world) checkMap(gb, `${where}, on the way`, MAP_ON); gb.frame(); }
  check(at.has(WORLD_SPOTS[world].join()) && at.size > 4, `${where}: the cursor did not slide from the last world`);
  playFromMap(gb, `${where}, then the map`);
}
const startNow = (gb: GameBoy) => { gb.hold('start'); gb.frame(4); gb.hold(); };

for (let world = 0; world < WORLDS; world++) test(`world ${world + 1}: solving it all, the screen after it, and what comes next`, async () => {
  const gb = await boot(CUBE, 30, true), mine = LEVELS.flatMap((l, i) => (l.world === world ? [i] : []));
  menuTo(gb, ROW.MINES); press(gb, 'left'); menuTo(gb, ROW.LEVEL);
  while (gb.get('level') !== mine[0]) press(gb, world > 2 ? 'left' : 'right');
  press(gb, 'A');
  for (const [i, level] of mine.entries()) {
    const { number, time } = LEVELS[level], where = `level ${labelOf(LEVELS[level])}`, isLast = level === mine.at(-1);
    check(gb.get('level') === level && gb.get('state') === READY, `${where} is not ready`);
    win(gb, where, 41 + i * 13);
    check(bestOf(gb, level) === (gb.get16('seconds')) && gb.get('new_best') === 1, `${where}: the time was not kept`);
    gb.shot(`won_${world + 1}_${number || 'bonus'}`);
    for (const dir of ['left', 'up'] as const) { press(gb, dir); checkScreen(gb, `${where}, solved and turned ${dir}`); }
    check(!!time === !number, 'the clock goes the wrong way');
    if (!isLast) { press(gb, 'start'); continue; }
    startNow(gb);
    watchCheer(gb, world, `after_world_${world + 1}`);
    startNow(gb);
    if (world === WORLDS - 1) break;
    watchSlide(gb, level, where);
  }
  if (world < WORLDS - 1) { check(gb.get('level') === mine.at(-1)! + 1 && gb.get('state') === READY, 'the next world did not start'); checkScreen(gb, 'the next world'); return; }
  watchCheer(gb, cheer.END, 'the_end');
  startNow(gb);
  gb.frame(40);
  await checkTitle(gb, 'after the end');
  press(gb, 'start');
  check(gb.get('level') === 0 && timesOf(gb).every((t) => t === null), 'the times from the debug menu were kept');
  playFromMap(gb, 'after the end');
  checkScreen(gb, 'the first level again');
});

test('a world is done once every level is solved, in any order, and doing the last one again shows it again', async () => {
  const gb = await boot(CUBE, 30, true), first = LEVELS.findIndex((l) => l.world === 1);
  menuTo(gb, ROW.MINES); press(gb, 'left'); press(gb, 'A');
  const bonus = LEVELS.findIndex((l) => l.world === 1 && !l.number), last = LEVELS.findLastIndex((l) => l.world === 1), middle = idsOf(1)[3];
  const next = (level: number, where: string, isClear: boolean) => {
    goToLevel(gb, level); win(gb, where, 50); startNow(gb);
    for (let k = 0; k < 40 && !gb.get('cheer'); k++) gb.frame();
    check(!!gb.get('cheer') === isClear, `${where}: the screen after a world ${isClear ? 'did not show' : 'showed'}`);
    if (isClear) { gb.frame(10); startNow(gb); }
    const from = isClear ? last : level;
    if (from === last) { for (let k = 0; !gb.get('map_on'); k++) { check(k < 60, `${where}: the map did not show`); gb.frame(); } playFromMap(gb, where); }
    settle(gb);
    check(gb.get('level') === from + 1 && gb.get('state') === READY, `${where}: then came level ${gb.get('level')}`);
    checkScreen(gb, `after ${where}`);
  };
  next(last, 'the last level first', false);
  for (let level = first; level < last; level++) if (level !== middle && level !== bonus) next(level, `level ${level}`, false);
  next(middle, 'one in the middle, which is all but the bonus level', true);
  next(first, 'the first level again', false);
  next(last, 'the last level again', true);
});

// Opens the last cell and compares every frame with the banner on it. Presses key once the banner has been there for skip frames.
function watchBanner(gb: GameBoy, where: string, skip = 999, key: Key = 'B'): string[] {
  const at: string[] = [];
  let held = 0;
  gb.hold('A');
  for (let i = 0; gb.get('state') !== WON || gb.get('banner') || i < 8; i++) {
    check(i < 180, `${where}: the banner did not go`);
    gb.frame();
    if (i === 4) gb.hold();
    const { banner } = read(gb);
    if (!banner || (banner.x === 160 && !banner.landed)) continue; // the shape is still being drawn
    at.push(banner.landed ? 'title' : `${banner.x},${banner.y}`);
    if (skip === 999 || at.length > skip) comparePixels(gb, model.flatten(model.draw(read(gb))), gb.pixels(), `${where}, the banner's frame ${at.length} at ${at.at(-1)}`);
    if (at.length === skip) { gb.hold(key); held = 1; }
  }
  if (held) { gb.frame(2); gb.hold(); }
  return at;
}
for (const part of [0, 1]) test(`a win: the banner comes in, goes up and turns into SOLVED!, and every frame is right (${part + 1})`, async () => {
  const gb = await boot(CUBE, 30, true), bonus = LEVELS.findIndex((l) => l.world === 1 && !l.number), steps = [...model.BANNER_IN.map((x) => `${x},${model.BANNER_Y}`), ...Array(model.BANNER_FRAMES).fill(`0,${model.BANNER_Y}`), ...model.BANNER_UP.map((y) => `0,${y}`)].slice(0, -1); // the title is already there under the last one
  menuTo(gb, ROW.MINES); press(gb, 'left'); press(gb, 'A');
  const runs: [level: number, seconds: number][] = part ? [[bonus, 41], [bonus, 7], [LEVELS.findIndex((l) => l.world === 3), 123]] : [[CUBE, 61], [CUBE, 75], [LEVELS.length - 1, 999], [0, 8]];
  for (const [level, seconds] of runs) {
    const where = `${labelOf(LEVELS[level])} in ${seconds} seconds`;
    goToLevel(gb, level ? 0 : 1); goToLevel(gb, level);
    nearlyWon(gb, seconds);
    const at = watchBanner(gb, where);
    check(at.filter((a) => a !== 'title').join(' ').startsWith(steps.join(' ')) && at.includes('title'), `${where}: the banner went ${at.join(' ')}`);
    settle(gb);
    checkScreen(gb, `${where}, after the banner`);
    gb.shot(`solved_${level}_${seconds}`);
    for (const dir of ['right', 'down'] as const) { press(gb, dir); checkScreen(gb, `${where}, turned ${dir}`); }
  }
});

for (const [name, seconds] of [['THREE', 61], ['CROSS', 41], ['WEB', 123]] as [string, number][]) // CROSS is a bonus level here, which has other text
  test(`a win: ${name} turns by itself when nothing is pressed, every frame is right, and the text stays`, async () => {
  const gb = await boot(CUBE, 30, true), level = LEVELS.findIndex((l) => SHAPES[l.shape].name === name && !l.number === (name === 'CROSS')), { poses } = shapeOf(LEVELS[level].shape);
  menuTo(gb, ROW.MINES); press(gb, 'left'); press(gb, 'A');
  goToLevel(gb, level);
  // For as long as nothing happens, and then until the shape has turned. Gives back how long it took to start.
  const watch = (where: string) => {
    const before = read(gb), after = turned(before, 0), frames: Buffer[] = [], start = gb.pixels();
    let at = 0, now = start;
    for (let f = 1; frames.length < 4; f++) { check(f < 400, `${where}: it did not turn`); gb.frame(); const next = gb.pixels(); if (!next.equals(now)) { if (!at) at = f; frames.push(next); now = next; check(f - at <= 15, `${where}: the turn took ${f - at} frames`); } }
    [0, 1, 2].forEach((step) => comparePixels(gb, model.flatten(model.drawTurn(before, 0, step)), frames[step], `${where}, picture ${step + 1}`));
    settle(gb);
    check(read(gb).view.join() === after.view.join() && gb.get('pose_number') === poses[before.pose].next[0], `${where}: it turned the wrong way`);
    checkScreen(gb, `${where}, after the turn`);
    return at;
  };
  for (const isBest of [true, false]) {
    win(gb, name, seconds + (isBest ? 0 : LEVELS[level].time ? -1 : 1));
    check(!!gb.get('new_best') === isBest, 'that is not what the time should be');
    const first = watch(`${name}, the first turn`);
    check(first > 200 && first < 250, `it started after ${first} frames`);
    for (let i = 2; i < 6; i++) { const wait = watch(`${name}, turn ${i}`); check(wait > 90 && wait < 125, `turn ${i} came after ${wait} frames`); }
    for (const key of ['A', 'B', 'left', 'up'] as const) {
      gb.frame(60); press(gb, key);
      checkScreen(gb, `${name}, after ${key}`);
      const wait = watch(`${name}, after ${key}`);
      check(wait > 200 && wait < 250, `${key} only held it up for ${wait} frames`);
    }
    gb.frame(60); press(gb, 'start'); settle(gb);
    check(gb.get('state') === READY, 'START did not go on');
    goToLevel(gb, level);
  }
  // Only a solved one does.
  const still = (where: string) => { const { view } = read(gb); gb.frame(400); check(read(gb).view.join() === view.join(), `${where}: it turned by itself`); };
  still('before a game');
  press(gb, 'A');
  if (gb.get('state') === PLAY) still('during a game');
  nearlyWon(gb, 9);
  goTo(gb, read(gb).mine.indexOf(true)); press(gb, 'A');
  check(gb.get('state') === LOST, 'that was not a mine');
  still('after a loss');
});

test('a win: any button takes the banner away, and START goes straight on', async () => {
  const gb = await boot(CUBE, 30, true);
  menuTo(gb, ROW.MINES); press(gb, 'left'); press(gb, 'A');
  for (const [skip, key] of [[1, 'B'], [9, 'A'], [14, 'left'], [50, 'select'], [92, 'A'], [101, 'up'], [3, 'start'], [60, 'start'], [96, 'start']] as [number, Key][]) {
    goToLevel(gb, 1); goToLevel(gb, 0);
    nearlyWon(gb, 30);
    const where = `${key} after ${skip} frames`, at = watchBanner(gb, where, skip, key);
    check(at.length < skip + 8, `${where}: the banner stayed for ${at.length - skip} frames more`);
    settle(gb);
    if (key === 'select') { checkMap(gb, where); playFromMap(gb, where); goToLevel(gb, 1); continue; }
    check(gb.get('state') === (key === 'start' ? READY : WON) && gb.get('level') === +(key === 'start'), `${where} did not do what it should`);
    checkScreen(gb, where);
  }
});

test('best times: only a better one replaces it, and only that is gold', async () => {
  const gb = await boot(CUBE, 30, true), bonus = LEVELS.findIndex((l) => !l.number);
  menuTo(gb, ROW.MINES); press(gb, 'left'); press(gb, 'A');
  for (const [level, times] of [[1, [[80, 80], [95, 80], [80, 80], [61, 61], [62, 61]]], [bonus, [[20, 20], [12, 20], [20, 20], [33, 33], [9, 33]]]] as [number, number[][]][]) {
    let had = -1;
    for (const [seconds, best] of times) {
      goToLevel(gb, level === 1 ? 2 : 1); goToLevel(gb, level);
      win(gb, `${seconds} seconds`, seconds);
      check(gb.get16('seconds') === seconds && bestOf(gb, level) === best && !!gb.get('new_best') === (best !== had), `${seconds} seconds left the best at ${bestOf(gb, level)}`);
      gb.shot(`best_${level}_${seconds}`);
      had = best;
    }
  }
});

for (const { level, name } of COLOURFUL.filter(({ level }) => !LEVELS[level].number)) test(`${name}: the clock counts down, and when it runs out a mine goes off`, async () => {
  const gb = await boot(level), { time, world } = LEVELS[level];
  gb.frame(100);
  check(gb.get16('seconds') === time, 'the clock started too soon');
  press(gb, 'A');
  const start = gb.frames, from = gb.get16('seconds');
  gb.frame(300);
  check(Math.abs(from - gb.get16('seconds') - (gb.frames - start) / 60) <= 1, `the clock went from ${from} to ${gb.get16('seconds')} in 5 seconds`);
  checkScreen(gb, 'counting down');
  const hidden = read(gb).mine.map((m, i) => (m ? i : -1)).filter((i) => i >= 0);
  if (world % 2) { hidden.forEach((i) => gb.set('mark', FLAGGED, i)); gb.set('flags', hidden.length); } // with a flag on every mine, one still goes off
  gb.set('seconds', 2);
  const { view, mine, mark } = read(gb), inOrder = view.filter((c) => mine[c]), unlucky = inOrder.find((c) => mark[c] === COVERED) ?? inOrder[0];
  let burst = 0;
  for (let i = 0; gb.get('state') === PLAY; i++) { check(i < 140, 'the time did not run out'); gb.frame(); }
  for (let i = 0; !burst || gb.get('busy'); i++) { check(i < 200, 'nothing went off'); gb.frame(); burst ||= gb.get('burst'); }
  settle(gb);
  const after = read(gb);
  check(after.state === LOST && after.blown === unlucky && after.seconds === 0 && gb.get('flags') === (world % 2 ? hidden.length - 1 : 0), 'it ended in the wrong way');
  checkScreen(gb, 'time up');
  gb.shot(`time_up_${world + 1}`);
  press(gb, 'left');
  checkScreen(gb, 'time up, turned');
  press(gb, 'start');
  check(gb.get('level') === level + 1 && gb.get('state') === READY, 'START did not go on to the next level');
  checkScreen(gb, 'the next level');
});

test('whatever is in memory at the start, the title shows and then the first level is ready, with its numbers shown', async () => {
  for (const junk of [0, 0xff, 0x5a]) {
    const gb = await bootRom(game);
    for (let at = 0xc000; at < 0xe000; at++) gb.poke(at, junk);
    gb.frame(40);
    await checkTitle(gb, `memory full of ${junk}`);
    press(gb, 'start');
    playFromMap(gb, `memory full of ${junk}`);
    check(gb.get('state') === READY && gb.get('level') === 0 && !gb.get('near_only') && timesOf(gb).every((t) => t === null), `memory full of ${junk} spoiled the start`);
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

/* ---- Music ---- */
const tuneNow = (gb: GameBoy) => gb.get('music_now') - TITLE_TUNE, word = (gb: GameBoy, name: string) => gb.get(name) | (gb.get(name, 1) << 8);
// Which frame of a tune the game is at.
function tuneFrame(gb: GameBoy): number {
  const bytes = tuneBytes(TUNES[tuneNow(gb)]), to = word(gb, 'music_at') - word(gb, 'music_loop') + TUNE_START;
  let frame = 0;
  for (let i = TUNE_START; i < to; i++) if (bytes[i] & 128) frame += bytes[i] & 127; else i++;
  return frame - gb.get('music_wait');
}
// Does something, and checks that the music went on by a frame for each one that passed.
function keepsTime(gb: GameBoy, where: string, act: () => void) {
  const tune = tuneNow(gb), from = tuneFrame(gb), start = gb.frames;
  act();
  check(tuneNow(gb) === tune, `${where}: the tune changed`);
  const round = framesOf(TUNES[tune]), late = ((gb.frames - start - (tuneFrame(gb) - from)) % round + round) % round;
  check(late < 2 || late === round - 1, `${where}: the music is ${late} frames late after ${gb.frames - start}`);
}

test('music: the title and every world have their own, it is all there, and it goes round', async () => {
  const gb = await bootRom(game);
  gb.frame(60);
  for (const [n, tune] of TUNES.entries()) {
    if (n === 1) press(gb, 'start'); else if (n) press(gb, 'down');
    check(tuneNow(gb) === n, `${tune.name} is not playing on ${n ? `world ${n}` : 'the title'}`);
    const bytes = tuneBytes(tune), at = gb.get('music_bank') * 0x4000 + word(gb, 'music_loop') - 0x4000 - TUNE_START;
    check(game.rom.subarray(at, at + bytes.length).equals(Buffer.from(bytes)), `${tune.name} is not what it should be`);
    check(!n || writesOf(tune).flat().every(([register]) => register > 0x14 && register < 0x1f), `${tune.name} uses a channel that the sounds need`);
    gb.frame(40);
    gb.loudest = 0;
    keepsTime(gb, tune.name, () => gb.frame(framesOf(tune) + 100));
    check(gb.loudest > 20, `${tune.name} is silent`);
  }
});

for (const world of [0, 2, 3]) test(`music: in world ${world + 1} it keeps time whatever you do, and stops when a game is over`, async () => {
  const gb = await boot(CUBE, 30, true), ids = idsOf(world), goesOn = (where: string) => { check(tuneNow(gb) === world + 1, `${where}: the wrong tune`); keepsTime(gb, where, () => gb.frame(50)); };
  const isOver = (where: string) => {
    check(!gb.get('music_now'), `${where}: the music goes on`);
    while (gb.get('sound_now')) gb.frame();
    gb.frame(120); gb.loudest = 0; gb.frame(20);
    check(!gb.loudest, `${where}: something is still on`);
  };
  menuTo(gb, ROW.MINES); press(gb, 'left'); press(gb, 'A');
  goToLevel(gb, ids[0]);
  check(tuneNow(gb) === world + 1, 'the tune of the world is not playing');
  gb.frame(40);
  keepsTime(gb, 'playing', () => {
    for (const key of ['left', 'up', 'select', 'select', 'B', 'B'] as const) { press(gb, key); checkScreen(gb, key); }
    for (const way of ['left', 'up', 'right', 'down', 'left', 'left'] as const) { turnBy(gb, way); checkScreen(gb, `a turn ${way}`); }
  });
  keepsTime(gb, 'to the page and back', () => { gb.hold('select', 'start'); gb.frame(4); gb.hold(); gb.frame(60); settle(gb); press(gb, 'A'); });
  win(gb, 'the first level', 30);
  isOver('after a win');
  gb.frame(300);
  isOver('while the shape turns by itself');
  press(gb, 'start'); settle(gb); gb.frame(40);
  goesOn('the next level');
  nearlyWon(gb, 9); goTo(gb, read(gb).mine.indexOf(true)); press(gb, 'A');
  check(gb.get('state') === LOST, 'that was not a mine');
  isOver('after a loss');
  press(gb, 'start'); gb.frame(40);
  goesOn('trying again');
});

for (const part of [0, 1]) test(`sounds: each one can be heard, and then it stops (${part + 1})`, async () => {
  const gb = await bootRom(game);
  withoutMusic(gb);
  gb.frame(40);
  for (const [n, name] of SOUND_NAMES.entries()) if (n && n % 2 === part) {
    gb.loudest = 0;
    gb.set('sound_next', n);
    gb.frame(2);
    check(gb.get('sound_now') === n, `${name} did not start`);
    let frames = 0;
    for (; gb.get('sound_now'); frames++) { check(frames < 400, `${name} does not end`); gb.frame(); }
    gb.frame(120); // the last note fades, and what was recorded before is out of the way
    check(gb.loudest > 5, `${name} is silent`);
    gb.loudest = 0;
    gb.frame(20);
    check(!gb.loudest, `${name} left something on`);
  }
});

test('sounds: everything you do makes the right one', async () => {
  const gb = await bootRom(game), { frame } = gb, all = new Set<string>();
  let heard: string[] = [], was = 0;
  gb.frame = (n = 1) => { while (n-- > 0) { frame(1); const now = gb.get('sound_now'); if (now && now !== was) { heard.push(SOUND_NAMES[now]); all.add(SOUND_NAMES[now]); } was = now; } };
  const hears = (what: string, want: string, act: () => void) => {
    while (gb.get('sound_now')) gb.frame();
    heard = [];
    act();
    gb.frame(3);
    check([...new Set(heard)].join(' ') === want, `${what}: heard ${heard.join(' ') || 'nothing'}, not ${want || 'nothing'}`);
  };
  const tap = (what: string, key: Key, want: string) => hears(what, want, () => press(gb, key));
  gb.frame(40);
  tap('START on the title', 'start', 'START');
  tap('the next world', 'down', 'MOVE');
  tap('back to the title', 'B', 'BACK');
  press(gb, 'start');
  tap('picking a world', 'A', 'START');
  tap('a level that is not open', 'right', 'NO');
  tap('back to the map', 'B', 'BACK');
  press(gb, 'A');
  tap('picking a level', 'A', 'START');
  tap('back to the page', 'start', 'BACK');
  press(gb, 'A');
  goToLevel(gb, CUBE);
  const { cursor, view } = read(gb), here = view[cursor], covered = gb.get('mines'), cells = list(gb, 'mark');
  const board = (own: Partial<Record<'mark' | 'count', number>>, mineHere = false) => putBoard(gb, {
    mark: cells.map((m, i) => (i === here ? own.mark ?? m : m)), mine: cells.map((_, i) => (mineHere ? i === here || i > cells.length - covered : i >= cells.length - covered)), count: cells.map((_, i) => (i === here ? own.count ?? 1 : 1)), state: PLAY, blown: 255, nearOnly: false });
  board({});
  tap('moving', 'left', 'MOVE'); press(gb, 'right');
  hears('turning', 'TURN', () => turnBy(gb, 'right')); turnBy(gb, 'left');
  tap('hiding numbers', 'select', 'HIDE'); tap('showing them', 'select', 'SHOW');
  gb.set('cursor', cursor);
  tap('a flag', 'B', 'FLAG'); tap('opening a flag', 'A', 'NO'); tap('taking it out', 'B', 'UNFLAG');
  gb.set('flags', covered); tap('no flags left', 'B', 'NO'); gb.set('flags', 0);
  tap('opening one', 'A', 'OPEN'); tap('a number without its flags', 'A', 'NO'); tap('a flag on a number', 'B', '');
  board({ count: 0 }); tap('opening many', 'A', 'OPEN_MANY'); tap('opening nothing', 'A', '');
  board({}, true); tap('a mine', 'A', 'HIT BLINK BOOM');
  tap('again', 'start', 'START');
  nearlyWon(gb, 50); tap('the best time', 'A', 'BEST');
  hears('a solved shape that turns by itself', '', () => gb.frame(400));
  hears('on to the next level', 'START NEXT', () => press(gb, 'start')); goToLevel(gb, CUBE);
  nearlyWon(gb, 60); hears('solving it, skipping the banner and turning at once', 'SOLVED', () => { gb.hold('A'); gb.frame(4); gb.hold(); gb.frame(12); press(gb, 'B'); const { pose } = read(gb); gb.hold('left'); gb.frame(4); gb.hold(); check(gb.get('sound_now'), 'the tune was over already'); settle(gb); check(read(gb).facing.join() !== '0,1,2,3,4,5' || read(gb).pose !== pose, 'it did not turn'); });

  const bonus = LEVELS.findIndex((l) => !l.number);
  goToLevel(gb, bonus);
  nearlyWon(gb, 11); hears('ten seconds left', 'TICK', () => gb.frame(62));
  nearlyWon(gb, 4); hears('three seconds left', 'HURRY', () => gb.frame(62));
  nearlyWon(gb, 1); hears('time up', 'HIT BLINK BOOM', () => { gb.frame(62); settle(gb); });

  const last = LEVELS.findLastIndex((l) => l.number), before = LEVELS.findLastIndex((l) => l.number && l.world < LEVELS[last].world);
  goToLevel(gb, before);
  nearlyWon(gb, 20); press(gb, 'A'); press(gb, 'left');
  hears('on to another world', 'START NEXT', () => { press(gb, 'start'); gb.frame(90); });
  press(gb, 'A'); press(gb, 'A');
  LEVELS.forEach((_, i) => { if (i !== last) setBest(gb, i, 30); });
  goToLevel(gb, last);
  nearlyWon(gb, 20); press(gb, 'A');
  hears('the end of a world', 'WORLD POP', () => { press(gb, 'start'); gb.frame(330); });
  hears('the end', 'END POP', () => { press(gb, 'start'); gb.frame(420); });
  const unused = SOUND_NAMES.filter((name, i) => i && !all.has(name));
  check(!unused.length, `nothing makes the sound ${unused.join(' ')}`);
});

await finish();
