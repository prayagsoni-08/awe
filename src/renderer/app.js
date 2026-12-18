const $ = (selector) => document.querySelector(selector);

let currentView = 'all';
let currentCapture = null;
let toastTimer = null;
let loadSequence = 0;
let readerZoom = Number(localStorage.getItem('awe-reader-zoom') || 1);
if (!Number.isFinite(readerZoom)) readerZoom = 1;
readerZoom = Math.min(2, Math.max(0.8, readerZoom));

const viewNames = {
  trash: ['Trash'],
  search: ['Search'],
  all: ['All saved', 'Recently saved'],
  recent: ['Recent', 'Recently saved'],
  screenshot: ['Screenshots', 'Screenshots'],
  favorite: ['Favorites', 'Favorites'],
};

const SAFE_TAGS = new Set([
  'a',
  'p',
  'br',
  'hr',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'del',
  'mark',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'blockquote',
  'pre',
  'code',
  'div',
  'span',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'sup',
  'sub',
  'details',
  'summary',
  'figure',
  'figcaption',
  'caption',
  'dl',
  'dt',
  'dd',
  'math',
  'mrow',
  'mi',
  'mn',
  'mo',
  'msup',
  'msub',
  'msubsup',
  'mfrac',
  'msqrt',
  'mroot',
  'mtext',
  'mstyle',
  'mspace',
  'munderover',
  'munder',
  'mover',
  'semantics',
  'annotation',
  'menclose',
  'mtable',
  'mtr',
  'mtd',
  'mfenced',
  'msgroup',
  'mlongdiv',
  'mscarry',
  'mscarries',
  'msline',
  'msrow',
  'mstack',
  'malignmark',
  'maligngroup',
  'none',
  'mprescripts',
  'mmultiscripts',
  'merror',
  'mpadded',
  'mphantom',
]);
const BLOCKED_TAGS = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'form',
  'button',
  'input',
  'textarea',
  'select',
  'option',
  'svg',
  'canvas',
  'video',
  'audio',
  'template',
  'noscript',
]);
const MATH_TAGS = new Set([
  'math',
  'mrow',
  'mi',
  'mn',
  'mo',
  'msup',
  'msub',
  'msubsup',
  'mfrac',
  'msqrt',
  'mroot',
  'mtext',
  'mstyle',
  'mspace',
  'munderover',
  'munder',
  'mover',
  'semantics',
  'annotation',
  'menclose',
  'mtable',
  'mtr',
  'mtd',
  'mfenced',
  'msgroup',
  'mlongdiv',
  'mscarry',
  'mscarries',
  'msline',
  'msrow',
  'mstack',
  'malignmark',
  'maligngroup',
  'none',
  'mprescripts',
  'mmultiscripts',
  'merror',
  'mpadded',
  'mphantom',
]);

function showToast(message) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2300);
}

function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
}

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function kindLabel(kind) {
  return kind === 'screenshot' ? 'Screenshot' : kind === 'link' ? 'Link' : 'Saved';
}

