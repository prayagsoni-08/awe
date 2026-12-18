const { JSDOM } = require('jsdom'),
  fs = require('fs'),
  assert = require('node:assert/strict');
const db = require('../src/main/database');
const path = require('path').join(fs.mkdtempSync(require('os').tmpdir() + '/awe-'), 'a.sqlite');
const sqlite = new (require('better-sqlite3'))(path);
sqlite.exec(
  "CREATE TABLE captures(id INTEGER PRIMARY KEY,title TEXT,content TEXT,source_url TEXT,source_title TEXT,kind TEXT,tags_json TEXT,attachment_path TEXT,created_at TEXT,updated_at TEXT); INSERT INTO captures VALUES(1,'Old','legacy','','','text','[]','','2001','2001')",
);
sqlite.close();
db.initializeDatabase(path);
assert.equal(db.getCaptureById(1).content, 'legacy');
assert.equal(db.listCaptures({ recent: true }).length, 0);
function sample(html, url, modes) {
  const dom = new JSDOM(html, { url, runScripts: 'outside-only' });
  const w = dom.window,
    d = w.document;
  let cb;
  w.chrome = { runtime: { onMessage: { addListener: (f) => (cb = f) } } };
  const before = d.body.innerHTML;
  w.eval(fs.readFileSync('extension/content.js', 'utf8'));
  assert.equal(d.body.innerHTML, before);
  for (const mode of modes) {
    if (mode === 'selection') {
      const p = [...d.querySelectorAll('p')].find(
        (x) => x.textContent.trim().length > 25 && !x.closest('nav,aside,form,footer'),
      );
      w.getSelection().selectAllChildren(p);
    }
    cb({ type: 'extract', mode }, null, ({ error, payload }) => {
      assert(!error, error);
      const item = db.saveBrowser(payload);
      assert.equal(item.sourceUrl, url);
      assert.equal(item.sourceTitle, d.title);
      assert(Date.parse(item.createdAt) > Date.now() - 5000);
      assert(item.sourcePlatform);
      assert(!item.content.includes('secret'));
      assert.equal(db.saveBrowser(payload).duplicate, true);
      assert.equal(
        db.updateCapture(item.id, { title: 'Renamed', content: item.content }).contentHtml,
        item.contentHtml,
      );
      assert.equal(db.getCaptureById(item.id).contentHtml, payload.contentHtml);
      if (mode === 'answer')
        assert(new JSDOM(item.contentHtml).window.document.querySelector('strong'));
      console.log(url, mode, item.content.length, item.sourcePlatform);
    });
  }
  w.close();
}
for (const [host, tag] of [
  ['chatgpt.com', 'div data-message-author-role="assistant"'],
  ['gemini.google.com', 'model-response'],
  ['claude.ai', 'div class="font-claude-response"'],
])
  sample(
    '<title>Chat</title><' +
      tag +
      '><strong>Hello</strong><form>secret</form><p>Answer</p></' +
      tag.split(' ')[0] +
      '>',
    'https://' + host + '/',
    ['answer'],
  );
for (const [file, url] of [
  ['doc', 'https://docs.python.org/3/tutorial/controlflow.html'],
  ['blog', 'https://blog.python.org/'],
  ['example', 'https://example.com/'],
  ['rfc', 'https://www.rfc-editor.org/rfc/rfc9110.html'],
])
  if (fs.existsSync(require('path').join(process.env.AWE_SAMPLES || 'samples', file)))
    sample(
      fs.readFileSync(require('path').join(process.env.AWE_SAMPLES || 'samples', file), 'utf8'),
      url,
      file === 'rfc' ? ['selection'] : ['selection', 'page'],
    );
db.setCaptureFavorite(1, true);
assert.equal(db.listCaptures({ favorite: true, query: 'legacy' }).length, 1);
const ss = db.createCapture({ kind: 'screenshot', content: 'image' });
assert.equal(db.listCaptures({ kind: 'screenshot' }).length, 1);
assert(db.deleteCapture(ss.id));
assert(db.checkDatabase());
db.createDatabaseBackup(path + '.bak').then(() => console.log('Backup OK'));
