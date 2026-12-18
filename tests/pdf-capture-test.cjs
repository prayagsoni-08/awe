// Electron integration test. Chrome's activeTab and native PDF viewer are represented by
// a simulated tab/screenshot source; actual crop, bridge, PNG storage and reader are real.
const { app, BrowserWindow, nativeImage } = require('electron');
const fs = require('fs'),
  path = require('path'),
  os = require('os'),
  vm = require('vm'),
  assert = require('node:assert/strict'),
  crypto = require('node:crypto');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'awe-pdf-test-'));
app.setPath('appData', home);
console.log(home);
require('../src/main/main');
const sleep = (ms = 350) => new Promise((r) => setTimeout(r, ms));
app.once('browser-window-created', (_, win) => {
  win.setSize(1320, 660);
  win.webContents.once('did-finish-load', async () => {
    let page, picker;
    try {
      await sleep();
      const run = (f) => win.webContents.executeJavaScript('(' + f + ')()');
      const token = (await run(() => window.awe.getSettings())).bridgeToken;
      page = new BrowserWindow({
        width: 900,
        height: 540,
        show: true,
        webPreferences: { backgroundThrottling: false },
      });
      await page.loadURL(
        'data:text/html;charset=utf-8,' +
          encodeURIComponent(
            '<!doctype html><style>body{margin:0;background:#42464b;font:16px sans-serif}.doc{background:white;margin:24px auto;width:710px;padding:35px;box-sizing:border-box;min-height:470px}h1{font-size:26px}table{border-collapse:collapse}th,td{border:1px solid #aaa;padding:8px 28px}</style><div class="doc"><h1>Digital Electronics — PDF study sheet</h1><p>Probability: P(A | B) = P(A ∩ B) / P(B)</p><h2>Truth table</h2><table><tr><th>A</th><th>B</th><th>AND</th></tr><tr><td>0</td><td>0</td><td>0</td></tr><tr><td>0</td><td>1</td><td>0</td></tr><tr><td>1</td><td>0</td><td>0</td></tr><tr><td>1</td><td>1</td><td>1</td></tr></table></div>',
          ),
      );
      await sleep(500);
      page.setSize(900, 540);
      await sleep(300);
      const raw = (await page.webContents.capturePage()).toDataURL();
      console.log('source dimensions', nativeImage.createFromDataURL(raw).getSize());
      page.destroy();
      page = null;
      const tab = { id: 8, windowId: 1, url: 'file:///C:/Study/lecture.pdf', title: 'lecture.pdf' };
      let openUrl,
        session = {},
        responseListener;
      const noop = { addListener() {} };
      const chrome = {
        runtime: {
          onInstalled: noop,
          onMessage: { addListener: (f) => (responseListener = f) },
          getURL: (s) => 'chrome-extension://awetest/' + s,
        },
        contextMenus: { onClicked: noop },
        commands: { onCommand: noop },
        storage: {
          local: { get: async () => ({ bridgeToken: token }) },
          session: {
            set: async (obj) => Object.assign(session, obj),
            get: async (key) => ({ [key]: session[key] }),
            remove: async (key) => delete session[key],
          },
        },
        tabs: {
          query: async () => [tab],
          captureVisibleTab: async () => raw,
          create: async ({ url }) => {
            openUrl = url;
            return { id: 9 };
          },
          sendMessage: async () => {
            throw Error('No receiving end');
          },
        },
        action: { setBadgeText: async () => {}, setTitle: async () => {} },
      };
      const context = vm.createContext({ chrome, fetch, crypto, setTimeout, console });
      vm.runInContext(fs.readFileSync('extension/background.js', 'utf8'), context);
      const fallback = await context.run('selection', tab, true, 0, 'Selected native PDF text');
      assert.equal(fallback, 'Saved to awe');
      assert(
        (await run(() => window.awe.listCaptures({}))).some(
          (x) => x.content === 'Selected native PDF text' && x.sourceUrl.startsWith('file:'),
        ),
      );
      const result = await context.run('selection', tab, false, 0);
      assert.match(result, /Choose the area/);
      const record = session['awe-visual-region'];
      assert(record && record.pickerTab === 9 && openUrl.endsWith(record.id));
      picker = new BrowserWindow({
        width: 1020,
        height: 760,
        show: true,
        webPreferences: { backgroundThrottling: false, contextIsolation: false, sandbox: false },
      });
      // Reuse the actual extension crop page with a simulated Chrome API.
      const stub = `window.chrome={storage:{session:{get:async()=>({"awe-visual-region":${JSON.stringify(record)}}),remove:async()=>{}}},tabs:{update:async()=>{},getCurrent:async()=>({id:9}),remove:async()=>{}},runtime:{sendMessage:async msg=>{window.sent=msg;return {ok:false,error:"Test bridge handshake"};}}};`;
      const source = fs
        .readFileSync('extension/region.html', 'utf8')
        .replace(
          '<link rel="stylesheet" href="region.css">',
          '<style>' + fs.readFileSync('extension/region.css', 'utf8') + '</style>',
        )
        .replace(
          '<script src="region.js"></script>',
          '<script>' +
            stub +
            '</script><script>' +
            fs.readFileSync('extension/region.js', 'utf8') +
            '</script>',
        );
      await picker.loadURL(
        'data:text/html;charset=utf-8,' + encodeURIComponent(source) + '#' + record.id,
      );
      await sleep(500);
      picker.setSize(1020, 760);
      await sleep(500);
      const wc = picker.webContents;
      console.log(
        'picker state',
        await wc.executeJavaScript(
          '({status:document.getElementById("status").textContent,hash:location.hash,naturalWidth:document.getElementById("preview").naturalWidth,naturalHeight:document.getElementById("preview").naturalHeight})',
        ),
      );
      const r = await wc.executeJavaScript(
        'document.getElementById("preview").getBoundingClientRect().toJSON()',
      );
      console.log('picker bounds', r, await wc.executeJavaScript('({innerWidth,innerHeight})'));
      assert(r.width > 100 && r.height > 100);
      assert(await wc.executeJavaScript('!document.getElementById("whole").disabled'));
      // Real pointer input through the Chromium DevTools protocol.
      const left = r.left + r.width * 0.18,
        top = r.top + r.height * 0.2,
        right = r.left + r.width * 0.75,
        bottom = r.top + r.height * 0.78;
      picker.focus();
      wc.debugger.attach('1.3');
      for (const [type, x, y, buttons] of [
        ['mousePressed', left, top, 1],
        ['mouseMoved', right, bottom, 1],
        ['mouseReleased', right, bottom, 0],
      ]) {
        await wc.debugger.sendCommand('Input.dispatchMouseEvent', {
          type,
          x,
          y,
          button: 'left',
          buttons,
          clickCount: 1,
        });
        await sleep(100);
      }
      wc.debugger.detach();
      assert(await wc.executeJavaScript('!document.getElementById("save").disabled'));
      fs.writeFileSync(path.join(home, 'pdf-region-picker.png'), (await wc.capturePage()).toPNG());
      await wc.executeJavaScript('document.getElementById("save").click()');
      await sleep();
      const msg = await wc.executeJavaScript('window.sent');
      assert(msg.imageData.startsWith('data:image/png;base64,'));
      const size = nativeImage.createFromDataURL(msg.imageData).getSize();
      assert(size.width > 100 && size.height > 100 && size.width < 900 && size.height < 540);
      assert(
        (
          await context
            .saveTabRegion(msg, {
              url: 'chrome-extension://awetest/region.html#' + record.id,
              tab: { id: 99 },
            })
            .catch((e) => ({ error: e.message }))
        ).error,
      );
      const saved = await context.saveTabRegion(msg, {
        url: 'chrome-extension://awetest/region.html#' + record.id,
        tab: { id: 9 },
      });
      assert(saved.ok, saved.error);
      assert(!session['awe-visual-region']);
      const rows = await run(() => window.awe.listCaptures({})),
        item = rows.find((x) => x.id === saved.id);
      assert.equal(item.kind, 'screenshot');
      assert.equal(item.sourceUrl, tab.url);
      const image = await win.webContents.executeJavaScript(
        'window.awe.getAttachmentData(' + saved.id + ')',
      );
      assert.deepEqual(nativeImage.createFromDataURL(image).getSize(), size);
      await win.webContents.executeJavaScript(
        'document.querySelector(' + JSON.stringify('[data-id="' + saved.id + '"]') + ').click()',
      );
      await sleep();
      fs.writeFileSync(
        path.join(home, 'pdf-saved-crop.png'),
        (await win.webContents.capturePage()).toPNG(),
      );
      console.log('PDF FALLBACK / REGION PICKER / AUTHENTICATED PNG SAVE PASS', size);
      picker.destroy();
      app.quit();
    } catch (e) {
      console.error(e);
      page?.destroy();
      picker?.destroy();
      app.exit(1);
    }
  });
});
