'use strict';

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const config = require('../config');
const { atomicWriteJson, readJson, ensureDir } = require('../lib/fsUtils');

const cache = new Map();

function jobPath(id) {
  return path.join(config.jobsDir, `${id}.json`);
}

function createJob(type, params = {}, extra = {}) {
  const now = new Date().toISOString();
  const job = {
    id: crypto.randomUUID(),
    type,
    status: 'queued',
    stage: null,
    progress: 0,
    params,
    design_system_id: extra.design_system_id || params.design_system_id || null,
    visual_id: extra.visual_id || null,
    output_path: null,
    output_url: null,
    warnings: [],
    usage: null,
    events: [],
    error: null,
    created_at: now,
    updated_at: now,
  };
  job.output_url = `/api/jobs/${job.id}/output`;
  cache.set(job.id, job);
  atomicWriteJson(jobPath(job.id), job);
  return job;
}

function updateJob(id, patch) {
  const job = getJob(id);
  if (!job) return null;
  Object.assign(job, patch, { updated_at: new Date().toISOString() });
  atomicWriteJson(jobPath(id), job);
  return job;
}

function appendJobEvent(id, event = {}) {
  const job = getJob(id);
  if (!job) return null;
  const entry = {
    ts: new Date().toISOString(),
    type: event.type || 'info',
    message: String(event.message || '').slice(0, 4000),
  };
  if (!entry.message) return job;
  job.events = [...(job.events || []), entry].slice(-120);
  job.updated_at = entry.ts;
  atomicWriteJson(jobPath(id), job);
  return job;
}

function getJob(id) {
  if (cache.has(id)) return cache.get(id);
  const job = readJson(jobPath(id));
  if (job) cache.set(id, job);
  return job;
}

function listJobs({ status, type, limit = 100 } = {}) {
  ensureDir(config.jobsDir);
  const jobs = fs
    .readdirSync(config.jobsDir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => getJob(f.replace(/\.json$/, '')))
    .filter(Boolean)
    .filter((j) => (!status || j.status === status) && (!type || j.type === type))
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  return jobs.slice(0, limit);
}

// Boot-time recovery: jobs left queued/running by a previous process can never finish.
function recoverInterrupted() {
  let n = 0;
  for (const job of listJobs({ limit: 10000 })) {
    if (job.status === 'queued' || job.status === 'running') {
      updateJob(job.id, { status: 'error', error: 'interrupted by server restart' });
      n++;
    }
  }
  return n;
}

module.exports = { createJob, updateJob, appendJobEvent, getJob, listJobs, recoverInterrupted };