function safeHref(value) {
  try {
    const url = new URL(value, window.location.href);
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}

function safeClassNames(value) {
  return String(value || '')
    .split(/\s+/)
    .filter((token) =>
      /^(language-[\w+-]+|lang-[\w+-]+|katex|katex-display|math-inline|math-display|awe-monospace|hljs|hljs-[\w-]+)$/.test(
        token,
      ),
    )
    .join(' ');
}

// Sanitize again before rendering or copying. Captured HTML is treated as data,
// never trusted as executable page content.
function sanitizeSavedHTML(html) {
  // Earlier captures may contain HTML table tags inside MathML. Restore
  // their names inside the original math segment before the HTML parser reparents them.
  const repaired = String(html || '').replace(/<math\b[\s\S]*?<\/math\s*>/gi, (segment) =>
    segment
      .replace(
        /<(\/?)(table|tr|td|th)(?=[\s/>])/gi,
        (_, slash, tag) =>
          '<' + slash + { table: 'mtable', tr: 'mtr', td: 'mtd', th: 'mtd' }[tag.toLowerCase()],
      )
      .replace(/<\/?(?:tbody|thead|tfoot)\b[^>]*>/gi, ''),
  );
  const parsed = new DOMParser().parseFromString(repaired, 'text/html');
  const output = document.createElement('div');

  function copyNode(source, parent) {
    if (source.nodeType === Node.TEXT_NODE) {
      parent.appendChild(document.createTextNode(source.nodeValue || ''));
      return;
    }
    if (source.nodeType !== Node.ELEMENT_NODE) return;

    const tag = source.tagName.toLowerCase();
    if (BLOCKED_TAGS.has(tag)) return;

    // ChatGPT commonly stores KaTeX twice: accessible MathML plus a visual
    // HTML rendering. When source-page CSS is removed for safety, both copies
    // become visible. Keep the native MathML representation only.
    if (tag === 'span' && source.classList.contains('katex')) {
      const mathml = source.querySelector('.katex-mathml math, math');
      if (mathml) {
        const wrapper = document.createElement('span');
        wrapper.className = 'katex';
        copyNode(mathml, wrapper);
        parent.appendChild(wrapper);
        return;
      }
      const visual = source.querySelector('.katex-html');
      if (visual) {
        const fallback = document.createElement('span');
        fallback.className = 'katex-fallback';
        fallback.textContent = visual.textContent || source.textContent || '';
        parent.appendChild(fallback);
        return;
      }
    }

    if (tag === 'img') {
      const alt = (source.getAttribute('alt') || 'Image').slice(0, 300);
      const data = source.getAttribute('src') || '';
      if (/^data:image\/(png|jpeg|gif|webp|svg\+xml);base64,[a-z0-9+/=]+$/i.test(data)) {
        const img = document.createElement('img');
        img.alt = alt;
        for (const cls of ['math-image', 'study-diagram', 'study-image', 'visual-capture'])
          if (source.classList.contains(cls)) img.classList.add(cls);
        const w = Number(source.getAttribute('width'));
        if (Number.isFinite(w) && w > 0 && w <= 2400) img.width = w;
        // Keep already-saved raster diagrams at their real pixel width.
        if (!/^data:image\/svg\+xml/i.test(data) && !img.classList.contains('visual-capture')) {
          img.addEventListener(
            'load',
            () => {
              if (
                img.naturalWidth &&
                (!img.hasAttribute('width') ||
                  img.width > img.naturalWidth ||
                  Number(img.getAttribute('width')) > img.naturalWidth)
              )
                img.width = Math.min(img.naturalWidth, 2400);
            },
            { once: true },
          );
        }
        img.src = data;
        parent.append(img);
        return;
      }
      const href = safeHref(data);
      const placeholder = document.createElement(href ? 'a' : 'span');
      if (href) placeholder.setAttribute('href', href);
      placeholder.textContent = `[Image: ${alt}]`;
      parent.appendChild(placeholder);
      return;
    }

    if (tag === 'pre') {
      const pre = document.createElement('pre'),
        code = document.createElement('code');
      const inside =
        source.querySelectorAll('code').length === 1 ? source.querySelector('code') : source;
      let value = '';
      function accumulate(n, top = false) {
        if (n.nodeType === Node.TEXT_NODE) {
          value += n.nodeValue || '';
          return;
        }
        if (n.nodeType !== Node.ELEMENT_NODE || BLOCKED_TAGS.has(n.localName)) return;
        if (n.localName === 'br') {
          value += '\n';
          return;
        }
        let display = '';
        try {
          display = JSON.parse(n.getAttribute('data-awe-presentation') || '{}').display || '';
        } catch {}
        const block =
          !top &&
          (/^(div|p|li)$/.test(n.localName) ||
            /^(block|flex|grid|table-row)$/.test(display) ||
            n.hasAttribute('data-line') ||
            n.hasAttribute('data-line-number'));
        if (block && value && !value.endsWith('\n')) value += '\n';
        const before = value.length;
        for (const child of n.childNodes) accumulate(child);
        if (block && value.length > before && !value.endsWith('\n')) value += '\n';
      }
      accumulate(inside, true);
      const cls = safeClassNames(inside.getAttribute('class'));
      if (cls) code.className = cls;
      code.textContent = value;
      pre.append(code);
      parent.append(pre);
      return;
    }
    if (!SAFE_TAGS.has(tag)) {
      for (const child of source.childNodes) copyNode(child, parent);
      return;
    }

    const clean = MATH_TAGS.has(tag)
      ? document.createElementNS('http://www.w3.org/1998/Math/MathML', tag)
      : document.createElement(tag);

    if (tag === 'a') {
      const href = safeHref(source.getAttribute('href') || '');
      if (href) clean.setAttribute('href', href);
      const title = source.getAttribute('title');
      if (title) clean.setAttribute('title', title.slice(0, 300));
    }
    if (tag === 'ol' && source.hasAttribute('start')) clean.start = source.start;
    if (tag === 'th' || tag === 'td') {
      for (const attr of ['colspan', 'rowspan']) {
        const value = Number(source.getAttribute(attr));
        if (Number.isInteger(value) && value > 0 && value <= 20)
          clean.setAttribute(attr, String(value));
      }
      if (tag === 'ol' && source.hasAttribute('start')) clean.start = source.start;
      if (
        tag === 'th' &&
        ['row', 'col', 'rowgroup', 'colgroup'].includes(source.getAttribute('scope'))
      ) {
        clean.setAttribute('scope', source.getAttribute('scope'));
      }
    }
    if (['code', 'pre', 'span', 'div'].includes(tag)) {
      const classes = safeClassNames(source.getAttribute('class'));
      if (classes) clean.setAttribute('class', classes);
    }
    if (source.classList.contains('awe-monospace')) clean.classList.add('awe-monospace');
    if (tag === 'annotation') {
      const encoding = source.getAttribute('encoding');
      if (encoding === 'application/x-tex' || encoding === 'MathML-Content')
        clean.setAttribute('encoding', encoding);
    }
    if (MATH_TAGS.has(tag)) {
      const mathAttributes = [
        'display',
        'mathvariant',
        'mathsize',
        'stretchy',
        'fence',
        'separator',
        'accent',
        'accentunder',
        'width',
        'height',
        'depth',
        'linethickness',
        'notation',
        'open',
        'close',
        'separators',
        'displaystyle',
        'scriptlevel',
        'columnalign',
        'rowalign',
        'columnspacing',
        'rowspacing',
        'columnspan',
        'rowspan',
        'lspace',
        'rspace',
        'form',
        'movablelimits',
        'minsize',
        'maxsize',
      ];
      for (const attr of mathAttributes) {
        const value = source.getAttribute(attr);
        if (
          value &&
          value.length <= 80 &&
          (/^[\w .%+\-(),]+$/.test(value) ||
            (['open', 'close', 'separators'].includes(attr) &&
              /^[|∣‖⟨⟩{}\[\](),;: .]+$/.test(value)))
        )
          clean.setAttribute(attr, value);
      }
    }
    if (!MATH_TAGS.has(tag)) {
      // Site code containers often have nested flex panels and decorative
      // surfaces. Preserve the language label, but let awe render a single pre.
      const preChild =
        ['div', 'span'].includes(tag) && source.querySelectorAll('pre').length === 1
          ? source.querySelector('pre')
          : null;
      const codeShell = preChild && source.textContent.length - preChild.textContent.length < 80;
      if (codeShell) clean.classList.add('awe-code-shell');
      let presentation;
      try {
        presentation = JSON.parse(source.getAttribute('data-awe-presentation') || '{}');
      } catch {
        presentation = {};
      }
      const fields = new Set(
        'display white-space text-align vertical-align font-weight font-style text-decoration-line text-decoration-style list-style-type flex-direction flex-wrap justify-content align-items grid-template-columns grid-template-rows grid-column grid-row gap row-gap column-gap border-top-width border-right-width border-bottom-width border-left-width border-top-style border-right-style border-bottom-style border-left-style border-top-color border-right-color border-bottom-color border-left-color border-radius padding-top padding-right padding-bottom padding-left margin-top margin-bottom background-color color'.split(
          ' ',
        ),
      );
      for (const [key, value] of Object.entries(presentation || {})) {
        if (
          !fields.has(key) ||
          typeof value !== 'string' ||
          value.length > 300 ||
          !/^[\w\s#.,()%+\-\/]+$/.test(value) ||
          /url|var\(|calc\(|expression|javascript/i.test(value)
        )
          continue;
        const side = /^border-(top|right|bottom|left)-(width|style|color)$/.exec(key);
        if (side) {
          const prefix = 'border-' + side[1],
            width = presentation[prefix + '-width'],
            style = presentation[prefix + '-style'];
          // Also repairs already-saved notes with a style but omitted zero width.
          if (
            typeof width !== 'string' ||
            !/^\d+(?:\.\d+)?px$/.test(width) ||
            !(parseFloat(width) > 0) ||
            parseFloat(width) > 16 ||
            !['solid', 'dashed', 'dotted', 'double'].includes(style)
          )
            continue;
        }
        // Old browser wrappers around a code block should not inherit flex
        // layout or background. A code block gets a single reader surface.
        if (codeShell && !['font-weight', 'font-style'].includes(key)) continue;
        if (
          source.closest('pre') &&
          ![
            'font-weight',
            'font-style',
            'white-space',
            'text-decoration-line',
            'text-decoration-style',
          ].includes(key)
        )
          continue;
        if (
          key === 'display' &&
          !/^(inline|block|inline-block|grid|inline-grid|flex|inline-flex|list-item|table|table-row|table-cell|table-row-group|table-header-group|table-footer-group)$/.test(
            value,
          )
        )
          continue;
        if (
          /^(padding|margin|gap|row-gap|column-gap|border-.*-width)/.test(key) &&
          value.match(/-?\d+(?:\.\d+)?/g)?.some((n) => Math.abs(Number(n)) > 80)
        )
          continue;
        clean.style.setProperty(key, value);
      }
    }
    for (const child of source.childNodes) copyNode(child, clean);
    parent.appendChild(clean);
  }

  for (const child of parsed.body.childNodes) copyNode(child, output);
  // Restore explicit stretch for matrix/determinant fences and accents.
  for (const table of output.querySelectorAll('mtable')) {
    const p = table.parentElement;
    if (p?.localName === 'mrow') {
      for (const mo of [table.previousElementSibling, table.nextElementSibling]) {
        if (mo?.localName === 'mo' && /^[|∣‖()\[\]{}⟨⟩]$/.test(mo.textContent.trim())) {
          mo.setAttribute('stretchy', 'true');
          mo.setAttribute('fence', 'true');
          if (mo.textContent === '∣') mo.textContent = '|';
        }
      }
    }
  }
  for (const mover of output.querySelectorAll('mover')) {
    const accent = mover.lastElementChild;
    if (
      mover.children.length === 2 &&
      accent?.localName === 'mo' &&
      /^[¯‾ˉ\u0305\u0304]$/.test(accent.textContent.trim())
    ) {
      mover.setAttribute('accent', 'true');
      accent.setAttribute('stretchy', 'true');
      // Some math fonts cannot stretch a horizontal bar. The reader draws it
      // over the base's full width, while the original mover remains copyable.
      mover.classList.add('awe-overline');
    }
  }
  return output;
}

function plainTextForCopy(item) {
  if (item.content) return item.content;
  return item.title || '';
}

let items = [],
  filter = 'All',
  selecting = false,
  selected = new Set(),
  generation = 0;
let layout = 'list';
function updateBulk() {
  $('#bulk').hidden = !selecting;
  $('#select-mode').classList.toggle('active', selecting);
  $('#select-mode').title = selecting ? 'Exit selection' : 'Select multiple items';
  $('#quantity').textContent = selected.size + ' selected';
  $('#all').checked = !!items.length && selected.size === items.length;
  $('#all').indeterminate = selected.size > 0 && selected.size < items.length;
  $('#restore').hidden = currentView !== 'trash';
  $('#bulk-group').hidden = currentView === 'trash';
  $('#bulk-group').disabled = !selected.size;
  $('#new-group').hidden = currentView === 'trash';
  $('#remove').textContent = currentView === 'trash' ? 'Delete forever' : 'Move to Trash';
  $('#restore').disabled = $('#remove').disabled = !selected.size;
  for (const card of document.querySelectorAll('.capture-card')) {
    const chosen = selected.has(+card.dataset.id);
    card.classList.toggle('chosen', chosen);
    card.querySelector('input').hidden = !selecting;
    card.querySelector('input').checked = chosen;
    card.querySelector('.row-actions').hidden = selecting;
    card.draggable = !selecting && currentView !== 'trash';
  }
}
function selectMode(value) {
  selecting = value;
  selected.clear();
  updateBulk();
}
$('#select-mode').onclick = () => selectMode(!selecting);
$('#all').onchange = () => {
  selected = new Set($('#all').checked ? items.map((i) => i.id) : []);
  updateBulk();
};
async function batch(ids, mode) {
  if (!ids.length) return;
  if (
    mode === 'purge' &&
    !confirm(
      'Permanently delete ' +
        ids.length +
        ' item(s), including their screenshot files? This cannot be undone in awe.',
    )
  )
    return;
  const { changed, failures } = await window.awe.batch(ids, mode);
  if (changed.includes(currentCapture?.id)) closeReader();
  selectMode(false);
  await loadCaptures();
  showToast(
    failures
      ? 'Some screenshot files could not be removed.'
      : changed.length +
          { trash: ' moved to Trash', restore: ' restored', purge: ' permanently deleted' }[mode],
  );
  if (mode === 'trash') {
    const undo = makeElement('button', '', 'Undo');
    undo.onclick = () => batch(changed, 'restore');
    $('#toast').append(undo);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('#toast').classList.remove('show'), 6500);
  }
}
$('#remove').onclick = () => batch([...selected], currentView === 'trash' ? 'purge' : 'trash');
$('#restore').onclick = () => batch([...selected], 'restore');
function classify(i) {
  if (i.kind === 'screenshot') return 'Screenshots';
  if (i.kind === 'link') return 'Links';
  if (['ChatGPT', 'Claude', 'Gemini'].includes(i.sourcePlatform)) return i.sourcePlatform;
  return i.sourceUrl ? 'Web' : 'Notes';
}
function closeReader() {
  generation++;
  $('#detail-edit-form').classList.add('hidden');
  if (full) toggleFull();
  $('#view').hidePopover();
  $('#item-menu').hidePopover();
  $('#detail-modal').classList.add('hidden');
  currentCapture = null;
  document.querySelector('.current')?.classList.remove('current');
}
async function choose(item) {
  if (!item) return;
  const token = ++generation;
  const record = await window.awe.getCapture(item.id);
  if (token !== generation || !record) return;
  await openDetail(record);
}
let groups = [];
let collapsedGroups = new Set();
try {
  collapsedGroups = new Set(JSON.parse(localStorage.getItem('awe-collapsed-groups') || '[]'));
} catch {}
let dragIds = [];
const rowMenu = $('#row-menu'),
  organizeDialog = $('#organize-dialog');
let organizeSubmit = null;
const inGroupedView = () => currentView === 'all' && !$('#search').value.trim() && filter === 'All';
function iconNode(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  svg.setAttribute('class', 'ic');
  svg.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', '#i-' + name);
  svg.append(use);
  return svg;
}
function iconButton(name, label, cls = '') {
  const b = makeElement('button', 'library-icon ' + cls);
  b.type = 'button';
  b.title = label;
  b.setAttribute('aria-label', label);
  b.append(iconNode(name));
  return b;
}
function closeRowMenu() {
  if (rowMenu.matches(':popover-open')) rowMenu.hidePopover();
}
function openRowMenu(anchor, actions) {
  closeRowMenu();
  rowMenu.replaceChildren();
  for (const [name, label, fn, danger] of actions) {
    const button = makeElement('button', danger ? 'danger-button' : '');
    button.type = 'button';
    button.append(iconNode(name), makeElement('span', '', label));
    button.onclick = async (e) => {
      e.stopPropagation();
      closeRowMenu();
      try {
        await fn();
      } catch (error) {
        showToast(error.message || 'Could not complete action.');
      }
    };
    rowMenu.append(button);
  }
  rowMenu.showPopover();
  const a = anchor.getBoundingClientRect(),
    w = rowMenu.offsetWidth,
    h = rowMenu.offsetHeight;
  rowMenu.style.left = Math.max(8, Math.min(innerWidth - w - 8, a.right + 4)) + 'px';
  rowMenu.style.top = Math.max(8, Math.min(innerHeight - h - 8, a.top)) + 'px';
  rowMenu.querySelector('button')?.focus({ preventScroll: true });
}
rowMenu.addEventListener('keydown', (e) => {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
  e.preventDefault();
  const buttons = [...rowMenu.querySelectorAll('button')],
    i = buttons.indexOf(document.activeElement);
  buttons[
    e.key === 'Home'
      ? 0
      : e.key === 'End'
        ? buttons.length - 1
        : (i + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
  ]?.focus();
});
function organize({
  title,
  description = '',
  value = '',
  max = 100,
  mode = 'name',
  action,
  label = 'Save',
  chosen = null,
}) {
  closeRowMenu();
  $('#organize-title').textContent = title;
  $('#organize-description').textContent = description;
  $('#organize-description').hidden = !description;
  $('#organize-name-label').hidden = mode !== 'name';
  $('#organize-destination-label').hidden = mode !== 'move';
  const input = $('#organize-name'),
    dest = $('#organize-destination');
  input.value = value;
  input.maxLength = max;
  input.required = mode === 'name';
  dest.replaceChildren();
  for (const [id, name] of [
    [null, 'Ungrouped'],
    ...groups.map((g) => [g.id, g.name]),
    ['new', '+ Create new group…'],
  ]) {
    const opt = makeElement('option', '', name);
    opt.value = id === null ? '' : String(id);
    dest.append(opt);
  }
  dest.value = chosen === null ? '' : String(chosen);
  if (dest.selectedIndex < 0) dest.selectedIndex = 0;
  $('#organize-error').textContent = '';
  $('#organize-submit').textContent = label;
  $('#organize-submit').disabled = false;
  organizeSubmit = () => action(mode === 'name' ? input.value.trim() : dest.value);
  organizeDialog.showModal();
  if (mode === 'name') {
    input.focus();
    input.select();
  } else dest.focus();
}
$('#organize-cancel').onclick = () => organizeDialog.close();
$('#organize-form').onsubmit = async (e) => {
  e.preventDefault();
  if (!organizeSubmit) return;
  const action = organizeSubmit;
  $('#organize-submit').disabled = true;
  $('#organize-error').textContent = '';
  try {
    const follow = await action();
    organizeDialog.close();
    if (typeof follow === 'function') follow();
  } catch (error) {
    $('#organize-error').textContent = String(error.message || error).replace(
      /^Error invoking remote method '[^']+': Error: /,
      '',
    );
  } finally {
    $('#organize-submit').disabled = false;
  }
};
organizeDialog.addEventListener('close', () => {
  if (!organizeDialog.open) organizeSubmit = null;
});
function expandGroup(id) {
  collapsedGroups.delete(id);
  localStorage.setItem('awe-collapsed-groups', JSON.stringify([...collapsedGroups]));
}
async function moveItems(ids, destination) {
  const count = await window.awe.moveCaptures(ids, destination);
  if (destination !== null) expandGroup(destination);
  selectMode(false);
  await loadCaptures();
  const g = groups.find((g) => g.id === destination);
  showToast(
    count
      ? count + ' ' + (count === 1 ? 'item' : 'items') + ' moved to ' + (g?.name || 'Ungrouped')
      : 'Already in this location',
  );
}
function newGroup(ids = []) {
  organize({
    title: 'New group',
    description: ids.length
      ? ids.length +
        ' selected ' +
        (ids.length === 1 ? 'item will' : 'items will') +
        ' move into this group.'
      : '',
    label: 'Create',
    action: async (name) => {
      if (!name) throw Error('Enter a name.');
      const g = await window.awe.createGroup(name, ids);
      expandGroup(g.id);
      selectMode(false);
      if (currentView !== 'all') setView('all');
      else await loadCaptures();
      showToast('Created ' + g.name);
    },
  });
}
function moveDialog(ids) {
  if (!ids.length) return;
  const first = items.find((i) => i.id === ids[0]) || currentCapture;
  const common =
    first &&
    ids.every((id) => (items.find((i) => i.id === id)?.groupId ?? null) === (first.groupId ?? null))
      ? first.groupId
      : null;
  organize({
    title: 'Move to group',
    description:
      ids.length === 1
        ? 'Choose a destination for this saved item.'
        : ids.length + ' selected items',
    mode: 'move',
    chosen: common,
    label: 'Move',
    action: async (value) => {
      if (value === 'new') return () => newGroup(ids);
      await moveItems(ids, value === '' ? null : Number(value));
    },
  });
}
function renameNote(item) {
  organize({
    title: 'Rename saved item',
    value: item.title,
    max: 180,
    action: async (name) => {
      if (!name) throw Error('Enter a name.');
      const updated = await window.awe.updateCapture(item.id, { title: name });
      if (!updated) throw Error('Item not found.');
      if (currentCapture?.id === item.id) {
        currentCapture.title = updated.title;
        $('#detail-title').textContent = updated.title;
        $('#edit-title').value = updated.title;
      }
      await loadCaptures();
      showToast('Name updated');
    },
  });
}
function renameFolder(group) {
  organize({
    title: 'Rename group',
    value: group.name,
    action: async (name) => {
      await window.awe.renameGroup(group.id, name);
      await loadCaptures();
      showToast('Group renamed');
    },
  });
}
function removeFolder(group) {
  if (
    !confirm(
      'Remove the group "' + group.name + '"? Its saved items will become ungrouped, not deleted.',
    )
  )
    return;
  return window.awe.removeGroup(group.id).then(async () => {
    expandGroup(group.id);
    await loadCaptures();
    showToast('Group removed. Items kept.');
  });
}
async function toggleItemPin(item) {
  const updated = await window.awe.setPinned(item.id, !item.pinned);
  if (currentCapture?.id === item.id) {
    currentCapture.pinned = updated.pinned;
    renderPin();
  }
  await loadCaptures();
}
function noteMenu(item, anchor) {
  const actions = item.deletedAt
    ? [
        ['folder-output', 'Restore', () => batch([item.id], 'restore')],
        ['trash-2', 'Delete forever', () => batch([item.id], 'purge'), true],
      ]
    : [
        ['pin', item.pinned ? 'Unpin' : 'Pin', () => toggleItemPin(item)],
        ['pencil', 'Rename', () => renameNote(item)],
        ['folder-output', 'Move to group', () => moveDialog([item.id])],
        ['folder-plus', 'New group with item', () => newGroup([item.id])],
        ...(item.groupId
          ? [['folder-output', 'Remove from group', () => moveItems([item.id], null)]]
          : []),
        [
          'star',
          item.favorite ? 'Unfavorite' : 'Favorite',
          async () => {
            await window.awe.setFavorite(item.id, !item.favorite);
            await loadCaptures();
          },
        ],
        ['trash-2', 'Move to Trash', () => batch([item.id], 'trash'), true],
      ];
  openRowMenu(anchor, actions);
}
function dropTarget(node, destination) {
  node.dataset.dropGroup = destination === null ? 'root' : String(destination);
  node.ondragover = (e) => {
    if (!dragIds.length) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    node.classList.add('drop-active');
  };
  node.ondragleave = (e) => {
    if (!node.contains(e.relatedTarget)) node.classList.remove('drop-active');
  };
  node.ondrop = async (e) => {
    if (!dragIds.length) return;
    e.preventDefault();
    e.stopPropagation();
    node.classList.remove('drop-active');
    const ids = [...dragIds];
    dragIds = [];
    document.body.classList.remove('dragging-items');
    try {
      await moveItems(ids, destination);
    } catch (error) {
      showToast(error.message);
    }
  };
}
function createGroupRow(group, members) {
  const block = makeElement('section', 'library-group');
  block.dataset.groupId = group.id;
  const header = makeElement('div', 'group-header'),
    toggle = makeElement('button', 'group-toggle');
  const collapsed = collapsedGroups.has(group.id);
  toggle.type = 'button';
  toggle.title = group.name;
  toggle.setAttribute('aria-expanded', String(!collapsed));
  toggle.append(
    iconNode(collapsed ? 'chevron-right' : 'chevron-down'),
    iconNode('folder'),
    makeElement('span', 'group-name', group.name),
    makeElement('span', 'group-count', String(members.length)),
  );
  toggle.onclick = () => {
    if (collapsed) expandGroup(group.id);
    else {
      collapsedGroups.add(group.id);
      localStorage.setItem('awe-collapsed-groups', JSON.stringify([...collapsedGroups]));
    }
    draw();
    arrows();
    document
      .querySelector('[data-group-id="' + group.id + '"] .group-toggle')
      ?.focus({ preventScroll: true });
  };
  const more = iconButton('ellipsis', 'Actions for ' + group.name, 'group-more');
  more.setAttribute('aria-haspopup', 'true');
  const actions = () =>
    openRowMenu(more, [
      ['pencil', 'Rename group', () => renameFolder(group)],
      ['trash-2', 'Remove group (keep items)', () => removeFolder(group), true],
    ]);
  more.onclick = (e) => {
    e.stopPropagation();
    actions();
  };
  header.oncontextmenu = (e) => {
    e.preventDefault();
    actions();
  };
  header.append(toggle, more);
  dropTarget(header, group.id);
  block.append(header);
  const children = makeElement('div', 'group-children');
  children.hidden = collapsed;
  if (!members.length) children.append(makeElement('div', 'group-empty', 'Drop saved items here'));
  for (const item of members) children.append(createCard(item));
  block.append(children);
  return block;
}
function prioritize(list) {
  return [...list.filter((i) => i.pinned), ...list.filter((i) => !i.pinned)];
}
function orderedItems() {
  if (currentView === 'trash') return items;
  if (!inGroupedView()) return prioritize(items);
  const loose = items.filter((i) => !i.groupId || !groups.some((g) => g.id === i.groupId));
  return [
    ...loose.filter((i) => i.pinned),
    ...groups.flatMap((g) => prioritize(items.filter((i) => i.groupId === g.id))),
    ...loose.filter((i) => !i.pinned),
  ];
}
function step(delta) {
  const ordered = orderedItems(),
    index = ordered.findIndex((i) => i.id === currentCapture?.id);
  return choose(ordered[index < 0 ? (delta > 0 ? 0 : ordered.length - 1) : index + delta]);
}
$('#prev').onclick = () => step(-1);
$('#next').onclick = () => step(1);
function createCard(item) {
  const card = makeElement('article', 'capture-card');
  card.tabIndex = 0;
  card.dataset.id = item.id;
  card.classList.toggle('current', item.id === currentCapture?.id);
  card.title = item.title;
  card.setAttribute(
    'aria-label',
    item.title +
      (item.groupId ? ' · ' + (groups.find((g) => g.id === item.groupId)?.name || 'Group') : ''),
  );
  const check = makeElement('input');
  check.type = 'checkbox';
  check.setAttribute('aria-label', 'Select ' + item.title);
  const art = makeElement('div', 'art');
  art.append(
    iconNode(item.kind === 'screenshot' ? 'image' : item.kind === 'link' ? 'link' : 'file-text'),
  );
  const info = makeElement('div', 'info');
  const title = makeElement('h3', '', item.title);
  const folder = !inGroupedView() ? groups.find((g) => g.id === item.groupId) : null;
  info.append(
    title,
    makeElement(
      'small',
      '',
      formatDate(item.deletedAt || item.createdAt) + (folder ? ' · ' + folder.name : ''),
    ),
  );
  card.append(check, art, info);
  const actions = makeElement('div', 'row-actions');
  if (!item.deletedAt) {
    const pin = iconButton(
      'pin',
      item.pinned ? 'Unpin ' + item.title : 'Pin ' + item.title,
      'row-pin',
    );
    pin.classList.toggle('pinned', item.pinned);
    pin.setAttribute('aria-pressed', String(item.pinned));
    pin.onclick = async (e) => {
      e.stopPropagation();
      try {
        await toggleItemPin(item);
      } catch (err) {
        showToast(err.message);
      }
    };
    actions.append(pin);
  }
  const more = iconButton('ellipsis', 'Actions for ' + item.title, 'row-more');
  more.setAttribute('aria-haspopup', 'true');
  more.onclick = (e) => {
    e.stopPropagation();
    noteMenu(item, more);
  };
  actions.append(more);
  card.append(actions);
  card.onclick = (e) => {
    if (e.target.closest('button')) return;
    if (selecting || e.ctrlKey || e.metaKey) {
      selecting = true;
      if (selected.has(item.id)) selected.delete(item.id);
      else selected.add(item.id);
      updateBulk();
    } else choose(item);
  };
  card.oncontextmenu = (e) => {
    e.preventDefault();
    if (!selecting) noteMenu(item, more);
  };
  card.ondblclick = () => {
    if (!selecting && !full && currentCapture?.id === item.id) toggleFull();
  };
  card.onkeydown = (e) => {
    if (e.target === card && e.key === 'Enter') card.click();
    if (e.target === card && (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) {
      e.preventDefault();
      noteMenu(item, more);
    }
  };
  card.draggable = !item.deletedAt && !selecting;
  card.ondragstart = (e) => {
    if (selecting || item.deletedAt) {
      e.preventDefault();
      return;
    }
    closeRowMenu();
    dragIds = [item.id];
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('application/x-awe-item', String(item.id));
    document.body.classList.add('dragging-items');
  };
  card.ondragend = () => {
    dragIds = [];
    document.body.classList.remove('dragging-items');
    document.querySelectorAll('.drop-active').forEach((n) => n.classList.remove('drop-active'));
  };
  return card;
}
function draw() {
  closeRowMenu();
  const list = $('#capture-list'),
    scroll = list.scrollTop;
  list.replaceChildren();
  list.className = layout;
  for (const mode of ['grid', 'list']) $('#' + mode).classList.toggle('active', mode === layout);
  const heading = (name, drop = false) => {
    const h = makeElement('h3', 'day', name);
    if (drop) {
      h.title = 'Drop here to remove from a group';
      dropTarget(h, null);
    }
    list.append(h);
  };
  if (inGroupedView()) {
    const loose = items.filter((i) => !i.groupId || !groups.some((g) => g.id === i.groupId));
    const pinned = loose.filter((i) => i.pinned);
    if (pinned.length) {
      heading('Pinned', true);
      for (const item of pinned) list.append(createCard(item));
    }
    if (groups.length) {
      heading('Groups');
      for (const group of groups)
        list.append(createGroupRow(group, prioritize(items.filter((i) => i.groupId === group.id))));
      heading('Ungrouped', true);
    } else if (pinned.length) heading('Saved', true);
    for (const item of loose.filter((i) => !i.pinned)) list.append(createCard(item));
    if (groups.length && !loose.some((i) => !i.pinned)) {
      const empty = makeElement('div', 'group-empty root-drop', 'Drop here to ungroup');
      dropTarget(empty, null);
      list.append(empty);
    }
  } else {
    let section = '';
    const ordered = orderedItems(),
      hasPinned = currentView !== 'trash' && ordered.some((i) => i.pinned);
    for (const item of ordered) {
      if (hasPinned) {
        const name = item.pinned ? 'Pinned' : 'Saved';
        if (name !== section) {
          heading(name);
          section = name;
        }
      } else if (currentView === 'recent') {
        const date = new Date(item.createdAt).toDateString();
        if (date !== section) {
          heading(date === new Date().toDateString() ? 'Today' : date);
          section = date;
        }
      }
      list.append(createCard(item));
    }
  }
  list.scrollTop = scroll;
  updateBulk();
}
// A long library can be scrolled while dragging toward a distant group.
$('#capture-list').addEventListener('dragover', (e) => {
  if (!dragIds.length || !e.clientY) return;
  const box = e.currentTarget.getBoundingClientRect(),
    edge = 35;
  if (e.clientY - box.top < edge) e.currentTarget.scrollTop -= 18;
  else if (box.bottom - e.clientY < edge) e.currentTarget.scrollTop += 18;
});
$('#new-group').onclick = () => newGroup();
$('#bulk-group').onclick = () => moveDialog([...selected]);
$('#reader-rename').onclick = () => {
  if (currentCapture && !currentCapture.deletedAt) renameNote(currentCapture);
};
$('#reader-group').onclick = () => {
  if (currentCapture && !currentCapture.deletedAt) moveDialog([currentCapture.id]);
};
$('#reader-new-group').onclick = () => {
  if (currentCapture && !currentCapture.deletedAt) newGroup([currentCapture.id]);
};

const thumbnails = new IntersectionObserver((entries) => {
  for (const e of entries)
    if (e.isIntersecting) {
      const img = e.target;
      thumbnails.unobserve(img);
      const id = img.closest('article')?.dataset.id;
      if (id)
        window.awe.getAttachmentData(+id).then((src) => {
          if (src && img.isConnected) img.src = src;
        });
    }
});
async function loadCaptures() {
  const seq = ++loadSequence;
  const [all, folders] = await Promise.all([
    window.awe.listCaptures({
      summary: true,
      query: $('#search').value.trim(),
      favorite: currentView === 'favorite',
      recent: currentView === 'recent',
      kind: currentView === 'screenshot' ? 'screenshot' : '',
      trash: currentView === 'trash',
    }),
    window.awe.listGroups(),
  ]);
  if (seq !== loadSequence) return;
  groups = folders;
  const chips = $('#chips');
  chips.replaceChildren();
  const options = ['All', ...new Set(all.map(classify))];
  if (!options.includes(filter)) filter = 'All';
  if (options.length > 2)
    for (const label of options) {
      const b = makeElement('button', filter === label ? 'active' : '', label);
      b.onclick = () => {
        filter = label;
        selectMode(false);
        loadCaptures();
      };
      chips.append(b);
    }
  items = all.filter((i) => filter === 'All' || filter === classify(i));
  if ($('#sort').value === 'Oldest') items.reverse();
  if ($('#sort').value === 'Title') items.sort((a, b) => a.title.localeCompare(b.title));
  const ids = new Set(items.map((i) => i.id));
  selected = new Set([...selected].filter((id) => ids.has(id)));
  const empty = $('#empty-state');
  empty.hidden = !!items.length || (inGroupedView() && !!groups.length);
  $('#empty-state h3').textContent = $('#search').value
    ? 'No matching items'
    : currentView === 'trash'
      ? 'Trash is empty'
      : 'Nothing saved here yet';
  $('#empty-state p').textContent =
    currentView === 'trash' ? 'Items stay here until you restore or permanently delete them.' : '';
  thumbnails.disconnect();
  draw();
  if (!$('#detail-edit-form').classList.contains('hidden')) return;
  if (!items.length) closeReader();
  else if (!currentCapture || !ids.has(currentCapture.id)) {
    if (innerWidth >= 1010 && !currentCapture && !sidebarCollapsed) await choose(items[0]);
    else closeReader();
  } else {
    const fresh = items.find((i) => i.id === currentCapture.id);
    currentCapture.favorite = fresh.favorite;
    currentCapture.pinned = fresh.pinned;
    currentCapture.groupId = fresh.groupId;
    renderPin();
    $('#detail-favorite span').textContent = fresh.favorite ? 'Unfavorite' : 'Favorite';
    $('#detail-favorite').classList.toggle('active', fresh.favorite);
    arrows();
  }
}
function arrows() {
  const ordered = orderedItems();
  const index = ordered.findIndex((i) => i.id === currentCapture?.id);
  $('#prev').disabled = index <= 0;
  $('#next').disabled = index === ordered.length - 1;
  document.querySelector('.current')?.classList.remove('current');
  if (currentCapture)
    document.querySelector('[data-id="' + currentCapture.id + '"]')?.classList.add('current');
}
for (const mode of ['grid', 'list'])
  $('#' + mode).onclick = () => {
    localStorage.layout = layout = mode;
    thumbnails.disconnect();
    draw();
  };
$('#sort').onchange = loadCaptures;
function applyReaderZoom() {
  const content = $('#detail-content');
  const image = $('#detail-image');
  content.style.setProperty('--reader-zoom', String(readerZoom));
  image.style.width = `${Math.round(readerZoom * 100)}%`;
  $('#zoom-level').textContent = `${Math.round(readerZoom * 100)}%`;
  $('#zoom-out').disabled = readerZoom <= 0.8;
  $('#zoom-in').disabled = readerZoom >= 2;
  localStorage.setItem('awe-reader-zoom', String(readerZoom));
}

function changeReaderZoom(delta) {
  readerZoom = Math.min(2, Math.max(0.8, Math.round((readerZoom + delta) * 10) / 10));
  applyReaderZoom();
}

function setEditMode(enabled) {
  $('#detail-edit-form').classList.toggle('hidden', !enabled);
  $('#detail-content').classList.toggle('hidden', enabled || currentCapture?.kind === 'screenshot');
  $('#detail-image-viewport').classList.toggle(
    'hidden',
    enabled || currentCapture?.kind !== 'screenshot',
  );
  $('#reader-toolbar').classList.toggle('hidden', enabled);
  $('#detail-actions').classList.toggle('hidden', enabled);
  $('#edit-capture').classList.toggle('hidden', enabled);
  if (enabled) $('#edit-title').focus();
}

async function openDetail(item) {
  currentCapture = item;
  renderPin();
  if (innerWidth < 700) setSidebar(true);
  $('#edit-capture').classList.remove('hidden');
  $('#detail-title').textContent = item.title;
  arrows();
  $('#delete-capture span').textContent = item.deletedAt ? 'Restore' : 'Move to Trash';
  $('#delete-capture').classList.toggle('danger-button', !item.deletedAt);
  $('#edit-capture').hidden = $('#detail-favorite').hidden = !!item.deletedAt;
  for (const id of ['pin', 'reader-rename', 'reader-group', 'reader-new-group'])
    $('#' + id).hidden = !!item.deletedAt;
  $('#detail-meta').textContent =
    `${formatDate(item.createdAt)}${item.tags?.length ? ` · ${item.tags.join(', ')}` : ''}`;
  $('#detail-content').replaceChildren();
  if (item.contentHtml) {
    $('#detail-content').append(sanitizeSavedHTML(item.contentHtml));
  } else {
    $('#detail-content').textContent = item.content || '';
    $('#detail-content').classList.add('plain-content');
  }
  if (item.contentHtml) {
    const body = $('#detail-content');
    body.classList.remove('plain-content');
    if (!body.textContent.trim() && !body.querySelector('img,math')) {
      body.textContent = item.content;
      body.classList.add('plain-content');
    }
  }
  $('#detail-content').classList.toggle('hidden', item.kind === 'screenshot');
  $('#detail-image-viewport').classList.add('hidden');
  if (item.kind === 'screenshot') {
    $('#detail-image').removeAttribute('src');
    const imageData = await window.awe.getAttachmentData(item.id);
    if (currentCapture?.id !== item.id) return;
    if (imageData) {
      $('#detail-image').src = imageData;
      $('#detail-image-viewport').classList.remove('hidden');
    } else {
      $('#detail-content').textContent = 'Screenshot file unavailable.';
      $('#detail-content').classList.remove('hidden');
    }
  }
  $('#copy-capture').title = item.kind === 'screenshot' ? 'Copy image' : 'Copy formatted';
  $('#detail-favorite span').textContent = item.favorite ? 'Unfavorite' : 'Favorite';
  $('#detail-favorite').classList.toggle('active', item.favorite);
  $('#open-source').classList.toggle('hidden', !item.sourceUrl);
  $('#open-source').title = item.sourceUrl?.startsWith('file:') ? 'Copy file URL' : 'Open source';
  $('#edit-title').value = item.title || '';
  $('#edit-content').value = item.content || '';
  $('#edit-source').value = item.sourceUrl || '';
  $('#edit-tags').value = (item.tags || []).join(', ');
  $('#edit-content-label').classList.toggle('hidden', item.kind === 'screenshot');
  $('#detail-edit-form').classList.add('hidden');
  $('#detail-actions').classList.remove('hidden');
  $('#detail-modal').classList.remove('hidden');
  $('#reader-toolbar').classList.remove('hidden');
  $('#detail-content').scrollTop = 0;
  $('#detail-image-viewport').scrollTop = 0;

  highlight();
  applyReaderZoom();
}

function setView(view) {
  closeReader();
  setEditMode(false);
  selectMode(false);
  filter = 'All';
  $('#search').value = '';
  toggleSearch(view === 'search');
  $('#capture-list').scrollTop = 0;
  layout = 'list';
  if (view === 'search') setSidebar(false);
  $('#search').placeholder =
    view === 'search' ? 'Search everything…' : 'Search ' + viewNames[view][0].toLowerCase() + '…';
  if (view === 'search') $('#search').focus();
  currentView = view;
  document
    .querySelectorAll('.nav-item[data-view]')
    .forEach((button) => button.classList.toggle('active', button.dataset.view === view));
  const labels = viewNames[view] || viewNames.all;
  $('#page-title').textContent = labels[0];
  loadCaptures();
}

$('#capture-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const content = $('#capture-content').value.trim();
  if (!content) return;
  const sourceUrl =
    $('#capture-source').value.trim() || (/^https?:\/\/\S+$/i.test(content) ? content : '');
  const tags = $('#capture-tags')
    .value.split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);
  const kind =
    /^https?:\/\//i.test(content) && (!sourceUrl || content === sourceUrl) ? 'link' : 'text';
  try {
    await window.awe.createCapture({
      title: $('#capture-title').value.trim(),
      content,
      kind,
      sourceUrl,
      sourceTitle: '',
      tags,
      sourcePlatform: 'Manual',
    });
    $('#search').value = '';
    $('#capture-title').value = '';
    $('#capture-content').value = '';
    $('#capture-source').value = '';
    $('#capture-tags').value = '';
    document.activeElement?.blur();
    $('.main-area').classList.remove('searching');
    setView('all');
    showToast('Saved.');
  } catch (error) {
    showToast(error.message || 'Could not save this item.');
  }
});

document
  .querySelectorAll('.nav-item[data-view]')
  .forEach((button) => button.addEventListener('click', () => setView(button.dataset.view)));
$('#search').addEventListener('input', loadCaptures);

$('#save-clipboard').addEventListener('click', async () => {
  try {
    const item = await window.awe.saveClipboard();
    if (item) {
      await loadCaptures();
      showToast('Saved from clipboard.');
    } else showToast('Clipboard is empty. Copy something first.');
  } catch (error) {
    showToast(error.message || 'Could not save clipboard.');
  }
});
$('#capture-screen').addEventListener('click', async () => {
  try {
    await window.awe.captureScreen();
    showToast('Select an area to capture.');
  } catch (error) {
    showToast(error.message || 'Could not start screenshot capture.');
  }
});
$('#close-detail').onclick = closeReader;
$('#zoom-out').addEventListener('click', () => changeReaderZoom(-0.1));
$('#zoom-in').addEventListener('click', () => changeReaderZoom(0.1));
$('#zoom-level').addEventListener('click', () => {
  readerZoom = 1;
  applyReaderZoom();
});
$('#detail-content').addEventListener(
  'wheel',
  (event) => {
    if (!event.ctrlKey) return;
    event.preventDefault();
    changeReaderZoom(event.deltaY < 0 ? 0.1 : -0.1);
  },
  { passive: false },
);
$('#detail-image-viewport').addEventListener(
  'wheel',
  (event) => {
    if (!event.ctrlKey) return;
    event.preventDefault();
    changeReaderZoom(event.deltaY < 0 ? 0.1 : -0.1);
  },
  { passive: false },
);
$('#detail-modal').addEventListener('click', (event) => {
  if (event.target === $('#detail-modal')) closeReader();
});
$('#detail-content').addEventListener('click', (event) => {
  const anchor = event.target.closest('a[href]');
  if (!anchor) return;
  event.preventDefault();
  const href = safeHref(anchor.getAttribute('href'));
  if (href) window.awe.openExternal(href);
});
$('#delete-capture').onclick = () =>
  batch([currentCapture.id], currentCapture.deletedAt ? 'restore' : 'trash');
$('#detail-favorite').addEventListener('click', async () => {
  if (!currentCapture) return;
  currentCapture = await window.awe.setFavorite(currentCapture.id, !currentCapture.favorite);
  $('#detail-favorite').classList.toggle('active', currentCapture.favorite);
  $('#detail-favorite span').textContent = currentCapture.favorite ? 'Unfavorite' : 'Favorite';
  await loadCaptures();
});
$('#copy-capture').addEventListener('click', async () => {
  if (!currentCapture) return;
  if (currentCapture.kind === 'screenshot') {
    if (await window.awe.copyScreenshot(currentCapture.id)) showToast('Screenshot copied.');
    else showToast('Screenshot unavailable.');
    return;
  }
  const safe = sanitizeSavedHTML(currentCapture.contentHtml || '');
  const wrapper = document.createElement('div');
  wrapper.append(safe);
  const html = currentCapture.contentHtml ? wrapper.innerHTML : '';
  await window.awe.copyRich({ text: plainTextForCopy(currentCapture), html });
  showToast(html ? 'Formatted content copied.' : 'Copied.');
});
$('#open-source').addEventListener('click', async () => {
  if (currentCapture?.sourceUrl?.startsWith('file:')) {
    await window.awe.copyText(currentCapture.sourceUrl);
    showToast('File URL copied');
    return;
  }
  if (currentCapture?.sourceUrl) await window.awe.openExternal(currentCapture.sourceUrl);
});
$('#edit-capture').addEventListener('click', () => setEditMode(true));
$('#cancel-edit').addEventListener('click', () => setEditMode(false));
$('#detail-edit-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!currentCapture) return;
  const content =
    currentCapture.kind === 'screenshot' ? currentCapture.content : $('#edit-content').value;
  const sourceUrl = $('#edit-source').value.trim();
  const tags = $('#edit-tags')
    .value.split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);
  try {
    currentCapture = await window.awe.updateCapture(currentCapture.id, {
      title: $('#edit-title').value.trim(),
      content,
      sourceUrl,
      tags,
    });
    await openDetail(currentCapture);
    await loadCaptures();
    showToast('Changes saved.');
  } catch (error) {
    showToast(error.message || 'Could not update this item.');
  }
});

