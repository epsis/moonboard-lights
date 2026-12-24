// Patterns designed in the Pattern Designer (designer/index.html) and pasted in here.
//
// Each entry is the "pattern code" the designer's Copy code button gives you:
//   pattern: <name>
//   frame x<repeat>     <- how many ticks this frame stays up (x1 if left off)
//   18 lines of 11 characters, top row of the wall first:
//   . = off, G = green, B = blue, R = red
// Frames play in order and loop. The app's speed slider sets how long one tick is.

import { COLS, ROWS, emptyFrame } from './moonboard.js?v=6';

const CODE = { G: 1, B: 2, R: 3 };

/** Turn pattern code into { name, frames: [{ frame, repeat }] }. Throws if it can't be read. */
export function parsePattern(text) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  let name = 'My pattern';
  const frames = [];
  let current = null;
  for (const line of lines) {
    const head = line.match(/^pattern:\s*(.*)$/i);
    if (head) { name = head[1].trim() || name; continue; }
    const fr = line.match(/^frame(?:\s*x\s*(\d+))?$/i);
    if (fr) {
      current = { rows: [], repeat: Math.max(1, Math.min(50, Number(fr[1] || 1))) };
      frames.push(current);
      continue;
    }
    if (!current) throw new Error('Expected a "frame" line before the grid.');
    if (!/^[.GBRgbr]{11}$/.test(line)) throw new Error(`Row "${line}" should be 11 of . G B R`);
    current.rows.push(line.toUpperCase());
  }
  if (!frames.length) throw new Error('No frames found.');
  return {
    name,
    frames: frames.map((fr, i) => {
      if (fr.rows.length !== ROWS) throw new Error(`Frame ${i + 1} has ${fr.rows.length} rows, needs ${ROWS}.`);
      const frame = emptyFrame();
      fr.rows.forEach((row, y) => {
        const r = ROWS - 1 - y; // first line is the top row
        for (let c = 0; c < COLS; c++) frame[r * COLS + c] = CODE[row[c]] || 0;
      });
      return { frame, repeat: fr.repeat };
    }),
  };
}

/** A preset (same shape as presets.js) that plays a designed pattern. */
export function patternPreset(text, description = 'Your own design.') {
  const p = parsePattern(text);
  return {
    id: 'custom-' + p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    name: p.name,
    description,
    custom: true,
    create(colour) {
      let i = 0, left = p.frames[0].repeat;
      return () => {
        const { frame } = p.frames[i];
        if (--left <= 0) { i = (i + 1) % p.frames.length; left = p.frames[i].repeat; }
        // "Mixed" keeps the designed colours; picking one colour repaints every lit hold.
        return colour === 'mixed' ? frame.slice() : frame.map((v) => (v ? colour : 0));
      };
    },
  };
}

// ---------- Your patterns ----------
// Paste new pattern code between backticks as another entry in this list.
export const CUSTOM_PATTERNS = [];
