// gpu-test-worker.js: lab/memtest.html の「GPU で計算(試し)」用(2026-12-19)。
// 同じ実行部品(onnxruntime-web 1.31.1 の WebGPU 版)・同じモデル・同じ入力で、CPU(wasm)と GPU(webgpu)の計算時間を比べ、答えのずれも出す。
// モデルの精度の話と混ぜないため: モデルも入力も同じにして、計算する場所だけを替える。答えがほぼ同じなら、速さだけの違いと言える
/* global ort */
importScripts('../../js/vendor/ort-webgpu/ort.webgpu.min.js');
ort.env.wasm.wasmPaths = new URL('../../js/vendor/ort-webgpu/', self.location.href).href;
ort.env.wasm.numThreads = 1;
const say = (o) => postMessage(o);
const med = (a) => { const b = a.slice().sort((x, y) => x - y); return b[b.length >> 1]; };

function inputs(bm) { // 骨格: 人のまわり(600×720)を幅192に(本番と同じ作り方)。竹刀: 手元のまわり480四方を192×192に
  const PW = 192, r = { x: 340, y: 0, w: 600, h: 720 }, sc = PW / r.w, PH = Math.ceil(Math.round(r.h * sc) / 32) * 32;
  const c1 = new OffscreenCanvas(PW, PH), x1 = c1.getContext('2d', { willReadFrequently: true }); x1.fillStyle = '#000'; x1.fillRect(0, 0, PW, PH); x1.drawImage(bm, r.x, r.y, r.w, r.h, 0, 0, PW, r.h * sc);
  const p1 = x1.getImageData(0, 0, PW, PH).data, pose = new Int32Array(PW * PH * 3); for (let i = 0, j = 0; i < p1.length; i += 4) { pose[j++] = p1[i]; pose[j++] = p1[i + 1]; pose[j++] = p1[i + 2]; }
  const S = 192, c2 = new OffscreenCanvas(S, S), x2 = c2.getContext('2d', { willReadFrequently: true }); x2.drawImage(bm, 400, 40, 480, 480, 0, 0, S, S);
  const p2 = x2.getImageData(0, 0, S, S).data, sw = new Float32Array(S * S * 3); for (let i = 0, j = 0; i < p2.length; i += 4) { sw[j++] = p2[i]; sw[j++] = p2[i + 1]; sw[j++] = p2[i + 2]; }
  return { pose, PW, PH, sw, S };
}
function poseKp(o, PW, PH) { // いちばん大きい人の17点(入力の画素)
  let best = null, area = 0; for (let p = 0; p < 6; p++) { const q = o.subarray(p * 56, p * 56 + 56); if (q[55] < 0.15) continue; const a = (q[54] - q[52]) * (q[53] - q[51]); if (a <= area) continue; area = a; best = []; for (let k = 0; k < 17; k++) best.push([q[k * 3 + 1] * PW, q[k * 3] * PH, q[k * 3 + 2]]); }
  return best;
}
function heatPk(h, k, G = 48) { let m = -1e9, at = 0; const o = k * G * G; for (let i = 0; i < G * G; i++) if (h[o + i] > m) { m = h[o + i]; at = i; } return [(at % G) * 4, Math.floor(at / G) * 4]; } // 192の画素
async function bench(ep, I, N) {
  const t0 = performance.now();
  const ps = await ort.InferenceSession.create(new URL('../models/movenet_multipose_lightning_1.onnx', self.location.href).href, { executionProviders: [ep] });
  const ss = await ort.InferenceSession.create(new URL('../models/swordnet_v5.onnx', self.location.href).href, { executionProviders: [ep] });
  const load = performance.now() - t0, pT = [], sT = []; let po = null, so = null;
  for (let i = 0; i < N + 3; i++) {
    let a = performance.now(); const r1 = await ps.run({ input: new ort.Tensor('int32', I.pose, [1, I.PH, I.PW, 3]) }); po = r1.output_0.data; const b = performance.now();
    const r2 = await ss.run({ image: new ort.Tensor('float32', I.sw, [1, I.S, I.S, 3]) }); so = r2.heat.data; const c = performance.now();
    if (i >= 3) { pT.push(b - a); sT.push(c - b); } // 最初の3回は温め(GPU は最初に準備がいる)
  }
  try { await ps.release(); await ss.release(); } catch (e) { /* そのまま */ }
  return { load, pose: med(pT), sword: med(sT), po: Float32Array.from(po), so: Float32Array.from(so) };
}
self.onmessage = async (ev) => {
  const N = ev.data.n || 15, I = inputs(ev.data.bitmap); ev.data.bitmap.close();
  let gpu = 'なし';
  try { if (self.navigator.gpu) { const ad = await navigator.gpu.requestAdapter(); gpu = ad ? 'あり' + (ad.info ? `(${[ad.info.vendor, ad.info.architecture, ad.info.description].filter(Boolean).join(' ')})` : '') : 'あり(使える GPU が見つからない)'; } } catch (e) { gpu = 'エラー ' + (e && e.message || e); }
  say({ log: `  GPU(WebGPU): ${gpu}・骨格の入力 ${I.PW}×${I.PH}・竹刀の入力 ${I.S}×${I.S}・${N}回の真ん中の値` });
  const res = {};
  for (const ep of ['wasm', 'webgpu']) {
    if (ep === 'webgpu' && !gpu.startsWith('あり')) { say({ log: '  GPU: この端末(ブラウザ)では使えないので飛ばす' }); continue; }
    say({ mark: `GPU で計算・${ep}`, now: `${ep === 'wasm' ? 'CPU' : 'GPU'} で計算中…` });
    try { const r = await bench(ep, I, N); res[ep] = r; say({ log: `  ${ep === 'wasm' ? 'CPU(wasm)' : 'GPU(webgpu)'}: 読み込み ${r.load.toFixed(0)}ms ・ 骨格 ${r.pose.toFixed(1)}ms ・ 竹刀 ${r.sword.toFixed(1)}ms` }); }
    catch (e) { say({ log: `  ${ep}: 失敗 ${String(e && e.message || e).slice(0, 160)}` }); }
  }
  if (res.wasm && res.webgpu) { // 答えのずれ(同じモデル・同じ入力なので、ほぼ0のはず)
    const a = poseKp(res.wasm.po, I.PW, I.PH), b = poseKp(res.webgpu.po, I.PW, I.PH);
    const kd = a && b ? Math.max(...a.map((p, k) => Math.hypot(p[0] - b[k][0], p[1] - b[k][1]))) : null;
    let pd = 0; for (let i = 0; i < res.wasm.po.length; i++) pd = Math.max(pd, Math.abs(res.wasm.po[i] - res.webgpu.po[i]));
    let hd = 0; for (let i = 0; i < res.wasm.so.length; i++) hd = Math.max(hd, Math.abs(res.wasm.so[i] - res.webgpu.so[i]));
    const g = [0, 1].map((k) => { const p = heatPk(res.wasm.so, k), q = heatPk(res.webgpu.so, k); return Math.hypot(p[0] - q[0], p[1] - q[1]); });
    say({ log: `  CPU と GPU の答えのずれ: 骨格の点 最大 ${kd == null ? '(人なし)' : kd.toFixed(2) + '画素'} ・ 骨格の出力の値 最大差 ${pd.toFixed(4)} ・ 竹刀の手元/剣先 ${g.map((x) => x.toFixed(1)).join('/')}画素 ・ 竹刀の地図の値 最大差 ${hd.toFixed(4)}` });
    say({ log: `  GPU は CPU の ${(res.wasm.pose / res.webgpu.pose).toFixed(2)}倍(骨格)・${(res.wasm.sword / res.webgpu.sword).toFixed(2)}倍(竹刀)の速さ` });
  }
  say({ done: true });
};
