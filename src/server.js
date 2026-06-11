'use strict';

const express = require('express');
const cors = require('cors');
const config = require('./config');
const log = require('./lib/log');
const { ensureDir } = require('./lib/fsUtils');
const { recoverInterrupted } = require('./jobs/jobStore');
const pkg = require('../package.json');

// Bootstrap runtime directories
[config.dataDir, config.designSystemsDir, config.visualsDir, config.jobsDir, config.rendersDir, config.inboxDir]
  .forEach(ensureDir);

const interrupted = recoverInterrupted();
if (interrupted) log.warn(`marked ${interrupted} interrupted job(s) from a previous run as errored`);

const app = express();
app.use(cors());
app.use(express.json({ limit: '25mb' }));

app.get('/api/health', (_req, res) => {
  const auth = config.authSource();
  res.json({
    status: 'ok',
    version: pkg.version,
    ffmpeg: config.ffmpegAvailable(),
    chrome: config.chromePath,
    anthropicAuth: auth,
    anthropicKey: auth !== 'none', // backcompat for existing n8n checks
    renderEngine: config.renderEngine,
    videoCrf: config.videoCrf,
    videoPreset: config.videoPreset,
  });
});

app.use('/api/design-systems', require('./api/routes/designSystems'));
app.use('/api/visuals', require('./api/routes/visuals'));
app.use('/api/renders', require('./api/routes/renders'));
app.use('/api/jobs', require('./api/routes/jobs'));
app.use('/api/pipeline', require('./api/routes/pipeline'));
app.use('/api/auth', require('./api/routes/auth'));

// Web UI — static, no build step. Mounted after the API routers.
app.use(express.static(require('path').join(config.root, 'web')));

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  log.error('unhandled route error:', err.message);
  res.status(500).json({ error: err.message });
});

app.listen(config.port, () => {
  log.info(`design-forge listening on http://localhost:${config.port}`);
  log.info(`  ffmpeg: ${config.ffmpegAvailable() ? 'ok' : 'MISSING'}`);
  log.info(`  chrome: ${config.chromePath || 'MISSING (set CHROME_PATH in .env)'}`);
  log.info(`  anthropic auth: ${config.authSource()} (generation ${config.authSource() === 'none' ? 'DISABLED — set a key or run `ant auth login`' : 'enabled'})`);
});
