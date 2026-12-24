// Moonboard Lights: the main app page.
import { Moonboard, COLS, ROWS, emptyFrame, fitFrame, countLit } from './src/moonboard.js?v=6';
import { PRESETS } from './src/presets.js?v=6';
import { GAMES } from './src/games.js?v=6';
import { hostRoom, joinRoom } from './src/link.js?v=2';
import { fetchWeather, searchPlace, locate, describe, temperatureFrame, createWeatherAnimation, createHumidityAnimation } from './src/weather.js?v=10';
import { createTextScroller, createLetterFlasher, isSupported, TEXT_HEIGHT } from './src/text.js?v=2';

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
  shareFrame(frame);
  if (!board.connected) return frame;
  try {
    await board.sendFrame(frame);
  } catch (e) {
    log('Send failed: ' + e.message);
    if (/timed out/.test(e.message)) { board.disconnect(); updateStatus(); }
  }
  return frame;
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
  resetWeatherButton();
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
  resetWeatherButton();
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
  resetWeatherButton();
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

// ---------- Weather ----------
const wx = { loc: null, data: null, show: 'all', playing: false, fetchedAt: 0 };
const WX_KEY = 'moonboard-weather-place';
const WX_REFRESH_MS = 15 * 60 * 1000;

function resetWeatherButton() {
  wx.playing = false;
  $('wx-play').textContent = 'Show on wall';
  $('wx-play').classList.remove('stop');
}

function renderWeather() {
  const d = wx.data;
  $('wx-place').textContent = wx.loc ? wx.loc.label : 'Choose where to get the weather for.';
  $('wx-now').hidden = !d;
  $('wx-detail').hidden = !d;
  $('wx-play').disabled = !d;
  if (!d) return;
  const sky = describe(d.code, d.isDay);
  $('wx-icon').textContent = sky.icon;
  $('wx-temp').textContent = `${Math.round(d.temp)}°`;
  $('wx-text').textContent = sky.text;
  const bits = [`High ${Math.round(d.high)}°`, `Low ${Math.round(d.low)}°`, `Feels like ${Math.round(d.feels)}°`, `Humidity ${Math.round(d.humidity)}%`, `Wind ${Math.round(d.wind)} km/h`];
  if (d.rainChance != null) bits.push(`Rain ${d.rainChance}%`);
  $('wx-detail').textContent = bits.join(' · ');
}

async function loadWeather() {
  if (!wx.loc) return;
  try {
    wx.data = await fetchWeather(wx.loc.lat, wx.loc.lon);
    wx.fetchedAt = Date.now();
    if (wx.loc.fromGps && wx.data.timezone) {
      // Open-Meteo gives the time zone (like Australia/Melbourne), a handy name for the area.
      const area = wx.data.timezone.split('/').pop().replace(/_/g, ' ');
      wx.loc.label = `Your location (${area} area)`;
    }
    renderWeather();
  } catch (e) {
    $('wx-place').textContent = `${wx.loc.label}: ${e.message}`;
  }
}

function setPlace(loc) {
  wx.loc = loc;
  try { localStorage.setItem(WX_KEY, JSON.stringify(loc)); } catch {}
  $('wx-results').innerHTML = '';
  renderWeather();
  loadWeather();
}

try { const saved = JSON.parse(localStorage.getItem(WX_KEY)); if (saved && typeof saved.lat === 'number') wx.loc = saved; } catch {}
renderWeather();

$('wx-locate').onclick = async () => {
  $('wx-place').textContent = 'Finding you…';
  try {
    const p = await locate();
    setPlace({ lat: p.lat, lon: p.lon, label: 'Your location', fromGps: true });
  } catch (e) {
    $('wx-place').textContent = e.message;
  }
};

