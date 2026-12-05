#!/usr/bin/env node

'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');
const zlib = require('zlib');
const WebSocket = require('ws');

let cloudNextId = 1;
function cloudVarList() { return []; }
function parseJsonBody(req) {
  return new Promise(resolve => {
    let buf = '';
    req.on('data', c => { buf += c; });
    req.on('end', () => { try { resolve(JSON.parse(buf || '{}')); } catch (e) { resolve({}); } });
  });
}

const PORT = Number(process.env.KITTEN_PORT || 19234);

const ARGV = process.argv.slice(2);
const LOG_QUIET = ARGV.includes('--quiet');
const LOG_API_ONLY = ARGV.includes('--log-api');

function stamp() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
function log(msg) {
  if (LOG_QUIET) return;
  process.stdout.write(`[${stamp()}] ${msg}\n`);
}
function warn(msg) {
  if (LOG_QUIET) return;
  process.stderr.write(`[${stamp()}] ${msg}\n`);
}
function humanSize(n) {
  if (n >= 1048576) return (n / 1048576).toFixed(1) + 'MB';
  if (n >= 1024) return (n / 1024).toFixed(0) + 'KB';
  return n + 'B';
}

function padTo(s, w) {
  let len = 0;
  for (const ch of s) len += ch.charCodeAt(0) > 255 ? 2 : 1;
  return s + ' '.repeat(Math.max(0, w - len));
}

const EMBED_MAGIC = 0x3157344b;

function loadEmbeddedWeb() {
  try {
    const size = fs.statSync(process.execPath).size;
    if (size < 1024) return null;
    const fd = fs.openSync(process.execPath, 'r');
    const tail = Buffer.alloc(12);
    fs.readSync(fd, tail, 0, 12, size - 12);
    if (tail.readUInt32LE(8) !== EMBED_MAGIC) { fs.closeSync(fd); return null; }
    const len = Number(tail.readBigUInt64LE(0));
    if (!len || len > size) { fs.closeSync(fd); return null; }
    const gz = Buffer.alloc(len);
    fs.readSync(fd, gz, 0, len, size - 12 - len);
    fs.closeSync(fd);

    const t0 = Date.now();
    const raw = zlib.gunzipSync(gz);
    let off = 0;
    const count = raw.readUInt32LE(off); off += 4;
    const map = new Map();
    for (let i = 0; i < count; i++) {
      const nlen = raw.readUInt16LE(off); off += 2;
      const name = raw.toString('utf8', off, off + nlen); off += nlen;
      const dlen = raw.readUInt32LE(off); off += 4;
      map.set(name.replace(/\\/g, '/'), raw.subarray(off, off + dlen));
      off += dlen;
    }
    log('内置资源已载入内存（' + count + ' 个文件，不释放到磁盘，' + ((Date.now() - t0) / 1000).toFixed(1) + 's）');
    return map;
  } catch (e) {
    warn('读取内置资源失败: ' + e.message);
    return null;
  }
}

const VIRTUAL_ROOT = path.join(path.sep, '__kitten4_mem__');
const MEM_WEB = loadEmbeddedWeb();
const EXE_DIR = path.dirname(process.execPath);
let ROOT;
if (MEM_WEB) {
  ROOT = VIRTUAL_ROOT;
} else {
  const cands = [path.join(EXE_DIR, 'web'), path.join(__dirname, 'web')];
  ROOT = cands.find(p => { try { return fs.statSync(p).isDirectory(); } catch (e) { return false; } });
}
if (!ROOT) { console.error('找不到 web 资源目录'); process.exit(1); }

