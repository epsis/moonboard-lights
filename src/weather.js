// Local weather from Open-Meteo (free, no account or key needed): https://open-meteo.com
// plus wall animations for each kind of weather.

import { COLS, ROWS, GREEN, BLUE, RED, emptyFrame } from './moonboard.js?v=6';
import { getGlyph } from './text.js?v=2';

// ---------- Fetching ----------

/** Current weather and today's high/low for a place. */
export async function fetchWeather(lat, lon) {
  const url = 'https://api.open-meteo.com/v1/forecast'
    + `?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}`
    + '&current=temperature_2m,apparent_temperature,weather_code,is_day,wind_speed_10m'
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

/** The temperature as big digits in the middle of the wall: blue when cold, green when mild, red when hot. */
export function temperatureFrame(temp) {
  const t = Math.round(temp);
  const text = String(t);
  const colour = t <= 10 ? BLUE : t >= 25 ? RED : GREEN;
  const f = emptyFrame();
  const widths = [...text].map((ch) => (getGlyph(ch) || ['.'])[0].length);
  const total = widths.reduce((a, w) => a + w, 0) + text.length - 1;
  let col = Math.floor((COLS - total) / 2);
  [...text].forEach((ch, k) => {
    const g = getGlyph(ch);
    if (g) g.forEach((bits, y) => { for (let x = 0; x < bits.length; x++) if (bits[x] === '#') set(f, col + x, 7 + 4 - y, colour); });
    col += widths[k] + 1;
  });
  return f;
}

// A small cloud shape, [dx, dy] from its bottom-left.
const CLOUD = [[1, 2], [2, 2], [0, 1], [1, 1], [2, 1], [3, 1], [0, 0], [1, 0], [2, 0], [3, 0], [4, 0]];
const SMALL_CLOUD = [[1, 1], [2, 1], [0, 0], [1, 0], [2, 0], [3, 0]];
function drawCloud(f, col, row, c, shape = CLOUD) {
  for (const [dx, dy] of shape) set(f, col + dx, row + dy, c);
}

/** Returns a "next frame" function animating this kind of weather. */
export function createWeatherAnimation(kind) {
  let step = 0;
  const drops = [];
  const flakes = [];

  if (kind === 'sun') {
    return () => {
      // A red sun with rays that pulse in and out.
      const f = emptyFrame();
      const cx = 5, cy = 10;
      for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0], [0, 0]]) set(f, cx + dx, cy + dy, RED);
      const reach = 2 + (step % 4 < 2 ? 0 : 1);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) set(f, cx + dx * reach, cy + dy * reach, RED);
      step++;
      return f;
    };
  }
  if (kind === 'night') {
    const stars = Array.from({ length: 8 }, () => [rand(COLS), 6 + rand(12)]);
    return () => {
      // A blue crescent moon with twinkling stars.
      const f = emptyFrame();
      for (const [dx, dy] of [[0, 1], [0, 0], [0, -1], [1, 2], [1, -2], [2, 2], [2, -2]]) set(f, 3 + dx, 12 + dy, BLUE);
      stars.forEach(([c, r], i) => { if ((step + i * 3) % 7 < 4) set(f, c, r, GREEN); });
      if (step % 9 === 0) stars[rand(stars.length)] = [rand(COLS), 6 + rand(12)];
      step++;
      return f;
    };
  }
  if (kind === 'partly' || kind === 'cloud') {
    return () => {
      // Clouds drifting across, with a small sun peeking out when it's partly cloudy.
      const f = emptyFrame();
      if (kind === 'partly') for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) set(f, 7 + dx, 13 + dy, RED);
      const x = (Math.floor(step / 2) % (COLS + 6)) - 5;
      drawCloud(f, x, 11, GREEN);
      if (kind === 'cloud') drawCloud(f, ((x + 9) % (COLS + 6)) - 5, 6, BLUE, SMALL_CLOUD);
      step++;
      return f;
    };
  }
  if (kind === 'fog') {
    return () => {
      // Dotted lines of fog sliding sideways.
      const f = emptyFrame();
      [4, 8, 12].forEach((row, k) => {
        for (let c = 0; c < COLS; c++) if ((c + step * (k % 2 ? 1 : -1) + 40) % 3 === 0) set(f, c, row, GREEN);
      });
      step++;
      return f;
    };
  }
  if (kind === 'snow') {
    return () => {
      // Slow, wobbly snowflakes.
      if (flakes.length < 9 && Math.random() < 0.4) flakes.push({ c: rand(COLS), r: ROWS - 1 });
      const f = emptyFrame();
      for (const fl of flakes) {
        if (step % 2 === 0) fl.r--;
        if (Math.random() < 0.3) fl.c = Math.max(0, Math.min(COLS - 1, fl.c + (Math.random() < 0.5 ? -1 : 1)));
        set(f, fl.c, fl.r, BLUE);
      }
      for (let i = flakes.length - 1; i >= 0; i--) if (flakes[i].r < 0) flakes.splice(i, 1);
      step++;
      return f;
    };
  }
  // Rain and storms: a cloud with drops falling from it. Storms add red lightning.
  return () => {
    const f = emptyFrame();
    drawCloud(f, 3, 14, GREEN);
    if (drops.length < 5 && Math.random() < 0.6) drops.push({ c: 3 + rand(5), r: 13 });
    for (const d of drops) {
      d.r--;
      set(f, d.c, d.r, BLUE);
    }
    for (let i = drops.length - 1; i >= 0; i--) if (drops[i].r < 0) drops.splice(i, 1);
    if (kind === 'storm' && step % 14 < 2) {
      for (const [c, r] of [[6, 12], [5, 11], [6, 10], [5, 9], [4, 8]]) set(f, c, r, RED);
    }
    step++;
    return f;
  };
}
