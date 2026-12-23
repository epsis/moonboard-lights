// Playable games for the wall.
//
// Each game has create(), which returns an object with:
//   tick()        advance one step and return the frame to show
//   input(action) 'up' | 'down' | 'left' | 'right' from the on-screen buttons or a swipe
//   interval      milliseconds until the next tick (games speed up as you go)
//   score, over   shown in the app
// Every frame stays at 22 lit holds or fewer, the most the official controller accepts.

import { COLS, ROWS, GREEN, BLUE, RED, emptyFrame, encodeFrame, countLit, MAX_HOLDS, MAX_BYTES } from './moonboard.js?v=6';
import { getGlyph } from './text.js?v=2';

// Draw one 3×5 character with its bottom-left corner at (col, row).
function drawChar(frame, ch, col, row, colour) {
  const glyph = getGlyph(ch);
  if (!glyph) return;
  glyph.forEach((bits, y) => {
    for (let x = 0; x < bits.length; x++) if (bits[x] === '#') set(frame, col + x, row + 4 - y, colour);
  });
}

function set(frame, col, row, c) {
  if (col >= 0 && col < COLS && row >= 0 && row < ROWS) frame[row * COLS + col] = c;
}
function rand(n) {
  return Math.floor(Math.random() * n);
}

const DIRS = { up: [0, 1], down: [0, -1], left: [-1, 0], right: [1, 0] };

// ---------------------------------------------------------------- Snake
// Body green, head red, food blue. The snake can grow to 21 holds, so with the food that's
// the full 22 the controller allows. Reaching that length wins the game. If a frame would
// go over the 100-byte message limit, the very tip of the tail is left out of that frame.
const SNAKE_MAX = 21;

function createSnake() {
  const body = [[5, 4], [5, 3], [5, 2]]; // head first, [col, row]
  let dir = DIRS.up;
  const queue = []; // turns pressed between ticks
  let food = null;
  const game = { score: 0, over: false, won: false, interval: 320, message: 'Eat the blue food' };

  const onBody = (c, r) => body.some(([bc, br]) => bc === c && br === r);
  function placeFood() {
    let c, r;
    do { c = rand(COLS); r = rand(ROWS); } while (onBody(c, r));
    food = [c, r];
  }
  placeFood();

  function draw() {
    const f = emptyFrame();
    body.forEach(([c, r], i) => set(f, c, r, i === 0 ? RED : GREEN));
    if (food) set(f, food[0], food[1], BLUE);
    // Too long for one message? Leave out the tail tip, one hold at a time.
    for (let k = body.length - 1; k > 0 && encodeFrame(f).length > MAX_BYTES; k--) set(f, body[k][0], body[k][1], 0);
    return f;
  }

  game.input = (action) => {
    const d = DIRS[action];
    if (!d) return;
    const last = queue.length ? queue[queue.length - 1] : dir;
    // Ignore turning straight back into yourself, and repeats.
    if ((d[0] === -last[0] && d[1] === -last[1]) || (d[0] === last[0] && d[1] === last[1])) return;
    if (queue.length < 3) queue.push(d);
  };

  game.tick = () => {
    if (game.over) return draw();
    if (queue.length) dir = queue.shift();
    const [hc, hr] = body[0];
    const next = [hc + dir[0], hr + dir[1]];
    const hitsWall = next[0] < 0 || next[0] >= COLS || next[1] < 0 || next[1] >= ROWS;
    const ate = food && next[0] === food[0] && next[1] === food[1];
    // Moving into the tail's current spot is fine, because the tail moves away.
    const hitsSelf = body.slice(0, ate ? body.length : body.length - 1).some(([c, r]) => c === next[0] && r === next[1]);
    if (hitsWall || hitsSelf) {
      game.over = true;
      game.message = `Game over! Score ${game.score}`;
      return draw();
    }
    body.unshift(next);
    if (ate) {
      game.score++;
      game.interval = Math.max(140, game.interval - 12);
      if (body.length >= SNAKE_MAX) {
        game.over = true;
        game.won = true;
        food = null;
        game.message = `You filled the wall's limit! Score ${game.score}`;
        return draw();
      }
      placeFood();
      game.message = `Score ${game.score}`;
    } else {
      body.pop();
    }
    return draw();
  };

  return game;
}

