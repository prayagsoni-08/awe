const { app, clipboard, ClipboardItem, nativeImage } = require('electron');
const { JSDOM } = require('jsdom');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'awe-overline-'));
app.setPath('appData', home);
const equations = [
  String.raw`Y=\overline{A\cdot B}`,
  String.raw`Y=\overline{A+B}`,
  String.raw`Y=\overline{A}B+A\overline{B}`,
  String.raw`\overline{A+B}=\overline{A}\cdot\overline{B}`,
  String.raw`\overline{A\cdot B}=\overline{A}+\overline{B}`,
  String.raw`\overline{\overline{A+B}}`,
  String.raw`\frac{\overline{AB}}{\bar C}+\hat X`,
];
const fixture = new JSDOM('<main><h2>Boolean complements</h2></main>', {
  url: 'https://chatgpt.com/',
  runScripts: 'outside-only',
});
const w = fixture.window;
w.TextEncoder = TextEncoder;
w.eval(fs.readFileSync('extension/katex.min.js', 'utf8'));
for (const tex of equations) {
  const paragraph = w.document.createElement('p');
  paragraph.innerHTML = w.katex.renderToString(tex, { output: 'htmlAndMathml' });
  w.document.querySelector('main').append(paragraph);
}
let listener;
w.chrome = { runtime: { onMessage: { addListener: (fn) => (listener = fn) } } };
w.eval(fs.readFileSync('extension/content.js', 'utf8'));
w.getSelection().selectAllChildren(w.document.querySelector('main'));
let extracted;
listener({ type: 'extract', mode: 'selection' }, {}, (result) => (extracted = result));
assert(extracted?.payload, extracted?.error);
const contentHtml = extracted.payload.contentHtml;
const doc = new JSDOM(contentHtml).window.document;
const scopes = [...doc.querySelectorAll('mover')].map((m) => m.firstElementChild.textContent);
assert.deepEqual(scopes, [
  'A⋅B',
  'A+B',
  'A',
  'B',
  'A+B',
  'A',
  'B',
  'A⋅B',
  'A',
  'B',
  'A+B‾',
  'A+B',
  'AB',
  'C',
  'X',
]);
w.close();