$('#open-settings').addEventListener('click', async () => {
  const settings = await window.awe.getSettings();
  $('#data-path').textContent = settings.dataDirectory;
  $('#extension-path').textContent = settings.extensionDirectory;
  if (settings.shortcuts)
    for (const [name, ok] of Object.entries(settings.shortcuts)) {
      const node = document.querySelector('[data-hotkey="' + name + '"]');
      if (node) {
        node.textContent = ok ? 'Active' : 'Unavailable';
        node.classList.toggle('shortcut-unavailable', !ok);
      }
    }
  $('#settings-modal').classList.remove('hidden');
});
$('#close-settings').addEventListener('click', () => $('#settings-modal').classList.add('hidden'));
$('#settings-modal').addEventListener('click', (event) => {
  if (event.target === $('#settings-modal')) $('#settings-modal').classList.add('hidden');
});
$('#copy-extension-path').addEventListener('click', async () => {
  try {
    await window.awe.copyText($('#extension-path').textContent);
    showToast('Extension folder path copied.');
  } catch (error) {
    showToast(error.message || 'Could not copy path.');
  }
});
$('#copy-token').addEventListener('click', async () => {
  await window.awe.copyBridgeToken();
  $('#token-feedback').textContent = 'Copied. Paste it into the awe extension.';
});
$('#open-folder').addEventListener('click', () => window.awe.openDataFolder());
$('#create-backup').addEventListener('click', async () => {
  const feedback = $('#backup-feedback');
  feedback.textContent = 'Creating backup…';
  try {
    const backupPath = await window.awe.createBackup();
    feedback.textContent = `Saved: ${backupPath}`;
    showToast('Backup created.');
  } catch (error) {
    feedback.textContent = `Backup failed: ${error.message}`;
  }
});

