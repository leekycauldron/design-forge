'use strict';

const COLOR_REGEXES = [
  /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/gi,
  /\brgba?\(\s*[\d.\s,%/]+\)/gi,
  /\bhsla?\(\s*[\d.\s,%deg/]+\)/gi,
  /\bok(?:lch|lab)\(\s*[^)]+\)/gi,
];

function normalizeColor(c) {
  c = c.toLowerCase().replace(/\s+/g, ' ').trim();
  if (/^#[0-9a-f]{3,4}$/.test(c)) {
    c = '#' + c.slice(1).split('').map((ch) => ch + ch).join('');
  }
  return c;
}

function hexToRgb(c) {
  const m = c.match(/^#([0-9a-f]{6})/);
  if (m) {
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const rgb = c.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  return null;
}

function luminance([r, g, b]) {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

function saturation([r, g, b]) {
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  if (max === min) return 0;
  const l = (max + min) / 2;
  return (max - min) / (l > 0.5 ? 2 - max - min : max + min);
}

function rankCounts(map) {
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([value, count]) => ({ value, count }));
}

function countDeclValues(css, propRegex) {
  const map = new Map();
  let m;
  while ((m = propRegex.exec(css)) !== null) {
    const v = m[1].trim().replace(/\s+/g, ' ');
    if (v && !v.startsWith('var(')) map.set(v, (map.get(v) || 0) + 1);
  }
  return map;
}

function analyzeTokens(cssText, jsText = '') {
  // Colors — CSS is primary; hex literals in JS counted at lower weight.
  const colorCounts = new Map();
  for (const re of COLOR_REGEXES) {
    for (const m of cssText.matchAll(re)) {
      const c = normalizeColor(m[0]);
      colorCounts.set(c, (colorCounts.get(c) || 0) + 2);
    }
  }
  for (const m of jsText.matchAll(/#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi)) {
    const c = normalizeColor(m[0]);
    colorCounts.set(c, (colorCounts.get(c) || 0) + 1);
  }
  const colors = rankCounts(colorCounts);

  // Naive role classification — guidelines.md (Claude) does the real interpretation.
  const roles = { background: [], surface: [], accent: [], text: [] };
  for (const { value } of colors.slice(0, 20)) {
    const rgb = hexToRgb(value);
    if (!rgb) continue;
    const L = luminance(rgb);
    const S = saturation(rgb);
    if (L < 0.15 || L > 0.92) roles.background.push(value);
    else if (L < 0.3) roles.surface.push(value);
    if (S > 0.45 && L > 0.2 && L < 0.85) roles.accent.push(value);
    if (L > 0.85 || L < 0.12) roles.text.push(value);
  }
  for (const k of Object.keys(roles)) roles[k] = roles[k].slice(0, 4);

  // CSS custom properties verbatim — when present these ARE the token system.
  const cssVariables = {};
  for (const m of cssText.matchAll(/--([\w-]+)\s*:\s*([^;}]+)/g)) {
    const name = `--${m[1]}`;
    if (!(name in cssVariables)) cssVariables[name] = m[2].trim();
  }

  // Typography
  const fontFamilies = rankCounts(
    countDeclValues(cssText, /font-family\s*:\s*([^;}]+)/gi)
  ).map((f) => ({ ...f, value: f.value.replace(/["']/g, '') }));

  const fontSizes = rankCounts(countDeclValues(cssText, /font-size\s*:\s*([^;}]+)/gi));
  const typeScale = [...new Set(fontSizes.map((f) => f.value))]
    .sort((a, b) => (parseFloat(a) || 0) - (parseFloat(b) || 0));

  // Spacing / radii / shadows
  const spacingCounts = new Map();
  for (const m of cssText.matchAll(/(?:^|[;{\s])(?:margin|padding|gap|row-gap|column-gap)[^:;{}]*:\s*([^;}]+)/gi)) {
    for (const tok of m[1].matchAll(/-?[\d.]+(?:px|rem|em|vh|vw|%)/g)) {
      spacingCounts.set(tok[0], (spacingCounts.get(tok[0]) || 0) + 1);
    }
  }

  return {
    colors: colors.slice(0, 40),
    colorRoles: roles,
    cssVariables,
    fontFamilies: fontFamilies.slice(0, 10),
    typeScale,
    spacing: rankCounts(spacingCounts).slice(0, 12),
    radii: rankCounts(countDeclValues(cssText, /border-radius\s*:\s*([^;}]+)/gi)).slice(0, 8),
    shadows: rankCounts(countDeclValues(cssText, /box-shadow\s*:\s*([^;}]+)/gi)).slice(0, 8),
  };
}

module.exports = { analyzeTokens };
