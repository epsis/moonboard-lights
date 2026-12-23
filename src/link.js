// Linking a second phone, for two-player games.
//
// Uses PeerJS (vendor/peerjs.min.js, MIT licence) to open a direct WebRTC connection
// between the two phones. PeerJS's free public server only helps the phones find each
// other using the room code; game messages then go phone to phone.

const PREFIX = 'moonboard-lights-room-';
let loading = null;

function loadPeerJs() {
  if (window.Peer) return Promise.resolve(window.Peer);
  loading = loading || new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = new URL('../vendor/peerjs.min.js', import.meta.url).href;
    s.onload = () => resolve(window.Peer);
    s.onerror = () => { loading = null; reject(new Error('Could not load the linking code')); };
    document.head.appendChild(s);
  });
  return loading;
}

function makeCode() {
  return String(1000 + Math.floor(Math.random() * 9000));
}

function explain(err) {
  const type = err && err.type;
  if (type === 'peer-unavailable') return 'No game found with that code. Check the number on the other phone.';
  if (type === 'network' || type === 'server-error' || type === 'socket-error') return 'Could not reach the linking server. Check both phones are online.';
  if (type === 'browser-incompatible') return 'This browser cannot link phones.';
  return (err && err.message) || 'Linking failed';
}

/**
 * Host a room on this phone. Calls handlers.onJoin() when the other phone connects,
 * handlers.onData(msg) for each message, handlers.onLeave() when it disconnects.
 * Resolves to { code, send(msg), close() }.
 */
export async function hostRoom(handlers) {
  const Peer = await loadPeerJs();
  for (let attempt = 0; attempt < 4; attempt++) {
    const code = makeCode();
    const peer = new Peer(PREFIX + code);
    let conn = null;
    try {
      await new Promise((resolve, reject) => {
        peer.on('open', resolve);
        peer.on('error', reject);
        setTimeout(() => reject(new Error('Could not reach the linking server. Check this phone is online.')), 15000);
      });
    } catch (e) {
      peer.destroy();
      if (e && e.type === 'unavailable-id') continue; // code taken, try another
      throw new Error(explain(e));
    }
    peer.on('connection', (c) => {
      if (conn && conn.open) { c.close(); return; } // only one guest
      conn = c;
      c.on('open', () => handlers.onJoin && handlers.onJoin());
      c.on('data', (d) => handlers.onData && handlers.onData(d));
      c.on('close', () => { if (conn === c) conn = null; handlers.onLeave && handlers.onLeave(); });
    });
    return {
      code,
      send(msg) { if (conn && conn.open) conn.send(msg); },
      get connected() { return !!(conn && conn.open); },
      close() { peer.destroy(); },
    };
  }
  throw new Error('Could not get a room code, try again');
}

/** Join a room by its code. Same handlers (onData, onLeave). Resolves to { send(msg), close() }. */
export async function joinRoom(code, handlers) {
  const Peer = await loadPeerJs();
  const peer = new Peer();
  try {
    const conn = await new Promise((resolve, reject) => {
      peer.on('error', reject);
      peer.on('open', () => {
        const c = peer.connect(PREFIX + code.trim(), { reliable: true });
        c.on('open', () => resolve(c));
        c.on('error', reject);
      });
      setTimeout(() => reject(new Error('Timed out. Check the code and that the host is still waiting.')), 15000);
    });
    conn.on('data', (d) => handlers.onData && handlers.onData(d));
    conn.on('close', () => handlers.onLeave && handlers.onLeave());
    return { send(msg) { if (conn.open) conn.send(msg); }, close() { peer.destroy(); } };
  } catch (e) {
    peer.destroy();
    throw new Error(explain(e));
  }
}
