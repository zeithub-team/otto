/**
 * Access from other devices and shared pages, all on this computer (no cloud):
 * - Remote access: a second listener on the local network (Settings → Server). A phone or another
 *   computer opens the link with the access key once; a cookie keeps it. Requests are proxied to the
 *   main server with the session token, WebSockets included.
 * - Shared pages: a project HTML file published under an unguessable /s/<id> link, served without
 *   the key (the link is the key), on this computer and, when remote access is on, on the network.
 */
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Socket } from 'node:net';
import { live } from './appconfig';
import { TOKEN_HEADER, sessionToken } from './session';

interface SettingsStore { getSetting(key: string): string; setSetting(key: string, value: string): void }

let dataDir = '';
export function configureRemote(opts: { dataDir: string }): void { dataDir = opts.dataDir; }

// ------------------------------------------------------------------ shared pages

export interface SharedPage { id: string; title: string; source: string; created: string }

const sharesDir = (): string => path.join(dataDir, 'shares');
const indexFile = (): string => path.join(sharesDir(), 'index.json');

export function listShares(): SharedPage[] {
  try { return JSON.parse(fs.readFileSync(indexFile(), 'utf8')) as SharedPage[]; } catch { return []; }
}

function saveIndex(list: SharedPage[]): void {
  fs.mkdirSync(sharesDir(), { recursive: true });
  fs.writeFileSync(indexFile(), JSON.stringify(list, null, 2), 'utf8');
}

/** Publish an HTML file; sharing the same file again keeps its link and updates the page. */
export function sharePage(file: string, title?: string): SharedPage {
  if (!/\.html?$/i.test(file)) throw new Error('Only .html files can be shared');
  const html = fs.readFileSync(file, 'utf8');
  const list = listShares();
  let page = list.find((p) => p.source === file);
  if (!page) {
    page = { id: crypto.randomBytes(9).toString('base64url'), title: '', source: file, created: new Date().toISOString() };
    list.unshift(page);
  }
  page.title = title?.trim() || /<title>([^<]*)<\/title>/i.exec(html)?.[1]?.trim() || path.basename(file);
  fs.mkdirSync(sharesDir(), { recursive: true });
  fs.writeFileSync(path.join(sharesDir(), `${page.id}.html`), html, 'utf8');
  saveIndex(list);
  return page;
}

export function deleteShare(id: string): boolean {
  const list = listShares();
  const next = list.filter((p) => p.id !== id);
  if (next.length === list.length) return false;
  fs.rmSync(path.join(sharesDir(), `${id}.html`), { force: true });
  saveIndex(next);
  return true;
}

/** Serves GET /s/<id>; false when the path is not a share link. */
export function serveShare(req: http.IncomingMessage, res: http.ServerResponse): boolean {
  const m = /^\/s\/([A-Za-z0-9_-]{6,40})\/?$/.exec((req.url ?? '').split('?')[0]);
  if (!m || req.method !== 'GET') return false;
  const file = path.join(sharesDir(), `${m[1]}.html`);
  if (!fs.existsSync(file)) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Page not found');
    return true;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  fs.createReadStream(file).pipe(res);
  return true;
}

/** Links for a share: this computer, plus the network while remote access runs. */
export function shareUrls(id: string): string[] {
  const urls: string[] = [];
  if (process.env.OTTO_INTERNAL_API_URL) urls.push(`${process.env.OTTO_INTERNAL_API_URL}/s/${id}`);
  if (remote) for (const ip of lanAddresses()) urls.push(`http://${ip}:${remote.port}/s/${id}`);
  return urls;
}

/** The `share_page` tool. Returns null for other tool names. */
export function runShareTool(root: string, name: string, params: Record<string, unknown>): string | null {
  if (name !== 'share_page') return null;
  const rel = String(params.path ?? '').trim();
  if (!rel) return "Usage: share_page requires 'path'";
  const file = path.resolve(root, rel);
  if (!file.startsWith(path.resolve(root))) return 'Path is outside the project';
  if (!fs.existsSync(file)) return `File not found: ${rel}`;
  try {
    const page = sharePage(file, typeof params.title === 'string' ? params.title : undefined);
    return `Shared "${page.title}":\n${shareUrls(page.id).join('\n')}\nThe page is a snapshot: share it again after changes. Linked css/js/images must be inline or absolute URLs.`;
  } catch (exc) {
    return exc instanceof Error ? exc.message : String(exc);
  }
}

// ------------------------------------------------------------------ remote access

export function lanAddresses(): string[] {
  const out: string[] = [];
  for (const list of Object.values(os.networkInterfaces()))
    for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  return out;
}

