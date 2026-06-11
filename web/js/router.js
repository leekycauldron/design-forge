'use strict';

import * as dashboard from './views/dashboard.js';
import * as designSystems from './views/designSystems.js';
import * as generate from './views/generate.js';
import * as visuals from './views/visuals.js';
import * as jobs from './views/jobs.js';
import * as pipeline from './views/pipeline.js';

const routes = [
  { match: /^#\/$/, view: dashboard, nav: '#/' },
  { match: /^#\/design-systems$/, view: designSystems, nav: '#/design-systems' },
  { match: /^#\/design-systems\/([^/]+)$/, view: designSystems, nav: '#/design-systems', detail: true },
  { match: /^#\/generate$/, view: generate, nav: '#/generate' },
  { match: /^#\/visuals$/, view: visuals, nav: '#/visuals' },
  { match: /^#\/visuals\/([^/]+)$/, view: visuals, nav: '#/visuals', detail: true },
  { match: /^#\/jobs$/, view: jobs, nav: '#/jobs' },
  { match: /^#\/pipeline$/, view: pipeline, nav: '#/pipeline' },
];

let cleanup = null;

async function navigate() {
  const hash = location.hash || '#/';
  const route = routes.find((r) => r.match.test(hash)) || routes[0];
  const param = (hash.match(route.match) || [])[1] || null;

  // unmount: stop pollers, drop preview iframes
  if (cleanup) { try { cleanup(); } catch { /* ignore */ } cleanup = null; }
  const main = document.getElementById('view');
  main.replaceChildren();

  document.querySelectorAll('nav a').forEach((a) => {
    a.classList.toggle('active', a.getAttribute('href') === route.nav);
  });

  cleanup = (await route.view.render(main, param)) || null;
}

export function startRouter() {
  window.addEventListener('hashchange', navigate);
  navigate();
}
