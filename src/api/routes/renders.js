'use strict';

const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const config = require('../../config');
const { renderVisual } = require('../../render/renderer');
const { createJob, updateJob } = require('../../jobs/jobStore');
const { enqueueJob } = require('../../jobs/queue');
const { readJson, ensureDir } = require('../../lib/fsUtils');

const router = express.Router();

// POST /api/renders — { visual_id | html, duration_seconds?, fps?, width?, height?, audio_path? }
router.post('/', (req, res) => {
  const body = req.body || {};
  const { visual_id, html } = body;
  if (!visual_id && !html) {
    return res.status(400).json({ error: 'either visual_id or html is required' });
  }

  let htmlPath;
  let defaults = {};
  if (visual_id) {
    const sourcePath = path.join(config.visualsDir, `${visual_id}.source.html`);
    htmlPath = fs.existsSync(sourcePath) ? sourcePath : path.join(config.visualsDir, `${visual_id}.html`);
    if (!fs.existsSync(htmlPath)) return res.status(404).json({ error: `visual not found: ${visual_id}` });
    defaults = readJson(path.join(config.visualsDir, `${visual_id}.json`), {});
  }

  const durationSeconds = body.duration_seconds || defaults.duration_seconds;
  const fps = body.fps || defaults.fps || 30;
  const width = body.width || defaults.width || 1920;
  const height = body.height || defaults.height || 1080;
  if (!durationSeconds || durationSeconds <= 0) {
    return res.status(400).json({ error: 'duration_seconds is required (no default on this visual)' });
  }

  if (!visual_id) {
    if (typeof html !== 'string') {
      return res.status(400).json({ error: 'html must be a string' });
    }
    ensureDir(config.visualsDir);
    htmlPath = path.join(config.visualsDir, `adhoc-${crypto.randomUUID()}.html`);
    fs.writeFileSync(htmlPath, html, 'utf8');
  }

  const job = createJob('render', {
    visual_id: visual_id || null,
    duration_seconds: durationSeconds, fps, width, height,
    audio_path: body.audio_path || null,
  }, { visual_id: visual_id || null });

  enqueueJob(job.id, async () => {
    const renderDir = ensureDir(path.join(config.rendersDir, job.id));
    const result = await renderVisual(htmlPath, {
      durationSeconds, fps, width, height,
      audioPath: body.audio_path || null,
      renderDir,
      framesDir: path.join(renderDir, 'frames'),
      outPath: path.join(renderDir, `${job.id}.mp4`),
      onProgress: (pct) => updateJob(job.id, {
        stage: pct >= 92 ? 'encoding' : 'rendering',
        progress: pct,
      }),
    });
    updateJob(job.id, { output_path: result.outPath, warnings: result.warnings });
  });

  res.status(202).location(`/api/jobs/${job.id}`).json({ job_id: job.id });
});

module.exports = router;
