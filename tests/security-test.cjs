const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'awe-security-'));
app.setPath('appData', home);
const backups = path.join(home, 'awe', 'backups');
fs.mkdirSync(backups, { recursive: true });
const manual = path.join(backups, 'awe-backup-2000-01-01.sqlite');
fs.writeFileSync(manual, 'manual backup fixture');
for (let day = 1; day <= 20; day++) {
  fs.writeFileSync(
    path.join(backups, 'awe-auto-2000-01-' + String(day).padStart(2, '0') + '.sqlite'),
    '',
  );
}
const outside = path.join(home, 'private.png');
fs.writeFileSync(outside, 'private file fixture');

require('../src/main/main');
app.whenReady().then(async () => {
  try {
    const win = BrowserWindow.getAllWindows()[0];
    if (win.webContents.isLoading()) {
      await new Promise((resolve) => win.webContents.once('did-finish-load', resolve));
    }
    const run = (script) => win.webContents.executeJavaScript(script);
    const record = await run(
      'window.awe.createCapture(' +
        JSON.stringify({
          title: 'Attachment boundary',
          content: 'fixture',
          kind: 'screenshot',
          attachmentPath: outside,
        }) +
        ')',
    );
    assert.equal(record.attachmentPath, '');
    assert.equal(await run('window.awe.getAttachmentData(' + record.id + ')'), null);
    assert.equal(await run('window.awe.copyScreenshot(' + record.id + ')'), false);
    await run('window.awe.batch([' + record.id + '], "trash")');
    await run('window.awe.batch([' + record.id + '], "purge")');
    assert(fs.existsSync(outside));

    assert(fs.existsSync(manual));
    assert(fs.readdirSync(backups).filter((name) => name.startsWith('awe-auto-')).length <= 15);

    const url = win.webContents.getURL();
    await run('location.href = "https://example.invalid/"; true');
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal(win.webContents.getURL(), url);
    const response = await fetch('http://127.0.0.1:47831/capture', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"content":"unauthorized"}',
    });
    assert.equal(response.status, 401);
    console.log('ATTACHMENT BOUNDARY / BACKUP RETENTION / NAVIGATION / BRIDGE AUTH PASS');
    app.quit();
  } catch (error) {
    console.error(error);
    app.exit(1);
  }
});
