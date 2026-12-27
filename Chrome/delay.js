// Isolated world in the user-selected tab. Frames stay in memory on the Mac.
(() => {
  if (window.top !== window || !streamSite(location.href)) return;
  if (globalThis.bridgeVideoInstalled) return;
  globalThis.bridgeVideoInstalled = true;
  chrome.runtime.onConnect.addListener((link) => {
    if (link.name !== 'bridge-video' || link.sender.id !== chrome.runtime.id) return;
    let delay = 0,
      video,
      screen,
      ctx,
      raf,
      callback,
      queue = [],
      free = [],
      last = -Infinity,
      status = '',
      alive = true;
    let route = location.href;
    const say = (text) => {
      if (alive && text !== status) {
        status = text;
        link.postMessage({ status: text });
      }
    };
    const badge = document.createElement('span');
    badge.style.cssText =
      'position:absolute;top:15%;left:5%;z-index:9999;background:#102234;color:#70eed1;padding:8px 14px;border-radius:10px;font:16px sans-serif;pointer-events:none';
    let timer;
    function clear() {
      if (video) video.cancelVideoFrameCallback(callback);
      cancelAnimationFrame(raf);
      if (screen) {
        screen.width = 0;
        screen.remove();
      }
      for (const entry of queue) entry.frame.width = 0;
      for (const frame of free) frame.width = 0;
      badge.remove();
      queue = [];
      free = [];
      screen = ctx = video = null;
      last = -Infinity;
    }
    function key(e) {
      if (
        !e.isTrusted ||
        !e.shiftKey ||
        !e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.target.isContentEditable ||
        /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)
      )
        return;
      if (['ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
        e.stopPropagation();
        link.postMessage({ step: e.code === 'ArrowLeft' ? -10 : 10 });
      }
    }
    function attach(v) {
      video = v;
      // Cap approximate pixel memory by reducing resolution on long delays.
      const count = Math.ceil(delay / 32) + 4;
      const scale = Math.min(
        1,
        1280 / v.videoWidth,
        720 / v.videoHeight,
        Math.sqrt(14000000 / (count * v.videoWidth * v.videoHeight))
      );
      screen = document.createElement('canvas');
      screen.width = Math.max(1, Math.round(v.videoWidth * scale));
      screen.height = Math.max(1, Math.round(v.videoHeight * scale));
      screen.style.cssText = 'position:absolute;pointer-events:none;background:black;display:none';
      screen.style.objectFit = getComputedStyle(v).objectFit;
      ctx = screen.getContext('2d', { alpha: false });
      v.after(screen);
      function layout() {
        screen.style.left = v.offsetLeft + 'px';
        screen.style.top = v.offsetTop + 'px';
        screen.style.width = v.offsetWidth + 'px';
        screen.style.height = v.offsetHeight + 'px';
      }
      layout();
      function capture(now, info) {
        if (video !== v) return;
        callback = v.requestVideoFrameCallback(capture);
        if (info.expectedDisplayTime - last < 31 || queue.length >= count) return;
        last = info.expectedDisplayTime;
        const frame = free.pop() || document.createElement('canvas');
        if (frame.width !== screen.width || frame.height !== screen.height) {
          frame.width = screen.width;
          frame.height = screen.height;
        }
        try {
          frame.getContext('2d', { alpha: false }).drawImage(v, 0, 0, frame.width, frame.height);
        } catch {
          clear();
          say('Cannot draw this video. Disable video sync.');
          return;
        }
        queue.push({ frame, due: last + delay });
      }
      function paint(now) {
        if (video !== v) return;
        if (route !== location.href || v.mediaKeys || v.seeking || v.paused || !v.isConnected) {
          clear();
          return;
        }
        let ready;
        while (queue.length && queue[0].due <= now) {
          if (ready) free.push(ready.frame);
          ready = queue.shift();
        }
        if (ready) {
          ctx.drawImage(ready.frame, 0, 0);
          free.push(ready.frame);
          screen.style.display = 'block';
          say('Video delay enabled · Ctrl + Shift + Left decreases / Right increases.');
        }
        raf = requestAnimationFrame(paint);
      }
      callback = v.requestVideoFrameCallback(capture);
      raf = requestAnimationFrame(paint);
      screen.realign = layout;
    }
    function refresh() {
      if (route !== location.href) {
        clear();
        if (!nextPlayback(route, location.href)) {
          say('Left the video page.');
          return;
        }
        route = location.href;
      }
      if (!delay) {
        say('Original video · 0 ms');
        return;
      }
      const area = (v) => v.offsetWidth * v.offsetHeight;
      const best = [...document.querySelectorAll('video')]
        .filter((v) => !v.paused && v.readyState >= 2 && area(v) && v.videoWidth)
        .sort((a, b) => area(b) - area(a))[0];
      if (video && (best !== video || !screen.isConnected)) clear();
      if (!best) {
        say('Waiting for a playing video…');
        return;
      }
      if (best.mediaKeys || document.fullscreenElement === best) {
        clear();
        say('Protected video or native fullscreen unsupported.');
        return;
      }
      if (!video) attach(best);
      else screen.realign();
    }
    function fullscreenChanged() {
      if (!alive) return;
      link.postMessage({ fullscreen: !!document.fullscreenElement });
      requestAnimationFrame(() => {
        if (alive) refresh();
      });
    }
    document.addEventListener('fullscreenchange', fullscreenChanged);
    document.addEventListener('keydown', key, true);
    const interval = setInterval(refresh, 350);
    link.onMessage.addListener((n) => {
      if (!alive || !Number.isInteger(n) || n < 0 || n > 1000) return;
      clear();
      delay = n;
      refresh();
      const host = video || document.querySelector('video');
      if (host) {
        host.after(badge);
        badge.textContent = 'AudioBridge · ' + n + ' ms';
        clearTimeout(timer);
        timer = setTimeout(() => badge.remove(), 1300);
      }
    });
    const cleanup = () => {
      if (!alive) return;
      window.removeEventListener('pagehide', cleanup);
      alive = false;
      clearInterval(interval);
      clearTimeout(timer);
      clear();
      document.removeEventListener('fullscreenchange', fullscreenChanged);
      document.removeEventListener('keydown', key, true);
    };
    window.addEventListener('pagehide', cleanup);
    link.onDisconnect.addListener(cleanup);
  });
})();
