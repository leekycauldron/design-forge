'use strict';

export async function api(path, { method = 'GET', body, formData } = {}) {
  const opts = { method };
  if (formData) {
    opts.body = formData;
  } else if (body !== undefined) {
    opts.headers = { 'content-type': 'application/json' };
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(path, opts);
  let data = null;
  try { data = await res.json(); } catch { /* non-JSON */ }
  if (!res.ok) throw new Error((data && data.error) || `HTTP ${res.status}`);
  return data;
}

// Poll one job to a terminal state. Pauses while the tab is hidden.
export function pollJob(jobId, onUpdate, interval = 1000) {
  let stopped = false;
  const promise = new Promise((resolve, reject) => {
    const tick = async () => {
      if (stopped) return reject(new Error('polling stopped'));
      if (document.hidden) return setTimeout(tick, interval);
      let job;
      try {
        job = await api(`/api/jobs/${jobId}`);
      } catch (err) {
        return reject(err);
      }
      if (onUpdate) onUpdate(job);
      if (job.status === 'complete') return resolve(job);
      if (job.status === 'error') return reject(new Error(job.error || 'job failed'));
      setTimeout(tick, interval);
    };
    tick();
  });
  return { promise, stop: () => { stopped = true; } };
}

// Repeatedly refresh a list; 1s cadence while anything is active, 4s otherwise.
export function pollList(fetchAndRender, { activeMs = 1000, idleMs = 4000 } = {}) {
  let stopped = false;
  const tick = async () => {
    if (stopped) return;
    let anyActive = false;
    if (!document.hidden) {
      try { anyActive = await fetchAndRender(); } catch { /* view handles errors */ }
    }
    setTimeout(tick, anyActive ? activeMs : idleMs);
  };
  tick();
  return { stop: () => { stopped = true; } };
}
