'use strict';

// Usage: node test/smoke-render.js <fixture.html> [durationSeconds=3] [fps=30] [outName]
const path = require('path');
const { spawnSync } = require('child_process');
const { renderVisual } = require('../src/render/renderer');
const { closeBrowser } = require('../src/render/browser');
const config = require('../src/config');

async function main() {
  const htmlPath = path.resolve(process.argv[2] || 'test/fixtures/css-animation.html');
  const duration = parseFloat(process.argv[3] || '3');
  const fps = parseInt(process.argv[4] || '30', 10);
  const outName = process.argv[5] || `smoke-${path.basename(htmlPath, '.html')}`;

  const renderDir = path.join(config.rendersDir, outName);
  const t0 = Date.now();
  const result = await renderVisual(htmlPath, {
    durationSeconds: duration,
    fps,
    renderDir,
    framesDir: path.join(renderDir, 'frames'),
    outPath: path.join(renderDir, `${outName}.mp4`),
    keepFrames: true,
    onProgress: () => {},
  });
  const secs = ((Date.now() - t0) / 1000).toFixed(1);

  console.log(`frames: ${result.frames}`);
  console.log(`output: ${result.outPath}`);
  console.log(`wall time: ${secs}s`);
  if (result.warnings.length) console.log(`warnings: ${result.warnings.join(' | ')}`);

  const probe = spawnSync('ffprobe', [
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', result.outPath,
  ], { encoding: 'utf8', shell: false });
  console.log(`ffprobe duration: ${probe.stdout.trim()}`);

  await closeBrowser();
}

main().catch(async (err) => {
  console.error('SMOKE RENDER FAILED:', err);
  await closeBrowser().catch(() => {});
  process.exit(1);
});
