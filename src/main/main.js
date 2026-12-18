const {
  app,
  BrowserWindow,
  ipcMain,
  globalShortcut,
  desktopCapturer,
  screen,
  clipboard,
  ClipboardItem,
  shell,
  nativeImage,
  dialog,
} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {
  setPinned,
  listGroups,
  createGroup,
  renameGroup,
  removeGroup,
  moveCaptures,
  changeTrash,
  saveBrowser,
  initializeDatabase,
  createCapture,
  listCaptures,
  getCaptureById,
  setCaptureFavorite,
  updateCaptureNotes,
  updateCapture,
  migrateAttachmentPaths,
  createDatabaseBackup,
  checkDatabase,
} = require('./database');
const { createCaptureServer, PORT } = require('./capture-server');

app.setName('awe');
const appDataRoot = app.getPath('appData');
const dataDirectory = path.join(appDataRoot, 'awe');
const legacyDataDirectory = path.join(appDataRoot, 'RecallBox');
app.setPath('userData', dataDirectory);

let mainWindow = null;
let overlayWindow = null;
let databasePath = '';
let bridgeToken = '';
let pendingScreenshot = null;
const shortcuts = {};

function migrateLegacyData() {
  if (!fs.existsSync(legacyDataDirectory)) return false;
  const oldDatabase = path.join(legacyDataDirectory, 'recallbox.sqlite');
  const newDatabase = path.join(dataDirectory, 'awe.sqlite');
  const existingNewDatabase = fs.existsSync(newDatabase);
  if (existingNewDatabase) return false;
  fs.mkdirSync(dataDirectory, { recursive: true });
  try {
    fs.cpSync(legacyDataDirectory, dataDirectory, {
      recursive: true,
      force: false,
      errorOnExist: false,
    });
    if (fs.existsSync(oldDatabase) && !fs.existsSync(newDatabase)) {
      fs.copyFileSync(oldDatabase, newDatabase);
      for (const suffix of ['-wal', '-shm']) {
        const oldSidecar = `${oldDatabase}${suffix}`;
        if (fs.existsSync(oldSidecar)) fs.copyFileSync(oldSidecar, `${newDatabase}${suffix}`);
      }
    }
    return true;
  } catch (error) {
    console.error('Could not migrate the previous local data folder:', error);
    return false;
  }
}

function getOrCreateBridgeToken() {
  const tokenPath = path.join(dataDirectory, 'bridge-token.txt');
  if (fs.existsSync(tokenPath)) {
    const existing = fs.readFileSync(tokenPath, 'utf8').trim();
    if (existing.length >= 40) return existing;
  }
  const token = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(tokenPath, token, { encoding: 'utf8', mode: 0o600 });
  return token;
}

function notifyCaptureAdded(item) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('capture:added', item);
}

function notify(message) {
  if (mainWindow && !mainWindow.isDestroyed())
    mainWindow.webContents.send('capture:notice', message);
}

