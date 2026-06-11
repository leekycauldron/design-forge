'use strict';

const path = require('path');
const fs = require('fs');
const cheerio = require('cheerio');
const config = require('../config');
const { ensureDir, atomicWriteJson, slugify } = require('../lib/fsUtils');
const { collectCss, collectJs } = require('./cssScan');
const { analyzeLibraries } = require('./libraries');
const { analyzeTokens } = require('./tokens');
const { analyzeMotion } = require('./motion');
const { unpackStandaloneHtml } = require('../lib/standaloneBundle');

function mergeCounted(target, items) {
  for (const { value, count } of items) {
    target.set(value, (target.get(value) || 0) + count);
  }
}

function toRanked(map) {
  return [...map.entries()].sort((a, b) => b[1] - a[1]).map(([value, count]) => ({ value, count }));
}

/**
 * Inspect one or more exported HTML files and persist a design-system profile
 * folder (the Claude Design layout: tokens.json + libraries.json + motion.json
 * + guidelines.md (written later by a background Claude job) + examples/).
 *
 * @param {Array<{name: string, html: string}>} files
 * @param {string} name human-readable design-system name
 */
function inspectFiles(files, name) {
  if (!files.length) throw new Error('no HTML files provided');
  const slug = slugify(name);
  const dir = path.join(config.designSystemsDir, slug);
  if (fs.existsSync(dir)) {
    const err = new Error(`design system '${slug}' already exists`);
    err.code = 'EEXISTS';
    throw err;
  }
  ensureDir(path.join(dir, 'examples'));

  const colorCounts = new Map();
  const spacingCounts = new Map();
  const durationCounts = new Map();
  const easingCounts = new Map();
  let merged = null;

  files.forEach((file, i) => {
    const unpacked = unpackStandaloneHtml(file.html, { includeTextAssets: true });
    const sourceHtml = unpacked.html;
    const extraJs = unpacked.textAssets.map((a) => a.text).join('\n');
    const $ = cheerio.load(sourceHtml);
    const cssText = collectCss($);
    const jsText = [collectJs($), extraJs].filter(Boolean).join('\n');
    const libraries = analyzeLibraries($, extraJs);
    const tokens = analyzeTokens(cssText, jsText);
    const motion = analyzeMotion(cssText, jsText, libraries.detectedUsage);

    const exampleName = `${String(i + 1).padStart(2, '0')}-${slugify(path.basename(file.name, '.html'))}.html`;
    fs.writeFileSync(path.join(dir, 'examples', exampleName), sourceHtml, 'utf8');

    mergeCounted(colorCounts, tokens.colors);
    mergeCounted(spacingCounts, tokens.spacing);
    mergeCounted(durationCounts, motion.durations);
    mergeCounted(easingCounts, motion.easings);

    if (!merged) {
      merged = { libraries, tokens, motion, examples: [exampleName] };
    } else {
      merged.examples.push(exampleName);
      // union libraries by URL / family
      const seenScripts = new Set(merged.libraries.scripts.map((s) => s.url));
      libraries.scripts.forEach((s) => { if (!seenScripts.has(s.url)) merged.libraries.scripts.push(s); });
      const seenStyles = new Set(merged.libraries.styles.map((s) => s.url));
      libraries.styles.forEach((s) => { if (!seenStyles.has(s.url)) merged.libraries.styles.push(s); });
      const seenFonts = new Set(merged.libraries.fonts.map((f) => f.family));
      libraries.fonts.forEach((f) => { if (!seenFonts.has(f.family)) merged.libraries.fonts.push(f); });
      merged.libraries.detectedUsage = [...new Set([...merged.libraries.detectedUsage, ...libraries.detectedUsage])];
      // first-file-wins for variables/roles; union keyframes by name
      merged.tokens.cssVariables = { ...tokens.cssVariables, ...merged.tokens.cssVariables };
      const seenKf = new Set(merged.motion.keyframes.map((k) => k.name));
      motion.keyframes.forEach((k) => { if (!seenKf.has(k.name)) merged.motion.keyframes.push(k); });
      merged.motion.transitionProperties = [...new Set([...merged.motion.transitionProperties, ...motion.transitionProperties])].slice(0, 15);
      merged.tokens.fontFamilies = mergeFamilies(merged.tokens.fontFamilies, tokens.fontFamilies);
      merged.tokens.typeScale = [...new Set([...merged.tokens.typeScale, ...tokens.typeScale])]
        .sort((a, b) => (parseFloat(a) || 0) - (parseFloat(b) || 0));
    }
  });

  merged.tokens.colors = toRanked(colorCounts).slice(0, 40);
  merged.tokens.spacing = toRanked(spacingCounts).slice(0, 12);
  merged.motion.durations = toRanked(durationCounts);
  merged.motion.easings = toRanked(easingCounts);
  merged.motion.jsAnimation = merged.libraries.detectedUsage;

  const meta = {
    id: slug,
    name,
    created_at: new Date().toISOString(),
    exampleCount: files.length,
    examples: merged.examples,
  };

  atomicWriteJson(path.join(dir, 'meta.json'), meta);
  atomicWriteJson(path.join(dir, 'tokens.json'), merged.tokens);
  atomicWriteJson(path.join(dir, 'libraries.json'), merged.libraries);
  atomicWriteJson(path.join(dir, 'motion.json'), merged.motion);

  return { ...meta, tokens: merged.tokens, libraries: merged.libraries, motion: merged.motion };
}

function mergeFamilies(a, b) {
  const map = new Map();
  for (const f of [...a, ...b]) {
    map.set(f.value, (map.get(f.value) || 0) + f.count);
  }
  return [...map.entries()].map(([value, count]) => ({ value, count }))
    .sort((x, y) => y.count - x.count).slice(0, 10);
}

function loadDesignSystem(id) {
  const dir = path.join(config.designSystemsDir, id);
  if (!fs.existsSync(path.join(dir, 'meta.json'))) return null;
  const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const guidelinesPath = path.join(dir, 'guidelines.md');
  return {
    dir,
    meta: read('meta.json'),
    tokens: read('tokens.json'),
    libraries: read('libraries.json'),
    motion: read('motion.json'),
    guidelines: fs.existsSync(guidelinesPath) ? fs.readFileSync(guidelinesPath, 'utf8') : null,
  };
}

function listDesignSystems() {
  if (!fs.existsSync(config.designSystemsDir)) return [];
  return fs.readdirSync(config.designSystemsDir)
    .map((id) => loadDesignSystem(id))
    .filter(Boolean)
    .map((ds) => ({
      id: ds.meta.id,
      name: ds.meta.name,
      created_at: ds.meta.created_at,
      exampleCount: ds.meta.exampleCount,
      hasGuidelines: !!ds.guidelines,
    }));
}

module.exports = { inspectFiles, loadDesignSystem, listDesignSystems };
