'use strict';

import { api, pollJob } from '../api.js';
import { el, badge, progressBar, scaledPreview, fmtDate, shortId, authGuard, errorBox, jobTranscript } from '../ui.js';

let activePolls = [];

async function renderList(main) {
  main.append(el('h1', { text: 'Visuals' }),
    el('p', { class: 'sub', text: 'Generated visuals and their revisions.' }));
  const visuals = await api('/api/visuals');
  if (!visuals.length) {
    main.append(el('div', { class: 'card' }, el('div', { class: 'empty' }, 'No visuals yet — ', el('a', { href: '#/generate', text: 'generate one' }), '.')));
    return;
  }
  const card = el('div', { class: 'card' });
  const tbl = el('table', {},
    el('tr', {}, el('th', { text: 'Brief' }), el('th', { text: 'System' }), el('th', { text: 'Spec' }), el('th', { text: 'Created' }), el('th')));
  for (const v of visuals) {
    tbl.append(el('tr', {},
      el('td', {}, el('a', { href: `#/visuals/${v.id}`, text: (v.feedback || v.prompt || '').slice(0, 70) || shortId(v.id) }),
        v.parent_id ? el('span', {}, ' ', badge('revision', 'accent')) : null),
      el('td', { class: 'mono', text: v.design_system_id }),
      el('td', { class: 'mono', text: `${v.width}×${v.height} · ${v.duration_seconds}s · ${v.fps}fps` }),
      el('td', { class: 'muted', text: fmtDate(v.created_at) }),
      el('td', {}, el('a', { href: `#/visuals/${v.id}`, text: 'open' })),
    ));
  }
  card.append(tbl);
  main.append(card);
}

function lineageStrip(all, meta) {
  const rootId = meta.revision_of || meta.id;
  const chain = all
    .filter((v) => v.id === rootId || v.revision_of === rootId)
    .sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
  if (chain.length < 2) return null;
  const strip = el('div', { class: 'lineage' }, el('span', { class: 'muted', text: 'lineage:' }));
  chain.forEach((v, i) => {
    if (i) strip.append(el('span', { class: 'muted', text: '→' }));
    const label = i === 0 ? 'original' : `rev ${i}`;
    strip.append(v.id === meta.id
      ? el('span', { class: 'node current', text: label })
      : el('a', { class: 'node', href: `#/visuals/${v.id}`, text: label }));
  });
  return strip;
}

