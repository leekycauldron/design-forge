'use strict';

import { api, pollJob } from '../api.js';
import { el, progressBar, authGuard, errorBox, attachmentPicker, jobTranscript } from '../ui.js';

const PRESETS = [
  { label: '1920 × 1080 (landscape)', w: 1920, h: 1080 },
  { label: '1080 × 1920 (vertical)', w: 1080, h: 1920 },
  { label: '1080 × 1080 (square)', w: 1080, h: 1080 },
];

const STAGE_HINT = {
  generating: 'Claude is writing the visual…',
  rendering: 'capturing frames in headless Chrome…',
  encoding: 'encoding MP4 with FFmpeg…',
};

let activePoll = null;

export async function render(main) {
  main.append(el('h1', { text: 'Pipeline' }),
    el('p', { class: 'sub', text: 'One shot: brief → Claude visual → deterministic MP4. The same endpoint n8n calls.' }));

  const systems = await api('/api/design-systems');
  const dsSelect = el('select', {}, systems.map((d) => el('option', { value: d.id, text: d.name })));
  const promptInput = el('textarea', { placeholder: 'what should this video show?' });
  const durationInput = el('input', { type: 'number', value: '6', min: '1', max: '60', step: '0.5' });
  const presetSelect = el('select', {}, PRESETS.map((p, i) => el('option', { value: String(i), text: p.label })));
  const result = el('div');
  const picker = attachmentPicker();
  promptInput.addEventListener('paste', picker.onPaste);

  const fieldset = el('fieldset', {},
    el('div', { class: 'row' },
      el('label', {}, 'Design system', dsSelect),
      el('label', {}, 'Canvas', presetSelect),
      el('label', {}, 'Duration (s)', durationInput)),
    el('div', { class: 'row' }, el('label', {}, 'Brief', promptInput)),
    picker.element,
    el('button', { text: 'Run pipeline' }),
  );
  const form = el('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      const preset = PRESETS[Number(presetSelect.value)];
      result.replaceChildren(el('div', { class: 'card' }, el('h3', { text: 'Running…' }), progressBar(2)));
      try {
        const fields = {
          design_system_id: dsSelect.value,
          prompt: promptInput.value,
          duration_seconds: Number(durationInput.value),
          width: preset.w,
          height: preset.h,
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
        const { job_id } = await api('/api/pipeline', opts);
        activePoll = pollJob(job_id, (job) => {
          const transcript = jobTranscript(job);
          result.replaceChildren(el('div', { class: 'card' },
            el('h3', { text: `Pipeline — ${job.stage || job.status}` }),
            progressBar(Math.max(job.progress, 3)),
            el('div', { class: 'stage-label', text: STAGE_HINT[job.stage] || job.status }),
            transcript));
        });
        const job = await activePoll.promise;
        result.replaceChildren(el('div', { class: 'card' },
          el('h3', { text: 'Done' }),
          el('video', { controls: true, src: `/api/jobs/${job.id}/output?inline=1` }),
          el('div', { style: 'margin-top:10px;display:flex;gap:16px' },
            el('a', { href: `/api/jobs/${job.id}/output`, text: 'Download MP4' }),
            job.visual_id ? el('a', { href: `#/visuals/${job.visual_id}`, text: 'Open visual (revise)' }) : null),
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
