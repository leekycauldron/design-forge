'use strict';

const path = require('path');
const config = require('./config');
const { updateJob, appendJobEvent } = require('./jobs/jobStore');
const { generateVisual } = require('./generate/generator');
const { renderVisual } = require('./render/renderer');
const { ensureDir } = require('./lib/fsUtils');

/**
 * One-shot generate -> render, updating the job record through stages.
 * generating: 0-25, rendering+encoding: 25-100.
 */
async function runPipeline(jobId, params, attachments = []) {
  const { design_system_id, prompt, duration_seconds, width = 1920, height = 1080, fps = 30, audio_path = null } = params;

  updateJob(jobId, { stage: 'generating', progress: 2 });
  appendJobEvent(jobId, { type: 'stage', message: 'Starting Claude generation.' });
  const { visualId, htmlPath, metadata } = await generateVisual({
    designSystemId: design_system_id,
    prompt,
    durationSeconds: duration_seconds,
    width,
    height,
    fps,
    attachments,
    onEvent: (event) => appendJobEvent(jobId, event),
  });
  updateJob(jobId, { visual_id: visualId, usage: metadata.usage, stage: 'rendering', progress: 25 });
  appendJobEvent(jobId, { type: 'stage', message: 'Source generated. Rendering frames.' });

  const renderDir = ensureDir(path.join(config.rendersDir, jobId));
  const result = await renderVisual(htmlPath, {
    durationSeconds: duration_seconds,
    fps,
    width,
    height,
    audioPath: audio_path,
    renderDir,
    framesDir: path.join(renderDir, 'frames'),
    outPath: path.join(renderDir, `${jobId}.mp4`),
    onProgress: (pct) => {
      const stage = pct >= 92 ? 'encoding' : 'rendering';
      updateJob(jobId, { stage, progress: 25 + Math.round(pct * 0.75) });
    },
  });

  updateJob(jobId, { output_path: result.outPath, warnings: result.warnings });
  return result;
}

module.exports = { runPipeline };
