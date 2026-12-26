// server.mjs: 点検用の小さな配信役。リポジトリの中身をそのまま配り、大きなAIのファイルだけ「遅い・途中で止まる・届かない」を真似できる
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.wasm': 'application/wasm' };
const BIG = /\.(onnx|wasm|tflite|bin)$/;

// 計算役の答えを、かかった時間の (k - 1) 倍だけ遅らせる(遅い端末のつもり)
const SLOW = (k) => `(() => { let t0 = 0; addEventListener('message', () => { t0 = performance.now(); }); const send = self.postMessage.bind(self); self.postMessage = (d, ...more) => { if (t0 && d && 't' in d) { const n = performance.now(), end = n + Math.min(400, n - t0) * ${k - 1}; while (performance.now() < end); } send(d, ...more); }; })();\n`;

// net: { rate: 1秒に送るバイト数, stall: 途中で黙る回数(ファイルごと。Infinity = いつも), missing: 404にする, slow: 計算役を何倍遅くするか }
// base: 「/try」の下に置いた形で配る。extra: { 道: ファイル }
export async function serve(root, net = {}, { base = '', extra = {} } = {}) {
  const asked = {}; // ファイルごとに頼まれた回数
  const server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname), name = path.endsWith('/') ? `${path}index.html` : path;
    try {
      if (!extra[name] && base && !name.startsWith(`${base}/`)) throw new Error('外');
      let body = await readFile(extra[name] || join(root, normalize(extra[name] ? '' : name.slice(base.length)))); const head = { 'content-type': TYPES[extname(name)] || 'application/octet-stream', 'cache-control': 'no-store' };
      if (net.slow && /-worker\.js$/.test(name)) body = Buffer.concat([Buffer.from(SLOW(net.slow)), body]);
      if (!BIG.test(name)) { res.writeHead(200, head); res.end(body); return; }
      asked[name] = (asked[name] || 0) + 1;
      if (net.missing) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { ...head, 'content-length': body.length });
      const stop = asked[name] <= (net.stall || 0) ? Math.floor(body.length * 0.4) : body.length;
      if (!net.rate) { if (stop < body.length) res.write(body.subarray(0, stop)); else res.end(body); return; }
      const step = Math.ceil(net.rate / 10); let at = 0;
      const timer = setInterval(() => { if (res.destroyed) { clearInterval(timer); return; } const to = Math.min(stop, at + step); res.write(body.subarray(at, to)); at = to; if (at >= stop) { clearInterval(timer); if (stop === body.length) res.end(); } }, 100);
    } catch (e) { res.writeHead(404); res.end(); }
  });
  await new Promise((z) => server.listen(0, '127.0.0.1', z));
  return { url: `http://127.0.0.1:${server.address().port}`, asked, close: () => { server.closeAllConnections(); server.close(); } };
}
