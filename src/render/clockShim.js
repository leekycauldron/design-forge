'use strict';

// Virtual-clock injection (the timesnap/timeweb technique, reimplemented).
// Injected via page.evaluateOnNewDocument BEFORE any page script runs, so every
// library captures the patched time APIs. Covers four time sources:
//   1. rAF-driven JS (GSAP ticker, anime.js, p5)  -> patched rAF + performance.now
//   2. setTimeout/setInterval choreography         -> virtual timer heap
//   3. CSS animations/transitions (compositor)     -> document.getAnimations() seek
//   4. WAAPI / Motion One                          -> same seek + DocumentTimeline override
//
// Lifecycle: "preload" mode runs in real time with virtualNow pinned at 0 so CDN
// libraries initialize and fonts load, while every animation is adopted-and-paused
// at t=0 the moment it appears (entrance animations cannot finish before capture).
// The harness then calls __vt.beginCapture() and __vt.step(dt) once per frame.

const CLOCK_SHIM_SOURCE = `(() => {
  if (window.__vt) return;
  const realRAF = window.requestAnimationFrame.bind(window);
  const RealDate = Date;
  const EPOCH = 1735689600000; // 2025-01-01T00:00:00Z — fixed so Date is deterministic
  let virtualNow = 0;
  let mode = 'preload';
  let rafQueue = [];
  let rafId = 1;
  const timers = new Map();
  let timerId = 1;
  const adopted = new WeakMap(); // Animation -> adoption time (virtual ms)

  try { performance.now = () => virtualNow; } catch (e) {}
  try {
    Object.defineProperty(DocumentTimeline.prototype, 'currentTime', {
      get: () => virtualNow,
      configurable: true,
    });
  } catch (e) {}

  window.Date = class extends RealDate {
    constructor(...a) { a.length ? super(...a) : super(EPOCH + virtualNow); }
    static now() { return EPOCH + virtualNow; }
  };

  window.requestAnimationFrame = (cb) => { const id = rafId++; rafQueue.push({ id, cb }); return id; };
  window.cancelAnimationFrame = (id) => { rafQueue = rafQueue.filter((r) => r.id !== id); };
  window.setTimeout = (cb, d = 0, ...a) => {
    if (typeof cb === 'string') cb = new Function(cb);
    const id = timerId++;
    timers.set(id, { due: virtualNow + Math.max(0, Number(d) || 0), cb, a });
    return id;
  };
  window.setInterval = (cb, d = 16, ...a) => {
    if (typeof cb === 'string') cb = new Function(cb);
    const id = timerId++;
    const iv = Math.max(1, Number(d) || 1);
    timers.set(id, { due: virtualNow + iv, cb, a, iv });
    return id;
  };
  window.clearTimeout = window.clearInterval = (id) => { timers.delete(id); };
  window.requestIdleCallback = (cb) => window.setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 8 }), 1);
  window.cancelIdleCallback = (id) => window.clearTimeout(id);

  const runDueTimers = (limit = 10000) => {
    let n = 0;
    for (;;) {
      let best = null;
      for (const [id, t] of timers) {
        if (t.due <= virtualNow && (!best || t.due < best.t.due)) best = { id, t };
      }
      if (!best || n++ > limit) break;
      if (best.t.iv) best.t.due += best.t.iv; else timers.delete(best.id);
      try { best.t.cb(...best.t.a); } catch (e) { console.error('vt timer error:', e); }
    }
  };

  const fireRaf = () => {
    const q = rafQueue;
    rafQueue = [];
    for (const { cb } of q) {
      try { cb(virtualNow); } catch (e) { console.error('vt raf error:', e); }
    }
  };

  const syncAnimations = () => {
    let anims = [];
    try { anims = document.getAnimations(); } catch (e) { return; }
    for (const a of anims) {
      if (!adopted.has(a)) {
        adopted.set(a, mode === 'preload' ? 0 : virtualNow);
        try { a.pause(); } catch (e) {}
      }
      try { a.currentTime = Math.max(0, virtualNow - adopted.get(a)); } catch (e) {}
    }
  };

  // Preload pump: real-time loop, virtual clock frozen at 0. Lets CDN/init code run
  // its setTimeout(0) chains and rAF ticks (with t=0 so nothing visually advances),
  // and freezes every animation at t=0 the moment it appears.
  const pump = () => {
    if (mode !== 'preload') return;
    runDueTimers(1000);
    fireRaf();
    syncAnimations();
    realRAF(pump);
  };
  realRAF(pump);

  window.__vt = {
    get now() { return virtualNow; },
    beginCapture() {
      mode = 'capture';
      try { if (window.gsap && window.gsap.ticker) window.gsap.ticker.lagSmoothing(0); } catch (e) {}
      syncAnimations();
    },
    step(dt) {
      virtualNow += dt;
      runDueTimers();
      fireRaf();
      syncAnimations();
      return virtualNow;
    },
  };
})();`;

module.exports = { CLOCK_SHIM_SOURCE };
