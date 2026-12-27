const fs = require('fs'),
  vm = require('vm'),
  assert = require('assert'),
  crypto = require('crypto');
const html = fs.readFileSync('docs/index.html', 'utf8');
const read = (tag) => html.split('<' + tag + '>')[1].split('</' + tag + '>')[0];
for (const tag of ['script', 'style']) {
  const hash = crypto.createHash('sha256').update(read(tag)).digest('base64');
  assert(html.includes(tag + "-src 'sha256-" + hash + "'"));
}
const fields = {};
const get = (id) => (fields[id] ??= {});
let cleaned;
const ctx = {
  document: { getElementById: get, addEventListener() {} },
  window: { addEventListener() {} },
  location: { pathname: '/AudioBridge/', hash: '#AB1.test' },
  history: {
    replaceState(a, b, p) {
      cleaned = p;
    },
  },
};
vm.runInNewContext(read('script'), ctx);
assert.equal(cleaned, '/AudioBridge/');
assert.equal(get('invite').value, 'AB1.test');
const sender = fs.readFileSync('Chrome/sender.js', 'utf8');
let drawn;
ctx.paint = (v) => (drawn = v);
// Match the routing block regardless of formatting or quote style.
const route = sender.match(/const\s+updateRoute\s*=[\s\S]*?\bupdateRoute\s*\(\s*\)\s*;?/);
assert(route, 'Missing sender route setup');
vm.runInNewContext('offer="AB1.test";' + route[0], ctx);
const hosted = get('hosted');
function checkTarget(url) {
  assert.strictEqual(drawn, url);
  assert.strictEqual(get('ticket').value, url);
}
assert.strictEqual(hosted.checked, true);
checkTarget('https://z-421.github.io/AudioBridge/#AB1.test');
hosted.checked = false;
hosted.onchange();
checkTarget('http://127.0.0.1:8765/#AB1.test');
hosted.checked = true;
hosted.onchange();
checkTarget('https://z-421.github.io/AudioBridge/#AB1.test');
console.log('PASS page hashes, fragment import, path preservation and both QR targets');
