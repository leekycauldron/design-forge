'use strict';

const log = require('../lib/log');
const { updateJob } = require('./jobStore');

// Best-effort webhook delivery for n8n-style workflows. Never fails the job.
async function deliverCallback(job) {
  const url = job && job.params && job.params.callback_url;
  if (!url) return;

  const payload = {
    job_id: job.id,
    status: job.status,
    visual_id: job.visual_id,
    output_url: job.status === 'complete' ? job.output_url : null,
    error: job.error,
  };

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        log.info(`callback delivered for job ${job.id} -> ${url}`);
        return;
      }
      throw new Error(`HTTP ${res.status}`);
    } catch (err) {
      log.warn(`callback attempt ${attempt}/3 failed for job ${job.id}: ${err.message}`);
      if (attempt === 3) {
        updateJob(job.id, {
          warnings: [...(job.warnings || []), `callback delivery failed: ${err.message}`],
        });
      } else {
        await new Promise((r) => setTimeout(r, 5000));
      }
    }
  }
}

module.exports = { deliverCallback };
