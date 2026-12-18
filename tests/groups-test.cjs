// Actual Electron/SQLite group integration. Drag events use real Chromium DOM/DataTransfer with synthesized dispatch.
const { app } = require('electron');
const assert = require('node:assert/strict'),
  fs = require('fs'),
  path = require('path'),
  os = require('os');
const home =
  process.env.AWE_GROUP_TEST_HOME || fs.mkdtempSync(path.join(os.tmpdir(), 'awe-groups-'));
app.setPath('appData', home);
console.log(home);
require('../src/main/main');
const sleep = (ms = 260) => new Promise((r) => setTimeout(r, ms));
app.once('browser-window-created', (_, win) => {
  const wc = win.webContents,
    run = (f) => wc.executeJavaScript('(' + f + ')()');
  wc.on('console-message', (e) => {
    if (e.level === 'error') console.log('console', e.message);
  });
  wc.on('render-process-gone', (_, details) => {
    console.error(details);
    app.exit(1);
  });
  const snap = async (n) =>
    fs.writeFileSync(path.join(home, n + '.png'), (await wc.capturePage()).toPNG());
  const click = (sel) =>
    wc.executeJavaScript('document.querySelector(' + JSON.stringify(sel) + ').click()');
  const text = (sel, val) =>
    wc.executeJavaScript(
      'document.querySelector(' + JSON.stringify(sel) + ').value=' + JSON.stringify(val),
    );
  const submit = async () => {
    await click('#organize-submit');
    await sleep();
  };
  const rows = () => run(() => window.awe.listCaptures({})),
    folders = () => run(() => window.awe.listGroups());
  const card = (id) => '[data-id="' + id + '"]';
  const group = (id) => '[data-group-id="' + id + '"]';
  async function openAction(sel, label) {
    await click(sel);
    await sleep(80);
    await wc.executeJavaScript(
      '[...document.querySelectorAll("#row-menu button")].find(b=>b.textContent.trim()===' +
        JSON.stringify(label) +
        ').click()',
    );
    await sleep(80);
  }
  wc.once('did-finish-load', async () => {
    try {
      await sleep(400);
      win.setSize(1320, 720);
      await sleep();
      if (process.env.AWE_GROUP_TEST_RESTART) {
        const gs = await folders(),
          rs = await rows();
        assert.equal(gs.find((g) => g.name === 'Electronics').count, 1);
        assert(
          rs.some(
            (r) =>
              r.title === 'Logic gates (renamed)' &&
              r.groupId === gs.find((g) => g.name === 'Electronics').id,
          ),
        );
        assert.equal(
          await run(() => document.querySelector('.group-toggle').getAttribute('aria-expanded')),
          'false',
        );
        console.log('RESTART PERSISTENCE PASS');
        app.quit();
        return;
      }
      const [a, b, c] = await run(async () =>
        Promise.all([
          window.awe.createCapture({
            title: 'Logic gates',
            content: 'A and B',
            contentHtml: '<h2>AND gate</h2><p>Truth table notes.</p>',
          }),
          window.awe.createCapture({
            title: 'K-map',
            content: 'F = B complement',
            contentHtml:
              '<h2>Karnaugh map</h2><math><mi>F</mi><mo>=</mo><mover><mi>B</mi><mo>¯</mo></mover></math>',
          }),
          window.awe.createCapture({ title: 'Statistics', content: 'Probability notes' }),
        ]),
      );
      await sleep();
      await click('#new-group');
      await text('#organize-name', 'Digital circuits');
      await submit();
      let g = (await folders()).find((g) => g.name === 'Digital circuits');
      assert(g);
      assert.equal(g.count, 0);
      await openAction(card(a.id) + ' .row-more', 'Move to group');
      await text('#organize-destination', String(g.id));
      await submit();
      assert.equal((await rows()).find((r) => r.id === a.id).groupId, g.id);
      await openAction(card(a.id) + ' .row-more', 'Rename');
      await text('#organize-name', 'Logic gates (renamed)');
      await submit();
      assert.equal((await rows()).find((r) => r.id === a.id).title, 'Logic gates (renamed)');
      assert.equal(
        await run(
          async () =>
            (
              await window.awe.getCapture(
                (await window.awe.listCaptures({})).find((r) => r.title === 'Logic gates (renamed)')
                  .id,
              )
            ).contentHtml,
        ),
        a.contentHtml,
      );
      await click(card(a.id) + ' .row-pin');
      await sleep();
      assert((await rows()).find((r) => r.id === a.id).pinned);
      await openAction(group(g.id) + ' .group-more', 'Rename group');
      await text('#organize-name', 'Electronics');
      await submit();
      assert.equal((await folders())[0].name, 'Electronics');
      // Move another item by dispatching browser-native drag events into actual UI handlers.
      const drag = async (from, to) => {
        await wc.executeJavaScript(
          `(()=>{const dt=new DataTransfer(),s=document.querySelector(${JSON.stringify(from)}),t=document.querySelector(${JSON.stringify(to)});s.dispatchEvent(new DragEvent('dragstart',{dataTransfer:dt,bubbles:true,cancelable:true}));t.dispatchEvent(new DragEvent('dragover',{dataTransfer:dt,bubbles:true,cancelable:true}));if(!t.classList.contains('drop-active'))throw Error('missing drop highlight');t.dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}));s.dispatchEvent(new DragEvent('dragend',{dataTransfer:dt,bubbles:true}));})()`,
        );
        await sleep();
      };
      await drag(card(b.id), group(g.id) + ' .group-header');
      assert.equal((await rows()).find((r) => r.id === b.id).groupId, g.id);
      await click(card(a.id));
      await sleep();
      await snap('groups-expanded');
      await click(card(b.id) + ' .row-more');
      await sleep();
      assert(await run(() => document.querySelector('#row-menu').matches(':popover-open')));
      await snap('groups-menu');
      await run(() => document.querySelector('#row-menu').hidePopover());
      await click(group(g.id) + ' .group-toggle');
      assert(await run(() => document.querySelector('.group-children').hidden));
      await run(() => {
        const toggle = document.querySelector('.group-toggle');
        toggle.focus();
        toggle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      });
      assert(await run(() => !document.querySelector('.group-children').hidden));
      await drag(card(b.id), '[data-drop-group="root"]');
      assert.equal((await rows()).find((r) => r.id === b.id).groupId, null);
      // Bulk move, via new group destination.
      await click('#select-mode');
      await click(card(b.id));
      await click(card(c.id));
      await click('#bulk-group');
      await text('#organize-destination', 'new');
      await submit();
      await sleep();
      assert(await run(() => document.querySelector('#organize-dialog').open));
      await text('#organize-name', 'Study archive');
      await submit();
      const g2 = (await folders()).find((g) => g.name === 'Study archive');
      assert.equal(g2.count, 2);
      // duplicate validation and trash preserves membership.
      await click('#new-group');
      await text('#organize-name', 'electronics');
      await submit();
      assert.match(
        await run(() => document.querySelector('#organize-error').textContent),
        /exists/,
      );
      await click('#organize-cancel');
      await openAction(card(b.id) + ' .row-more', 'Move to Trash');
      assert.equal(
        (await run(() => window.awe.listCaptures({ trash: true }))).find((r) => r.id === b.id)
          .groupId,
        g2.id,
      );
      await run(() => document.querySelector('#toast button').click());
      await sleep();
      assert.equal((await rows()).find((r) => r.id === b.id).groupId, g2.id);
      // Dissolve a folder without touching the content, including a trashed item.
      await openAction(card(c.id) + ' .row-more', 'Move to Trash');
      await sleep();
      await run(() => {
        window.confirm = () => true;
      }); // override page confirm only for a test
      await openAction(group(g2.id) + ' .group-more', 'Remove group (keep items)');
      assert.equal((await rows()).find((r) => r.id === b.id).groupId, null);
      assert.equal(
        (await run(() => window.awe.listCaptures({ trash: true }))).find((r) => r.id === c.id)
          .groupId,
        null,
      );
      await run(() => document.querySelector('[data-view="all"]').click());
      await sleep();
      assert.equal((await folders()).length, 1);
      await click(group(g.id) + ' .group-toggle');
      await snap('groups-collapsed');
      await click('#global-search');
      await text('#search', 'Logic gates');
      await run(() => document.querySelector('#search').dispatchEvent(new Event('input')));
      await sleep();
      assert.equal(await run(() => document.querySelectorAll('.capture-card').length), 1);
      assert.match(
        await run(() => document.querySelector('.capture-card small').textContent),
        /Electronics/,
      );
      await click('#search-close');
      await sleep();
      assert.equal(
        await run(() => document.querySelector('.group-toggle').getAttribute('aria-expanded')),
        'false',
      );
      for (const [w, h] of [
        [900, 540],
        [500, 400],
        [420, 360],
        [1320, 720],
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
      console.log('GROUP CREATE / RENAME / PIN / DRAG / UNGROUP / BULK / TRASH / SEARCH PASS');
      app.quit();
    } catch (e) {
      console.error('GROUPS FAILED', e);
      app.exit(1);
    }
  });
});
