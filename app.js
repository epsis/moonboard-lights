// Moonboard Lights: the main app page.
import { Moonboard, COLS, ROWS, emptyFrame, fitFrame, countLit } from './src/moonboard.js?v=6';
import { PRESETS } from './src/presets.js?v=4';
import { GAMES } from './src/games.js?v=4';
import { createTextScroller, createLetterFlasher, isSupported, TEXT_HEIGHT } from './src/text.js?v=1';

const $ = (id) => document.getElementById(id);
const board = new Moonboard();

// Settings that change while the app runs.
const state = {
  preset: PRESETS[0],
  colour: 'mixed',
  speed: 6,
  playing: false,
  run: 0, // bumps each time playback restarts, so old loops stop
};

// Milliseconds between frames for speed 1 (slow) to 10 (fast).
const SPEED_MS = [500, 400, 320, 250, 200, 160, 130, 100, 80, 65];

// ---------- Log ----------
// The log is saved on the phone, so it survives a reload after a crash.
const LOG_KEY = 'moonboard-log';
try { $('log').textContent = localStorage.getItem(LOG_KEY) || ''; } catch {}
function log(msg) {
  const t = new Date().toLocaleString();
  $('log').textContent = (`[${t}] ${msg}\n` + $('log').textContent).slice(0, 8000);
  try { localStorage.setItem(LOG_KEY, $('log').textContent); } catch {}
}
$('copylog').onclick = async () => {
  try { await navigator.clipboard.writeText($('log').textContent); log('Log copied'); } catch { log('Copy failed'); }
};

// ---------- Wall preview ----------
const cells = [];
for (let row = ROWS - 1; row >= 0; row--) {
  for (let col = 0; col < COLS; col++) {
    const d = document.createElement('div');
    $('wall').appendChild(d);
    cells[row * COLS + col] = d;
  }
}
function show(frame) {
  for (let i = 0; i < frame.length; i++) cells[i].className = frame[i] ? 'c' + frame[i] : '';
  $('lit').textContent = countLit(frame);
}

// ---------- Connection ----------
function updateStatus() {
  const on = board.connected;
  $('status').classList.toggle('on', on);
  $('status-text').textContent = on ? `Connected to ${board.name || 'board'}` : 'Not connected';
  $('connect').textContent = on ? 'Disconnect' : 'Connect';
}

function applySendMode() {
  const careful = $('careful').checked;
  board.chunkSize = 20;
  board.writeMode = careful ? 'ack' : 'fast';
  board.chunkDelayMs = careful ? 0 : 10;
}

$('connect').onclick = async () => {
  if (board.connected) { board.disconnect(); updateStatus(); return; }
  try {
    $('status-text').textContent = 'Connecting…';
    board.disconnect();
    await board.connect();
    applySendMode();
    log('Connected');
  } catch (e) {
    log('Could not connect: ' + (e && (e.message || e.name) || String(e)));
  }
  updateStatus();
};

board.onDisconnect = () => { log('Board disconnected'); updateStatus(); };
$('careful').onchange = applySendMode;

if (!Moonboard.isSupported()) {
  $('unsupported').hidden = false;
  $('connect').disabled = true;
}

// ---------- Playback ----------
let wakeLock = null;
async function keepScreenOn(on) {
  try {
    if (on && navigator.wakeLock && !wakeLock) wakeLock = await navigator.wakeLock.request('screen');
    if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* not supported, that's fine */ }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Show a frame on screen and send it to the board, if connected.
async function pushFrame(frame) {
  frame = fitFrame(frame);
  show(frame);
  if (!board.connected) return;
  try {
    await board.sendFrame(frame);
  } catch (e) {
    log('Send failed: ' + e.message);
    if (/timed out/.test(e.message)) { board.disconnect(); updateStatus(); }
  }
}

async function playLoop(run) {
  const next = state.preset.create(state.colour);
  state.current = next;
  log(`Playing ${state.preset.name} (speed ${state.speed}, ${$('careful').checked ? 'careful' : 'fast'} sending)`);
  while (state.playing && run === state.run) {
    const started = performance.now();
    await pushFrame(next());
    const wait = SPEED_MS[state.speed - 1] - (performance.now() - started);
    await sleep(Math.max(0, wait));
  }
}

function start() {
  stopGame();
  resetTextButton();
  state.playing = true;
  state.run++;
  $('play').textContent = 'Stop';
  $('play').classList.add('stop');
  keepScreenOn(true);
  playLoop(state.run);
}

async function stop() {
  state.playing = false;
  resetTextButton();
  state.run++;
  $('play').textContent = 'Play';
  $('play').classList.remove('stop');
  keepScreenOn(false);
  show(emptyFrame());
  if (board.connected) {
    await sleep(50);
    try { await board.clear(); } catch (e) { log('Clear failed: ' + e.message); }
  }
}

// Restart the pattern so a new preset or colour takes effect straight away.
function restartIfPlaying() {
  if (state.playing) start();
}

$('play').onclick = () => (state.playing ? stop() : start());

$('speed').oninput = (e) => { state.speed = Number(e.target.value); };

document.querySelectorAll('[data-colour]').forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll('[data-colour]').forEach((x) => x.classList.toggle('on', x === b));
    state.colour = b.dataset.colour === 'mixed' ? 'mixed' : Number(b.dataset.colour);
    restartIfPlaying();
  };
});

