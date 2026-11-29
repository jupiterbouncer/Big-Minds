'use strict';

// Shared by the browser and rule checks. All record operations target demo emulators on loopback.
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const {createReadStream} = require('node:fs');
const path = require('node:path');

const project = 'demo-bigminds';
const host = '127.0.0.1';
const databaseURL = 'https://' + project + '-default-rtdb.firebaseio.com';
const authBase = 'http://' + host + ':9099/identitytoolkit.googleapis.com/v1';
const root = path.resolve(__dirname, '..');
const types = {
  html:'text/html', js:'application/javascript', css:'text/css', json:'application/json', svg:'image/svg+xml',
  pdf:'application/pdf', png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', webp:'image/webp',
  pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation', mp4:'video/mp4', webm:'video/webm'
};

async function account(admin = false) {
  const email = 'test-' + crypto.randomUUID() + '@example.invalid';
  const password = crypto.randomUUID();
  async function auth(method, body, owner = false) {
    const result = await fetch(authBase + '/accounts:' + method + '?key=demo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(owner ? { Authorization: 'Bearer owner' } : {}) },
      body: JSON.stringify(body)
    });
    const data = await result.json();
    assert.ok(result.ok, JSON.stringify(data.error));
    return data;
  }
  let identity = await auth('signUp', { email, password, returnSecureToken: true });
  if (admin) {
    await auth('update', { localId: identity.localId, customAttributes: JSON.stringify({ admin: true }) }, true);
    identity = await auth('signInWithPassword', { email, password, returnSecureToken: true });
    assert.equal(JSON.parse(Buffer.from(identity.idToken.split('.')[1], 'base64url')).admin, true);
  }
  return { email, password, token: identity.idToken, uid: identity.localId };
}

async function startSite() {
  const config = { projectId: project, apiKey: 'demo', databaseURL, authDomain: project + '.firebaseapp.com' };
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname === '/js/firebaseConfig.js') {
        res.setHeader('Content-Type', 'application/javascript');
        return res.end('window.FIREBASE_CONFIG=' + JSON.stringify(config) + ';');
      }
      const file = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
      const type = types[path.extname(file).slice(1).toLowerCase()];
      const allowed = /^(?:[\w-]+\.(?:html|css|svg)|sw\.js|manifest\.json|js\/[\w-]+\.js|(?:assets|content)\/[\w /().+-]+)$/.test(file);
      if (!allowed || !type || file.split('/').includes('..')) {
        res.writeHead(404); return res.end();
      }
      const fullPath = path.join(root, file);
      const {size} = await fs.stat(fullPath);
      let start = 0, end = size - 1;
      if (req.headers.range) {
        const match = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range);
        if (!match || Number(match[1]) > end || (match[2] && Number(match[1]) > Number(match[2]))) {
          res.writeHead(416, {'Content-Range':'bytes */' + size}); return res.end();
        }
        start = Number(match[1]); end = match[2] ? Math.min(end,Number(match[2])) : end;
        res.statusCode = 206;
        res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size);
      }
      res.setHeader('Accept-Ranges','bytes');
      res.setHeader('Content-Type',type);
      res.setHeader('Content-Length',end - start + 1);
      if (req.method === 'HEAD' || !size) return res.end();
      const stream = createReadStream(fullPath, {start, end});
      res.on('close', () => stream.destroy());
      stream.on('error', () => res.destroy()).pipe(res);
    } catch (error) {
      if (!res.headersSent) res.writeHead(error.code === 'ENOENT' ? 404 : 500);
      res.end(error.message);
    }
  });
  await new Promise(resolve => server.listen(0, host, resolve));
  return {
    base: 'http://' + host + ':' + server.address().port,
    close: async () => {
      server.closeAllConnections();
      server.close();
    }
  };
}

async function browserContext(browser, viewport, options={}) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block', ...options });
  await context.addInitScript(() => {
    window.BIG_MINDS_EMULATORS = { auth: 9099, database: 9000 };
  });
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || ['blob:', 'data:'].includes(url.protocol)) return route.continue();
    let file;
    if (url.hostname === 'www.gstatic.com' && /^\/firebasejs\/9\.23\.0\/firebase-[a-z-]+\.js$/.test(url.pathname)) file = path.basename(url.pathname);
    if (url.hostname === 'cdn.tailwindcss.com') file = 'cdn.tailwindcss.com';
    if (url.hostname === 'cdn.jsdelivr.net' && url.pathname === '/npm/chart.js') file = 'chart.js';
    if (url.hostname === 'cdn.jsdelivr.net' && [
      '/npm/html2canvas@1.4.1/dist/html2canvas.min.js',
      '/npm/jspdf@2.5.2/dist/jspdf.umd.min.js'
    ].includes(url.pathname)) file = path.basename(url.pathname);
    if (file) {
      const cache = process.env.BIG_MINDS_QA_ASSETS;
      if (cache) return route.fulfill({ path: path.join(cache, file), contentType: 'application/javascript' });
      return route.continue();
    }
    return route.abort();
  });
  return context;
}

module.exports = { account, browserContext, startSite, project, host };
