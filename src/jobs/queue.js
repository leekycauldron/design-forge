'use strict';

const config = require('../config');
const log = require('../lib/log');
const { updateJob, getJob } = require('./jobStore');

const pending = [];
let running = 0;

function pump() {
  while (running < config.renderConcurrency && pending.length > 0) {
    const task = pending.shift();
    running++;
    run(task).finally(() => {
      running--;
      pump();
    });
  }
}

async function run({ jobId, work, onFinal }) {
  updateJob(jobId, { status: 'running' });
  try {
    await work();
    updateJob(jobId, { status: 'complete', progress: 100, stage: null });
  } catch (err) {
    log.error(`job ${jobId} failed:`, err.message);
    updateJob(jobId, { status: 'error', error: String(err.message || err).slice(0, 2000) });
  }
  if (onFinal) {
    try {
      await onFinal(getJob(jobId));
    } catch (err) {
      log.warn(`job ${jobId} onFinal hook failed:`, err.message);
    }
  }
}

/**
 * Queue work for an existing job record. `work` runs with the job already
 * marked running; throwing marks the job errored. `onFinal` always runs after
 * the terminal status is persisted (used for callback_url delivery).
 */
function enqueueJob(jobId, work, onFinal = null) {
  pending.push({ jobId, work, onFinal });
  pump();
}

module.exports = { enqueueJob };
