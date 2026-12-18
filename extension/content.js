(() => {
  if (window.__aweCaptureInstalled) return;
  window.__aweCaptureInstalled = true;

  const UI_ATTR = 'data-awe-ui';
  const MAX_CAPTURE_CHARS = 1500000;
  const MAX_HTML_CHARS = 2000000;
  const ALLOWED_TAGS = new Set([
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
    'source',
    'template',
    'noscript',
  ]);

  function platformName() {
    const host = location.hostname.toLowerCase();
    if (
      host.includes('chatgpt.com') ||
      host.includes('chat.openai.com') ||
      host.includes('openai.com')
    )
      return 'ChatGPT';
    if (host.includes('gemini.google.com')) return 'Gemini';
    if (host.includes('claude.ai')) return 'Claude';
    return 'Browser';
  }

  function safeLink(value) {
    if (!value) return '';
    try {
      const url = new URL(value, document.baseURI);
      return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
    } catch {
      return '';
    }
  }

  function safeClasses(value) {
    return String(value || '')
      .split(/\s+/)
      .filter((token) =>
        /^(language-[\w+-]+|lang-[\w+-]+|katex|katex-display|math-inline|math-display|hljs|hljs-[\w-]+)$/.test(
          token,
        ),
      )
      .join(' ');
  }

  // Keep semantic formatting, code, tables, links and MathML while excluding
  // scripts, site controls, event handlers, styles and other active content.
  function serializeSafeHTML(root, range = null) {
    const output = document.createElement('div');

    let budget = 1450000;
    const mathNS = 'http://www.w3.org/1998/Math/MathML';
    const selected = (n) => !range || range.intersectsNode(n);
    function image(parent, data, alt, kind, width) {
      if (!/^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,/i.test(data) || data.length > budget)
        return false;
      const img = document.createElement('img');
      img.src = data;
      img.alt = alt.slice(0, 1000);
      img.className = kind;
      if (Number.isFinite(width) && width > 0)
        img.setAttribute('width', String(Math.min(2400, Math.round(width))));
      parent.append(img);
      budget -= data.length;
      return true;
    }
    function capturePresentation(source, clean, tag, css) {
      if (!css || !source.isConnected || source.namespaceURI === mathNS) return;
      if (/monospace|courier|consolas/i.test(css.fontFamily) && !['pre', 'code'].includes(tag))
        clean.classList.add('awe-monospace');
      const presentation = {};
      const inline = [
        'span',
        'a',
        'b',
        'strong',
        'i',
        'em',
        'u',
        's',
        'sub',
        'sup',
        'code',
      ].includes(tag);
      const display = css.display;
      // The source uses divs/spans with CSS instead of semantic HTML. Preserve layout,
      // without copying arbitrary CSS, URLs, positioning or script-bearing attributes.
      if (
        /^(inline|block|inline-block|grid|inline-grid|flex|inline-flex|list-item|table|table-row|table-cell|table-row-group|table-header-group|table-footer-group)$/.test(
          display,
        )
      ) {
        const natural = inline ? 'inline' : 'block';
        if (
          display !== natural &&
          !['table', 'tr', 'td', 'th', 'tbody', 'thead', 'tfoot', 'li'].includes(tag)
        )
          presentation.display = display;
      }
      const safe = [
        'white-space',
        'text-align',
        'vertical-align',
        'font-weight',
        'font-style',
        'text-decoration-line',
        'text-decoration-style',
        'list-style-type',
        'flex-direction',
        'flex-wrap',
        'justify-content',
        'align-items',
        'grid-template-columns',
        'grid-template-rows',
        'grid-column',
        'grid-row',
        'gap',
        'row-gap',
        'column-gap',
        'border-top-width',
        'border-right-width',
        'border-bottom-width',
        'border-left-width',
        'border-top-style',
        'border-right-style',
        'border-bottom-style',
        'border-left-style',
        'border-radius',
        'padding-top',
        'padding-right',
        'padding-bottom',
        'padding-left',
        'margin-top',
        'margin-bottom',
      ];
      for (const name of safe) {
        const v = css.getPropertyValue(name);
        if (
          !v ||
          v.length > 300 ||
          !/^[\w\s#.,()%+\-\/]+$/.test(v) ||
          /url|var\(|calc\(|expression|javascript/i.test(v)
        )
          continue;
        // Skip normal defaults and large page gutters. Reader controls line width and type size.
        const side = /^border-(top|right|bottom|left)-(width|style)$/.exec(name);
        if (
          side &&
          (!(parseFloat(css.getPropertyValue('border-' + side[1] + '-width')) > 0) ||
            !/^(solid|dashed|dotted|double)$/.test(
              css.getPropertyValue('border-' + side[1] + '-style'),
            ))
        )
          continue;
        if (/^(0px|normal|none|auto|start|400|baseline|0)$/.test(v)) continue;
        if (['grid-template-columns', 'grid-template-rows'].includes(name) && !/grid/.test(display))
          continue;
        if (
          [
            'flex-direction',
            'flex-wrap',
            'justify-content',
            'align-items',
            'gap',
            'row-gap',
            'column-gap',
          ].includes(name) &&
          !/flex|grid/.test(display)
        )
          continue;
        if (name === 'list-style-type' && !['ul', 'ol', 'li'].includes(tag)) continue;
        if (name.startsWith('margin') && parseFloat(v) > 40) continue;
        if (name.startsWith('padding') && parseFloat(v) > 32) continue;
        if (name === 'text-decoration-line' && !/underline|line-through|overline/.test(v)) continue;
        if (
          name === 'text-decoration-style' &&
          !/underline|line-through|overline/.test(css.textDecorationLine)
        )
          continue;
        if (
          name === 'font-weight' &&
          (!/^(bold|[5-9]00)$/.test(v) ||
            (['b', 'strong', 'th'].includes(tag) && /^(bold|700)$/.test(v)))
        )
          continue;
        if (['p', 'li', 'div'].includes(tag) && name === 'white-space' && v === 'nowrap') continue;
        presentation[name] = v;
      }
      for (const side of ['top', 'right', 'bottom', 'left']) {
        const prefix = 'border-' + side;
        if (presentation[prefix + '-width'] && presentation[prefix + '-style']) {
          const color = css.getPropertyValue(prefix + '-color');
          if (/^rgba?\([\d.,\s]+\)$/.test(color)) presentation[prefix + '-color'] = color;
        }
      }
      // Preserve colored K-map cells and diagram labels, with their contrasting foreground.
      const bg = css.backgroundColor;
      if (
        bg &&
        bg !== 'transparent' &&
        bg !== 'rgba(0, 0, 0, 0)' &&
        (source !== root || ['th', 'td'].includes(tag) || /grid/.test(display))
      ) {
        if (/^rgba?\([\d.,\s]+\)$/.test(bg)) {
          presentation['background-color'] = bg;
          if (/^rgba?\([\d.,\s]+\)$/.test(css.color)) presentation.color = css.color;
        }
      }
      if (Object.keys(presentation).length)
        clean.setAttribute('data-awe-presentation', JSON.stringify(presentation));
    }
    function codeText(source, whole) {
      let value = '',
        previousRect = null,
        measured = 0;
      const whiteSpace = source.isConnected ? getComputedStyle(source).whiteSpace : '';
      const measureText = (node, start, end) => {
        if (!source.isConnected || measured++ > 4500 || start >= end) return;
        try {
          const r = document.createRange();
          r.setStart(node, start);
          r.setEnd(node, end);
          const rects = [...r.getClientRects()].filter((q) => q.height > 0 && q.width > 0);
          if (!rects.length) return;
          const first = rects[0],
            last = rects.at(-1);
          // A code editor may lay out independent line spans without text newlines.
          // Don't insert breaks for soft wrapping in pre-wrap/normal code.
          if (
            previousRect &&
            /^(pre|nowrap)$/.test(whiteSpace) &&
            first.top - previousRect.top > Math.max(4, previousRect.height * 0.65) &&
            first.left < previousRect.right + 2
          )
            lineBreak();
          previousRect = last;
        } catch {}
      };
      const lineBreak = () => {
        if (value && !value.endsWith('\n')) value += '\n';
      };
      function visit(node, top = false) {
        if (!whole && !selected(node)) return;
        if (node.nodeType === Node.TEXT_NODE) {
          const str = node.nodeValue || '';
          const start = range && !whole && node === range.startContainer ? range.startOffset : 0;
          const end = range && !whole && node === range.endContainer ? range.endOffset : str.length;
          measureText(node, start, end);
          value += str.slice(start, end);
          return;
        }
        if (
          node.nodeType !== Node.ELEMENT_NODE ||
          node.matches(excluded) ||
          node.hasAttribute(UI_ATTR)
        )
          return;
        const tag = node.localName;
        if (tag === 'br') {
          value += '\n';
          return;
        }
        const display = node.isConnected ? getComputedStyle(node).display : '';
        const lineMarker =
          node.hasAttribute('data-line') ||
          node.hasAttribute('data-line-number') ||
          [...node.classList].some((c) => /^(?:code-)?line(?:-number-?\d+)?$/.test(c));
        const inlineRow =
          /^inline-(block|flex|grid)$/.test(display) &&
          (node.style.width === '100%' ||
            node.classList.contains('w-full') ||
            node.getBoundingClientRect().width >= source.getBoundingClientRect().width * 0.9);
        const block =
          !top &&
          (lineMarker ||
            inlineRow ||
            /^(div|p|li)$/.test(tag) ||
            /^(block|flex|grid|list-item|table-row)$/.test(display));
        if (block) lineBreak();
        const before = value.length;
        for (const child of node.childNodes) visit(child);
        if (block && value.length > before) lineBreak();
        else if (block && value.length === before && (lineMarker || inlineRow)) value += '\n';
      }
      visit(source, true);
      return value.replace(/\r\n/g, '\n');
    }
    function appendSafe(source, parent, whole = false) {
      if (!whole && !selected(source)) return;
      if (source.nodeType === Node.TEXT_NODE) {
        let value = source.nodeValue || '';
        if (range && !whole) {
          const start = source === range.startContainer ? range.startOffset : 0;
          const end = source === range.endContainer ? range.endOffset : value.length;
          value = value.slice(start, end);
        }
        parent.appendChild(document.createTextNode(value));
        return;
      }
      if (source.nodeType !== Node.ELEMENT_NODE) return;

      let tag = source.tagName.toLowerCase();
      const css = source.isConnected ? getComputedStyle(source) : null;
      const display = css?.display || '';
      const role = source.getAttribute('role');
      if (source.namespaceURI !== mathNS) {
        if (role === 'list') tag = 'ul';
        else if (role === 'listitem') tag = 'li';
        else if (role === 'table' || role === 'grid') tag = 'table';
        else if (role === 'row') tag = 'tr';
        else if (role === 'cell' || role === 'gridcell') tag = 'td';
        else if (role === 'columnheader' || role === 'rowheader') tag = 'th';
        else if (role === 'rowgroup') tag = 'tbody';
        else if (role === 'heading')
          tag = 'h' + Math.max(1, Math.min(6, Number(source.getAttribute('aria-level')) || 2));
        else if (display === 'list-item') tag = 'li';
        else if (display === 'table' && !['table', 'tr', 'td', 'th'].includes(tag)) tag = 'table';
        else if (display === 'table-row') tag = 'tr';
        else if (display === 'table-cell' && tag !== 'th') tag = 'td';
        else if (display === 'table-row-group') tag = 'tbody';
        else if (display === 'table-header-group') tag = 'thead';
        else if (display === 'table-footer-group') tag = 'tfoot';
      }
      if (tag !== 'math' && source.matches(mathRoots)) {
        const embedded = source.getAttribute('data-mathml');
        const math =
          source.querySelector('math') ||
          (embedded && embedded.length < 30000
            ? new DOMParser().parseFromString(embedded, 'text/html').querySelector('math')
            : null);
        if (math) {
          appendSafe(math, parent, true);
          return;
        }
        const tex =
          source.getAttribute('data-latex') ||
          source.getAttribute('data-tex') ||
          source.getAttribute('data-math') ||
          source.getAttribute('data-equation') ||
          source.querySelector('script[type^="math/tex"],annotation[encoding="application/x-tex"]')
            ?.textContent;
        if (tex && tex.length < 4000 && typeof katex !== 'undefined') {
          try {
            const out = new DOMParser().parseFromString(
              katex.renderToString(tex, {
                output: 'mathml',
                throwOnError: true,
                trust: false,
                displayMode: source.matches('.math-display,.katex-display,[display=block]'),
              }),
              'text/html',
            );
            const math = out.querySelector('math');
            if (math) {
              appendSafe(math, parent, true);
              return;
            }
          } catch {}
        }
        const label =
          source.getAttribute('aria-label') ||
          source.getAttribute('alttext') ||
          source.querySelector('[aria-label]')?.getAttribute('aria-label');
        const svg = source.querySelector('svg');
        if (svg) {
          const data = mathSVG(svg, true);
          if (data && data.length < budget) {
            const img = document.createElement('img');
            img.src = data;
            img.alt = (label || tex || source.textContent || 'Equation').slice(0, 1000);
            img.className = 'math-image';
            budget -= data.length;
            parent.append(img);
            return;
          }
        }
        if (label || tex) {
          const span = document.createElement('span');
          span.textContent = label || tex;
          parent.append(span);
          return;
        }
      }
      if (
        tag !== 'math' &&
        source.namespaceURI !== 'http://www.w3.org/1998/Math/MathML' &&
        (source.matches(excluded) ||
          css?.display === 'none' ||
          css?.visibility === 'hidden' ||
          source.style?.display === 'none' ||
          source.style?.visibility === 'hidden')
      )
        return;

      if (source.hasAttribute(UI_ATTR)) return;
      if (tag === 'svg' || tag === 'canvas') {
        const bounds = source.getBoundingClientRect();
        // Tiny UI glyphs are not study diagrams.
        if (
          source.isConnected &&
          bounds.width > 0 &&
          bounds.height > 0 &&
          bounds.width <= 24 &&
          bounds.height <= 24
        )
          return;
        let data = '';
        try {
          if (tag === 'svg') data = mathSVG(source, false);
          else {
            // Composite transparent canvas pixels against the original site
            // background so black circuit traces remain legible in dark mode.
            const dst = document.createElement('canvas');
            dst.width = source.width;
            dst.height = source.height;
            const ctx = dst.getContext('2d');
            let node = source,
              bg = '#ffffff';
            while (node) {
              const c = getComputedStyle(node).backgroundColor;
              if (c && c !== 'transparent' && c !== 'rgba(0, 0, 0, 0)') {
                bg = c;
                break;
              }
              node = node.parentElement;
            }
            ctx.fillStyle = bg;
            ctx.fillRect(0, 0, dst.width, dst.height);
            ctx.drawImage(source, 0, 0);
            data = dst.toDataURL('image/png');
          }
        } catch {}
        const alt =
          source.getAttribute('aria-label') ||
          source.querySelector('title')?.textContent ||
          'Diagram';
        if (image(parent, data, alt, 'study-diagram', bounds.width)) return;
        const notice = document.createElement('p');
        notice.textContent =
          '[Diagram unavailable — use Visual selection to retain its appearance.]';
        parent.append(notice);
        return;
      }
      if (BLOCKED_TAGS.has(tag)) return;
      if (tag === 'pre') {
        const pre = document.createElement('pre'),
          code = document.createElement('code');
        const input =
          source.querySelectorAll('code').length === 1 ? source.querySelector('code') : source;
        const cls = safeClasses(input.getAttribute('class'));
        if (cls) code.className = cls;
        code.textContent = codeText(input, whole);
        if (code.textContent.trim()) {
          pre.append(code);
          parent.append(pre);
        }
        return;
      }

      if (tag === 'img') {
        const alt = (source.getAttribute('alt') || 'Image').slice(0, 300);
        let data = source.currentSrc || source.getAttribute('src') || '';
        if (/^data:image\/svg\+xml(?:;charset=[^;,]+)?,/i.test(data) && data.length < 600000) {
          try {
            const bytes = new TextEncoder().encode(
              decodeURIComponent(data.slice(data.indexOf(',') + 1)),
            );
            let binary = '';
            for (let i = 0; i < bytes.length; i += 8192)
              binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
            data = 'data:image/svg+xml;base64,' + btoa(binary);
          } catch {}
        }
        if (!/^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,/i.test(data)) {
          try {
            const canvas = document.createElement('canvas');
            const scale = Math.min(1, 2400 / Math.max(source.naturalWidth, source.naturalHeight));
            canvas.width = source.naturalWidth * scale;
            canvas.height = source.naturalHeight * scale;
            if (canvas.width && canvas.height) {
              canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
              data = canvas.toDataURL('image/png');
            }
          } catch {}
        }
        const displayWidth = source.getBoundingClientRect().width;
        // Do not enlarge low-resolution raster content to fill a wide reader.
        const width = /^data:image\/svg\+xml;base64,/i.test(data)
          ? displayWidth
          : Math.min(displayWidth, source.naturalWidth || displayWidth);
        if (image(parent, data, alt, 'study-image', width)) return;
        const href = safeLink(source.currentSrc || source.getAttribute('src') || '');
        const placeholder = document.createElement(href ? 'a' : 'span');
        if (href) placeholder.setAttribute('href', href);
        placeholder.textContent = `[Image: ${alt}]`;
        parent.appendChild(placeholder);
        return;
      }

      if (!ALLOWED_TAGS.has(tag)) {
        if (
          ['block', 'flex', 'grid', 'inline-flex', 'inline-grid', 'inline-block'].includes(display)
        )
          tag = display.startsWith('inline') ? 'span' : 'div';
        else {
          for (const child of source.childNodes) appendSafe(child, parent, whole);
          return;
        }
      }

      const clean =
        tag === 'math' || source.namespaceURI === 'http://www.w3.org/1998/Math/MathML'
          ? document.createElementNS('http://www.w3.org/1998/Math/MathML', tag)
          : document.createElement(tag);
      if (tag === 'math' && source.closest('.katex-display,.math-display,[display=block]'))
        clean.setAttribute('display', 'block');
      if (tag === 'ol' && source.hasAttribute('start')) clean.start = source.start;
      if (tag === 'a') {
        const href = safeLink(source.getAttribute('href') || '');
        if (href) clean.setAttribute('href', href);
        const title = source.getAttribute('title');
        if (title) clean.setAttribute('title', title.slice(0, 300));
      }
      if (tag === 'th' || tag === 'td') {
        for (const attr of ['colspan', 'rowspan']) {
          const value = Number(source.getAttribute(attr));
          if (Number.isInteger(value) && value > 0 && value <= 20)
            clean.setAttribute(attr, String(value));
        }
        if (
          tag === 'th' &&
          ['row', 'col', 'rowgroup', 'colgroup'].includes(source.getAttribute('scope'))
        ) {
          clean.setAttribute('scope', source.getAttribute('scope'));
        }
      }
      if (tag === 'code' || tag === 'pre' || tag === 'span' || tag === 'div') {
        const classes = safeClasses(source.getAttribute('class'));
        if (classes) clean.setAttribute('class', classes);
      }
      if (tag === 'annotation') {
        const encoding = source.getAttribute('encoding');
        if (encoding === 'application/x-tex' || encoding === 'MathML-Content')
          clean.setAttribute('encoding', encoding);
      }
      if (tag.startsWith('m') || tag === 'math' || tag === 'mfenced' || tag === 'semantics') {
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
      if (tag === 'math') clean.setAttribute('xmlns', 'http://www.w3.org/1998/Math/MathML');
      capturePresentation(source, clean, tag, css);
      for (const child of source.childNodes) appendSafe(child, clean, whole || tag === 'math');
      if (
        ['li', 'div', 'span', 'p', 'ul', 'ol'].includes(tag) &&
        !clean.textContent.trim() &&
        !clean.querySelector('img,math,br,hr,table')
      )
        return;
      parent.appendChild(clean);
    }

    appendSafe(root, output);
    return output.innerHTML;
  }

  function isLikelyUserMessage(node) {
    const role = (
      node.getAttribute('data-message-author-role') ||
      node.getAttribute('data-role') ||
      ''
    ).toLowerCase();
    const testId = (node.getAttribute('data-testid') || '').toLowerCase();
    const classText = typeof node.className === 'string' ? node.className.toLowerCase() : '';
    return (
      role === 'user' ||
      role === 'human' ||
      testId.includes('user-message') ||
      classText.includes('human-message')
    );
  }

  function getAssistantNodes() {
    const host = location.hostname.toLowerCase();
    let selectors = [];
    if (host.includes('chatgpt.com') || host.includes('chat.openai.com')) {
      selectors = ['[data-message-author-role="assistant"]'];
    } else if (host.includes('gemini.google.com')) {
      selectors = ['model-response', '[data-test-id="model-response"]', '.model-response-text'];
    } else if (host.includes('claude.ai')) {
      selectors = ['.font-claude-response', '[data-testid="assistant-message"]'];
    }

    const found = new Set();
    for (const selector of selectors) {
      document.querySelectorAll(selector).forEach((node) => {
        if (
          !(node instanceof HTMLElement) ||
          node.closest(`[${UI_ATTR}]`) ||
          isLikelyUserMessage(node)
        )
          return;
        if (node.hidden) return;

        found.add(node);
      });
    }
    return [...found].filter(
      (node) => ![...found].some((other) => other !== node && other.contains(node)),
    );
  }

  const mathRoots =
    '.katex,.katex-display,mjx-container,mjx-math,.MathJax,.MathJax_Display,.math-inline,.math-display,.math.notranslate,math-render,[role="math"],[data-latex],[data-tex],[data-math],[data-mathml],[data-equation]';
  function mathSVG(svg, equation = false) {
    const tags = new Set([
      'svg',
      'g',
      'path',
      'rect',
      'line',
      'circle',
      'ellipse',
      'polygon',
      'polyline',
      'text',
      'tspan',
      'defs',
      'use',
      'symbol',
      'marker',
      'title',
      'desc',
      'linearGradient',
      'radialGradient',
      'stop',
      'clipPath',
      'pattern',
    ]);
    const attrs = new Set([
      'viewBox',
      'd',
      'x',
      'y',
      'x1',
      'x2',
      'y1',
      'y2',
      'width',
      'height',
      'rx',
      'ry',
      'cx',
      'cy',
      'r',
      'points',
      'transform',
      'fill',
      'stroke',
      'stroke-width',
      'font-size',
      'text-anchor',
      'id',
      'preserveAspectRatio',
      'stroke-linecap',
      'stroke-linejoin',
      'stroke-dasharray',
      'stroke-opacity',
      'fill-opacity',
      'opacity',
      'font-family',
      'font-weight',
      'dominant-baseline',
      'marker-start',
      'marker-end',
      'marker-mid',
      'markerWidth',
      'markerHeight',
      'refX',
      'refY',
      'orient',
      'markerUnits',
      'clip-path',
      'offset',
      'stop-color',
      'stop-opacity',
      'gradientUnits',
      'gradientTransform',
    ]);
    const ns = 'http://www.w3.org/2000/svg';
    let count = 0;
    function clone(n, depth = 0) {
      if (depth > 30 || ++count > 12000 || !tags.has(n.localName)) return null;
      const c = document.createElementNS(ns, n.localName);
      for (const a of n.attributes)
        if (
          attrs.has(a.name) &&
          a.value.length < 100000 &&
          !/javascript:|https?:/i.test(a.value) &&
          (!/url\(/i.test(a.value) || /^url\(#[\w:.-]+\)$/.test(a.value))
        )
          c.setAttribute(a.name, a.value);
      if (n.isConnected && !equation) {
        const css = getComputedStyle(n);
        for (const prop of [
          'fill',
          'stroke',
          'stroke-width',
          'stroke-linejoin',
          'stroke-linecap',
          'stroke-dasharray',
          'opacity',
          'font-size',
          'font-weight',
          'font-family',
          'color',
          'text-anchor',
          'stop-color',
        ]) {
          const v = css.getPropertyValue(prop);
          if (v && /^[\w\s#.,()%+\-]+$/.test(v) && !/url|var\(/i.test(v)) c.setAttribute(prop, v);
        }
      }
      if (n.localName === 'use') {
        const ref = n.getAttribute('href') || n.getAttribute('xlink:href') || '';
        if (ref.startsWith('#')) {
          const found =
            [...svg.querySelectorAll('[id]')].find((t) => t.id === ref.slice(1)) ||
            document.getElementById(ref.slice(1));
          if (found && found !== n) {
            const g = document.createElementNS(ns, 'g');
            const x = Number(n.getAttribute('x') || 0),
              y = Number(n.getAttribute('y') || 0);
            g.setAttribute(
              'transform',
              (n.getAttribute('transform') || '') +
                ' translate(' +
                (Number.isFinite(x) ? x : 0) +
                ' ' +
                (Number.isFinite(y) ? y : 0) +
                ')',
            );
            const child = clone(found, depth + 1);
            if (child) g.append(child);
            return g;
          }
        }
        return null;
      }
      for (const child of n.childNodes) {
        if (child.nodeType === 3 && ['text', 'tspan', 'title', 'desc'].includes(n.localName))
          c.append(child.textContent);
        else if (child.nodeType === 1) {
          const item = clone(child, depth + 1);
          if (item) c.append(item);
        }
      }
      return c;
    }
    const result = clone(svg);
    if (
      !result ||
      !result.childElementCount ||
      !result.querySelector('path,rect,line,text,polygon,polyline,circle,ellipse')
    )
      return '';
    if (equation) {
      result.setAttribute('color', '#18181b');
      result.setAttribute('fill', '#18181b');
    } else
      result.setAttribute(
        'color',
        svg.isConnected ? getComputedStyle(svg).color || '#18181b' : '#18181b',
      );
    const bounds = svg.getBoundingClientRect?.();
    if (bounds?.width && bounds?.height) {
      result.setAttribute('width', Math.ceil(bounds.width));
      result.setAttribute('height', Math.ceil(bounds.height));
      if (!result.hasAttribute('viewBox'))
        result.setAttribute('viewBox', '0 0 ' + bounds.width + ' ' + bounds.height);
    }
    if (!equation && svg.isConnected) {
      let ancestor = svg,
        bg = '';
      while (ancestor) {
        const c = getComputedStyle(ancestor).backgroundColor;
        if (
          c &&
          c !== 'transparent' &&
          c !== 'rgba(0, 0, 0, 0)' &&
          /^rgba?\([\d.,\s]+\)$/.test(c)
        ) {
          bg = c;
          break;
        }
        ancestor = ancestor.parentElement;
      }
      // Preserve contrast for strokes and labels from dark/light websites.
      if (!bg) bg = '#ffffff';
      const background = document.createElementNS(ns, 'rect');
      const vb = (result.getAttribute('viewBox') || '').split(/[ ,]+/).map(Number);
      if (vb.length === 4 && vb.every(Number.isFinite)) {
        ['x', 'y', 'width', 'height'].forEach((a, i) => background.setAttribute(a, String(vb[i])));
      } else {
        background.setAttribute('width', '100%');
        background.setAttribute('height', '100%');
      }
      background.setAttribute('fill', bg);
      result.insertBefore(background, result.firstChild);
    }
    const bytes = new TextEncoder().encode(new XMLSerializer().serializeToString(result));
    if (bytes.length > 500000) return '';
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return 'data:image/svg+xml;base64,' + btoa(binary);
  }
  const privateArea =
    'form,input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox],[autocomplete],[data-private],[inert],[hidden]';
  const excluded =
    privateArea +
    ',nav,aside,footer,[role=navigation],[role=toolbar],[role=dialog],[role=button],[role=banner],.account-menu,.user-menu,[data-awe-ui],[data-citation-id],[data-citation-index],[data-citation],[aria-label^="Sources:"],[aria-label="Sources"],[aria-label="Source links"]';
  let target;
  document.addEventListener(
    'contextmenu',
    (event) => {
      target = event.target;
    },
    true,
  );

  function capture(mode, context) {
    const selection = getSelection();
    const anchor = selection.anchorNode;
    const point = context ? target : selection.isCollapsed ? null : anchor?.parentElement;
    let root, selectedRange;
    if (mode === 'selection') {
      if (
        !selection.rangeCount ||
        selection.isCollapsed ||
        document.activeElement?.closest(privateArea)
      )
        throw Error('Select text outside editable fields first.');
      const range = selection.getRangeAt(0);
      const ancestor = range.commonAncestorContainer;
      const el = ancestor.nodeType === 1 ? ancestor : ancestor.parentElement;
      if (
        el.closest(privateArea) ||
        [
          ...el.querySelectorAll('input,textarea,select,[contenteditable=true],[data-private]'),
        ].some((x) => range.intersectsNode(x))
      )
        throw Error('Select content outside private or editable areas.');
      const math = el.closest(mathRoots + ',math');
      // Read the live tree, including computed display and SVG/canvas content.
      // Range intersections trim boundary text rather than cloning away CSS context.
      root = math || el.closest('pre') || el;
      selectedRange = math ? null : range;
      if (!math && el.closest('table,[role=table],[role=grid]'))
        root = el.closest('table,[role=table],[role=grid]');
    } else if (mode === 'answer') {
      const nodes = getAssistantNodes();
      root = nodes.find((n) => n.contains(point)) || (!context && nodes.at(-1));
      if (!root) throw Error('No answer found. Select the text instead.');
    } else if (mode === 'section') {
      root = target?.closest('section,article,[role=region],main,pre,blockquote');
      if (!root) throw Error('No section found. Select text instead.');
    } else {
      if (platformName() !== 'Browser')
        throw Error('Use Save answer or select text on chat pages.');
      const articles = document.querySelectorAll('article');
      root =
        (articles.length === 1 && articles[0]) ||
        document.querySelector('main,[role=main],#content,.post-content') ||
        document.body;
      if (root === document.body && !root.querySelector('p,pre,h1,h2,ul,ol,table'))
        throw Error('No article found. Select the part you want.');
    }
    if (!root || root.closest(privateArea)) throw Error('No readable content here.');
    const contentHtml = serializeSafeHTML(root, selectedRange);
    if (contentHtml.length > MAX_HTML_CHARS)
      throw Error('Page too large. Select a smaller section.');
    const tmp = document.createElement('div');
    tmp.innerHTML = contentHtml;
    tmp.querySelectorAll('math').forEach((n) => {
      const tex = n.querySelector('annotation[encoding="application/x-tex"]')?.textContent;
      if (tex) n.replaceWith(' ' + tex + ' ');
    });
    tmp.querySelectorAll('annotation').forEach((n) => n.remove());
    tmp.querySelectorAll('img').forEach((n) => n.replaceWith(n.alt));
    tmp
      .querySelectorAll('p,div,br,li,tr,pre,h1,h2,h3,h4,h5,h6,figure,figcaption,dt,dd')
      .forEach((n) => n.after('\n'));
    tmp.querySelectorAll('td,th').forEach((n) => n.after('\t'));
    const content = tmp.textContent.trim();
    if (!content) throw Error('No readable text. Try selecting text or taking a screenshot.');
    if (content.length > MAX_CAPTURE_CHARS) throw Error('Select a smaller section.');
    return {
      content,
      contentHtml,
      title: mode === 'page' ? document.title : content.split('\n')[0].slice(0, 100),
      sourceUrl: location.href,
      sourceTitle: document.title,
      sourcePlatform:
        platformName() === 'Browser' ? location.hostname || 'Local file' : platformName(),
      tags: [mode],
      kind: 'text',
    };
  }

  let visualRange, visualTimer;
  function restoreVisualSelection() {
    clearTimeout(visualTimer);
    if (visualRange && getSelection().isCollapsed) {
      try {
        getSelection().addRange(visualRange);
      } catch {}
    }
    visualRange = null;
  }
  async function prepareVisual() {
    if (window.top !== window)
      throw Error(
        'Visual capture works on the top-level page. Use the desktop screenshot tool for frames.',
      );
    const sel = getSelection();
    if (!sel.rangeCount || sel.isCollapsed) throw Error('Select the visible content first.');
    const range = sel.getRangeAt(0);
    const ancestor = range.commonAncestorContainer;
    const el = ancestor.nodeType === 1 ? ancestor : ancestor.parentElement;
    if (
      el.closest(privateArea) ||
      [...el.querySelectorAll('input,textarea,select,[contenteditable=true],[data-private]')].some(
        (n) => range.intersectsNode(n),
      )
    )
      throw Error('Select content outside private fields.');
    const rect = range.getBoundingClientRect();
    if (
      !rect.width ||
      !rect.height ||
      rect.left < 0 ||
      rect.top < 0 ||
      rect.right > innerWidth ||
      rect.bottom > innerHeight
    )
      throw Error(
        'The whole selection must be visible. Select a smaller part or use desktop region capture.',
      );
    let payload;
    try {
      payload = capture('selection', false);
    } catch {
      payload = {
        content: sel.toString().trim() || 'Visual study capture',
        title: 'Visual study capture',
        sourceUrl: location.href,
        sourceTitle: document.title,
        sourcePlatform: platformName(),
        kind: 'text',
      };
    }
    const bounds = {
      x: Math.max(0, Math.floor(rect.left) - 3),
      y: Math.max(0, Math.floor(rect.top) - 3),
      right: Math.min(innerWidth, Math.ceil(rect.right) + 3),
      bottom: Math.min(innerHeight, Math.ceil(rect.bottom) + 3),
      vw: innerWidth,
      vh: innerHeight,
    };
    dismiss();
    visualRange = range.cloneRange();
    sel.removeAllRanges();
    visualTimer = setTimeout(restoreVisualSelection, 5000);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return { payload, bounds };
  }
  chrome.runtime.onMessage.addListener((msg, _, reply) => {
    if (msg.type === 'visual-prepare') {
      prepareVisual().then(reply, (e) => reply({ error: e.message }));
      return true;
    }
    if (msg.type === 'visual-restore') {
      restoreVisualSelection();
      reply({ ok: true });
      return;
    }
    if (msg.type === 'extract') {
      try {
        reply({ payload: capture(msg.mode, msg.context) });
      } catch (e) {
        reply({ error: e.message });
      }
    }
    if (msg.type === 'notice') {
      const host = document.createElement('div');
      host.setAttribute(UI_ATTR, '');
      host.style.cssText =
        'all:initial!important;position:fixed!important;right:18px!important;bottom:18px!important;z-index:2147483647!important;pointer-events:none!important';
      const pill = document.createElement('span');
      pill.style.cssText =
        'display:block;font:600 13px system-ui;background:#202124;color:white;border-radius:40px;padding:12px 18px;box-shadow:0 4px 16px #0003';
      pill.style.borderLeft = '6px solid ' + (msg.accent || '#79dfc6');
      pill.textContent = 'awe · ' + msg.text;
      host.attachShadow({ mode: 'closed' }).append(pill);
      document.documentElement.append(host);
      setTimeout(() => host.remove(), 2700);
    }
  });
  // Keep the web page layout untouched. Only the extension receives the selected text on click.
  let floating, pending;
  function dismiss() {
    clearTimeout(pending);
    floating?.remove();
    floating = null;
  }
  let prefs = {};
  chrome.storage?.local.get('selectionButton').then((data) => {
    prefs = data.selectionButton || {};
  });
  chrome.storage?.onChanged?.addListener((changes, area) => {
    if (area === 'local' && changes.selectionButton) {
      prefs = changes.selectionButton.newValue || {};
      dismiss();
    }
  });
  function positionButton() {
    dismiss();
    const sel = getSelection();
    if (
      prefs.enabled === false ||
      !sel?.rangeCount ||
      sel.isCollapsed ||
      !chrome.runtime.id ||
      document.activeElement?.closest(privateArea) ||
      sel.anchorNode?.parentElement?.closest(privateArea) ||
      sel.focusNode?.parentElement?.closest(privateArea)
    )
      return;
    const range = sel.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    if (!rect.width || rect.bottom < 0 || rect.top > innerHeight) return;
    const host = document.createElement('div');
    host.setAttribute(UI_ATTR, '');
    host.style.cssText =
      'all:initial!important;position:fixed!important;z-index:2147483647!important;display:block!important;width:max-content!important';
    const btn = document.createElement('button');
    const color = /^#[a-f0-9]{6}$/i.test(prefs.color) ? prefs.color : '#79dfc6';
    const lum = color
      .slice(1)
      .match(/../g)
      .reduce((s, x, i) => {
        const v = parseInt(x, 16) / 255;
        return (
          s +
          [0.2126, 0.7152, 0.0722][i] * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
        );
      }, 0);
    btn.style.cssText =
      'all:initial;display:block;box-sizing:border-box;max-width:90vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:600 13px system-ui;cursor:pointer;border:1px solid #8886;padding:6px 11px;border-radius:9px;box-shadow:0 3px 12px #0004';
    btn.style.backgroundColor = color;
    btn.style.color = lum > 0.179 ? 'black' : 'white';
    btn.textContent = prefs.label?.trim().slice(0, 32) || 'Save to awe';
    btn.onmousedown = (e) => e.preventDefault();
    btn.onclick = async (e) => {
      if (!e.isTrusted) return;
      e.stopPropagation();
      dismiss();
      await chrome.runtime.sendMessage({ type: 'selected' }).catch(() => {});
    };
    host.attachShadow({ mode: 'closed' }).append(btn);
    document.documentElement.append(host);
    floating = host;
    const w = host.offsetWidth,
      h = host.offsetHeight;
    const x = Math.max(5, Math.min(innerWidth - w - 6, rect.left + (rect.width - w) / 2));
    let y = rect.top > h + 10 ? rect.top - h - 7 : rect.bottom + 7;
    // Avoid the website's own selection menu when it occupies the same space.
    const below = document.elementFromPoint(x + w / 2, y + h / 2);
    if (
      below?.closest('button,[role=toolbar],[role=menu], [role=button]') &&
      rect.bottom + h + 10 < innerHeight
    )
      y = rect.bottom + 7;
    host.style.setProperty('left', x + 'px', 'important');
    host.style.setProperty(
      'top',
      Math.max(4, Math.min(innerHeight - h - 5, y)) + 'px',
      'important',
    );
  }
  document.addEventListener('selectionchange', () => {
    dismiss();
    pending = setTimeout(positionButton, 260);
  });
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') dismiss();
    },
    true,
  );
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (e.target !== floating) dismiss();
    },
    true,
  );
  document.addEventListener('scroll', dismiss, true);
  window.addEventListener('resize', dismiss);
})();
