# awe

awe is a local desktop library for saving useful things you find while studying or working. Capture a selected passage, an explanation, code, a reference link or a screenshot, then return to it without searching through browser history.

**[Download for Windows](https://github.com/prayagsoni-08/awe/releases/latest)** · **[Install the Microsoft Edge extension](https://microsoftedge.microsoft.com/addons/detail/ifahpkibbegfaffpjpdnnlffjlkmkdma)**

The browser extension requires the awe desktop app running on the same computer.

![awe library](docs/images/groups-expanded.png)

## Features

- Save selected text, readable pages and supported AI responses from Chrome and Microsoft Edge.
- Read formatted notes with tables, code, MathML, equations and supported diagrams.
- Capture a region of the desktop or a visible PDF page.
- Organize saves into named groups, drag items between groups, pin, favorite and search.
- Restore deleted items from Trash or permanently delete selected items.
- Customize the reader, accent color, theme and background.

The library is stored on your device using SQLite. There is no account or cloud service.

## Install on Windows

Download the **Windows x64 setup executable** from the [Releases page](https://github.com/prayagsoni-08/awe/releases). Close older running copies of awe, then open the installer and follow the prompts.

The installer includes Electron and SQLite, so there is no need to install Node.js or development tools. It creates Start Menu and desktop shortcuts and does not remove your local library. On Windows, the library remains in `%APPDATA%\awe` when upgrading or uninstalling. Back up that folder before upgrading.

The first release is not digitally signed. Windows may display a publisher warning; compare the downloaded file's SHA-256 with the release checksum before deciding whether to run it.

## Run from source

Requirements: Node.js 24.15 or newer in the 24.x line, npm, and a C++ build toolchain with Python 3 (needed by the native SQLite module). On Windows, install Visual Studio Build Tools with the **Desktop development with C++** workload.

From the repository root:

```sh
npm ci
npm start
```

On Windows you can also double-click `Install and Start awe.bat` for setup, then `Start awe.bat` for subsequent launches. If PowerShell blocks npm scripts, use `npm.cmd` instead.

## Install the browser extension

### Microsoft Edge (recommended for Edge users)

1. Install and launch the awe desktop app for Windows.
2. Open the [official Microsoft Edge Add-ons listing](https://microsoftedge.microsoft.com/addons/detail/ifahpkibbegfaffpjpdnnlffjlkmkdma) and select **Get**. Developer mode is not required.
3. In awe, open Settings → Extension and copy the connection token.
4. Open the extension popup, paste the token and click **Connect**.

The source of the published Edge extension is available on the [`edge-v1.0.0` branch](https://github.com/prayagsoni-08/awe/tree/edge-v1.0.0).

### Google Chrome (manual installation)

1. Keep the desktop app running.
2. Open `chrome://extensions`, enable Developer mode and choose **Load unpacked**.
3. In awe, open Settings → Extension and copy the extension folder path. Select that folder using **Load unpacked** (the source version uses the repository’s `extension` folder).
4. In awe, open Settings → Extension and copy the connection token.
5. Open the extension popup, paste the token and connect.

Select text on a page and click **Save to awe**, use the right-click menu, or use the browser shortcut. Pin the extension for quick access.

### Shortcuts

| Action                       | Shortcut                                   |
| ---------------------------- | ------------------------------------------ |
| Save browser selection       | Alt+Shift+S                                |
| Capture visible PDF/tab area | Alt+Shift+R                                |
| Save desktop clipboard       | Ctrl+Alt+S / Ctrl+Shift+F9                 |
| Capture desktop region       | Ctrl+Alt+Shift+S / Ctrl+Shift+F8           |
| Search library               | Ctrl+K                                     |
| Toggle sidebar               | Ctrl+B                                     |
| Full-screen reader           | F11                                        |
| Navigate reader              | Up / Down, Page Up / Page Down, Home / End |
| Previous / next save         | Left / Right                               |

Browser bindings can be changed at `chrome://extensions/shortcuts` (Chrome) or `edge://extensions/shortcuts` (Edge). Desktop shortcut registration is shown under Settings → Shortcuts. If a screen capture fails on Windows, use Win+Shift+S and then save the clipboard with awe.

### PDFs and technical content

Chromium-based browsers such as Chrome and Edge do not allow ordinary extensions to inject the floating selection button into its built-in PDF viewer. Use **Capture PDF / tab area** in the popup or Alt+Shift+R to save a cropped PNG. For selectable PDF text, copy it and save the clipboard. Enable **Allow access to file URLs** in the extension details if using local PDFs.

awe preserves supported document structure and embedded images rather than executing original page scripts or copying arbitrary website CSS. Some pages use restricted content, custom-rendered equations, low-resolution images, or inaccessible resources; exact reproduction is not guaranteed. PDF capture is limited to the visible area, not a whole-document importer or OCR tool.

![Technical reader](docs/images/technical-reader.png)

## Local data and privacy

Read the [privacy policy](PRIVACY.md) for information about captures, local storage, permissions and retention.

- The browser extension can access permitted HTTP(S) pages and optionally local files to capture requested content. It sends captures to the desktop app over the loopback interface (`127.0.0.1:47831`) using a locally generated connection token. Do not commit or share this token.
- Notes and settings are local, not encrypted by awe. The database may contain original URLs, page titles and private content. Do not share the data directory or database backups.
- On Windows, the library lives in `%APPDATA%\awe`. Settings → Storage & Backup can open the data folder. If upgrading from an earlier build, close awe and copy the **entire** data folder somewhere private before replacing the source.
- Built-in backups contain SQLite records, not separate screenshot files or all settings. For a complete backup, close awe and copy the data directory. Automatic database backups retain the latest 14; manually created backups are retained separately.
- Trash has no automatic expiry. Permanent deletion removes the record and its associated managed screenshot; older backups may still contain the record.

## Project layout

```text
src/main/       Electron process, capture bridge and database
src/preload/    Restricted APIs for the desktop renderer
src/renderer/   Desktop UI, reader and screenshot overlay
extension/      Chrome Manifest V3 extension
tests/          Regression tests with synthetic notes
scripts/        Test, syntax-check, and Windows packaging commands
build/          Windows icon and installer resources
docs/images/    Screenshots of the app with sample content
```

## Development

Close the app before running tests so its local port is available. The lockfile pins patched native build tools; keep the `node-gyp` and `tar` overrides together until the Electron rebuild dependency uses compatible patched versions.

```sh
npm run check
npm test
```

Tests exercise SQLite migrations, grouping, search, capture extraction, sanitized rich content, and the PDF-region workflow. They run with isolated data profiles; browser APIs are simulated where necessary. The headless suite was developed on Linux. Real Chrome integration, global shortcuts, display scaling and the installer need desktop verification.

To build the unsigned Windows x64 installer, run `npm run dist:win`. The executable and SHA-256 checksum are written to `dist/`. GitHub Actions also provides a manual Windows build workflow; it verifies the packaged SQLite module on a Windows runner and uploads the installer as an artifact, without publishing a release.

## Third-party components

Built with Electron, better-sqlite3, KaTeX, Lucide icons, DM Sans and Baloo 2. The bundled assets retain their respective license notices in `extension/` and `src/renderer/`. awe’s own source code is licensed under the [MIT License](LICENSE).
