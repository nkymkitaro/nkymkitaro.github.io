// sword-worker.js: 竹刀のモデル(SwordNet v1)を、画面の処理とは別に動かす(lab/speedometer.html の「AI(試作)」用。2026-12-13)
// 受け取る: { bm: ImageBitmap(1コマ), crop:[x0,y0,一辺](元の映像の画素), t }  返す: { t, grip:[x,y], tip:[x,y], conf:[手元側, 剣先] }(元の映像の座標)
// モデル: 人のまわり192×192 → 竹刀の2点(手元側の端・剣先)の地図48×48。学習はキム兄(本人の了承あり)・中山さん・ほかの人の素振り
/* global ort */
importScripts('../../js/vendor/ort/ort.wasm.min.js');
ort.env.wasm.wasmPaths = new URL('../../js/vendor/ort/', self.location.href).href;
ort.env.wasm.numThreads = 1;
const S = 192, G = 48; let sess = null;
const oc = new OffscreenCanvas(S, S), cx = oc.getContext('2d', { willReadFrequently: true });
const buf = new Float32Array(S * S * 3);
const MODEL = 'swordnet_' + ({ v1: 'v1', v2: 'v2' }[new URLSearchParams(self.location.search).get('m')] || 'v3'); // ページの ?model=(標準 v3)
ort.InferenceSession.create(new URL(`../models/${MODEL}.onnx`, self.location.href).href, { executionProviders: ['wasm'] })
  .then((s) => { sess = s; postMessage({ ready: true }); }).catch((e) => postMessage({ error: String(e) }));
function peak(h, k) { // 地図の山の位置(やわらかい最大。学習のときと同じ)と、確からしさ(最大値のsigmoid)
  let mx = -1e9; const o = k * G * G; for (let i = 0; i < G * G; i++) if (h[o + i] > mx) mx = h[o + i];
  let sw = 0, sx = 0, sy = 0; for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) { const w = Math.exp((h[o + y * G + x] - mx) * 8); sw += w; sx += w * x; sy += w * y; }
  return [sx / sw * 4, sy / sw * 4, 1 / (1 + Math.exp(-mx))];
}
onmessage = async (ev) => {
  const { bm, crop, t } = ev.data;
  if (!sess) { bm.close(); postMessage({ t, busy: true }); return; }
  const [x0, y0, side] = crop;
  cx.fillStyle = '#777'; cx.fillRect(0, 0, S, S); cx.drawImage(bm, x0, y0, side, side, 0, 0, S, S); bm.close();
  const d = cx.getImageData(0, 0, S, S).data; for (let i = 0, o = 0; i < d.length; i += 4) { buf[o++] = d[i]; buf[o++] = d[i + 1]; buf[o++] = d[i + 2]; }
  const r = await sess.run({ image: new ort.Tensor('float32', buf, [1, S, S, 3]) }); const h = r.heat.data;
  const a = peak(h, 0), b = peak(h, 1), k = side / S;
  postMessage({ t, grip: [x0 + a[0] * k, y0 + a[1] * k], tip: [x0 + b[0] * k, y0 + b[1] * k], conf: [a[2], b[2]] });
};