document.addEventListener('keydown', (event) => {
  if (organizeDialog.open) return;
  const detailOpen = !$('#detail-modal').classList.contains('hidden');
  if (
    detailOpen &&
    $('#settings-modal').classList.contains('hidden') &&
    $('#detail-edit-form').classList.contains('hidden') &&
    event.key === 'F11'
  ) {
    event.preventDefault();
    toggleFull();
    return;
  }
  if (
    event.key === 'Escape' &&
    ($('#view').matches(':popover-open') ||
      $('#item-menu').matches(':popover-open') ||
      rowMenu.matches(':popover-open'))
  )
    return;
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'b') {
    event.preventDefault();
    setSidebar(!sidebarCollapsed);
    return;
  }
  if (!$('#settings-modal').classList.contains('hidden')) {
    if (event.key === 'Escape') $('#close-settings').click();
    return;
  }
  if (event.key === 'Escape' && full) {
    event.preventDefault();
    toggleFull();
    return;
  }
  const target = event.target;
  const editingText = target && target.matches?.('input, textarea, [contenteditable="true"]');
  if (detailOpen && !editingText && (event.ctrlKey || event.metaKey)) {
    if (event.key === '+' || event.key === '=' || event.key === 'Add') {
      event.preventDefault();
      changeReaderZoom(0.1);
      return;
    }
    if (event.key === '-' || event.key === 'Subtract') {
      event.preventDefault();
      changeReaderZoom(-0.1);
      return;
    }
    if (event.key === '0') {
      event.preventDefault();
      readerZoom = 1;
      applyReaderZoom();
      return;
    }
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    if (!full && $('#settings-modal').classList.contains('hidden')) openSearch();
  }
  if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'n') {
    event.preventDefault();
    if (!full) {
      if (!$('#top-search').hidden) exitSearch();
      $('#capture-content').focus();
    }
  }
  if (event.key === 'Escape') {
    if (!$('#settings-modal').classList.contains('hidden')) $('#close-settings').click();
    else if (!$('#detail-edit-form').classList.contains('hidden')) setEditMode(false);
    else if (!$('#top-search').hidden) exitSearch();
    else if (selecting) selectMode(false);
    else if (editingText) target.blur();
    else closeReader();
    return;
  }
  // Reader navigation is independent of mouse focus, including fullscreen.
  // Do not hijack editing, sliders, menus, selection mode, or text selection.
  const menuOpen = ['#view', '#item-menu', '#filter-menu', '#row-menu'].some((id) =>
    $(id)?.matches(':popover-open'),
  );
  if (
    !editingText &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !menuOpen &&
    !selecting &&
    !target?.closest?.('input,select,textarea,[contenteditable=true],[role=separator]') &&
    !getSelection()?.toString()
  ) {
    const key = event.key;
    // When a library row has keyboard focus, navigate the visible group tree
    // rather than intercepting arrows for the reader.
    const treeRow = target?.closest?.('.capture-card,.group-toggle');
    if (treeRow && !full && !sidebarCollapsed) {
      if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(key)) {
        const rows = [
          ...document.querySelectorAll('#capture-list .capture-card,#capture-list .group-toggle'),
        ].filter((n) => !n.closest('[hidden]'));
        if (rows.length) {
          event.preventDefault();
          const i = rows.indexOf(treeRow);
          const next =
            key === 'Home'
              ? 0
              : key === 'End'
                ? rows.length - 1
                : Math.max(0, Math.min(rows.length - 1, i + (key === 'ArrowDown' ? 1 : -1)));
          rows[next].focus();
          rows[next].scrollIntoView({ block: 'nearest' });
          return;
        }
      }
      if (treeRow.classList.contains('group-toggle') && ['ArrowLeft', 'ArrowRight'].includes(key)) {
        event.preventDefault();
        if ((treeRow.getAttribute('aria-expanded') === 'true') === (key === 'ArrowLeft'))
          treeRow.click();
        return;
      }
    }
    if (detailOpen && $('#detail-edit-form').classList.contains('hidden')) {
      const pane = $('#detail-image-viewport').classList.contains('hidden')
        ? $('#detail-content')
        : $('#detail-image-viewport');
      if ((key === 'ArrowLeft' || key === 'ArrowRight') && !event.shiftKey) {
        event.preventDefault();
        step(key === 'ArrowLeft' ? -1 : 1);
        return;
      }
      if ((key === 'ArrowLeft' || key === 'ArrowRight') && event.shiftKey) {
        event.preventDefault();
        pane.scrollLeft += key === 'ArrowLeft' ? -100 : 100;
        return;
      }
      const page = Math.max(80, pane.clientHeight - 48);
      const amount = {
        ArrowUp: -64,
        ArrowDown: 64,
        PageUp: -page,
        PageDown: page,
        Home: -Infinity,
        End: Infinity,
      }[key];
      if (amount !== undefined || (key === ' ' && !target?.closest?.('button,a'))) {
        event.preventDefault();
        if (key === 'Home') pane.scrollTop = 0;
        else if (key === 'End') pane.scrollTop = pane.scrollHeight;
        else pane.scrollTop += key === ' ' ? (event.shiftKey ? -page : page) : amount;
        return;
      }
    } else if (!detailOpen && ['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(key)) {
      const cards = [...document.querySelectorAll('.capture-card:not([hidden])')].filter(
        (c) => !c.closest('[hidden]'),
      );
      if (cards.length) {
        event.preventDefault();
        const i = cards.indexOf(target?.closest?.('.capture-card'));
        const next =
          key === 'Home'
            ? 0
            : key === 'End'
              ? cards.length - 1
              : Math.max(0, Math.min(cards.length - 1, i + (key === 'ArrowDown' ? 1 : -1)));
        cards[next].focus();
        cards[next].scrollIntoView({ block: 'nearest' });
        return;
      }
    }
  }
  if (editingText || full || !$('#settings-modal').classList.contains('hidden')) return;
  if (
    event.ctrlKey &&
    event.key.toLowerCase() === 'a' &&
    !getSelection().toString() &&
    (selecting || target.closest?.('.sidebar') || target === document.body)
  ) {
    event.preventDefault();
    selecting = true;
    $('#all').checked = true;
    $('#all').onchange();
  }
  if (event.key === 'Delete' && selected.size) $('#remove').click();
});
window.awe.onCaptureAdded(() => loadCaptures());
window.awe.onNotice?.((message) => showToast(message));

