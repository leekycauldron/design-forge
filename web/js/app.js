'use strict';

import { api } from './api.js';
import { startRouter } from './router.js';

export const state = { auth: 'none', health: null };

function renderBanner() {
  const banner = document.getElementById('banner');
  if (state.auth === 'none') {
    banner.hidden = false;
    banner.innerHTML =
      'Generation disabled — no Anthropic credentials. Set <code>ANTHROPIC_API_KEY</code> in ' +
      '<code>.env</code> or run <code>ant auth login</code> (picked up automatically, no restart). ' +
      'Inspection, rendering, and jobs still work.';
  } else {
    banner.hidden = true;
  }
}

async function refreshHealth() {
  try {
    const health = await api('/api/health');
    state.health = health;
    const changed = state.auth !== health.anthropicAuth;
    state.auth = health.anthropicAuth;
    if (changed || document.getElementById('banner').hidden === (state.auth === 'none')) renderBanner();
  } catch {
    // server unreachable; leave last known state
  }
}

(async () => {
  await refreshHealth();
  renderBanner();
  startRouter();
  setInterval(refreshHealth, 30000); // picks up `ant auth login` while running
})();