async function renderDetail(main, id) {
  const [meta, all] = await Promise.all([api(`/api/visuals/${id}`), api('/api/visuals')]);

  main.append(
    el('h1', { text: meta.parent_id ? 'Visual (revision)' : 'Visual' }),
    el('p', { class: 'sub' },
      el('span', { class: 'mono', text: `${meta.width}×${meta.height} · ${meta.duration_seconds}s · ${meta.fps}fps · ` }),
      el('a', { href: `#/design-systems/${meta.design_system_id}`, text: meta.design_system_id })),
  );

  const lineage = lineageStrip(all, meta);
  if (lineage) main.append(el('div', { class: 'card' }, lineage));

  // Brief / feedback (textContent only — never markdown)
  main.append(el('div', { class: 'card' },
    el('h3', { text: 'Brief' }), el('p', { text: meta.prompt }),
    meta.feedback ? el('div', {}, el('h3', { text: 'Revision feedback' }), el('p', { text: meta.feedback })) : null,
    (meta.attachments && meta.attachments.length)
      ? el('div', {}, el('h3', { text: 'Built from' }),
          el('div', { class: 'chips' }, meta.attachments.map((a) => badge(`${a.name} (${a.type})`, 'accent'))))
      : null,
  ));

  // Preview / code tabs
  const body = el('div');
  const previewBtn = el('button', { class: 'active', text: 'Preview' });
  const codeBtn = el('button', { text: 'Code (read-only)' });
  const showPreview = () => {
    previewBtn.classList.add('active'); codeBtn.classList.remove('active');
    body.replaceChildren(scaledPreview(meta.id, meta.width, meta.height, { durationSeconds: meta.duration_seconds, fps: meta.fps }));
  };
  previewBtn.addEventListener('click', showPreview);
  codeBtn.addEventListener('click', async () => {
    codeBtn.classList.add('active'); previewBtn.classList.remove('active');
    const res = await fetch(`/api/visuals/${meta.id}/html`);
    const pre = el('pre', { class: 'code' });
    pre.textContent = await res.text();
    body.replaceChildren(pre);
  });
  main.append(el('div', { class: 'card' }, el('div', { class: 'tabs' }, previewBtn, codeBtn), body));
  showPreview();

  // Revise via chat
  const feedbackInput = el('textarea', { placeholder: 'e.g. make the headline larger, slow the entrance, use the accent color for the number' });
  const reviseStatus = el('div');
  const reviseFieldset = el('fieldset', {},
    el('div', { class: 'row' }, el('label', {}, 'Feedback for Claude', feedbackInput)),
    el('button', { text: 'Generate revision' }),
  );
  const reviseForm = el('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      reviseStatus.replaceChildren(progressBar(8), el('div', { class: 'stage-label', text: 'revising…' }));
      try {
        const { job_id } = await api(`/api/visuals/${meta.id}/revise`, { method: 'POST', body: { feedback: feedbackInput.value } });
        const poll = pollJob(job_id, (job) => {
          const transcript = jobTranscript(job);
          reviseStatus.replaceChildren(progressBar(Math.max(job.progress, 8)), el('div', { class: 'stage-label', text: job.stage || job.status }), transcript);
        });
        activePolls.push(poll);
        const job = await poll.promise;
        location.hash = `#/visuals/${job.visual_id}`;
      } catch (err) {
        reviseStatus.replaceChildren(errorBox(err));
      }
    },
  }, reviseFieldset);
  const reviseCard = el('div', { class: 'card' }, el('h2', { text: 'Revise via chat' }), reviseForm, reviseStatus);
  main.append(reviseCard);
  authGuard(reviseFieldset);

  // Render to MP4 + delete
  const renderStatus = el('div');
  const renderBtn = el('button', {
    text: 'Render to MP4',
    onclick: async () => {
      renderBtn.disabled = true;
      renderStatus.replaceChildren(progressBar(2), el('div', { class: 'stage-label', text: 'queued…' }));
      try {
        const { job_id } = await api('/api/renders', { method: 'POST', body: { visual_id: meta.id } });
        const poll = pollJob(job_id, (job) => {
          const transcript = jobTranscript(job);
          renderStatus.replaceChildren(progressBar(job.progress), el('div', { class: 'stage-label', text: job.stage || job.status }), transcript);
        });
        activePolls.push(poll);
        const job = await poll.promise;
        renderStatus.replaceChildren(
          el('video', { controls: true, src: `/api/jobs/${job.id}/output?inline=1` }),
          el('div', { style: 'margin-top:10px' }, el('a', { href: `/api/jobs/${job.id}/output`, text: 'Download MP4' })),
        );
      } catch (err) {
        renderStatus.replaceChildren(errorBox(err));
      }
      renderBtn.disabled = false;
    },
  });
  const deleteBtn = el('button', {
    class: 'danger', text: 'Delete visual',
    onclick: async () => {
      if (!confirm('Delete this visual?')) return;
      await api(`/api/visuals/${meta.id}`, { method: 'DELETE' });
      location.hash = '#/visuals';
    },
  });
  main.append(el('div', { class: 'card' },
    el('h2', { text: 'Render' }),
    el('div', { class: 'row', style: 'display:flex;gap:10px' }, renderBtn, deleteBtn),
    renderStatus));
}

export async function render(main, id) {
  activePolls = [];
  try {
    if (id) await renderDetail(main, id);
    else await renderList(main);
  } catch (err) {
    main.append(errorBox(err));
  }
  return () => { activePolls.forEach((p) => p.stop()); activePolls = []; };
}
