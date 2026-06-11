'use strict';

require('dotenv').config();
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

// A blank ANTHROPIC_API_KEY= line in .env still occupies the SDK's credential
// precedence slot and silently shadows an `ant auth login` profile. Neutralize
// blank auth vars at boot.
for (const k of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN']) {
  if (k in process.env && !process.env[k].trim()) delete process.env[k];
}

const ROOT = path.join(__dirname, '..');

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Google\\Chrome\\Application\\chrome.exe'),
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean);

const chromePath = CHROME_CANDIDATES.find((p) => {
  try { return fs.existsSync(p); } catch { return false; }
}) || null;

let _ffmpegAvailable = null;
function ffmpegAvailable() {
  if (_ffmpegAvailable === null) {
    try {
      const r = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore', shell: false });
      _ffmpegAvailable = r.status === 0;
    } catch {
      _ffmpegAvailable = false;
    }
  }
  return _ffmpegAvailable;
}

function anthropicConfigDir() {
  if (process.env.ANTHROPIC_CONFIG_DIR) return process.env.ANTHROPIC_CONFIG_DIR;
  if (process.platform === 'win32' && process.env.APPDATA) {
    return path.join(process.env.APPDATA, 'Anthropic');
  }
  return path.join(os.homedir(), '.config', 'anthropic');
}

function profileExists() {
  try {
    const credDir = path.join(anthropicConfigDir(), 'credentials');
    return fs.readdirSync(credDir).some((f) => f.endsWith('.json'));
  } catch {
    return false;
  }
}

// Which credential source the SDK will resolve. Evaluated live on every call so
// an `ant auth login` performed while the server runs is picked up without a
// restart. Advisory only — GET /api/auth/test is the ground truth (it cannot
// see expired refresh tokens or a mis-pointed ANTHROPIC_PROFILE).
function authSource() {
  if (process.env.ANTHROPIC_API_KEY) return 'api-key';
  if (process.env.ANTHROPIC_AUTH_TOKEN) return 'auth-token';
  if (profileExists()) return 'profile';
  return 'none';
}

const dataDir = path.join(ROOT, 'data');

module.exports = {
  root: ROOT,
  port: parseInt(process.env.PORT, 10) || 3100,
  chromePath,
  ffmpegAvailable,
  authSource,
  get anthropicApiKey() { return process.env.ANTHROPIC_API_KEY || ''; },
  renderConcurrency: Math.max(1, parseInt(process.env.RENDER_CONCURRENCY, 10) || 1),
  keepFrames: process.env.KEEP_FRAMES === '1',
  renderEngine: process.env.RENDER_ENGINE || 'shim',
  videoCrf: process.env.VIDEO_CRF || '14',
  videoPreset: process.env.VIDEO_PRESET || 'slow',
  dataDir,
  referenceDir: path.join(ROOT, 'reference'),
  inboxDir: path.join(ROOT, 'inbox'),
  designSystemsDir: path.join(dataDir, 'design-systems'),
  visualsDir: path.join(dataDir, 'visuals'),
  jobsDir: path.join(dataDir, 'jobs'),
  rendersDir: path.join(dataDir, 'renders'),
};
