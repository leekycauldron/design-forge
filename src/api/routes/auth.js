'use strict';

const express = require('express');
const config = require('../../config');
const { getClient, AUTH_OPTIONS_HINT } = require('../../generate/anthropicClient');

const router = express.Router();

// Live credential check — models.list is free and fast. Always 200; `ok` is the
// signal. This is the ground truth the dashboard uses (authSource() is advisory).
router.get('/test', async (_req, res) => {
  const source = config.authSource();
  if (source === 'none') {
    return res.json({ ok: false, source, error: AUTH_OPTIONS_HINT });
  }
  try {
    await getClient().models.list({ limit: 1 }, { timeout: 10000, maxRetries: 0 });
    res.json({ ok: true, source });
  } catch (err) {
    res.json({ ok: false, source, error: `${String(err.message || err).slice(0, 500)} — ${AUTH_OPTIONS_HINT}` });
  }
});

module.exports = router;
