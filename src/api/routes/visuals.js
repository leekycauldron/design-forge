'use strict';

const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const config = require('../../config');
const { generateVisual, reviseVisual } = require('../../generate/generator');
const { AUTH_OPTIONS_HINT } = require('../../generate/anthropicClient');
const { collectAttachments, MAX_FILES, MAX_BYTES } = require('../../generate/attachments');
const { loadDesignSystem } = require('../../inspect/inspect');
const { createJob, updateJob, appendJobEvent } = require('../../jobs/jobStore');
const { enqueueJob } = require('../../jobs/queue');
const { readJson } = require('../../lib/fsUtils');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: MAX_FILES } });

function previewControlScript(meta) {
  const duration = Number(meta.duration_seconds) || 0;
  const fps = Number(meta.fps) || 30;
  return `<script>
(() => {
  const DURATION_SECONDS = ${JSON.stringify(duration)};
  const FPS = ${JSON.stringify(fps)};
  const TYPE = 'design-forge-preview-control';

  function getTimeline() {
    return window.__DF_TIMELINE__ || window.__VISUAL_TIMELINE__ || null;
  }

  function seekCssAnimations(time) {
    const ms = Math.max(0, Number(time) || 0) * 1000;
    try {
      for (const animation of document.getAnimations()) {
        animation.pause();
        animation.currentTime = ms;
      }
    } catch (_) {}
  }

  function sendStatus(time, playing) {
    try {
      window.parent.postMessage({ type: TYPE, status: 'status', time, playing, durationSeconds: DURATION_SECONDS, fps: FPS }, '*');
    } catch (_) {}
  }

  function controlTimeline(action, time) {
    const targetTime = Math.max(0, Math.min(DURATION_SECONDS || Number.MAX_SAFE_INTEGER, Number(time) || 0));
    const timeline = getTimeline();
    let handled = false;

    if (timeline && typeof timeline.seek === 'function') {
      try {
        timeline.seek(targetTime, false);
        if (action === 'play' || action === 'restart') timeline.play();
        else timeline.pause();
        handled = true;
      } catch (_) {}
    } else if (window.gsap && window.gsap.globalTimeline && typeof window.gsap.globalTimeline.seek === 'function') {
      try {
        window.gsap.globalTimeline.seek(targetTime, false);
        if (action === 'play' || action === 'restart') window.gsap.globalTimeline.play();
        else window.gsap.globalTimeline.pause();
        handled = true;
      } catch (_) {}
    }

    if (!handled || action !== 'play') seekCssAnimations(targetTime);
    sendStatus(targetTime, action === 'play' || action === 'restart');
  }

  window.addEventListener('message', (event) => {
    const data = event.data || {};
    if (data.type !== TYPE) return;
    if (data.action === 'restart') controlTimeline('restart', 0);
    else if (data.action === 'play') controlTimeline('play', data.time);
    else if (data.action === 'pause') controlTimeline('pause', data.time);
    else if (data.action === 'seek') controlTimeline('seek', data.time);
  });

  window.addEventListener('load', () => sendStatus(0, true));
})();
</script>`;
}

function injectPreviewControls(html, meta) {
  const script = previewControlScript(meta);
  if (/<\/body>/i.test(html)) return html.replace(/<\/body>/i, `${script}</body>`);
  if (/<\/html>/i.test(html)) return html.replace(/<\/html>/i, `${script}</html>`);
  return `${html}${script}`;
}

function authBlocked(res) {
  res.status(503).json({ error: `Anthropic credentials not configured. ${AUTH_OPTIONS_HINT}` });
}

// GET /api/visuals — all visual metadata, newest first
router.get('/', (_req, res) => {
  if (!fs.existsSync(config.visualsDir)) return res.json([]);
  const visuals = fs
    .readdirSync(config.visualsDir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => readJson(path.join(config.visualsDir, f)))
    .filter(Boolean)
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  res.json(visuals);
});