require('../src/main/main');
app.once('browser-window-created', (_, win) => {
  win.setSize(1060, 830);
  win.webContents.once('did-finish-load', async () => {
    try {
      await new Promise((r) => setTimeout(r, 500));
      const run = (fn) => win.webContents.executeJavaScript('(' + fn.toString() + ')()');
      const record = await win.webContents.executeJavaScript(
        'window.awe.createCapture(' +
          JSON.stringify({
            title: 'Boolean complement regression',
            content: extracted.payload.content,
            contentHtml,
          }) +
          ')',
      );
      await new Promise((r) => setTimeout(r, 500));
      await win.webContents.executeJavaScript(
        'document.querySelector(' + JSON.stringify('[data-id="' + record.id + '"]') + ').click()',
      );
      await new Promise((r) => setTimeout(r, 500));
      const metrics = await run(() =>
        [...document.querySelectorAll('#detail-content mover')].map((mover) => {
          const base = mover.firstElementChild;
          const accent = mover.lastElementChild;
          const box = base.getBoundingClientRect();
          return {
            scope: base.textContent,
            isBar: mover.classList.contains('awe-overline'),
            border: parseFloat(getComputedStyle(base).borderTopWidth),
            accentVisibility: getComputedStyle(accent).visibility,
            width: box.width,
            height: box.height,
            x: box.x,
            y: box.y,
          };
        }),
      );
      console.log(JSON.stringify(metrics, null, 2));
      assert.equal(metrics.filter((m) => m.isBar).length, 14);
      assert(
        metrics
          .filter((m) => m.isBar)
          .every((m) => m.border >= 1 && m.width > 0 && m.accentVisibility === 'hidden'),
      );
      assert(
        metrics.find((m) => m.scope === 'A+B').width > metrics.find((m) => m.scope === 'A').width,
      );
      assert.equal(metrics.find((m) => m.scope === 'X').isBar, false);
      const dark = await win.webContents.capturePage();
      fs.writeFileSync(path.join(home, 'overlines.png'), dark.toPNG());

      // The border must actually be painted across the base, not just exist in
      // computed styles. Check the rendered pixels for the first two formulas.
      const { width, height } = dark.getSize();
      const viewport = await run(() => ({ width: innerWidth, height: innerHeight }));
      const sx = width / viewport.width;
      const sy = height / viewport.height;
      const pixels = dark.toBitmap();
      for (const base of metrics.slice(0, 2)) {
        const left = Math.ceil(base.x * sx);
        const right = Math.floor((base.x + base.width) * sx);
        const top = Math.round(base.y * sy);
        let longest = 0;
        for (let y = Math.max(0, top - 2); y <= Math.min(height - 1, top + 3); y++) {
          let lit = 0;
          for (let x = left; x < right; x++) {
            const i = (y * width + x) * 4;
            if (Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) > 140) lit++;
          }
          longest = Math.max(longest, lit);
        }
        assert(longest >= (right - left) * 0.85, 'The complement line was not fully painted');
      }

      await run(() => document.querySelector('#copy-capture').click());
      await new Promise((r) => setTimeout(r, 300));
      const clipboardItems = await clipboard.read();
      const htmlItem = clipboardItems.find((item) => item.types.includes('text/html'));
      assert(htmlItem, 'Formatted HTML was not copied');
      const copied = new JSDOM(await (await htmlItem.getType('text/html')).text()).window.document;
      assert.deepEqual(
        [...copied.querySelectorAll('mover')].map((m) => m.firstElementChild.textContent),
        scopes,
      );

      await run(() => {
        const theme = document.querySelector('#theme');
        theme.value = 'light';
        theme.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await new Promise((r) => setTimeout(r, 300));
      assert(
        await run(() =>
          [...document.querySelectorAll('#detail-content mover.awe-overline')].every((m) => {
            const css = getComputedStyle(m.firstElementChild);
            return css.borderTopColor === css.color && parseFloat(css.borderTopWidth) >= 1;
          }),
        ),
      );
      fs.writeFileSync(
        path.join(home, 'overlines-light.png'),
        (await win.webContents.capturePage()).toPNG(),
      );
      // Both rich text and screenshot clipboard round trips use the same
      // asynchronous Electron API.
      const clipboardRecord = await run(() => window.awe.saveClipboard());
      assert(clipboardRecord.contentHtml.includes('<mover'));
      await run(() => window.awe.copyText('plain clipboard fixture'));
      await new Promise((r) => setTimeout(r, 100));
      assert.equal(await clipboard.readText(), 'plain clipboard fixture');
      const textRecord = await run(() => window.awe.saveClipboard());
      assert.equal(textRecord.content, 'plain clipboard fixture');

      const image = nativeImage.createFromPath('extension/32.png');
      await clipboard.write([
        new ClipboardItem({
          'image/png': new Blob([image.toPNG()], { type: 'image/png' }),
        }),
      ]);
      const imageRecord = await run(() => window.awe.saveClipboard());
      assert.equal(imageRecord.kind, 'screenshot');
      assert(await run(() => window.awe.getSettings()).then((s) => !!s.dataDirectory));
      assert(
        await win.webContents.executeJavaScript(
          'window.awe.copyScreenshot(' + imageRecord.id + ')',
        ),
      );
      const imageItems = await clipboard.read();
      const imageItem = imageItems.find((item) => item.types.includes('image/png'));
      assert(imageItem, 'The screenshot was not copied as PNG');
      const blob = await imageItem.getType('image/png');
      const copiedImage = nativeImage.createFromBuffer(Buffer.from(await blob.arrayBuffer()));
      assert.deepEqual(copiedImage.getSize(), image.getSize());
      const { bridgeToken } = await run(() => window.awe.getSettings());
      assert(await run(() => window.awe.copyBridgeToken()));
      assert.equal(await clipboard.readText(), bridgeToken);

      console.log('OVERLINE CAPTURE / PAINT / CLIPBOARD / LIGHT THEME PASS', home);
      app.quit();
    } catch (error) {
      console.error(error);
      app.exit(1);
    }
  });
});
