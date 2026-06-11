'use strict';

const cheerio = require('cheerio');
const { RUNTIME_LIBRARIES } = require('./runtimeLibraries');

const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

// For recognized CDN URLs, allow any file within the same package@version
// (e.g. a plugin file next to the main bundle). Unrecognized URLs require an
// exact match against the runtime allowlist.
function packagePrefix(url) {
  const m =
    url.match(/^(https?:\/\/cdn\.jsdelivr\.net\/npm\/(?:@[^/@]+\/)?[^/@]+@[^/]+)/) ||
    url.match(/^(https?:\/\/unpkg\.com\/(?:@[^/@]+\/)?[^/@]+@[^/]+)/) ||
    url.match(/^(https?:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/[^/]+\/[^/]+)/) ||
    url.match(/^(https?:\/\/esm\.sh\/(?:@[^/@]+\/)?[^/@]+@[^/]+)/);
  return m ? m[1] : null;
}

function buildWhitelist() {
  const exact = new Set();
  const prefixes = new Set();
  for (const entry of [...(RUNTIME_LIBRARIES.scripts || []), ...(RUNTIME_LIBRARIES.styles || [])]) {
    exact.add(entry.url);
    const p = packagePrefix(entry.url);
    if (p) prefixes.add(p);
  }
  return { exact, prefixes };
}

function urlAllowed(url, { exact, prefixes }) {
  try {
    const host = new URL(url).hostname;
    if (FONT_HOSTS.includes(host)) return true;
  } catch {
    return false;
  }
  if (exact.has(url)) return true;
  for (const p of prefixes) if (url.startsWith(p)) return true;
  return false;
}

function validateHtml(html) {
  const violations = [];
  const $ = cheerio.load(html);
  const whitelist = buildWhitelist();

  $('script[src], link[href]').each((_, el) => {
    const url = $(el).attr('src') || $(el).attr('href');
    if (url && /^https?:\/\//.test(url) && !urlAllowed(url, whitelist)) {
      violations.push(`external URL not in creative runtime allowlist: ${url}`);
    }
  });

  if ($('iframe').length) violations.push('contains <iframe> (forbidden)');
  if ($('video, audio').length) violations.push('contains <video>/<audio> (forbidden)');
  $('img[src]').each((_, el) => {
    const src = $(el).attr('src') || '';
    if (/^https?:\/\//.test(src)) violations.push(`external image (forbidden): ${src.slice(0, 120)}`);
  });

  if (!html.includes('__VISUAL_READY__')) violations.push('missing __VISUAL_READY__ readiness signal');
  if (!($('body').html() || '').trim()) violations.push('empty <body>');
  if (/\bDate\.now\s*\(\s*\)/.test(html)) violations.push('uses Date.now() (forbidden for animation timing)');
  if (/\bMath\.random\s*\(\s*\)/.test(html)) violations.push('uses Math.random() (forbidden — must be deterministic)');

  const textOnly = cheerio.load(html);
  textOnly('script, style, noscript').remove();
  const visibleText = textOnly('body').text().replace(/\s+/g, ' ').trim();

  if (/\b(?:drafted|generated|written|created|made|powered)\s+by\s+(?:Claude|Anthropic)\b/i.test(visibleText)) {
    violations.push('visible model attribution/provenance is forbidden unless explicitly requested');
  }
  if (/\bClaude\s+(?:Sonnet|Opus|Haiku)\s*(?:\d+(?:\.\d+)*)?/i.test(visibleText)) {
    violations.push('visible Claude model names are forbidden unless explicitly requested');
  }
  if (/\bFRM\s*0*\d+\b/i.test(visibleText) || /\b\d{1,2}:\d{2}\s*\/\s*\d{1,2}:\d{2}\b/.test(visibleText)) {
    violations.push('visible render/debug timer or frame counter is forbidden unless explicitly requested');
  }

  $('table').each((_, table) => {
    const $table = $(table);
    const hasEmptyBody = $table.find('tbody').length && !$table.find('tbody tr').length;
    if (!hasEmptyBody) return;
    const context = $table.closest('div,section,article,main,body').first().text().replace(/\s+/g, ' ');
    const headers = $table.find('th').map((__, th) => $(th).text()).get().join(' ');
    if (/\b(?:lead|leads|sheet|spreadsheet|rows?|company|status|email|google sheets)\b/i.test(`${context} ${headers}`)) {
      violations.push('data table/spreadsheet has an empty static body; include visible rows before animation');
    }
  });

  if (/source\.md[\s\S]{0,2500}\b0\s+words\b/i.test(html)) {
    violations.push('source/document card shows a zero-word placeholder; populate source content before the card appears');
  }
  if (/\.md-line\s*\{[^}]*opacity\s*:\s*0\b/i.test(html) || /class=["'][^"']*\bmd-line\b[^"']*["'][^>]*style=["'][^"']*opacity\s*:\s*0\b/i.test(html)) {
    violations.push('document/source lines start fully invisible; visible cards must not appear as empty shells');
  }

  return { ok: violations.length === 0, violations };
}

module.exports = { validateHtml };
