const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { build, Platform, Arch } = require('electron-builder');

const root = path.resolve(__dirname, '..');
const stage = path.join(root, '.packaging', 'app');
const output = path.join(root, 'dist');
const icon = path.join(root, 'build', 'icon.ico');
const sourcePackage = require('../package.json');

function copy(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.cpSync(from, to, { recursive: true });
}

function copyModule(name, paths) {
  const from = path.join(root, 'node_modules', name);
  const to = path.join(stage, 'node_modules', name);
  for (const file of paths) copy(path.join(from, file), path.join(to, file));
}

function prepareApp() {
  fs.rmSync(stage, { recursive: true, force: true });
  fs.mkdirSync(stage, { recursive: true });
  for (const name of ['src', 'extension', 'LICENSE']) {
    copy(path.join(root, name), path.join(stage, name));
  }

  // The package includes a Node-API Windows prebuild. Do not ship a native
  // binary compiled on the host or rebuild it for the host's platform.
  copyModule('better-sqlite3', ['package.json', 'LICENSE', 'lib', 'prebuilds/win32-x64.node']);
  copyModule('node-addon-api', ['.']);

  const manifest = {
    name: sourcePackage.name,
    productName: sourcePackage.productName,
    version: sourcePackage.version,
    description: sourcePackage.description,
    author: sourcePackage.author,
    license: sourcePackage.license,
    main: sourcePackage.main,
    dependencies: sourcePackage.dependencies,
  };
  fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
}

async function main() {
  prepareApp();
  const artifacts = await build({
    projectDir: root,
    targets: Platform.WINDOWS.createTarget(['nsis'], Arch.x64),
    publish: 'never',
    config: {
      appId: 'io.github.prayagsoni08.awe',
      productName: 'awe',
      electronVersion: sourcePackage.devDependencies.electron,
      directories: { app: stage, output, buildResources: path.join(root, 'build') },
      artifactName: 'awe-Setup-${version}-${arch}.${ext}',
      asar: true,
      asarUnpack: ['**/*.node'],
      npmRebuild: false,
      nodeGypRebuild: false,
      files: ['src/**/*', 'extension/**/*', 'LICENSE', 'package.json', 'node_modules/**/*'],
      extraResources: [{ from: path.join(stage, 'extension'), to: 'browser-extension' }],
      win: {
        target: 'nsis',
        icon,
        signExecutable: false,
        requestedExecutionLevel: 'asInvoker',
      },
      nsis: {
        oneClick: false,
        perMachine: false,
        allowElevation: false,
        allowToChangeInstallationDirectory: false,
        differentialPackage: false,
        packElevateHelper: false,
        script: path.join(root, 'build', 'installer.nsi'),
        installerLanguages: ['en_US'],
        createDesktopShortcut: true,
        createStartMenuShortcut: true,
        deleteAppDataOnUninstall: false,
        runAfterFinish: true,
        installerIcon: icon,
        uninstallerIcon: icon,
        license: path.join(root, 'LICENSE'),
      },
    },
  });
  for (const file of artifacts.filter((name) => name.endsWith('.exe'))) {
    const hash = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    fs.writeFileSync(file + '.sha256', hash + '  ' + path.basename(file) + '\n');
    console.log(path.basename(file) + ': ' + hash);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