// ---------- Tap the wall picture (Patterns tab) ----------
// Interactive presets like Ripple react to where you tap.
$('wall').addEventListener('pointerdown', (e) => {
  if (document.body.dataset.tab && document.body.dataset.tab !== 'patterns') return;
  const i = cells.indexOf(e.target);
  if (i < 0) return;
  const col = i % COLS, row = Math.floor(i / COLS);
  if (!state.playing || !state.preset.interactive) {
    // Switch to Ripple and start it.
    const ripple = PRESETS.find((p) => p.interactive);
    state.preset = ripple;
    document.querySelectorAll('.preset').forEach((x, k) => x.classList.toggle('on', PRESETS[k] === ripple));
    start();
  }
  // The play loop creates the pattern straight away, so it's ready for the touch.
  if (state.current && state.current.touch) state.current.touch(col, row);
});

// ---------- Preset list ----------
for (const p of PRESETS) {
  const b = document.createElement('button');
  b.className = 'preset' + (p === state.preset ? ' on' : '');
  const name = document.createElement('b');
  name.textContent = p.name;
  const desc = document.createElement('span');
  desc.textContent = p.description;
  b.append(name, desc);
  b.onclick = () => {
    state.preset = p;
    document.querySelectorAll('.preset').forEach((x) => x.classList.toggle('on', x === b));
    if (state.playing) restartIfPlaying(); else start();
  };
  $('presets').appendChild(b);
}

// ---------- Text ----------
const text = { playing: false, mode: 'scroll', pos: 'middle', colour: 'mixed', speed: 5 };
const TEXT_ROW = { top: 18 - TEXT_HEIGHT, middle: 7, bottom: 0 };

function resetTextButton() {
  text.playing = false;
  $('text-play').textContent = 'Play';
  $('text-play').classList.remove('stop');
}

async function textLoop(run) {
  const make = text.mode === 'scroll' ? createTextScroller : createLetterFlasher;
  const next = make($('text-input').value, text.colour, TEXT_ROW[text.pos]);
  log(`Showing text "${$('text-input').value}" (${text.mode}, speed ${text.speed})`);
  while (text.playing && run === state.run) {
    const started = performance.now();
    await pushFrame(next());
    // Text reads better a little slower than patterns.
    const wait = SPEED_MS[text.speed - 1] * 1.5 - (performance.now() - started);
    await sleep(Math.max(0, wait));
  }
}

function startText() {
  stopGame();
  state.playing = false;
  $('play').textContent = 'Play';
  $('play').classList.remove('stop');
  state.run++;
  text.playing = true;
  $('text-play').textContent = 'Stop';
  $('text-play').classList.add('stop');
  keepScreenOn(true);
  textLoop(state.run);
}

$('text-play').onclick = () => {
  if (text.playing) stop();
  else { $('text-input').blur(); startText(); }
};
const restartText = () => { if (text.playing) startText(); };

