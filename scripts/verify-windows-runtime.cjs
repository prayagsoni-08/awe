// Run using the packaged Electron executable in Node mode on Windows.
const assert = require('node:assert/strict');
const path = require('node:path');

const archive = process.argv[2];
assert(archive, 'Pass the path to the packaged app.asar.');
const Database = require(path.join(path.resolve(archive), 'node_modules', 'better-sqlite3'));
const db = new Database(':memory:');
db.exec('CREATE TABLE test (value TEXT NOT NULL)');
db.prepare('INSERT INTO test VALUES (?)').run('awe');
assert.equal(db.prepare('SELECT value FROM test').get().value, 'awe');
assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
db.close();
console.log('Packaged SQLite runtime OK');