let full = false;
const expandIcon = $('#detail-expand').firstElementChild;
function toggleFull() {
  full = !full;
  $('#view').hidePopover();
  $('.detail-modal').classList.toggle('expanded', full);
  $('#detail-expand').replaceChildren(
    expandIcon,
    document.createTextNode(full ? ' Exit full screen' : ' Full screen'),
  );
  $('.app-shell').classList.toggle('fullscreen', full);
  $('.main-area').inert = $('.sidebar').inert = $('#capture-form').inert = full;
  window.awe.fullscreen(full);
}
$('#detail-expand').onclick = toggleFull;
new MutationObserver(() => {
  $('.app-shell').inert = !$('#settings-modal').classList.contains('hidden');
}).observe($('#settings-modal'), { attributes: true });
$('#capture-form').onkeydown = (e) => {
  if (e.ctrlKey && e.key === 'Enter') {
    e.preventDefault();
    $('#capture-form').requestSubmit();
  }
};
$('#search').addEventListener('input', () => selectMode(false));
const defaults = { width: 720, size: 18, leading: 1.7, metadata: true };
let view = { ...defaults, ...JSON.parse(localStorage.getItem('view') || '{}') };
function renderView() {
  $('#wide').classList.toggle('active', view.width === 1200);
  $('#default').classList.toggle('active', view.width === 720);

  for (const key of ['width', 'size', 'leading']) {
    $('#' + key).value = view[key];
    $('#' + key + '-out').value = view[key] + (key === 'leading' ? '' : ' px');
    $('.detail-modal').style.setProperty('--' + key, view[key] + (key === 'leading' ? '' : 'px'));
  }
  $('#metadata').checked = view.metadata;
  $('#detail-meta').hidden = !view.metadata;
  localStorage.setItem('view', JSON.stringify(view));
}
for (const key of Object.keys(defaults))
  $('#' + key).oninput = (e) => {
    view[key] = key === 'metadata' ? e.target.checked : e.target.valueAsNumber;
    renderView();
  };
