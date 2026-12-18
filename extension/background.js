async function sendCapture(payload) {
  const { bridgeToken } = await chrome.storage.local.get(['bridgeToken']);
  if (!bridgeToken) return { ok: false, error: 'Connect awe from the extension popup first.' };
  try {
    const response = await fetch('http://127.0.0.1:47831/capture', {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bridgeToken}`,
      },
      body: JSON.stringify(payload || {}),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok)
      return { ok: false, error: result.error || `awe returned ${response.status}.` };
    return result;
  } catch (error) {
    return { ok: false, error: `${error.message}. Make sure awe is open on this PC.` };
  }
}

chrome.runtime.onInstalled.addListener(() =>
  chrome.contextMenus.removeAll(() => {
    for (const [id, title] of Object.entries({
      selection: 'Save selection',
      visual: 'Save visible selection visually',
      region: 'Capture PDF / tab area',
      section: 'Save this section',
      page: 'Save readable page',
      answer: 'Save this answer',
    })) {
      chrome.contextMenus.create({
        id,
        title: title + ' to awe',
        contexts: ['selection', 'visual'].includes(id)
          ? ['selection']
          : ['page', 'selection', 'link', 'image'],
        ...(id === 'answer'
          ? {
              documentUrlPatterns: [
                'https://chatgpt.com/*',
                'https://chat.openai.com/*',
                'https://gemini.google.com/*',
                'https://claude.ai/*',
              ],
            }
          : {}),
      });
    }
  }),
);
async function visualCapture(tab, frameId) {
  if (frameId !== 0) throw Error('Use desktop region capture for embedded frames.');
  const prepared = await chrome.tabs.sendMessage(
    tab.id,
    { type: 'visual-prepare' },
    { frameId: 0 },
  );
  if (prepared.error) throw Error(prepared.error);
  try {
    const [active] = await chrome.tabs.query({ active: true, windowId: tab.windowId });
    if (active?.id !== tab.id) throw Error('Keep the selected tab active.');
    const raw = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
    const [now] = await chrome.tabs.query({ active: true, windowId: tab.windowId });
    if (now?.id !== tab.id) throw Error('Tab changed during capture.');
    const bitmap = await createImageBitmap(await (await fetch(raw)).blob());
    const { x, y, right, bottom, vw, vh } = prepared.bounds;
    const sx = bitmap.width / vw,
      sy = bitmap.height / vh;
    const left = Math.floor(x * sx),
      top = Math.floor(y * sy),
      w = Math.min(bitmap.width - left, Math.ceil(right * sx) - left),
      h = Math.min(bitmap.height - top, Math.ceil(bottom * sy) - top);
    if (w < 1 || h < 1) throw Error('Selection is empty.');
    const canvas = new OffscreenCanvas(w, h);
    canvas.getContext('2d').drawImage(bitmap, left, top, w, h, 0, 0, w, h);
    bitmap.close();
    const bytes = new Uint8Array(
      await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer(),
    );
    if (bytes.length > 1350000)
      throw Error('Visual selection is too large. Select a smaller area.');
    let binary = '';
    for (let i = 0; i < bytes.length; i += 8192)
      binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    const p = prepared.payload;
    p.contentHtml =
      '<img class="visual-capture" alt="Visible selection" width="' +
      Math.min(2400, Math.round(right - x)) +
      '" src="data:image/png;base64,' +
      btoa(binary) +
      '">';
    p.tags = ['visual selection'];
    return p;
  } finally {
    await chrome.tabs
      .sendMessage(tab.id, { type: 'visual-restore' }, { frameId: 0 })
      .catch(() => {});
  }
}
const REGION_KEY = 'awe-visual-region';
const isPdfTab = (tab) =>
  /\.pdf(?:[?#]|$)/i.test(tab?.url || '') ||
  /chrome-extension:\/\/mhjfbmdgcfjbbpaeojofohoefgiehjai/i.test(tab?.url || '');
function documentSource(tab) {
  return /^(https?|file):\/\//i.test(tab?.url || '') ? tab.url : '';
}
function selectionFallback(tab, selectionText) {
  const content = String(selectionText || '')
    .trim()
    .slice(0, 1500000);
  if (!content || !documentSource(tab)) return null;
  return {
    title:
      content
        .split('\n')
        .find((s) => s.trim())
        ?.slice(0, 100) || 'PDF selection',
    content,
    contentHtml: '',
    kind: 'text',
    sourceUrl: documentSource(tab),
    sourceTitle: tab.title || '',
    sourcePlatform: 'Browser',
    tags: ['selection', 'plain text'],
  };
}
// Explicit browser action: capture first, then open the extension's own crop
// page. It works without an injected script, including native PDF viewers.
async function startTabRegion(tab) {
  if (!tab?.id) throw Error('No active tab');
  const credentials = await chrome.storage.local.get(['bridgeToken']);
  if (!credentials.bridgeToken) throw Error('Connect awe from the extension popup first.');
  const [active] = await chrome.tabs.query({ active: true, windowId: tab.windowId });
  if (active?.id !== tab.id) throw Error('Keep the document tab active.');
  let raw;
  try {
    raw = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
  } catch (error) {
    if (tab.url?.startsWith('file:'))
      throw Error(
        'Enable Allow access to file URLs in edge://extensions → awe → Details, then try again. Or use the desktop screenshot shortcut.',
      );
    throw Error(
      'Microsoft Edge could not capture this tab. Use Ctrl + Shift + F8 in the running awe desktop app.',
    );
  }
  const [after] = await chrome.tabs.query({ active: true, windowId: tab.windowId });
  if (after?.id !== tab.id || (after.url && tab.url && after.url !== tab.url))
    throw Error('The document changed during capture.');
  if (!/^data:image\/png;base64,[a-z0-9+/=]+$/i.test(raw) || raw.length > 8 * 1024 * 1024)
    throw Error('The tab image is too large. Try a smaller window or desktop region capture.');
  const record = {
    id: crypto.randomUUID(),
    dataUrl: raw,
    sourceUrl: documentSource(tab),
    sourceTitle: tab.title || 'Browser document',
    sourceTab: tab.id,
    expires: Date.now() + 10 * 60 * 1000,
  };
  await chrome.storage.session.set({ [REGION_KEY]: record });
  try {
    const picker = await chrome.tabs.create({
      url: chrome.runtime.getURL('region.html') + '#' + record.id,
      active: true,
      windowId: tab.windowId,
    });
    const latest = (await chrome.storage.session.get(REGION_KEY))[REGION_KEY];
    if (latest?.id === record.id)
      await chrome.storage.session.set({ [REGION_KEY]: { ...latest, pickerTab: picker.id } });
  } catch (e) {
    await chrome.storage.session.remove(REGION_KEY);
    throw e;
  }
  return 'Choose the area in the new awe capture tab.';
}
async function saveTabRegion(msg, sender) {
  if (sender.url?.split('#')[0] !== chrome.runtime.getURL('region.html'))
    throw Error('Unknown capture page.');
  const record = (await chrome.storage.session.get(REGION_KEY))[REGION_KEY];
  if (
    !record ||
    record.id !== msg.id ||
    record.expires < Date.now() ||
    (record.pickerTab && sender.tab?.id !== record.pickerTab)
  )
    throw Error('Capture expired. Open the document and start again.');
  if (
    typeof msg.imageData !== 'string' ||
    msg.imageData.length > 7 * 1024 * 1024 ||
    !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(msg.imageData)
  )
    throw Error('Image too large or invalid. Select a smaller area.');
  const title =
    String(msg.title || record.sourceTitle)
      .trim()
      .slice(0, 180) || 'PDF or browser region';
  const result = await sendCapture({
    title,
    content: title,
    sourceUrl: record.sourceUrl,
    sourceTitle: record.sourceTitle,
    imageData: msg.imageData,
    kind: 'screenshot',
  });
  if (result.ok) await chrome.storage.session.remove(REGION_KEY);
  return result;
}
if (chrome.tabs.onRemoved)
  chrome.tabs.onRemoved.addListener(async (id) => {
    const r = (await chrome.storage.session.get(REGION_KEY))[REGION_KEY];
    if (r?.pickerTab === id) await chrome.storage.session.remove(REGION_KEY);
  });
async function run(mode, tab, context = false, frameId = 0, selectionText = '') {
  if (!tab?.id) return 'No active tab';
  let text, accent;
  try {
    if (mode === 'region') return await startTabRegion(tab);
    let response;
    try {
      response =
        mode === 'visual'
          ? await visualCapture(tab, frameId).then((payload) => ({ payload }))
          : await chrome.tabs.sendMessage(tab.id, { type: 'extract', mode, context }, { frameId });
    } catch (error) {
      // Chrome native PDF doesn't provide a DOM. Take selected plain text if
      // Chrome supplied it, otherwise offer an explicit visual cropping page.
      const fallback = mode === 'selection' && selectionFallback(tab, selectionText);
      if (fallback) response = { payload: fallback };
      else if (
        (mode === 'selection' || mode === 'visual') &&
        (isPdfTab(tab) || !!documentSource(tab))
      )
        return await startTabRegion(tab);
      else if (mode === 'visual')
        return error.message + ' Use Capture PDF / tab area for a manual crop.';
      else throw error;
    }
    if (
      response.error &&
      (mode === 'selection' || mode === 'visual') &&
      isPdfTab(tab) &&
      !/private|editable/i.test(response.error)
    )
      return await startTabRegion(tab);
    if (response.error) text = response.error;
    else {
      const result = await sendCapture(response.payload);
      text = result.error || (result.duplicate ? 'Already saved' : 'Saved to awe');
      accent = result.appearance?.accent;
    }
    await chrome.tabs
      .sendMessage(tab.id, { type: 'notice', text, accent }, { frameId })
      .catch(() => {});
  } catch (error) {
    text =
      mode === 'region' || isPdfTab(tab) || tab.url?.startsWith('file:')
        ? (error.message || 'Capture unavailable') +
          ' Use Capture PDF / tab area or the desktop shortcut.'
        : 'Cannot access this page. Check site access or reload. Use Capture PDF / tab area for visible content.';
    await chrome.action.setTitle({ tabId: tab.id, title: text });
    await chrome.action.setBadgeText({ tabId: tab.id, text: '!' });
    setTimeout(() => chrome.action.setBadgeText({ tabId: tab.id, text: '' }).catch(() => {}), 3000);
  }
  return text;
}
chrome.contextMenus.onClicked.addListener((info, tab) =>
  run(
    info.menuItemId,
    tab,
    true,
    info.menuItemId === 'page' ? 0 : (info.frameId ?? 0),
    info.selectionText,
  ),
);
chrome.commands.onCommand.addListener(async (cmd, tab) => {
  if (!tab?.id) [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (cmd === 'save-selection') run('selection', tab);
  if (cmd === 'capture-region') run('region', tab);
});
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.type === 'region-save') {
    saveTabRegion(msg, sender).then(reply, (e) => reply({ ok: false, error: e.message }));
    return true;
  }
  if (sender.tab && msg.type === 'selected') {
    run('selection', sender.tab, false, sender.frameId).then(reply);
    return true;
  }
  if (sender.tab || msg.type !== 'capture') return;
  chrome.tabs
    .query({ active: true, currentWindow: true })
    .then(([tab]) => run(msg.mode, tab))
    .then(reply)
    .catch((e) => reply(e.message));
  return true;
});
