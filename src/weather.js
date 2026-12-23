// Local weather from Open-Meteo (free, no account or key needed): https://open-meteo.com
// plus wall animations for each kind of weather.

import { COLS, ROWS, GREEN, BLUE, RED, emptyFrame } from './moonboard.js?v=6';
import { getGlyph } from './text.js?v=2';

// ---------- Fetching ----------

/** Current weather and today's high/low for a place. */
export async function fetchWeather(lat, lon) {
  const url = 'https://api.open-meteo.com/v1/forecast'
    + `?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}`
    + '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day,wind_speed_10m'
    + '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max'
    + '&timezone=auto&forecast_days=1';
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Weather service error (${res.status})`);
  const d = await res.json();
  const c = d.current;
  return {
    temp: c.temperature_2m,
    feels: c.apparent_temperature,
    code: c.weather_code,
    isDay: c.is_day === 1,
    wind: c.wind_speed_10m,
    humidity: c.relative_humidity_2m,
    high: d.daily.temperature_2m_max[0],
    low: d.daily.temperature_2m_min[0],
    rainChance: d.daily.precipitation_probability_max ? d.daily.precipitation_probability_max[0] : null,
    timezone: d.timezone,
    time: c.time,
  };
}

/** Look up a town or city by name. Returns [{ name, detail, lat, lon }]. */
export async function searchPlace(name) {
  const res = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=5&language=en&format=json`);
  if (!res.ok) throw new Error(`Place search error (${res.status})`);
  const d = await res.json();
  return (d.results || []).map((r) => ({
    name: r.name,
    detail: [r.admin1, r.country].filter(Boolean).join(', '),
    lat: r.latitude,
    lon: r.longitude,
  }));
}

/** Ask the phone where it is. */
export function locate() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error('This browser cannot share your location. Search for your town instead.')); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
      (e) => reject(new Error(e.code === 1 ? 'Location permission was denied. Search for your town instead.' : 'Could not get your location. Search for your town instead.')),
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 10 * 60 * 1000 },
    );
  });
}

// ---------- Describing ----------

// WMO weather codes, grouped into the kinds we animate.
export function describe(code, isDay) {
  if (code === 0) return { kind: isDay ? 'sun' : 'night', text: isDay ? 'Clear' : 'Clear night', icon: isDay ? '☀️' : '🌙' };
  if (code === 1 || code === 2) return { kind: isDay ? 'partly' : 'night', text: code === 1 ? 'Mostly clear' : 'Partly cloudy', icon: isDay ? '⛅' : '☁️' };
  if (code === 3) return { kind: 'cloud', text: 'Overcast', icon: '☁️' };
  if (code === 45 || code === 48) return { kind: 'fog', text: 'Fog', icon: '🌫️' };
  if (code >= 51 && code <= 57) return { kind: 'rain', text: 'Drizzle', icon: '🌦️' };
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return { kind: 'rain', text: code >= 80 ? 'Showers' : 'Rain', icon: '🌧️' };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { kind: 'snow', text: 'Snow', icon: '🌨️' };
  if (code >= 95) return { kind: 'storm', text: 'Thunderstorm', icon: '⛈️' };
  return { kind: 'cloud', text: 'Cloudy', icon: '☁️' };
}

// ---------- On the wall ----------

function set(f, col, row, c) {
  if (col >= 0 && col < COLS && row >= 0 && row < ROWS) f[row * COLS + col] = c;
}
const rand = (n) => Math.floor(Math.random() * n);

// Draw a number in the 3×5 font, centred across the wall, with its top row at `top`.
// Returns the column just after the last digit.
function drawNumber(f, text, top, colour) {
  const chars = [...text].map((ch) => getGlyph(ch) || ['.']);
  const width = chars.reduce((a, g) => a + g[0].length, 0) + chars.length - 1;
  let col = Math.floor((COLS - width) / 2);
  chars.forEach((g) => {
    g.forEach((bits, y) => { for (let x = 0; x < bits.length; x++) if (bits[x] === '#') set(f, col + x, top - y, colour); });
    col += g[0].length + 1;
  });
  return col - 1;
}