function vfsKey(file) {
  if (!MEM_WEB) return null;
  let s = String(file).replace(/\\/g, '/');
  const v = VIRTUAL_ROOT.replace(/\\/g, '/');
  if (s.startsWith(v + '/')) s = s.slice(v.length + 1);
  return s.replace(/^\/+/, '');
}
function vfsIsFile(f) {
  if (!MEM_WEB) { try { return fs.statSync(f).isFile(); } catch (e) { return false; } }
  return MEM_WEB.has(vfsKey(f));
}
function vfsIsDir(f) {
  if (!MEM_WEB) { try { return fs.statSync(f).isDirectory(); } catch (e) { return false; } }
  const key = vfsKey(f).replace(/\/$/, '');
  const prefix = key ? key + '/' : '';
  for (const k of MEM_WEB.keys()) if (k.startsWith(prefix)) return true;
  return false;
}
function vfsReadFileSync(f) {
  if (!MEM_WEB) return fs.readFileSync(f);
  const b = MEM_WEB.get(vfsKey(f));
  if (!b) throw new Error('ENOENT: ' + vfsKey(f));
  return b;
}
function vfsReadFile(f, cb) {
  if (!MEM_WEB) return fs.readFile(f, cb);
  const b = MEM_WEB.get(vfsKey(f));
  if (!b) return process.nextTick(() => cb(new Error('ENOENT: ' + vfsKey(f))));
  process.nextTick(() => cb(null, b));
}
function vfsReaddirSync(f) {
  if (!MEM_WEB) { try { return fs.readdirSync(f); } catch (e) { return []; } }
  const key = vfsKey(f).replace(/\/$/, '');
  const prefix = key ? key + '/' : '';
  const names = new Set();
  for (const k of MEM_WEB.keys()) {
    if (!k.startsWith(prefix)) continue;
    const rest = k.slice(prefix.length);
    const first = rest.split('/')[0];
    if (first) names.add(first);
  }
  return Array.from(names);
}

function findFilesDir() {
  try {
    const dirs = vfsReaddirSync(ROOT).filter(d => /_files$/.test(d));
    if (dirs.length) return path.join(ROOT, dirs[0]);
  } catch (e) {}
  return null;
}
const FILES_DIR = findFilesDir();

const MIME = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8', '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.wav': 'audio/wav', '.wasm': 'application/wasm',
  '.map': 'application/json; charset=utf-8',
};
function mimeOf(file) {
  let ext = path.extname(file).toLowerCase();
  if (!ext) {
    const b = path.basename(file).toLowerCase();
    if (b === 'cityjson' || b === 'browser-tip.js') return MIME['.js'];
  }
  return MIME[ext] || 'application/octet-stream';
}
function isFile(f) { return vfsIsFile(f); }

const BLANK_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

const BUILD_DIR = path.join(ROOT, 'build');

const chunkCache = new Map();
function findChunkById(dir, id, ext) {
  const key = dir + '|' + ext;
  let list = chunkCache.get(key);
  if (!list) { list = vfsReaddirSync(dir); chunkCache.set(key, list); }
  const re = ext === '.css'
    ? new RegExp('^' + id + '__[a-f0-9]+\\.css$')
    : new RegExp('^' + id + '\\.[a-f0-9]+\\.js$');
  const hit = list.find(f => re.test(f));
  return hit ? path.join(dir, hit) : null;
}

const WORKER_ALIAS = {
  '45b9a459a59cf2bce5a5.worker.js': '44ab15b4414925c6ccd7.worker.js',
  'a5e72f3ff6712fab9a29.worker.js': '769b9448601fcd98a6a7.worker.js',
  '88aedf09ba3b8ddb3083.worker.js': 'ec6a07c9c6c4141b7912.worker.js',
};

const NOOP_WORKER = 'self.onmessage=function(e){var t=e&&e.data&&e.data.type;'
  + 'if(t==="send_data")self.postMessage({type:"send_data_done"});'
  + 'else if(t==="search")self.postMessage({type:"search_done",result:[]});};';

