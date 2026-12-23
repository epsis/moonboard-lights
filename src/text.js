// Scrolling text for the wall, using a small 3×5 pixel font.
//
// Letters scroll from right to left across a 5-row band of the wall. The board shows at
// most 22 lit holds, so when a frame would have more, columns at the left and right
// edges (letters that are entering or leaving) are dimmed out first.

import { COLS, GREEN, BLUE, RED, emptyFrame, MAX_HOLDS, MAX_BYTES, encodeFrame, countLit } from './moonboard.js?v=6';

// Each glyph is 5 rows (top first) of 3 columns. '#' is lit.
const FONT = {
  A: ['.#.', '#.#', '###', '#.#', '#.#'],
  B: ['##.', '#.#', '##.', '#.#', '##.'],
  C: ['.##', '#..', '#..', '#..', '.##'],
  D: ['##.', '#.#', '#.#', '#.#', '##.'],
  E: ['###', '#..', '##.', '#..', '###'],
  F: ['###', '#..', '##.', '#..', '#..'],
  G: ['.##', '#..', '#.#', '#.#', '.##'],
  H: ['#.#', '#.#', '###', '#.#', '#.#'],
  I: ['###', '.#.', '.#.', '.#.', '###'],
  J: ['..#', '..#', '..#', '#.#', '.#.'],
  K: ['#.#', '#.#', '##.', '#.#', '#.#'],
  L: ['#..', '#..', '#..', '#..', '###'],
  M: ['#.#', '###', '###', '#.#', '#.#'],
  N: ['#.#', '###', '###', '###', '#.#'],
  O: ['.#.', '#.#', '#.#', '#.#', '.#.'],
  P: ['##.', '#.#', '##.', '#..', '#..'],
  Q: ['.#.', '#.#', '#.#', '##.', '.##'],
  R: ['##.', '#.#', '##.', '#.#', '#.#'],
  S: ['.##', '#..', '.#.', '..#', '##.'],
  T: ['###', '.#.', '.#.', '.#.', '.#.'],
  U: ['#.#', '#.#', '#.#', '#.#', '.#.'],
  V: ['#.#', '#.#', '#.#', '.#.', '.#.'],
  W: ['#.#', '#.#', '###', '###', '#.#'],
  X: ['#.#', '#.#', '.#.', '#.#', '#.#'],
  Y: ['#.#', '#.#', '.#.', '.#.', '.#.'],
  Z: ['###', '..#', '.#.', '#..', '###'],
  0: ['.#.', '#.#', '#.#', '#.#', '.#.'],
  1: ['.#.', '##.', '.#.', '.#.', '###'],
  2: ['##.', '..#', '.#.', '#..', '###'],
  3: ['##.', '..#', '.#.', '..#', '##.'],
  4: ['#.#', '#.#', '###', '..#', '..#'],
  5: ['###', '#..', '##.', '..#', '##.'],
  6: ['.##', '#..', '###', '#.#', '.#.'],
  7: ['###', '..#', '.#.', '.#.', '.#.'],
  8: ['.#.', '#.#', '.#.', '#.#', '.#.'],
  9: ['.#.', '#.#', '.##', '..#', '##.'],
  ' ': ['..', '..', '..', '..', '..'],
  '!': ['#', '#', '#', '.', '#'],
  '?': ['##.', '..#', '.#.', '...', '.#.'],
  '.': ['.', '.', '.', '.', '#'],
  ',': ['..', '..', '..', '.#', '#.'],
  ':': ['.', '#', '.', '#', '.'],
  "'": ['#', '#', '.', '.', '.'],
  '-': ['...', '...', '###', '...', '...'],
  '+': ['...', '.#.', '###', '.#.', '...'],
  '/': ['..#', '..#', '.#.', '#..', '#..'],
  '<': ['..#', '.#.', '#..', '.#.', '..#'],
  '>': ['#..', '.#.', '..#', '.#.', '#..'],
  '=': ['...', '###', '...', '###', '...'],
  '#': ['#.#', '###', '#.#', '###', '#.#'],
  '&': ['.#.', '#.#', '.#.', '#.#', '.##'],
  '*': ['#.#', '.#.', '#.#', '...', '...'],
  '(': ['.#', '#.', '#.', '#.', '.#'],
  ')': ['#.', '.#', '.#', '.#', '#.'],
  '♥': ['.#.#.', '#####', '#####', '.###.', '..#..'],
};