// POST /api/visuals — async Claude generation job. Accepts JSON or multipart
// (field `attachments` for pasted/uploaded reference files).
router.post('/', upload.array('attachments', MAX_FILES), (req, res) => {
  const b = req.body || {};
  const design_system_id = b.design_system_id;
  const prompt = b.prompt;
  const duration_seconds = Number(b.duration_seconds);
  const width = Number(b.width) || 1920;
  const height = Number(b.height) || 1080;
  const fps = Number(b.fps) || 30;
  if (!design_system_id || !prompt || !duration_seconds) {
    return res.status(400).json({ error: 'design_system_id, prompt, and duration_seconds are required' });
  }
  if (!loadDesignSystem(design_system_id)) {
    return res.status(404).json({ error: `design system not found: ${design_system_id}` });
  }
  if (config.authSource() === 'none') return authBlocked(res);

  let attachments;
  try { attachments = collectAttachments(req); } catch (err) { return res.status(400).json({ error: err.message }); }

  const job = createJob('generate', {
    design_system_id, prompt, duration_seconds, width, height, fps,
    attachment_names: attachments.map((a) => a.name),
  });
  enqueueJob(job.id, async () => {
    updateJob(job.id, { stage: 'generating', progress: 5 });
    const { visualId, metadata } = await generateVisual({
      designSystemId: design_system_id,
      prompt,
      durationSeconds: duration_seconds,
      width,
      height,
      fps,
      attachments,
      onEvent: (event) => appendJobEvent(job.id, event),
    });
    updateJob(job.id, { visual_id: visualId, usage: metadata.usage });
  });

  res.status(202).location(`/api/jobs/${job.id}`).json({ job_id: job.id });
});

// POST /api/visuals/:id/revise — chat-style iteration on an existing visual
router.post('/:id/revise', (req, res) => {
  const { feedback } = req.body || {};
  const id = req.params.id;
  if (!feedback) return res.status(400).json({ error: 'feedback is required' });
  const meta = readJson(path.join(config.visualsDir, `${id}.json`));
  if (!meta) return res.status(404).json({ error: 'visual not found' });
  if (config.authSource() === 'none') return authBlocked(res);

  const job = createJob('revise', {
    parent_visual_id: id,
    feedback,
    design_system_id: meta.design_system_id,
  });
  enqueueJob(job.id, async () => {
    updateJob(job.id, { stage: 'generating', progress: 5 });
    const { visualId, metadata } = await reviseVisual({
      visualId: id,
      feedback,
      onEvent: (event) => appendJobEvent(job.id, event),
    });
    updateJob(job.id, { visual_id: visualId, usage: metadata.usage });
  });

  res.status(202).location(`/api/jobs/${job.id}`).json({ job_id: job.id });
});

router.get('/:id', (req, res) => {
  const meta = readJson(path.join(config.visualsDir, `${req.params.id}.json`));
  if (!meta) return res.status(404).json({ error: 'visual not found' });
  res.json(meta);
});

router.get('/:id/html', (req, res) => {
  const meta = readJson(path.join(config.visualsDir, `${req.params.id}.json`));
  const source = path.join(config.visualsDir, `${req.params.id}.source.html`);
  const packaged = path.join(config.visualsDir, `${req.params.id}.html`);
  const wantsSource = req.query.source === '1' || req.query.preview === '1';
  const file = wantsSource && fs.existsSync(source) ? source : packaged;
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'visual not found' });
  if (req.query.preview === '1' && meta) {
    return res.type('html').send(injectPreviewControls(fs.readFileSync(file, 'utf8'), meta));
  }
  res.type('html').sendFile(file);
});

router.delete('/:id', (req, res) => {
  const htmlPath = path.join(config.visualsDir, `${req.params.id}.html`);
  const jsonPath = path.join(config.visualsDir, `${req.params.id}.json`);
  if (!fs.existsSync(htmlPath) && !fs.existsSync(jsonPath)) {
    return res.status(404).json({ error: 'visual not found' });
  }
  fs.rmSync(htmlPath, { force: true });
  fs.rmSync(path.join(config.visualsDir, `${req.params.id}.source.html`), { force: true });
  fs.rmSync(jsonPath, { force: true });
  res.json({ deleted: true });
});

module.exports = router;
