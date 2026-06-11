'use strict';

// Key-free unit smoke: extractHtml, validateHtml, system-prompt byte stability.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { extractHtml } = require('../src/generate/extractHtml');
const { validateHtml } = require('../src/generate/validate');
const { buildSystemBlocks } = require('../src/generate/systemPrompt');
const { loadDesignSystem } = require('../src/inspect/inspect');
const { packStandaloneHtml, unpackStandaloneHtml } = require('../src/lib/standaloneBundle');

let passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log(`ok   ${name}`); }
  catch (err) { console.error(`FAIL ${name}: ${err.message}`); process.exitCode = 1; }
}

const doc = '<!DOCTYPE html>\n<html><head></head><body><div>x</div><script>document.fonts.ready.then(()=>{requestAnimationFrame(()=>{window.__VISUAL_READY__=true;});});</script></body></html>';

check('extractHtml: fenced block', () => {
  assert.strictEqual(extractHtml('Here you go:\n```html\n' + doc + '\n```\nDone!'), doc);
});
check('extractHtml: raw document with prose around it', () => {
  assert.strictEqual(extractHtml('Sure!\n' + doc + '\nLet me know.'), doc);
});
check('extractHtml: garbage throws', () => {
  assert.throws(() => extractHtml('no markup here'));
});

const ds = loadDesignSystem('meridian-editorial');
assert(ds, 'meridian-editorial design system must exist (run the scan gate first)');

check('validateHtml: clean visual passes', () => {
  const html = fs.readFileSync(path.join(__dirname, 'fixtures', 'css-animation.html'), 'utf8');
  const v = validateHtml(html);
  assert.deepStrictEqual(v.violations, []);
});
check('validateHtml: creative runtime CDN file passes independent of design system', () => {
  const html = doc.replace('<head>', '<head><script src="https://cdn.jsdelivr.net/npm/gsap@3.12.5/dist/gsap.min.js"></script>');
  assert.deepStrictEqual(validateHtml(html).violations, []);
});
check('validateHtml: off-runtime CDN flagged', () => {
  const html = doc.replace('<head>', '<head><script src="https://cdn.jsdelivr.net/npm/lodash@4.17.21/lodash.min.js"></script>');
  const v = validateHtml(html);
  assert(v.violations.some((x) => x.includes('lodash')), JSON.stringify(v.violations));
});
check('validateHtml: Math.random flagged', () => {
  const html = doc.replace('<div>x</div>', '<div>x</div><script>const r = Math.random();</script>');
  const v = validateHtml(html);
  assert(v.violations.some((x) => x.includes('Math.random')), JSON.stringify(v.violations));
});
check('validateHtml: missing READY flagged', () => {
  const v = validateHtml('<!DOCTYPE html><html><body><p>hi</p></body></html>');
  assert(v.violations.some((x) => x.includes('__VISUAL_READY__')), JSON.stringify(v.violations));
});
check('validateHtml: model attribution and timer overlays flagged', () => {
  const html = doc.replace('<div>x</div>', '<div>drafted by Claude Sonnet 4.5 <span>FRM 0004</span></div>');
  const v = validateHtml(html);
  assert(v.violations.some((x) => x.includes('model attribution')), JSON.stringify(v.violations));
  assert(v.violations.some((x) => x.includes('Claude model')), JSON.stringify(v.violations));
  assert(v.violations.some((x) => x.includes('timer or frame counter')), JSON.stringify(v.violations));
});
check('validateHtml: empty lead spreadsheet body flagged', () => {
  const html = doc.replace('<div>x</div>', '<div class="sheet"><table><thead><tr><th>Name</th><th>Company</th><th>Status</th></tr></thead><tbody id="sheetBody"></tbody></table><p>5 rows loaded</p></div>');
  const v = validateHtml(html);
  assert(v.violations.some((x) => x.includes('empty static body')), JSON.stringify(v.violations));
});
check('validateHtml: empty source document card flagged', () => {
  const html = doc
    .replace('<head>', '<head><style>.md-line{opacity:0}</style>')
    .replace('<div>x</div>', '<div class="card"><b>source.md</b><div class="src-body"><div class="md-line"># Source</div><span>0 words</span></div></div>');
  const v = validateHtml(html);
  assert(v.violations.some((x) => x.includes('zero-word placeholder')), JSON.stringify(v.violations));
  assert(v.violations.some((x) => x.includes('empty shells')), JSON.stringify(v.violations));
});

check('systemPrompt: byte-stable across builds, cache breakpoint placed', () => {
  const a = buildSystemBlocks(ds);
  const b = buildSystemBlocks(ds);
  assert.strictEqual(a[0].text, b[0].text);
  assert.strictEqual(a[1].text, b[1].text);
  assert.deepStrictEqual(a[1].cache_control, { type: 'ephemeral' });
  assert(!a[0].cache_control, 'block 1 must not carry the breakpoint');
  assert(a[0].text.includes('CREATIVE RUNTIME LIBRARIES'), 'static rules must embed runtime libraries');
  assert(a[0].text.includes('gsap@3.12.5'), 'runtime library list must include GSAP');
  assert(a[1].text.includes('libraries.json (observed in references; metadata only, NOT an allowlist)'), 'bundle must frame libraries.json as metadata');
  assert(a[1].text.includes('--accent'), 'bundle must embed tokens.json css variables');
});

check('standalone bundle: packs source into non-readable gzip wrapper and unpacks it', () => {
  const source = '<!DOCTYPE html><html><head><title>x</title><style>body{color:#fff}</style></head><body><script>console.log("</script-safe>")</script></body></html>';
  const packed = packStandaloneHtml(source, { title: 'x' });
  assert(packed.includes('type="__bundler/manifest"'));
  assert(packed.includes('type="__bundler/template"'));
  assert(!packed.includes('body{color:#fff}'), 'source CSS should be compressed out of the wrapper');
  const unpacked = unpackStandaloneHtml(packed);
  assert.strictEqual(unpacked.bundled, true);
  assert.strictEqual(unpacked.html, source);
});

console.log(`\n${passed} checks passed${process.exitCode ? ' (with failures)' : ''}`);
