'use strict';

import { api, pollJob } from '../api.js';
import { el, badge, renderMarkdown, errorBox } from '../ui.js';
import { state } from '../app.js';

async function renderList(main) {
  main.append(el('h1', { text: 'Design Systems' }),
    el('p', { class: 'sub', text: 'Import exported Claude Design / claude.ai HTML files; the inspector extracts tokens, libraries, and motion.' }));

  const msg = el('div');
  const grid = el('div', { class: 'grid cols-2' });

  // Import via upload
  const fileInput = el('input', { type: 'file', accept: '.html,.htm', multiple: true });
  const nameInput = el('input', { type: 'text', placeholder: 'e.g. Meridian Editorial' });
  const uploadForm = el('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      msg.replaceChildren();
      const fd = new FormData();
      for (const f of fileInput.files) fd.append('files', f);
      fd.append('name', nameInput.value);
      try {
        const ds = await api('/api/design-systems', { method: 'POST', formData: fd });
        location.hash = `#/design-systems/${ds.id}`;
      } catch (err) { msg.replaceChildren(errorBox(err)); }
    },
  },
    el('div', { class: 'row' }, el('label', {}, 'HTML exports', fileInput)),
    el('div', { class: 'row' }, el('label', {}, 'Name', nameInput)),
    el('button', { text: 'Import & inspect' }),
  );
  grid.append(el('div', { class: 'card' }, el('h3', { text: 'Upload exports' }), uploadForm));

  // Scan inbox
  const scanName = el('input', { type: 'text', placeholder: 'name for the design system' });
  const scanForm = el('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      msg.replaceChildren();
      try {
        const ds = await api('/api/design-systems/scan', { method: 'POST', body: { name: scanName.value } });
        location.hash = `#/design-systems/${ds.id}`;
      } catch (err) { msg.replaceChildren(errorBox(err)); }
    },
  },
    el('div', { class: 'row' }, el('label', {}, 'Name', scanName)),
    el('button', { text: 'Scan inbox/ folder' }),
  );
  grid.append(el('div', { class: 'card' },
    el('h3', { text: 'Scan inbox' }),
    el('p', { class: 'muted', text: 'Drop .html files into the project inbox\\ folder first.' }),
    scanForm));

  main.append(grid, msg);

  // Existing systems
  const listCard = el('div', { class: 'card' }, el('h2', { text: 'Installed' }));
  main.append(listCard);
  const systems = await api('/api/design-systems');
  if (!systems.length) {
    listCard.append(el('div', { class: 'empty', text: 'No design systems yet — import some exports above.' }));
    return;
  }
  const tbl = el('table', {},
    el('tr', {}, el('th', { text: 'Name' }), el('th', { text: 'id' }), el('th', { text: 'Examples' }), el('th', { text: 'Guidelines' }), el('th')));
  for (const ds of systems) {
    const delBtn = el('button', {
      class: 'danger', text: 'Delete',
      onclick: async () => {
        if (!confirm(`Delete design system "${ds.name}"?`)) return;
        await api(`/api/design-systems/${ds.id}`, { method: 'DELETE' });
        location.reload();
      },
    });
    tbl.append(el('tr', {},
      el('td', {}, el('a', { href: `#/design-systems/${ds.id}`, text: ds.name })),
      el('td', { class: 'mono', text: ds.id }),
      el('td', { text: String(ds.exampleCount) }),
      el('td', {}, ds.hasGuidelines ? badge('ready', 'ok') : badge('none', '')),
      el('td', {}, delBtn),
    ));
  }
  listCard.append(tbl);
}

function swatchGrid(colors) {
  const grid = el('div', { class: 'swatches' });
  for (const c of colors.slice(0, 18)) {
    const chip = el('div', { class: 'chip' });
    chip.style.background = c.value;
    grid.append(el('div', { class: 'swatch' }, chip, el('div', { class: 'label', text: `${c.value} ×${c.count}` })));
  }
  return grid;
}

