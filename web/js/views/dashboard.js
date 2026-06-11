'use strict';

import { api } from '../api.js';
import { el, badge, errorBox } from '../ui.js';
import { state } from '../app.js';

export async function render(main) {
  main.append(el('h1', { text: 'Dashboard' }), el('p', { class: 'sub', text: 'Local design-system → visual → video pipeline.' }));

  const grid = el('div', { class: 'grid cols-3' });
  main.append(grid);

  // Health card
  const h = state.health || (await api('/api/health').catch(() => null));
  const healthCard = el('div', { class: 'card' }, el('h3', { text: 'Server' }));
  if (h) {
    healthCard.append(el('div', { class: 'kv' },
      el('span', { class: 'k', text: 'version' }), el('span', { text: h.version }),
      el('span', { class: 'k', text: 'ffmpeg' }), badge(h.ffmpeg ? 'ok' : 'missing', h.ffmpeg ? 'ok' : 'error'),
      el('span', { class: 'k', text: 'chrome' }), el('span', { class: 'mono', text: h.chrome ? '…' + h.chrome.slice(-34) : 'MISSING' }),
      el('span', { class: 'k', text: 'engine' }), el('span', { text: h.renderEngine }),
    ));
  } else {
    healthCard.append(el('div', { class: 'error-text', text: 'server unreachable' }));
  }
  grid.append(healthCard);

  // Auth card
  const authResult = el('div');
  const testBtn = el('button', {
    class: 'ghost',
    text: 'Test credentials',
    onclick: async () => {
      testBtn.disabled = true;
      authResult.replaceChildren(el('span', { class: 'muted', text: 'testing…' }));
      try {
        const t = await api('/api/auth/test');
        authResult.replaceChildren(
          t.ok
            ? el('div', {}, badge('ok', 'ok'), el('span', { class: 'muted', text: `  authenticated via ${t.source}` }))
            : errorBox(new Error(t.error)),
        );
      } catch (err) {
        authResult.replaceChildren(errorBox(err));
      }
      testBtn.disabled = false;
    },
  });
  grid.append(el('div', { class: 'card' },
    el('h3', { text: 'Anthropic auth' }),
    el('div', { style: 'margin-bottom:12px' }, badge(state.auth, state.auth)),
    testBtn,
    el('div', { style: 'margin-top:10px' }, authResult),
  ));

  // Counts card
  const countsCard = el('div', { class: 'card' }, el('h3', { text: 'Library' }));
  grid.append(countsCard);
  try {
    const [ds, visuals, jobs] = await Promise.all([
      api('/api/design-systems'),
      api('/api/visuals'),
      api('/api/jobs'),
    ]);
    countsCard.append(el('div', { class: 'kv' },
      el('span', { class: 'k', text: 'design systems' }), el('a', { href: '#/design-systems', text: String(ds.length) }),
      el('span', { class: 'k', text: 'visuals' }), el('a', { href: '#/visuals', text: String(visuals.length) }),
      el('span', { class: 'k', text: 'jobs' }), el('a', { href: '#/jobs', text: String(jobs.length) }),
    ));
  } catch (err) {
    countsCard.append(errorBox(err));
  }
}
