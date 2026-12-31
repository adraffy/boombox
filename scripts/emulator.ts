// Runs a ROM in the binjgb emulator, for automated playtests.
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import { execFile } from 'node:child_process';
import { cpus } from 'node:os';

export type Key = 'up' | 'down' | 'left' | 'right' | 'start' | 'select' | 'A' | 'B';
export interface Game { symbols: Record<string, number>; rom: Buffer; shots: string }
export type GameBoy = Awaited<ReturnType<typeof boot>>;
const ONLY = process.env.TEST_ONLY; // set when this process runs a single test

export function loadGame(name: string): Game {
  const base = `build/${name}`, shots = 'build/shots';
  const symbols = Object.fromEntries([...readFileSync(`${base}.noi`, 'utf8')
    .matchAll(/^DEF _(\w+) 0x([0-9A-Fa-f]+)$/gm)].map((m) => [m[1], parseInt(m[2], 16)]));
  const rom = readFileSync(`${base}.gbc`);
  if (ONLY === undefined) rmSync(shots, { recursive: true, force: true });
  mkdirSync(shots, { recursive: true });
  return { symbols, rom, shots };
}
const Binjgb = new Function(`${readFileSync('tools/player/binjgb.js', 'utf8')};return Binjgb;`)();
const wasm = new WebAssembly.Module(readFileSync('tools/player/binjgb.wasm'));

export async function boot({ symbols, rom, shots }: Game) {
  const log = console.log;
  console.log = () => {}; // the emulator prints the ROM header on every boot
  const m = await Binjgb({ instantiateWasm(imports: WebAssembly.Imports, done: (instance: WebAssembly.Instance, module: WebAssembly.Module) => void) {
    const instance = new WebAssembly.Instance(wasm, imports);
    done(instance, wasm);
    return instance.exports;
  } });
  const ptr = m._malloc(rom.length);
  m.HEAPU8.set(rom, ptr);
  const e = m._emulator_new_simple(ptr, rom.length, 44100, 4096, 2);
  console.log = log;
  if (!e) throw new Error('the emulator rejected the ROM');
  m._emulator_set_default_joypad_callback(e, m._joypad_new());
  const audio = m._get_audio_buffer_ptr(e), audioSize = m._get_audio_buffer_capacity(e);
  const gb = {
    frames: 0,
    loudest: 0,
    frame(n = 1) {
      while (n-- > 0) {
        for (;;) {
          const event = m._emulator_run_until_f64(e, m._emulator_get_ticks_f64(e) + 70224 * 4);
          if (event & 2) for (const v of m.HEAPU8.subarray(audio, audio + audioSize)) if (v > gb.loudest) gb.loudest = v;
          if (event & 1) break;
        }
        gb.frames++;
      }
    },
    // Runs for a tiny slice of time instead of a whole frame, for measuring. There are 70224 ticks in a frame.
    slice(ticks: number) { m._emulator_run_until_f64(e, m._emulator_get_ticks_f64(e) + ticks); },
    hold(...names: Key[]) {
      for (const k of ['up', 'down', 'left', 'right', 'start', 'select', 'A', 'B'] as const) m[`_set_joyp_${k}`](e, names.includes(k));
    },
    get(name: string, i = 0): number {
      if (!(name in symbols)) throw new Error(`no symbol ${name}`);
      return m._emulator_read_mem(e, symbols[name] + i);
    },
    set(name: string, v: number, i = 0) { m._emulator_write_mem(e, symbols[name] + i, v & 255); },
    get16: (name: string) => ((gb.get(name) | (gb.get(name, 1) << 8)) << 16) >> 16, // signed
    mem: (address: number): number => m._emulator_read_mem(e, address),
    poke(address: number, v: number) { m._emulator_write_mem(e, address, v); },
    pixels: () => Buffer.from(m.HEAPU8.subarray(m._get_frame_buffer_ptr(e), m._get_frame_buffer_ptr(e) + 160 * 144 * 4)),
    shot(name: string) { writeFileSync(`${shots}/${name}.png`, png(gb.pixels(), 160, 144, 3)); },
  };
  return gb;
}

export function png(rgba: Buffer, w: number, h: number, scale: number) {
  const rows = [];
  for (let y = 0; y < h * scale; y++) {
    const row = Buffer.alloc(1 + w * scale * 3);
    for (let x = 0; x < w * scale; x++)
      rgba.copy(row, 1 + x * 3, (((y / scale) | 0) * w + ((x / scale) | 0)) * 4, (((y / scale) | 0) * w + ((x / scale) | 0)) * 4 + 3);
    rows.push(row);
  }
  const chunk = (type: string, data: Buffer) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0); out.write(type, 4); data.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w * scale, 0); head.writeUInt32BE(h * scale, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}

/* ---- Tiny test runner ----
 * Each test runs in its own process, several at a time. Tests must not depend
 * on each other. The results print in order. */
const tests: { name: string; run: () => Promise<string | void> }[] = [];
export const test = (name: string, run: () => Promise<string | void>) => { tests.push({ name, run }); };
export function check(ok: unknown, message: string): asserts ok { if (!ok) throw new Error(message); }

export async function finish() {
  if (ONLY !== undefined) {
    const { name, run } = tests[+ONLY];
    try { const note = await run(); console.log(`ok    ${name}${note ? `: ${note}` : ''}`); process.exit(0); }
    catch (err) { console.log(`FAIL  ${name}: ${(err as Error).message}`); process.exit(1); }
  }
  const results: string[] = [], took: number[] = [], started = Date.now();
  let next = 0, failed = 0;
  const worker = async () => {
    while (next < tests.length) {
      const i = next++, began = Date.now();
      results[i] = await new Promise<string>((done) => execFile(process.execPath, [process.argv[1]],
        { env: { ...process.env, TEST_ONLY: String(i) } }, (err, out, problems) => { if (err) failed++; done(out || problems); }));
      took[i] = Date.now() - began;
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.floor(cpus().length / 2)) }, worker));
  process.stdout.write(results.join(''));
  console.log(`the slowest: ${took.map((ms, i) => ({ ms, i })).sort((a, b) => b.ms - a.ms).slice(0, 5).map(({ ms, i }) => `${(ms / 1000).toFixed(0)}s for ${tests[i].name}`).join('; ')}`);
  if (process.env.TEST_TIMES) took.forEach((ms, i) => console.log(`${ms} ${tests[i].name}`));
  console.log(`${tests.length - failed} of ${tests.length} passed in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  process.exit(failed ? 1 : 0);
}
