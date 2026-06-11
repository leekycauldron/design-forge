'use strict';

const express = require('express');
const multer = require('multer');
const config = require('../../config');
const { loadDesignSystem } = require('../../inspect/inspect');
const { createJob } = require('../../jobs/jobStore');
const { enqueueJob } = require('../../jobs/queue');
const { runPipeline } = require('../../pipeline');
const { AUTH_OPTIONS_HINT } = require('../../generate/anthropicClient');
const { collectAttachments, MAX_FILES, MAX_BYTES } = require('../../generate/attachments');
const { deliverCallback } = require('../../jobs/callback');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: MAX_FILES } });

// POST /api/pipeline — one-shot generate + render. n8n-friendly: 202 + poll,
// or pass callback_url to get a webhook on completion.
router.post('/', upload.array('attachments', MAX_FILES), (req, res) => {
  const body = req.body || {};
  const design_system_id = body.design_system_id;
  const prompt = body.prompt;
  const duration_seconds = Number(body.duration_seconds);
  if (!design_system_id || !prompt || !duration_seconds) {
    return res.status(400).json({ error: 'design_system_id, prompt, and duration_seconds are required' });
  }
  if (!loadDesignSystem(design_system_id)) {
    return res.status(404).json({ error: `design system not found: ${design_system_id}` });
  }
  if (config.authSource() === 'none') {
    return res.status(503).json({ error: `Anthropic credentials not configured. ${AUTH_OPTIONS_HINT}` });
  }

  let attachments;
  try { attachments = collectAttachments(req); } catch (err) { return res.status(400).json({ error: err.message }); }

  const params = {
    design_system_id,
    prompt,
    duration_seconds,
    width: Number(body.width) || 1920,
    height: Number(body.height) || 1080,
    fps: Number(body.fps) || 30,
    audio_path: body.audio_path || null,
    callback_url: body.callback_url || null,
    attachment_names: attachments.map((a) => a.name),
  };

  const job = createJob('pipeline', params);
  enqueueJob(job.id, () => runPipeline(job.id, params, attachments), deliverCallback);

  res.status(202).location(`/api/jobs/${job.id}`).json({ job_id: job.id });
});

module.exports = router;