async function searchWeatherPlace() {
  const q = $('wx-search').value.trim();
  if (!q) return;
  $('wx-search').blur();
  $('wx-results').innerHTML = '';
  try {
    const places = await searchPlace(q);
    if (!places.length) { $('wx-results').textContent = 'No places found.'; return; }
    for (const p of places) {
      const b = document.createElement('button');
      const name = document.createElement('b');
      name.textContent = p.name + ' ';
      const detail = document.createElement('span');
      detail.textContent = p.detail;
      b.append(name, detail);
      b.onclick = () => setPlace({ lat: p.lat, lon: p.lon, label: p.detail ? `${p.name}, ${p.detail}` : p.name });
      $('wx-results').appendChild(b);
    }
  } catch (e) {
    $('wx-results').textContent = e.message;
  }
}
$('wx-go').onclick = searchWeatherPlace;
$('wx-search').addEventListener('keydown', (e) => { if (e.key === 'Enter') searchWeatherPlace(); });

document.querySelectorAll('[data-wshow]').forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll('[data-wshow]').forEach((x) => x.classList.toggle('on', x === b));
    wx.show = b.dataset.wshow;
    if (wx.playing) startWeather();
  };
});

// "Everything" cycles: temperature (4 s), sky (8 s), humidity (4 s). A single choice stays up.
async function weatherLoop(run) {
  const alive = () => wx.playing && run === state.run;
  log(`Showing weather (${wx.show})`);
  const only = wx.show !== 'all';
  const hold = (ms) => only ? 30000 : ms;
  async function animate(next, ms) {
    const until = performance.now() + ms;
    while (alive() && performance.now() < until) {
      const started = performance.now();
      await pushFrame(next());
      await sleep(Math.max(0, 160 - (performance.now() - started)));
    }
  }
  while (alive()) {
    if (Date.now() - wx.fetchedAt > WX_REFRESH_MS) await loadWeather();
    const d = wx.data;
    if (!d) return;
    if (wx.show === 'all' || wx.show === 'temp') {
      await pushFrame(temperatureFrame(d.temp));
      const until = performance.now() + hold(4000);
      while (alive() && performance.now() < until) await sleep(100);
    }
    if (!alive()) break;
    if (wx.show === 'all' || wx.show === 'sky') await animate(createWeatherAnimation(describe(d.code, d.isDay).kind), hold(8000));
    if (!alive()) break;
    if ((wx.show === 'all' || wx.show === 'humidity') && d.humidity != null) await animate(createHumidityAnimation(d.humidity), hold(5100));
  }
}

function startWeather() {
  stopGame();
  resetTextButton();
  state.playing = false;
  $('play').textContent = 'Play';
  $('play').classList.remove('stop');
  state.run++;
  wx.playing = true;
  $('wx-play').textContent = 'Stop';
  $('wx-play').classList.add('stop');
  keepScreenOn(true);
  weatherLoop(state.run);
}
$('wx-play').onclick = () => (wx.playing ? stop() : startWeather());

// ---------- Tabs ----------
document.querySelectorAll('[data-tab]').forEach((t) => {
  t.onclick = async () => {
    document.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('on', x === t));
    document.body.dataset.tab = t.dataset.tab;
    if (t.dataset.tab === 'weather' && wx.loc && Date.now() - wx.fetchedAt > 5 * 60 * 1000) loadWeather();
    document.querySelectorAll('[data-panel]').forEach((p) => (p.hidden = p.dataset.panel !== t.dataset.tab));
    stopGame();
    await stop();
  };
});

