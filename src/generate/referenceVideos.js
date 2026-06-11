'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const config = require('../config');
const { ensureDir } = require('../lib/fsUtils');
const log = require('../lib/log');

const VIDEO_EXT = new Set(['.mp4', '.mov', '.webm', '.mkv']);
const MAX_REFERENCE_VIDEOS = 1;

function videoFiles() {
  const dir = config.referenceDir;
  if (!dir || !fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && VIDEO_EXT.has(path.extname(entry.name).toLowerCase()))
    .map((entry) => {
      const fullPath = path.join(dir, entry.name);
      const stat = fs.statSync(fullPath);
      return { name: entry.name, fullPath, mtimeMs: stat.mtimeMs, size: stat.size };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
    .slice(0, MAX_REFERENCE_VIDEOS);
}

function sheetPath(video) {
  const hash = crypto
    .createHash('sha1')
    .update(`${video.fullPath}:${video.size}:${video.mtimeMs}`)
    .digest('hex')
    .slice(0, 16);
  return path.join(config.dataDir, 'reference-benchmarks', `${hash}.jpg`);
}

function ensureContactSheet(video) {
  const outPath = sheetPath(video);
  if (fs.existsSync(outPath)) return outPath;
  ensureDir(path.dirname(outPath));
  const result = spawnSync('ffmpeg', [
    '-y',
    '-i', video.fullPath,
    '-vf', 'fps=1/4,scale=512:-1,tile=5x3:padding=10:margin=10:color=0xf7f7f5',
    '-frames:v', '1',
    '-update', '1',
    outPath,
  ], { encoding: 'utf8', shell: false, windowsHide: true });
  if (result.status !== 0 || !fs.existsSync(outPath)) {
    throw new Error((result.stderr || result.stdout || 'ffmpeg contact sheet failed').slice(-1200));
  }
  return outPath;
}

function collectReferenceVideoBenchmarks() {
  const out = [];
  for (const video of videoFiles()) {
    try {
      const contactSheet = ensureContactSheet(video);
      out.push({
        name: `visual benchmark: ${video.name}`,
        type: 'image',
        mediaType: 'image/jpeg',
        data: fs.readFileSync(contactSheet).toString('base64'),
        role: 'visual_benchmark',
        note:
          'Reference video frame contact sheet. Use this for production quality, composition, pacing, visual hierarchy, scene sequencing, card/content synchronization, and motion craft. Follow the benchmark actual grammar (for example clean workflow canvas vs dark cinematic HUD) instead of forcing a generic style. Do not copy spoken/audio content, brand copy, or palette unless the active design system and brief call for it.',
      });
    } catch (err) {
      log.warn(`reference video benchmark skipped (${video.name}): ${err.message}`);
    }
  }
  return out;
}

module.exports = { collectReferenceVideoBenchmarks };
