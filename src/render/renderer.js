'use strict';

const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const config = require('../config');
const log = require('../lib/log');
const { ensureDir, rmrf } = require('../lib/fsUtils');
const { getBrowser } = require('./browser');
const { CLOCK_SHIM_SOURCE } = require('./clockShim');
const { encodeFrames } = require('./ffmpeg');
const { captureFramesCdp } = require('./virtualTimeCdp');

/**
 * Render an HTML visual to MP4 with deterministic frame capture.
 *
 * @param {string} htmlPath absolute path to a self-contained HTML file
 * @param {object} opts { durationSeconds, fps, width, height, outPath, framesDir,
 *                        audioPath, onProgress(pct), engine }
 * @returns {Promise<{outPath, frames, warnings}>}
 */
async function renderVisual(htmlPath, opts = {}) {
  const {
    durationSeconds,
    fps = 30,
    width = 1920,
    height = 1080,
    audioPath = null,
    onProgress = () => {},
    engine = config.renderEngine,
  } = opts;

  if (!durationSeconds || durationSeconds <= 0) throw new Error('durationSeconds must be > 0');
  if (!fs.existsSync(htmlPath)) throw new Error(`HTML file not found: ${htmlPath}`);

  const renderId = path.basename(htmlPath, '.html');
  const renderDir = opts.renderDir || path.join(config.rendersDir, renderId);
  const framesDir = opts.framesDir || path.join(renderDir, 'frames');
  const outPath = opts.outPath || path.join(renderDir, `${renderId}.mp4`);
  ensureDir(framesDir);

  const totalFrames = Math.round(durationSeconds * fps);
  const warnings = [];

  const browser = await getBrowser();
  const page = await browser.newPage();
  try {
    await page.setViewport({ width, height, deviceScaleFactor: 1 });
    page.on('pageerror', (err) => warnings.push(`pageerror: ${String(err.message || err).slice(0, 300)}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') warnings.push(`console.error: ${msg.text().slice(0, 300)}`);
    });

    if (engine === 'shim') {
      await page.evaluateOnNewDocument(CLOCK_SHIM_SOURCE);
    }

    const url = pathToFileURL(htmlPath).href;
    try {
      await page.goto(url, { waitUntil: 'networkidle0', timeout: 45000 });
    } catch (err) {
      if (/timeout/i.test(String(err.message))) {
        warnings.push('network did not settle within 45s; continuing');
      } else {
        throw err;
      }
    }

    await page.evaluate(() => document.fonts.ready).catch(() => warnings.push('fonts.ready failed'));
    try {
      await page.waitForFunction('window.__VISUAL_READY__ === true', { timeout: 10000 });
    } catch {
      warnings.push('__VISUAL_READY__ not signalled within 10s; continuing');
    }

    if (engine === 'cdp-virtual-time') {
      await captureFramesCdp(page, { totalFrames, fps, framesDir, onProgress });
    } else {
      await page.evaluate(() => window.__vt.beginCapture());
      const dt = 1000 / fps;
      for (let i = 0; i < totalFrames; i++) {
        await page.evaluate((d) => window.__vt.step(d), i === 0 ? 0 : dt);
        await page.screenshot({
          path: path.join(framesDir, `frame_${String(i).padStart(6, '0')}.png`),
          type: 'png',
          optimizeForSpeed: true,
        });
        onProgress(Math.round(((i + 1) / totalFrames) * 90));
      }
    }
  } finally {
    await page.close().catch(() => {});
  }

  onProgress(92);
  await encodeFrames(framesDir, fps, outPath, audioPath);
  onProgress(100);

  if (!config.keepFrames && !opts.keepFrames) rmrf(framesDir);
  if (warnings.length) log.warn(`render ${renderId}:`, warnings.join(' | '));

  return { outPath, frames: totalFrames, warnings };
}

module.exports = { renderVisual };
