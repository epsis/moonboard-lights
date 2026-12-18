// Moonboard LED kit: Bluetooth connection and message encoding.
//
// What we know about the official controller (tested on a real board, Dec 2026):
// - It speaks the Nordic UART service. We write text to its RX characteristic.
// - A frame is a text message like  l#S0,P35,E197#
//     S = green (start), P = blue (hand), E = red (finish). Any other letter shows blue.
//     The numbers are LED addresses 0..197 (see ledIndex below).
// - Writes go out in chunks of at most 20 bytes.
// - Limits found by testing: a message longer than about 100 bytes (about 22 lit holds)
//   makes the controller crash and disconnect, and each message replaces the whole board.
//
// Reference: Boardsesh's Moonboard protocol code (Apache-2.0),
// https://github.com/boardsesh/boardsesh/tree/main/packages/shared/moonboard-ble-protocol

export const VERSION = 6;

export const COLS = 11;
export const ROWS = 18;

export const UART_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
export const UART_RX = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';

// Colour codes. 0 means off.
export const OFF = 0;
export const GREEN = 1;
export const BLUE = 2;
export const RED = 3;
const LETTER = { [GREEN]: 'S', [BLUE]: 'P', [RED]: 'E' };

// Safe limits for one frame on the official controller.
export const MAX_HOLDS = 22;
export const MAX_BYTES = 100;

/** LED address for a hold. col 0..10 (left to right), row 0..17 (bottom to top). */
export function ledIndex(col, row) {
  // The LED strip snakes up column 0, down column 1, up column 2, and so on.
  return col * ROWS + (col % 2 === 0 ? row : ROWS - 1 - row);
}

/** A frame is an array of ROWS*COLS colour codes, indexed by row * COLS + col. */
export function emptyFrame() {
  return new Uint8Array(ROWS * COLS);
}

/** Turn a frame into the text message the controller understands. */
export function encodeFrame(frame) {
  const parts = [];
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const colour = frame[row * COLS + col];
      if (colour) parts.push(LETTER[colour] + ledIndex(col, row));
    }
  }
  return 'l#' + parts.join(',') + '#';
}

/** Count lit holds in a frame. */
export function countLit(frame) {
  let n = 0;
  for (const c of frame) if (c) n++;
  return n;
}

/**
 * Return a copy of the frame that is safe to send: at most MAX_HOLDS lit holds and
 * at most MAX_BYTES once encoded. Extra holds are dropped from the end.
 */
export function fitFrame(frame) {
  const out = Uint8Array.from(frame);
  let lit = 0;
  for (let i = 0; i < out.length; i++) {
    if (!out[i]) continue;
    if (lit >= MAX_HOLDS) out[i] = OFF;
    else lit++;
  }
  for (let i = out.length - 1; i >= 0 && encodeFrame(out).length > MAX_BYTES; i--) out[i] = OFF;
  return out;
}

export class Moonboard {
  constructor() {
    this.device = null;
    this.rx = null;
    this.chunkSize = 20;
    this.writeTimeoutMs = 3000;
    // 'ack': wait for the board to confirm each chunk (slower, safe).
    // 'fast': don't wait for confirmation.
    this.writeMode = 'ack';
    // Gap after each chunk, in either mode, so the board's buffer can keep up.
    this.chunkDelayMs = 0;
    this.isConnected = false;
    this.onDisconnect = () => {};
  }

  static isSupported() {
    return typeof navigator !== 'undefined' && !!navigator.bluetooth;
  }

  // Tracked ourselves: some iPhone Bluetooth browsers don't keep gatt.connected up to date.
  get connected() {
    return this.isConnected && !!this.rx;
  }

  get name() {
    return this.device ? this.device.name : '';
  }

  async connect() {
    this.device = await navigator.bluetooth.requestDevice({
      filters: [{ namePrefix: 'Moonboard' }, { namePrefix: 'MoonBoard' }, { services: [UART_SERVICE] }],
      optionalServices: [UART_SERVICE],
    });
    this.device.addEventListener('gattserverdisconnected', () => {
      this.isConnected = false;
      this.rx = null;
      this.onDisconnect();
    });
    const server = await this.device.gatt.connect();
    const service = await server.getPrimaryService(UART_SERVICE);
    this.rx = await service.getCharacteristic(UART_RX);
    this.canWriteFast = !!(this.rx.properties && this.rx.properties.writeWithoutResponse);
    this.isConnected = true;
  }

  disconnect() {
    try { if (this.device) this.device.gatt.disconnect(); } catch {}
    this.isConnected = false;
    this.rx = null;
  }

  // Give up on a write that never finishes, instead of hanging forever.
  _withTimeout(promise) {
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('The board stopped answering (write timed out)')), this.writeTimeoutMs);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
  }

  /** Send a text message, split into chunks. Messages queue up so they never overlap. */
  sendText(text) {
    const job = (this._queue || Promise.resolve()).catch(() => {}).then(() => this._send(text));
    this._queue = job;
    return job;
  }

  async _send(text) {
    if (!this.rx) throw new Error('Not connected');
    const bytes = new TextEncoder().encode(text);
    for (let i = 0; i < bytes.length; i += this.chunkSize) {
      const chunk = bytes.slice(i, i + this.chunkSize);
      const fast = this.writeMode === 'fast' && this.canWriteFast && this.rx.writeValueWithoutResponse;
      let write;
      if (fast) write = this.rx.writeValueWithoutResponse(chunk);
      else if (this.rx.writeValueWithResponse) write = this.rx.writeValueWithResponse(chunk);
      else write = this.rx.writeValue(chunk);
      await this._withTimeout(write);
      if (this.chunkDelayMs && i + this.chunkSize < bytes.length) await new Promise((r) => setTimeout(r, this.chunkDelayMs));
    }
    return bytes.length;
  }

  /** Send a frame. Unless unsafe is true, it is trimmed to the controller's limits first. */
  sendFrame(frame, unsafe = false) {
    return this.sendText(encodeFrame(unsafe ? frame : fitFrame(frame)));
  }

  clear() {
    return this.sendText('l##');
  }
}
