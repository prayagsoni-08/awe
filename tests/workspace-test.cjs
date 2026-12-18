const { app, BrowserWindow, nativeImage, clipboard, ipcMain } = require('electron');
const assert = require('node:assert/strict'),
  fs = require('fs'),
  path = require('path'),
  os = require('os');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'awe-space-'));
app.setPath('appData', home);
console.log(home);
require('../src/main/main');
const delay = (ms = 350) => new Promise((r) => setTimeout(r, ms));
app.once('browser-window-created', (_, win) => {
  win.setSize(1320, 660);
  const wc = win.webContents,
    run = (f) => wc.executeJavaScript('(' + f + ')()');
  wc.on('console-message', (e) => {
    if (e.level === 'error') console.log(e.message);
  });
  const snap = async (name) =>
    fs.writeFileSync(path.join(home, name + '.png'), (await wc.capturePage()).toPNG());
  wc.once('did-finish-load', async () => {
    try {
      await delay();
      await run(async () => {
        await window.awe.createCapture({
          title: 'Complex mathematics',
          content: 'Multiply complex numbers',
          contentHtml:
            '<h2>Multiply</h2><p>Start by expanding:</p><math display="block"><mrow><mo>(</mo><mn>2</mn><mo>+</mo><mi>i</mi><mo>)</mo><msup><mi>z</mi><mn>2</mn></msup></mrow></math><p>Compute the fraction <math><mfrac><mn>5</mn><mi>z</mi></mfrac></math>.</p><pre><code>int main() { return 0; }</code></pre>',
        });
        await window.awe.createCapture({
          title: 'Reference notes',
          content: 'Remember normalization.',
          sourcePlatform: 'Google',
          sourceUrl: 'https://www.google.com/',
        });
      });
      await delay();
      await run(() => document.querySelector('.capture-card:last-child').click());
      await delay();
      await run(() => document.getElementById('pin').click());
      await delay();
      assert.equal(
        await run(async () => (await window.awe.listCaptures({})).filter((x) => x.pinned).length),
        1,
      );
      assert(await run(() => document.querySelector('.day').textContent === 'Pinned'));
      await snap('workspace');
      await run(() => document.getElementById('more').click());
      await delay();
      await snap('menu');
      assert(await run(() => document.getElementById('item-menu').matches(':popover-open')));
      await run(() => document.getElementById('view-button').click());
      await delay();
      assert(await run(() => document.getElementById('view').matches(':popover-open')));
      await run(() => document.getElementById('view').hidePopover());
      await run(() => document.getElementById('sidebar-close').click());
      await delay();
      await snap('collapsed');
      assert(await run(() => document.querySelector('.workspace').classList.contains('collapsed')));
      await run(() => document.getElementById('sidebar-open').click());
      await delay();
      win.focus();
      await delay();
      // Actual mouse drag and verify persisted width.
      const grip = await run(() => {
        const r = document.getElementById('sidebar-grip').getBoundingClientRect();
        return { x: Math.round(r.x + r.width / 2), y: Math.round(r.height / 2) };
      });
      wc.debugger.attach('1.3');
      for (const [type, x, buttons] of [
        ['mousePressed', grip.x, 1],
        ['mouseMoved', grip.x + 90, 1],
        ['mouseReleased', grip.x + 90, 0],
      ]) {
        await wc.debugger.sendCommand('Input.dispatchMouseEvent', {
          type,
          x,
          y: grip.y,
          button: 'left',
          buttons,
          clickCount: 1,
        });
        await delay(120);
      }
      wc.debugger.detach();
      console.log('drag width', await run(() => localStorage.sidebarWidth));
      assert(Number(await run(() => localStorage.sidebarWidth)) > 350);
      for (const [w, h] of [
        [900, 540],
        [500, 400],
        [420, 360],
        [1320, 660],
      ]) {
        win.setSize(w, h);
        await delay();
        assert(
          await run(
            () =>
              document.documentElement.scrollWidth <= innerWidth &&
              document.documentElement.scrollHeight <= innerHeight,
          ),
        );
        if (w === 500) await snap('small');
      }
      // Trash workflow after restructuring
      await run(() => document.getElementById('select-mode').click());
      await run(() => document.getElementById('all').click());
      await run(() => document.getElementById('remove').click());
      await delay();
      assert.equal(
        await run(async () => (await window.awe.listCaptures({ trash: true })).length),
        2,
      );
      await run(() => document.querySelector('#toast button').click());
      await delay();
      assert.equal(await run(async () => (await window.awe.listCaptures({})).length), 2);
      console.log('WORKSPACE PASS');

      // Test overlay against a known PNG with real mouse events in Electron.
      const overlay = new BrowserWindow({
        width: 650,
        height: 450,
        frame: false,
        show: true,
        webPreferences: {
          preload: path.join(__dirname, '../src/preload/overlay-preload.js'),
          contextIsolation: true,
          sandbox: true,
        },
      });
      overlay.setSize(650, 450);
      let selection;
      ipcMain.removeHandler('overlay:save-region');
      ipcMain.handle('overlay:save-region', (_, rect) => {
        selection = rect;
        return true;
      });
      await overlay.loadFile(path.join(__dirname, '../src/renderer/overlay.html'));
      overlay.webContents.send('overlay:image', {
        dataUrl: nativeImage.createFromPath('extension/128.png').toDataURL(),
        width: 650,
        height: 450,
        accent: '#b6ff3b',
      });
      await delay(700);
      const screen = overlay.webContents;
      screen.debugger.attach('1.3');
      for (const [type, x, y, buttons] of [
        ['mousePressed', 80, 70, 1],
        ['mouseMoved', 330, 230, 1],
        ['mouseReleased', 330, 230, 0],
      ]) {
        await screen.debugger.sendCommand('Input.dispatchMouseEvent', {
          type,
          x,
          y,
          button: 'left',
          buttons,
          clickCount: 1,
        });
        await delay(100);
      }
      screen.debugger.detach();
      await delay();
      const r = await screen.executeJavaScript(
        "document.getElementById('selection').getBoundingClientRect().toJSON()",
      );
      assert(r.width === 250 && r.height === 160, JSON.stringify(r));
      fs.writeFileSync(
        path.join(home, 'screenshot-overlay.png'),
        (await screen.capturePage()).toPNG(),
      );
      await screen.executeJavaScript("document.getElementById('save').click()");
      await delay();
      assert(selection.width > 0 && selection.width < 1 && selection.height > 0 && selection.x > 0);
      assert(Math.abs(selection.width - 250 / 650) < 0.01, JSON.stringify(selection));
      console.log('SCREENSHOT OVERLAY PASS', selection);
      overlay.destroy();
      app.quit();
    } catch (e) {
      console.error('FAILED', e);
      app.exit(1);
    }
  });
});
