'use strict';

const assert = require('assert');
const { collectAttachments, buildUserContent, summarize } = require('../src/generate/attachments');

let passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log(`ok   ${name}`); }
  catch (err) { console.error(`FAIL ${name}: ${err.message}`); process.exitCode = 1; }
}

const fakeFile = (originalname, mimetype, content) => ({
  originalname, mimetype, size: Buffer.byteLength(content), buffer: Buffer.from(content),
});

check('collect: csv → text attachment', () => {
  const [a] = collectAttachments({ files: [fakeFile('data.csv', 'text/csv', 'a,b\n1,2')], body: {} });
  assert.strictEqual(a.type, 'text');
  assert.strictEqual(a.data, 'a,b\n1,2');
});

check('collect: png → base64 image attachment', () => {
  const [a] = collectAttachments({ files: [fakeFile('logo.png', 'image/png', '\x89PNG\r\n')], body: {} });
  assert.strictEqual(a.type, 'image');
  assert.strictEqual(a.mediaType, 'image/png');
  assert.strictEqual(Buffer.from(a.data, 'base64').toString(), '\x89PNG\r\n');
});

check('collect: pdf → document attachment', () => {
  const [a] = collectAttachments({ files: [fakeFile('report.pdf', 'application/pdf', '%PDF-1.4')], body: {} });
  assert.strictEqual(a.type, 'document');
  assert.strictEqual(a.mediaType, 'application/pdf');
});

check('collect: unsupported type throws', () => {
  assert.throws(() => collectAttachments({ files: [fakeFile('a.exe', 'application/octet-stream', 'MZ')], body: {} }), /unsupported/i);
});

check('collect: JSON inline { name, text }', () => {
  const [a] = collectAttachments({ files: [], body: { attachments: [{ name: 'n.txt', text: 'hello' }] } });
  assert.strictEqual(a.type, 'text');
  assert.strictEqual(a.data, 'hello');
});

check('collect: JSON inline string (multipart field) is parsed', () => {
  const out = collectAttachments({ files: [], body: { attachments: JSON.stringify([{ name: 'n.txt', text: 'x' }]) } });
  assert.strictEqual(out.length, 1);
});

check('buildUserContent: no attachments → plain string', () => {
  assert.strictEqual(buildUserContent('BRIEF', []), 'BRIEF');
});

check('buildUserContent: media first, then brief + text note', () => {
  const atts = [
    { name: 'logo.png', type: 'image', mediaType: 'image/png', data: 'AAAA' },
    { name: 'data.csv', type: 'text', mediaType: 'text/csv', data: 'a,b\n1,2' },
  ];
  const content = buildUserContent('BRIEF', atts);
  assert(Array.isArray(content));
  assert.strictEqual(content[0].type, 'image');
  assert.strictEqual(content[0].source.data, 'AAAA');
  const last = content[content.length - 1];
  assert.strictEqual(last.type, 'text');
  assert(last.text.startsWith('BRIEF'));
  assert(last.text.includes('ATTACHED FILE: data.csv'));
  assert(last.text.includes('a,b'));
});

check('buildUserContent: visual benchmark is craft reference, not source content', () => {
  const content = buildUserContent('BRIEF', [
    { name: 'ref.mp4 contact sheet', type: 'image', mediaType: 'image/jpeg', data: 'AAAA', role: 'visual_benchmark', note: 'Use for motion quality only.' },
  ]);
  assert(Array.isArray(content));
  assert.strictEqual(content[0].type, 'image');
  const last = content[content.length - 1];
  assert(last.text.includes('VISUAL QUALITY BENCHMARKS'));
  assert(last.text.includes('Use for motion quality only.'));
  assert(!last.text.includes('ATTACHED REFERENCE CONTENT'));
});

check('summarize: strips data, keeps metadata', () => {
  const s = summarize([{ name: 'x.png', type: 'image', mediaType: 'image/png', data: 'SECRET' }]);
  assert.deepStrictEqual(s, [{ name: 'x.png', type: 'image', mediaType: 'image/png' }]);
});

console.log(`\n${passed} checks passed${process.exitCode ? ' (with failures)' : ''}`);
