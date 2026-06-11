'use strict';

const { collectJs } = require('./cssScan');

const CDN_PATTERNS = [
  { source: 'jsdelivr', re: /^https?:\/\/cdn\.jsdelivr\.net\/npm\/((?:@[^/@]+\/)?[^/@]+)@([^/]+)(\/.*)?$/ },
  { source: 'unpkg', re: /^https?:\/\/unpkg\.com\/((?:@[^/@]+\/)?[^/@]+)@([^/]+)(\/.*)?$/ },
  { source: 'cdnjs', re: /^https?:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/([^/]+)\/([^/]+)\/(.*)$/ },
  { source: 'esm.sh', re: /^https?:\/\/esm\.sh\/((?:@[^/@]+\/)?[^/@]+)@([^/]+)/ },
];

const USAGE_PATTERNS = {
  anime: /\banime\s*[.(]/,
  gsap: /\bgsap\b/,
  chartjs: /\bnew\s+Chart\s*\(/,
  three: /\bTHREE\./,
  d3: /\bd3\./,
  p5: /\bnew\s+p5\b|\bcreateCanvas\s*\(/,
  lottie: /\blottie\./,
  waapi: /\.animate\s*\(/,
  raf: /\brequestAnimationFrame\b/,
};

function classifyUrl(url) {
  for (const { source, re } of CDN_PATTERNS) {
    const m = url.match(re);
    if (m) return { url, package: m[1], version: m[2], source };
  }
  return { url, package: null, version: null, source: 'other' };
}

function parseGoogleFonts(href) {
  let u;
  try { u = new URL(href); } catch { return []; }
  if (!u.hostname.includes('fonts.googleapis.com')) return [];
  const fonts = [];
  if (u.pathname.includes('/css2')) {
    for (const fam of u.searchParams.getAll('family')) {
      const [family, axes] = fam.split(':');
      fonts.push({ family: family.trim(), weights: axes || '', url: href });
    }
  } else {
    // legacy /css?family=Lato:400,700|Open+Sans
    const famParam = u.searchParams.get('family') || '';
    for (const fam of famParam.split('|').filter(Boolean)) {
      const [family, weights] = fam.split(':');
      fonts.push({ family: family.trim(), weights: weights || '', url: href });
    }
  }
  return fonts;
}

function analyzeLibraries($, extraJs = '') {
  const scripts = [];
  const styles = [];
  const fonts = [];

  $('script[src]').each((_, el) => {
    const src = $(el).attr('src');
    if (src && /^https?:\/\//.test(src)) scripts.push(classifyUrl(src));
  });

  $('link[href]').each((_, el) => {
    const href = $(el).attr('href');
    if (!href || !/^https?:\/\//.test(href)) return;
    const gf = parseGoogleFonts(href);
    if (gf.length) fonts.push(...gf);
    else styles.push(classifyUrl(href));
  });

  const js = [collectJs($), extraJs].filter(Boolean).join('\n');
  const detectedUsage = Object.entries(USAGE_PATTERNS)
    .filter(([, re]) => re.test(js))
    .map(([name]) => name);

  return { scripts, styles, fonts, detectedUsage };
}

module.exports = { analyzeLibraries, classifyUrl, parseGoogleFonts };