/**
 * The temperature as big digits, centred on the wall, with a one-hold degree sign at the
 * top right (left off if there's no room, like for -12). Blue when it's 10° or colder,
 * green when mild, red from 30°.
 */
export function temperatureFrame(temp) {
  const t = Math.round(temp);
  const colour = t <= 10 ? BLUE : t >= 30 ? RED : GREEN;
  const f = emptyFrame();
  const top = 11;
  const end = drawNumber(f, String(t), top, colour);
  if (end + 1 < COLS) set(f, end + 1, top, colour);
  return f;
}

// A water drop outline, 5 wide and 7 tall.
const DROP = [[2, 6], [1, 5], [3, 5], [0, 4], [4, 4], [0, 3], [4, 3], [0, 2], [4, 2], [1, 1], [2, 1], [3, 1]];
// The inside of the drop, bottom row first, used to fill it up to the humidity.
const DROP_INSIDE = [[[1, 2], [2, 2], [3, 2]], [[1, 3], [2, 3], [3, 3]], [[1, 4], [2, 4], [3, 4]]];

/**
 * Humidity: a blue water drop that fills with green in thirds up to the humidity (full is
 * about 100%), then the humidity as a blue number. Repeats.
 */
export function createHumidityAnimation(humidity) {
  const h = Math.max(0, Math.min(100, Math.round(humidity)));
  const fullRows = Math.round((h / 100) * DROP_INSIDE.length);
  let step = 0;
  return () => {
    const f = emptyFrame();
    const phase = step % 32;
    step++;
    // "100" is too many holds for one message, so at 100% the full drop stays up instead.
    if (phase < 14 || h >= 100) {
      // The drop, filling up one row at a time.
      // (Drawn just left of centre, which keeps the message short enough when it's full.)
      for (const [dx, dy] of DROP) set(f, 2 + dx, 6 + dy, BLUE);
      const rows = Math.min(fullRows, Math.floor(Math.min(phase, 13) / 3));
      for (let r = 0; r < rows; r++) for (const [dx, dy] of DROP_INSIDE[r]) set(f, 2 + dx, 6 + dy, GREEN);
      return f;
    }
    drawNumber(f, String(h), 11, BLUE);
    return f;
  };
}

// Shapes as [dx, dy] from their bottom-left corner.
const BIG_CLOUD = [
  [2, 2], [3, 2],
  [1, 1], [2, 1], [3, 1], [4, 1], [5, 1],
  [0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [6, 0],
];
const SMALL_CLOUD = [[1, 1], [2, 1], [0, 0], [1, 0], [2, 0], [3, 0]];
const SUN_DISC = [ // a round 5×5 sun
  [1, 0], [2, 0], [3, 0],
  [0, 1], [1, 1], [2, 1], [3, 1], [4, 1],
  [0, 2], [1, 2], [2, 2], [3, 2], [4, 2],
  [0, 3], [1, 3], [2, 3], [3, 3], [4, 3],
  [1, 4], [2, 4], [3, 4],
];
const SMALL_SUN = [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]];
// A crescent moon tilted 45°, opening towards the top right.
const MOON = [
  [2, 6], [3, 6], [1, 5], [2, 5], [0, 4], [1, 4], [0, 3], [0, 2], [1, 1],
  [6, 2], [6, 3], [5, 1], [5, 2], [4, 0], [4, 1], [3, 0], [2, 0],
];
const BOLT = [[2, 4], [1, 3], [2, 2], [1, 1], [0, 0]];
const FLAKE = [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]];

function draw(f, shape, col, row, c) {
  for (const [dx, dy] of shape) set(f, col + dx, row + dy, c);
}

