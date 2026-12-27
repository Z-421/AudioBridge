const player = $('player');

$('play').onclick = async () => {
  try {
    await player.play();
  } catch {
    $('state').textContent = 'Try the audio controls below.';
  }
};
player.onplaying = () => {
  $('state').textContent = 'Listening';
  $('play').hidden = true;
};
player.onpause = () => {
  $('state').textContent = 'Paused';
  $('play').hidden = false;
};
function connected() {
  if (expired) return;
  clearPairing();
  monitor();
  show('live');
  if (poll) return;
  let previous, total;
  poll = setInterval(async () => {
    try {
      (await pc.getStats()).forEach((s) => {
        if (s.type !== 'inbound-rtp' || !s.jitterBufferEmittedCount) return;
        if (s.jitterBufferEmittedCount > previous) {
          const ms =
            ((s.jitterBufferDelay - total) * 1000) / (s.jitterBufferEmittedCount - previous);
          $('stats').textContent =
            'Receiver buffer · ' + Math.round(ms) + ' ms (excludes network and output)';
        }
        previous = s.jitterBufferEmittedCount;
        total = s.jitterBufferDelay;
      });
    } catch {}
  }, 2000);
}
$('prepare').onclick = guard(async () => {
  show('wait');
  offer = $('invite').value.trim();
  const prefix = location.origin + location.pathname + '#';
  if (offer.startsWith(prefix)) offer = offer.slice(prefix.length);
  else if (offer.startsWith('https://')) fail('Use the invitation for this receiver page.');
  const msg = await unpack(offer);
  verifyPair(msg, 'offer');
  $('invite').value = '';
  if (!Number.isSafeInteger(msg.expires) || msg.expires > Date.now() + lifetime + 30000)
    fail('Check the invitation and device clocks.');
  startPeer(msg.expires, connected);
  pc.ontrack = ({ track, receiver }) => {
    if (track.kind !== 'audio') return end('Unexpected media type.');
    player.srcObject = new MediaStream([track]);
    try {
      if ('jitterBufferTarget' in receiver) receiver.jitterBufferTarget = 30;
    } catch {}
    track.onended = () => end('Sender stopped.');
  };
  await pc.setRemoteDescription({ type: 'offer', sdp: msg.sdp });
  const sdp = await gather(await pc.createAnswer());
  const result = await pack({ id: msg.id, sdp });
  if (expired) return;
  answer = result;
  const code = await pairingCode();
  if (expired) return;
  $('reply').value = answer;
  $('code').textContent = code;
  copyButton('copy', 'reply');
  show('verify');
});
function readHash() {
  if (!location.hash) return;
  const token = location.hash.slice(1);
  history.replaceState(null, '', location.pathname);
  if (!pc && !expired && token.length <= 32000 && token.startsWith('AB1.')) {
    $('invite').value = token;
    $('instructions').textContent = 'Invitation loaded. Tap Prepare reply to continue.';
  }
}
readHash();
window.addEventListener('hashchange', readHash);
