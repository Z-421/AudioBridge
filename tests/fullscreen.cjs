const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const ctx = {};
vm.runInNewContext(fs.readFileSync(__dirname + '/../Chrome/fullscreen.js', 'utf8'), ctx);
(async () => {
  let url = 'https://www.youtube.com/watch?v=test';
  const tab = { windowId: 3, url, active: true };
  const win = { id: 3, state: 'normal', type: 'normal', focused: true };
  let status,
    updates = 0;
  const api = {
    tabs: { get: async () => ({ ...tab }), update: async (id, o) => Object.assign(tab, o) },
    windows: {
      get: async () => ({ ...win }),
      update: async (id, o) => {
        assert.equal(id, 3);
        updates++;
        Object.assign(win, o);
      },
    },
    tabCapture: {
      onStatusChanged: {
        addListener: (f) => (status = f),
        removeListener: (f) => {
          assert.equal(f, status);
          status = null;
        },
      },
    },
  };
  const button = {};
  const control = ctx.followPlayer(api, 4, () => url, button, {});
  const event = (fullscreen, tabId = 4) => status({ status: 'active', fullscreen, tabId });
  await event(true, 5);
  assert.equal(updates, 0);
  tab.active = false;
  await event(true);
  assert.equal(updates, 0);
  tab.active = true;
  win.state = 'fullscreen';
  await event(true);
  await event(false);
  assert.equal(updates, 0);
  win.state = 'normal';
  await event(true);
  assert.equal(win.state, 'fullscreen');
  await control.playerChange(true);
  assert.equal(updates, 1);
  await event(false);
  assert.equal(win.state, 'normal');
  tab.url = url = 'https://www.youtube.com/watch?v=next';
  win.state = 'maximized';
  tab.active = false;
  await button.onclick();
  assert.equal(win.state, 'fullscreen');
  assert(tab.active);
  await control.close();
  assert.equal(win.state, 'maximized');
  assert.equal(status, null);
  console.log(
    'PASS automatic entry, duplicate events, inactive tabs, existing fullscreen, exit, manual entry and Stop'
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