/** Returns a "next frame" function animating this kind of weather. */
export function createWeatherAnimation(kind) {
  let step = 0;

  if (kind === 'sun') {
    return () => {
      // A big round red sun. Its edge pulses (the corners of the disc blink) every half second.
      const f = emptyFrame();
      const big = step % 6 < 3;
      draw(f, big ? SUN_DISC : SUN_DISC.filter(([x, y]) => x > 0 && x < 4 && y > 0 && y < 4 || (x === 2 || y === 2)), 3, 7, RED);
      step++;
      return f;
    };
  }
  if (kind === 'night') {
    const stars = [[9, 15], [9, 10], [3, 16]];
    return () => {
      // A tilted blue crescent moon with green stars twinkling one after another.
      const f = emptyFrame();
      draw(f, MOON, 1, 7, BLUE);
      stars.forEach(([c, r], i) => { if ((step + i * 3) % 9 < 6) set(f, c, r, GREEN); });
      step++;
      return f;
    };
  }
  if (kind === 'partly') {
    return () => {
      // A red sun behind a blue cloud that drifts slowly back and forth.
      const f = emptyFrame();
      draw(f, SMALL_SUN, 6, 11, RED);
      const sway = [0, 0, 1, 1, 1, 0, 0, -1, -1, -1][Math.floor(step / 3) % 10];
      draw(f, BIG_CLOUD, 1 + sway, 8, BLUE);
      step++;
      return f;
    };
  }
  if (kind === 'cloud') {
    return () => {
      // A big cloud and a small one drifting across in opposite directions.
      const f = emptyFrame();
      const span = COLS + 8;
      const t = Math.floor(step / 3);
      draw(f, BIG_CLOUD, ((t + 9) % span) - 7, 10, BLUE); // starts on the wall, moving right
      draw(f, SMALL_CLOUD, COLS - 4 - ((t + 4) % span) + 4, 5, BLUE); // moving left
      step++;
      return f;
    };
  }
  if (kind === 'fog') {
    return () => {
      // Two long bands of fog sliding past each other.
      const f = emptyFrame();
      [[6, 1], [10, -1]].forEach(([row, dir]) => {
        const gap = ((Math.floor(step / 2) * dir) % COLS + COLS) % COLS;
        for (let c = 0; c < COLS; c++) if (c !== gap && (c + 1) % COLS !== gap) set(f, c, row, GREEN);
      });
      step++;
      return f;
    };
  }
  if (kind === 'snow') {
    const flakes = [{ c: 1, r: 17 }, { c: 6, r: 11 }, { c: 3, r: 5 }];
    return () => {
      // Three big snowflakes drifting slowly down.
      const f = emptyFrame();
      for (const fl of flakes) {
        if (step % 3 === 0) fl.r--;
        if (fl.r < -3) { fl.r = ROWS; fl.c = rand(COLS - 2); }
        draw(f, FLAKE, fl.c, fl.r, BLUE);
      }
      step++;
      return f;
    };
  }
  // Rain and storms: a big blue cloud with drops falling from it, starting one empty row
  // below the cloud so the two don't merge. Storms flash red lightning.
  const drops = [];
  return () => {
    const f = emptyFrame();
    draw(f, BIG_CLOUD, 2, 14, BLUE);
    const flash = kind === 'storm' && step % 12 < 3;
    if (drops.length < (kind === 'storm' ? 3 : 5) && step % 2 === 0) drops.push({ c: 2 + rand(7), r: 12 }); // row 13 stays dark
    for (const d of drops) {
      d.r--;
      if (!flash) set(f, d.c, d.r, BLUE); // drops pause while the lightning flashes, to stay within the limit
    }
    for (let i = drops.length - 1; i >= 0; i--) if (drops[i].r < 0) drops.splice(i, 1);
    if (flash) draw(f, BOLT, 4, 8, RED);
    step++;
    return f;
  };
}
