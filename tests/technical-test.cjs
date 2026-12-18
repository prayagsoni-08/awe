const { app, BrowserWindow, dialog } = require('electron');
const fs = require('fs'),
  path = require('path'),
  os = require('os'),
  assert = require('node:assert/strict');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'awe-tech-'));
app.setPath('appData', home);
console.log(home);
require('../src/main/main');
const sleep = (ms = 350) => new Promise((r) => setTimeout(r, ms));
app.once('browser-window-created', (_, win) => {
  win.setSize(1320, 660);
  win.webContents.once('did-finish-load', async () => {
    let page;
    try {
      await sleep();
      page = new BrowserWindow({
        width: 1320,
        height: 720,
        show: false,
        webPreferences: { contextIsolation: false, sandbox: false, backgroundThrottling: false },
      });
      await page.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(FIXTURE));
      const wc = page.webContents;
      await wc.executeJavaScript(
        "document.querySelector('canvas').getContext('2d').fillRect(0,0,180,20);const raster=document.createElement('canvas');raster.width=32;raster.height=20;raster.getContext('2d').fillRect(0,0,32,20);document.querySelector('[alt=Lowres]').src=raster.toDataURL();window.chrome=Object.assign(window.chrome||{},{runtime:{onMessage:{addListener:f=>window.extract=f}}});void 0;",
      );
      await sleep(350);
      await wc.executeJavaScript(fs.readFileSync('extension/katex.min.js', 'utf8'));
      await wc.executeJavaScript(fs.readFileSync('extension/content.js', 'utf8'));
      const saved = await wc.executeJavaScript(
        "getSelection().selectAllChildren(document.querySelector('main'));let payload;window.extract({type:'extract',mode:'selection'},null,r=>payload=r);payload",
      );
      assert(saved.payload, saved.error);
      const html = saved.payload.contentHtml;
      const results = await page.webContents.executeJavaScript(
        ' (' +
          ((html) => {
            const d = new DOMParser().parseFromString(html, 'text/html');
            return {
              links: d.querySelector('p').textContent,
              list: [...d.querySelectorAll('li')].map((n) => n.textContent),
              tables: d.querySelectorAll('table tr').length,
              math: d.querySelectorAll('mfrac').length,
              matrix: d.querySelectorAll('mtable mtd').length,
              code: d.querySelector('pre code').textContent,
              secondCode: d.querySelectorAll('pre code')[1].textContent,
              vector: d.querySelector('img.study-image[alt=Vector]').getAttribute('src'),
              rasterWidth: d.querySelector('img.study-image[alt=Lowres]').getAttribute('width'),
              phantom: [...d.querySelectorAll('h2')].some(
                (n) =>
                  !!JSON.parse(n.getAttribute('data-awe-presentation') || '{}')['border-top-style'],
              ),
              diagrams: [...d.querySelectorAll('img.study-diagram')].map((i) => i.src.slice(0, 40)),
              grid: [...d.querySelectorAll('[data-awe-presentation]')].some(
                (n) => JSON.parse(n.getAttribute('data-awe-presentation')).display === 'grid',
              ),
              group: [...d.querySelectorAll('[data-awe-presentation]')].some(
                (n) =>
                  JSON.parse(n.getAttribute('data-awe-presentation'))['background-color'] ===
                  'rgb(255, 230, 110)',
              ),
              citation: d.body.textContent.includes('citation clutter'),
            };
          }).toString() +
          ') (' +
          JSON.stringify(html) +
          ')',
      );
      assert.equal(results.links, 'You can explore GeeksforGeeks or JLCPCB.');
      assert.deepEqual(results.list, [
        '3-input truth tables',
        'Universal gate conversions',
        'IC pin numbers',
      ]);
      assert.equal(results.tables, 3);
      assert(results.math >= 2);
      assert.equal(results.matrix, 4);
      assert.equal(results.phantom, false);
      assert(results.code.includes('#include <iostream>\nusing namespace std;\n  return 0;'));
      assert.equal(results.diagrams.length, 2);
      assert(
        results.secondCode.includes('#include <iostream>\n#include <vector>\nusing namespace std;'),
      );
      assert(results.vector.startsWith('data:image/svg+xml;base64,'));
      assert.equal(results.rasterWidth, '32');
      assert(results.grid);
      assert(results.group);
      assert(!results.citation);
      console.log('TECHNICAL EXTRACTION PASS', results);

      // Exercise actual Chromium image decode, PNG crop, and restore handshake
      // with a simulated Chrome screenshot source.
      await wc.executeJavaScript(
        `window.chrome={runtime:{onInstalled:{addListener(){}},onMessage:{addListener(){}}},contextMenus:{onClicked:{addListener(){}}},commands:{onCommand:{addListener(){}}},tabs:{query:async()=>[{id:1}],captureVisibleTab:async()=>document.querySelector('canvas').toDataURL(),sendMessage:async(id,m)=>{if(m.type==='visual-prepare')return {payload:{content:'searchable text'},bounds:{x:20,y:5,right:80,bottom:25,vw:180,vh:50}};window.restored=true;}},action:{}};void 0;`,
      );
      await wc.executeJavaScript(
        fs.readFileSync('extension/background.js', 'utf8') +
          ';window.visualTest=visualCapture;void 0;',
      );
      const visual = await wc.executeJavaScript(
        `(async()=>{const p=await window.visualTest({id:1,windowId:1},0);const d=new DOMParser().parseFromString(p.contentHtml,'text/html');const b=await createImageBitmap(await(await fetch(d.querySelector('img').src)).blob());return {w:b.width,h:b.height,restored:window.restored,content:p.content}})()`,
      );
      assert.deepEqual(visual, { w: 60, h: 20, restored: true, content: 'searchable text' });
      console.log('VISUAL CROP PASS');
      page.destroy();
      page = null;
      const run = (f) => win.webContents.executeJavaScript('(' + f + ')()');
      const snap = async (name) =>
        fs.writeFileSync(
          path.join(home, name + '.png'),
          (await win.webContents.capturePage()).toPNG(),
        );
      // Save the actual captured fixture through the production database IPC.
      const item = {
        title: 'Technical reference — Probability & logic',
        contentHtml: html,
        content: saved.payload.content,
        kind: 'text',
        tags: ['selection'],
      };
      const record = await win.webContents.executeJavaScript(
        'window.awe.createCapture(' + JSON.stringify(item) + ')',
      );
      await sleep(500);
      await win.webContents.executeJavaScript(
        'document.querySelector(' + JSON.stringify('[data-id="' + record.id + '"]') + ').click()',
      );
      await sleep(500);
      assert(
        await run(
          () =>
            document.querySelector('#detail-content mfrac') &&
            document.querySelector('#detail-content .study-diagram'),
        ),
      );
      assert(
        await run(() =>
          [...document.querySelectorAll('#detail-content div')].some(
            (n) => getComputedStyle(n).display === 'grid',
          ),
        ),
      );
      assert(await run(() => document.querySelectorAll('#detail-content mtable mtd').length === 4));
      assert(
        await run(() =>
          [...document.querySelectorAll('#detail-content h2')].every(
            (n) => getComputedStyle(n).borderTopWidth === '0px',
          ),
        ),
      );
      assert(
        await run(() => {
          const img = document.querySelector('#detail-content img[alt=Lowres]');
          return img.naturalWidth === 32 && Number(img.getAttribute('width')) === 32;
        }),
      );
      assert(
        await run(() =>
          [...document.querySelectorAll('#detail-content .awe-code-shell')].every(
            (n) => getComputedStyle(n).display === 'block',
          ),
        ),
      );
      assert(
        await run(
          () =>
            document
              .querySelector('#detail-content mtable')
              .previousElementSibling.getAttribute('stretchy') === 'true',
        ),
      );
      // Keyboard scrolling, pagination and automatic rendering repair of an old capture.
      await run(() => {
        document.getElementById('detail-content').focus();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      });
      assert(await run(() => document.getElementById('detail-content').scrollTop > 0));
      await run(() =>
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true })),
      );
      assert(
        await run(() => {
          const p = document.getElementById('detail-content');
          return p.scrollTop >= p.scrollHeight - p.clientHeight - 1;
        }),
      );
      await run(() =>
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true })),
      );
      assert.equal(await run(() => document.getElementById('detail-content').scrollTop), 0);
      const old = await run(() =>
        window.awe.createCapture({
          title: 'Existing v2.4 note',
          content: 'Matrix old capture',
          contentHtml: `<h2 data-awe-presentation='{"border-top-style":"solid","border-left-style":"solid"}'>Matrix</h2><math display="block"><mrow><mo>[</mo><table><tr><td><mn>2</mn></td><td><mn>3</mn></td></tr></table><mo>]</mo></mrow></math>`,
        }),
      );
      await sleep();
      await run(() =>
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })),
      );
      await sleep();
      assert.equal(
        await run(() => document.getElementById('detail-title').textContent),
        'Existing v2.4 note',
      );
      assert(
        await run(
          () =>
            document.querySelectorAll('#detail-content mtd').length === 2 &&
            getComputedStyle(document.querySelector('#detail-content h2')).borderTopWidth === '0px',
        ),
      );
      await snap('legacy-repaired');
      await run(() =>
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })),
      );
      await sleep();
      assert.equal(
        await run(() => document.getElementById('detail-title').textContent),
        item.title,
      );
      const settings = await run(() => window.awe.getSettings());
      assert.deepEqual(Object.keys(settings.shortcuts).sort(), [
        'clipboard',
        'clipboardAlt',
        'screenshot',
        'screenshotAlt',
      ]);
      console.log('KEYBOARD / LEGACY READER PASS', settings.shortcuts);
      await snap('technical-reader');
      await run(() => {
        document.getElementById('detail-content').scrollTop = 500;
      });
      await sleep();
      await snap('technical-diagrams');
      await run(() => {
        document.getElementById('detail-content').scrollTop = 0;
      });
      await run(() => document.getElementById('global-search').click());
      await run(() => {
        const q = document.getElementById('search');
        q.value = 'Probability';
        q.dispatchEvent(new Event('input'));
      });
      await sleep(450);
      assert(
        await run(
          () =>
            document.getElementById('capture-form').hidden &&
            !document.getElementById('top-search').hidden &&
            !document.querySelector(
              '.sidebar #search,.sidebar #filter-menu,.sidebar [data-view=search]',
            ),
        ),
      );
      await snap('top-search');
      await run(() => document.getElementById('search-close').click());
      await sleep();
      await run(() => document.getElementById('open-settings').click());
      await sleep();
      await snap('settings-appearance');
      await run(() => document.querySelector('[data-settings=reader]').click());
      await run(() => {
        const t = document.getElementById('reader-theme');
        t.value = 'custom';
        t.dispatchEvent(new Event('input'));
        const c = document.getElementById('reader-color');
        c.value = '#272e45';
        c.dispatchEvent(new Event('input'));
      });
      assert.equal(
        await run(() => document.documentElement.style.getPropertyValue('--reader-base')),
        '#272e45',
      );
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [path.resolve('extension/128.png')],
      });
      await run(() => document.getElementById('upload-background').click());
      await sleep(600);
      assert(
        (await run(() => window.awe.getReaderBackground())).startsWith('data:image/jpeg;base64,'),
      );
      assert(
        await run(() =>
          getComputedStyle(document.getElementById('background-preview')).backgroundImage.includes(
            'data:image/jpeg',
          ),
        ),
      );
      await snap('settings-reader');
      await run(() => document.getElementById('remove-background').click());
      await sleep();
      assert.equal(await run(() => window.awe.getReaderBackground()), '');
      await run(() => document.getElementById('reader-boundary').click());
      assert.equal(await run(() => document.documentElement.dataset.boundary), 'off');
      await run(() => document.getElementById('close-settings').click());
      for (const [w, h] of [
        [900, 540],
        [500, 400],
        [420, 360],
      ]) {
        win.setSize(w, h);
        await sleep();
        assert(
          await run(
            () =>
              document.documentElement.scrollWidth <= innerWidth &&
              document.documentElement.scrollHeight <= innerHeight,
          ),
        );
      }
      console.log('UI SEARCH / SETTINGS / BACKGROUND / RESPONSIVE PASS');
      app.quit();
    } catch (e) {
      console.error(e);
      page?.destroy();
      app.exit(1);
    }
  });
});
const FIXTURE = `<!doctype html><style>
 * {border-style:solid;border-width:0} .row {display:flex;gap:5px}.row a{display:inline}.custom-list{display:block}.custom-list>div{display:list-item;margin-left:20px}
 .kmap {display:grid;grid-template-columns:repeat(3,60px);gap:1px}.kmap>span{border:1px solid black;text-align:center;padding:6px}.group{background-color:rgb(255,230,110);color:rgb(20,20,20)}
 </style><main><p>You can explore <a href="https://example.org/">GeeksforGeeks</a> or <a href="https://example.org/">JLCPCB</a>.</p>
 <div role="list" class="custom-list"><div role="listitem">3-input truth tables</div><div role="listitem">Universal gate conversions</div><div role="listitem">IC pin numbers</div></div>
 <h2>Probability</h2><p>Compute <span data-latex="\\frac{P(A\\cap B)}{P(B)}" role="math">equation</span> and <math display="block"><mfrac><mn>1</mn><mn>4</mn></mfrac></math></p>
 <h2>Matrix</h2><math display="block"><mrow><mi>A</mi><mo>=</mo><mo stretchy="true">[</mo><mtable><mtr><mtd><mn>2</mn></mtd><mtd><mn>3</mn></mtd></mtr><mtr><mtd><mn>4</mn></mtd><mtd><mn>1</mn></mtd></mtr></mtable><mo stretchy="true">]</mo></mrow></math>
 <h2>Code</h2><pre><code><span style="display:block">#include &lt;iostream&gt;</span><span style="display:block">using namespace std;</span><span style="display:block">  return 0;</span></code></pre>
 <div style="display:flex;background:rgb(55,55,55);border:1px solid white"><div>C++</div><div style="display:flex"><pre style="width:400px;white-space:pre-wrap"><code><span style="display:inline-block;width:100%">#include &lt;iostream&gt;</span><span style="display:inline-block;width:100%">#include &lt;vector&gt;</span><span style="display:inline-block;width:100%">using namespace std;</span></code></pre></div></div>
 <img alt="Vector" width="400" src="data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20width='100'%20height='50'%20viewBox='0%200%20100%2050'%3E%3Crect%20width='100'%20height='50'%20fill='red'/%3E%3C/svg%3E"/><img alt="Lowres" width="400" />
 <h2>Truth table</h2><table><thead><tr><th>A</th><th>B</th><th>Y</th></tr></thead><tbody><tr><td>0</td><td>1</td><td>0</td></tr><tr><td>1</td><td>1</td><td>1</td></tr></tbody></table>
 <h2>K-map</h2><div class="kmap"><span>AB</span><span>00</span><span>01</span><span>0</span><span class="group">1</span><span class="group">1</span></div>
 <svg width="200" height="90" viewBox="0 0 200 90" role="img" aria-label="AND gate"><path d="M30 15 H70 Q120 15 120 45 Q120 75 70 75 H30 Z" fill="none" stroke="black" stroke-width="2"/><path d="M0 30H30M0 60H30M120 45H170" fill="none" stroke="black"/><text x="40" y="50">AND</text></svg><canvas width="180" height="50" aria-label="Circuit graph"></canvas><span data-citation-index="1">citation clutter</span></main>`;