let textTimer = null;
$('text-input').addEventListener('input', () => {
  const bad = [...new Set([...$('text-input').value].filter((ch) => !isSupported(ch)))];
  $('text-warn').hidden = !bad.length;
  $('text-warn').textContent = bad.length ? `Can't show: ${bad.join(' ')} (they'll be skipped)` : '';
  clearTimeout(textTimer);
  textTimer = setTimeout(restartText, 500);
});
$('text-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); $('text-input').blur(); startText(); }
});
$('text-speed').oninput = (e) => { text.speed = Number(e.target.value); };

function chipGroup(attr, apply) {
  const chips = document.querySelectorAll(`[${attr}]`);
  chips.forEach((b) => {
    b.onclick = () => {
      chips.forEach((x) => x.classList.toggle('on', x === b));
      apply(b.getAttribute(attr));
      restartText();
    };
  });
}
chipGroup('data-tmode', (v) => { text.mode = v; });
chipGroup('data-tpos', (v) => { text.pos = v; });
chipGroup('data-tcolour', (v) => { text.colour = v === 'mixed' ? 'mixed' : Number(v); });

// ---------- Tabs ----------
document.querySelectorAll('[data-tab]').forEach((t) => {
  t.onclick = async () => {
    document.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('on', x === t));
    document.body.dataset.tab = t.dataset.tab;
    document.querySelectorAll('[data-panel]').forEach((p) => (p.hidden = p.dataset.panel !== t.dataset.tab));
    stopGame();
    await stop();
  };
});

// ---------- Games ----------
const games = { def: GAMES[0], game: null };

// While a game runs, the page can't scroll or zoom, so swipes only steer.
const viewport = document.querySelector('meta[name=viewport]');
const VIEWPORT_NORMAL = viewport.content;
let locked = false;
function setLock(on) {
  if (on === locked) return;
  locked = on;
  // Scroll so the wall sits just under the header, then lock.
  if (on) window.scrollTo(0, Math.max(0, $('wall').getBoundingClientRect().top + window.scrollY - document.querySelector('header').offsetHeight - 8));
  document.body.classList.toggle('locked', on);
  viewport.content = on ? VIEWPORT_NORMAL + ', maximum-scale=1, user-scalable=no' : VIEWPORT_NORMAL;
}
document.addEventListener('touchmove', (e) => { if (locked) e.preventDefault(); }, { passive: false });
const isRunning = () => !!(games.game && !games.game.over);

// Best scores are kept on the phone.
const bestKey = (id) => `moonboard-best-${id}`;
function getBest(id) {
  try { return Number(localStorage.getItem(bestKey(id))) || 0; } catch { return 0; }
}
function showScores(score) {
  $('game-score').textContent = score;
  $('game-best').textContent = Math.max(getBest(games.def.id), score);
}

function stopGame() {
  setLock(false);
  if (!games.game) return;
  games.game = null;
  state.run++;
  $('game-start').textContent = 'Start';
}

async function gameLoop(run) {
  const game = games.game;
  const alive = () => run === state.run && games.game === game;
  while (alive()) {
    const started = performance.now();
    await pushFrame(game.tick());
    game.redraw = false;
    $('game-msg').textContent = game.message;
    showScores(game.score);
    if (game.over) {
      log(`${games.def.name} over, score ${game.score}`);
      if (game.score > getBest(games.def.id)) {
        try { localStorage.setItem(bestKey(games.def.id), game.score); } catch {}
        $('game-msg').textContent = game.message + ' · New best!';
      }
      $('game-start').textContent = 'Play again';
      setLock(false);
      return;
    }
    // Wait for the next step, but show your moves straight away in games that allow it.
    while (alive() && performance.now() - started < game.interval) {
      if (game.redraw && game.draw) {
        game.redraw = false;
        await pushFrame(game.draw());
      } else {
        await sleep(15);
      }
    }
  }
}

function startGame() {
  // Stop any pattern or text first.
  resetTextButton();
  state.playing = false;
  $('play').textContent = 'Play';
  $('play').classList.remove('stop');
  state.run++;
  games.game = games.def.create();
  $('game-start').textContent = 'Stop';
  $('game-msg').textContent = games.game.message;
  keepScreenOn(true);
  setLock(true);
  log(`Started ${games.def.name}`);
  gameLoop(state.run);
}

$('game-start').onclick = async () => {
  if (isRunning()) {
    stopGame();
    $('game-msg').textContent = 'Stopped';
    await stop(); // clears the wall
  } else startGame();
};

function sendInput(action) {
  if (games.game && !games.game.over) games.game.input(action);
}

