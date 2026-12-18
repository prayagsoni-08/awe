const { JSDOM } = require('jsdom'),
  fs = require('fs'),
  vm = require('vm'),
  assert = require('node:assert/strict');
const db = require('../src/main/database');
db.initializeDatabase(':memory:');
const token = 'Z'.repeat(64);
const { server } = require('../src/main/capture-server').createCaptureServer({
  token,
  onCapture: db.saveBrowser,
  appearance: () => ({ accent: '#79dfc6', theme: 'dark' }),
});
const tab = { id: 1, url: 'https://example.com/' };
let extract,
  worker,
  restricted = false;
const noop = { addListener() {} };
const chrome = {
  storage: { local: { get: async () => ({ bridgeToken: token }) } },
  contextMenus: { onClicked: noop },
  commands: { onCommand: noop },
  runtime: { onInstalled: noop, onMessage: { addListener: (f) => (worker = f) } },
  tabs: {
    query: async () => [tab],
    sendMessage: async (_, m) => {
      if (restricted) throw Error();
      let out;
      extract(m, {}, (r) => (out = r));
      return out;
    },
  },
  action: { setTitle() {}, async setBadgeText() {} },
};
const web = new JSDOM(
  '<title>Example</title><main><p>A <strong>local</strong> article</p><input type=password value="secret"></main>',
  { url: tab.url, runScripts: 'outside-only' },
).window;
web.chrome = { runtime: { onMessage: { addListener: (f) => (extract = f) } } };
web.eval(fs.readFileSync('extension/content.js', 'utf8'));
vm.runInNewContext(fs.readFileSync('extension/background.js', 'utf8'), {
  chrome,
  fetch,
  setTimeout,
});
chrome.runtime.sendMessage = (m) => new Promise((resolve) => worker(m, {}, resolve));
const popup = new JSDOM(fs.readFileSync('extension/popup.html', 'utf8'), {
  runScripts: 'outside-only',
}).window;
popup.chrome = chrome;
popup.fetch = fetch;
popup.eval(fs.readFileSync('extension/popup.js', 'utf8'));
(async () => {
  const deadline = Date.now() + 5000;
  while (
    popup.document.querySelector('#state').textContent === 'Checking…' &&
    Date.now() < deadline
  ) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(popup.document.querySelector('#state').textContent, 'Connected');
  assert.equal(popup.document.body.style.getPropertyValue('--accent'), '#79dfc6');
  const button = popup.document.querySelector('[data-mode=page]');
  for (const expected of ['Saved to awe', 'Already saved', 'Cannot access']) {
    restricted = expected === 'Cannot access';
    await button.onclick();
    assert(popup.document.querySelector('#status').textContent.startsWith(expected));
  }
  assert.equal(db.getCaptureCount(), 1);
  assert(!db.getCaptureById(1).contentHtml.includes('secret'));
  console.log(
    'Popup, worker, extraction, bridge, SQLite, duplicate and restricted fallback passed',
  );
})().finally(() => {
  server.close();
  web.close();
  popup.close();
});