// ---------- Games ----------
const games = { def: GAMES[0], game: null, pmode: 'cpu', plevel: 'medium' };
// A second phone linked for two-player Pong. role is 'host' (the phone on the board) or 'guest'.
const link = { role: null, room: null };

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
function showScores(score, game) {
  const two = !!(game && game.twoPlayer) || isTwoPlayerPong();
  $('score-label').textContent = two ? 'Green' : 'Score';
  $('best-label').textContent = two ? 'Red' : 'Best';
  $('game-score').textContent = score;
  $('game-best').textContent = two ? ((game && game.score2) || 0) : Math.max(getBest(games.def.id), score);
}
const isTwoPlayerPong = () => games.def.id === 'pong' && games.pmode !== 'cpu';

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
    showScores(game.score, game);
    if (game.over) {
      log(`${games.def.name} over, score ${game.score}`);
      if (!game.twoPlayer && game.score > getBest(games.def.id)) {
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
  // Stop any pattern, text or weather first.
  resetTextButton();
  resetWeatherButton();
  state.playing = false;
  $('play').textContent = 'Play';
  $('play').classList.remove('stop');
  state.run++;
  games.game = games.def.create({ twoPlayer: isTwoPlayerPong(), level: games.plevel });
  $('game-start').textContent = 'Stop';
  $('game-msg').textContent = games.game.message;
  keepScreenOn(true);
  setLock(true);
  log(`Started ${games.def.name}`);
  gameLoop(state.run);
}

$('game-start').onclick = async () => {
  if (link.role === 'guest') {
    closeLink();
    setLock(false);
    $('game-start').textContent = 'Start';
    $('game-msg').textContent = 'Left the game';
    show(emptyFrame());
    return;
  }
  if (isRunning()) {
    stopGame();
    $('game-msg').textContent = 'Stopped';
    await stop(); // clears the wall
  } else startGame();
};

function sendInput(action) {
  if (link.role === 'guest') {
    // When the game is shown flipped, left and right swap too.
    if (link.flip) action = { left: 'right', right: 'left' }[action] || action;
    if (link.room) link.room.send({ t: 'in', a: action });
    return;
  }
  if (games.game && !games.game.over) games.game.input(action);
}

// ---------- Two phones ----------
// The host sends each frame (and the score) to the guest, so its wall picture matches.
function shareFrame(frame) {
  if (link.role !== 'host' || !link.room || !games.game) return;
  const g = games.game;
  link.room.send({ t: 'frame', f: Array.from(frame), m: g.message, a: g.score, b: g.score2 || 0 });
}

// Turn a frame upside down (180°), so the joining player's paddle is at the bottom.
function flipFrame(frame) {
  const out = emptyFrame();
  for (let i = 0; i < frame.length; i++) out[frame.length - 1 - i] = frame[i];
  return out;
}

// The joining phone shows the game, and puts it on its own board if one is connected.
// Frames can arrive faster than the board takes them, so only the newest is sent.
let guestLatest = null, guestBusy = false;
async function guestShow(frame) {
  guestLatest = link.flip ? flipFrame(frame) : frame;
  if (guestBusy) return;
  guestBusy = true;
  while (guestLatest) {
    const f = guestLatest;
    guestLatest = null;
    await pushFrame(f);
  }
  guestBusy = false;
}

function setLinkStatus(html) { $('link-status').innerHTML = html; }

function closeLink() {
  if (link.room) link.room.close();
  link.room = null;
  link.role = null;
  delete document.body.dataset.role;
  $('link-choose').hidden = false;
  $('link-join').hidden = true;
  setLinkStatus('The host is the phone connected to the board. The other phone joins with the code it shows.');
}

$('link-host').onclick = async () => {
  closeLink();
  setLinkStatus('Getting a room code…');
  try {
    link.role = 'host';
    link.room = await hostRoom({
      onJoin: () => { setLinkStatus('<b>Player 2 connected!</b> They control the red paddle. Press Start.'); log('Second phone joined'); },
      onLeave: () => { setLinkStatus('Player 2 left. They can rejoin with the same code.'); log('Second phone left'); },
      onData: (msg) => {
        if (!msg || msg.t !== 'in' || !games.game || games.def.id !== 'pong') return;
        const map = { left: 'p2left', right: 'p2right' };
        if (map[msg.a] && !games.game.over) games.game.input(map[msg.a]);
      },
    });
    $('link-choose').hidden = true;
    setLinkStatus(`On the other phone open this page, go to Games, Pong, 2 phones, Join, and enter:<div class="link-code">${link.room.code}</div>`);
    log(`Hosting room ${link.room.code}`);
  } catch (e) {
    link.role = null;
    setLinkStatus(e.message);
  }
};

$('link-join-show').onclick = () => {
  $('link-choose').hidden = true;
  $('link-join').hidden = false;
  $('link-code').focus();
};

async function joinGame() {
  const code = $('link-code').value.replace(/\D/g, '');
  if (code.length !== 4) { setLinkStatus('Enter the 4-digit code from the host phone.'); return; }
  $('link-code').blur();
  setLinkStatus('Joining…');
  try {
    link.role = 'guest';
    link.room = await joinRoom(code, {
      onData: (msg) => {
        if (!msg || msg.t !== 'frame') return;
        guestShow(Uint8Array.from(msg.f));
        $('game-msg').textContent = msg.m;
        $('score-label').textContent = 'Green';
        $('best-label').textContent = 'Red';
        $('game-score').textContent = msg.a;
        $('game-best').textContent = msg.b;
      },
      onLeave: () => {
        setLock(false);
        closeLink();
        $('game-start').textContent = 'Start';
        $('game-msg').textContent = 'The host phone disconnected.';
      },
    });
    document.body.dataset.role = 'guest';
    link.flip = $('link-flip').checked;
    $('link-join').hidden = true;
    setLinkStatus(`<b>Connected!</b> You are the red paddle${link.flip ? ' (shown at the bottom on this phone)' : ' at the top'}. ${board.connected ? 'The game will also show on your board. ' : ''}Waiting for the host to start.`);
    $('game-msg').textContent = 'Drag sideways or use the buttons';
    $('game-start').textContent = 'Leave';
    setLock(true);
    log(`Joined room ${code}`);
  } catch (e) {
    link.role = null;
    link.room = null;
    setLinkStatus(e.message);
  }
}
$('link-join-go').onclick = joinGame;
$('link-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') joinGame(); });

