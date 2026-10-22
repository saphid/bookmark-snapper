// Bookmark Snapper: receives "someone bookmarked a tweet" events from the
// browser extension, screenshots the tweet immediately, and shows a gallery.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const PORT = Number(process.env.PORT || 7787);
const HOST = process.env.HOST || '127.0.0.1';
const TOKEN = process.env.SNAPPER_TOKEN || ''; // optional shared secret for others
const DATA = path.resolve(process.env.SNAPPER_DATA || './data');
const SHOTS = path.join(DATA, 'shots');
const LOG = path.join(DATA, 'bookmarks.jsonl');
fs.mkdirSync(SHOTS, { recursive: true });
const HERE = path.dirname(fileURLToPath(import.meta.url));

// ---- storage (append-only JSONL; last record per id wins) ----
function loadAll() {
  if (!fs.existsSync(LOG)) return [];
  const byKey = new Map();
  for (const line of fs.readFileSync(LOG, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line);
      byKey.set(r.key, { ...byKey.get(r.key), ...r });
    } catch {}
  }
  return [...byKey.values()].sort((a, b) => b.at.localeCompare(a.at));
}
const append = (r) => fs.appendFileSync(LOG, JSON.stringify(r) + '\n');

// ---- screenshotting ----
let browserP;
function browser() {
  browserP ??= chromium.launch({ channel: 'chrome', headless: true }).then(
    (b) => {
      b.on('disconnected', () => (browserP = undefined)); // relaunch after a crash
      return b;
    },
    (e) => {
      browserP = undefined;
      throw e;
    },
  );
  return browserP;
}

const queue = [];
const inflight = new Set(); // keys queued or capturing
let busy = false;
function enqueue(job) {
  inflight.add(job.key);
  queue.push(job);
  if (!busy) drain();
}
async function drain() {
  busy = true;
  while (queue.length) {
    const job = queue.shift();
    try {
      const file = await snap(job.tweetId, job.key);
      append({ key: job.key, status: 'done', shot: file });
      console.log(`[snap] ${job.user} -> ${job.tweetId} saved ${file}`);
    } catch (e) {
      append({ key: job.key, status: 'failed', error: String(e.message || e).slice(0, 300) });
      console.error(`[snap] ${job.tweetId} failed:`, e.message);
    } finally {
      inflight.delete(job.key);
    }
  }
  busy = false;
}

async function snap(tweetId, key) {
  const b = await browser();
  const ctx = await b.newContext({ viewport: { width: 600, height: 900 }, deviceScaleFactor: 2 });
  try {
    const page = await ctx.newPage();
    // The public embed renders without a login, unlike x.com/status pages.
    await page.goto(`https://platform.twitter.com/embed/Tweet.html?id=${tweetId}&dnt=true`, {
      waitUntil: 'networkidle',
      timeout: 30000,
    });
    const card = page.locator('article').first();
    await card.waitFor({ timeout: 15000 });
    await page.waitForTimeout(800); // let images settle
    const file = `${key}.png`;
    await card.screenshot({ path: path.join(SHOTS, file) });
    return file;
  } finally {
    await ctx.close();
  }
}

// ---- http ----
const json = (res, code, body) => {
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};
function readBody(req) {
  return new Promise((resolve, reject) => {
    let d = '';
    req.on('data', (c) => {
      d += c;
      if (d.length > 1e5) req.destroy();
    });
    req.on('end', () => resolve(d));
    req.on('error', reject);
  });
}

