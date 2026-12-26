// pose-worker.js: 骨格(MoveNet multipose lightning)を、画面の処理とは別に動かす(lab/speedometer.html 用の試作)
// 受け取る: { bitmap: ImageBitmap, t, crop:[x,y,w,h]|null }  返す: { t, kp:[[x,y,score]×17]|null, box, others:[box…] }(元の映像の座標)
/* global ort */
(() => { // 名前がぶつからないよう包む(ai-worker.js で骨格と竹刀を1つの計算役にまとめるため。2026-12-19)
const PQ = new URLSearchParams(self.location.search);
// 2026-12-27: 大きなファイル(モデル19MB・実行部品11MB。大きさは正確なバイト数)は端末に残し、公開のたびに取り直さない。途中で10秒データが止まれば、つなぎ直す(届かないまま、準備の画面でずっと待っていた)。最初のデータだけは30秒待つ(公開の直後は、届き始めるまで10秒を超えることがあり、切るとまた一から待つことになる)
// 中身を変えるときは、KEEP の番号を上げる。?pg=1 のときだけ、届いた割合を { prog: 0〜1 } で知らせる
const KEEP = 'kensoku-files-1', PG = PQ.get('pg') === '1', nap = (ms) => new Promise((z) => setTimeout(z, ms));
const file = (u, n) => ({ url: new URL(u, self.location.href).href, n, got: 0 }); let FILES = []; // いま読んでいるもの(割合の計算用)
const get = (...L) => { FILES = L.map(([u, n]) => file(u, n)); return Promise.all(FILES.map(bytesOf)); };
const tell = () => { if (PG) postMessage({ prog: Math.min(1, FILES.reduce((a, f) => a + f.got, 0) / FILES.reduce((a, f) => a + f.n, 0)), kind: 'pose' }); };
async function bytesOf(f) {
  let box = null; try { box = await caches.open(KEEP); const hit = await box.match(f.url), b = hit && await hit.arrayBuffer(); if (b && b.byteLength === f.n) { f.got = f.n; tell(); return b; } } catch (e) { box = null; /* 残せない端末: 毎回読む */ }
  for (let k = 0; ; k++) {
    const stop = new AbortController(); let timer = 0; const watch = (ms) => { clearTimeout(timer); timer = setTimeout(() => stop.abort(), ms); };
    try {
      watch(30000); const res = await fetch(f.url, { signal: stop.signal }); if (!res.ok) throw Object.assign(new Error('HTTP ' + res.status), { http: true });
      const parts = [], rd = res.body.getReader(); let at = 0; f.got = 0;
      for (;;) { watch(f.got ? 10000 : 30000); const { done, value } = await rd.read(); if (done) break; parts.push(value); f.got += value.length; if (performance.now() - at > 250) { at = performance.now(); tell(); } }
      clearTimeout(timer); const b = await new Blob(parts).arrayBuffer(); if (b.byteLength !== f.n) throw new Error('大きさが違う ' + b.byteLength); tell();
      if (box) box.put(f.url, new Response(b.slice(0))).catch(() => { /* 空きがない */ });
      return b;
    } catch (e) { clearTimeout(timer); if (k >= 3) { e.offline = !e.http; throw e; } await nap(1000 * (k + 1)); }
  }
}
const needOrt = () => { if (!self.ort) importScripts('../../js/vendor/ort/ort.wasm.min.js'); /* まとめた計算役(ai-worker.js)では1回だけ読む */ ort.env.wasm.wasmPaths = new URL('../../js/vendor/ort/', self.location.href).href; ort.env.wasm.numThreads = 1; };
let net = null, sess = null;
const oldNet = async () => { needOrt(); const [model, wasm] = await get(['../models/movenet_multipose_lightning_1.onnx', 19114824], ['../../js/vendor/ort/ort-wasm-simd-threaded.wasm', 11246032]); if (!ort.env.wasm.wasmBinary) ort.env.wasm.wasmBinary = wasm; sess = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'] }); };
// 2026-12-27: 骨格は LiteRT(pose-net.js)で動かす。同じ答えで、1回の計算が約4割短い。読めない端末・まとめた計算役・?rt=ort は、前の部品(onnxruntime-web)で動かす
const newNet = async () => { // 電波が切れて読めないときは、もう30MB読む前の部品には行かず、エラーで返す(ページが作り直す)
  try { importScripts('./pose-net.js?v=' + (PQ.get('v') || '')); await PoseNet.load(get); await PoseNet.run(new Uint8ClampedArray(160 * 224 * 4), 160, 224); net = PoseNet; } catch (e) { if (e && e.offline) throw e; net = null; await oldNet(); }
};
const ready = (self.__COMBINED || PQ.get('rt') === 'ort' || PQ.get('pm') === 'single' ? oldNet() : newNet())
  .then(() => { postMessage({ ready: true, kind: 'pose', rt: net ? 'litert' : 'ort' }); })
  .catch((e) => postMessage({ error: String(e), offline: !!(e && e.offline), kind: 'pose' }));
// 2026-12-19: 1人用(SinglePose Lightning、192×192)。一度見つけた人のまわりだけを追うときに使う(?pm=single)。Chrome で 1回30ms(複数人用の幅192は74ms)
const PM = PQ.get('pm') || 'multi';
let sp = null;
if (PM === 'single') needOrt();
if (PM === 'single') ort.InferenceSession.create(new URL('../models/movenet_singlepose_lightning_4.onnx', self.location.href).href, { executionProviders: ['wasm'] }).then((s) => { sp = s; }).catch(() => { /* 複数人用だけで動く */ });
let cv = null, cx = null;
const PW = Math.max(96, Math.min(320, Math.round((+new URLSearchParams(self.location.search).get('pw') || 256) / 32) * 32)); // AI に入れる絵の幅(標準256。計算の時間は画素の数にほぼ比例する)
const onMsg = async (ev) => { // 2026-12-19: 中で失敗しても必ず返事をする(iPhone SE2 で1回答えたきり黙り、ページが待ち続けていた)
  try { await run(ev); } catch (e) { try { ev.data.bitmap.close(); } catch (e2) { /* 閉じ済み */ } postMessage({ t: ev.data.t, kp: null, err: String(e && e.message || e) }); }
};
async function infer(px, W, H) { // 6人 × 56 の数字(縦横は 0〜1)
  if (net) { try { return await net.run(px, W, H); } catch (e) { net = null; await oldNet(); } } // 途中でだめになったら、前の部品に替えて続ける
  const d = new Int32Array(W * H * 3); for (let i = 0, j = 0; i < px.length; i += 4) { d[j++] = px[i]; d[j++] = px[i + 1]; d[j++] = px[i + 2]; }
  return (await sess.run({ input: new ort.Tensor('int32', d, [1, H, W, 3]) })).output_0.data;
}
async function run(ev) {
  if (ev.data.px) { await runPx(ev.data); return; } // 画素で受け取ったとき(?pp=1 の試し)
  const { bitmap, t, crop, prefer } = ev.data, q0 = performance.now(), npx = bitmap.width * bitmap.height; // prefer: 前に測っていた人の箱。横切った人(大きく写る)に乗り移らないよう、近い人を選ぶ(2026-12-12)
  await ready; if (!sess && !net) { bitmap.close(); postMessage({ t, kp: null }); return; }
  if (sp && crop && prefer) { await runSingle(bitmap, t, crop, q0, npx); return; }
  const VW = bitmap.width, VH = bitmap.height, r = crop ? { x: crop[0], y: crop[1], w: crop[2], h: crop[3] } : { x: 0, y: 0, w: VW, h: VH };
  let W = PW, sc = W / r.w, ch = Math.round(r.h * sc), H = Math.ceil(ch / 32) * 32;
  if (H > 512) { W = Math.floor(W * 512 / H / 32) * 32 || 128; sc = W / r.w; ch = Math.round(r.h * sc); H = Math.ceil(ch / 32) * 32; }
  if (!cv) { cv = new OffscreenCanvas(W, H); cx = cv.getContext('2d', { willReadFrequently: true }); }
  cv.width = W; cv.height = H; cx.fillStyle = '#000'; cx.fillRect(0, 0, W, H);
  { // 映像の外にはみ出す部分は描かない(Safari ははみ出した切り出しを丸ごと描かないため。2026-12-19)
    const ax = Math.max(0, r.x), ay = Math.max(0, r.y), bx = Math.min(VW, r.x + r.w), by = Math.min(VH, r.y + r.h);
    if (bx > ax && by > ay) cx.drawImage(bitmap, ax, ay, bx - ax, by - ay, (ax - r.x) * sc, (ay - r.y) * sc, (bx - ax) * sc, (by - ay) * sc);
  }
  bitmap.close();
  const px = cx.getImageData(0, 0, W, H).data;
  const q1 = performance.now(), o = await infer(px, W, H), q2 = performance.now();
  const { best, bbox, boxes } = pick(o, W, H, sc, r, prefer);
  postMessage({ t, kp: best, box: bbox, others: boxes.filter((b) => b !== bbox), pm: [q1 - q0, q2 - q1, performance.now() - q2, npx, W * H] }); // pm: 1回の内訳(下ごしらえ・計算・後始末 ms、受け取った絵の画素数、AI に入れた画素数)
}
function pick(o, W, H, sc, r, prefer) { // 6人の答えから、測る人を選ぶ(元の映像の座標に直す)
  let best = null, area = 0, bbox = null; const boxes = [];
  for (let p = 0; p < 6; p++) {
    const q = o.subarray(p * 56, p * 56 + 56); if (q[55] < 0.15) continue;
    const b = [q[52] * W / sc + r.x, q[51] * H / sc + r.y, q[54] * W / sc + r.x, q[53] * H / sc + r.y]; boxes.push(b);
    let a = (q[54] - q[52]) * (q[53] - q[51]);
    if (prefer) { const pw = prefer[2] - prefer[0], ph = prefer[3] - prefer[1], dc = Math.hypot((b[0] + b[2] - prefer[0] - prefer[2]) / 2, (b[1] + b[3] - prefer[1] - prefer[3]) / 2) / Math.max(1, ph), hr = (b[3] - b[1]) / Math.max(1, ph); if (dc > 1 || hr < 0.5 || hr > 2) continue; a = 1 / (1 + dc * 3 + Math.abs(Math.log(Math.max(0.05, hr))) * 2); void pw; } // 2026-12-19: 前の人から体の高さ1つ分より離れた人・大きさが倍以上違う人には移らない(通りがかった人・カメラの前の顔に移っていた) // 近くて大きさが同じほど高い
    if (a <= area) continue; area = a; bbox = b;
    best = []; for (let k = 0; k < 17; k++) best.push([q[k * 3 + 1] * W / sc + r.x, q[k * 3] * H / sc + r.y, q[k * 3 + 2]]);
  }
  return { best, bbox, boxes };
}
async function runPx({ px, W, H, sc, r, npx, t, prefer }) { // ページが AI の大きさに描いた画素をそのまま使う(描き直し・読み出しをしない)
  const q0 = performance.now(); await ready; if (!sess && !net) { postMessage({ t, kp: null }); return; }
  const q1 = performance.now(), o = await infer(px, W, H), q2 = performance.now();
  const { best, bbox, boxes } = pick(o, W, H, sc, r, prefer);
  postMessage({ t, kp: best, box: bbox, others: boxes.filter((b) => b !== bbox), pm: [q1 - q0, q2 - q1, performance.now() - q2, npx, W * H] });
}
let chain = Promise.resolve(); const onMsgQ = (ev) => { chain = chain.then(() => onMsg(ev)); }; // 預けられたコマは届いた順に1つずつ計算する(同時に2つ預けるため。2026-12-19)
async function runSingle(bitmap, t, crop, q0, npx) { // 前の人のまわり(crop)を正方形に広げて 192×192 に。外は黒(複数人用と同じ)
  const S = 192, VW = bitmap.width, VH = bitmap.height, side = Math.max(crop[2], crop[3]), r = { x: crop[0] + crop[2] / 2 - side / 2, y: crop[1] + crop[3] / 2 - side / 2, w: side, h: side }, sc = S / side;
  if (!cv) { cv = new OffscreenCanvas(S, S); cx = cv.getContext('2d', { willReadFrequently: true }); }
  cv.width = S; cv.height = S; cx.fillStyle = '#000'; cx.fillRect(0, 0, S, S);
  const ax = Math.max(0, r.x), ay = Math.max(0, r.y), bx = Math.min(VW, r.x + r.w), by = Math.min(VH, r.y + r.h);
  if (bx > ax && by > ay) cx.drawImage(bitmap, ax, ay, bx - ax, by - ay, (ax - r.x) * sc, (ay - r.y) * sc, (bx - ax) * sc, (by - ay) * sc);
  bitmap.close();
  const px = cx.getImageData(0, 0, S, S).data, d = new Int32Array(S * S * 3);
  for (let i = 0, j = 0; i < px.length; i += 4) { d[j++] = px[i]; d[j++] = px[i + 1]; d[j++] = px[i + 2]; }
  const q1 = performance.now(), o = (await sp.run({ input: new ort.Tensor('int32', d, [1, S, S, 3]) })).output_0.data, q2 = performance.now();
  const kp = []; for (let k = 0; k < 17; k++) kp.push([o[k * 3 + 1] * side + r.x, o[k * 3] * side + r.y, o[k * 3 + 2]]);
  // 肩・腰の自信が低い = 見失った(ページは1.5秒後に複数人用で探し直す)
  const core = [5, 6, 11, 12].reduce((m, k) => m + kp[k][2], 0) / 4, vis = kp.filter((p) => p[2] > 0.2);
  const ok = core > 0.2 && vis.length >= 5, box = ok ? [Math.min(...vis.map((p) => p[0])), Math.min(...vis.map((p) => p[1])), Math.max(...vis.map((p) => p[0])), Math.max(...vis.map((p) => p[1]))] : null;
  postMessage({ t, kp: ok ? kp : null, box, others: [], pm: [q1 - q0, q2 - q1, performance.now() - q2, npx, S * S] });
}
(self.__ai || (self.__ai = {})).pose = onMsgQ; if (!self.__COMBINED) self.onmessage = onMsgQ;
})();
