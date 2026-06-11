'use strict';

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const config = require('../config');
const log = require('../lib/log');
const { ensureDir, atomicWriteJson, readJson } = require('../lib/fsUtils');
const { getClient, MODEL, rethrowWithAuthHint } = require('./anthropicClient');
const { buildSystemBlocks } = require('./systemPrompt');
const { extractHtml } = require('./extractHtml');
const { validateHtml } = require('./validate');
const { buildUserContent, summarize } = require('./attachments');
const { collectReferenceVideoBenchmarks } = require('./referenceVideos');
const { loadDesignSystem } = require('../inspect/inspect');
const { packStandaloneHtml, unpackStandaloneHtml, extractTitle } = require('../lib/standaloneBundle');

function buildBrief({ prompt, durationSeconds, width, height, fps }) {
  return [
    'BRIEF',
    `- Canvas: ${width}x${height} px (set html,body to exactly this size). Target ${fps} fps.`,
    `- Duration: EXACTLY ${durationSeconds} seconds, then hold the end state.`,
    `- Content: ${prompt}`,
    '- Visual treatment: make this feel like a designed motion/video piece with spatial continuity, layered UI/world-building, and editorial pacing. Do not make a deck of animated slides.',
    '',
    'Produce the complete HTML document now.',
  ].join('\n');
}

function coerceEvent(event) {
  return typeof event === 'string' ? { type: 'info', message: event } : event;
}

async function callModel(system, messages, opts = {}) {
  const client = getClient();
  let msg;
  let pendingText = '';
  let lastFlush = 0;
  const emit = typeof opts.onEvent === 'function'
    ? (event) => {
        try {
          opts.onEvent(coerceEvent(event));
        } catch (err) {
          log.warn(`job event hook failed: ${err.message}`);
        }
      }
    : null;
  const flushText = (force = false) => {
    if (!emit || !pendingText) return;
    const now = Date.now();
    if (!force && pendingText.length < 700 && now - lastFlush < 1200) return;
    emit({ type: 'model_text', message: pendingText });
    pendingText = '';
    lastFlush = now;
  };
  try {
    const stream = client.messages.stream({
      model: MODEL,
      max_tokens: 64000,
      thinking: { type: 'adaptive' },
      system,
      messages,
    });
    stream.on('text', (delta) => {
      if (!emit || !delta) return;
      pendingText += delta;
      flushText(false);
    });
    msg = await stream.finalMessage();
    flushText(true);
  } catch (err) {
    rethrowWithAuthHint(err);
  }
  if (msg.stop_reason === 'max_tokens') throw new Error('generation truncated at max_tokens');
  const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  log.info(
    `generation usage: in=${msg.usage.input_tokens} out=${msg.usage.output_tokens}` +
    ` cache_write=${msg.usage.cache_creation_input_tokens || 0} cache_read=${msg.usage.cache_read_input_tokens || 0}`
  );
  return { text, usage: msg.usage };
}

// Shared generation core: call → extract → validate → one repair round-trip.
async function generateFromMessages({ system, messages, onEvent }) {
  const emit = typeof onEvent === 'function'
    ? (event) => {
        try {
          onEvent(event);
        } catch (err) {
          log.warn(`job event hook failed: ${err.message}`);
        }
      }
    : null;
  if (emit) emit({ type: 'stage', message: 'Claude is generating the visual source.' });
  let { text, usage } = await callModel(system, messages, { onEvent: emit });
  let html = extractHtml(text);
  let validation = validateHtml(html);
  const usages = [usage];
  let repaired = false;

  if (!validation.ok) {
    log.warn(`generation violated contract (${validation.violations.length}); attempting repair`);
    if (emit) emit({ type: 'stage', message: 'Claude is repairing the generated source.' });
    const repairMessages = [
      ...messages,
      { role: 'assistant', content: text },
      {
        role: 'user',
        content:
          'Your output violated these requirements:\n' +
          validation.violations.map((v) => `- ${v}`).join('\n') +
          '\nReturn the corrected COMPLETE HTML document only.',
      },
    ];
    const second = await callModel(system, repairMessages, { onEvent: emit });
    usages.push(second.usage);
    html = extractHtml(second.text);
    validation = validateHtml(html);
    repaired = true;
    if (!validation.ok) {
      throw new Error(`generated HTML still violates contract after repair: ${validation.violations.join('; ')}`);
    }
  }

  return { html, validation, usages, repaired };
}

