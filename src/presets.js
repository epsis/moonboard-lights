// Built-in light patterns.
//
// Each preset has a name, a short description and a create() function. create() returns a
// "next frame" function that is called once per frame and returns a frame (see moonboard.js).
// Keep every frame at 22 lit holds or fewer: that's the most the official controller accepts.
//
// `colour` is the colour option picked in the app: 'mixed', or one of GREEN / BLUE / RED.

import { COLS, ROWS, GREEN, BLUE, RED, emptyFrame } from './moonboard.js?v=6';

const ALL = [GREEN, BLUE, RED];

// Pick a colour: the chosen one, or a cycling/random one in mixed mode.
function pick(colour, n) {
  return colour === 'mixed' ? ALL[((n % 3) + 3) % 3] : colour;
}
function rand(n) {
  return Math.floor(Math.random() * n);
}
function set(frame, col, row, c) {
  if (col >= 0 && col < COLS && row >= 0 && row < ROWS) frame[row * COLS + col] = c;
}

export const PRESETS = [
  {
    id: 'ripple',
    name: 'Ripple',
    description: 'Rings spread out across the wall. Tap the wall picture to start one there.',
    interactive: true,
    create(colour) {
      const ripples = [];
      let n = 0, quiet = 0;
      const add = (col, row) => {
        if (ripples.length >= 2) ripples.shift(); // at most two at once, so rings stay readable
        ripples.push({ col, row, r: 0, c: pick(colour, n++) });
      };
      const next = () => {
        // Start a ripple by itself every so often, if nobody is tapping.
        if (++quiet > 14 && ripples.length < 1) { add(rand(COLS), rand(ROWS)); quiet = 0; }
        const f = emptyFrame();
        // Share the hold limit between the ripples (19 keeps every message under 100 bytes).
        const budget = ripples.length ? Math.floor(19 / ripples.length) : 0;
        for (const rp of ripples) {
          const points = new Set();
          if (rp.r === 0) points.add(rp.row * COLS + rp.col);
          else {
            // Walk round the ring. Big rings get dotted so they fit the budget.
            const steps = Math.max(8, Math.round(2 * Math.PI * rp.r * 1.5));
            const candidates = [];
            for (let k = 0; k < steps; k++) {
              const a = (k / steps) * 2 * Math.PI;
              const col = Math.round(rp.col + rp.r * Math.cos(a));
              const row = Math.round(rp.row + rp.r * Math.sin(a));
              if (col >= 0 && col < COLS && row >= 0 && row < ROWS) {
                const i = row * COLS + col;
                if (!candidates.includes(i)) candidates.push(i);
              }
            }
            const every = Math.max(1, Math.ceil(candidates.length / budget));
            candidates.forEach((i, k) => { if (k % every === 0 && points.size < budget) points.add(i); });
          }
          // In mixed mode each ripple shifts colour as it grows.
          const c = colour === 'mixed' ? ALL[(ALL.indexOf(rp.c) + Math.floor(rp.r / 3)) % 3] : rp.c;
          for (const i of points) f[i] = c;
          rp.r++;
        }
        // A ripple is done once its ring has left the wall completely.
        for (let i = ripples.length - 1; i >= 0; i--) if (ripples[i].r > 21) ripples.splice(i, 1);
        return f;
      };
      next.touch = (col, row) => { add(col, row); quiet = 0; };
      add(5, 8);
      return next;
    },
  },
  {
    id: 'sweep',
    name: 'Sweep',
    description: 'A bar of light rolls up and down the wall.',
    create(colour) {
      let row = 0, dir = 1, pass = 0;
      return () => {
        const f = emptyFrame();
        for (let col = 0; col < COLS; col++) set(f, col, row, pick(colour, pass));
        row += dir;
        if (row === ROWS - 1 || row === 0) { dir = -dir; pass++; }
        return f;
      };
    },
  },
  {
    id: 'rain',
    name: 'Rain',
    description: 'Drops fall down the wall, their trails fading out behind them.',
    create(colour) {
      // The official controller can't dim a light, so the trail "fades" by flickering:
      // the hold right behind a drop is on 3 frames out of 4, the next 2 out of 4, the last 1 out of 4.
      const TRAIL = 3;
      const drops = [];
      let n = 0, frameNo = 0;
      return () => {
        if (drops.length < 5 && Math.random() < 0.45) drops.push({ col: rand(COLS), row: ROWS, c: pick(colour, n++), phase: rand(4) });
        const f = emptyFrame();
        for (const d of drops) {
          d.row--;
          set(f, d.col, d.row, d.c);
          const beat = (frameNo + d.phase) % 4;
          for (let k = 1; k <= TRAIL; k++) if (beat < 4 - k) set(f, d.col, d.row + k, d.c);
        }
        frameNo++;
        for (let i = drops.length - 1; i >= 0; i--) if (drops[i].row < -TRAIL) drops.splice(i, 1);
        return f;
      };
    },
  },
  {
    id: 'sparkle',
    name: 'Sparkle',
    description: 'Random holds twinkle on and off.',
    create(colour) {
      let lit = [];
      let n = 0;
      return () => {
        // Swap out a few sparkles each frame.
        for (let k = 0; k < 4 && lit.length; k++) lit.splice(rand(lit.length), 1);
        while (lit.length < 18) lit.push({ i: rand(ROWS * COLS), c: pick(colour, n++) });
        const f = emptyFrame();
        for (const s of lit) f[s.i] = s.c;
        return f;
      };
    },
  },
  {
    id: 'snake',
    name: 'Snake',
    description: 'A snake wanders around the wall. Its head is a different colour.',
    create(colour) {
      const body = [{ col: 5, row: 9 }];
      let dir = { col: 0, row: 1 };
      const length = 14;
      const bodyColour = colour === 'mixed' ? GREEN : colour;
      const headColour = colour === 'mixed' ? RED : colour === RED ? BLUE : RED;
      const free = (p) => p.col >= 0 && p.col < COLS && p.row >= 0 && p.row < ROWS && !body.some((b) => b.col === p.col && b.row === p.row);
      return () => {
        const head = body[0];
        const turns = [dir, { col: dir.row, row: dir.col }, { col: -dir.row, row: -dir.col }];
        // Mostly keep going straight, sometimes turn, never crash if avoidable.
        if (Math.random() < 0.25) turns.push(turns.shift());
        let moved = false;
        for (const t of turns) {
          const next = { col: head.col + t.col, row: head.row + t.row };
          if (free(next)) { body.unshift(next); dir = t; moved = true; break; }
        }
        if (!moved) body.reverse(); // stuck: turn around
        while (body.length > length) body.pop();
        const f = emptyFrame();
        body.forEach((b, i) => set(f, b.col, b.row, i === 0 ? headColour : bodyColour));
        return f;
      };
    },
  },
  {
    id: 'bounce',
    name: 'Bounce',
    description: 'Three balls bounce around with tails.',
    create(colour) {
      const balls = [0, 1, 2].map((k) => ({
        col: rand(COLS), row: rand(ROWS), dc: k % 2 ? 1 : -1, dr: k === 1 ? -1 : 1, c: pick(colour, k), trail: [],
      }));
      return () => {
        const f = emptyFrame();
        for (const b of balls) {
          b.trail.unshift({ col: b.col, row: b.row });
          b.trail.length = Math.min(b.trail.length, 4);
          if (b.col + b.dc < 0 || b.col + b.dc >= COLS) b.dc = -b.dc;
          if (b.row + b.dr < 0 || b.row + b.dr >= ROWS) b.dr = -b.dr;
          b.col += b.dc;
          b.row += b.dr;
          for (const t of b.trail) set(f, t.col, t.row, b.c);
          set(f, b.col, b.row, b.c);
        }
        return f;
      };
    },
  },
  {
    id: 'spiral',
    name: 'Spiral',
    description: 'A tail of light spirals in from the edges and back out.',
    create(colour) {
      // Build the spiral path once: outside edge inwards.
      const path = [];
      let top = ROWS - 1, bottom = 0, left = 0, right = COLS - 1;
      while (left <= right && bottom <= top) {
        for (let c = left; c <= right; c++) path.push([c, bottom]);
        for (let r = bottom + 1; r <= top; r++) path.push([right, r]);
        if (bottom < top) for (let c = right - 1; c >= left; c--) path.push([c, top]);
        if (left < right) for (let r = top - 1; r > bottom; r--) path.push([left, r]);
        bottom++; top--; left++; right--;
      }
      const loop = path.concat(path.slice(1, -1).reverse());
      let pos = 0;
      return () => {
        const f = emptyFrame();
        for (let k = 0; k < 12; k++) {
          const p = loop[(pos - k + loop.length) % loop.length];
          set(f, p[0], p[1], colour === 'mixed' ? ALL[Math.floor(k / 4)] : colour);
        }
        pos = (pos + 1) % loop.length;
        return f;
      };
    },
  },
];
