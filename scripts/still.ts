// Draws one still of Boombox without running the game, for trying out colours and pictures.
// Run from the project folder: bun scripts/still.ts [board] [moves] [cursor] [turns, such as 0,2] [shape]
import { mkdirSync, writeFileSync } from 'node:fs';
import { png } from './emulator.ts';
import { W, H, SHAPES, draw, flatten, play, turned } from './model.ts';

const [seed = 1046, moves = 18, cursor = 16, turns = '', shape = 'cube'] = process.argv.slice(2);
const number = SHAPES.findIndex((s) => s.name === shape.toUpperCase());
const board = { ...turns.split(',').filter(Boolean).map(Number).reduce((b, t) => turned(b, t), play(+seed, +moves, number)), cursor: +cursor };
const pixels = Buffer.from(flatten(draw(board)).flatMap((c) => [...c.map((v) => (v << 3) | (v >> 2)), 255]));
mkdirSync('build/shots', { recursive: true });
writeFileSync('build/shots/still.png', png(pixels, W, H, 1));
writeFileSync('build/shots/still-6x.png', png(pixels, W, H, 6));