function saveRegionCapture(region) {
  if (!pendingScreenshot) throw new Error('Screenshot session expired. Try the shortcut again.');
  const { image, displayId } = pendingScreenshot;
  const size = image.getSize();
  if (
    !region ||
    !['x', 'y', 'width', 'height'].every((k) => Number.isFinite(region[k])) ||
    region.x < 0 ||
    region.y < 0 ||
    region.width <= 0 ||
    region.height <= 0 ||
    region.x + region.width > 1.00001 ||
    region.y + region.height > 1.00001
  )
    throw Error('Invalid selection');
  const x = Math.min(size.width - 1, Math.round(region.x * size.width));
  const y = Math.min(size.height - 1, Math.round(region.y * size.height));
  const width = Math.min(size.width - x, Math.round(region.width * size.width));
  const height = Math.min(size.height - y, Math.round(region.height * size.height));
  if (width < 8 || height < 8) throw Error('Select a larger screenshot area');

  const cropped = image.crop({ x, y, width, height });
  const item = storeScreenshot(cropped, 'Screen capture · display ' + displayId);
  pendingScreenshot = null;
  if (overlayWindow && !overlayWindow.isDestroyed()) overlayWindow.close();
  overlayWindow = null;
  return item;
}
function storeScreenshot(cropped, sourceTitle, metadata = {}) {
  if (cropped.isEmpty()) throw Error('No screenshot image available');
  const now = new Date();
  const folder = path.join(
    dataDirectory,
    'screenshots',
    String(now.getFullYear()),
    String(now.getMonth() + 1).padStart(2, '0'),
  );
  fs.mkdirSync(folder, { recursive: true });
  const fileName = `awe-${now.toISOString().replace(/[:.]/g, '-')}-${crypto.randomBytes(3).toString('hex')}.png`;
  const attachmentPath = path.join(folder, fileName);
  fs.writeFileSync(attachmentPath, cropped.toPNG());
  let item;
  try {
    item = createCapture({
      title:
        typeof metadata.title === 'string' && metadata.title.trim()
          ? metadata.title
          : `Screenshot · ${now.toLocaleString()}`,
      content: typeof metadata.content === 'string' ? metadata.content : '',
      kind: 'screenshot',
      sourceTitle,
      sourceUrl: metadata.sourceUrl,
      attachmentPath,
      tags: ['screenshot', ...(metadata.tags || [])],
      sourcePlatform: metadata.sourcePlatform || 'Desktop',
    });
  } catch (error) {
    fs.rmSync(attachmentPath, { force: true });
    throw error;
  }
  notifyCaptureAdded(item);
  notify('Screenshot saved.');
  return item;
}

