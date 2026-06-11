'use strict';

import { api, pollList } from '../api.js';
import { el, badge, progressBar, fmtDate, shortId } from '../ui.js';

// Keyed rows updated in place, so playing <video> elements survive refreshes.
export async function render(main) {
  main.append(el('h1', { text: 'Jobs' }), el('p', { class: 'sub', text: 'Auto-refreshing. Completed renders play inline.' }));

  const card = el('div', { class: 'card' });
  const tbl = el('table', {},
    el('tr', {},
      el('th', { text: 'Job' }), el('th', { text: 'Type' }), el('th', { text: 'Status' }),
      el('th', { text: 'Progress' }), el('th', { text: 'Created' }), el('th', { text: 'Result' })));
  card.append(tbl);
  main.append(card);

  const rows = new Map(); // jobId -> { tr, statusCell, progressCell, resultCell, lastStatus }

  function resultFor(job) {
    if (job.status === 'error') return el('div', { class: 'error-text', text: (job.error || '').slice(0, 200) });
    if (job.status !== 'complete') return el('span', { class: 'muted', text: job.stage || '—' });
    if ((job.type === 'render' || job.type === 'pipeline') && job.output_path) {
      return el('div', { style: 'max-width:380px' },
        el('video', { controls: true, preload: 'metadata', src: `/api/jobs/${job.id}/output?inline=1` }),
        el('a', { href: `/api/jobs/${job.id}/output`, text: 'Download MP4' }));
    }
    if (job.visual_id) return el('a', { href: `#/visuals/${job.visual_id}`, text: 'open visual' });
    return el('span', { class: 'muted', text: 'done' });
  }

  function upsert(job) {
    let row = rows.get(job.id);
    if (!row) {
      const statusCell = el('td');
      const progressCell = el('td', { style: 'min-width:130px' });
      const resultCell = el('td');
      const tr = el('tr', {},
        el('td', { class: 'mono', text: shortId(job.id) }),
        el('td', { text: job.type }),
        statusCell, progressCell,
        el('td', { class: 'muted', text: fmtDate(job.created_at) }),
        resultCell);
      // newest first: insert after the header row
      tbl.insertBefore(tr, tbl.rows[1] || null);
      row = { tr, statusCell, progressCell, resultCell, lastStatus: null, lastProgress: null };
      rows.set(job.id, row);
    }
    if (row.lastStatus !== job.status || row.lastProgress !== job.progress) {
      row.statusCell.replaceChildren(badge(job.status));
      row.progressCell.replaceChildren(
        job.status === 'running' || job.status === 'queued' ? progressBar(job.progress) : el('span', { class: 'muted', text: `${job.progress}%` }));
      if (row.lastStatus !== job.status) row.resultCell.replaceChildren(resultFor(job));
      row.lastStatus = job.status;
      row.lastProgress = job.progress;
    }
  }

  const empty = el('div', { class: 'empty', text: 'No jobs yet.' });
  const poller = pollList(async () => {
    const jobs = await api('/api/jobs');
    if (!jobs.length) { if (!empty.isConnected) card.append(empty); return false; }
    if (empty.isConnected) empty.remove();
    // upsert oldest-first so newest ends up at the top
    [...jobs].reverse().forEach(upsert);
    return jobs.some((j) => j.status === 'queued' || j.status === 'running');
  });

  return () => poller.stop();
}
