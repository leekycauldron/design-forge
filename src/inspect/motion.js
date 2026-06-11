'use strict';

const { extractBlocks } = require('./cssScan');

function rank(map) {
  return [...map.entries()].sort((a, b) => b[1] - a[1]).map(([value, count]) => ({ value, count }));
}

function analyzeMotion(cssText, jsText = '', detectedUsage = []) {
  const keyframes = extractBlocks(cssText, '@keyframes').map((b) => ({
    name: b.name,
    body: b.body.length > 1500 ? b.body.slice(0, 1500) + '/*…*/' : b.body,
  }));

  const animDecls = [];
  for (const m of cssText.matchAll(/(?:animation|transition)(?:-[a-z-]+)?\s*:\s*([^;}]+)/gi)) {
    animDecls.push(m[1]);
  }
  const declText = animDecls.join('; ');

  const durations = new Map();
  for (const m of declText.matchAll(/([\d.]+)(ms|s)\b/g)) {
    const ms = m[2] === 's' ? parseFloat(m[1]) * 1000 : parseFloat(m[1]);
    const key = `${ms}ms`;
    durations.set(key, (durations.get(key) || 0) + 1);
  }

  const easings = new Map();
  for (const m of declText.matchAll(/cubic-bezier\([^)]*\)|steps\([^)]*\)|\b(?:ease-in-out|ease-in|ease-out|ease|linear)\b/g)) {
    easings.set(m[0], (easings.get(m[0]) || 0) + 1);
  }

  const transitionProperties = new Set();
  for (const m of cssText.matchAll(/transition(?:-property)?\s*:\s*([^;}]+)/gi)) {
    for (const p of m[1].split(',')) {
      const prop = p.trim().split(/\s/)[0];
      if (prop && !/^[\d.]/.test(prop)) transitionProperties.add(prop);
    }
  }

  return {
    keyframes,
    durations: rank(durations),
    easings: rank(easings),
    transitionProperties: [...transitionProperties].slice(0, 15),
    jsAnimation: detectedUsage,
  };
}

module.exports = { analyzeMotion };