function saveBrowserScreenshot(payload) {
  const data = payload.imageData;
  if (
    typeof data !== 'string' ||
    data.length > 7 * 1024 * 1024 ||
    !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(data)
  )
    throw Error('Invalid or oversized PNG. Select a smaller region.');
  const bytes = Buffer.from(data.slice(22), 'base64');
  if (
    bytes.length < 24 ||
    !bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
    bytes.toString('ascii', 12, 16) !== 'IHDR'
  )
    throw Error('Invalid PNG image.');
  const width = bytes.readUInt32BE(16),
    height = bytes.readUInt32BE(20);
  if (!width || !height || width > 8192 || height > 8192 || width * height > 24_000_000)
    throw Error('Image dimensions too large.');
  const image = nativeImage.createFromBuffer(bytes);
  if (image.isEmpty()) throw Error('Could not decode screenshot.');
  return storeScreenshot(
    image,
    typeof payload.sourceTitle === 'string' ? payload.sourceTitle : 'Browser capture',
    {
      title: payload.title,
      content: payload.content,
      sourceUrl: payload.sourceUrl,
      sourcePlatform: 'Browser',
      tags: ['browser region'],
    },
  );
}
let startingScreenshot = false;
async function startRegionScreenshot() {
  if (startingScreenshot || (overlayWindow && !overlayWindow.isDestroyed())) return;
  startingScreenshot = true;
  try {
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const scaleFactor = display.scaleFactor || 1;
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: {
        width: Math.round(display.bounds.width * scaleFactor),
        height: Math.round(display.bounds.height * scaleFactor),
      },
    });
    if (!sources.length) throw new Error('No screen source was available.');
    const source =
      sources.find((item) => item.display_id === String(display.id)) ||
      (sources.length === 1 ? sources[0] : null);
    if (!source || source.thumbnail.isEmpty())
      throw Error(
        'Screen image unavailable. Use Windows + Shift + S to snip, then Ctrl + Alt + S or Ctrl + Shift + F9 to save the clipboard image.',
      );
    const thumbnailSize = source.thumbnail.getSize();
    pendingScreenshot = {
      image: source.thumbnail,
      scaleX: thumbnailSize.width / display.bounds.width,
      scaleY: thumbnailSize.height / display.bounds.height,
      displayId: display.id,
    };

    overlayWindow = new BrowserWindow({
      x: display.bounds.x,
      y: display.bounds.y,
      width: display.bounds.width,
      height: display.bounds.height,
      frame: false,
      fullscreen: false,
      fullscreenable: false,
      show: false,
      enableLargerThanScreen: true,
      transparent: false,
      backgroundColor: '#080b10',
      alwaysOnTop: true,
      skipTaskbar: true,
      autoHideMenuBar: true,
      resizable: false,
      movable: false,
      webPreferences: {
        preload: path.join(__dirname, '../preload/overlay-preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    protectWindow(overlayWindow);
    overlayWindow.setAlwaysOnTop(true, 'screen-saver');

    overlayWindow.webContents.once('did-finish-load', () => {
      if (!overlayWindow || overlayWindow.isDestroyed() || !pendingScreenshot) return;
      overlayWindow.webContents.send('overlay:image', {
        dataUrl: source.thumbnail.toDataURL(),
        width: display.bounds.width,
        height: display.bounds.height,
        accent: appearance.accent || '#b6ff3b',
      });
      overlayWindow.setBounds(display.bounds);
      overlayWindow.show();
      overlayWindow.moveTop();
      overlayWindow.focus();
    });
    overlayWindow.on('closed', () => {
      overlayWindow = null;
      pendingScreenshot = null;
    });
    await overlayWindow.loadFile(path.join(__dirname, '../renderer/overlay.html'));
  } finally {
    startingScreenshot = false;
  }
}

async function readClipboardFormat(items, type) {
  const item = items.find((entry) => entry.types.includes(type));
  return item ? item.getType(type) : null;
}

async function saveClipboardText() {
  const items = await clipboard.read();
  const text = await readClipboardFormat(items, 'text/plain');
  const html = await readClipboardFormat(items, 'text/html');
  const content = (text ? await text.text() : await clipboard.readText()).trim();
  const contentHtml = html ? (await html.text()).slice(0, 2000000) : '';
  if (!content) {
    const png = await readClipboardFormat(items, 'image/png');
    if (png) {
      const img = nativeImage.createFromBuffer(Buffer.from(await png.arrayBuffer()));
      if (!img.isEmpty()) return storeScreenshot(img, 'Clipboard image');
    }
    notify('Clipboard is empty. Copy something first, then press Ctrl + Alt + S.');
    return null;
  }
  const firstLine = content.split('\n').find((line) => line.trim()) || 'Clipboard capture';
  const item = createCapture({
    title: firstLine.trim().slice(0, 90),
    content,
    contentHtml,
    kind: /^https?:\/\//i.test(content) ? 'link' : 'text',
    tags: ['clipboard'],
    sourcePlatform: 'Clipboard',
  });
  notifyCaptureAdded(item);
  notify('Clipboard saved.');
  return item;
}

// Keep privileged preload APIs on the app's own pages.
function protectWindow(window, allowExternal = false) {
  const contents = window.webContents;
  contents.on('will-navigate', (event) => event.preventDefault());
  contents.on('will-redirect', (event) => event.preventDefault());
  contents.on('will-attach-webview', (event) => event.preventDefault());
  contents.setWindowOpenHandler(({ url }) => {
    if (allowExternal && /^https?:\/\//i.test(url)) {
      shell.openExternal(url).catch((error) => console.warn('Could not open link:', error.message));
    }
    return { action: 'deny' };
  });
  contents.session.setPermissionRequestHandler((_contents, _permission, callback) =>
    callback(false),
  );
  contents.session.setPermissionCheckHandler(() => false);
}

function screenshotPath(file) {
  if (typeof file !== 'string' || !file || path.extname(file).toLowerCase() !== '.png') return null;
  try {
    const root = fs.realpathSync(path.join(dataDirectory, 'screenshots'));
    const resolved = fs.realpathSync(file);
    if (!resolved.startsWith(root + path.sep) || !fs.statSync(resolved).isFile()) return null;
    return resolved;
  } catch {
    return null;
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    icon: path.join(__dirname, '../../extension/128.png'),
    width: 1440,
    height: 840,
    minWidth: 420,
    minHeight: 360,
    backgroundColor: '#0b0d10',
    title: 'awe',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  protectWindow(mainWindow, true);
  mainWindow.setMenu(null);
  mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
}

let appearance = {};
ipcMain.handle('appearance', (_, { theme, accent }) => {
  if (['light', 'dark', 'system'].includes(theme) && /^#[a-f0-9]{6}$/i.test(accent))
    appearance = { theme, accent };
});
ipcMain.handle('appearance:icon', (_, data) => {
  if (
    typeof data !== 'string' ||
    data.length > 300000 ||
    !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(data)
  )
    return false;
  const img = nativeImage.createFromDataURL(data);
  const { width, height } = img.getSize();
  if (img.isEmpty() || width > 256 || height > 256 || !mainWindow || mainWindow.isDestroyed())
    return false;
  if (process.platform !== 'darwin') mainWindow.setIcon(img);
  return true;
});
ipcMain.handle('reader:full', (_, enabled) => mainWindow.setFullScreen(Boolean(enabled)));
ipcMain.handle('capture:create', (_event, payload) => {
  const item = createCapture({
    ...payload,
    attachmentPath: screenshotPath(payload?.attachmentPath) || '',
  });
  notifyCaptureAdded(item);
  return item;
});
ipcMain.handle('capture:list', (_event, filters) => listCaptures(filters || {}));
ipcMain.handle('capture:favorite', (_event, id, favorite) => {
  const item = setCaptureFavorite(Number(id), Boolean(favorite));
  if (item) notifyCaptureAdded(item);
  return item;
});
ipcMain.handle('capture:notes', (_event, id, notes) => {
  const item = updateCaptureNotes(Number(id), notes);
  if (item) notifyCaptureAdded(item);
  return item;
});
ipcMain.handle('capture:update', (_event, id, payload) => {
  const item = updateCapture(Number(id), payload || {});
  if (item) notifyCaptureAdded(item);
  return item;
});
ipcMain.handle('groups:list', () => listGroups());
ipcMain.handle('groups:create', (_, name, ids) => createGroup(name, ids));
ipcMain.handle('groups:rename', (_, id, name) => renameGroup(id, name));
ipcMain.handle('groups:remove', (_, id) => removeGroup(id));
ipcMain.handle('groups:move', (_, ids, destination) => moveCaptures(ids, destination));
ipcMain.handle('capture:pin', (_, id, value) => setPinned(Number(id), Boolean(value)));
ipcMain.handle('capture:get', (_, id) => getCaptureById(Number(id)));
ipcMain.handle('capture:batch', (_, ids, mode) => {
  const { changed, files } = changeTrash(ids, mode);
  let failures = 0;
  for (const file of files) {
    const ownedFile = screenshotPath(file);
    if (!ownedFile) continue;
    try {
      fs.rmSync(ownedFile, { force: true });
    } catch {
      failures++;
    }
  }
  return { changed, failures };
});
ipcMain.handle('capture:attachment', (_event, id) => {
  const item = getCaptureById(Number(id));
  const file = screenshotPath(item?.attachmentPath);
  if (!file) return null;
  const bytes = fs.readFileSync(file);
  return `data:image/png;base64,${bytes.toString('base64')}`;
});
ipcMain.handle('capture:screenshot', async () => {
  await startRegionScreenshot();
  return true;
});
ipcMain.handle('overlay:save-region', (_event, region) => saveRegionCapture(region));
ipcMain.handle('overlay:cancel', () => {
  pendingScreenshot = null;
  if (overlayWindow && !overlayWindow.isDestroyed()) overlayWindow.close();
  overlayWindow = null;
  return true;
});
ipcMain.handle('clipboard:image', async (_, id) => {
  const item = getCaptureById(Number(id));
  const file = screenshotPath(item?.attachmentPath);
  if (item?.kind !== 'screenshot' || !file) return false;
  const image = nativeImage.createFromPath(file);
  if (image.isEmpty()) return false;
  await clipboard.write([
    new ClipboardItem({ 'image/png': new Blob([image.toPNG()], { type: 'image/png' }) }),
  ]);
  return true;
});
ipcMain.handle('clipboard:copy', async (_event, value) => {
  await clipboard.writeText(String(value || ''));
  return true;
});
ipcMain.handle('clipboard:copy-rich', async (_event, payload = {}) => {
  const text = String(payload.text || '');
  const html = typeof payload.html === 'string' ? payload.html.slice(0, 2000000) : '';
  if (html) await clipboard.write([new ClipboardItem({ 'text/plain': text, 'text/html': html })]);
  else await clipboard.writeText(text);
  return true;
});
ipcMain.handle('clipboard:save', () => saveClipboardText());
// Background artwork is decoded locally and stored as a bounded static image.
const readerBackgroundPath = path.join(dataDirectory, 'reader-background.jpg');
function readReaderBackground() {
  if (!fs.existsSync(readerBackgroundPath)) return '';
  return 'data:image/jpeg;base64,' + fs.readFileSync(readerBackgroundPath).toString('base64');
}
ipcMain.handle('settings:background:get', () => readReaderBackground());
ipcMain.handle('settings:background:pick', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Choose a reading background',
    properties: ['openFile'],
    filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp'] }],
  });
  if (result.canceled || !result.filePaths[0]) return '';
  const file = result.filePaths[0];
  if (fs.statSync(file).size > 25 * 1024 * 1024) throw Error('Choose an image under 25 MB.');
  let img = nativeImage.createFromPath(file);
  if (img.isEmpty()) throw Error('Unsupported image. Try PNG or JPEG.');
  const { width, height } = img.getSize();
  const factor = Math.min(1, 1800 / Math.max(width, height));
  if (factor < 1)
    img = img.resize({
      width: Math.max(1, Math.round(width * factor)),
      height: Math.max(1, Math.round(height * factor)),
    });
  const bytes = img.toJPEG(88);
  if (!bytes.length) throw Error('Cannot decode image.');
  const temp = readerBackgroundPath + '.tmp';
  fs.writeFileSync(temp, bytes);
  fs.renameSync(temp, readerBackgroundPath);
  return readReaderBackground();
});
ipcMain.handle('settings:background:remove', () => {
  fs.rmSync(readerBackgroundPath, { force: true });
  return true;
});
ipcMain.handle('settings:get', () => ({
  bridgeToken,
  port: PORT,
  dataDirectory,
  extensionDirectory: app.isPackaged
    ? path.join(process.resourcesPath, 'browser-extension')
    : path.join(__dirname, '../../extension'),
  databasePath,
  databaseHealthy: checkDatabase(),
  appName: 'awe',
  shortcuts: { ...shortcuts },
}));
ipcMain.handle('settings:copy-token', async () => {
  await clipboard.writeText(bridgeToken);
  return true;
});
ipcMain.handle('settings:open-folder', () => shell.openPath(dataDirectory));
ipcMain.handle('settings:create-backup', async () => {
  const backupDirectory = path.join(dataDirectory, 'backups');
  fs.mkdirSync(backupDirectory, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(backupDirectory, `awe-backup-${stamp}.sqlite`);
  await createDatabaseBackup(backupPath);
  return backupPath;
});
ipcMain.handle('shell:open-external', (_event, url) => {
  if (!/^https?:\/\//i.test(String(url || ''))) return false;
  return shell.openExternal(url);
});

app.whenReady().then(() => {
  fs.mkdirSync(dataDirectory, { recursive: true });
  migrateLegacyData();
  databasePath = path.join(dataDirectory, 'awe.sqlite');
  // If an old install used the default RecallBox filename, preserve it in place
  // as a fallback when migration copied the folder but did not rename the DB.
  const legacyDatabase = path.join(dataDirectory, 'recallbox.sqlite');
  if (!fs.existsSync(databasePath) && fs.existsSync(legacyDatabase)) {
    fs.copyFileSync(legacyDatabase, databasePath);
    for (const suffix of ['-wal', '-shm']) {
      if (fs.existsSync(`${legacyDatabase}${suffix}`))
        fs.copyFileSync(`${legacyDatabase}${suffix}`, `${databasePath}${suffix}`);
    }
  }
  initializeDatabase(databasePath);
  migrateAttachmentPaths(legacyDataDirectory, dataDirectory);
  bridgeToken = getOrCreateBridgeToken();
  const backupDirectory = path.join(dataDirectory, 'backups');
  fs.mkdirSync(backupDirectory, { recursive: true });
  const dailyBackup = path.join(
    backupDirectory,
    `awe-auto-${new Date().toISOString().slice(0, 10)}.sqlite`,
  );
  if (!fs.existsSync(dailyBackup)) {
    createDatabaseBackup(dailyBackup).catch((error) =>
      console.error('Automatic backup failed:', error),
    );
  }
  try {
    const backups = fs
      .readdirSync(backupDirectory)
      .filter((name) => /^awe-auto-.*\.sqlite$/.test(name))
      .sort()
      .reverse();
    for (const oldBackup of backups.slice(14))
      fs.rmSync(path.join(backupDirectory, oldBackup), { force: true });
  } catch (error) {
    console.warn('Backup cleanup skipped:', error.message);
  }

  createCaptureServer({
    token: bridgeToken,
    appearance: () => appearance,
    onCapture: (payload) => {
      if (payload.imageData !== undefined) return saveBrowserScreenshot(payload);
      const item = saveBrowser(payload);
      if (!item.duplicate) notifyCaptureAdded(item);
      return item;
    },
  });

  createWindow();

  function register(name, accelerator, handler) {
    try {
      shortcuts[name] = globalShortcut.register(accelerator, handler);
    } catch (e) {
      shortcuts[name] = false;
      console.warn('Shortcut unavailable:', accelerator, e.message);
    }
    return shortcuts[name];
  }
  const clipboardHandler = async () => {
    try {
      await saveClipboardText();
    } catch (error) {
      console.error(error);
      notify('Clipboard capture failed: ' + error.message);
    }
  };
  const screenshotHandler = () => {
    startRegionScreenshot().catch((error) => {
      console.error('Screenshot capture failed:', error);
      notify('Screenshot failed: ' + error.message);
      // A toast inside a minimized window is invisible while reading a PDF.
      if (
        mainWindow &&
        !mainWindow.isDestroyed() &&
        (!mainWindow.isVisible() || !mainWindow.isFocused())
      ) {
        dialog
          .showMessageBox({
            type: 'warning',
            title: 'awe capture',
            message: 'Could not start area capture',
            detail:
              error.message +
              '\nUse Windows + Shift + S, then Ctrl + Alt + S (or Ctrl + Shift + F9) to save the copied image.',
          })
          .catch(() => {});
      }
    });
  };
  register('clipboard', 'CommandOrControl+Alt+S', clipboardHandler);
  register('screenshot', 'CommandOrControl+Alt+Shift+S', screenshotHandler);
  register('screenshotAlt', 'CommandOrControl+Shift+F8', screenshotHandler);
  register('clipboardAlt', 'CommandOrControl+Shift+F9', clipboardHandler);
  if (Object.values(shortcuts).includes(false))
    setTimeout(
      () =>
        notify(
          'Some global shortcuts are unavailable. See Settings → Shortcuts for active alternatives.',
        ),
      1800,
    );
});

app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