// ---------------------------------------------------------------- Pong
// Green paddle at the bottom, red paddle at the top, blue ball. First to 5 points wins.
// Against the computer you are green. With two players, player 2 is red and moves with
// the 'p2left' / 'p2right' actions (from the same phone or a second phone).
const PADDLE = 3;
const WIN_SCORE = 5;

// Computer skill levels: how often it moves its paddle, whether it works out where the
// ball will land, and the starting and fastest speed (ms per step).
const PONG_LEVELS = {
  easy: { follow: 0.45, predict: false, start: 170, fastest: 95 },
  medium: { follow: 0.7, predict: false, start: 150, fastest: 75 },
  hard: { follow: 0.85, predict: true, aimError: 0.12, start: 130, fastest: 60 },
};

function createPong(options = {}) {
  const twoPlayer = !!options.twoPlayer;
  const level = PONG_LEVELS[options.level] || PONG_LEVELS.medium;
  const game = {
    score: 0, score2: 0, over: false, interval: level.start, twoPlayer,
    message: twoPlayer ? 'Green is at the bottom, red at the top' : 'You are the green paddle at the bottom',
  };
  let you = 4;          // left column of your paddle (bottom row)
  let cpu = 4;          // left column of the computer's paddle (top row)
  let cpuScore = 0;
  let ball, vel, serveWait, hits;
  let scoreShow = 0; // ticks left showing the score on the wall
  let aimOffset = 0; // how far off the computer's aim is for this rally

  function serve(towardsYou) {
    ball = [5, towardsYou ? 11 : 6];
    vel = [Math.random() < 0.5 ? -1 : 1, towardsYou ? -1 : 1];
    serveWait = 6; // pause a few ticks before the ball moves
    hits = 0;
  }
  // The game gets slowly faster: a little with every paddle hit and every point, and it
  // never resets during a game.
  function speedUp(ms) {
    game.interval = Math.max(level.fastest, game.interval - ms);
  }

  // Where will the ball be when it reaches the top row? (Follows the wall bounces.)
  function landingColumn() {
    let [c, r] = ball;
    let [vc, vr] = vel;
    for (let i = 0; i < 40 && r < ROWS - 1; i++) {
      if (c + vc < 0 || c + vc >= COLS) vc = -vc;
      c += vc;
      r += vr;
    }
    return c;
  }
  serve(true);

  // The score as two big digits: red's at the top, green's at the bottom.
  function drawScore() {
    const f = emptyFrame();
    drawChar(f, String(cpuScore), 4, 10, RED);
    drawChar(f, String(game.score), 4, 3, GREEN);
    return f;
  }

  function draw() {
    if (scoreShow > 0 || game.over) return drawScore();
    const f = emptyFrame();
    for (let k = 0; k < PADDLE; k++) {
      set(f, you + k, 0, GREEN);
      set(f, cpu + k, ROWS - 1, RED);
    }
    if (ball) set(f, ball[0], ball[1], BLUE);
    return f;
  }

  game.input = (action) => {
    if (action === 'left') you = Math.max(0, you - 1);
    if (action === 'right') you = Math.min(COLS - PADDLE, you + 1);
    if (twoPlayer && action === 'p2left') cpu = Math.max(0, cpu - 1);
    if (twoPlayer && action === 'p2right') cpu = Math.min(COLS - PADDLE, cpu + 1);
    game.redraw = true;
  };
  game.draw = draw;

  game.tick = () => {
    if (game.over) return draw();
    if (scoreShow > 0) { scoreShow--; return draw(); }

    // Computer paddle follows the ball, but only every other tick and with mistakes.
    if (!twoPlayer && vel[1] > 0 && Math.random() < level.follow) {
      const target = (level.predict && ball[1] > 4 ? landingColumn() + aimOffset : ball[0]) - 1;
      if (target < cpu) cpu = Math.max(0, cpu - 1);
      else if (target > cpu) cpu = Math.min(COLS - PADDLE, cpu + 1);
    }

    if (serveWait > 0) { serveWait--; return draw(); }

    let [c, r] = ball;
    let [vc, vr] = vel;
    // Bounce off the side walls.
    if (c + vc < 0 || c + vc >= COLS) vc = -vc;
    let nc = c + vc;
    let nr = r + vr;

    // Reaching a paddle row?
    if (nr === 0 || nr === ROWS - 1) {
      const bottom = nr === 0; // reaching the green (bottom) paddle?
      const left = bottom ? you : cpu;
      // Forgiving edges: a ball arriving just beside the paddle, or passing over its
      // corner diagonally, still counts as a hit.
      // (The computer doesn't get this help.)
      const slack = nr === 0 || twoPlayer ? 1 : 0;
      const near = (x) => x >= left - slack && x < left + PADDLE + slack;
      if (near(nc) || near(c)) {
        // Hit. Where it hits the paddle sets the new sideways direction.
        const spot = nc - left; // 0, 1 or 2 in the middle; outside that on the edges
        vc = spot <= 0 ? -1 : spot >= PADDLE - 1 ? 1 : vc;
        vr = -vr;
        nr = r;
        nc = Math.min(COLS - 1, Math.max(0, c + vc));
        hits++;
        speedUp(3);
        // Each time you return the ball, the computer may misjudge it.
        aimOffset = bottom && level.aimError && Math.random() < level.aimError ? (Math.random() < 0.5 ? -2 : 2) : 0;
      } else {
        // Missed: point to the other side.
        if (nr === 0) cpuScore++; else game.score++;
        game.score2 = cpuScore;
        game.message = twoPlayer ? `Green ${game.score} : ${cpuScore} Red` : `You ${game.score} : ${cpuScore} Computer`;
        if (game.score >= WIN_SCORE || cpuScore >= WIN_SCORE) {
          game.over = true;
          game.won = game.score > cpuScore;
          if (twoPlayer) game.message = game.won ? `Green wins ${game.score} : ${cpuScore}!` : `Red wins ${cpuScore} : ${game.score}!`;
          else game.message = game.won ? `You win ${game.score} : ${cpuScore}!` : `Computer wins ${cpuScore} : ${game.score}`;
          ball = null;
          return draw();
        }
        speedUp(5);
        serve(nr !== 0);
        scoreShow = 12; // about 1.5 seconds of score before the next serve
        return draw();
      }
    }
    ball = [nc, nr];
    vel = [vc, vr];
    return draw();
  };

  return game;
}

