'use strict';
// Shared by the sender and the optional isolated-world delay layer.
// The URL is held only in the extension's session memory.
function streamSite(address) {
  let u;
  try {
    u = new URL(address);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.port || u.username || u.password) return null;
  switch (u.hostname) {
    case 'www.youtube.com':
    case 'youtube.com':
    case 'm.youtube.com':
      return 'youtube.com';
    case 'www.twitch.tv':
    case 'twitch.tv':
    case 'm.twitch.tv':
    case 'player.twitch.tv':
      return 'twitch.tv';
    default:
      return null;
  }
}

// Limit continuity to direct changes between playback pages on one HTTPS origin.
function youtubePlayback(address) {
  if (streamSite(address) !== 'youtube.com') return false;
  const u = new URL(address);
  return (
    (u.pathname === '/watch' && /^[A-Za-z0-9_-]+$/.test(u.searchParams.get('v') || '')) ||
    /^\/(?:shorts|live)\/[A-Za-z0-9_-]+\/?$/.test(u.pathname)
  );
}
function nextPlayback(from, to) {
  return (
    youtubePlayback(from) && youtubePlayback(to) && new URL(from).origin === new URL(to).origin
  );
}