// Arrow buttons. Holding a button repeats it (handy for the Pong paddle).
document.querySelectorAll('[data-action]').forEach((b) => {
  let timer = null;
  const press = (e) => {
    e.preventDefault();
    sendInput(b.dataset.action);
    clearInterval(timer);
    const repeats = games.def.id === 'pong' || (games.def.id === 'drop' && b.dataset.action !== 'turn');
    if (repeats) timer = setInterval(() => sendInput(b.dataset.action), games.def.id === 'drop' ? 120 : 90);
  };
  const release = () => { clearInterval(timer); timer = null; };
  b.addEventListener('pointerdown', press);
  b.addEventListener('pointerup', release);
  b.addEventListener('pointercancel', release);
  b.addEventListener('pointerleave', release);
});

// Swiping: while a game runs, swipe anywhere on the screen (not just the wall picture).
// A direction fires as soon as your finger has moved far enough, without waiting for you
// to lift it, and you can keep steering in the same swipe (for example up, then left).
const onGamesTab = () => document.body.dataset.tab === 'games';
const SWIPE_STEP = { snake: 16, pong: 14 }; // pixels of movement per step
let swipe = null;

document.addEventListener('touchstart', (e) => {
  if (!onGamesTab() || e.target.closest('button, input, select, a, summary')) return;
  const t = e.touches[0];
  swipe = { x: t.clientX, y: t.clientY, moved: false, onWall: !!e.target.closest('#wall') };
}, { passive: true });

document.addEventListener('touchmove', (e) => {
  if (!swipe) return;
  if (isRunning()) e.preventDefault();
  const t = e.touches[0];
  const dx = t.clientX - swipe.x;
  const dy = t.clientY - swipe.y;
  const step = SWIPE_STEP[games.def.id] || 16;
  if (games.def.id === 'pong') {
    // Pong: drag sideways and the paddle follows, one column per step.
    if (Math.abs(dx) >= step) {
      const n = Math.trunc(dx / step);
      for (let k = 0; k < Math.abs(n); k++) sendInput(n > 0 ? 'right' : 'left');
      swipe.x += n * step;
      swipe.y = t.clientY;
      swipe.moved = true;
    }
    return;
  }
  if (Math.max(Math.abs(dx), Math.abs(dy)) >= step) {
    if (Math.abs(dx) > Math.abs(dy)) sendInput(dx > 0 ? 'right' : 'left');
    else sendInput(dy > 0 ? 'down' : 'up');
    swipe.x = t.clientX; // start measuring the next turn from here
    swipe.y = t.clientY;
    swipe.moved = true;
  }
}, { passive: false });

document.addEventListener('touchend', (e) => {
  if (!swipe) return;
  const { onWall, moved } = swipe;
  swipe = null;
  if (moved) return;
  // A tap: start the game from the wall picture, or turn the piece in Stack Drop.
  if (!isRunning()) { if (onWall) { e.preventDefault(); startGame(); } }
  else if (games.def.id === 'drop') { e.preventDefault(); sendInput('tap'); }
});
document.addEventListener('touchcancel', () => { swipe = null; });

// Mouse click on a computer.
$('wall').addEventListener('click', () => {
  if (!onGamesTab()) return;
  if (!isRunning()) startGame();
  else if (games.def.id === 'drop') sendInput('tap');
});

// Keyboard arrows, for testing on a computer.
document.addEventListener('keydown', (e) => {
  const map = { ArrowUp: games.def.id === 'drop' ? 'turn' : 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', ' ': 'turn' };
  if (map[e.key] && games.game) { e.preventDefault(); sendInput(map[e.key]); }
});

function selectGame(g) {
  games.def = g;
  document.querySelectorAll('#game-list button').forEach((x) => x.classList.toggle('on', x.dataset.game === g.id));
  $('pad').dataset.game = g.id;
  $('game-hint').textContent = g.hint;
  stopGame();
  $('game-msg').textContent = g.description;
  showScores(0);
}
for (const g of GAMES) {
  const b = document.createElement('button');
  b.textContent = g.name;
  b.dataset.game = g.id;
  b.onclick = () => selectGame(g);
  $('game-list').appendChild(b);
}
selectGame(games.def);

show(emptyFrame());
updateStatus();
