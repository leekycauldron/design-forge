'use strict';

const puppeteer = require('puppeteer-core');
const config = require('../config');
const log = require('../lib/log');

let browserPromise = null;

const LAUNCH_ARGS = [
  '--force-color-profile=srgb',
  '--hide-scrollbars',
  '--force-device-scale-factor=1',
  '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--enable-unsafe-swiftshader', // software WebGL fallback (three.js etc.) in headless
];

async function getBrowser() {
  if (!config.chromePath) {
    throw new Error('No Chrome/Edge executable found. Set CHROME_PATH in .env.');
  }
  if (!browserPromise) {
    browserPromise = puppeteer
      .launch({ executablePath: config.chromePath, headless: true, args: LAUNCH_ARGS })
      .then((browser) => {
        browser.on('disconnected', () => {
          log.warn('Browser disconnected; will relaunch on next render.');
          browserPromise = null;
        });
        return browser;
      })
      .catch((err) => {
        browserPromise = null;
        throw err;
      });
  }
  return browserPromise;
}

async function closeBrowser() {
  if (browserPromise) {
    const b = await browserPromise.catch(() => null);
    browserPromise = null;
    if (b) await b.close().catch(() => {});
  }
}

module.exports = { getBrowser, closeBrowser };
