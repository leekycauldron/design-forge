'use strict';

const path = require('path');
const fs = require('fs');

// Fallback engine (RENDER_ENGINE=cdp-virtual-time): Chrome's experimental
// Emulation.setVirtualTimePolicy. The page must already be loaded when this is
// called; per-frame we grant a virtual-time budget of 1000/fps ms and screenshot
// when it expires. Known fragility with the new headless compositor — the clock
// shim is the primary engine; this exists for A/B comparison.
async function captureFramesCdp(page, { totalFrames, fps, framesDir, onProgress = () => {} }) {
  const cdp = await page.createCDPSession();

  const grantBudget = (budget) =>
    new Promise(async (resolve, reject) => {
      const onExpired = () => { cdp.off('Emulation.virtualTimeBudgetExpired', onExpired); resolve(); };
      cdp.on('Emulation.virtualTimeBudgetExpired', onExpired);
      try {
        await cdp.send('Emulation.setVirtualTimePolicy', {
          policy: 'pauseIfNetworkFetchesPending',
          budget,
          maxVirtualTimeTaskStarvationCount: 1000000,
        });
      } catch (err) {
        cdp.off('Emulation.virtualTimeBudgetExpired', onExpired);
        reject(err);
      }
    });

  // Pause the clock, then let pending work settle with a small initial budget.
  await cdp.send('Emulation.setVirtualTimePolicy', { policy: 'pause' });
  await grantBudget(100);

  const dt = 1000 / fps;
  for (let i = 0; i < totalFrames; i++) {
    if (i > 0) await grantBudget(dt);
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(framesDir, `frame_${String(i).padStart(6, '0')}.png`), Buffer.from(data, 'base64'));
    onProgress(Math.round(((i + 1) / totalFrames) * 90));
  }
  await cdp.detach().catch(() => {});
}

module.exports = { captureFramesCdp };
