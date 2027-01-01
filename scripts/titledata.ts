// Turns title.ts into data for the title screen. convert.ts calls it.
//
// The title has video memory to itself until the game starts. The rays and the floor move by changing what is on their tiles, so
// each step is just a lot of tiles to send. A scene of the film is the cube's squares, its tiles, its sprites and its colours.
import * as model from './model.ts';
import type { Colour, Sprite } from './model.ts';
import { D, SPRITE_PALETTES } from './model.ts';
import { FILM, FLOOR_STEPS, HORIZON, RAY_STEPS, TEXT_ROW, TONE_STEPS, VERSION, outlineAt, titleAt, tonesAt } from './title.ts';

export interface Room { number: number; bytes: number[]; put(data: number[], align?: number): number }
interface Place { bank: number; at: number }
interface Tools { newBank(): Room; size: number; bytes(rows: number[][]): number[]; rgb(c: Colour): number; sprites: number[][]; blastTiles: number[][]; blastFirst: number }

const CUBE_PALETTES = 5, LINE_PALETTE = 5, LETTER_PALETTE = 7; // 5 and 6 are for the line round the cube, and 7 for everything else behind it
const word = (n: number) => [n & 255, n >> 8];
const FLIPS: ((rows: number[][]) => number[][])[] = [(r) => r, (r) => r.map((v) => [...v].reverse()), (r) => [...r].reverse(), (r) => [...r].reverse().map((v) => [...v].reverse())];

