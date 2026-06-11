'use strict';

const crypto = require('crypto');
const zlib = require('zlib');

const TEMPLATE_PREFIX = '__design_forge_template__:';

function safeScriptJson(value) {
  return JSON.stringify(value)
    .replace(/<\//g, '<\\/')
    .replace(/<!--/g, '<\\!--');
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function extractTypedScript(html, type) {
  const escapedType = type.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`<script\\b[^>]*type=["']${escapedType}["'][^>]*>([\\s\\S]*?)<\\/script>`, 'i');
  const match = html.match(re);
  return match ? match[1].trim() : null;
}

function decodeManifestEntry(entry) {
  if (!entry || typeof entry.data !== 'string') return null;
  let bytes = Buffer.from(entry.data, 'base64');
  if (entry.compressed) bytes = zlib.gunzipSync(bytes);
  return bytes;
}

function isTextMime(mime = '') {
  return /^text\//i.test(mime) || /(?:javascript|json|xml|css)$/i.test(mime);
}

function looksLikeVendorRuntime(text) {
  return (
    /react(?:-dom)?\.development\.js/i.test(text) ||
    /@babel\/standalone|babel\.min\.js/i.test(text) ||
    /regeneratorRuntime/i.test(text)
  );
}

function decodeTextAssets(manifest, maxTotalBytes = 300000) {
  const assets = [];
  let used = 0;
  for (const [id, entry] of Object.entries(manifest || {})) {
    if (!isTextMime(entry.mime)) continue;
    let bytes;
    try {
      bytes = decodeManifestEntry(entry);
    } catch {
      continue;
    }
    if (!bytes || !bytes.length) continue;
    const text = bytes.toString('utf8');
    if (looksLikeVendorRuntime(text)) continue;
    if (used + text.length > maxTotalBytes) continue;
    assets.push({ id, mime: entry.mime, text });
    used += text.length;
  }
  return assets;
}

function parseManifest(html) {
  const text = extractTypedScript(html, '__bundler/manifest');
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function unpackStandaloneHtml(html, opts = {}) {
  const manifest = parseManifest(html);
  const templateText = extractTypedScript(html, '__bundler/template');
  if (!manifest || !templateText) {
    return { html, bundled: false, textAssets: [] };
  }

  let template;
  try {
    template = JSON.parse(templateText);
  } catch {
    return { html, bundled: false, textAssets: [] };
  }

  if (typeof template === 'string' && template.startsWith(TEMPLATE_PREFIX)) {
    const id = template.slice(TEMPLATE_PREFIX.length);
    const entry = manifest[id];
    try {
      const bytes = decodeManifestEntry(entry);
      if (bytes) template = bytes.toString('utf8');
    } catch {
      return { html, bundled: true, textAssets: [] };
    }
  }

  return {
    html: typeof template === 'string' ? template : html,
    bundled: true,
    textAssets: opts.includeTextAssets ? decodeTextAssets(manifest, opts.maxTextAssetBytes) : [],
  };
}

function extractTitle(html) {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return match ? match[1].replace(/\s+/g, ' ').trim() : 'Design Forge Visual';
}

function packStandaloneHtml(html, opts = {}) {
  const id = crypto.randomUUID();
  const title = opts.title || extractTitle(html);
  const background = opts.background || '#111111';
  const gz = zlib.gzipSync(Buffer.from(html, 'utf8'), { level: 9 }).toString('base64');
  const manifest = {
    [id]: {
      mime: 'text/html',
      compressed: true,
      data: gz,
    },
  };

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(title)} - standalone</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { background: ${background}; display: flex; align-items: center; justify-content: center; min-height: 100vh; font-family: -apple-system, BlinkMacSystemFont, sans-serif; }
    #__bundler_loading { position: fixed; bottom: 20px; right: 20px; font: 13px/1.4 -apple-system, BlinkMacSystemFont, sans-serif; color: #666; background: #fff; padding: 8px 14px; border-radius: 8px; box-shadow: 0 1px 4px rgba(0,0,0,0.12); z-index: 10000; }
    #__bundler_thumbnail { position: fixed; inset: 0; width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; background: ${background}; z-index: 9999; }
    #__bundler_thumbnail svg { width: 100%; height: 100%; object-fit: contain; }
  </style>
  <noscript><style>#__bundler_loading { display: none; }</style></noscript>
</head>
<body>
  <div id="__bundler_thumbnail">
    <svg viewBox="0 0 1200 800" xmlns="http://www.w3.org/2000/svg">
      <rect width="1200" height="800" fill="${escapeHtml(background)}"></rect>
      <text x="600" y="395" text-anchor="middle" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="46" font-weight="700" fill="#ffffff">${escapeHtml(title).slice(0, 80)}</text>
      <text x="600" y="455" text-anchor="middle" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="24" fill="rgba(255,255,255,0.68)">Unpacking standalone visual...</text>
    </svg>
  </div>
  <div id="__bundler_loading">Unpacking...</div>

  <script>
document.addEventListener('DOMContentLoaded', async function() {
  const loading = document.getElementById('__bundler_loading');
  function setStatus(msg) { if (loading) loading.textContent = msg; }
  function bytesFromBase64(data) {
    const binary = atob(data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  async function decode(entry) {
    let bytes = bytesFromBase64(entry.data);
    if (entry.compressed) {
      if (!('DecompressionStream' in window)) throw new Error('gzip decompression is not available in this browser');
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    }
    return new TextDecoder().decode(bytes);
  }
  try {
    const manifestEl = document.querySelector('script[type="__bundler/manifest"]');
    const templateEl = document.querySelector('script[type="__bundler/template"]');
    if (!manifestEl || !templateEl) throw new Error('missing bundle data');
    const manifest = JSON.parse(manifestEl.textContent);
    const marker = JSON.parse(templateEl.textContent);
    const id = marker.slice(${JSON.stringify(TEMPLATE_PREFIX.length)});
    setStatus('Unpacking...');
    const template = await decode(manifest[id]);
    document.open();
    document.write(template);
    document.close();
  } catch (err) {
    setStatus('Error: ' + (err && err.message ? err.message : err));
    console.error('[bundler]', err);
  }
});
  </script>
  <script type="__bundler/manifest">${JSON.stringify(manifest)}</script>
  <script type="__bundler/template">${safeScriptJson(TEMPLATE_PREFIX + id)}</script>
</body>
</html>`;
}

module.exports = { packStandaloneHtml, unpackStandaloneHtml, extractTitle };
