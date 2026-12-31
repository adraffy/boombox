// Puts the big data from convert.ts in the finished game: bun scripts/addbanks.ts game.gbc banks.bin
// The compiler leaves everything after the first 32 KB empty: 16 KB of code that is always there, and 16 KB more in bank 1. That is checked here.
import { readFileSync, writeFileSync } from 'node:fs';

const [file, data] = process.argv.slice(2), code = readFileSync(file), banks = readFileSync(data), BANK = 0x4000, CODE = 2 * BANK;
if (code.subarray(CODE).some((b) => b !== 0 && b !== 0xff)) throw new Error('there is code after the first 32 KB');
// Each area of code has a start and a length. The linker puts bank 1 at 0x14000.
const symbols = new Map([...readFileSync(file.replace(/gbc$/, 'noi'), 'utf8').matchAll(/^DEF ([sl]__\w+) 0x([0-9A-F]+)$/gm)].map((m) => [m[1], parseInt(m[2], 16)]));
for (const [name, start] of symbols) if (name[0] === 's') for (const from of [0, 0x14000]) {
  const end = start + (symbols.get(`l${name.slice(1)}`) || 0);
  if (start >= from && start < from + BANK && end > from + BANK) throw new Error(`the code in bank ${from && 1} is ${end - from - BANK} bytes too big`);
}
let size = 0x8000, sizeCode = 0;
while (size < CODE + banks.length) { size *= 2; sizeCode++; }
const rom = Buffer.alloc(size, 0xff);
code.copy(rom, 0, 0, CODE);
banks.copy(rom, CODE);
rom[0x148] = sizeCode;
rom[0x14d] = rom.subarray(0x134, 0x14d).reduce((n, b) => (n - b - 1) & 255, 0);
rom.writeUInt16BE(rom.reduce((n, b, i) => (i === 0x14e || i === 0x14f ? n : (n + b) & 0xffff), 0), 0x14e);
writeFileSync(file, rom);
const used = (from: number) => Math.max(...[...symbols].filter(([n, v]) => n[0] === 's' && v >= from && v < from + BANK).map(([n, v]) => v + (symbols.get(`l${n.slice(1)}`) || 0) - from));
console.log(`boombox: ${size >> 10} KB, with room for ${BANK - used(0)} more bytes of code in the first bank and ${BANK - used(0x14000)} in the second`);
