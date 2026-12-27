'use strict';
const $ = (id) => document.getElementById(id);
const show = (id) =>
  document.querySelectorAll('section').forEach((el) => (el.hidden = el.id !== id));
class BridgeError extends Error {}
const fail = (msg) => {
  throw new BridgeError(msg);
};
const base = 'http://127.0.0.1:8765/';
const lifetime = 180000;
let pc,
  deadline,
  watchdog,
  poll,
  expired = false;
let offer, answer, capture;
function clearPairing() {
  document.querySelectorAll('textarea').forEach((t) => (t.value = ''));
  const qr = $('qr');
  if (qr) {
    qr.width = 0;
    qr.remove();
  }
  if ($('code')) $('code').textContent = '';
  offer = answer = null;
  for (const id of ['copy', 'start', 'check', 'prepare']) if ($(id)) $(id).onclick = null;
}
function end(message) {
  if (expired) return;
  expired = true;
  clearTimeout(deadline);
  clearTimeout(watchdog);
  clearInterval(poll);
  capture?.getTracks().forEach((t) => t.stop());
  if (pc) {
    pc.onconnectionstatechange = pc.oniceconnectionstatechange = pc.ontrack = null;
    pc.getReceivers().forEach((r) => r.track?.stop());
    pc.close();
  }
  window.dispatchEvent(new Event('bridgeStop'));
  const player = $('player');
  if (player) {
    player.onpause = player.onplaying = null;
    player.pause();
    player.srcObject = null;
  }
  clearPairing();
  $('reason').textContent = message;
  show('ended');
}
$('stop').onclick = () => end('Session closed.');
window.addEventListener('pagehide', () => end('Page closed.'));
function guard(fn) {
  return async () => {
    try {
      if (!expired) await fn();
    } catch (e) {
      end(
        e instanceof BridgeError
          ? e.message
          : 'Could not start. Check this tab, the copied text and network permissions, then pair again.'
      );
    }
  };
}
function startPeer(until, connected) {
  if (expired || until <= Date.now()) fail('Invitation expired.');
  pc = new RTCPeerConnection({ iceServers: [], bundlePolicy: 'max-bundle' });
  deadline = setTimeout(
    () => end('Pairing timed out. Create a fresh invitation.'),
    until - Date.now()
  );
  pc.oniceconnectionstatechange = () => {
    if (['closed', 'failed', 'disconnected'].includes(pc.iceConnectionState))
      end('Local network connection lost. Pair again.');
  };
  pc.onconnectionstatechange = () => {
    if (expired) return;
    if (pc.connectionState === 'connected') {
      clearTimeout(watchdog);
      connected();
    } else if (['disconnected', 'failed', 'closed'].includes(pc.connectionState)) {
      end('Connection ended. Pair again to resume.');
    }
  };
}
function monitor() {
  clearTimeout(deadline);
  if (pc.connectionState !== 'connected')
    watchdog = setTimeout(
      () => end('No connection. Check local network access and Wi-Fi isolation.'),
      25000
    );
}
// Only exchange direct UDP host candidates on private networks or via mDNS.
function local(line) {
  const p = line.split(/ +/),
    host = p[4] || '';
  if (
    !/^a=candidate:/.test(line) ||
    p[2]?.toLowerCase() !== 'udp' ||
    p[6] !== 'typ' ||
    p[7] !== 'host'
  )
    return false;
  return (
    /^[a-z0-9-]{1,63}\.local\.?$/i.test(host) ||
    (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(host) &&
      /^\d+(\.\d+){3}$/.test(host)) ||
    /^(f[cd][0-9a-f]{2}|fe[89ab][0-9a-f]):[a-f0-9:]+$/i.test(host)
  );
}
function checkDirection(sdp, direction) {
  const lines = sdp
    .split('\r\n')
    .filter((l) => /^a=(sendonly|recvonly|inactive|sendrecv)$/.test(l));
  if (lines.length !== 1 || lines[0] !== 'a=' + direction)
    fail('Expected one-way audio. Create a fresh invitation.');
}
function validate(sdp) {
  if (typeof sdp !== 'string' || sdp.length > 20000) fail('Invalid pairing description.');
  const lines = sdp.split('\r\n');
  if (
    /[^\x20-\x7e\r\n]/.test(sdp) ||
    /[\r\n]/.test(sdp.replaceAll('\r\n', '')) ||
    lines.filter((l) => l.startsWith('m=')).length !== 1 ||
    !/^m=audio [1-9]\d* UDP\/TLS\/RTP\/SAVPF /m.test(sdp) ||
    !/^a=fingerprint:sha-256 /im.test(sdp) ||
    !lines.some(local) ||
    lines.some((l) => l.startsWith('a=candidate:') && !local(l))
  )
    fail(
      'Expected one encrypted audio track with a local address. Check your Wi-Fi and browser permissions.'
    );
}
async function gather(desc) {
  await pc.setLocalDescription(desc);
  if (pc.iceGatheringState !== 'complete')
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 4500);
      pc.onicegatheringstatechange = () => {
        if (pc.iceGatheringState === 'complete') {
          clearTimeout(timer);
          resolve();
        }
      };
    });
  const sdp = pc.localDescription.sdp
    .split('\r\n')
    .filter((l) => !l.startsWith('a=candidate:') || local(l))
    .join('\r\n');
  validate(sdp);
  checkDirection(sdp, desc.type === 'offer' ? 'sendonly' : 'recvonly');
  return sdp;
}
async function transform(bytes, stream) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const out = [];
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return new Uint8Array(out);
    if (out.length + value.length > 24000) {
      await reader.cancel();
      fail('Oversized pairing message.');
    }
    out.push(...value);
  }
}
async function pack(obj) {
  const zip = await transform(
    new TextEncoder().encode(JSON.stringify(obj)),
    new CompressionStream('deflate')
  );
  return (
    'AB1.' +
    btoa(String.fromCharCode(...zip))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replace(/=+$/, '')
  );
}
async function unpack(input) {
  if (input.length > 32000 || !/^AB1\.[\w-]+$/.test(input))
    fail('Invalid pairing text. Copy the full message.');
  const raw = atob(input.slice(4).replaceAll('-', '+').replaceAll('_', '/'));
  const bytes = await transform(
    Uint8Array.from(raw, (c) => c.charCodeAt(0)),
    new DecompressionStream('deflate')
  );
  const msg = JSON.parse(new TextDecoder().decode(bytes));
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) fail('Invalid pairing message.');
  validate(msg.sdp);
  return msg;
}
async function pairingCode() {
  const hash = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(offer + '|' + answer)
  );
  return [...new Uint8Array(hash).slice(0, 6)]
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('')
    .match(/..../g)
    .join(' ')
    .toUpperCase();
}
function verifyPair(msg, expected) {
  if (
    typeof msg.id !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(msg.id)
  )
    fail('Invalid pairing ID.');
  const expectedKeys = expected === 'offer' ? 'expires,id,sdp' : 'id,sdp';
  if (Object.keys(msg).sort().join(',') !== expectedKeys) fail('Invalid pairing message.');
  checkDirection(msg.sdp, expected === 'offer' ? 'sendonly' : 'recvonly');
}
function copyButton(btn, field) {
  $(btn).onclick = async () => {
    const el = $(field);
    try {
      await navigator.clipboard.writeText(el.value);
      $(btn).textContent = 'Copied ✓';
    } catch {
      el.closest('details')?.setAttribute('open', '');
      el.focus();
      el.select();
      $(btn).textContent = 'Select all and copy manually';
    }
  };
}
