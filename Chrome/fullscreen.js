'use strict';
// Chrome may keep a captured player's fullscreen surface inside the tab.
// Only manage a window we actually expanded. Never undo user-owned fullscreen.
function followPlayer(api, tabId, getSourceURL, button, hint) {
  let owned = null,
    closed = false,
    pending = Promise.resolve();
  function enqueue(task) {
    pending = pending.then(task).catch(() => {
      if (!closed)
        hint.textContent =
          'Use Chrome’s View menu to enter full screen, then use the player’s full-screen control.';
    });
    return pending;
  }
  async function restore() {
    if (!owned) return;
    const saved = owned;
    owned = null;
    const current = await api.windows.get(saved.id);
    if (current.state === 'fullscreen') await api.windows.update(saved.id, { state: saved.state });
  }
  async function enter(manual) {
    if (closed) return;
    let tab = await api.tabs.get(tabId);
    if (closed || tab.url !== getSourceURL() || (!manual && !tab.active)) return;
    if (manual) {
      await api.tabs.update(tabId, { active: true });
      if (closed) return;
      tab = await api.tabs.get(tabId);
    }
    const win = await api.windows.get(tab.windowId);
    if (
      closed ||
      tab.url !== getSourceURL() ||
      !tab.active ||
      win.type !== 'normal' ||
      (!manual && !win.focused) ||
      !['normal', 'maximized'].includes(win.state)
    )
      return;
    if (owned && owned.id !== win.id) await restore();
    const latest = await api.tabs.get(tabId);
    if (closed || latest.windowId !== win.id || !latest.active || latest.url !== getSourceURL())
      return;
    await api.windows.update(win.id, { state: 'fullscreen' });
    owned = { id: win.id, state: win.state };
  }
  function playerChange(active) {
    if (closed || typeof active !== 'boolean') return;
    return enqueue(active ? () => enter(false) : restore);
  }
  function status(info) {
    if (info.tabId === tabId && info.status === 'active') return playerChange(info.fullscreen);
  }
  api.tabCapture.onStatusChanged.addListener(status);
  button.disabled = false;
  button.onclick = () => enqueue(() => enter(true));
  return {
    playerChange,
    close() {
      closed = true;
      button.disabled = true;
      button.onclick = null;
      api.tabCapture.onStatusChanged.removeListener(status);
      return enqueue(restore);
    },
  };
}
