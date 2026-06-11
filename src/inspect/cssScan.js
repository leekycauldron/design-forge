'use strict';

// Shared text-collection helpers for the inspector. Static parsing only — the
// exports we inspect are self-contained HTML, so <style>/<script> blocks plus
// inline style="" attributes capture nearly everything.

function collectCss($) {
  const parts = [];
  $('style').each((_, el) => parts.push($(el).text()));
  $('[style]').each((_, el) => parts.push($(el).attr('style') + ';'));
  return parts.join('\n');
}

function collectJs($) {
  const parts = [];
  $('script:not([src])').each((_, el) => parts.push($(el).text()));
  return parts.join('\n');
}

// Extract named at-rule blocks (e.g. @keyframes). Regex can't match nested
// braces, so walk characters counting depth.
function extractBlocks(css, atRule) {
  const blocks = [];
  let idx = 0;
  for (;;) {
    idx = css.indexOf(atRule, idx);
    if (idx === -1) break;
    let i = idx + atRule.length;
    while (i < css.length && css[i] !== '{') i++;
    const name = css.slice(idx + atRule.length, i).trim();
    if (i >= css.length) break;
    let depth = 0;
    const bodyStart = i;
    do {
      if (css[i] === '{') depth++;
      else if (css[i] === '}') depth--;
      i++;
    } while (i < css.length && depth > 0);
    blocks.push({ name, body: css.slice(bodyStart, i).trim() });
    idx = i;
  }
  return blocks;
}

module.exports = { collectCss, collectJs, extractBlocks };
