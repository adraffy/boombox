// Runs a ROM in the binjgb emulator from Node, for automated playtests.
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import { execFile } from 'node:child_process';
import { cpus } from 'node:os';

const ONLY = process.env.TEST_ONLY; // set when this process runs a single test

export function loadGame(name) {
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

export async function boot({ symbols, rom, shots }) {
  const log = console.log;
  console.log = () => {}; // the emulator prints the ROM header on every boot
  const m = await Binjgb({ instantiateWasm(imports, done) {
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
  const gb = { frames: 0, loudest: 0, held: new Set() };
  const audio = m._get_audio_buffer_ptr(e), audioSize = m._get_audio_buffer_capacity(e);
  gb.frame = (n = 1) => {
    while (n-- > 0) {
      for (;;) {
        const event = m._emulator_run_until_f64(e, m._emulator_get_ticks_f64(e) + 70224 * 4);
        if (event & 2) {
          const b = m.HEAPU8.subarray(audio, audio + audioSize);
          gb.loudest = Math.max(gb.loudest, b.reduce((a, v) => Math.max(a, v), 0));
        }
        if (event & 1) break;
      }
      gb.frames++;
    }
  };
  // Runs for a tiny slice of time instead of a whole frame, for measuring. There are 70224 ticks in a frame.
  gb.slice = (ticks) => { m._emulator_run_until_f64(e, m._emulator_get_ticks_f64(e) + ticks); };
  gb.hold = (...names) => {
    for (const k of ['up', 'down', 'left', 'right', 'start', 'select', 'A', 'B'])
      m[`_set_joyp_${k}`](e, names.includes(k));
  };
  gb.tap = (k) => { gb.hold(k); gb.frame(4); gb.hold(); gb.frame(4); };
  gb.get = (name, i = 0) => {
    if (!(name in symbols)) throw new Error(`no symbol ${name}`);
    return m._emulator_read_mem(e, symbols[name] + i);
  };
  gb.set = (name, v, i = 0) => m._emulator_write_mem(e, symbols[name] + i, v & 255);
  gb.get16 = (name) => ((gb.get(name) | (gb.get(name, 1) << 8)) << 16) >> 16; // signed
  gb.set16 = (name, v) => { gb.set(name, v); gb.set(name, v >> 8, 1); };
  gb.mem = (address) => m._emulator_read_mem(e, address);
  gb.poke = (address, v) => m._emulator_write_mem(e, address, v);
  gb.pixels = () => Buffer.from(m.HEAPU8.subarray(m._get_frame_buffer_ptr(e), m._get_frame_buffer_ptr(e) + 160 * 144 * 4));
  gb.shot = (name) => writeFileSync(`${shots}/${name}.png`, png(gb.pixels(), 160, 144, 3));
  gb.until = (want, limit, what) => {
    for (let i = 0; i < limit; i++) { if (gb.get('state') === want) return; gb.frame(); }
    throw new Error(`timed out waiting for ${what}, state is ${gb.get('state')}`);
  };
  return gb;
}

export function png(rgba, w, h, scale) {
  const rows = [];
  for (let y = 0; y < h * scale; y++) {
    const row = Buffer.alloc(1 + w * scale * 3);
    for (let x = 0; x < w * scale; x++)
      rgba.copy(row, 1 + x * 3, (((y / scale) | 0) * w + ((x / scale) | 0)) * 4, (((y / scale) | 0) * w + ((x / scale) | 0)) * 4 + 3);
    rows.push(row);
  }
  const chunk = (type, data) => {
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
const tests = [];
export const test = (name, run) => { tests.push({ name, run }); };
export const check = (ok, message) => { if (!ok) throw new Error(message); };

export async function finish() {
  if (ONLY !== undefined) {
    const { name, run } = tests[ONLY];
    try { const note = await run(); console.log(`ok    ${name}${note ? `: ${note}` : ''}`); process.exit(0); }
    catch (err) { console.log(`FAIL  ${name}: ${err.message}`); process.exit(1); }
  }
  const results = [], started = Date.now();
  let next = 0, failed = 0;
  const worker = async () => {
    while (next < tests.length) {
      const i = next++;
      results[i] = await new Promise((done) => execFile(process.execPath, [process.argv[1]],
        { env: { ...process.env, TEST_ONLY: i } }, (err, out, problems) => { if (err) failed++; done(out || problems); }));
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.floor(cpus().length / 2)) }, worker));
  process.stdout.write(results.join(''));
  console.log(`${tests.length - failed} of ${tests.length} passed in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  process.exit(failed ? 1 : 0);
}
