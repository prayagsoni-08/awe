const Database = require('better-sqlite3');
const fs = require('node:fs');
const path = require('node:path');

let db;

function ensureColumn(table, column, definition) {
  const columns = db
    .prepare(`PRAGMA table_info(${table})`)
    .all()
    .map((row) => row.name);
  if (!columns.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

function initializeDatabase(databasePath) {
  db = new Database(databasePath);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = FULL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');

  db.exec(`
    CREATE TABLE IF NOT EXISTS captures (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      content TEXT NOT NULL DEFAULT '',
      content_html TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'link', 'screenshot')),
      source_url TEXT NOT NULL DEFAULT '',
      source_title TEXT NOT NULL DEFAULT '',
      attachment_path TEXT NOT NULL DEFAULT '',
      tags_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      source_platform TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS captures_created_at_idx ON captures(created_at DESC);
    CREATE INDEX IF NOT EXISTS captures_kind_idx ON captures(kind);
  `);

  // Safe, additive migration for databases created by RecallBox 0.1.x.
  ensureColumn('captures', 'deleted_at', 'TEXT');
  ensureColumn('captures', 'pinned', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('captures', 'content_html', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('captures', 'is_favorite', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('captures', 'source_platform', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('captures', 'notes', "TEXT NOT NULL DEFAULT ''");
  db.exec(`CREATE TABLE IF NOT EXISTS capture_groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE,
    created_at TEXT NOT NULL
  )`);
  ensureColumn('captures', 'group_id', 'INTEGER REFERENCES capture_groups(id) ON DELETE SET NULL');
  db.exec(
    'CREATE INDEX IF NOT EXISTS captures_favorite_idx ON captures(is_favorite); CREATE INDEX IF NOT EXISTS captures_group_idx ON captures(group_id)',
  );
  return db;
}

function normalizeCapture(input = {}) {
  const content = typeof input.content === 'string' ? input.content.slice(0, 1500000) : '';
  const contentHtml =
    typeof input.contentHtml === 'string' ? input.contentHtml.slice(0, 2000000) : '';
  const suppliedTitle = typeof input.title === 'string' ? input.title.trim() : '';
  const title = (
    suppliedTitle ||
    content
      .split('\n')
      .find((line) => line.trim())
      ?.trim()
      .slice(0, 90) ||
    'Untitled capture'
  ).slice(0, 180);
  const allowedKinds = new Set(['text', 'link', 'screenshot']);
  const kind = allowedKinds.has(input.kind) ? input.kind : 'text';
  const tags = Array.isArray(input.tags)
    ? input.tags
        .filter((tag) => typeof tag === 'string')
        .slice(0, 24)
        .map((tag) => tag.trim().slice(0, 40))
        .filter(Boolean)
    : [];
  const sourceUrl = typeof input.sourceUrl === 'string' ? input.sourceUrl.slice(0, 2048) : '';

  return {
    title,
    content,
    contentHtml,
    kind,
    sourceUrl: /^(?:file|https?):\/\//i.test(sourceUrl) ? sourceUrl : '',
    sourceTitle: typeof input.sourceTitle === 'string' ? input.sourceTitle.slice(0, 300) : '',
    attachmentPath: typeof input.attachmentPath === 'string' ? input.attachmentPath : '',
    tagsJson: JSON.stringify([...new Set(tags)]),
    sourcePlatform:
      typeof input.sourcePlatform === 'string' ? input.sourcePlatform.slice(0, 80) : '',
    notes: typeof input.notes === 'string' ? input.notes.slice(0, 100000) : '',
  };
}

function mapRow(row) {
  if (!row) return null;
  let tags = [];
  try {
    tags = JSON.parse(row.tags_json || '[]');
  } catch {
    tags = [];
  }
  return {
    id: row.id,
    deletedAt: row.deleted_at,
    pinned: Boolean(row.pinned),
    groupId: row.group_id ?? null,
    title: row.title,
    content: row.content,
    contentHtml: row.content_html || '',
    kind: row.kind,
    sourceUrl: row.source_url,
    sourceTitle: row.source_title,
    attachmentPath: row.attachment_path,
    tags,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    favorite: Boolean(row.is_favorite),
    sourcePlatform: row.source_platform || '',
    notes: row.notes || '',
  };
}

function getCaptureById(id) {
  return mapRow(db.prepare('SELECT * FROM captures WHERE id = ?').get(id));
}

function createCapture(input = {}) {
  if (!db) throw new Error('Database is not initialized');
  const item = normalizeCapture(input);
  const now = new Date().toISOString();
  const result = db
    .prepare(
      `
    INSERT INTO captures (title, content, content_html, kind, source_url, source_title, attachment_path, tags_json, created_at, updated_at, is_favorite, source_platform, notes)
    VALUES (@title, @content, @contentHtml, @kind, @sourceUrl, @sourceTitle, @attachmentPath, @tagsJson, @createdAt, @updatedAt, 0, @sourcePlatform, @notes)
  `,
    )
    .run({ ...item, createdAt: now, updatedAt: now });
  return getCaptureById(Number(result.lastInsertRowid));
}

function listCaptures({
  query = '',
  kind = '',
  favorite = false,
  recent = false,
  trash = false,
  summary = false,
} = {}) {
  const conditions = [trash ? 'deleted_at IS NOT NULL' : 'deleted_at IS NULL'];
  const params = [];
  if (kind && ['text', 'link', 'screenshot'].includes(kind)) {
    conditions.push('kind = ?');
    params.push(kind);
  }
  if (favorite) conditions.push('is_favorite = 1');
  if (recent) {
    conditions.push('created_at >= ?');
    params.push(new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString());
  }
  const trimmed = String(query).trim();
  if (trimmed) {
    const pattern = `%${trimmed.slice(0, 120)}%`;
    conditions.push(
      '(title LIKE ? OR content LIKE ? OR source_title LIKE ? OR source_url LIKE ? OR tags_json LIKE ? OR notes LIKE ? OR source_platform LIKE ?)',
    );
    params.push(pattern, pattern, pattern, pattern, pattern, pattern, pattern);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  return db
    .prepare(
      `SELECT ${summary ? 'id,title,substr(content,1,420) AS content,kind,source_url,source_title,source_platform,created_at,deleted_at,is_favorite,tags_json,pinned,group_id' : '*'} FROM captures ${where} ORDER BY ${trash ? 'deleted_at' : 'created_at'} DESC,id DESC`,
    )
    .all(...params)
    .map(mapRow);
}

// One-level groups are local metadata. Removing a group never deletes its notes.
function listGroups() {
  return db
    .prepare(
      `SELECT g.id,g.name,(SELECT COUNT(*) FROM captures c
    WHERE c.group_id=g.id AND c.deleted_at IS NULL) AS count
    FROM capture_groups g ORDER BY g.name COLLATE NOCASE,g.id`,
    )
    .all();
}
function groupName(value) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 100)
    throw Error('Enter a group name (1–100 characters).');
  return value.trim();
}
function groupId(value) {
  if (
    !Number.isSafeInteger(value) ||
    value <= 0 ||
    !db.prepare('SELECT 1 FROM capture_groups WHERE id=?').get(value)
  )
    throw Error('This group no longer exists.');
  return value;
}
function moveCaptures(ids, destination) {
  if (!Array.isArray(ids) || !ids.every((i) => Number.isSafeInteger(i) && i > 0))
    throw Error('Invalid item selection.');
  const target = destination === null ? null : groupId(destination);
  const stmt = db.prepare(
    'UPDATE captures SET group_id=? WHERE id=? AND deleted_at IS NULL AND group_id IS NOT ?',
  );
  return db.transaction(() => {
    let count = 0;
    for (const id of new Set(ids)) count += stmt.run(target, id, target).changes;
    return count;
  })();
}
function createGroup(name, ids = []) {
  return db.transaction(() => {
    const clean = groupName(name);
    if (db.prepare('SELECT 1 FROM capture_groups WHERE name=? COLLATE NOCASE').get(clean))
      throw Error('A group with this name already exists.');
    const id = Number(
      db
        .prepare('INSERT INTO capture_groups(name,created_at) VALUES (?,?)')
        .run(clean, new Date().toISOString()).lastInsertRowid,
    );
    moveCaptures(ids, id);
    return { id, name: clean };
  })();
}
function renameGroup(id, name) {
  const target = groupId(id),
    clean = groupName(name);
  if (
    db
      .prepare('SELECT 1 FROM capture_groups WHERE name=? COLLATE NOCASE AND id<>?')
      .get(clean, target)
  )
    throw Error('A group with this name already exists.');
  db.prepare('UPDATE capture_groups SET name=? WHERE id=?').run(clean, target);
  return { id: target, name: clean };
}
function removeGroup(id) {
  const target = groupId(id);
  return db.transaction(() => {
    // Explicitly ungroup active and trashed captures, also on legacy schemas.
    db.prepare('UPDATE captures SET group_id=NULL WHERE group_id=?').run(target);
    return db.prepare('DELETE FROM capture_groups WHERE id=?').run(target).changes;
  })();
}

function setPinned(id, value) {
  db.prepare('UPDATE captures SET pinned=? WHERE id=? AND deleted_at IS NULL').run(
    value ? 1 : 0,
    id,
  );
  return getCaptureById(id);
}
function setCaptureFavorite(id, favorite) {
  const result = db
    .prepare('UPDATE captures SET is_favorite = ?, updated_at = ? WHERE id = ?')
    .run(favorite ? 1 : 0, new Date().toISOString(), id);
  return result.changes ? getCaptureById(id) : null;
}

function updateCaptureNotes(id, notes) {
  const result = db
    .prepare('UPDATE captures SET notes = ?, updated_at = ? WHERE id = ?')
    .run(String(notes || '').slice(0, 100000), new Date().toISOString(), id);
  return result.changes ? getCaptureById(id) : null;
}

function updateCapture(id, input = {}) {
  const existing = getCaptureById(id);
  if (!existing) return null;
  const merged = { ...existing, ...input, kind: existing.kind };
  if (
    Object.prototype.hasOwnProperty.call(input, 'content') &&
    input.content !== existing.content &&
    !Object.prototype.hasOwnProperty.call(input, 'contentHtml')
  )
    merged.contentHtml = '';
  const normalized = normalizeCapture(merged);
  const now = new Date().toISOString();
  const result = db
    .prepare(
      `
    UPDATE captures
    SET title = @title, content = @content, content_html = @contentHtml, source_url = @sourceUrl,
        source_title = @sourceTitle, tags_json = @tagsJson, updated_at = @updatedAt
    WHERE id = @id
  `,
    )
    .run({
      id,
      title: normalized.title,
      content: normalized.content,
      contentHtml: normalized.contentHtml,
      sourceUrl: normalized.sourceUrl,
      sourceTitle: normalized.sourceTitle,
      tagsJson: normalized.tagsJson,
      updatedAt: now,
    });
  return result.changes ? getCaptureById(id) : null;
}

function changeTrash(ids, mode) {
  if (!Array.isArray(ids) || !ids.every(Number.isSafeInteger)) throw Error('Invalid selection');
  const sql = {
    trash: 'UPDATE captures SET deleted_at=? WHERE id=? AND deleted_at IS NULL',
    restore: 'UPDATE captures SET deleted_at=NULL WHERE id=? AND deleted_at IS NOT NULL',
    purge: 'DELETE FROM captures WHERE id=? AND deleted_at IS NOT NULL',
  }[mode];
  if (!sql) throw Error('Unknown action');
  const statement = db.prepare(sql);
  const paths = db.prepare(
    'SELECT attachment_path FROM captures WHERE id=? AND deleted_at IS NOT NULL',
  );
  const refs = db.prepare('SELECT 1 FROM captures WHERE attachment_path=? LIMIT 1');
  return db.transaction(() => {
    const now = new Date().toISOString(),
      changed = [],
      files = [];
    for (const id of new Set(ids)) {
      const file = mode === 'purge' && paths.get(id)?.attachment_path;
      if (statement.run(...(mode === 'trash' ? [now, id] : [id])).changes) {
        changed.push(id);
        if (file && !refs.get(file)) files.push(file);
      }
    }
    return { changed, files };
  })();
}
function deleteCapture(id) {
  return changeTrash([id], 'trash').changed.length === 1;
}

function migrateAttachmentPaths(oldRoot, newRoot) {
  if (!db || !oldRoot || !newRoot) return 0;
  const oldPrefix = `${path.resolve(oldRoot).toLowerCase()}${path.sep}`;
  const rows = db
    .prepare("SELECT id, attachment_path FROM captures WHERE attachment_path <> ''")
    .all();
  const update = db.prepare('UPDATE captures SET attachment_path = ?, updated_at = ? WHERE id = ?');
  let changed = 0;
  const transaction = db.transaction(() => {
    for (const row of rows) {
      const resolved = path.resolve(row.attachment_path);
      if (!resolved.toLowerCase().startsWith(oldPrefix)) continue;
      const relative = path.relative(oldRoot, resolved);
      const nextPath = path.join(newRoot, relative);
      if (fs.existsSync(nextPath)) {
        update.run(nextPath, new Date().toISOString(), row.id);
        changed += 1;
      }
    }
  });
  transaction();
  return changed;
}

async function createDatabaseBackup(backupPath) {
  if (!db) throw new Error('Database is not initialized');
  await db.backup(backupPath);
  return backupPath;
}

function checkDatabase() {
  if (!db) return false;
  const result = db.pragma('quick_check', { simple: true });
  return result === 'ok';
}

function getCaptureCount() {
  return db.prepare('SELECT COUNT(*) AS count FROM captures').get().count;
}

function saveBrowser(payload) {
  const item = normalizeCapture(payload);
  if (!item.sourceUrl) throw Error('Unsupported source');
  if (payload.content.length > 1500000 || (payload.contentHtml || '').length > 2000000)
    throw Error('Page too large. Select a shorter section.');
  const row = db
    .prepare(
      'SELECT id,title FROM captures WHERE deleted_at IS NULL AND source_url=? AND content=? AND content_html=? LIMIT 1',
    )
    .get(item.sourceUrl, item.content, item.contentHtml);
  return row
    ? { ...row, duplicate: true }
    : createCapture({ ...payload, kind: 'text', attachmentPath: '', notes: '' });
}

module.exports = {
  listGroups,
  createGroup,
  renameGroup,
  removeGroup,
  moveCaptures,
  setPinned,
  changeTrash,
  saveBrowser,
  initializeDatabase,
  createCapture,
  getCaptureById,
  listCaptures,
  setCaptureFavorite,
  updateCaptureNotes,
  updateCapture,
  deleteCapture,
  migrateAttachmentPaths,
  createDatabaseBackup,
  checkDatabase,
  getCaptureCount,
};