function saveVisual(html, fields) {
  const visualId = crypto.randomUUID();
  ensureDir(config.visualsDir);
  const sourcePath = path.join(config.visualsDir, `${visualId}.source.html`);
  const packagedPath = path.join(config.visualsDir, `${visualId}.html`);
  fs.writeFileSync(sourcePath, html, 'utf8');
  fs.writeFileSync(packagedPath, packStandaloneHtml(html, { title: extractTitle(html) }), 'utf8');
  const metadata = {
    id: visualId,
    ...fields,
    source_file: `${visualId}.source.html`,
    packaged_file: `${visualId}.html`,
    packaging: 'standalone-gzip-v1',
    model: MODEL,
    created_at: new Date().toISOString(),
  };
  atomicWriteJson(path.join(config.visualsDir, `${visualId}.json`), metadata);
  return { visualId, htmlPath: sourcePath, packagedPath, metadata };
}

/**
 * Generate a new animated HTML visual grounded in a design system.
 */
async function generateVisual({ designSystemId, prompt, durationSeconds, width = 1920, height = 1080, fps = 30, attachments = [], onEvent = null }) {
  const ds = loadDesignSystem(designSystemId);
  if (!ds) throw new Error(`design system not found: ${designSystemId}`);
  if (!prompt) throw new Error('prompt is required');
  if (!durationSeconds || durationSeconds <= 0) throw new Error('duration_seconds must be > 0');

  const system = buildSystemBlocks(ds);
  const brief = buildBrief({ prompt, durationSeconds, width, height, fps });
  const benchmarkAttachments = collectReferenceVideoBenchmarks();
  const modelAttachments = [...benchmarkAttachments, ...attachments];
  const { html, validation, usages, repaired } = await generateFromMessages({
    system,
    messages: [{ role: 'user', content: buildUserContent(brief, modelAttachments) }],
    onEvent,
  });

  return saveVisual(html, {
    design_system_id: designSystemId,
    prompt,
    duration_seconds: durationSeconds,
    width, height, fps,
    attachments: summarize(attachments),
    visual_benchmarks: summarize(benchmarkAttachments),
    repaired,
    usage: usages,
    validation,
    parent_id: null,
    revision_of: null,
  });
}

/**
 * Revise an existing visual via chat-style feedback. Reuses the byte-identical
 * design-system system blocks, so within the cache TTL this is a prompt-cache read.
 */
async function reviseVisual({ visualId, feedback, onEvent = null }) {
  if (!feedback) throw new Error('feedback is required');
  const meta = readJson(path.join(config.visualsDir, `${visualId}.json`));
  const sourcePath = path.join(config.visualsDir, `${visualId}.source.html`);
  const htmlPath = fs.existsSync(sourcePath) ? sourcePath : path.join(config.visualsDir, `${visualId}.html`);
  if (!meta || !fs.existsSync(htmlPath)) throw new Error(`visual not found: ${visualId}`);
  const ds = loadDesignSystem(meta.design_system_id);
  if (!ds) throw new Error(`design system no longer exists: ${meta.design_system_id}`);

  const parentHtml = unpackStandaloneHtml(fs.readFileSync(htmlPath, 'utf8')).html;
  const system = buildSystemBlocks(ds);
  const benchmarkAttachments = collectReferenceVideoBenchmarks();
  const brief = buildBrief({
    prompt: meta.prompt,
    durationSeconds: meta.duration_seconds,
    width: meta.width,
    height: meta.height,
    fps: meta.fps,
  });

  const messages = [
    { role: 'user', content: buildUserContent(brief, benchmarkAttachments) },
    { role: 'assistant', content: parentHtml },
    {
      role: 'user',
      content: [
        'REVISION REQUEST',
        `- Feedback: ${feedback}`,
        `- Keep the canvas EXACTLY ${meta.width}x${meta.height} px at ${meta.fps} fps.`,
        `- Duration: EXACTLY ${meta.duration_seconds} seconds, then hold the end state.`,
        '- All HARD REQUIREMENTS from the system prompt still apply (single self-contained file, creative-runtime-only external URLs, __VISUAL_READY__ signal, no Date.now()/Math.random()).',
        '',
        'Return the corrected COMPLETE HTML document only — no commentary.',
      ].join('\n'),
    },
  ];

  const { html, validation, usages, repaired } = await generateFromMessages({
    system,
    messages,
    onEvent,
  });

  return saveVisual(html, {
    design_system_id: meta.design_system_id,
    prompt: meta.prompt,
    feedback,
    duration_seconds: meta.duration_seconds,
    width: meta.width,
    height: meta.height,
    fps: meta.fps,
    visual_benchmarks: summarize(benchmarkAttachments),
    repaired,
    usage: usages,
    validation,
    parent_id: visualId,
    revision_of: meta.revision_of || visualId,
  });
}

module.exports = { generateVisual, reviseVisual };
