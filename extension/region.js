const $ = (s) => document.querySelector(s);
const id = location.hash.slice(1),
  key = 'awe-visual-region',
  stage = $('#stage'),
  img = $('#preview'),
  rectEl = $('#rect'),
  save = $('#save'),
  whole = $('#whole'),
  status = $('#status'),
  dims = $('#dims');
let record,
  rect,
  anchor,
  pointer,
  busy = false;
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const point = (e) => {
  const b = img.getBoundingClientRect();
  return {
    x: clamp((e.clientX - b.left) / b.width, 0, 1),
    y: clamp((e.clientY - b.top) / b.height, 0, 1),
  };
};
function update(a, b) {
  rect = {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(a.x - b.x),
    h: Math.abs(a.y - b.y),
  };
  render();
}
function render() {
  if (!rect) return;
  rectEl.hidden = false;
  Object.assign(rectEl.style, {
    left: rect.x * 100 + '%',
    top: rect.y * 100 + '%',
    width: rect.w * 100 + '%',
    height: rect.h * 100 + '%',
  });
  const w = Math.round(rect.w * img.naturalWidth),
    h = Math.round(rect.h * img.naturalHeight);
  dims.textContent = w + ' × ' + h + ' px';
  save.disabled = busy || w < 8 || h < 8;
}
async function closePicker() {
  if (busy) return;
  try {
    const r = (await chrome.storage.session.get(key))[key];
    if (r?.id === id) await chrome.storage.session.remove(key);
    if (record?.sourceTab)
      await chrome.tabs.update(record.sourceTab, { active: true }).catch(() => {});
    const current = await chrome.tabs.getCurrent();
    if (current?.id) await chrome.tabs.remove(current.id);
  } catch {
    window.close();
  }
}
$('#cancel').onclick = closePicker;
whole.onclick = () => {
  update({ x: 0, y: 0 }, { x: 1, y: 1 });
  stage.focus();
};
stage.onpointerdown = (e) => {
  if (!img.naturalWidth || busy || e.button !== 0) return;
  e.preventDefault();
  stage.focus();
  pointer = e.pointerId;
  stage.setPointerCapture(pointer);
  anchor = point(e);
  update(anchor, anchor);
};
stage.onpointermove = (e) => {
  if (anchor && e.pointerId === pointer) update(anchor, point(e));
};
stage.onpointerup = (e) => {
  if (anchor && e.pointerId === pointer) {
    update(anchor, point(e));
    anchor = null;
    pointer = null;
  }
};
stage.onpointercancel = () => {
  anchor = null;
  pointer = null;
};
save.onclick = async () => {
  if (!rect || busy || save.disabled) return;
  busy = true;
  save.disabled = whole.disabled = $('#cancel').disabled = true;
  status.textContent = 'Saving selected pixels…';
  try {
    const W = img.naturalWidth,
      H = img.naturalHeight;
    const x = Math.floor(rect.x * W),
      y = Math.floor(rect.y * H),
      w = Math.min(W - x, Math.ceil((rect.x + rect.w) * W) - x),
      h = Math.min(H - y, Math.ceil((rect.y + rect.h) * H) - y);
    if (w < 8 || h < 8) throw Error('Select a larger area.');
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d').drawImage(img, x, y, w, h, 0, 0, w, h);
    const imageData = c.toDataURL('image/png');
    if (imageData.length > 7 * 1024 * 1024) throw Error('Choose a smaller area to save.');
    const result = await chrome.runtime.sendMessage({
      type: 'region-save',
      id,
      title: $('#title').value.trim(),
      imageData,
    });
    if (!result?.ok)
      throw Error(result?.error || 'Open awe on your computer and connect the extension.');
    status.textContent = 'Saved to awe. Returning to your document…';
    busy = false;
    setTimeout(closePicker, 650);
  } catch (e) {
    status.textContent = e.message;
    busy = false;
    whole.disabled = $('#cancel').disabled = false;
    render();
  }
};
document.addEventListener('keydown', (e) => {
  if (e.target.closest('input,textarea') || busy) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    closePicker();
    return;
  }
  if (e.key === 'Enter' && !save.disabled && e.target.tagName !== 'BUTTON') {
    e.preventDefault();
    save.click();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && !whole.disabled) {
    e.preventDefault();
    whole.click();
    return;
  }
  if (!rect || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
  e.preventDefault();
  const dx =
      ((e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0) * (e.ctrlKey ? 20 : 4)) /
      img.naturalWidth,
    dy =
      ((e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0) * (e.ctrlKey ? 20 : 4)) /
      img.naturalHeight;
  if (e.shiftKey) {
    rect.w = clamp(rect.w + dx, 8 / img.naturalWidth, 1 - rect.x);
    rect.h = clamp(rect.h + dy, 8 / img.naturalHeight, 1 - rect.y);
  } else {
    rect.x = clamp(rect.x + dx, 0, 1 - rect.w);
    rect.y = clamp(rect.y + dy, 0, 1 - rect.h);
  }
  render();
});
(async () => {
  try {
    record = (await chrome.storage.session.get(key))[key];
    if (!record || record.id !== id || record.expires < Date.now())
      throw Error('Capture expired. Open the PDF and start again.');
    $('#title').value = String(record.sourceTitle || 'PDF or browser region').slice(0, 180);
    img.onload = () => {
      whole.disabled = false;
      status.textContent =
        'Drag over the area you want to save. Nothing is saved until you confirm.';
      stage.focus();
    };
    img.onerror = () => {
      status.textContent = 'Could not load the captured image. Open your document and try again.';
    };
    img.src = record.dataUrl;
  } catch (e) {
    status.textContent = e.message;
  }
})();
