const $ = (s) => document.querySelector(s);
const image = $('#screen-image'),
  box = $('#selection'),
  actions = $('#actions'),
  hint = $('#hint'),
  dims = $('#dimensions');
let first = null,
  rect = null,
  ready = false,
  pointer = null;
function position(e) {
  return {
    x: Math.max(0, Math.min(innerWidth, e.clientX)),
    y: Math.max(0, Math.min(innerHeight, e.clientY)),
  };
}
function update(end) {
  rect = {
    x: Math.min(first.x, end.x),
    y: Math.min(first.y, end.y),
    width: Math.abs(first.x - end.x),
    height: Math.abs(first.y - end.y),
  };
  for (const k of ['width', 'height']) box.style[k] = rect[k] + 'px';
  box.style.left = rect.x + 'px';
  box.style.top = rect.y + 'px';
  box.style.display = 'block';
  dims.textContent = Math.round(rect.width) + ' × ' + Math.round(rect.height);
}
window.aweOverlay.onImage((p) => {
  document.documentElement.style.setProperty('--accent', p.accent);
  image.onload = () => {
    ready = true;
    hint.querySelector('strong').textContent = 'Drag to select an area';
  };
  image.onerror = () => {
    hint.querySelector('strong').textContent = 'Screen image unavailable · Esc to close';
  };
  image.src = p.dataUrl;
});
document.addEventListener('dragstart', (e) => e.preventDefault());
document.body.addEventListener('pointerdown', (e) => {
  if (!ready || e.button !== 0 || e.target.closest('.actions')) return;
  e.preventDefault();
  pointer = e.pointerId;
  document.body.setPointerCapture(pointer);
  first = position(e);
  update(first);
  actions.classList.add('hidden');
  hint.classList.add('hidden');
});
document.body.addEventListener('pointermove', (e) => {
  if (first && e.pointerId === pointer) update(position(e));
});
document.body.addEventListener('pointerup', (e) => {
  if (!first || e.pointerId !== pointer) return;
  update(position(e));
  first = null;
  pointer = null;
  actions.classList.toggle('hidden', rect.width < 8 || rect.height < 8);
});
document.body.addEventListener('pointercancel', () => {
  first = null;
  pointer = null;
});
$('#cancel').onclick = () => window.aweOverlay.cancel();
$('#save').onclick = async () => {
  if (!rect || rect.width < 8 || rect.height < 8) return;
  $('#save').disabled = true;
  try {
    await window.aweOverlay.saveRegion({
      x: rect.x / innerWidth,
      y: rect.y / innerHeight,
      width: rect.width / innerWidth,
      height: rect.height / innerHeight,
    });
  } catch (e) {
    dims.textContent = e.message;
    $('#save').disabled = false;
  }
};
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') window.aweOverlay.cancel();
  if (e.key === 'Enter' && !actions.classList.contains('hidden')) $('#save').click();
});