// ---------------------------------------------------------------- Stack Drop
// Our own falling-block puzzle in a 4-column well in the middle of the wall.
// Fill a row of 4 to clear it. Tap the screen to turn a piece.
// The wall can only light so many holds at once, so if the stack gets so big that the
// next piece wouldn't fit in one message, the wall is overloaded and the game ends.
const WELL_LEFT = 3; // wall columns 3 to 6 (D to G), which keeps messages short
const WELL_WIDTH = 4;
const PIECE_MAX = 4; // biggest piece, in blocks
// Shapes as [x, y] cells, y going up, with how often each turns up.
const PIECES = [
  { shape: [[0, 0], [1, 0]], weight: 3 },                   // pair
  { shape: [[0, 0], [1, 0], [2, 0]], weight: 3 },           // bar
  { shape: [[0, 0], [1, 0], [0, 1]], weight: 3 },           // corner
  { shape: [[0, 0], [1, 0], [0, 1], [1, 1]], weight: 2 },   // block
  { shape: [[0, 0], [2, 0]], weight: 2 },                   // split: two blocks with a gap
  { shape: [[0, 0], [1, 1]], weight: 2 },                   // step: two blocks on a diagonal
  { shape: [[0, 0], [1, 0], [2, 0], [3, 0]], weight: 1 },   // long bar
];
const PIECE_TOTAL = PIECES.reduce((n, p) => n + p.weight, 0);
function randomPiece() {
  let r = Math.random() * PIECE_TOTAL;
  for (const p of PIECES) if ((r -= p.weight) < 0) return p.shape;
  return PIECES[0].shape;
}

