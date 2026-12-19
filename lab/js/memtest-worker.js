// memtest-worker.js: lab/memtest.html 用。本物の計算役(骨格・竹刀・まとめた1つ)をそのまま読み込み、AI の実行部品(wasm)が使うメモリの量も答えられるようにする(2026-12-19)
// ?w=pose / sword / ai 。{ memq: 1 } を送ると { memr: バイト数 } を返す。それ以外は本物の計算役にそのまま渡す
const mems = new Set();
const keep = (m) => { if (m instanceof WebAssembly.Memory) mems.add(m); };
const scan = (inst) => { try { for (const v of Object.values(inst.exports || {})) keep(v); } catch (e) { /* 読めない */ } };
const scanImp = (imp) => { try { for (const mod of Object.values(imp || {})) for (const v of Object.values(mod || {})) keep(v); } catch (e) { /* 読めない */ } };
{ // メモリを作る・wasm を立ち上げる所を見張る
  const M = WebAssembly.Memory;
  WebAssembly.Memory = function (d) { const m = new M(d); mems.add(m); return m; };
  WebAssembly.Memory.prototype = M.prototype;
  const wrap = (r, imp) => { scanImp(imp); if (r && r.instance) scan(r.instance); else if (r instanceof WebAssembly.Instance) scan(r); return r; };
  const I = WebAssembly.instantiate, IS = WebAssembly.instantiateStreaming;
  WebAssembly.instantiate = (s, imp) => I.call(WebAssembly, s, imp).then((r) => wrap(r, imp));
  if (IS) WebAssembly.instantiateStreaming = (s, imp) => IS.call(WebAssembly, s, imp).then((r) => wrap(r, imp));
}
const memBytes = () => { let n = 0; for (const m of mems) { try { n += m.buffer.byteLength; } catch (e) { /* 消えた */ } } return n; };
const w = new URLSearchParams(self.location.search).get('w') || 'pose';
const t0 = performance.now();
try {
  importScripts(`./${{ pose: 'pose-worker', sword: 'sword-worker', ai: 'ai-worker' }[w] || 'pose-worker'}.js`);
} catch (e) { postMessage({ error: 'importScripts: ' + String(e && e.message || e) }); }
const real = self.onmessage;
self.onmessage = (ev) => {
  if (ev.data && ev.data.memq) { postMessage({ memr: memBytes(), n: mems.size, ms: performance.now() - t0 }); return; }
  if (real) real(ev);
};
