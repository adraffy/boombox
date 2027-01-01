// Makes a page to hear every sound the game has: bun scripts/sounds.ts [page.html]
// The sounds are recorded from the game itself, so run make first.
import { readFileSync, writeFileSync } from 'node:fs';
if (import.meta.main) process.env.TEST_ONLY ??= 'none'; // so that the pictures from the tests stay
const { loadGame, boot } = await import('./emulator.ts');

// The names are those in src/sound.h, in the same order.
export const SOUND_NAMES = [...readFileSync('src/sound.h', 'utf8').match(/enum \{([^}]*)\}/)![1].replace(/\/\*.*?\*\//gs, '').matchAll(/SOUND_(\w+)/g)].map((m) => m[1]);
const WHEN: Record<string, string> = {
  MOVE: 'The cursor moves', OPEN: 'You open a cell', OPEN_MANY: 'You open a lot of cells at once', FLAG: 'You put a flag in', UNFLAG: 'You take a flag out', NO: 'That does nothing: a flag is there, none are left, or the level is not open yet',
  HIDE: 'SELECT hides the numbers', SHOW: 'SELECT shows them again', TURN: 'The shape turns', TICK: 'The last ten seconds of a bonus level', HURRY: 'The last three', HIT: 'You hit a mine', BLINK: 'The other mines blink',
  BOOM: 'The shape bursts', POP: 'Fireworks', START: 'START, or picking a level', BACK: 'Going back, or to the map', NEXT: 'The map goes on to the next level', SOLVED: 'You solve a level', BEST: 'You solve it in your best time',
  WORLD: 'You finish a world', END: 'You finish all of them',
};
const RATE = 44100;

// Stops the title's music before its first note, to hear only the sounds.
export function withoutMusic(gb: Awaited<ReturnType<typeof boot>>) {
  gb.frame(10); // until then there is anything in the memory
  while (gb.get('music_now') !== 1) gb.frame();
  gb.set('music_now', 0);
}
// Records one sound, and a little of the quiet after it.
export async function record(number: number, game = loadGame('boombox')) {
  const gb = await boot(game);
  withoutMusic(gb);
  gb.frame(60);
  gb.tape = [];
  gb.set('sound_next', number);
  gb.frame(2);
  for (let i = 0; gb.get('sound_now') && i < 600; i++) gb.frame();
  gb.frame(50);
  const both = Buffer.concat(gb.tape), one = Buffer.alloc(both.length >> 1);
  for (let i = 0; i < one.length; i++) one[i] = both[i * 2];
  const first = Math.max(0, one.findIndex((v) => v > 0) - 200);
  let last = one.length;
  while (last > first + 1000 && !one[last - 1]) last--;
  return one.subarray(first, Math.min(one.length, last + 2000));
}
export function wav(samples: Buffer) {
  const head = Buffer.alloc(44), sound = Buffer.from(samples.map((v) => Math.min(255, 128 + v))); // quiet is 128 in these files
  head.write('RIFF'); head.writeUInt32LE(36 + sound.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE, 28); head.writeUInt16LE(1, 32); head.writeUInt16LE(8, 34); head.write('data', 36); head.writeUInt32LE(sound.length, 40);
  return Buffer.concat([head, sound]);
}
export interface Row { name: string; when: string; samples: Buffer }
export function page(groups: { title: string; rows: Row[] }[]) {
  const shape = (s: Buffer) => { // the outline of the sound, a bar for every 20 thousandths of a second
    const step = Math.round(RATE / 50), bars = Array.from({ length: Math.ceil(s.length / step) }, (_, i) => Math.min(1, Math.max(...s.subarray(i * step, (i + 1) * step)) / 90));
    return `<svg viewBox="0 0 ${Math.max(60, bars.length)} 20" preserveAspectRatio="xMinYMid meet">${bars.map((v, i) => `<rect x="${i}" y="${(10 - v * 10).toFixed(1)}" width=".7" height="${Math.max(0.4, v * 20).toFixed(1)}"/>`).join('')}</svg>`;
  };
  const row = ({ name, when, samples }: Row) => `<button data-wav="${wav(samples).toString('base64')}"><b>${name}</b><span>${when}</span>${shape(samples)}<i>${(samples.length / RATE).toFixed(1)} s</i></button>`;
  return `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Boombox sounds</title>
<style>
  body { margin: 0; padding: 24px; background: #121826; color: #d4e6ed; font: 15px/1.4 ui-monospace, Menlo, monospace; }
  main { max-width: 860px; margin: auto; } h1 { font-size: 22px; margin: 0 0 4px; color: #e8b275; } h2 { font-size: 14px; margin: 28px 0 8px; color: #8fb8d0; font-weight: 600; } p { margin: 0; color: #8b9bb0; }
  button { display: grid; grid-template-columns: 130px 1fr 180px 44px; gap: 14px; align-items: center; width: 100%; padding: 9px 12px; margin: 0 0 4px; border: 1px solid #24304a; border-radius: 6px; background: #1a2235; color: inherit; font: inherit; text-align: left; cursor: pointer; }
  button:hover { background: #222d46; } button:focus-visible { outline: 2px solid #e8b275; } button.on { border-color: #e8b275; } b { color: #fff; } span { color: #b3c2d4; font-size: 13px; } svg { height: 24px; width: 180px; fill: #63b0b8; } button.on svg { fill: #e8b275; } i { font-style: normal; color: #7d8ca3; font-size: 12px; text-align: right; }
  @media (max-width: 640px) { button { grid-template-columns: 1fr 44px; } span { grid-column: 1 / 3; grid-row: 2; } svg { display: none; } }
</style><main><h1>Boombox sounds</h1><p>Recorded from the game. Press one to hear it, or use Tab and Space.</p>
${groups.map(({ title, rows }) => `<h2>${title}</h2>${rows.map(row).join('')}`).join('\n')}</main>
<script>
  let audio, playing;
  document.querySelectorAll('button').forEach((b) => b.addEventListener('click', async () => {
    audio ||= new AudioContext(); await audio.resume();
    playing?.stop();
    b.data ||= await audio.decodeAudioData(Uint8Array.from(atob(b.dataset.wav), (c) => c.charCodeAt(0)).buffer);
    const from = playing = audio.createBufferSource(); from.buffer = b.data; from.connect(audio.destination);
    document.querySelectorAll('.on').forEach((o) => o.classList.remove('on')); b.classList.add('on');
    from.onended = () => { if (playing === from) b.classList.remove('on'); }; from.start();
  }));
</script></html>`;
}

if (import.meta.main) {
  const rows = await Promise.all(SOUND_NAMES.map(async (name, i) => (i ? { name: name.toLowerCase().replace('_', ' '), when: WHEN[name] || '', samples: await record(i) } : null)));
  const from = (names: string) => names.split(' ').map((n) => rows[SOUND_NAMES.indexOf(n)]!), out = process.argv[2] || 'build/sounds.html';
  const groups = [{ title: 'Playing', names: 'MOVE OPEN OPEN_MANY FLAG UNFLAG NO HIDE SHOW TURN' }, { title: 'Bonus levels', names: 'TICK HURRY' }, { title: 'Losing', names: 'HIT BLINK BOOM' }, { title: 'Winning', names: 'SOLVED BEST WORLD END POP' }, { title: 'Getting around', names: 'START BACK NEXT' }];
  writeFileSync(out, page(groups.map(({ title, names }) => ({ title, rows: from(names) }))));
  for (const r of rows) if (r) { const s = r.samples; console.log(`${r.name.padEnd(10)} ${(s.length / RATE).toFixed(2)} s, loudest ${Math.max(...s)}, and ${Math.round(Math.sqrt(s.reduce((a, v) => a + v * v, 0) / s.length))} on average`); }
  console.log(`Wrote ${out}`);
  process.exit(0);
}