function createDrop() {
  const game = { score: 0, over: false, interval: 380, message: 'Fill a row of 4 to clear it' };
  const settled = new Map(); // "x,y" -> colour
  let piece = null;
  let pieceCount = 0;
  let lines = 0;

  const key = (x, y) => `${x},${y}`;
  const cellsOf = (p) => p.shape.map(([dx, dy]) => [p.x + dx, p.y + dy]);
  const fits = (p) => cellsOf(p).every(([x, y]) => x >= 0 && x < WELL_WIDTH && y >= 0 && !settled.has(key(x, y)));

  function normalise(shape) {
    const minX = Math.min(...shape.map((c) => c[0]));
    const minY = Math.min(...shape.map((c) => c[1]));
    return shape.map(([x, y]) => [x - minX, y - minY]);
  }

  function spawn() {
    const shape = randomPiece();
    const width = Math.max(...shape.map((c) => c[0])) + 1;
    const height = Math.max(...shape.map((c) => c[1])) + 1;
    piece = { shape, x: Math.floor((WELL_WIDTH - width) / 2), y: ROWS - height, c: [GREEN, BLUE, RED][pieceCount++ % 3] };
    if (!fits(piece)) end('The well is full!');
  }

  function end(reason) {
    game.over = true;
    game.message = `${reason} Score ${game.score}`;
  }

  function lock() {
    for (const [x, y] of cellsOf(piece)) settled.set(key(x, y), piece.c);
    piece = null;
    // Clear full rows, moving everything above down.
    let cleared = 0;
    for (let y = 0; y < ROWS; y++) {
      let full = true;
      for (let x = 0; x < WELL_WIDTH; x++) if (!settled.has(key(x, y))) full = false;
      if (!full) continue;
      cleared++;
      const moved = new Map();
      for (const [k, c] of settled) {
        const [x, yy] = k.split(',').map(Number);
        if (yy < y) moved.set(k, c);
        else if (yy > y) moved.set(key(x, yy - 1), c);
      }
      settled.clear();
      for (const [k, c] of moved) settled.set(k, c);
      y--; // check the same row again
    }
    if (cleared) {
      lines += cleared;
      game.score += [0, 1, 3, 6][Math.min(cleared, 3)];
      game.interval = Math.max(110, 380 - lines * 20);
      game.message = `Score ${game.score}`;
    }
    if (overloaded()) { end('Wall overloaded!'); return; }
    spawn();
  }

  // Would the stack plus the biggest possible piece still fit in one message?
  function overloaded() {
    const f = emptyFrame();
    for (const k of settled.keys()) {
      const [x, y] = k.split(',').map(Number);
      set(f, WELL_LEFT + x, y, GREEN);
    }
    return countLit(f) + PIECE_MAX > MAX_HOLDS || encodeFrame(f).length + PIECE_MAX * 5 > MAX_BYTES;
  }

  function tryMove(dx, dy) {
    if (!piece) return false;
    const moved = { ...piece, x: piece.x + dx, y: piece.y + dy };
    if (!fits(moved)) return false;
    piece = moved;
    return true;
  }

  function rotate() {
    if (!piece) return;
    const shape = normalise(piece.shape.map(([x, y]) => [y, -x]));
    // Try in place, then nudged left or right so turning near a side still works.
    for (const nudge of [0, -1, 1, -2]) {
      const turned = { ...piece, shape, x: piece.x + nudge };
      if (fits(turned)) { piece = turned; return; }
    }
  }

  function draw() {
    const f = emptyFrame();
    for (const [k, c] of settled) {
      const [x, y] = k.split(',').map(Number);
      set(f, WELL_LEFT + x, y, c);
    }
    if (piece) for (const [x, y] of cellsOf(piece)) set(f, WELL_LEFT + x, y, piece.c);
    return f;
  }

  game.input = (action) => {
    if (game.over) return;
    if (action === 'left') tryMove(-1, 0);
    if (action === 'right') tryMove(1, 0);
    if (action === 'tap' || action === 'turn') rotate();
    if (action === 'down' && !tryMove(0, -1)) lock();
    game.redraw = true;
  };

  game.tick = () => {
    if (game.over) return draw();
    if (!piece) spawn();
    else if (!tryMove(0, -1)) lock();
    return draw();
  };

  game.draw = draw;
  spawn();
  return game;
}

export const GAMES = [
  { id: 'snake', name: 'Snake', hint: 'Swipe anywhere to steer', description: 'Steer the snake (red head) to eat the blue food. Don\'t hit the edge or yourself.', create: createSnake },
  { id: 'pong', name: 'Pong', hint: 'Drag sideways to move your paddle', description: 'Bounce the ball past the computer. First to 5 wins, and it speeds up as you go.', create: createPong },
  { id: 'drop', name: 'Stack Drop', hint: 'Tap to turn · swipe to move · swipe down to drop', description: 'Blocks fall down a 4-wide well. Fill a row to clear it. Tap to turn, swipe to move, swipe down to drop. Let the stack grow too big and the wall overloads.', create: createDrop },
];
