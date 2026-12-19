// Playable games for the wall.
//
// Each game has create(), which returns an object with:
//   tick()        advance one step and return the frame to show
//   input(action) 'up' | 'down' | 'left' | 'right' from the on-screen buttons or a swipe
//   interval      milliseconds until the next tick (games speed up as you go)
//   score, over   shown in the app
// Every frame stays at 22 lit holds or fewer, the most the official controller accepts.

import { COLS, ROWS, GREEN, BLUE, RED, emptyFrame } from './moonboard.js?v=6';

function set(frame, col, row, c) {
  if (col >= 0 && col < COLS && row >= 0 && row < ROWS) frame[row * COLS + col] = c;
}
function rand(n) {
  return Math.floor(Math.random() * n);
}

const DIRS = { up: [0, 1], down: [0, -1], left: [-1, 0], right: [1, 0] };

// ---------------------------------------------------------------- Snake
// Body green, head red, food blue. The snake can grow to 18 holds, which keeps every
// message under the controller's 100-byte limit. Reaching that length wins the game.
const SNAKE_MAX = 18;

function createSnake() {
  const body = [[5, 4], [5, 3], [5, 2]]; // head first, [col, row]
  let dir = DIRS.up;
  const queue = []; // turns pressed between ticks
  let food = null;
  const game = { score: 0, over: false, won: false, interval: 320, message: 'Swipe or use the arrows to steer' };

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
// You are the green paddle at the bottom, the computer is the red paddle at the top,
// the ball is blue. First to 5 points wins.
const PADDLE = 3;
const WIN_SCORE = 5;

function createPong() {
  const game = { score: 0, over: false, interval: 140, message: 'Left and right move your paddle (bottom)' };
  let you = 4;          // left column of your paddle (bottom row)
  let cpu = 4;          // left column of the computer's paddle (top row)
  let cpuScore = 0;
  let ball, vel, serveWait, hits;

  function serve(towardsYou) {
    ball = [5, towardsYou ? 11 : 6];
    vel = [Math.random() < 0.5 ? -1 : 1, towardsYou ? -1 : 1];
    serveWait = 6; // pause a few ticks before the ball moves
    hits = 0;
    game.interval = 140;
  }
  serve(true);

  function draw() {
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
    game.held = action === 'left' || action === 'right' ? action : null;
  };

  game.tick = () => {
    if (game.over) return draw();

    // Computer paddle follows the ball, but only every other tick and with mistakes.
    if (vel[1] > 0 && Math.random() < 0.7) {
      const target = ball[0] - 1;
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
      const left = nr === 0 ? you : cpu;
      if (nc >= left && nc < left + PADDLE) {
        // Hit. Where it hits the paddle sets the new sideways direction.
        const spot = nc - left; // 0, 1 or 2
        vc = spot === 0 ? -1 : spot === 2 ? 1 : vc;
        vr = -vr;
        nr = r;
        nc = Math.min(COLS - 1, Math.max(0, c + vc));
        hits++;
        if (hits % 3 === 0) game.interval = Math.max(70, game.interval - 10);
      } else {
        // Missed: point to the other side.
        if (nr === 0) cpuScore++; else game.score++;
        game.message = `You ${game.score} : ${cpuScore} Computer`;
        if (game.score >= WIN_SCORE || cpuScore >= WIN_SCORE) {
          game.over = true;
          game.won = game.score > cpuScore;
          game.message = game.won ? `You win ${game.score} : ${cpuScore}!` : `Computer wins ${cpuScore} : ${game.score}`;
          ball = null;
          return draw();
        }
        serve(nr !== 0);
        return draw();
      }
    }
    ball = [nc, nr];
    vel = [vc, vr];
    return draw();
  };

  return game;
}

export const GAMES = [
  { id: 'snake', name: 'Snake', description: 'Steer the snake (red head) to eat the blue food. Don\'t hit the edge or yourself.', create: createSnake },
  { id: 'pong', name: 'Pong', description: 'Bounce the ball past the computer. First to 5 wins.', create: createPong },
];