export function titleData({ newBank, size, bytes, rgb, sprites, blastTiles, blastFirst }: Tools) {
  const rooms: Room[] = [];
  const store = (data: number[], align = 1): Place => {
    const room = rooms.find((r) => r.bytes.length + data.length + align <= size) || rooms[rooms.push(newBank()) - 1];
    return { bank: room.number, at: room.put(data, align) };
  };

  /* Behind the cube. Every step of a square that moves has the same place in video memory. */
  type Group = { steps: number; known: Map<string, number>; art: number[][][] };
  const rays: Group = { steps: RAY_STEPS, known: new Map(), art: [] }, floor: Group = { steps: FLOOR_STEPS, known: new Map(), art: [] }, fixed: Group = { steps: 1, known: new Map(), art: [] };
  if (HORIZON % 8) throw new Error('no tile can have both rays and floor');
  const squareAt = (tx: number, ty: number, whole: boolean) => {
    const line = new Set<string>(), group = ty * 8 < HORIZON ? rays : floor;
    const steps = Array.from({ length: group.steps }, (_, step) => Array.from({ length: 8 }, (_, v) => Array.from({ length: 8 }, (_, u) => {
      const x = tx * 8 + u, y = ty * 8 + v, side = whole && outlineAt(x, y);
      if (side) line.add(side);
      return side || titleAt(x, y, group === floor ? step : 0, group === rays ? step : 0);
    })));
    const palette = line.has('Cr') ? LINE_PALETTE + 1 : line.size ? LINE_PALETTE : LETTER_PALETTE, inks = line.size ? ['.', 'Ct', line.has('Cr') ? 'Cr' : 'Cl', '+'] : ['.', '+', '#', 'o'];
    const numbers = steps.map((rows) => rows.map((r) => r.map((c) => { const n = inks.indexOf(c); if (n < 0) throw new Error(`square ${tx},${ty} of the title has too many colours`); return n; })));
    const to = numbers.some((n) => n.flat().join() !== numbers[0].flat().join()) ? group : fixed, used = to === fixed ? numbers.slice(0, 1) : numbers;
    const keys = FLIPS.map((flip) => used.map((n) => flip(n).flat().join('')).join()), flip = keys.findIndex((k) => to.known.has(k));
    if (flip < 0) { to.known.set(keys[0], to.art.length); to.art.push(used.map(bytes)); }
    return { group: to, tile: to.known.get(keys[Math.max(0, flip)])!, attr: palette | (Math.max(0, flip) << 5) };
  };
  const maps = [false, true].map((whole) => Array.from({ length: 18 * 32 }, (_, i) => squareAt(i % 32 < 20 ? i % 32 : 0, i % 32 < 20 ? i >> 5 : 0, whole)));

  /* The film. A scene's tiles can be anywhere in its bank, so scenes share them. */
  const spriteOf = ({ x, y, pixels }: Sprite) => {
    for (const [palette, names] of SPRITE_PALETTES.entries()) {
      const rows = Array.from({ length: 8 }, () => Array(8).fill(0));
      if (!pixels.every(([u, v, c]) => (rows[v][u] = names.findIndex((n, i) => i && n === (c === 'dark' ? D : c))) > 0)) continue;
      const key = bytes(rows).join(), tile = sprites.findIndex((s) => s.join() === key), blast = blastTiles.findIndex((s) => s.join() === key);
      if (tile >= 0 || blast >= 0) return [y + 16, x + 8, tile >= 0 ? tile : blastFirst + blast, palette | (tile >= 0 ? 0 : 8)];
    }
    throw new Error('there is no tile for a sprite on the title');
  };
  const scenes = FILM.map(({ shot, covers, whole, frames }) => {
    const colour = (c: string) => (c === D ? 0 : rgb(shot.names?.[c] || model.colourOf(c, shot.faces)));
    const squares = [...covers].map((k) => { const [tx, ty] = k.split(',').map(Number); return { at: (ty - 2) * 32 + tx, rows: Array.from({ length: 8 }, (_, y) => shot.bg[(ty + 1) * 8 + y].slice(tx * 8, tx * 8 + 8)) }; }).sort((a, b) => a.at - b.at);
    const needs = squares.map(({ rows }) => [...new Set(rows.flat())].filter((c) => c !== D).sort()), palettes: string[][] = [];
    for (const need of [...needs].sort((a, b) => b.length - a.length || (a.join() < b.join() ? -1 : 1))) {
      if (need.length > 3) throw new Error('a square of the title has too many colours');
      const fit = palettes.find((p) => need.every((c) => p.includes(c))) || palettes.find((p) => new Set([...p, ...need]).size <= 3) || palettes[palettes.push([]) - 1];
      for (const c of need) if (!fit.includes(c)) fit.push(c);
    }
    if (palettes.length > CUBE_PALETTES) throw new Error('the cube on the title needs too many palettes');
    const tiles: number[][] = [], known = new Map<string, number>();
    let last = 0;
    const list = squares.flatMap(({ at, rows }, i) => {
      const palette = palettes.findIndex((p) => needs[i].every((c) => p.includes(c))), numbers = rows.map((r) => r.map((c) => (c === D ? 0 : palettes[palette].indexOf(c) + 1)));
      const keys = FLIPS.map((flip) => flip(numbers).flat().join('')), best = keys.indexOf([...keys].sort()[0]); // so that scenes find each other's
      if (!known.has(keys[best])) known.set(keys[best], tiles.push(bytes(FLIPS[best](numbers))) - 1);
      const skip = at - last;
      last = at;
      if (skip < 0 || skip > 255) throw new Error('a square of the title is too far from the last one');
      return [skip, known.get(keys[best])!, palette | (best << 5)];
    });
    const line = whole ? [['', 'Ct', 'Cl', ''], ['', 'Ct', 'Cr', '']] : [Array(4).fill(''), Array(4).fill('')];
    const colours = [...Array.from({ length: CUBE_PALETTES }, (_, p) => ['', 0, 1, 2].map((i) => (i === '' ? '' : palettes[p]?.[i as number] || ''))), ...line].flat().map((c) => (c ? colour(c) : 0));
    return { tiles, list, oam: shot.sprites.map(spriteOf), head: [frames, +whole, tiles.length, squares.length, shot.sprites.length, ...colours.flatMap(word)] };
  });
  const cubeRoom = Math.max(...scenes.map((s) => s.tiles.length));
  let bank: Room | null = null, blobMost = 0;
  const filmBanks: number[] = [];
  const film = scenes.map(({ tiles, list, oam, head }): Place => {
    const length = head.length + tiles.length * 2 + list.length + oam.length * 4;
    if (!bank || bank.bytes.length + length + tiles.length * 16 > size) filmBanks.push((bank = newBank()).number);
    const at = bank;
    blobMost = Math.max(blobMost, length);
    return { bank: at.number, at: at.put([...head, ...tiles.flatMap((t) => word(at.put(t))), ...list, ...oam.flat()]) };
  });
  if (bank) rooms.push(bank);

  /* Where the tiles go. Places count from 0x8800, so tile 128 is place 0. Bank 1 has the rays and what never moves, and bank 0 the floor
   * and the cube, twice, since one is on show while the next is sent. */
  const FIXED = rays.art.length, CUBE = floor.art.length;
  console.log(`title: ${VERSION}, with ${rays.art.length} tiles for the rays, ${floor.art.length} for the floor, ${fixed.art.length} that stay, and up to ${cubeRoom} for the cube. ${FILM.length} scenes in ${filmBanks.length} banks`);
  if (FIXED + fixed.art.length > 256 || CUBE + cubeRoom * 2 > 256 || cubeRoom > 96) throw new Error('too many tiles for the title');
  const placeOf = ({ group, tile }: { group: Group; tile: number }) => (128 + tile + (group === fixed ? FIXED : 0)) & 255;
  const lay = maps.map((map) => ({ tiles: store(map.map(placeOf)), attrs: store(map.map(({ group, attr }) => attr | (group === floor ? 0 : 8))) }));
  const stepsOf = (group: Group) => Array.from({ length: group.steps }, (_, step) => store(group.art.flatMap((t) => t[step]), 16));
  return {
    film, rays: stepsOf(rays), floor: stepsOf(floor), fixed: stepsOf(fixed), maps: lay.flatMap((m) => [m.tiles, m.attrs]),
    tones: Array.from({ length: TONE_STEPS }, (_, step) => tonesAt(step).map(rgb)).flat(),
    defines: { TITLE_RAYS: rays.art.length, TITLE_FLOOR: floor.art.length, TITLE_FIXED: fixed.art.length, TITLE_CUBE: cubeRoom, SCENES: FILM.length, SCENE_BYTES: blobMost, TITLE_TEXT_LINE: TEXT_ROW * 8, HORIZON },
  };
}
