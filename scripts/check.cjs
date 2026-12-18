const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

function check(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) check(file);
    else if (/\.[cm]?js$/.test(file) && !file.endsWith('.min.js')) {
      execFileSync(process.execPath, ['--check', file], { stdio: 'inherit' });
    }
  }
}
for (const dir of ['src', 'extension', 'tests', 'scripts']) check(dir);
console.log('JavaScript syntax checks passed.');
