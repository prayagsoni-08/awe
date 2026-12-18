const $ = (s) => document.querySelector(s);
const report = (text) => ($('#status').textContent = text);
async function connect(save = false) {
  const token = $('#token').value.trim();
  try {
    if (!token) throw Error('Copy the token from Settings in awe.');
    const res = await fetch('http://127.0.0.1:47831/appearance', {
      headers: { Authorization: 'Bearer ' + token },
      redirect: 'error',
    });
    if (!res.ok) throw Error('Check the token and desktop installation.');
    const { accent, theme } = await res.json();
    if (save) await chrome.storage.local.set({ bridgeToken: token });
    document.body.style.colorScheme = theme === 'system' ? 'light dark' : theme;
    if (accent) {
      document.body.style.setProperty('--accent', accent);
      const lum = accent
        .slice(1)
        .match(/../g)
        .reduce((s, x, i) => {
          const v = parseInt(x, 16) / 255;
          return (
            s +
            [0.2126, 0.7152, 0.0722][i] * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
          );
        }, 0);
      document.body.style.setProperty('--ink', lum > 0.179 ? 'black' : 'white');
      const [r, g, b] = accent
          .slice(1)
          .match(/../g)
          .map((x) => parseInt(x, 16) / 255),
        hi = Math.max(r, g, b),
        lo = Math.min(r, g, b),
        d = hi - lo;
      const h =
        d === 0
          ? 80
          : hi === r
            ? (((g - b) / d + 6) % 6) * 60
            : hi === g
              ? ((b - r) / d + 2) * 60
              : ((r - g) / d + 4) * 60;
      const effect =
        'hue-rotate(' + (h - 78) + 'deg) saturate(' + (d < 0.08 ? 0 : Math.min(1.5, 0.5 + d)) + ')';
      document.querySelector('header img').style.filter = effect;
      if (chrome.action?.setIcon) {
        const image = new Image();
        image.onload = () => {
          try {
            const data = {};
            for (const size of [16, 32, 48, 128]) {
              const c = document.createElement('canvas');
              c.width = c.height = size;
              const ctx = c.getContext('2d');
              ctx.filter = effect;
              ctx.drawImage(image, 0, 0, size, size);
              data[size] = ctx.getImageData(0, 0, size, size);
            }
            chrome.action.setIcon({ imageData: data }).catch(() => {});
          } catch {}
        };
        image.src = '128.png';
      }
    }
    $('#state').textContent = 'Connected';
    $('details').open = false;
    report('');
  } catch (e) {
    $('details').open = true;
    $('#state').textContent = 'Disconnected';
    report(e instanceof TypeError ? 'Open awe on this PC.' : e.message);
  }
}
chrome.storage.local.get('bridgeToken').then(({ bridgeToken }) => {
  $('#token').value = bridgeToken || '';
  connect();
});
$('#save').onclick = () => connect(true);
$('#check').onclick = () =>
  chrome.storage.local.get('bridgeToken').then(({ bridgeToken }) => {
    $('#token').value = bridgeToken || '';
    connect();
  });
chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
  if (/\.pdf(?:[?#]|$)/i.test(tab?.url || '') || tab?.url?.startsWith('file:'))
    $('#pdf-hint').hidden = false;
  $('[data-mode=answer]').hidden =
    !/^https:\/\/(chatgpt\.com|chat\.openai\.com|gemini\.google\.com|claude\.ai)\//.test(tab?.url);
});
document.querySelectorAll('[data-mode]').forEach(
  (b) =>
    (b.onclick = async () => {
      report(await chrome.runtime.sendMessage({ type: 'capture', mode: b.dataset.mode }));
    }),
);
function applyButton(p = {}) {
  $('#enabled').checked = p.enabled !== false;
  $('#label').value = p.label || 'Save to awe';
  $('#color').value = p.color || '#79dfc6';
}
chrome.storage.local.get('selectionButton').then((p) => applyButton(p.selectionButton));
function saveButton() {
  chrome.storage.local.set({
    selectionButton: {
      enabled: $('#enabled').checked,
      label: $('#label').value.trim() || 'Save to awe',
      color: $('#color').value,
    },
  });
}
for (const id of ['#enabled', '#label', '#color']) $(id).oninput = saveButton;
$('#reset').onclick = () => {
  applyButton();
  saveButton();
};

if (chrome.commands?.getAll)
  chrome.commands
    .getAll()
    .then((commands) => {
      for (const [name, id] of [
        ['save-selection', '#selection-key'],
        ['capture-region', '#region-key'],
      ]) {
        const c = commands.find((x) => x.name === name);
        $(id).textContent = c?.shortcut || 'Set shortcut';
        if (!c?.shortcut) $(id).title = 'Configure in chrome://extensions/shortcuts';
      }
    })
    .catch(() => {});
