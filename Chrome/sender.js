'use strict';
let tx, target, expires, id;
function paint(value) {
  try {
    $('qr').hidden = false;
    const qr = qrcode(0, 'L');
    qr.addData(value);
    qr.make();
    const n = qr.getModuleCount(),
      c = $('qr'),
      ctx = c.getContext('2d');
    c.width = c.height = (n + 8) * 6;
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#101620';
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) if (qr.isDark(i, j)) ctx.fillRect((j + 4) * 6, (i + 4) * 6, 6, 6);
  } catch {
    $('qr').hidden = true;
  }
}
let windowControl,
  originalURL,
  approved = false,
  captureStarted = false,
  port,
  site;
let keepVideos = false,
  navigating = false,
  navTimeout,
  wantsSync = false,
  rebinding = false;
function sourceChanged(tabId, change, tab) {
  if (expired || tabId !== target) return;
  const stop = () => end('Source page changed. Select the stream again.');
  if (change.discarded) return stop();
  if (change.url === undefined && !change.status) return;
  if (!keepVideos || !windowControl) {
    if (change.status === 'loading' || (change.url !== undefined && change.url !== originalURL))
      stop();
    return;
  }
  const next = change.url ?? tab?.url;
  if (!nextPlayback(originalURL, next)) return stop();
  originalURL = next;
  // During a full document load, keep the same peer but pause outgoing audio
  // until Chrome reports a completed, in-scope destination.
  if (change.status === 'loading') {
    navigating = true;
    capture.getAudioTracks()[0].enabled = false;
    clearTimeout(navTimeout);
    navTimeout = setTimeout(() => end('Video page took too long to load.'), 30000);
  }
  if (change.status === 'complete') {
    navigating = false;
    clearTimeout(navTimeout);
    capture.getAudioTracks()[0].enabled = true;
    if (wantsSync && !port) void enableSync(true);
  }
}
function sourceClosed(tabId) {
  if (tabId === target) end('Source tab closed.');
}
function sourceReplaced(added, removed) {
  sourceClosed(removed);
}
async function requireSource() {
  if (expired) fail('Session closed.');
  const tab = await chrome.tabs.get(target);
  if (
    expired ||
    tab.discarded ||
    tab.status === 'loading' ||
    !streamSite(tab.url) ||
    (originalURL && tab.url !== originalURL)
  )
    fail('Select a loaded YouTube or Twitch tab and open AudioBridge again.');
  return tab.url;
}
window.addEventListener('bridgeStop', () => {
  approved = false;
  clearTimeout(navTimeout);
  wantsSync = false;
  windowControl?.close();
  windowControl = null;
  originalURL = null;
  id = null;
  $('origin').textContent = '';
  $('origin').hidden = true;
  chrome.tabs.onUpdated.removeListener(sourceChanged);
  chrome.tabs.onRemoved.removeListener(sourceClosed);
  chrome.tabs.onReplaced.removeListener(sourceReplaced);
  port?.disconnect();
  port = null;
});
async function init() {
  target = Number(location.hash.slice(1));
  if (!Number.isSafeInteger(target) || target < 1) fail('Click AudioBridge on a stream tab.');
  history.replaceState(null, '', location.pathname);
  originalURL = await requireSource();
  if (expired) return;
  site = streamSite(originalURL);
  $('continueOption').hidden = !youtubePlayback(originalURL);
  $('origin').textContent = 'Selected source · ' + new URL(originalURL).hostname;
  $('origin').hidden = false;
  chrome.tabs.onUpdated.addListener(sourceChanged);
  chrome.tabs.onRemoved.addListener(sourceClosed);
  chrome.tabs.onReplaced.addListener(sourceReplaced);
  id = crypto.randomUUID();
  expires = Date.now() + lifetime;
  startPeer(expires, guard(beginCapture));
  tx = pc.addTransceiver('audio', { direction: 'sendonly' });
  const sdp = await gather(await pc.createOffer());
  const ticket = await pack({ id, expires, sdp });
  if (expired) return;
  offer = ticket;
  const updateRoute = () => {
    if (expired || !offer || !$('qr')) return;
    const hosted = $('hosted').checked;
    const receiver = hosted ? 'https://z-421.github.io/AudioBridge/' : base;
    $('route').textContent = hosted
      ? 'Open in Safari · ' + receiver
      : 'Local mode · Run python listen.py, then open ' +
        base +
        ' in Safari and paste the invitation.';
    $('ticket').value = receiver + '#' + offer;
    $('copy').textContent = 'Copy invitation';
    paint($('ticket').value);
  };
  $('hosted').checked = false;
  $('hosted').onchange = updateRoute;
  updateRoute();
  copyButton('copy', 'ticket');
  show('pair');
}
$('check').onclick = guard(async () => {
  $('check').disabled = true;
  answer = $('reply').value.trim();
  const msg = await unpack(answer);
  if (expired) return;
  verifyPair(msg, 'answer');
  if (msg.id !== id || Date.now() > expires) fail('Wrong or expired reply.');
  const code = await pairingCode();
  if (expired) return;
  clearPairing();
  $('code').textContent = code;
  show('confirm');
  $('start').onclick = guard(async () => {
    $('start').disabled = true;
    await requireSource();
    if (expired || Date.now() > expires) fail('Invitation expired.');
    clearPairing();
    approved = true;
    keepVideos = youtubePlayback(originalURL) && $('keep').checked;
    if (keepVideos)
      $('scope').textContent =
        'Sharing YouTube videos and autoplay in this tab. Leaving video pages ends sharing. Use Stop to disconnect.';
    $('sync').disabled = true;
    show('live');
    monitor();
    await pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp });
  });
});
async function beginCapture() {
  if (!approved || expired || captureStarted || pc.connectionState !== 'connected') return;
  captureStarted = true;
  await requireSource();
  if (expired) return;
  const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: target });
  if (expired || !streamId) fail('Could not access the selected tab.');
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId } },
    video: false,
  });
  if (expired) {
    stream.getTracks().forEach((t) => t.stop());
    return;
  }
  capture = stream;
  const [track] = stream.getAudioTracks();
  if (!track || stream.getTracks().length !== 1) fail('Expected one audio track.');
  track.onended = () => end('Source tab closed.');
  await requireSource();
  if (expired || pc.connectionState !== 'connected' || track.readyState !== 'live')
    fail('Connection ended before playback.');
  await tx.sender.replaceTrack(track);
  if (expired) return;
  $('state').textContent = 'Sending tab audio';
  $('sync').disabled = false;
  windowControl = followPlayer(chrome, target, () => originalURL, $('expand'), $('viewHint'));
  poll = setInterval(async () => {
    try {
      const reports = await pc.getStats();
      reports.forEach((s) => {
        if (
          !expired &&
          s.type === 'candidate-pair' &&
          s.nominated &&
          Number.isFinite(s.currentRoundTripTime)
        )
          $('stats').textContent =
            'Network round trip · ' +
            Math.round(s.currentRoundTripTime * 1000) +
            ' ms (excludes playout)';
      });
    } catch {}
  }, 2000);
}
navigator.locks.request('AudioBridge', { ifAvailable: true }, async (lock) => {
  if (!lock) return end('AudioBridge is already open.');
  await guard(init)();
  if (!expired)
    await new Promise((resolve) => {
      const timer = setInterval(() => {
        if (expired) {
          clearInterval(timer);
          resolve();
        }
      }, 500);
    });
});