$('#default').onclick = () => {
  view = { ...defaults };
  renderView();
};
$('#wide').onclick = () => {
  view.width = 1200;
  renderView();
};
$('#reset').onclick = () => {
  $('#default').click();
  $('#zoom-level').click();
};
renderView();

const settingsTabs = [...document.querySelectorAll('[data-settings]')];
for (const tab of settingsTabs)
  tab.onclick = () => {
    settingsTabs.forEach((t) => {
      t.classList.toggle('active', t === tab);
      t.setAttribute('aria-selected', String(t === tab));
    });
    document
      .querySelectorAll('[data-page]')
      .forEach((p) => (p.hidden = p.dataset.page !== tab.dataset.settings));
  };
const system = matchMedia('(prefers-color-scheme: dark)');
$('#theme').value = localStorage.getItem('awe-theme') || 'dark';
$('#accent').value = localStorage.getItem('accent') || '#79dfc6';
if (!localStorage.limeDefault) {
  if ($('#accent').value === '#ffa1b6') $('#accent').value = '#b6ff3b';
  localStorage.limeDefault = '1';
}
let iconTimer;
function appearance() {
  const theme = $('#theme').value,
    accent = $('#accent').value;
  const root = document.documentElement;
  root.dataset.theme = theme === 'system' ? (system.matches ? 'dark' : 'light') : theme;
  const lum = accent
    .slice(1)
    .match(/../g)
    .reduce((sum, x, i) => {
      const v = parseInt(x, 16) / 255;
      return (
        sum +
        [0.2126, 0.7152, 0.0722][i] * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
      );
    }, 0);
  const ink = lum > 0.179 ? 'black' : 'white';
  root.style.setProperty('--accent', accent);
  root.style.setProperty('--ink', ink);
  localStorage.setItem('awe-theme', theme);
  localStorage.setItem('accent', accent);
  localStorage.setItem('ink', ink);
  const dark = root.dataset.theme === 'dark';
  const rgb = accent
    .slice(1)
    .match(/../g)
    .map((x) => parseInt(x, 16));
  const tone = (amount, base) =>
    'rgb(' + rgb.map((x) => Math.round(x * amount + base * (1 - amount))).join(',') + ')';
  root.style.setProperty('--nav', tone(0.13, dark ? 23 : 255));
  const [r, g, b] = rgb.map((n) => n / 255),
    hi = Math.max(r, g, b),
    lo = Math.min(r, g, b),
    d = hi - lo;
  let hue =
    d === 0
      ? 80
      : hi === r
        ? (((g - b) / d + 6) % 6) * 60
        : hi === g
          ? ((b - r) / d + 2) * 60
          : ((r - g) / d + 4) * 60;
  root.style.setProperty('--gem-hue', hue - 78 + 'deg');
  const saturation = d < 0.08 ? 0 : Math.min(1.5, 0.5 + d);
  root.style.setProperty('--gem-saturation', String(saturation));
  clearTimeout(iconTimer);
  iconTimer = setTimeout(() => {
    const image = new Image();
    image.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = c.height = 128;
        const ctx = c.getContext('2d');
        ctx.filter = 'hue-rotate(' + (hue - 78) + 'deg) saturate(' + saturation + ')';
        ctx.drawImage(image, 0, 0, 128, 128);
        window.awe.tintIcon(c.toDataURL()).catch(() => {});
      } catch {}
    };
    image.src = '../../extension/128.png';
  }, 250);
  readerAppearance();
  const adjust = dark ? lum < 0.4 : lum > 0.115;
  root.style.setProperty('--active', adjust ? tone(0.36, dark ? 255 : 0) : accent);
  document
    .querySelectorAll('.swatch')
    .forEach((b) => b.classList.toggle('picked', b.dataset.color === accent));
  window.awe.appearance({ theme, accent });
}
for (const [name, color] of Object.entries({
  Lime: '#b6ff3b',
  Mint: '#79dfc6',
  Sky: '#86bdff',
  Lilac: '#b8a6ff',
  Peach: '#ffad77',
  Rose: '#ff97b7',
})) {
  const b = makeElement('button', 'swatch', '');
  b.title = name;
  b.dataset.color = color;
  b.setAttribute('aria-label', name);
  b.style.background = color;
  b.onclick = () => {
    $('#accent').value = color;
    appearance();
  };
  $('#palette').insertBefore(b, $('#palette label'));
}
let backgroundData = '';
const prefs = {
  readerTheme: 'default',
  readerColor: '#171719',
  readerBoundary: true,
  imageOpacity: 20,
  jellyStrength: 18,
  jellyMotion: true,
};
for (const [field, id] of Object.entries({
  readerTheme: 'reader-theme',
  readerColor: 'reader-color',
  readerBoundary: 'reader-boundary',
  imageOpacity: 'image-opacity',
  jellyStrength: 'jelly-strength',
  jellyMotion: 'jelly-motion',
})) {
  const node = $('#' + id);
  let value;
  try {
    value = JSON.parse(localStorage.getItem('awe-' + field));
  } catch {}
  if (value !== null && value !== undefined && typeof value === typeof prefs[field])
    prefs[field] = value;
  if (node.type === 'checkbox') node.checked = prefs[field];
  else node.value = prefs[field];
  node.oninput = () => {
    prefs[field] =
      node.type === 'checkbox'
        ? node.checked
        : node.type === 'range'
          ? node.valueAsNumber
          : node.value;
    localStorage.setItem('awe-' + field, JSON.stringify(prefs[field]));
    readerAppearance();
  };
}
function readerAppearance() {
  const root = document.documentElement;
  const base =
    prefs.readerTheme === 'custom' && /^#[a-f0-9]{6}$/i.test(prefs.readerColor)
      ? prefs.readerColor
      : prefs.readerTheme === 'tinted'
        ? 'color-mix(in srgb,var(--accent) 14%,var(--paper))'
        : 'var(--paper)';
  root.style.setProperty('--reader-base', base);
  let fore = 'var(--fg)';
  root.dataset.readerTone = root.dataset.theme;
  if (prefs.readerTheme === 'custom' && /^#[a-f0-9]{6}$/i.test(prefs.readerColor)) {
    const lum = prefs.readerColor
      .slice(1)
      .match(/../g)
      .reduce((sum, x, i) => {
        const v = parseInt(x, 16) / 255;
        return (
          sum +
          [0.2126, 0.7152, 0.0722][i] * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
        );
      }, 0);
    fore = lum > 0.179 ? '#111115' : '#fff';
    root.dataset.readerTone = lum > 0.179 ? 'light' : 'dark';
  }
  root.style.setProperty('--reader-fg', fore);
  root.style.setProperty(
    '--reader-image',
    backgroundData ? 'url("' + backgroundData + '")' : 'none',
  );
  root.style.setProperty('--reader-opacity', Math.min(65, Math.max(0, prefs.imageOpacity)) + '%');
  root.style.setProperty('--jelly-strength', Math.min(45, Math.max(5, prefs.jellyStrength)) + '%');
  root.dataset.boundary = prefs.readerBoundary ? 'on' : 'off';
  root.dataset.motion = prefs.jellyMotion ? 'on' : 'off';
  $('#reader-color').disabled = prefs.readerTheme !== 'custom';
  $('#remove-background').disabled = !backgroundData;
  $('#image-opacity').disabled = !backgroundData;
}
window.awe
  .getReaderBackground()
  .then((data) => {
    backgroundData = data || '';
    readerAppearance();
  })
  .catch(() => {});
