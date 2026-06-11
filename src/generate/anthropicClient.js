'use strict';

const Anthropic = require('@anthropic-ai/sdk');
const config = require('../config');

const MODEL = 'claude-opus-4-8';

const AUTH_OPTIONS_HINT =
  'Anthropic auth options: (1) set ANTHROPIC_API_KEY in .env, ' +
  '(2) set ANTHROPIC_AUTH_TOKEN, or (3) run `ant auth login` (OAuth profile). ' +
  'If using the profile, make sure .env has NO ANTHROPIC_API_KEY= line — even an ' +
  'empty value overrides the profile. Expired profile tokens need `ant auth login` again.';

let client = null;
let clientSource = null;

// Singleton keyed by the live auth source, so logging in with `ant auth login`
// (or editing .env + restart) takes effect without stale-credential clients.
function getClient() {
  const source = config.authSource();
  if (!client || clientSource !== source) {
    client = source === 'api-key'
      ? new Anthropic({ apiKey: config.anthropicApiKey })
      : new Anthropic(); // SDK resolves ANTHROPIC_AUTH_TOKEN, then the ant profile
    clientSource = source;
  }
  return client;
}

function rethrowWithAuthHint(err) {
  const msg = String((err && err.message) || err);
  if ((err && err.status === 401) || /could not resolve authentication/i.test(msg)) {
    const e = new Error(`${msg} — auth source: ${config.authSource()}. ${AUTH_OPTIONS_HINT}`);
    e.cause = err;
    throw e;
  }
  throw err;
}

module.exports = { getClient, MODEL, rethrowWithAuthHint, AUTH_OPTIONS_HINT };