const delayControl = $('delay');
function adjust(value) {
  delayControl.value = String(value);
  $('ms').textContent = delayControl.value + ' ms';
  if (port) {
    localStorage.setItem('delay-' + site, delayControl.value);
    port.postMessage(Number(delayControl.value));
  }
}
delayControl.oninput = () => adjust(delayControl.value);

$('sync').onclick = async () => {
  if (wantsSync || port) {
    wantsSync = false;
    port?.disconnect();
    port = null;
    $('sync').textContent = 'Enable video sync';
    $('note').textContent = 'Original video restored.';
    return;
  }
  await enableSync(false);
};
async function enableSync(resume) {
  if (rebinding || expired || !approved || !capture || navigating) return;
  rebinding = true;
  try {
    $('sync').disabled = true;
    const allowed = resume
      ? await chrome.permissions.contains({ permissions: ['scripting'] })
      : await chrome.permissions.request({ permissions: ['scripting'] });
    if (!allowed) {
      wantsSync = false;
      $('sync').textContent = 'Enable video sync';
      $('note').textContent = 'Audio only. Grant the optional permission to enable video delay.';
      return;
    }
    await requireSource();
    if (expired) return;
    const [main] = await chrome.scripting.executeScript({
      target: { tabId: target, frameIds: [0] },
      world: 'ISOLATED',
      files: ['source.js', 'delay.js'],
    });
    if (expired) return;
    if (!main?.documentId) throw Error('Missing document');
    await requireSource();
    if (expired) return;
    const link = chrome.tabs.connect(target, { name: 'bridge-video', documentId: main.documentId });
    let responsive = false;
    port = link;
    wantsSync = true;
    link.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      if (port !== link) return;
      port = null;
      if (keepVideos && wantsSync && !expired && (!resume || responsive)) {
        if (!navigating)
          setTimeout(() => {
            if (wantsSync && !port) void enableSync(true);
          }, 300);
        return;
      }
      if (keepVideos && navigating && wantsSync && !expired) return;
      wantsSync = false;
      $('sync').textContent = 'Enable video sync';
      $('note').textContent = 'Video sync stopped.';
    });
    link.onMessage.addListener((msg) => {
      if (port !== link) return;
      responsive = true;
      if (msg.step === 10 || msg.step === -10) adjust(Number(delayControl.value) + msg.step);
      if (typeof msg.fullscreen === 'boolean') windowControl?.playerChange(msg.fullscreen);
      if (msg.status) $('note').textContent = msg.status;
    });
    $('sync').textContent = 'Disable video sync';
    adjust(
      delayControl.dataset.edited
        ? delayControl.value
        : localStorage.getItem('delay-' + site) ?? delayControl.value
    );
    if (!resume) await chrome.tabs.update(target, { active: true });
  } catch {
    wantsSync = false;
    port?.disconnect();
    port = null;
    $('sync').textContent = 'Enable video sync';
    $('note').textContent =
      'Video delay unavailable. Check your selected tab and optional permission.';
  } finally {
    rebinding = false;
    $('sync').disabled = false;
  }
}
delayControl.addEventListener('input', () => (delayControl.dataset.edited = '1'));
