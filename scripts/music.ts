// The music: a tune for the title and one for each world. tuneBytes turns one into what the game plays: which registers of the sound chip to
// write, and when.
//
// A tune has a line for each channel it uses. A bar is 16 steps, and is written as 1, 2, 4, 8 or 16 words: a note starts one, - holds it,
// and . is quiet. A | goes to the next bar. Only the title's tune may use channels 1 and 4, since the sound effects need those in a game.

interface Voice { shape: number; volume: number; fade: number; wobble?: boolean; echo?: [steps: number, volume: number] } // fade is as in sound.c
interface Bass { wave: keyof typeof WAVES; volume: 1 | 2 | 3; longest?: number } // 1 is the loudest. longest: how many frames a note can be
interface Drum { volume: number; grain: number }
export interface Tune { name: string; step: number; chords: string; one?: [Voice, string]; two: [Voice, string]; bass: [Bass, string]; drums?: string } // step: how many frames each takes

const THIN = 0x00, BRIGHT = 0x40, ROUND = 0x80;
const WAVES = {
  saw: Array.from({ length: 32 }, (_, i) => Math.round(15 - (i * 15) / 31)),
  soft: Array.from({ length: 32 }, (_, i) => Math.round(7.5 + 5.6 * Math.sin((i * Math.PI) / 16) + 1.9 * Math.sin((i * Math.PI) / 8))),
  hollow: Array.from({ length: 32 }, (_, i) => (i < 16 ? 13 - (i >> 3) : 2 + ((i - 16) >> 3))),
};
const DRUMS: Record<string, Drum> = { k: { volume: 0xa1, grain: 0x65 }, s: { volume: 0x81, grain: 0x43 }, h: { volume: 0x31, grain: 0x10 } }; // a big one, a snare and a hat

/* ---- Notes ---- */
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const CHORDS: Record<string, string> = { C: 'C E G', Dm: 'D F A', Em: 'E G B', E: 'E G# B', F: 'F A C', G: 'G B D', Gm: 'G A# D', Am: 'A C E', A: 'A C# E', Bb: 'A# D F' };
const numberOf = (note: string) => NOTES.indexOf(note.slice(0, -1)) + 12 * +note.at(-1)!, nameOf = (n: number) => NOTES[n % 12] + Math.floor(n / 12);
const hz = (note: string) => 440 * 2 ** ((numberOf(note) - numberOf('A4')) / 12);
const barsOf = (line: string) => line.split('|').map((bar) => bar.trim().split(/\s+/));
// A line that does the same over the chord of each bar. 0 is the lowest note of the chord from there up, 1 the next, and so on.
const over = (chords: string, from: string, pattern: string) => barsOf(chords).map(([chord]) => {
  const own = CHORDS[chord].split(' '), up: string[] = [];
  for (let n = numberOf(from); up.length < 10; n++) if (own.includes(NOTES[n % 12])) up.push(nameOf(n));
  return pattern.split(' ').map((w) => up[+w] ?? w).join(' ');
}).join(' | ');
// The same for a bass: 0 is the chord's own note, 7 a fifth above it, and 12 an octave.
const under = (chords: string, from: string, pattern: string) => barsOf(chords).map(([chord]) => {
  let n = numberOf(from);
  while (NOTES[n % 12] !== CHORDS[chord].split(' ')[0]) n++;
  return pattern.split(' ').map((w) => (/^\d+$/.test(w) ? nameOf(n + +w) : w)).join(' ');
}).join(' | ');

