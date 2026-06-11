'use strict';

import { api, pollJob } from '../api.js';
import { el, badge, progressBar, scaledPreview, authGuard, errorBox, attachmentPicker, jobTranscript } from '../ui.js';

const PRESETS = [
  { label: '1920 × 1080 (landscape)', w: 1920, h: 1080 },
  { label: '1080 × 1920 (vertical)', w: 1080, h: 1920 },
  { label: '1080 × 1080 (square)', w: 1080, h: 1080 },
];

let activePoll = null;

export async function render(main) {
  main.append(el('h1', { text: 'Generate' }),
    el('p', { class: 'sub', text: 'Claude writes an animated visual grounded in the selected design system.' }));

  const systems = await api('/api/design-systems');
  const dsSelect = el('select', {}, systems.map((d) => el('option', { value: d.id, text: d.name })));
  const promptInput = el('textarea', { placeholder: 'e.g. animated stat card: revenue counts up to $1.2M with a rising spark line' });
  const durationInput = el('input', { type: 'number', value: '6', min: '1', max: '60', step: '0.5' });
  const fpsInput = el('input', { type: 'number', value: '30', min: '10', max: '60' });
  const presetSelect = el('select', {}, PRESETS.map((p, i) => el('option', { value: String(i), text: p.label })));

  const result = el('div');
  const picker = attachmentPicker();
  promptInput.addEventListener('paste', picker.onPaste);
  const fieldset = el('fieldset', {},
    el('div', { class: 'row' },
      el('label', {}, 'Design system', dsSelect),
      el('label', {}, 'Canvas', presetSelect),
      el('label', {}, 'Duration (s)', durationInput),
      el('label', {}, 'FPS', fpsInput),
    ),
    el('div', { class: 'row' }, el('label', {}, 'Brief', promptInput)),
    picker.element,
    el('button', { text: 'Generate visual' }),
  );
  const form = el('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      const preset = PRESETS[Number(presetSelect.value)];
      result.replaceChildren(el('div', { class: 'card' }, el('h3', { text: 'Generating…' }), progressBar(5),
        el('div', { class: 'stage-label', text: 'Claude is writing the visual (often 1–3 minutes)…' })));
      try {
        const fields = {
          design_system_id: dsSelect.value,
          prompt: promptInput.value,
          duration_seconds: Number(durationInput.value),
          width: preset.w,
          height: preset.h,
          fps: Number(fpsInput.value),
        };
        let opts;
        if (picker.files.length) {
          const fd = new FormData();
          for (const [k, v] of Object.entries(fields)) fd.append(k, v);
          for (const f of picker.files) fd.append('attachments', f);
          opts = { method: 'POST', formData: fd };
        } else {
          opts = { method: 'POST', body: fields };
        }
        const { job_id } = await api('/api/visuals', opts);
        activePoll = pollJob(job_id, (job) => {
          const transcript = jobTranscript(job);
          result.replaceChildren(el('div', { class: 'card' },
            el('h3', { text: `Job ${job.status}` }), progressBar(Math.max(job.progress, 8)),
            el('div', { class: 'stage-label', text: job.stage || 'queued' }),
            transcript));
        });
        const job = await activePoll.promise;
        const meta = await api(`/api/visuals/${job.visual_id}`);
        const usage = (meta.usage || []).map((u, i) =>
          el('tr', {}, el('td', { text: `call ${i + 1}` }),
            el('td', { text: String(u.input_tokens) }), el('td', { text: String(u.output_tokens) }),
            el('td', { text: String(u.cache_read_input_tokens || 0) })));
        result.replaceChildren(el('div', { class: 'card' },
          el('h3', {}, 'Generated ', badge(meta.repaired ? 'repaired once' : 'clean pass', meta.repaired ? 'queued' : 'ok')),
          scaledPreview(meta.id, meta.width, meta.height, { durationSeconds: meta.duration_seconds, fps: meta.fps }),
          el('table', { style: 'margin-top:14px;max-width:460px' },
            el('tr', {}, el('th', { text: '' }), el('th', { text: 'in' }), el('th', { text: 'out' }), el('th', { text: 'cache read' })),
            usage),
          el('div', { style: 'margin-top:14px' },
            el('a', { class: 'btn', href: `#/visuals/${meta.id}`, text: 'Open visual (revise / render)' })),
        ));
      } catch (err) {
        result.replaceChildren(el('div', { class: 'card' }, errorBox(err)));
      }
    },
  }, fieldset);

  const card = el('div', { class: 'card' }, form);
  main.append(card, result);
  if (!systems.length) {
    fieldset.disabled = true;
    card.append(el('div', { class: 'auth-note' }, 'Import a ', el('a', { href: '#/design-systems', text: 'design system' }), ' first.'));
  } else {
    authGuard(fieldset);
  }

  return () => { if (activePoll) activePoll.stop(); activePoll = null; };
}
