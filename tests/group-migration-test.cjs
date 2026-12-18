// Run with Electron because better-sqlite3 is built for Electron's ABI.
const { app } = require('electron'),
  assert = require('node:assert/strict'),
  fs = require('fs'),
  os = require('os'),
  path = require('path'),
  Database = require('better-sqlite3');
app.whenReady().then(() => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'awe-group-migration-')),
    file = path.join(folder, 'legacy.sqlite');
  try {
    const old = new Database(file);
    // 2.5 captures schema, deliberately no group table/column.
    old.exec(`CREATE TABLE captures(id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT NOT NULL,content TEXT NOT NULL DEFAULT '',content_html TEXT NOT NULL DEFAULT '',kind TEXT NOT NULL DEFAULT 'text',source_url TEXT NOT NULL DEFAULT '',source_title TEXT NOT NULL DEFAULT '',attachment_path TEXT NOT NULL DEFAULT '',tags_json TEXT NOT NULL DEFAULT '[]',created_at TEXT NOT NULL,updated_at TEXT NOT NULL,is_favorite INTEGER NOT NULL DEFAULT 0,source_platform TEXT NOT NULL DEFAULT '',notes TEXT NOT NULL DEFAULT '',deleted_at TEXT,pinned INTEGER NOT NULL DEFAULT 0);
  INSERT INTO captures(title,content,content_html,created_at,updated_at,pinned,is_favorite) VALUES('Old note','example','<p>Rich text</p>','2026-12-18','2026-12-18',1,1);
  INSERT INTO captures(title,content,created_at,updated_at,deleted_at) VALUES('Old trash','deleted text','2026-12-18','2026-12-18','2026-12-18');`);
    old.close();
    const db = require('../src/main/database');
    const connection = db.initializeDatabase(file);
    const first = db.getCaptureById(1);
    assert.equal(first.groupId, null);
    assert(first.pinned && first.favorite);
    assert.equal(first.contentHtml, '<p>Rich text</p>');
    assert.equal(db.listCaptures({ trash: true })[0].id, 2);
    const group = db.createGroup('Study', [1]);
    assert.equal(db.getCaptureById(1).groupId, group.id);
    assert.throws(() => db.createGroup('study'), /exists/);
    assert.throws(() => db.moveCaptures([1], 999), /exists/);
    db.changeTrash([1], 'trash');
    assert.equal(db.getCaptureById(1).groupId, group.id);
    db.removeGroup(group.id);
    assert.equal(db.getCaptureById(1).groupId, null);
    db.changeTrash([1], 'restore');
    assert.equal(db.getCaptureById(1).contentHtml, '<p>Rich text</p>');
    assert(db.checkDatabase());
    connection.close();
    fs.rmSync(folder, { recursive: true, force: true });
    console.log('LEGACY DATABASE MIGRATION / GROUP INTEGRITY PASS');
    app.exit(0);
  } catch (e) {
    console.error(e);
    app.exit(1);
  }
});
