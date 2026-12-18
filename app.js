// Moonboard Lights: the main app page.
import { Moonboard, COLS, ROWS, emptyFrame, fitFrame, countLit } from './src/moonboard.js?v=6';
import { PRESETS } from './src/presets.js?v=1';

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

async function playLoop(run) {
  const next = state.preset.create(state.colour);
  log(`Playing ${state.preset.name} (speed ${state.speed}, ${$('careful').checked ? 'careful' : 'fast'} sending)`);
  while (state.playing && run === state.run) {
    const started = performance.now();
    const frame = fitFrame(next());
    show(frame);
    if (board.connected) {
      try {
        await board.sendFrame(frame);
      } catch (e) {
        log('Send failed: ' + e.message);
        if (/timed out/.test(e.message)) { board.disconnect(); updateStatus(); }
      }
    }
    const wait = SPEED_MS[state.speed - 1] - (performance.now() - started);
    await sleep(Math.max(0, wait));
  }
}

function start() {
  state.playing = true;
  state.run++;
  $('play').textContent = 'Stop';
  $('play').classList.add('stop');
  keepScreenOn(true);
  playLoop(state.run);
}

async function stop() {
  state.playing = false;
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

show(emptyFrame());
updateStatus();
