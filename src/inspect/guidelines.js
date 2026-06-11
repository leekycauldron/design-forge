'use strict';

const path = require('path');
const fs = require('fs');
const cheerio = require('cheerio');
const { getClient, MODEL } = require('../generate/anthropicClient');
const { loadDesignSystem } = require('./inspect');
const { unpackStandaloneHtml } = require('../lib/standaloneBundle');

// Truncate one example for the prompt: keep <style> blocks whole, trim each
// inline <script> to its first 2k chars, cap the body markup at 20k chars.
function truncateExample(html) {
  const $ = cheerio.load(unpackStandaloneHtml(html).html);
  const styles = [];
  $('style').each((_, el) => styles.push($(el).text()));
  $('script:not([src])').each((_, el) => {
    const t = $(el).text();
    if (t.length > 2000) $(el).text(t.slice(0, 2000) + '\n/* …script truncated… */');
  });
  $('style').remove();
  const body = ($('body').html() || '').slice(0, 20000);
  return `<style>\n${styles.join('\n')}\n</style>\n<body>\n${body}\n</body>`;
}

function buildGuidelinesPrompt(ds, exampleTexts) {
  return [
    'You are a design systems expert. Below is a machine-extracted profile of a design system',
    '(from exported HTML visuals) plus truncated source examples. Write `guidelines.md` for this',
    'design system: practical, specific design guidance a motion designer or generator model can',
    'follow to produce NEW visuals that look native to this system.',
    '',
    'Use exactly these markdown sections:',
    '# <Design system name>',
    '## Visual identity',
    '## Color usage rules',
    '## Typography',
    '## Spacing & layout',
    '## Motion language',
    '## Library usage notes',
    '## Do & Don\'t',
    '',
    'Reference concrete values from the extraction (hex codes, font names, durations, easings).',
    'In Motion language, describe timings, easings, and choreography patterns you can infer.',
    'Respond with ONLY the markdown document.',
    '',
    `DESIGN SYSTEM NAME: ${ds.meta.name}`,
    '',
    '=== tokens.json ===',
    JSON.stringify(ds.tokens, null, 1),
    '',
    '=== libraries.json ===',
    JSON.stringify(ds.libraries, null, 1),
    '',
    '=== motion.json ===',
    JSON.stringify(ds.motion, null, 1),
    '',
    ...exampleTexts.map((t, i) => `=== example ${i + 1} (truncated) ===\n${t}`),
  ].join('\n');
}

async function generateGuidelines(designSystemId) {
  const ds = loadDesignSystem(designSystemId);
  if (!ds) throw new Error(`design system not found: ${designSystemId}`);

  const exampleTexts = [];
  let budget = 80000;
  for (const ex of ds.meta.examples || []) {
    if (budget <= 0) break;
    const html = fs.readFileSync(path.join(ds.dir, 'examples', ex), 'utf8');
    const t = truncateExample(html).slice(0, budget);
    exampleTexts.push(t);
    budget -= t.length;
  }

  const client = getClient();
  const stream = client.messages.stream({
    model: MODEL,
    max_tokens: 16000,
    thinking: { type: 'adaptive' },
    messages: [{ role: 'user', content: buildGuidelinesPrompt(ds, exampleTexts) }],
  });
  const msg = await stream.finalMessage();
  const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
  if (!text) throw new Error('empty guidelines response');

  fs.writeFileSync(path.join(ds.dir, 'guidelines.md'), text, 'utf8');
  return { usage: msg.usage, length: text.length };
}

module.exports = { generateGuidelines };
