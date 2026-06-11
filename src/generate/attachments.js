'use strict';

const path = require('path');

// Files the user pastes/attaches become reference CONTENT for the generation:
// images via vision, PDFs as document blocks, data/text inline. The model uses
// them as the source for the visual (chart these numbers, summarize this doc,
// match this layout) — it does not link to them at runtime.

const MAX_FILES = 6;
const MAX_BYTES = 15 * 1024 * 1024;
const MAX_TEXT_CHARS = 200000;

const IMAGE_MIME = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
const IMAGE_EXT = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
const TEXT_EXT = new Set(['.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.html', '.htm', '.svg', '.xml', '.yaml', '.yml', '.js', '.css']);

function classify(name, mimetype) {
  const ext = path.extname(name || '').toLowerCase();
  if (IMAGE_MIME.has(mimetype)) return { type: 'image', mediaType: mimetype };
  if (IMAGE_EXT[ext]) return { type: 'image', mediaType: IMAGE_EXT[ext] };
  if (mimetype === 'application/pdf' || ext === '.pdf') return { type: 'document', mediaType: 'application/pdf' };
  if ((mimetype && mimetype.startsWith('text/')) || mimetype === 'application/json' || mimetype === 'image/svg+xml' || TEXT_EXT.has(ext)) {
    return { type: 'text', mediaType: mimetype || 'text/plain' };
  }
  return null;
}

function unsupported(name) {
  return new Error(`unsupported attachment "${name}". Supported: PNG/JPEG/GIF/WebP images, PDF, and text/data files (CSV, JSON, TXT, MD, SVG, HTML). For Office docs, export to PDF or CSV first.`);
}

function fromMulterFile(file) {
  const c = classify(file.originalname, file.mimetype);
  if (!c) throw unsupported(file.originalname);
  if (file.size > MAX_BYTES) throw new Error(`"${file.originalname}" exceeds the ${MAX_BYTES / 1024 / 1024}MB limit`);
  return c.type === 'text'
    ? { name: file.originalname, type: 'text', mediaType: c.mediaType, data: file.buffer.toString('utf8') }
    : { name: file.originalname, type: c.type, mediaType: c.mediaType, data: file.buffer.toString('base64') };
}

// JSON inline attachment: { name, text } OR { name, media_type, data_base64 }
function fromJsonAttachment(a) {
  if (typeof a.text === 'string') {
    return { name: a.name || 'note.txt', type: 'text', mediaType: 'text/plain', data: a.text };
  }
  const b64 = a.data_base64 || a.data;
  if (!b64) throw new Error('inline attachment needs `text` or `data_base64`');
  const c = classify(a.name, a.media_type);
  if (!c) throw unsupported(a.name || a.media_type || 'attachment');
  if (c.type === 'text') {
    return { name: a.name || 'file.txt', type: 'text', mediaType: c.mediaType, data: Buffer.from(b64, 'base64').toString('utf8') };
  }
  return { name: a.name || 'file', type: c.type, mediaType: c.mediaType, data: b64 };
}

// Merge multipart files (req.files) and any JSON `attachments` array.
function collectAttachments(req) {
  const out = [];
  for (const f of req.files || []) out.push(fromMulterFile(f));
  let inline = req.body && req.body.attachments;
  if (typeof inline === 'string') { try { inline = JSON.parse(inline); } catch { inline = null; } }
  if (Array.isArray(inline)) for (const a of inline) out.push(fromJsonAttachment(a));
  if (out.length > MAX_FILES) throw new Error(`too many attachments (max ${MAX_FILES})`);
  return out;
}

// Build the user-message content: media blocks first (so the text can refer to
// them), then the brief with any text/data files appended.
function buildUserContent(brief, attachments = []) {
  if (!attachments.length) return brief;
  const media = [];
  const benchmarkNotes = [];
  const sourceNotes = [];
  for (const a of attachments) {
    if (a.type === 'image') {
      media.push({ type: 'image', source: { type: 'base64', media_type: a.mediaType, data: a.data } });
      if (a.role === 'visual_benchmark') {
        benchmarkNotes.push(`--- VISUAL BENCHMARK: ${a.name} ---\n${a.note || 'Use this image only as a quality/composition reference.'}`);
      }
    } else if (a.type === 'document') {
      media.push({ type: 'document', source: { type: 'base64', media_type: a.mediaType, data: a.data } });
    } else {
      sourceNotes.push(`--- ATTACHED FILE: ${a.name} ---\n${a.data.slice(0, MAX_TEXT_CHARS)}`);
    }
  }
  const textParts = [brief];
  if (benchmarkNotes.length) {
    textParts.push('', 'VISUAL QUALITY BENCHMARKS (use for craft, pacing, composition, and motion quality; do not copy content unless requested):', ...benchmarkNotes);
  }
  if (sourceNotes.length) {
    textParts.push('', 'ATTACHED REFERENCE CONTENT (use as the source for the visual where relevant):', ...sourceNotes);
  }
  return [...media, { type: 'text', text: textParts.join('\n') }];
}

function summarize(attachments) {
  return attachments.map((a) => {
    const summary = { name: a.name, type: a.type, mediaType: a.mediaType };
    if (a.role) summary.role = a.role;
    return summary;
  });
}

module.exports = { collectAttachments, buildUserContent, summarize, MAX_FILES, MAX_BYTES };
