// ai-worker.js: 骨格(pose-worker.js)と竹刀(sword-worker.js)を、1つの計算役で動かす(2026-12-19)。
// 計算役ごとに AI の実行部品(11MB の wasm)を丸ごと読み込むので、2つ立てると約95MB 余分にかかる。iPhone SE2 でメモリ不足になったため、iPhone ではこれを使う。
// 受け取るものと返すものは、それぞれの計算役と同じ(bitmap か px があれば骨格、bm があれば竹刀)。返事には kind('pose' / 'sword')の印が付く準備・失敗の知らせもある
self.__COMBINED = true;
const q = self.location.search;
importScripts('./pose-worker.js' + q, './sword-worker.js' + q);
self.onmessage = (ev) => (ev.data && (ev.data.bitmap || ev.data.px) ? self.__ai.pose : self.__ai.sword)(ev);
