'use strict';

import { state } from './app.js';

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

export function badge(text, kind = '') {
  return el('span', { class: `badge ${kind || text}`.trim(), text: String(text) });
}

export function progressBar(pct) {
  const fill = el('div');
  fill.style.width = `${pct || 0}%`;
  return el('div', { class: 'progress' }, fill);
}

export function jobTranscript(job) {
  const events = (job && job.events) || [];
  if (!events.length) return null;
  const lines = events.slice(-18).map((event) => {
    const label = event.type === 'model_text' ? 'Claude' : event.type;
    return `[${label}] ${event.message}`;
  });
  const pre = el('pre', { class: 'job-log' });
  pre.textContent = lines.join('\n');
  return pre;
}

export function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function shortId(id) {
  return (id || '').slice(0, 8);
}

// Guidelines are self-generated markdown; strip <script> anyway. User prompts
// must NEVER go through this â€” textContent only.
export function renderMarkdown(md) {
  const container = el('div', { class: 'md' });
  if (window.marked) {
    container.innerHTML = window.marked.parse(md).replace(/<script[\s\S]*?<\/script>/gi, '');
  } else {
    container.append(el('pre', { class: 'code', text: md }));
  }
  return container;
}

// Live animated preview, CSS-scaled to fit its container. allow-scripts WITHOUT
// allow-same-origin: scripts + CDN resources run, but the (LLM-generated)
// document gets an opaque origin and cannot touch our API or storage.
export function scaledPreview(visualId, width = 1920, height = 1080, opts = {}) {
  const durationSeconds = Number(opts.durationSeconds || opts.duration_seconds || 0);
  const fps = Number(opts.fps || 30);
  const totalFrames = Math.max(1, Math.round(durationSeconds * fps));
  const iframe = el('iframe', {
    sandbox: 'allow-scripts',
    src: `/api/visuals/${visualId}/html?source=1&preview=1`,
    width: String(width),
    height: String(height),
  });
  const wrap = el('div', { class: 'preview-wrap' }, iframe);
  const fit = () => {
    const scale = wrap.clientWidth / width;
    iframe.style.transform = `scale(${scale})`;
    wrap.style.height = `${height * scale}px`;
  };
  requestAnimationFrame(fit);
  if ('ResizeObserver' in window) new ResizeObserver(fit).observe(wrap);

  if (!durationSeconds) {
    return el('div', {},
      wrap,
    el('div', { class: 'preview-note', text: 'Scrub the live preview by frame. Rendered MP4 capture remains frame-exact.' }),
    );
  }

  const playBtn = el('button', { class: 'ghost', text: 'Play' });
  const pauseBtn = el('button', { class: 'ghost', text: 'Pause' });
  const restartBtn = el('button', { class: 'ghost', text: 'Restart' });
  const scrub = el('input', { class: 'preview-scrub', type: 'range', min: '0', max: String(totalFrames), step: '1', value: '0' });
  const time = el('span', { class: 'preview-time' });
  let frame = 0;
  let playing = true;
  let baseFrame = 0;
  let startedAt = performance.now();
  let raf = 0;

  const paint = () => {
    scrub.value = String(frame);
    time.textContent = `frame ${frame}/${totalFrames} Â· ${(frame / fps).toFixed(2)}s`;
  };
  const post = (action, nextFrame = frame) => {
    if (!iframe.contentWindow) return;
    iframe.contentWindow.postMessage({
      type: 'design-forge-preview-control',
      action,
      time: Math.max(0, Math.min(totalFrames, nextFrame)) / fps,
    }, '*');
  };
  const stopTicker = () => {
    playing = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  };
  const tick = () => {
    if (!playing) return;
    const elapsedFrames = Math.round(((performance.now() - startedAt) / 1000) * fps);
    frame = Math.min(totalFrames, baseFrame + elapsedFrames);
    paint();
    if (frame >= totalFrames) {
      stopTicker();
      post('pause', frame);
      return;
    }
    raf = requestAnimationFrame(tick);
  };
  const play = () => {
    stopTicker();
    playing = true;
    baseFrame = frame;
    startedAt = performance.now();
    post('play', frame);
    tick();
  };
  const pause = () => {
    stopTicker();
    post('pause', frame);
    paint();
  };
  const seek = (nextFrame) => {
    stopTicker();
    frame = Math.max(0, Math.min(totalFrames, Number(nextFrame) || 0));
    post('seek', frame);
    paint();
  };

  playBtn.addEventListener('click', play);
  pauseBtn.addEventListener('click', pause);
  restartBtn.addEventListener('click', () => {
    frame = 0;
    paint();
    post('restart', 0);
    play();
  });
  scrub.addEventListener('input', () => seek(scrub.value));
  iframe.addEventListener('load', () => {
    frame = 0;
    baseFrame = 0;
    startedAt = performance.now();
    playing = true;
    paint();
    tick();
  });
  paint();
  return el('div', {},
    wrap,
    el('div', { class: 'preview-controls' }, restartBtn, playBtn, pauseBtn, scrub, time),
    el('div', { class: 'preview-note', text: 'Scrub the live preview by frame. Rendered MP4 capture remains frame-exact.' }),
  );
}

// Disable a form's fieldset with a pointer to auth setup when no credentials.
export function authGuard(fieldset) {
  if (state.auth === 'none') {
    fieldset.disabled = true;
    fieldset.parentElement.append(
      el('div', { class: 'auth-note', text: 'Generation is disabled â€” configure Anthropic credentials (see the banner above).' }),
    );
    return true;
  }
  return false;
}

export function errorBox(err) {
  return el('div', { class: 'error-text', text: String(err.message || err) });
}

// Attach/paste reference files (data, PDFs, images). Returns the wrapper element,
// the live file list, and a paste handler to wire onto a textarea.
export function attachmentPicker() {
  const files = [];
  const list = el('div', { class: 'chips', style: 'margin-top:8px' });

  function refresh() {
    list.replaceChildren(...files.map((f, i) => {
      const remove = el('a', { href: '#', text: 'Ã—', style: 'margin-left:6px', onclick: (e) => { e.preventDefault(); files.splice(i, 1); refresh(); } });
      return el('span', { class: 'badge accent' }, `${f.name} Â· ${(f.size / 1024).toFixed(0)}KB`, remove);
    }));
  }
  function add(fileList) {
    let added = 0;
    for (const f of fileList || []) { files.push(f); added++; }
    if (added) refresh();
    return added;
  }

  const input = el('input', { type: 'file', multiple: true, accept: 'image/*,.pdf,.csv,.tsv,.json,.txt,.md,.svg,.html,.xml,.yaml,.yml' });
  input.addEventListener('change', () => { add(input.files); input.value = ''; });

  const onPaste = (e) => {
    if (e.clipboardData && e.clipboardData.files && e.clipboardData.files.length) {
      add(e.clipboardData.files);
      e.preventDefault();
    }
  };

  const element = el('div', { class: 'attach' },
    el('div', { class: 'attach-head', text: 'Reference files (optional)' }),
    el('div', { class: 'muted', style: 'font-size:12px;margin-bottom:6px', text: 'Attach or paste data/CSV/JSON, PDFs, or images â€” the visual is built from their content.' }),
    input, list,
  );
  element.addEventListener('paste', onPaste);

  return { element, files, onPaste, add };
}