$('#upload-background').onclick = async () => {
  try {
    const data = await window.awe.pickReaderBackground();
    if (data) {
      backgroundData = data;
      readerAppearance();
      $('#background-feedback').textContent = 'Image saved locally.';
    }
  } catch (e) {
    $('#background-feedback').textContent = e.message;
  }
};
$('#remove-background').onclick = async () => {
  try {
    await window.awe.removeReaderBackground();
    backgroundData = '';
    readerAppearance();
    $('#background-feedback').textContent = 'Image removed.';
  } catch (e) {
    $('#background-feedback').textContent = e.message;
  }
};
for (const el of [
  $('.sidebar'),
  $('#capture-form'),
  $('#top-search'),
  $('#capture-form .primary-button'),
]) {
  el.addEventListener(
    'pointermove',
    (e) => {
      if (!prefs.jellyMotion) return;
      const b = el.getBoundingClientRect();
      el.style.setProperty(
        '--glint-x',
        Math.max(0, Math.min(100, ((e.clientX - b.left) / b.width) * 100)) + '%',
      );
      el.style.setProperty(
        '--glint-y',
        Math.max(0, Math.min(100, ((e.clientY - b.top) / b.height) * 100)) + '%',
      );
    },
    { passive: true },
  );
  el.addEventListener('pointerleave', () => {
    el.style.removeProperty('--glint-x');
    el.style.removeProperty('--glint-y');
  });
}
system.addEventListener('change', appearance);
$('#theme').onchange = $('#accent').oninput = appearance;
appearance();