// Builds an uncompressed .zip of extension/ so people can install it in one click.
function extensionZip() {
  const dir = path.join(HERE, 'extension');
  const local = [];
  const central = [];
  let offset = 0;
  const files = fs.readdirSync(dir, { recursive: true }).filter((f) => fs.statSync(path.join(dir, f)).isFile());
  for (const name of files.sort()) {
    const data = fs.readFileSync(path.join(dir, name));
    const fname = Buffer.from(`bookmark-snapper-extension/${name.split(path.sep).join('/')}`);
    const crc = zlib.crc32(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(fname.length, 26);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(data.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(fname.length, 28);
    cd.writeUInt32LE(offset, 42);
    local.push(head, fname, data);
    central.push(cd, fname);
    offset += head.length + fname.length + data.length;
  }
  const cdSize = central.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(central.length / 2, 8);
  end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(cdSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, ...central, end]);
}

// With a token set, every route needs it: the extension sends a header, and a
// browser can open /?token=... once, which sets a cookie for the gallery.
function authorized(req, url, res) {
  if (!TOKEN) return true;
  const cookie = /(?:^|;\s*)snapper_token=([^;]+)/.exec(req.headers.cookie || '')?.[1];
  const given = req.headers['x-snapper-token'] || url.searchParams.get('token') || decodeURIComponent(cookie || '');
  const a = Buffer.from(String(given));
  const b = Buffer.from(TOKEN);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  if (url.searchParams.has('token')) {
    res.setHeader('set-cookie', `snapper_token=${encodeURIComponent(TOKEN)}; HttpOnly; SameSite=Strict; Path=/`);
  }
  return true;
}

const userSlug = (user) =>
  `${user.replace(/[^\w.-]/g, '_').slice(0, 30)}_${crypto.createHash('sha256').update(user).digest('hex').slice(0, 8)}`;

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  // The page and the extension hold no bookmark data, so they stay public; the
  // page shows its own token prompt when the API answers 401.
  if (req.method === 'GET' && url.pathname === '/') {
    if (url.searchParams.has('token')) authorized(req, url, res); // sets the cookie if correct
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
    return fs.createReadStream(path.join(HERE, 'public', 'index.html')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/extension.zip') {
    res.writeHead(200, {
      'content-type': 'application/zip',
      'content-disposition': 'attachment; filename="bookmark-snapper-extension.zip"',
    });
    return res.end(extensionZip());
  }
  if (req.method === 'GET' && url.pathname === '/api/info') return json(res, 200, { tokenRequired: Boolean(TOKEN) });
  if (!authorized(req, url, res)) return json(res, 401, { error: 'bad token' });
  if (req.method === 'POST' && url.pathname === '/api/bookmark') {
    let body;
    try {
      body = JSON.parse(await readBody(req));
    } catch {
      return json(res, 400, { error: 'bad json' });
    }
    if (!body || typeof body !== 'object') return json(res, 400, { error: 'bad json' });
    const tweetId = String(body.tweetId || '').match(/^\d{1,25}$/)?.[0];
    const user = String(body.user || 'unknown').slice(0, 60);
    if (!tweetId) return json(res, 400, { error: 'tweetId required' });
    // Match on (user, tweetId) so records written under an older key format still dedupe.
    const existing = loadAll().find((i) => i.user === user && i.tweetId === tweetId);
    const key = existing?.key ?? `${userSlug(user)}-${tweetId}`;
    if (inflight.has(key) || existing?.status === 'done') {
      return json(res, 200, { ok: true, key, duplicate: true });
    }
    const given = String(body.url || '');
    const rec = {
      key,
      tweetId,
      user,
      url: /^https:\/\/(x|twitter)\.com\/\w+\/status\/\d+$/.test(given) ? given : `https://x.com/i/status/${tweetId}`,
      at: new Date().toISOString(),
      status: 'pending',
    };
    append(rec);
    enqueue(rec);
    return json(res, 202, { ok: true, key });
  }
  if (req.method === 'GET' && url.pathname === '/api/bookmarks') return json(res, 200, loadAll());
  if (req.method === 'GET' && url.pathname.startsWith('/shots/')) {
    const f = path.join(SHOTS, path.basename(url.pathname));
    if (!fs.existsSync(f)) return json(res, 404, { error: 'not found' });
    res.writeHead(200, { 'content-type': 'image/png' });
    return fs.createReadStream(f).pipe(res);
  }
  json(res, 404, { error: 'not found' });
}

const server = http.createServer((req, res) =>
  handle(req, res).catch((e) => {
    console.error('[http]', e);
    if (!res.headersSent) json(res, 500, { error: 'internal error' });
    else res.destroy();
  }),
);

// Resume captures interrupted by a restart.
for (const r of loadAll()) if (r.status === 'pending') enqueue(r);

server.listen(PORT, HOST, () => console.log(`Bookmark Snapper on http://${HOST}:${PORT} (data: ${DATA})`));
const shutdown = async () => {
  server.close();
  if (browserP) await (await browserP).close().catch(() => {});
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