export function remoteKey(db: SettingsStore, rotate = false): string {
  let key = db.getSetting('remote.key');
  if (!key || rotate) {
    key = crypto.randomBytes(18).toString('base64url');
    db.setSetting('remote.key', key);
  }
  return key;
}

let remote: { server: http.Server; port: number; sockets: Set<Socket> } | null = null;

function cookieKey(req: http.IncomingMessage): string {
  return /(?:^|;\s*)otto_remote=([^;]+)/.exec(req.headers.cookie ?? '')?.[1] ?? '';
}

function proxyHeaders(req: http.IncomingMessage, target: number): http.OutgoingHttpHeaders {
  const headers: http.OutgoingHttpHeaders = { ...req.headers, host: `127.0.0.1:${target}` };
  delete headers.origin; // the main server refuses foreign origins; the key was checked here
  delete headers.referer;
  if (sessionToken()) headers[TOKEN_HEADER] = sessionToken();
  return headers;
}

function startRemote(db: SettingsStore, port: number, target: number): void {
  const sockets = new Set<Socket>();
  const allowed = (req: http.IncomingMessage): boolean => {
    const key = remoteKey(db);
    const given = cookieKey(req);
    return given.length === key.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(key));
  };
  const server = http.createServer((req, res) => {
    if (serveShare(req, res)) return;
    const url = new URL(req.url ?? '/', 'http://x');
    const key = url.searchParams.get('key');
    if (key !== null) {
      url.searchParams.delete('key');
      res.writeHead(302, {
        'set-cookie': `otto_remote=${encodeURIComponent(key)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000`,
        location: url.pathname + url.search,
      }).end();
      return;
    }
    if (!allowed(req)) {
      res.writeHead(401, { 'content-type': 'text/html; charset=utf-8' })
        .end('<meta name="viewport" content="width=device-width"><body style="font:16px system-ui;background:#111;color:#ddd;padding:24px">otto: open the link from Settings → Server → Access from other devices.</body>');
      return;
    }
    const up = http.request({ host: '127.0.0.1', port: target, method: req.method, path: req.url, headers: proxyHeaders(req, target) }, (pres) => {
      res.writeHead(pres.statusCode ?? 502, pres.headers);
      pres.pipe(res);
    });
    up.on('error', () => { if (!res.headersSent) res.writeHead(502).end(); else res.destroy(); });
    req.pipe(up);
  });
  server.on('upgrade', (req, socket: Socket, head) => {
    if (!allowed(req)) { socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n'); return; }
    const up = http.request({ host: '127.0.0.1', port: target, method: req.method, path: req.url, headers: proxyHeaders(req, target) });
    up.on('upgrade', (pres, psock, phead) => {
      const lines = [`HTTP/1.1 ${pres.statusCode} ${pres.statusMessage}`];
      for (let i = 0; i < pres.rawHeaders.length; i += 2) lines.push(`${pres.rawHeaders[i]}: ${pres.rawHeaders[i + 1]}`);
      socket.write(lines.join('\r\n') + '\r\n\r\n');
      if (phead.length) socket.write(phead);
      if (head.length) psock.write(head);
      psock.pipe(socket).pipe(psock);
      psock.on('error', () => socket.destroy());
      socket.on('error', () => psock.destroy());
    });
    up.on('response', (pres) => { socket.end(`HTTP/1.1 ${pres.statusCode} ${pres.statusMessage}\r\n\r\n`); });
    up.on('error', () => socket.destroy());
    up.end();
  });
  server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  server.on('error', (exc) => { console.warn('[remote]', exc.message); stopRemote(); });
  server.listen(port, '0.0.0.0');
  remote = { server, port, sockets };
  console.log(`[remote] access from other devices on port ${port}`);
}

function stopRemote(): void {
  if (!remote) return;
  for (const s of remote.sockets) s.destroy();
  remote.server.close();
  remote = null;
}

/** Follows the remote.* settings; returns the stop function. */
export function watchRemote(db: SettingsStore, target: number): () => void {
  const tick = (): void => {
    const on = live<boolean>('remote.enabled');
    const port = live<number>('remote.port');
    if (remote && (!on || remote.port !== port)) stopRemote();
    if (on && !remote) startRemote(db, port, target);
  };
  tick();
  const timer = setInterval(tick, 3000);
  timer.unref();
  return () => { clearInterval(timer); stopRemote(); };
}

export function remoteStatus(db: SettingsStore): { enabled: boolean; running: boolean; port: number; urls: string[] } {
  const port = live<number>('remote.port');
  const key = remoteKey(db);
  return {
    enabled: live<boolean>('remote.enabled'),
    running: remote !== null,
    port,
    urls: lanAddresses().map((ip) => `http://${ip}:${port}/?key=${key}`),
  };
}