function highlight() {
  for (const code of document.querySelectorAll('#detail-content pre code')) {
    if (code.querySelector('[class*="hljs-"]')) continue;
    const tokens = code.textContent.split(
      /(\b(?:def|import|from|class|public|private|static|const|let|var|int|void|return|function|async|await|for|while|in|if|else|true|false|null|new|include|using|SELECT|WHERE|FROM)\b|"(?:[^"\\]|\\.)*"|'[^'\n]*'|\/\/[^\n]*)/g,
    );
    code.replaceChildren();
    tokens.forEach((part, i) =>
      code.append(
        i % 2
          ? makeElement('span', /^['"]/.test(part) ? 'hljs-string' : 'hljs-keyword', part)
          : part,
      ),
    );
  }
}

let sidebarCollapsed = localStorage.getItem('sidebarCollapsed') === 'true';
let sidebarWidth = Math.max(
  220,
  Math.min(560, Number(localStorage.getItem('sidebarWidth')) || 300),
);
function setSidebar(value) {
  sidebarCollapsed = value;
  $('.app-shell').classList.toggle('collapsed', value);
  $('#sidebar-open').hidden = !value;
  localStorage.setItem('sidebarCollapsed', String(value));
}
function setSidebarWidth(value) {
  sidebarWidth = Math.max(200, Math.min(Math.min(560, innerWidth - 180), value));
  $('.app-shell').style.setProperty('--sidebar-width', sidebarWidth + 'px');
  localStorage.setItem('sidebarWidth', String(sidebarWidth));
}
setSidebar(sidebarCollapsed);
setSidebarWidth(sidebarWidth);
$('#sidebar-close').onclick = () => setSidebar(true);
$('#sidebar-open').onclick = () => setSidebar(false);
let searchOrigin = 'all';
function toggleSearch(enabled) {
  $('#top-search').hidden = !enabled;
  $('#capture-form').hidden = enabled;
  $('.app-shell').classList.toggle('search-open', enabled);
  $('#global-search').classList.toggle('active', enabled);
  if (!enabled) $('#filter-menu').hidePopover();
}
function openSearch() {
  if (currentView !== 'search') {
    searchOrigin = currentView;
    setView('search');
  } else {
    setSidebar(false);
    $('#search').focus();
  }
}
function exitSearch() {
  setView(searchOrigin === 'search' ? 'all' : searchOrigin);
}
$('#global-search').onclick = () => ($('#top-search').hidden ? openSearch() : exitSearch());
$('#search-close').onclick = exitSearch;
const grip = $('#sidebar-grip');
grip.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  grip.setPointerCapture(e.pointerId);
  document.body.classList.add('resizing');
});
grip.addEventListener('pointermove', (e) => {
  if (grip.hasPointerCapture(e.pointerId)) setSidebarWidth(e.clientX);
});
grip.addEventListener('lostpointercapture', () => document.body.classList.remove('resizing'));
grip.addEventListener('keydown', (e) => {
  if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
    e.preventDefault();
    setSidebarWidth(sidebarWidth + (e.key === 'ArrowRight' ? 16 : -16));
  }
});
window.addEventListener('resize', () => {
  $('.app-shell').style.setProperty(
    '--sidebar-width',
    Math.min(sidebarWidth, Math.max(200, innerWidth - 180)) + 'px',
  );
});
function renderPin() {
  $('#pin').hidden = !!currentCapture?.deletedAt;
  $('#pin').classList.toggle('active', !!currentCapture?.pinned);
  $('#pin').title = currentCapture?.pinned ? 'Unpin item' : 'Pin item';
  $('#pin').setAttribute('aria-pressed', String(!!currentCapture?.pinned));
}
$('#pin').onclick = async () => {
  if (!currentCapture) return;
  currentCapture = await window.awe.setPinned(currentCapture.id, !currentCapture.pinned);
  renderPin();
  await loadCaptures();
};
$('#item-menu').addEventListener(
  'click',
  (e) => {
    if (e.target.closest('button')) $('#item-menu').hidePopover();
  },
  true,
);
$('#view-button').onclick = () => $('#view').showPopover();
$('.app-shell').classList.add('workspace');
loadCaptures();
