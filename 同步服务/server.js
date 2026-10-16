/**
 * 刷题鸭 · 同步服务（零依赖，Node 18+，只用内置模块）
 *
 * 作用：让「电脑上双击打开的刷题鸭」和「手机上打开的刷题鸭」共用一份题库。
 * 它只干一件事：按「房间号」存一份 JSON，谁都能取、谁都能推，推的时候带版本号防互相覆盖。
 *
 * 启动：
 *   node server.js
 *   PORT=8788 SYNC_TOKEN=你的密码 node server.js
 *
 * 数据存在 ./data/<房间号>.json，直接复制走就是备份。
 *
 * 接口：
 *   GET  /api/health                      健康检查
 *   GET  /api/sync?room=X&token=Y         拉取（返回 rev / updatedAt / payload）
 *   POST /api/sync?room=X&token=Y         推送 { baseRev, payload }
 *                                         baseRev 对不上 → 返回 { conflict:true, ... }，客户端重新合并再推
 * 静态：把 index.html 放在同目录，访问 http://IP:端口/ 就是刷题鸭手机版。
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');

const PORT = Number(process.env.PORT || 8788);
const HOST = process.env.HOST || '0.0.0.0';
const TOKEN = process.env.SYNC_TOKEN || '';          // 留空 = 不校验（只建议内网用）
const DATA_DIR = path.join(__dirname, 'data');
const MAX_BODY = 12 * 1024 * 1024;                   // 12MB：题库再大也够，同时挡住恶意大包
const ROOM_RE = /^[A-Za-z0-9_-]{1,32}$/;             // 房间号白名单，杜绝路径穿越
const ROOT_DIR = __dirname;                          // 静态文件根目录（放 index.html）

fs.mkdirSync(DATA_DIR, { recursive: true });

/* ---------------- 工具 ---------------- */
const roomFile = r => path.join(DATA_DIR, r + '.json');

function readRoom(room) {
  const f = roomFile(room);
  if (!fs.existsSync(f)) return { rev: 0, updatedAt: 0, payload: null };
  try {
    const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    return {
      rev: Number(d.rev) || 0,
      updatedAt: Number(d.updatedAt) || 0,
      payload: d.payload || null
    };
  } catch (e) {
    // 文件坏了别让整个房间废掉：备份一份后从零开始
    try { fs.renameSync(f, f + '.broken.' + Date.now()); } catch (_) {}
    return { rev: 0, updatedAt: 0, payload: null };
  }
}

function writeRoom(room, obj) {
  const f = roomFile(room);
  const tmp = f + '.tmp.' + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(obj), 'utf8');   // 先写临时文件再改名，断电也不会写坏
  fs.renameSync(tmp, f);
}

function send(res, code, obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    // 电脑双击打开是 file://，浏览器给的 Origin 是 null，这里只能是 *
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS'
  });
  res.end(body);
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.md': 'text/plain; charset=utf-8'
};

// 只服务白名单后缀，且不允许 .. 跳出根目录
function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const full = path.normalize(path.join(ROOT_DIR, rel));
  if (!full.startsWith(ROOT_DIR)) { res.writeHead(403); return res.end('forbidden'); }
  const ext = path.extname(full).toLowerCase();
  if (!MIME[ext]) { res.writeHead(404); return res.end('not found'); }
  fs.readFile(full, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[ext], 'Content-Length': buf.length });
    res.end(buf);
  });
}

/* ---------------- 服务 ---------------- */
const server = http.createServer((req, res) => {
  const u = new url.URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  const p = u.pathname;

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS'
    });
    return res.end();
  }

  if (p === '/api/health') {
    return send(res, 200, { ok: true, v: 1, rooms: fs.readdirSync(DATA_DIR).filter(f => f.endsWith('.json')).length });
  }

  if (p === '/api/sync') {
    const room = String(u.searchParams.get('room') || '');
    if (!ROOM_RE.test(room)) return send(res, 400, { error: '房间号只能是 1~32 位的字母、数字、下划线或短横线' });
    if (TOKEN && u.searchParams.get('token') !== TOKEN) return send(res, 401, { error: '同步密码不对' });

    if (req.method === 'GET') {
      const cur = readRoom(room);
      return send(res, 200, { ok: true, rev: cur.rev, updatedAt: cur.updatedAt, payload: cur.payload });
    }

    if (req.method === 'POST') {
      let raw = '';
      let tooBig = false;
      req.on('data', c => {
        raw += c;
        if (raw.length > MAX_BODY) { tooBig = true; req.destroy(); }
      });
      req.on('error', () => {});
      req.on('end', () => {
        if (tooBig) return send(res, 413, { error: '内容太大了（上限 12MB）' });
        let body;
        try { body = JSON.parse(raw); }
        catch (e) { return send(res, 400, { error: '请求体不是合法的 JSON' }); }
        if (!body || typeof body !== 'object') return send(res, 400, { error: '请求体格式不对' });

        const cur = readRoom(room);
        const baseRev = Number(body.baseRev);
        // 乐观锁：别人先推过就打回，让客户端重新合并后再推（避免静默覆盖对方的题）
        if (baseRev !== cur.rev) {
          return send(res, 200, { conflict: true, rev: cur.rev, updatedAt: cur.updatedAt, payload: cur.payload });
        }
        const next = {
          rev: cur.rev + 1,
          updatedAt: Date.now(),
          payload: body.payload === undefined ? null : body.payload
        };
        try { writeRoom(room, next); }
        catch (e) { return send(res, 500, { error: '写入失败：' + e.message }); }
        return send(res, 200, { ok: true, rev: next.rev, updatedAt: next.updatedAt });
      });
      return;
    }
    return send(res, 405, { error: '只支持 GET / POST' });
  }

  if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res, p);
  res.writeHead(404); res.end('not found');
});

server.listen(PORT, HOST, () => {
  console.log('🦆 刷题鸭同步服务已启动');
  console.log('   地址: http://' + HOST + ':' + PORT);
  console.log('   房间数据目录: ' + DATA_DIR);
  console.log('   同步密码: ' + (TOKEN ? '已设置' : '未设置（任何人都能读写，建议设置）'));
  console.log('   把 index.html 放到同目录，手机访问上面的地址就能刷题');
});