document.querySelectorAll('[data-pmode]').forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll('[data-pmode]').forEach((x) => x.classList.toggle('on', x === b));
    games.pmode = b.dataset.pmode;
    if (games.pmode !== 'link') closeLink();
    selectGame(games.def);
  };
});
document.querySelectorAll('[data-plevel]').forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll('[data-plevel]').forEach((x) => x.classList.toggle('on', x === b));
    games.plevel = b.dataset.plevel;
    stopGame();
  };
});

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
  if (games.def.id === 'pong') return; // Pong uses the multi-touch handler below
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
  if (link.role === 'guest') return;
  if (!isRunning()) { if (onWall) { e.preventDefault(); startGame(); } }
  else if (games.def.id === 'drop') { e.preventDefault(); sendInput('tap'); }
});
document.addEventListener('touchcancel', () => { swipe = null; });

// Pong: drag sideways and the paddle follows, one column per step. Several fingers work at
// once, so with two players on one phone the top half of the screen moves red, the bottom green.
const drags = new Map();
document.addEventListener('touchstart', (e) => {
  if (!onGamesTab() || games.def.id !== 'pong') return;
  for (const t of e.changedTouches) {
    if (t.target.closest && t.target.closest('button, input')) continue;
    const red = games.pmode === 'local' && t.clientY < window.innerHeight / 2;
    drags.set(t.identifier, { x: t.clientX, red });
  }
}, { passive: true });
document.addEventListener('touchmove', (e) => {
  if (!drags.size) return;
  for (const t of e.changedTouches) {
    const d = drags.get(t.identifier);
    if (!d) continue;
    const dx = t.clientX - d.x;
    const step = SWIPE_STEP.pong;
    if (Math.abs(dx) < step) continue;
    const n = Math.trunc(dx / step);
    const action = (d.red ? 'p2' : '') + (n > 0 ? 'right' : 'left');
    for (let k = 0; k < Math.abs(n); k++) sendInput(action);
    d.x += n * step;
    if (swipe) swipe.moved = true;
  }
}, { passive: false });
const endDrag = (e) => { for (const t of e.changedTouches) drags.delete(t.identifier); };
document.addEventListener('touchend', endDrag);
document.addEventListener('touchcancel', endDrag);

// Mouse click on a computer.
$('wall').addEventListener('click', () => {
  if (!onGamesTab() || link.role === 'guest') return;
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
  const pong = g.id === 'pong';
  $('pong-modes').hidden = !pong;
  $('pong-levels').hidden = !(pong && games.pmode === 'cpu');
  $('link-box').hidden = !(pong && games.pmode === 'link');
  if (!pong) closeLink();
  $('pad').dataset.game = pong && games.pmode === 'local' ? 'pong2' : g.id;
  $('game-hint').textContent = pong && games.pmode === 'local'
    ? 'Phone flat between you: top half of the screen moves red, bottom half green'
    : g.hint;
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