export const TEXT_HEIGHT = 5;
const ALL = [GREEN, BLUE, RED];

/** The 3×5 pattern for a character (rows top first, '#' lit), or null. */
export function getGlyph(ch) {
  return FONT[String(ch).toUpperCase()] || null;
}

/** Characters the font can draw, for the input hint. */
export function isSupported(ch) {
  return ch.toUpperCase() in FONT;
}

/**
 * Turn text into columns: each column is { bits: [5 booleans, top first], letter: index }.
 * Letters are separated by one empty column.
 */
function layout(text) {
  const cols = [];
  let letter = 0;
  for (const raw of text) {
    const glyph = FONT[raw.toUpperCase()];
    if (!glyph) continue;
    const width = glyph[0].length;
    for (let x = 0; x < width; x++) cols.push({ bits: glyph.map((row) => row[x] === '#'), letter });
    cols.push({ bits: [false, false, false, false, false], letter });
    letter++;
  }
  return cols;
}

/**
 * Returns a "next frame" function that scrolls the text across the wall.
 * colour: 'mixed' (each letter cycles green, blue, red) or a single colour.
 * bottomRow: the wall row (0 = bottom) where the text's lowest row sits.
 */
export function createTextScroller(text, colour, bottomRow) {
  const cols = layout(text || ' ');
  // Start fully off the right edge, end fully off the left edge, then repeat.
  const total = cols.length + COLS;
  let offset = 0;

  return () => {
    const f = emptyFrame();
    const columnsOnWall = []; // wall column -> list of hold indices, for trimming
    for (let wallCol = 0; wallCol < COLS; wallCol++) {
      const src = offset - COLS + wallCol;
      const list = [];
      if (src >= 0 && src < cols.length) {
        const { bits, letter } = cols[src];
        const c = colour === 'mixed' ? ALL[letter % 3] : colour;
        bits.forEach((on, y) => {
          if (!on) return;
          const row = bottomRow + (TEXT_HEIGHT - 1 - y);
          const i = row * COLS + wallCol;
          f[i] = c;
          list.push(i);
        });
      }
      columnsOnWall.push(list);
    }
    // Too many holds? Switch off the outermost columns, alternating left and right.
    let left = 0, right = COLS - 1, fromLeft = true;
    while ((countLit(f) > MAX_HOLDS || encodeFrame(f).length > MAX_BYTES) && left <= right) {
      const col = fromLeft ? left++ : right--;
      for (const i of columnsOnWall[col]) f[i] = 0;
      fromLeft = !fromLeft;
    }
    offset = (offset + 1) % total;
    return f;
  };
}

/**
 * Shows the text one letter at a time in the middle of the band, with a short gap
 * between letters. Every letter fits the hold limit, so nothing is ever cut off.
 */
export function createLetterFlasher(text, colour, bottomRow) {
  const letters = [...(text || ' ')].map((ch) => ch.toUpperCase()).filter((ch) => ch in FONT);
  if (!letters.length) letters.push(' ');
  const SHOW = 4; // frames each letter stays up
  let step = 0;
  return () => {
    const f = emptyFrame();
    const index = Math.floor(step / (SHOW + 1)) % letters.length;
    const visible = step % (SHOW + 1) < SHOW;
    step++;
    if (!visible) return f;
    const glyph = FONT[letters[index]];
    const width = glyph[0].length;
    const left = Math.floor((COLS - width) / 2);
    const c = colour === 'mixed' ? ALL[index % 3] : colour;
    glyph.forEach((rowBits, y) => {
      for (let x = 0; x < width; x++) {
        if (rowBits[x] === '#') f[(bottomRow + TEXT_HEIGHT - 1 - y) * COLS + left + x] = c;
      }
    });
    return f;
  };
}
