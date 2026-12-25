import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { catalog, here, root, InputError } from './game.mjs';
import { createStore } from './storage.mjs';

const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
const resources = new Set(['/fonts/bender-regular.woff2','/vendor/htm.module.js','/vendor/hooks.module.js','/vendor/preact.module.js']);
for (const t of catalog.templates) {
  for (const key of ['avatar','portrait','promoted']) resources.add(t[key]);
  for (const s of [...t.skills.normal, ...t.skills.elite]) resources.add(s.icon);
}
for (const src of [...Object.values(catalog.icons), ...catalog.bonds.map(b => b.icon)]) resources.add(src);
const library = JSON.stringify(catalog);
const web = path.join(here, 'web');
const pages = new Set(fs.readdirSync(web).filter(f=> /\.(css|js|html)$/.test(f)).map(f => '/' + f));
async function body(req) {
  if (!req.headers['content-type']?.startsWith('application/json') || req.headers['x-operator-studio'] !== '1')
    throw new InputError('请在工作台中操作。', 403);
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    if ((size += chunk.length) > 2 * 1024 * 1024) throw new InputError('草稿超出容量限制。', 413);
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new InputError('无效的草稿格式。'); }
}

export function createServer(options = {}) {
  const store = createStore(options);
  return http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'");
    res.setHeader('Cache-Control', 'no-store');
    const json = (data, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(typeof data === 'string' ? data : JSON.stringify(data));
    };
    try {
      const host = req.headers.host;
      if (!['127.0.0.1', 'localhost'].some(h => host === h + ':' + req.socket.localPort)
          || (req.headers.origin && req.headers.origin !== 'http://' + host)) throw new InputError('仅允许本机同源访问。', 403);
      const url = new URL(req.url, 'http://' + host);
      const route = decodeURIComponent(url.pathname);
      if (req.method === 'GET') {
        if (route === '/api/catalog') return json(library);
        if (route === '/api/mods') return json(store.list());
        const key = route === '/' ? '/index.html' : route;
        const dir = pages.has(key) ? web : resources.has(key) ? path.join(root, 'public') : null;
        if (dir && !key.includes('..') && !key.includes('\\') && mime[path.extname(key)]) {
          const file = path.join(dir, key);
          if (fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
            res.writeHead(200, { 'Content-Type': mime[path.extname(file)], 'Cache-Control': dir === web ? 'no-store' : 'private,max-age=600' });
            fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
            return;
          }
        }
      } else if (req.method === 'POST') {
        const data = await body(req);
        if (route === '/api/save') return json(store.save(data));
        const match = /^\/api\/(check|install|uninstall|zip)$/.exec(route);
        if (match && data) {
          const result = store.publish(data.id, data.revision, match[1]);
          if (match[1] !== 'zip') return json(result);
          res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="' + result.name + '"' });
          return res.end(result.body);
        }
      }
      json({ error: '未找到。' }, 404);
    } catch (e) {
      if (!e.status) console.error(e);
      json({ error: e.status ? e.message : '操作失败，请检查目录是否可写和文件是否被占用。' + (e.code || '') }, e.status || 500);
    }
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const server = createServer();
  server.on('error', e => {
    console.error(e.code === 'EADDRINUSE' ? '端口已被占用，请使用现有窗口或设置 OP_STUDIO_PORT。' : e.message);
    process.exitCode = 1;
  });
  server.listen(Number(process.env.OP_STUDIO_PORT || 4317), '127.0.0.1', () => {
    const url = 'http://127.0.0.1:' + server.address().port + '/';
    console.log('干员工作台  ' + url + '\n游戏目录  ' + root + '\n按 Ctrl+C 停止服务');
    if (process.argv.includes('--open') && process.platform === 'win32') spawn('explorer.exe', [url], { windowsHide: true }).on('error', () => console.log(url));
  });
}