function resolveFile(pathname) {
  let p = decodeURIComponent(pathname.split('?')[0]);
  if (p === '/' || p === '') p = '/KITTEN4.html';
  while (p.startsWith('/kitten/build/kitten/build/')) p = '/kitten/build/' + p.slice('/kitten/build/kitten/build/'.length);

  const direct = path.join(ROOT, p);
  if (isFile(direct)) return direct;

  const wn = /(?:^|\/)([a-f0-9]+\.worker\.js)$/.exec(p);
  if (wn) {
    const aliasName = WORKER_ALIAS[wn[1]];
    const alias = aliasName ? path.join(BUILD_DIR, aliasName) : null;
    if (alias && isFile(alias)) return alias;
    const same = path.join(BUILD_DIR, wn[1]);
    if (isFile(same)) return same;
  }

  for (const prefix of ['/kitten/build/', '/build/']) {
    if (!p.startsWith(prefix)) continue;
    const rel = p.slice(prefix.length);
    const cand = path.join(BUILD_DIR, rel);
    if (isFile(cand)) return cand;

    const m = /^(\d+)(?:__[a-f0-9]+\.css|\.[a-f0-9]+\.js)$/.exec(rel);
    if (m) {
      const hit = findChunkById(BUILD_DIR, m[1], /\.css$/.test(rel) ? '.css' : '.js');
      if (hit) return hit;
    }
  }

  if (p.startsWith('/kitten/build/')) {
    const rel = p.slice('/kitten/build/'.length);
    const base = path.basename(rel);
    const cands = FILES_DIR ? [
      path.join(FILES_DIR, rel),

      path.join(FILES_DIR, base),



      path.join(FILES_DIR, base.replace(/\.js$/, '.min.js')),
    ] : [];
    for (const c of cands) if (isFile(c)) return c;
  }

  if (FILES_DIR) {
    const base = path.basename(p);
    const cands = [
      path.join(FILES_DIR, base),

      path.join(FILES_DIR, p.replace(/^\//, '')),

    ];
    for (const c of cands) if (isFile(c)) return c;
  }
  return null;
}

function sendJson(res, obj, code) {
  const body = JSON.stringify(obj);
  res.writeHead(code || 200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(body);
}

function sendFile(res, file, contentType) {
  vfsReadFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': contentType || mimeOf(file),
      'Cache-Control': 'no-cache',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(data);
  });
}

const OFFLINE_IMAGE_INDEX = { bySuffix: new Map(), byName: new Map() };
function buildOfflineImageIndex() {
  if (OFFLINE_IMAGE_INDEX.ready) return;
  const db = loadMaterials();
  for (const type of Object.keys(db)) {
    for (const it of db[type]) {
      for (const u of (it.resource_urls || [])) {
        try {
          const rel = String(u).replace(/^\.\//, '');
          const full = path.join(ROOT, rel);
          if (!isFile(full)) continue;
          const parts = rel.split('/');
          const suffix = parts.slice(-2).join('/');
          if (!OFFLINE_IMAGE_INDEX.bySuffix.has(suffix)) OFFLINE_IMAGE_INDEX.bySuffix.set(suffix, full);
          const name = parts[parts.length - 1];
          if (!OFFLINE_IMAGE_INDEX.byName.has(name)) OFFLINE_IMAGE_INDEX.byName.set(name, full);
        } catch (e) {}
      }
    }
  }
  OFFLINE_IMAGE_INDEX.ready = true;
}
function offlineImageFor(urlLike) {
  buildOfflineImageIndex();
  let p = String(urlLike || '').split(/[?#]/)[0];
  try { p = decodeURIComponent(p); } catch (e) {}
  p = p.replace(/\\/g, '/');
  const parts = p.split('/').filter(Boolean);
  if (parts.length >= 2) {
    const hit = OFFLINE_IMAGE_INDEX.bySuffix.get(parts.slice(-2).join('/'));
    if (hit) return hit;
  }
  const name = parts[parts.length - 1];
  return (name && OFFLINE_IMAGE_INDEX.byName.get(name)) || null;
}
function isImageUrl(urlLike) {
  return /\.(png|jpe?g|gif|webp|svg|ico|bmp)(?:[?#]|$)/i.test(String(urlLike || ''));
}

const OFFLINE_AUDIO_INDEX = { byKey: new Map(), ready: false };
function normalizeAudioKey(s) {
  return String(s || '').trim().toLowerCase()
    .replace(/\.[^.]+$/, '')
    .replace(/_\d+$/, '')
    .replace(/^\d+/, '');
}
function buildOfflineAudioIndex() {
  if (OFFLINE_AUDIO_INDEX.ready) return;
  const db = loadMaterials();
  function add(key, file) {
    const k = normalizeAudioKey(key);
    if (k && !OFFLINE_AUDIO_INDEX.byKey.has(k)) OFFLINE_AUDIO_INDEX.byKey.set(k, file);
  }
  for (const it of db.AUDIO) {
    for (const u of (it.resource_urls || [])) {
      try {
        const full = path.join(ROOT, String(u).replace(/^\.\//, ''));
        if (!isFile(full)) continue;
        const base = path.basename(full, path.extname(full));
        add(base, full);
        add(base.replace(/^\d+/, ''), full);
        try { add(JSON.parse(it.name).zh || '', full); } catch (e) {}
      } catch (e) {}
    }
  }
  OFFLINE_AUDIO_INDEX.ready = true;
}
function offlineAudioFor(urlLike) {
  buildOfflineAudioIndex();
  let p = String(urlLike || '').split(/[?#]/)[0];
  try { p = decodeURIComponent(p); } catch (e) {}
  return OFFLINE_AUDIO_INDEX.byKey.get(normalizeAudioKey(path.basename(p.replace(/\\/g, '/')))) || null;
}

const OFFLINE_JSON = path.join(ROOT, 'offline', 'offline_material.json');
const MATERIAL_TYPES = {
  ROLE: ['ALL', 'CHARACTER', 'INTERFACE', 'ITEM', 'EFFECT'],
  BACKGROUND: ['ALL', 'GAME', 'LIFE', 'NATURE'],
  AUDIO: ['ALL', 'SOUND_EFFECT', 'MUSIC'],
};
let MATERIAL_DB = null;
function loadMaterials() {
  if (MATERIAL_DB) return MATERIAL_DB;
  const db = { ROLE: [], BACKGROUND: [], AUDIO: [] };
  let raw;
  try { raw = JSON.parse(vfsReadFileSync(OFFLINE_JSON, 'utf8')); } catch (e) { MATERIAL_DB = db; return db; }
  for (const type of Object.keys(MATERIAL_TYPES)) {
    const byCat = raw[type] || {};
    for (const cat of Object.keys(byCat)) {
      const pages = byCat[cat] || {};
      for (const pg of Object.keys(pages)) {
        for (const it of (pages[pg].items || [])) {

          const urls = (it.resource_urls || []).slice();
          db[type].push(Object.assign({}, it, {
            resource_urls: urls,
            _type: type,
            _cat: cat,
          }));
        }
      }
    }
  }
  MATERIAL_DB = db;
  log(`离线素材库载入：角色 ${db.ROLE.length} / 背景 ${db.BACKGROUND.length} / 声音 ${db.AUDIO.length}`);
  return db;
}

function parseQuery(p) {
  const q = {};
  const idx = p.indexOf('?');
  if (idx < 0) return q;
  for (const kv of p.slice(idx + 1).split('&')) {
    if (!kv) continue;
    const [k, v] = kv.split('=');
    q[decodeURIComponent(k)] = decodeURIComponent(v || '');
  }
  return q;
}

let CACHE_SCRIPT = null, CACHE_SCRIPT_AT = 0;
function buildMaterialCacheScript() {
  const now = Date.now();
  if (CACHE_SCRIPT && now - CACHE_SCRIPT_AT < 5 * 60 * 1000) return CACHE_SCRIPT;
  const db = loadMaterials();
  const out = {};
  for (const type of Object.keys(MATERIAL_TYPES)) {
    for (const cat of MATERIAL_TYPES[type]) {
      const items = db[type]
        .filter(it => cat === 'ALL' || it._cat === cat)
        .map(it => { const o = Object.assign({}, it); delete o._type; delete o._cat; return o; });
      out[type + '-' + cat] = {
        material_items: items,
        total: items.length,
        expire_time: now + 30 * 60 * 1000,
      };
    }
  }
  CACHE_SCRIPT = 'try{var __K4M=' + JSON.stringify(out) +
    ';for(var k in __K4M){localStorage.setItem(k,JSON.stringify(__K4M[k]))}}catch(e){}';
  CACHE_SCRIPT_AT = now;
  return CACHE_SCRIPT;
}

function handleMaterialDefault(res, query) {
  const db = loadMaterials();
  const type = query.type || '';
  const cat = query.category || 'ALL';
  const name = (query.name || '').toLowerCase();
  const offset = parseInt(query.offset || '0', 10) || 0;
  const limit = parseInt(query.limit || '200', 10) || 200;

  const types = type ? [type] : Object.keys(MATERIAL_TYPES);
  let list = [];
  for (const t of types) {
    if (!db[t]) continue;
    list = list.concat(db[t].filter(it => cat === 'ALL' || it._cat === cat));
  }
  if (name) {
    list = list.filter(it => {
      try { return JSON.parse(it.name).zh.toLowerCase().includes(name); } catch (e) { return false; }
    });
  }
  const total = list.length;
  const items = list.slice(offset, offset + limit).map(it => {
    const o = Object.assign({}, it);
    delete o._type; delete o._cat;
    return o;
  });
  sendJson(res, { items, total });
}

const server = http.createServer((req, res) => {
  const parsed = url.parse(req.url);
  const p = decodeURIComponent(parsed.pathname || '/');

  const t0 = process.hrtime.bigint();
  let bytes = 0;
  const _write = res.write.bind(res);
  const _end = res.end.bind(res);
  res.write = function (chunk) {
    if (chunk && typeof chunk !== 'function') bytes += Buffer.byteLength(chunk);
    return _write.apply(null, arguments);
  };
  res.end = function (chunk) {
    if (chunk && typeof chunk !== 'function') bytes += Buffer.byteLength(chunk);
    return _end.apply(null, arguments);
  };
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    const pathname = parsed.pathname || '/';
    const isApi = pathname.startsWith('/mock/') || pathname.startsWith('/k4-material-cache');
    if (LOG_API_ONLY && !isApi) return;
    const status = res.statusCode;
    const flag = status >= 500 ? 'XX' : status >= 400 ? '!!' : '  ';

    let shown = p;
    if (FILES_DIR) shown = shown.split('/' + path.basename(FILES_DIR) + '/').join('/_files/');
    if (parsed.search) shown += parsed.search.slice(0, 60);
    if (shown.length > 110) shown = shown.slice(0, 107) + '...';
    if (status === 404 && /worker\.js|kitten\.sw\.js|favicon/i.test(p)) shown += '  ← 可忽略';
    log(`${flag} ${padTo(req.method || 'GET', 4)} ${padTo(String(status), 4)} ` +
        `${padTo(humanSize(bytes), 7)} ${padTo(ms.toFixed(0) + 'ms', 7)} ${shown}`);
  });

  if (p === '/k4-material-cache.js') {
    const body = buildMaterialCacheScript();
    res.writeHead(200, {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(body);
    return;
  }

  if (/^\/mock\/api\/web\/materials\/default\/?$/.test(p)) {
    handleMaterialDefault(res, parseQuery(parsed.search || ''));
    return;
  }
  if (/^\/mock\/api\/web\/materials\/groups/.test(p)) {

    sendJson(res, { items: [], total: 0 });
    return;
  }
  if (/^\/mock\/api\/web\/materials\/categories/.test(p)) {
    sendJson(res, { items: [], properties: [{ subsets: [] }] });
    return;
  }
  if (/^\/mock\/api\/web\/materials\/?$/.test(p)) {

    sendJson(res, { items: [], total: 0 });
    return;
  }

  if (p.startsWith('/mock/socket/kitten/cv/')) {
    parseJsonBody(req).then(body => {
      if (/\/variables\/delete$/.test(p)) {

        return sendJson(res, { error_code: 0, data: {} });
      }
      if (/\/variables-limit\/check$/.test(p)) {

        return sendJson(res, { is_valid: true, error_code: 0 });
      }
      if (/\/variables\/?$/.test(p) && req.method === 'POST') {

        const id = String(cloudNextId++);
        return sendJson(res, { cvid: id, error_code: 0 });
      }
      if (/\/sync\//.test(p)) return sendJson(res, { error_code: 0, data: {} });
      return sendJson(res, { error_code: 0, data: cloudVarList() });
    });
    return;
  }

  if (p.startsWith('/mock/')) {

    if (/collection|sentry|\/pv|report/.test(p)) {
      res.writeHead(204, { 'Access-Control-Allow-Origin': '*' });
      res.end();
      return;
    }

    if (p.startsWith('/mock/kn-cdn/kitten/')) {
      const local = path.join(ROOT, 'offline', 'kitten', path.basename(p));
      if (isFile(local)) { sendFile(res, local); return; }
    }

    if (p.startsWith('/mock/midi/')) {
      if (isImageUrl(p)) {
        sendFile(res, path.join(ROOT, 'offline', 'midi_placeholder.png'));
      } else {
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Access-Control-Allow-Origin': '*' });
        res.end(Buffer.alloc(0));
      }
      return;
    }

    if (p.startsWith('/mock/hardware') || p.startsWith('/mock/mobile')) {
      sendJson(res, { code: 200, error_code: 0, data: {}, msg: 'ok' });
      return;
    }

    if (p.startsWith('/mock/shequ')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!DOCTYPE html><html><body style="font-family:sans-serif;padding:40px;color:#999">本地版未启用账号登录</body></html>');
      return;
    }

    if (p === '/mock/external') {
      const orig = parseQuery(parsed.search || '').url || '';
      const lm = /\/asset\/lottie\/([^?#]+)$/.exec(orig);
      if (lm) {
        const local = path.join(ROOT, 'build', 'asset', 'lottie', path.basename(lm[1]));
        if (isFile(local)) { sendFile(res, local, 'application/json; charset=utf-8'); return; }
      }
      if (isImageUrl(orig) || /\b(image|img|picture|photo)\b/i.test(orig)) {
        const hit = offlineImageFor(orig) || path.join(ROOT, 'offline', 'offline_missing.png');
        log(`离线图片映射: ${orig.slice(0, 90)} → ${path.basename(hit)}`);
        sendFile(res, hit);
        return;
      }
      if (/\.(mp3|wav|m4a|aac|ogg|flac)(?:[?#]|$)/i.test(orig) || /\/(audio|sound|sounds)\//i.test(orig) || /static-material\.codemao\.cn\/4\//i.test(orig)) {
        const audio = offlineAudioFor(orig) || path.join(ROOT, 'offline', 'offline_material', 'sound', '1_sound_effect', '03咚.mp3');
        sendFile(res, audio);
        return;
      }
      sendJson(res, { code: 200, data: {}, msg: 'ok', error_code: 0 });
      return;
    }

    if (/\.(png|jpe?g|gif|webp|svg|ico|bmp)$/i.test(p)) {
      const hit = offlineImageFor(p) || path.join(ROOT, 'offline', 'offline_missing.png');
      sendFile(res, hit);
      return;
    }

    if (/list|items|rank|feed/i.test(p)) {
      sendJson(res, { code: 200, data: [], items: [], total: 0, list: [] });
      return;
    }

    sendJson(res, { code: 200, data: {}, msg: 'ok', error_code: 0 });
    return;
  }

  let file = resolveFile(p);
  if (!file && !path.extname(p)) {
    file = path.join(ROOT, 'KITTEN4.html');
  }
  if (!file && /\.worker\.js$/i.test(p)) {

    res.writeHead(200, {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-cache',
    });
    res.end(NOOP_WORKER);
    return;
  }
  if (!file) {

    if (/favicon/i.test(p)) {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      res.end(BLANK_PNG);
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found: ' + p);
    if (!/favicon|\.map$|worker\.js|kitten\.sw\.js/i.test(p)) warn('未找到文件: ' + p);
    return;
  }

  vfsReadFile(file, (err, data) => {
    if (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('500 ' + err.message);
      return;
    }
    res.writeHead(200, {
      'Content-Type': mimeOf(file),
      'Cache-Control': 'no-cache',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(data);
  });
});

const cloudWss = new WebSocket.Server({ noServer: true });
function socketEmit(ws, event, data) {
  if (ws.readyState === WebSocket.OPEN) ws.send('42' + JSON.stringify([event, data]));
}
function handleCloudEvent(ws, event, data) {
  switch (event) {
    case 'join':
      socketEmit(ws, 'connect_done', { connect_state: 1 });
      break;
    case 'list_variables':
      socketEmit(ws, 'list_variables_done', cloudVarList());
      break;
    case 'update_vars':

      socketEmit(ws, 'update_vars_done', []);
      break;
    case 'update_private_vars':
      socketEmit(ws, 'update_private_vars_done', { msg: 'ok' });
      break;
    case 'update_lists':

      socketEmit(ws, 'update_lists_done', []);
      break;
    case 'list_ranking':
      socketEmit(ws, 'list_ranking_done', JSON.stringify({ items: [] }));
      break;
  }
}
cloudWss.on('connection', ws => {

  ws.send('0' + JSON.stringify({
    sid: Math.random().toString(36).slice(2),
    upgrades: [], pingInterval: 25000, pingTimeout: 60000,
  }));
  ws.on('message', raw => {
    String(raw).split('\u001e').forEach(packet => {
      if (!packet) return;
      if (packet === '2') { ws.send('3'); return; }
      if (packet === '40') { ws.send('40'); return; }
      if (packet.indexOf('42') === 0) {
        let arr;
        try { arr = JSON.parse(packet.slice(2)); } catch (e) { return; }
        if (Array.isArray(arr) && typeof arr[0] === 'string') handleCloudEvent(ws, arr[0], arr[1]);
      }
    });
  });
});
server.on('upgrade', (req, socket, head) => {
  let u;
  try { u = new URL(req.url, 'http://127.0.0.1'); } catch (e) { return socket.destroy(); }
  if (u.pathname !== '/cloudstorage' && u.pathname !== '/mock/socket/cloudstorage') {
    return socket.destroy();
  }
  cloudWss.handleUpgrade(req, socket, head, ws => cloudWss.emit('connection', ws, req));
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`\n端口 ${PORT} 已被占用，请关闭占用该端口的程序后重新运行。\n`);
  } else {
    console.error('服务启动失败：', e.message);
  }
  setTimeout(() => process.exit(1), 1500);
});

server.listen(PORT, '127.0.0.1', () => {
  const addr = `http://127.0.0.1:${PORT}/`;
  const line = '='.repeat(60);
  console.log(line);
  console.log('  KITTEN4 Web Client（KITTEN4 Web网页客户端）');
  console.log('  已启动: ' + addr);
  console.log('  端口: ' + PORT);
  console.log('  资源目录: ' + ROOT);
  console.log('  日志: ' + (LOG_QUIET ? '已关闭（--quiet）'
    : LOG_API_ONLY ? '仅接口（--log-api）'
    : '全部请求（--quiet 关闭，--log-api 只看接口）'));
  console.log('  关闭此窗口即停止服务');
  console.log(line);

  try { loadMaterials(); } catch (e) {}
  log('服务就绪，等待请求…');
});

let REQ_TOTAL = 0;
const _origEmit = server.emit;
server.emit = function (name) {
  if (name === 'request') REQ_TOTAL++;
  return _origEmit.apply(this, arguments);
};
function bye() {
  log('已停止服务，共处理 ' + REQ_TOTAL + ' 个请求');
  process.exit(0);
}
process.on('SIGINT', bye);
process.on('SIGTERM', bye);
