// mt-worker.js: lab/mt/index.html 用(2026-12-24)。計算をいくつのコア(スレッド)で分けると速くなるかを測る
// 同じモデル・同じ入力で、numThreads だけを替える。1回の計算時間の真ん中の値を返す
/* global ort */
const T = Number(new URLSearchParams(self.location.search).get('t') || '1');
importScripts('../../js/vendor/ort/ort.wasm.min.js');
const ORT = new URL('../../js/vendor/ort/', self.location.href).href;
ort.env.wasm.wasmPaths = ORT;
ort.env.wasm.numThreads = T;
// 複数のコアのときは、手伝いの計算役(worker)をこのフォルダの外のファイルから作れない(設定を足すのは /lab/mt/ の中だけ)。
// そこで計算役のプログラム(.mjs)を一度読んで blob にし、そこから作る(blob はこの計算役と同じ扱いになる)
const prep = T > 1 ? fetch(ORT + 'ort-wasm-simd-threaded.mjs').then((r) => r.text()).then((t) => { ort.env.wasm.wasmPaths = { mjs: URL.createObjectURL(new Blob([t], { type: 'text/javascript' })), wasm: ORT + 'ort-wasm-simd-threaded.wasm' }; }) : Promise.resolve();
const M = {
  multi: { f: '../models/movenet_multipose_lightning_1.onnx', name: 'input', type: 'int32', shape: [1, 256, 192, 3] },
  single: { f: '../models/movenet_singlepose_lightning_4.onnx', name: 'input', type: 'int32', shape: [1, 192, 192, 3] },
  sword: { f: '../models/swordnet_v5.onnx', name: 'image', type: 'float32', shape: [1, 192, 192, 3] },
  p4: { f: '../models/try/posenet_p4.onnx', name: 'image', type: 'float32', shape: [1, 256, 192, 3] },
};
const med = (a) => { const b = a.slice().sort((x, y) => x - y); return b[b.length >> 1]; };
self.onmessage = async (ev) => {
  await prep; const N = ev.data.n || 15, out = {};
  for (const k of ev.data.models) {
    const m = M[k];
    try {
      const t0 = performance.now(); const s = await ort.InferenceSession.create(new URL(m.f, self.location.href).href, { executionProviders: ['wasm'] }); const load = performance.now() - t0;
      const n = m.shape.reduce((a, b) => a * b, 1), d = m.type === 'int32' ? new Int32Array(n) : new Float32Array(n);
      for (let i = 0; i < n; i++) d[i] = (i >> 7) & 255; // 決まったなめらかな模様(毎回同じ入力。ざらざらの模様だと本番の骨格が人の候補を大量に拾って遅くなる)
      const x = new ort.Tensor(m.type, d, m.shape), ts = [];
      for (let i = 0; i < N + 3; i++) { const a = performance.now(); await s.run({ [m.name]: x }); if (i >= 3) ts.push(performance.now() - a); }
      out[k] = { ms: med(ts), min: Math.min(...ts), load };
      try { await s.release(); } catch (e) { /* そのまま */ }
    } catch (e) { out[k] = { err: String(e && e.message || e).slice(0, 120) }; }
    postMessage({ part: k, r: out[k] });
  }
  postMessage({ done: true, out });
};
