// sword-worker.js: 竹刀のモデル(SwordNet。標準 v5)を、画面の処理とは別に動かす(lab/speedometer.html の「AI(試作)」用。2026-12-13)
// 受け取る: { bm: ImageBitmap(1コマ), crop:[x0,y0,一辺](元の映像の画素), t }  返す: { t, grip:[x,y], tip:[x,y], conf:[手元側, 剣先] }(元の映像の座標)
// モデル: 人のまわり192×192 → 竹刀の2点(手元側の端・剣先)の地図48×48。学習はキム兄(本人の了承あり)・中山さん・ほかの人の素振り
/* global ort */
(() => { // 名前がぶつからないよう包む(ai-worker.js で骨格と竹刀を1つの計算役にまとめるため。2026-12-19)
if (!self.ort) importScripts('../../js/vendor/ort/ort.wasm.min.js'); // まとめた計算役(ai-worker.js)では1回だけ読む
ort.env.wasm.wasmPaths = new URL('../../js/vendor/ort/', self.location.href).href;
ort.env.wasm.numThreads = 1;
const S = 192, G = 48; let sess = null;
const M = new URLSearchParams(self.location.search).get('m'), N = M === 'b9' ? 3 : 1; // N: 1回に見るコマの数。b9 は前・今・後の3コマ(縦に並べた 192×576 で受け取る。2026-12-26)
const oc = new OffscreenCanvas(S, S * N), cx = oc.getContext('2d', { willReadFrequently: true });
const buf = new Float32Array(S * S * 3 * N);
const MODEL = M === 'b8c' || M === 'b9' ? 'try/swordnet_' + M : 'swordnet_' + ({ v1: 'v1', v2: 'v2', v3: 'v3', v4: 'v4' }[M] || 'v5'); // ページの ?model=(標準 v5)
ort.InferenceSession.create(new URL(`../models/${MODEL}.onnx`, self.location.href).href, { executionProviders: ['wasm'] })
  .then((s) => { sess = s; postMessage({ ready: true, kind: 'sword' }); }).catch((e) => postMessage({ error: String(e), kind: 'sword' }));
function peak(h, k) { // 地図の山の位置(やわらかい最大。学習のときと同じ)と、確からしさ(最大値のsigmoid)
  let mx = -1e9; const o = k * G * G; for (let i = 0; i < G * G; i++) if (h[o + i] > mx) mx = h[o + i];
  let sw = 0, sx = 0, sy = 0; for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) { const w = Math.exp((h[o + y * G + x] - mx) * 8); sw += w; sx += w * x; sy += w * y; }
  return [sx / sw * 4, sy / sw * 4, 1 / (1 + Math.exp(-mx))];
}
// v4 から: モデルの3つ目の出力は「竹刀の線」(手元〜剣先の帯)。剣先の候補(熱の山)を上から5つまで出し、
// 手元から候補まで線がずっと続いているものを選ぶ(剣先が顔や飾りに飛ぶのを抑える。test/replay-video.mjs の --tip-pick と同じ。2026-12-16)
function lineScore(h, g, t) { // 線の上の確からしさの、下から2割の値
  const o = 2 * G * G, v = []; for (let s = 0.1; s <= 0.9; s += 0.05) { const x = Math.round((g[0] + (t[0] - g[0]) * s) / 4), y = Math.round((g[1] + (t[1] - g[1]) * s) / 4); if (x < 0 || y < 0 || x >= G || y >= G) continue; v.push(1 / (1 + Math.exp(-h[o + y * G + x]))); }
  if (v.length < 5) return 0; v.sort((p, q) => p - q); return v[Math.floor(v.length * 0.2)];
}
function tipPick(h, a) {
  const o = G * G, pk = [];
  for (let y = 1; y < G - 1; y++) for (let x = 1; x < G - 1; x++) { const v = h[o + y * G + x]; let m = true; for (let j = -1; j <= 1 && m; j++) for (let i = -1; i <= 1; i++) if ((i || j) && h[o + (y + j) * G + x + i] > v) { m = false; break; } if (m) pk.push([v, x, y]); }
  if (!pk.length) return peak(h, 1);
  pk.sort((p, q) => q[0] - p[0]); const top = pk.slice(0, 5).filter((p) => p[0] > pk[0][0] - 4);
  let best = null;
  for (const [v, x, y] of top) {
    let sw = 0, sx = 0, sy = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const X = x + i, Y = y + j; if (X < 0 || Y < 0 || X >= G || Y >= G) continue; const w = Math.exp((h[o + Y * G + X] - v) * 8); sw += w; sx += w * X; sy += w * Y; }
    const t = [sx / sw * 4, sy / sw * 4], cf = 1 / (1 + Math.exp(-v)), sc = cf * (0.2 + lineScore(h, a, t));
    if (!best || sc > best.sc) best = { sc, t, cf };
  }
  return [best.t[0], best.t[1], best.cf, best.sc];
}
const onMsg = async (ev) => { // 2026-12-19: 中で失敗しても必ず返事をする(返事が無いとページが待ち続ける)
  try { await run(ev); } catch (e) { try { ev.data.bm.close(); } catch (e2) { /* 閉じ済み */ } postMessage({ t: ev.data.t, busy: true, err: String(e && e.message || e) }); }
};
async function run(ev) {
  const { bm, crop, t } = ev.data, q0 = performance.now(), npx = bm.width * bm.height;
  if (!sess) { bm.close(); postMessage({ t, busy: true }); return; }
  const [x0, y0, side] = crop;
  if (ev.data.pre) { cx.drawImage(bm, 0, 0, S, S * N); } else { // pre: 画面側で切り出し済み(192×192。2026-12-19 映像のコマを丸ごと送ると、iPhone の縦の映像で1コマ3.7MBを毎回写していた)
  cx.fillStyle = '#777'; cx.fillRect(0, 0, S, S);
  // 切り出しが映像の外にはみ出すときは、映像の中の部分だけを、その位置に描く(外は灰色のまま。学習と同じ)。
  // 2026-12-19: Safari(iPhone)は、はみ出した切り出しを丸ごと描かない(Chrome は中だけ描く)。手元のまわり胴×6 はほぼ毎回はみ出すので、
  // iPhone では AI に灰色の絵しか届かず、竹刀が一度も見つからなかった
  const ax = Math.max(0, x0), ay = Math.max(0, y0), bx = Math.min(bm.width, x0 + side), by = Math.min(bm.height, y0 + side), k0 = S / side;
  if (bx > ax && by > ay) cx.drawImage(bm, ax, ay, bx - ax, by - ay, (ax - x0) * k0, (ay - y0) * k0, (bx - ax) * k0, (by - ay) * k0);
  }
  bm.close();
  const d = cx.getImageData(0, 0, S, S * N).data;
  for (let f = 0; f < N; f++) for (let i = f * S * S * 4, e = i + S * S * 4, o = f * 3; i < e; i += 4, o += 3 * N) { buf[o] = d[i]; buf[o + 1] = d[i + 1]; buf[o + 2] = d[i + 2]; }
  const q1 = performance.now(), r = await sess.run({ image: new ort.Tensor('float32', buf, [1, S, S, 3 * N]) }), q2 = performance.now(); const h = r.heat.data;
  const a = peak(h, 0), b = h.length >= 3 * G * G ? tipPick(h, a) : peak(h, 1), k = side / S;
  postMessage({ t, grip: [x0 + a[0] * k, y0 + a[1] * k], tip: [x0 + b[0] * k, y0 + b[1] * k], conf: [a[2], b[2]], sc: b.length > 3 ? b[3] * a[2] : a[2] * b[2], pm: [q1 - q0, q2 - q1, performance.now() - q2, npx] }); // pm: 1回の内訳(下ごしらえ・計算・後始末 ms、受け取った絵の画素数)
}
let chain = Promise.resolve(); const onMsgQ = (ev) => { chain = chain.then(() => onMsg(ev)); }; // 預けられたコマは届いた順に1つずつ計算する(同時に2つ預けるため。2026-12-19)
(self.__ai || (self.__ai = {})).sword = onMsgQ; if (!self.__COMBINED) self.onmessage = onMsgQ;
})();
