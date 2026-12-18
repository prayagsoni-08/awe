const { JSDOM } = require('jsdom'),
  fs = require('fs'),
  assert = require('node:assert/strict');
const page = new JSDOM(
  '<title>Google search</title><main><p>Compute <span class="katex"><span aria-hidden="true"><math><mfrac><mi>a</mi><mi>b</mi></mfrac></math></span><span aria-hidden="true">DUPLICATE</span></span> and <span data-latex="x^2+1" role="math"></span>.</p><p><mjx-container><svg viewBox="0 0 20 20" width="20" height="20"><path d="M0 0L10 20"/></svg></mjx-container><span data-citation-id="3">Citation chip</span>Keep <a href="https://example.org/">actual reference</a>.</p></main>',
  { url: 'https://www.google.com/search?q=math', runScripts: 'outside-only' },
);
const w = page.window;
w.TextEncoder = TextEncoder;
let listener;
w.chrome = { runtime: { onMessage: { addListener: (f) => (listener = f) } } };
w.eval(fs.readFileSync('extension/katex.min.js', 'utf8'));
w.eval(fs.readFileSync('extension/content.js', 'utf8'));
for (const mode of ['page', 'selection']) {
  if (mode === 'selection') w.getSelection().selectAllChildren(w.document.querySelector('main'));
  let result;
  listener({ type: 'extract', mode }, {}, (r) => (result = r));
  assert(result?.payload, result?.error);
  const html = result.payload.contentHtml;
  console.log(mode, html.slice(0, 260));
  assert(html.includes('<mfrac>'), html);
  assert(html.includes('<msup>'), html);
  assert(!html.includes('DUPLICATE'));
  assert(!html.includes('Citation chip'));
  assert(html.includes('actual reference'));
  assert(html.includes('data:image/svg+xml;base64,'));
  const resultDoc = new JSDOM(html).window.document;
  assert.equal(resultDoc.querySelectorAll('math').length, 2);
}
w.close();
console.log('MATH FIDELITY PASS');
