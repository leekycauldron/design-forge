'use strict';

const express = require('express');
const fs = require('fs');
const { getJob, listJobs } = require('../../jobs/jobStore');

const router = express.Router();

router.get('/', (req, res) => {
  res.json(listJobs({ status: req.query.status, type: req.query.type }));
});

router.get('/:id', (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return res.status(404).json({ error: 'job not found' });
  res.json(job);
});

router.get('/:id/output', (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return res.status(404).json({ error: 'job not found' });
  if (job.status !== 'complete' || !job.output_path) {
    return res.status(409).json({ error: `job is ${job.status}; no output available`, status: job.status });
  }
  if (!fs.existsSync(job.output_path)) {
    return res.status(404).json({ error: 'output file missing on disk' });
  }
  if (req.query.inline === '1') {
    // sendFile sets video/mp4 + Accept-Ranges and answers Range with 206,
    // so <video> playback and seeking work in the browser.
    return res.sendFile(job.output_path);
  }
  res.download(job.output_path, `${job.id}.mp4`);
});

module.exports = router;