/* ---- The tunes ---- */
const neon = 'Am | F | C | G | Am | F | C | G | F | G | Em | Am | F | G | Am | E', tock = 'Dm | C | Bb | A | Dm | C | Gm | A', night = 'Am | F | C | G | Am | F | C | E';
export const TUNES: Tune[] = [ // the title's, and then in the order of the worlds
  { name: 'NEON', step: 7, chords: neon,
    one: [{ shape: ROUND, volume: 10, fade: 5, wobble: true }, `
      E5 - - D5 - C5 - D5 | C5 - - A4 - - - -   | G5 - - E5 - D5 - C5 | D5 - - B4 - - - -   | E5 - - D5 - C5 - D5 | C5 - - A4 - - C5 -  | G5 - - A5 - G5 - E5 | D5 - - - B4 - D5 -  |
      A5 - - G5 - F5 - C5 | G5 - - D5 - - - -   | G5 - - E5 - D5 - B4 | C5 - - A4 - - - -   | A4 - C5 - F5 - A5 - | B4 - D5 - G5 - B5 - | A5 - - - - - G5 E5 | E5 - - - G#4 - B4 -`],
    two: [{ shape: THIN, volume: 4, fade: 2 }, over(neon, 'A3', '0 1 2 3 4 3 2 1 0 1 2 3 4 3 2 1')],
    bass: [{ wave: 'saw', volume: 2, longest: 11 }, under(neon, 'E2', '0 . 12 . 0 . 12 . 0 . 12 . 0 . 12 .')],
    drums: `${'k . h . s . h . k . h . s . h . | '.repeat(7)} k . h . s . h . k . s . s s s s` },
  { name: 'CALM', step: 11, chords: '',
    two: [{ shape: ROUND, volume: 5, fade: 4 }, 'C4 G4 B4 E5 . B4 G4 . | A3 E4 G4 C5 . G4 E4 . | F4 A4 C5 E5 . C5 A4 . | G4 B4 D5 E5 . D5 B4 . | E4 G4 B4 D5 . B4 G4 . | A4 C5 E5 G5 . E5 C5 . | D4 F4 A4 C5 . A4 F4 . | G4 B4 D5 F5 . D5 B4 .'],
    bass: [{ wave: 'soft', volume: 2 }, 'C3 - - . | A2 - - . | F2 - C3 . | G2 - - . | E3 - - . | A2 - E3 . | D3 - - . | G2 - - .'] },
  { name: 'CRYSTAL', step: 9, chords: '',
    two: [{ shape: BRIGHT, volume: 4, fade: 2, echo: [3, 2] }, 'E6 . B5 G5 . B5 . . | E6 . C6 G5 . C6 . . | E6 . C6 A5 . C6 E6 . | D6 . B5 F#5 . B5 . . | G6 . E6 B5 . E6 . . | G6 . E6 C6 . E6 . . | A6 . E6 C6 . A5 C6 . | F#6 . D6 B5 . . . .'],
    bass: [{ wave: 'soft', volume: 2 }, 'E3 - B3 . | C3 - G3 . | A2 - E3 . | B2 - F#3 .'] },
  { name: 'TICK TOCK', step: 8, chords: tock,
    two: [{ shape: BRIGHT, volume: 5, fade: 1 }, '. D5 . F5 . E5 D5 . | . E5 . G4 . C5 E5 . | . D5 . F5 . D5 A#4 . | . C#5 . E5 . C#5 A4 . | . A5 . F5 . D5 F5 . | . G5 . E5 . C5 E5 . | . D5 . A#4 . G4 A#4 . | E5 . C#5 . A4 . . .'],
    bass: [{ wave: 'hollow', volume: 2 }, under(tock, 'G2', '0 - . . 7 - . . 0 - . . 7 - . .')] },
  { name: 'NEON AT NIGHT', step: 10, chords: night,
    two: [{ shape: ROUND, volume: 5, fade: 4 }, 'E5 - - D5 - C5 - D5 | C5 - - A4 - - F4 A4 | G5 - - E5 - D5 - C5 | D5 - - B4 - - G4 B4 | E5 - - D5 - C5 - D5 | C5 - - A4 - - C5 - | G5 - - A5 - G5 - E5 | E5 - - B4 - - G#4 -'],
    bass: [{ wave: 'soft', volume: 2 }, under(night, 'E2', '0 - - . 12 - . . 7 - - . 12 - . .')] },
  { name: 'DRIFT', step: 12, chords: '',
    two: [{ shape: ROUND, volume: 5, fade: 6, echo: [3, 2] }, 'F#5 . . . A4 . . . | D5 . . . . . . . | B4 . . . D5 . . . | E5 . . . . . . . | A5 . . . F#5 . . . | D5 . . . B4 . . . | D5 . . . . . B4 . | C#5 . . . . . . .'],
    bass: [{ wave: 'soft', volume: 2 }, 'D3 - - . | B2 - - . | G2 - - . | A2 - - .'] },
];
export const TITLE_TUNE = 1; // in the game, 0 is no music, and then they are in this order