async function renderDetail(main, id) {
  const ds = await api(`/api/design-systems/${id}`);
  main.append(
    el('h1', { text: ds.name }),
    el('p', { class: 'sub' }, el('span', { class: 'mono', text: ds.id }), ` · ${ds.exampleCount} example(s) · imported ${ds.created_at.slice(0, 10)}`),
  );

  const grid = el('div', { class: 'grid cols-2' });
  main.append(grid);

  // Colors
  const colorCard = el('div', { class: 'card' }, el('h3', { text: 'Colors' }), swatchGrid(ds.tokens.colors || []));
  const vars = Object.entries(ds.tokens.cssVariables || {});
  if (vars.length) {
    const tbl = el('table', {});
    for (const [k, v] of vars.slice(0, 24)) {
      const chip = el('span', { class: 'badge mono', text: v.length > 38 ? v.slice(0, 38) + '…' : v });
      if (/^#|^rgb|^hsl|^ok/.test(v.trim())) chip.style.borderLeft = `14px solid ${v}`;
      tbl.append(el('tr', {}, el('td', { class: 'mono', text: k }), el('td', {}, chip)));
    }
    colorCard.append(el('h3', { text: 'CSS variables', style: 'margin-top:16px' }), tbl);
  }
  grid.append(colorCard);

  // Typography + libraries
  const right = el('div', {});
  const fontsCard = el('div', { class: 'card' }, el('h3', { text: 'Typography' }),
    el('div', { class: 'chips' },
      (ds.libraries.fonts || []).map((f) => badge(`${f.family} ${f.weights ? '(' + f.weights + ')' : ''}`, 'accent')),
      (ds.tokens.fontFamilies || []).map((f) => badge(`${f.value} ×${f.count}`)),
    ));
  const libsCard = el('div', { class: 'card' }, el('h3', { text: 'Libraries (generation whitelist)' }),
    el('div', { class: 'chips' },
      (ds.libraries.scripts || []).map((s) => badge(s.package ? `${s.package}@${s.version}` : s.url.slice(0, 50), 'accent')),
      (ds.libraries.styles || []).map((s) => badge(s.package ? `${s.package}@${s.version}` : s.url.slice(0, 50))),
    ),
    el('h3', { text: 'Detected usage', style: 'margin-top:14px' }),
    el('div', { class: 'chips' }, (ds.libraries.detectedUsage || []).map((u) => badge(u))),
  );
  const motionCard = el('div', { class: 'card' }, el('h3', { text: 'Motion language' }),
    el('div', { class: 'chips' },
      (ds.motion.keyframes || []).map((k) => badge(`@${k.name}`, 'accent')),
      (ds.motion.durations || []).slice(0, 8).map((d) => badge(`${d.value} ×${d.count}`)),
      (ds.motion.easings || []).slice(0, 8).map((e2) => badge(`${e2.value} ×${e2.count}`)),
    ));
  right.append(fontsCard, libsCard, motionCard);
  grid.append(right);

  // Guidelines
  const gCard = el('div', { class: 'card' }, el('h2', { text: 'Guidelines' }));
  main.append(gCard);
  if (ds.guidelines) {
    gCard.append(renderMarkdown(ds.guidelines));
  } else {
    const status = el('div', { style: 'margin-top:10px' });
    const genBtn = el('button', {
      text: 'Generate guidelines with Claude',
      onclick: async () => {
        genBtn.disabled = true;
        try {
          const { job_id } = await api(`/api/design-systems/${id}/guidelines`, { method: 'POST', body: {} });
          status.replaceChildren(el('span', { class: 'muted', text: 'generating…' }));
          await pollJob(job_id, () => {}).promise;
          location.reload();
        } catch (err) {
          status.replaceChildren(errorBox(err));
          genBtn.disabled = false;
        }
      },
    });
    if (state.auth === 'none') {
      genBtn.disabled = true;
      status.append(el('div', { class: 'auth-note', text: 'Requires Anthropic credentials (see banner).' }));
    }
    gCard.append(el('p', { class: 'muted', text: 'No guidelines.md yet — Claude writes design guidance from the extraction + examples.' }), genBtn, status);
  }
}

export async function render(main, id) {
  try {
    if (id) await renderDetail(main, id);
    else await renderList(main);
  } catch (err) {
    main.append(errorBox(err));
  }
}
