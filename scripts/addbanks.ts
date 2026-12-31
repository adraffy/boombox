// Puts the big data from convert.ts in the finished game: bun scripts/addbanks.ts game.gbc banks.bin
// The compiler leaves everything after the first 16 KB empty. That is checked here.
import { readFileSync, writeFileSync } from 'node:fs';

const [file, data] = process.argv.slice(2), code = readFileSync(file), banks = readFileSync(data), BANK = 0x4000;
if (code.subarray(BANK).some((b) => b !== 0 && b !== 0xff)) throw new Error('the code does not fit in the first 16 KB');
let size = 0x8000, sizeCode = 0;
while (size < BANK + banks.length) { size *= 2; sizeCode++; }
const rom = Buffer.alloc(size, 0xff);
code.copy(rom, 0, 0, BANK);
banks.copy(rom, BANK);
rom[0x148] = sizeCode;
rom[0x14d] = rom.subarray(0x134, 0x14d).reduce((n, b) => (n - b - 1) & 255, 0);
rom.writeUInt16BE(rom.reduce((n, b, i) => (i === 0x14e || i === 0x14f ? n : (n + b) & 0xffff), 0), 0x14e);
writeFileSync(file, rom);
console.log(`boombox: ${size >> 10} KB`);
