const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const electron = require('electron');

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
delete env.AWE_TEMP;
delete env.AWE_GROUP_TEST_HOME;
delete env.AWE_GROUP_TEST_RESTART;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'awe-test-groups-'));
const flags =
  process.platform === 'linux' ? ['--headless', '--ozone-platform=headless', '--disable-gpu'] : [];

function run(name, extraEnv = {}, node = false) {
  console.log('\n' + name);
  const result = spawnSync(electron, [...(node ? [] : flags), path.join('tests', name + '.cjs')], {
    env: { ...env, ...extraEnv, ...(node ? { ELECTRON_RUN_AS_NODE: '1' } : {}) },
    stdio: 'inherit',
    timeout: 120000,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error(name + ' failed: ' + (result.status ?? result.signal));
}

try {
  for (const name of ['capture-test', 'bridge-test', 'fidelity-test']) run(name, {}, true);
  for (const name of [
    'group-migration-test',
    'technical-test',
    'overline-test',
    'workspace-test',
    'pdf-capture-test',
    'security-test',
  ])
    run(name);
  run('groups-test', { AWE_GROUP_TEST_HOME: profile });
  run('groups-test', { AWE_GROUP_TEST_HOME: profile, AWE_GROUP_TEST_RESTART: '1' });
  console.log('\nAll regression tests passed.');
} finally {
  fs.rmSync(profile, { recursive: true, force: true });
}
