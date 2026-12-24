// 骨格の読み取り(MoveNet 1人用)。find.js が 192×192 に切り出した絵を受け取り、17点の位置(0〜1)と自信を返す。端末の中だけで計算する。
// lab/js/pose-worker.js は複数人用のモデル(19MB)が前提なので、読み込みが軽くて速い1人用(9MB)だけのものを置く
/* global ort */
const base = new URL('../', self.location.href).href;
importScripts(`${base}js/vendor/ort/ort.wasm.min.js`);
ort.env.wasm.wasmPaths = `${base}js/vendor/ort/`;
ort.env.wasm.numThreads = 1;
const session = ort.InferenceSession.create(`${base}lab/models/movenet_singlepose_lightning_4.onnx`, { executionProviders: ['wasm'] });
self.onmessage = async ({ data: { id, px } }) => {
  try {
    const n = px.length / 4, rgb = new Int32Array(n * 3), size = Math.sqrt(n);
    for (let i = 0, j = 0; i < px.length; i += 4) { rgb[j++] = px[i]; rgb[j++] = px[i + 1]; rgb[j++] = px[i + 2]; }
    const out = await (await session).run({ input: new ort.Tensor('int32', rgb, [1, size, size, 3]) });
    postMessage({ id, kp: out.output_0.data });
  } catch (e) { postMessage({ id, error: String(e) }); }
};
