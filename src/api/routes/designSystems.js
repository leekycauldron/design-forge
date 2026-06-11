'use strict';

const express = require('express');
const multer = require('multer');
const os = require('os');
const fs = require('fs');
const path = require('path');
const config = require('../../config');
const { inspectFiles, loadDesignSystem, listDesignSystems } = require('../../inspect/inspect');
const { generateGuidelines } = require('../../inspect/guidelines');
const { createJob, updateJob } = require('../../jobs/jobStore');
const { enqueueJob } = require('../../jobs/queue');
const { rmrf } = require('../../lib/fsUtils');

const router = express.Router();
const upload = multer({ dest: os.tmpdir(), limits: { fileSize: 20 * 1024 * 1024, files: 10 } });

function kickGuidelinesJob(designSystemId) {
  if (config.authSource() === 'none') return null;
  const job = createJob('guidelines', { design_system_id: designSystemId });
  enqueueJob(job.id, async () => {
    updateJob(job.id, { stage: 'generating', progress: 10 });
    const { usage } = await generateGuidelines(designSystemId);
    updateJob(job.id, { usage });
  });
  return job.id;
}

function respondWithProfile(res, profile) {
  const guidelinesJobId = kickGuidelinesJob(profile.id);
  res.status(201).json({ ...profile, guidelines_job_id: guidelinesJobId });
}

function handleInspectError(res, err) {
  if (err.code === 'EEXISTS') return res.status(409).json({ error: err.message });
  return res.status(400).json({ error: err.message });
}

// POST /api/design-systems  (multipart: files[] + name)
router.post('/', upload.array('files', 10), (req, res) => {
  const name = req.body && req.body.name;
  if (!name) return res.status(400).json({ error: 'name is required' });
  const uploads = (req.files || []).filter((f) => /\.html?$/i.test(f.originalname));
  if (!uploads.length) return res.status(400).json({ error: 'at least one .html file is required (field: files)' });

  try {
    const files = uploads.map((f) => ({
      name: f.originalname,
      html: fs.readFileSync(f.path, 'utf8'),
    }));
    uploads.forEach((f) => fs.rmSync(f.path, { force: true }));
    respondWithProfile(res, inspectFiles(files, name));
  } catch (err) {
    handleInspectError(res, err);
  }
});

// POST /api/design-systems/scan  { folder?, name }
router.post('/scan', (req, res) => {
  const { folder = config.inboxDir, name } = req.body || {};
  if (!name) return res.status(400).json({ error: 'name is required' });
  let entries;
  try {
    entries = fs.readdirSync(folder).filter((f) => /\.html?$/i.test(f));
  } catch {
    return res.status(400).json({ error: `cannot read folder: ${folder}` });
  }
  if (!entries.length) return res.status(400).json({ error: `no .html files found in ${folder}` });

  try {
    const files = entries.map((f) => ({
      name: f,
      html: fs.readFileSync(path.join(folder, f), 'utf8'),
    }));
    respondWithProfile(res, inspectFiles(files, name));
  } catch (err) {
    handleInspectError(res, err);
  }
});

router.get('/', (_req, res) => res.json(listDesignSystems()));

router.get('/:id', (req, res) => {
  const ds = loadDesignSystem(req.params.id);
  if (!ds) return res.status(404).json({ error: 'design system not found' });
  res.json({
    ...ds.meta,
    tokens: ds.tokens,
    libraries: ds.libraries,
    motion: ds.motion,
    guidelines: ds.guidelines,
  });
});

// POST /api/design-systems/:id/guidelines — (re)generate guidelines.md
router.post('/:id/guidelines', (req, res) => {
  if (!loadDesignSystem(req.params.id)) {
    return res.status(404).json({ error: 'design system not found' });
  }
  if (config.authSource() === 'none') {
    return res.status(503).json({ error: 'Anthropic credentials not configured. See /api/auth/test for options.' });
  }
  const jobId = kickGuidelinesJob(req.params.id);
  res.status(202).json({ job_id: jobId });
});

router.delete('/:id', (req, res) => {
  const ds = loadDesignSystem(req.params.id);
  if (!ds) return res.status(404).json({ error: 'design system not found' });
  rmrf(ds.dir);
  res.json({ deleted: true });
});

module.exports = router;