/* ---- What the game plays ---- */
interface Event { at: number; note: string; length: number; volume?: number }
const barsIn = ({ two: [, line] }: Tune) => barsOf(line).length;
export const framesOf = (tune: Tune) => barsIn(tune) * 16 * tune.step;
// The notes of a line, in frames. One with fewer bars than the tune goes round again.
function eventsOf(tune: Tune, line: string, echo?: Voice['echo']): Map<number, Event> {
  const own = barsOf(line), bars = barsIn(tune), out: Event[] = [];
  let on: Event | null = null;
  if (bars % own.length) throw new Error(`${tune.name}: ${own.length} bars do not fit in ${bars}`);
  for (let b = 0; b < bars; b++) own[b % own.length].forEach((w, i, { length }) => {
    const each = 16 / length, at = b * 16 + i * each;
    if (!Number.isInteger(each) || (w === '-' && !on)) throw new Error(`${tune.name}: bar ${b + 1} is wrong`);
    if (w === '-') on!.length += each; else if (w === '.') on = null; else out.push((on = { at, note: w, length: each }));
  });
  if (echo) for (const e of [...out]) { const at = e.at + echo[0]; if (at < bars * 16 && !out.some((o) => o.at > e.at && o.at <= at)) out.push({ at, note: e.note, length: 1, volume: echo[1] }); }
  return new Map(out.map((e) => [e.at * tune.step, { ...e, length: e.length * tune.step }]));
}
type Write = [register: number, value: number]; // the last byte of the register's address
// What to write on every frame of a round. Notes that are still on at its end go on into the next one.
export function writesOf(tune: Tune): Write[][] {
  const frames = framesOf(tune), out: Write[][] = Array.from({ length: frames }, () => []);
  const pitch = (note: string, top: number) => Math.round(2048 - top / hz(note));
  const notes = (first: number, [voice, line]: [Voice, string]) => {
    const events = eventsOf(tune, line, voice.echo);
    let on: Event | undefined, age = 0;
    for (let f = 0; f < frames * 2; f++) {
      const e = events.get(f % frames), to: Write[] = f < frames ? [] : out[f - frames];
      if (e) {
        const p = pitch(e.note, 131072);
        on = e; age = 0;
        if (first === 0x10) to.push([0x10, 0]);
        to.push([first + 1, voice.shape], [first + 2, ((e.volume ?? voice.volume) << 4) | voice.fade], [first + 3, p & 255], [first + 4, 0x80 | (p >> 8)]);
      } else if (on && voice.wobble && ++age > 16 && age < on.length) {
        const p = pitch(on.note, 131072) + [0, 1, 2, 1, 0, -1, -2, -1][(age >> 1) & 7];
        if (!(age & 1)) to.push([first + 3, p & 255], [first + 4, p >> 8]);
      }
    }
  };
  if (tune.one) notes(0x10, tune.one);
  notes(0x15, tune.two);
  const [{ volume, longest = 999 }, line] = tune.bass;
  for (const [at, e] of eventsOf(tune, line)) { // it does not fade by itself, so it gets quieter at the end, and then stops
    const p = pitch(e.note, 65536), end = Math.min(e.length, longest) - 1, put = (f: number, ...w: Write[]) => out[(at + f) % frames].push(...w);
    put(0, [0x1c, volume << 5], [0x1d, p & 255], [0x1e, 0x80 | (p >> 8)]);
    if (end > 8 && volume < 3) put(end - 4, [0x1c, (volume + 1) << 5]);
    put(end, [0x1c, 0]);
  }
  for (const [at, e] of tune.drums ? eventsOf(tune, tune.drums) : []) out[at].push([0x20, 0], [0x21, DRUMS[e.note].volume], [0x22, DRUMS[e.note].grain], [0x23, 0x80]);
  return out;
}
// The registers that set the wave come first, and are TUNE_START bytes. Then come pairs of a register and a value. A byte from 128 up is how
// many frames until what comes next, and 0 goes back to TUNE_START.
export const TUNE_START = 36;
export function tuneBytes(tune: Tune): number[] {
  const wave = WAVES[tune.bass[0].wave], out = [0x1a, 0, ...Array.from({ length: 16 }, (_, i) => [0x30 + i, (wave[i * 2] << 4) | wave[i * 2 + 1]]).flat(), 0x1a, 0x80];
  let wait = 0;
  const rest = () => { for (; wait; wait -= Math.min(wait, 127)) out.push(128 | Math.min(wait, 127)); };
  for (const writes of writesOf(tune)) {
    if (writes.length) rest();
    out.push(...writes.flat());
    wait++;
  }
  rest();
  return [...out, 0];
}
